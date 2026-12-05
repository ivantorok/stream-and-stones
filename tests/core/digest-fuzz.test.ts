import { describe, expect, it } from 'vitest';
import {
  digestMarkdownForTasks,
  extractLinksFromMarkdown,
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

const EXISTING: readonly TaskNode[] = ['alpha', 'beta', 'gamma', 'done-one'].map((id) => ({
  id,
  title: id === 'done-one' ? 'Done One' : `Task ${id}`,
  status: id === 'done-one' ? ('done' as const) : ('todo' as const),
  anchored: false,
  duration: 25,
  links: [],
}));

const WORDS = [
  'Write report', 'Call: Bob', '"quoted"', "it's", 'back\\slash', '#hash', 'émoji ✓', '日本語',
  '[WIP] thing', '50% done', 'a | b', '{brace}', '[bracket]', '& amp', 'Task alpha', 'Done One',
];

const LINE_KINDS = [
  (w: string) => `- [ ] ${w}`,
  (w: string) => `- [x] ${w}`,
  (w: string) => `- [ ] [[${w}]]`,
  (w: string) => `- [x] [[alpha|${w}]]`,
  (w: string) => `- [[${w}]]`,
  (w: string) => `* [ ] ${w}`,
  (w: string) => `  - [ ] ${w}`,
  (w: string) => `Some prose with [[${w}]] inline and [[beta]].`,
  (w: string) => `# ${w}`,
  (w: string) => `## ${w}`,
  (w: string) => `> quote ${w}`,
  (w: string) => `[[gamma|${w}]]`,
  (w: string) => `[[alpha]] [[alpha]] [[done-one]]`,
  (w: string) => w,
  () => '',
  () => '```',
  () => '````',
  () => '---',
  () => '- [ ] [[unterminated',
  () => '- [ ] ]] stray',
  () => '[[]]',
  () => '[[|]]',
  () => '- [ ] ',
  () => '- [ ]',
  () => '- [[../escape]]',
  () => '- [ ] [[a/b#c|d]]',
];

function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

function genFrontmatter(r: () => number): string {
  const roll = r();
  if (roll < 0.5) return '';
  const lines = ['---'];
  if (r() < 0.6) lines.push(`title: ${r() < 0.5 ? JSON.stringify(pick(r, WORDS)) : pick(r, WORDS)}`);
  if (r() < 0.6) {
    const n = Math.floor(r() * 4);
    const ids = Array.from({ length: n }, () => pick(r, ['alpha', 'beta', '[[gamma]]', 'Fresh Link', 'done-one']));
    lines.push(`links: [${ids.map((i) => JSON.stringify(i)).join(', ')}]`);
  }
  if (r() < 0.2) lines.push('custom: keep me');
  if (r() < 0.9) lines.push('---');
  return `${lines.join('\n')}\n`;
}

function genMarkdown(r: () => number): string {
  const n = Math.floor(r() * 14);
  const body: string[] = [];
  for (let i = 0; i < n; i++) body.push(pick(r, LINE_KINDS)(pick(r, WORDS)));
  const eol = r() < 0.15 ? '\r\n' : '\n';
  const bom = r() < 0.1 ? '\ufeff' : '';
  const text = genFrontmatter(r) + body.join('\n') + (r() < 0.7 ? '\n' : '');
  return bom + (eol === '\n' ? text : text.replace(/\n/g, eol));
}

function makeAllocator(): (title: string) => string {
  let seq = 0;
  return (title) => `new-${++seq}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}`;
}

describe('Fuzz: unified Markdown digestion (seeded, deterministic)', () => {
  it('never throws, resolves only real tasks, and converges to a stable fixed point', () => {
    for (let seed = 1; seed <= 1500; seed++) {
      const r = rng(seed * 7919);
      const md = genMarkdown(r);
      const options = {
        allocateId: makeAllocator(),
        includeDone: r() < 0.5,
        materializeCheckboxWikilinks: r() < 0.7,
        materializeBulletWikilinks: r() < 0.5,
        syncExistingCheckboxes: r() < 0.5,
        excludeTaskId: r() < 0.3 ? 'alpha' : undefined,
      };
      const ctx = `seed ${seed} opts=${JSON.stringify(options)} md=${JSON.stringify(md)}`;

      const first = digestMarkdownForTasks(md, { ...options, tasks: EXISTING });

      // Structural invariants.
      const known = new Map<string, TaskNode>(EXISTING.map((t) => [t.id, t]));
      for (const created of first.createdTasks) {
        expect(known.has(created.id), `${ctx}: created id collides ${created.id}`).toBe(false);
        known.set(created.id, created);
        expect(created.title.trim().length, `${ctx}: empty created title`).toBeGreaterThan(0);
        expect(created.duration, ctx).toBeGreaterThanOrEqual(0);
      }
      expect(new Set(first.taskIds).size, `${ctx}: duplicate taskIds`).toBe(first.taskIds.length);
      for (const id of first.taskIds) {
        expect(known.has(id), `${ctx}: unknown taskId ${id}`).toBe(true);
        expect(id, `${ctx}: excluded id returned`).not.toBe(options.excludeTaskId);
        if (!options.includeDone) {
          expect(known.get(id)!.status, `${ctx}: done task returned without includeDone`).not.toBe('done');
        }
      }
      expect(first.contentChanged, `${ctx}: contentChanged flag`).toBe(first.digestedMarkdown !== md);

      // Output must remain parseable.
      expect(() => extractLinksFromMarkdown(first.digestedMarkdown), ctx).not.toThrow();

      // Convergence: a later pass may resolve an earlier prose `[[title]]` against a task that a
      // later checkbox line materialized (re-ordering/renaming head links once), so the document
      // must reach a fixed point within two further passes and never create tasks again.
      const redigest = (markdown: string) =>
        digestMarkdownForTasks(markdown, {
          ...options,
          allocateId: makeAllocator(),
          tasks: [...known.values()],
        });
      const second = redigest(first.digestedMarkdown);
      expect(second.createdTasks.map((t) => t.title), `${ctx}: second pass created tasks`).toEqual([]);
      expect([...second.taskIds].sort(), `${ctx}: taskIds drifted`).toEqual([...first.taskIds].sort());
      const third = redigest(second.digestedMarkdown);
      expect(third.createdTasks.map((t) => t.title), `${ctx}: third pass created tasks`).toEqual([]);
      expect(third.digestedMarkdown, `${ctx}: not a fixed point`).toBe(second.digestedMarkdown);
      expect(third.taskIds, `${ctx}: taskIds drifted after convergence`).toEqual(second.taskIds);
    }
  });

  it('is deterministic for identical input', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const md = genMarkdown(rng(seed * 104729));
      const run = () =>
        digestMarkdownForTasks(md, {
          tasks: EXISTING,
          allocateId: makeAllocator(),
          materializeCheckboxWikilinks: true,
          materializeBulletWikilinks: true,
        });
      expect(JSON.stringify(run()), `seed ${seed}`).toBe(JSON.stringify(run()));
    }
  });
});
