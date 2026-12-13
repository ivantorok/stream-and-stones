import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildVaultPathIndex,
  CoreStateMachine,
  DEFAULT_CORE_SETTINGS,
  DEFAULT_KEYBINDINGS,
  serializeWorkspaceMetaMarkdown,
  type EngineState,
  type TaskNode,
  type TimelineSlot,
} from '../../src/core/index.js';
import type { PersistentEngine } from '../../src/adapters/index.js';
import { runTuiApp, TUI_ESCAPE_CODE_TIMEOUT_MS } from '../../src/tui/app.js';
import {
  canonicalizeTuiKeyEvent,
  normalizeTuiKeyEvent,
  TuiController,
  type KeyEvent,
} from '../../src/tui/controller.js';
import * as tuiBarrel from '../../src/tui/index.js';
import {
  expandHomePath,
  formatCrossPlatformDirLabel,
  getDefaultUserSettingsPaths,
  getProcessShutdownSignals,
  isCrossPlatformAbsolutePath,
  isWindowsDrivePath,
  normalizeWatchFilename,
  parseEditorCommand,
  quoteWindowsCmdArg,
  resolveExternalEditorInvocation,
  shouldIgnoreWatchFilename,
} from '../../src/tui/platform.js';
import {
  clampUiSelection,
  createInitialUiState,
  getActiveLaterTaskIds,
  getTimelineSlotKey,
  resetTimelineSelection,
  resolveAppendPickerView,
  resolveGroupTasksPickerView,
  resolveLoadFilePickerView,
  selectTimelineSlot,
  type InputMode,
  type TuiUiState,
} from '../../src/tui/model.js';
import { renderTui, stripAnsi } from '../../src/tui/render.js';
import {
  getDefaultUserSettingsPath,
  loadTuiSettings,
  saveTuiSettings,
  TUI_SETTINGS_FILENAME,
} from '../../src/tui/settings.js';
import {
  floorToMinute,
  formatHHMM,
  formatLocalIsoDate,
  parseDueInput,
} from '../../src/tui/time.js';

function makeTask(id: string, status: 'todo' | 'done' = 'todo'): TaskNode {
  return {
    id,
    title: `Task ${id}`,
    status,
    anchored: false,
    duration: 30,
    links: [],
  };
}

function makeEngineState(overrides?: Partial<EngineState>): EngineState {
  return {
    tasks: {},
    nowOrder: [],
    laterOrder: [],
    triageQueue: [],
    phase: 'agenda',
    workspaceMetaExists: true,
    warnings: [],
    ...overrides,
  };
}

