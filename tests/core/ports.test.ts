import { describe, expect, it } from 'vitest';
import * as barrelExports from '../../src/core/index.js';
import * as directExports from '../../src/core/ports.js';
import {
  areTasksEqual,
  diffModifiedTasks,
  diffRemovedTaskIds,
  extractWorkspaceMeta,
  reconcileEngineState,
  type EngineState,
  type TaskNode,
  type WorkspaceMeta,
} from '../../src/core/index.js';

function makeTask(overrides: Partial<TaskNode> & { id: string }): TaskNode {
  return {
    id: overrides.id,
    title: overrides.title ?? 'Task Title',
    status: overrides.status ?? 'todo',
    anchored: overrides.anchored ?? false,
    due: overrides.due ?? null,
    completedAt: overrides.completedAt,
    duration: overrides.duration ?? 30,
    body: overrides.body ?? 'Task body content',
    links: overrides.links ?? [],
    extraFrontmatter: overrides.extraFrontmatter,
  };
}

function makeState(overrides?: Partial<EngineState>): EngineState {
  return {
    phase: overrides?.phase ?? 'dump',
    tasks: overrides?.tasks ?? {},
    triageQueue: overrides?.triageQueue ?? [],
    nowOrder: overrides?.nowOrder ?? [],
    laterOrder: overrides?.laterOrder ?? [],
  };
}

