import { describe, expect, it } from 'vitest';
import {
  calculateTimeline,
  projectUnfoldedAgenda,
  type TaskNode,
} from '../../src/core/index.js';

function task(id: string, over: Partial<TaskNode> = {}): TaskNode {
  return { id, title: id, status: 'todo', anchored: false, duration: 30, links: [], ...over };
}

const NOW = new Date(2026, 11, 12, 9, 0, 0, 0);

function fixture(): TaskNode[] {
  return [
    task('a', { duration: 10, body: '- [ ] [[b]]\n- [ ] [[c]]' }),
    task('b', { duration: 20 }),
    task('c', { duration: 15, status: 'done', completedAt: '2026-12-12T08:00:00' }),
    task('d', { duration: 30 }),
  ];
}

describe('projectUnfoldedAgenda (I003 view projection)', () => {
  it('is the identity over root slots when nothing is unfolded, flagging expandable parents', () => {
    const tasks = fixture();
    const roots = calculateTimeline([tasks[0]!, tasks[3]!], NOW, tasks);
    const rows = projectUnfoldedAgenda(roots, tasks, new Set());
    expect(rows.map((r) => r.rowKey)).toEqual(['task:a', 'task:d']);
    expect(rows.map((r) => r.slot)).toEqual(roots);
    expect(rows[0]!.expandable).toBe(true);
    expect(rows[0]!.expanded).toBe(false);
    expect(rows[1]!.expandable).toBe(false);
  });

  it('inserts depth-1 children after the parent without shifting any root slot', () => {
    const tasks = fixture();
    const roots = calculateTimeline([tasks[0]!, tasks[3]!], NOW, tasks);
    const rows = projectUnfoldedAgenda(roots, tasks, new Set(['a']));
    expect(rows.map((r) => r.rowKey)).toEqual(['task:a', 'sub:a>c', 'sub:a>b', 'task:d']);
    expect(rows.filter((r) => r.depth === 0).map((r) => r.slot)).toEqual(roots);
    // completed `c` is pinned first (0m), so liquid `b` follows it at the same start.
    const b = rows[2]!;
    expect(b.containerParentId).toBe('a');
    expect(b.slot.start.getTime()).toBe(NOW.getTime() + 10 * 60_000);
    expect(rows[0]!.expanded).toBe(true);
  });

  it('ignores unfolded ids without children and does not mutate inputs', () => {
    const tasks = fixture();
    const snapshot = JSON.stringify(tasks);
    const roots = calculateTimeline([tasks[0]!, tasks[3]!], NOW, tasks);
    const rows = projectUnfoldedAgenda(roots, tasks, new Set(['d', 'missing']));
    expect(rows).toHaveLength(2);
    expect(rows[1]!.expanded).toBe(false);
    expect(JSON.stringify(tasks)).toBe(snapshot);
  });

  it('scopes row keys per parent so a task can appear at root and inline without key collision', () => {
    const tasks = fixture();
    const roots = calculateTimeline([tasks[0]!, tasks[1]!], NOW, tasks);
    const rows = projectUnfoldedAgenda(roots, tasks, new Set(['a']));
    const keys = rows.map((r) => r.rowKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('task:b');
    expect(keys).toContain('sub:a>b');
  });

  it('is cycle-safe: mutual links expand only one level', () => {
    const tasks = [
      task('x', { body: '- [ ] [[y]]' }),
      task('y', { body: '- [ ] [[x]]' }),
    ];
    const roots = calculateTimeline([tasks[0]!], NOW, tasks);
    const rows = projectUnfoldedAgenda(roots, tasks, new Set(['x', 'y']));
    expect(rows.map((r) => r.rowKey)).toEqual(['task:x', 'sub:x>y']);
  });
});
