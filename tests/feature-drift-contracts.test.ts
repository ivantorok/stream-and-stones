import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsTaskRepository } from '../src/adapters/fs-repository.js';
import { PersistentEngine } from '../src/adapters/persistent-engine.js';
import {
  ALL_CONTROL_ACTION_IDS,
  DEFAULT_CORE_SETTINGS,
  DEFAULT_KEYBINDINGS,
  isAgendaExportMarkdown,
  type ControlActionId,
  type TaskNode,
} from '../src/core/index.js';
import { BrowserMemoryVault } from '../src/demo/browser-vault.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  EDITABLE_OBSIDIAN_SHORTCUTS,
  StreamAndStonesPluginController,
  type DomClassList,
  type DomDocument,
  type DomElement,
  type DomStyle,
  type ObsidianPluginSettings,
  type TaskMenuAction,
} from '../src/obsidian/index.js';
import { loadTuiSettings, saveTuiSettings } from '../src/tui/settings.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 11, 13, hour, minute, 0, 0);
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
  public selectionStart: number | null = null;
  public selectionEnd: number | null = null;
  public scrollTop = 0;
  public scrollHeight = 400;
  public parent: FakeElement | null = null;
  public isRootContainer = false;
  public readonly style: DomStyle = { transform: '', opacity: '' };
  private readonly classes = new Set<string>();
  private readonly ownerDoc: FakeDocument;

  public readonly classList: DomClassList = {
    add: (...tokens: string[]) => {
      for (const token of tokens) {
        if (token.trim().length > 0) this.classes.add(token.trim());
      }
    },
    remove: (...tokens: string[]) => {
      for (const token of tokens) this.classes.delete(token);
    },
    toggle: (token: string, force?: boolean) => {
      const next = force ?? !this.classes.has(token);
      if (next) this.classes.add(token);
      else this.classes.delete(token);
      return next;
    },
    contains: (token: string) => this.classes.has(token),
  };

  constructor(tagName: string, ownerDoc: FakeDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDoc = ownerDoc;
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set className(value: string) {
    this.classes.clear();
    for (const part of value.split(/\s+/)) {
      if (part.length > 0) this.classes.add(part);
    }
  }

  get firstChild(): DomElement | null {
    return this.children[0] ?? null;
  }

  get parentElement(): DomElement | null {
    return this.parent;
  }

  get isConnected(): boolean {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.isRootContainer) return true;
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
      if (this.ownerDoc.activeElement && target.contains(this.ownerDoc.activeElement)) {
        this.ownerDoc.activeElement = null;
      }
    }
    return child;
  }

  remove(): void {
    if (this.parent) this.parent.removeChild(this);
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
    this.listeners.set(
      type,
      list.filter((fn) => fn !== listener),
    );
  }

  focus(): void {
    if (!this.isConnected) return;
    this.ownerDoc.activeElement = this;
  }

  blur(): void {
    if (this.ownerDoc.activeElement === this) {
      this.ownerDoc.activeElement = null;
    }
  }

  contains(other: DomElement | null): boolean {
    let cur = other as unknown as FakeElement | null;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parent;
    }
    return false;
  }

  queryAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const matches: FakeElement[] = [];
    const visit = (node: FakeElement): void => {
      if (predicate(node)) matches.push(node);
      for (const c of node.children) visit(c);
    };
    visit(this);
    return matches;
  }

  byAction(action: string, taskId?: string): FakeElement | undefined {
    return this.queryAll(
      (el) =>
        el.getAttribute('data-action') === action &&
        (taskId === undefined || el.getAttribute('data-task-id') === taskId),
    )[0];
  }

  dispatch(type: string, init: Record<string, any> = {}): boolean {
    let stopped = false;
    let defaultPrevented = false;
    const ev = {
      target: this,
      preventDefault: () => {
        defaultPrevented = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
      ...init,
    };
    let cur: FakeElement | null = this;
    while (cur && !stopped) {
      const handlers = cur.listeners.get(type) ?? [];
      for (const fn of [...handlers]) {
        fn(ev);
      }
      cur = cur.parent;
    }
    return !defaultPrevented;
  }
}

