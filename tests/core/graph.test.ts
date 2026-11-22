import { describe, expect, it } from 'vitest';
import {
  calculateRollupDuration,
  calculateRollupSummary,
  getReachableTodoDescendants,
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

describe('calculateRollupDuration — BFS graph walker & cycle protection', () => {
  it('returns the task duration when there are no links', () => {
    const tasks = [makeTask({ id: 'root', duration: 25 })];
    expect(calculateRollupDuration('root', tasks)).toBe(25);
  });

  it('returns 0 if root task does not exist', () => {
    expect(calculateRollupDuration('missing', [])).toBe(0);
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
});
