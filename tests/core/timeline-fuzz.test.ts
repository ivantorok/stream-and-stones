import { describe, expect, it } from 'vitest';
import {
  calculateTimeline,
  formatTimeline,
  parseTimestampInTimeZone,
  type TaskNode,
  type TimelineSlot,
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

const MIN = 60_000;
const BASE_MS = Date.UTC(2026, 11, 5, 12, 0, 0);

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

interface Scenario {
  tasks: TaskNode[];
  now: Date;
}

function randomScenario(seed: number, withLinks: boolean): Scenario {
  const r = rng(seed);
  const n = 1 + Math.floor(r() * 12);
  const tasks: TaskNode[] = [];
  for (let i = 0; i < n; i++) {
    const kind = r();
    const duration = [0, 1, 5, 15, 30, 45, 60, 90, 240][Math.floor(r() * 9)]!;
    const task: TaskNode = {
      id: `t${i}`,
      title: `Task ${i}`,
      status: kind < 0.15 ? 'done' : 'todo',
      anchored: r() < 0.35,
      duration,
      links: [],
    };
    if (task.anchored) {
      // Due anywhere from 3h in the past to 8h in the future, minute-precision.
      task.due = iso(BASE_MS + Math.floor((r() * 11 - 3) * 60) * MIN);
    }
    if (task.status === 'done' && r() < 0.5) {
      task.completedAt = iso(BASE_MS + Math.floor((r() * 6 - 2) * 60) * MIN);
    }
    if (withLinks && i > 0 && r() < 0.3) {
      // Link only to earlier tasks: acyclic by construction.
      task.links = [`t${Math.floor(r() * i)}`];
    }
    tasks.push(task);
  }
  const now = new Date(BASE_MS + Math.floor((r() * 4 - 1) * 60) * MIN);
  return { tasks, now };
}

function isPinnedDone(slot: TimelineSlot): boolean {
  return (
    slot.kind === 'task' &&
    slot.task.status === 'done' &&
    slot.task.completedAt !== undefined &&
    slot.durationMinutes === 0
  );
}

function checkInvariants(seed: number, { tasks, now }: Scenario): void {
  const ctx = `seed=${seed}`;
  const snapshot = JSON.stringify(tasks);
  const slots = calculateTimeline(tasks, now);
  expect(JSON.stringify(tasks), `${ctx} input mutated`).toBe(snapshot);

  // Deterministic.
  const again = calculateTimeline(tasks, now);
  expect(formatTimeline(again), `${ctx} nondeterministic`).toBe(formatTimeline(slots));

  // Every task appears exactly once as a task slot.
  const ids = slots.filter((s) => s.kind === 'task').map((s) => (s as { task: TaskNode }).task.id);
  expect(ids.slice().sort(), `${ctx} task coverage`).toEqual(tasks.map((t) => t.id).sort());

  const nowMs = now.getTime();
  const flow = slots.filter((s) => !isPinnedDone(s));

  for (let i = 0; i < flow.length; i++) {
    const slot = flow[i]!;
    const startMs = slot.start.getTime();
    const endMs = slot.end.getTime();
    expect(endMs - startMs, `${ctx} slot length`).toBe(slot.durationMinutes * MIN);
    if (slot.kind === 'task') {
      expect(startMs, `${ctx} ${slot.task.id} before now`).toBeGreaterThanOrEqual(nowMs);
      if (slot.task.anchored && slot.task.status !== 'done') {
        const dueMs = parseTimestampInTimeZone(slot.task.due!);
        expect(startMs, `${ctx} stone ${slot.task.id} before due`).toBeGreaterThanOrEqual(dueMs);
      }
    } else {
      expect(slot.durationMinutes, `${ctx} ghost length`).toBeGreaterThan(0);
      const next = flow[i + 1];
      expect(next, `${ctx} ghost must precede a slot`).toBeDefined();
      expect(next!.kind, `${ctx} ghost must precede a stone`).toBe('task');
      const nextTask = (next as { task: TaskNode }).task;
      expect(nextTask.id, `${ctx} ghost beforeStoneTaskId`).toBe(slot.beforeStoneTaskId);
      expect(nextTask.anchored, `${ctx} ghost target anchored`).toBe(true);
      expect(next!.start.getTime(), `${ctx} ghost end meets stone`).toBe(endMs);
    }
    if (i > 0) {
      expect(startMs, `${ctx} overlap/out-of-order at ${i}`).toBeGreaterThanOrEqual(
        flow[i - 1]!.end.getTime(),
      );
    }
  }

  // Liquid (non-anchored, todo) tasks keep their input order.
  const liquidOrder = flow
    .filter((s) => s.kind === 'task' && !s.task.anchored && s.task.status === 'todo')
    .map((s) => (s as { task: TaskNode }).task.id);
  const expectedLiquid = tasks
    .filter((t) => !t.anchored && t.status === 'todo')
    .map((t) => t.id);
  expect(liquidOrder, `${ctx} liquid order`).toEqual(expectedLiquid);

  // Active stones appear in chronological due order (ties keep input order).
  const stoneOrder = flow
    .filter((s) => s.kind === 'task' && s.task.anchored && s.task.status === 'todo')
    .map((s) => (s as { task: TaskNode }).task.id);
  const expectedStones = tasks
    .map((t, index) => ({ t, index }))
    .filter(({ t }) => t.anchored && t.status === 'todo')
    .sort((a, b) => {
      const da = parseTimestampInTimeZone(a.t.due!);
      const db = parseTimestampInTimeZone(b.t.due!);
      return da !== db ? da - db : a.index - b.index;
    })
    .map(({ t }) => t.id);
  expect(stoneOrder, `${ctx} stone order`).toEqual(expectedStones);
}

describe('calculateTimeline — seeded fuzz invariants', () => {
  it('holds ordering, non-overlap, present-time primacy, and ghost rules (flat tasks)', () => {
    for (let seed = 1; seed <= 1500; seed++) {
      checkInvariants(seed, randomScenario(seed, false));
    }
  });

  it('holds the same invariants with acyclic link rollups', () => {
    for (let seed = 5001; seed <= 6500; seed++) {
      checkInvariants(seed, randomScenario(seed, true));
    }
  });

  it('is invariant to adding unrelated stones far in the future for earlier slots', () => {
    for (let seed = 9001; seed <= 9300; seed++) {
      const { tasks, now } = randomScenario(seed, false);
      const base = calculateTimeline(tasks, now).filter((s) => s.kind === 'task');
      const horizonMs = Math.max(...base.map((s) => s.end.getTime()), now.getTime()) + 24 * 60 * MIN;
      const extended = [
        ...tasks,
        {
          id: 'far-future-stone',
          title: 'Far future',
          status: 'todo' as const,
          anchored: true,
          due: iso(horizonMs),
          duration: 30,
          links: [],
        },
      ];
      const withStone = calculateTimeline(extended, now).filter(
        (s) => s.kind === 'task' && s.task.id !== 'far-future-stone',
      );
      const key = (s: TimelineSlot) =>
        s.kind === 'task' ? `${s.task.id}@${s.start.getTime()}-${s.end.getTime()}` : '';
      expect(withStone.map(key), `seed=${seed}`).toEqual(base.map(key));
    }
  });

  it('rejects anchored tasks with a missing or invalid due timestamp', () => {
    const now = new Date(BASE_MS);
    const stone = (due?: string): TaskNode => ({
      id: 's',
      title: 'S',
      status: 'todo',
      anchored: true,
      duration: 10,
      links: [],
      ...(due !== undefined ? { due } : {}),
    });
    expect(() => calculateTimeline([stone()], now)).toThrow(/missing a required "due"/);
    expect(() => calculateTimeline([stone('nonsense')], now)).toThrow(/invalid "due"/);
    expect(() => calculateTimeline([], new Date(Number.NaN))).toThrow(/Invalid currentTime/);
  });
});