class FakeDocument implements DomDocument {
  public activeElement: DomElement | null = null;
  createElement(tagName: string): DomElement {
    return new FakeElement(tagName, this);
  }
}

function createFakeDom(): { doc: FakeDocument; container: FakeElement } {
  const doc = new FakeDocument();
  const container = new FakeElement('div', doc);
  container.isRootContainer = true;
  return { doc, container };
}

describe('Feature-Drift Prevention & Cross-Surface Capability Contracts (186–189)', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    delete (globalThis as any).matchMedia;
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('Contract 1 — Shortcut Completeness: every Obsidian-applicable ControlActionId is user-configurable in Settings, round-trips in TUI settings.json, and renders in Help (?) without editing source code (188, 189)', async () => {
    const expectedObsidianActions = ALL_CONTROL_ACTION_IDS.filter((id) => id !== 'app.quit');
    const configuredIds = EDITABLE_OBSIDIAN_SHORTCUTS.map(([id]) => id);

    // 1-to-1 completeness & uniqueness: zero missing shortcuts (including durationUp/durationDown, nav.down/nav.up, agenda.export)
    expect(new Set(configuredIds).size).toBe(configuredIds.length);
    expect([...configuredIds].sort()).toEqual([...expectedObsidianActions].sort());
    for (const [id, label] of EDITABLE_OBSIDIAN_SHORTCUTS) {
      expect(label.trim().length, `Empty label for ${id}`).toBeGreaterThan(2);
      expect(DEFAULT_KEYBINDINGS[id].length, `Empty default binding for ${id}`).toBeGreaterThan(0);
    }

    // Rebinding duration shortcuts to single-letter mobile keyboard keys (e.g. f / d) works end-to-end and resets cleanly
    const vault = new BrowserMemoryVault();
    let savedSettings: ObsidianPluginSettings = { ...DEFAULT_OBSIDIAN_SETTINGS };
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => at(9, 30),
    });
    await controller.load();
    const { doc, container } = createFakeDom();
    const renderer = controller.mountView(container, doc);

    const task = (await controller.quickCapture('Mobile keyboard duration test')) as TaskNode;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    await controller.updateSettings({
      keybindings: {
        'task.durationDown': ['d'],
        'task.durationUp': ['f'],
        'task.defer': ['Shift+d'],
        'agenda.loadFile': ['Shift+f'],
      },
    });

    // Help overlay (?) dynamically reflects the user's custom bindings
    container.dispatch('keydown', { key: '?' });
    const helpText = container.queryAll((el) => el.getAttribute('data-role') === 'help-dialog')[0]
      ?.queryAll(() => true)
      .map((el) => el.textContent ?? '')
      .join(' ');
    expect(helpText).toContain('f / d');
    container.dispatch('keydown', { key: 'Escape' });

    // Custom 'f' increases 30m -> 45m and 'd' decreases 45m -> 30m
    container.dispatch('keydown', { key: 'f' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[task.id]?.duration).toBe(45);

    container.dispatch('keydown', { key: 'd' });
    await flushMicrotasks();
    expect(controller.engine.state.tasks[task.id]?.duration).toBe(30);

    // Resetting keybindings restores defaults (+ / -) without touching source code
    await controller.updateSettings({ keybindings: { ...DEFAULT_KEYBINDINGS } });
    expect(savedSettings.keybindings['task.durationUp']).toEqual(['+', '=', ']']);
    expect(savedSettings.keybindings['task.durationDown']).toEqual(['-', '[']);

    // TUI settings.json round-trips all ControlActionIds
    const dir = await mkdtemp(join(tmpdir(), 'sns-contract-settings-'));
    tempDirs.push(dir);
    const configPath = join(dir, 'settings.json');
    const customBindings = Object.fromEntries(
      ALL_CONTROL_ACTION_IDS.map((id: ControlActionId) => [id, DEFAULT_KEYBINDINGS[id]]),
    ) as typeof DEFAULT_KEYBINDINGS;
    await saveTuiSettings(
      configPath,
      {
        ...DEFAULT_CORE_SETTINGS,
        keybindings: { ...customBindings, 'task.durationUp': ['+', 'f'] },
      },
      { includeAllKeybindings: true },
    );
    const reloadedTui = await loadTuiSettings({ configPath });
    expect(Object.keys(reloadedTui.settings.keybindings).sort()).toEqual(
      [...ALL_CONTROL_ACTION_IDS].sort(),
    );
    expect(reloadedTui.settings.keybindings['task.durationUp']).toEqual(['+', 'f']);

    controller.unmountView(renderer);
    controller.unload();
  });

  it('Contract 2 — Cross-Folder & Pruned-External Old Agenda Loading: loads exported agenda-YYYY-MM-DD.md across Vault folders without duplicating files or mutating snapshots (186)', async () => {
    const vault = new BrowserMemoryVault();

    // Seed exact reproduction of the owner's mobile bug:
    // Tasks & exported agenda live in `StreamAndStones/`, while mobile `tasksFolder` is `""` (Vault root).
    const doneTaskRaw = [
      '---',
      'id: "2026-12-08-1022-60qs-tisztalkosni"',
      'title: "tisztalkodni"',
      'status: done',
      'anchored: false',
      'completedAt: "2026-12-08T11:00:02.430Z"',
      'duration: 15',
      'links: []',
      '---',
      '',
      '# tisztalkodni',
      '',
    ].join('\n');
    const stoneTaskRaw = [
      '---',
      'id: "2026-11-30-1650-pjat-adobevallas"',
      'title: "Adóbevallás"',
      'status: todo',
      'anchored: true',
      'due: "2026-12-13T11:00:00"',
      'duration: 30',
      'links: []',
      '---',
      '',
      '# Adóbevallás',
      '',
    ].join('\n');
    const liquidTaskRaw = [
      '---',
      'id: "2026-11-30-1650-omn0-home-office-napok-lejelentese"',
      'title: "Home office napok lejelentése"',
      'status: todo',
      'anchored: false',
      'duration: 120',
      'links: []',
      '---',
      '',
      '# Home office napok lejelentése',
      '',
    ].join('\n');
    const exportedOldAgendaRaw = [
      '---',
      'type: stream-and-stones-agenda',
      'title: "Napirend 2026-12-10"',
      'exportedAt: "2026-12-10T07:47:00"',
      'count: 3',
      'links: ["2026-12-08-1022-60qs-tisztalkosni", "2026-11-30-1650-pjat-adobevallas", "2026-11-30-1650-omn0-home-office-napok-lejelentese"]',
      '---',
      '',
      '# Napirend 2026-12-10',
      '',
      '- [x] [[2026-12-08-1022-60qs-tisztalkosni|tisztalkodni]] — [KÉSZ] 12:00–12:00 (0m)',
      '- [ ] [[2026-11-30-1650-pjat-adobevallas|Adóbevallás]] — [KŐ] 11:00–11:30 (30m)',
      '- [ ] [[2026-11-30-1650-omn0-home-office-napok-lejelentese|Home office napok lejelentése]] — 08:47–10:47 (120m)',
      '',
    ].join('\n');

    await vault.create('StreamAndStones/2026-12-08-1022-60qs-tisztalkosni.md', doneTaskRaw);
    await vault.create('StreamAndStones/2026-11-30-1650-pjat-adobevallas.md', stoneTaskRaw);
    await vault.create(
      'StreamAndStones/2026-11-30-1650-omn0-home-office-napok-lejelentese.md',
      liquidTaskRaw,
    );
    await vault.create('StreamAndStones/agenda-2026-12-10.md', exportedOldAgendaRaw);

    let savedSettings: ObsidianPluginSettings = {
      ...DEFAULT_OBSIDIAN_SETTINGS,
      tasksFolder: '',
      locale: 'hu',
    };
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => at(9, 25),
    });
    await controller.load();
    expect(controller.engine.state.nowOrder).toEqual([]);

    const loadRes = await controller.loadInputFile('StreamAndStones/agenda-2026-12-10.md', 'agenda');
    expect(loadRes.applied).toBe(true);
    expect(loadRes.unresolvedLinks).toEqual([]);
    expect(loadRes.taskIds).toHaveLength(3);
    expect(loadRes.digestedContentChanged).toBe(false);

    // Snapshot & source task files in StreamAndStones/ remain byte-for-byte untouched, and ZERO duplicate task files were created at Vault root!
    await controller.flush();
    expect(vault.readRaw('StreamAndStones/agenda-2026-12-10.md')).toBe(exportedOldAgendaRaw);
    expect(vault.readRaw('StreamAndStones/2026-12-08-1022-60qs-tisztalkosni.md')).toBe(doneTaskRaw);
    const rootFiles = vault
      .listAllFiles()
      .map((f) => f.path)
      .filter((p) => !p.includes('/'));
    expect(rootFiles).toEqual(['stream-and-stones.md']);

    // Loaded tasks preserve exact titles, done/todo status, Stone due time, and durations
    const loadedTasks = controller.engine.state.nowOrder.map(
      (id) => controller.engine.state.tasks[id]!,
    );
    expect(loadedTasks.map((t) => ({ title: t.title, status: t.status, duration: t.duration, anchored: t.anchored }))).toEqual([
      { title: 'tisztalkodni', status: 'done', duration: 15, anchored: false },
      { title: 'Adóbevallás', status: 'todo', duration: 30, anchored: true },
      { title: 'Home office napok lejelentése', status: 'todo', duration: 120, anchored: false },
    ]);

    // Survives Vault reload without drift and reverts cleanly in 1 Undo
    await controller.reloadFromVault();
    expect(controller.engine.state.nowOrder).toHaveLength(3);
    await controller.viewModel.undo();
    expect(controller.engine.state.nowOrder).toEqual([]);
    expect(vault.readRaw('StreamAndStones/2026-12-08-1022-60qs-tisztalkosni.md')).toBe(doneTaskRaw);

    // Also verify pruned external notes (including unsafe '#' filename) reload from exported agenda,
    // while genuinely missing/deleted tasks still stay in unresolvedLinks without fabricating files!
    await controller.updateSettings({ tasksFolder: 'StreamAndStones' });
    await vault.create('Projects/Q4 Roadmap.md', '# Q4 Roadmap\n\nGoals.\n');
    await vault.create('Projects/Issue #42.md', '# Fix Login\n');
    const ext1 = await controller.viewModel.addExternalNote(
      'Projects/Q4 Roadmap.md',
      { target: 'now-after' },
      { title: 'Roadmap Custom Alias' },
    );
    const ext2 = await controller.viewModel.addExternalNote(
      'Projects/Issue #42.md',
      { target: 'now-after' },
      { title: 'Issue 42' },
    );
    expect(ext1.id).toMatch(/^ext-/);
    expect(ext2.id).toMatch(/^ext-/);

    const { path: exportedWithExtPath } = await controller.exportAgendaToFile('StreamAndStones/agenda-ext.md');
    const exportedWithExtRaw = vault.readRaw(exportedWithExtPath)!;
    expect(isAgendaExportMarkdown(exportedWithExtRaw)).toBe(true);

    // Remove external notes from Agenda, flush, and reload controller so externalTasks are pruned from stream-and-stones.md
    await controller.viewModel.engine.replaceAgenda([]);
    await controller.flush();
    controller.unload();

    const freshController = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => at(10, 0),
    });
    await freshController.load();
    expect(freshController.engine.state.tasks[ext1.id]).toBeUndefined();
    expect(freshController.engine.state.tasks[ext2.id]).toBeUndefined();

    const reloadedExtRes = await freshController.loadInputFile(exportedWithExtPath, 'agenda');
    expect(reloadedExtRes.applied).toBe(true);
    expect(reloadedExtRes.unresolvedLinks).toEqual([]);
    expect(freshController.engine.state.tasks[ext1.id]?.title).toBe('Roadmap Custom Alias');
    expect(freshController.engine.state.tasks[ext2.id]?.externalPath).toBe('Projects/Issue #42.md');

    // Genuinely deleted links in an exported agenda still report unresolved without creating phantom .md files
    await vault.create(
      'StreamAndStones/agenda-deleted.md',
      [
        '---',
        'type: stream-and-stones-agenda',
        'title: "Old Deleted"',
        'links: ["2026-01-01-0900-dead-missing-task"]',
        '---',
        '',
        '# Old Deleted',
        '',
        '- [ ] [[2026-01-01-0900-dead-missing-task|Missing Task]] — 09:00–09:30 (30m)',
        '',
      ].join('\n'),
    );
    const missingRes = await freshController.loadInputFile('StreamAndStones/agenda-deleted.md', 'agenda');
    expect(missingRes.applied).toBe(false);
    expect(missingRes.unresolvedLinks).toEqual(['2026-01-01-0900-dead-missing-task']);
    expect(vault.getAbstractFileByPath('StreamAndStones/2026-01-01-0900-dead-missing-task.md')).toBeNull();

    freshController.unload();

    // Parity check for Node FsTaskRepository + PersistentEngine in a shared Obsidian Vault on disk
    const vaultDir = await mkdtemp(join(tmpdir(), 'sns-fs-crossfolder-'));
    tempDirs.push(vaultDir);
    await mkdir(join(vaultDir, '.obsidian'), { recursive: true });
    await mkdir(join(vaultDir, 'StreamAndStones'), { recursive: true });
    await writeFile(
      join(vaultDir, 'StreamAndStones', '2026-12-08-1022-60qs-tisztalkosni.md'),
      doneTaskRaw,
      'utf8',
    );
    await writeFile(
      join(vaultDir, 'StreamAndStones', '2026-11-30-1650-pjat-adobevallas.md'),
      stoneTaskRaw,
      'utf8',
    );
    await writeFile(
      join(vaultDir, 'StreamAndStones', '2026-11-30-1650-omn0-home-office-napok-lejelentese.md'),
      liquidTaskRaw,
      'utf8',
    );
    const fsExportPath = join(vaultDir, 'StreamAndStones', 'agenda-2026-12-10.md');
    await writeFile(fsExportPath, exportedOldAgendaRaw, 'utf8');

    const fsRootRepo = new FsTaskRepository(vaultDir);
    const { engine: fsEngine } = await PersistentEngine.open(fsRootRepo);
    const fsRead = await fsRootRepo.readMarkdownFile('StreamAndStones/agenda-2026-12-10.md');
    const fsLoadRes = await fsEngine.loadFromLinkFile(
      fsRead.content,
      'agenda',
      { sourcePath: fsRead.resolvedPath },
      undefined,
      at(9, 25),
    );
    await fsEngine.flush();
    expect(fsLoadRes.applied).toBe(true);
    expect(fsLoadRes.unresolvedLinks).toEqual([]);
    expect(fsEngine.state.nowOrder).toHaveLength(3);
    expect(existsSync(join(vaultDir, '2026-12-08-1022-60qs-tisztalkosni.md'))).toBe(false);
    expect(await readFile(fsExportPath, 'utf8')).toBe(exportedOldAgendaRaw);
  });

  it('Contract 3 — Mobile Touch & Bluetooth Keyboard Reachability: Export .md, Duration −/+, Local Menus, Commands, and tap-to-focus work across Triage, Agenda, Sub-Agenda & Later (187, 188, 189)', async () => {
    // Simulate coarse-touch mobile environment (`(hover: none) and (pointer: coarse)`)
    (globalThis as any).matchMedia = (q: string) => ({
      matches: q.includes('pointer: coarse'),
    });

    const vault = new BrowserMemoryVault();
    let savedSettings: ObsidianPluginSettings = { ...DEFAULT_OBSIDIAN_SETTINGS };
    let lastMenuActions: readonly TaskMenuAction[] = [];
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => at(14, 0),
      onShowTaskMenu: (_task, _pos, actions) => {
        lastMenuActions = actions ?? [];
      },
      onLoadFile: async () => {},
    });
    await controller.load();
    const { doc, container } = createFakeDom();
    const renderer = controller.mountView(container, doc);

    const t1 = (await controller.quickCapture('Triage Mobile Task')) as TaskNode;
    const t2 = (await controller.quickCapture('Later Mobile Task')) as TaskNode;
    const child = (await controller.quickCapture('Subtask Child')) as TaskNode;
    await controller.viewModel.finishDump();

    // 1. Phase 2 Triage: touch `−` / `+` buttons adjust duration & command steps Triage card duration
    expect(container.byAction('dur-up', t1.id)).toBeDefined();
    expect(container.byAction('dur-down', t1.id)).toBeDefined();
    container.byAction('dur-up', t1.id)!.dispatch('click');
    await flushMicrotasks();
    expect(controller.engine.state.tasks[t1.id]?.duration).toBe(45);

    const steppedTriageDown = await controller.stepSelectedTaskDuration('down');
    expect(steppedTriageDown?.duration).toBe(30);

    // Tapping passive Triage card restores focus to .sns-root when focus dropped outside container
    doc.activeElement = null;
    const triageCard = container.queryAll((el) => el.getAttribute('data-role') === 'triage-card')[0]!;
    triageCard.dispatch('click');
    expect((doc.activeElement as FakeElement | null)?.classList.contains('sns-root')).toBe(true);

    // Send t1 -> Now, t2 -> Later, child -> Now then link child into t1
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('later');
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.groupTasksIntoParent([child.id], t1.id);

    // 2. Phase 3 Agenda (Mobile Touch): visible `Export .md` button + `···` Local Menu has `export-agenda`, `duration-up`, `duration-down`
    const exportBtn = container.byAction('agenda-export');
    expect(exportBtn).toBeDefined();
    expect(exportBtn?.textContent).toBe('Export .md');
    exportBtn!.dispatch('click');
    await flushMicrotasks();
    expect(vault.getAbstractFileByPath('StreamAndStones/agenda-2026-12-13.md')).not.toBeNull();

    // Tapping ALREADY-selected first Agenda card (`selectedIndex === 0`) restores focus to `.sns-root` for Bluetooth keyboards!
    doc.activeElement = null;
    const firstCard = container.queryAll((el) => el.classList.contains('sns-slot-card'))[0]!;
    expect(firstCard.getAttribute('data-selected')).toBe('true');
    firstCard.dispatch('click');
    expect((doc.activeElement as FakeElement | null)?.classList.contains('sns-root')).toBe(true);

    // Agenda `···` Local Menu exposes duration-up, duration-down, and export-agenda
    lastMenuActions = [];
    container.byAction('task-menu', t1.id)!.dispatch('click');
    const agendaMenuIds = lastMenuActions.map((a) => a.id);
    expect(agendaMenuIds).toContain('duration-up');
    expect(agendaMenuIds).toContain('duration-down');
    expect(agendaMenuIds).toContain('export-agenda');
    lastMenuActions.find((a) => a.id === 'duration-up')!.action();
    await flushMicrotasks();
    expect(controller.engine.state.tasks[t1.id]?.duration).toBe(45);

    // Sub-Agenda also renders `Export .md` button and exports sub-agenda slug file
    await controller.viewModel.openSubAgenda(t1.id);
    await flushMicrotasks();
    const subExportBtn = container.byAction('agenda-export');
    expect(subExportBtn).toBeDefined();
    subExportBtn!.dispatch('click');
    await flushMicrotasks();
    expect(
      vault.getAbstractFileByPath('StreamAndStones/agenda-triage-mobile-task-2026-12-13.md'),
    ).not.toBeNull();
    controller.viewModel.closeSubAgenda();

    // 3. Later Drawer (Mobile Touch): `−` / `+` buttons + Later Local Menu + `stepSelectedTaskDuration` + tap-to-focus
    container.byAction('toggle-later')!.dispatch('click');
    expect(container.byAction('dur-up', t2.id)).toBeDefined();
    expect(container.byAction('dur-down', t2.id)).toBeDefined();
    container.byAction('dur-down', t2.id)!.dispatch('click');
    await flushMicrotasks();
    expect(controller.engine.state.tasks[t2.id]?.duration).toBe(25);

    const steppedLaterUp = await controller.stepSelectedTaskDuration('up');
    expect(steppedLaterUp?.id).toBe(t2.id);
    expect(steppedLaterUp?.duration).toBe(30);

    lastMenuActions = [];
    container.byAction('later-menu', t2.id)!.dispatch('click');
    const laterMenuIds = lastMenuActions.map((a) => a.id);
    expect(laterMenuIds).toContain('duration-up');
    expect(laterMenuIds).toContain('duration-down');

    doc.activeElement = null;
    const firstLaterRow = container.queryAll((el) => el.classList.contains('sns-later-item'))[0]!;
    expect(firstLaterRow.getAttribute('data-selected')).toBe('true');
    firstLaterRow.dispatch('click');
    expect((doc.activeElement as FakeElement | null)?.classList.contains('sns-root')).toBe(true);

    controller.unmountView(renderer);
    controller.unload();
  });

  it('Contract 4 — Founding Graph & Non-Destructive Storage Invariants: multi-task loops stay valid, self-links stay blocked, zero subfolders are created, and removals never delete .md files (185, 189)', async () => {
    const vault = new BrowserMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => DEFAULT_OBSIDIAN_SETTINGS,
      saveSettings: async () => {},
      nowFn: () => at(15, 0),
    });
    await controller.load();

    const a = (await controller.quickCapture('Task A')) as TaskNode;
    const b = (await controller.quickCapture('Task B')) as TaskNode;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    // Multi-task loop A <-> B is allowed everywhere while direct self-link A -> A is rejected
    await controller.viewModel.engine.addExistingSubtaskToParent(a.id, b.id);
    await controller.viewModel.engine.addExistingSubtaskToParent(b.id, a.id);
    await expect(
      controller.viewModel.engine.addExistingSubtaskToParent(a.id, a.id),
    ).rejects.toThrow(/itself/i);

    // Non-destructive removals from Agenda & Later never delete flat .md files or create subfolders
    await controller.viewModel.deferToLater(b.id);
    await controller.viewModel.removeFromLater(b.id);
    await controller.viewModel.removeFromAgenda(a.id);
    await controller.flush();

    expect(vault.getAbstractFileByPath(`StreamAndStones/${a.id}.md`)).not.toBeNull();
    expect(vault.getAbstractFileByPath(`StreamAndStones/${b.id}.md`)).not.toBeNull();
    for (const file of vault.listAllFiles()) {
      expect(file.path.startsWith('StreamAndStones/')).toBe(true);
      expect(file.path.slice('StreamAndStones/'.length).includes('/')).toBe(false);
    }

    controller.unload();
  });
});
