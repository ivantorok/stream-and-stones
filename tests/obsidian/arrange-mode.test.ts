import { describe, expect, it, vi } from 'vitest';
import {
  computeLiquidDropTargetIndex,
  computeSubAgendaLiquidDropSteps,
  type TaskRepository,
  type TimelineDropSlotDescriptor,
  type WorkspaceMeta,
} from '../../src/core/index.js';
import { PersistentEngine } from '../../src/adapters/index.js';
import {
  StreamAndStonesPluginController,
  type DomClassList,
  type DomDocument,
  type DomElement,
  type DomStyle,
  type ObsidianDataAdapter,
  type ObsidianEventRef,
  type ObsidianTAbstractFile,
  type ObsidianTFile,
  type ObsidianVault,
} from '../../src/obsidian/index.js';
import { renderTui, stripAnsi, TuiController } from '../../src/tui/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

class FakeElement implements DomElement {
  public readonly tagName: string;
  public textContent: string | null = '';
  public value?: string;
  public placeholder?: string;
  public type?: string;
  public disabled?: boolean;
  public tabIndex?: number;
  public title = '';
  public readonly children: FakeElement[] = [];
  public readonly attrs = new Map<string, string>();
  public readonly listeners = new Map<string, Array<(event: any) => void>>();
  public scrollTop = 0;
  public scrollHeight = 600;
  public clientHeight = 300;
  public rectTop = 0;
  public rectBottom = 60;
  public rectHeight = 60;
  public pointerCaptured: number | null = null;
  public parent: FakeElement | null = null;
  public readonly style: DomStyle = { transform: '', opacity: '' };
  private readonly classes = new Set<string>();

  public readonly classList: DomClassList = {
    add: (...tokens: string[]) => {
      for (const token of tokens) {
        if (token.trim().length > 0) this.classes.add(token.trim());
      }
    },
    remove: (...tokens: string[]) => {
      for (const token of tokens) {
        this.classes.delete(token);
      }
    },
    toggle: (token: string, force?: boolean) => {
      if (force === undefined) {
        if (this.classes.has(token)) {
          this.classes.delete(token);
          return false;
        }
        this.classes.add(token);
        return true;
      }
      if (force) {
        this.classes.add(token);
        return true;
      }
      this.classes.delete(token);
      return false;
    },
    contains: (token: string) => this.classes.has(token),
  };

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set className(value: string) {
    this.classes.clear();
    for (const token of value.split(/\s+/)) {
      if (token.trim().length > 0) this.classes.add(token.trim());
    }
  }

  get firstChild(): DomElement | null {
    return this.children[0] ?? null;
  }

  get parentElement(): DomElement | null {
    return this.parent;
  }

  appendChild<T extends DomElement>(node: T): T {
    const child = node as unknown as FakeElement;
    if (child.parent && child.parent !== this) {
      const idx = child.parent.children.indexOf(child);
      if (idx !== -1) child.parent.children.splice(idx, 1);
    }
    child.parent = this;
    this.children.push(child);
    return node;
  }

