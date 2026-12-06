import { describe, expect, it, vi } from 'vitest';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import {
  AGENDA_EXPORT_FRONTMATTER_TYPE,
  AGENDA_HISTORY_FILENAME,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  LEGACY_WORKSPACE_META_FILENAME,
  SUPPORTED_LOCALES,
  WORKSPACE_META_FILENAME,
  createInitialState,
  extractWorkspaceMeta,
  parseTaskMarkdown,
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  type TaskNode,
  type WorkflowPhase,
} from '../../src/core/index.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  MAX_SWIPE_THRESHOLD_PX,
  MAX_TICK_INTERVAL_MS,
  MIN_SWIPE_THRESHOLD_PX,
  MIN_TICK_INTERVAL_MS,
  ObsidianVaultRepository,
  ObsidianViewModel,
  StreamAndStonesPluginController,
  VaultSyncController,
  computeNextTickDelayMs,
  formatMobileBenchmarkMarkdown,
  isDirectChildInFolder,
  isolateFromObsidianSync,
  joinVaultPath,
  normalizeVaultFolder,
  resolveSwipeDecision,
  runMobileBenchmark,
  sanitizeObsidianSettings,
  sortMarkdownFilesForLoadPicker,
  type ObsidianDataAdapter,
  type ObsidianEventRef,
  type ObsidianPluginSettings,
  type ObsidianTAbstractFile,
  type ObsidianTFile,
  type ObsidianVault,
} from '../../src/obsidian/index.js';

// Deterministic Mulberry32 PRNG
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

const HOSTILE_TITLES = [
  'Simple Task',
  'Task [[with|alias]] & brackets ]]]',
  'Title: with: colons: #hash',
  '日本語タスク 🚀 Café naïve',
  '--- frontmatter-like',
  'Quote "double" & \'single\' \\slash',
  'toString',
  'constructor',
  'valueOf',
  'hasOwnProperty',
  '__proto__',
  'Very long title ' + 'x'.repeat(110),
  '[WIP] Ship release',
] as const;

const PROTO_KEYS = [
  'toString',
  'constructor',
  'valueOf',
  'hasOwnProperty',
  '__proto__',
  'prototype',
] as const;

interface StoredFile {
  content: string;
  mtime: number;
  size: number;
}

interface ListenerEntry {
  readonly id: number;
  readonly name: 'create' | 'modify' | 'delete' | 'rename';
  readonly callback: (...args: any[]) => void;
}

/**
 * Full-featured in-memory ObsidianVault mock supporting:
 * - mtime/size stats (for stat-gated O(1) reloads & echo guards)
 * - async jitter & fault injection (for race & IO atomicity fuzzing)
 * - delayed self-write echoes (simulating real Obsidian mobile/desktop watcher lag)
 * - both `vault.read` and `vault.cachedRead`
 */
class FuzzObsidianVault implements ObsidianVault {
  public readonly files = new Map<string, StoredFile>();
  public readonly folders = new Set<string>();
  public readonly adapterOnlyFiles = new Map<string, string>();
  private listeners: ListenerEntry[] = [];
  private nextRefId = 1;
  private mtimeClock = 10_000;
  public readCount = 0;
  public failNextWrite = false;
  public failNextDelete = false;
  public ioDelayMs = 0;
  public emitDelayedSelfEchoMs = 0;
  public leadingSlashPaths = false;

  public readonly adapter: ObsidianDataAdapter = {
    exists: async (normalizedPath: string): Promise<boolean> => {
      await this.maybeDelay();
      return this.adapterOnlyFiles.has(normalizedPath) || this.files.has(normalizedPath);
    },
    read: async (normalizedPath: string): Promise<string> => {
      await this.maybeDelay();
      const raw = this.adapterOnlyFiles.get(normalizedPath) ?? this.files.get(normalizedPath)?.content;
      if (raw === undefined) {
        throw new Error(`ENOENT: ${normalizedPath}`);
      }
      return raw;
    },
    write: async (normalizedPath: string, data: string): Promise<void> => {
      await this.maybeDelay();
      if (this.failNextWrite) {
        this.failNextWrite = false;
        throw new Error(`EIO: adapter write failed for ${normalizedPath}`);
      }
      this.mtimeClock += 10;
      const existed = this.files.has(normalizedPath) || this.adapterOnlyFiles.has(normalizedPath);
      this.adapterOnlyFiles.set(normalizedPath, data);
      if (normalizedPath.toLowerCase().endsWith('.md')) {
        this.files.set(normalizedPath, {
          content: data,
          mtime: this.mtimeClock,
          size: Buffer.byteLength(data, 'utf8'),
        });
        const tfile = this.makeTFile(normalizedPath);
        this.emit(existed ? 'modify' : 'create', tfile);
        if (this.emitDelayedSelfEchoMs > 0) {
          setTimeout(() => {
            if (this.files.has(normalizedPath)) {
              this.emit('modify', this.makeTFile(normalizedPath));
            }
          }, this.emitDelayedSelfEchoMs);
        }
      }
    },
    remove: async (normalizedPath: string): Promise<void> => {
      await this.maybeDelay();
      this.adapterOnlyFiles.delete(normalizedPath);
      this.files.delete(normalizedPath);
    },
    rmdir: async (normalizedPath: string, recursive?: boolean): Promise<void> => {
      await this.maybeDelay();
      if (recursive) {
        const prefix = `${normalizedPath.replace(/^\/+|\/+$/g, '')}/`;
        for (const p of [...this.files.keys()]) {
          if (p.startsWith(prefix)) this.files.delete(p);
        }
        for (const p of [...this.adapterOnlyFiles.keys()]) {
          if (p.startsWith(prefix)) this.adapterOnlyFiles.delete(p);
        }
        for (const f of [...this.folders]) {
          if (f === normalizedPath || f.startsWith(prefix)) this.folders.delete(f);
        }
      } else {
        this.folders.delete(normalizedPath);
      }
    },
  };

  private async maybeDelay(): Promise<void> {
    if (this.ioDelayMs > 0) {
      await new Promise((r) => setTimeout(r, this.ioDelayMs));
    }
  }

  private makeTFile(path: string): ObsidianTFile {
    const stored = this.files.get(path);
    const outPath = this.leadingSlashPaths && !path.startsWith('/') ? `/${path}` : path;
    const clean = path.replace(/^\/+/, '');
    const name = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
    const dotIdx = name.lastIndexOf('.');
    const extension = dotIdx === -1 ? '' : name.slice(dotIdx + 1);
    const basename = dotIdx === -1 ? name : name.slice(0, dotIdx);
    return {
      path: outPath,
      name,
      extension,
      basename,
      stat: stored ? { mtime: stored.mtime, size: stored.size } : undefined,
    };
  }

  public emit(name: 'create' | 'modify' | 'delete', file: ObsidianTAbstractFile): void {
    for (const entry of [...this.listeners]) {
      if (entry.name === name) {
        entry.callback(file);
      }
    }
  }

  public emitRename(file: ObsidianTAbstractFile, oldPath: string): void {
    for (const entry of [...this.listeners]) {
      if (entry.name === 'rename') {
        entry.callback(file, oldPath);
      }
    }
  }

  public setExternalFile(path: string, content: string, emitEvent: 'create' | 'modify' | null = 'modify'): void {
    const clean = path.replace(/^\/+/, '');
    const existed = this.files.has(clean);
    this.mtimeClock += 17;
    this.files.set(clean, {
      content,
      mtime: this.mtimeClock,
      size: Buffer.byteLength(content, 'utf8'),
    });
    if (this.adapterOnlyFiles.has(clean)) {
      this.adapterOnlyFiles.set(clean, content);
    }
    if (emitEvent !== null) {
      this.emit(existed ? 'modify' : 'create', this.makeTFile(clean));
    }
  }

  public deleteExternalFile(path: string, emitEvent = true): void {
    const clean = path.replace(/^\/+/, '');
    const tfile = this.makeTFile(clean);
    this.files.delete(clean);
    this.adapterOnlyFiles.delete(clean);
    if (emitEvent) {
      this.emit('delete', tfile);
    }
  }

  public renameExternalFile(oldPath: string, newPath: string, emitEvent = true): void {
    const cleanOld = oldPath.replace(/^\/+/, '');
    const cleanNew = newPath.replace(/^\/+/, '');
    const stored = this.files.get(cleanOld);
    if (!stored) return;
    this.files.delete(cleanOld);
    this.mtimeClock += 11;
    this.files.set(cleanNew, {
      content: stored.content,
      mtime: this.mtimeClock,
      size: stored.size,
    });
    if (emitEvent) {
      this.emitRename(this.makeTFile(cleanNew), cleanOld);
    }
  }

  getMarkdownFiles(): ObsidianTFile[] {
    const result: ObsidianTFile[] = [];
    for (const path of this.files.keys()) {
      if (path.toLowerCase().endsWith('.md')) {
        result.push(this.makeTFile(path));
      }
    }
    return result;
  }

