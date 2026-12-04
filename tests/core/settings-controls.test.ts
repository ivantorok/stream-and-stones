import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  ALL_CONTROL_ACTION_IDS,
  DEFAULT_CORE_SETTINGS,
  DEFAULT_KEYBINDINGS,
  extractKeybindingOverrides,
  matchesControlAction,
  matchesKeySpec,
  mergeKeybindings,
  parseKeybindingListInput,
  sanitizeCoreSettings,
  type TaskNode,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  sanitizeObsidianSettings,
  StreamAndStonesPluginController,
  type DomClassList,
  type DomDocument,
  type DomElement,
  type DomStyle,
} from '../../src/obsidian/index.js';
import {
  loadTuiSettings,
  renderTui,
  saveTuiSettings,
  stripAnsi,
  TuiController,
} from '../../src/tui/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 22, hour, minute, 0, 0);
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('Custom UI/UX control & workspace settings (Core, TUI, Obsidian Desktop & Mobile)', () => {
  it('parses, normalizes, merges, and matches keyboard shortcuts cleanly', () => {
    expect(matchesKeySpec({ key: 'j' }, 'j')).toBe(true);
    expect(matchesKeySpec({ key: 'J', shift: true }, 'j')).toBe(false);
    expect(matchesKeySpec({ key: 'J', shift: true }, 'J')).toBe(true);
    expect(matchesKeySpec({ key: 'r', ctrl: true }, 'Ctrl+r')).toBe(true);
    expect(matchesKeySpec({ key: 'ArrowDown', shift: true }, 'Shift+ArrowDown')).toBe(true);
    expect(matchesKeySpec({ key: 'ArrowDown', shift: false }, 'Shift+ArrowDown')).toBe(false);
    expect(matchesKeySpec({ key: 'Space' }, 'Space')).toBe(true);

    const parsed = parseKeybindingListInput('Ctrl+k,  enter , >, ctrl+k');
    expect(parsed).toEqual(['Ctrl+k', 'Enter', '>']);

    const merged = mergeKeybindings({
      'task.done': ['c'],
      'task.openSubAgenda': ['z'],
    });
    expect(merged['task.done']).toEqual(['c']);
    expect(merged['task.openSubAgenda']).toEqual(['z']);
    expect(merged['nav.down']).toEqual(DEFAULT_KEYBINDINGS['nav.down']);
    expect(matchesControlAction({ key: 'c' }, merged, 'task.done')).toBe(true);
    expect(matchesControlAction({ key: 'x' }, merged, 'task.done')).toBe(false);

    expect(extractKeybindingOverrides(merged)).toEqual({
      'task.done': ['c'],
      'task.openSubAgenda': ['z'],
    });
  });

  it('registers exactly 50 control action IDs with 100% keybinding map parity', () => {
    expect(ALL_CONTROL_ACTION_IDS).toHaveLength(50);
    expect(Object.keys(DEFAULT_KEYBINDINGS)).toHaveLength(50);
    expect(ALL_CONTROL_ACTION_IDS).toEqual(Object.keys(DEFAULT_KEYBINDINGS));
    expect(ALL_CONTROL_ACTION_IDS).toContain('agenda.loadFile');
    expect(ALL_CONTROL_ACTION_IDS).toContain('triage.loadFile');
    expect(ALL_CONTROL_ACTION_IDS).toContain('agenda.clearDone');
    expect(ALL_CONTROL_ACTION_IDS).toContain('agenda.remove');
    expect(ALL_CONTROL_ACTION_IDS).toContain('agenda.toggleSelect');
    expect(ALL_CONTROL_ACTION_IDS).toContain('task.group');
    expect(ALL_CONTROL_ACTION_IDS).toContain('task.elevate');
    expect(ALL_CONTROL_ACTION_IDS).toContain('task.elevateToRoot');
  });

  it('sanitizes folders, locale/timezone placeholders, mouse controls, and mobile gestures with bounds clamping', () => {
    const sanitized = sanitizeCoreSettings({
      homeFolder: '  MyTasks/Sub  ',
      exportFolder: '  Exports  ',
      locale: 'en',
      timeZone: 'local',
      tickIntervalMs: 50,
      mouse: {
        titleClickAction: 'open-sub-agenda',
        titleDoubleClickAction: 'rename',
        middleClickAction: 'done',
        timeClickAction: 'toggle-stone',
      },
      mobile: {
        swipeThresholdPx: 999,
        swipeRightAction: 'done',
        swipeLeftAction: 'now',
        touchEdgeGuardPx: 40,
        twoTapTitleOpen: false,
        tapTitleAction: 'open-sub-agenda',
      },
    });

    expect(sanitized.homeFolder).toBe('MyTasks/Sub');
    expect(sanitized.exportFolder).toBe('Exports');
    expect(sanitized.locale).toBe('en');
    expect(sanitized.timeZone).toBe('local');
    expect(sanitized.tickIntervalMs).toBe(1_000);
    expect(sanitized.mouse.titleClickAction).toBe('open-sub-agenda');
    expect(sanitized.mouse.titleDoubleClickAction).toBe('rename');
    expect(sanitized.mouse.middleClickAction).toBe('done');
    expect(sanitized.mouse.timeClickAction).toBe('toggle-stone');
    expect(sanitized.mobile.swipeThresholdPx).toBe(300);
    expect(sanitized.mobile.swipeRightAction).toBe('done');
    expect(sanitized.mobile.swipeLeftAction).toBe('now');
    expect(sanitized.mobile.touchEdgeGuardPx).toBe(40);
    expect(sanitized.mobile.twoTapTitleOpen).toBe(false);
    expect(sanitized.mobile.tapTitleAction).toBe('open-sub-agenda');

    const sanitizedWithQuickAdd = sanitizeCoreSettings({
      timeZone: 'America/New_York',
      mobile: {
        agendaSwipeRightAction: 'quick-add',
        agendaSwipeLeftAction: 'quick-add',
        agendaLongPressAction: 'quick-add',
      },
    });
    expect(sanitizedWithQuickAdd.timeZone).toBe('America/New_York');
    expect(sanitizedWithQuickAdd.mobile.agendaSwipeRightAction).toBe('quick-add');
    expect(sanitizedWithQuickAdd.mobile.agendaSwipeLeftAction).toBe('quick-add');
    expect(sanitizedWithQuickAdd.mobile.agendaLongPressAction).toBe('quick-add');

    const invalidTzSanitized = sanitizeCoreSettings({ timeZone: 'Invalid/Timezone' });
    expect(invalidTzSanitized.timeZone).toBe('local');

    // Obsidian backward compatibility: legacy top-level swipeThresholdPx syncs into mobile.swipeThresholdPx
    const obsLegacy = sanitizeObsidianSettings({ tasksFolder: '/Notes/', swipeThresholdPx: 110 });
    expect(obsLegacy.tasksFolder).toBe('Notes');
    expect(obsLegacy.swipeThresholdPx).toBe(110);
    expect(obsLegacy.mobile.swipeThresholdPx).toBe(110);
  });

  it('persists and loads TUI settings files and honors custom TUI keyboard shortcuts and export folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-tui-settings-'));
    tempDirs.push(dir);

    const configPath = join(dir, 'custom-settings.json');
    await saveTuiSettings(configPath, {
      ...DEFAULT_CORE_SETTINGS,
      homeFolder: dir,
      exportFolder: 'exports',
      keybindings: mergeKeybindings({
        'task.done': ['c'],
        'task.openSubAgenda': ['z'],
      }),
    });

    const loaded = await loadTuiSettings({ configPath });
    expect(loaded.sourcePath).toBe(configPath);
    expect(loaded.settings.exportFolder).toBe('exports');
    expect(loaded.settings.keybindings['task.done']).toEqual(['c']);
    expect(loaded.settings.keybindings['task.openSubAgenda']).toEqual(['z']);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });
    const task = await engine.captureThought('Custom Key Test', at(17, 23));
    await engine.finishDump();
    await engine.acceptAllTriage();

    const controller = new TuiController(engine, dir, () => at(17, 23), {
      settings: loaded.settings,
    });

    // Export prompt defaults to configured exportFolder
    await controller.handleKey({ sequence: 'E' });
    expect(controller.ui.inputMode.kind).toBe('export-agenda');
    if (controller.ui.inputMode.kind === 'export-agenda') {
      expect(controller.ui.inputMode.buffer).toBe(join('exports', 'agenda-2026-11-22.md'));
    }
    await controller.handleKey({ name: 'escape' });

    // Custom 'z' opens sub-agenda
    await controller.handleKey({ sequence: 'z' });
    expect(controller.getActiveSubAgendaParentId()).toBe(task.id);
    await controller.handleKey({ sequence: '<' });

    // Old 'x' is no longer bound to done; custom 'c' marks task done!
    await controller.handleKey({ sequence: 'x' });
    expect(engine.state.tasks[task.id]?.status).toBe('todo');
    await controller.handleKey({ sequence: 'c' });
    expect(engine.state.tasks[task.id]?.status).toBe('done');
  });

  it('live-updates Obsidian plugin settings (exportFolder, keybindings, mouse, mobile) and preserves sync between swipeThresholdPx & mobile', async () => {
    const vault = new BrowserMemoryVault();
    let persisted = { ...DEFAULT_OBSIDIAN_SETTINGS };

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => persisted,
      saveSettings: async (next) => {
        persisted = next;
      },
      nowFn: () => at(17, 23),
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    await controller.load();
    await controller.updateSettings({
      exportFolder: 'Agendas',
      swipeThresholdPx: 108,
      mouse: { ...controller.settings.mouse, titleClickAction: 'open-sub-agenda' },
      mobile: { ...controller.settings.mobile, swipeRightAction: 'done' },
      keybindings: mergeKeybindings({ 'task.done': ['c'] }),
    });

    expect(controller.settings.exportFolder).toBe('Agendas');
    expect(controller.settings.swipeThresholdPx).toBe(108);
    expect(controller.settings.mobile.swipeThresholdPx).toBe(108);
    expect(controller.settings.mobile.swipeRightAction).toBe('done');
    expect(controller.settings.mouse.titleClickAction).toBe('open-sub-agenda');
    expect(controller.settings.keybindings['task.done']).toEqual(['c']);

    const t1 = (await controller.quickCapture('Daily Plan')) as TaskNode;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    const exported = await controller.exportAgendaToFile();
    expect(exported.path).toBe('Agendas/agenda-2026-11-22.md');
    expect(vault.getAbstractFileByPath(exported.path)).not.toBeNull();
    expect(t1.id).toBe('daily-plan');

    controller.unload();
  });

  it('wires defaultDurationMinutes end-to-end across Core, PersistentEngine, TUI, and Obsidian live updates', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-default-dur-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      defaultDurationMinutes: 15,
    });

    const t1 = await engine.captureThought('Short Sprint', at(17, 23));
    expect(t1.duration).toBe(15);

    const sub = await engine.addSubtaskToParent(t1.id, 'Quick Subtask', {}, at(17, 23));
    expect(sub.duration).toBe(15);

    engine.setDefaultDurationMinutes(45);
    const t2 = await engine.insertThought('Deep Block', { target: 'triage-end' }, at(17, 23));
    expect(t2.duration).toBe(45);

    // Obsidian plugin controller passes defaultDurationMinutes on load & updates live
    const vault = new BrowserMemoryVault();
    let persisted = { ...DEFAULT_OBSIDIAN_SETTINGS, defaultDurationMinutes: 20 };
    const pluginCtrl = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => persisted,
      saveSettings: async (next) => {
        persisted = next;
      },
      nowFn: () => at(17, 23),
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });
    await pluginCtrl.load();
    const obsTask1 = (await pluginCtrl.quickCapture('First Obs Task')) as TaskNode;
    expect(obsTask1.duration).toBe(20);

    await pluginCtrl.updateSettings({ defaultDurationMinutes: 50 });
    const obsTask2 = (await pluginCtrl.quickCapture('Second Obs Task')) as TaskNode;
    expect(obsTask2.duration).toBe(50);
    pluginCtrl.unload();
  });

  it('enforces TUI custom keybinding isolation in Brain Dump Insert mode, Dump Normal export/load, and Help rendering', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-tui-keys-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const customSettings = sanitizeCoreSettings({
      homeFolder: dir,
      keybindings: {
        'phase.next': [']'],
        'phase.prev': ['['],
        'overlay.help': ['H'],
        'task.done': ['c'],
      },
    });

    const controller = new TuiController(engine, dir, () => at(17, 23), {
      settings: customSettings,
    });

    // While typing in Brain Dump Insert mode, printable custom 'phase.next' (']') must type literally, NOT switch phase!
    await controller.handleKey({ sequence: ']' });
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpBuffer).toBe(']');

    // Rebound phase.prev away from Shift+Tab means Shift+Tab no longer switches phase
    await controller.handleKey({ name: 'tab', shift: true, sequence: '\x1b[Z' });
    expect(engine.state.phase).toBe('dump');

    // Escape → Normal mode: ']' switches to Triage, '[' switches back to Dump
    await controller.handleKey({ name: 'escape' });
    await controller.handleKey({ sequence: ']' });
    expect(engine.state.phase).toBe('triage');
    await controller.handleKey({ sequence: '[' });
    expect(engine.state.phase).toBe('dump');

    // Dump Normal mode supports E (export) and custom Help toggle ('H') + renders custom keybindings in Help
    await controller.handleKey({ name: 'escape' });
    await controller.handleKey({ sequence: 'E' });
    expect(controller.ui.inputMode.kind).toBe('export-agenda');
    await controller.handleKey({ name: 'escape' });

    await controller.handleKey({ sequence: 'H' });
    expect(controller.ui.showHelp).toBe(true);
    const helpScreen = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        at(17, 23),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 45 },
        controller.settings.keybindings,
      ),
    );
    expect(helpScreen).toContain('] / [');
    expect(helpScreen).toContain('H / q / ^c');

    // Custom help key closes help overlay too
    await controller.handleKey({ sequence: 'H' });
    expect(controller.ui.showHelp).toBe(false);

    // Live header & footer hints reflect custom keybindings (not hardcoded defaults)
    const normalScreen = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        at(17, 23),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        controller.settings.keybindings,
      ),
    );
    expect(normalScreen).toContain(']: next');
    expect(normalScreen).toContain('H: keys');

    // Explicit missing --config path throws a clear error instead of silently falling back
    await expect(loadTuiSettings({ configPath: join(dir, 'missing-settings.json') })).rejects.toThrow(
      /Settings file not found/,
    );
  });

  it('supports custom modifier keybindings, enableHoverActions, Later mouse controls, and custom mobile swipe highlights in Obsidian renderer', async () => {
    class MiniEl implements DomElement {
      public readonly tagName: string;
      public textContent: string | null = '';
      public value?: string;
      public placeholder?: string;
      public type?: string;
      public disabled?: boolean;
      public tabIndex?: number;
      public title = '';
      public readonly children: MiniEl[] = [];
      public readonly attrs = new Map<string, string>();
      public readonly listeners = new Map<string, Array<(ev: any) => void>>();
      public readonly style: DomStyle = { transform: '', opacity: '' };
      private readonly classes = new Set<string>();
      public readonly classList: DomClassList = {
        add: (...t) => t.forEach((x) => x.trim() && this.classes.add(x.trim())),
        remove: (...t) => t.forEach((x) => this.classes.delete(x)),
        toggle: (x, f) => {
          const next = f === undefined ? !this.classes.has(x) : f;
          if (next) this.classes.add(x);
          else this.classes.delete(x);
          return next;
        },
        contains: (x) => this.classes.has(x),
      };
      constructor(tag: string) {
        this.tagName = tag.toUpperCase();
      }
      get className() {
        return Array.from(this.classes).join(' ');
      }
      set className(v: string) {
        this.classes.clear();
        v.split(/\s+/).forEach((x) => x && this.classes.add(x));
      }
      get firstChild() {
        return this.children[0] ?? null;
      }
      appendChild<T extends DomElement>(node: T): T {
        this.children.push(node as unknown as MiniEl);
        return node;
      }
      removeChild<T extends DomElement>(child: T): T {
        const idx = this.children.indexOf(child as unknown as MiniEl);
        if (idx !== -1) this.children.splice(idx, 1);
        return child;
      }
      setAttribute(name: string, value: string) {
        this.attrs.set(name, value);
      }
      getAttribute(name: string) {
        return this.attrs.get(name) ?? null;
      }
      addEventListener(type: string, fn: (ev: any) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      removeEventListener(type: string, fn: (ev: any) => void) {
        const list = this.listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx !== -1) list.splice(idx, 1);
      }
      emit(type: string, ev: any) {
        for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev);
      }
      find(pred: (el: MiniEl) => boolean): MiniEl | null {
        if (pred(this)) return this;
        for (const c of this.children) {
          const hit = c.find(pred);
          if (hit) return hit;
        }
        return null;
      }
    }

    const doc: DomDocument = { createElement: (tag) => new MiniEl(tag) };
    const container = new MiniEl('div');
    const vault = new BrowserMemoryVault();
    let persisted = {
      ...DEFAULT_OBSIDIAN_SETTINGS,
      mouse: {
        ...DEFAULT_OBSIDIAN_SETTINGS.mouse,
        enableHoverActions: false,
        titleClickAction: 'open-sub-agenda' as const,
      },
      mobile: {
        ...DEFAULT_OBSIDIAN_SETTINGS.mobile,
        swipeRightAction: 'done' as const,
        swipeLeftAction: 'none' as const,
      },
      keybindings: mergeKeybindings({ 'task.openSubAgenda': ['Ctrl+k'] }),
    };

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => persisted,
      saveSettings: async (next) => {
        persisted = next;
      },
      nowFn: () => at(17, 23),
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    await controller.load();
    const t1 = (await controller.quickCapture('Alpha Project')) as TaskNode;
    const t2 = (await controller.quickCapture('Deferred Project')) as TaskNode;
    await controller.viewModel.finishDump();
    const renderer = controller.mountView(container, doc);

    // 1. enableHoverActions=false applies .sns-no-hover-actions, and live toggle removes it
    const rootEl = container.find((e) => e.classList.contains('sns-root'))!;
    expect(rootEl.classList.contains('sns-no-hover-actions')).toBe(true);
    await controller.updateSettings({
      mouse: { ...controller.settings.mouse, enableHoverActions: true },
    });
    expect(rootEl.classList.contains('sns-no-hover-actions')).toBe(false);

    // 2. Mobile Triage swipe drag uses configured action classes (swipe-done for right, none for left)
    const triageCard = container.find((e) => e.getAttribute('data-role') === 'triage-card')!;
    const noopEv = { preventDefault() {}, stopPropagation() {} };
    triageCard.emit('pointerdown', { ...noopEv, pointerId: 1, clientX: 200, clientY: 100, button: 0 });
    triageCard.emit('pointermove', { ...noopEv, pointerId: 1, clientX: 300, clientY: 100 });
    expect(triageCard.classList.contains('swipe-done')).toBe(true);
    expect(triageCard.classList.contains('swipe-now')).toBe(false);
    triageCard.emit('pointermove', { ...noopEv, pointerId: 1, clientX: 80, clientY: 100 });
    expect(triageCard.classList.contains('swipe-later')).toBe(false);
    expect(triageCard.classList.contains('swipe-done')).toBe(false);
    triageCard.emit('pointercancel', { ...noopEv, pointerId: 1, clientX: 80, clientY: 100 });

    // Move t1 -> Now, t2 -> Later
    await controller.viewModel.triageDecision('now');
    await controller.viewModel.triageDecision('later');

    // 3. Custom Ctrl+k shortcut triggers task.openSubAgenda in Agenda while unbound Ctrl+p is ignored!
    let prevented = false;
    container.emit('keydown', {
      key: 'p',
      ctrlKey: true,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    });
    expect(prevented).toBe(false);

    prevented = false;
    container.emit('keydown', {
      key: 'k',
      ctrlKey: true,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    });
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(prevented).toBe(true);
    expect(controller.viewModel.getSnapshot().activeSubAgendaParentId).toBe(t1.id);
    controller.viewModel.closeSubAgenda();

    // 4. Later drawer title click honors mouse.titleClickAction='open-sub-agenda'
    container.emit('keydown', {
      key: 'L',
      shiftKey: true,
      preventDefault() {},
      stopPropagation() {},
    });
    const laterTitleBtn = container.find(
      (e) => e.getAttribute('data-action') === 'open-task' && e.getAttribute('data-task-id') === t2.id,
    )!;
    laterTitleBtn.emit('click', { ...noopEv });
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(controller.viewModel.getSnapshot().activeSubAgendaParentId).toBe(t2.id);

    // 5. Updating keybindings live refreshes Obsidian header tabs, contextual footer keyhints, and Dump input phase cycling
    await controller.updateSettings({
      keybindings: mergeKeybindings({
        'phase.dump': ['7'],
        'phase.next': ['Ctrl+ArrowRight'],
        'task.done': ['c'],
      }),
    });
    const dumpTabKey = container.find(
      (e) => e.getAttribute('data-action') === 'phase-dump',
    )?.find((e) => e.classList.contains('sns-tab-key'));
    expect(dumpTabKey?.textContent).toBe('7');

    // Switch to Dump and confirm custom Ctrl+ArrowRight cycles phase while unbound Tab does not
    await controller.viewModel.setPhase('dump');
    const dumpInput = container.find((e) => e.getAttribute('data-role') === 'dump-input')!;
    let tabPrevented = false;
    dumpInput.emit('keydown', {
      key: 'Tab',
      preventDefault() {
        tabPrevented = true;
      },
      stopPropagation() {},
    });
    expect(tabPrevented).toBe(false);
    expect(controller.viewModel.getSnapshot().phase).toBe('dump');

    let customNextPrevented = false;
    dumpInput.emit('keydown', {
      key: 'ArrowRight',
      ctrlKey: true,
      preventDefault() {
        customNextPrevented = true;
      },
      stopPropagation() {},
    });
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(customNextPrevented).toBe(true);
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');

    controller.unmountView(renderer);
    controller.unload();
  });

  it('wires IANA timeZone end-to-end across Core, PersistentEngine, TUI, and Obsidian live settings updates', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-tz-wire-'));
    tempDirs.push(dir);

    // Fixed UTC instant: 2026-11-22T14:30:00Z
    // In America/New_York (UTC-5): 09:30; in Pacific/Auckland (UTC+13): 2026-11-23 03:30
    const utcNow = (): Date => new Date('2026-11-22T14:30:00Z');

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      timeZone: 'America/New_York',
    });

    const t1 = await engine.captureThought('NY Morning', utcNow());
    expect(t1.id).toContain('2026-11-22-0930-');
    const t2 = await engine.captureThought('NY Stone', utcNow());
    await engine.finishDump();
    await engine.acceptAllTriage();

    // Anchor t2 at 10:15 NY time (15:15 UTC) — leaves a 15m Ghost between 09:30..10:00 and 10:15
    await engine.setAnchored(t2.id, true, '2026-11-22T10:15:00');
    const tui = new TuiController(engine, dir, utcNow, {
      settings: { timeZone: 'America/New_York' },
    });
    const slots = tui.getTimeline();
    expect(slots.map((s) => s.kind)).toEqual(['task', 'ghost', 'task']);

    const screenNy = stripAnsi(
      renderTui(
        engine.state,
        tui.ui,
        slots,
        utcNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        tui.settings.keybindings,
        tui.timeOptions,
      ),
    );
    expect(screenNy).toContain('09:30');
    expect(screenNy).toContain('09:30 [TASK]  NY Morning (30m)');
    expect(screenNy).toContain('10:00 [GHOST] Ghost gap (15m)');
    expect(screenNy).toContain('10:15 [STONE] NY Stone (30m)');

    // Obsidian PluginController + ViewModel with Pacific/Auckland (crosses midnight to 2026-11-23 03:30!)
    const vault = new BrowserMemoryVault();
    let persisted = { ...DEFAULT_OBSIDIAN_SETTINGS, timeZone: 'Pacific/Auckland' };
    const pluginCtrl = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => persisted,
      saveSettings: async (next) => {
        persisted = next;
      },
      nowFn: utcNow,
    });
    await pluginCtrl.load();
    const vm = pluginCtrl.viewModel;
    const obsTask = (await pluginCtrl.quickCapture('Auckland Dawn')) as TaskNode;
    expect(obsTask.id).toContain('2026-11-23-0330-');
    await vm.finishDump();
    await vm.acceptAllTriage();

    let snap = vm.getSnapshot();
    expect(snap.nowFormatted).toBe('03:30');
    expect(snap.timeline[0]?.startFormatted).toBe('03:30');
    expect(snap.timeline[0]?.endFormatted).toBe('04:00');

    // Anchoring with HH:MM in Auckland resolves onto 2026-11-23
    await vm.anchorStone(obsTask.id, '05:00');
    expect(pluginCtrl.engine.state.tasks[obsTask.id]?.due).toBe('2026-11-23T05:00:00');

    const exported = await pluginCtrl.exportAgendaToFile();
    expect(exported.path).toBe('StreamAndStones/agenda-2026-11-23.md');

    // Live timezone update in settings immediately invalidates ViewModel cache and re-renders in Tokyo (23:30 on Nov 22)
    await pluginCtrl.updateSettings({ timeZone: 'Asia/Tokyo' });
    snap = vm.getSnapshot();
    expect(snap.nowFormatted).toBe('23:30');
    expect(snap.timeline[0]?.startFormatted).toBe('23:30');

    pluginCtrl.unload();
  });
});