describe('TUI Units & Barrel Parity', () => {
  describe('Barrel Export Parity (src/tui/index.ts)', () => {
    it('re-exports all model, settings, controller, render, and time primitives with reference identity', () => {
      // Model
      expect(tuiBarrel.createInitialUiState).toBe(createInitialUiState);
      expect(tuiBarrel.clampUiSelection).toBe(clampUiSelection);
      expect(tuiBarrel.getActiveLaterTaskIds).toBe(getActiveLaterTaskIds);
      expect(tuiBarrel.resolveAppendPickerView).toBe(resolveAppendPickerView);
      expect(tuiBarrel.resolveGroupTasksPickerView).toBe(resolveGroupTasksPickerView);
      expect(tuiBarrel.resolveLoadFilePickerView).toBe(resolveLoadFilePickerView);

      // Settings
      expect(tuiBarrel.TUI_SETTINGS_FILENAME).toBe(TUI_SETTINGS_FILENAME);
      expect(tuiBarrel.getDefaultUserSettingsPath).toBe(getDefaultUserSettingsPath);
      expect(tuiBarrel.loadTuiSettings).toBe(loadTuiSettings);
      expect(tuiBarrel.saveTuiSettings).toBe(saveTuiSettings);

      // Controller & App
      expect(tuiBarrel.canonicalizeTuiKeyEvent).toBe(canonicalizeTuiKeyEvent);
      expect(tuiBarrel.normalizeTuiKeyEvent).toBe(normalizeTuiKeyEvent);
      expect(tuiBarrel.TuiController).toBe(TuiController);
      expect(tuiBarrel.runTuiApp).toBe(runTuiApp);
      expect(tuiBarrel.TUI_ESCAPE_CODE_TIMEOUT_MS).toBe(TUI_ESCAPE_CODE_TIMEOUT_MS);
      expect(TUI_ESCAPE_CODE_TIMEOUT_MS).toBe(50);

      // Cross-platform helpers
      expect(tuiBarrel.expandHomePath).toBe(expandHomePath);
      expect(tuiBarrel.formatCrossPlatformDirLabel).toBe(formatCrossPlatformDirLabel);
      expect(tuiBarrel.getDefaultUserSettingsPaths).toBe(getDefaultUserSettingsPaths);
      expect(tuiBarrel.getProcessShutdownSignals).toBe(getProcessShutdownSignals);
      expect(tuiBarrel.isCrossPlatformAbsolutePath).toBe(isCrossPlatformAbsolutePath);
      expect(tuiBarrel.isWindowsDrivePath).toBe(isWindowsDrivePath);
      expect(tuiBarrel.normalizeWatchFilename).toBe(normalizeWatchFilename);
      expect(tuiBarrel.parseEditorCommand).toBe(parseEditorCommand);
      expect(tuiBarrel.quoteWindowsCmdArg).toBe(quoteWindowsCmdArg);
      expect(tuiBarrel.resolveExternalEditorInvocation).toBe(resolveExternalEditorInvocation);
      expect(tuiBarrel.shouldIgnoreWatchFilename).toBe(shouldIgnoreWatchFilename);

      // Render
      expect(tuiBarrel.renderTui).toBe(renderTui);
      expect(tuiBarrel.stripAnsi).toBe(stripAnsi);

      // Time
      expect(tuiBarrel.floorToMinute).toBe(floorToMinute);
      expect(tuiBarrel.formatHHMM).toBe(formatHHMM);
      expect(tuiBarrel.formatLocalIsoDate).toBe(formatLocalIsoDate);
      expect(tuiBarrel.parseDueInput).toBe(parseDueInput);
    });
  });

  describe('src/tui/model.ts', () => {
    it('creates initial UI state with clean defaults and isolated arrays', () => {
      const state1 = createInitialUiState('/tmp/workspace-1');
      const state2 = createInitialUiState('/tmp/workspace-2');

      expect(state1.workspaceDir).toBe('/tmp/workspace-1');
      expect(state1.dumpBuffer).toBe('');
      expect(state1.dumpCursor).toBe(0);
      expect(state1.dumpEditing).toBe(true);
      expect(state1.capturedThisSession).toEqual([]);
      expect(state1.selectedIndex).toBe(0);
      expect(state1.laterSelectedIndex).toBe(0);
      expect(state1.showLater).toBe(false);
      expect(state1.showHelp).toBe(false);
      expect(state1.helpScrollOffset).toBe(0);
      expect(state1.showInspector).toBe(false);
      expect(state1.inputMode).toEqual({ kind: 'none' });
      expect(state1.searchQuery).toBe('');
      expect(state1.statusMessage).toBeNull();
      expect(state1.statusTone).toBe('info');
      expect(state1.subAgendaStack).toEqual([]);

      // Verify array isolation
      state1.capturedThisSession.push('t1');
      state1.subAgendaStack.push('parent-1');
      expect(state2.capturedThisSession).toEqual([]);
      expect(state2.subAgendaStack).toEqual([]);
    });

    it('getActiveLaterTaskIds filters out done tasks and missing IDs while preserving order', () => {
      const state = makeEngineState({
        tasks: {
          t1: makeTask('t1', 'todo'),
          t2: makeTask('t2', 'done'),
          t3: makeTask('t3', 'todo'),
          // t4 is missing from tasks map
          t5: makeTask('t5', 'todo'),
        },
        laterOrder: ['t1', 't2', 't4', 't3', 't5'],
      });

      const activeLater = getActiveLaterTaskIds(state);
      expect(activeLater).toEqual(['t1', 't3', 't5']);
    });

    it('clampUiSelection clamps selectedIndex to slot bounds or 0 when empty', () => {
      const ui = createInitialUiState('/tmp/ws');
      const state = makeEngineState();

      // Empty slots -> resets to 0
      ui.selectedIndex = 5;
      clampUiSelection(ui, state, []);
      expect(ui.selectedIndex).toBe(0);

      // Negative index clamped to 0
      ui.selectedIndex = -3;
      clampUiSelection(ui, state, []);
      expect(ui.selectedIndex).toBe(0);

      // Non-empty slots
      const dummySlot: TimelineSlot = {
        kind: 'task',
        task: makeTask('t1'),
        start: new Date(2026, 10, 29, 9, 0),
        end: new Date(2026, 10, 29, 9, 30),
        durationMinutes: 30,
        isGhost: false,
        isPast: false,
        isCurrent: true,
      };
      const slots: TimelineSlot[] = [dummySlot, dummySlot, dummySlot]; // 3 slots (0, 1, 2)

      ui.selectedIndex = -10;
      clampUiSelection(ui, state, slots);
      expect(ui.selectedIndex).toBe(0);

      ui.selectedIndex = 1;
      clampUiSelection(ui, state, slots);
      expect(ui.selectedIndex).toBe(1);

      ui.selectedIndex = 10;
      clampUiSelection(ui, state, slots);
      expect(ui.selectedIndex).toBe(2);
    });

    it('clampUiSelection preserves selectedSlotKey across slot reorders while still honoring direct index writes (162)', () => {
      const ui = createInitialUiState('/tmp/ws');
      const state = makeEngineState();
      const slotA: TimelineSlot = {
        kind: 'task',
        task: makeTask('alpha'),
        start: new Date(2026, 10, 29, 9, 0),
        end: new Date(2026, 10, 29, 9, 30),
        durationMinutes: 30,
        anchored: false,
        linkedTodoCount: 0,
      };
      const slotB: TimelineSlot = {
        kind: 'task',
        task: makeTask('beta'),
        start: new Date(2026, 10, 29, 9, 30),
        end: new Date(2026, 10, 29, 10, 0),
        durationMinutes: 30,
        anchored: false,
        linkedTodoCount: 0,
      };
      const ghost: TimelineSlot = {
        kind: 'ghost',
        start: new Date(2026, 10, 29, 10, 0),
        end: new Date(2026, 10, 29, 10, 15),
        durationMinutes: 15,
        beforeStoneTaskId: 'beta',
        beforeLiquidTaskId: 'alpha',
      };

      expect(getTimelineSlotKey(slotA)).toBe('task:alpha');
      expect(getTimelineSlotKey(ghost)).toBe('ghost:beta:alpha');

      // Controller selects beta at index 1 -> slot reorders beta to index 0 -> selection follows beta
      selectTimelineSlot(ui, [slotA, slotB], 1);
      expect(ui.selectedIndex).toBe(1);
      expect(ui.selectedSlotKey).toBe('task:beta');

      clampUiSelection(ui, state, [slotB, slotA]);
      expect(ui.selectedIndex).toBe(0);
      expect(ui.selectedSlotKey).toBe('task:beta');

      // Direct assignment to ui.selectedIndex wins over stale selectedSlotKey
      ui.selectedIndex = 1;
      clampUiSelection(ui, state, [slotB, slotA]);
      expect(ui.selectedIndex).toBe(1);
      expect(ui.selectedSlotKey).toBe('task:alpha');

      // Selecting Ghost follows Ghost when shifted, then falls back cleanly when Ghost shrinks away
      selectTimelineSlot(ui, [slotA, ghost, slotB], 1);
      expect(ui.selectedSlotKey).toBe('ghost:beta:alpha');
      clampUiSelection(ui, state, [ghost, slotB, slotA]);
      expect(ui.selectedIndex).toBe(0);
      clampUiSelection(ui, state, [slotB, slotA]);
      expect(ui.selectedIndex).toBe(0);
      expect(ui.selectedSlotKey).toBe('task:beta');

      // Reset clears slot key cleanly
      resetTimelineSelection(ui);
      expect(ui.selectedIndex).toBe(0);
      expect(ui.selectedSlotKey).toBeNull();
    });

    it('resolveLoadFilePickerView switches cleanly between fuzzy, tree, path-prefix, and external-verbatim modes', () => {
      const fuzzy = resolveLoadFilePickerView({
        kind: 'load-file',
        targetPhase: 'agenda',
        buffer: 'spr',
        cursor: 3,
        candidates: ['agenda-2026-12-04.md', 'notes/sprint.md'],
        selectedMatchIndex: 99,
      });
      expect(fuzzy.activeKind).toBe('fuzzy');
      if (fuzzy.activeKind === 'fuzzy') {
        expect(fuzzy.fuzzyMatches.map((m) => m.name)).toEqual(['notes/sprint.md']);
        expect(fuzzy.selectedIndex).toBe(0);
      }

      const tree = resolveLoadFilePickerView({
        kind: 'load-file',
        targetPhase: 'triage',
        buffer: '',
        cursor: 0,
        viewMode: 'tree',
        hasParentDir: true,
        treeChildrenByDir: {
          '': [
            { name: 'exports', path: 'exports', kind: 'dir' },
            { name: 'plan.md', path: 'plan.md', kind: 'file', mtimeMs: 10 },
          ],
        },
        expandedDirs: [],
      });
      expect(tree.activeKind).toBe('tree');
      if (tree.activeKind === 'tree') {
        expect(tree.treeRows.map((r) => r.label)).toEqual(['../', 'exports/', 'plan.md']);
      }

      const pathView = resolveLoadFilePickerView({
        kind: 'load-file',
        targetPhase: 'agenda',
        buffer: '../proj',
        cursor: 7,
        pathPrefixDir: '../',
        pathPrefixEntries: [
          { name: 'projects', path: 'projects', kind: 'dir' },
          { name: 'notes.md', path: 'notes.md', kind: 'file', mtimeMs: 1 },
        ],
      });
      expect(pathView.activeKind).toBe('path');
      if (pathView.activeKind === 'path') {
        expect(pathView.pathMatches.map((m) => m.entry.name)).toEqual(['projects']);
      }

      const nanFallback = resolveLoadFilePickerView({
        kind: 'load-file',
        targetPhase: 'agenda',
        buffer: '/tmp/other/plan.md',
        cursor: 18,
        candidates: ['plan.md'],
      });
      expect(nanFallback.activeKind).toBe('fuzzy');
      expect(nanFallback.totalCount).toBe(0);
    });

    it('resolveAppendPickerView merges workspace tasks and external notes while deduplicating tracked external paths', () => {
      const trackedExt: TaskNode = {
        id: 'ext-11111111-tracked',
        title: 'Roadmap Tracked',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: [],
        externalPath: 'Projects/Roadmap Tracked.md',
        readOnly: true,
      };
      const localTask: TaskNode = {
        id: 't1',
        title: 'Roadmap Local Task',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: [],
      };
      const state = makeEngineState({
        tasks: { [trackedExt.id]: trackedExt, [localTask.id]: localTask },
        nowOrder: [localTask.id],
      });
      const externalIndex = buildVaultPathIndex([
        'Projects/Roadmap Tracked.md',
        'Projects/Roadmap External.md',
        'Areas/Other.md',
      ]);

      const view = resolveAppendPickerView(state, {
        kind: 'append',
        buffer: 'Roadmap',
        cursor: 7,
        placement: { target: 'now-after' },
        promptLabel: 'Add below cursor',
        selectedMatchIndex: 99,
        externalIndex,
      });

      expect(view.candidates.map((c) => (c.kind === 'task' ? c.match.task.id : c.match.path))).toEqual([
        't1',
        'ext-11111111-tracked',
        'Projects/Roadmap External.md',
      ]);
      // Tracked external path must not appear a second time as an untracked external match
      expect(
        view.candidates.filter((c) => c.kind === 'external' && c.match.path === 'Projects/Roadmap Tracked.md'),
      ).toHaveLength(0);
      expect(view.totalChoices).toBe(4);
      expect(view.selectedIndex).toBe(3);

      // Empty query returns zero candidates
      expect(
        resolveAppendPickerView(state, {
          kind: 'append',
          buffer: '   ',
          cursor: 0,
          placement: { target: 'now-after' },
          promptLabel: 'Add',
          externalIndex,
        }),
      ).toEqual({ candidates: [], totalChoices: 0, selectedIndex: 0 });
    });

    it('saveTuiSettings preserves quickAddScope, quickAddFolders, and quickAddExcludeFolders on round-trip', async () => {
      const tmp = await mkdtemp(join(tmpdir(), 'sns-tui-settings-159-'));
      try {
        const cfgPath = join(tmp, 'settings.json');
        await saveTuiSettings(cfgPath, {
          ...DEFAULT_CORE_SETTINGS,
          quickAddScope: 'folders',
          quickAddFolders: ['Projects', 'Areas/Work'],
          quickAddExcludeFolders: ['Projects/Archive'],
        });
        const raw = JSON.parse(await readFile(cfgPath, 'utf8')) as Record<string, unknown>;
        expect(raw.quickAddScope).toBe('folders');
        expect(raw.quickAddFolders).toEqual(['Projects', 'Areas/Work']);
        expect(raw.quickAddExcludeFolders).toEqual(['Projects/Archive']);

        const loaded = await loadTuiSettings({ configPath: cfgPath });
        expect(loaded.settings.quickAddScope).toBe('folders');
        expect(loaded.settings.quickAddFolders).toEqual(['Projects', 'Areas/Work']);
        expect(loaded.settings.quickAddExcludeFolders).toEqual(['Projects/Archive']);
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    });

    it('clampUiSelection clamps laterSelectedIndex to active later task bounds', () => {
      const ui = createInitialUiState('/tmp/ws');
      const state = makeEngineState({
        tasks: {
          l1: makeTask('l1', 'todo'),
          l2: makeTask('l2', 'todo'),
          l3: makeTask('l3', 'done'), // done task should be ignored
        },
        laterOrder: ['l1', 'l2', 'l3'],
      });

      // Active later count = 2 ('l1', 'l2') -> valid indices are 0 and 1
      ui.laterSelectedIndex = -5;
      clampUiSelection(ui, state, []);
      expect(ui.laterSelectedIndex).toBe(0);

      ui.laterSelectedIndex = 1;
      clampUiSelection(ui, state, []);
      expect(ui.laterSelectedIndex).toBe(1);

      ui.laterSelectedIndex = 99;
      clampUiSelection(ui, state, []);
      expect(ui.laterSelectedIndex).toBe(1);

      // When all later tasks are done -> resets to 0
      const noActiveLaterState = makeEngineState({
        tasks: { l3: makeTask('l3', 'done') },
        laterOrder: ['l3'],
      });
      ui.laterSelectedIndex = 5;
      clampUiSelection(ui, noActiveLaterState, []);
      expect(ui.laterSelectedIndex).toBe(0);
    });
  });

  describe('src/tui/controller.ts key normalization', () => {
    it('normalizes Shift+Tab escape sequence \\x1b[Z', () => {
      const normalized = normalizeTuiKeyEvent({ sequence: '\x1b[Z' });
      expect(normalized).toEqual({ key: 'Tab', shift: true });
    });

    it('normalizes recognized named keys and preserves modifier flags', () => {
      expect(normalizeTuiKeyEvent({ name: 'up' })).toEqual({
        key: 'ArrowUp',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'DOWN', ctrl: true })).toEqual({
        key: 'ArrowDown',
        ctrl: true,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'left', meta: true })).toEqual({
        key: 'ArrowLeft',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'right', shift: true })).toEqual({
        key: 'ArrowRight',
        ctrl: false,
        alt: false,
        meta: false,
        shift: true,
      });

      expect(normalizeTuiKeyEvent({ name: 'pageup' })).toEqual({
        key: 'PageUp',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'pagedown' })).toEqual({
        key: 'PageDown',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'home' })).toEqual({
        key: 'Home',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'end' })).toEqual({
        key: 'End',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'return' })).toEqual({
        key: 'Enter',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'escape' })).toEqual({
        key: 'Escape',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'space' })).toEqual({
        key: 'Space',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'f1' })).toEqual({
        key: 'F1',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'f12' })).toEqual({
        key: 'F12',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'backspace' })).toEqual({
        key: 'Backspace',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ name: 'delete' })).toEqual({
        key: 'Delete',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });
    });

    it('normalizes ctrl/meta chord inputs and strips escape prefix from meta sequence', () => {
      // Ctrl+a
      expect(normalizeTuiKeyEvent({ name: 'a', ctrl: true })).toEqual({
        key: 'a',
        ctrl: true,
        alt: false,
        meta: false,
        shift: false,
      });

      // Alt+1 without key.name, using sequence '\x1b1'
      expect(normalizeTuiKeyEvent({ sequence: '\x1b1', meta: true })).toEqual({
        key: '1',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });

      // Space with ctrl
      expect(normalizeTuiKeyEvent({ sequence: ' ', ctrl: true })).toEqual({
        key: 'Space',
        ctrl: true,
        alt: false,
        meta: false,
        shift: false,
      });
    });

    it('normalizes plain printable characters and spaces', () => {
      expect(normalizeTuiKeyEvent({ sequence: 'x' })).toEqual({
        key: 'x',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ sequence: ' ' })).toEqual({
        key: 'Space',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });

      expect(normalizeTuiKeyEvent({ sequence: '?', shift: true })).toEqual({
        key: '?',
        ctrl: false,
        alt: false,
        meta: false,
        shift: true,
      });

      expect(normalizeTuiKeyEvent({})).toEqual({
        key: '',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });
    });

    it('guards prototype-key names/sequences and CSI u release events with raw key names', () => {
      for (const protoKey of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
        expect(typeof normalizeTuiKeyEvent({ name: protoKey }).key).toBe('string');
        expect(typeof normalizeTuiKeyEvent({ sequence: protoKey }).key).toBe('string');
      }

      const releaseWithRawName = canonicalizeTuiKeyEvent({
        name: 'return',
        sequence: '\x1b[13;1:3u',
      });
      expect(releaseWithRawName.name).toBeUndefined();
      expect(releaseWithRawName.sequence).toBeUndefined();
      expect(normalizeTuiKeyEvent({ name: 'a', sequence: '\x1b[97;1:3u' }).key).toBe('');
    });
  });

  describe('src/tui/settings.ts', () => {
    let tempDir: string;
    const originalXdg = process.env.XDG_CONFIG_HOME;

    beforeEach(async () => {
      tempDir = await mkdtemp(join(tmpdir(), 'stream-and-stones-settings-test-'));
    });

    afterEach(async () => {
      if (originalXdg === undefined) {
        delete process.env.XDG_CONFIG_HOME;
      } else {
        process.env.XDG_CONFIG_HOME = originalXdg;
      }
      await rm(tempDir, { recursive: true, force: true });
    });

    it('getDefaultUserSettingsPath respects XDG_CONFIG_HOME or falls back to ~/.config', () => {
      process.env.XDG_CONFIG_HOME = '/custom/config';
      expect(getDefaultUserSettingsPath()).toBe('/custom/config/stream-and-stones/settings.json');

      delete process.env.XDG_CONFIG_HOME;
      expect(getDefaultUserSettingsPath()).toBe(
        join(homedir(), '.config', 'stream-and-stones', 'settings.json'),
      );

      process.env.XDG_CONFIG_HOME = '   ';
      expect(getDefaultUserSettingsPath()).toBe(
        join(homedir(), '.config', 'stream-and-stones', 'settings.json'),
      );
    });

    it('loadTuiSettings loads explicit --config file and throws if missing or invalid JSON', async () => {
      const explicitPath = join(tempDir, 'custom-settings.json');
      await writeFile(
        explicitPath,
        JSON.stringify({ defaultDurationMinutes: 45, timeZone: 'America/New_York' }),
        'utf8',
      );

      const result = await loadTuiSettings({ configPath: explicitPath });
      expect(result.sourcePath).toBe(explicitPath);
      expect(result.settings.defaultDurationMinutes).toBe(45);
      expect(result.settings.timeZone).toBe('America/New_York');

      const missingPath = join(tempDir, 'non-existent.json');
      await expect(loadTuiSettings({ configPath: missingPath })).rejects.toThrow(
        /Settings file not found/,
      );

      const invalidJsonPath = join(tempDir, 'corrupt.json');
      await writeFile(invalidJsonPath, 'NOT_VALID_JSON{', 'utf8');
      await expect(loadTuiSettings({ configPath: invalidJsonPath })).rejects.toThrow(
        SyntaxError,
      );
    });

    it('loadTuiSettings falls back to workspace-local settings when present', async () => {
      const localPath = join(tempDir, TUI_SETTINGS_FILENAME);
      await writeFile(localPath, JSON.stringify({ tickIntervalMs: 10000 }), 'utf8');

      const result = await loadTuiSettings({ workspaceDir: tempDir });
      expect(result.sourcePath).toBe(localPath);
      expect(result.settings.tickIntervalMs).toBe(10000);
    });

    it('loadTuiSettings falls back to user-level settings when workspace settings are absent', async () => {
      const userConfigDir = join(tempDir, 'user-config');
      process.env.XDG_CONFIG_HOME = userConfigDir;
      const userSettingsPath = join(userConfigDir, 'stream-and-stones', 'settings.json');
      await saveTuiSettings(userSettingsPath, {
        ...DEFAULT_CORE_SETTINGS,
        defaultDurationMinutes: 15,
      });

      const emptyWorkspaceDir = join(tempDir, 'empty-ws');
      const result = await loadTuiSettings({ workspaceDir: emptyWorkspaceDir });
      expect(result.sourcePath).toBe(userSettingsPath);
      expect(result.settings.defaultDurationMinutes).toBe(15);
    });

    it('loadTuiSettings returns default settings with null sourcePath when no config exists', async () => {
      const emptyDir = join(tempDir, 'empty');
      process.env.XDG_CONFIG_HOME = join(tempDir, 'empty-xdg');

      const result = await loadTuiSettings({ workspaceDir: emptyDir });
      expect(result.sourcePath).toBeNull();
      expect(result.settings).toEqual(DEFAULT_CORE_SETTINGS);
    });

    it('treats existing JSON null config files as present defaults instead of missing files', async () => {
      const userConfigDir = join(tempDir, 'user-config-null');
      process.env.XDG_CONFIG_HOME = userConfigDir;
      await saveTuiSettings(join(userConfigDir, 'stream-and-stones', 'settings.json'), {
        ...DEFAULT_CORE_SETTINGS,
        defaultDurationMinutes: 60,
      });

      const explicitNull = join(tempDir, 'explicit-null.json');
      await writeFile(explicitNull, 'null\n', 'utf8');
      const explicitRes = await loadTuiSettings({ configPath: explicitNull });
      expect(explicitRes.sourcePath).toBe(explicitNull);
      expect(explicitRes.settings).toEqual(DEFAULT_CORE_SETTINGS);

      const wsDir = join(tempDir, 'ws-null-local');
      const localPath = join(wsDir, TUI_SETTINGS_FILENAME);
      await saveTuiSettings(localPath, DEFAULT_CORE_SETTINGS);
      await writeFile(localPath, 'null', 'utf8');
      const localRes = await loadTuiSettings({ workspaceDir: wsDir });
      expect(localRes.sourcePath).toBe(localPath);
      expect(localRes.settings.defaultDurationMinutes).toBe(30);
    });

    it('saveTuiSettings writes compact keybinding overrides by default and full map when requested', async () => {
      const compactPath = join(tempDir, 'compact.json');
      const customSettings = {
        ...DEFAULT_CORE_SETTINGS,
        keybindings: {
          ...DEFAULT_KEYBINDINGS,
          'task.done': ['Space'],
        },
      };

      const resolved = await saveTuiSettings(compactPath, customSettings);
      expect(resolved).toBe(compactPath);

      const compactRaw = JSON.parse(await readFile(compactPath, 'utf8'));
      expect(compactRaw.keybindings).toEqual({
        'task.done': ['Space'],
      });
      expect(Object.keys(compactRaw.keybindings)).toHaveLength(1);

      // Now with includeAllKeybindings = true
      const fullPath = join(tempDir, 'full.json');
      await saveTuiSettings(fullPath, customSettings, { includeAllKeybindings: true });
      const fullRaw = JSON.parse(await readFile(fullPath, 'utf8'));
      expect(Object.keys(fullRaw.keybindings).length).toBeGreaterThan(30);
    });
  });

  describe('src/tui/render.ts & stripAnsi', () => {
    it('stripAnsi removes ANSI color and styling escape sequences', () => {
      expect(stripAnsi('\x1b[31mError\x1b[0m')).toBe('Error');
      expect(stripAnsi('\x1b[1m\x1b[32mBold Green\x1b[0m')).toBe('Bold Green');
      expect(stripAnsi('Plain text without escape')).toBe('Plain text without escape');
      expect(stripAnsi('')).toBe('');
    });

    it('renderTui produces rendered screen content for dump, triage, and agenda phases', () => {
      const ui = createInitialUiState('/tmp/ws');
      const now = new Date(2026, 10, 29, 9, 30);
      const viewport = { cols: 80, rows: 24 };

      // Dump phase
      const dumpState = makeEngineState({ phase: 'dump' });
      const dumpOutput = renderTui(dumpState, ui, [], now, false, false, viewport);
      expect(stripAnsi(dumpOutput)).toContain('Dump');
      expect(dumpOutput.length).toBeGreaterThan(0);

      // Triage phase
      const triageState = makeEngineState({
        phase: 'triage',
        tasks: { t1: makeTask('t1') },
        triageQueue: ['t1'],
      });
      const triageOutput = renderTui(triageState, ui, [], now, true, false, viewport);
      const strippedTriage = stripAnsi(triageOutput);
      expect(strippedTriage).toContain('Triage (1)');
      expect(strippedTriage).toContain('Task t1');

      // Agenda phase with a slot and status message
      const task1 = makeTask('t1');
      const slot: TimelineSlot = {
        kind: 'task',
        task: task1,
        start: new Date(2026, 10, 29, 9, 30),
        end: new Date(2026, 10, 29, 10, 0),
        durationMinutes: 30,
        isGhost: false,
        isPast: false,
        isCurrent: true,
      };
      const agendaState = makeEngineState({
        phase: 'agenda',
        tasks: { t1: task1 },
        nowOrder: ['t1'],
      });
      ui.statusMessage = 'Task completed successfully';
      ui.statusTone = 'info';

      const agendaOutput = renderTui(agendaState, ui, [slot], now, true, true, viewport);
      const strippedAgenda = stripAnsi(agendaOutput);
      expect(strippedAgenda).toContain('Agenda (1)');
      expect(strippedAgenda).toContain('Task t1');
      expect(strippedAgenda).toContain('Task completed successfully');
    });

    it('bounds spaceless first-word dump lines, strips injected control chars, and handles NaN/Infinity viewports', () => {
      const ui = createInitialUiState('/tmp/ws');
      ui.dumpBuffer = 'https://example.com/' + 'x'.repeat(80) + '\n\x1b[31minjected\x1b[0m';
      ui.dumpCursor = ui.dumpBuffer.length;
      ui.helpScrollOffset = Number.NaN;
      const now = new Date(2026, 11, 6, 10, 0);
      const dumpState = makeEngineState({ phase: 'dump' });

      const narrow = renderTui(dumpState, ui, [], now, false, false, { cols: 20, rows: 10 });
      const lines = narrow.split('\n');
      expect(lines).toHaveLength(10);
      for (const line of lines) {
        const plain = stripAnsi(line);
        expect(/[\x00-\x1f\x7f-\x9f]/.test(plain)).toBe(false);
        expect(plain.length).toBeLessThanOrEqual(20);
      }

      const nanViewport = renderTui(dumpState, ui, [], now, false, false, {
        cols: Number.NaN,
        rows: Number.POSITIVE_INFINITY,
      });
      expect(nanViewport.split('\n')).toHaveLength(30);
      expect(ui.helpScrollOffset).toBe(0);

      // Repeated ./ prefixes in watch filenames normalize cleanly
      expect(normalizeWatchFilename('././agenda-history.md')).toBe('agenda-history.md');
      expect(normalizeWatchFilename('././')).toBeNull();
    });

    it('normalizes corrupt child durations in TUI Inspector across Agenda, Triage, and Later, and shares TaskLinkIndex across large Later drawers (176)', () => {
      const now = new Date(2026, 11, 13, 10, 0);
      const corruptChild: TaskNode = {
        id: 'child-corrupt',
        title: 'Corrupt Child',
        status: 'todo',
        anchored: false,
        duration: -10,
        links: [],
      };
      const parentTask: TaskNode = {
        id: 'parent-task',
        title: 'Parent Task',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: ['Corrupt Child'],
      };

      // Triage & Later Inspector must agree on normalized 30m child duration (15m + 30m = 45m)
      const ui = createInitialUiState('/tmp/ws');
      ui.showInspector = true;
      const triageState = makeEngineState({
        phase: 'triage',
        tasks: { [parentTask.id]: parentTask, [corruptChild.id]: corruptChild },
        triageQueue: [parentTask.id],
      });
      const triageOut = stripAnsi(renderTui(triageState, ui, [], now, false, false, { cols: 120, rows: 24 }));
      expect(triageOut).toContain('Duration: own 15m + 30m children = 45m rollup');
      expect(triageOut).toContain('Corrupt Child (30m)');

      ui.showLater = true;
      const laterState = makeEngineState({
        phase: 'agenda',
        tasks: { [parentTask.id]: parentTask, [corruptChild.id]: corruptChild },
        laterOrder: [parentTask.id],
      });
      const laterOut = stripAnsi(renderTui(laterState, ui, [], now, false, false, { cols: 120, rows: 24 }));
      expect(laterOut).toContain('Duration: own 15m + 30m children = 45m rollup');
      expect(laterOut).toContain('Corrupt Child (30m)');

      // Large Later drawer with title + unresolved wikilinks over a 1,500-task vault must stay O(V+E)
      const bigTasks: Record<string, TaskNode> = {};
      const laterOrder: string[] = [];
      for (let i = 0; i < 1_500; i++) {
        const id = `bulk-${i}`;
        const isLater = i < 120;
        bigTasks[id] = {
          id,
          title: `Bulk Task ${i}`,
          status: 'todo',
          anchored: false,
          duration: 15,
          links: isLater
            ? [`Unresolved Prose ${i}`, `Bulk Task ${i + 200}`]
            : [],
        };
        if (isLater) {
          laterOrder.push(id);
        }
      }
      const bigState = makeEngineState({
        phase: 'agenda',
        tasks: bigTasks,
        laterOrder,
      });
      const bigUi = createInitialUiState('/tmp/ws');
      bigUi.showLater = true;
      bigUi.showInspector = true;
      // Warm up
      renderTui(bigState, bigUi, [], now, false, false, { cols: 100, rows: 140 });
      const t0 = performance.now();
      const bigOut = stripAnsi(
        renderTui(bigState, bigUi, [], now, false, false, { cols: 100, rows: 140 }),
      );
      const elapsed = performance.now() - t0;
      expect(bigOut).toContain('Bulk Task 0 (30m (15m + 1))');
      expect(elapsed).toBeLessThan(350);
    });

    it('renders group-tasks and load-file overlays in a single picker pass within budget on a 1,500-task linked vault (177)', () => {
      const now = new Date(2026, 10, 29, 14, 0, 0);
      const tasks: Record<string, TaskNode> = {};
      const nowOrder: string[] = [];
      for (let i = 0; i < 1_500; i++) {
        const id = `g-${i}`;
        tasks[id] = {
          id,
          title: `Groupable ${i}`,
          status: 'todo',
          anchored: false,
          duration: 15,
          links: i < 300 ? [`g-${i + 1}`] : [],
        };
        if (i < 50) {
          nowOrder.push(id);
        }
      }
      const state = makeEngineState({ phase: 'agenda', tasks, nowOrder });
      const ui = createInitialUiState('/tmp/ws');
      ui.inputMode = {
        kind: 'group-tasks',
        childTaskIds: ['g-0', 'g-5'],
        sourceParentId: null,
        buffer: 'Groupable 14',
        cursor: 12,
        selectedMatchIndex: 1,
      };
      // Warm up
      renderTui(state, ui, [], now, false, false, { cols: 100, rows: 24 });
      const t0 = performance.now();
      const groupOut = stripAnsi(renderTui(state, ui, [], now, false, false, { cols: 100, rows: 24 }));
      const groupElapsed = performance.now() - t0;
      expect(groupOut).toContain('Group 2 tasks → Sub-Agenda');
      expect(groupOut).toContain('+ Create new sub-agenda: "Groupable 14"');
      expect(groupOut).toContain('Groupable 1400');
      expect(groupOut).toContain('Groupable 140 '); // multi-task loop candidate allowed (185)
      expect(groupElapsed).toBeLessThan(350);

      ui.inputMode = {
        kind: 'load-file',
        targetPhase: 'agenda',
        buffer: 'agenda',
        cursor: 6,
        candidates: Array.from({ length: 400 }, (_, i) =>
          i === 0 ? 'agenda-2026-12-13.md' : `notes/file-${i}.md`,
        ),
        selectedMatchIndex: 0,
      };
      const loadOut = stripAnsi(renderTui(state, ui, [], now, false, false, { cols: 100, rows: 24 }));
      expect(loadOut).toContain('Load .md → Agenda [Fuzzy]');
      expect(loadOut).toContain('agenda-2026-12-13.md');
    });
  });

  describe('src/tui/time.ts re-exports', () => {
    it('floorToMinute rounds date down to minute boundary', () => {
      const d = new Date(2026, 10, 29, 14, 25, 45, 123);
      const floored = floorToMinute(d);
      expect(floored.getSeconds()).toBe(0);
      expect(floored.getMilliseconds()).toBe(0);
      expect(floored.getMinutes()).toBe(25);
      expect(floored.getHours()).toBe(14);
    });

    it('formatHHMM and formatLocalIsoDate format timestamps accurately', () => {
      const d = new Date(2026, 10, 29, 14, 5, 0);
      expect(formatHHMM(d)).toBe('14:05');
      expect(formatLocalIsoDate(d)).toBe('2026-11-29');
    });

    it('parseDueInput parses relative time strings and rejects invalid inputs', () => {
      const ref = new Date(2026, 10, 29, 10, 0, 0);
      expect(parseDueInput('11:30', ref)).toBe('2026-11-29T11:30:00');
      expect(parseDueInput('1700', ref)).toBe('2026-11-29T17:00:00');
      expect(parseDueInput('930', ref)).toBe('2026-11-29T09:30:00');
      expect(parseDueInput('17.00', ref)).toBe('2026-11-29T17:00:00');
      expect(() => parseDueInput('invalid', ref)).toThrow();
    });
  });

  describe('Prototype-key safety in TUI controller & renderer (182)', () => {
    it('never leaks Object.prototype properties on stale or literal prototype task IDs', async () => {
      const tempDir = await mkdtemp(join(tmpdir(), 'sns-tui-proto-'));
      try {
        const { FsTaskRepository, PersistentEngine } = await import('../../src/adapters/index.js');
        await writeFile(
          join(tempDir, 'toString.md'),
          '---\nid: "toString"\ntitle: "Prototype Safe Task"\nstatus: todo\nanchored: false\nduration: 15\nlinks: []\n---\n\n# Prototype Safe Task\n',
          'utf8',
        );
        await writeFile(
          join(tempDir, 'stream-and-stones.md'),
          serializeWorkspaceMetaMarkdown({
            version: 1,
            phase: 'triage',
            triageQueue: ['toString'],
            nowOrder: [],
            laterOrder: [],
          }),
          'utf8',
        );

        const repo = new FsTaskRepository(tempDir);
        const { engine } = await PersistentEngine.open(repo);
        const controller = new TuiController(engine, tempDir, () => new Date(2026, 10, 29, 10, 0, 0));

        await controller.handleKey({ name: 'l', sequence: 'l' }); // triage -> Now
        expect(controller.ui.statusMessage).toBe('→ Now: "Prototype Safe Task"');

        // Stale prototype key in ui.subAgendaStack or Later render should never throw or leak function code
        controller.ui.subAgendaStack.push('constructor');
        controller.ui.subAgendaStack.pop();
        controller.ui.showLater = true;
        const staleState: EngineState = {
          ...engine.state,
          laterOrder: ['constructor', 'valueOf'],
        };
        const out = stripAnsi(
          renderTui(staleState, controller.ui, [], new Date(2026, 10, 29, 10, 0, 0), false, false, {
            cols: 80,
            rows: 24,
          }),
        );
        expect(out).not.toContain('native code');

        // Stale prototype key in Triage key handler should fall back safely without throwing
        await engine.setPhase('triage');
        controller.ui.showLater = false;
        const staleEngineState = {
          ...engine.state,
          triageQueue: ['constructor'],
        };
        const fakeController = new TuiController(
          {
            ...engine,
            get state() {
              return staleEngineState;
            },
            triageNext: async () => staleEngineState,
            stepTaskDuration: async () => staleEngineState,
          } as unknown as PersistentEngine,
          tempDir,
          () => new Date(2026, 10, 29, 10, 0, 0),
        );
        await fakeController.handleKey({ name: 's', sequence: 's' });
        await fakeController.handleKey({ name: '+', sequence: '+' });
        expect(fakeController.ui.statusMessage ?? '').not.toContain('native code');
        await fakeController.handleKey({ name: 'l', sequence: 'l' });
        expect(fakeController.ui.statusMessage).toBe('→ Now: "constructor"');
        await engine.flush();
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('Sub-Agenda Quick-Add & Inspector multi-task loop support (185)', () => {
    it('excludes only immediate subParentId in resolveAppendPickerView while allowing ancestors and conserves cyclic Inspector durations', () => {
      const makeNode = (id: string, title: string, links: string[] = [], duration = 30): TaskNode => ({
        id,
        title,
        status: 'todo',
        anchored: false,
        duration,
        links,
      });
      const grandParent = makeNode('gp', 'Alpha Grandparent', ['Parent Milestone'], 30);
      const parent = makeNode('parent', 'Parent Milestone', ['child'], 20);
      const child = makeNode('child', 'Alpha Child', ['gp'], 10);
      const validCandidate = makeNode('sibling', 'Alpha Sibling', [], 15);
      const state: EngineState = {
        phase: 'agenda',
        tasks: {
          gp: grandParent,
          parent,
          child,
          sibling: validCandidate,
        },
        triageQueue: [],
        nowOrder: ['gp', 'child', 'sibling'],
        laterOrder: [],
        history: [],
        future: [],
      };

      // Both direct open (`['child']`) and drilled stack (`['gp', 'parent', 'child']`) exclude only immediate `'child'`, offering `'gp'` and `'sibling'`
      for (const stack of [['child'], ['gp', 'parent', 'child']]) {
        const view = resolveAppendPickerView(
          state,
          {
            kind: 'append',
            buffer: 'Alpha',
            cursor: 5,
            placement: { target: 'now-after' },
            promptLabel: 'Add subtask:',
          },
          stack,
        );
        expect(
          view.candidates.map((c) => (c.kind === 'task' ? c.match.task.id : c.match.path)),
        ).toEqual(['gp', 'sibling']);
      }

      // Inside `gp`'s Sub-Agenda (`gp -> parent -> child -> gp`), inspecting `parent` shows 20m own + 10m child = 30m (not 60m)
      const machine = new CoreStateMachine({ initialState: state });
      const now = new Date(2026, 11, 13, 10, 0, 0, 0);
      const subSlots = machine.getSubAgendaTimeline('gp', now);
      const ui = createInitialUiState('/tmp/ws');
      ui.subAgendaStack = ['gp'];
      ui.showInspector = true;
      const frame = stripAnsi(renderTui(state, ui, subSlots, now, false, false, { cols: 100, rows: 24 }));
      expect(frame).toContain('Duration: own 20m + 10m children = 30m rollup');
      expect(frame).toContain('Sub-Agenda preview: 10:20 Alpha Child (10m)');
    });
  });
});
