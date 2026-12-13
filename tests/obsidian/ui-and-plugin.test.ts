import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildVaultPathIndex, formatTimeline } from '../../src/core/index.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  ObsidianVaultRepository,
  StreamAndStonesPluginController,
  sanitizeObsidianSettings,
  type DomClassList,
  type DomDocument,
  type DomElement,
  type DomStyle,
  type ObsidianDataAdapter,
  type ObsidianEventRef,
  type ObsidianPluginSettings,
  type ObsidianTAbstractFile,
  type ObsidianTFile,
  type ObsidianVault,
} from '../../src/obsidian/index.js';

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
  public focused = false;
  public selectionStart: number | null = null;
  public selectionEnd: number | null = null;
  public scrollTop = 0;
  public scrollHeight = 400;
  public parent: FakeElement | null = null;
  public isRootContainer = false;
  public readonly style: DomStyle = { transform: '', opacity: '' };
  private readonly classes = new Set<string>();
  private ownerDoc: FakeDocument | null = null;

  public readonly classList: DomClassList = {
    add: (...tokens: string[]) => {
      for (const token of tokens) {
        if (token.trim().length > 0) {
          this.classes.add(token.trim());
        }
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

  constructor(tagName: string, ownerDoc: FakeDocument | null = null) {
    this.tagName = tagName.toUpperCase();
    this.ownerDoc = ownerDoc;
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set className(value: string) {
    this.classes.clear();
    for (const part of value.split(/\s+/)) {
      if (part.length > 0) {
        this.classes.add(part);
      }
    }
  }

  get firstChild(): DomElement | null {
    return this.children[0] ?? null;
  }

  get parentElement(): DomElement | null {
    return this.parent;
  }

  remove(): void {
    if (this.parent) {
      this.parent.removeChild(this);
    }
  }

  get isConnected(): boolean {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.isRootContainer) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  appendChild<T extends DomElement>(node: T): T {
    const child = node as unknown as FakeElement;
    child.parent = this;
    this.children.push(child);
    return node;
  }

  removeChild<T extends DomElement>(child: T): T {
    const target = child as unknown as FakeElement;
    const idx = this.children.indexOf(target);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      target.parent = null;
      if (this.ownerDoc && this.ownerDoc.activeElement && target.contains(this.ownerDoc.activeElement)) {
        this.ownerDoc.activeElement = null;
      }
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
    if (!list) {
      return;
    }
    this.listeners.set(
      type,
      list.filter((fn) => fn !== listener),
    );
  }

  focus(): void {
    // Mirror real browser/Electron behavior: focusing a detached node is a no-op!
    if (!this.isConnected) {
      return;
    }
    this.focused = true;
    if (this.ownerDoc) {
      this.ownerDoc.activeElement = this;
    }
    this.dispatch('focus');
  }

  blur(): void {
    this.focused = false;
    if (this.ownerDoc?.activeElement === this) {
      this.ownerDoc.activeElement = null;
    }
    this.dispatch('blur');
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  contains(other: DomElement | null): boolean {
    if (!other) {
      return false;
    }
    if (other === this) {
      return true;
    }
    for (const child of this.children) {
      if (child.contains(other)) {
        return true;
      }
    }
    return false;
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const ev = {
      target: this,
      preventDefault: () => {},
      stopPropagation: () => {},
      ...event,
    };
    const handlers = [...(this.listeners.get(type) ?? [])];
    for (const handler of handlers) {
      handler(ev);
    }
  }

  queryAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const matches: FakeElement[] = [];
    const visit = (node: FakeElement): void => {
      if (predicate(node)) {
        matches.push(node);
      }
      for (const child of node.children) {
        visit(child);
      }
    };
    visit(this);
    return matches;
  }

  queryOne(predicate: (el: FakeElement) => boolean): FakeElement {
    const found = this.queryAll(predicate)[0];
    if (!found) {
      throw new Error('Expected matching FakeElement but none was found.');
    }
    return found;
  }

  byRole(role: string): FakeElement {
    return this.queryOne((el) => el.getAttribute('data-role') === role);
  }

  byAction(action: string, taskId?: string): FakeElement {
    return this.queryOne(
      (el) =>
        el.getAttribute('data-action') === action &&
        (taskId === undefined || el.getAttribute('data-task-id') === taskId),
    );
  }
}

class FakeDocument implements DomDocument {
  public activeElement: DomElement | null = null;

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, this);
  }
}

class InMemoryVault implements ObsidianVault {
  public readonly files = new Map<string, string>();
  public readonly folders = new Set<string>();
  public readonly rawAdapterFiles = new Map<string, string>();
  private listeners: Array<{ id: number; name: string; callback: (...args: any[]) => void }> = [];
  private nextRefId = 1;

  public readonly adapter: ObsidianDataAdapter = {
    exists: async (path) => this.rawAdapterFiles.has(path) || this.files.has(path),
    read: async (path) => {
      const value = this.rawAdapterFiles.get(path) ?? this.files.get(path);
      if (value === undefined) {
        throw new Error(`ENOENT: ${path}`);
      }
      return value;
    },
    write: async (path, data) => {
      this.rawAdapterFiles.set(path, data);
    },
  };

  private makeTFile(path: string): ObsidianTFile {
    const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path;
    const dot = name.lastIndexOf('.');
    return {
      path,
      name,
      extension: dot === -1 ? '' : name.slice(dot + 1),
      basename: dot === -1 ? name : name.slice(0, dot),
    };
  }

  private emit(name: string, ...args: any[]): void {
    for (const listener of [...this.listeners]) {
      if (listener.name === name) {
        listener.callback(...args);
      }
    }
  }

  getMarkdownFiles(): ObsidianTFile[] {
    return Array.from(this.files.keys())
      .filter((p) => p.endsWith('.md'))
      .map((p) => this.makeTFile(p));
  }

  getAbstractFileByPath(path: string): ObsidianTAbstractFile | null {
    if (this.files.has(path)) {
      return this.makeTFile(path);
    }
    if (this.folders.has(path)) {
      const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path;
      return { path, name };
    }
    return null;
  }

  async read(file: ObsidianTFile): Promise<string> {
    const content = this.files.get(file.path);
    if (content === undefined) {
      throw new Error(`Missing file: ${file.path}`);
    }
    return content;
  }

  async create(path: string, data: string): Promise<ObsidianTFile> {
    this.files.set(path, data);
    const tfile = this.makeTFile(path);
    this.emit('create', tfile);
    return tfile;
  }

  async modify(file: ObsidianTFile, data: string): Promise<void> {
    this.files.set(file.path, data);
    this.emit('modify', file);
  }

  async delete(file: ObsidianTAbstractFile): Promise<void> {
    this.files.delete(file.path);
    this.emit('delete', file);
  }

  async createFolder(path: string): Promise<void> {
    this.folders.add(path);
  }

  on(name: any, callback: (...args: any[]) => void): ObsidianEventRef {
    const id = this.nextRefId++;
    this.listeners.push({ id, name, callback });
    return { id };
  }

  offref(ref: ObsidianEventRef): void {
    this.listeners = this.listeners.filter((entry) => entry.id !== ref.id);
  }

  get activeListenerCount(): number {
    return this.listeners.length;
  }
}

describe('Obsidian Settings Sanitization & Nested Folder Creation', () => {
  it('sanitizes and clamps settings safely', () => {
    expect(sanitizeObsidianSettings(null)).toEqual(DEFAULT_OBSIDIAN_SETTINGS);
    expect(
      sanitizeObsidianSettings({
        tasksFolder: '  /Projects/StreamAndStones/ ',
        tickIntervalMs: 100,
        swipeThresholdPx: 999,
      }),
    ).toEqual({
      ...DEFAULT_OBSIDIAN_SETTINGS,
      tasksFolder: 'Projects/StreamAndStones',
      tickIntervalMs: 1_000,
      swipeThresholdPx: 300,
      mobile: {
        ...DEFAULT_OBSIDIAN_SETTINGS.mobile,
        swipeThresholdPx: 300,
      },
    });
  });

  it('creates nested tasksFolder segments step-by-step without subfolders for now/later', async () => {
    const vault = new InMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'Work/Area/Tasks');
    await repo.saveTask({
      id: '2026-11-19-1723-nest-task',
      title: 'Nested Task',
      status: 'todo',
      anchored: false,
      duration: 30,
      links: [],
      body: '# Nested Task\n',
    });

    expect(vault.folders.has('Work')).toBe(true);
    expect(vault.folders.has('Work/Area')).toBe(true);
    expect(vault.folders.has('Work/Area/Tasks')).toBe(true);
    expect(vault.files.has('Work/Area/Tasks/2026-11-19-1723-nest-task.md')).toBe(true);
  });
});

