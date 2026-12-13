import { describe, expect, it } from 'vitest';
import { PersistentEngine } from '../../src/adapters/index.js';
import {
  calculateRollupSummary,
  computeArrangeCardDropZone,
  CoreStateMachine,
  findGroupParentCandidates,
  getDirectLinkedTaskIds,
  sanitizeMobileGestures,
  wouldCreateTaskCycle,
  type TaskNode,
  type TaskRepository,
  type WorkspaceMeta,
} from '../../src/core/index.js';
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
  type TaskMenuAction,
} from '../../src/obsidian/index.js';
import {
  renderTui,
  resolveGroupTasksPickerView,
  stripAnsi,
  TuiController,
} from '../../src/tui/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function createInMemoryTaskRepo(): {
  repo: TaskRepository;
  tasks: Map<string, TaskNode>;
  getMeta: () => WorkspaceMeta | null;
} {
  const tasks = new Map<string, TaskNode>();
  let meta: WorkspaceMeta | null = null;
  const repo: TaskRepository = {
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
  return { repo, tasks, getMeta: () => meta };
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
  public rectLeft?: number;
  public rectRight?: number;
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
    const match = /translate3d\([^,]+,\s*(-?\d+(?:\.\d+)?)px/.exec(this.style.transform);
    const dy = match ? Number(match[1]) : 0;
    return {
      top: this.rectTop + dy,
      bottom: this.rectBottom + dy,
      height: this.rectHeight,
      ...(this.rectLeft !== undefined ? { left: this.rectLeft } : {}),
      ...(this.rectRight !== undefined ? { right: this.rectRight } : {}),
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
    write: async (p, data) => {
      const existing = files.get(p);
      files.set(p, { file: existing?.file ?? makeFile(p), content: data });
    },
    read: async (p) => files.get(p)?.content ?? '',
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

describe('Core grouping, cycle protection, and elevation primitives (133)', () => {
  it('detects direct, indirect, and done-task cycles with wouldCreateTaskCycle', () => {
    const a: TaskNode = { id: 'a', title: 'A', status: 'todo', anchored: false, duration: 10, links: ['b'] };
    const b: TaskNode = { id: 'b', title: 'B', status: 'done', anchored: false, duration: 10, links: ['c'] };
    const c: TaskNode = { id: 'c', title: 'C', status: 'todo', anchored: false, duration: 10, links: [] };
    const d: TaskNode = { id: 'd', title: 'D', status: 'todo', anchored: false, duration: 10, links: [] };
    const tasks = [a, b, c, d];

    expect(wouldCreateTaskCycle('a', 'a', tasks)).toBe(true);
    expect(wouldCreateTaskCycle('b', 'a', tasks)).toBe(true);
    expect(wouldCreateTaskCycle('c', 'a', tasks)).toBe(true); // A -> B (done) -> C, so C -> A cycles
    expect(wouldCreateTaskCycle('a', 'c', tasks)).toBe(false);
    expect(wouldCreateTaskCycle('d', 'a', tasks)).toBe(false);
  });

  it('classifies 3-zone Arrange card drops (before / into / after) with fallback when grouping disallowed', () => {
    // 60px card: top 15px = before, middle 30px = into, bottom 15px = after
    expect(computeArrangeCardDropZone(105, 100, 60, true)).toBe('before');
    expect(computeArrangeCardDropZone(130, 100, 60, true)).toBe('into');
    expect(computeArrangeCardDropZone(155, 100, 60, true)).toBe('after');

    // When grouping disallowed (e.g. Ghost or external note), uses 50/50 reorder split
    expect(computeArrangeCardDropZone(125, 100, 60, false)).toBe('before');
    expect(computeArrangeCardDropZone(135, 100, 60, false)).toBe('after');
  });

  it('groups multiple tasks into a new 0m common parent at first child slot with exact rollup and single atomic Undo', () => {
    const machine = new CoreStateMachine({ defaultDurationMinutes: 15 });
    const t0 = machine.captureThought('Morning coffee', at(9, 0));
    const t1 = machine.captureThought('Pack food', at(9, 1));
    const t2 = machine.captureThought('Iron shirts', at(9, 2));
    const t3 = machine.captureThought('Tidy room', at(9, 3));
    const t4 = machine.captureThought('Catch train', at(9, 4));
    machine.finishDump();
    machine.acceptAllTriage();

    // Pass children in reversed order to verify visual source ordering is preserved
    const res = machine.groupTasksIntoNewParent(
      [t3.id, t1.id, t2.id],
      'Prepare for Vienna',
      { timestamp: at(9, 5) },
    );

    expect(res.createdParent).toBe(true);
    expect(res.groupedTaskIds).toEqual([t1.id, t2.id, t3.id]);
    const newParent = machine.state.tasks[res.parentTaskId]!;
    expect(newParent.title).toBe('Prepare for Vienna');
    expect(newParent.duration).toBe(0); // 0m wrapper so rollup == exact sum of children

    // Placed at t1's exact slot (index 1, between Morning coffee and Catch train)
    expect(machine.state.nowOrder).toEqual([t0.id, newParent.id, t4.id]);

    // Rollup duration equals exact sum of the 3 children (15 + 15 + 15 = 45m)
    const summary = calculateRollupSummary(newParent.id, Object.values(machine.state.tasks));
    expect(summary.rollupMinutes).toBe(45);
    expect(summary.linkedTodoCount).toBe(3);

    // Direct subtasks order matches visual source order
    expect(
      getDirectLinkedTaskIds(newParent, Object.values(machine.state.tasks), { includeDone: true }),
    ).toEqual([t1.id, t2.id, t3.id]);

    // Single atomic Undo removes new parent and restores all 3 tasks to original slots
    machine.undo();
    expect(machine.state.tasks[res.parentTaskId]).toBeUndefined();
    expect(machine.state.nowOrder).toEqual([t0.id, t1.id, t2.id, t3.id, t4.id]);
  });

  it('groups existing tasks into an existing parent, prevents cycles/external parents, and supports nested sub-agenda grouping', () => {
    const machine = new CoreStateMachine({ defaultDurationMinutes: 10 });
    const parent = machine.captureThought('Trip', at(9, 0));
    const childA = machine.captureThought('Pack snacks', at(9, 1));
    const childB = machine.captureThought('Buy ticket', at(9, 2));
    machine.finishDump();
    machine.acceptAllTriage();
    const ext = machine.addExternalNote('Notes/Itinerary.md', {
      title: 'Itinerary',
      placement: { target: 'now-after' },
    });

    // External read-only note cannot be a group parent
    expect(() => machine.groupTasksIntoParent([childA.id], ext.id)).toThrow(/Read-only external note/);

    // Group childA and childB into parent
    const res = machine.groupTasksIntoParent([childA.id, childB.id], parent.id);
    expect(res.groupedTaskIds).toEqual([childA.id, childB.id]);
    expect(machine.state.nowOrder).toEqual([parent.id, ext.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[parent.id]!, Object.values(machine.state.tasks)),
    ).toEqual([childA.id, childB.id]);

    // Grouping parent into its own descendant childA is allowed (185) and preserves schedule reachability
    // by placing childA into parent's vacated root nowOrder slot instead of vanishing into an orphan loop,
    // and reverts atomically on undo().
    const loopGroup = machine.groupTasksIntoParent([parent.id], childA.id);
    expect(loopGroup.groupedTaskIds).toEqual([parent.id]);
    expect(machine.state.nowOrder).toEqual([childA.id, ext.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[childA.id]!, Object.values(machine.state.tasks)),
    ).toEqual([parent.id]);
    machine.undo();
    expect(machine.state.nowOrder).toEqual([parent.id, ext.id]);

    // Nested grouping inside `parent`: group childB into sibling childA
    const nested = machine.groupTasksIntoParent([childB.id], childA.id, {
      sourceParentId: parent.id,
    });
    expect(nested.groupedTaskIds).toEqual([childB.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[parent.id]!, Object.values(machine.state.tasks)),
    ).toEqual([childA.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[childA.id]!, Object.values(machine.state.tasks)),
    ).toEqual([childB.id]);

    // Candidates filter excludes self, sourceParent, and external notes while allowing loop candidates (185)
    const candidatesForChildA = findGroupParentCandidates(
      machine.state,
      [childA.id],
      '',
      { sourceParentId: parent.id },
    );
    const candidateIds = candidatesForChildA.map((c) => c.task.id);
    expect(candidateIds).not.toContain(childA.id);
    expect(candidateIds).toContain(childB.id); // descendant loop candidate allowed (185)
    expect(candidateIds).not.toContain(parent.id); // sourceParent
    expect(candidateIds).not.toContain(ext.id); // read-only external
  });

  it('elevates tasks up one level (to parent sub-agenda or root after parent), elevates to top of root, and ungroups parent tasks', () => {
    const machine = new CoreStateMachine({ defaultDurationMinutes: 10 });
    const first = machine.captureThought('First root task', at(9, 0));
    const rootProj = machine.captureThought('Project', at(9, 1));
    const tail = machine.captureThought('Last root task', at(9, 2));
    machine.finishDump();
    machine.acceptAllTriage();

    const subGroup = machine.addSubtaskToParent(rootProj.id, 'Phase 1', {}, at(9, 3));
    const leafA = machine.addSubtaskToParent(subGroup.id, 'Leaf A', {}, at(9, 4));
    const leafB = machine.addSubtaskToParent(subGroup.id, 'Leaf B', {}, at(9, 5));
    const leafC = machine.addSubtaskToParent(subGroup.id, 'Leaf C', {}, at(9, 6));

    // 1. Elevate leafA one level up from subGroup -> rootProj (placed directly after subGroup)
    const upOne = machine.elevateTasksFromSubAgenda([leafA.id], subGroup.id, {
      target: 'parent',
      targetParentId: rootProj.id,
      afterTaskId: subGroup.id,
    });
    expect(upOne.elevatedTaskIds).toEqual([leafA.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[subGroup.id]!, Object.values(machine.state.tasks)),
    ).toEqual([leafB.id, leafC.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[rootProj.id]!, Object.values(machine.state.tasks)),
    ).toEqual([subGroup.id, leafA.id]);

    // 2. Elevate leafB straight from depth-2 subGroup to TOP (index 0) of root Agenda
    const toTop = machine.elevateTasksFromSubAgenda([leafB.id], subGroup.id, {
      target: 'root',
      placement: 'top',
    });
    expect(toTop.elevatedTaskIds).toEqual([leafB.id]);
    expect(machine.state.nowOrder).toEqual([leafB.id, first.id, rootProj.id, tail.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[subGroup.id]!, Object.values(machine.state.tasks)),
    ).toEqual([leafC.id]);

    // 3. Elevate leafA from rootProj up to root Agenda right after rootProj
    const toRootAfter = machine.elevateTasksFromSubAgenda([leafA.id], rootProj.id, {
      target: 'root',
      placement: 'after-parent',
      anchorTaskId: rootProj.id,
    });
    expect(toRootAfter.elevatedTaskIds).toEqual([leafA.id]);
    expect(machine.state.nowOrder).toEqual([leafB.id, first.id, rootProj.id, leafA.id, tail.id]);

    // 4. Ungroup rootProj at root Agenda -> unpacks subGroup directly after rootProj, leaving rootProj intact
    const ungrouped = machine.ungroupParentTask(rootProj.id, null);
    expect(ungrouped.ungroupedTaskIds).toEqual([subGroup.id]);
    expect(machine.state.nowOrder).toEqual([
      leafB.id,
      first.id,
      rootProj.id,
      subGroup.id,
      leafA.id,
      tail.id,
    ]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[rootProj.id]!, Object.values(machine.state.tasks)),
    ).toEqual([]);

    // Atomic Undo restores rootProj's direct link to subGroup
    machine.undo();
    expect(machine.state.nowOrder).toEqual([leafB.id, first.id, rootProj.id, leafA.id, tail.id]);
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[rootProj.id]!, Object.values(machine.state.tasks)),
    ).toEqual([subGroup.id]);
  });

  it('persists new group files and deletes/restores them cleanly on PersistentEngine undo/redo', async () => {
    const { repo, tasks } = createInMemoryTaskRepo();
    const { engine } = await PersistentEngine.open(repo);
    const a = await engine.captureThought('Alpha', at(9, 0));
    const b = await engine.captureThought('Beta', at(9, 1));
    await engine.finishDump();
    await engine.acceptAllTriage();

    const res = await engine.groupTasksIntoNewParent([a.id, b.id], 'Bundle', {
      timestamp: at(9, 2),
    });
    expect(tasks.has(res.parentTaskId)).toBe(true);
    expect(tasks.get(res.parentTaskId)?.links).toEqual([a.id, b.id]);

    await engine.undo();
    expect(tasks.has(res.parentTaskId)).toBe(false);
    expect(engine.state.nowOrder).toEqual([a.id, b.id]);

    await engine.redo();
    expect(tasks.has(res.parentTaskId)).toBe(true);
    expect(engine.state.nowOrder).toEqual([res.parentTaskId]);
  });
});

describe('TUI grouping, multi-mark, Arrange nesting, and elevation (133)', () => {
  it('marks multiple tasks with v, groups via p overlay into a new sub-agenda, and elevates via U / T', async () => {
    const { repo } = createInMemoryTaskRepo();
    const { engine } = await PersistentEngine.open(repo);
    const t1 = await engine.captureThought('Pack food', at(9, 0));
    const t2 = await engine.captureThought('Iron shirts', at(9, 1));
    const t3 = await engine.captureThought('Book taxi', at(9, 2));
    await engine.finishDump();
    await engine.acceptAllTriage();

    const tui = new TuiController(engine, '/tmp/test-group-tui', () => at(9, 5));

    // Mark first two tasks with `v` (auto-advances cursor!)
    await tui.handleKey({ name: 'v', sequence: 'v', ctrl: false, alt: false, shift: false });
    await tui.handleKey({ name: 'v', sequence: 'v', ctrl: false, alt: false, shift: false });
    expect(tui.ui.selectedTaskIds).toEqual([t1.id, t2.id]);
    expect(tui.ui.selectedIndex).toBe(2);

    const markedFrame = stripAnsi(
      renderTui(engine.state, tui.ui, tui.getTimeline(), at(9, 5), engine.canUndo, engine.canRedo, {
        cols: 100,
        rows: 24,
      }),
    );
    expect(markedFrame).toContain('[●]');
    expect(markedFrame).toContain('2 marked');

    // Press `p` to open Group overlay; verify existing candidate (`Book taxi`) is immediately listed
    await tui.handleKey({ name: 'p', sequence: 'p', ctrl: false, alt: false, shift: false });
    expect(tui.ui.inputMode.kind).toBe('group-tasks');
    if (tui.ui.inputMode.kind === 'group-tasks') {
      const initialView = resolveGroupTasksPickerView(engine.state, tui.ui.inputMode);
      expect(initialView.rows.map((r) => (r.kind === 'existing' ? r.candidate.task.id : ''))).toContain(
        t3.id,
      );
    }

    // Type a new group name ("Vienna Prep") and press Enter -> creates new 0m wrapper sub-agenda
    for (const ch of 'Vienna Prep') {
      await tui.handleKey({ name: ch, sequence: ch, ctrl: false, alt: false, shift: false });
    }
    const overlayFrame = stripAnsi(
      renderTui(engine.state, tui.ui, tui.getTimeline(), at(9, 5), engine.canUndo, engine.canRedo, {
        cols: 100,
        rows: 24,
      }),
    );
    expect(overlayFrame).toContain('+ Create new sub-agenda: "Vienna Prep"');

    await tui.handleKey({ name: 'return', sequence: '\r', ctrl: false, alt: false, shift: false });
    expect(tui.ui.inputMode.kind).toBe('none');
    expect(tui.ui.selectedTaskIds).toEqual([]);
    expect(engine.state.nowOrder).toHaveLength(2);
    const viennaId = engine.state.nowOrder[0]!;
    expect(engine.state.tasks[viennaId]?.title).toBe('Vienna Prep');
    expect(engine.state.tasks[viennaId]?.duration).toBe(0);

    // Open Vienna Prep sub-agenda (`>`) and elevate t2 straight to top of root Agenda (`T`)
    await tui.handleKey({ name: '>', sequence: '>', ctrl: false, alt: false, shift: false });
    expect(tui.ui.subAgendaStack).toEqual([viennaId]);
    await tui.handleKey({ name: 'j', sequence: 'j', ctrl: false, alt: false, shift: false }); // select t2
    await tui.handleKey({ name: 'T', sequence: 'T', ctrl: false, alt: false, shift: true });
    expect(engine.state.nowOrder[0]).toBe(t2.id);

    // Elevate remaining t1 up one level (`U`) -> lands right after Vienna Prep in root Agenda
    await tui.handleKey({ name: 'U', sequence: 'U', ctrl: false, alt: false, shift: true });
    expect(engine.state.nowOrder).toEqual([t2.id, viennaId, t1.id, t3.id]);
  });

  it('supports Arrange mode quick-nest (→), quick-elevate (←), and root ungroup (U)', async () => {
    const { repo } = createInMemoryTaskRepo();
    const { engine } = await PersistentEngine.open(repo);
    const parent = await engine.captureThought('Main Task', at(9, 0));
    const sub = await engine.captureThought('Helper Step', at(9, 1));
    await engine.finishDump();
    await engine.acceptAllTriage();

    const tui = new TuiController(engine, '/tmp/test-arrange-nest', () => at(9, 5));

    // Move to Helper Step, enter Arrange mode (`M`), press `→` to nest into Main Task above it
    await tui.handleKey({ name: 'j', sequence: 'j', ctrl: false, alt: false, shift: false });
    await tui.handleKey({ name: 'M', sequence: 'M', ctrl: false, alt: false, shift: true });
    await tui.handleKey({ name: 'right', sequence: '\x1b[C', ctrl: false, alt: false, shift: false });

    expect(engine.state.nowOrder).toEqual([parent.id]);
    expect(
      getDirectLinkedTaskIds(engine.state.tasks[parent.id]!, Object.values(engine.state.tasks)),
    ).toEqual([sub.id]);

    // At root Agenda on Main Task, press `U` to ungroup subtasks back out
    await tui.handleKey({ name: 'U', sequence: 'U', ctrl: false, alt: false, shift: true });
    expect(engine.state.nowOrder).toEqual([parent.id, sub.id]);
  });

  it('navigates the TUI group-tasks overlay cleanly and reconciles/dismisses it on external reload', async () => {
    const { repo, tasks } = createInMemoryTaskRepo();
    const { engine } = await PersistentEngine.open(repo);
    const t1 = await engine.captureThought('Alpha', at(9, 0));
    const t2 = await engine.captureThought('Beta', at(9, 1));
    const t3 = await engine.captureThought('Gamma', at(9, 2));
    await engine.finishDump();
    await engine.acceptAllTriage();

    const tui = new TuiController(engine, '/tmp/test-group-reconcile', () => at(9, 5));
    // Mark t1 and t2, open Group overlay, navigate down to second row
    await tui.handleKey({ name: 'v', sequence: 'v', ctrl: false, alt: false, shift: false });
    await tui.handleKey({ name: 'v', sequence: 'v', ctrl: false, alt: false, shift: false });
    await tui.handleKey({ name: 'p', sequence: 'p', ctrl: false, alt: false, shift: false });
    expect(tui.ui.inputMode.kind).toBe('group-tasks');
    await tui.handleKey({ name: 'down', sequence: '\x1b[B', ctrl: false, alt: false, shift: false });

    // Externally delete t1 -> reload prunes t1 while keeping t2 in group-tasks prompt
    tasks.delete(t1.id);
    await engine.reload();
    tui.reconcileUiAfterReload(true);
    expect(tui.ui.inputMode.kind).toBe('group-tasks');
    if (tui.ui.inputMode.kind === 'group-tasks') {
      expect(tui.ui.inputMode.childTaskIds).toEqual([t2.id]);
    }

    // Externally delete remaining grouped task t2 -> reload dismisses orphaned group-tasks prompt
    tasks.delete(t2.id);
    await engine.reload();
    tui.reconcileUiAfterReload(true);
    expect(tui.ui.inputMode.kind).toBe('none');
    expect(engine.state.tasks[t3.id]).toBeDefined();
  });
});

describe('Obsidian Desktop & Mobile grouping, drag-to-group, breadcrumb elevate & settings (133)', () => {
  it('supports drag-onto-card grouping (single & batch), drag-onto-breadcrumb elevation, Group bar, and Local Menu actions', async () => {
    const vault = createInMemoryVault();
    let lastMenuActions: readonly TaskMenuAction[] = [];
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => at(9, 0),
      onShowTaskMenu: (_task, _pos, actions) => {
        lastMenuActions = actions ?? [];
      },
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');

    const t1 = (await controller.viewModel.appendThought('Project Hub ~15m', { target: 'now-after' }))!;
    const t2 = (await controller.viewModel.appendThought('Draft spec ~15m', { target: 'now-after' }))!;
    const t3 = (await controller.viewModel.appendThought('Review PR ~15m', { target: 'now-after' }))!;
    const t4 = (await controller.viewModel.appendThought('Send email ~10m', { target: 'now-after' }))!;

    const doc = new FakeDocument();
    const root = new FakeElement('div');
    const renderer = controller.mountView(root, doc);
    await flushMicrotasks();

    // 1. Toggle Arrange mode and mark t2 + t3 using touch/desktop checkbox buttons
    controller.viewModel.toggleArrangeMode();
    await flushMicrotasks();

    const markT2 = findAll(
      root,
      (el) => el.getAttribute('data-role') === 'mark-toggle' && el.getAttribute('data-task-id') === t2.id,
    )[0]!;
    expect(markT2).toBeDefined();
    markT2.dispatch('click');
    await flushMicrotasks();

    const markT3 = findAll(
      root,
      (el) => el.getAttribute('data-role') === 'mark-toggle' && el.getAttribute('data-task-id') === t3.id,
    )[0]!;
    markT3.dispatch('click');
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([t2.id, t3.id]);
    expect(findAll(root, (el) => el.getAttribute('data-action') === 'group-selected')).toHaveLength(1);

    // 2. Drag marked card t2 onto the MIDDLE of Project Hub (t1) -> batch-groups BOTH t2 and t3 into t1!
    const cards = findAll(root, (el) => el.getAttribute('data-slot-kind') === 'task');
    cards.forEach((c, idx) => {
      c.rectTop = idx * 60;
      c.rectBottom = (idx + 1) * 60;
      c.rectHeight = 60;
    });
    const cardT1 = cards.find((c) => c.getAttribute('data-task-id') === t1.id)!;
    const cardT2 = cards.find((c) => c.getAttribute('data-task-id') === t2.id)!;
    const handleT2 = findAll(cardT2, (el) => el.getAttribute('data-role') === 'drag-handle')[0]!;

    handleT2.dispatch('pointerdown', { pointerId: 10, button: 0, clientX: 12, clientY: cardT2.rectTop + 10 });
    // Drop into middle of cardT1 (rectTop=0, rectBottom=60 -> clientY=30 is exact center)
    cardT2.dispatch('pointermove', { pointerId: 10, clientX: 12, clientY: 30 });
    expect(cardT1.classList.contains('is-drop-into')).toBe(true);
    cardT2.dispatch('pointerup', { pointerId: 10, clientX: 12, clientY: 30 });
    await flushMicrotasks();

    expect(controller.engine.state.nowOrder).toEqual([t1.id, t4.id]);
    expect(
      getDirectLinkedTaskIds(
        controller.engine.state.tasks[t1.id]!,
        Object.values(controller.engine.state.tasks),
      ),
    ).toEqual([t2.id, t3.id]);
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([]);

    // 3. Open Local Menu on Project Hub (t1) -> verifies Group & Ungroup actions are exposed
    const menuBtn = findAll(
      root,
      (el) => el.getAttribute('data-action') === 'task-menu' && el.getAttribute('data-task-id') === t1.id,
    )[0]!;
    menuBtn.dispatch('click', { clientX: 100, clientY: 50 });
    expect(lastMenuActions.map((a) => a.id)).toContain('group-into-sub-agenda');
    expect(lastMenuActions.map((a) => a.id)).toContain('ungroup-subtasks');

    // 4. Open Project Hub sub-agenda and drag t2 onto the `Agenda` breadcrumb to elevate it back to root!
    await controller.viewModel.openSubAgenda(t1.id);
    await flushMicrotasks();

    const backBtn = findAll(root, (el) => el.getAttribute('data-action') === 'sub-agenda-back')[0]!;
    backBtn.rectTop = 0;
    backBtn.rectBottom = 30;
    backBtn.rectHeight = 30;
    backBtn.rectLeft = 0;
    backBtn.rectRight = 40;

    const rootCrumb = findAll(root, (el) => el.getAttribute('data-action') === 'sub-agenda-root')[0]!;
    rootCrumb.rectTop = 0;
    rootCrumb.rectBottom = 30;
    rootCrumb.rectHeight = 30;
    rootCrumb.rectLeft = 45;
    rootCrumb.rectRight = 110;

    const subCards = findAll(root, (el) => el.getAttribute('data-slot-kind') === 'task');
    subCards.forEach((c, idx) => {
      c.rectTop = 60 + idx * 60;
      c.rectBottom = 120 + idx * 60;
      c.rectHeight = 60;
    });
    const subCardT2 = subCards.find((c) => c.getAttribute('data-task-id') === t2.id)!;
    const subHandleT2 = findAll(subCardT2, (el) => el.getAttribute('data-role') === 'drag-handle')[0]!;

    subHandleT2.dispatch('pointerdown', { pointerId: 11, button: 0, clientX: 12, clientY: 75 });
    subCardT2.dispatch('pointermove', { pointerId: 11, clientX: 50, clientY: 15 });
    expect(rootCrumb.classList.contains('is-drop-elevate')).toBe(true);
    subCardT2.dispatch('pointerup', { pointerId: 11, clientX: 50, clientY: 15 });
    await flushMicrotasks();

    expect(controller.engine.state.nowOrder).toEqual([t1.id, t2.id, t4.id]);
    expect(
      getDirectLinkedTaskIds(
        controller.engine.state.tasks[t1.id]!,
        Object.values(controller.engine.state.tasks),
      ),
    ).toEqual([t3.id]);

    // 5. Open Group Bar via keyboard `p` on remaining subtask t3 -> type new sub-group and press Enter
    root.dispatch('keydown', { key: 'p' });
    await flushMicrotasks();
    const groupInput = findAll(root, (el) => el.getAttribute('data-role') === 'group-input')[0]!;
    expect(groupInput).toBeDefined();
    groupInput.value = 'Code Review';
    groupInput.dispatch('input');
    groupInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    const subChildrenAfter = getDirectLinkedTaskIds(
      controller.engine.state.tasks[t1.id]!,
      Object.values(controller.engine.state.tasks),
    );
    expect(subChildrenAfter).toHaveLength(1);
    const codeReviewId = subChildrenAfter[0]!;
    expect(controller.engine.state.tasks[codeReviewId]?.title).toBe('Code Review');
    expect(
      getDirectLinkedTaskIds(
        controller.engine.state.tasks[codeReviewId]!,
        Object.values(controller.engine.state.tasks),
      ),
    ).toEqual([t3.id]);

    renderer.dispose();
  });

  it('sanitizes mobile Agenda swipe and long-press group/elevate gesture settings', () => {
    const mobile = sanitizeMobileGestures({
      agendaSwipeRightAction: 'group',
      agendaSwipeLeftAction: 'elevate',
      agendaLongPressAction: 'group',
    });
    expect(mobile.agendaSwipeRightAction).toBe('group');
    expect(mobile.agendaSwipeLeftAction).toBe('elevate');
    expect(mobile.agendaLongPressAction).toBe('group');
  });

  it('supports Obsidian keyboard v/U/T/Esc precedence and Arrange →/← quick-nest & elevate', async () => {
    const vault = createInMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => at(9, 0),
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');

    const rootA = (await controller.viewModel.appendThought('Root A ~15m', { target: 'now-after' }))!;
    const rootB = (await controller.viewModel.appendThought('Root B ~15m', { target: 'now-after' }))!;
    const rootC = (await controller.viewModel.appendThought('Root C ~15m', { target: 'now-after' }))!;

    const doc = new FakeDocument();
    const root = new FakeElement('div');
    const renderer = controller.mountView(root, doc);
    await flushMicrotasks();

    // Enter Arrange mode (M), move down to rootB (j), press ArrowRight to quick-nest rootB into rootA
    root.dispatch('keydown', { key: 'M', shiftKey: true });
    await flushMicrotasks();
    root.dispatch('keydown', { key: 'j' });
    root.dispatch('keydown', { key: 'ArrowRight' });
    await flushMicrotasks();

    expect(controller.engine.state.nowOrder).toEqual([rootA.id, rootC.id]);
    expect(
      getDirectLinkedTaskIds(
        controller.engine.state.tasks[rootA.id]!,
        Object.values(controller.engine.state.tasks),
      ),
    ).toEqual([rootB.id]);

    // Mark rootA with `v`; first Escape clears selection while keeping Arrange mode active; second Escape exits Arrange mode
    root.dispatch('keydown', { key: 'v' });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([rootA.id]);
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(true);

    root.dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([]);
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(true);

    root.dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(false);

    // Open rootA sub-agenda and press `T` to elevate rootB to top of root Agenda
    await controller.viewModel.openSubAgenda(rootA.id);
    await flushMicrotasks();
    root.dispatch('keydown', { key: 'T', shiftKey: true });
    await flushMicrotasks();

    expect(controller.engine.state.nowOrder).toEqual([rootB.id, rootA.id, rootC.id]);

    renderer.dispose();
  });

  it('dismisses an open Obsidian Group bar cleanly if external reload deletes all target tasks', async () => {
    const vault = createInMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => at(9, 0),
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');

    const t1 = (await controller.viewModel.appendThought('Ephemeral A ~15m', { target: 'now-after' }))!;
    await controller.viewModel.appendThought('Keeper B ~15m', { target: 'now-after' });

    const doc = new FakeDocument();
    const root = new FakeElement('div');
    const renderer = controller.mountView(root, doc);
    await flushMicrotasks();

    // Open Group bar on t1
    root.dispatch('keydown', { key: 'p' });
    await flushMicrotasks();
    expect(findAll(root, (el) => el.getAttribute('data-role') === 'group-bar')).toHaveLength(1);

    // Delete t1 directly in Vault and reload -> orphaned Group bar must dismiss cleanly
    const t1File = vault.getAbstractFileByPath(controller.repository.getTaskPath(t1.id))!;
    await vault.delete(t1File);
    await controller.viewModel.reloadFromVault();
    await flushMicrotasks();

    expect(findAll(root, (el) => el.getAttribute('data-role') === 'group-bar')).toHaveLength(0);
    renderer.dispose();
  });

  it('prevents groupTasksIntoNewParent from creating a cycle when childTaskIds includes sourceParentId (141)', () => {
    const machine = new CoreStateMachine();
    const parent = machine.captureThought('Outer Parent', at(9, 0));
    const child = machine.addSubtaskToParent(parent.id, 'Inner Child', {}, at(9, 1));

    // Only sourceParentId passed -> rejected after filtering self
    expect(() =>
      machine.groupTasksIntoNewParent([parent.id], 'Loop Group', { sourceParentId: parent.id }),
    ).toThrow(/select at least one task/i);

    // Mixed [parent.id, child.id] -> filters out parent.id cleanly so no cycle is created
    const res = machine.groupTasksIntoNewParent([parent.id, child.id], 'Clean SubGroup', {
      sourceParentId: parent.id,
      timestamp: at(9, 2),
    });
    expect(res.groupedTaskIds).toEqual([child.id]);
    expect(machine.state.tasks[res.parentTaskId]?.links).not.toContain(parent.id);
    expect(machine.state.tasks[res.parentTaskId]?.links).toContain(child.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(res.parentTaskId);

    // Transitive ancestor passed with sourceParentId is allowed (forms a multi-task loop without self-links, 185)
    const outerAncestor = machine.captureThought('Root Ancestor', at(9, 3));
    machine.addExistingSubtaskToParent(outerAncestor.id, parent.id);
    const loopGroup = machine.groupTasksIntoNewParent([outerAncestor.id], 'Loop SubGroup', {
      sourceParentId: parent.id,
      timestamp: at(9, 4),
    });
    expect(loopGroup.groupedTaskIds).toEqual([outerAncestor.id]);
    expect(machine.state.tasks[loopGroup.parentTaskId]?.links).toContain(outerAncestor.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(loopGroup.parentTaskId);

    // Sub-Agenda orphan-loop preservation & loop-safe 1-level elevation (185):
    // 1. Inside container G -> [X, A, Y] where A -> B, grouping A into B places B in A's slot in G
    const containerG = machine.captureThought('Container G', at(9, 5));
    const sibX = machine.addSubtaskToParent(containerG.id, 'Sib X', {}, at(9, 6));
    const midA = machine.addSubtaskToParent(containerG.id, 'Mid A', {}, at(9, 7));
    const sibY = machine.addSubtaskToParent(containerG.id, 'Sib Y', {}, at(9, 8));
    const leafB = machine.addSubtaskToParent(midA.id, 'Leaf B', {}, at(9, 9));
    machine.groupTasksIntoParent([midA.id], leafB.id, { sourceParentId: containerG.id });
    expect(
      getDirectLinkedTaskIds(machine.state.tasks[containerG.id]!, Object.values(machine.state.tasks)),
    ).toEqual([sibX.id, leafB.id, sibY.id]);

    // 2. Elevating midA one level up out of leafB into targetParentId === midA unlinks midA from leafB without self-link
    const elevated = machine.elevateTasksFromSubAgenda([midA.id], leafB.id, {
      target: 'parent',
      targetParentId: midA.id,
    });
    expect(elevated.elevatedTaskIds).toEqual([midA.id]);
    expect(machine.state.tasks[leafB.id]?.links).not.toContain(midA.id);
    expect(machine.state.tasks[midA.id]?.links).not.toContain(midA.id);
  });
});