  removeChild<T extends DomElement>(child: T): T {
    const idx = this.children.indexOf(child as unknown as FakeElement);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      (child as unknown as FakeElement).parent = null;
    }
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  addEventListener(type: string, listener: (event: any) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: any) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(listener);
    if (idx !== -1) list.splice(idx, 1);
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (selector === '.sns-drag-handle:not(.is-locked)') {
        if (cur.classList.contains('sns-drag-handle') && !cur.classList.contains('is-locked')) {
          return cur;
        }
      } else if (selector.startsWith('.')) {
        if (cur.classList.contains(selector.slice(1))) return cur;
      } else if (cur.tagName === selector.toUpperCase()) {
        return cur;
      }
      cur = cur.parent;
    }
    return null;
  }

  getBoundingClientRect() {
    // Emulate real browser behavior where translate3d(0, Ypx, 0) shifts bounding rect
    const match = /translate3d\([^,]+,\s*(-?\d+(?:\.\d+)?)px/.exec(this.style.transform);
    const dy = match ? Number(match[1]) : 0;
    return {
      top: this.rectTop + dy,
      bottom: this.rectBottom + dy,
      height: this.rectHeight,
    };
  }

  setPointerCapture(pointerId: number): void {
    this.pointerCaptured = pointerId;
  }

  releasePointerCapture(pointerId: number): void {
    if (this.pointerCaptured === pointerId) {
      this.pointerCaptured = null;
    }
  }

  dispatch(type: string, event: Record<string, any> = {}): {
    defaultPrevented: boolean;
    propagationStopped: boolean;
  } {
    let defaultPrevented = false;
    let propagationStopped = false;
    const ev = {
      target: this,
      preventDefault: () => {
        defaultPrevented = true;
      },
      stopPropagation: () => {
        propagationStopped = true;
      },
      ...event,
    };
    let cur: FakeElement | null = this;
    while (cur && !propagationStopped) {
      for (const listener of [...(cur.listeners.get(type) ?? [])]) {
        listener(ev);
      }
      cur = cur.parent;
    }
    return { defaultPrevented, propagationStopped };
  }
}

class FakeDocument implements DomDocument {
  createElement(tagName: string): DomElement {
    return new FakeElement(tagName);
  }
}

function findAll(root: FakeElement, pred: (el: FakeElement) => boolean): FakeElement[] {
  const out: FakeElement[] = [];
  const visit = (el: FakeElement) => {
    if (pred(el)) out.push(el);
    for (const child of el.children) visit(child);
  };
  visit(root);
  return out;
}

function createInMemoryVault(): ObsidianVault {
  const files = new Map<string, { file: ObsidianTFile; content: string }>();
  const folders = new Set<string>();
  const listeners = new Map<string, Array<(...args: any[]) => void>>();

  const makeFile = (path: string): ObsidianTFile => {
    const name = path.split('/').pop() ?? path;
    const dot = name.lastIndexOf('.');
    return {
      path,
      name,
      basename: dot === -1 ? name : name.slice(0, dot),
      extension: dot === -1 ? '' : name.slice(dot + 1),
    };
  };

  const adapter: ObsidianDataAdapter = {
    exists: async (p) => files.has(p) || folders.has(p),
    mkdir: async (p) => {
      folders.add(p);
    },
    write: async (p, data) => {
      const existing = files.get(p);
      files.set(p, { file: existing?.file ?? makeFile(p), content: data });
    },
    read: async (p) => files.get(p)?.content ?? '',
    list: async (p) => ({
      files: [...files.keys()].filter((k) => k.startsWith(`${p}/`)),
      folders: [],
    }),
  };

  return {
    adapter,
    getAbstractFileByPath: (p: string): ObsidianTAbstractFile | null =>
      files.get(p)?.file ?? null,
    getMarkdownFiles: () => [...files.values()].map((v) => v.file),
    read: async (file) => files.get(file.path)?.content ?? '',
    create: async (p, data) => {
      const file = makeFile(p);
      files.set(p, { file, content: data });
      return file;
    },
    modify: async (file, data) => {
      files.set(file.path, { file, content: data });
    },
    delete: async (file) => {
      files.delete(file.path);
    },
    createFolder: async (p) => {
      folders.add(p);
    },
    on: (name, cb): ObsidianEventRef => {
      const list = listeners.get(name) ?? [];
      list.push(cb);
      listeners.set(name, list);
      return { unload: () => {} };
    },
    offref: () => {},
  };
}

function createInMemoryTaskRepo(): TaskRepository {
  const tasks = new Map<string, any>();
  let meta: WorkspaceMeta | null = null;
  return {
    loadTasks: async () => ({ tasks: [...tasks.values()], warnings: [] }),
    saveTask: async (task) => {
      tasks.set(task.id, structuredClone(task));
    },
    deleteTask: async (taskId) => {
      tasks.delete(taskId);
    },
    loadWorkspaceMeta: async () => (meta ? structuredClone(meta) : null),
    saveWorkspaceMeta: async (nextMeta) => {
      meta = structuredClone(nextMeta);
    },
  };
}

