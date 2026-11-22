import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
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
} from '../../src/obsidian/index.js';
import { loadTuiSettings, saveTuiSettings, TuiController } from '../../src/tui/index.js';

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
});
