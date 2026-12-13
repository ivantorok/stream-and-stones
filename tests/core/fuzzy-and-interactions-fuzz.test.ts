import { describe, expect, it } from 'vitest';
import {
  AGENDA_HISTORY_FILENAME,
  CoreStateMachine,
  DE_MESSAGES,
  EN_MESSAGES,
  HU_MESSAGES,
  WORKSPACE_META_FILENAME,
  backspaceAtCursor,
  buildExternalTaskId,
  buildTaskLinkIndex,
  buildVaultPathIndex,
  buildVisibleFileTreeRows,
  calculateTimeline,
  canReorderLiquidTask,
  canReorderSubAgendaLiquidTask,
  clampCursor,
  computeArrangeCardDropZone,
  computeLiquidDropTargetIndex,
  computeSubAgendaLiquidDropSteps,
  createTranslator,
  cycleWorkflowPhase,
  deleteAtCursor,
  deleteToLineEnd,
  deleteToLineStart,
  deleteWordAfterCursor,
  deleteWordBeforeCursor,
  fastSearchVaultIndex,
  findGroupParentCandidates,
  findLaterSearchMatches,
  findTimelineSearchMatches,
  floorToMinute,
  formatDuration,
  formatDurationBadge,
  formatLocalIsoDateTime,
  formatMessage,
  fuzzyScore,
  fuzzySearchDirectoryEntries,
  fuzzySearchMarkdownFiles,
  fuzzySearchTasks,
  getDirectLinkedTaskIds,
  getLiquidReorderTargetIndex,
  getMessageCatalog,
  getSubAgendaLiquidReorderSteps,
  insertAtCursor,
  isExternalTask,
  isPathInQuickAddScope,
  isPinnedDoneTask,
  isValidIsoTimestamp,
  moveCursorWordLeft,
  moveCursorWordRight,
  normalizeDuration,
  parseTimestampInTimeZone,
  resolveContextualQuickAdd,
  resolveNextSearchMatchIndex,
  formatQuickAddStatus,
  sanitizeSlug,
  sliceVisibleInputWindow,
  sortDirectoryEntries,
  sortMarkdownFileCandidates,
  splitPathPrefixQuery,
  stepCursorLeft,
  stepCursorRight,
  stepDurationDown,
  stepDurationUp,
  stringDisplayWidth,
  toTaskMap,
  wouldCreateTaskCycle,
  type DirectoryEntry,
  type EngineState,
  type QuickAddScope,
  type TaskNode,
  type TimelineDropSlotDescriptor,
} from '../../src/core/index.js';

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

function isSubsequenceOracle(haystackLower: string, needleLower: string): boolean {
  let hIdx = 0;
  for (let nIdx = 0; nIdx < needleLower.length; nIdx++) {
    const ch = needleLower[nIdx]!;
    const found = haystackLower.indexOf(ch, hIdx);
    if (found === -1) return false;
    hIdx = found + 1;
  }
  return true;
}

function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function countCodePoints(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    n++;
    i += cp > 0xffff ? 2 : 1;
  }
  return n;
}

const PROTOTYPE_KEYS = [
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  '__proto__',
  'isPrototypeOf',
] as const;

const UNICODE_ATOMS = [
  'a',
  'b',
  'Z',
  '0',
  ' ',
  '  ',
  '\t',
  '-',
  '_',
  '/',
  '.',
  'é',
  'e\u0301',
  'a\u0308',
  '日',
  '本',
  '語',
  '漢',
  '🚀',
  '🔥',
  '🎉',
  '🧪',
  '\u200d',
];

function randomUnicodeText(r: () => number, maxAtoms = 24): string {
  const len = Math.floor(r() * (maxAtoms + 1));
  let out = '';
  for (let i = 0; i < len; i++) {
    out += pick(r, UNICODE_ATOMS);
  }
  return out;
}

const WORD_POOL = [
  'alpha',
  'beta',
  'gamma',
  'deploy',
  'release',
  'agenda',
  'sprint',
  'review',
  'notes',
  'plan',
  '2026',
  'spec',
  'docs',
  'fix',
  'mobile',
  'sync',
];

function randomPhrase(r: () => number, minWords = 1, maxWords = 5): string {
  const count = minWords + Math.floor(r() * (maxWords - minWords + 1));
  const sep = pick(r, [' ', '-', '_', '/', '.']);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    let w = pick(r, WORD_POOL);
    if (r() < 0.25) w = w.toUpperCase();
    parts.push(w);
  }
  return parts.join(sep);
}

function makeTask(
  id: string,
  title: string,
  overrides: Partial<TaskNode> = {},
): TaskNode {
  return {
    id,
    title,
    status: 'todo',
    anchored: false,
    duration: 30,
    links: [],
    body: `# ${title}\n`,
    ...overrides,
  };
}