describe('Core drop-target helpers for Arrange mode (130)', () => {
  it('computes target nowOrder index across stones, ghosts, and no-op drops', () => {
    const slots: TimelineDropSlotDescriptor[] = [
      { kind: 'task', taskId: 'l1', anchored: false },
      { kind: 'task', taskId: 's1', anchored: true },
      { kind: 'ghost' },
      { kind: 'task', taskId: 'l2', anchored: false },
      { kind: 'task', taskId: 'l3', anchored: false },
    ];
    const nowOrder = ['l1', 'l2', 'l3'];

    // Drag l3 before l1 (slot 0) -> index 0
    expect(computeLiquidDropTargetIndex(slots, nowOrder, 'l3', 0)).toBe(0);
    // Drag l3 before Stone s1 (slot 1) -> next liquid in nowOrder is l2 -> index 1
    expect(computeLiquidDropTargetIndex(slots, nowOrder, 'l3', 1)).toBe(1);
    // Drag l1 after l3 (slot 5) -> prev liquid is l3 -> index 2
    expect(computeLiquidDropTargetIndex(slots, nowOrder, 'l1', 5)).toBe(2);
    // Drop l1 right where it already is (slot 0 or 1) -> null (no-op)
    expect(computeLiquidDropTargetIndex(slots, nowOrder, 'l1', 0)).toBeNull();
    expect(computeLiquidDropTargetIndex(slots, nowOrder, 'l1', 1)).toBeNull();
    // Unknown task -> null
    expect(computeLiquidDropTargetIndex(slots, nowOrder, 'missing', 0)).toBeNull();
  });

  it('respects Stone boundaries in nowOrder when dragging liquid tasks before or after a Stone', () => {
    // Liquid l1 before Stone s1 -> drag l1 after s1
    const slotsBefore: TimelineDropSlotDescriptor[] = [
      { kind: 'task', taskId: 'l1', anchored: false },
      { kind: 'ghost' },
      { kind: 'task', taskId: 's1', anchored: true },
    ];
    expect(computeLiquidDropTargetIndex(slotsBefore, ['l1', 's1'], 'l1', 3)).toBe(1);

    // Liquid l1 after Stone s1 -> drag l1 before s1
    const slotsAfter: TimelineDropSlotDescriptor[] = [
      { kind: 'ghost' },
      { kind: 'task', taskId: 's1', anchored: true },
      { kind: 'task', taskId: 'l1', anchored: false },
    ];
    expect(computeLiquidDropTargetIndex(slotsAfter, ['s1', 'l1'], 'l1', 0)).toBe(0);
    expect(computeLiquidDropTargetIndex(slotsAfter, ['s1', 'l1'], 'l1', 1)).toBe(0);

    // Liquid l2 jumped past Stone s1 even though nowOrder is [l1, l2, s1].
    // Dragging l1 to between s1 and l2 (slot 2) must place l1 after s1 so l1 flows after s1.
    const jumpedSlots: TimelineDropSlotDescriptor[] = [
      { kind: 'task', taskId: 'l1', anchored: false },
      { kind: 'task', taskId: 's1', anchored: true },
      { kind: 'task', taskId: 'l2', anchored: false },
    ];
    expect(computeLiquidDropTargetIndex(jumpedSlots, ['l1', 'l2', 's1'], 'l1', 2)).toBe(2);
  });

  it('ignores pinned done slots when computing liquid drop targets', () => {
    // d1 is completed and pinned visually at slot 0, though in nowOrder it is at index 2.
    const slots: TimelineDropSlotDescriptor[] = [
      { kind: 'task', taskId: 'd1', anchored: false, done: true },
      { kind: 'task', taskId: 'l1', anchored: false, done: false },
      { kind: 'task', taskId: 'l2', anchored: false, done: false },
    ];
    expect(computeLiquidDropTargetIndex(slots, ['l1', 'l2', 'd1'], 'l2', 0)).toBe(0);
  });

  it('computes signed step count for sub-agenda liquid drop reordering across stones', () => {
    const slots: TimelineDropSlotDescriptor[] = [
      { kind: 'task', taskId: 'a', anchored: false },
      { kind: 'task', taskId: 's1', anchored: true },
      { kind: 'task', taskId: 'b', anchored: false },
    ];
    expect(computeSubAgendaLiquidDropSteps(slots, ['a', 's1', 'b'], 'b', 0)).toBe(-2);
    expect(computeSubAgendaLiquidDropSteps(slots, ['a', 's1', 'b'], 'a', 3)).toBe(2);
    expect(computeSubAgendaLiquidDropSteps(slots, ['a', 's1', 'b'], 'b', 2)).toBe(0);
  });
});