  getAbstractFileByPath(path: string): ObsidianTAbstractFile | null {
    const clean = path.replace(/^\/+/, '');
    if (this.files.has(clean)) {
      return this.makeTFile(clean);
    }
    if (this.folders.has(clean)) {
      const name = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
      return { path: clean, name };
    }
    return null;
  }

  async read(file: ObsidianTFile): Promise<string> {
    await this.maybeDelay();
    this.readCount++;
    const clean = file.path.replace(/^\/+/, '');
    const stored = this.files.get(clean);
    if (!stored) {
      throw new Error(`File not found: ${file.path}`);
    }
    return stored.content;
  }

  async cachedRead(file: ObsidianTFile): Promise<string> {
    return this.read(file);
  }

  async create(path: string, data: string): Promise<ObsidianTFile> {
    await this.maybeDelay();
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error(`EIO: create failed for ${path}`);
    }
    const clean = path.replace(/^\/+/, '');
    this.mtimeClock += 13;
    this.files.set(clean, {
      content: data,
      mtime: this.mtimeClock,
      size: Buffer.byteLength(data, 'utf8'),
    });
    const tfile = this.makeTFile(clean);
    this.emit('create', tfile);
    if (this.emitDelayedSelfEchoMs > 0) {
      setTimeout(() => {
        if (this.files.has(clean)) {
          this.emit('modify', this.makeTFile(clean));
        }
      }, this.emitDelayedSelfEchoMs);
    }
    return tfile;
  }

  async modify(file: ObsidianTFile, data: string): Promise<void> {
    await this.maybeDelay();
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error(`EIO: modify failed for ${file.path}`);
    }
    const clean = file.path.replace(/^\/+/, '');
    this.mtimeClock += 13;
    this.files.set(clean, {
      content: data,
      mtime: this.mtimeClock,
      size: Buffer.byteLength(data, 'utf8'),
    });
    const updated = this.makeTFile(clean);
    this.emit('modify', updated);
    if (this.emitDelayedSelfEchoMs > 0) {
      setTimeout(() => {
        if (this.files.has(clean)) {
          this.emit('modify', this.makeTFile(clean));
        }
      }, this.emitDelayedSelfEchoMs);
    }
  }

  async delete(file: ObsidianTAbstractFile): Promise<void> {
    await this.maybeDelay();
    if (this.failNextDelete) {
      this.failNextDelete = false;
      throw new Error(`EIO: delete failed for ${file.path}`);
    }
    const clean = file.path.replace(/^\/+/, '');
    this.files.delete(clean);
    this.adapterOnlyFiles.delete(clean);
    this.folders.delete(clean);
    this.emit('delete', file);
  }

  async createFolder(path: string): Promise<void> {
    await this.maybeDelay();
    this.folders.add(path.replace(/^\/+/, ''));
  }

  on(
    name: 'create' | 'modify' | 'delete',
    callback: (file: ObsidianTAbstractFile) => void,
  ): ObsidianEventRef;
  on(
    name: 'rename',
    callback: (file: ObsidianTAbstractFile, oldPath: string) => void,
  ): ObsidianEventRef;
  on(
    name: 'create' | 'modify' | 'delete' | 'rename',
    callback: (...args: any[]) => void,
  ): ObsidianEventRef {
    const id = this.nextRefId++;
    this.listeners.push({ id, name, callback });
    return { id };
  }

  offref(ref: ObsidianEventRef): void {
    this.listeners = this.listeners.filter((e) => e.id !== ref.id);
  }

  get activeListenerCount(): number {
    return this.listeners.length;
  }
}

function makeTask(id: string, title = `Task ${id}`, extra: Partial<TaskNode> = {}): TaskNode {
  return {
    id,
    title,
    status: 'todo',
    duration: 30,
    anchored: false,
    links: [],
    body: `# ${title}\n`,
    ...extra,
  };
}

function assertViewModelInvariants(vm: ObsidianViewModel): void {
  const snap = vm.getSnapshot();
  const state = vm.engine.state;

  expect(snap.phase).toBe(state.phase);
  expect(Number.isFinite(snap.now.getTime())).toBe(true);
  expect(snap.nowFormatted).toMatch(/^\d{2}:\d{2}$/);
  expect(snap.triageCount).toBe(state.triageQueue.length);

  // Memoization idempotence: calling getSnapshot() again at same state/minute returns exact same reference
  const snap2 = vm.getSnapshot();
  expect(snap2).toBe(snap);

  // Sub-agenda invariants
  if (state.phase !== 'agenda') {
    expect(snap.subAgendaTrail).toEqual([]);
    expect(snap.activeSubAgendaParentId).toBeNull();
    expect(snap.arrangeMode).toBe(false);
    expect(snap.selectedTaskIds).toEqual([]);
  } else {
    for (const crumb of snap.subAgendaTrail) {
      expect(Object.prototype.hasOwnProperty.call(state.tasks, crumb.id)).toBe(true);
      expect(state.tasks[crumb.id]?.externalPath).toBeUndefined();
    }
    if (snap.subAgendaTrail.length > 0) {
      expect(snap.activeSubAgendaParentId).toBe(
        snap.subAgendaTrail[snap.subAgendaTrail.length - 1]!.id,
      );
    } else {
      expect(snap.activeSubAgendaParentId).toBeNull();
    }
  }

  // Visible timeline & hideDone invariants
  const visibleTaskIds = new Set<string>();
  for (const slot of snap.timeline) {
    expect(Number.isFinite(slot.start.getTime())).toBe(true);
    expect(Number.isFinite(slot.end.getTime())).toBe(true);
    expect(slot.end.getTime()).toBeGreaterThanOrEqual(slot.start.getTime());
    if (slot.kind === 'task') {
      visibleTaskIds.add(slot.task.id);
      if (snap.hideDone) {
        expect(slot.task.status).not.toBe('done');
      }
    }
  }

  // Every selectedTaskId must be unique and currently present in visible timeline
  expect(new Set(snap.selectedTaskIds).size).toBe(snap.selectedTaskIds.length);
  for (const id of snap.selectedTaskIds) {
    expect(visibleTaskIds.has(id)).toBe(true);
  }

  // Every triageCard & triageUpcoming & laterTask must be an own task
  if (snap.triageCard) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, snap.triageCard.id)).toBe(true);
  }
  for (const t of snap.triageUpcoming) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, t.id)).toBe(true);
  }
  for (const t of snap.laterTasks) {
    expect(Object.prototype.hasOwnProperty.call(state.tasks, t.id)).toBe(true);
    expect(t.status).toBe('todo');
  }
}