describe('StreamAndStonesViewRenderer & StreamAndStonesPluginController — end-to-end UI', () => {
  it('drives Brain Dump, Pointer Swipe Triage, Stone anchoring, Ghost materialization, Later drawer, and Note open', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const openedPaths: string[] = [];
    let savedSettings: ObsidianPluginSettings | null = null;
    let currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 5_000,
        swipeThresholdPx: 60,
      }),
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => currentTime,
      openTaskFile: (path) => {
        openedPaths.push(path);
      },
      idGenerator: () => `2026-11-19-1723-ui0${++seq}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    // Phase 1: Brain Dump — type 4 thoughts and press Enter, then "done"
    const submitThought = async (text: string): Promise<void> => {
      const input = container.byRole('dump-input');
      input.value = text;
      input.dispatch('input');
      input.dispatch('keydown', { key: 'Enter' });
      await flushMicrotasks();
    };

    await submitThought('Task A');
    await submitThought('Meeting');
    await submitThought('Task B');
    await submitThought('Later Idea');
    expect(container.byRole('dump-queue-count').textContent).toContain('4');

    await submitThought('done');
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // Phase 2: Real pointer swipe gesture on Triage card
    const dragCard = async (dx: number, expectClass?: string): Promise<void> => {
      const card = container.byRole('triage-card');
      card.dispatch('pointerdown', { pointerId: 1, clientX: 200, clientY: 100, button: 0 });
      card.dispatch('pointermove', { pointerId: 1, clientX: 200 + dx, clientY: 100 });
      if (expectClass) {
        expect(card.classList.contains(expectClass)).toBe(true);
      }
      card.dispatch('pointerup', { pointerId: 1, clientX: 200 + dx, clientY: 100 });
      await flushMicrotasks();
    };

    // Short drag below threshold (60px) snaps back without committing
    await dragCard(30);
    expect(controller.viewModel.getSnapshot().triageCount).toBe(4);

    // Swipe right -> Now (Task A, Meeting, Task B)
    await dragCard(90, 'swipe-now');
    await dragCard(85, 'swipe-now');
    await dragCard(80, 'swipe-now');
    // Swipe left -> Later (Later Idea)
    await dragCard(-95, 'swipe-later');

    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    expect(controller.viewModel.getSnapshot().laterTasks).toHaveLength(1);

    // Phase 3: Clicking toggle-anchor immediately anchors "Meeting" at its current position (17:53),
    // and clicking its time badge opens the inline reschedule editor to move it to 18:00.
    const meetingId = '2026-11-19-1723-ui02-item';
    container.byAction('toggle-anchor', meetingId).dispatch('click');
    await flushMicrotasks();
    expect(controller.engine.state.tasks[meetingId]?.anchored).toBe(true);
    expect(controller.engine.state.tasks[meetingId]?.due).toBe('2026-11-19T17:53:00');

    container.byAction('reschedule-anchor', meetingId).dispatch('click');
    const anchorInput = container.byRole('anchor-input');
    expect(doc.activeElement).toBe(anchorInput);
    anchorInput.value = '18:00';
    anchorInput.dispatch('input');
    anchorInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    expect(formatTimeline(controller.engine.getTimeline(currentTime))).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [GHOST] Ghost (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );

    // Clicking the Ghost card opens inline materialization form -> creates 7m task
    const ghostCard = container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost');
    ghostCard.dispatch('click');
    const ghostInput = container.byRole('ghost-input');
    ghostInput.value = 'Gyors email';
    ghostInput.dispatch('input');
    ghostInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    expect(formatTimeline(controller.engine.getTimeline(currentTime))).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [TASK] Gyors email (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );

    // Clicking task title triggers openTaskFile with flat Vault path
    container.byAction('open-task', meetingId).dispatch('click');
    await flushMicrotasks();
    expect(openedPaths).toEqual([`Tasks/${meetingId}.md`]);

    // Inline Rename & Duration Step + Undo
    const taskAId = '2026-11-19-1723-ui01-item';
    container.byAction('start-rename', taskAId).dispatch('click');
    const renameInput = container.byRole('rename-input');
    renameInput.value = 'Task A (updated)';
    renameInput.dispatch('input');
    renameInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[taskAId]?.title).toBe('Task A (updated)');

    container.byAction('dur-up', taskAId).dispatch('click');
    await flushMicrotasks();
    expect(controller.engine.state.tasks[taskAId]?.duration).toBe(45);

    container.byAction('undo').dispatch('click');
    await flushMicrotasks();
    expect(controller.engine.state.tasks[taskAId]?.duration).toBe(30);

    // Open Later drawer and promote deferred item back to Now
    container.byAction('toggle-later').dispatch('click');
    const laterId = '2026-11-19-1723-ui04-item';
    container.byAction('promote', laterId).dispatch('click');
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().laterTasks).toEqual([]);

    // Update settings (swipeThresholdPx) persists cleanly
    await controller.updateSettings({ swipeThresholdPx: 100 });
    expect(savedSettings?.swipeThresholdPx).toBe(100);

    controller.unload();
    expect(vault.activeListenerCount).toBe(0);
    expect(container.children).toHaveLength(0);
  });

  it('ticks clock on interval and cleanly rebinds mounted views when tasksFolder changes', async () => {
    vi.useFakeTimers();
    try {
      const vault = new InMemoryVault();
      const doc = new FakeDocument();
      const container = new FakeElement('div');
      let currentTime = at(17, 23);

      await vault.create(
        'FolderA/2026-11-19-1723-aaaa-stone.md',
        [
          '---',
          'id: "2026-11-19-1723-aaaa-stone"',
          'title: "Alpha Stone"',
          'status: todo',
          'anchored: true',
          'due: "2026-11-19T17:30:00"',
          'duration: 20',
          'links: []',
          '---',
          '',
          '# Alpha Stone',
          '',
        ].join('\n'),
      );
      await vault.adapter.write(
        'FolderA/.stream-and-stones.json',
        JSON.stringify({
          version: 1,
          phase: 'agenda',
          triageQueue: [],
          nowOrder: ['2026-11-19-1723-aaaa-stone'],
          laterOrder: [],
        }),
      );

      await vault.create(
        'FolderB/2026-11-19-1723-bbbb-beta.md',
        [
          '---',
          'id: "2026-11-19-1723-bbbb-beta"',
          'title: "Beta Liquid"',
          'status: todo',
          'anchored: false',
          'duration: 15',
          'links: []',
          '---',
          '',
          '# Beta Liquid',
          '',
        ].join('\n'),
      );
      await vault.adapter.write(
        'FolderB/.stream-and-stones.json',
        JSON.stringify({
          version: 1,
          phase: 'agenda',
          triageQueue: [],
          nowOrder: ['2026-11-19-1723-bbbb-beta'],
          laterOrder: [],
        }),
      );

      const controller = new StreamAndStonesPluginController({
        vault,
        loadSettings: async () => ({ tasksFolder: 'FolderA', tickIntervalMs: 1_000 }),
        saveSettings: async () => {},
        nowFn: () => currentTime,
      });

      await controller.load();
      controller.mountView(container, doc);

      expect(container.byRole('clock').textContent).toBe('17:23');
      expect(container.byAction('open-task', '2026-11-19-1723-aaaa-stone').textContent).toBe(
        'Alpha Stone',
      );

      // Clock advances past 17:30 -> timer tick updates UI & pushes overdue Stone to 17:40
      currentTime = at(17, 40);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(container.byRole('clock').textContent).toBe('17:40');
      expect(container.byRole('slot-time').textContent).toBe('17:40');

      // Reconfigure tasksFolder -> disposes old sync watcher, loads FolderB, rebinds mounted view
      await controller.updateSettings({ tasksFolder: 'FolderB' });
      expect(vault.activeListenerCount).toBe(4);
      expect(container.byAction('open-task', '2026-11-19-1723-bbbb-beta').textContent).toBe(
        'Beta Liquid',
      );

      controller.unload();
      expect(vault.activeListenerCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('defers VaultSyncController until onLayoutReady and catches late-indexed files silently', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div');
    let layoutReadyCb: (() => void) | null = null;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      onLayoutReady: (cb) => {
        layoutReadyCb = cb;
      },
    });

    await controller.load();
    controller.mountView(container, doc);

    // Before layout is ready, no vault watchers are registered (avoids startup create storms)
    expect(vault.activeListenerCount).toBe(0);
    expect(controller.viewModel.getSnapshot().timeline).toHaveLength(0);

    // Simulate Obsidian finishing vault indexing before layout ready fires
    await vault.create(
      'Tasks/2026-11-19-1723-cold-task.md',
      [
        '---',
        'id: "2026-11-19-1723-cold-task"',
        'title: "Cold start task"',
        'status: todo',
        'anchored: false',
        'duration: 25',
        'links: []',
        '---',
        '',
        '# Cold start task',
        '',
      ].join('\n'),
    );
    await vault.adapter.write(
      'Tasks/.stream-and-stones.json',
      JSON.stringify({
        version: 1,
        phase: 'agenda',
        triageQueue: [],
        nowOrder: ['2026-11-19-1723-cold-task'],
        laterOrder: [],
      }),
    );

    // Fire onLayoutReady -> attaches watchers and silently catches up cold-start tasks
    expect(layoutReadyCb).not.toBeNull();
    layoutReadyCb!();
    await flushMicrotasks();

    expect(vault.activeListenerCount).toBe(4);
    const snap = controller.viewModel.getSnapshot();
    expect(snap.phase).toBe('agenda');
    expect(snap.timeline).toHaveLength(1);
    expect(snap.statusMessage).toBeNull();

    controller.unload();
    expect(vault.activeListenerCount).toBe(0);
  });

  it('supports a complete keyboard-first workflow across all phases without stealing focus on background ticks', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const openedPaths: string[] = [];
    let currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      openTaskFile: (path) => {
        openedPaths.push(path);
      },
      idGenerator: () => `2026-11-19-1723-kb0${++seq}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    const press = async (key: string, mods: Record<string, unknown> = {}): Promise<void> => {
      container.dispatch('keydown', { key, target: container, ...mods });
      await flushMicrotasks();
    };

    // Phase 1: Dump input auto-focuses; Ctrl+u clears; Enter captures; Tab (or Esc -> 2) transitions to Triage
    const dumpFirst = container.byRole('dump-input');
    expect(doc.activeElement).toBe(dumpFirst);
    dumpFirst.value = 'Mistyped';
    dumpFirst.dispatch('input');
    dumpFirst.dispatch('keydown', { key: 'u', ctrlKey: true });
    expect(dumpFirst.value).toBe('');

    for (const title of ['Task Alpha', 'Standup', 'Task Beta', 'Someday Idea']) {
      const inp = container.byRole('dump-input');
      inp.value = title;
      inp.dispatch('input');
      inp.dispatch('keydown', { key: 'Enter' });
      await flushMicrotasks();
    }
    // Esc exits Dump input into Normal mode (keeping dump view active so 2/3/L/? work)
    container.byRole('dump-input').dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('dump');
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('normal');
    expect(doc.activeElement).not.toBe(container.byRole('dump-input'));

    // Pressing '2' in Dump Normal mode switches directly to Triage
    await press('2');
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // Phase 2: Triage keyboard shortcuts (l = Now, h = Later, a = quick append, A = Accept All)
    await press('l'); // Task Alpha -> Now
    await press('l'); // Standup -> Now
    await press('l'); // Task Beta -> Now
    await press('h'); // Someday Idea -> Later (transitions to Agenda)
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // Phase 3: Agenda Vim navigation + Stone anchor at current position ('s') + Reschedule ('S') + Ghost materialize
    await press('j'); // select Standup (index 1, at 17:53 - 18:23)
    await press('s'); // immediately anchors Standup at its current timeline position (17:53, NOT now 17:23)
    expect(controller.engine.state.tasks['2026-11-19-1723-kb02-item']?.anchored).toBe(true);
    expect(controller.engine.state.tasks['2026-11-19-1723-kb02-item']?.due).toBe(
      '2026-11-19T17:53:00',
    );
    await press('S'); // open inline Stone reschedule input (must be connected & focused!)
    const anchorInput = container.byRole('anchor-input');
    expect(doc.activeElement).toBe(anchorInput);
    anchorInput.value = '18:00';
    anchorInput.dispatch('input');
    anchorInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    // Timeline: Task Alpha (0), Ghost 7m (1), Stone Standup (2), Task Beta (3)
    // Selection follows Standup (index 2); move up with 'k' to Ghost (index 1) and press Enter
    await press('k');
    await press('Enter');
    const ghostInput = container.byRole('ghost-input');
    expect(doc.activeElement).toBe(ghostInput);
    ghostInput.value = 'Inbox zero';
    ghostInput.dispatch('input');
    ghostInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    expect(formatTimeline(controller.engine.getTimeline(currentTime))).toBe(
      [
        '17:23 - 17:53 [TASK] Task Alpha (30m)',
        '17:53 - 18:00 [TASK] Inbox zero (7m)',
        '18:00 - 18:30 [TASK] [STONE] Standup (30m)',
        '18:30 - 19:00 [TASK] Task Beta (30m)',
      ].join('\n'),
    );

    // Jump to top ('g'), step duration up ('+'), rename ('r'), open note ('o')
    await press('g');
    await press('+');
    expect(controller.engine.state.tasks['2026-11-19-1723-kb01-item']?.duration).toBe(45);

    await press('u'); // Undo duration step back to 30m
    expect(controller.engine.state.tasks['2026-11-19-1723-kb01-item']?.duration).toBe(30);

    await press('r', { ctrlKey: true }); // Redo back to 45m
    expect(controller.engine.state.tasks['2026-11-19-1723-kb01-item']?.duration).toBe(45);

    await press('o');
    expect(openedPaths).toEqual(['Tasks/2026-11-19-1723-kb01-item.md']);

    // Toggle Later drawer ('L'), promote with 'l', close with 'Escape'
    await press('L');
    expect(container.byRole('later-drawer')).toBeTruthy();
    await press('l');
    expect(controller.viewModel.getSnapshot().laterTasks).toHaveLength(0);
    await press('Escape');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'later-drawer')).toHaveLength(0);

    // Toggle shortcuts overlay ('?') and dismiss with 'Escape'
    await press('?');
    expect(container.byRole('help-overlay')).toBeTruthy();
    await press('Escape');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'help-overlay')).toHaveLength(0);

    // Background clock tick MUST NOT steal focus from another Obsidian pane
    const externalNoteInput = new FakeElement('textarea', doc);
    externalNoteInput.isRootContainer = true;
    externalNoteInput.focus();
    expect(doc.activeElement).toBe(externalNoteInput);

    currentTime = at(17, 25);
    controller.viewModel.tick();
    expect(doc.activeElement).toBe(externalNoteInput);

    controller.unload();
  });

  it('optimizes mobile & desktop performance: skips same-minute ticks, updates selection in-place, defers mid-swipe renders, and caches parsed Vault files', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let currentTime = at(17, 23);
    let visible = true;
    let seq = 0;

    // Spy on cachedRead to verify ObsidianVaultRepository prefers mobile-fast cachedRead
    const cachedReadCalls: string[] = [];
    (vault as ObsidianVault).cachedRead = async (file) => {
      cachedReadCalls.push(file.path);
      return vault.read(file);
    };

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 5_000 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      isVisible: () => visible,
      idGenerator: () => `2026-11-19-1723-pf0${++seq}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    // Seed 3 tasks into Triage
    for (const title of ['Alpha Task', 'Beta Meeting', 'Gamma Task']) {
      await controller.viewModel.submitDumpLine(title);
    }
    await controller.viewModel.finishDump();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // 1. Mid-swipe drag defers background ticks so card DOM is never destroyed under the finger
    const triageCard = container.byRole('triage-card');

    // Touch pointer starting inside the outer 24px edge deadzone must NOT hijack Obsidian mobile sidebar swipe
    triageCard.dispatch('pointerdown', {
      pointerId: 6,
      clientX: 12,
      clientY: 50,
      button: 0,
      pointerType: 'touch',
    });
    triageCard.dispatch('pointermove', {
      pointerId: 6,
      clientX: 140,
      clientY: 50,
      pointerType: 'touch',
    });
    expect(triageCard.style.transform).toBe('');
    expect(triageCard.classList.contains('is-dragging')).toBe(false);

    triageCard.dispatch('pointerdown', { pointerId: 7, clientX: 100, clientY: 50, button: 0 });
    triageCard.dispatch('pointermove', { pointerId: 7, clientX: 190, clientY: 50 });
    expect(triageCard.style.transform).toContain('translate3d(90px, 0, 0)');
    expect(triageCard.classList.contains('swipe-now')).toBe(true);

    // Advance minute while dragging -> DOM root must NOT be rebuilt mid-drag
    const rootBeforeTick = container.children[0];
    currentTime = at(17, 24);
    controller.viewModel.tick();
    expect(container.children[0]).toBe(rootBeforeTick);

    // Cancel drag -> deferred tick flushes cleanly
    triageCard.dispatch('pointercancel', { pointerId: 7, clientX: 190, clientY: 50 });
    expect(container.byRole('clock').textContent).toBe('17:24');

    // Move all 3 tasks into Agenda
    await controller.viewModel.acceptAllTriage();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // 2. Minute-boundary tick guard: ticking within the same minute emits 0 times
    let emitCount = 0;
    const unsub = controller.viewModel.subscribe(() => {
      emitCount++;
    });
    emitCount = 0; // reset after initial subscribe call

    // Same minute (17:24:15, 17:24:30, 17:24:59) -> 0 emissions!
    currentTime = new Date(2026, 10, 19, 17, 24, 15, 0);
    controller.viewModel.tick();
    currentTime = new Date(2026, 10, 19, 17, 24, 59, 0);
    controller.viewModel.tick();
    expect(emitCount).toBe(0);

    // Next minute (17:25:00) -> emits once!
    currentTime = at(17, 25);
    controller.viewModel.tick();
    expect(emitCount).toBe(1);

    // Hidden mobile tab skips tickNow check via isVisible on interval, resumes via tickNow
    visible = false;
    currentTime = at(17, 26);
    controller.tickNow();
    expect(emitCount).toBe(2);
    unsub();

    // 3. In-place selection navigation ('j' / 'k' / 'G' / 'g') reuses exact DOM nodes (0 teardown)
    const agendaRoot = container.children[0];
    const cards = container.queryAll((el) => el.getAttribute('data-slot-kind') === 'task');
    expect(cards).toHaveLength(3);
    expect(cards[0]!.getAttribute('data-selected')).toBe('true');

    container.dispatch('keydown', { key: 'j', target: container });
    expect(container.children[0]).toBe(agendaRoot); // NO DOM rebuild!
    expect(cards[0]!.getAttribute('data-selected')).toBe('false');
    expect(cards[1]!.getAttribute('data-selected')).toBe('true');

    // 3b. Routine Agenda minute tick patches clock & slot timestamps IN-PLACE (zero DOM teardown!)
    currentTime = at(17, 27);
    controller.viewModel.tick();
    expect(container.children[0]).toBe(agendaRoot);
    expect(container.queryAll((el) => el.getAttribute('data-slot-kind') === 'task')[0]).toBe(
      cards[0],
    );
    expect(container.byRole('clock').textContent).toBe('17:27');
    expect(cards[0]!.byRole('slot-time').textContent).toBe('17:27');
    expect(cards[1]!.byRole('slot-time').textContent).toBe('17:57');

    // 4. Desktop search ('/') + 'n' jump + Stone reschedule ('S')
    container.dispatch('keydown', { key: '/', target: container });
    const searchInput = container.byRole('search-input');
    searchInput.value = 'gamma';
    searchInput.dispatch('input');
    searchInput.dispatch('keydown', { key: 'Enter' });
    expect(
      container
        .queryAll((el) => el.getAttribute('data-slot-kind') === 'task')[2]!
        .getAttribute('data-selected'),
    ).toBe('true');

    // Reschedule via 'S'
    container.dispatch('keydown', { key: 'S', target: container });
    const anchorInput = container.byRole('anchor-input');
    anchorInput.value = '19:00';
    anchorInput.dispatch('input');
    anchorInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks['2026-11-19-1723-pf03-item']?.due).toBe(
      '2026-11-19T19:00:00',
    );

    // 4b. When a minute tick shrinks a Ghost gap duration (17:27->17:28 shrinks the 33m Ghost to 32m),
    // the renderer patches the Ghost label & duration badge in-place (zero DOM teardown / scroll reset),
    // and rebuilds cleanly once the Ghost vanishes completely
    const rootWithGhost = container.children[0];
    expect(container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost').byRole('slot-duration').textContent).toBe('33m');
    currentTime = at(17, 28);
    controller.viewModel.tick();
    expect(container.children[0]).toBe(rootWithGhost);
    expect(container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost').byRole('ghost-label').textContent).toBe('32m gap');
    expect(container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost').byRole('slot-duration').textContent).toBe('32m');
    currentTime = at(18, 30);
    controller.viewModel.tick();
    expect(container.children[0]).not.toBe(rootWithGhost);
    expect(container.queryAll((el) => el.getAttribute('data-slot-kind') === 'ghost')).toHaveLength(0);

    // 5. Vault reload uses cachedRead in parallel and returns all tasks cleanly
    cachedReadCalls.length = 0;
    await controller.reloadFromVault();
    expect(cachedReadCalls.length).toBe(3);

    controller.unload();
  });

  it('supports keyboard-first rename (r) and open note (o) in Triage and Later drawer', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const openedPaths: string[] = [];
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      openTaskFile: (path) => {
        openedPaths.push(path);
      },
      idGenerator: () => `2026-11-19-1723-tr0${++seq}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    await controller.viewModel.submitDumpLine('Rough Triage Title');
    await controller.viewModel.submitDumpLine('Deferred Idea');
    await controller.viewModel.finishDump();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    const press = async (key: string): Promise<void> => {
      container.dispatch('keydown', { key, target: container });
      await flushMicrotasks();
    };

    // Rename active Triage card via 'r'
    await press('r');
    const triageRenameInput = container.byRole('rename-input');
    expect(triageRenameInput.isConnected).toBe(true);
    expect(doc.activeElement).toBe(triageRenameInput);
    triageRenameInput.value = 'Polished Triage Title';
    triageRenameInput.dispatch('input');
    triageRenameInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks['2026-11-19-1723-tr01-item']?.title).toBe(
      'Polished Triage Title',
    );
    expect(container.byRole('triage-title').textContent).toBe('Polished Triage Title');

    // Open active Triage card note via 'o'
    await press('o');
    expect(openedPaths).toEqual(['Tasks/2026-11-19-1723-tr01-item.md']);

    // Route first to Now, second to Later -> open Later drawer -> rename via 'r'
    await press('l');
    await press('h');
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    await press('L');
    await press('r');
    const laterRenameInput = container.byRole('rename-input');
    expect(laterRenameInput.isConnected).toBe(true);
    expect(doc.activeElement).toBe(laterRenameInput);
    laterRenameInput.value = 'Refined Later Idea';
    laterRenameInput.dispatch('input');
    laterRenameInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks['2026-11-19-1723-tr02-item']?.title).toBe(
      'Refined Later Idea',
    );

    controller.unload();
  });

  it('never unmounts or loses focus on Brain Dump or inline inputs across submits, clock ticks, and unchanged VaultSync echoes', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let currentTime = new Date(2026, 10, 21, 23, 40, 0, 0);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      idGenerator: () => `2026-11-21-2340-fc0${++seq}-item`,
    });

    await controller.load();
    const renderer = controller.mountView(container, doc);

    // 1. Dump input is connected and focused immediately
    const dumpInput = container.byRole('dump-input');
    expect(dumpInput.isConnected).toBe(true);
    expect(doc.activeElement).toBe(dumpInput);

    // 2. Submitting thoughts updates Phase 1 in-place: the EXACT SAME <input> DOM node stays mounted & focused
    dumpInput.value = 'First late task';
    dumpInput.dispatch('input');
    dumpInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(container.byRole('dump-input')).toBe(dumpInput);
    expect(doc.activeElement).toBe(dumpInput);

    dumpInput.value = 'Second midnight task';
    dumpInput.dispatch('input');
    dumpInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(container.byRole('dump-input')).toBe(dumpInput);
    expect(doc.activeElement).toBe(dumpInput);

    // 3. Typing a partial draft + minute rollover clock tick MUST NOT unmount dumpInput or drop cursor/draft
    dumpInput.value = 'Work in progress idea';
    dumpInput.dispatch('input');
    dumpInput.setSelectionRange(7, 7);
    currentTime = new Date(2026, 10, 21, 23, 41, 0, 0);
    controller.viewModel.tick();

    expect(container.byRole('dump-input')).toBe(dumpInput);
    expect(dumpInput.value).toBe('Work in progress idea');
    expect(doc.activeElement).toBe(dumpInput);
    expect(container.byRole('clock').textContent).toBe('23:41');

    // 4. Silent unchanged VaultSync reload (e.g. delayed OS FS watcher echo) MUST NOT unmount dumpInput or lose focus
    await controller.viewModel.reloadFromVault({ silentIfUnchanged: true });
    expect(container.byRole('dump-input')).toBe(dumpInput);
    expect(doc.activeElement).toBe(dumpInput);

    // 5. Move to Agenda and verify inline quick-append ('a') focuses AFTER attachment and survives minute ticks
    dumpInput.dispatch('keydown', { key: 'Tab' });
    await flushMicrotasks();
    await controller.viewModel.acceptAllTriage();

    container.dispatch('keydown', { key: 'a', target: container });
    const appendInput = container.byRole('append-input');
    expect(appendInput.isConnected).toBe(true);
    expect(doc.activeElement).toBe(appendInput);

    appendInput.value = 'Half-typed append';
    appendInput.dispatch('input');
    currentTime = new Date(2026, 10, 21, 23, 42, 0, 0);
    controller.viewModel.tick();
    expect(container.byRole('append-input')).toBe(appendInput);
    expect(doc.activeElement).toBe(appendInput);
    expect(container.byRole('clock').textContent).toBe('23:42');

    // Cancel append & verify anchoring second task (00:12 next day!) binds to 2026-11-22T00:12:00, not now!
    appendInput.dispatch('keydown', { key: 'Escape' });
    container.dispatch('keydown', { key: 'j', target: container });
    container.dispatch('keydown', { key: 's', target: container });
    await flushMicrotasks();

    const secondTask = controller.engine.state.tasks['2026-11-21-2340-fc02-item']!;
    expect(secondTask.anchored).toBe(true);
    expect(secondTask.due).toBe('2026-11-22T00:12:00');

    // focusPrimary() restores dump input focus cleanly when switching back to Dump tab
    await controller.viewModel.setPhase('dump');
    doc.activeElement = null;
    renderer.focusPrimary();
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    // Direct phase switching from Brain Dump without typing "done":
    // 1) Alt+3 jumps straight to Agenda while typing (even with macOS Digit3 code)
    const dumpEl = container.byRole('dump-input');
    dumpEl.value = 'Keep this draft';
    dumpEl.dispatch('input');
    dumpEl.dispatch('keydown', { key: '£', code: 'Digit3', altKey: true });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // 2) Tab cycles Agenda -> Dump (restoring draft & focus), Shift+Tab cycles Dump -> Agenda
    container.dispatch('keydown', { key: 'Tab', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('dump');
    expect(container.byRole('dump-input').value).toBe('Keep this draft');
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    container.byRole('dump-input').dispatch('keydown', { key: 'Tab', shiftKey: true });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // 3) Alt+1 returns to Dump; Esc enters Normal mode (preserving draft); 'i' re-focuses Dump input
    container.dispatch('keydown', { key: '1', altKey: true, target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('dump');
    container.byRole('dump-input').dispatch('keydown', { key: 'Escape' });
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('normal');
    expect(container.byRole('dump-input').value).toBe('Keep this draft');
    container.dispatch('keydown', { key: 'i', target: container });
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('insert');
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    // 4) Brain Dump stays ultra-minimal: NEVER accumulates a list below the centered input,
    //    and Undo/Redo + empty Enter NEVER unmount dump-input or drop focus!
    const persistentDump = container.byRole('dump-input');
    expect(container.queryAll((el) => el.classList.contains('sns-quiet-list'))).toHaveLength(0);
    persistentDump.value = '   ';
    persistentDump.dispatch('input');
    persistentDump.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(container.byRole('dump-input')).toBe(persistentDump);

    persistentDump.value = 'Minimal thought';
    persistentDump.dispatch('input');
    persistentDump.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(container.queryAll((el) => el.classList.contains('sns-quiet-list'))).toHaveLength(0);
    expect(container.byRole('dump-input')).toBe(persistentDump);
    expect(doc.activeElement).toBe(persistentDump);

    // Undo & Redo while in Dump MUST NOT rebuild the DOM or unmount dump-input
    await controller.viewModel.undo();
    expect(container.byRole('dump-input')).toBe(persistentDump);
    await controller.viewModel.redo();
    expect(container.byRole('dump-input')).toBe(persistentDump);

    // 5) Contextual quick-add ('a'): next in Triage, directly below cursor in Agenda, and inline editor survives external VaultSync!
    persistentDump.value = 'Second triage item';
    persistentDump.dispatch('input');
    persistentDump.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    persistentDump.dispatch('keydown', { key: 'Tab' }); // -> Triage (Minimal thought, Second triage item)
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    container.dispatch('keydown', { key: 'a', target: container });
    const triageAppend = container.byRole('append-input');
    expect(doc.activeElement).toBe(triageAppend);
    triageAppend.value = 'Inserted Next in Triage';
    triageAppend.dispatch('input');
    // Simulate external Vault file creation while typing in append-input -> MUST NOT unmount append-input!
    await vault.create(
      'Tasks/2026-11-21-2345-ext1-external.md',
      [
        '---',
        'id: "2026-11-21-2345-ext1-external"',
        'title: "External Sync Note"',
        'status: todo',
        'anchored: false',
        'duration: 15',
        'links: []',
        '---',
        '',
        '# External Sync Note',
        '',
      ].join('\n'),
    );
    await controller.viewModel.reloadFromVault({ silentIfUnchanged: true });
    expect(container.byRole('append-input')).toBe(triageAppend);
    expect(doc.activeElement).toBe(triageAppend);

    triageAppend.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(
      controller.engine.state.triageQueue.slice(0, 3).map((id) => controller.engine.state.tasks[id]?.title),
    ).toEqual(['Minimal thought', 'Inserted Next in Triage', 'Second triage item']);

    // Switch to Agenda -> select index 0 -> press 'a' -> inserts directly below selected task in nowOrder
    container.dispatch('keydown', { key: '3', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    container.dispatch('keydown', { key: 'g', target: container });
    container.dispatch('keydown', { key: 'a', target: container });
    const agendaAppend = container.byRole('append-input');
    agendaAppend.value = 'Below Cursor Task';
    agendaAppend.dispatch('input');
    agendaAppend.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    // First late task (23:42-00:12) is followed by anchored Stone Second midnight task (00:12-00:42),
    // so Below Cursor Task is inserted at nowOrder[1] right below First late task and flows around the Stone.
    const nowTitles = controller.engine.state.nowOrder.map(
      (id) => controller.engine.state.tasks[id]?.title,
    );
    expect(nowTitles[0]).toBe('First late task');
    expect(nowTitles[1]).toBe('Below Cursor Task');

    // Unanchor Second midnight task so all tasks are liquid; inserting below First late task now places
    // the new item visually at timeline index 1 too.
    await controller.viewModel.unanchorStone('2026-11-21-2340-fc02-item');
    container.dispatch('keydown', { key: 'g', target: container });
    container.dispatch('keydown', { key: 'a', target: container });
    const agendaAppend2 = container.byRole('append-input');
    agendaAppend2.value = 'Visually Second Task';
    agendaAppend2.dispatch('input');
    agendaAppend2.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    const agendaTitles = controller.viewModel
      .getSnapshot()
      .timeline.filter((s) => s.kind === 'task')
      .map((s) => s.task.title);
    expect(agendaTitles[0]).toBe('First late task');
    expect(agendaTitles[1]).toBe('Visually Second Task');
    expect(agendaTitles[2]).toBe('Below Cursor Task');

    // Verify boundary reorder in Agenda does NOT leak pendingFocusTarget onto a later minute tick
    // (must neither steal focus from an external Obsidian pane nor rebuild Agenda DOM)
    container.dispatch('keydown', { key: 'g', target: container });
    const agendaSlotBeforeBoundary = container.queryAll((el) =>
      el.classList.contains('sns-slot-card'),
    )[0];
    container.dispatch('keydown', { key: 'K', target: container }); // no-op at top boundary
    await flushMicrotasks();
    const externalNoteInput = doc.createElement('textarea');
    externalNoteInput.isRootContainer = true;
    externalNoteInput.focus();
    expect(doc.activeElement).toBe(externalNoteInput);
    currentTime = new Date(2026, 10, 21, 23, 44, 0, 0);
    controller.viewModel.tick();
    expect(doc.activeElement).toBe(externalNoteInput);
    expect(container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]).toBe(
      agendaSlotBeforeBoundary,
    );

    // Switching to Dump + minute rollover NEVER leaks a stale pendingFocusTarget
    // that would steal focus back to root while typing in Brain Dump
    container.dispatch('keydown', { key: '1', target: container });
    await flushMicrotasks();
    const dumpAfterBoundary = container.byRole('dump-input');
    dumpAfterBoundary.value = 'Still typing past minute boundary';
    dumpAfterBoundary.dispatch('input');
    currentTime = new Date(2026, 10, 21, 23, 45, 0, 0);
    controller.viewModel.tick();
    expect(container.byRole('dump-input')).toBe(dumpAfterBoundary);
    expect(doc.activeElement).toBe(dumpAfterBoundary);
    expect(dumpAfterBoundary.value).toBe('Still typing past minute boundary');

    // Clicking empty Brain Dump whitespace keeps focus cleanly on dump-input in Insert mode
    externalNoteInput.focus();
    expect(doc.activeElement).toBe(externalNoteInput);
    container.byRole('dump-view').dispatch('click');
    expect(doc.activeElement).toBe(dumpAfterBoundary);

    // Opening Later drawer from Brain Dump (Esc -> L) hides centered dump stage & supports '/' search
    dumpAfterBoundary.dispatch('keydown', { key: 'Escape' });
    container.dispatch('keydown', { key: 'L', target: container });
    expect(container.byRole('later-drawer')).toBeTruthy();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'dump-view')).toHaveLength(0);
    container.dispatch('keydown', { key: '/', target: container });
    expect(container.byRole('search-input')).toBeTruthy();
    container.byRole('search-input').dispatch('keydown', { key: 'Escape' });
    container.dispatch('keydown', { key: 'Escape', target: container }); // close Later drawer

    // Ctrl+d inside Brain Dump finishes dump into Triage/Agenda (parity with TUI)
    container.dispatch('keydown', { key: 'i', target: container });
    const dumpForCtrlD = container.byRole('dump-input');
    dumpForCtrlD.dispatch('keydown', { key: 'd', ctrlKey: true });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    controller.unload();
  });

  it('memoizes snapshots, handles Triage + / - / x, Ctrl+d/u scrolling, empty rename recovery, and clears inline editors on Later/Help toggle', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      idGenerator: () => `2026-11-19-1723-pm${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    // Snapshot memoization: repeated calls with unchanged state & minute return identical object reference
    const snap1 = controller.viewModel.getSnapshot();
    const snap2 = controller.viewModel.getSnapshot();
    expect(snap2).toBe(snap1);

    // Seed 14 tasks so we can test Triage +/-/x and Agenda Ctrl+d / Ctrl+u half-page jumps
    for (let i = 1; i <= 14; i++) {
      await controller.viewModel.submitDumpLine(`Task ${i}`);
    }
    await controller.viewModel.finishDump();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // Triage '+' steps duration 30 -> 45, '-' steps 45 -> 30, 'x' marks top card done
    container.dispatch('keydown', { key: '+', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks['2026-11-19-1723-pm01-item']?.duration).toBe(45);
    container.dispatch('keydown', { key: '-', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks['2026-11-19-1723-pm01-item']?.duration).toBe(30);
    container.dispatch('keydown', { key: 'x', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks['2026-11-19-1723-pm01-item']?.status).toBe('done');
    expect(controller.viewModel.getSnapshot().triageCount).toBe(13);

    // Accept remaining 13 items into Agenda
    container.dispatch('keydown', { key: 'A', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // Ctrl+d jumps down by 10 items (0 -> 10), Ctrl+u jumps back up (10 -> 0)
    container.dispatch('keydown', { key: 'd', ctrlKey: true, target: container });
    const cardsAfterCtrlD = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(cardsAfterCtrlD[10]?.getAttribute('data-selected')).toBe('true');
    container.dispatch('keydown', { key: 'u', ctrlKey: true, target: container });
    const cardsAfterCtrlU = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(cardsAfterCtrlU[0]?.getAttribute('data-selected')).toBe('true');

    // Empty rename input closes cleanly instead of hanging open in the DOM
    container.dispatch('keydown', { key: 'r', target: container });
    const renameInput = container.byRole('rename-input');
    renameInput.value = '   ';
    renameInput.dispatch('input');
    renameInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'rename-form')).toHaveLength(0);
    expect(controller.engine.state.tasks['2026-11-19-1723-pm02-item']?.title).toBe('Task 2');

    // Opening Quick-Add in Agenda then clicking Later button clears the Agenda quick-add bar cleanly
    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(1);
    container.byAction('toggle-later').dispatch('click');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);
    expect(container.byRole('later-drawer')).toBeTruthy();

    // Opening Quick-Add in Later then clicking Help ('?') clears quick-add cleanly
    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(1);
    container.byAction('toggle-help').dispatch('click');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);
    expect(container.byRole('help-overlay')).toBeTruthy();

    // Direct viewModel.renameTask error surfaces cleanly via statusTone='error'
    await expect(
      controller.viewModel.renameTask('2026-11-19-1723-pm02-item', '   '),
    ).rejects.toThrow(/empty/i);
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');

    controller.unload();
  });

  it('supports Later +/- duration stepping, Later close-button cleanup, title-click selection sync, fast-path warning updates, and mobile vertical-scroll swipe yield', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000, swipeThresholdPx: 60 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      idGenerator: () => `2026-11-19-1723-ux${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    await controller.viewModel.submitDumpLine('First Task');
    await controller.viewModel.submitDumpLine('Second Task');
    await controller.viewModel.submitDumpLine('Deferred Task');
    await controller.viewModel.finishDump();

    // Mobile Triage directional swipe lock: vertical touch scroll (dy=28, dx=4) yields cleanly without tilting or committing
    const triageCard = container.byRole('triage-card');
    triageCard.dispatch('pointerdown', {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 160,
      clientY: 200,
      button: 0,
    });
    triageCard.dispatch('pointermove', {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 164,
      clientY: 228,
    });
    expect(triageCard.classList.contains('is-dragging')).toBe(false);
    expect(triageCard.style.transform).toBe('');
    triageCard.dispatch('pointerup', {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 164,
      clientY: 228,
    });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().triageCount).toBe(3);

    // Move tasks to Agenda (2 Now, 1 Later)
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('later');
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // Clicking second task's title updates visual selection (data-selected='true') cleanly
    const secondId = '2026-11-19-1723-ux02-item';
    container.byAction('open-task', secondId).dispatch('click');
    const agendaCards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(agendaCards[0]?.getAttribute('data-selected')).toBe('false');
    expect(agendaCards[1]?.getAttribute('data-selected')).toBe('true');

    // Fast-path Agenda status update: a warning-only Vault reload (unchanged engineState) updates footer status in-place without rebuilding DOM
    const firstCardBeforeWarning = agendaCards[0];
    await vault.create('Tasks/corrupt-note.md', '# No frontmatter at all\n');
    await controller.viewModel.reloadFromVault();
    expect(container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]).toBe(
      firstCardBeforeWarning,
    );
    const statusEl = container.byRole('status');
    expect(statusEl.classList.contains('is-error')).toBe(true);
    expect(statusEl.textContent).toContain('skipped file');

    // Open Later drawer, step duration +/- via keyboard, open quick-add, then click '×' close-later -> clears inline editor cleanly
    container.dispatch('keydown', { key: 'L', target: container });
    const laterId = '2026-11-19-1723-ux03-item';
    container.dispatch('keydown', { key: '+', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[laterId]?.duration).toBe(45);
    container.dispatch('keydown', { key: '-', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[laterId]?.duration).toBe(30);

    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(1);
    container.byAction('close-later').dispatch('click');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'later-drawer')).toHaveLength(0);
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);

    controller.unload();
  });

  it('patches shrinking Ghost gaps in-place on minute ticks, supports mid-line Ctrl+w/u/k & PageUp/Down/Home/End, recovers lostpointercapture, and guards two-tap touch title open', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const openedPaths: string[] = [];
    let currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000, swipeThresholdPx: 60 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      openTaskFile: (path) => {
        openedPaths.push(path);
      },
      idGenerator: () => `2026-11-19-1723-mb${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    // Mid-line Ctrl+w, Ctrl+k, Ctrl+u in Brain Dump input respect selectionStart cursor position
    const dumpInput = container.byRole('dump-input');
    dumpInput.value = 'Write draft notes extra';
    dumpInput.dispatch('input');
    dumpInput.setSelectionRange(11, 11); // right after "Write draft"
    dumpInput.dispatch('keydown', { key: 'w', ctrlKey: true });
    expect(dumpInput.value).toBe('Write notes extra');
    expect(dumpInput.selectionStart).toBe(5);
    dumpInput.setSelectionRange(11, 11); // right after "Write notes"
    dumpInput.dispatch('keydown', { key: 'k', ctrlKey: true });
    expect(dumpInput.value).toBe('Write notes');
    dumpInput.setSelectionRange(6, 6); // right after "Write "
    dumpInput.dispatch('keydown', { key: 'u', ctrlKey: true });
    expect(dumpInput.value).toBe('notes');
    expect(dumpInput.selectionStart).toBe(0);

    // Seed tasks: Liquid A (30m), Stone at 18:00 (30m) -> 7m Ghost gap at 17:53 - 18:00, plus Liquid B (30m)
    await controller.viewModel.submitDumpLine('Liquid A');
    await controller.viewModel.submitDumpLine('Meeting Stone');
    await controller.viewModel.submitDumpLine('Liquid B');
    await controller.viewModel.finishDump();

    // Mobile lostpointercapture during active horizontal Triage swipe clears isDraggingCard so renders resume
    const triageCard = container.byRole('triage-card');
    triageCard.dispatch('pointerdown', {
      pointerId: 9,
      pointerType: 'touch',
      clientX: 160,
      clientY: 200,
      button: 0,
    });
    triageCard.dispatch('pointermove', {
      pointerId: 9,
      pointerType: 'touch',
      clientX: 190,
      clientY: 200,
    });
    expect(triageCard.classList.contains('is-dragging')).toBe(true);
    triageCard.dispatch('lostpointercapture', {
      pointerId: 9,
      pointerType: 'touch',
      clientX: 190,
      clientY: 200,
    });
    expect(triageCard.classList.contains('is-dragging')).toBe(false);

    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.anchorStone('2026-11-19-1723-mb02-item', '18:00');

    // Verify shrinking Ghost gap (7m -> 6m) updates in-place with ZERO DOM teardown!
    const cardsBeforeTick = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(cardsBeforeTick).toHaveLength(4);
    const ghostCardBefore = cardsBeforeTick[1]!;
    expect(ghostCardBefore.getAttribute('data-slot-kind')).toBe('ghost');
    expect(ghostCardBefore.byRole('ghost-label').textContent).toBe('7m gap');
    expect(ghostCardBefore.byRole('slot-duration').textContent).toBe('7m');

    currentTime = at(17, 24);
    controller.viewModel.tick();

    const cardsAfterTick = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(cardsAfterTick[1]).toBe(ghostCardBefore); // exact same DOM node preserved!
    expect(ghostCardBefore.byRole('slot-time').textContent).toBe('17:54');
    expect(ghostCardBefore.byRole('ghost-label').textContent).toBe('6m gap');
    expect(ghostCardBefore.byRole('slot-duration').textContent).toBe('6m');

    // End / Home / PageDown / PageUp keyboard navigation + Ghost search match highlight
    container.dispatch('keydown', { key: 'End', target: container });
    expect(cardsAfterTick[3]?.getAttribute('data-selected')).toBe('true');
    container.dispatch('keydown', { key: 'Home', target: container });
    expect(cardsAfterTick[0]?.getAttribute('data-selected')).toBe('true');

    container.dispatch('keydown', { key: '/', target: container });
    const searchInput = container.byRole('search-input');
    searchInput.value = 'ghost';
    searchInput.dispatch('input');
    searchInput.dispatch('keydown', { key: 'Enter' });
    const matchedGhost = container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost');
    expect(matchedGhost.classList.contains('is-search-match')).toBe(true);
    expect(matchedGhost.getAttribute('data-selected')).toBe('true');
    container.dispatch('keydown', { key: 'Escape', target: container });

    // Coarse-touch mobile two-tap title guard: tap 1 selects unselected row without navigating away; tap 2 opens note
    const originalMatchMedia = globalThis.matchMedia;
    (globalThis as unknown as { matchMedia: (query: string) => { matches: boolean } }).matchMedia =
      (query: string) => ({ matches: query.includes('pointer: coarse') });
    try {
      const liquidBId = '2026-11-19-1723-mb03-item';
      // Currently index 1 (Ghost) is selected; tap 1 on Liquid B selects it without opening
      container.byAction('open-task', liquidBId).dispatch('click');
      await flushMicrotasks();
      expect(openedPaths).toEqual([]);
      expect(
        container
          .queryAll((el) => el.classList.contains('sns-slot-card'))[3]
          ?.getAttribute('data-selected'),
      ).toBe('true');

      // Tap 2 on already-selected Liquid B opens the note
      container.byAction('open-task', liquidBId).dispatch('click');
      await flushMicrotasks();
      expect(openedPaths).toEqual([`Tasks/${liquidBId}.md`]);
    } finally {
      (globalThis as unknown as { matchMedia: typeof originalMatchMedia }).matchMedia =
        originalMatchMedia;
    }

    controller.unload();
  });

  it('unblocks actions while inline editors are open, renders Later Stone badges, materializes live shrinking Ghosts, restores Dump focus on overlay close, and guards double-swipe', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000, swipeThresholdPx: 60 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      idGenerator: () => `2026-11-19-1723-fx${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    controller.mountView(container, doc);

    // 1. Opening Help or Later from Brain Dump Insert mode and closing restores focus to dump-input
    const dumpInput = container.byRole('dump-input');
    expect(doc.activeElement).toBe(dumpInput);
    container.byAction('toggle-help').dispatch('click');
    expect(container.byRole('help-overlay')).toBeTruthy();
    container.byAction('close-help').dispatch('click');
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    container.byAction('toggle-later').dispatch('click');
    expect(container.byRole('later-drawer')).toBeTruthy();
    container.byAction('close-later').dispatch('click');
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    // Seed 3 tasks into Triage
    await controller.viewModel.submitDumpLine('Task One');
    await controller.viewModel.submitDumpLine('Stone Meeting');
    await controller.viewModel.submitDumpLine('Task Three');
    await controller.viewModel.finishDump();

    // 2. Rapid double-swipe on the same Triage card DOM node before async flush only commits ONCE
    const triageCard = container.byRole('triage-card');
    triageCard.dispatch('pointerdown', { pointerId: 1, clientX: 100, clientY: 50, button: 0 });
    triageCard.dispatch('pointermove', { pointerId: 1, clientX: 200, clientY: 50 });
    triageCard.dispatch('pointerup', { pointerId: 1, clientX: 200, clientY: 50 });
    // Second swipe on the same card before re-render must be ignored
    triageCard.dispatch('pointerdown', { pointerId: 2, clientX: 100, clientY: 50, button: 0 });
    triageCard.dispatch('pointermove', { pointerId: 2, clientX: 200, clientY: 50 });
    triageCard.dispatch('pointerup', { pointerId: 2, clientX: 200, clientY: 50 });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().triageCount).toBe(2);

    await controller.viewModel.acceptAllTriage();
    const taskOneId = '2026-11-19-1723-fx01-item';
    const stoneId = '2026-11-19-1723-fx02-item';
    const taskThreeId = '2026-11-19-1723-fx03-item';
    await controller.viewModel.anchorStone(stoneId, '18:00');

    // 3. Clicking row Done or header Undo while Quick-Add bar is open MUST close the bar & update DOM immediately (not freeze via Fast Path 0!),
    //    keeping the completed task visible in Agenda with .is-done styling and 0m effective duration!
    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.byRole('append-bar')).toBeTruthy();
    container.byAction('done', taskThreeId).dispatch('click');
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);
    const doneCards = container.queryAll(
      (el) => el.getAttribute('data-task-id') === taskThreeId && el.classList.contains('sns-slot-card'),
    );
    expect(doneCards).toHaveLength(1);
    expect(doneCards[0]!.classList.contains('is-done')).toBe(true);
    expect(doneCards[0]!.byRole('slot-duration').textContent).toBe('0m');

    // Re-open Quick-Add bar and click Undo -> Task Three returns to todo (30m) immediately!
    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.byRole('append-bar')).toBeTruthy();
    container.byAction('undo').dispatch('click');
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);
    const reopenedCards = container.queryAll(
      (el) => el.getAttribute('data-task-id') === taskThreeId && el.classList.contains('sns-slot-card'),
    );
    expect(reopenedCards).toHaveLength(1);
    expect(reopenedCards[0]!.classList.contains('is-done')).toBe(false);
    expect(reopenedCards[0]!.byRole('slot-duration').textContent).toBe('30m');

    // 4. Materializing a Ghost after the clock ticks while typing updates the live placeholder in-place
    //    (without losing focus!) and uses the live remaining gap (5m, not stale 7m)
    const ghostCard = container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost');
    ghostCard.dispatch('click');
    const ghostInput = container.byRole('ghost-input');
    expect(ghostInput.placeholder).toBe('Fill 7m gap…');
    ghostInput.value = 'Live Gap Fill';
    ghostInput.dispatch('input');
    currentTime = at(17, 25); // 7m gap shrinks to 5m while typing
    controller.viewModel.tick();
    expect(container.byRole('ghost-input')).toBe(ghostInput);
    expect(doc.activeElement).toBe(ghostInput);
    expect(ghostInput.placeholder).toBe('Fill 5m gap…');
    ghostInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    const snapAfterGhost = controller.viewModel.getSnapshot();
    expect(snapAfterGhost.timeline.some((s) => s.kind === 'ghost')).toBe(false);
    const filledSlot = snapAfterGhost.timeline.find(
      (s) => s.kind === 'task' && s.task.title === 'Live Gap Fill',
    );
    expect(filledSlot?.kind).toBe('task');
    if (filledSlot?.kind === 'task') {
      expect(filledSlot.rollupDurationMinutes).toBe(5);
    }

    // 4b. Stepping duration down to 0m and pressing '-' again reports truthful bound status IN-PLACE (zero DOM rebuild!)
    for (let i = 0; i < 3; i++) {
      container.dispatch('keydown', { key: '-', target: container });
      await flushMicrotasks();
    }
    expect(controller.engine.state.tasks[filledSlot!.kind === 'task' ? filledSlot!.task.id : '']?.duration).toBe(0);
    const agendaRootBeforeMinBound = container.children[0];
    container.dispatch('keydown', { key: '-', target: container });
    await flushMicrotasks();
    expect(container.children[0]).toBe(agendaRootBeforeMinBound);
    expect(container.byRole('status').textContent).toBe('Already at minimum duration (0m).');

    // Step up past 60m into 90m (1h 30m) and beyond 5h (Card 109, Card 118)
    for (let i = 0; i < 12; i++) {
      container.dispatch('keydown', { key: '+', target: container });
      await flushMicrotasks();
    }
    expect(container.byRole('status').textContent).toContain('1h 30m');
    for (let i = 0; i < 5; i++) {
      container.dispatch('keydown', { key: '+', target: container });
      await flushMicrotasks();
    }
    // With uncapped stepping, 5 more presses past 90m reach 360m (6h), not max
    expect(container.byRole('status').textContent).toBe('Duration of "Live Gap Fill" → 6h.');
    // Continue stepping to 24h (1440m) to hit the cap
    for (let i = 0; i < 18; i++) {
      container.dispatch('keydown', { key: '+', target: container });
      await flushMicrotasks();
    }
    expect(container.byRole('status').textContent).toBe('Duration of "Live Gap Fill" → 24h.');
    container.dispatch('keydown', { key: '+', target: container });
    await flushMicrotasks();
    expect(container.byRole('status').textContent).toBe('Already at maximum duration (24h).');

    // 4c. Alt+1 jumps directly to Brain Dump even from inside an open inline Quick-Add input,
    //     and Undoing a phase switch back to Brain Dump focuses dump-input (not root)!
    container.dispatch('keydown', { key: 'a', target: container });
    const inlineAppend = container.byRole('append-input');
    inlineAppend.dispatch('keydown', { key: '1', code: 'Digit1', altKey: true });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('dump');
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    // Switch Dump -> Agenda, then press 'u' (Undo) to return to Dump -> dump-input MUST be focused!
    container.byRole('dump-input').dispatch('keydown', { key: '3', code: 'Digit3', altKey: true });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    container.dispatch('keydown', { key: 'u', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('dump');
    expect(doc.activeElement).toBe(container.byRole('dump-input'));

    // Switch back to Agenda to verify deferred Stone badge in Later drawer
    container.byRole('dump-input').dispatch('keydown', { key: '3', code: 'Digit3', altKey: true });
    await flushMicrotasks();

    // 5. Deferred Stone renders the '◆' Stone badge inside Later drawer
    await controller.viewModel.deferToLater(stoneId);
    container.byAction('toggle-later').dispatch('click');
    const laterRow = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === stoneId,
    );
    expect(laterRow.queryAll((el) => el.classList.contains('sns-badge-stone'))).toHaveLength(1);
    expect(taskOneId).toBeTruthy();

    controller.unload();
  });

  it('reuses derived timeline on status updates, ticks Agenda clock during inline edits, closes orphaned editors on card click, gives truthful bound/search/Ghost feedback, and skips idle ticks when unmounted', async () => {
    vi.useFakeTimers();
    try {
      const vault = new InMemoryVault();
      const doc = new FakeDocument();
      const container = new FakeElement('div', doc);
      container.isRootContainer = true;
      let currentTime = at(17, 23);
      let seq = 0;

      const controller = new StreamAndStonesPluginController({
        vault,
        loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 1_000 }),
        saveSettings: async () => {},
        nowFn: () => currentTime,
        idGenerator: () => `2026-11-19-1723-p34${String(++seq).padStart(2, '0')}-item`,
      });

      await controller.load();
      // With 0 mounted views, background timer skips tick() completely
      const tickSpy = vi.spyOn(controller.viewModel, 'tick');
      currentTime = at(17, 24);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(tickSpy).not.toHaveBeenCalled();
      vi.useRealTimers();

      // Mount view -> reset clock and verify keyboard/render behaviors
      currentTime = at(17, 23);
      const mounted = controller.mountView(container, doc);

      // Empty Undo/Redo stack reports truthful status in-place
      container.byRole('dump-input').dispatch('keydown', { key: 'Escape' });
      container.dispatch('keydown', { key: 'u', target: container });
      await flushMicrotasks();
      expect(container.byRole('status').textContent).toBe('Nothing to undo.');

      // Seed Subtask + Parent referencing [[Subtask]] + Stone -> verify Triage rollup badge
      const child = await controller.viewModel.submitDumpLine('Child Work');
      await controller.viewModel.submitDumpLine(`Parent [[${child!.id}]]`);
      await controller.viewModel.submitDumpLine('Fixed Standup');
      await controller.viewModel.finishDump();
      await controller.viewModel.triageDecision('now'); // Child Work -> Now; Parent is now top Triage card
      expect(
        container.queryOne((el) => el.classList.contains('sns-triage-meta')).textContent,
      ).toContain('60m (30m + 1)');

      await controller.viewModel.acceptAllTriage();
      const standupId = '2026-11-19-1723-p3403-item';
      await controller.viewModel.anchorStone(standupId, '18:00');
      // Timeline at 17:23: Child Work (17:23-17:53), Ghost 7m (17:53-18:00), [STONE] Fixed Standup (18:00-18:30), Parent (18:30-19:30)

      // 1. O(1) derived timeline cache: status-only update reuses exact timeline array reference without calling getTimeline()
      const timelineSpy = vi.spyOn(controller.engine, 'getTimeline');
      const snapBefore = controller.viewModel.getSnapshot();
      const rootBefore = container.children[0];
      // Press 'K' at top liquid task -> truthful bound message IN-PLACE (zero DOM rebuild, zero getTimeline call!)
      container.dispatch('keydown', { key: 'K', target: container });
      await flushMicrotasks();
      expect(timelineSpy).not.toHaveBeenCalled();
      expect(controller.viewModel.getSnapshot().timeline).toBe(snapBefore.timeline);
      expect(container.children[0]).toBe(rootBefore);
      expect(container.byRole('status').textContent).toBe('Already at top of liquid stream.');

      // 2. Ghost slot shortcut ('x') & Stone reorder ('J') report truthful messages in-place (zero DOM rebuild!)
      container.dispatch('keydown', { key: 'j', target: container }); // Ghost slot
      container.dispatch('keydown', { key: 'x', target: container });
      expect(container.children[0]).toBe(rootBefore);
      expect(container.byRole('status').textContent).toContain('Ghost slot is ephemeral');

      container.dispatch('keydown', { key: 'j', target: container }); // Stone
      container.dispatch('keydown', { key: 'J', target: container });
      await flushMicrotasks();
      expect(container.children[0]).toBe(rootBefore);
      expect(container.byRole('status').textContent).toContain('Stones are ordered chronologically');

      // 3. Search reports match counter and no-match error cleanly
      container.dispatch('keydown', { key: '/', target: container });
      const searchInput = container.byRole('search-input');
      searchInput.value = 'nonexistent-xyz';
      searchInput.dispatch('input');
      searchInput.dispatch('keydown', { key: 'Enter' });
      expect(container.byRole('status').textContent).toBe('No match for "/nonexistent-xyz".');
      expect(container.byRole('status').classList.contains('is-error')).toBe(true);

      container.dispatch('keydown', { key: '/', target: container });
      const searchInput2 = container.byRole('search-input');
      searchInput2.value = 'Parent';
      searchInput2.dispatch('input');
      searchInput2.dispatch('keydown', { key: 'Enter' });
      expect(container.byRole('status').textContent).toBe('/Parent (1/1)');

      // 4. Fast Path 0: while Quick-Add input is open in Agenda, minute tick updates ALL Agenda slot times in-place without losing focus!
      container.dispatch('keydown', { key: 'a', target: container });
      const appendInput = container.byRole('append-input');
      expect(doc.activeElement).toBe(appendInput);
      currentTime = at(17, 25);
      controller.viewModel.tick();
      expect(doc.activeElement).toBe(appendInput);
      const firstCardTime = container.queryAll((el) => el.getAttribute('data-role') === 'slot-time')[0];
      expect(firstCardTime?.textContent).toBe('17:25');

      // 5. Clicking another Agenda card while Quick-Add is open closes the stale inline bar cleanly
      const cards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
      cards[0]!.dispatch('click');
      expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);

      // 6. Ghost vanishing while typing in Ghost Fill updates placeholder cleanly without tearing down typed draft
      const ghostCard = container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost');
      ghostCard.dispatch('click');
      const ghostInput = container.byRole('ghost-input');
      ghostInput.value = 'Still typing';
      ghostInput.dispatch('input');
      currentTime = at(17, 30); // 30m Child reaches 18:00 -> Ghost gap shrinks to 0m and disappears!
      controller.viewModel.tick();
      expect(container.byRole('ghost-input')).toBe(ghostInput);
      expect(ghostInput.value).toBe('Still typing');
      expect(ghostInput.placeholder).toBe('Gap closed — Enter to add task…');
      const closedGhostCard = container.queryOne((el) => el.getAttribute('data-slot-kind') === 'ghost');
      expect(closedGhostCard.byRole('slot-duration').textContent).toBe('0m');

      controller.unmountView(mounted);
      controller.unload();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports Alt+d forward word delete, keyboard-scrollable Help overlay, Later rollup & ArrowRight promote, same-card inline dismiss, and unmounted tickNow skip', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let currentTime = at(17, 23);
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 5_000 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      idGenerator: () => `2026-11-19-1723-p37${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    // tickNow() skips idle tick when 0 views are mounted
    const tickSpy = vi.spyOn(controller.viewModel, 'tick');
    currentTime = at(17, 24);
    controller.tickNow();
    expect(tickSpy).not.toHaveBeenCalled();

    currentTime = at(17, 23);
    const mounted = controller.mountView(container, doc);

    // Alt+d deletes next word at cursor inside Brain Dump input
    const dumpInput = container.byRole('dump-input');
    dumpInput.value = 'keep drop tail';
    dumpInput.selectionStart = 4;
    dumpInput.selectionEnd = 4;
    dumpInput.dispatch('input');
    dumpInput.dispatch('keydown', { key: 'd', code: 'KeyD', altKey: true });
    expect(dumpInput.value).toBe('keep tail');
    expect(dumpInput.selectionStart).toBe(4);

    // Seed Child + Parent referencing [[Child]] -> defer Parent to Later
    const child = await controller.viewModel.submitDumpLine('Child Sub');
    const parent = await controller.viewModel.submitDumpLine(`Parent [[${child!.id}]]`);
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('later');

    // Clicking already-selected card 0 while Quick Append is open dismisses Quick Append cleanly
    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.byRole('append-bar')).toBeTruthy();
    const firstCard = container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]!;
    firstCard.dispatch('click');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);

    // Help overlay scrolls with j/k/G/g and closes with q
    container.dispatch('keydown', { key: '?', target: container });
    const helpDialog = container.byRole('help-dialog');
    expect(helpDialog.scrollTop).toBe(0);
    container.dispatch('keydown', { key: 'j', target: container });
    expect(helpDialog.scrollTop).toBeGreaterThan(0);
    container.dispatch('keydown', { key: 'G', target: container });
    expect(helpDialog.scrollTop).toBe(helpDialog.scrollHeight);
    container.dispatch('keydown', { key: 'g', target: container });
    expect(helpDialog.scrollTop).toBe(0);
    container.dispatch('keydown', { key: 'q', target: container });
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'help-overlay')).toHaveLength(0);

    // Later drawer shows rollup badge (60m (30m + 1)), dismisses Quick Append on same-row click, and promotes on ArrowRight
    container.dispatch('keydown', { key: 'L', target: container });
    const laterRow = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === parent!.id,
    );
    expect(laterRow.byRole('later-duration').textContent).toBe('60m (30m + 1)');

    container.dispatch('keydown', { key: 'a', target: container });
    expect(container.byRole('append-bar')).toBeTruthy();
    const laterRowFresh = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === parent!.id,
    );
    laterRowFresh.dispatch('click');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);

    container.dispatch('keydown', { key: 'ArrowRight', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().laterTasks).toHaveLength(0);
    expect(controller.engine.state.nowOrder).toContain(parent!.id);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('preserves body scrollTop across full re-renders, pins Quick Append/Search above body, guards multi-touch Triage freeze, keeps Dump+Later focus on Undo, and supports Later Stone unanchor (s)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000, swipeThresholdPx: 60 }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      idGenerator: () => `2026-11-19-1723-p40${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Clicking [1] Dump tab from Dump Normal mode cleanly exits Normal visual state in-place
    container.byRole('dump-input').dispatch('keydown', { key: 'Escape' });
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('normal');
    container.byAction('phase-dump').dispatch('click');
    await flushMicrotasks();
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('insert');
    expect(container.byRole('dump-prompt').classList.contains('is-normal')).toBe(false);

    // 2. Seed two tasks, enter Triage, and verify second-finger pointerdown mid-drag never freezes rendering!
    await controller.viewModel.submitDumpLine('Swipe Alpha');
    await controller.viewModel.submitDumpLine('Swipe Beta');
    await controller.viewModel.finishDump();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    const card = container.byRole('triage-card');
    card.dispatch('pointerdown', { pointerId: 1, clientX: 200, clientY: 100, button: 0 });
    card.dispatch('pointermove', { pointerId: 1, clientX: 230, clientY: 100 }); // locks horizontal (isDraggingCard=true)
    // Accidental second finger touches & lifts without dragging
    card.dispatch('pointerdown', { pointerId: 2, clientX: 150, clientY: 100, button: 0 });
    card.dispatch('pointerup', { pointerId: 2, clientX: 150, clientY: 100 });
    // Finger 1 finishes swipe past threshold -> MUST commit cleanly and NOT deadlock rendering!
    card.dispatch('pointerup', { pointerId: 1, clientX: 290, clientY: 100 });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().triageCount).toBe(1);
    expect(container.byRole('triage-title').textContent).toBe('Swipe Beta');

    // Accept remaining triage item -> Agenda
    await controller.viewModel.acceptAllTriage();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // 3. Body scrollTop is preserved across full re-renders (e.g. '+' duration step)
    const bodyEl = container.queryOne((el) => el.classList.contains('sns-body'));
    bodyEl.scrollTop = 240;
    container.dispatch('keydown', { key: '+', target: container });
    await flushMicrotasks();
    const bodyElAfter = container.queryOne((el) => el.classList.contains('sns-body'));
    expect(bodyElAfter.scrollTop).toBe(240);

    // 4. Quick Append ('a') and Search ('/') bars mount pinned under .sns-shell (NOT inside scrolling .sns-body)
    container.dispatch('keydown', { key: 'a', target: container });
    const appendBar = container.byRole('append-bar');
    expect(appendBar.parent?.classList.contains('sns-shell')).toBe(true);
    container.byRole('append-input').dispatch('keydown', { key: 'Escape' });

    container.dispatch('keydown', { key: '/', target: container });
    const searchBar = container.byRole('search-bar');
    expect(searchBar.parent?.classList.contains('sns-shell')).toBe(true);
    container.byRole('search-input').dispatch('keydown', { key: 'Escape' });

    // 5. Later drawer supports 's' to unanchor a deferred Stone back to Liquid
    const firstId = controller.engine.state.nowOrder[0]!;
    await controller.viewModel.anchorStoneAtCurrentPosition(firstId);
    await controller.viewModel.deferToLater(firstId);
    container.dispatch('keydown', { key: 'L', target: container });
    expect(controller.engine.state.tasks[firstId]?.anchored).toBe(true);
    container.dispatch('keydown', { key: 's', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[firstId]?.anchored).toBe(false);

    // 6. Brain Dump + Later drawer open: Undo ('u') keeps focus on .sns-root (never drops focus to null!)
    container.byAction('phase-dump').dispatch('click');
    await flushMicrotasks();
    container.byAction('toggle-later').dispatch('click');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'later-drawer')).toHaveLength(1);
    container.dispatch('keydown', { key: 'u', target: container });
    await flushMicrotasks();
    expect(doc.activeElement).not.toBeNull();
    expect(doc.activeElement?.classList.contains('sns-root')).toBe(true);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('supports Dump Normal I/A/Ctrl+d, Triage Stone unanchor (s) & zero-rebuild duration bounds, Fast Path 0 orphaned-editor dismissal, and flicker-free committed mobile swipe', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000, swipeThresholdPx: 60 }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      idGenerator: () => `2026-11-19-1723-p43${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Dump Normal mode supports I (start), A (end), and Ctrl+d (finish dump)
    const dumpInput = container.byRole('dump-input');
    dumpInput.value = 'Draft thought';
    dumpInput.dispatch('input');
    dumpInput.dispatch('keydown', { key: 'Escape' });
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('normal');

    container.dispatch('keydown', { key: 'I', target: container });
    expect(doc.activeElement).toBe(dumpInput);
    expect(dumpInput.selectionStart).toBe(0);

    dumpInput.dispatch('keydown', { key: 'Escape' });
    container.dispatch('keydown', { key: 'A', target: container });
    expect(doc.activeElement).toBe(dumpInput);
    expect(dumpInput.selectionStart).toBe('Draft thought'.length);

    dumpInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    await controller.viewModel.submitDumpLine('Second Card');

    // Finish Dump from Normal mode via Ctrl+d
    dumpInput.dispatch('keydown', { key: 'Escape' });
    container.dispatch('keydown', { key: 'd', ctrlKey: true, target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // 2. Triage 's' unanchors an anchored Stone card; min duration bound ('-' at 1m) uses Fast Path 1 (0 DOM rebuild)
    const firstId = controller.engine.state.triageQueue[0]!;
    await controller.engine.setAnchored(firstId, true, '2026-11-19T18:00:00');
    controller.viewModel.tick();
    container.dispatch('keydown', { key: 's', target: container });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[firstId]?.anchored).toBe(false);

    // Step duration down to 0m, then press '-' again at boundary -> root DOM node must NOT rebuild
    for (let i = 0; i < 9; i++) {
      await controller.viewModel.stepDuration(firstId, 'down');
    }
    expect(controller.engine.state.tasks[firstId]?.duration).toBe(0);
    const triageRootAtMin = container.children[0];
    container.dispatch('keydown', { key: '-', target: container });
    await flushMicrotasks();
    expect(container.children[0]).toBe(triageRootAtMin);
    expect(container.byRole('status').textContent).toContain('Already at minimum duration (0m)');

    // 3. Committed mobile swipe glides card off-axis (no snap-back to transform='' before re-render!)
    const swipeCard = container.byRole('triage-card');
    swipeCard.dispatch('pointerdown', { pointerId: 1, clientX: 100, clientY: 100, button: 0 });
    swipeCard.dispatch('pointermove', { pointerId: 1, clientX: 190, clientY: 100 });
    swipeCard.dispatch('pointerup', { pointerId: 1, clientX: 190, clientY: 100 });
    expect(swipeCard.style.transform).toContain('translate3d(120%, 0, 0)');
    expect(swipeCard.style.opacity).toBe('0');
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().triageCount).toBe(1);

    // 4. Move remaining item to Agenda, open inline Rename on it, then externally delete it via VaultSync:
    //    Fast Path 0 MUST detect the missing target and dismiss the orphaned rename form cleanly!
    await controller.viewModel.acceptAllTriage();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    container.dispatch('keydown', { key: 'r', target: container });
    expect(container.byRole('rename-input')).toBeTruthy();

    const targetPath = controller.getTaskFilePath(firstId);
    const targetFile = vault.getAbstractFileByPath(targetPath);
    expect(targetFile).toBeTruthy();
    await vault.delete(targetFile!);
    await controller.viewModel.reloadFromVault({ silentIfUnchanged: true });
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'rename-input')).toHaveLength(0);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('scrolls long Agenda/Later selections strictly inside .sns-body without triggering ancestor scrollIntoView or focus scroll', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000, swipeThresholdPx: 60 }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      idGenerator: () => `2026-11-19-1723-p50${String(++seq).padStart(2, '0')}-item`,
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Seed 15 tasks so the Agenda overflows a 300px viewport
    for (let i = 1; i <= 15; i++) {
      await controller.viewModel.submitDumpLine(`Overflow Task ${i}`);
    }
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    const rootEl = container.queryOne((el) => el.classList.contains('sns-root'));
    const bodyEl = container.queryOne((el) => el.classList.contains('sns-body'));
    const cards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(cards).toHaveLength(15);

    // Simulate real browser geometry on .sns-body (viewport 100..400, height 300) and each 48px card
    (bodyEl as any).clientHeight = 300;
    bodyEl.scrollTop = 0;
    (bodyEl as any).getBoundingClientRect = () => ({ top: 100, bottom: 400, height: 300 });

    const scrollIntoViewSpy = vi.fn();
    cards.forEach((card, idx) => {
      (card as any).scrollIntoView = scrollIntoViewSpy;
      (card as any).getBoundingClientRect = () => {
        const top = 100 + idx * 48 - bodyEl.scrollTop;
        return { top, bottom: top + 48, height: 48 };
      };
    });

    const focusSpy = vi.spyOn(rootEl, 'focus');

    // Jump to last item ('G') — below visible area (card 14 bottom is 100 + 15*48 = 820 > 400)
    container.dispatch('keydown', { key: 'G', target: container });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
    expect(bodyEl.scrollTop).toBe(420); // 820 - 400
    expect(rootEl.scrollTop).toBe(0);
    expect(container.scrollTop).toBe(0);
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });

    // Jump back to top ('g') — above visible area
    container.dispatch('keydown', { key: 'g', target: container });
    expect(scrollIntoViewSpy).not.toHaveBeenCalled();
    expect(bodyEl.scrollTop).toBe(0);
    expect(rootEl.scrollTop).toBe(0);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('supports touch-friendly quick-add in Triage & Agenda and card menu actions without requiring a keyboard', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;
    let menuActionsReceived: Array<{ id: string; label: string }> = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
        mobile: {
          agendaLongPressAction: 'quick-add',
        },
      }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      idGenerator: () => `2026-11-19-1723-p68${String(++seq).padStart(2, '0')}-item`,
      onShowTaskMenu: (_task, _pos, actions) => {
        menuActionsReceived = actions.map((a) => ({ id: a.id, label: a.label }));
      },
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. In Brain Dump: add 1 task then transition to Triage
    await controller.viewModel.submitDumpLine('First Triage Task');
    await controller.viewModel.finishDump();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // 2. Triage has the '+ Add' button
    const triageAddBtn = container.queryOne((el) => el.getAttribute('data-action') === 'triage-add');
    expect(triageAddBtn).not.toBeNull();
    expect(triageAddBtn.queryOne((el) => el.tagName === 'SPAN').textContent).toBe('+ Add');

    // Clicking '+ Add' opens the quick-append bar
    triageAddBtn!.dispatch('click');
    await flushMicrotasks();

    const appendBar = container.queryOne((el) => el.getAttribute('data-role') === 'append-bar');
    expect(appendBar).not.toBeNull();
    const appendInput = container.queryOne((el) => el.getAttribute('data-role') === 'append-input');
    expect(appendInput).not.toBeNull();
    expect((appendInput as any).placeholder).toContain('Triage');

    // Type a thought and click 'Add' button
    appendInput!.value = 'Second Triage Task';
    appendInput!.dispatch('input');
    const submitBtn = container.queryOne((el) => el.getAttribute('data-action') === 'triage-append');
    expect(submitBtn).not.toBeNull();
    submitBtn!.dispatch('click');
    await flushMicrotasks();

    // Verify task was added to Triage queue
    expect(controller.viewModel.getSnapshot().triageCount).toBe(2);

    // 3. Move to Agenda
    await controller.viewModel.acceptAllTriage();
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');

    // 4. Agenda has '+ Quick-add task' at the bottom
    const agendaAddBtn = container.queryOne((el) => el.getAttribute('data-action') === 'agenda-quick-add');
    expect(agendaAddBtn).not.toBeNull();
    expect(agendaAddBtn?.textContent).toContain('+ Quick-add task');

    // Clicking '+ Quick-add task' opens append bar in Agenda
    agendaAddBtn!.dispatch('click');
    await flushMicrotasks();
    const agendaAppendInput = container.queryOne((el) => el.getAttribute('data-role') === 'append-input');
    expect(agendaAppendInput).not.toBeNull();

    // Cancel append bar via '×' button
    const cancelBtn = container.queryOne((el) => el.getAttribute('data-action') === 'append-cancel');
    expect(cancelBtn).not.toBeNull();
    cancelBtn!.dispatch('click');
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'append-bar')).toHaveLength(0);

    // 5. Check Local Menu on Agenda card exposes 'quick-add' and 'add-subtask'
    const card = container.queryOne((el) => el.classList.contains('sns-slot-card'));
    expect(card).not.toBeNull();
    card!.dispatch('click');
    const menuBtn = container.queryOne((el) => el.getAttribute('data-action') === 'task-menu');
    if (menuBtn) {
      menuBtn.dispatch('click');
      expect(menuActionsReceived.some((a) => a.id === 'quick-add')).toBe(true);
      expect(menuActionsReceived.some((a) => a.id === 'add-subtask')).toBe(true);
    }

    controller.unmountView(mounted);
    controller.unload();
  });

  it('displays start-time-only (no redundant end time) in Agenda view and exposes full title + selection state for wrapping', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(9, 26);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => now,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const longTitle = 'Jó lesz ma Ilkás meetingen részt venni?';
    await controller.viewModel.submitDumpLine('Short morning check');
    await controller.viewModel.submitDumpLine(longTitle);
    await controller.viewModel.submitDumpLine('Stone standup');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    const stoneId = controller.engine.state.nowOrder[2]!;
    await controller.viewModel.anchorStone(stoneId, '10:35', now);

    const cards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(cards).toHaveLength(4);
    expect(cards.map((c) => c.byRole('slot-time').textContent)).toEqual([
      '09:26',
      '09:56',
      '10:26',
      '10:35',
    ]);
    for (const card of cards) {
      expect(card.byRole('slot-time').textContent).not.toMatch(/[–-]/);
    }

    // Initially card 0 is selected; clicking card 1 selects it in-place with full title preserved
    expect(cards[0]!.classList.contains('is-selected')).toBe(true);
    expect(cards[1]!.classList.contains('is-selected')).toBe(false);
    cards[1]!.dispatch('click');
    expect(cards[0]!.classList.contains('is-selected')).toBe(false);
    expect(cards[1]!.classList.contains('is-selected')).toBe(true);
    expect(cards[1]!.getAttribute('data-selected')).toBe('true');
    expect(cards[1]!.byAction('open-task').textContent).toBe(longTitle);

    // Deferring card 1 and another task to Later and selecting it in Later drawer preserves full title & selection class
    const firstId = controller.engine.state.nowOrder[0]!;
    const secondId = controller.engine.state.nowOrder[1]!;
    await controller.viewModel.deferToLater(firstId);
    await controller.viewModel.deferToLater(secondId);
    container.byAction('toggle-later').dispatch('click');
    const laterItems = container.queryAll((el) => el.classList.contains('sns-later-item'));
    expect(laterItems).toHaveLength(2);
    expect(laterItems[0]!.classList.contains('is-selected')).toBe(true);
    expect(laterItems[1]!.classList.contains('is-selected')).toBe(false);
    laterItems[1]!.dispatch('click');
    expect(laterItems[0]!.classList.contains('is-selected')).toBe(false);
    expect(laterItems[1]!.classList.contains('is-selected')).toBe(true);
    expect(laterItems[1]!.byAction('open-task').textContent).toBe(longTitle);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('defers renders during mobile Agenda card swipes, respects disabled swipe/long-press actions, excludes active parent from sub-agenda fuzzy add, and flushes debounced meta on folder switch', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let clockMinute = 20;
    let menuCalls = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'TasksA',
        tickIntervalMs: 60_000,
        mobile: {
          swipeThresholdPx: 60,
          agendaSwipeRightAction: 'done',
          agendaSwipeLeftAction: 'none',
          agendaLongPressAction: 'none',
        },
      }),
      saveSettings: async () => {},
      nowFn: () => at(17, clockMinute),
      onShowTaskMenu: () => {
        menuCalls++;
      },
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    const parent = await controller.viewModel.submitDumpLine('Alpha Parent Project');
    const sibling = await controller.viewModel.submitDumpLine('Alpha Sibling Task');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.flush();

    const initialCards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    expect(initialCards).toHaveLength(2);
    const firstCard = initialCards[0]!;

    // 1. Start horizontal drag right on Agenda card: tick during drag must NOT replace card DOM
    firstCard.dispatch('pointerdown', { pointerId: 1, button: 0, clientX: 100, clientY: 50, target: firstCard });
    firstCard.dispatch('pointermove', { pointerId: 1, clientX: 140, clientY: 52 });
    expect(firstCard.classList.contains('is-dragging')).toBe(true);

    // Dragging left when agendaSwipeLeftAction === 'none' must not show swipe-left-active
    firstCard.dispatch('pointermove', { pointerId: 1, clientX: 20, clientY: 52 });
    expect(firstCard.classList.contains('swipe-left-active')).toBe(false);
    expect(firstCard.style.transform).toBe('');

    // Advance clock mid-drag — DOM card must stay intact while dragging
    clockMinute = 25;
    controller.viewModel.tick();
    expect(container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]).toBe(firstCard);
    expect(firstCard.byRole('slot-time').textContent).toBe('17:20');

    // Releasing below threshold flushes the deferred tick cleanly
    firstCard.dispatch('pointerup', { pointerId: 1, clientX: 110, clientY: 52 });
    expect(container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]!.byRole('slot-time').textContent).toBe('17:25');

    // 2. With both swipe actions set to 'none', horizontal move must not lock drag or add is-dragging
    await controller.updateSettings({
      mobile: {
        ...controller.settings.mobile,
        agendaSwipeRightAction: 'none',
        agendaSwipeLeftAction: 'none',
        agendaLongPressAction: 'none',
      },
    });
    const freshCard = container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]!;
    freshCard.dispatch('pointerdown', { pointerId: 2, button: 0, clientX: 100, clientY: 50, target: freshCard });
    freshCard.dispatch('pointermove', { pointerId: 2, clientX: 200, clientY: 52 });
    expect(freshCard.classList.contains('is-dragging')).toBe(false);
    freshCard.dispatch('pointerup', { pointerId: 2, clientX: 200, clientY: 52 });
    expect(menuCalls).toBe(0);

    // 3. Inside a sub-agenda, quick-add fuzzy suggester excludes the active parent task itself
    await controller.viewModel.openSubAgenda(parent!.id);
    container.dispatch('keydown', { key: 'a', target: container });
    const appendInput = container.byRole('append-input');
    appendInput.value = 'Alpha';
    appendInput.dispatch('input');
    const suggestedTaskIds = container
      .queryAll((el) => Boolean(el.getAttribute('data-task-id') && el.classList.contains('sns-fuzzy-item')))
      .map((el) => el.getAttribute('data-task-id'));
    expect(suggestedTaskIds).toContain(sibling!.id);
    expect(suggestedTaskIds).not.toContain(parent!.id);

    // 4. Switching tasksFolder flushes any pending debounced workspace meta writes in the old folder
    controller.viewModel.closeSubAgenda();
    await controller.viewModel.reorderLiquid(sibling!.id, -1); // debounced ordering-only change in TasksA
    await controller.updateSettings({ tasksFolder: 'TasksB' });
    const savedOldMeta = await vault.adapter.read('TasksA/stream-and-stones.md');
    expect(savedOldMeta.indexOf(sibling!.id)).toBeLessThan(savedOldMeta.indexOf(parent!.id));

    controller.unmountView(mounted);
    controller.unload();
  });

  it('guards disabled mobile Triage swipes, sequences Local Menu add-subtask cleanly, and reports done tasks in exportAgendaToFile count', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let capturedMenuActions: Array<{ id: string; action: () => void }> = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
        mobile: {
          swipeThresholdPx: 60,
          swipeRightAction: 'now',
          swipeLeftAction: 'none',
        },
      }),
      saveSettings: async () => {},
      nowFn: () => at(17, 23),
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedMenuActions = (actions ?? []).map((a) => ({ id: a.id, action: a.action }));
      },
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    const t1 = await controller.viewModel.submitDumpLine('Parent Task');
    const t2 = await controller.viewModel.submitDumpLine('Second Task');
    await controller.viewModel.finishDump();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    // 1. Triage card with swipeLeftAction === 'none' must clamp visual drag left to ''
    const triageCard = container.byRole('triage-card');
    triageCard.dispatch('pointerdown', { pointerId: 1, button: 0, clientX: 200, clientY: 50, target: triageCard });
    triageCard.dispatch('pointermove', { pointerId: 1, clientX: 120, clientY: 52 });
    expect(triageCard.style.transform).toBe('');
    triageCard.dispatch('pointerup', { pointerId: 1, clientX: 120, clientY: 52 });
    expect(controller.viewModel.getSnapshot().triageCount).toBe(2);

    // With both Triage swipe directions set to 'none', horizontal drag must not lock is-dragging
    await controller.updateSettings({
      mobile: {
        ...controller.settings.mobile,
        swipeRightAction: 'none',
        swipeLeftAction: 'none',
      },
    });
    const triageCardDisabled = container.byRole('triage-card');
    triageCardDisabled.dispatch('pointerdown', { pointerId: 2, button: 0, clientX: 100, clientY: 50, target: triageCardDisabled });
    triageCardDisabled.dispatch('pointermove', { pointerId: 2, clientX: 200, clientY: 52 });
    expect(triageCardDisabled.classList.contains('is-dragging')).toBe(false);
    triageCardDisabled.dispatch('pointerup', { pointerId: 2, clientX: 200, clientY: 52 });

    // 2. Move to Agenda, mark one task done, and verify exportAgendaToFile counts BOTH todo and done tasks
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.setTaskStatus(t2!.id, 'done');
    const exported = await controller.exportAgendaToFile('Tasks/out.md');
    expect(exported.count).toBe(2);
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('2 task(s)');

    // 3. Trigger Local Menu 'add-subtask' -> opens sub-agenda and quick-append bar with sub-agenda placement
    const menuBtn = container.queryOne((el) => el.getAttribute('data-action') === 'task-menu');
    menuBtn.dispatch('click');
    const addSubtaskAction = capturedMenuActions.find((a) => a.id === 'add-subtask');
    expect(addSubtaskAction).toBeDefined();
    addSubtaskAction!.action();
    await flushMicrotasks();

    expect(controller.viewModel.activeSubAgendaParentId).toBe(t1!.id);
    const appendInput = container.byRole('append-input');
    expect(appendInput.placeholder).toContain('sub-agenda');
    appendInput.value = 'Linked Subtask Via Menu';
    appendInput.dispatch('input');
    appendInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    expect(controller.engine.state.tasks[t1!.id]?.links).toHaveLength(1);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('formats stone anchor status in configured timezone, reports sub-agenda removal, and labels remove action correctly in sub-agenda Local Menu', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const utcDate = new Date('2026-11-22T17:23:00.000Z');
    let capturedMenuActions: Array<{ id: string; label: string }> = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
        timeZone: 'America/New_York',
      }),
      saveSettings: async () => {},
      nowFn: () => utcDate,
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedMenuActions = (actions ?? []).map((a) => ({ id: a.id, label: a.label }));
      },
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Capture 2 tasks: parent and subtask
    await controller.viewModel.appendThought('Parent Goal');
    await controller.viewModel.appendThought('Subtask Task');
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    const parentId = controller.viewModel.getSnapshot().timeline[0]!.kind === 'task'
      ? (controller.viewModel.getSnapshot().timeline[0] as { kind: 'task'; task: { id: string } }).task.id
      : '';

    // Anchor first task at current position: America/New_York (UTC-5) at 17:23 UTC -> 12:23
    await controller.viewModel.anchorStoneAtCurrentPosition(parentId);
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('at 12:23');

    // Open sub-agenda on parent and add subtask
    await controller.viewModel.openSubAgenda(parentId);
    await flushMicrotasks();
    const subtask = await controller.viewModel.appendThought('Subtask Child', { target: 'now-after' });
    await flushMicrotasks();

    // Verify Local Menu remove action has label 'Remove from sub-agenda'
    const menuBtn = container.queryOne((el) => el.getAttribute('data-action') === 'task-menu');
    expect(menuBtn).toBeDefined();
    menuBtn.dispatch('click');
    const removeAction = capturedMenuActions.find((a) => a.id === 'remove');
    expect(removeAction?.label).toBe('Remove from sub-agenda');

    // Remove subtask from sub-agenda -> verify status reports "from sub-agenda"
    await controller.viewModel.removeFromAgenda(subtask!.id);
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      `Removed "Subtask Child" from sub-agenda (press Mod+Z to undo).`,
    );

    controller.unmountView(mounted);
    controller.unload();
  });

  it('wires Load .md file… button in empty and populated Agenda, Local Menu action, and f/F keyboard shortcuts (076)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const loadedPhases: Array<'triage' | 'agenda'> = [];
    let capturedMenuActions: Array<{ id: string; label: string; action: () => void }> = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
      }),
      saveSettings: async () => {},
      nowFn: () => new Date(2026, 10, 22, 17, 23),
      onLoadFile: (targetPhase) => {
        loadedPhases.push(targetPhase);
      },
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedMenuActions = (actions ?? []).map((a) => ({
          id: a.id,
          label: a.label,
          action: a.action,
        }));
      },
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Empty Triage also exposes a 'Load .md file…' button wired to onLoadFile('triage') (078)
    await controller.openPhase('triage');
    await flushMicrotasks();
    const emptyTriageLoadBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'triage-load-file',
    );
    expect(emptyTriageLoadBtn).toBeDefined();
    emptyTriageLoadBtn.dispatch('click');
    await flushMicrotasks();
    expect(loadedPhases).toEqual(['triage']);

    // Switch to empty Agenda: 'Load .md file…' button is rendered and clickable
    await controller.openPhase('agenda');
    await flushMicrotasks();
    const emptyLoadBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'agenda-load-file',
    );
    expect(emptyLoadBtn).toBeDefined();
    expect(emptyLoadBtn.textContent).toBe('Load .md file…');
    emptyLoadBtn.dispatch('click');
    await flushMicrotasks();
    expect(loadedPhases).toEqual(['triage', 'agenda']);

    // Keyboard shortcuts 'f' (agenda.loadFile) and 'F' (triage.loadFile) trigger onLoadFile
    container.dispatch('keydown', { key: 'f', preventDefault: () => {} });
    await flushMicrotasks();
    expect(loadedPhases).toEqual(['triage', 'agenda', 'agenda']);

    container.dispatch('keydown', { key: 'F', shiftKey: true, preventDefault: () => {} });
    await flushMicrotasks();
    expect(loadedPhases).toEqual(['triage', 'agenda', 'agenda', 'triage']);

    // Populate Agenda: 'Load .md file…' button in addWrap and Local Menu 'load-file' action are present
    await controller.viewModel.appendThought('Populated Task', { target: 'now-after' });
    await flushMicrotasks();
    const populatedLoadBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'agenda-load-file',
    );
    expect(populatedLoadBtn).toBeDefined();
    populatedLoadBtn.dispatch('click');
    await flushMicrotasks();
    expect(loadedPhases).toEqual(['triage', 'agenda', 'agenda', 'triage', 'agenda']);

    const menuBtn = container.queryOne((el) => el.getAttribute('data-action') === 'task-menu');
    expect(menuBtn).toBeDefined();
    menuBtn.dispatch('click');
    const loadMenuAction = capturedMenuActions.find((a) => a.id === 'load-file');
    expect(loadMenuAction?.label).toBe('Load .md file into Agenda…');
    loadMenuAction?.action();
    await flushMicrotasks();
    expect(loadedPhases).toEqual(['triage', 'agenda', 'agenda', 'triage', 'agenda', 'agenda']);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('dismisses Triage Replace-vs-Append banner cleanly on Append and Replace, disables buttons to guard double-taps, and prevents stale DOM retention (082)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let currentTime = at(9, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks' }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      idGenerator: (() => {
        let n = 0;
        return () => `task-${++n}`;
      })(),
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Seed two baseline tasks into Agenda
    await controller.viewModel.submitDumpLine('Task Alpha');
    await controller.viewModel.submitDumpLine('Task Beta');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    expect(controller.viewModel.getSnapshot().timeline.length).toBe(2);
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner')).toHaveLength(0);

    // 2. Start a second Dump -> Triage cycle to produce newly triaged items alongside baseline items
    await controller.openPhase('dump');
    await controller.viewModel.submitDumpLine('Task Gamma');
    await controller.viewModel.finishDump();
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().phase).toBe('triage');
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    // View is now in Agenda with a pending Triage Replace-vs-Append Prompt
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    const prompt = controller.viewModel.getSnapshot().pendingTriagePrompt;
    expect(prompt).not.toBeNull();
    expect(prompt?.baselineCount).toBe(2);
    expect(prompt?.newCount).toBe(1);

    // Banner is rendered in the DOM
    const bannerEl = container.queryOne((el) => el.getAttribute('data-role') === 'triage-prompt-banner');
    expect(bannerEl).toBeDefined();

    const appendBtn = container.queryOne((el) => el.getAttribute('data-action') === 'triage-prompt-append');
    const replaceBtn = container.queryOne((el) => el.getAttribute('data-action') === 'triage-prompt-replace');
    expect(appendBtn).toBeDefined();
    expect(replaceBtn).toBeDefined();
    expect(appendBtn?.disabled).toBeFalsy();
    expect(replaceBtn?.disabled).toBeFalsy();

    // 3. Click 'Append' -> both buttons must disable immediately, banner must be removed, and status updated
    appendBtn!.dispatch('click');
    expect(appendBtn?.disabled).toBe(true);
    expect(replaceBtn?.disabled).toBe(true);

    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe('Appended 1 item(s) to Agenda.');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner')).toHaveLength(0);
    expect(controller.viewModel.getSnapshot().timeline.length).toBe(3);

    // Subsequent tick must NOT resurrect the banner or crash
    currentTime = at(9, 1);
    controller.viewModel.tick();
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner')).toHaveLength(0);

    // 4. Test 'Replace' behavior in a fresh Triage cycle
    await controller.openPhase('dump');
    await controller.viewModel.submitDumpLine('Task Delta');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    const replacePrompt = controller.viewModel.getSnapshot().pendingTriagePrompt;
    expect(replacePrompt).not.toBeNull();
    expect(replacePrompt?.baselineCount).toBe(3);
    expect(replacePrompt?.newCount).toBe(1);

    const replaceBannerEl = container.queryOne((el) => el.getAttribute('data-role') === 'triage-prompt-banner');
    expect(replaceBannerEl).toBeDefined();

    const newReplaceBtn = container.queryOne((el) => el.getAttribute('data-action') === 'triage-prompt-replace');
    const newAppendBtn = container.queryOne((el) => el.getAttribute('data-action') === 'triage-prompt-append');
    expect(newReplaceBtn).toBeDefined();
    expect(newAppendBtn).toBeDefined();

    newReplaceBtn!.dispatch('click');
    expect(newReplaceBtn?.disabled).toBe(true);
    expect(newAppendBtn?.disabled).toBe(true);

    await flushMicrotasks();

    // Prompt is cleared, banner is removed, and timeline contains only the replaced task
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner')).toHaveLength(0);
    expect(controller.viewModel.getSnapshot().timeline.length).toBe(1);
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('Replaced Agenda with 1 item(s)');

    // Snapshot archive file was written to vault
    const files = vault.getMarkdownFiles().map((f) => f.path);
    expect(files.some((p) => p.includes('agenda-'))).toBe(true);

    // 5. Test keyboard shortcut dismissal ('a' for append, 'r' for replace)
    await controller.openPhase('dump');
    await controller.viewModel.submitDumpLine('Task Epsilon');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).not.toBeNull();
    expect(container.queryOne((el) => el.getAttribute('data-role') === 'triage-prompt-banner')).toBeDefined();

    container.dispatch('keydown', { key: 'a', preventDefault: () => {} });
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner')).toHaveLength(0);
    expect(controller.viewModel.getSnapshot().statusMessage).toBe('Appended 1 item(s) to Agenda.');

    controller.unmountView(mounted);
    controller.unload();
  });

  it('clears stale Triage prompt on external Vault reload, shows Ghost agenda.remove & Triage/Later Stone hints, updates onShowTaskMenu, and renders dynamic keybinding tooltips (086)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(9, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
        keybindings: {
          'task.setStoneTime': ['T'],
          'task.openEdit': ['e'],
          'task.reorderUp': ['U'],
          'task.reorderDown': ['D'],
          'task.durationDown': ['['],
          'task.durationUp': [']'],
          'task.toggleStone': ['p'],
          'task.openSubAgenda': ['>'],
          'task.rename': ['m'],
          'task.done': ['c'],
          'task.promote': ['P'],
          'triage.now': ['y'],
          'drawer.later': ['B'],
          'overlay.help': ['h'],
          'agenda.remove': ['Delete'],
        },
      }),
      saveSettings: async () => {},
      nowFn: () => now,
      idGenerator: (() => {
        let n = 0;
        return () => `task-${++n}`;
      })(),
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Seed tasks and check dynamic tooltips in Agenda, Later, and Help
    await controller.viewModel.submitDumpLine('First Task');
    await controller.viewModel.submitDumpLine('Stone Meeting');
    await controller.viewModel.submitDumpLine('Deferred Task');
    await controller.viewModel.finishDump();
    await flushMicrotasks();

    // Triage: custom task.setStoneTime ('T') surfaces hint referencing custom triage.now ('y')
    container.dispatch('keydown', { key: 'T', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Send to Now (y) to schedule as a Stone on the timeline.',
    );

    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('later');
    await controller.viewModel.anchorStone('task-2', '10:00', now);
    await flushMicrotasks();

    // Check dynamic tooltips on Agenda task card
    const firstCard = container.queryOne(
      (el) => el.getAttribute('data-task-id') === 'task-1' && el.classList.contains('sns-slot-card'),
    )!;
    expect(firstCard.byAction('reschedule-anchor').title).toContain('(T)');
    expect(firstCard.byAction('open-task').title).toContain('(e)');
    expect(firstCard.byAction('dur-down').title).toContain('([)');
    expect(firstCard.byAction('dur-up').title).toContain('(])');
    expect(firstCard.byAction('toggle-anchor').title).toContain('(p)');
    expect(firstCard.byAction('open-sub-agenda').title).toContain('(>)');
    expect(firstCard.byAction('start-rename').title).toContain('(m)');

    // Check Ghost slot responds to agenda.remove ('Delete') with ephemeral hint
    const ghostIdx = controller.viewModel
      .getSnapshot()
      .timeline.findIndex((s) => s.kind === 'ghost');
    expect(ghostIdx).toBeGreaterThanOrEqual(0);
    // Move selection onto Ghost slot
    for (let i = 0; i < ghostIdx; i++) {
      container.dispatch('keydown', { key: 'j', target: container });
    }
    container.dispatch('keydown', { key: 'Delete', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('Ghost slot is ephemeral');

    // Check Later drawer tooltips + task.setStoneTime ('T') hint
    container.dispatch('keydown', { key: 'B', target: container });
    await flushMicrotasks();
    expect(container.byAction('close-later').title).toContain('(B / Esc)');
    expect(container.byAction('promote').title).toContain('(P)');
    expect(container.byAction('open-sub-agenda').title).toContain('(>)');
    expect(container.byAction('done').title).toContain('(c)');
    container.dispatch('keydown', { key: 'T', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Promote to Now (P) to schedule as a Stone on the timeline.',
    );
    container.dispatch('keydown', { key: 'Escape', target: container });
    await flushMicrotasks();

    // Check Help overlay close button uses dynamic overlay.help ('h')
    container.dispatch('keydown', { key: 'h', target: container });
    await flushMicrotasks();
    expect(container.byAction('close-help').title).toContain('(Esc / h)');
    container.dispatch('keydown', { key: 'Escape', target: container });
    await flushMicrotasks();

    // Check updateOptions updates onShowTaskMenu callback
    let updatedMenuInvoked = false;
    mounted.updateOptions({
      onShowTaskMenu: () => {
        updatedMenuInvoked = true;
      },
    });
    const menuBtn = firstCard.byAction('task-menu');
    menuBtn.dispatch('click');
    expect(updatedMenuInvoked).toBe(true);

    // 2. Trigger Triage Replace-vs-Append prompt, then simulate external Vault meta change + reload
    await controller.openPhase('dump');
    await controller.viewModel.submitDumpLine('New Triage Item');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.flush();
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).not.toBeNull();
    expect(
      container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner'),
    ).toHaveLength(1);

    const metaPath = 'Tasks/stream-and-stones.md';
    const metaRaw = await vault.adapter.read(metaPath);
    await vault.adapter.write(
      metaPath,
      metaRaw.replace('- [[task-1]]\n', ''),
    );
    await controller.reloadFromVault();
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(
      container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner'),
    ).toHaveLength(0);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('dismisses Triage prompt on Sub-Agenda open, shows prompt keyhints, handles mobile Sub-Agenda defer swipe, and renders dynamic tooltips/hints/onLoadFile (087)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(9, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
        keybindings: {
          'phase.triage': ['F2'],
          'phase.agenda': ['F3'],
          'history.undo': ['z'],
          'ghost.materialize': ['g'],
          'subAgenda.back': ['B'],
          'task.setStoneTime': ['T'],
          'task.toggleStone': ['p'],
          'task.openEdit': ['e'],
          'agenda.remove': ['Delete'],
        },
        mobile: {
          agendaSwipeLeftAction: 'defer',
          agendaSwipeRightAction: 'done',
          swipeThresholdPx: 60,
          dragStartSlopPx: 4,
          touchEdgeGuardPx: 10,
        },
      }),
      saveSettings: async () => {},
      nowFn: () => now,
      idGenerator: (() => {
        let n = 0;
        return () => `task-${++n}`;
      })(),
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Seed baseline task + Stone (with Ghost gap) + subtask
    await controller.viewModel.submitDumpLine('Parent Task');
    await controller.viewModel.submitDumpLine('Stone Sync');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.anchorStone('task-2', '10:30', now);
    await controller.viewModel.engine.addSubtaskToParent('task-1', 'Nested Child', {}, now);
    await flushMicrotasks();

    // 2. Check dynamic Ghost ephemeral status & Stone reorder status & Help overlay keys
    const ghostIdx = controller.viewModel
      .getSnapshot()
      .timeline.findIndex((s) => s.kind === 'ghost');
    expect(ghostIdx).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < ghostIdx; i++) {
      container.dispatch('keydown', { key: 'j', target: container });
    }
    container.dispatch('keydown', { key: 'Delete', target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Ghost slot is ephemeral — press g to materialize it.',
    );

    // Move to Stone and try reorder -> uses dynamic task.setStoneTime ('T') & task.toggleStone ('p')
    container.dispatch('keydown', { key: 'j', target: container });
    container.dispatch('keydown', { key: 'J', shiftKey: true, target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Stones are ordered chronologically by due time (press T to reschedule or p to unanchor).',
    );

    // Help overlay shows configured Dump Normal phase keys & ghost.materialize ('g')
    container.dispatch('keydown', { key: '?', target: container });
    await flushMicrotasks();
    const helpDialog = container.byRole('help-dialog');
    const helpTexts = helpDialog.queryAll(() => true).map((el) => el.textContent ?? '');
    expect(helpTexts.some((txt) => txt.includes('Normal mode (then F2/F3, i to type)'))).toBe(true);
    expect(helpTexts).toContain('e / g');
    container.dispatch('keydown', { key: 'Escape', target: container });
    await flushMicrotasks();

    // 3. updateOptions toggles Load .md file button dynamically
    expect(
      container.queryAll((el) => el.getAttribute('data-action') === 'agenda-load-file'),
    ).toHaveLength(0);
    mounted.updateOptions({ onLoadFile: () => {} });
    expect(
      container.queryAll((el) => el.getAttribute('data-action') === 'agenda-load-file'),
    ).toHaveLength(1);
    mounted.updateOptions({ onLoadFile: undefined });
    expect(
      container.queryAll((el) => el.getAttribute('data-action') === 'agenda-load-file'),
    ).toHaveLength(0);

    // 4. Trigger Triage Replace-vs-Append prompt and verify contextual footer keyhints
    await controller.openPhase('dump');
    await controller.viewModel.submitDumpLine('Newly Triaged');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).not.toBeNull();
    const hintParts = container
      .byRole('keyhints')
      .queryAll(() => true)
      .map((el) => el.textContent ?? '')
      .filter(Boolean);
    expect(hintParts).toEqual(['r', 'replace', 'n', 'no export', 'a/Enter', 'append', 'z', 'undo']);

    // 5. Opening Sub-Agenda dismisses pendingTriagePrompt cleanly & shows contextual Remove tooltip
    await controller.viewModel.openSubAgenda('task-1');
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(
      container.queryAll((el) => el.getAttribute('data-role') === 'triage-prompt-banner'),
    ).toHaveLength(0);

    const subCard = container.queryOne(
      (el) => el.classList.contains('sns-slot-card') && el.getAttribute('data-slot-kind') === 'task',
    )!;
    const removeBtn = subCard.queryOne(
      (el) => el.getAttribute('data-action') === 'remove',
    )!;
    expect(removeBtn.title).toBe('Remove from sub-agenda (Delete)');

    // 6. Mobile swipe left ('defer') on Sub-Agenda subtask surfaces truthful status with dynamic back key ('B')
    subCard.dispatch('pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      clientX: 200,
      clientY: 100,
      target: subCard,
    });
    subCard.dispatch('pointermove', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 110,
      clientY: 100,
    });
    subCard.dispatch('pointerup', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 110,
      clientY: 100,
    });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Subtask is not in root Now agenda (B to return).',
    );

    controller.unmountView(mounted);
    controller.unload();
  });

  it('uses fresh slot time in Local Menu after ticks, shields Later & focused buttons from key hijack, avoids X focus-steal, suppresses cancelled-swipe/long-press clicks, clears stale sub-agenda/triage baseline, dismisses overlays on Command Palette phase switch, and serializes folder switches (090)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let currentTime = at(9, 0);
    let openedTaskId: string | null = null;
    let capturedMenuActions: Array<{ id: string; label: string; action: () => void }> = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => currentTime,
      openTaskFile: (p) => {
        openedTaskId = p;
      },
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedMenuActions = (actions ?? []).map((a) => ({
          id: a.id,
          label: a.label,
          action: a.action,
        }));
      },
      idGenerator: (() => {
        let n = 0;
        return () => `t90-${++n}`;
      })(),
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Seed 1 task in Agenda and 1 task in Later
    await controller.viewModel.submitDumpLine('Morning Focus');
    await controller.viewModel.submitDumpLine('Parked Idea');
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('later');
    await flushMicrotasks();

    // Advance clock via Fast Path 1b (09:00 -> 09:15) without rebuilding cards
    const cardBeforeTick = container.queryOne(
      (el) => el.getAttribute('data-task-id') === 't90-1' && el.classList.contains('sns-slot-card'),
    )!;
    currentTime = at(9, 15);
    controller.viewModel.tick();
    await flushMicrotasks();

    // Local Menu 'Set Stone time…' MUST use live 09:15 instead of stale 09:00
    cardBeforeTick.byAction('task-menu').dispatch('click');
    const setStoneAction = capturedMenuActions.find((a) => a.id === 'set-stone-time');
    expect(setStoneAction).toBeDefined();
    setStoneAction!.action();
    await flushMicrotasks();
    const anchorInput = container.queryOne((el) => el.getAttribute('data-role') === 'anchor-input');
    expect(anchorInput?.value).toBe('09:15');
    anchorInput!.dispatch('keydown', { key: 'Escape', target: anchorInput! });
    await flushMicrotasks();

    // 2. Pressing unmodified Enter/Space on a focused <button> is NOT intercepted by Agenda shortcuts
    const someBtn = container.queryOne((el) => el.tagName === 'BUTTON')!;
    let enterPrevented = false;
    let spacePrevented = false;
    container.dispatch('keydown', {
      key: 'Enter',
      target: someBtn,
      preventDefault: () => {
        enterPrevented = true;
      },
    });
    container.dispatch('keydown', {
      key: ' ',
      target: someBtn,
      preventDefault: () => {
        spacePrevented = true;
      },
    });
    expect(enterPrevented).toBe(false);
    expect(spacePrevented).toBe(false);

    // 3. Pressing X (agenda.clearDone) with 0 done tasks does NOT arm pendingFocusTarget / steal focus on next tick
    const rootBeforeX = container.queryOne((el) => el.classList.contains('sns-root'))!;
    container.dispatch('keydown', { key: 'X', shiftKey: true, target: container });
    await flushMicrotasks();
    doc.activeElement = null; // User focused another Obsidian pane
    currentTime = at(9, 16);
    controller.viewModel.tick();
    await flushMicrotasks();
    expect(doc.activeElement).not.toBe(rootBeforeX);

    // 4. Cancelled / sub-threshold horizontal drag on Agenda card suppresses synthetic post-pointerup click
    openedTaskId = null;
    const liveCard = container.queryOne(
      (el) => el.getAttribute('data-task-id') === 't90-1' && el.classList.contains('sns-slot-card'),
    )!;
    const titleBtn = liveCard.byAction('open-task');
    liveCard.dispatch('pointerdown', {
      pointerId: 7,
      pointerType: 'touch',
      button: 0,
      clientX: 100,
      clientY: 100,
      target: titleBtn,
    });
    liveCard.dispatch('pointermove', {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 140, // > 6px slop, < 72px swipe threshold (cancelled drag!)
      clientY: 100,
    });
    liveCard.dispatch('pointerup', {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 140,
      clientY: 100,
    });
    titleBtn.dispatch('click');
    await flushMicrotasks();
    expect(openedTaskId).toBeNull();

    // 5. pendingTriagePrompt does NOT hijack 'r' while Later drawer is open (opens Later rename instead of replacing Agenda!)
    await controller.openPhase('dump');
    await controller.viewModel.submitDumpLine('Extra Triaged');
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('now');
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).not.toBeNull();
    const agendaCountBeforeLaterR = controller.viewModel.getSnapshot().timeline.length;

    container.dispatch('keydown', { key: 'L', shiftKey: true, target: container });
    await flushMicrotasks();
    container.dispatch('keydown', { key: 'r', target: container });
    await flushMicrotasks();
    // Must open rename editor in Later, NOT trigger Replace on Agenda!
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).not.toBeNull();
    expect(controller.viewModel.getSnapshot().timeline.length).toBe(agendaCountBeforeLaterR);
    expect(container.queryOne((el) => el.getAttribute('data-role') === 'rename-input')).toBeDefined();

    // 6. Command Palette openPhase('dump') dismisses Later drawer so Brain Dump input mounts cleanly
    await controller.openPhase('dump');
    await flushMicrotasks();
    expect(container.queryOne((el) => el.getAttribute('data-role') === 'dump-input')).toBeDefined();
    expect(container.queryAll((el) => el.classList.contains('sns-later-drawer'))).toHaveLength(0);

    // 7. finishDump() with empty Triage queue does NOT leak stale triageBaselineNowIds
    await controller.viewModel.finishDump(); // Triage is empty -> lands in Agenda
    await controller.viewModel.appendThought('Direct Added', { target: 'now-after' });
    await controller.openPhase('triage');
    await controller.viewModel.appendThought('Sent To Later', { target: 'triage-next' });
    await controller.viewModel.triageDecision('later'); // 0 new Now tasks!
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();

    // 8. Undo out of Sub-Agenda opened from Triage clears subAgendaStack
    await controller.openPhase('triage');
    const subParent = await controller.viewModel.appendThought('Sub Parent From Triage', {
      target: 'triage-next',
    });
    expect(subParent).not.toBeNull();
    await controller.viewModel.openSubAgenda(subParent!.id);
    expect(controller.viewModel.activeSubAgendaParentId).toBe(subParent!.id);
    await controller.viewModel.undo();
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');
    expect(controller.viewModel.activeSubAgendaParentId).toBeNull();

    // 9. Triage swipe guard: if triageQueue[0] changes mid-drag, triageDecision(action, task.id) rejects stale swipe
    const triagedStale = await controller.viewModel.triageDecision('now', 'non-matching-id');
    expect(triagedStale).toBe(false);

    // 10. Concurrent updateSettings({ tasksFolder }) serializes and binds to the final folder
    const p1 = controller.updateSettings({ tasksFolder: 'FolderOne' });
    const p2 = controller.updateSettings({ tasksFolder: 'FolderTwo' });
    await Promise.all([p1, p2]);
    expect(controller.settings.tasksFolder).toBe('FolderTwo');
    expect(controller.repository.tasksFolder).toBe('FolderTwo');

    controller.unmountView(mounted);
    controller.unload();
  });

  it('enables move-up and move-down buttons across stone boundaries in Agenda and Sub-Agenda (112)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(9, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => now,
      idGenerator: (() => {
        let n = 0;
        return () => `t112-${++n}`;
      })(),
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Seed 3 tasks: Task A (liquid), Meeting Stone (stone at 10:30), Task C (liquid)
    await controller.viewModel.submitDumpLine('Task A');
    await controller.viewModel.submitDumpLine('Meeting Stone');
    await controller.viewModel.submitDumpLine('Task C');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.anchorStone('t112-2', '10:30', now);
    await flushMicrotasks();

    expect(controller.viewModel.engine.state.nowOrder).toEqual(['t112-1', 't112-2', 't112-3']);

    // Find move-up and move-down buttons on Task C (t112-3, positioned after Meeting Stone)
    const task3MoveUp = container.queryOne(
      (el) =>
        el.getAttribute('data-action') === 'move-up' &&
        el.getAttribute('data-task-id') === 't112-3',
    );
    expect(task3MoveUp).toBeDefined();
    // In card 112, moving up across the stone boundary is enabled!
    expect(task3MoveUp!.disabled).toBe(false);

    // Task C is at the bottom of the Agenda, so move-down is disabled
    const task3MoveDown = container.queryOne(
      (el) =>
        el.getAttribute('data-action') === 'move-down' &&
        el.getAttribute('data-task-id') === 't112-3',
    );
    expect(task3MoveDown).toBeDefined();
    expect(task3MoveDown!.disabled).toBe(true);

    // Click move-up on Task C -> swaps Task C before Meeting Stone!
    task3MoveUp!.dispatch('click', {});
    await flushMicrotasks();

    expect(controller.viewModel.engine.state.nowOrder).toEqual(['t112-1', 't112-3', 't112-2']);

    // Now Task C can move down (past Meeting Stone) or move up (past Task A)
    const task3MoveDownAfter = container.queryOne(
      (el) =>
        el.getAttribute('data-action') === 'move-down' &&
        el.getAttribute('data-task-id') === 't112-3',
    );
    expect(task3MoveDownAfter!.disabled).toBe(false);

    const task3MoveUpAfter = container.queryOne(
      (el) =>
        el.getAttribute('data-action') === 'move-up' &&
        el.getAttribute('data-task-id') === 't112-3',
    );
    expect(task3MoveUpAfter!.disabled).toBe(false);

    // Now verify Task A (t112-1): move-up is disabled (at top of nowOrder), move-down is enabled
    const task1MoveUp = container.queryOne(
      (el) =>
        el.getAttribute('data-action') === 'move-up' &&
        el.getAttribute('data-task-id') === 't112-1',
    );
    expect(task1MoveUp!.disabled).toBe(true);

    const task1MoveDown = container.queryOne(
      (el) =>
        el.getAttribute('data-action') === 'move-down' &&
        el.getAttribute('data-task-id') === 't112-1',
    );
    expect(task1MoveDown!.disabled).toBe(false);

    // Stone itself (t112-2) does not render move-up or move-down buttons
    const stoneMoveUp = container.queryAll(
      (el) =>
        el.getAttribute('data-action') === 'move-up' &&
        el.getAttribute('data-task-id') === 't112-2',
    );
    expect(stoneMoveUp).toHaveLength(0);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('card 120: Brain Dump uses an auto-expanding textarea allowing long thoughts to word wrap naturally', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(10, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => now,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);
    await controller.openPhase('dump');

    const dumpInput = container.byRole('dump-input');
    expect(dumpInput.tagName).toBe('TEXTAREA');
    expect(dumpInput.getAttribute('rows')).toBe('1');
    expect(dumpInput.getAttribute('enterkeyhint')).toBe('send');

    // Simulate typing a long thought
    const longThought =
      'This is a very long thought that previously could not word wrap in an input field and was difficult to navigate';
    dumpInput.value = longThought;
    (dumpInput as any).scrollHeight = 56;
    dumpInput.dispatch('input');

    expect(controller.viewModel.getSnapshot().phase).toBe('dump');
    expect(dumpInput.style.height).toBe('56px');

    // Enter submits the thought cleanly
    dumpInput.dispatch('keydown', { key: 'Enter', shiftKey: false });
    await flushMicrotasks();

    // After submit, draft is cleared and queued count updates
    expect(dumpInput.value).toBe('');
    expect(controller.viewModel.getSnapshot().triageCount).toBe(1);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('card 121: renders clickable file links in system status messages for both bare and quoted .md paths', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(10, 0);
    const openedPaths: string[] = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => now,
      openTaskFile: (vaultPath) => {
        openedPaths.push(vaultPath);
      },
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);
    await controller.openPhase('agenda');

    controller.viewModel.setTransientStatus(
      'Replaced Agenda with 10 item(s) (snapshot saved to StreamAgenda-2026-11-30-1659.md).',
    );
    await flushMicrotasks();

    const snapshotLink = container.byRole('status-link');
    expect(snapshotLink.textContent).toBe('StreamAgenda-2026-11-30-1659.md');
    expect(snapshotLink.getAttribute('data-path')).toBe('StreamAgenda-2026-11-30-1659.md');
    snapshotLink.dispatch('click');
    await flushMicrotasks();
    expect(openedPaths).toEqual(['StreamAgenda-2026-11-30-1659.md']);

    // Quoted path with spaces also becomes clickable without including surrounding quotes
    controller.viewModel.setTransientStatus('Loaded 3 task(s) from "Daily/My Plan.md" into agenda.');
    await flushMicrotasks();
    const quotedLink = container.byRole('status-link');
    expect(quotedLink.textContent).toBe('Daily/My Plan.md');
    quotedLink.dispatch('click');
    await flushMicrotasks();
    expect(openedPaths).toEqual(['StreamAgenda-2026-11-30-1659.md', 'Daily/My Plan.md']);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('battery & idle guard: runs 0 timers when unmounted or hidden, and aligns ticks to minute boundaries when visible', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 10, 19, 17, 23, 30, 0));
      const vault = new InMemoryVault();
      const doc = new FakeDocument();
      const container = new FakeElement('div', doc);
      container.isRootContainer = true;

      const controller = new StreamAndStonesPluginController({
        vault,
        loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 5_000 }),
        saveSettings: async () => {},
        alignTicksToMinute: true,
      });

      await controller.load();
      // 0 mounted views -> 0 timers scheduled
      expect(vi.getTimerCount()).toBe(0);

      const mounted = controller.mountView(container, doc);
      // Mounted & visible -> 1 minute-aligned timeout scheduled (~30.05s from :30.000)
      expect(vi.getTimerCount()).toBe(1);

      const tickSpy = vi.spyOn(controller.viewModel, 'tick');
      // Advancing 25s (5x the old 5s interval) does NOT wake up the JS thread
      await vi.advanceTimersByTimeAsync(25_000);
      expect(tickSpy).not.toHaveBeenCalled();

      // Advancing past the minute boundary (:30 -> :00.050) fires once and schedules next minute
      await vi.advanceTimersByTimeAsync(5_100);
      expect(tickSpy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(1);

      // Backgrounding / hiding cancels all tick timers (0 wakeups while hidden)
      controller.setVisible(false);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(tickSpy).toHaveBeenCalledTimes(1);

      // Returning to foreground immediately ticks and resumes minute-aligned timer
      controller.setVisible(true);
      expect(tickSpy).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(1);

      // Unmounting the last view cancels all tick timers again
      controller.unmountView(mounted);
      expect(vi.getTimerCount()).toBe(0);

      controller.unload();
    } finally {
      vi.useRealTimers();
    }
  });

  it('surfaces scoped external Vault notes in Quick-Add without mutating target files, resolves open path, and blocks Sub-Agenda edits', async () => {
    const vault = new InMemoryVault();
    const externalNoteContent = '# Q4 Architecture Plan\n\nOriginal untouched prose.\n';
    await vault.create('Projects/Q4 Architecture Plan.md', externalNoteContent);

    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        quickAddScope: 'vault',
        tickIntervalMs: 60_000,
      }),
      saveSettings: async () => {},
      getExternalVaultIndex: () => buildVaultPathIndex(['Projects/Q4 Architecture Plan.md']),
    });

    await controller.load();
    await controller.viewModel.finishDump();
    controller.mountView(container, doc);

    // Open Quick-Add in Agenda and type 'q4'
    container.dispatch('keydown', { key: 'a', target: container });
    const appendInput = container.byRole('append-input');
    appendInput.value = 'q4';
    appendInput.dispatch('input');

    const externalItem = container
      .queryAll((el) => el.getAttribute('data-external-path') === 'Projects/Q4 Architecture Plan.md')[0];
    expect(externalItem).toBeTruthy();

    // Select the external note match -> adds to Agenda as read-only pointer
    externalItem!.dispatch('click');
    await flushMicrotasks();

    const extTasks = Object.values(controller.engine.state.tasks).filter(
      (t) => t.externalPath === 'Projects/Q4 Architecture Plan.md',
    );
    expect(extTasks).toHaveLength(1);
    const extTask = extTasks[0]!;
    expect(extTask.readOnly).toBe(true);
    expect(controller.getTaskFilePath(extTask.id)).toBe('Projects/Q4 Architecture Plan.md');

    // Target file on disk is 100% untouched and no proxy file was created in Tasks/
    expect(await vault.read(vault.getAbstractFileByPath('Projects/Q4 Architecture Plan.md') as ObsidianTFile)).toBe(
      externalNoteContent,
    );
    expect(vault.getMarkdownFiles().filter((f) => f.path.startsWith('Tasks/') && f.path !== 'Tasks/stream-and-stones.md')).toHaveLength(0);

    // Opening as Sub-Agenda is blocked cleanly with status message
    await controller.viewModel.openSubAgenda(extTask.id);
    expect(controller.viewModel.activeSubAgendaParentId).toBeNull();
    expect(controller.viewModel.getSnapshot().statusMessage).toMatch(/Read-only external note/i);

    controller.unload();
  });

  it('wires configured locale end-to-end into PersistentEngine, ViewModel status messages, Quick-Add, and live settings updates', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        locale: 'hu',
        tickIntervalMs: 60_000,
      }),
      saveSettings: async () => {},
    });

    await controller.load();
    await controller.viewModel.finishDump();
    controller.mountView(container, doc);

    expect(controller.engine.locale).toBe('hu');
    expect(controller.viewModel.timeOptions.locale).toBe('hu');
    // Visible header tabs reflect Hungarian locale immediately on initial mount
    const huHeaderText = container
      .queryAll((el) => el.classList.contains('sns-tab-label'))
      .map((el) => el.textContent);
    expect(huHeaderText).toEqual(['Gyűjtés', 'Szűrés', 'Napirend']);
    expect(
      container.queryOne((el) => el.getAttribute('data-action') === 'toggle-later')?.textContent,
    ).toBe('Később');

    // Quick-Add placeholder uses Hungarian catalog
    container.dispatch('keydown', { key: 'a', target: container });
    const appendInputHu = container.byRole('append-input');
    expect(appendInputHu.getAttribute('placeholder')).toContain('Napirend');

    // Undo finishDump emits Hungarian status, then second Undo when stack is empty emits Hungarian empty status
    await controller.viewModel.undo();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe('Utolsó művelet visszavonva.');
    await controller.viewModel.undo();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe('Nincs visszavonható művelet.');

    // Switching locale live to German rebuilds header tabs & Quick-Add immediately (not swallowed by Fast Path)
    await controller.viewModel.finishDump();
    await controller.updateSettings({ locale: 'de' });
    expect(controller.engine.locale).toBe('de');
    expect(controller.viewModel.timeOptions.locale).toBe('de');
    const deHeaderText = container
      .queryAll((el) => el.classList.contains('sns-tab-label'))
      .map((el) => el.textContent);
    expect(deHeaderText).toEqual(['Sammeln', 'Triage', 'Agenda']);
    expect(
      container.queryOne((el) => el.getAttribute('data-action') === 'toggle-later')?.textContent,
    ).toBe('Später');

    container.dispatch('keydown', { key: 'a', target: container });
    const appendInputDe = container.byRole('append-input');
    expect(appendInputDe.getAttribute('placeholder')).toBe('Aufgabe zur Agenda hinzufügen…');

    await controller.viewModel.undo();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Letzte Aktion rückgängig gemacht.',
    );
    await controller.viewModel.undo();
    expect(controller.viewModel.getSnapshot().statusMessage).toBe('Nichts zum Rückgängigmachen.');

    controller.unload();
  });

  it('emits exactly once on toggleHideDone / toggleArrangeMode and uses live task data in Local Menu rename', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let capturedActions: readonly TaskMenuAction[] = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedActions = actions ?? [];
      },
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');
    const task = (await controller.viewModel.appendThought('Original Name', { target: 'now-after' }))!;
    controller.mountView(container, doc);

    // 1. Verify toggleHideDone & toggleArrangeMode emit strictly once per call (no double-emit)
    let emissions = 0;
    const unsub = controller.viewModel.subscribe(() => {
      emissions++;
    });
    emissions = 0; // reset after initial subscribe emission
    controller.viewModel.toggleHideDone();
    expect(emissions).toBe(1);
    emissions = 0;
    controller.viewModel.toggleArrangeMode();
    expect(emissions).toBe(1);
    unsub();

    // 2. Open task menu, rename task behind the scenes, then invoke menu's Rename action -> populates fresh title
    const menuBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'task-menu' && el.getAttribute('data-task-id') === task.id,
    )!;
    menuBtn.dispatch('click', { clientX: 50, clientY: 50 });
    await controller.viewModel.renameTask(task.id, 'Updated Externally');

    const renameAction = capturedActions.find((a) => a.id === 'rename')!;
    renameAction.action();
    const renameInput = container.byRole('rename-input');
    expect(renameInput.value).toBe('Updated Externally');

    controller.unload();
  });

  it('reports truthful export counts with hideDone, renders sub-agenda hidden-done state, skips pinned done on reorder, shows externalPath tooltips, and caches Quick-Add vault index per session', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let indexFetchCount = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => at(10, 0),
      getExternalVaultIndex: () => {
        indexFetchCount++;
        return [
          {
            path: 'Projects/Roadmap.md',
            lowerPath: 'projects/roadmap.md',
            stem: 'Roadmap',
            lowerStem: 'roadmap',
            folder: 'Projects',
          },
        ];
      },
    });
    await controller.load();
    await controller.viewModel.setPhase('agenda');

    const t1 = (await controller.viewModel.appendThought('First Liquid', { target: 'now-after' }))!;
    const tDone = (await controller.viewModel.appendThought('Done Middle', { target: 'now-after' }))!;
    const t2 = (await controller.viewModel.appendThought('Second Liquid', { target: 'now-after' }))!;
    await controller.viewModel.setTaskStatus(tDone.id, 'done');
    const mounted = controller.mountView(container, doc);

    // 1. Pinned done task has disabled ↑/↓ buttons and reorderLiquid reports pinned message
    const doneUpBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'move-up' && el.getAttribute('data-task-id') === tDone.id,
    );
    const doneDownBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'move-down' && el.getAttribute('data-task-id') === tDone.id,
    );
    expect(doneUpBtn?.disabled).toBe(true);
    expect(doneDownBtn?.disabled).toBe(true);
    await controller.viewModel.reorderLiquid(tDone.id, 1);
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Completed task is pinned at completion time.',
    );

    // 2. Moving t1 down skips pinned tDone in 1 step -> t2 moves ahead of t1
    await controller.viewModel.reorderLiquid(t1.id, 1);
    const todoOrder = controller.viewModel
      .getSnapshot()
      .timeline.filter((s) => s.kind === 'task' && s.task.status === 'todo')
      .map((s) => (s.kind === 'task' ? s.task.id : ''));
    expect(todoOrder).toEqual([t2.id, t1.id]);

    // 3. Export while hideDone is enabled reports all 3 exported tasks (2 visible + 1 hidden done)
    controller.viewModel.toggleHideDone();
    const exported = await controller.exportAgendaToFile();
    expect(exported.count).toBe(3);
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('(3 task(s))');

    // 4. Sub-agenda with only completed subtasks + hideDone renders hidden-subtasks message & Show done button
    const subDone = await controller.engine.addSubtaskToParent(t1.id, 'Finished Sub', {}, at(9, 10));
    await controller.viewModel.setTaskStatus(subDone.id, 'done');
    await controller.viewModel.openSubAgenda(t1.id);
    const emptyText = container.queryOne((el) => el.classList.contains('sns-empty'))?.textContent;
    expect(emptyText).toBe('All 1 completed subtask(s) hidden.');
    const showDoneBtn = container.queryOne(
      (el) => el.getAttribute('data-action') === 'agenda-show-done',
    );
    expect(showDoneBtn?.textContent).toBe('Show done (1)');
    showDoneBtn!.dispatch('click');
    expect(controller.viewModel.getSnapshot().hideDone).toBe(false);
    controller.viewModel.closeSubAgenda();

    // 5. External note tooltip uses externalPath instead of synthetic ext-...md
    const ext = await controller.viewModel.addExternalNote('Projects/Roadmap.md', {
      target: 'now-after',
    });
    const extTitleBtn = container.queryOne(
      (el) => el.getAttribute('data-role') === 'slot-title' && el.getAttribute('data-task-id') === ext.id,
    );
    expect(extTitleBtn?.title).toContain('Open Projects/Roadmap.md');
    expect(extTitleBtn?.title).not.toContain(`${ext.id}.md`);

    // 6. Quick-Add caches getExternalVaultIndex() once per open session across multiple keystrokes
    indexFetchCount = 0;
    container.dispatch('keydown', { key: 'a', target: container });
    const appendInput = container.byRole('append-input');
    for (const q of ['r', 'ro', 'roa', 'road', 'roadm']) {
      appendInput.value = q;
      appendInput.dispatch('input');
    }
    expect(indexFetchCount).toBe(1);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('guards done-task defer, isolates Sub-Agenda external note routing, and filters external Local Menu actions (Card 140)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;
    let capturedMenuActions: readonly TaskMenuAction[] = [];
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', quickAddScope: 'vault', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => at(10, 0),
      idGenerator: () => `c140-${++seq}`,
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedMenuActions = actions ?? [];
      },
    });
    await controller.load();

    const mounted = controller.mountView(container, doc);

    const parent = await controller.viewModel.appendThought('Project Parent', { target: 'now-after' });
    const doneTask = await controller.viewModel.appendThought('Already Done', { target: 'now-after' });
    await controller.viewModel.setPhase('agenda');
    await controller.viewModel.setTaskStatus(doneTask!.id, 'done');

    // 1. Desktop card for done task hides Defer button, Local Menu omits Defer, and deferToLater surfaces error gracefully
    const doneCard = container.queryOne(
      (el) => el.getAttribute('data-task-id') === doneTask!.id && el.classList.contains('sns-slot-card'),
    );
    expect(doneCard.queryAll((el) => el.getAttribute('data-action') === 'defer')).toHaveLength(0);

    doneCard.byAction('task-menu').dispatch('click');
    expect(capturedMenuActions.some((a) => a.id === 'defer')).toBe(false);

    await controller.viewModel.deferToLater(doneTask!.id);
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('Cannot defer completed task');
    expect(controller.engine.state.laterOrder).toEqual([]);

    // 2. External read-only note Local Menu hides open-sub-agenda and add-subtask
    const extRoot = await controller.viewModel.addExternalNote('Notes/Architecture.md', {
      target: 'now-after',
    });
    const extCard = container.queryOne(
      (el) => el.getAttribute('data-task-id') === extRoot.id && el.classList.contains('sns-slot-card'),
    )!;
    extCard.byAction('task-menu').dispatch('click');
    expect(capturedMenuActions.some((a) => a.id === 'open-sub-agenda')).toBe(false);
    expect(capturedMenuActions.some((a) => a.id === 'add-subtask')).toBe(false);
    expect(capturedMenuActions.some((a) => a.id === 'defer')).toBe(true);

    // 3. Inside a Sub-Agenda, addExternalNote routes atomically by placement without polluting laterOrder
    await controller.viewModel.openSubAgenda(parent!.id);
    const extSub = await controller.viewModel.addExternalNote('Notes/SubDoc.md', {
      target: 'now-after',
    });
    expect(controller.engine.state.tasks[parent!.id]?.links).toContain('Notes/SubDoc');
    expect(controller.engine.state.tasks[parent!.id]?.body).toContain('[[Notes/SubDoc|SubDoc]]');
    expect(controller.engine.state.laterOrder).toEqual([]);

    // Adding an external note with target 'later-after' while inside Sub-Agenda goes to Later (NOT Sub-Agenda!)
    const extLater = await controller.viewModel.addExternalNote('Notes/LaterRef.md', {
      target: 'later-after',
    });
    expect(controller.engine.state.laterOrder).toContain(extLater.id);
    expect(controller.engine.state.tasks[parent!.id]?.links).not.toContain(extLater.id);

    // Adding an external note with target 'triage-next' while inside Sub-Agenda goes to Triage (NOT Sub-Agenda!)
    const extTriage = await controller.viewModel.addExternalNote('Notes/TriageRef.md', {
      target: 'triage-next',
    });
    expect(controller.engine.state.triageQueue).toContain(extTriage.id);
    expect(controller.engine.state.tasks[parent!.id]?.links).not.toContain(extTriage.id);

    // 4. Later drawer tooltip shows externalPath for external notes
    container.dispatch('keydown', { key: 'L', target: container });
    const laterExtTitle = container.queryOne(
      (el) => el.getAttribute('data-action') === 'open-task' && el.getAttribute('data-task-id') === extLater.id,
    );
    expect(laterExtTitle?.title).toContain('Open Notes/LaterRef.md');

    controller.unmountView(mounted);
    controller.unload();
  });

  it('invalidates ViewModel snapshot/derived caches on live locale switch, hides external open-sub-agenda buttons, and blocks ancestor cycles in nested Sub-Agenda Quick-Add (141)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', locale: 'en' }),
      saveSettings: async () => {},
      nowFn: () => at(10, 0),
      idGenerator: () => `c141-${++seq}`,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const grand = (await controller.viewModel.appendThought('Grandparent Goal', {
      target: 'now-after',
    }))!;
    await controller.viewModel.setPhase('agenda');

    // Create a Ghost gap by anchoring a Stone at 10:45 (leaving a 15m gap after 30m Grandparent)
    const stone = (await controller.viewModel.appendThought('Stone Meeting', {
      target: 'now-after',
    }))!;
    await controller.viewModel.anchorStone(stone.id, '10:45');

    // 1. Live locale switch must invalidate cachedSnapshot & cachedDerived immediately
    const snapEn = controller.viewModel.getSnapshot();
    expect(snapEn.timeline.some((s) => s.kind === 'ghost')).toBe(true);

    await controller.updateSettings({ locale: 'hu' });
    const snapHu = controller.viewModel.getSnapshot();
    expect(snapHu).not.toBe(snapEn);
    expect(snapHu.timeline).not.toBe(snapEn.timeline);
    expect(controller.viewModel.timeOptions.locale).toBe('hu');

    // 2. Desktop Agenda card and Later drawer hide `open-sub-agenda` (↳) button on read-only external notes
    const extAgenda = await controller.viewModel.addExternalNote('Notes/ReadOnlyAgenda.md', {
      target: 'now-after',
    });
    const extCard = container.queryOne(
      (el) => el.getAttribute('data-task-id') === extAgenda.id && el.classList.contains('sns-slot-card'),
    );
    expect(extCard.queryAll((el) => el.getAttribute('data-action') === 'open-sub-agenda')).toHaveLength(0);

    const extLater = await controller.viewModel.addExternalNote('Notes/ReadOnlyLater.md', {
      target: 'later-after',
    });
    container.dispatch('keydown', { key: 'L', target: container });
    const extLaterRow = container.queryOne(
      (el) => el.getAttribute('data-task-id') === extLater.id && el.classList.contains('sns-later-item'),
    );
    expect(extLaterRow.queryAll((el) => el.getAttribute('data-action') === 'open-sub-agenda')).toHaveLength(0);
    container.dispatch('keydown', { key: 'Escape', target: container });

    // 3. Nested Sub-Agenda Quick-Add excludes immediate parent while allowing ancestors (185), & readdExistingTask guards direct self-links
    const child = await controller.engine.addSubtaskToParent(grand.id, 'Nested Parent', {}, at(10, 5));
    await controller.viewModel.openSubAgenda(grand.id);
    await controller.viewModel.openSubAgenda(child.id);

    container.dispatch('keydown', { key: 'a', target: container });
    const appendInput = container.byRole('append-input');
    appendInput.value = 'Parent';
    appendInput.dispatch('input');
    const suggestedIds = container
      .queryAll((el) => Boolean(el.getAttribute('data-task-id')) && el.classList.contains('sns-fuzzy-item'))
      .map((el) => el.getAttribute('data-task-id'));
    expect(suggestedIds).toContain(grand.id);
    expect(suggestedIds).not.toContain(child.id);

    // Direct self-link surfaces error gracefully, while linking ancestor succeeds (185)
    const blockedSelf = await controller.viewModel.readdExistingTask(child.id, { target: 'now-after' });
    expect(blockedSelf).toBeNull();
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');
    expect(controller.viewModel.getSnapshot().statusMessage).toMatch(/subtask of itself/i);
    const linkedAncestor = await controller.viewModel.readdExistingTask(grand.id, { target: 'now-after' });
    expect(linkedAncestor?.id).toBe(grand.id);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('guards footer status links against Obsidian button styling, stabilizes Brain Dump footer centering, and keeps mobile Help overlay compact with custom keybindings', async () => {
    const css = await readFile(resolve(process.cwd(), 'obsidian/styles.css'), 'utf8');

    // High-specificity selector beats Obsidian's global button:not(.clickable-icon) styling
    expect(css).toMatch(
      /\.sns-root\s+\.sns-footer\s+button\.sns-status-link\s*\{[\s\S]*?display:\s*inline;[\s\S]*?height:\s*auto;[\s\S]*?background:\s*transparent;[\s\S]*?box-shadow:\s*none;/,
    );
    // Brain Dump footer stays out of flex-height flow so wrapped capture status never shifts centered input
    expect(css).toMatch(
      /\.sns-root\[data-phase='dump'\]\s+\.sns-shell:has\(>\s*\.sns-body\s*>\s*\.sns-dump-section\)\s*>\s*\.sns-footer\s*\{[\s\S]*?position:\s*absolute;/,
    );
    expect(css).toMatch(
      /@media\s*\(max-height:\s*480px\)[\s\S]*?\.sns-root\[data-phase='dump'\]\s+\.sns-shell:has\(>\s*\.sns-body\s*>\s*\.sns-dump-section\)\s*>\s*\.sns-footer\s*\{[\s\S]*?position:\s*static;/,
    );

    // Compact Help overlay preserves all custom keybindings while keeping row count within 360x800 phone budget
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        keybindings: {
          'agenda.toggleHideDone': ['Z'],
          'agenda.toggleArrangeMode': ['W'],
          'task.rename': ['F2'],
          'task.defer': ['D'],
          'agenda.export': ['Y'],
          'agenda.loadFile': ['q'],
          'triage.loadFile': ['Q'],
        },
      }),
      saveSettings: async () => {},
      nowFn: () => at(10, 0),
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    container.dispatch('keydown', { key: '?', target: container });
    await flushMicrotasks();

    const helpDialog = container.byRole('help-dialog');
    const helpRows = helpDialog.queryAll((el) => el.classList.contains('sns-help-row'));
    expect(helpRows.length).toBeLessThanOrEqual(28);
    const helpKeys = helpDialog
      .queryAll((el) => el.classList.contains('sns-kbd'))
      .map((el) => el.textContent ?? '');
    expect(helpKeys).toContain('Z / W');
    expect(helpKeys).toContain('F2 / i / D');
    expect(helpKeys).toContain('Y / q / Q');

    controller.unmountView(mounted);
    controller.unload();
  });

  it('keeps Mobile Arrange/Mark selected cards aligned in a row, wraps Replace/Append prompt actions with destructive styling, and compacts 360px phone headers for HU/DE locales', async () => {
    const css = await readFile(resolve(process.cwd(), 'obsidian/styles.css'), 'utf8');

    // 1. Mobile & coarse-touch selected cards use flex-row wrap with positive flex-basis on .sns-slot-main
    // so ≡ drag handle & ○ mark stay beside .sns-slot-main while .sns-slot-actions ALWAYS wraps onto row 2
    expect(css).toMatch(
      /body\.is-mobile\s+\.sns-slot-card\.is-selected\s*\{[\s\S]*?flex-direction:\s*row;[\s\S]*?flex-wrap:\s*wrap;/,
    );
    expect(css).toMatch(
      /body\.is-mobile\s+\.sns-slot-card\.is-selected\s+\.sns-slot-main\s*\{[\s\S]*?flex:\s*1 1 [1-9]\d*px;[\s\S]*?min-width:\s*0;/,
    );
    expect(css).toMatch(
      /body\.is-mobile\s+\.sns-slot-card\.is-selected\s+\.sns-slot-actions\s*\{[\s\S]*?flex:\s*1 0 100%;[\s\S]*?width:\s*100%;/,
    );
    expect(css).toMatch(
      /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)\s*\{\s*\.sns-slot-card\.is-selected\s*\{[\s\S]*?flex-direction:\s*row;[\s\S]*?flex-wrap:\s*wrap;/,
    );
    expect(css).toMatch(
      /body\.is-mobile\s+\.sns-root\s+button\.sns-drag-handle\s*\{[\s\S]*?min-height:\s*38px;/,
    );

    // 2. Replace-vs-Append prompt buttons wrap cleanly on 360px viewports and style destructive buttons visibly
    expect(css).toMatch(/\.sns-triage-prompt-actions\s*\{[\s\S]*?flex-wrap:\s*wrap;/);
    expect(css).toMatch(
      /\.sns-root\s+button\.sns-ghost-btn\.is-destructive\s*\{[\s\S]*?color:\s*var\(--text-error/,
    );

    // 3. Narrow phone container query compacts header chrome so Hungarian/German labels stay single-row without overflow
    expect(css).toMatch(
      /@container\s+sns-root\s*\(max-width:\s*400px\)\s*\{[\s\S]*?\.sns-header[\s\S]*?\.sns-root\s+button\.sns-tab[\s\S]*?\.sns-clock/,
    );
  });

  it('formats 0m Sub-Agenda rollup badges cleanly and avoids dangling Triage separators or inconsistent Later 0m pills (160)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => sanitizeObsidianSettings(undefined),
      saveSettings: async () => {},
      nowFn: () => at(10, 0),
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Default captured duration is 30m; step Child Beta down 3 steps (30 -> 25 -> 20 -> 15m) => 45m rollup
    const t1 = await controller.viewModel.submitDumpLine('Child Alpha');
    const t2 = await controller.viewModel.submitDumpLine('Child Beta');
    for (let i = 0; i < 3; i++) {
      await controller.viewModel.stepDuration(t2!.id, 'down');
    }
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    const grouped = await controller.viewModel.groupTasksIntoNewParent([t1!.id, t2!.id], 'Sprint Wrapper');
    await flushMicrotasks();

    // Agenda card displays "45m (2 links)" (never "45m (0m + 2)")
    const agendaDur = container.byRole('slot-duration').textContent;
    expect(agendaDur).toBe('45m (2 links)');

    // Defer 0m wrapper to Later -> Later Drawer shows "45m (2 links)"
    await controller.viewModel.deferToLater(grouped!.parentTaskId);
    container.dispatch('keydown', { key: 'L', target: container });
    await flushMicrotasks();
    expect(container.byRole('later-duration').textContent).toBe('45m (2 links)');

    // Complete both linked children -> 0m wrapper in Later hides 0m badge (''), matching leaf 0m tasks
    await controller.viewModel.setTaskStatus(t1!.id, 'done');
    await controller.viewModel.setTaskStatus(t2!.id, 'done');
    const leafZero = await controller.viewModel.submitDumpLine('Zero Leaf');
    for (let i = 0; i < 8; i++) {
      await controller.viewModel.stepDuration(leafZero!.id, 'down');
    }
    await controller.viewModel.triageDecision('later');
    await flushMicrotasks();
    const laterDurations = container
      .queryAll((el) => el.getAttribute('data-role') === 'later-duration')
      .map((el) => el.textContent);
    expect(laterDurations).toEqual(['', '']);

    // Load 0m wrapper with all-done subtasks into Triage -> meta shows "1 / 1  ·  0m" (no dangling separator)
    container.dispatch('keydown', { key: 'L', target: container });
    await controller.viewModel.loadFromLinkFile(`- [[${grouped!.parentTaskId}]]`, 'triage');
    await flushMicrotasks();
    expect(container.queryOne((el) => el.classList.contains('sns-triage-meta')).textContent).toBe(
      '1 / 1  ·  0m',
    );

    controller.unmountView(mounted);
    controller.unload();
  });

  it('renders full clickable status links for spaced folder paths across locales/snapshots, resolves bare capture .md links into tasksFolder, and stamps controller nowFn into agenda-history.md (161)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    const openedVaultPaths: string[] = [];
    let simClock = new Date('2026-12-06T11:22:00.000Z');

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () =>
        sanitizeObsidianSettings({
          tasksFolder: 'My Tasks',
          exportFolder: 'Daily Notes',
          recordAgendaHistory: true,
          timeZone: 'UTC',
        }),
      saveSettings: async () => {},
      openTaskFile: async (vaultPath) => {
        openedVaultPaths.push(vaultPath);
      },
      nowFn: () => simClock,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    // 1. Capture thought in Brain Dump -> bare `<id>.md` status link resolves to `My Tasks/<id>.md` on click
    const captured = await controller.viewModel.submitDumpLine('Buy coffee beans');
    await flushMicrotasks();
    const captureLink = container.queryOne((el) => el.classList.contains('sns-status-link'));
    expect(captureLink.textContent).toBe(`${captured!.id}.md`);
    captureLink.dispatch('click');
    await flushMicrotasks();
    expect(openedVaultPaths).toEqual([`My Tasks/${captured!.id}.md`]);

    // 2. Triage to Agenda -> export to spaced folder `Daily Notes` across `en`, `hu`, `de` -> full spaced path is clickable
    simClock = new Date('2026-12-06T11:25:00.000Z');
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('now');
    for (const loc of ['en', 'hu', 'de'] as const) {
      await controller.updateSettings({ locale: loc });
      openedVaultPaths.length = 0;
      const exported = await controller.exportAgendaToFile();
      await flushMicrotasks();
      expect(exported.path).toBe('Daily Notes/agenda-2026-12-06.md');
      const exportLink = container.queryOne((el) => el.classList.contains('sns-status-link'));
      expect(exportLink.textContent, `locale=${loc}`).toBe('Daily Notes/agenda-2026-12-06.md');
      exportLink.dispatch('click');
      await flushMicrotasks();
      expect(openedVaultPaths, `locale=${loc}`).toEqual(['Daily Notes/agenda-2026-12-06.md']);
    }
    await controller.updateSettings({ locale: 'en' });

    // 3. Replace Agenda with snapshot inside spaced `My Tasks/` -> `(snapshot saved to My Tasks/agenda-...)` renders full link
    simClock = new Date('2026-12-06T11:30:45.000Z');
    await controller.viewModel.submitDumpLine('Fresh focus item');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.commitTriageChoice('replace');
    await flushMicrotasks();
    const snapshotLink = container.queryOne((el) => el.classList.contains('sns-status-link'));
    expect(snapshotLink.textContent).toBe('My Tasks/agenda-2026-12-06-11-30-45.md');
    openedVaultPaths.length = 0;
    snapshotLink.dispatch('click');
    await flushMicrotasks();
    expect(openedVaultPaths).toEqual(['My Tasks/agenda-2026-12-06-11-30-45.md']);

    // 4. Mobile benchmark status into spaced folder `My Reports/` renders full clickable link
    await controller.updateSettings({ exportFolder: 'My Reports' });
    const benchRes = await controller.runMobileBenchmarkAndExport(undefined, doc);
    await flushMicrotasks();
    expect(benchRes.path).toBe('My Reports/StreamAndStones-Mobile-Report.md');
    const benchLink = container.queryOne((el) => el.classList.contains('sns-status-link'));
    expect(benchLink.textContent).toBe('My Reports/StreamAndStones-Mobile-Report.md');

    // 5. `My Tasks/agenda-history.md` used controller `nowFn` timestamps (11:22 / 11:25 / 11:30 UTC)
    await controller.flush();
    const historyMd = await controller.repository.loadAgendaHistory();
    expect(historyMd).toContain('## 2026-12-06');
    expect(historyMd).toContain('- `11:22` **added**');
    expect(historyMd).toContain('- `11:25` **added**');
    expect(historyMd).toContain('- `11:30` **added**');

    controller.unmountView(mounted);
    controller.unload();
  });

  it('guards Enter/ArrowRight on marked or ghost slots in Obsidian Arrange mode instead of falling through to openEdit (163)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const openedVaultPaths: string[] = [];
    const simClock = new Date('2026-12-06T09:00:00.000Z');

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () =>
        sanitizeObsidianSettings({
          tasksFolder: 'Tasks',
          timeZone: 'UTC',
        }),
      saveSettings: async () => {},
      openTaskFile: async (vaultPath) => {
        openedVaultPaths.push(vaultPath);
      },
      nowFn: () => simClock,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const tA = (await controller.viewModel.submitDumpLine('Alpha ~15m'))!;
    const tStone = (await controller.viewModel.submitDumpLine('Stone Meeting ~15m'))!;
    await controller.viewModel.anchorStone(tStone.id, '09:45');
    const tTarget = (await controller.viewModel.submitDumpLine('Beta Target ~30m'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await flushMicrotasks();

    const press = async (key: string): Promise<void> => {
      container.dispatch('keydown', { key, target: container });
      await flushMicrotasks();
    };

    // Enable Arrange mode (M) and mark tA (v, auto-advancing cursor onto ghost gap at slot 1)
    mounted.selectedSlotKey = `task:${tA.id}`;
    await press('M');
    await press('v');
    expect(controller.viewModel.getSnapshot().arrangeMode).toBe(true);
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([tA.id]);

    // 1. On ghost gap (slot 1 after auto-advance), Enter / ArrowRight MUST NOT materialize ghost
    expect(mounted.selectedSlotKey?.startsWith('ghost:')).toBe(true);
    const taskCountBefore = Object.keys(controller.engine.state.tasks).length;
    await press('Enter');
    expect(Object.keys(controller.engine.state.tasks)).toHaveLength(taskCountBefore);
    expect(openedVaultPaths).toEqual([]);
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Move cursor to an unmarked task to group, or press p.',
    );
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');
    await press('ArrowRight');
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Move cursor to an unmarked task to group, or press p.',
    );

    // 2. Move back onto marked tA -> Enter / ArrowRight / l MUST NOT open file note or indent
    await press('ArrowUp');
    expect(mounted.selectedSlotKey).toBe(`task:${tA.id}`);
    await press('Enter');
    expect(openedVaultPaths).toEqual([]);
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press p.',
    );
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([tA.id]);

    await press('ArrowRight');
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press p.',
    );
    await press('l');
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press p.',
    );

    // 3. Move past ghost & Stone to unmarked Beta Target and press Enter -> groups tA into Beta Target!
    await press('ArrowDown'); // ghost
    await press('ArrowDown'); // Stone
    await press('ArrowDown'); // Beta Target
    expect(mounted.selectedSlotKey).toBe(`task:${tTarget.id}`);
    await press('Enter');
    expect(openedVaultPaths).toEqual([]);
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([]);
    expect(controller.engine.state.tasks[tTarget.id]?.links).toContain(tA.id);

    // 4. Custom `task.group` binding interpolates into error status
    await controller.updateSettings({ keybindings: { 'task.group': ['b'] } });
    mounted.selectedSlotKey = `task:${tStone.id}`;
    await press('v');
    mounted.selectedSlotKey = `task:${tStone.id}`;
    await press('Enter');
    expect(openedVaultPaths).toEqual([]);
    expect(controller.viewModel.getSnapshot().statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press b.',
    );

    controller.unmountView(mounted);
    controller.unload();
  });

  it('preserves selectedSlotKey when Arrange Enter/ArrowRight fails on external notes or cycles, and writes clickable external wikilinks on grouping (164)', async () => {
    const vault = new InMemoryVault();
    await vault.createFolder('Projects');
    await vault.create('Projects/Readonly Spec.md', '# Readonly Spec\n');
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const simClock = new Date('2026-12-06T09:00:00.000Z');

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () =>
        sanitizeObsidianSettings({
          tasksFolder: 'Tasks',
          quickAddScope: 'vault',
          keybindings: { 'task.group': ['g'] },
        }),
      saveSettings: async () => {},
      nowFn: () => simClock,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const tEditable = (await controller.viewModel.submitDumpLine('Editable Parent'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    const ext = await controller.viewModel.addExternalNote('Projects/Readonly Spec.md', {
      target: 'now-after',
      beforeTaskId: tEditable.id,
    });
    await flushMicrotasks();

    const press = async (key: string): Promise<void> => {
      container.dispatch('keydown', { key, target: container });
      await flushMicrotasks();
    };

    // Order is [ext, tEditable]
    await press('ArrowDown');
    expect(mounted.selectedSlotKey).toBe(`task:${tEditable.id}`);
    await press('M');

    // 1. Single-task ArrowRight directly below external note errors without jumping selectedSlotKey onto ext
    await press('ArrowRight');
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');
    expect(controller.viewModel.getSnapshot().statusMessage).toContain(
      'Read-only external note "Readonly Spec"',
    );
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('press g');
    expect(mounted.selectedSlotKey).toBe(`task:${tEditable.id}`);

    // 2. Move up onto ext (index 0), mark ext (`v` advances to tEditable), press Enter -> groups ext into tEditable with clickable [[Projects/Readonly Spec|...]]
    await press('M');
    await press('ArrowUp');
    expect(mounted.selectedSlotKey).toBe(`task:${ext.id}`);
    await press('M');
    await press('v');
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([ext.id]);
    expect(mounted.selectedSlotKey).toBe(`task:${tEditable.id}`);
    await press('Enter');
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([]);
    const parentMd = vault.files.get(controller.repository.getTaskPath(tEditable.id)) ?? '';
    expect(parentMd).toContain('[[Projects/Readonly Spec|Readonly Spec]]');
    expect(parentMd).not.toContain(`[[${ext.id}|`);
    expect(vault.files.get('Projects/Readonly Spec.md')).toBe('# Readonly Spec\n');

    // 3. Re-add ext to root (now [tEditable, ext]), mark tEditable, move onto ext -> Enter rejects external target cleanly & preserves selectedSlotKey
    await controller.viewModel.addExternalNote('Projects/Readonly Spec.md', {
      target: 'now-after',
    });
    await flushMicrotasks();
    expect(mounted.selectedSlotKey).toBe(`task:${tEditable.id}`);
    await press('v');
    expect(mounted.selectedSlotKey).toBe(`task:${ext.id}`);
    await press('Enter');
    expect(controller.viewModel.getSnapshot().statusTone).toBe('error');
    expect(controller.viewModel.getSnapshot().statusMessage).toContain(
      'Read-only external note "Readonly Spec"',
    );
    expect(mounted.selectedSlotKey).toBe(`task:${ext.id}`);
    expect(controller.viewModel.getSnapshot().selectedTaskIds).toEqual([tEditable.id]);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('toggles read-only Task Inspector (i / Local Menu) with timed Sub-Agenda preview, in-place selection/tick updates, and zero disk writes (173)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    container.isRootContainer = true;
    let simClock = at(10, 0);

    let lastMenuActions: ReadonlyArray<{ id: string; label: string; action: () => void }> = [];
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => sanitizeObsidianSettings(undefined),
      saveSettings: async () => {},
      nowFn: () => simClock,
      onShowTaskMenu: (_task, _pos, actions) => {
        lastMenuActions = actions ?? [];
      },
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Seed parent with 2 subtasks (1 todo, 1 done) + body-only linked parent + Stone to create a Ghost gap + Later task
    const parent = (await controller.viewModel.submitDumpLine('Launch Feature'))!;
    const subTodo = (await controller.viewModel.submitDumpLine('Draft Docs'))!;
    const subDone = (await controller.viewModel.submitDumpLine('Setup CI'))!;
    const bodyParent = (await controller.viewModel.submitDumpLine('Body Link Parent'))!;
    const bodyChild = (await controller.viewModel.submitDumpLine('Body Child'))!;
    const meeting = (await controller.viewModel.submitDumpLine('Design Review'))!;
    const deferred = (await controller.viewModel.submitDumpLine('Backlog Idea'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    await controller.viewModel.setTaskStatus(subDone.id, 'done');
    await controller.viewModel.groupTasksIntoParent([subTodo.id, subDone.id], parent.id);
    await controller.viewModel.removeFromAgenda(bodyChild.id);
    await controller.viewModel.updateTaskBody(bodyParent.id, `- [ ] [[${bodyChild.id}|Body Child]]`);
    await controller.viewModel.anchorStone(meeting.id, '12:30');
    await controller.viewModel.deferToLater(deferred.id);
    await controller.viewModel.flush();
    await flushMicrotasks();

    const press = async (key: string): Promise<void> => {
      container.dispatch('keydown', { key, target: container });
      await flushMicrotasks();
    };

    // Closed by default: zero inspector DOM nodes
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);

    const filesBefore = new Map(vault.files);
    const nowOrderBefore = [...controller.viewModel.engine.state.nowOrder];

    // Open Inspector with `i` on `Launch Feature` (index 0)
    await press('i');
    const inspector = container.byRole('task-inspector');
    expect(inspector.byRole('inspector-title').textContent).toBe('Inspector — Launch Feature');
    expect(inspector.byRole('inspector-duration').textContent).toContain('own 30m + 30m children = 60m rollup');
    expect(inspector.byRole('inspector-links').textContent).toContain('Linked todo subtasks (1): Draft Docs (30m)');
    // Sub-Agenda preview pins completed child at its completedAt (10:00) with ✓ and starts todo children after parent's own 30m (10:30)
    const previewText = inspector.byRole('sub-agenda-preview').textContent ?? '';
    expect(previewText).toContain('Sub-Agenda preview:');
    expect(previewText).toContain('10:00 ✓ Setup CI (0m)');
    expect(previewText).toContain('10:30 Draft Docs (30m)');

    // Zero disk writes and root nowOrder untouched
    expect(controller.viewModel.engine.state.nowOrder).toEqual(nowOrderBefore);
    expect([...vault.files.entries()]).toEqual([...filesBefore.entries()]);

    // Hide Done (`H`) hides the completed child from Sub-Agenda preview too
    await press('H');
    const previewAfterHide = container.byRole('sub-agenda-preview').textContent ?? '';
    expect(previewAfterHide).toContain('10:30 Draft Docs (30m)');
    expect(previewAfterHide).not.toContain('Setup CI');
    await press('H');

    // Fast-path selection (`j`) updates Inspector in-place WITHOUT tearing down `.sns-body`
    const bodyBeforeMove = container.queryOne((el) => el.classList.contains('sns-body'));
    await press('j'); // selects `Body Link Parent`
    expect(container.queryOne((el) => el.classList.contains('sns-body'))).toBe(bodyBeforeMove);
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Body Link Parent');
    expect(container.byRole('sub-agenda-preview').textContent).toContain('11:30 Body Child (30m)');

    // Move onto Ghost slot -> Inspector shows Ghost window without tearing down `.sns-body`
    await press('j');
    expect(container.queryOne((el) => el.classList.contains('sns-body'))).toBe(bodyBeforeMove);
    expect(container.byRole('inspector-title').textContent).toContain('Ephemeral Ghost Slot');
    expect(container.byRole('inspector-ghost-window').textContent).toContain('12:00 – 12:30');

    // Minute tick updates Agenda & Inspector in-place (Fast Path 1b) without tearing down `.sns-body`
    await press('k'); // back on Body Link Parent
    simClock = at(10, 5);
    controller.viewModel.tick();
    await flushMicrotasks();
    expect(container.queryOne((el) => el.classList.contains('sns-body'))).toBe(bodyBeforeMove);
    expect(container.byRole('sub-agenda-preview').textContent).toContain('11:35 Body Child (30m)');

    // Escape closes Inspector without leaving Agenda
    await press('Escape');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);

    // Local Menu (`···`) offers `Inspect task` and switches target cleanly when invoked on another card
    const menuBtns = container.queryAll((el) => el.getAttribute('data-action') === 'task-menu');
    expect(menuBtns.length).toBeGreaterThanOrEqual(2);
    menuBtns[0]!.dispatch('click', { clientX: 50, clientY: 50 });
    const inspectMenuItem = lastMenuActions.find((a) => a.id === 'toggle-inspector');
    expect(inspectMenuItem?.label).toBe('Inspect task');
    inspectMenuItem!.action();
    await flushMicrotasks();
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Launch Feature');

    // Invoking Local Menu on the second card while Inspector is open on card 0 keeps Inspector open & switches to card 1
    const secondRenderMenuBtns = container.queryAll(
      (el) => el.getAttribute('data-action') === 'task-menu',
    );
    secondRenderMenuBtns[1]!.dispatch('click', { clientX: 50, clientY: 90 });
    const switchMenuItem = lastMenuActions.find((a) => a.id === 'toggle-inspector');
    expect(switchMenuItem?.label).toBe('Inspect task');
    switchMenuItem!.action();
    await flushMicrotasks();
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Body Link Parent');

    // Invoking Local Menu on the already-inspected card offers `Hide task inspector` and closes it
    const freshMenuBtns = container.queryAll((el) => el.getAttribute('data-action') === 'task-menu');
    freshMenuBtns[1]!.dispatch('click', { clientX: 50, clientY: 90 });
    const hideMenuItem = lastMenuActions.find((a) => a.id === 'toggle-inspector');
    expect(hideMenuItem?.label).toBe('Hide task inspector');
    hideMenuItem!.action();
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);

    // Later drawer: `L` -> `i` opens Inspector, `Escape` closes Inspector first before closing Later drawer
    await press('L');
    await press('i');
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Backlog Idea');
    await press('Escape');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'later-drawer')).toHaveLength(1);
    await press('Escape');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'later-drawer')).toHaveLength(0);

    // Brain Dump Normal mode: `i` enters typing mode instead of toggling Inspector
    await press('1');
    const dumpInput = container.byRole('dump-input');
    dumpInput.dispatch('keydown', { key: 'Escape', target: dumpInput });
    await flushMicrotasks();
    await press('i');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);
    expect(container.byRole('dump-prompt').getAttribute('data-dump-mode')).toBe('insert');

    // Stylesheet defines read-only inspector rules
    const css = await readFile(resolve(process.cwd(), 'obsidian/styles.css'), 'utf8');
    expect(css).toMatch(/\.sns-inspector\s*\{[\s\S]*?flex-shrink:\s*0;/);
    expect(css).toMatch(/\.sns-inspector-preview\s*\{/);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('hardens Task Inspector: in-place Local Menu switch, missing-card guard, and Fast Path 0 updates in Later & closing Ghost (174)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    container.isRootContainer = true;
    let simClock = at(10, 0);

    let lastMenuActions: ReadonlyArray<{ id: string; label: string; action: () => void }> = [];
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => sanitizeObsidianSettings(undefined),
      saveSettings: async () => {},
      nowFn: () => simClock,
      onShowTaskMenu: (_task, _pos, actions) => {
        lastMenuActions = actions ?? [];
      },
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const t1 = (await controller.viewModel.submitDumpLine('Alpha Task'))!;
    const t2 = (await controller.viewModel.submitDumpLine('Beta Task'))!;
    const stone = (await controller.viewModel.submitDumpLine('Fixed Stone'))!;
    const deferred = (await controller.viewModel.submitDumpLine('Deferred Spec'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.anchorStone(stone.id, '11:15');
    await controller.viewModel.deferToLater(deferred.id);
    await controller.viewModel.flush();
    await flushMicrotasks();

    const press = async (key: string): Promise<void> => {
      container.dispatch('keydown', { key, target: container });
      await flushMicrotasks();
    };

    // 1. Open Inspector on Card 0, then switch to Card 1 via Local Menu WITHOUT tearing down `.sns-body`
    await press('i');
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Alpha Task');
    const bodyBeforeSwitch = container.queryOne((el) => el.classList.contains('sns-body'));
    const menuBtns = container.queryAll((el) => el.getAttribute('data-action') === 'task-menu');
    menuBtns[1]!.dispatch('click', { clientX: 40, clientY: 80 });
    const switchAction = lastMenuActions.find((a) => a.id === 'toggle-inspector')!;
    expect(switchAction.label).toBe('Inspect task');
    switchAction.action();
    await flushMicrotasks();
    expect(container.queryOne((el) => el.classList.contains('sns-body'))).toBe(bodyBeforeSwitch);
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Beta Task');

    // 2. Stale Local Menu `Inspect task` after target card was removed from Agenda must be a safe no-op
    await press('Escape');
    const staleMenuBtns = container.queryAll((el) => el.getAttribute('data-action') === 'task-menu');
    staleMenuBtns[1]!.dispatch('click', { clientX: 40, clientY: 80 });
    const staleInspect = lastMenuActions.find((a) => a.id === 'toggle-inspector')!;
    await controller.viewModel.removeFromAgenda(t2.id);
    await flushMicrotasks();
    staleInspect.action();
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);

    // 3. Fast Path 0 (inline Ghost fill open): when advancing time closes the Ghost gap,
    //    Inspector updates in-place to `(closed)` without unmounting the active Ghost input
    await press('i');
    await press('g'); // Alpha Task (index 0)
    await press('j'); // select Ghost slot (10:30 - 11:15)
    expect(container.byRole('inspector-title').textContent).toContain('Ephemeral Ghost Slot (45m)');
    await press('Enter'); // open inline Ghost input
    const ghostInput = container.byRole('ghost-input');
    expect(ghostInput.isConnected).toBe(true);
    simClock = at(11, 0); // 11:00 + 30m Alpha = 11:30 > 11:15 Stone -> Ghost disappears!
    controller.viewModel.tick();
    await flushMicrotasks();
    expect(ghostInput.isConnected).toBe(true);
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Ephemeral Ghost Slot (closed)');
    expect(container.byRole('inspector-ghost-window').textContent).toContain('closed');
    ghostInput.dispatch('keydown', { key: 'Escape', target: ghostInput });
    await flushMicrotasks();

    // 4. Fast Path 0 in Later drawer (opened from Triage, so phase !== 'agenda'):
    //    external duration edit refreshes visible Inspector in-place without tearing down inline Rename input
    await controller.viewModel.appendThought('Pending Triage Item', { target: 'triage-next' });
    await press('2'); // Triage (non-empty triageQueue so reload preserves phase === 'triage')
    await controller.viewModel.flush();
    await press('L'); // Later drawer
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Deferred Spec');
    expect(container.byRole('inspector-duration').textContent).toContain('own 30m');
    await press('r'); // open inline Rename on Deferred Spec
    const renameInput = container.byRole('rename-input');
    expect(renameInput.isConnected).toBe(true);
    const deferredPath = controller.repository.getTaskPath(deferred.id);
    const rawDeferred = vault.files.get(deferredPath)!;
    vault.files.set(deferredPath, rawDeferred.replace('duration: 30', 'duration: 45'));
    await controller.viewModel.reloadFromVault();
    await flushMicrotasks();
    expect(renameInput.isConnected).toBe(true);
    expect(container.byRole('inspector-duration').textContent).toContain('own 45m');

    controller.unmountView(mounted);
    controller.unload();
  });

  it('supports Toggle Task Inspector command across Dump/Triage/Later/Agenda and normalizes corrupt child durations (176)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    container.isRootContainer = true;
    const simClock = at(14, 0);

    let lastMenuActions: ReadonlyArray<{ id: string; label: string; action: () => void }> = [];
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => sanitizeObsidianSettings(undefined),
      saveSettings: async () => {},
      nowFn: () => simClock,
      onShowTaskMenu: (_task, _pos, actions) => {
        lastMenuActions = actions ?? [];
      },
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const parent = (await controller.viewModel.submitDumpLine('Inspect Parent'))!;
    const child = (await controller.viewModel.submitDumpLine('Inspect Child'))!;
    const leaf = (await controller.viewModel.submitDumpLine('Leaf Task'))!;
    await controller.viewModel.flush();
    await flushMicrotasks();

    // 1. In Brain Dump (Later closed), toggleInspector command returns 'unavailable' and keeps Inspector hidden
    expect(controller.toggleInspector()).toBe('unavailable');
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);

    // 2. Finish Dump -> Triage (`Inspect Parent` at top), defer `Inspect Parent` to Later,
    //    then test Later drawer from Brain Dump AND Triage phase
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('later'); // parent -> Later
    await controller.viewModel.flush();
    await flushMicrotasks();

    // Triage phase: command toggles Inspector open on current triage card (`Inspect Child`), then closed
    expect(controller.toggleInspector()).toBe('opened');
    await flushMicrotasks();
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Inspect Child');
    expect(controller.toggleInspector()).toBe('closed');
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'task-inspector')).toHaveLength(0);

    // Later drawer (opened even while phase is 'dump'): command opens Inspector on deferred `Inspect Parent`
    await controller.viewModel.setPhase('dump');
    await flushMicrotasks();
    container.dispatch('keydown', { key: 'L', target: container });
    await flushMicrotasks();
    expect(controller.toggleInspector()).toBe('opened');
    await flushMicrotasks();
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Inspect Parent');
    expect(controller.toggleInspector()).toBe('closed');
    await flushMicrotasks();
    container.dispatch('keydown', { key: 'L', target: container });
    await flushMicrotasks();

    // Promote parent + triage remaining (`child`, `leaf`) into Agenda, then group `child` into `parent`
    await controller.viewModel.setPhase('triage');
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.promoteToNow(parent.id);
    await controller.viewModel.groupTasksIntoParent([child.id], parent.id);
    await controller.viewModel.flush();
    await flushMicrotasks();
    const rawChild = controller.viewModel.engine.state.tasks[child.id]!;
    (rawChild as { duration: number }).duration = -15;

    // Open Help overlay, then invoke toggleInspector command -> closes Help and opens Inspector cleanly
    container.dispatch('keydown', { key: '?', target: container });
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'help-overlay')).toHaveLength(1);

    // Move selection to parent in Agenda, open Inspector via command
    const snap = controller.viewModel.getSnapshot();
    const parentIdx = snap.timeline.findIndex((s) => s.kind === 'task' && s.task.id === parent.id);
    expect(parentIdx).toBeGreaterThanOrEqual(0);
    // Close help via toggleInspector command
    expect(controller.toggleInspector()).toBe('opened');
    await flushMicrotasks();
    expect(container.queryAll((el) => el.getAttribute('data-role') === 'help-overlay')).toHaveLength(0);
    for (let step = 0; step < parentIdx; step++) {
      container.dispatch('keydown', { key: 'j', target: container });
      await flushMicrotasks();
    }
    expect(container.byRole('inspector-title').textContent).toBe('Inspector — Inspect Parent');
    // Corrupt child duration (-15) must normalize to 30m in BOTH duration math and descendant list
    expect(container.byRole('inspector-duration').textContent).toContain('+ 30m children');
    expect(container.byRole('inspector-links').textContent).toContain('Inspect Child (30m)');

    // Leaf vs parent Local Menu actions (`ungroup-subtasks` only on parent, zero-alloc guard on leaf)
    const menuBtns = container.queryAll((el) => el.getAttribute('data-action') === 'task-menu');
    const leafIdx = snap.timeline.findIndex((s) => s.kind === 'task' && s.task.id === leaf.id);
    menuBtns[leafIdx]!.dispatch('click', { clientX: 40, clientY: 80 });
    expect(lastMenuActions.some((a) => a.id === 'ungroup-subtasks')).toBe(false);
    menuBtns[parentIdx]!.dispatch('click', { clientX: 40, clientY: 80 });
    expect(lastMenuActions.some((a) => a.id === 'ungroup-subtasks')).toBe(true);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('reuses cached state lookup in Obsidian Group bar (excluding cyclic descendants) and Sub-Agenda keyboard reorder (177)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    container.isRootContainer = true;
    const simClock = at(14, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => sanitizeObsidianSettings(undefined),
      saveSettings: async () => {},
      nowFn: () => simClock,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const rootA = (await controller.viewModel.submitDumpLine('Root Alpha'))!;
    const childB = (await controller.viewModel.submitDumpLine('Child Beta'))!;
    const siblingC = (await controller.viewModel.submitDumpLine('Sibling Gamma'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.groupTasksIntoParent([childB.id], rootA.id);
    await controller.viewModel.flush();
    await flushMicrotasks();

    // Open Group bar ('p') on Root Alpha -> Root Alpha itself is excluded while Sibling Gamma and Child Beta appear cleanly via cached state lookup (177, 185).
    const snap = controller.viewModel.getSnapshot();
    const rootIdx = snap.timeline.findIndex((s) => s.kind === 'task' && s.task.id === rootA.id);
    expect(rootIdx).toBeGreaterThanOrEqual(0);
    for (let step = 0; step < rootIdx; step++) {
      container.dispatch('keydown', { key: 'j', target: container });
      await flushMicrotasks();
    }
    container.dispatch('keydown', { key: 'p', target: container });
    await flushMicrotasks();
    const groupInput = container.byRole('group-input');
    const suggester = container.byRole('group-suggester');
    const getTitles = (): string[] =>
      suggester
        .queryAll((el) => el.classList.contains('sns-fuzzy-title'))
        .map((el) => el.textContent ?? '');
    expect(getTitles()).toContain('Sibling Gamma');
    expect(getTitles()).toContain('Child Beta');
    expect(getTitles()).not.toContain('Root Alpha');
    groupInput.value = 'Sibling';
    groupInput.dispatch('input');
    expect(getTitles()).toContain('Sibling Gamma');
    groupInput.dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();

    // Group Sibling Gamma into Root Alpha too, open Root Alpha Sub-Agenda, and reorder via J/K keyboard shortcut
    await controller.viewModel.groupTasksIntoParent([siblingC.id], rootA.id);
    await controller.viewModel.openSubAgenda(rootA.id);
    await controller.viewModel.flush();
    await flushMicrotasks();
    const beforeSubOrder = controller.viewModel
      .getSnapshot()
      .timeline.filter((s) => s.kind === 'task')
      .map((s) => s.task.id);
    expect(beforeSubOrder).toEqual([childB.id, siblingC.id]);

    container.dispatch('keydown', { key: 'J', target: container });
    await controller.viewModel.flush();
    await flushMicrotasks();
    const afterSubOrder = controller.viewModel
      .getSnapshot()
      .timeline.filter((s) => s.kind === 'task')
      .map((s) => s.task.id);
    expect(afterSubOrder).toEqual([siblingC.id, childB.id]);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('supports separately configurable Later drawer swipes/long-press, semantic swipe tones, Later Local Menu, and ×/D non-destructive removal (178)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = doc.createElement('div');
    container.isRootContainer = true;
    let simClock = at(15, 0);
    const openedMenus: Array<{ taskId: string; actions: readonly TaskMenuAction[] }> = [];
    const openedNotes: string[] = [];

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        tickIntervalMs: 60_000,
        swipeThresholdPx: 60,
      }),
      saveSettings: async () => {},
      openTaskFile: async (vaultPath) => {
        openedNotes.push(vaultPath);
      },
      onShowTaskMenu: (task, _pos, actions) => {
        openedMenus.push({ taskId: task.id, actions: actions ?? [] });
      },
      nowFn: () => simClock,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const t1 = (await controller.viewModel.submitDumpLine('Later Alpha'))!;
    const t2 = (await controller.viewModel.submitDumpLine('Later Beta'))!;
    const t3 = (await controller.viewModel.submitDumpLine('Agenda Gamma'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('later'); // t1 -> later
    await controller.viewModel.triageDecision('later'); // t2 -> later
    await controller.viewModel.triageDecision('now'); // t3 -> now
    await controller.viewModel.flush();
    await flushMicrotasks();

    // 1. Agenda card semantic swipe tones (default right=done -> positive, left=remove -> destructive; custom left=defer -> accent)
    const agendaCard = container.queryOne(
      (el) => el.classList.contains('sns-slot-card') && el.getAttribute('data-task-id') === t3.id,
    );
    agendaCard.dispatch('pointerdown', { pointerId: 1, clientX: 180, clientY: 100, pointerType: 'touch', button: 0 });
    agendaCard.dispatch('pointermove', { pointerId: 1, clientX: 260, clientY: 101, pointerType: 'touch' });
    expect(agendaCard.classList.contains('swipe-right-active')).toBe(true);
    expect(agendaCard.classList.contains('swipe-tone-positive')).toBe(true);
    expect(agendaCard.classList.contains('swipe-tone-destructive')).toBe(false);
    agendaCard.dispatch('pointermove', { pointerId: 1, clientX: 100, clientY: 101, pointerType: 'touch' });
    expect(agendaCard.classList.contains('swipe-left-active')).toBe(true);
    expect(agendaCard.classList.contains('swipe-tone-destructive')).toBe(true);
    expect(agendaCard.classList.contains('swipe-tone-positive')).toBe(false);
    agendaCard.dispatch('pointercancel', { pointerId: 1, clientX: 100, clientY: 101, pointerType: 'touch' });
    expect(agendaCard.classList.contains('swipe-tone-destructive')).toBe(false);

    await controller.updateSettings({
      mobile: { ...controller.settings.mobile, agendaSwipeLeftAction: 'defer' },
    });
    const agendaCardAccent = container.queryOne(
      (el) => el.classList.contains('sns-slot-card') && el.getAttribute('data-task-id') === t3.id,
    );
    agendaCardAccent.dispatch('pointerdown', { pointerId: 2, clientX: 180, clientY: 100, pointerType: 'touch', button: 0 });
    agendaCardAccent.dispatch('pointermove', { pointerId: 2, clientX: 100, clientY: 101, pointerType: 'touch' });
    expect(agendaCardAccent.classList.contains('swipe-left-active')).toBe(true);
    expect(agendaCardAccent.classList.contains('swipe-tone-accent')).toBe(true);
    agendaCardAccent.dispatch('pointercancel', { pointerId: 2, clientX: 100, clientY: 101, pointerType: 'touch' });

    // 2. Open Later drawer and test default swipe LEFT -> promote back to Agenda (green .swipe-tone-positive)
    container.byAction('toggle-later').dispatch('click');
    await flushMicrotasks();
    const laterRow1 = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === t1.id,
    );
    expect(laterRow1.getAttribute('data-ignore-swipe')).toBe('true');

    // Touch inside edge deadzone (clientX <= 24) must NOT initiate swipe
    laterRow1.dispatch('pointerdown', { pointerId: 10, clientX: 12, clientY: 120, pointerType: 'touch', button: 0 });
    laterRow1.dispatch('pointermove', { pointerId: 10, clientX: 120, clientY: 120, pointerType: 'touch' });
    expect(laterRow1.classList.contains('is-dragging')).toBe(false);

    // Vertical scroll gesture yields cleanly without locking horizontal drag
    laterRow1.dispatch('pointerdown', { pointerId: 11, clientX: 180, clientY: 120, pointerType: 'touch', button: 0 });
    laterRow1.dispatch('pointermove', { pointerId: 11, clientX: 182, clientY: 150, pointerType: 'touch' });
    expect(laterRow1.classList.contains('is-dragging')).toBe(false);

    // Mid-swipe background tick defers render, and lostpointercapture recovers cleanly
    laterRow1.dispatch('pointerdown', { pointerId: 12, clientX: 180, clientY: 120, pointerType: 'touch', button: 0 });
    laterRow1.dispatch('pointermove', { pointerId: 12, clientX: 100, clientY: 121, pointerType: 'touch' });
    expect(laterRow1.classList.contains('is-dragging')).toBe(true);
    expect(laterRow1.classList.contains('swipe-left-active')).toBe(true);
    expect(laterRow1.classList.contains('swipe-tone-positive')).toBe(true);
    simClock = at(15, 1);
    controller.viewModel.tick();
    expect(laterRow1.isConnected).toBe(true);
    laterRow1.dispatch('lostpointercapture', { pointerId: 12, target: laterRow1, clientX: 100, clientY: 121 });
    expect(laterRow1.classList.contains('is-dragging')).toBe(false);
    expect(laterRow1.classList.contains('swipe-tone-positive')).toBe(false);
    expect(controller.engine.state.laterOrder).toEqual([t1.id, t2.id]);

    // Actual left swipe past threshold promotes t1 back to Agenda (nowOrder)
    const freshRow1 = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === t1.id,
    );
    freshRow1.dispatch('pointerdown', { pointerId: 13, clientX: 200, clientY: 120, pointerType: 'touch', button: 0 });
    freshRow1.dispatch('pointermove', { pointerId: 13, clientX: 110, clientY: 121, pointerType: 'touch' });
    expect(freshRow1.classList.contains('swipe-left-active')).toBe(true);
    expect(freshRow1.classList.contains('swipe-tone-positive')).toBe(true);
    freshRow1.dispatch('pointerup', { pointerId: 13, clientX: 110, clientY: 121, pointerType: 'touch' });
    await flushMicrotasks();
    expect(controller.engine.state.laterOrder).toEqual([t2.id]);
    expect(controller.engine.state.nowOrder).toContain(t1.id);

    // Undo restores t1 to Later
    await controller.viewModel.undo();
    await flushMicrotasks();
    expect(controller.engine.state.laterOrder).toEqual([t1.id, t2.id]);

    // 3. Default swipe RIGHT -> non-destructive remove from Later (red .swipe-tone-destructive)
    const row1Right = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === t1.id,
    );
    row1Right.dispatch('pointerdown', { pointerId: 14, clientX: 120, clientY: 120, pointerType: 'touch', button: 0 });
    row1Right.dispatch('pointermove', { pointerId: 14, clientX: 210, clientY: 121, pointerType: 'touch' });
    expect(row1Right.classList.contains('swipe-right-active')).toBe(true);
    expect(row1Right.classList.contains('swipe-tone-destructive')).toBe(true);
    row1Right.dispatch('pointerup', { pointerId: 14, clientX: 210, clientY: 121, pointerType: 'touch' });
    await flushMicrotasks();
    expect(controller.engine.state.laterOrder).toEqual([t2.id]);
    expect(controller.engine.state.nowOrder).not.toContain(t1.id);
    expect(controller.engine.state.tasks[t1.id]?.status).toBe('todo');
    expect(vault.getAbstractFileByPath(controller.getTaskFilePath(t1.id))).toBeTruthy();

    // Undo restores t1 to Later
    await controller.viewModel.undo();
    await flushMicrotasks();
    expect(controller.engine.state.laterOrder).toEqual([t1.id, t2.id]);

    // 4. Custom Later gestures (independent of Agenda): swap left=remove, right=promote, long-press=rename
    await controller.updateSettings({
      mobile: {
        ...controller.settings.mobile,
        laterSwipeLeftAction: 'remove',
        laterSwipeRightAction: 'promote',
        laterLongPressAction: 'rename',
      },
    });
    const customRow1 = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === t1.id,
    );
    customRow1.dispatch('pointerdown', { pointerId: 15, clientX: 180, clientY: 120, pointerType: 'touch', button: 0 });
    customRow1.dispatch('pointermove', { pointerId: 15, clientX: 100, clientY: 121, pointerType: 'touch' });
    expect(customRow1.classList.contains('swipe-left-active')).toBe(true);
    expect(customRow1.classList.contains('swipe-tone-destructive')).toBe(true);
    customRow1.dispatch('pointermove', { pointerId: 15, clientX: 260, clientY: 121, pointerType: 'touch' });
    expect(customRow1.classList.contains('swipe-right-active')).toBe(true);
    expect(customRow1.classList.contains('swipe-tone-positive')).toBe(true);
    customRow1.dispatch('pointerup', { pointerId: 15, clientX: 260, clientY: 121, pointerType: 'touch' });
    await flushMicrotasks();
    expect(controller.engine.state.nowOrder).toContain(t1.id);
    await controller.viewModel.undo();
    await flushMicrotasks();

    // 5. × remove button on Later row & Local Menu (···) with full Later actions + in-place Inspector
    const laterMenuBtn = container.byAction('later-menu', t1.id);
    laterMenuBtn.dispatch('click', { clientX: 220, clientY: 140 });
    const menuCall = openedMenus.pop()!;
    expect(menuCall.taskId).toBe(t1.id);
    const menuIds = menuCall.actions.map((a) => a.id);
    expect(menuIds).toContain('promote');
    expect(menuIds).toContain('toggle-done');
    expect(menuIds).toContain('open-sub-agenda');
    expect(menuIds).toContain('quick-add');
    expect(menuIds).toContain('rename');
    expect(menuIds).toContain('open-note');
    expect(menuIds).toContain('toggle-inspector');
    expect(menuIds).toContain('remove');

    // Open Task Inspector via Later Local Menu and verify in-place switch to t2
    menuCall.actions.find((a) => a.id === 'toggle-inspector')!.action();
    await flushMicrotasks();
    expect(container.byRole('inspector-title').textContent).toContain('Later Alpha');
    container.byAction('later-menu', t2.id).dispatch('click', { clientX: 220, clientY: 180 });
    const menuCall2 = openedMenus.pop()!;
    menuCall2.actions.find((a) => a.id === 'toggle-inspector')!.action();
    await flushMicrotasks();
    expect(container.byRole('inspector-title').textContent).toContain('Later Beta');

    // Open note via Later Local Menu
    menuCall2.actions.find((a) => a.id === 'open-note')!.action();
    await flushMicrotasks();
    expect(openedNotes).toContain(controller.getTaskFilePath(t2.id));

    // × remove button removes t2 non-destructively, and getSelectedLaterTaskId tracks remaining item
    container.byAction('remove-from-later', t2.id).dispatch('click');
    await flushMicrotasks();
    expect(controller.engine.state.laterOrder).toEqual([t1.id]);
    expect(controller.engine.state.tasks[t2.id]?.status).toBe('todo');
    expect(controller.getSelectedLaterTaskId()).toBe(t1.id);

    // 400ms long-press on Later row triggers configured laterLongPressAction ('rename')
    vi.useFakeTimers();
    try {
      const lpRow = container.queryOne(
        (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === t1.id,
      );
      lpRow.dispatch('pointerdown', { pointerId: 16, clientX: 160, clientY: 120, pointerType: 'touch', button: 0 });
      vi.advanceTimersByTime(420);
      lpRow.dispatch('pointerup', { pointerId: 16, clientX: 160, clientY: 120, pointerType: 'touch' });
    } finally {
      vi.useRealTimers();
    }
    await flushMicrotasks();
    expect(container.byRole('rename-input')).toBeTruthy();

    controller.unmountView(mounted);
    controller.unload();
  });

  it('preserves Later drawer and Agenda selection/search on rejected external-note openSubAgenda and uses O(1) transitive cycle blocking during Arrange drag (179)', async () => {
    const vault = new InMemoryVault();
    await vault.create('Projects/Readonly Spec.md', '# Readonly Spec\n\nDo not modify.\n');
    await vault.create('Projects/Readonly Later.md', '# Readonly Later\n\nDeferred external note.\n');
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    const now = at(11, 0);

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({
        tasksFolder: 'Tasks',
        quickAddScope: 'vault',
        mobile: {
          swipeThresholdPx: 60,
          dragStartSlopPx: 4,
          touchEdgeGuardPx: 10,
          laterSwipeLeftAction: 'open-sub-agenda',
        },
      }),
      saveSettings: async () => {},
      nowFn: () => now,
      idGenerator: (() => {
        let n = 0;
        return () => `t179-${++n}`;
      })(),
    });

    await controller.load();
    const mounted = controller.mountView(container, doc);

    // Seed parent -> child -> grandchild chain plus unrelated task in Agenda, and external note in Later
    const parent = await controller.viewModel.engine.captureThought('Chain Parent', now);
    const child = await controller.viewModel.engine.captureThought('Chain Child', now);
    const unrelated = await controller.viewModel.engine.captureThought('Unrelated Target', now);
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.engine.groupTasksIntoParent([child.id], parent.id);
    // Keep child also visible in root nowOrder to test transitive cycle blocking during Arrange drag
    await controller.viewModel.engine.readdExistingTask(child.id, { target: 'now-after' });
    const extAgenda = await controller.viewModel.engine.addExternalNote('Projects/Readonly Spec.md', {
      title: 'Readonly Spec',
      placement: { target: 'now-after' },
    });
    const extLater = await controller.viewModel.engine.addExternalNote('Projects/Readonly Later.md', {
      title: 'Readonly Later',
      placement: { target: 'later-after' },
    });
    await flushMicrotasks();
    expect(extAgenda.id).not.toBe(extLater.id);

    // 1. In Agenda, select the external note (last slot) and activate search, then press O -> selection & search stay intact
    container.dispatch('keydown', { key: '/', target: container });
    await flushMicrotasks();
    const searchInput = container.byRole('search-input');
    searchInput.value = 'Readonly';
    searchInput.dispatch('input');
    searchInput.dispatch('keydown', { key: 'Enter', target: searchInput });
    await flushMicrotasks();
    expect(controller.getSelectedTaskId()).toBe(extAgenda.id);

    container.dispatch('keydown', { key: 'O', shiftKey: true, target: container });
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().activeSubAgendaParentId).toBeNull();
    expect(controller.getSelectedTaskId()).toBe(extAgenda.id);
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('Read-only external note');

    // Clear search, open Later drawer, and swipe LEFT ('open-sub-agenda') on external note -> Later drawer stays open!
    container.dispatch('keydown', { key: 'Escape', target: container });
    await flushMicrotasks();
    container.dispatch('keydown', { key: 'L', shiftKey: true, target: container });
    await flushMicrotasks();
    expect(container.byRole('later-drawer')).toBeTruthy();

    const laterExtRow = container.queryOne(
      (el) => el.classList.contains('sns-later-item') && el.getAttribute('data-task-id') === extLater.id,
    );
    laterExtRow.dispatch('pointerdown', { pointerId: 31, clientX: 200, clientY: 120, pointerType: 'touch', button: 0 });
    laterExtRow.dispatch('pointermove', { pointerId: 31, clientX: 110, clientY: 121, pointerType: 'touch' });
    laterExtRow.dispatch('pointerup', { pointerId: 31, clientX: 110, clientY: 121, pointerType: 'touch' });
    await flushMicrotasks();
    expect(container.byRole('later-drawer')).toBeTruthy();
    expect(controller.getSelectedLaterTaskId()).toBe(extLater.id);
    expect(controller.viewModel.getSnapshot().statusMessage).toContain('Read-only external note');

    // Close Later drawer and verify Arrange Mode drag cycle blocking via precomputed blockedGroupTargetIds
    container.dispatch('keydown', { key: 'Escape', target: container });
    await flushMicrotasks();
    controller.viewModel.setArrangeMode(true);
    await flushMicrotasks();

    const cards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
    cards.forEach((el, idx) => {
      el.getBoundingClientRect = () => ({
        top: idx * 60,
        bottom: idx * 60 + 50,
        left: 0,
        right: 320,
        width: 320,
        height: 50,
      });
    });

    const parentCard = cards.find((el) => el.getAttribute('data-task-id') === parent.id)!;
    const childCard = cards.find((el) => el.getAttribute('data-task-id') === child.id)!;
    const unrelatedCard = cards.find((el) => el.getAttribute('data-task-id') === unrelated.id)!;
    const extCard = cards.find((el) => el.getAttribute('data-task-id') === extAgenda.id)!;
    const handle = parentCard.queryOne((el) => el.classList.contains('sns-drag-handle'));

    const childMidY = childCard.getBoundingClientRect!().top + 25;
    const unrelatedMidY = unrelatedCard.getBoundingClientRect!().top + 25;
    const extMidY = extCard.getBoundingClientRect!().top + 25;

    const handleTarget = Object.assign(handle, {
      closest: (sel: string) =>
        sel === '.sns-drag-handle:not(.is-locked)' &&
        handle.classList.contains('sns-drag-handle') &&
        !handle.classList.contains('is-locked')
          ? handle
          : null,
    });

    parentCard.dispatch('pointerdown', {
      pointerId: 41,
      pointerType: 'touch',
      button: 0,
      clientX: 24,
      clientY: 25,
      target: handleTarget,
    });
    // Hovering middle of read-only external card must NOT allow `is-drop-into`, while descendant (`child`) IS allowed (185)
    parentCard.dispatch('pointermove', {
      pointerId: 41,
      pointerType: 'touch',
      clientX: 24,
      clientY: extMidY,
    });
    expect(extCard.classList.contains('is-drop-into')).toBe(false);

    parentCard.dispatch('pointermove', {
      pointerId: 41,
      pointerType: 'touch',
      clientX: 24,
      clientY: childMidY,
    });
    expect(childCard.classList.contains('is-drop-into')).toBe(true);

    // Hovering middle of unrelated task MUST allow `is-drop-into` and dropping groups parent into unrelated
    parentCard.dispatch('pointermove', {
      pointerId: 41,
      pointerType: 'touch',
      clientX: 24,
      clientY: unrelatedMidY,
    });
    expect(unrelatedCard.classList.contains('is-drop-into')).toBe(true);
    parentCard.dispatch('pointerup', {
      pointerId: 41,
      pointerType: 'touch',
      clientX: 24,
      clientY: unrelatedMidY,
    });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[unrelated.id]?.links).toContain(parent.id);

    controller.unmountView(mounted);
    controller.unload();
  });

  it('allows ancestors in Sub-Agenda Quick-Add suggester (excluding only self) and conserves cyclic Inspector rollup inside open Sub-Agendas (185)', async () => {
    const vault = new InMemoryVault();
    const doc = new FakeDocument();
    const container = new FakeElement('div', doc);
    container.isRootContainer = true;
    let seq = 0;

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'Tasks', tickIntervalMs: 60_000 }),
      saveSettings: async () => {},
      nowFn: () => at(17, 0),
      idGenerator: () => `2026-12-13-0855-c18${String(++seq)}-node`,
    });
    await controller.load();
    const mounted = controller.mountView(container, doc);

    const grandParent = (await controller.viewModel.submitDumpLine('Roadmap Grandparent'))!;
    const parent = (await controller.viewModel.submitDumpLine('Roadmap Parent'))!;
    const child = (await controller.viewModel.submitDumpLine('Roadmap Child'))!;
    const unrelated = (await controller.viewModel.submitDumpLine('Roadmap Leaf'))!;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    await controller.engine.addExistingSubtaskToParent(grandParent.id, parent.id);
    await controller.engine.addExistingSubtaskToParent(parent.id, child.id);

    // Open `child` directly from root Agenda
    await controller.viewModel.openSubAgenda(child.id);
    await flushMicrotasks();
    expect(controller.viewModel.getSnapshot().subAgendaTrail.map((c) => c.id)).toEqual([child.id]);

    // Trigger Quick-Add (`a`) inside `child`'s sub-agenda and search "Roadmap" -> excludes `child`, offers `grandParent`, `parent`, `unrelated`
    container.dispatch('keydown', { key: 'a', target: container });
    await flushMicrotasks();
    const appendInput = container.byRole('append-input');
    appendInput.value = 'Roadmap';
    appendInput.dispatch('input');
    await flushMicrotasks();

    const suggestedIds = container
      .queryAll((el) => el.classList.contains('sns-fuzzy-item') && Boolean(el.getAttribute('data-task-id')))
      .map((el) => el.getAttribute('data-task-id'));
    expect(suggestedIds).not.toContain(child.id);
    expect(suggestedIds).toEqual(expect.arrayContaining([grandParent.id, parent.id, unrelated.id]));

    // Link `grandParent` into `child` (`grandParent -> parent -> child -> grandParent`), open `grandParent` Sub-Agenda, and inspect `parent` (`i`)
    appendInput.dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();
    await controller.engine.addExistingSubtaskToParent(child.id, grandParent.id);
    await controller.viewModel.closeSubAgenda();
    await controller.viewModel.openSubAgenda(grandParent.id);
    await flushMicrotasks();

    container.dispatch('keydown', { key: 'i', target: container });
    await flushMicrotasks();
    const inspectorDur = container.byRole('inspector-duration');
    const inspectorPreview = container.byRole('sub-agenda-preview');
    expect(inspectorDur.textContent).toContain('own 30m + 30m children = 60m rollup');
    expect(inspectorPreview.textContent).toContain('17:30 Roadmap Child (30m)');

    controller.unmountView(mounted);
    controller.unload();
  });
});
