import { describe, expect, it, vi } from 'vitest';
import { formatTimeline } from '../../src/core/index.js';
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
  public title = '';
  public readonly children: FakeElement[] = [];
  public readonly attrs = new Map<string, string>();
  public readonly listeners = new Map<string, Array<(event: any) => void>>();
  public focused = false;
  public readonly style: DomStyle = { transform: '', opacity: '' };
  private readonly classes = new Set<string>();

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

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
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

  appendChild<T extends DomElement>(node: T): T {
    this.children.push(node as unknown as FakeElement);
    return node;
  }

  removeChild<T extends DomElement>(child: T): T {
    const idx = this.children.indexOf(child as unknown as FakeElement);
    if (idx !== -1) {
      this.children.splice(idx, 1);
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
    this.focused = true;
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const ev = {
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
  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName);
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
      tasksFolder: 'Projects/StreamAndStones',
      tickIntervalMs: 1_000,
      swipeThresholdPx: 300,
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
    const container = new FakeElement('div');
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

    await submitThought('Feladat A');
    await submitThought('Megbeszélés');
    await submitThought('Feladat B');
    await submitThought('Későbbi ötlet');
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

    // Swipe right -> Now (Feladat A, Megbeszélés, Feladat B)
    await dragCard(90, 'swipe-now');
    await dragCard(85, 'swipe-now');
    await dragCard(80, 'swipe-now');
    // Swipe left -> Later (Későbbi ötlet)
    await dragCard(-95, 'swipe-later');

    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    expect(controller.viewModel.getSnapshot().laterTasks).toHaveLength(1);

    // Phase 3: Inline Stone anchoring on "Megbeszélés" (id: 2026-11-19-1723-ui02-item)
    const meetingId = '2026-11-19-1723-ui02-item';
    container.byAction('toggle-anchor', meetingId).dispatch('click');
    const anchorInput = container.byRole('anchor-input');
    anchorInput.value = '18:00';
    anchorInput.dispatch('input');
    anchorInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();

    expect(formatTimeline(controller.engine.getTimeline(currentTime))).toBe(
      [
        '17:23 - 17:53 [TASK] Feladat A (30m)',
        '17:53 - 18:00 [GHOST] Ghost (7m)',
        '18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)',
        '18:30 - 19:00 [TASK] Feladat B (30m)',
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
        '17:23 - 17:53 [TASK] Feladat A (30m)',
        '17:53 - 18:00 [TASK] Gyors email (7m)',
        '18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)',
        '18:30 - 19:00 [TASK] Feladat B (30m)',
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
    renameInput.value = 'Feladat A (friss)';
    renameInput.dispatch('input');
    renameInput.dispatch('keydown', { key: 'Enter' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[taskAId]?.title).toBe('Feladat A (friss)');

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
      expect(container.byRole('slot-time').textContent).toBe('17:40 – 18:00');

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
});
