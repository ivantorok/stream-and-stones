import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  ALL_CONTROL_ACTION_IDS,
  cloneTaskNode,
  DEFAULT_CORE_SETTINGS,
  DEFAULT_KEYBINDINGS,
  isExternalTask,
  matchesControlAction,
  SUPPORTED_LOCALES,
  toFilename,
  type CoreSettings,
  type DirectoryEntry,
  type EngineState,
  type LoadTasksResult,
  type TaskNode,
  type TaskRepository,
  type TimelineSlot,
  type WorkspaceMeta,
  stringDisplayWidth,
} from '../../src/core/index.js';
import {
  canonicalizeTuiKeyEvent,
  clampUiSelection,
  createInitialUiState,
  expandHomePath,
  formatCrossPlatformDirLabel,
  getActiveLaterTaskIds,
  getDefaultUserSettingsPaths,
  getProcessShutdownSignals,
  isCrossPlatformAbsolutePath,
  isWindowsDrivePath,
  loadTuiSettings,
  normalizeTuiKeyEvent,
  normalizeWatchFilename,
  parseEditorCommand,
  quoteWindowsCmdArg,
  renderTui,
  resolveExternalEditorInvocation,
  resolveGroupTasksPickerView,
  resolveLoadFilePickerView,
  runTuiApp,
  saveTuiSettings,
  shouldIgnoreWatchFilename,
  stripAnsi,
  TUI_SETTINGS_FILENAME,
  TuiController,
  type InputMode,
  type KeyEvent,
  type LoadFileInputMode,
  type TuiUiState,
} from '../../src/tui/index.js';