describe('Core fuzzy, interactions, i18n, time & types — seeded fuzz invariants', () => {
  it('fuzzyScore matches subsequence oracle and preserves exact > prefix > non-exact hierarchy even on long queries (2,000 trials)', () => {
    const r = rng(0xf051_0001);

    // Explicit long-query regression probes before random trials
    const longExact = 'Write a comprehensive design document for version two release';
    expect(fuzzyScore(longExact, longExact).score).toBeGreaterThan(
      fuzzyScore(`${longExact} draft`, longExact).score,
    );
    expect(fuzzyScore('Deploy release', 'Deploy release').score).toBeGreaterThan(
      fuzzyScore('Deploy releas_e', 'Deploy release').score,
    );
    expect(fuzzyScore('Deploy release now', 'Deploy release').score).toBeGreaterThan(
      fuzzyScore('Deploy releas_e', 'Deploy release').score,
    );

    for (let i = 0; i < 2000; i++) {
      const target =
        r() < 0.15
          ? `${randomPhrase(r, 4, 9)}-${randomPhrase(r, 3, 6)}`
          : randomPhrase(r, 1, 5);
      let query: string;
      const mode = r();
      if (mode < 0.1) {
        query = pick(r, ['', '   ', '\t']);
      } else if (mode < 0.25) {
        query = target;
      } else if (mode < 0.45) {
        const cut = 1 + Math.floor(r() * Math.max(1, target.length));
        query = target.slice(0, cut);
      } else if (mode < 0.65) {
        // Random subsequence of target
        let sub = '';
        for (let c = 0; c < target.length; c++) {
          if (r() < 0.45) sub += target[c];
        }
        query = sub;
      } else {
        query = randomPhrase(r, 1, 3);
      }

      const res = fuzzyScore(target, query);
      const needle = query.trim().toLowerCase();
      const hay = target.toLowerCase();

      // 1. Exact subsequence oracle equivalence
      const expectedMatch = isSubsequenceOracle(hay, needle);
      expect(res.matches).toBe(expectedMatch);

      // 2. Score bounds & finiteness
      expect(Number.isFinite(res.score)).toBe(true);
      if (needle.length === 0) {
        expect(res.matches).toBe(true);
        expect(res.score).toBe(0);
      } else if (!expectedMatch) {
        expect(res.score).toBe(0);
      } else {
        expect(res.score).toBeGreaterThanOrEqual(1);
      }

      // 3. Lowercase invariance
      const lowerRes = fuzzyScore(hay, needle);
      expect(res).toEqual(lowerRes);

      // 4. Exact-match strict dominance over prefix, substring, and subsequence variants
      if (needle.length > 0) {
        const exactScore = fuzzyScore(needle, needle).score;
        const prefixScore = fuzzyScore(`${needle} extra`, needle).score;
        const subTarget = `\x01 ${needle} post`;
        const subScore = fuzzyScore(subTarget, needle).score;
        expect(exactScore).toBe(1000);
        expect(exactScore).toBeGreaterThan(prefixScore);
        if (!subTarget.startsWith(needle)) {
          expect(prefixScore).toBeGreaterThan(subScore);
        }

        if (needle.length >= 2) {
          const splitAt = Math.max(1, Math.floor(needle.length / 2));
          const subseqTarget = `${needle.slice(0, splitAt)}~${needle.slice(splitAt)}`;
          const subseqRes = fuzzyScore(subseqTarget, needle);
          if (subseqRes.matches && !subseqTarget.includes(needle)) {
            expect(exactScore).toBeGreaterThan(subseqRes.score);
            expect(prefixScore).toBeGreaterThan(subseqRes.score);
          }
        }
      }
    }
  });

  it('fuzzySearchTasks, fuzzySearchMarkdownFiles, and fuzzySearchDirectoryEntries uphold ranking, exclusions, and hostile limits (400 trials)', () => {
    const r = rng(0xf051_0002);
    const HOSTILE_LIMITS = [undefined, 0, -1, -10, 1, 3, 5, 25, Number.NaN, Number.POSITIVE_INFINITY, 2.9];

    for (let trial = 0; trial < 400; trial++) {
      const n = Math.floor(r() * 14);
      const tasks: TaskNode[] = [];
      const taskRecord: Record<string, TaskNode> = {};
      for (let i = 0; i < n; i++) {
        const id = r() < 0.15 ? pick(r, PROTOTYPE_KEYS) : `t-${trial}-${i}`;
        if (Object.prototype.hasOwnProperty.call(taskRecord, id)) continue;
        const task = makeTask(id, randomPhrase(r, 1, 4), {
          status: r() < 0.35 ? 'done' : 'todo',
        });
        tasks.push(task);
        Object.defineProperty(taskRecord, id, {
          value: task,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }

      const nowOrder = tasks.filter(() => r() < 0.35).map((t) => t.id);
      const triageQueue = tasks
        .filter((t) => !nowOrder.includes(t.id) && r() < 0.35)
        .map((t) => t.id);
      const laterOrder = tasks
        .filter((t) => !nowOrder.includes(t.id) && !triageQueue.includes(t.id) && r() < 0.35)
        .map((t) => t.id);

      const state: EngineState = {
        phase: 'agenda',
        tasks: taskRecord,
        triageQueue,
        nowOrder,
        laterOrder,
        history: [],
        future: [],
      };

      const excludeIds = tasks.filter(() => r() < 0.25).map((t) => t.id);
      const excludeSet = new Set(excludeIds);
      const query = r() < 0.2 ? '' : r() < 0.5 ? pick(r, WORD_POOL).slice(0, 3) : randomPhrase(r, 1, 2);
      const limit = pick(r, HOSTILE_LIMITS);

      const results = fuzzySearchTasks(tasks, query, state, {
        ...(limit !== undefined ? { limit } : {}),
        excludeIds,
      });

      const expectedCap =
        limit === undefined || Number.isNaN(limit)
          ? 10
          : limit <= 0
            ? 0
            : Number.isFinite(limit)
              ? Math.floor(limit)
              : tasks.length;
      expect(results.length).toBeLessThanOrEqual(expectedCap);

      for (let i = 0; i < results.length; i++) {
        const m = results[i]!;
        expect(excludeSet.has(m.task.id)).toBe(false);
        expect(m.inAgenda).toBe(nowOrder.includes(m.task.id));
        expect(m.inTriage).toBe(triageQueue.includes(m.task.id));
        expect(m.inLater).toBe(laterOrder.includes(m.task.id));
        if (i > 0) {
          const prev = results[i - 1]!;
          expect(prev.score).toBeGreaterThanOrEqual(m.score);
          if (prev.score === m.score && prev.task.status !== m.task.status) {
            expect(prev.task.status).toBe('todo');
          }
        }
      }

      // Markdown files + directory entries search with hostile limits
      const fileNames = tasks.map((t, idx) =>
        idx % 3 === 0 ? `exports/agenda-2026-12-0${(idx % 9) + 1}.md` : `notes/${sanitizeSlug(t.title)}.md`,
      );
      const fileHits = fuzzySearchMarkdownFiles(
        fileNames,
        query,
        limit !== undefined ? { limit } : undefined,
      );
      const fileCap =
        limit === undefined || Number.isNaN(limit)
          ? 20
          : limit <= 0
            ? 0
            : Number.isFinite(limit)
              ? Math.floor(limit)
              : fileNames.length;
      expect(fileHits.length).toBeLessThanOrEqual(fileCap);
      for (let i = 1; i < fileHits.length; i++) {
        expect(fileHits[i - 1]!.score).toBeGreaterThanOrEqual(fileHits[i]!.score);
      }

      const dirEntries: DirectoryEntry[] = [
        ...fileNames.map((name, idx) => ({
          name: name.split('/').pop()!,
          path: name,
          kind: 'file' as const,
          mtimeMs: idx * 100,
        })),
        { name: 'alpha', path: 'alpha', kind: 'dir' },
        { name: 'node_modules', path: 'node_modules', kind: 'dir' },
        { name: '.hidden', path: '.hidden', kind: 'dir' },
      ];
      const dirHits = fuzzySearchDirectoryEntries(
        dirEntries,
        query,
        limit !== undefined ? { limit } : undefined,
      );
      const dirCap =
        limit === undefined || Number.isNaN(limit)
          ? 50
          : limit <= 0
            ? 0
            : Number.isFinite(limit)
              ? Math.floor(limit)
              : dirEntries.length;
      expect(dirHits.length).toBeLessThanOrEqual(dirCap);
      for (let i = 1; i < dirHits.length; i++) {
        expect(dirHits[i - 1]!.score).toBeGreaterThanOrEqual(dirHits[i]!.score);
      }
      for (const hit of dirHits) {
        expect(hit.entry.name).not.toBe('node_modules');
        expect(hit.entry.name.startsWith('.')).toBe(false);
      }
    }
  });

  it('sortMarkdownFileCandidates, sortDirectoryEntries, buildVisibleFileTreeRows, and splitPathPrefixQuery survive prototype keys, cycles, and NaN mtimes (400 trials)', () => {
    const r = rng(0xf051_0003);
    const DIR_NAMES = [
      'alpha',
      'Beta',
      'notes',
      'exports',
      'node_modules',
      '.git',
      '.obsidian',
      ...PROTOTYPE_KEYS,
    ];
    const FILE_NAMES = [
      'agenda-2026-12-01.md',
      'AGENDA-2026-12-05.md',
      'sprint.md',
      'readme.txt',
      WORKSPACE_META_FILENAME,
      AGENDA_HISTORY_FILENAME,
      WORKSPACE_META_FILENAME.toUpperCase(),
      AGENDA_HISTORY_FILENAME.toUpperCase(),
      '.secret.md',
      '',
    ];
    const MTIMES = [undefined, 0, 100, 500, 9999, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -50];

    for (let trial = 0; trial < 400; trial++) {
      // 1. sortMarkdownFileCandidates
      const rawFiles = Array.from({ length: 1 + Math.floor(r() * 12) }, () => ({
        name: `${r() < 0.4 ? `${pick(r, DIR_NAMES)}/` : ''}${pick(r, FILE_NAMES)}`,
        mtimeMs: pick(r, MTIMES),
      }));
      const sortedFiles = sortMarkdownFileCandidates(rawFiles);
      let seenNonAgenda = false;
      for (const f of sortedFiles) {
        const base = f.name.replace(/\\/g, '/').split('/').pop() ?? '';
        const lower = base.toLowerCase();
        expect(base.length).toBeGreaterThan(0);
        expect(base.startsWith('.')).toBe(false);
        expect(lower).not.toBe(WORKSPACE_META_FILENAME);
        expect(lower).not.toBe(AGENDA_HISTORY_FILENAME);
        const isAgenda = /^agenda-/i.test(base);
        if (!isAgenda) seenNonAgenda = true;
        else expect(seenNonAgenda).toBe(false);
      }
      // Determinism / idempotence: sorting again yields identical order
      expect(sortMarkdownFileCandidates(sortedFiles).map((f) => f.name)).toEqual(
        sortedFiles.map((f) => f.name),
      );

      // 2. buildVisibleFileTreeRows with prototype-key dirs and cycles
      const childrenByDir: Record<string, DirectoryEntry[]> = {};
      const rootEntries: DirectoryEntry[] = [];
      const dirCount = 1 + Math.floor(r() * 5);
      const chosenDirs: string[] = [];
      for (let i = 0; i < dirCount; i++) {
        const dName = pick(r, DIR_NAMES);
        chosenDirs.push(dName);
        rootEntries.push({ name: dName, path: dName, kind: 'dir' });
      }
      for (let i = 0; i < 4; i++) {
        const fName = pick(r, FILE_NAMES);
        rootEntries.push({ name: fName, path: fName, kind: 'file', mtimeMs: pick(r, MTIMES) });
      }
      childrenByDir[''] = rootEntries;

      // Populate children for only a SUBSET of dirs (leaving prototype-key dirs unpopulated in childrenByDir!)
      for (const d of chosenDirs) {
        if (r() < 0.5 && d !== '__proto__') {
          const childTarget = r() < 0.3 ? '' : pick(r, chosenDirs); // intentional cycles!
          Object.defineProperty(childrenByDir, d, {
            value: [
              { name: childTarget || 'loop', path: childTarget, kind: 'dir' as const },
              { name: pick(r, FILE_NAMES), path: `${d}/child.md`, kind: 'file' as const, mtimeMs: pick(r, MTIMES) },
            ],
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }

      const expanded = chosenDirs.filter(() => r() < 0.7);
      const includeParent = r() < 0.5;
      const rows = buildVisibleFileTreeRows(childrenByDir, expanded, { includeParent });
      if (includeParent) {
        expect(rows[0]).toEqual({ kind: 'parent', label: '../', path: '..', depth: 0 });
      }
      for (const row of rows) {
        expect(row.depth).toBeGreaterThanOrEqual(0);
        expect(row.label).not.toBe('node_modules/');
        expect(row.label.startsWith('.')).toBe(row.kind === 'parent');
      }

      // 3. splitPathPrefixQuery
      const prefix = pick(r, ['', '  ', '/', '~/', '../', './', 'C:\\', 'notes/', 'a\\b\\']);
      const tail = pick(r, ['', 'plan', 'agenda-2026.md', 'sub']);
      const rawBuf = `${prefix}${tail}`;
      const split = splitPathPrefixQuery(rawBuf);
      const trimmedNorm = rawBuf.trimStart().replace(/\\/g, '/');
      if (!trimmedNorm.includes('/')) {
        expect(split).toBeNull();
      } else {
        expect(split).not.toBeNull();
        expect(split!.dirPrefix + split!.nameQuery).toBe(trimmedNorm);
        expect(split!.dirPrefix.endsWith('/')).toBe(true);
        expect(split!.nameQuery.includes('/')).toBe(false);
      }
    }
  });

  it('isPathInQuickAddScope, buildVaultPathIndex, and fastSearchVaultIndex match full-scan top-K oracle (500 trials)', () => {
    const r = rng(0xf051_0004);
    const FOLDERS = ['', 'Tasks', 'Projects', 'Projects/2026', 'Projects/Archive', 'Notes', '.obsidian', 'node_modules'];
    const SCOPES: readonly QuickAddScope[] = ['tasks-folder', 'folders', 'vault'];
    const LIMITS = [undefined, 0, -3, 1, 3, 5, 12, 100, Number.NaN];

    for (let trial = 0; trial < 500; trial++) {
      const scope = pick(r, SCOPES);
      const tasksFolder = pick(r, ['Tasks', 'Tasks/', '/Tasks/', '']);
      const includeFolders = ['Projects', 'Notes/'].filter(() => r() < 0.6);
      const excludeFolders = ['Projects/Archive', 'Notes'].filter(() => r() < 0.5);

      const pathCount = 5 + Math.floor(r() * 35);
      const rawPaths: string[] = [];
      for (let i = 0; i < pathCount; i++) {
        const folder = pick(r, FOLDERS);
        const file =
          r() < 0.08
            ? pick(r, [WORKSPACE_META_FILENAME, AGENDA_HISTORY_FILENAME, '.dot.md', 'plain.txt'])
            : `${randomPhrase(r, 1, 3)}.md`;
        const sep = r() < 0.2 ? '\\' : '/';
        const lead = r() < 0.2 ? '/' : '';
        rawPaths.push(folder ? `${lead}${folder.replace(/\//g, sep)}${sep}${file}` : `${lead}${file}`);
      }

      // Verify isPathInQuickAddScope invariants
      for (const rawPath of rawPaths) {
        const allowed = isPathInQuickAddScope(rawPath, {
          tasksFolder,
          scope,
          includeFolders,
          excludeFolders,
        });
        // Slash normalization invariance
        const altPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
        expect(
          isPathInQuickAddScope(altPath, {
            tasksFolder,
            scope,
            includeFolders,
            excludeFolders,
          }),
        ).toBe(allowed);

        if (scope === 'tasks-folder') {
          expect(allowed).toBe(false);
        }
        if (allowed) {
          expect(altPath.toLowerCase().endsWith('.md')).toBe(true);
          const segs = altPath.split('/');
          for (const seg of segs) {
            expect(seg.length).toBeGreaterThan(0);
            expect(seg.startsWith('.')).toBe(false);
            expect(seg).not.toBe('node_modules');
          }
          const baseLower = segs[segs.length - 1]!.toLowerCase();
          expect(baseLower).not.toBe(WORKSPACE_META_FILENAME);
          expect(baseLower).not.toBe(AGENDA_HISTORY_FILENAME);
        }
      }

      // Verify buildVaultPathIndex + fastSearchVaultIndex against full-scan oracle
      const index = buildVaultPathIndex(rawPaths);
      const seenPaths = new Set<string>();
      for (const entry of index) {
        expect(seenPaths.has(entry.path)).toBe(false);
        seenPaths.add(entry.path);
        expect(entry.pathLower).toBe(entry.path.toLowerCase());
        expect(entry.stemLower).toBe(entry.stem.toLowerCase());
      }

      const excludePaths = new Set(index.filter(() => r() < 0.25).map((e) => e.path));
      const query =
        r() < 0.15 ? '' : r() < 0.5 ? pick(r, WORD_POOL).slice(0, 4) : randomPhrase(r, 1, 2);
      const limit = pick(r, LIMITS);

      const actual = fastSearchVaultIndex(index, query, {
        ...(limit !== undefined ? { limit } : {}),
        excludePaths,
      });

      const effectiveLimit =
        limit === undefined || !Number.isFinite(limit)
          ? 5
          : Math.max(1, Math.floor(limit));
      const q = query.trim().toLowerCase();

      // Exact reference oracle using public fuzzyScore
      const eligible = index.filter((e) => !excludePaths.has(e.path));
      const expected = !q
        ? eligible.slice(0, effectiveLimit).map((e) => ({
            path: e.path,
            folder: e.folder,
            stem: e.stem,
            score: 0,
          }))
        : eligible
            .map((e, idx) => {
              const stemS = fuzzyScore(e.stem, q);
              const pathS = fuzzyScore(e.path, q);
              if (!stemS.matches && !pathS.matches) return null;
              return {
                path: e.path,
                folder: e.folder,
                stem: e.stem,
                score: Math.round(Math.max(stemS.score * 1.15, pathS.score)),
                idx,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
            .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
            .slice(0, effectiveLimit)
            .map(({ idx: _idx, ...rest }) => rest);

      expect(actual).toEqual(expected);
    }
  });

  it('Unicode cursor editing and sliceVisibleInputWindow preserve surrogate safety, edit involutions, and hard terminal width bounds (3,000 trials)', () => {
    const r = rng(0xf051_0005);
    const WIDTHS = [-5, 0, 1, 2, 3, 4, 5, 6, 8, 12, 20, 40, Number.NaN, Number.POSITIVE_INFINITY];

    // Direct regression probe: width=3 with wide CJK char in middle of string
    const tightWin = sliceVisibleInputWindow('a漢b', 1, 3);
    expect(
      stringDisplayWidth(tightWin.visible) +
        (tightWin.cursorOffset === tightWin.visible.length ? 1 : 0),
    ).toBeLessThanOrEqual(3);
    expect(tightWin.visible.codePointAt(tightWin.cursorOffset)).toBe('漢'.codePointAt(0));

    for (let i = 0; i < 3000; i++) {
      const text = randomUnicodeText(r, 20);
      const rawCursor =
        r() < 0.1
          ? pick(r, [-10, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, text.length + 5, 1.7])
          : Math.floor(r() * (text.length + 1));

      const pos = clampCursor(text, rawCursor);
      expect(Number.isInteger(pos)).toBe(true);
      expect(pos).toBeGreaterThanOrEqual(0);
      expect(pos).toBeLessThanOrEqual(text.length);
      expect(clampCursor(text, pos)).toBe(pos);
      expect(hasLoneSurrogate(text.slice(0, pos))).toBe(false);
      expect(hasLoneSurrogate(text.slice(pos))).toBe(false);

      // Step involutions
      if (pos < text.length) {
        const right = stepCursorRight(text, pos);
        expect(right).toBeGreaterThan(pos);
        expect(stepCursorLeft(text, right)).toBe(pos);
      } else {
        expect(stepCursorRight(text, pos)).toBe(text.length);
      }
      if (pos > 0) {
        const left = stepCursorLeft(text, pos);
        expect(left).toBeLessThan(pos);
        expect(stepCursorRight(text, left)).toBe(pos);
      } else {
        expect(stepCursorLeft(text, pos)).toBe(0);
      }

      // Insert + repeated Backspace / Delete round-trip
      const chunk = randomUnicodeText(r, 4);
      const inserted = insertAtCursor(text, pos, chunk);
      expect(hasLoneSurrogate(inserted.text)).toBe(false);
      expect(inserted.cursor).toBe(pos + chunk.length);
      expect(stringDisplayWidth(inserted.text)).toBe(
        stringDisplayWidth(text) + stringDisplayWidth(chunk),
      );

      const cpCount = countCodePoints(chunk);
      let backState = inserted;
      for (let k = 0; k < cpCount; k++) {
        backState = backspaceAtCursor(backState.text, backState.cursor);
      }
      expect(backState).toEqual({ text, cursor: pos });

      let delState = { text: inserted.text, cursor: pos };
      for (let k = 0; k < cpCount; k++) {
        delState = deleteAtCursor(delState.text, delState.cursor);
      }
      expect(delState).toEqual({ text, cursor: pos });

      // Line start / end partition
      const toStart = deleteToLineStart(text, pos);
      const toEnd = deleteToLineEnd(text, pos);
      expect(toEnd.text + toStart.text).toBe(text);
      expect(toStart.cursor).toBe(0);
      expect(toEnd.cursor).toBe(pos);

      // Word motion bounds & surrogate safety
      const wLeft = moveCursorWordLeft(text, pos);
      const wRight = moveCursorWordRight(text, pos);
      expect(wLeft).toBeGreaterThanOrEqual(0);
      expect(wLeft).toBeLessThanOrEqual(pos);
      expect(clampCursor(text, wLeft)).toBe(wLeft);
      expect(wRight).toBeGreaterThanOrEqual(pos);
      expect(wRight).toBeLessThanOrEqual(text.length);
      expect(clampCursor(text, wRight)).toBe(wRight);

      const delWordAfter = deleteWordAfterCursor(text, pos);
      expect(delWordAfter).toEqual({
        text: text.slice(0, pos) + text.slice(wRight),
        cursor: pos,
      });

      const delWordBefore = deleteWordBeforeCursor(text, pos);
      expect(delWordBefore.cursor).toBeLessThanOrEqual(pos);
      expect(hasLoneSurrogate(delWordBefore.text)).toBe(false);

      // sliceVisibleInputWindow invariants
      const maxWidth = pick(r, WIDTHS);
      const win = sliceVisibleInputWindow(text, rawCursor, maxWidth);
      expect(hasLoneSurrogate(win.visible)).toBe(false);
      expect(win.cursorOffset).toBeGreaterThanOrEqual(0);
      expect(win.cursorOffset).toBeLessThanOrEqual(win.visible.length);
      expect(clampCursor(win.visible, win.cursorOffset)).toBe(win.cursorOffset);

      const effectiveMaxCols = Number.isNaN(maxWidth)
        ? 3
        : Number.isFinite(maxWidth)
          ? Math.max(3, Math.floor(maxWidth))
          : Number.POSITIVE_INFINITY;
      const renderedCols =
        stringDisplayWidth(win.visible) + (win.cursorOffset === win.visible.length ? 1 : 0);
      expect(renderedCols).toBeLessThanOrEqual(effectiveMaxCols);

      if (pos === text.length) {
        expect(win.cursorOffset).toBe(win.visible.length);
      } else {
        expect(win.cursorOffset).toBeLessThan(win.visible.length);
        expect(win.visible.codePointAt(win.cursorOffset)).toBe(text.codePointAt(pos));
      }
    }
  });

  it('search matchers, phase cycling, and Arrange card drop zones uphold structural invariants (400 trials)', () => {
    const r = rng(0xf051_0006);

    for (const phase of ['dump', 'triage', 'agenda'] as const) {
      expect(cycleWorkflowPhase(cycleWorkflowPhase(phase, 1), -1)).toBe(phase);
      expect(cycleWorkflowPhase(cycleWorkflowPhase(cycleWorkflowPhase(phase, 1), 1), 1)).toBe(phase);
    }

    for (let trial = 0; trial < 400; trial++) {
      const len = Math.floor(r() * 20);
      const slots = Array.from({ length: len }, () =>
        r() < 0.25
          ? { kind: 'ghost' as const }
          : { kind: 'task' as const, task: { title: randomPhrase(r, 1, 3) } },
      );
      const query = r() < 0.2 ? '' : r() < 0.35 ? 'ghost' : pick(r, WORD_POOL).slice(0, 3);
      const matches = findTimelineSearchMatches(slots, query);

      // Strictly ascending within bounds
      for (let i = 0; i < matches.length; i++) {
        expect(matches[i]!).toBeGreaterThanOrEqual(0);
        expect(matches[i]!).toBeLessThan(len);
        if (i > 0) expect(matches[i]!).toBeGreaterThan(matches[i - 1]!);
      }

      // Full wrap-around traversal visits every match exactly once
      if (matches.length === 0) {
        expect(resolveNextSearchMatchIndex(matches, 0, 1, true)).toBeNull();
        expect(resolveNextSearchMatchIndex(matches, 0, -1, false)).toBeNull();
      } else {
        let cur = matches[0]!;
        const visitedFwd: number[] = [];
        for (let k = 0; k < matches.length; k++) {
          cur = resolveNextSearchMatchIndex(matches, cur, 1, false)!;
          visitedFwd.push(cur);
        }
        expect(new Set(visitedFwd).size).toBe(matches.length);
        expect(cur).toBe(matches[0]!);

        cur = matches[0]!;
        const visitedBwd: number[] = [];
        for (let k = 0; k < matches.length; k++) {
          cur = resolveNextSearchMatchIndex(matches, cur, -1, false)!;
          visitedBwd.push(cur);
        }
        expect(new Set(visitedBwd).size).toBe(matches.length);
        expect(cur).toBe(matches[0]!);
      }

      const laterTasks = slots
        .filter((s) => s.kind === 'task' && s.task)
        .map((s) => ({ title: s.task!.title }));
      const laterMatches = findLaterSearchMatches(laterTasks, query);
      for (let i = 1; i < laterMatches.length; i++) {
        expect(laterMatches[i]!).toBeGreaterThan(laterMatches[i - 1]!);
      }

      // Arrange card drop zone monotonicity & non-finite safety
      const rectTop = -50 + r() * 300;
      const rectHeight = pick(r, [-10, 0, Number.NaN, 10, 32, 64, 120]);
      const allowGroupInto = r() < 0.5;
      const orderRank = { before: 0, into: 1, after: 2 } as const;
      let prevRank = -1;
      for (let step = -2; step <= 12; step++) {
        const y = rectTop + (Number.isFinite(rectHeight) && rectHeight > 0 ? (rectHeight * step) / 10 : step * 5);
        const zone = computeArrangeCardDropZone(y, rectTop, rectHeight, allowGroupInto);
        if (!allowGroupInto || !Number.isFinite(rectHeight) || rectHeight <= 0) {
          expect(zone).not.toBe('into');
        }
        if (Number.isFinite(rectHeight) && rectHeight > 0) {
          expect(orderRank[zone]).toBeGreaterThanOrEqual(prevRank);
          prevRank = orderRank[zone];
        }
      }

      // Contextual Quick-Add resolution & localized status across all locales
      const qaTimeline = slots.map((s, idx) =>
        s.kind === 'ghost'
          ? { kind: 'ghost' as const }
          : { kind: 'task' as const, anchored: r() < 0.35, task: { id: `qa-${idx}` } },
      );
      const loc = pick(r, ['en', 'hu', 'de'] as const);
      const tr = createTranslator(undefined, loc);
      const qaRes = resolveContextualQuickAdd(
        {
          phase: pick(r, ['dump', 'triage', 'agenda'] as const),
          laterOpen: r() < 0.25,
          selectedLaterTaskId: r() < 0.5 ? 'later-sel' : null,
          timeline: qaTimeline,
          selectedIndex: Math.floor(r() * (qaTimeline.length + 2)) - 1,
        },
        tr,
      );
      expect(qaRes.promptLabel.length).toBeGreaterThan(0);
      expect(qaRes.placeholder.length).toBeGreaterThan(0);
      const statusMsg = formatQuickAddStatus('Test', qaRes.placement, tr);
      expect(statusMsg).toContain('Test');
    }
  });

  it('liquid reorder & Arrange drop target helpers align with CoreStateMachine + calculateTimeline and resist prototype keys (400 trials)', () => {
    const r = rng(0xf051_0007);
    const now = new Date('2026-12-05T10:00:00Z');

    for (let trial = 0; trial < 400; trial++) {
      let seq = 0;
      const machine = new CoreStateMachine({
        idGenerator: () => `t-${trial}-${++seq}`,
        timeZone: 'UTC',
      });

      const count = 2 + Math.floor(r() * 8);
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        const task = machine.captureThought(`Task ${i}`, now);
        ids.push(task.id);
      }
      machine.finishDump();
      machine.acceptAllTriage();

      for (const id of ids) {
        const steps = Math.floor(r() * 5) - 2;
        for (let s = 0; s < Math.abs(steps); s++) {
          machine.stepTaskDuration(id, steps > 0 ? 'up' : 'down');
        }
        const kind = r();
        if (kind < 0.25) {
          const offsetMin = pick(r, [-30, 0, 15, 30, 60, 120]);
          const dueDate = new Date(now.getTime() + offsetMin * 60_000);
          machine.setAnchored(id, true, formatLocalIsoDateTime(dueDate, { timeZone: 'UTC' }));
        } else if (kind < 0.42) {
          const doneDate = new Date(now.getTime() - (10 + Math.floor(r() * 90)) * 60_000);
          machine.setStatus(id, 'done', doneDate);
        }
      }

      // Prototype-key safety on root & sub-agenda reorder helpers
      for (const pk of PROTOTYPE_KEYS) {
        expect(getLiquidReorderTargetIndex(machine.state, pk, 1)).toBeNull();
        expect(getLiquidReorderTargetIndex(machine.state, pk, -1)).toBeNull();
        expect(canReorderLiquidTask(machine.state, pk, 1)).toBe(false);
        expect(getSubAgendaLiquidReorderSteps(machine.state, pk, ids[0]!, 1)).toBeNull();
        expect(getSubAgendaLiquidReorderSteps(machine.state, ids[0]!, pk, 1)).toBeNull();
        expect(canReorderSubAgendaLiquidTask(machine.state, pk, ids[0]!, 1)).toBe(false);
      }

      // Root reorder invariants
      for (const id of machine.state.nowOrder) {
        const task = machine.state.tasks[id]!;
        const idx = machine.state.nowOrder.indexOf(id);
        for (const delta of [-1, 1] as const) {
          const targetIdx = getLiquidReorderTargetIndex(machine.state, id, delta);
          expect(canReorderLiquidTask(machine.state, id, delta)).toBe(targetIdx !== null);
          if (task.anchored || isPinnedDoneTask(task)) {
            expect(targetIdx).toBeNull();
          } else if (targetIdx !== null) {
            expect(targetIdx).toBeGreaterThanOrEqual(0);
            expect(targetIdx).toBeLessThan(machine.state.nowOrder.length);
            expect(Math.sign(targetIdx - idx)).toBe(delta);
            // Every skipped item strictly between idx and targetIdx is a pinned done task
            for (let k = idx + delta; k !== targetIdx; k += delta) {
              expect(isPinnedDoneTask(machine.state.tasks[machine.state.nowOrder[k]!])).toBe(true);
            }
          }
        }
      }

      // computeLiquidDropTargetIndex against actual timeline
      const timeline = machine.getTimeline(now);
      const descriptors: TimelineDropSlotDescriptor[] = timeline.map((slot) =>
        slot.kind === 'ghost'
          ? { kind: 'ghost' }
          : {
              kind: 'task',
              taskId: slot.task.id,
              anchored: slot.anchored,
              done: slot.task.status === 'done',
            },
      );

      for (const id of machine.state.nowOrder) {
        const task = machine.state.tasks[id]!;
        if (task.anchored || isPinnedDoneTask(task)) continue;

        const currentIdx = machine.state.nowOrder.indexOf(id);
        const probeDrops = [-1, 0, Math.floor(descriptors.length / 2), descriptors.length, descriptors.length + 2, Number.NaN];
        for (const dropBefore of probeDrops) {
          const targetIdx = computeLiquidDropTargetIndex(
            descriptors,
            machine.state.nowOrder,
            id,
            dropBefore,
          );
          if (targetIdx !== null) {
            expect(Number.isInteger(targetIdx)).toBe(true);
            expect(targetIdx).toBeGreaterThanOrEqual(0);
            expect(targetIdx).toBeLessThan(machine.state.nowOrder.length);
            expect(targetIdx).not.toBe(currentIdx);

            // Executing reorderNow on a fresh clone must succeed
            const cloned = new CoreStateMachine({
              initialState: machine.state,
              timeZone: 'UTC',
            });
            expect(() => cloned.reorderNow(id, targetIdx)).not.toThrow();
            expect(cloned.state.nowOrder.indexOf(id)).toBe(targetIdx);
            // Re-running calculateTimeline must remain valid
            const nextTl = calculateTimeline(
              cloned.state.nowOrder.map((tid) => cloned.state.tasks[tid]!),
              now,
              Object.values(cloned.state.tasks),
              { timeZone: 'UTC' },
            );
            expect(nextTl.length).toBeGreaterThanOrEqual(0);
          }
        }
      }

      // Sub-agenda reorder + drop parity
      const parentId = ids[0]!;
      const sub1 = machine.addSubtaskToParent(parentId, 'Sub 1', now);
      const sub2 = machine.addSubtaskToParent(parentId, 'Sub 2', now);
      const sub3 = machine.addSubtaskToParent(parentId, 'Sub 3', now);
      if (r() < 0.5) {
        machine.setStatus(sub2.id, 'done', new Date(now.getTime() - 30 * 60_000));
      }
      const directIds = getDirectLinkedTaskIds(
        machine.state.tasks[parentId]!,
        Object.values(machine.state.tasks),
        { includeDone: true },
      );
      const subTl = machine.getSubAgendaTimeline(parentId, now);
      const subDescs: TimelineDropSlotDescriptor[] = subTl.map((slot) =>
        slot.kind === 'ghost'
          ? { kind: 'ghost' }
          : {
              kind: 'task',
              taskId: slot.task.id,
              anchored: slot.anchored,
              done: slot.task.status === 'done',
            },
      );

      for (const sid of [sub1.id, sub2.id, sub3.id]) {
        const steps = getSubAgendaLiquidReorderSteps(machine.state, parentId, sid, 1, directIds);
        expect(canReorderSubAgendaLiquidTask(machine.state, parentId, sid, 1, directIds)).toBe(
          steps !== null,
        );
        const dropSteps = computeSubAgendaLiquidDropSteps(subDescs, directIds, sid, 0);
        expect(Number.isInteger(dropSteps)).toBe(true);
      }
    }
  });

  it('findGroupParentCandidates never suggests self, sourceParent, external notes, or cycle-creating parents (300 trials)', () => {
    const r = rng(0xf051_0008);
    const LIMITS = [undefined, 0, -5, 1, 5, 20, Number.NaN];

    for (let trial = 0; trial < 300; trial++) {
      let seq = 0;
      const machine = new CoreStateMachine({
        idGenerator: () => `g-${trial}-${++seq}`,
        timeZone: 'UTC',
      });

      const n = 3 + Math.floor(r() * 8);
      const managedIds: string[] = [];
      for (let i = 0; i < n; i++) {
        const t = machine.captureThought(randomPhrase(r, 1, 3));
        managedIds.push(t.id);
      }
      machine.finishDump();
      for (const id of managedIds) {
        const roll = r();
        if (roll < 0.6) machine.triageNext('now');
        else if (roll < 0.85) machine.triageNext('later');
        else break;
      }

      // Add 1-2 read-only external notes
      const ext1 = machine.addExternalNote(`Projects/External ${trial}.md`, {
        placement: { target: 'now-after' },
      });

      // Add some parent -> child links (forming a DAG)
      for (let i = 0; i < managedIds.length; i++) {
        for (let j = i + 1; j < managedIds.length; j++) {
          if (r() < 0.2) {
            try {
              machine.addExistingSubtaskToParent(managedIds[i]!, managedIds[j]!);
            } catch {
              // ignore cycle/duplicate
            }
          }
        }
      }

      const childCount = 1 + Math.floor(r() * 3);
      const childIds = Array.from({ length: childCount }, () =>
        r() < 0.15 ? ext1.id : pick(r, managedIds),
      );
      const sourceParentId =
        r() < 0.25 ? pick(r, PROTOTYPE_KEYS) : r() < 0.5 ? pick(r, managedIds) : null;
      const query = r() < 0.4 ? '' : pick(r, WORD_POOL).slice(0, 3);
      const limit = pick(r, LIMITS);

      const candidates = findGroupParentCandidates(machine.state, childIds, query, {
        sourceParentId,
        ...(limit !== undefined ? { limit } : {}),
      });

      const expectedCap =
        limit === undefined || Number.isNaN(limit)
          ? 20
          : limit <= 0
            ? 0
            : Math.floor(limit);
      expect(candidates.length).toBeLessThanOrEqual(expectedCap);

      const taskMap = toTaskMap(Object.values(machine.state.tasks));
      const linkIndex = buildTaskLinkIndex(taskMap);
      const cachedCandidates = findGroupParentCandidates(machine.state, childIds, query, {
        sourceParentId,
        ...(limit !== undefined ? { limit } : {}),
        taskMap,
        linkIndex,
      });
      expect(cachedCandidates.map((c) => c.task.id)).toEqual(candidates.map((c) => c.task.id));
      const uniqueChildren = [...new Set(childIds)].filter((id) => taskMap.has(id));

      for (const cand of candidates) {
        expect(uniqueChildren.includes(cand.task.id)).toBe(false);
        expect(cand.task.id).not.toBe(sourceParentId);
        expect(isExternalTask(cand.task)).toBe(false);
        for (const cid of uniqueChildren) {
          expect(wouldCreateTaskCycle(cand.task.id, cid, taskMap, linkIndex)).toBe(false);
        }
      }

      // Top candidate must actually succeed in CoreStateMachine.groupTasksIntoParent!
      if (candidates.length > 0 && uniqueChildren.length > 0) {
        const cloned = new CoreStateMachine({ initialState: machine.state, timeZone: 'UTC' });
        const validSourceParent =
          sourceParentId &&
          Object.prototype.hasOwnProperty.call(machine.state.tasks, sourceParentId) &&
          !isExternalTask(machine.state.tasks[sourceParentId]!)
            ? sourceParentId
            : null;
        expect(() =>
          cloned.groupTasksIntoParent(
            uniqueChildren,
            candidates[0]!.task.id,
            validSourceParent ? { sourceParentId: validSourceParent } : undefined,
          ),
        ).not.toThrow();
      }
    }
  });

  it('formatDuration and formatDurationBadge never produce malformed output or "0m" badges (1,000 trials)', () => {
    const r = rng(0xf051_0009);
    const EDGE_VALUES = [
      -100,
      -0.6,
      -0.1,
      0,
      0.1,
      0.4,
      0.5,
      1,
      59.6,
      60,
      60.4,
      60.6,
      61,
      120,
      1440,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];

    for (let i = 0; i < 1000; i++) {
      const own = i < EDGE_VALUES.length ? EDGE_VALUES[i]! : (r() - 0.1) * 1600;
      const rollup = r() < 0.25 ? pick(r, EDGE_VALUES) : Math.max(0, own) + r() * 300;
      const linked = Math.floor(r() * 5);

      const formatted = formatDuration(own);
      expect(formatted).toMatch(/^(\d+m|\d+h( \d+m)?)$/);

      const badge = formatDurationBadge(own, rollup, linked);
      if (!Number.isFinite(rollup) || Math.round(rollup) <= 0) {
        expect(badge).toBe('');
      } else {
        expect(badge).not.toBe('');
        expect(badge).not.toBe('0m');
        expect(badge).not.toContain('(0m +');
      }
    }
  });

  it('i18n catalogs & interpolation resist prototype keys; time & types helpers uphold round-trip and stepping bounds (500 trials)', () => {
    const r = rng(0xf051_000a);
    const VALID_CATALOGS = new Set([EN_MESSAGES, HU_MESSAGES, DE_MESSAGES]);
    const ZONES = ['UTC', 'America/New_York', 'Europe/Budapest', 'Asia/Tokyo', 'Pacific/Auckland'];

    // 1. i18n prototype safety
    for (const pk of PROTOTYPE_KEYS) {
      expect(getMessageCatalog(pk)).toBe(EN_MESSAGES);
      expect(getMessageCatalog(`${pk}-US`)).toBe(EN_MESSAGES);
      const rendered = formatMessage(`Hello {${pk}} and {title}`, { title: 'Spec' });
      expect(rendered).toBe(`Hello {${pk}} and Spec`);
    }

    for (let i = 0; i < 500; i++) {
      const loc = pick(r, ['en', 'hu', 'de', 'hu-HU', 'DE_at', 'fr', '', '  ', ...PROTOTYPE_KEYS]);
      const cat = getMessageCatalog(loc);
      expect(VALID_CATALOGS.has(cat)).toBe(true);
      const tr = createTranslator(undefined, loc);
      expect(typeof tr('app.name')).toBe('string');
      expect(tr('app.name').length).toBeGreaterThan(0);

      // 2. Timezone round-trip & floorToMinute invariants
      // Pick unambiguous dates/times across the year (avoiding 01:00–03:00 DST gap/overlap hours)
      const year = 2024 + Math.floor(r() * 5);
      const month = 1 + Math.floor(r() * 12);
      const day = 1 + Math.floor(r() * 28);
      const hour = pick(r, [0, 4, 8, 12, 16, 20, 23]);
      const minute = Math.floor(r() * 60);
      const second = Math.floor(r() * 60);
      const tz = pick(r, ZONES);
      const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, Math.floor(r() * 1000)));

      const floored = floorToMinute(date, { timeZone: tz });
      expect(floored.getTime() % 60_000).toBe(0);
      expect(floored.getTime()).toBeLessThanOrEqual(date.getTime());
      expect(date.getTime() - floored.getTime()).toBeLessThan(60_000);

      const isoLocal = formatLocalIsoDateTime(floored, { timeZone: tz });
      expect(isValidIsoTimestamp(isoLocal)).toBe(true);
      const reparsedMs = parseTimestampInTimeZone(isoLocal, { timeZone: tz });
      expect(Number.isFinite(reparsedMs)).toBe(true);
      expect(formatLocalIsoDateTime(new Date(reparsedMs), { timeZone: tz })).toBe(isoLocal);

      // Impossible calendar dates are always rejected
      expect(isValidIsoTimestamp('2026-02-29T10:00:00')).toBe(false);
      expect(isValidIsoTimestamp('2026-02-30T10:00:00')).toBe(false);
      expect(isValidIsoTimestamp('2026-04-31T10:00:00')).toBe(false);

      // DST spring-forward and fall-back instants always parse finitely without looping
      const dstSpring = parseTimestampInTimeZone('2026-03-08T02:30:00', { timeZone: 'America/New_York' });
      const dstFall = parseTimestampInTimeZone('2026-11-01T01:30:00', { timeZone: 'America/New_York' });
      expect(Number.isFinite(dstSpring)).toBe(true);
      expect(Number.isFinite(dstFall)).toBe(true);

      // 3. types.ts invariants: sanitizeSlug, buildExternalTaskId, duration stepping, normalizeDuration
      const rawTitle = randomUnicodeText(r, 30);
      const slug = sanitizeSlug(rawTitle);
      expect(slug).toMatch(/^[a-z0-9-]+$/);
      expect(slug.length).toBeGreaterThanOrEqual(1);
      expect(slug.length).toBeLessThanOrEqual(60);
      expect(slug.startsWith('-')).toBe(false);
      expect(slug.endsWith('-')).toBe(false);
      expect(sanitizeSlug(slug)).toBe(slug);

      const extPath = `${pick(r, ['', '/', '\\', ' / ', 'Projects/', 'Projects\\'])}${rawTitle}.md`;
      const extId = buildExternalTaskId(extPath);
      expect(extId).toMatch(/^ext-[0-9a-f]{8}-[a-z0-9-]+$/);
      expect(extId).not.toMatch(/[#|\[\]\r\n\\/\s]/);
      expect(buildExternalTaskId(extPath.replace(/\\/g, '/').replace(/^[\s/]+/, ''))).toBe(extId);

      const rawDur = pick(r, [-50, -1, 0, 1, 15, 30, 300, 360, 1440, 2000, Number.NaN, Number.POSITIVE_INFINITY, Math.floor(r() * 1500)]);
      const up = stepDurationUp(rawDur);
      const down = stepDurationDown(rawDur);
      expect(Number.isFinite(up)).toBe(true);
      expect(up).toBeGreaterThanOrEqual(0);
      expect(up).toBeLessThanOrEqual(1440);
      expect(Number.isFinite(down)).toBe(true);
      expect(down).toBeGreaterThanOrEqual(0);
      expect(down).toBeLessThanOrEqual(1440);
      if (Number.isFinite(rawDur) && rawDur >= 0 && rawDur < 1440) {
        expect(up).toBeGreaterThan(rawDur);
      }
      if (Number.isFinite(rawDur) && rawDur > 0 && rawDur <= 1440) {
        expect(down).toBeLessThan(rawDur);
      }

      const norm = normalizeDuration(rawDur);
      expect(Number.isFinite(norm)).toBe(true);
      expect(norm).toBeGreaterThanOrEqual(0);
    }
  });
});
