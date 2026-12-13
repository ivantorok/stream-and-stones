import { describe, expect, it } from 'vitest';
import {
  AGENDA_HISTORY_FILENAME,
  buildVaultPathIndex,
  buildVisibleFileTreeRows,
  CoreStateMachine,
  fastSearchVaultIndex,
  fuzzyScore,
  fuzzySearchDirectoryEntries,
  fuzzySearchMarkdownFiles,
  fuzzySearchTasks,
  normalizeVaultFolder,
  scoreMarkdownFileSearchMatch,
  sortDirectoryEntries,
  sortMarkdownFileCandidates,
  splitPathPrefixQuery,
  type DirectoryEntry,
  type EngineState,
  type TaskNode,
} from '../../src/core/index.js';

function createMockTask(id: string, title: string, status: 'todo' | 'done' = 'todo'): TaskNode {
  return {
    id,
    title,
    status,
    anchored: false,
    duration: 30,
    links: [],
    body: `# ${title}\n`,
  };
}

describe('Fuzzy search (src/core/fuzzy.ts)', () => {
  it('handles empty needles and exact matches deterministically', () => {
    expect(fuzzyScore('Write spec', '').matches).toBe(true);
    expect(fuzzyScore('Write spec', '').score).toBe(0);

    const exact = fuzzyScore('Write spec', 'Write spec');
    expect(exact.matches).toBe(true);
    expect(exact.score).toBe(1000);
  });

  it('rewards prefix matches and word boundary substrings', () => {
    const prefix = fuzzyScore('Write documentation', 'write');
    const inside = fuzzyScore('Rewrite documentation', 'write');
    expect(prefix.matches).toBe(true);
    expect(inside.matches).toBe(true);
    expect(prefix.score).toBeGreaterThan(inside.score);

    const wordBoundary = fuzzyScore('Project alpha-review', 'alpha');
    const midWord = fuzzyScore('Project balphak', 'alpha');
    expect(wordBoundary.score).toBeGreaterThan(midWord.score);
  });

  it('supports subsequence fuzzy matching and rejects non-matches', () => {
    const subseq = fuzzyScore('deploy production service', 'dps');
    expect(subseq.matches).toBe(true);
    expect(subseq.score).toBeGreaterThan(0);

    const noMatch = fuzzyScore('hello world', 'xyz');
    expect(noMatch.matches).toBe(false);
    expect(noMatch.score).toBe(0);
  });

  it('ranks search results and tags queue membership accurately', () => {
    const t1 = createMockTask('t1', 'Fix authentication crash', 'todo');
    const t2 = createMockTask('t2', 'Write authentication guide', 'done');
    const t3 = createMockTask('t3', 'Refactor database client', 'todo');

    const state: EngineState = {
      phase: 'agenda',
      tasks: { t1, t2, t3 },
      triageQueue: ['t2'],
      nowOrder: ['t1'],
      laterOrder: ['t3'],
      history: [],
      future: [],
    };

    const matches = fuzzySearchTasks([t1, t2, t3], 'auth', state);
    expect(matches.length).toBe(2);
    expect(matches[0]!.task.id).toBe('t1');
    expect(matches[0]!.inAgenda).toBe(true);
    expect(matches[0]!.inTriage).toBe(false);

    expect(matches[1]!.task.id).toBe('t2');
    expect(matches[1]!.inTriage).toBe(true);
    expect(matches[1]!.task.status).toBe('done');

    // Prefer todo over done when score ties
    const tied1 = createMockTask('done-task', 'Code review', 'done');
    const tied2 = createMockTask('todo-task', 'Code review', 'todo');
    const ranked = fuzzySearchTasks([tied1, tied2], 'code');
    expect(ranked[0]!.task.id).toBe('todo-task');
  });

  it('excludes specified task IDs from search results', () => {
    const t1 = createMockTask('t1', 'Buy coffee', 'todo');
    const t2 = createMockTask('t2', 'Drink coffee', 'todo');
    const matches = fuzzySearchTasks([t1, t2], 'coffee', undefined, { excludeIds: ['t1'] });
    expect(matches.map((m) => m.task.id)).toEqual(['t2']);
  });
});