describe('core/ports.ts', () => {
  it('re-exports all ports identifiers from core/index.ts with exact parity', () => {
    expect(barrelExports.areTasksEqual).toBe(directExports.areTasksEqual);
    expect(barrelExports.diffModifiedTasks).toBe(directExports.diffModifiedTasks);
    expect(barrelExports.diffRemovedTaskIds).toBe(directExports.diffRemovedTaskIds);
    expect(barrelExports.extractWorkspaceMeta).toBe(directExports.extractWorkspaceMeta);
    expect(barrelExports.reconcileEngineState).toBe(directExports.reconcileEngineState);
  });

  describe('areTasksEqual', () => {
    it('returns true for two identical task objects', () => {
      const a = makeTask({ id: 't1', links: ['t2', 't3'], extraFrontmatter: ['custom: value'] });
      const b = makeTask({ id: 't1', links: ['t2', 't3'], extraFrontmatter: ['custom: value'] });
      expect(areTasksEqual(a, b)).toBe(true);
    });

    it('returns true when extraFrontmatter is undefined on one and empty array on the other', () => {
      const a = makeTask({ id: 't1', extraFrontmatter: undefined });
      const b = makeTask({ id: 't1', extraFrontmatter: [] });
      expect(areTasksEqual(a, b)).toBe(true);
      expect(areTasksEqual(b, a)).toBe(true);
    });

    it('detects changes in primitive fields', () => {
      const base = makeTask({ id: 't1', title: 'A', status: 'todo', anchored: false, due: null, duration: 30, body: 'B' });

      expect(areTasksEqual(base, { ...base, id: 't2' })).toBe(false);
      expect(areTasksEqual(base, { ...base, title: 'Changed' })).toBe(false);
      expect(areTasksEqual(base, { ...base, status: 'done' })).toBe(false);
      expect(areTasksEqual(base, { ...base, anchored: true })).toBe(false);
      expect(areTasksEqual(base, { ...base, due: '2026-11-29T10:00:00Z' })).toBe(false);
      expect(areTasksEqual(base, { ...base, duration: 45 })).toBe(false);
      expect(areTasksEqual(base, { ...base, body: 'Different body' })).toBe(false);
    });

    it('detects differences in links length and order', () => {
      const base = makeTask({ id: 't1', links: ['a', 'b'] });

      expect(areTasksEqual(base, { ...base, links: ['a'] })).toBe(false);
      expect(areTasksEqual(base, { ...base, links: ['a', 'b', 'c'] })).toBe(false);
      expect(areTasksEqual(base, { ...base, links: ['b', 'a'] })).toBe(false);
      expect(areTasksEqual(base, { ...base, links: ['a', 'x'] })).toBe(false);
    });

    it('detects differences in extraFrontmatter length, elements, and ordering', () => {
      const base = makeTask({ id: 't1', extraFrontmatter: ['foo: 1', 'bar: 2'] });

      expect(areTasksEqual(base, { ...base, extraFrontmatter: ['foo: 1'] })).toBe(false);
      expect(areTasksEqual(base, { ...base, extraFrontmatter: ['foo: 1', 'bar: 3'] })).toBe(false);
      expect(areTasksEqual(base, { ...base, extraFrontmatter: ['bar: 2', 'foo: 1'] })).toBe(false);
      expect(areTasksEqual(base, { ...base, extraFrontmatter: undefined })).toBe(false);
    });
  });

  describe('diffModifiedTasks', () => {
    it('returns empty array when prev and next states have identical tasks', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });
      const prev = makeState({ tasks: { t1, t2 } });
      const next = makeState({ tasks: { t1: { ...t1 }, t2: { ...t2 } } });

      expect(diffModifiedTasks(prev, next)).toEqual([]);
    });

    it('detects newly added tasks in next', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });
      const prev = makeState({ tasks: { t1 } });
      const next = makeState({ tasks: { t1, t2 } });

      const modified = diffModifiedTasks(prev, next);
      expect(modified).toHaveLength(1);
      expect(modified[0].id).toBe('t2');
    });

    it('detects modified existing tasks in next', () => {
      const t1 = makeTask({ id: 't1', duration: 30 });
      const t1Mod = makeTask({ id: 't1', duration: 45 });
      const t2 = makeTask({ id: 't2' });
      const prev = makeState({ tasks: { t1, t2 } });
      const next = makeState({ tasks: { t1: t1Mod, t2 } });

      const modified = diffModifiedTasks(prev, next);
      expect(modified).toHaveLength(1);
      expect(modified[0]).toBe(t1Mod);
    });

    it('does not include removed tasks in diffModifiedTasks (those belong in diffRemovedTaskIds)', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });
      const prev = makeState({ tasks: { t1, t2 } });
      const next = makeState({ tasks: { t1 } });

      expect(diffModifiedTasks(prev, next)).toEqual([]);
    });

    it('handles mixed additions, modifications, and removals simultaneously', () => {
      const t1 = makeTask({ id: 't1', title: 'Old' });
      const t2 = makeTask({ id: 't2' }); // removed
      const t3 = makeTask({ id: 't3' }); // unchanged
      const t1Next = makeTask({ id: 't1', title: 'New' });
      const t4Next = makeTask({ id: 't4', title: 'Brand new' });

      const prev = makeState({ tasks: { t1, t2, t3 } });
      const next = makeState({ tasks: { t1: t1Next, t3, t4: t4Next } });

      const modified = diffModifiedTasks(prev, next);
      expect(modified.map((t) => t.id).sort()).toEqual(['t1', 't4']);
    });
  });

  describe('diffRemovedTaskIds', () => {
    it('returns empty array when no tasks were removed', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });
      const prev = makeState({ tasks: { t1 } });
      const next = makeState({ tasks: { t1, t2 } });

      expect(diffRemovedTaskIds(prev, next)).toEqual([]);
    });

    it('returns removed task IDs when tasks are dropped in next', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });
      const t3 = makeTask({ id: 't3' });
      const prev = makeState({ tasks: { t1, t2, t3 } });
      const next = makeState({ tasks: { t2 } });

      const removed = diffRemovedTaskIds(prev, next);
      expect(removed.sort()).toEqual(['t1', 't3']);
    });

    it('returns empty array for empty prev state', () => {
      const prev = makeState({ tasks: {} });
      const next = makeState({ tasks: { t1: makeTask({ id: 't1' }) } });
      expect(diffRemovedTaskIds(prev, next)).toEqual([]);
    });
  });

  describe('extractWorkspaceMeta', () => {
    it('extracts WorkspaceMeta snapshot with version 1 and cloned orders', () => {
      const state: EngineState = {
        phase: 'agenda',
        tasks: { t1: makeTask({ id: 't1' }) },
        triageQueue: ['q1', 'q2'],
        nowOrder: ['n1'],
        laterOrder: ['l1', 'l2', 'l3'],
      };

      const meta = extractWorkspaceMeta(state);

      expect(meta).toEqual({
        version: 1,
        phase: 'agenda',
        triageQueue: ['q1', 'q2'],
        nowOrder: ['n1'],
        laterOrder: ['l1', 'l2', 'l3'],
      });

      // Modifying extracted meta arrays should not mutate state
      (meta.nowOrder as string[]).push('mutated');
      expect(state.nowOrder).toEqual(['n1']);
    });
  });

  describe('reconcileEngineState', () => {
    it('deep-clones task objects so modifications to input tasks do not leak into engine state', () => {
      const rawTask = makeTask({ id: 't1', title: 'Original' });
      const state = reconcileEngineState([rawTask], null);

      expect(state.tasks.t1.title).toBe('Original');
      rawTask.title = 'Mutated Externally';
      expect(state.tasks.t1.title).toBe('Original');
    });

    it('deduplicates tasks if input array contains duplicate task IDs (first occurrence preserved)', () => {
      const taskFirst = makeTask({ id: 'dup', title: 'First' });
      const taskSecond = makeTask({ id: 'dup', title: 'Second' });

      const state = reconcileEngineState([taskFirst, taskSecond], null);
      expect(Object.keys(state.tasks)).toEqual(['dup']);
      expect(state.tasks.dup.title).toBe('First');
    });

    it('reconciles state with persisted orders: preserves order and drops stale IDs absent from disk', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });
      const t3 = makeTask({ id: 't3' });

      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: ['t2', 'stale-1', 't1'],
        laterOrder: ['stale-2', 't3'],
        triageQueue: ['stale-3'],
      };

      const state = reconcileEngineState([t1, t2, t3], meta);

      expect(state.nowOrder).toEqual(['t2', 't1']);
      expect(state.laterOrder).toEqual(['t3']);
      expect(state.triageQueue).toEqual([]);
      expect(state.phase).toBe('agenda');
    });

    it('ensures every task ID appears in at most one bucket (first assignment wins: nowOrder > laterOrder > triageQueue)', () => {
      const t1 = makeTask({ id: 't1' });
      const t2 = makeTask({ id: 't2' });

      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: ['t1'],
        laterOrder: ['t1', 't2'], // t1 duplicate
        triageQueue: ['t1', 't2'], // t1 and t2 duplicate
      };

      const state = reconcileEngineState([t1, t2], meta);

      expect(state.nowOrder).toEqual(['t1']);
      expect(state.laterOrder).toEqual(['t2']);
      expect(state.triageQueue).toEqual([]);
    });

    it('keeps done tasks in nowOrder (C001/060) but prunes non-todo tasks from laterOrder and triageQueue', () => {
      const nowDone = makeTask({ id: 'now-done', status: 'done' });
      const nowTodo = makeTask({ id: 'now-todo', status: 'todo' });
      const laterDone = makeTask({ id: 'later-done', status: 'done' });
      const laterTodo = makeTask({ id: 'later-todo', status: 'todo' });
      const triageDone = makeTask({ id: 'triage-done', status: 'done' });
      const triageTodo = makeTask({ id: 'triage-todo', status: 'todo' });

      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: ['now-done', 'now-todo'],
        laterOrder: ['later-done', 'later-todo'],
        triageQueue: ['triage-done', 'triage-todo'],
      };

      const state = reconcileEngineState(
        [nowDone, nowTodo, laterDone, laterTodo, triageDone, triageTodo],
        meta,
      );

      // nowOrder preserves done tasks
      expect(state.nowOrder).toEqual(['now-done', 'now-todo']);
      // laterOrder only retains status === 'todo'
      expect(state.laterOrder).toEqual(['later-todo']);
      // triageQueue only retains status === 'todo'
      expect(state.triageQueue).toEqual(['triage-todo']);
    });

    it('automatically transitions from triage to agenda if triageQueue is empty but now/later orders exist', () => {
      const t1 = makeTask({ id: 't1' });
      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'triage',
        nowOrder: ['t1'],
        laterOrder: [],
        triageQueue: [], // empty queue
      };

      const state = reconcileEngineState([t1], meta);
      expect(state.phase).toBe('agenda');
    });

    it('automatically transitions from triage to dump if triageQueue and now/later orders are all empty', () => {
      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'triage',
        nowOrder: [],
        laterOrder: [],
        triageQueue: [],
      };

      const state = reconcileEngineState([], meta);
      expect(state.phase).toBe('dump');
    });

    it('retains explicit dump or agenda phases as given in meta', () => {
      const metaDump: WorkspaceMeta = {
        version: 1,
        phase: 'dump',
        nowOrder: [],
        laterOrder: [],
        triageQueue: [],
      };
      expect(reconcileEngineState([], metaDump).phase).toBe('dump');

      const metaAgenda: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: [],
        laterOrder: [],
        triageQueue: [],
      };
      expect(reconcileEngineState([], metaAgenda).phase).toBe('agenda');
    });

    it('derives default phase when meta is null or undefined based on bucket priorities (agenda > triage > dump)', () => {
      const t1 = makeTask({ id: 't1' });
      // When meta is null, all buckets start empty, so phase defaults to 'dump'
      expect(reconcileEngineState([], null).phase).toBe('dump');
      expect(reconcileEngineState([t1], undefined).phase).toBe('dump');
    });

    it('derives fallback phase when meta has an invalid phase value', () => {
      const t1 = makeTask({ id: 't1' });
      const invalidMeta = {
        version: 1,
        phase: 'invalid-phase' as any,
        nowOrder: ['t1'],
        laterOrder: [],
        triageQueue: [],
      };

      const stateWithNow = reconcileEngineState([t1], invalidMeta);
      expect(stateWithNow.phase).toBe('agenda');

      const invalidMetaTriage = {
        version: 1,
        phase: 'invalid-phase' as any,
        nowOrder: [],
        laterOrder: [],
        triageQueue: ['t1'],
      };
      const stateWithTriage = reconcileEngineState([t1], invalidMetaTriage);
      expect(stateWithTriage.phase).toBe('triage');

      const invalidMetaEmpty = {
        version: 1,
        phase: 'invalid-phase' as any,
        nowOrder: [],
        laterOrder: [],
        triageQueue: [],
      };
      const stateEmpty = reconcileEngineState([], invalidMetaEmpty);
      expect(stateEmpty.phase).toBe('dump');
    });

    it('treats tasks with different completedAt values as unequal in areTasksEqual', async () => {
      const { areTasksEqual } = await import('../../src/core/ports.js');
      const a = makeTask({ id: 't1', status: 'done', completedAt: '2026-12-01T09:15:00.000Z' });
      const b = makeTask({ id: 't1', status: 'done', completedAt: '2026-12-01T09:20:00.000Z' });
      const c = makeTask({ id: 't1', status: 'done', completedAt: '2026-12-01T09:15:00.000Z' });
      expect(areTasksEqual(a, b)).toBe(false);
      expect(areTasksEqual(a, c)).toBe(true);
    });

    it('guards prototype-key task IDs in reconcileEngineState, diffModifiedTasks, and diffRemovedTaskIds (150)', () => {
      // Stale prototype keys in WorkspaceMeta must never leak into buckets
      const pollutedMeta: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: ['toString', 'constructor', 'hasOwnProperty', '__proto__'],
        laterOrder: ['valueOf'],
        triageQueue: ['toString'],
      };
      const clean = reconcileEngineState([], pollutedMeta);
      expect(clean.nowOrder).toEqual([]);
      expect(clean.laterOrder).toEqual([]);
      expect(clean.triageQueue).toEqual([]);

      // Real tasks whose IDs collide with Object.prototype keys must still reconcile and diff accurately
      const protoTask = makeTask({ id: 'constructor', title: 'Build constructor' });
      const dunderTask = makeTask({ id: '__proto__', title: 'Dunder proto' });
      const reconciled = reconcileEngineState([protoTask, dunderTask], {
        version: 1,
        phase: 'agenda',
        nowOrder: ['constructor', '__proto__'],
        laterOrder: [],
        triageQueue: [],
      });
      expect(reconciled.nowOrder).toEqual(['constructor', '__proto__']);
      expect(Object.prototype.hasOwnProperty.call(reconciled.tasks, 'constructor')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(reconciled.tasks, '__proto__')).toBe(true);

      const empty = makeState({ phase: 'agenda' });
      expect(diffModifiedTasks(empty, reconciled).map((t) => t.id).sort()).toEqual([
        '__proto__',
        'constructor',
      ]);
      expect(diffRemovedTaskIds(reconciled, empty).sort()).toEqual(['__proto__', 'constructor']);
    });
  });
});
