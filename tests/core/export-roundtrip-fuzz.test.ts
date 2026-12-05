import { describe, expect, it } from 'vitest';
import {
  exportAgendaMarkdown,
  extractLinksFromMarkdown,
  extractSingleLayerLinkedTaskIds,
  isAgendaExportMarkdown,
  upsertMarkdownFrontmatterLinks,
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

function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

const TITLE_ATOMS = [
  'Write', 'report', 'Call: Bob', '"quoted"', "it's", 'back\\slash', '#hash', 'émoji ✓', '日本語',
  '[WIP]', '[[nested]]', ']]', '[[', '|', 'a | b', '{brace}', '50%', '---', '- [ ]', 'title:', 'links: []',
  '\ttab', ' ', '&',
];

function randomTitle(r: () => number): string {
  const n = 1 + Math.floor(r() * 4);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(pick(r, TITLE_ATOMS));
  const title = parts.join(' ').trim();
  return title.length > 0 ? title : 'Untitled';
}

function makeTasks(r: () => number, count: number): TaskNode[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `task-${i}`,
    title: randomTitle(r),
    status: r() < 0.25 ? ('done' as const) : ('todo' as const),
    anchored: r() < 0.2,
    duration: 1 + Math.floor(r() * 120),
    links: [],
  }));
}

function sample(r: () => number, ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) if (r() < 0.6) out.push(id);
  return out.sort(() => r() - 0.5);
}

describe('Fuzz: Agenda export ↔ link-list input round-trip (seeded, deterministic)', () => {
  it('exports with hostile titles and re-imports the exact ordered task IDs', () => {
    const r = rng(0x147a);
    for (let iter = 0; iter < 600; iter++) {
      const tasks = makeTasks(r, 1 + Math.floor(r() * 8));
      const ids = sample(r, tasks.map((t) => t.id));
      const includeSchedule = r() < 0.5;
      const title = r() < 0.5 ? randomTitle(r) : undefined;
      const exportedAt = new Date(2026, 11, 5, 12, 0, 0);

      const markdown = exportAgendaMarkdown({
        taskIds: ids,
        tasks,
        title,
        exportedAt,
        includeScheduleInfo: includeSchedule,
      });

      expect(isAgendaExportMarkdown(markdown), `iter ${iter}`).toBe(true);
      expect(markdown).toBe(
        exportAgendaMarkdown({ taskIds: ids, tasks, title, exportedAt, includeScheduleInfo: includeSchedule }),
      );

      const parsed = extractSingleLayerLinkedTaskIds(markdown, tasks, { includeDone: true });
      expect(parsed.taskIds, `iter ${iter}: ${JSON.stringify(title)}\n${markdown}`).toEqual(ids);
      expect(parsed.unresolvedLinks, `iter ${iter}`).toEqual([]);

      const todoOnly = extractSingleLayerLinkedTaskIds(markdown, tasks);
      const expectedTodo = ids.filter((id) => tasks.find((t) => t.id === id)!.status === 'todo');
      expect(todoOnly.taskIds, `iter ${iter}`).toEqual(expectedTodo);
    }
  });
});

describe('Fuzz: upsertMarkdownFrontmatterLinks ↔ extractLinksFromMarkdown (seeded)', () => {
  it('never throws, preserves head links, and is idempotent', () => {
    const r = rng(0x147b);
    const BODIES = ['', '# Heading\n', 'prose [[alpha]] more\n', '- [ ] [[beta|Beta]]\n', '```\n[[code]]\n```\n'];
    const HEADS = [
      '',
      '---\ntitle: "T"\n---\n',
      '---\nlinks: [a, b]\n---\n',
      '---\nlinks:\n  - a\n  - b\ncustom: keep\n---\n',
      '---\ntype: stream-and-stones-list\nlinks: []\n---\n',
      '---\nunterminated: true\n',
    ];
    for (let iter = 0; iter < 1500; iter++) {
      const markdown = (r() < 0.1 ? '\ufeff' : '') + pick(r, HEADS) + pick(r, BODIES);
      const body = pick(r, BODIES);
      const headLinks = Array.from({ length: Math.floor(r() * 4) }, () => `id-${Math.floor(r() * 5)}`);
      const unique = [...new Set(headLinks)];

      const once = upsertMarkdownFrontmatterLinks(markdown, body, unique, 'Fallback');
      const twice = upsertMarkdownFrontmatterLinks(once, body, unique, 'Fallback');
      expect(twice, `iter ${iter}\n${once}`).toBe(once);

      const parsed = extractLinksFromMarkdown(once);
      for (const id of unique) expect(parsed.links, `iter ${iter}\n${once}`).toContain(id);
      expect(new Set(parsed.links).size).toBe(parsed.links.length);
    }
  });
});