describe('Obsidian Agenda Arrange mode UI & drag-and-drop (130)', () => {
  it('toggles Arrange mode, shows left drag handles, reorders up & down (despite CSS transform), and keeps right side scrollable', async () => {
    const vault = createInMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => at(9, 0),
    });
    await controller.load();

    await controller.viewModel.setPhase('agenda');
    const t1 = (await controller.viewModel.appendThought('First task ~15m', { target: 'now-after' }))!;
    const t2 = (await controller.viewModel.appendThought('Second task ~15m', { target: 'now-after' }))!;
    const t3 = (await controller.viewModel.appendThought('Third task ~15m', { target: 'now-after' }))!;
    const s1 = (await controller.viewModel.appendThought('Fixed stone ~15m', { target: 'now-after' }))!;
    await controller.viewModel.anchorStone(s1.id, '10:30');
    const d1 = (await controller.viewModel.appendThought('Finished item ~10m', { target: 'now-after' }))!;
    await controller.viewModel.setTaskStatus(d1.id, 'done');

    const doc = new FakeDocument();
    const root = new FakeElement('div');
    const renderer = controller.mountView(root, doc);
    await flushMicrotasks();

    // 1. Normal Scroll mode: zero drag handles
    expect(findAll(root, (el) => el.classList.contains('sns-drag-handle'))).toHaveLength(0);

    // 2. Toggle Arrange mode via button
    const arrangeBtn = findAll(root, (el) => el.getAttribute('data-action') === 'toggle-arrange-mode')[0]!;
    expect(arrangeBtn).toBeDefined();
    arrangeBtn.dispatch('click');
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(true);
    const handles = findAll(root, (el) => el.getAttribute('data-role') === 'drag-handle');
    const lockedHandles = findAll(root, (el) => el.getAttribute('data-role') === 'drag-handle-locked');
    expect(handles).toHaveLength(3); // t1, t2, t3
    expect(lockedHandles).toHaveLength(2); // s1 (Stone) + d1 (pinned done)

    // Assign card bounding rects for hit-testing (all slots including ghosts)
    const assignSlotRects = () => {
      const slots = findAll(root, (el) => el.getAttribute('data-slot-kind') !== null);
      slots.forEach((c, idx) => {
        c.rectTop = idx * 60;
        c.rectBottom = (idx + 1) * 60;
        c.rectHeight = 60;
      });
      return slots;
    };
    let allSlots = assignSlotRects();
    let taskCards = allSlots.filter((c) => c.getAttribute('data-slot-kind') === 'task');
    const firstLiquidCard = taskCards.find((c) => c.getAttribute('data-task-id') === t1.id)!;

    // 3. Right-side pointerdown (on title, NOT on handle) does NOT capture or start arrange drag
    const firstCardTitle = findAll(firstLiquidCard, (el) => el.getAttribute('data-role') === 'slot-title')[0]!;
    expect(firstCardTitle).toBeDefined();
    firstCardTitle.dispatch('pointerdown', { pointerId: 1, button: 0, clientX: 220, clientY: 80 });
    expect(firstLiquidCard.pointerCaptured).toBeNull();
    expect(firstLiquidCard.classList.contains('is-arranging')).toBe(false);

    // Right-side touchmove does NOT preventDefault (native scrolling stays unobstructed)
    firstCardTitle.dispatch('touchstart', { touches: [{ clientX: 220 }] });
    const rightTouchMove = firstCardTitle.dispatch('touchmove');
    expect(rightTouchMove.defaultPrevented).toBe(false);

    // 4. Left-side handle drag UP: Third task -> before First task
    const thirdCard = taskCards.find((c) => c.getAttribute('data-task-id') === t3.id)!;
    const thirdHandle = findAll(thirdCard, (el) => el.getAttribute('data-role') === 'drag-handle')[0]!;
    // Touchstart at left edge (clientX = 12 < touchEdgeGuardPx) must still stop propagation for handle drag
    const leftTouchStart = thirdHandle.dispatch('touchstart', { touches: [{ clientX: 12 }] });
    expect(leftTouchStart.propagationStopped).toBe(true);
    thirdHandle.dispatch('pointerdown', { pointerId: 2, button: 0, clientX: 12, clientY: thirdCard.rectTop + 15 });
    expect(thirdCard.pointerCaptured).toBe(2);
    expect(thirdCard.classList.contains('is-arranging')).toBe(true);
    // Touchmove during arrange drag prevents browser scroll
    const leftTouchMove = thirdHandle.dispatch('touchmove');
    expect(leftTouchMove.defaultPrevented).toBe(true);

    thirdCard.dispatch('pointermove', { pointerId: 2, clientX: 12, clientY: firstLiquidCard.rectTop + 5 });
    expect(firstLiquidCard.classList.contains('is-drop-before')).toBe(true);

    thirdCard.dispatch('pointerup', { pointerId: 2, clientX: 12, clientY: firstLiquidCard.rectTop + 5 });
    await flushMicrotasks();

    const activeLiquidIds = () =>
      controller.engine.state.nowOrder.filter((id) => id !== s1.id && id !== d1.id);
    expect(activeLiquidIds()).toEqual([t3.id, t1.id, t2.id]);
    // Selection follows the dragged card to its new position
    expect(controller.getSelectedTaskId()).toBe(t3.id);

    // 5. Left-side handle drag DOWN: grab top edge of t3 (startY = top + 5) and drag past t2
    //    FakeElement.getBoundingClientRect() applies CSS transform, verifying self-collision is avoided!
    allSlots = assignSlotRects();
    taskCards = allSlots.filter((c) => c.getAttribute('data-slot-kind') === 'task');
    const t3CardAfter = taskCards.find((c) => c.getAttribute('data-task-id') === t3.id)!;
    const t2CardAfter = taskCards.find((c) => c.getAttribute('data-task-id') === t2.id)!;
    const t3HandleAfter = findAll(t3CardAfter, (el) => el.getAttribute('data-role') === 'drag-handle')[0]!;

    t3HandleAfter.dispatch('pointerdown', { pointerId: 4, button: 0, clientX: 14, clientY: t3CardAfter.rectTop + 5 });
    t3CardAfter.dispatch('pointermove', { pointerId: 4, clientX: 14, clientY: t2CardAfter.rectBottom - 5 });
    t3CardAfter.dispatch('pointerup', { pointerId: 4, clientX: 14, clientY: t2CardAfter.rectBottom - 5 });
    await flushMicrotasks();

    expect(activeLiquidIds()).toEqual([t1.id, t2.id, t3.id]);

    // 6. Drag liquid task t3 AFTER Stone s1 (cross-Stone reorder)
    allSlots = assignSlotRects();
    taskCards = allSlots.filter((c) => c.getAttribute('data-slot-kind') === 'task');
    const t3CardPreStone = taskCards.find((c) => c.getAttribute('data-task-id') === t3.id)!;
    const stoneCard = taskCards.find((c) => c.getAttribute('data-task-id') === s1.id)!;
    const t3HandlePreStone = findAll(t3CardPreStone, (el) => el.getAttribute('data-role') === 'drag-handle')[0]!;

    t3HandlePreStone.dispatch('pointerdown', { pointerId: 5, button: 0, clientX: 14, clientY: t3CardPreStone.rectTop + 10 });
    t3CardPreStone.dispatch('pointermove', { pointerId: 5, clientX: 14, clientY: stoneCard.rectBottom + 20 });
    expect(stoneCard.classList.contains('is-drop-after')).toBe(true);
    t3CardPreStone.dispatch('pointerup', { pointerId: 5, clientX: 14, clientY: stoneCard.rectBottom + 20 });
    await flushMicrotasks();

    expect(controller.engine.state.nowOrder.indexOf(t3.id)).toBeGreaterThan(
      controller.engine.state.nowOrder.indexOf(s1.id),
    );

    // 7. Escape exits Arrange mode cleanly
    root.dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(false);
    expect(findAll(root, (el) => el.classList.contains('sns-drag-handle'))).toHaveLength(0);

    // 8. Programmatic toggle (like Obsidian Command Palette, without pendingFocusTarget) rebuilds DOM
    controller.viewModel.toggleArrangeMode();
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(true);
    expect(findAll(root, (el) => el.getAttribute('data-role') === 'drag-handle')).toHaveLength(3);

    // 9. Keyboard 'M' toggles Arrange mode off
    root.dispatch('keydown', { key: 'M', shiftKey: true });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(false);
    expect(findAll(root, (el) => el.classList.contains('sns-drag-handle'))).toHaveLength(0);

    renderer.dispose();
  });

  it('auto-scrolls the Agenda scroll container when dragging near top or bottom edges', async () => {
    const vault = createInMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => at(9, 0),
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');
    await controller.viewModel.appendThought('Task A ~15m', { target: 'now-after' });
    const tb = (await controller.viewModel.appendThought('Task B ~15m', { target: 'now-after' }))!;
    controller.viewModel.toggleArrangeMode();

    const doc = new FakeDocument();
    const root = new FakeElement('div');
    const renderer = controller.mountView(root, doc);
    await flushMicrotasks();

    const bodyEl = findAll(root, (el) => el.classList.contains('sns-body'))[0]!;
    bodyEl.rectTop = 100;
    bodyEl.rectBottom = 400;
    bodyEl.rectHeight = 300;
    bodyEl.scrollTop = 50;
    bodyEl.scrollHeight = 900;
    bodyEl.clientHeight = 300;

    const rafCallbacks: Array<() => void> = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafCallbacks.push(() => cb(0));
      return rafCallbacks.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      const cards = findAll(root, (el) => el.getAttribute('data-slot-kind') === 'task');
      const cardB = cards.find((c) => c.getAttribute('data-task-id') === tb.id)!;
      expect(cardB).toBeDefined();
      const handleB = findAll(cardB, (el) => el.getAttribute('data-role') === 'drag-handle')[0]!;

      handleB.dispatch('pointerdown', { pointerId: 3, button: 0, clientX: 12, clientY: 200 });
      // Drag near bottom edge (rectBottom = 400 -> 390 is within 48px edge zone)
      cardB.dispatch('pointermove', { pointerId: 3, clientX: 12, clientY: 390 });
      expect(rafCallbacks.length).toBeGreaterThan(0);
      rafCallbacks.shift()!();
      expect(bodyEl.scrollTop).toBeGreaterThan(50);

      // Drag near top edge (rectTop = 100 -> 110 is within 48px edge zone)
      const scrolledDown = bodyEl.scrollTop;
      cardB.dispatch('pointermove', { pointerId: 3, clientX: 12, clientY: 110 });
      if (rafCallbacks.length > 0) rafCallbacks.shift()!();
      expect(bodyEl.scrollTop).toBeLessThan(scrolledDown);

      cardB.dispatch('pointercancel', { pointerId: 3, clientX: 12, clientY: 110 });
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
      renderer.dispose();
    }
  });

  it('reorders subtasks across a Stone inside a Sub-Agenda in a single atomic Undo step', async () => {
    const vault = createInMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => at(9, 0),
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');
    const parent = (await controller.viewModel.appendThought('Project Parent ~10m', { target: 'now-after' }))!;
    await controller.viewModel.openSubAgenda(parent.id);
    const subA = (await controller.viewModel.appendThought('Sub A ~15m', { target: 'now-after' }))!;
    const subStone = (await controller.viewModel.appendThought('Sub Stone ~15m', { target: 'now-after' }))!;
    await controller.viewModel.anchorStone(subStone.id, '09:30');
    const subB = (await controller.viewModel.appendThought('Sub B ~15m', { target: 'now-after' }))!;

    const moved = await controller.viewModel.reorderLiquidToSlot(subB.id, 0);
    expect(moved).toBe(true);
    const slotsAfter = controller.viewModel
      .getSnapshot()
      .timeline.filter((s) => s.kind === 'task')
      .map((s) => (s.kind === 'task' ? s.task.id : ''));
    expect(slotsAfter[0]).toBe(subB.id);

    // Single Undo restores original order cleanly
    await controller.viewModel.undo();
    const slotsUndone = controller.viewModel
      .getSnapshot()
      .timeline.filter((s) => s.kind === 'task')
      .map((s) => (s.kind === 'task' ? s.task.id : ''));
    expect(slotsUndone[0]).toBe(subA.id);
  });
});