describe('Re-add existing tasks (src/core/state.ts)', () => {
  it('re-adds a completed task into Agenda and reopens it to todo by default', () => {
    const t1 = createMockTask('t1', 'Prepare presentation', 'done');
    const t2 = createMockTask('t2', 'Existing agenda task', 'todo');

    const machine = new CoreStateMachine({
      initialState: {
        phase: 'agenda',
        tasks: { t1, t2 },
        triageQueue: [],
        nowOrder: ['t2'],
        laterOrder: [],
        history: [],
        future: [],
      },
      defaultDurationMinutes: 30,
    });

    machine.readdExistingTask('t1', { target: 'now-after', afterTaskId: 't2' });
    expect(machine.state.nowOrder).toEqual(['t2', 't1']);
    expect(machine.state.tasks['t1']?.status).toBe('todo');

    // Undo restores done status and previous nowOrder
    machine.undo();
    expect(machine.state.nowOrder).toEqual(['t2']);
    expect(machine.state.tasks['t1']?.status).toBe('done');

    // Redo re-applies reopening and placement
    machine.redo();
    expect(machine.state.nowOrder).toEqual(['t2', 't1']);
    expect(machine.state.tasks['t1']?.status).toBe('todo');
  });

  it('re-adds into Triage next and Triage end without duplication', () => {
    const t1 = createMockTask('t1', 'Review PR', 'todo');
    const t2 = createMockTask('t2', 'Triage item 1', 'todo');
    const t3 = createMockTask('t3', 'Triage item 2', 'todo');

    const machine = new CoreStateMachine({
      initialState: {
        phase: 'triage',
        tasks: { t1, t2, t3 },
        triageQueue: ['t2', 't3'],
        nowOrder: [],
        laterOrder: ['t1'],
        history: [],
        future: [],
      },
      defaultDurationMinutes: 30,
    });

    // Re-add t1 to triage-next (inserts at index 1 behind current cursor item)
    machine.readdExistingTask('t1', { target: 'triage-next' });
    expect(machine.state.triageQueue).toEqual(['t2', 't1', 't3']);
    expect(machine.state.laterOrder).toEqual([]); // Removed from Later

    // Re-add t1 to triage-end
    machine.readdExistingTask('t1', { target: 'triage-end' });
    expect(machine.state.triageQueue).toEqual(['t2', 't3', 't1']);
  });

  it('links an existing task into a parent sub-agenda without duplicate files', () => {
    const parent = createMockTask('parent', 'Parent milestone', 'todo');
    const child = createMockTask('child', 'Child task', 'done');

    const machine = new CoreStateMachine({
      initialState: {
        phase: 'agenda',
        tasks: { parent, child },
        triageQueue: [],
        nowOrder: ['parent'],
        laterOrder: [],
        history: [],
        future: [],
      },
      defaultDurationMinutes: 30,
    });

    machine.addExistingSubtaskToParent('parent', 'child');
    const updatedParent = machine.state.tasks['parent']!;
    expect(updatedParent.links).toContain('child');
    expect(updatedParent.body).toContain('[[child|Child task]]');
    expect(machine.state.tasks['child']?.status).toBe('todo');

    machine.undo();
    expect(machine.state.tasks['parent']?.links).toEqual([]);
    expect(machine.state.tasks['child']?.status).toBe('done');
  });

  it('sorts and fuzzy-searches Markdown file candidates (excluding stream-and-stones.md and dotfiles, agenda-*.md newest-first) (079)', () => {
    const sorted = sortMarkdownFileCandidates([
      { name: 'stream-and-stones.md', mtimeMs: 9999 },
      { name: '.hidden.md', mtimeMs: 9999 },
      { name: 'notes.md', mtimeMs: 500 },
      { name: 'agenda-2026-11-20.md', mtimeMs: 100 },
      { name: 'agenda-2026-11-28.md', mtimeMs: 300 },
      { name: 'sprint-plan.md', mtimeMs: 900 },
    ]);
    const names = sorted.map((c) => c.name);
    expect(names).toEqual([
      'agenda-2026-11-28.md',
      'agenda-2026-11-20.md',
      'sprint-plan.md',
      'notes.md',
    ]);

    expect(fuzzySearchMarkdownFiles(names, '').map((m) => m.name)).toEqual(names);
    expect(fuzzySearchMarkdownFiles(names, '28')[0]?.name).toBe('agenda-2026-11-28.md');
    expect(fuzzySearchMarkdownFiles(names, 'spr')[0]?.name).toBe('sprint-plan.md');
    expect(fuzzySearchMarkdownFiles(names, 'zzz')).toEqual([]);
  });

  it('excludes agenda-history.md and supports directory tree sorting, flattening, and path-prefix queries (132)', () => {
    const filtered = sortMarkdownFileCandidates([
      { name: AGENDA_HISTORY_FILENAME, mtimeMs: 9999 },
      { name: 'exports/agenda-2026-12-04.md', mtimeMs: 500 },
      { name: 'notes/plan.md', mtimeMs: 800 },
    ]);
    expect(filtered.map((c) => c.name)).toEqual([
      'exports/agenda-2026-12-04.md',
      'notes/plan.md',
    ]);

    const rawEntries: DirectoryEntry[] = [
      { name: '.git', path: '.git', kind: 'dir' },
      { name: 'node_modules', path: 'node_modules', kind: 'dir' },
      { name: 'zebra', path: 'zebra', kind: 'dir' },
      { name: 'alpha', path: 'alpha', kind: 'dir' },
      { name: 'readme.txt', path: 'readme.txt', kind: 'file', mtimeMs: 999 },
      { name: 'stream-and-stones.md', path: 'stream-and-stones.md', kind: 'file', mtimeMs: 999 },
      { name: AGENDA_HISTORY_FILENAME, path: AGENDA_HISTORY_FILENAME, kind: 'file', mtimeMs: 999 },
      { name: 'notes.md', path: 'notes.md', kind: 'file', mtimeMs: 300 },
      { name: 'agenda-2026-12-01.md', path: 'agenda-2026-12-01.md', kind: 'file', mtimeMs: 100 },
      { name: 'agenda-2026-12-04.md', path: 'agenda-2026-12-04.md', kind: 'file', mtimeMs: 200 },
    ];
    const sorted = sortDirectoryEntries(rawEntries);
    expect(sorted.map((e) => `${e.kind}:${e.name}`)).toEqual([
      'dir:alpha',
      'dir:zebra',
      'file:agenda-2026-12-04.md',
      'file:agenda-2026-12-01.md',
      'file:notes.md',
    ]);

    const treeRows = buildVisibleFileTreeRows(
      {
        '': sorted,
        alpha: [
          { name: 'nested', path: 'alpha/nested', kind: 'dir' },
          { name: 'launch.md', path: 'alpha/launch.md', kind: 'file', mtimeMs: 50 },
        ],
        'alpha/nested': [
          { name: 'agenda-sub.md', path: 'alpha/nested/agenda-sub.md', kind: 'file', mtimeMs: 90 },
        ],
      },
      ['alpha', 'alpha/nested'],
      { includeParent: true },
    );
    expect(treeRows.map((r) => `${r.depth}:${r.kind}:${r.label}`)).toEqual([
      '0:parent:../',
      '0:dir:alpha/',
      '1:dir:nested/',
      '2:file:agenda-sub.md',
      '1:file:launch.md',
      '0:dir:zebra/',
      '0:file:agenda-2026-12-04.md',
      '0:file:agenda-2026-12-01.md',
      '0:file:notes.md',
    ]);
    expect(treeRows[3]?.isAgendaExport).toBe(true);

    const dirFuzzy = fuzzySearchDirectoryEntries(sorted, 'zeb');
    expect(dirFuzzy.map((m) => m.entry.name)).toEqual(['zebra']);
    const fileFuzzy = fuzzySearchDirectoryEntries(sorted, 'not');
    expect(fileFuzzy.map((m) => m.entry.name)).toEqual(['notes.md']);

    expect(splitPathPrefixQuery('sprint')).toBeNull();
    expect(splitPathPrefixQuery('exports/ag')).toEqual({
      dirPrefix: 'exports/',
      nameQuery: 'ag',
      isExternalOrRoot: false,
    });
    expect(splitPathPrefixQuery('../notes/spr')).toEqual({
      dirPrefix: '../notes/',
      nameQuery: 'spr',
      isExternalOrRoot: true,
    });
    expect(splitPathPrefixQuery('~/vault/')).toEqual({
      dirPrefix: '~/vault/',
      nameQuery: '',
      isExternalOrRoot: true,
    });
    expect(splitPathPrefixQuery('/tmp/plan.md')).toEqual({
      dirPrefix: '/tmp/',
      nameQuery: 'plan.md',
      isExternalOrRoot: true,
    });
    expect(splitPathPrefixQuery('C:\\notes\\a')).toEqual({
      dirPrefix: 'C:/notes/',
      nameQuery: 'a',
      isExternalOrRoot: true,
    });
  });

  it('keeps exact > prefix > substring > subsequence score hierarchy on long queries and consecutive subsequences (151)', () => {
    const longExact = 'Write a comprehensive design document for version two release';
    const exact = fuzzyScore(longExact, longExact);
    const prefix = fuzzyScore(`${longExact} draft`, longExact);
    const sub = fuzzyScore(`Review: ${longExact} draft`, longExact);
    expect(exact.score).toBe(1000);
    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(sub.score);

    const exactShort = fuzzyScore('Deploy release', 'Deploy release');
    const prefixShort = fuzzyScore('Deploy release now', 'Deploy release');
    const subseqShort = fuzzyScore('Deploy releas_e', 'Deploy release');
    expect(exactShort.score).toBeGreaterThan(prefixShort.score);
    expect(prefixShort.score).toBeGreaterThan(subseqShort.score);
  });

  it('guards buildVisibleFileTreeRows against prototype-key folders, sanitizes hostile limits, and handles NaN mtimes (151)', () => {
    const rows = buildVisibleFileTreeRows(
      {
        '': [
          { name: 'constructor', path: 'constructor', kind: 'dir' },
          { name: 'toString', path: 'toString', kind: 'dir' },
          { name: 'notes.md', path: 'notes.md', kind: 'file', mtimeMs: Number.NaN },
        ],
      },
      ['constructor', 'toString'],
    );
    expect(rows.map((r) => r.label)).toEqual(['constructor/', 'toString/', 'notes.md']);

    const sortedNaN = sortMarkdownFileCandidates([
      { name: 'b.md', mtimeMs: Number.NaN },
      { name: 'a.md', mtimeMs: 100 },
      { name: 'c.md', mtimeMs: Number.POSITIVE_INFINITY },
    ]);
    expect(sortedNaN.map((c) => c.name)).toEqual(['a.md', 'b.md', 'c.md']);

    const t1 = createMockTask('t1', 'Alpha task', 'todo');
    const t2 = createMockTask('t2', 'Beta task', 'todo');
    expect(fuzzySearchTasks([t1, t2], '', undefined, { limit: -1 })).toEqual([]);
    expect(fuzzySearchTasks([t1, t2], '', undefined, { limit: 0 })).toEqual([]);
    expect(fuzzySearchTasks([t1, t2], '', undefined, { limit: Number.NaN })).toHaveLength(2);
    expect(fuzzySearchMarkdownFiles(['a.md', 'b.md'], '', { limit: -2 })).toEqual([]);
    expect(
      fuzzySearchDirectoryEntries([{ name: 'a.md', path: 'a.md', kind: 'file' }], '', { limit: -1 }),
    ).toEqual([]);

    const vaultIndex = buildVaultPathIndex(
      Array.from({ length: 12 }, (_, i) => `Notes/Note ${i}.md`),
    );
    expect(fastSearchVaultIndex(vaultIndex, '', { limit: Number.NaN })).toHaveLength(5);
    expect(fastSearchVaultIndex(vaultIndex, 'note', { limit: Number.NaN })).toHaveLength(5);
  });

  it('normalizes vault folder prefixes uniformly across ./, ., \\, and slashes (182)', () => {
    expect(normalizeVaultFolder('')).toBe('');
    expect(normalizeVaultFolder('.')).toBe('');
    expect(normalizeVaultFolder('./')).toBe('');
    expect(normalizeVaultFolder('/./')).toBe('');
    expect(normalizeVaultFolder('./StreamAndStones/')).toBe('StreamAndStones');
    expect(normalizeVaultFolder('.\\Notes\\Sub\\')).toBe('Notes/Sub');
    expect(normalizeVaultFolder('  ///A/B///  ')).toBe('A/B');
  });

  it('ignores random ID suffixes, timestamps, and hex hashes in fuzzySearchTasks while matching slugs and literal IDs (183)', () => {
    const seedTask = createMockTask('2026-12-13-0619-aq4z-seed-task', 'Seed task', 'todo');
    const q4Task = createMockTask('2026-12-13-0619-bcde-q4-review', 'Q4 Review', 'todo');
    const cafeTask = createMockTask('2026-12-13-0619-abcd-cafe-meeting', 'Café Meeting', 'todo');
    const extTask = createMockTask('ext-a12c4e80-notes', 'Daily Notes', 'later');
    const customTask = createMockTask('custom-t1-ref', 'Custom item', 'todo');
    const tasks = [seedTask, q4Task, cafeTask, extTask, customTask];

    // Random suffix ("aq4z"), date digits ("2026", "12", "13", "06"), and external hash ("ext", "a8", "c8") must not false-match
    expect(fuzzySearchTasks(tasks, 'q4').map((m) => m.task.id)).toEqual([q4Task.id]);
    expect(fuzzySearchTasks(tasks, '12')).toEqual([]);
    expect(fuzzySearchTasks(tasks, '20')).toEqual([]);
    expect(fuzzySearchTasks(tasks, '2026')).toEqual([]);
    expect(fuzzySearchTasks(tasks, 'ext')).toEqual([]);
    expect(fuzzySearchTasks(tasks, 'a8')).toEqual([]);
    expect(fuzzySearchTasks(tasks, 'c8')).toEqual([]);

    // Slug matching still preserves accent-insensitive hits and exact slug matches
    expect(fuzzySearchTasks(tasks, 'cafe').map((m) => m.task.id)).toEqual([cafeTask.id]);
    expect(fuzzySearchTasks(tasks, 'seed-task').map((m) => m.task.id)).toEqual([seedTask.id]);
    expect(fuzzySearchTasks(tasks, 'notes').map((m) => m.task.id)).toEqual([extTask.id]);

    // Explicit >=5-char literal ID / date lookups and custom non-generated IDs still match
    expect(fuzzySearchTasks(tasks, '2026-12-13')).toHaveLength(3);
    expect(fuzzySearchTasks(tasks, '0619-aq4z').map((m) => m.task.id)).toEqual([seedTask.id]);
    expect(fuzzySearchTasks(tasks, 'ext-a12c4e80').map((m) => m.task.id)).toEqual([extTask.id]);
    expect(fuzzySearchTasks(tasks, seedTask.id).map((m) => m.task.id)).toEqual([seedTask.id]);
    expect(fuzzySearchTasks(tasks, 't1').map((m) => m.task.id)).toEqual([customTask.id]);
  });

  it('ignores random ID suffixes, timestamps, and hex hashes on structured task .md filenames across Load-File & directory pickers (184)', () => {
    const files = [
      '2026-12-13-0619-aq4z-seed-task.md',
      'StreamAndStones/2026-12-13-0619-bcde-q4-review.md',
      'ext-a12c4e80-daily-notes.md',
      'Exports/agenda-2026-12-13-08-30-00.md',
      'Projects/Q4-Roadmap.md',
    ];

    // Short/subsequence queries must not match random 4-char ID suffix ("aq4z"), date digits ("19", "2026"), or hex hash ("a8") on task files
    expect(fuzzySearchMarkdownFiles(files, 'q4').map((m) => m.name)).toEqual([
      'StreamAndStones/2026-12-13-0619-bcde-q4-review.md',
      'Projects/Q4-Roadmap.md',
    ]);
    expect(fuzzySearchMarkdownFiles(files, '19')).toEqual([]);
    expect(fuzzySearchMarkdownFiles(files, 'c8')).toEqual([]);
    expect(fuzzySearchMarkdownFiles(files, 'a8').map((m) => m.name)).toEqual([
      'Exports/agenda-2026-12-13-08-30-00.md',
    ]);
    // Non-structured agenda snapshot filenames still match date digits normally
    expect(fuzzySearchMarkdownFiles(files, '2026').map((m) => m.name)).toEqual([
      'Exports/agenda-2026-12-13-08-30-00.md',
    ]);

    // Slug, folder prefix, .md extension, and >= 5-char literal ID substrings still match structured task files
    expect(fuzzySearchMarkdownFiles(files, 'seed')[0]?.name).toBe(
      '2026-12-13-0619-aq4z-seed-task.md',
    );
    expect(fuzzySearchMarkdownFiles(files, 'seed-task').map((m) => m.name)).toEqual([
      '2026-12-13-0619-aq4z-seed-task.md',
    ]);
    expect(fuzzySearchMarkdownFiles(files, 'seed-task.md').map((m) => m.name)).toEqual([
      '2026-12-13-0619-aq4z-seed-task.md',
    ]);
    expect(fuzzySearchMarkdownFiles(files, 'stream/q4').map((m) => m.name)).toEqual([
      'StreamAndStones/2026-12-13-0619-bcde-q4-review.md',
    ]);
    expect(fuzzySearchMarkdownFiles(files, '0619-aq4z').map((m) => m.name)).toEqual([
      '2026-12-13-0619-aq4z-seed-task.md',
    ]);
    expect(fuzzySearchMarkdownFiles(files, 'ext-a12c4e80').map((m) => m.name)).toEqual([
      'ext-a12c4e80-daily-notes.md',
    ]);

    // Directory entries & scoreMarkdownFileSearchMatch (used by Browser Demo Load .md picker) uphold the same rules
    const dirEntries: DirectoryEntry[] = [
      { name: 'q4-docs', path: 'q4-docs', kind: 'dir' },
      {
        name: '2026-12-13-0619-aq4z-seed-task.md',
        path: '2026-12-13-0619-aq4z-seed-task.md',
        kind: 'file',
      },
      {
        name: '2026-12-13-0619-bcde-q4-review.md',
        path: '2026-12-13-0619-bcde-q4-review.md',
        kind: 'file',
      },
    ];
    expect(fuzzySearchDirectoryEntries(dirEntries, 'q4').map((m) => m.entry.name)).toEqual([
      'q4-docs',
      '2026-12-13-0619-bcde-q4-review.md',
    ]);
    expect(fuzzySearchDirectoryEntries(dirEntries, '19')).toEqual([]);

    expect(scoreMarkdownFileSearchMatch('StreamAndStones/2026-12-13-0619-aq4z-seed-task.md', '')).toBe(
      0,
    );
    expect(
      scoreMarkdownFileSearchMatch(
        'StreamAndStones/2026-12-13-0619-aq4z-seed-task.md',
        'q4',
        'Seed task',
      ),
    ).toBeNull();
    expect(
      scoreMarkdownFileSearchMatch(
        'StreamAndStones/2026-12-13-0619-aq4z-seed-task.md',
        '19',
        'Seed task',
      ),
    ).toBeNull();
    expect(
      scoreMarkdownFileSearchMatch(
        'StreamAndStones/2026-12-13-0619-aq4z-seed-task.md',
        'seed',
        'Seed task',
      ),
    ).toBeGreaterThan(0);
    expect(
      scoreMarkdownFileSearchMatch(
        'StreamAndStones/2026-12-13-0619-abcd-cafe.md',
        'café',
        'Café Meeting',
      ),
    ).toBeGreaterThan(0);
  });
});