/** Deterministic mulberry32 PRNG so failures are reproducible by seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

function randInt(r: () => number, min: number, maxInclusive: number): number {
  return min + Math.floor(r() * (maxInclusive - min + 1));
}

const PROTO_KEYS = [
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  '__proto__',
] as const;

const HOSTILE_STRINGS = [
  '',
  ' ',
  'plain task',
  'a'.repeat(140),
  'https://example.com/' + 'very-long-segment-'.repeat(8),
  '日本語のタスク名と全角文字テスト🚀🔥✅',
  'Árvíztűrő tükörfúrógép — éáőúűóüöí',
  'e\u0301 combining \u0308 marks',
  'line1\nline2\r\nline3',
  'tab\there\x00nul\x07bell\x7fdel',
  '\x1b[31mFAKE RED\x1b[0m and \x1b]0;title\x07',
  '[[wiki|alias]] #heading [x] done',
  'constructor',
  'toString',
  '__proto__',
] as const;

class InMemoryFuzzRepo implements TaskRepository {
  readonly tasks = new Map<string, TaskNode>();
  meta: WorkspaceMeta | null = null;
  history: string | null = null;
  readonly files = new Map<string, string>();
  readonly dirs = new Map<string, DirectoryEntry[]>();

  async loadTasks(): Promise<LoadTasksResult> {
    return {
      tasks: Array.from(this.tasks.values()).map((t) => cloneTaskNode(t)),
      warnings: [],
    };
  }

  async saveTask(task: TaskNode): Promise<void> {
    this.tasks.set(task.id, cloneTaskNode(task));
  }

  async deleteTask(taskId: string): Promise<void> {
    this.tasks.delete(taskId);
  }

  async loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
    return this.meta
      ? {
          version: 1,
          phase: this.meta.phase,
          triageQueue: [...this.meta.triageQueue],
          nowOrder: [...this.meta.nowOrder],
          laterOrder: [...this.meta.laterOrder],
          ...(this.meta.externalTasks
            ? { externalTasks: this.meta.externalTasks.map((e) => ({ ...e })) }
            : {}),
        }
      : null;
  }

  async saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
    this.meta = {
      version: 1,
      phase: meta.phase,
      triageQueue: [...meta.triageQueue],
      nowOrder: [...meta.nowOrder],
      laterOrder: [...meta.laterOrder],
      ...(meta.externalTasks
        ? { externalTasks: meta.externalTasks.map((e) => ({ ...e })) }
        : {}),
    };
  }

  async readMarkdownFile(filePath: string): Promise<{ resolvedPath: string; content: string }> {
    const clean = filePath.replace(/\\/g, '/');
    const direct = this.files.get(clean) ?? this.files.get(clean.replace(/^.*\//, ''));
    if (direct === undefined) {
      throw new Error(`ENOENT: ${filePath}`);
    }
    return { resolvedPath: clean, content: direct };
  }

  async writeMarkdownFile(filePath: string, content: string): Promise<string> {
    const clean = filePath.replace(/\\/g, '/');
    this.files.set(clean, content);
    return clean;
  }

  async loadAgendaHistory(): Promise<string | null> {
    return this.history;
  }

  async saveAgendaHistory(content: string): Promise<void> {
    this.history = content;
  }

  getTaskFilePath(id: string): string {
    return `/virtual-ws/${toFilename(id)}`;
  }
}

function sanitizeExpectedCols(cols: number): number {
  return Number.isFinite(cols) ? Math.max(20, Math.floor(cols)) : 100;
}

function sanitizeExpectedRows(rows: number): number {
  return Number.isFinite(rows) ? Math.max(1, Math.floor(rows)) : 30;
}

function assertRenderedFrameInvariants(
  frame: string,
  viewport: { cols: number; rows: number },
  context: string,
): void {
  const expectedCols = sanitizeExpectedCols(viewport.cols);
  const expectedRows = sanitizeExpectedRows(viewport.rows);
  const lines = frame.split('\n');
  expect(lines.length, `${context}: exact row count`).toBe(expectedRows);

  for (let i = 0; i < lines.length; i++) {
    const plain = stripAnsi(lines[i]!);
    expect(
      /[\x00-\x1f\x7f-\x9f]/.test(plain),
      `${context}: line ${i} contains raw control char: ${JSON.stringify(plain)}`,
    ).toBe(false);
    const width = stringDisplayWidth(plain);
    expect(
      width,
      `${context}: line ${i} width ${width} > ${expectedCols}: ${JSON.stringify(plain)}`,
    ).toBeLessThanOrEqual(expectedCols);
  }
}

function assertControllerInvariants(
  controller: TuiController,
  context: string,
): void {
  const state = controller.engine.state;
  const ui = controller.ui;

  // Engine queue uniqueness & task existence
  const nowSet = new Set(state.nowOrder);
  const laterSet = new Set(state.laterOrder);
  const triageSet = new Set(state.triageQueue);
  expect(nowSet.size, `${context}: duplicate in nowOrder`).toBe(state.nowOrder.length);
  expect(laterSet.size, `${context}: duplicate in laterOrder`).toBe(state.laterOrder.length);
  expect(triageSet.size, `${context}: duplicate in triageQueue`).toBe(state.triageQueue.length);

  for (const id of state.nowOrder) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, id), `${context}: missing now ${id}`).toBe(true);
    expect(laterSet.has(id), `${context}: now∩later ${id}`).toBe(false);
    expect(triageSet.has(id), `${context}: now∩triage ${id}`).toBe(false);
  }
  for (const id of state.laterOrder) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, id), `${context}: missing later ${id}`).toBe(true);
    expect(triageSet.has(id), `${context}: later∩triage ${id}`).toBe(false);
  }
  for (const id of state.triageQueue) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, id), `${context}: missing triage ${id}`).toBe(true);
  }

  // Sub-agenda stack integrity: unique, existing, non-external, only valid in agenda
  const stackSet = new Set(ui.subAgendaStack);
  expect(stackSet.size, `${context}: duplicate in subAgendaStack`).toBe(ui.subAgendaStack.length);
  if (state.phase !== 'agenda') {
    expect(ui.subAgendaStack, `${context}: subAgendaStack non-empty outside agenda`).toEqual([]);
    expect(ui.arrangeMode, `${context}: arrangeMode stuck outside agenda`).toBe(false);
  }
  for (const parentId of ui.subAgendaStack) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, parentId), `${context}: missing subAgenda parent ${parentId}`).toBe(true);
    expect(isExternalTask(state.tasks[parentId]!), `${context}: external task in subAgendaStack`).toBe(false);
  }

  // Timeline & selection bounds
  const slots = controller.getTimeline();
  expect(Number.isInteger(ui.selectedIndex), `${context}: selectedIndex integer`).toBe(true);
  expect(ui.selectedIndex, `${context}: selectedIndex >= 0`).toBeGreaterThanOrEqual(0);
  if (slots.length > 0) {
    expect(ui.selectedIndex, `${context}: selectedIndex < slots.length`).toBeLessThan(slots.length);
  } else {
    expect(ui.selectedIndex, `${context}: selectedIndex === 0 when empty`).toBe(0);
  }

  const activeLater = getActiveLaterTaskIds(state);
  expect(Number.isInteger(ui.laterSelectedIndex), `${context}: laterSelectedIndex integer`).toBe(true);
  expect(ui.laterSelectedIndex, `${context}: laterSelectedIndex >= 0`).toBeGreaterThanOrEqual(0);
  if (activeLater.length > 0) {
    expect(ui.laterSelectedIndex, `${context}: laterSelectedIndex < activeLater.length`).toBeLessThan(activeLater.length);
  } else {
    expect(ui.laterSelectedIndex, `${context}: laterSelectedIndex === 0 when empty`).toBe(0);
  }

  // Marked tasks unique & visible
  const markedSet = new Set(ui.selectedTaskIds);
  expect(markedSet.size, `${context}: duplicate selectedTaskIds`).toBe(ui.selectedTaskIds.length);
  const visibleTaskIds = new Set(slots.filter((s) => s.kind === 'task').map((s) => s.task.id));
  for (const id of ui.selectedTaskIds) {
    expect(visibleTaskIds.has(id), `${context}: stale marked task ${id}`).toBe(true);
  }

  // Buffer & cursor hygiene (no control chars leaked into single-line buffers)
  expect(/[\x00-\x1f\x7f-\x9f]/.test(ui.dumpBuffer), `${context}: control char in dumpBuffer`).toBe(false);
  expect(Number.isInteger(ui.dumpCursor) && ui.dumpCursor >= 0 && ui.dumpCursor <= ui.dumpBuffer.length, `${context}: dumpCursor bounds`).toBe(true);

  if ('buffer' in ui.inputMode) {
    expect(
      /[\x00-\x1f\x7f-\x9f]/.test(ui.inputMode.buffer),
      `${context}: control char in ${ui.inputMode.kind} buffer: ${JSON.stringify(ui.inputMode.buffer)}`,
    ).toBe(false);
    expect(
      Number.isInteger(ui.inputMode.cursor) &&
        ui.inputMode.cursor >= 0 &&
        ui.inputMode.cursor <= ui.inputMode.buffer.length,
      `${context}: prompt cursor bounds`,
    ).toBe(true);
  }
}

describe('Fuzz: src/tui/ (key normalization, platform, settings, model, renderer, controller, app)', () => {
  it('1. fuzzes canonicalizeTuiKeyEvent & normalizeTuiKeyEvent across ANSI/CSI-u/proto-keys/readline streams without throwing or returning non-string keys', () => {
    const r = rng(15301);

    // Explicit adversarial prototype-key and CSI-u release/overflow matrix
    const adversarialEvents: KeyEvent[] = [
      ...PROTO_KEYS.map((k) => ({ name: k })),
      ...PROTO_KEYS.map((k) => ({ sequence: k })),
      ...PROTO_KEYS.map((k) => ({ name: k, sequence: k, ctrl: true })),
      ...PROTO_KEYS.map((k) => ({ name: k, sequence: k, meta: true })),
      { name: 'undefined', sequence: '\x1b[97;1:3u' },
      { name: 'a', sequence: '\x1b[97;1:3u' },
      { name: 'return', sequence: '\x1b[13;1:3u' },
      { sequence: '\x1b[0u' },
      { sequence: '\x1b[1114112u' },
      { sequence: '\x1b[99999999;999999u' },
      { sequence: '\x1b[65;0u' },
      { sequence: '\x1b[233;1u' },
      { sequence: '\x1b[128512;1u' },
      { sequence: '\x1b[1;0A' },
      { sequence: '\x1b[999;5~' },
      { sequence: '\x1b\x1b' },
      { sequence: '\x1b\x1b[999~' },
      { sequence: '\x1b\x1btoString' },
      { sequence: '\x1b\x00' },
      { sequence: '\x1b\x7f' },
      { sequence: '\x1b[Z' },
      { sequence: 'hello\nworld\x1b[31m' },
      {},
    ];

    for (const ev of adversarialEvents) {
      const canon = canonicalizeTuiKeyEvent(ev);
      const norm = normalizeTuiKeyEvent(ev);
      expect(typeof norm.key, `key must be string for ${JSON.stringify(ev)}`).toBe('string');
      for (const action of ALL_CONTROL_ACTION_IDS) {
        expect(() => matchesControlAction(norm, DEFAULT_KEYBINDINGS, action)).not.toThrow();
      }
      // Second canonicalization must not crash
      const canon2 = canonicalizeTuiKeyEvent(canon);
      expect(canon2.name).toBe(canon.name);
      expect(Boolean(canon2.ctrl)).toBe(Boolean(canon.ctrl));
      expect(Boolean(canon2.meta)).toBe(Boolean(canon.meta));
      expect(Boolean(canon2.shift)).toBe(Boolean(canon.shift));
    }

    // CSI u release (:3) must always decode to empty no-op even if raw key.name was set
    for (const ev of [
      { name: 'a', sequence: '\x1b[97;1:3u' },
      { name: 'return', sequence: '\x1b[13;1:3u' },
      { name: 'undefined', sequence: '\x1b[32;2:3u' },
    ]) {
      const canon = canonicalizeTuiKeyEvent(ev);
      expect(canon.name).toBeUndefined();
      expect(canon.sequence).toBeUndefined();
      expect(normalizeTuiKeyEvent(ev).key).toBe('');
    }

    // Randomized key events (500 trials)
    const keyNames = [
      undefined,
      'undefined',
      'return',
      'enter',
      'escape',
      'tab',
      'space',
      'backspace',
      'delete',
      'up',
      'down',
      'left',
      'right',
      'home',
      'end',
      'pageup',
      'pagedown',
      'f1',
      'f12',
      'a',
      'Z',
      '1',
      ...PROTO_KEYS,
    ];
    const seqPool = [
      undefined,
      '',
      'a',
      'A',
      ' ',
      '\r',
      '\n',
      '\t',
      '\x1b',
      '\x1b1',
      '\x1b[A',
      '\x1b[Z',
      '\x1b[1;5D',
      '\x1b[3;3~',
      '\x1b[127;5u',
      '\x1b[49;3u',
      '\x1b[97;1:3u',
      '\x1b\x1b[C',
      '\x1b\x7f',
      '日本語',
      '🚀',
      ...PROTO_KEYS,
      ...HOSTILE_STRINGS,
    ];

    for (let i = 0; i < 500; i++) {
      const ev: KeyEvent = {
        name: pick(r, keyNames),
        sequence: pick(r, seqPool),
        ctrl: r() < 0.25,
        shift: r() < 0.25,
        meta: r() < 0.25,
      };
      const norm = normalizeTuiKeyEvent(ev);
      expect(typeof norm.key).toBe('string');
      const action = pick(r, ALL_CONTROL_ACTION_IDS);
      expect(() => matchesControlAction(norm, DEFAULT_KEYBINDINGS, action)).not.toThrow();
    }

    // Feed random escape chunks through Node readline.emitKeypressEvents
    const stream = new PassThrough();
    readline.emitKeypressEvents(stream);
    const received: KeyEvent[] = [];
    stream.on('keypress', (str: string, key: readline.Key) => {
      received.push({
        name: key?.name,
        sequence: key?.sequence ?? str,
        ctrl: key?.ctrl,
        shift: key?.shift,
        meta: key?.meta,
      });
    });
    const rawChunks = [
      '\x1b[A',
      '\x1b[Z',
      '\x1b[1;9D',
      '\x1b[127;5u',
      '\x1b[13;1:3u',
      '\x1b\x1b[C',
      '\x1bOP',
      '\x1b[24;2~',
      'hello',
      '日本語',
      '\x1b[999;9~',
    ];
    for (let i = 0; i < 120; i++) {
      stream.write(pick(r, rawChunks));
    }
    stream.end();
    expect(received.length).toBeGreaterThan(0);
    for (const ev of received) {
      const norm = normalizeTuiKeyEvent(ev);
      expect(typeof norm.key).toBe('string');
    }
  });

  it('2. fuzzes platform helpers (editor parsing/quoting, paths, watch normalization) and settings round-trip / null-JSON handling', async () => {
    const r = rng(15302);
    const platforms: readonly NodeJS.Platform[] = ['linux', 'darwin', 'win32'];

    // Platform helpers fuzz (300 trials)
    const cmdTokens = [
      'nvim',
      'code',
      'C:\\Program Files\\VS Code\\bin\\code.cmd',
      '/Applications/Visual Studio Code.app/bin/code',
      '--wait',
      '-u',
      'NONE',
      'a & b',
      'say "hi"',
      'trailing\\',
      'path\\\\',
      "single'quoted",
      '""',
      "''",
      '   ',
      'a\nb\rc\0d',
    ];

    for (let i = 0; i < 300; i++) {
      const platform = pick(r, platforms);
      const pieceCount = randInt(r, 0, 5);
      const rawCmd = Array.from({ length: pieceCount }, () => {
        const tok = pick(r, cmdTokens);
        const mode = randInt(r, 0, 3);
        if (mode === 0) return tok;
        if (mode === 1) return `"${tok}"`;
        if (mode === 2) return `'${tok}'`;
        return tok.replace(/ /g, '\\ ');
      }).join(' ');

      const parsed = parseEditorCommand(rawCmd, platform);
      expect(Array.isArray(parsed)).toBe(true);
      for (const p of parsed) {
        expect(typeof p).toBe('string');
      }

      const filePath =
        platform === 'win32'
          ? pick(r, [
              'C:\\Users\\Ivan\\My Tasks\\Plan & Notes.md',
              'D:\\vault\\task.md',
              '\\\\server\\share\\a "b".md',
            ])
          : pick(r, ['/home/ivan/My Tasks/task 1.md', '/tmp/a & b.md', '/tmp/日本語.md']);

      const invocation = resolveExternalEditorInvocation(filePath, {
        platform,
        env: {
          VISUAL: r() < 0.5 ? rawCmd : undefined,
          EDITOR: r() < 0.5 ? rawCmd : undefined,
          ComSpec: r() < 0.3 ? 'C:\\Windows\\System32\\cmd.exe' : undefined,
        },
      });
      expect(invocation.command.length).toBeGreaterThan(0);
      expect(invocation.displayCommand.length).toBeGreaterThan(0);
      expect(invocation.args.length).toBeGreaterThan(0);

      // quoteWindowsCmdArg invariants
      const arg = pick(r, [...cmdTokens, ...HOSTILE_STRINGS]);
      const quoted = quoteWindowsCmdArg(arg);
      expect(/[\r\n\0]/.test(quoted)).toBe(false);
      if (arg.replace(/[\r\n\0]/g, '').length === 0) {
        expect(quoted).toBe('""');
      }

      // Path helpers
      const home = platform === 'win32' ? 'C:\\Users\\Ivan' : '/home/ivan';
      const rawPath = pick(r, [
        '~',
        '~/tasks',
        '~\\tasks\\a.md',
        '~backup.md',
        '/home/ivan/tasks',
        'C:\\Users\\Ivan\\tasks',
        'C:\\',
        'D:\\notes',
        '\\\\host\\share\\dir',
        'relative/path',
        '',
      ]);
      const expanded = expandHomePath(rawPath, { platform, homeDir: home });
      expect(typeof expanded).toBe('string');
      if (rawPath === '~backup.md') {
        expect(expanded).toBe('~backup.md');
      }
      expect(typeof isWindowsDrivePath(rawPath)).toBe('boolean');
      expect(typeof isCrossPlatformAbsolutePath(rawPath)).toBe('boolean');

      const wsDir = platform === 'win32' ? 'C:\\Users\\Ivan\\tasks' : '/home/ivan/tasks';
      const dirLabel = formatCrossPlatformDirLabel(
        pick(r, [wsDir, home, platform === 'win32' ? 'D:\\other\\dir' : '/var/tmp/dir', platform === 'win32' ? 'C:\\' : '/']),
        wsDir,
        { platform, homeDir: home },
      );
      expect(dirLabel.length).toBeGreaterThan(0);
      expect(formatCrossPlatformDirLabel(wsDir, wsDir, { platform, homeDir: home })).toBe('.');

      const userPaths = getDefaultUserSettingsPaths({
        platform,
        homeDir: home,
        env: r() < 0.3 ? { XDG_CONFIG_HOME: platform === 'win32' ? 'C:\\xdg' : '/xdg' } : {},
      });
      expect(userPaths.length).toBeGreaterThanOrEqual(1);
      expect(getProcessShutdownSignals(platform)).toContain('SIGINT');
    }

    // Watch filename normalization across repeated ./ prefixes, backslashes, NFD, Buffers
    for (const raw of [
      './agenda-history.md',
      '././agenda-history.md',
      '.\\.\\AGENDA-HISTORY.MD',
      '././task.md',
      '.\\.\\cafe\u0301.md',
      Buffer.from('./././note.md', 'utf8'),
    ]) {
      const normalized = normalizeWatchFilename(raw);
      expect(normalized).not.toBeNull();
      expect(normalized!.startsWith('./')).toBe(false);
      expect(normalized!.includes('\\')).toBe(false);
      expect(normalized).toBe(normalized!.normalize('NFC'));
      if (normalized!.toLowerCase() === 'agenda-history.md') {
        expect(shouldIgnoreWatchFilename(normalized!)).toBe(true);
      } else {
        expect(shouldIgnoreWatchFilename(normalized!)).toBe(false);
      }
    }
    for (const emptyRaw of [null, undefined, '', './', '.\\', '././', '.\\.\\']) {
      expect(normalizeWatchFilename(emptyRaw)).toBeNull();
    }

    // Settings fuzz on real tempDir: null JSON, primitive JSON, save/load round-trip, precedence
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-tui-settings-fuzz-'));
    const origXdg = process.env.XDG_CONFIG_HOME;
    try {
      const xdgDir = join(tempDir, 'xdg');
      process.env.XDG_CONFIG_HOME = xdgDir;

      // User-level config with custom duration 45
      const userSettingsPath = join(xdgDir, 'stream-and-stones', 'settings.json');
      await saveTuiSettings(userSettingsPath, {
        ...DEFAULT_CORE_SETTINGS,
        defaultDurationMinutes: 45,
      });

      // Explicit --config containing valid JSON `null` must NOT misreport "Settings file not found"
      const nullConfig = join(tempDir, 'null.json');
      await writeFile(nullConfig, 'null\n', 'utf8');
      const loadedNull = await loadTuiSettings({ configPath: nullConfig });
      expect(loadedNull.sourcePath).toBe(nullConfig);
      expect(loadedNull.settings).toEqual(DEFAULT_CORE_SETTINGS);

      // Workspace-local settings containing `null` must take precedence over user-level config
      const wsDir = join(tempDir, 'ws-null');
      const localSettingsPath = join(wsDir, TUI_SETTINGS_FILENAME);
      await saveTuiSettings(localSettingsPath, DEFAULT_CORE_SETTINGS);
      await writeFile(localSettingsPath, 'null', 'utf8');
      const loadedLocalNull = await loadTuiSettings({ workspaceDir: wsDir });
      expect(loadedLocalNull.sourcePath).toBe(localSettingsPath);
      expect(loadedLocalNull.settings.defaultDurationMinutes).toBe(30);

      // Randomized saveTuiSettings -> loadTuiSettings round-trip
      for (let i = 0; i < 15; i++) {
        const custom: CoreSettings = {
          ...DEFAULT_CORE_SETTINGS,
          locale: pick(r, SUPPORTED_LOCALES),
          defaultDurationMinutes: pick(r, [5, 15, 25, 30, 45, 60]),
          tickIntervalMs: pick(r, [1000, 5000, 15000, 30000]),
          recordAgendaHistory: r() < 0.5,
          homeFolder: r() < 0.5 ? '' : `ws-${i}`,
          exportFolder: r() < 0.5 ? '' : `exports-${i}`,
          keybindings: {
            ...DEFAULT_KEYBINDINGS,
            'task.done': r() < 0.5 ? ['Space'] : DEFAULT_KEYBINDINGS['task.done'],
          },
        };
        const target = join(tempDir, `rt-${i}.json`);
        await saveTuiSettings(target, custom, { includeAllKeybindings: r() < 0.5 });
        const loaded = await loadTuiSettings({ configPath: target });
        expect(loaded.settings).toEqual(custom);
      }

      // Primitive/array JSON files sanitize cleanly to defaults
      for (const literal of ['123', '"hello"', 'true', '[]', '{}']) {
        const p = join(tempDir, `prim-${literal.replace(/[^a-z0-9]/gi, 'x')}.json`);
        await writeFile(p, literal, 'utf8');
        const res = await loadTuiSettings({ configPath: p });
        expect(res.sourcePath).toBe(p);
        expect(res.settings).toEqual(DEFAULT_CORE_SETTINGS);
      }
    } finally {
      if (origXdg === undefined) {
        delete process.env.XDG_CONFIG_HOME;
      } else {
        process.env.XDG_CONFIG_HOME = origXdg;
      }
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('3. fuzzes TUI model helpers (clampUiSelection, getActiveLaterTaskIds, resolveLoadFilePickerView, resolveGroupTasksPickerView) with hostile indices and prototype keys', () => {
    const r = rng(15303);
    const hostileIndices = [NaN, -Infinity, Infinity, -100, -1, 0, 0.5, 1.9, 2, 50, 999999, undefined];

    for (let i = 0; i < 200; i++) {
      const ui = createInitialUiState('/ws');
      ui.selectedIndex = (pick(r, hostileIndices) ?? 0) as number;
      ui.laterSelectedIndex = (pick(r, hostileIndices) ?? 0) as number;
      ui.selectedTaskIds = [
        't1',
        't2',
        'missing',
        pick(r, PROTO_KEYS),
      ];

      const t1: TaskNode = {
        id: 't1',
        title: 'Task One',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: [],
      };
      const t2: TaskNode = {
        id: 't2',
        title: 'Task Two',
        status: r() < 0.5 ? 'todo' : 'done',
        anchored: false,
        duration: 15,
        links: [],
      };

      const state: EngineState = {
        tasks: { t1, t2 },
        nowOrder: r() < 0.7 ? ['t1', 't2'] : [],
        laterOrder: ['t1', 't2', 'missing', ...PROTO_KEYS],
        triageQueue: [],
        phase: 'agenda',
        workspaceMetaExists: true,
        warnings: [],
      };

      const slotCount = randInt(r, 0, 4);
      const slots: TimelineSlot[] = Array.from({ length: slotCount }, (_, idx) => ({
        kind: 'task',
        task: idx % 2 === 0 ? t1 : t2,
        start: new Date(2026, 11, 6, 10, idx * 30),
        end: new Date(2026, 11, 6, 10, (idx + 1) * 30),
        durationMinutes: 30,
        isGhost: false,
        isPast: false,
        isCurrent: idx === 0,
      }));

      clampUiSelection(ui, state, slots);
      expect(Number.isInteger(ui.selectedIndex)).toBe(true);
      expect(ui.selectedIndex).toBeGreaterThanOrEqual(0);
      expect(ui.selectedIndex).toBeLessThanOrEqual(Math.max(0, slots.length - 1));

      const activeLater = getActiveLaterTaskIds(state);
      for (const id of activeLater) {
        expect(Object.prototype.hasOwnProperty.call(state.tasks, id)).toBe(true);
        expect(state.tasks[id]!.status).toBe('todo');
      }
      expect(Number.isInteger(ui.laterSelectedIndex)).toBe(true);
      expect(ui.laterSelectedIndex).toBeGreaterThanOrEqual(0);
      expect(ui.laterSelectedIndex).toBeLessThanOrEqual(Math.max(0, activeLater.length - 1));

      // resolveLoadFilePickerView with hostile indices, tree dirs named after proto keys, and external paths
      const loadMode: LoadFileInputMode = {
        kind: 'load-file',
        targetPhase: r() < 0.5 ? 'agenda' : 'triage',
        buffer: pick(r, ['', 'plan', '../', '../sub', '/etc/foo', '~/notes/a', 'C:\\vault\\x', '   ']),
        cursor: 0,
        candidates: ['agenda-2026-12-06.md', 'notes/plan.md', 'toString/a.md'],
        selectedMatchIndex: pick(r, hostileIndices),
        viewMode: r() < 0.5 ? 'tree' : 'fuzzy',
        hasParentDir: r() < 0.5,
        treeChildrenByDir: {
          '': [
            { name: 'toString', path: 'toString', kind: 'dir' },
            { name: 'plan.md', path: 'plan.md', kind: 'file', mtimeMs: 1 },
          ],
          toString: [{ name: 'child.md', path: 'toString/child.md', kind: 'file', mtimeMs: 2 }],
        },
        expandedDirs: r() < 0.5 ? ['toString', 'constructor'] : [],
        pathPrefixDir: r() < 0.5 ? '../' : undefined,
        pathPrefixEntries:
          r() < 0.5
            ? [
                { name: 'sub', path: 'sub', kind: 'dir' },
                { name: 'plan.md', path: 'plan.md', kind: 'file', mtimeMs: 3 },
              ]
            : undefined,
      };
      const loadView = resolveLoadFilePickerView(loadMode);
      expect(Number.isInteger(loadView.selectedIndex)).toBe(true);
      expect(loadView.selectedIndex).toBeGreaterThanOrEqual(0);
      expect(loadView.selectedIndex).toBeLessThanOrEqual(Math.max(0, loadView.totalCount - 1));

      // resolveGroupTasksPickerView with hostile indices and proto child IDs
      const groupView = resolveGroupTasksPickerView(state, {
        kind: 'group-tasks',
        childTaskIds: [pick(r, ['t1', 't2', ...PROTO_KEYS])],
        sourceParentId: r() < 0.5 ? null : pick(r, ['t1', ...PROTO_KEYS]),
        buffer: pick(r, ['', '   ', 'Task', 'New Group 🚀']),
        cursor: 0,
        selectedMatchIndex: pick(r, hostileIndices),
      });
      expect(Number.isInteger(groupView.selectedIndex)).toBe(true);
      expect(groupView.selectedIndex).toBeGreaterThanOrEqual(0);
      expect(groupView.selectedIndex).toBeLessThanOrEqual(Math.max(0, groupView.totalCount - 1));
      expect(groupView.rows.length).toBe(groupView.totalCount);
    }
  });

  it('4. fuzzes renderTui across all phases, overlays, prompts, locales, hostile strings, prototype IDs, and extreme viewports for strict row/col geometry & zero raw control chars', () => {
    const r = rng(15304);
    const now = new Date(2026, 11, 6, 10, 15, 0, 0);

    const viewports = [
      { cols: 20, rows: 1 },
      { cols: 20, rows: 5 },
      { cols: 20, rows: 12 },
      { cols: 25, rows: 8 },
      { cols: 40, rows: 14 },
      { cols: 76, rows: 18 },
      { cols: 80, rows: 24 },
      { cols: 120, rows: 35 },
      { cols: 0, rows: 0 },
      { cols: -10, rows: -3 },
      { cols: NaN, rows: NaN },
      { cols: Infinity, rows: Infinity },
      { cols: 37.8, rows: 11.4 },
    ];

    for (let trial = 0; trial < 220; trial++) {
      const taskCount = randInt(r, 0, 14);
      const tasks: Record<string, TaskNode> = {};
      const ids: string[] = [];
      for (let i = 0; i < taskCount; i++) {
        const id = `t${i}`;
        ids.push(id);
        tasks[id] = {
          id,
          title: pick(r, HOSTILE_STRINGS) || `Task ${i}`,
          status: r() < 0.25 ? 'done' : 'todo',
          anchored: r() < 0.2,
          due: '2026-12-06T11:30:00',
          duration: pick(r, [0, 5, 15, 30, 60, 180]),
          links: i > 0 && r() < 0.3 ? [`t${i - 1}`] : [],
          ...(r() < 0.15 ? { externalPath: `/ext/note-${i}.md` } : {}),
        };
      }

      const phase = pick(r, ['dump', 'triage', 'agenda'] as const);
      // Intentionally inject prototype keys into queues/stacks in ~15% of trials
      const injectProto = r() < 0.15;
      const triageQueue = injectProto
        ? [pick(r, PROTO_KEYS), ...ids.slice(0, 3)]
        : ids.slice(0, randInt(r, 0, Math.min(5, ids.length)));
      const nowOrder = ids.slice(0, randInt(r, 0, ids.length));
      const laterOrder = injectProto
        ? [pick(r, PROTO_KEYS), ...ids.slice(0, 4)]
        : ids.slice(0, randInt(r, 0, ids.length));

      const state: EngineState = {
        tasks,
        nowOrder,
        laterOrder,
        triageQueue,
        phase,
        workspaceMetaExists: true,
        warnings: [],
      };

      const slots: TimelineSlot[] = [];
      let cursorMs = now.getTime();
      for (let i = 0; i < nowOrder.length; i++) {
        const t = tasks[nowOrder[i]!]!;
        if (r() < 0.2) {
          slots.push({
            kind: 'ghost',
            start: new Date(cursorMs),
            end: new Date(cursorMs + 10 * 60_000),
            durationMinutes: 10,
            isGhost: true,
            isPast: false,
            isCurrent: false,
            beforeStoneTaskId: t.id,
          });
          cursorMs += 10 * 60_000;
        }
        const dur = t.status === 'done' ? 0 : t.duration;
        slots.push({
          kind: 'task',
          task: t,
          start: new Date(cursorMs),
          end: new Date(cursorMs + dur * 60_000),
          durationMinutes: dur,
          anchored: t.anchored,
          isGhost: false,
          isPast: false,
          isCurrent: i === 0,
          linkedTodoCount: t.links.length,
        });
        cursorMs += dur * 60_000;
      }

      const ui: TuiUiState = createInitialUiState('/ws');
      ui.dumpBuffer = pick(r, HOSTILE_STRINGS);
      ui.dumpCursor = randInt(r, -5, ui.dumpBuffer.length + 5);
      ui.dumpEditing = r() < 0.5;
      ui.selectedIndex = pick(r, [0, Math.max(0, slots.length - 1), randInt(r, 0, 10), NaN]);
      ui.laterSelectedIndex = pick(r, [0, randInt(r, 0, 10), NaN]);
      ui.showLater = r() < 0.2;
      ui.showHelp = r() < 0.15;
      ui.helpScrollOffset = pick(r, [-10, 0, 5, 1000, NaN, Infinity]);
      ui.showInspector = r() < 0.3;
      ui.hideDone = r() < 0.25;
      ui.arrangeMode = r() < 0.25;
      ui.selectedTaskIds = ids.length > 0 && r() < 0.3 ? [ids[0]!] : [];
      ui.searchQuery = r() < 0.25 ? pick(r, HOSTILE_STRINGS) : '';
      ui.statusMessage = r() < 0.4 ? pick(r, HOSTILE_STRINGS) : null;
      ui.statusTone = r() < 0.5 ? 'info' : 'error';
      ui.subAgendaStack =
        r() < 0.2
          ? injectProto
            ? [pick(r, PROTO_KEYS)]
            : ids.length > 0
              ? [ids[0]!]
              : []
          : [];

      const ghostSlot = slots.find((s) => s.kind === 'ghost');
      const promptChoices: InputMode[] = [
        { kind: 'none' },
        { kind: 'confirm-quit' },
        { kind: 'search', buffer: pick(r, HOSTILE_STRINGS), cursor: 3 },
        {
          kind: 'append',
          buffer: pick(r, HOSTILE_STRINGS),
          cursor: 2,
          placement: { target: 'now-after', afterTaskId: null },
          promptLabel: 'Quick-add task',
          selectedMatchIndex: pick(r, [0, 1, 99, NaN]),
        },
        {
          kind: 'rename',
          taskId: ids[0] ?? 'toString',
          buffer: pick(r, HOSTILE_STRINGS),
          cursor: 5,
        },
        {
          kind: 'anchor',
          taskId: ids[0] ?? 't0',
          taskTitle: pick(r, HOSTILE_STRINGS),
          buffer: '18:30',
          cursor: 5,
          referenceDate: now,
        },
        { kind: 'export-agenda', buffer: pick(r, HOSTILE_STRINGS), cursor: 0 },
        {
          kind: 'triage-finish',
          baselineNowIds: nowOrder.slice(0, 2),
          newNowIds: nowOrder.slice(2, 4),
          sourceLabel: r() < 0.5 ? pick(r, HOSTILE_STRINGS) : undefined,
        },
        {
          kind: 'load-file',
          targetPhase: r() < 0.5 ? 'agenda' : 'triage',
          buffer: pick(r, ['', 'plan', '../', pick(r, HOSTILE_STRINGS)]),
          cursor: 0,
          candidates: ['agenda-2026-12-06.md', 'dir/日本語ファイル.md', 'a'.repeat(80) + '.md'],
          viewMode: r() < 0.5 ? 'tree' : 'fuzzy',
          browseDirLabel: pick(r, ['.', '~/notes/日本語', 'a'.repeat(60), 'bad\nlabel']),
          hasParentDir: true,
          treeChildrenByDir: {
            '': [
              { name: 'sub', path: 'sub', kind: 'dir' },
              { name: 'agenda-2026-12-06.md', path: 'agenda-2026-12-06.md', kind: 'file', mtimeMs: 1 },
            ],
          },
          expandedDirs: [],
          selectedMatchIndex: pick(r, [0, 1, NaN]),
        },
        {
          kind: 'group-tasks',
          childTaskIds: [ids[0] ?? 'toString'],
          sourceParentId: null,
          buffer: pick(r, ['', 'New Group', pick(r, HOSTILE_STRINGS)]),
          cursor: 0,
          selectedMatchIndex: pick(r, [0, 1, NaN]),
        },
        ...(ghostSlot && ghostSlot.kind === 'ghost'
          ? [{ kind: 'materialize' as const, ghost: ghostSlot, buffer: pick(r, HOSTILE_STRINGS), cursor: 1 }]
          : []),
      ];
      ui.inputMode = r() < 0.5 ? { kind: 'none' } : pick(r, promptChoices);

      const viewport = pick(r, viewports);
      const locale = pick(r, SUPPORTED_LOCALES);
      const frame = renderTui(
        state,
        ui,
        slots,
        now,
        r() < 0.5,
        r() < 0.5,
        viewport,
        DEFAULT_KEYBINDINGS,
        { locale },
      );

      assertRenderedFrameInvariants(
        frame,
        viewport,
        `trial=${trial} phase=${phase} mode=${ui.inputMode.kind} help=${ui.showHelp} later=${ui.showLater} cols=${viewport.cols} rows=${viewport.rows}`,
      );
      if (ui.showHelp) {
        expect(Number.isInteger(ui.helpScrollOffset) && ui.helpScrollOffset >= 0).toBe(true);
      }
    }
  });

  it('5. fuzzes TuiController full keyboard sessions (18 sessions × 110 keys) checking engine, UI, cursor, sub-agenda, and render invariants after every keystroke', async () => {
    const r = rng(15305);

    const keyAlphabet: readonly KeyEvent[] = [
      { sequence: '1' },
      { sequence: '2' },
      { sequence: '3' },
      { sequence: '\x1b1' },
      { sequence: '\x1b2' },
      { sequence: '\x1b3' },
      { name: 'tab' },
      { sequence: '\x1b[Z' },
      { name: 'escape' },
      { name: 'return' },
      { name: 'backspace' },
      { name: 'delete' },
      { name: 'left' },
      { name: 'right' },
      { name: 'up' },
      { name: 'down' },
      { name: 'home' },
      { name: 'end' },
      { name: 'pageup' },
      { name: 'pagedown' },
      { name: 'a', ctrl: true },
      { name: 'e', ctrl: true },
      { name: 'w', ctrl: true },
      { name: 'u', ctrl: true },
      { name: 'k', ctrl: true },
      { name: 'd', ctrl: true },
      { name: 'n', ctrl: true },
      { name: 'p', ctrl: true },
      { name: 't', ctrl: true },
      { name: 'r', ctrl: true },
      { sequence: 'j' },
      { sequence: 'k' },
      { sequence: 'J' },
      { sequence: 'K' },
      { sequence: 'h' },
      { sequence: 'l' },
      { sequence: 'i' },
      { sequence: 'a' },
      { sequence: 'A' },
      { sequence: 'I' },
      { sequence: 's' },
      { sequence: 'S' },
      { sequence: 'x' },
      { sequence: 'X' },
      { sequence: 'H' },
      { sequence: 'd' },
      { sequence: 'D' },
      { sequence: 'r' },
      { sequence: 'R' },
      { sequence: 'u' },
      { sequence: 'U' },
      { sequence: 'L' },
      { sequence: 'p' },
      { sequence: 'P' },
      { sequence: 'v' },
      { sequence: 'M' },
      { sequence: 'm' },
      { sequence: 'o' },
      { sequence: 'O' },
      { sequence: 'f' },
      { sequence: 'F' },
      { sequence: 'e' },
      { sequence: 'E' },
      { sequence: 'g' },
      { sequence: 'G' },
      { sequence: 'n' },
      { sequence: 'N' },
      { sequence: '/' },
      { sequence: '?' },
      { sequence: '+' },
      { sequence: '-' },
      { sequence: ' ' },
      { sequence: 'q' },
      { sequence: 'y' },
      { sequence: 'B' },
      { sequence: '日' },
      { sequence: '🚀' },
      { sequence: '\x1b[127;5u' },
      { sequence: '\x1b[13;1:3u' },
    ];

    for (let session = 0; session < 18; session++) {
      const repo = new InMemoryFuzzRepo();
      repo.files.set('plan.md', '# Plan\n\n- [ ] Imported One\n- [ ] Imported Two\n');
      repo.files.set('sub/nested.md', '# Nested\n\n- [ ] Nested Item\n');
      repo.dirs.set('/virtual-ws', [
        { name: 'sub', path: 'sub', kind: 'dir' },
        { name: 'plan.md', path: 'plan.md', kind: 'file', mtimeMs: 10 },
      ]);
      repo.dirs.set('/virtual-ws/sub', [
        { name: 'nested.md', path: 'sub/nested.md', kind: 'file', mtimeMs: 11 },
      ]);

      let idSeq = 0;
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () => `2026-12-06-1000-s${session}t${++idSeq}-task`,
        locale: pick(r, SUPPORTED_LOCALES),
        recordAgendaHistory: r() < 0.5,
      });

      // Seed a few initial tasks so Triage/Agenda/Later/Sub-Agenda actions all exercise rich states
      const t1 = await engine.captureThought('Alpha Task', new Date(2026, 11, 6, 10, 0));
      const t2 = await engine.captureThought('Beta Stone', new Date(2026, 11, 6, 10, 1));
      const t3 = await engine.captureThought('Gamma Idea', new Date(2026, 11, 6, 10, 2));
      await engine.finishDump();
      await engine.triageNext('now');
      await engine.triageNext('now');
      await engine.triageNext('later');
      await engine.setAnchored(t2.id, true, '2026-12-06T11:30:00');
      await engine.addSubtaskToParent(t1.id, 'Child One', {}, new Date(2026, 11, 6, 10, 3));
      // Also capture one fresh item into triage for mixed sessions
      if (session % 2 === 0) {
        await engine.setPhase('dump');
        await engine.captureThought('Delta Queued', new Date(2026, 11, 6, 10, 4));
      }
      expect(t3.id).toBeTruthy();

      let minuteOffset = 0;
      const controller = new TuiController(
        engine,
        '/virtual-ws',
        () => new Date(2026, 11, 6, 10, 15 + minuteOffset, 0, 0),
        {
          onOpenTaskFile: () => {
            if (r() < 0.25) {
              throw new Error('Simulated missing $EDITOR');
            }
          },
          onReadMarkdownFile: (p) => repo.readMarkdownFile(p),
          onWriteMarkdownFile: (p, c) => repo.writeMarkdownFile(p, c),
          onListMarkdownFiles: async () => ['plan.md', 'sub/nested.md'],
          onListDirectoryEntries: async (dir) => repo.dirs.get(dir) ?? [],
        },
      );

      for (let step = 0; step < 110; step++) {
        if (r() < 0.08) {
          minuteOffset += randInt(r, 1, 5);
        }

        // Occasionally inject an external reload mid-session
        if (r() < 0.05) {
          const { changed } = await engine.reload();
          controller.reconcileUiAfterReload(changed);
        }

        let key = pick(r, keyAlphabet);
        // Avoid accidental immediate quit on confirm-quit so sessions run all 110 steps
        if (controller.ui.inputMode.kind === 'confirm-quit' && (key.sequence === 'y' || key.sequence === 'Y')) {
          key = { sequence: 'n' };
        }
        // When in anchor prompt, sometimes feed a valid HH:MM so stone rescheduling succeeds too
        if (controller.ui.inputMode.kind === 'anchor' && r() < 0.3) {
          key = { name: 'return' };
        }

        const action = await controller.handleKey(key);
        expect(action).toBe('continue');

        const ctx = `session=${session} step=${step} key=${JSON.stringify(key)} phase=${engine.state.phase} mode=${controller.ui.inputMode.kind}`;
        assertControllerInvariants(controller, ctx);

        // Render every 3rd step (and always at narrow/normal viewport) to guarantee render never crashes or overflows
        if (step % 3 === 0) {
          const vp = pick(r, [
            { cols: 20, rows: 10 },
            { cols: 50, rows: 18 },
            { cols: 100, rows: 30 },
          ]);
          const frame = renderTui(
            engine.state,
            controller.ui,
            controller.getTimeline(),
            controller.getNow(),
            engine.canUndo,
            engine.canRedo,
            vp,
            controller.settings.keybindings,
            controller.timeOptions,
          );
          assertRenderedFrameInvariants(frame, vp, ctx);
        }
      }

      await engine.flush();
    }
  });

  it('6. fuzzes adversarial pastes, control-char injection, prototype-named folders in Load-File tree, external-note actions, and mid-prompt reloads', async () => {
    const repo = new InMemoryFuzzRepo();
    repo.dirs.set('/virtual-ws', [
      { name: 'toString', path: 'toString', kind: 'dir' },
      { name: 'constructor', path: 'constructor', kind: 'dir' },
      { name: 'valueOf', path: 'valueOf', kind: 'dir' },
      { name: 'plan.md', path: 'plan.md', kind: 'file', mtimeMs: 1 },
    ]);
    repo.dirs.set('/virtual-ws/toString', [
      { name: 'inside-tostring.md', path: 'toString/inside-tostring.md', kind: 'file', mtimeMs: 2 },
    ]);
    repo.dirs.set('/virtual-ws/constructor', [
      { name: 'inside-ctor.md', path: 'constructor/inside-ctor.md', kind: 'file', mtimeMs: 3 },
    ]);
    repo.files.set('toString/inside-tostring.md', '# From toString\n\n- [ ] Loaded From Proto Dir\n');

    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(
      engine,
      '/virtual-ws',
      () => new Date(2026, 11, 6, 10, 0),
      {
        onReadMarkdownFile: (p) => repo.readMarkdownFile(p),
        onWriteMarkdownFile: (p, c) => repo.writeMarkdownFile(p, c),
        onListMarkdownFiles: async () => ['plan.md', 'toString/inside-tostring.md'],
        onListDirectoryEntries: async (dir) => repo.dirs.get(dir) ?? [],
      },
    );

    // A) Adversarial paste into Brain Dump: control chars / newlines / ANSI escapes must be stripped or rejected
    await controller.handleKey({ sequence: 'Hello\nWorld\r\x1b[31mEvil\x00End\x7f' });
    expect(/[\x00-\x1f\x7f-\x9f]/.test(controller.ui.dumpBuffer)).toBe(false);
    await controller.handleKey({ name: 'return' });
    for (const task of Object.values(engine.state.tasks)) {
      expect(/[\x00-\x1f\x7f-\x9f]/.test(task.title)).toBe(false);
    }

    // B) Load-File Tree mode expanding a directory literally named `toString` and `constructor`
    await controller.handleKey({ name: 'escape' }); // dump normal
    await controller.handleKey({ sequence: '3' }); // agenda
    await controller.handleKey({ sequence: 'F' }); // open load-file
    expect(controller.ui.inputMode.kind).toBe('load-file');
    await controller.handleKey({ name: 't', ctrl: true }); // switch to tree mode
    if (controller.ui.inputMode.kind === 'load-file') {
      const viewBefore = resolveLoadFilePickerView(controller.ui.inputMode);
      expect(viewBefore.activeKind).toBe('tree');
      if (viewBefore.activeKind === 'tree') {
        const toStringIdx = viewBefore.treeRows.findIndex(
          (row) => row.kind === 'dir' && row.path === 'toString',
        );
        expect(toStringIdx).toBeGreaterThan(-1);
        controller.ui.inputMode = {
          ...controller.ui.inputMode,
          selectedMatchIndex: toStringIdx,
        };
      }
    }
    await controller.handleKey({ name: 'right' }); // expand `toString/` directory!
    expect(controller.ui.inputMode.kind).toBe('load-file');
    if (controller.ui.inputMode.kind === 'load-file') {
      const viewAfter = resolveLoadFilePickerView(controller.ui.inputMode);
      expect(viewAfter.activeKind).toBe('tree');
      if (viewAfter.activeKind === 'tree') {
        expect(viewAfter.treeRows.some((row) => row.path === 'toString/inside-tostring.md')).toBe(
          true,
        );
      }
    }
    await controller.handleKey({ name: 'escape' });

    // C) Read-only external note in Agenda: EVERY single Agenda action must handle it gracefully without throwing
    const extTask = await engine.addExternalNote('/external/readonly.md', {
      title: 'External Note',
      placement: { target: 'now-after', afterTaskId: null },
      timestamp: new Date(2026, 11, 6, 10, 5),
    });
    const extIdx = controller.getTimeline().findIndex((s) => s.kind === 'task' && s.task.id === extTask.id);
    expect(extIdx).toBeGreaterThan(-1);
    controller.ui.selectedIndex = extIdx;

    // Attempting to open external task as sub-agenda, ungroup, step duration, toggle stone, rename, mark done, etc.
    for (const key of [
      { sequence: 'o' }, // openSubAgenda -> info status, must NOT push onto subAgendaStack
      { sequence: 'P' }, // ungroup external parent -> error/info status, must not throw
      { sequence: '+' },
      { sequence: '-' },
      { sequence: 's' },
      { sequence: 's' },
      { sequence: 'i' },
      { sequence: 'i' },
      { sequence: 'x' },
      { sequence: 'x' },
    ] as KeyEvent[]) {
      await expect(controller.handleKey(key)).resolves.toBe('continue');
      assertControllerInvariants(controller, `external-key=${JSON.stringify(key)}`);
    }
    expect(controller.ui.subAgendaStack).toEqual([]);

    // D) Mid-prompt external deletion + reconcileUiAfterReload
    const tempTask = await engine.insertThought(
      'Ephemeral Target',
      { target: 'now-after', afterTaskId: null },
      new Date(2026, 11, 6, 10, 10),
    );
    controller.ui.inputMode = {
      kind: 'rename',
      taskId: tempTask.id,
      buffer: 'New Name',
      cursor: 8,
    };
    repo.tasks.delete(tempTask.id);
    if (repo.meta) {
      repo.meta.nowOrder = repo.meta.nowOrder.filter((id) => id !== tempTask.id);
    }
    const { changed } = await engine.reload();
    controller.reconcileUiAfterReload(changed);
    expect(controller.ui.inputMode.kind).toBe('none');
    assertControllerInvariants(controller, 'post-reload-reconcile');
  });

  it('7. fuzzes Undo/Redo, Sub-Agenda stack hygiene, Arrange mode reset, and Later search-clear parity', async () => {
    const r = rng(15307);
    const repo = new InMemoryFuzzRepo();
    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(engine, '/virtual-ws', () => new Date(2026, 11, 6, 11, 0));

    // Capture in dump, finish to triage, accept to agenda
    await controller.handleKey({ sequence: 'Parent A' });
    await controller.handleKey({ name: 'return' });
    await controller.handleKey({ sequence: 'done' });
    await controller.handleKey({ name: 'return' });
    await controller.handleKey({ sequence: 'A' });
    expect(engine.state.phase).toBe('agenda');

    const parentId = engine.state.nowOrder[0]!;
    // Enter arrange mode, open sub-agenda, add child, then Undo back into triage/dump!
    await controller.handleKey({ sequence: 'M' });
    expect(controller.ui.arrangeMode).toBe(true);
    await controller.openTaskAsSubAgenda(parentId);
    expect(controller.ui.subAgendaStack).toEqual([parentId]);

    // Undo all the way back to dump
    for (let i = 0; i < 10 && engine.canUndo; i++) {
      await controller.handleKey({ sequence: 'u' });
      assertControllerInvariants(controller, `undo-step-${i}`);
    }
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.arrangeMode).toBe(false);
    expect(controller.ui.subAgendaStack).toEqual([]);

    // Opening Later from Dump Normal and Triage must clear stale searchQuery identically to Agenda
    controller.ui.searchQuery = 'stale-query';
    controller.ui.dumpEditing = false;
    await controller.handleKey({ sequence: 'L' });
    expect(controller.ui.showLater).toBe(true);
    expect(controller.ui.searchQuery).toBe('');
    await controller.handleKey({ sequence: 'L' }); // close later

    // Switch to triage, set searchQuery, open Later -> cleared
    await controller.handleKey({ sequence: '2' });
    controller.ui.searchQuery = 'another-stale';
    await controller.handleKey({ sequence: 'L' });
    expect(controller.ui.showLater).toBe(true);
    expect(controller.ui.searchQuery).toBe('');

    // Randomized Undo/Redo storm
    for (let i = 0; i < 40; i++) {
      await controller.handleKey(r() < 0.5 ? { sequence: 'u' } : { name: 'r', ctrl: true });
      assertControllerInvariants(controller, `undo-redo-storm-${i}`);
    }
  });

  it('8. fuzzes runTuiApp lifecycle with fake TTY streams (missing setRawMode, hostile tickMs, resizes, Ctrl+L, external writes, clean exit)', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-tui-app-fuzz-'));
    try {
      const variants = [
        { hasSetRawMode: true, tickMs: 0, cols: 20, rows: 6 },
        { hasSetRawMode: false, tickMs: Number.NaN, cols: 80, rows: 24 },
        { hasSetRawMode: true, tickMs: -50, cols: 120, rows: 35 },
        { hasSetRawMode: true, tickMs: Number.POSITIVE_INFINITY, cols: 10, rows: 2 },
      ];

      for (let idx = 0; idx < variants.length; idx++) {
        const v = variants[idx]!;
        const stdin = new PassThrough() as PassThrough & {
          isTTY: boolean;
          setRawMode?: (mode: boolean) => void;
        };
        const stdout = new PassThrough() as PassThrough & {
          isTTY: boolean;
          columns: number;
          rows: number;
        };
        stdin.isTTY = true;
        const rawModes: boolean[] = [];
        if (v.hasSetRawMode) {
          stdin.setRawMode = (mode: boolean) => {
            rawModes.push(mode);
          };
        }
        stdout.isTTY = true;
        stdout.columns = v.cols;
        stdout.rows = v.rows;

        let output = '';
        stdout.on('data', (chunk) => {
          output += chunk.toString('utf8');
        });

        const beforeSigintListeners = process.listenerCount('SIGINT');
        const appPromise = runTuiApp({
          workspaceDir: tempDir,
          stdin: stdin as unknown as NodeJS.ReadStream,
          stdout: stdout as unknown as NodeJS.WriteStream,
          tickMs: v.tickMs,
        });

        // Allow async PersistentEngine.open + initial draw to settle
        await new Promise((res) => setTimeout(res, 60));

        // Drive typing, resize, Ctrl+L, and clean quit
        stdin.write(`Task from variant ${idx}\r`);
        stdout.columns = 42;
        stdout.rows = 12;
        stdout.emit('resize');
        stdin.write('\x0c'); // Ctrl+L redraw
        await new Promise((res) => setTimeout(res, 30));
        stdin.write('\x03'); // Ctrl+C clean exit

        await appPromise;

        expect(output).toContain('\x1b[?1049h');
        expect(output).toContain('\x1b[?1049l');
        if (v.hasSetRawMode) {
          expect(rawModes[0]).toBe(true);
          expect(rawModes[rawModes.length - 1]).toBe(false);
        }
        expect(process.listenerCount('SIGINT')).toBe(beforeSigintListeners);
      }

      // Cold reopen from disk must find all 4 captured tasks with 0 warnings
      const repo = new FsTaskRepository(tempDir);
      const { tasks, warnings } = await repo.loadTasks();
      expect(warnings).toEqual([]);
      expect(tasks.length).toBe(4);
      const titles = tasks.map((t) => t.title);
      expect(titles).toContain('Task from variant 0');
      expect(titles).toContain('Task from variant 3');
      const metaRaw = await readFile(join(tempDir, 'stream-and-stones.md'), 'utf8');
      expect(metaRaw).toContain('task-from-variant-0');
      expect(metaRaw).toContain('task-from-variant-3');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('9. fuzzes CLI edge cases (empty --init-settings target, directory-shadowed --input stem, null-JSON --config, hostile flags)', async () => {
    const cliPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist/tui/cli.js');
    const runCli = (
      args: string[],
      opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
    ): Promise<{ code: number | null; stdout: string; stderr: string }> =>
      new Promise((done) => {
        const child = spawn(process.execPath, [cliPath, ...args], {
          cwd: opts.cwd,
          env: { ...process.env, ...opts.env },
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (c) => {
          stdout += c.toString();
        });
        child.stderr.on('data', (c) => {
          stderr += c.toString();
        });
        child.on('close', (code) => done({ code, stdout, stderr }));
      });

    const tempDir = await mkdtemp(join(tmpdir(), 'sns-tui-cli-fuzz-'));
    try {
      const xdgDir = join(tempDir, 'xdg');
      const cwdDir = join(tempDir, 'cwd');
      const wsDir = join(tempDir, 'ws');
      await mkdir(join(cwdDir, 'notes'), { recursive: true }); // directory shadowing stem "notes" in cwd!
      await mkdir(wsDir, { recursive: true });
      await writeFile(join(wsDir, 'notes.md'), '# Notes\n\n- [ ] Workspace Notes Task\n', 'utf8');

      // 1. --init-settings "" must fall back to default user settings path instead of EISDIR on cwd
      const initRes = await runCli(['--init-settings', ''], {
        cwd: cwdDir,
        env: { XDG_CONFIG_HOME: xdgDir },
      });
      expect(initRes.code).toBe(0);
      expect(initRes.stdout).toContain(join(xdgDir, 'stream-and-stones', 'settings.json'));

      // 2. --input notes with cwd/notes/ (a directory!) must fall through to wsDir/notes.md cleanly
      const inputRes = await runCli([wsDir, '--input', 'notes', '--dump-timeline'], {
        cwd: cwdDir,
        env: { XDG_CONFIG_HOME: xdgDir },
      });
      expect(inputRes.code).toBe(0);
      expect(inputRes.stdout).toContain('Workspace Notes Task');

      // 3. --config pointing to existing file containing JSON `null` must succeed with defaults
      const nullCfg = join(tempDir, 'null.json');
      await writeFile(nullCfg, 'null', 'utf8');
      const cfgRes = await runCli([wsDir, '--config', nullCfg, '--show-settings'], {
        cwd: cwdDir,
      });
      expect(cfgRes.code).toBe(0);
      const parsedCfg = JSON.parse(cfgRes.stdout);
      expect(parsedCfg.sourcePath).toBe(nullCfg);
      expect(parsedCfg.settings.defaultDurationMinutes).toBe(30);

      // 4. Hostile/empty flag combinations must exit cleanly with code 1 and clear stderr
      for (const badArgs of [
        [wsDir, '--add', '   '],
        [wsDir, '--input', ''],
        [wsDir, '--phase', 'invalid'],
        [wsDir, '--export-agenda', ''],
        [wsDir, '--config', ''],
        [wsDir, '--unknown-xyz'],
      ]) {
        const badRes = await runCli(badArgs, { cwd: cwdDir });
        expect(badRes.code, `args=${JSON.stringify(badArgs)}`).toBe(1);
        expect(badRes.stderr.length).toBeGreaterThan(0);
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('10. verifies scroll-window selection visibility, long custom keybindings at cols=20, and Dump cursor visibility on tiny terminals', () => {
    const r = rng(15310);
    const now = new Date(2026, 11, 6, 10, 0, 0, 0);

    // Long custom keybindings must never cause width overflow even at minimum cols=20
    const longKeybindings = {
      ...DEFAULT_KEYBINDINGS,
      'phase.dump': ['Ctrl+Shift+PageUp'],
      'phase.triage': ['Ctrl+Shift+PageDown'],
      'phase.agenda': ['Ctrl+Shift+Backspace'],
      'subAgenda.back': ['Ctrl+Shift+Backspace'],
      'drawer.later': ['Alt+Shift+Delete'],
      'overlay.help': ['Ctrl+Alt+F12'],
    };

    // Scroll-window pointer visibility across varying list sizes, selected indices, and viewports
    for (const total of [1, 2, 3, 5, 12, 30]) {
      const tasks: Record<string, TaskNode> = {};
      const nowOrder: string[] = [];
      const slots: TimelineSlot[] = [];
      for (let i = 0; i < total; i++) {
        const id = `task-${i}`;
        const t: TaskNode = {
          id,
          title: i % 3 === 0 ? `日本語タイトル_${i}_`.repeat(4) : `Agenda item #${i}`,
          status: 'todo',
          anchored: false,
          duration: 15,
          links: [],
        };
        tasks[id] = t;
        nowOrder.push(id);
        slots.push({
          kind: 'task',
          task: t,
          start: new Date(now.getTime() + i * 15 * 60_000),
          end: new Date(now.getTime() + (i + 1) * 15 * 60_000),
          durationMinutes: 15,
          isGhost: false,
          isPast: false,
          isCurrent: i === 0,
        });
      }
      const state: EngineState = {
        tasks,
        nowOrder,
        laterOrder: [...nowOrder],
        triageQueue: [],
        phase: 'agenda',
        workspaceMetaExists: true,
        warnings: [],
      };

      for (const rows of [8, 12, 20]) {
        const cols = pick(r, [20, 40, 80]);
        for (const selectedIndex of [0, Math.floor(total / 2), total - 1]) {
          const ui = createInitialUiState('/ws');
          ui.selectedIndex = selectedIndex;
          const frame = renderTui(state, ui, slots, now, true, true, { cols, rows }, longKeybindings);
          assertRenderedFrameInvariants(frame, { cols, rows }, `scroll total=${total} idx=${selectedIndex} cols=${cols} rows=${rows}`);
          expect(stripAnsi(frame), `selected pointer missing for total=${total} idx=${selectedIndex}`).toContain('▸');

          // Also check Later drawer scroll visibility
          ui.showLater = true;
          ui.laterSelectedIndex = selectedIndex;
          const laterFrame = renderTui(state, ui, slots, now, true, true, { cols, rows }, longKeybindings);
          assertRenderedFrameInvariants(laterFrame, { cols, rows }, `later-scroll total=${total} idx=${selectedIndex}`);
          expect(stripAnsi(laterFrame)).toContain('▸');
        }
      }
    }

    // Brain Dump cursor stays visible even when a very long thought wraps past bodyBudget on a short terminal
    const dumpState: EngineState = {
      tasks: {},
      nowOrder: [],
      laterOrder: [],
      triageQueue: [],
      phase: 'dump',
      workspaceMetaExists: true,
      warnings: [],
    };
    const dumpUi = createInitialUiState('/ws');
    dumpUi.dumpEditing = true;
    dumpUi.dumpBuffer = 'word '.repeat(60) + 'TAILMARKER';
    dumpUi.dumpCursor = dumpUi.dumpBuffer.length;
    const shortDumpFrame = renderTui(dumpState, dumpUi, [], now, false, false, { cols: 40, rows: 9 });
    assertRenderedFrameInvariants(shortDumpFrame, { cols: 40, rows: 9 }, 'short-dump-cursor');
    expect(stripAnsi(shortDumpFrame)).toContain('TAILMARKER');
    expect(shortDumpFrame).toContain('\x1b[7m'); // inverse cursor visible
  });
});
