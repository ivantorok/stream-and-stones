import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FsTaskRepository } from '../../src/adapters/index.js';
import {
  CoreStateMachine,
  fuzzySearchTasks,
  type EngineState,
  type TaskNode,
} from '../../src/core/index.js';

/**
 * Coarse performance budgets (094) for hot interactive/IO paths that back the
 * mobile-performance priority: fuzzy quick-add, repeated snapshots, undo/redo,
 * and cold/warm vault loads. Local temp dir only; budgets have 10-50x headroom.
 */
const N = 1_000;

function makeTasks(n: number): TaskNode[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `2026-11-28-1200-q${i.toString(36).padStart(4, '0')}-perf`,
    title: `Quarterly planning item ${i} review`,
    status: i % 7 === 0 ? ('done' as const) : ('todo' as const),
    anchored: false,
    duration: 5 + (i % 12) * 5,
    links: [],
  }));
}

function time(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

describe('Performance budgets — interactive paths (094)', () => {
  const tasks = makeTasks(N);
  const now = new Date('2026-11-28T08:00:00');
  const map: Record<string, TaskNode> = {};
  for (const t of tasks) map[t.id] = t;
  const state: EngineState = {
    phase: 'agenda',
    tasks: map,
    triageQueue: [],
    nowOrder: tasks.map((t) => t.id),
    laterOrder: [],
  };

  it(`fuzzySearchTasks over ${N} tasks stays within budget`, () => {
    fuzzySearchTasks(tasks, 'qrtly 7', state); // warm-up
    expect(
      time(() => {
        for (const q of ['q', 'plan', 'qrtly 7', 'review 99', 'zzzz']) fuzzySearchTasks(tasks, q, state);
      }),
    ).toBeLessThan(1_000);
  });

  it(`repeated getTimeline snapshots over ${N} tasks stay cheap`, () => {
    const machine = new CoreStateMachine({ initialState: state });
    machine.getTimeline(now); // warm-up
    expect(
      time(() => {
        for (let i = 0; i < 50; i++) machine.getTimeline(now);
      }),
    ).toBeLessThan(1_500);
  });

  it(`undo/redo and status edits over ${N} Agenda tasks stay within budget`, () => {
    const machine = new CoreStateMachine({ initialState: state });
    expect(
      time(() => {
        for (let i = 0; i < 30; i++) machine.setStatus(tasks[i * 5 + 1]!.id, 'done');
        for (let i = 0; i < 30; i++) machine.undo();
        for (let i = 0; i < 30; i++) machine.redo();
      }),
    ).toBeLessThan(2_000);
  });
});

describe('Performance budgets — vault IO (094)', () => {
  let dir: string;
  const tasks = makeTasks(500);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sns-perf-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('saves, cold-loads and warm-reloads 500 task files within budget', async () => {
    const writer = new FsTaskRepository(dir);
    let t0 = performance.now();
    await Promise.all(tasks.map((t) => writer.saveTask(t)));
    expect(performance.now() - t0).toBeLessThan(5_000);

    const cold = new FsTaskRepository(dir);
    t0 = performance.now();
    const first = await cold.loadTasks();
    expect(performance.now() - t0).toBeLessThan(3_000);
    expect(first.tasks).toHaveLength(500);

    t0 = performance.now();
    const second = await cold.loadTasks();
    expect(performance.now() - t0).toBeLessThan(3_000);
    expect(second.tasks).toHaveLength(500);
  });
});