describe('Fuzz: src/obsidian/ headless layer (settings, picker, repo, sync, ViewModel, controller, benchmark)', () => {
  it('1. fuzzes sanitizeObsidianSettings, resolveSwipeDecision, computeNextTickDelayMs & sortMarkdownFilesForLoadPicker', () => {
    const rng = createRng(0x0b51_d1a1);

    // 1a. sanitizeObsidianSettings (250 hostile inputs)
    const hostileValues: unknown[] = [
      null,
      undefined,
      0,
      -1,
      NaN,
      Infinity,
      -Infinity,
      '',
      '   ',
      '///StreamAndStones///',
      '../escape',
      true,
      false,
      [],
      ['a', 1, null, ''],
      { tasksFolder: '///Tasks///', tickIntervalMs: NaN, swipeThresholdPx: Infinity },
      { tasksFolder: '   ', exportFolder: '///Out///', defaultDurationMinutes: -50 },
      { tickIntervalMs: 0, swipeThresholdPx: -20, locale: 'invalid', timeZone: 'Mars/Olympus' },
      { keybindings: { __proto__: ['x'], constructor: ['y'], 'nav.down': ['j', 123 as any] } },
      { mobile: { swipeThresholdPx: NaN, edgeGuardPx: -10 }, swipeThresholdPx: 999 },
      { quickAddScope: 'bogus', quickAddFolders: ['  /A/  ', '', 42 as any] },
    ];

    for (let i = 0; i < 250; i++) {
      const raw =
        i < hostileValues.length
          ? hostileValues[i]
          : {
              tasksFolder: pick(rng, ['', '///', '/Tasks/', 'A/B/C/', 123, null, undefined]),
              exportFolder: pick(rng, ['', '/Exports/', '///', null, undefined]),
              tickIntervalMs: pick(rng, [NaN, Infinity, -Infinity, -100, 0, 50, 5000, 999_999, '500']),
              swipeThresholdPx: pick(rng, [NaN, Infinity, -50, 0, 10, 72, 999, '72']),
              defaultDurationMinutes: pick(rng, [NaN, Infinity, -5, 0, 1, 30, 99999]),
              recordAgendaHistory: pick(rng, [true, false, 'yes', 1, null]),
              locale: pick(rng, [...SUPPORTED_LOCALES, 'fr', '', null, 42]),
              timeZone: pick(rng, ['local', 'UTC', 'America/New_York', 'Invalid/Zone', '', null]),
              mobile: pick(rng, [
                undefined,
                null,
                'bad',
                { swipeThresholdPx: pick(rng, [NaN, -1, 0, 40, 100, 500]) },
              ]),
            };

      const s = sanitizeObsidianSettings(raw);
      expect(typeof s.tasksFolder).toBe('string');
      expect(s.tasksFolder.startsWith('/')).toBe(false);
      expect(s.tasksFolder.endsWith('/')).toBe(false);
      expect(s.exportFolder.startsWith('/')).toBe(false);
      expect(s.exportFolder.endsWith('/')).toBe(false);
      expect(Number.isFinite(s.tickIntervalMs)).toBe(true);
      expect(s.tickIntervalMs).toBeGreaterThanOrEqual(MIN_TICK_INTERVAL_MS);
      expect(s.tickIntervalMs).toBeLessThanOrEqual(MAX_TICK_INTERVAL_MS);
      expect(Number.isFinite(s.swipeThresholdPx)).toBe(true);
      expect(s.swipeThresholdPx).toBeGreaterThanOrEqual(MIN_SWIPE_THRESHOLD_PX);
      expect(s.swipeThresholdPx).toBeLessThanOrEqual(MAX_SWIPE_THRESHOLD_PX);
      expect(s.swipeThresholdPx).toBe(s.mobile.swipeThresholdPx);
      expect(Number.isFinite(s.defaultDurationMinutes)).toBe(true);
      expect(s.defaultDurationMinutes).toBeGreaterThanOrEqual(1);
      expect(typeof s.recordAgendaHistory).toBe('boolean');
      expect(typeof s.locale).toBe('string');
      expect(s.locale.trim().length).toBeGreaterThan(0);
      expect(s.locale).toBe(s.locale.trim());
    }

    // 1b. resolveSwipeDecision (hostile deltaX / thresholdPx including <= 0, NaN, Infinity)
    const hostileNums = [NaN, Infinity, -Infinity, -500, -72, -1, -0, 0, 1, 72, 500];
    for (const deltaX of hostileNums) {
      for (const threshold of hostileNums) {
        const res = resolveSwipeDecision(deltaX, threshold);
        expect([null, 'now', 'later']).toContain(res);
        // Zero drag must NEVER commit a swipe regardless of hostile threshold!
        if (deltaX === 0 || Object.is(deltaX, -0) || Number.isNaN(deltaX)) {
          expect(res).toBeNull();
        }
        // Symmetry: finite non-zero deltaX with valid positive finite threshold
        if (Number.isFinite(deltaX) && Number.isFinite(threshold) && threshold > 0) {
          const opp = resolveSwipeDecision(-deltaX, threshold);
          if (res === 'now') expect(opp).toBe('later');
          if (res === 'later') expect(opp).toBe('now');
          if (res === null) expect(opp).toBeNull();
        }
      }
    }

    // 1c. computeNextTickDelayMs (Invalid Date, NaN, <= 0, Infinity, valid dates)
    const testDates = [
      new Date(NaN),
      new Date(2026, 10, 19, 9, 0, 0, 0),
      new Date(2026, 10, 19, 9, 0, 59, 999),
      new Date(2026, 10, 19, 23, 59, 30, 500),
      new Date(0),
    ];
    for (const dt of testDates) {
      for (const interval of [NaN, Infinity, -Infinity, -100, 0, 50, 5_000, 60_000, 120_000, 999_999]) {
        for (const align of [true, false]) {
          const delay = computeNextTickDelayMs(dt, interval, align);
          expect(Number.isFinite(delay)).toBe(true);
          expect(delay).toBeGreaterThanOrEqual(250);
          expect(delay).toBeLessThanOrEqual(MAX_TICK_INTERVAL_MS);
        }
      }
    }

    // 1d. sortMarkdownFilesForLoadPicker (hostile mtimes: NaN, Infinity, undefined, duplicates, internal files)
    for (let trial = 0; trial < 40; trial++) {
      const count = randInt(rng, 0, 30);
      const files: ObsidianTFile[] = [];
      for (let i = 0; i < count; i++) {
        const kind = randInt(rng, 0, 5);
        const name =
          kind === 0
            ? WORKSPACE_META_FILENAME
            : kind === 1
              ? AGENDA_HISTORY_FILENAME
              : kind === 2
                ? 'STREAM-AND-STONES.MD'
                : kind === 3
                  ? `agenda-2026-11-${String(randInt(rng, 1, 28)).padStart(2, '0')}-${i}.md`
                  : kind === 4
                    ? `Agenda-Upper-${i}.md`
                    : `note-${randInt(rng, 0, 5)}-${i}.md`;
        const folder = pick(rng, ['', 'Tasks/', 'Archive/2026/']);
        const mtime = pick(rng, [undefined, 0, 1000, 2000, -50, NaN, Infinity, -Infinity]);
        files.push({
          path: `${folder}${name}`,
          name,
          extension: 'md',
          basename: name.replace(/\.md$/i, ''),
          stat: mtime === undefined ? undefined : { mtime, size: 42 },
        });
      }

      const sorted1 = sortMarkdownFilesForLoadPicker(files);
      // Permutation invariance: shuffling input must produce the exact same sorted order!
      const shuffled = [...files];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = randInt(rng, 0, i);
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      const sorted2 = sortMarkdownFilesForLoadPicker(shuffled);

      expect(sorted1.map((f) => f.path)).toEqual(sorted2.map((f) => f.path));

      // No internal workspace meta or history files may appear
      for (const f of sorted1) {
        const lower = f.name.toLowerCase();
        expect(lower).not.toBe(WORKSPACE_META_FILENAME);
        expect(lower).not.toBe(AGENDA_HISTORY_FILENAME);
      }

      // All agenda-* files strictly precede non-agenda files
      let seenNonAgenda = false;
      for (const f of sorted1) {
        const isAgenda = /^agenda-/i.test(f.basename || f.name);
        if (!isAgenda) {
          seenNonAgenda = true;
        } else {
          expect(seenNonAgenda).toBe(false);
        }
      }
    }
  });

  it('2. fuzzes vault path helpers, hostile task IDs, path-traversal/reserved-ID guards & cache isolation', async () => {
    const rng = createRng(0x0b51_d1a2);

    // 2a. Path helper invariants
    expect(isDirectChildInFolder('', '')).toBe(false);
    expect(isDirectChildInFolder('/', '')).toBe(false);
    expect(isDirectChildInFolder('///', '')).toBe(false);
    expect(isDirectChildInFolder('Tasks/', 'Tasks')).toBe(false);
    expect(isDirectChildInFolder('Tasks/sub/a.md', 'Tasks')).toBe(false);
    expect(isDirectChildInFolder('Tasks/a.md', 'Tasks')).toBe(true);
    expect(isDirectChildInFolder('/Tasks/a.md', '/Tasks/')).toBe(true);
    expect(joinVaultPath('Tasks', '/note.md')).toBe('Tasks/note.md');
    expect(joinVaultPath('', '/note.md')).toBe('note.md');
    expect(normalizeVaultFolder('  ///A/B///  ')).toBe('A/B');

    // 2b. Hostile task IDs must NEVER write outside tasksFolder or clobber reserved files
    for (const folder of ['', 'StreamAndStones', 'Nested/Vault/Tasks']) {
      const vault = new FuzzObsidianVault();
      const repo = new ObsidianVaultRepository(vault, folder);
      const metaPath = repo.getMetaPath();
      const historyPath = repo.getHistoryPath();
      vault.setExternalFile(metaPath, serializeWorkspaceMetaMarkdown({ phase: 'agenda', triageQueue: [], nowOrder: [], laterOrder: [] }), null);
      vault.setExternalFile(historyPath, '---\ntype: stream-and-stones-agenda-history\n---\n# History\n', null);
      vault.setExternalFile('outside-secret.md', '# Secret', null);

      const hostileIds = [
        '',
        '   ',
        '../outside-secret',
        '..\\outside-secret',
        'sub/nested',
        'sub\\nested',
        '.hidden',
        '.stream-and-stones.json',
        'stream-and-stones',
        'STREAM-AND-STONES',
        'agenda-history',
        'AGENDA-HISTORY',
        'bad\0id',
        ' leading-space',
        'trailing-space ',
        '..',
        '.',
      ];

      for (const badId of hostileIds) {
        await expect(repo.saveTask(makeTask(badId, 'Evil'))).rejects.toThrow();
        await expect(repo.deleteTask(badId)).rejects.toThrow();
      }

      // Verify untouched files
      expect(vault.files.get('outside-secret.md')?.content).toBe('# Secret');
      expect(vault.files.has(metaPath)).toBe(true);
      expect(vault.files.has(historyPath)).toBe(true);

      // Legitimately bound pre-existing file still saves/deletes safely
      const boundPath = joinVaultPath(folder, 'Custom Note.md');
      const task = makeTask('2026-11-19-0900-ok01-custom', 'Custom Note');
      repo.bindTaskFilePath(task.id, boundPath);
      await repo.saveTask(task);
      expect(vault.files.has(boundPath)).toBe(true);

      // Prototype-key IDs that are valid safe filenames must not crash
      for (const protoId of PROTO_KEYS) {
        const protoTask = makeTask(protoId, `Title ${protoId}`);
        await repo.saveTask(protoTask);
      }

      // 2c. parsedCache isolation: mutating returned TaskNodes must NEVER poison cached loads
      const loaded1 = await repo.loadTasks();
      expect(loaded1.tasks.length).toBeGreaterThan(0);
      for (const t of loaded1.tasks) {
        (t as any).title = 'MUTATED_BY_CALLER';
        (t.links as string[]).push('poisoned-link');
      }
      const loaded2 = await repo.loadTasks();
      for (const t of loaded2.tasks) {
        expect(t.title).not.toBe('MUTATED_BY_CALLER');
        expect(t.links).not.toContain('poisoned-link');
      }

      // Mutating a task passed into saveTask or cacheParsedTask must not poison cache
      const mutTask = makeTask('2026-11-19-0901-iso1-mut', 'Original Title');
      await repo.saveTask(mutTask);
      (mutTask as any).title = 'MUTATED_AFTER_SAVE';
      const loaded3 = await repo.loadTasks();
      const found = loaded3.tasks.find((t) => t.id === '2026-11-19-0901-iso1-mut');
      expect(found?.title).toBe('Original Title');
    }

    // 2d. IO-error atomicity in saveTask / deleteTask
    {
      const vault = new FuzzObsidianVault();
      const repo = new ObsidianVaultRepository(vault, 'Tasks');
      const t1 = makeTask('2026-11-19-0900-a001-one', 'Task One');
      await repo.saveTask(t1);
      expect(await repo.hasUnchangedCachedFiles(['Tasks/2026-11-19-0900-a001-one.md'])).toBe(true);

      // Failed saveTask on a new task must not leave stale idToPath or parsedCache
      vault.failNextWrite = true;
      const t2 = makeTask('2026-11-19-0900-a002-two', 'Task Two');
      await expect(repo.saveTask(t2)).rejects.toThrow(/EIO/);
      expect(vault.files.has('Tasks/2026-11-19-0900-a002-two.md')).toBe(false);
      expect(await repo.hasUnchangedCachedFiles(['Tasks/2026-11-19-0900-a002-two.md'])).toBe(false);

      // Failed deleteTask must NOT drop idToPath/parsedCache or mark recentSelfDeletes!
      vault.failNextDelete = true;
      await expect(repo.deleteTask(t1.id)).rejects.toThrow(/EIO/);
      expect(vault.files.has('Tasks/2026-11-19-0900-a001-one.md')).toBe(true);
      expect(repo.consumeRecentSelfDelete('Tasks/2026-11-19-0900-a001-one.md')).toBe(false);
      expect(await repo.hasUnchangedCachedFiles(['Tasks/2026-11-19-0900-a001-one.md'])).toBe(true);
    }

    // Keep rng used
    expect(rng()).toBeGreaterThanOrEqual(0);
  });

  it('3. fuzzes ObsidianVaultRepository read/writeMarkdownFile, cache coherence, leading-slash/uppercase .MD & consumeRecentSelfDelete', async () => {
    const rng = createRng(0x0b51_d1a3);

    for (const leadingSlash of [false, true]) {
      const vault = new FuzzObsidianVault();
      vault.leadingSlashPaths = leadingSlash;
      const repo = new ObsidianVaultRepository(vault, 'Tasks');

      // Plant files including uppercase .MD, meta, history, and nested notes
      const t1 = makeTask('2026-11-19-0900-u001-alpha', 'Alpha');
      await repo.saveTask(t1);
      vault.setExternalFile('Tasks/STREAM-AND-STONES.MD', serializeWorkspaceMetaMarkdown({ phase: 'agenda', triageQueue: [], nowOrder: [t1.id], laterOrder: [] }), null);
      vault.setExternalFile('Tasks/AGENDA-HISTORY.MD', '---\ntype: stream-and-stones-agenda-history\n---\n', null);
      vault.setExternalFile('Tasks/UPPER-NOTE.MD', serializeTaskMarkdown(makeTask('2026-11-19-0900-u002-upper', 'Upper')), null);
      vault.setExternalFile('Notes/sub/sibling.md', '# Sibling', null);
      vault.setExternalFile('Archive/Dup.md', '# Dup A', null);
      vault.setExternalFile('Zebra/Dup.md', '# Dup Z', null);

      // loadTasks must ignore case-insensitive meta/history even with leading slashes, and parse uppercase .MD task
      const loaded = await repo.loadTasks();
      expect(loaded.warnings).toEqual([]);
      expect(loaded.tasks.map((t) => t.id).sort()).toEqual([
        '2026-11-19-0900-u001-alpha',
        '2026-11-19-0900-u002-upper',
      ]);

      // Warm stat-gated second load must perform 0 additional reads
      const readsBefore = vault.readCount;
      const loadedWarm = await repo.loadTasks();
      expect(vault.readCount).toBe(readsBefore);
      expect(loadedWarm.tasks.length).toBe(2);

      // writeMarkdownFile with uppercase .MD must NOT produce .MD.md
      const writtenUpper = await repo.writeMarkdownFile(
        'Tasks/EXPORT.MD',
        `---\ntype: ${AGENDA_EXPORT_FRONTMATTER_TYPE}\n---\n# Export\n`,
      );
      expect(writtenUpper).toBe('Tasks/EXPORT.MD');
      expect(vault.files.has('Tasks/EXPORT.MD')).toBe(true);
      expect(vault.files.has('Tasks/EXPORT.MD.md')).toBe(false);
      expect(await repo.hasUnchangedCachedFiles([writtenUpper])).toBe(true);

      // writeMarkdownFile with workspace-meta markdown must stay cached (zero echo reload)
      const metaMd = serializeWorkspaceMetaMarkdown({ phase: 'agenda', triageQueue: [], nowOrder: [], laterOrder: [] });
      const writtenMetaBackup = await repo.writeMarkdownFile('Tasks/backup-meta.md', metaMd);
      expect(await repo.hasUnchangedCachedFiles([writtenMetaBackup])).toBe(true);

      // writeMarkdownFile rejects empty, trailing-slash, null-byte, or path-traversal paths
      for (const badPath of ['', '   ', '/', 'folder/', 'Tasks/../escape.md', 'a\0b.md']) {
        await expect(repo.writeMarkdownFile(badPath, '# Bad')).rejects.toThrow();
      }

      // readMarkdownFile handles ./ relative sibling from fromPath and deterministic basename tie-breaking
      const sib = await repo.readMarkdownFile('./sibling', 'Notes/sub/index.md');
      expect(sib.content).toBe('# Sibling');
      const dup = await repo.readMarkdownFile('Dup');
      expect(dup.vaultPath.replace(/^\/+/, '')).toBe('Archive/Dup.md');

      // consumeRecentSelfDelete handles NaN / negative clock skew safely
      await repo.deleteTask(t1.id);
      const t1Path = 'Tasks/2026-11-19-0900-u001-alpha.md';
      expect(repo.consumeRecentSelfDelete(t1Path, NaN)).toBe(false);
      await repo.saveTask(t1);
      await repo.deleteTask(t1.id);
      // Far past timestamp must NOT falsely match
      expect(repo.consumeRecentSelfDelete(t1Path, Date.now() - 60_000)).toBe(false);
      await repo.saveTask(t1);
      await repo.deleteTask(t1.id);
      // Normal immediate check returns true once and consumes
      expect(repo.consumeRecentSelfDelete(t1Path, Date.now())).toBe(true);
      expect(repo.consumeRecentSelfDelete(t1Path, Date.now())).toBe(false);
    }

    expect(rng()).toBeGreaterThanOrEqual(0);
  });

  it('4. fuzzes ObsidianViewModel stateful sessions (16 sessions x 90 ops) for strict invariants, Undo/Redo, sub-agendas & cold-reopen parity', async () => {
    const rng = createRng(0x0b51_d1a4);
    const phases: readonly WorkflowPhase[] = ['dump', 'triage', 'agenda'];

    for (let session = 0; session < 16; session++) {
      const vault = new FuzzObsidianVault();
      const folder = pick(rng, ['', 'StreamAndStones', 'Work/SnS']);
      let nowMs = new Date(2026, 10, 19, 9, 0, 0, 0).getTime();
      let idSeq = 0;

      const repo = new ObsidianVaultRepository(vault, folder);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () => `2026-11-19-0900-f${String(session).padStart(2, '0')}${String(++idSeq).padStart(3, '0')}`,
        metaDebounceMs: session % 2 === 0 ? 0 : 15,
        recordAgendaHistory: session % 3 === 0,
        locale: pick(rng, SUPPORTED_LOCALES),
        timeZone: pick(rng, ['local', 'UTC', 'Europe/Budapest', 'America/New_York']),
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => new Date(nowMs) });
      let listenerCalls = 0;
      const unsub = vm.subscribe(() => {
        listenerCalls++;
      });

      // Seed 2 external notes for Quick-Add tests
      vault.setExternalFile('External/doc-a.md', '# External Doc A\nSome notes', null);
      vault.setExternalFile('External/doc-b.md', '# External Doc B\nMore notes', null);

      for (let step = 0; step < 90; step++) {
        // Advance clock randomly 0..4 minutes
        if (rng() < 0.25) {
          nowMs += randInt(rng, 0, 4) * 60_000 + randInt(rng, 0, 59_000);
        }

        const state = engine.state;
        const allIds = Object.keys(state.tasks);
        const snap = vm.getSnapshot();
        const visibleTaskIds = snap.timeline
          .filter((s) => s.kind === 'task')
          .map((s) => s.task.id);
        const ghostSlots = snap.timeline.filter((s) => s.kind === 'ghost');

        const op = randInt(rng, 0, 27);
        try {
          switch (op) {
            case 0:
            case 1: {
              const title = pick(rng, HOSTILE_TITLES);
              await vm.submitDumpLine(title);
              break;
            }
            case 2:
              await vm.finishDump();
              break;
            case 3:
              await vm.setPhase(pick(rng, phases));
              break;
            case 4:
              await vm.triageDecision(pick(rng, ['now', 'later']));
              break;
            case 5:
              await vm.acceptAllTriage();
              break;
            case 6:
              await vm.commitTriageChoice(
                pick(rng, ['replace', 'replace-timestamped', 'replace-no-snapshot', 'append']),
              );
              break;
            case 7:
              await vm.appendThought(pick(rng, HOSTILE_TITLES), {
                target: pick(rng, ['triage-next', 'now-after', 'later-after']),
              });
              break;
            case 8:
              if (allIds.length > 0) {
                await vm.readdExistingTask(pick(rng, allIds), {
                  target: pick(rng, ['triage-next', 'now-after', 'later-after']),
                });
              }
              break;
            case 9:
              await vm.addExternalNote(pick(rng, ['External/doc-a.md', 'External/doc-b.md']), {
                target: pick(rng, ['triage-next', 'now-after', 'later-after']),
              });
              break;
            case 10:
              if (visibleTaskIds.length > 0) {
                await vm.reorderLiquid(pick(rng, visibleTaskIds), pick(rng, [-1, 1]));
              }
              break;
            case 11:
              if (visibleTaskIds.length > 0) {
                await vm.reorderLiquidToSlot(
                  pick(rng, visibleTaskIds),
                  pick(rng, [0, 1, snap.timeline.length, -1, 999, NaN]),
                );
              }
              break;
            case 12:
              if (allIds.length > 0) {
                await vm.stepDuration(pick(rng, allIds), pick(rng, ['up', 'down']));
              }
              break;
            case 13:
              if (visibleTaskIds.length > 0) {
                await vm.anchorStoneAtCurrentPosition(pick(rng, visibleTaskIds));
              }
              break;
            case 14:
              if (allIds.length > 0) {
                const hh = String(randInt(rng, 9, 22)).padStart(2, '0');
                const mm = String(randInt(rng, 0, 59)).padStart(2, '0');
                await vm.anchorStone(pick(rng, allIds), pick(rng, [`${hh}:${mm}`, 'bogus-due', '']));
              }
              break;
            case 15:
              if (allIds.length > 0) {
                await vm.unanchorStone(pick(rng, allIds));
              }
              break;
            case 16:
              if (ghostSlots.length > 0) {
                const g = pick(rng, ghostSlots);
                if (g.kind === 'ghost') {
                  await vm.materializeGhost(g.ghost, pick(rng, HOSTILE_TITLES));
                }
              }
              break;
            case 17:
              if (allIds.length > 0) {
                await vm.setTaskStatus(pick(rng, allIds), pick(rng, ['todo', 'done']));
              }
              break;
            case 18:
              vm.toggleHideDone();
              break;
            case 19:
              vm.toggleArrangeMode();
              break;
            case 20:
              if (allIds.length > 0) {
                vm.toggleTaskSelection(pick(rng, [...allIds, ...PROTO_KEYS]));
              }
              break;
            case 21:
              if (visibleTaskIds.length >= 2) {
                const a = pick(rng, visibleTaskIds);
                const b = pick(rng, visibleTaskIds);
                if (a !== b) {
                  await vm.groupTasksIntoParent([a], b);
                }
              } else if (visibleTaskIds.length === 1) {
                await vm.groupTasksIntoNewParent([visibleTaskIds[0]!], pick(rng, HOSTILE_TITLES));
              }
              break;
            case 22:
              if (visibleTaskIds.length > 0) {
                await vm.openSubAgenda(pick(rng, [...visibleTaskIds, ...PROTO_KEYS]));
              }
              break;
            case 23:
              if (rng() < 0.5) {
                vm.closeSubAgenda();
              } else {
                vm.jumpToSubAgendaDepth(pick(rng, [0, 1, -1, 99, NaN, Infinity]));
              }
              break;
            case 24:
              if (visibleTaskIds.length > 0 && snap.activeSubAgendaParentId) {
                const target = pick(rng, visibleTaskIds);
                if (rng() < 0.5) {
                  await vm.elevateTasksUpOneLevel([target]);
                } else {
                  await vm.elevateTasksToSubAgendaDepth([target], pick(rng, [0, -1, 5, NaN]));
                }
              } else if (visibleTaskIds.length > 0) {
                await vm.ungroupParentTask(pick(rng, visibleTaskIds));
              }
              break;
            case 25:
              if (allIds.length > 0) {
                const id = pick(rng, allIds);
                const r = rng();
                if (r < 0.25) await vm.deferToLater(id);
                else if (r < 0.5) await vm.promoteToNow(id);
                else if (r < 0.75) await vm.removeFromAgenda(id);
                else await vm.renameTask(id, pick(rng, HOSTILE_TITLES));
              }
              break;
            case 26:
              if (rng() < 0.35) await vm.undo();
              else if (rng() < 0.7) await vm.redo();
              else await vm.clearDoneFromAgenda();
              break;
            case 27:
              if (rng() < 0.5) {
                vm.tick();
              } else {
                await vm.reloadFromVault({ silentIfUnchanged: true });
              }
              break;
          }
        } catch {
          // Expected rejections (e.g. invalid due input, renaming empty/missing, etc.)
        }

        assertViewModelInvariants(vm);
      }

      // Final flush + cold-reopen exact state parity
      await vm.flush();
      const expected = engine.state;
      const expectedMeta = extractWorkspaceMeta(expected);
      const expectedActiveExternalIds = new Set((expectedMeta.externalTasks ?? []).map((e) => e.id));
      const expectedPersistedIds = Object.values(expected.tasks)
        .filter((t) => !t.externalPath || expectedActiveExternalIds.has(t.id))
        .map((t) => t.id)
        .sort();
      const coldRepo = new ObsidianVaultRepository(vault, folder);
      const { engine: coldEngine, warnings } = await PersistentEngine.open(coldRepo);
      expect(warnings).toEqual([]);
      expect(coldEngine.state.phase).toBe(expected.phase);
      expect(coldEngine.state.triageQueue).toEqual(expected.triageQueue);
      expect(coldEngine.state.nowOrder).toEqual(expected.nowOrder);
      expect(coldEngine.state.laterOrder).toEqual(expected.laterOrder);
      expect(Object.keys(coldEngine.state.tasks).sort()).toEqual(expectedPersistedIds);
      for (const id of expectedPersistedIds) {
        const a = expected.tasks[id]!;
        const b = coldEngine.state.tasks[id]!;
        expect(b.title).toBe(a.title);
        expect(b.status).toBe(a.status);
        expect(b.duration).toBe(a.duration);
        expect(b.anchored).toBe(a.anchored);
        expect(b.due).toBe(a.due);
        expect(b.completedAt).toBe(a.completedAt);
        expect(b.links).toEqual(a.links);
        expect(b.externalPath).toBe(a.externalPath);
      }

      expect(listenerCalls).toBeGreaterThan(0);
      unsub();
    }
  });

  it('5. fuzzes ObsidianViewModel prototype-key resilience, Invalid Date nowFn, arrangeMode/selection reset & truthful selection', async () => {
    const vault = new FuzzObsidianVault();
    const repo = new ObsidianVaultRepository(vault, 'Tasks');
    let seq = 0;
    let currentNow: Date = new Date(2026, 10, 19, 9, 0, 0, 0);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-0900-p00${++seq}`,
    });
    const vm = new ObsidianViewModel(engine, { nowFn: () => currentNow });

    const t1 = (await vm.submitDumpLine('Alpha'))!;
    const t2 = (await vm.submitDumpLine('Beta'))!;
    await vm.finishDump();
    await vm.triageDecision('now');
    await vm.triageDecision('later');
    expect(vm.getSnapshot().phase).toBe('agenda');

    // Prototype keys must NEVER leak into subAgendaStack, selectedTaskIds, or crash any method
    for (const proto of PROTO_KEYS) {
      await vm.openSubAgenda(proto);
      expect(vm.activeSubAgendaParentId).toBeNull();
      expect(vm.toggleTaskSelection(proto)).toBe(false);
      expect(vm.getSnapshot().selectedTaskIds).toEqual([]);
      expect(await vm.readdExistingTask(proto)).toBeNull();
      await vm.reorderLiquid(proto, -1);
      expect(await vm.reorderLiquidToSlot(proto, 0)).toBe(false);
      await vm.deferToLater(proto);
    }

    // Selecting a task NOT in the visible Agenda (e.g. a Later task) must return false and NOT emit misleading status
    const statusBefore = vm.getSnapshot().statusMessage;
    expect(vm.toggleTaskSelection(t2.id)).toBe(false);
    expect(vm.getSnapshot().selectedTaskIds).toEqual([]);
    expect(vm.getSnapshot().statusMessage).toBe(statusBefore);

    // Valid Agenda selection works, and Undo leaving Agenda MUST reset arrangeMode & selectedTaskIds
    vm.toggleArrangeMode();
    expect(vm.getSnapshot().arrangeMode).toBe(true);
    expect(vm.toggleTaskSelection(t1.id)).toBe(true);
    expect(vm.getSnapshot().selectedTaskIds).toEqual([t1.id]);

    // Undo back to triage phase -> arrangeMode and selectedTaskIds must both clear!
    await vm.undo();
    expect(vm.getSnapshot().phase).toBe('triage');
    expect(vm.getSnapshot().arrangeMode).toBe(false);
    expect(vm.getSnapshot().selectedTaskIds).toEqual([]);

    // Redo back to agenda, open sub-agenda, then jumpToSubAgendaDepth(NaN) must be a no-op (NOT eject to root)
    await vm.redo();
    await vm.openSubAgenda(t1.id);
    expect(vm.activeSubAgendaParentId).toBe(t1.id);
    vm.jumpToSubAgendaDepth(NaN);
    expect(vm.activeSubAgendaParentId).toBe(t1.id);
    vm.jumpToSubAgendaDepth(Infinity);
    expect(vm.activeSubAgendaParentId).toBe(t1.id);
    vm.jumpToSubAgendaDepth(0);
    expect(vm.activeSubAgendaParentId).toBeNull();

    // External task cannot remain on subAgendaStack if mutated externally / reloaded
    await vm.openSubAgenda(t1.id);
    expect(vm.activeSubAgendaParentId).toBe(t1.id);
    // loadFromLinkFile into 'triage' must also reset arrangeMode
    vm.toggleArrangeMode();
    expect(vm.getSnapshot().arrangeMode).toBe(true);
    await vm.loadFromLinkFile(`- [[${t1.id}]]`, 'triage', 'list.md');
    expect(vm.getSnapshot().phase).toBe('triage');
    expect(vm.getSnapshot().arrangeMode).toBe(false);

    // Invalid Date returned by nowFn() must NOT break getSnapshot() memoization or tick()
    currentNow = new Date(NaN);
    const badSnap1 = vm.getSnapshot();
    expect(Number.isFinite(badSnap1.now.getTime())).toBe(true);
    const badSnap2 = vm.getSnapshot();
    expect(badSnap2).toBe(badSnap1);
  });

  it('6. fuzzes VaultSyncController under event storms, delayed self-write echoes, history invalidation, hostile debounceMs & disposal', async () => {
    const rng = createRng(0x0b51_d1a5);

    // 6a. Hostile debounceMs values must never throw or stall
    for (const badDebounce of [NaN, -50, Infinity, -Infinity, 0, 5.9, 999_999]) {
      const vault = new FuzzObsidianVault();
      const repo = new ObsidianVaultRepository(vault, 'Tasks');
      const { engine } = await PersistentEngine.open(repo);
      const vm = new ObsidianViewModel(engine);
      const sync = new VaultSyncController(vault, repo, vm, { debounceMs: badDebounce });
      sync.start();
      sync.start(); // idempotent double start
      expect(vault.activeListenerCount).toBe(4);
      // Malformed event payload must not crash
      vault.emit('modify', null as any);
      vault.emit('delete', {} as any);
      sync.dispose();
      sync.dispose(); // idempotent double dispose
      expect(vault.activeListenerCount).toBe(0);
      // Restart after dispose must stay no-op
      sync.start();
      expect(vault.activeListenerCount).toBe(0);
    }

    // 6b. Delayed self-write echoes must skip redundant reloads (0 reload calls),
    // while genuine external modifications, deletes, renames, and history edits always sync!
    const vault = new FuzzObsidianVault();
    vault.emitDelayedSelfEchoMs = 5;
    let seq = 0;
    const repo = new ObsidianVaultRepository(vault, 'Tasks');
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-0900-s00${++seq}`,
      recordAgendaHistory: true,
      metaDebounceMs: 0,
    });
    const vm = new ObsidianViewModel(engine);
    const reloadSpy = vi.spyOn(vm, 'reloadFromVault');
    const sync = new VaultSyncController(vault, repo, vm, { debounceMs: 15 });
    sync.start();

    // Perform local mutations with delayed echo enabled
    const t1 = (await vm.submitDumpLine('Local Echo 1'))!;
    const t2 = (await vm.submitDumpLine('Local Echo 2'))!;
    await vm.finishDump();
    await vm.triageDecision('now');
    await vm.flush();
    await new Promise((r) => setTimeout(r, 60));
    expect(reloadSpy).toHaveBeenCalledTimes(0);

    // External modification of agenda-history.md (even uppercase) invalidates history cache WITHOUT triggering full reload
    const invSpy = vi.spyOn(engine, 'invalidateHistoryCache');
    vault.setExternalFile('Tasks/AGENDA-HISTORY.MD', '# External history edit\n', 'modify');
    await new Promise((r) => setTimeout(r, 40));
    expect(invSpy).toHaveBeenCalled();
    expect(reloadSpy).toHaveBeenCalledTimes(0);

    // Event storm: mix of external creates, modifies, renames, unrelated folder noise, deletes
    for (let i = 0; i < 30; i++) {
      const kind = randInt(rng, 0, 5);
      if (kind === 0) {
        // Unrelated folder event -> ignored
        vault.setExternalFile(`Other/noise-${i}.md`, `# Noise ${i}`, 'create');
      } else if (kind === 1) {
        // Nested subfolder inside Tasks -> ignored (flat folder rule)
        vault.setExternalFile(`Tasks/sub/nested-${i}.md`, `# Nested ${i}`, 'create');
      } else if (kind === 2) {
        // External edit to managed task t1
        const updated = { ...t1, title: `External Title ${i}` };
        vault.setExternalFile(`Tasks/${t1.id}.md`, serializeTaskMarkdown(updated), 'modify');
      } else if (kind === 3) {
        // External new task
        const extTask = makeTask(`2026-11-19-0900-ext${i}`, `Ext ${i}`);
        vault.setExternalFile(`Tasks/${extTask.id}.md`, serializeTaskMarkdown(extTask), 'create');
      } else if (kind === 4) {
        // External rename of a temporary file inside Tasks
        const tmpId = `2026-11-19-0900-ren${i}`;
        vault.setExternalFile(`Tasks/${tmpId}.md`, serializeTaskMarkdown(makeTask(tmpId, `Ren ${i}`)), 'create');
        vault.renameExternalFile(`Tasks/${tmpId}.md`, `Tasks/${tmpId}-moved.md`, true);
      } else {
        // External delete of non-essential task
        vault.deleteExternalFile(`Tasks/2026-11-19-0900-ext${Math.max(0, i - 1)}.md`, true);
      }
    }

    // Final deterministic external edit to t2
    vault.setExternalFile(
      `Tasks/${t2.id}.md`,
      serializeTaskMarkdown({ ...t2, title: 'Final Synced Title' }),
      'modify',
    );
    await new Promise((r) => setTimeout(r, 80));

    expect(reloadSpy.mock.calls.length).toBeGreaterThan(0);
    expect(engine.state.tasks[t2.id]?.title).toBe('Final Synced Title');

    sync.dispose();
    expect(vault.activeListenerCount).toBe(0);
  });

  it('7. fuzzes StreamAndStonesPluginController lifecycle, concurrent updateSettings races, unload races & exports', async () => {
    const rng = createRng(0x0b51_d1a6);

    // 7a. Unload during in-flight loadSettings / saveSettings must NOT leak watchers or timers
    for (let trial = 0; trial < 10; trial++) {
      const vault = new FuzzObsidianVault();
      let savedSettings: ObsidianPluginSettings = { ...DEFAULT_OBSIDIAN_SETTINGS };
      let layoutCb: (() => void) | null = null;
      const controller = new StreamAndStonesPluginController({
        vault,
        loadSettings: async () => {
          await new Promise((r) => setTimeout(r, randInt(rng, 2, 10)));
          return savedSettings;
        },
        saveSettings: async (next) => {
          await new Promise((r) => setTimeout(r, randInt(rng, 2, 10)));
          savedSettings = next;
        },
        onLayoutReady: (cb) => {
          layoutCb = cb;
        },
        syncDebounceMs: 10,
      });

      const loadPromise = controller.load();
      if (trial % 2 === 0) {
        // Unload BEFORE load finishes
        controller.unload();
        await loadPromise;
        layoutCb?.();
        expect(vault.activeListenerCount).toBe(0);
      } else {
        await loadPromise;
        layoutCb?.();
        expect(vault.activeListenerCount).toBe(4);

        // Fire concurrent updateSettings with folder switch + locale + tickInterval + unload race
        const p1 = controller.updateSettings({ tasksFolder: `FolderA_${trial}`, locale: 'de' });
        const p2 = controller.updateSettings({ locale: 'hu', tickIntervalMs: 10_000 });
        if (trial % 3 === 0) {
          controller.unload();
          await Promise.all([p1, p2]);
          expect(vault.activeListenerCount).toBe(0);
        } else {
          await Promise.all([p1, p2]);
          expect(controller.settings.tasksFolder).toBe(`FolderA_${trial}`);
          expect(controller.settings.locale).toBe('hu');
          expect(controller.settings.tickIntervalMs).toBe(10_000);
          expect(controller.repository.tasksFolder).toBe(`FolderA_${trial}`);
          expect(controller.engine.locale).toBe('hu');
          controller.unload();
          expect(vault.activeListenerCount).toBe(0);
        }
      }
    }

    // 7b. Prototype keys in getTaskFilePath & reserved filename guard in exportAgendaToFile
    {
      const vault = new FuzzObsidianVault();
      let saved: ObsidianPluginSettings = { ...DEFAULT_OBSIDIAN_SETTINGS, tasksFolder: 'Tasks' };
      const controller = new StreamAndStonesPluginController({
        vault,
        nowFn: () => new Date(2026, 10, 19, 10, 0, 0, 0),
        loadSettings: async () => saved,
        saveSettings: async (s) => {
          saved = s;
        },
      });
      await controller.load();
      await controller.quickCapture('Ship feature');
      await controller.viewModel.finishDump();
      await controller.viewModel.acceptAllTriage();
      await controller.flush();

      // Prototype keys must resolve to normal path string without reading Object.prototype properties
      for (const proto of PROTO_KEYS) {
        expect(controller.getTaskFilePath(proto)).toBe(`Tasks/${proto}.md`);
      }

      // Exporting over stream-and-stones.md or agenda-history.md must be refused so workspace state isn't destroyed
      const metaBefore = vault.files.get('Tasks/stream-and-stones.md')?.content;
      await expect(controller.exportAgendaToFile('Tasks/stream-and-stones.md')).rejects.toThrow();
      await expect(controller.exportAgendaToFile('stream-and-stones.md')).rejects.toThrow();
      await expect(controller.exportAgendaToFile('Tasks/agenda-history.md')).rejects.toThrow();
      await expect(controller.exportAgendaToFile('AGENDA-HISTORY.MD')).rejects.toThrow();
      expect(vault.files.get('Tasks/stream-and-stones.md')?.content).toBe(metaBefore);

      // Normal export succeeds and produces loadable Markdown
      const exported = await controller.exportAgendaToFile('Exports/my-agenda.md');
      expect(exported.count).toBe(1);
      expect(vault.files.has('Exports/my-agenda.md')).toBe(true);

      // Reload exported file via loadInputFile
      const loadRes = await controller.loadInputFile('Exports/my-agenda.md', 'triage');
      expect(loadRes.applied).not.toBe(false);

      controller.unload();
    }
  });

  it('8. fuzzes mobile-benchmark (isolateFromObsidianSync, runMobileBenchmark hostile opts, formatMobileBenchmarkMarkdown)', async () => {
    const rng = createRng(0x0b51_d1a7);

    // 8a. isolateFromObsidianSync across malformed apps, empty folders, stale _sns entries, and throwing clearCache
    const mockApps: unknown[] = [
      null,
      undefined,
      {},
      { internalPlugins: null },
      { internalPlugins: { plugins: { sync: { enabled: false } } } },
      { internalPlugins: { plugins: { sync: { enabled: true, instance: null } } } },
      {
        internalPlugins: {
          plugins: {
            sync: {
              enabled: true,
              instance: {
                pause: true,
                filter: {
                  ignoreFolders: ['UserFolder', '_sns_stale_1', '/_sns-stale-2', 'KeepMe'],
                  clearCache: () => {
                    throw new Error('clearCache boom');
                  },
                },
              },
            },
          },
        },
      },
    ];

    for (const app of mockApps) {
      for (const folder of ['', '/', '   ', '_sns_mobile_bench_123', '/_sns_mobile_bench_456']) {
        const res = isolateFromObsidianSync(folder, app);
        expect(typeof res.hasSync).toBe('boolean');
        expect(typeof res.wasPaused).toBe('boolean');
        expect(typeof res.excluded).toBe('boolean');
        // Never throws on restore (even called twice or when clearCache throws)
        expect(() => res.restore()).not.toThrow();
        expect(() => res.restore()).not.toThrow();
      }
    }

    // Verify empty tempFolder NEVER pushes "" into ignoreFolders and user's pause flag is never mutated
    const syncState = {
      pause: true,
      filter: {
        ignoreFolders: ['UserKeep', '_sns_old_leak'],
        clearCache: vi.fn(),
      },
    };
    const realishApp = { internalPlugins: { plugins: { sync: { enabled: true, instance: syncState } } } };
    const emptyGuard = isolateFromObsidianSync('///', realishApp);
    expect(emptyGuard.excluded).toBe(false);
    expect(syncState.filter.ignoreFolders).not.toContain('');
    expect(syncState.pause).toBe(true);
    emptyGuard.restore();
    expect(syncState.filter.ignoreFolders).toEqual(['UserKeep']);

    // 8b. runMobileBenchmark with hostile taskCount & Invalid Date nowFn cleans up 100% of temp files
    for (const taskCount of [NaN, -10, 0, 5.8, Infinity, 5]) {
      const vault = new FuzzObsidianVault();
      const report = await runMobileBenchmark({
        vault,
        taskCount,
        nowFn: taskCount === 5 ? () => new Date(NaN) : () => new Date(2026, 10, 22, 9, 0, 0, 0),
        app: realishApp,
      });

      expect(report.passed).toBe(true);
      expect(Number.isInteger(report.storage.taskCount)).toBe(true);
      expect(report.storage.taskCount).toBeGreaterThanOrEqual(5);
      expect(report.storage.taskCount).toBeLessThanOrEqual(50);

      // Every single numeric metric must be finite & non-negative (never NaN/Infinity)
      for (const val of Object.values(report.storage)) {
        expect(Number.isFinite(val)).toBe(true);
        expect(val).toBeGreaterThanOrEqual(0);
      }
      for (const val of Object.values(report.uiEngine)) {
        expect(Number.isFinite(val)).toBe(true);
        expect(val).toBeGreaterThanOrEqual(0);
      }

      // Self-cleaning invariant: 0 temp benchmark files or folders left in Vault!
      expect(vault.files.size).toBe(0);
      expect(vault.adapterOnlyFiles.size).toBe(0);
      expect(vault.folders.size).toBe(0);
      expect(syncState.filter.ignoreFolders).toEqual(['UserKeep']);

      // Markdown formatter handles hostile timestampIso/userAgent without corrupting YAML frontmatter
      const hostileReport = {
        ...report,
        environment: {
          ...report.environment,
          timestampIso: '2026-12-06"\ninjected: true\n---',
          userAgent: 'Evil\nAgent `ticks`',
        },
      };
      const md = formatMobileBenchmarkMarkdown(hostileReport);
      const fmMatch = md.match(/^---\n([\s\S]*?)\n---/);
      expect(fmMatch).not.toBeNull();
      expect(fmMatch![1]).not.toContain('\ninjected: true');
    }

    expect(rng()).toBeGreaterThanOrEqual(0);
  });

  it('9. fuzzes legacy .stream-and-stones.json migration, semi-prepared adoption + Undo restoration + Redo, and duplicate-ID canonical precedence', async () => {
    const rng = createRng(0x0b51_d1a8);

    for (let trial = 0; trial < 12; trial++) {
      const vault = new FuzzObsidianVault();
      const folder = pick(rng, ['', 'StreamAndStones', 'Work/Tasks']);
      const repo = new ObsidianVaultRepository(vault, folder);

      // Seed a legacy .stream-and-stones.json + 2 managed tasks + a duplicate copy (conflict file)
      const canonicalId = `2026-11-19-0900-m${String(trial).padStart(2, '0')}1-canon`;
      const secondId = `2026-11-19-0900-m${String(trial).padStart(2, '0')}2-other`;
      const canonTask = makeTask(canonicalId, `Canonical ${trial}`);
      const conflictTask = makeTask(canonicalId, `Conflict Copy ${trial}`);
      const otherTask = makeTask(secondId, `Other ${trial}`);

      // Plant conflict copy with lexicographically earlier filename to verify canonical filename STILL wins
      vault.setExternalFile(
        joinVaultPath(folder, `000-conflict-${trial}.md`),
        serializeTaskMarkdown(conflictTask),
        null,
      );
      vault.setExternalFile(
        joinVaultPath(folder, `${canonicalId}.md`),
        serializeTaskMarkdown(canonTask),
        null,
      );
      vault.setExternalFile(
        joinVaultPath(folder, `${secondId}.md`),
        serializeTaskMarkdown(otherTask),
        null,
      );
      vault.adapterOnlyFiles.set(
        repo.getLegacyMetaPath(),
        JSON.stringify({
          phase: 'agenda',
          triageQueue: [],
          nowOrder: [canonicalId, secondId],
          laterOrder: [],
        }),
      );

      // Open migrates from legacy JSON and prefers canonical filename over lexicographically earlier conflict
      const { engine, warnings } = await PersistentEngine.open(repo, {
        metaDebounceMs: 0,
      });
      expect(warnings.some((w) => w.includes('duplicate task id'))).toBe(true);
      expect(engine.state.tasks[canonicalId]?.title).toBe(`Canonical ${trial}`);
      expect(engine.state.phase).toBe('agenda');
      expect(engine.state.nowOrder).toEqual([canonicalId, secondId]);

      // Task-only edit skips redundant meta write; first meta-changing mutation writes stream-and-stones.md and cleans up legacy .stream-and-stones.json
      const vm = new ObsidianViewModel(engine, { nowFn: () => new Date(2026, 10, 19, 10, 0, 0, 0) });
      await vm.stepDuration(secondId, 'up');
      await vm.flush();
      expect(await vault.adapter.exists(repo.getMetaPath())).toBe(false);
      await vm.reorderLiquid(secondId, -1);
      await vm.flush();
      expect(await vault.adapter.exists(repo.getMetaPath())).toBe(true);
      expect(await vault.adapter.exists(repo.getLegacyMetaPath())).toBe(false);

      // Semi-prepared note in tasksFolder adopted via loadFromLinkFile -> Undo restores byte-for-byte -> Redo re-adopts
      const semiName = `semi-note-${trial}.md`;
      const semiPath = joinVaultPath(folder, semiName);
      const originalSemiRaw = `# Semi Note ${trial}\n\nOriginal untouched body line ${trial}.\n`;
      vault.setExternalFile(semiPath, originalSemiRaw, null);
      const listPath = `Lists/daily-${trial}.md`;
      const listRaw = `# Daily List ${trial}\n- [[semi-note-${trial}]]\n`;
      vault.setExternalFile(listPath, listRaw, null);

      const loadRes = await vm.loadFromLinkFile(listRaw, 'agenda', listPath);
      expect(loadRes.applied).not.toBe(false);
      await vm.flush();
      const adoptedContent = vault.files.get(semiPath)?.content ?? '';
      expect(adoptedContent).toContain('status: todo');
      expect(adoptedContent).toContain(`Original untouched body line ${trial}.`);

      // Undo must restore the semi-prepared file byte-for-byte
      await vm.undo();
      await vm.flush();
      expect(vault.files.get(semiPath)?.content).toBe(originalSemiRaw);

      // Redo re-adopts in-place cleanly without duplicating the file
      await vm.redo();
      await vm.flush();
      expect(vault.files.get(semiPath)?.content).toContain('status: todo');
      assertViewModelInvariants(vm);
    }
  });

  it('10. fuzzes deep Sub-Agenda nesting, grouping/ungrouping, elevation, external-note isolation & Replace-vs-Append prompts', async () => {
    const rng = createRng(0x0b51_d1a9);

    for (let trial = 0; trial < 10; trial++) {
      const vault = new FuzzObsidianVault();
      const repo = new ObsidianVaultRepository(vault, 'Tasks');
      let seq = 0;
      const now = new Date(2026, 10, 19, 9, 30, 0, 0);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () => `2026-11-19-0930-g${trial}${String(++seq).padStart(3, '0')}`,
        metaDebounceMs: 0,
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => now });

      // Create root tasks + read-only external note
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) {
        const created = (await vm.submitDumpLine(`Root ${trial}-${i}`))!;
        ids.push(created.id);
      }
      await vm.finishDump();
      await vm.acceptAllTriage();
      expect(vm.getSnapshot().phase).toBe('agenda');

      const extRaw = `# Read-Only Vault Note ${trial}\nNever modify me!\n`;
      vault.setExternalFile(`VaultNotes/readonly-${trial}.md`, extRaw, null);
      const extNode = await vm.addExternalNote(`VaultNotes/readonly-${trial}.md`, {
        target: 'now-after',
      });

      // External note cannot be opened as a sub-agenda
      await vm.openSubAgenda(extNode.id);
      expect(vm.activeSubAgendaParentId).toBeNull();

      // Group 2 tasks into ids[0], open ids[0], group a nested child into new parent, open depth 2
      const g1 = await vm.groupTasksIntoParent([ids[1]!, ids[2]!], ids[0]!);
      expect(g1?.groupedTaskIds.length).toBe(2);
      await vm.openSubAgenda(ids[0]!);
      expect(vm.getSnapshot().subAgendaTrail.map((b) => b.id)).toEqual([ids[0]!]);

      const g2 = await vm.groupTasksIntoNewParent([ids[2]!], `Nested Group ${trial}`);
      expect(g2?.parentTaskId).toBeTruthy();
      await vm.openSubAgenda(g2!.parentTaskId);
      expect(vm.getSnapshot().subAgendaTrail.map((b) => b.id)).toEqual([ids[0]!, g2!.parentTaskId]);

      // Cycle guard: opening an ancestor (ids[0]) truncates the breadcrumb trail cleanly instead of creating duplicates
      await vm.openSubAgenda(ids[0]!);
      expect(vm.getSnapshot().subAgendaTrail.map((b) => b.id)).toEqual([ids[0]!]);

      // Re-open depth 2, elevate subtask up 1 level or to root top
      await vm.openSubAgenda(g2!.parentTaskId);
      if (trial % 2 === 0) {
        const el = await vm.elevateTasksUpOneLevel([ids[2]!]);
        expect(el?.elevatedTaskIds).toEqual([ids[2]!]);
      } else {
        const el = await vm.elevateTasksToRootTop([ids[2]!]);
        expect(el?.elevatedTaskIds).toEqual([ids[2]!]);
        expect(engine.state.nowOrder[0]).toBe(ids[2]!);
      }

      // Close back to root and ungroup parent
      vm.jumpToSubAgendaDepth(0);
      expect(vm.activeSubAgendaParentId).toBeNull();
      await vm.ungroupParentTask(ids[0]!);

      // Load a markdown file into non-empty Agenda -> triggers pendingTriagePrompt -> test Replace / Append
      const importMd = `- [[${ids[3]}]]\n- [[${ids[4]}]]\n`;
      await vm.loadFromLinkFile(importMd, 'agenda', `Imports/batch-${trial}.md`);
      expect(vm.getSnapshot().pendingTriagePrompt).not.toBeNull();
      const choice = pick(rng, ['replace', 'replace-no-snapshot', 'append'] as const);
      await vm.commitTriageChoice(choice);
      expect(vm.getSnapshot().pendingTriagePrompt).toBeNull();
      if (choice !== 'append') {
        expect(engine.state.nowOrder).toEqual([ids[3]!, ids[4]!]);
      }

      // External note on disk MUST remain byte-for-byte untouched!
      await vm.flush();
      expect(vault.files.get(`VaultNotes/readonly-${trial}.md`)?.content).toBe(extRaw);
      assertViewModelInvariants(vm);
    }
  });
});
