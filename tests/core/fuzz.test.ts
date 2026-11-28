import { describe, expect, it } from 'vitest';
import {
  calculateTimeline,
  parseTaskMarkdown,
  serializeTaskMarkdown,
  type TaskNode,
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

const TITLE_ATOMS = [
  'Write', 'report', 'a: b', '"quoted"', "it's", 'back\\slash', '#hash', '[[link]]', '- [ ] x',
  'émoji ✓', '日本語', '---', '{brace}', '[bracket]', 'tab\there', '50%', '& and', '? q', '| pipe',
];

function randomTitle(r: () => number): string {
  const n = 1 + Math.floor(r() * 4);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(TITLE_ATOMS[Math.floor(r() * TITLE_ATOMS.length)]!);
  const title = parts.join(' ').trim();
  return title.length > 0 ? title : 'x';
}

function randomTask(r: () => number, index: number, minute: number): TaskNode {
  const anchored = r() < 0.25;
  const task: TaskNode = {
    id: `2026-11-28-1200-f${index.toString(36).padStart(3, '0')}-fuzz`,
    title: randomTitle(r),
    status: r() < 0.2 ? 'done' : 'todo',
    anchored,
    duration: 1 + Math.floor(r() * 240),
    links: [],
  };
  if (anchored) {
    const m = (minute + Math.floor(r() * 300)) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    task.due = `2026-11-28T${hh}:${mm}:00`;
  }
  return task;
}

describe('Fuzz: Markdown round-trip & timeline invariants (seeded, deterministic)', () => {
  it('serialize → parse preserves core fields and serialization is idempotent', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed);
      for (let i = 0; i < 25; i++) {
        const task = randomTask(r, i, 8 * 60);
        const md1 = serializeTaskMarkdown(task);
        const parsed = parseTaskMarkdown(md1);
        const ctx = `seed=${seed} i=${i} title=${JSON.stringify(task.title)}`;
        expect(parsed.id, ctx).toBe(task.id);
        expect(parsed.title, ctx).toBe(task.title);
        expect(parsed.status, ctx).toBe(task.status);
        expect(parsed.anchored, ctx).toBe(task.anchored);
        expect(parsed.due, ctx).toBe(task.due);
        expect(parsed.duration, ctx).toBe(task.duration);
        expect(serializeTaskMarkdown(parsed), ctx).toBe(md1);
      }
    }
  });

  it('timeline never overlaps, never goes before now, keeps liquid order, and is deterministic', () => {
    const now = new Date('2026-11-28T08:00:00');
    for (let seed = 1; seed <= 60; seed++) {
      const r = rng(seed * 7919);
      const count = 1 + Math.floor(r() * 12);
      const tasks: TaskNode[] = [];
      for (let i = 0; i < count; i++) tasks.push(randomTask(r, i, 8 * 60));

      const slots = calculateTimeline(tasks, now);
      const again = calculateTimeline(tasks, now);
      const ctx = `seed=${seed}`;
      expect(again.map((s) => [s.kind, s.start.getTime(), s.end.getTime()]), ctx).toEqual(
        slots.map((s) => [s.kind, s.start.getTime(), s.end.getTime()]),
      );

      let cursor = now.getTime();
      for (const s of slots) {
        expect(s.end.getTime(), ctx).toBeGreaterThanOrEqual(s.start.getTime());
        expect(s.start.getTime(), `${ctx} slot starts before now`).toBeGreaterThanOrEqual(now.getTime());
        if (s.end.getTime() > s.start.getTime()) {
          expect(s.start.getTime(), `${ctx} overlap`).toBeGreaterThanOrEqual(cursor);
          cursor = s.end.getTime();
        }
      }

      // Every input task appears exactly once as a task slot.
      const ids = slots.filter((s) => s.kind === 'task').map((s) => (s as { task: TaskNode }).task.id);
      expect([...ids].sort(), ctx).toEqual(tasks.map((t) => t.id).sort());

      // Liquid (non-anchored) tasks keep their input order (no Tetris jumping).
      const liquidIn = tasks.filter((t) => !t.anchored).map((t) => t.id);
      const liquidOut = ids.filter((id) => liquidIn.includes(id));
      expect(liquidOut, `${ctx} liquid order`).toEqual(liquidIn);
    }
  });
});