describe('TUI Agenda Arrange mode parity (130)', () => {
  it('toggles Arrange mode with M, moves selected task with j/k, and exits on Escape', async () => {
    const { engine } = await PersistentEngine.open(createInMemoryTaskRepo());
    const t1 = await engine.captureThought('Alpha ~15m', at(9, 0));
    const t2 = await engine.captureThought('Beta ~15m', at(9, 0));
    const t3 = await engine.captureThought('Gamma ~15m', at(9, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();

    const tui = new TuiController(engine, '/tmp/test-arrange', () => at(9, 0));

    expect(tui.ui.arrangeMode).toBe(false);
    await tui.handleKey({ name: 'M', sequence: 'M', ctrl: false, alt: false, shift: true });
    expect(tui.ui.arrangeMode).toBe(true);
    const frame = stripAnsi(
      renderTui(
        engine.state,
        tui.ui,
        tui.getTimeline(),
        at(9, 0),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
      ),
    );
    expect(frame).toContain('[ARRANGE]');

    // Move first task (Alpha) down twice with j
    await tui.handleKey({ name: 'j', sequence: 'j', ctrl: false, alt: false, shift: false });
    await tui.handleKey({ name: 'j', sequence: 'j', ctrl: false, alt: false, shift: false });
    expect(engine.state.nowOrder).toEqual([t2.id, t3.id, t1.id]);

    // Move Alpha back up once with k
    await tui.handleKey({ name: 'k', sequence: 'k', ctrl: false, alt: false, shift: false });
    expect(engine.state.nowOrder).toEqual([t2.id, t1.id, t3.id]);

    // Escape exits Arrange mode back to normal navigation
    await tui.handleKey({ name: 'escape', sequence: '\x1b', ctrl: false, alt: false, shift: false });
    expect(tui.ui.arrangeMode).toBe(false);
    await tui.handleKey({ name: 'k', sequence: 'k', ctrl: false, alt: false, shift: false });
    expect(engine.state.nowOrder).toEqual([t2.id, t1.id, t3.id]);
    expect(tui.ui.selectedIndex).toBe(0);
  });
});
