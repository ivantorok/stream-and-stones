import { describe, expect, it } from 'vitest';
import * as graphDirect from '../../src/core/graph.js';
import * as coreBarrel from '../../src/core/index.js';
import {
  buildTaskLinkIndex,
  calculateRollupDuration,
  calculateRollupSummary,
  collectCycleCreatingChildIds,
  collectReachableTaskIds,
  createIncrementalTaskLinkIndex,
  getReachableTodoDescendants,
  resolveLinkedTask,
  toTaskMap,
  wouldCreateTaskCycle,
  type TaskCollection,
  type TaskLinkIndex,
  type TaskNode,
} from '../../src/core/index.js';

function makeTask(overrides: Partial<TaskNode> & { id: string }): TaskNode {
  return {
    title: overrides.id,
    status: 'todo',
    anchored: false,
    duration: 30,
    links: [],
    ...overrides,
  };
}

describe('src/core/graph.ts — BFS Graph Walker, Link Resolution & O(N) Indexing', () => {
  describe('Barrel Export Parity (src/core/index.ts -> src/core/graph.ts)', () => {
    it('re-exports all graph utilities with exact reference identity', () => {
      expect(coreBarrel.toTaskMap).toBe(graphDirect.toTaskMap);
      expect(coreBarrel.buildTaskLinkIndex).toBe(graphDirect.buildTaskLinkIndex);
      expect(coreBarrel.createIncrementalTaskLinkIndex).toBe(graphDirect.createIncrementalTaskLinkIndex);
      expect(coreBarrel.collectCycleCreatingChildIds).toBe(graphDirect.collectCycleCreatingChildIds);
      expect(coreBarrel.collectReachableTaskIds).toBe(graphDirect.collectReachableTaskIds);
      expect(coreBarrel.resolveLinkedTask).toBe(graphDirect.resolveLinkedTask);
      expect(coreBarrel.calculateRollupSummary).toBe(graphDirect.calculateRollupSummary);
      expect(coreBarrel.calculateRollupDuration).toBe(graphDirect.calculateRollupDuration);
      expect(coreBarrel.getReachableTodoDescendants).toBe(graphDirect.getReachableTodoDescendants);
      expect(coreBarrel.wouldCreateTaskCycle).toBe(graphDirect.wouldCreateTaskCycle);
    });
  });

  describe('toTaskMap', () => {
    it('returns the input map as-is if it is already an instance of Map', () => {
      const originalMap = new Map<string, TaskNode>([
        ['t1', makeTask({ id: 't1', title: 'Task 1' })],
      ]);
      const result = toTaskMap(originalMap);
      expect(result).toBe(originalMap);
      expect(result.get('t1')?.title).toBe('Task 1');
    });

    it('transforms an array of tasks into a ReadonlyMap keyed by task ID', () => {
      const taskList = [
        makeTask({ id: 'a', title: 'Task A' }),
        makeTask({ id: 'b', title: 'Task B' }),
      ];
      const result = toTaskMap(taskList);
      expect(result.size).toBe(2);
      expect(result.get('a')?.title).toBe('Task A');
      expect(result.get('b')?.title).toBe('Task B');
      expect(result.get('c')).toBeUndefined();
    });

    it('handles an empty task collection cleanly', () => {
      const result = toTaskMap([]);
      expect(result.size).toBe(0);
      expect(result.get('any')).toBeUndefined();
    });

    it('handles duplicate IDs in arrays by preserving the last encountered task', () => {
      const duplicates = [
        makeTask({ id: 'dup', title: 'First Version', duration: 15 }),
        makeTask({ id: 'dup', title: 'Second Version', duration: 45 }),
      ];
      const result = toTaskMap(duplicates);
      expect(result.size).toBe(1);
      expect(result.get('dup')?.title).toBe('Second Version');
      expect(result.get('dup')?.duration).toBe(45);
    });
  });

  describe('buildTaskLinkIndex', () => {
    it('preserves reference identity of byId pointing to the input map', () => {
      const map = new Map<string, TaskNode>([
        ['t1', makeTask({ id: 't1', title: 'Alpha' })],
      ]);
      const index: TaskLinkIndex = buildTaskLinkIndex(map);
      expect(index.byId).toBe(map);
    });

    it('indexes tasks by exact title and lowercase title with order metadata', () => {
      const t1 = makeTask({ id: 't1', title: 'Buy Milk' });
      const t2 = makeTask({ id: 't2', title: 'Call Doctor' });
      const map = toTaskMap([t1, t2]);

      const index = buildTaskLinkIndex(map);
      expect(index.byExactTitle.get('Buy Milk')).toEqual({ task: t1, order: 0 });
      expect(index.byExactTitle.get('Call Doctor')).toEqual({ task: t2, order: 1 });
      expect(index.byLowerTitle.get('buy milk')).toEqual({ task: t1, order: 0 });
      expect(index.byLowerTitle.get('call doctor')).toEqual({ task: t2, order: 1 });
    });

    it('prioritizes active todo tasks over done tasks when titles match identically', () => {
      const doneTask = makeTask({ id: 't-done', title: 'Weekly Review', status: 'done' });
      const todoTask = makeTask({ id: 't-todo', title: 'Weekly Review', status: 'todo' });

      // Case 1: done encountered first, then todo
      const map1 = toTaskMap([doneTask, todoTask]);
      const index1 = buildTaskLinkIndex(map1);
      expect(index1.byExactTitle.get('Weekly Review')?.task.id).toBe('t-todo');
      expect(index1.byLowerTitle.get('weekly review')?.task.id).toBe('t-todo');

      // Case 2: todo encountered first, then done
      const map2 = toTaskMap([todoTask, doneTask]);
      const index2 = buildTaskLinkIndex(map2);
      expect(index2.byExactTitle.get('Weekly Review')?.task.id).toBe('t-todo');
      expect(index2.byLowerTitle.get('weekly review')?.task.id).toBe('t-todo');
    });

    it('preserves the earlier task in encounter order when multiple tasks have the same status and title', () => {
      const todo1 = makeTask({ id: 'todo-1', title: 'Inbox Zero', status: 'todo' });
      const todo2 = makeTask({ id: 'todo-2', title: 'Inbox Zero', status: 'todo' });

      const map = toTaskMap([todo1, todo2]);
      const index = buildTaskLinkIndex(map);
      expect(index.byExactTitle.get('Inbox Zero')?.task.id).toBe('todo-1');
      expect(index.byExactTitle.get('Inbox Zero')?.order).toBe(0);

      const done1 = makeTask({ id: 'done-1', title: 'Archived', status: 'done' });
      const done2 = makeTask({ id: 'done-2', title: 'Archived', status: 'done' });
      const mapDone = toTaskMap([done1, done2]);
      const indexDone = buildTaskLinkIndex(mapDone);
      expect(indexDone.byExactTitle.get('Archived')?.task.id).toBe('done-1');
      expect(indexDone.byExactTitle.get('Archived')?.order).toBe(0);
    });
  });

  describe('resolveLinkedTask — direct ID, stripped ID, title matching, and index parity', () => {
    const taskList: TaskNode[] = [
      makeTask({ id: '2026-11-25-1128-abcd-write-tests', title: 'Write Tests' }),
      makeTask({ id: 'fix-bug', title: 'Fix Bug' }),
      makeTask({ id: 'ship-feature', title: 'Ship Feature' }),
      makeTask({ id: 'old-ci-done', title: 'teszt', status: 'done' }),
      makeTask({ id: 'ci-todo', title: 'TESZT', status: 'todo' }),
      makeTask({ id: 'exact-done', title: 'Teszt', status: 'done' }),
      makeTask({ id: 'exact-todo', title: 'Teszt', status: 'todo' }),
      makeTask({ id: 'deploy-prod', title: 'Deploy / Release to Prod' }),
    ];
    const taskMap = toTaskMap(taskList);
    const linkIndex = buildTaskLinkIndex(taskMap);

    it('resolves directly by task ID with and without linkIndex', () => {
      const direct = resolveLinkedTask('fix-bug', taskMap);
      const indexed = resolveLinkedTask('fix-bug', taskMap, linkIndex);
      expect(direct?.id).toBe('fix-bug');
      expect(indexed?.id).toBe('fix-bug');
      expect(indexed).toBe(direct);
    });

    it('resolves by stripped ID with path and .md extension with and without linkIndex', () => {
      const direct = resolveLinkedTask('StreamAndStones/fix-bug.md', taskMap);
      const indexed = resolveLinkedTask('StreamAndStones/fix-bug.md', taskMap, linkIndex);
      expect(direct?.id).toBe('fix-bug');
      expect(indexed?.id).toBe('fix-bug');
      expect(indexed).toBe(direct);
    });

    it('resolves by exact task title with and without linkIndex', () => {
      const direct = resolveLinkedTask('Write Tests', taskMap);
      const indexed = resolveLinkedTask('Write Tests', taskMap, linkIndex);
      expect(direct?.id).toBe('2026-11-25-1128-abcd-write-tests');
      expect(indexed?.id).toBe('2026-11-25-1128-abcd-write-tests');
      expect(indexed).toBe(direct);
    });

    it('resolves by case-insensitive task title with and without linkIndex', () => {
      const direct = resolveLinkedTask('write tests', taskMap);
      const indexed = resolveLinkedTask('write tests', taskMap, linkIndex);
      expect(direct?.id).toBe('2026-11-25-1128-abcd-write-tests');
      expect(indexed?.id).toBe('2026-11-25-1128-abcd-write-tests');
      expect(indexed).toBe(direct);
    });

    it('resolves by title with path or .md extension with and without linkIndex', () => {
      const directExt = resolveLinkedTask('Ship Feature.md', taskMap);
      const indexedExt = resolveLinkedTask('Ship Feature.md', taskMap, linkIndex);
      expect(directExt?.id).toBe('ship-feature');
      expect(indexedExt?.id).toBe('ship-feature');

      const directPath = resolveLinkedTask('Notes/Ship Feature.md', taskMap);
      const indexedPath = resolveLinkedTask('Notes/Ship Feature.md', taskMap, linkIndex);
      expect(directPath?.id).toBe('ship-feature');
      expect(indexedPath?.id).toBe('ship-feature');
    });

    it('returns undefined for non-matching links with and without linkIndex', () => {
      expect(resolveLinkedTask('non-existent', taskMap)).toBeUndefined();
      expect(resolveLinkedTask('non-existent', taskMap, linkIndex)).toBeUndefined();
      expect(resolveLinkedTask('', taskMap)).toBeUndefined();
      expect(resolveLinkedTask('', taskMap, linkIndex)).toBeUndefined();
      expect(resolveLinkedTask('   ', taskMap)).toBeUndefined();
      expect(resolveLinkedTask('   ', taskMap, linkIndex)).toBeUndefined();
    });

    it('ranks title matches deterministically: exact-case todo > exact-case done > case-insensitive todo > case-insensitive done', () => {
      const candidates = toTaskMap([
        makeTask({ id: 'old-ci-done', title: 'teszt', status: 'done' }),
        makeTask({ id: 'ci-todo', title: 'TESZT', status: 'todo' }),
        makeTask({ id: 'exact-done', title: 'Teszt', status: 'done' }),
        makeTask({ id: 'exact-todo', title: 'Teszt', status: 'todo' }),
      ]);
      const idxFull = buildTaskLinkIndex(candidates);
      expect(resolveLinkedTask('Teszt', candidates)?.id).toBe('exact-todo');
      expect(resolveLinkedTask('Teszt', candidates, idxFull)?.id).toBe('exact-todo');

      const withoutExactTodo = toTaskMap([
        makeTask({ id: 'old-ci-done', title: 'teszt', status: 'done' }),
        makeTask({ id: 'ci-todo', title: 'TESZT', status: 'todo' }),
        makeTask({ id: 'exact-done', title: 'Teszt', status: 'done' }),
      ]);
      const idxWithoutExactTodo = buildTaskLinkIndex(withoutExactTodo);
      expect(resolveLinkedTask('Teszt', withoutExactTodo)?.id).toBe('exact-done');
      expect(resolveLinkedTask('Teszt', withoutExactTodo, idxWithoutExactTodo)?.id).toBe('exact-done');

      const onlyCaseInsensitive = toTaskMap([
        makeTask({ id: 'old-ci-done', title: 'teszt', status: 'done' }),
        makeTask({ id: 'ci-todo', title: 'TESZT', status: 'todo' }),
      ]);
      const idxOnlyCI = buildTaskLinkIndex(onlyCaseInsensitive);
      expect(resolveLinkedTask('Teszt', onlyCaseInsensitive)?.id).toBe('ci-todo');
      expect(resolveLinkedTask('Teszt', onlyCaseInsensitive, idxOnlyCI)?.id).toBe('ci-todo');

      const onlyDone = toTaskMap([
        makeTask({ id: 'old-ci-done', title: 'teszt', status: 'done' }),
      ]);
      const idxOnlyDone = buildTaskLinkIndex(onlyDone);
      expect(resolveLinkedTask('Teszt', onlyDone)?.id).toBe('old-ci-done');
      expect(resolveLinkedTask('Teszt', onlyDone, idxOnlyDone)?.id).toBe('old-ci-done');
    });

    it('maintains strict parity between unindexed and indexed lookups across all queries', () => {
      const testQueries = [
        'fix-bug',
        'StreamAndStones/fix-bug.md',
        'Write Tests',
        'write tests',
        'WRITE TESTS',
        'Ship Feature.md',
        'Notes/Ship Feature.md',
        'Deploy / Release to Prod',
        'deploy / release to prod',
        'Teszt',
        'TESZT',
        'teszt',
        'NonExistent',
        'StreamAndStones/unknown.md',
        '   ',
        '',
      ];

      for (const query of testQueries) {
        const unindexed = resolveLinkedTask(query, taskMap);
        const indexed = resolveLinkedTask(query, taskMap, linkIndex);
        expect(indexed?.id, `Query "${query}" should resolve identically`).toBe(unindexed?.id);
      }
    });

    it('resolves external read-only Vault paths across rename, disambiguation, case fallback, and index parity (163)', () => {
      const extDocsReadme = makeTask({
        id: 'ext-docs-readme',
        title: 'README',
        externalPath: 'Docs/README.md',
        readOnly: true,
      });
      const extApiReadme = makeTask({
        id: 'ext-api-readme',
        title: 'API Overview',
        externalPath: 'API/README.md',
        readOnly: true,
      });
      const extDoneCi = makeTask({
        id: 'ext-done-ci',
        title: 'Old Label',
        externalPath: 'Notes/Meeting.md',
        readOnly: true,
        status: 'done',
      });
      const map = toTaskMap([extDocsReadme, extApiReadme, extDoneCi]);
      const idx = buildTaskLinkIndex(map);

      for (const [query, expectedId] of [
        ['ext-api-readme', 'ext-api-readme'],
        ['API/README', 'ext-api-readme'],
        ['API/README.md', 'ext-api-readme'],
        ['/API\\README.md', 'ext-api-readme'],
        ['Docs/README', 'ext-docs-readme'],
        ['notes/meeting', 'ext-done-ci'],
        ['Notes/Meeting.md', 'ext-done-ci'],
        ['API Overview', 'ext-api-readme'],
      ] as const) {
        expect(resolveLinkedTask(query, map)?.id, `unindexed ${query}`).toBe(expectedId);
        expect(resolveLinkedTask(query, map, idx)?.id, `indexed ${query}`).toBe(expectedId);
      }
    });
  });

  describe('calculateRollupSummary & cycle / normalization invariants', () => {
    it('returns the task duration when there are no links', () => {
      const tasks = [makeTask({ id: 'root', duration: 25 })];
      expect(calculateRollupDuration('root', tasks)).toBe(25);
      const summary = calculateRollupSummary('root', tasks);
      expect(summary).toEqual({ rollupMinutes: 25, linkedTodoCount: 0, descendants: [] });
    });

    it('returns 0 if root task does not exist', () => {
      expect(calculateRollupDuration('missing', [])).toBe(0);
      expect(calculateRollupSummary('missing', [])).toEqual({
        rollupMinutes: 0,
        linkedTodoCount: 0,
        descendants: [],
      });
      expect(getReachableTodoDescendants('missing', [])).toEqual([]);
    });

    it('preserves 0m durations and normalizes negative durations using normalizeDuration', () => {
      const tasks = [
        makeTask({ id: 'root', duration: 0, links: ['child1', 'child2'] }),
        makeTask({ id: 'child1', duration: -10, links: [] }),
        makeTask({ id: 'child2', duration: 20, links: [] }),
      ];

      // root (0m) + child1 (clamped -10 -> 30) + child2 (20) = 50m
      const summary = calculateRollupSummary('root', tasks);
      expect(summary.rollupMinutes).toBe(50);
      expect(summary.linkedTodoCount).toBe(2);
      expect(summary.descendants).toEqual(['child1', 'child2']);
    });

    it('sums reachable todo descendants across multiple levels and skips done tasks', () => {
      const tasks = [
        makeTask({ id: 'root', duration: 15, links: ['c1', 'c2', 'missing-link'] }),
        makeTask({ id: 'c1', duration: 20, links: ['g1'] }),
        makeTask({ id: 'c2', status: 'done', duration: 100, links: ['g2'] }),
        makeTask({ id: 'g1', duration: 10, links: [] }),
        makeTask({ id: 'g2', duration: 50, links: [] }),
      ];

      // root (15) + c1 (20) + g1 (10) = 45; c2 is done so neither c2 nor g2 is counted
      expect(calculateRollupDuration('root', tasks)).toBe(45);
      expect(getReachableTodoDescendants('root', tasks)).toEqual(['c1', 'g1']);
    });

    it('safely handles a direct self-cycle (A -> A)', () => {
      const tasks = [makeTask({ id: 'A', duration: 30, links: ['A'] })];
      expect(calculateRollupDuration('A', tasks)).toBe(30);
      expect(getReachableTodoDescendants('A', tasks)).toEqual([]);
    });

    it('safely handles a 2-node cycle (A -> B -> A)', () => {
      const tasks = [
        makeTask({ id: 'A', duration: 20, links: ['B'] }),
        makeTask({ id: 'B', duration: 15, links: ['A'] }),
      ];
      expect(calculateRollupDuration('A', tasks)).toBe(35);
      expect(calculateRollupDuration('B', tasks)).toBe(35);
    });

    it('safely handles multi-node cycles (A -> B -> C -> A) and inner cycles (A -> B -> C -> B)', () => {
      const outerCycle = [
        makeTask({ id: 'A', duration: 10, links: ['B'] }),
        makeTask({ id: 'B', duration: 20, links: ['C'] }),
        makeTask({ id: 'C', duration: 30, links: ['A'] }),
      ];
      expect(calculateRollupDuration('A', outerCycle)).toBe(60);

      const innerCycle = [
        makeTask({ id: 'A', duration: 10, links: ['B'] }),
        makeTask({ id: 'B', duration: 20, links: ['C'] }),
        makeTask({ id: 'C', duration: 30, links: ['B'] }),
      ];
      expect(calculateRollupDuration('A', innerCycle)).toBe(60);
    });

    it('counts shared nodes in a diamond DAG exactly once', () => {
      const tasks = [
        makeTask({ id: 'A', duration: 10, links: ['B', 'C'] }),
        makeTask({ id: 'B', duration: 15, links: ['D'] }),
        makeTask({ id: 'C', duration: 25, links: ['D'] }),
        makeTask({ id: 'D', duration: 40, links: [] }),
      ];

      // 10 + 15 + 25 + 40 = 90 (D counted once, not twice)
      expect(calculateRollupDuration('A', tasks)).toBe(90);
      expect(getReachableTodoDescendants('A', tasks)).toEqual(['B', 'C', 'D']);
    });

    it('accepts a Map as well as an array of tasks', () => {
      const map = new Map<string, TaskNode>([
        ['root', makeTask({ id: 'root', duration: 10, links: ['child'] })],
        ['child', makeTask({ id: 'child', duration: 25 })],
      ]);

      expect(calculateRollupDuration('root', map)).toBe(35);
    });

    it('resolves vault-path and .md-suffixed Obsidian wikilinks cleanly in single-pass calculateRollupSummary', () => {
      const tasks = [
        makeTask({
          id: 'root',
          duration: 15,
          links: ['StreamAndStones/child-a', 'child-b.md', 'StreamAndStones/child-a.md'],
        }),
        makeTask({
          id: 'child-a',
          duration: 20,
          links: ['Nested/grandchild.md', 'StreamAndStones/root'],
        }),
        makeTask({ id: 'child-b', duration: 10, links: [] }),
        makeTask({ id: 'grandchild', duration: 5, links: [] }),
      ];

      const summary = calculateRollupSummary('root', tasks);
      expect(summary).toEqual({
        rollupMinutes: 50,
        linkedTodoCount: 3,
        descendants: ['child-a', 'child-b', 'grandchild'],
      });
      expect(calculateRollupDuration('root', tasks)).toBe(50);
      expect(getReachableTodoDescendants('root', tasks)).toEqual([
        'child-a',
        'child-b',
        'grandchild',
      ]);
    });

    it('produces identical rollup summaries whether a pre-built linkIndex is passed or dynamically built', () => {
      const tasks = [
        makeTask({
          id: 'root',
          duration: 20,
          links: ['Title Child', 'Path/Child B.md', 'direct-child-c'],
        }),
        makeTask({ id: 'direct-child-c', title: 'Child C', duration: 15, links: [] }),
        makeTask({ id: 'child-b', title: 'Child B', duration: 10, links: [] }),
        makeTask({ id: 'child-a', title: 'Title Child', duration: 30, links: [] }),
      ];

      const taskMap = toTaskMap(tasks);
      const preBuiltIndex = buildTaskLinkIndex(taskMap);

      const dynamicSummary = calculateRollupSummary('root', tasks);
      const preBuiltSummary = calculateRollupSummary('root', tasks, preBuiltIndex);

      expect(dynamicSummary).toEqual(preBuiltSummary);
      expect(preBuiltSummary).toEqual({
        rollupMinutes: 75,
        linkedTodoCount: 3,
        descendants: ['child-a', 'child-b', 'direct-child-c'],
      });
    });

    it('collectReachableTaskIds matches union of wouldCreateTaskCycle across cycles, diamonds, done nodes, and title/path links (177)', () => {
      const tasks: TaskNode[] = [
        makeTask({ id: 'a', title: 'Alpha', links: ['Beta', 'done-mid'] }),
        makeTask({ id: 'b', title: 'Beta', links: ['sub/d.md'] }),
        makeTask({ id: 'done-mid', title: 'Done Mid', status: 'done', links: ['c'] }),
        makeTask({ id: 'c', title: 'Gamma', links: ['a'] }),
        makeTask({ id: 'd', title: 'Delta', links: [] }),
        makeTask({ id: 'isolated', title: 'Isolated', links: [] }),
      ];
      const taskMap = toTaskMap(tasks);
      const linkIndex = buildTaskLinkIndex(taskMap);

      const fromA = collectReachableTaskIds(['a'], taskMap);
      const fromAIndexed = collectReachableTaskIds(['a'], taskMap, linkIndex);
      expect(fromAIndexed).toEqual(fromA);
      expect([...fromA].sort()).toEqual(['a', 'b', 'c', 'd', 'done-mid']);

      // Exact equivalence with wouldCreateTaskCycle for multi-source start sets (including missing IDs)
      const starts = ['b', 'done-mid', 'non-existent'];
      const blocked = collectReachableTaskIds(starts, taskMap, linkIndex);
      for (const candidate of [...tasks.map((t) => t.id), 'non-existent', 'other-missing']) {
        const expected = starts.some((childId) =>
          wouldCreateTaskCycle(candidate, childId, taskMap, linkIndex),
        );
        expect(blocked.has(candidate), `candidate=${candidate}`).toBe(expected);
      }
    });

    it('collectCycleCreatingChildIds matches wouldCreateTaskCycle(parentId, candidateId) across ancestors, cycles, done nodes, and title/path links (184)', () => {
      const tasks: TaskNode[] = [
        makeTask({ id: 'grandparent', title: 'Grandparent', links: ['Parent Title'] }),
        makeTask({ id: 'done-parent', title: 'Done Parent', status: 'done', links: ['sub/child.md'] }),
        makeTask({ id: 'parent', title: 'Parent Title', links: ['child'] }),
        makeTask({ id: 'child', title: 'Child', links: ['leaf'] }),
        makeTask({ id: 'leaf', title: 'Leaf', links: [] }),
        makeTask({ id: 'cycle-a', title: 'Cycle A', links: ['cycle-b'] }),
        makeTask({ id: 'cycle-b', title: 'Cycle B', links: ['cycle-a', 'child'] }),
        makeTask({ id: 'unrelated', title: 'Unrelated', links: ['leaf'] }),
      ];
      const taskMap = toTaskMap(tasks);
      const linkIndex = buildTaskLinkIndex(taskMap);

      for (const parentId of [...tasks.map((t) => t.id), 'non-existent']) {
        const blockedUnindexed = collectCycleCreatingChildIds(parentId, taskMap);
        const blockedIndexed = collectCycleCreatingChildIds(parentId, taskMap, linkIndex);
        expect(blockedIndexed, `parent=${parentId} indexed vs unindexed`).toEqual(blockedUnindexed);
        for (const candidateId of [...tasks.map((t) => t.id), 'non-existent', 'other-missing']) {
          expect(
            blockedIndexed.has(candidateId),
            `parent=${parentId} candidate=${candidateId}`,
          ).toBe(wouldCreateTaskCycle(parentId, candidateId, taskMap, linkIndex));
        }
      }
      expect(collectCycleCreatingChildIds('only', [])).toEqual(new Set(['only']));
    });

    it('createIncrementalTaskLinkIndex stays bit-for-bit aligned with buildTaskLinkIndex as tasks are appended (177)', () => {
      const initial = [
        makeTask({ id: 't1', title: 'Shared', status: 'done' }),
        makeTask({ id: 'ext1', title: 'Spec', externalPath: 'Docs/Spec.md', readOnly: true, status: 'done' }),
      ];
      const map = new Map<string, TaskNode>(initial.map((t) => [t.id, t]));
      const inc = createIncrementalTaskLinkIndex(map);

      const appended = [
        makeTask({ id: 't2', title: 'Shared', status: 'todo' }),
        makeTask({ id: 't3', title: 'shared', status: 'todo' }),
        makeTask({ id: 'ext2', title: 'Spec Fresh', externalPath: 'Docs/Spec.md', readOnly: true, status: 'todo' }),
        makeTask({ id: 't4', title: 'Brand New', status: 'todo' }),
      ];
      const queries = ['t1', 't2', 'Shared', 'shared', 'SHARED', 'Docs/Spec', 'docs/spec.md', 'Brand New', 'Missing'];

      for (const task of appended) {
        map.set(task.id, task);
        inc.add(task);
        const fresh = buildTaskLinkIndex(map);
        for (const q of queries) {
          expect(resolveLinkedTask(q, map, inc.index)?.id, `after ${task.id} q=${q}`).toBe(
            resolveLinkedTask(q, map, fresh)?.id,
          );
        }
      }
    });
  });
});
