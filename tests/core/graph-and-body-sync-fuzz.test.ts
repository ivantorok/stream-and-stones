import { describe, expect, it } from 'vitest';
import {
  buildTaskLinkIndex,
  calculateRollupDuration,
  calculateRollupSummary,
  collectCycleCreatingChildIds,
  collectReachableTaskIds,
  createIncrementalTaskLinkIndex,
  extractWikilinks,
  filterBodyLinesOutsideCodeFences,
  findWikilinks,
  getReachableTodoDescendants,
  insertWikilinkLineIntoBody,
  mergeParentBodyAndHeadLinks,
  normalizeDuration,
  resolveLinkedTask,
  sanitizeWikilinkAlias,
  stripPathAndMdSuffix,
  swapLinkedLinesInBody,
  syncReferencingBodyCheckboxes,
  syncReferencingBodyWikilinks,
  toTaskMap,
  wouldCreateTaskCycle,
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

const CODE_FENCE_RE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const CHECKBOX_RE = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/;

function splitLinesWithFenceMask(body: string): Array<{ line: string; fenced: boolean }> {
  const lines = body.replace(/\r?\n$/, '').split(/\r?\n/);
  let openChar: '`' | '~' | null = null;
  let openLen = 0;
  return lines.map((line) => {
    const m = CODE_FENCE_RE.exec(line);
    if (m) {
      const marker = m[1]!;
      const rest = (m[2] ?? '').trim();
      const ch = marker[0] as '`' | '~';
      if (openChar === null) {
        if (!(ch === '`' && rest.includes('`'))) {
          openChar = ch;
          openLen = marker.length;
          return { line, fenced: true };
        }
      } else if (ch === openChar && marker.length >= openLen && rest.length === 0) {
        openChar = null;
        openLen = 0;
        return { line, fenced: true };
      }
    }
    return { line, fenced: openChar !== null };
  });
}

function extractFencedLines(body: string): string[] {
  return splitLinesWithFenceMask(body)
    .filter((entry) => entry.fenced)
    .map((entry) => entry.line);
}

const HOSTILE_TITLE_ATOMS = [
  'Alpha',
  'alpha',
  'Beta',
  'Write report',
  'Release #2',
  'A | B',
  'Release #2 | Final',
  'Review [[PR]]',
  'Check ]] now',
  'Open [[ bracket',
  'Fix [WIP]',
  'End]',
  ']',
  '[',
  ']]',
  '[[',
  'Line1\nLine2',
  'dir/Note.md',
  'Note.md',
  '"quoted"',
  "it's",
  'back\\slash',
  'émoji ✓',
  '日本語',
];

function randomTitle(r: () => number): string {
  const n = 1 + Math.floor(r() * 2);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(pick(r, HOSTILE_TITLE_ATOMS));
  const title = parts.join(' ').trim();
  return title.length > 0 ? title : 'Fallback';
}

function makeTask(id: string, title: string, status: 'todo' | 'done', duration: number, links: string[] = [], body?: string): TaskNode {
  return {
    id,
    title,
    status,
    anchored: false,
    duration,
    links,
    ...(body !== undefined ? { body } : {}),
  };
}

function referenceResolve(link: string, taskMap: ReadonlyMap<string, TaskNode>): TaskNode | undefined {
  const direct = taskMap.get(link);
  if (direct) return direct;
  let candidate = link.trim();
  const slashIdx = candidate.lastIndexOf('/');
  if (slashIdx !== -1) candidate = candidate.slice(slashIdx + 1);
  if (candidate.toLowerCase().endsWith('.md')) candidate = candidate.slice(0, -3);
  if (candidate.length > 0 && candidate !== link) {
    const byId = taskMap.get(candidate);
    if (byId) return byId;
  }
  const trimmedLink = link.trim();
  const trimmedCandidate = candidate.trim();
  const lowerLink = trimmedLink.toLowerCase();
  const lowerCandidate = trimmedCandidate.toLowerCase();
  let best: TaskNode | undefined;
  let bestScore = 0;
  for (const task of taskMap.values()) {
    const exact =
      (trimmedLink.length > 0 && task.title === trimmedLink) ||
      (trimmedCandidate.length > 0 && task.title === trimmedCandidate);
    const lowerTitle = task.title.toLowerCase();
    const ci =
      (lowerLink.length > 0 && lowerTitle === lowerLink) ||
      (lowerCandidate.length > 0 && lowerTitle === lowerCandidate);
    if (!exact && !ci) continue;
    const score = (exact ? 2 : 0) + (task.status === 'todo' ? 1 : 0) + 1;
    if (score > bestScore) {
      bestScore = score;
      best = task;
    }
  }
  return best;
}

describe('Fuzz: core/graph link resolution, rollups, and cycle detection (seeded)', () => {
  it('resolveLinkedTask agrees between indexed, unindexed, and reference oracle across collisions and paths', () => {
    const r = rng(0x149a);
    const titlePool = ['Alpha', 'alpha', 'ALPHA', 'Beta', 'Alpha.md', 'dir/Alpha', 'dir/Alpha.md', '日本語', ''];

    for (let iter = 0; iter < 500; iter++) {
      const n = 1 + Math.floor(r() * 10);
      const tasks: TaskNode[] = [];
      for (let i = 0; i < n; i++) {
        tasks.push(
          makeTask(
            r() < 0.15 ? `dir/task-${i}` : `task-${i}`,
            pick(r, titlePool),
            r() < 0.4 ? 'done' : 'todo',
            15,
          ),
        );
      }
      const map = toTaskMap(tasks);
      const index = buildTaskLinkIndex(map);

      for (let q = 0; q < 12; q++) {
        const raw = pick(r, [
          ...tasks.map((t) => t.id),
          ...tasks.map((t) => `folder/${t.id}.md`),
          ...tasks.map((t) => ` ${t.id}.MD `),
          ...titlePool,
          ...titlePool.map((t) => `sub/${t}.md`),
          '  ',
          'dir/',
          'dir/.md',
          '.md',
          'missing-note',
        ]);
        const unindexed = resolveLinkedTask(raw, map);
        const indexed = resolveLinkedTask(raw, map, index);
        const ref = referenceResolve(raw, map);
        const ctx = `iter=${iter} q=${q} link=${JSON.stringify(raw)}`;
        expect(indexed?.id, `${ctx} indexed vs unindexed`).toBe(unindexed?.id);
        expect(unindexed?.id, `${ctx} unindexed vs reference`).toBe(ref?.id);
      }
    }
  });

  it('calculateRollupSummary and wouldCreateTaskCycle handle arbitrary cyclic/diamond/mixed graphs and match reference BFS/DFS', () => {
    const r = rng(0x149b);
    const durations = [0, 1, 5, 15, 30, 60, -5, 12.6, Number.NaN];

    for (let iter = 0; iter < 800; iter++) {
      const n = 1 + Math.floor(r() * 10);
      const tasks: TaskNode[] = [];
      const titles = ['Alpha', 'Beta', 'Gamma', 'Delta', 'alpha', 'Note.md'];
      for (let i = 0; i < n; i++) {
        tasks.push(
          makeTask(
            `n${i}`,
            r() < 0.5 ? `Unique ${i}` : pick(r, titles),
            r() < 0.3 ? 'done' : 'todo',
            pick(r, durations),
          ),
        );
      }
      // Wire arbitrary links (cycles, self-links, title links, path/.md links, dangling links)
      for (const t of tasks) {
        const deg = Math.floor(r() * 4);
        const links: string[] = [];
        for (let k = 0; k < deg; k++) {
          const roll = r();
          const target = pick(r, tasks);
          if (roll < 0.45) links.push(target.id);
          else if (roll < 0.65) links.push(`sub/${target.id}.md`);
          else if (roll < 0.85) links.push(target.title);
          else links.push(`ghost-${k}`);
        }
        t.links = links;
      }

      const map = toTaskMap(tasks);
      const index = buildTaskLinkIndex(map);

      for (const root of tasks) {
        const ctx = `iter=${iter} root=${root.id}`;
        const unindexed = calculateRollupSummary(root.id, map);
        const indexed = calculateRollupSummary(root.id, map, index);
        expect(indexed, `${ctx} indexed vs unindexed`).toEqual(unindexed);
        expect(calculateRollupDuration(root.id, tasks), ctx).toBe(unindexed.rollupMinutes);
        expect(getReachableTodoDescendants(root.id, tasks), ctx).toEqual(unindexed.descendants);

        // Reference BFS
        const visited = new Set<string>([root.id]);
        const queue: string[] = [...root.links];
        const expectedDesc: string[] = [];
        let expectedMinutes = normalizeDuration(root.duration);
        while (queue.length > 0) {
          const link = queue.shift()!;
          const resolved = resolveLinkedTask(link, map, index);
          if (!resolved || visited.has(resolved.id)) continue;
          visited.add(resolved.id);
          if (resolved.status !== 'todo') continue;
          expectedDesc.push(resolved.id);
          expectedMinutes += normalizeDuration(resolved.duration);
          queue.push(...resolved.links);
        }

        expect(unindexed.descendants, `${ctx} descendants`).toEqual(expectedDesc);
        expect(unindexed.linkedTodoCount, `${ctx} count`).toBe(expectedDesc.length);
        expect(unindexed.rollupMinutes, `${ctx} minutes`).toBe(expectedMinutes);
        expect(new Set(unindexed.descendants).size, `${ctx} unique descendants`).toBe(unindexed.descendants.length);
        expect(unindexed.descendants, `${ctx} no root self`).not.toContain(root.id);
        for (const id of unindexed.descendants) {
          expect(map.get(id)?.status, `${ctx} todo descendant`).toBe('todo');
        }
      }

      // Verify wouldCreateTaskCycle against reference DFS reachability (through both todo and done)
      for (let pair = 0; pair < 6; pair++) {
        const parent = pick(r, tasks);
        const child = pick(r, tasks);
        const ctx = `iter=${iter} edge=${parent.id}->${child.id}`;
        const unindexed = wouldCreateTaskCycle(parent.id, child.id, map);
        const indexed = wouldCreateTaskCycle(parent.id, child.id, map, index);
        expect(indexed, `${ctx} indexed vs unindexed`).toBe(unindexed);

        // Reference reachability: can child reach parent?
        let reachable = parent.id === child.id;
        if (!reachable) {
          const seen = new Set<string>([child.id]);
          const stack = [...child.links];
          while (stack.length > 0) {
            const raw = stack.pop()!;
            const next = resolveLinkedTask(raw, map, index);
            if (!next) continue;
            if (next.id === parent.id) {
              reachable = true;
              break;
            }
            if (!seen.has(next.id)) {
              seen.add(next.id);
              stack.push(...next.links);
            }
          }
        }
        expect(unindexed, `${ctx} vs reference DFS`).toBe(reachable);
      }

      // Verify multi-source collectReachableTaskIds matches union of wouldCreateTaskCycle (177)
      const subsetCount = 1 + Math.floor(r() * Math.min(4, tasks.length));
      const startSubset = Array.from({ length: subsetCount }, () => pick(r, tasks).id);
      const reachableUnindexed = collectReachableTaskIds(startSubset, map);
      const reachableIndexed = collectReachableTaskIds(startSubset, map, index);
      expect(reachableIndexed, `iter=${iter} reachable indexed vs unindexed`).toEqual(
        reachableUnindexed,
      );
      for (const candidate of tasks) {
        const expectedBlocked = startSubset.some((childId) =>
          wouldCreateTaskCycle(candidate.id, childId, map, index),
        );
        expect(
          reachableIndexed.has(candidate.id),
          `iter=${iter} candidate=${candidate.id}`,
        ).toBe(expectedBlocked);
      }

      // Verify reverse-BFS collectCycleCreatingChildIds matches wouldCreateTaskCycle(targetParent, cand) (184)
      const targetParent = pick(r, tasks);
      const cycleChildrenUnindexed = collectCycleCreatingChildIds(targetParent.id, map);
      const cycleChildrenIndexed = collectCycleCreatingChildIds(targetParent.id, map, index);
      expect(cycleChildrenIndexed, `iter=${iter} cycleChildren indexed vs unindexed`).toEqual(
        cycleChildrenUnindexed,
      );
      for (const candidate of tasks) {
        expect(
          cycleChildrenIndexed.has(candidate.id),
          `iter=${iter} parent=${targetParent.id} child=${candidate.id}`,
        ).toBe(wouldCreateTaskCycle(targetParent.id, candidate.id, map, index));
      }

      // Verify createIncrementalTaskLinkIndex matches fresh buildTaskLinkIndex on every append (177)
      const splitAt = Math.floor(tasks.length / 2);
      const growingMap = new Map<string, TaskNode>(tasks.slice(0, splitAt).map((t) => [t.id, t]));
      const inc = createIncrementalTaskLinkIndex(growingMap);
      for (let i = splitAt; i < tasks.length; i++) {
        const nextTask = tasks[i]!;
        growingMap.set(nextTask.id, nextTask);
        inc.add(nextTask);
      }
      for (const probe of tasks) {
        expect(resolveLinkedTask(probe.title, growingMap, inc.index)?.id).toBe(
          resolveLinkedTask(probe.title, growingMap, index)?.id,
        );
      }
    }
  });

  it('guarding edge additions with wouldCreateTaskCycle always keeps a growing graph acyclic', () => {
    const r = rng(0x149c);
    for (let iter = 0; iter < 300; iter++) {
      const n = 2 + Math.floor(r() * 10);
      const tasks: TaskNode[] = Array.from({ length: n }, (_, i) =>
        makeTask(`t${i}`, `Task ${i}`, r() < 0.3 ? 'done' : 'todo', 10),
      );
      const map = toTaskMap(tasks);

      const attempts = n * 4;
      for (let k = 0; k < attempts; k++) {
        const u = pick(r, tasks);
        const v = pick(r, tasks);
        if (!wouldCreateTaskCycle(u.id, v.id, map)) {
          const link = r() < 0.7 ? v.id : v.title;
          if (!u.links.includes(link)) {
            u.links.push(link);
          }
        }
      }

      // Verify full resolved graph has zero cycles via 3-color DFS
      const index = buildTaskLinkIndex(map);
      const color = new Map<string, 1 | 2>();
      const dfs = (id: string): void => {
        color.set(id, 1);
        for (const raw of map.get(id)!.links) {
          const next = resolveLinkedTask(raw, map, index);
          if (!next) continue;
          expect(color.get(next.id), `iter=${iter} cycle via ${id}->${next.id}`).not.toBe(1);
          if (!color.has(next.id)) dfs(next.id);
        }
        color.set(id, 2);
      };
      for (const t of tasks) {
        if (!color.has(t.id)) dfs(t.id);
      }
    }
  });
});

describe('Fuzz: core/body-sync checkbox, wikilink rename, insert, swap, merge, and fence invariants (seeded)', () => {
  it('syncReferencingBodyCheckboxes mirrors completion state outside fences, preserves fences, and is idempotent', () => {
    const r = rng(0x149d);
    for (let iter = 0; iter < 800; iter++) {
      const target = makeTask('target', 'Target Task', r() < 0.5 ? 'done' : 'todo', 15);
      const other = makeTask('other', 'Other Task', r() < 0.5 ? 'done' : 'todo', 15);
      const targetLinkStyles = ['target', 'Target Task', 'tasks/target.md', 'target|Alias', 'Target Task#Sec'];
      const otherLinkStyles = ['other', 'Other Task'];
      const bullets = ['- [ ]', '- [x]', '- [X]', '* [ ]', '  + [x]'];

      const bodyLines: string[] = ['# Parent'];
      const lineCount = 2 + Math.floor(r() * 10);
      for (let i = 0; i < lineCount; i++) {
        const kind = r();
        if (kind < 0.25) {
          bodyLines.push(`${pick(r, bullets)} [[${pick(r, targetLinkStyles)}]]`);
        } else if (kind < 0.45) {
          bodyLines.push(
            `${pick(r, bullets)} [[${pick(r, targetLinkStyles)}]] and [[${pick(r, otherLinkStyles)}]]`,
          );
        } else if (kind < 0.6) {
          bodyLines.push(`${pick(r, bullets)} [[${pick(r, otherLinkStyles)}]]`);
        } else if (kind < 0.75) {
          const fence = pick(r, ['```', '````', '~~~', '~~~~']);
          bodyLines.push(`${fence}${r() < 0.5 ? 'md' : ''}`);
          bodyLines.push(`${pick(r, bullets)} [[target]]`);
          bodyLines.push(`${pick(r, bullets)} [[Target Task]]`);
          if (r() < 0.85) bodyLines.push(fence);
        } else if (kind < 0.85) {
          bodyLines.push(`- [[${pick(r, targetLinkStyles)}]]`);
        } else {
          bodyLines.push('```inline` - [ ] [[target]]');
        }
      }

      const body = bodyLines.join(r() < 0.2 ? '\r\n' : '\n') + (r() < 0.7 ? '\n' : '');
      const parent = makeTask('parent', 'Parent', 'todo', 10, extractWikilinks(body), body);
      const fencedBefore = extractFencedLines(body);
      const tasks: Record<string, TaskNode> = { target, other, parent };

      syncReferencingBodyCheckboxes(tasks, 'target');
      const after1 = tasks.parent!.body!;
      const ctx = `iter=${iter} target=${target.status} other=${other.status}\nbefore:\n${body}\nafter:\n${after1}`;

      // Fenced lines must be untouched.
      expect(extractFencedLines(after1), `${ctx} fence modified`).toEqual(fencedBefore);

      // Every non-fenced checkbox referencing target must match exact all-done rule.
      const map = toTaskMap(Object.values(tasks));
      for (const { line, fenced } of splitLinesWithFenceMask(after1)) {
        if (fenced) continue;
        const cb = line.match(CHECKBOX_RE);
        if (!cb) continue;
        const resolved = extractWikilinks(line)
          .map((raw) => resolveLinkedTask(raw, map))
          .filter((t): t is TaskNode => t !== undefined);
        if (!resolved.some((t) => t.id === 'target')) continue;
        const expected = resolved.every((t) => t.status === 'done') ? 'x' : ' ';
        expect(cb[2]!.toLowerCase(), `${ctx}\nline=${line}`).toBe(expected);
      }

      // Idempotent.
      syncReferencingBodyCheckboxes(tasks, 'target');
      expect(tasks.parent!.body, `${ctx} not idempotent`).toBe(after1);
    }
  });

  it('syncReferencingBodyWikilinks preserves resolvability under hostile renames, collisions, and chained renames', () => {
    const r = rng(0x149e);

    for (let iter = 0; iter < 800; iter++) {
      const oldTitle = r() < 0.7 ? `Old Title ${iter % 7}` : randomTitle(r);
      const otherTitle = pick(r, ['Beta', 'Alpha', 'Review [[PR]]', 'Shared Title', 'Release #2 | Final']);
      const targetBefore = makeTask('t-target', oldTitle, 'todo', 20);
      const otherTask = makeTask('t-other', otherTitle, 'todo', 15);
      const sanitizedOld = sanitizeWikilinkAlias(oldTitle);

      // Pick a style of parent body referencing targetBefore and otherTask
      const style = Math.floor(r() * 7);
      const refLine = (() => {
        switch (style) {
          case 0:
            return `- [ ] [[t-target|${sanitizedOld}]]`;
          case 1:
            return `- [ ] [[t-target|Custom Note]]`;
          case 2:
            return `- [ ] [[t-target#Details|${sanitizedOld}]]`;
          case 3:
            // Pure title link (only valid when oldTitle has no link-breaking syntax)
            return /[|#\[\]\r\n]/.test(oldTitle) || oldTitle.endsWith(']')
              ? `- [ ] [[t-target|${sanitizedOld}]]`
              : `- [ ] [[${oldTitle}]]`;
          case 4:
            return /[|#\[\]\r\n]/.test(oldTitle) || oldTitle.endsWith(']')
              ? `- [ ] [[t-target#Milestones|Custom Alias]]`
              : `- [ ] [[${oldTitle}#Milestones|Custom Alias]]`;
          case 5:
            return /[|#\[\]\r\n]/.test(oldTitle) || oldTitle.endsWith(']')
              ? `- [ ] [[t-target|${sanitizedOld}]]`
              : `- [ ] [[folder/${oldTitle}.md]]`;
          default:
            return `- [ ] [[t-target]]`;
        }
      })();

      const body = [
        '# Parent',
        refLine,
        `- [ ] [[t-other|${sanitizeWikilinkAlias(otherTitle)}]]`,
        '```',
        `- [ ] [[${sanitizedOld}]]`,
        `- [ ] [[t-target|${sanitizedOld}]]`,
        '```',
        '',
      ].join('\n');

      const initialBodyLinks = extractWikilinks(body);
      const parentInit = makeTask('t-parent', 'Parent', 'todo', 10, initialBodyLinks, body);

      // Verify preconditions: refLine actually resolved to t-target before rename.
      const preMap0 = toTaskMap([targetBefore, otherTask, parentInit]);
      const preLinks = extractWikilinks(refLine);
      if (!preLinks.some((l) => resolveLinkedTask(l, preMap0)?.id === 't-target')) {
        continue;
      }

      const fencedOriginal = extractFencedLines(body);
      const tasks: Record<string, TaskNode> = {
        't-target': targetBefore,
        't-other': otherTask,
        't-parent': parentInit,
      };

      // Perform TWO consecutive renames (including collisions with otherTitle and hostile titles)
      let currentTitle = oldTitle;
      for (let step = 0; step < 2; step++) {
        const nextTitle =
          r() < 0.25 ? otherTitle : r() < 0.25 ? `Clean Name ${step}` : randomTitle(r);
        if (nextTitle === currentTitle || nextTitle.trim().length === 0) continue;

        const preMap = toTaskMap(Object.values(tasks));
        tasks['t-target'] = { ...tasks['t-target']!, title: nextTitle };
        syncReferencingBodyWikilinks(tasks, 't-target', currentTitle, nextTitle, preMap);

        const updatedParent = tasks['t-parent']!;
        const updatedBody = updatedParent.body!;
        const postMap = toTaskMap(Object.values(tasks));
        const postIndex = buildTaskLinkIndex(postMap);
        const ctx =
          `iter=${iter} step=${step} style=${style} ` +
          `rename=${JSON.stringify(currentTitle)}->${JSON.stringify(nextTitle)}\n` +
          `body:\n${updatedBody}\nlinks=${JSON.stringify(updatedParent.links)}`;

        // 1. Code fences untouched.
        expect(extractFencedLines(updatedBody), `${ctx} fence altered`).toEqual(fencedOriginal);

        // 2. Outside-fence line 1 (refLine) still has a valid wikilink resolving to t-target,
        //    with no leaked stray trailing ']' left right after the wikilink.
        const outLines = updatedBody.split('\n');
        const updatedRefLine = outLines[1]!;
        const matches = findWikilinks(updatedRefLine);
        expect(matches.length, `${ctx} refLine wikilink count on ${JSON.stringify(updatedRefLine)}`).toBe(1);
        expect(updatedRefLine.slice(matches[0]!.end), `${ctx} trailing leak on ${JSON.stringify(updatedRefLine)}`).toBe('');

        const refTargets = extractWikilinks(updatedRefLine);
        expect(refTargets.length, `${ctx} refTargets`).toBe(1);
        expect(
          resolveLinkedTask(refTargets[0]!, postMap, postIndex)?.id,
          `${ctx} target broken or hijacked`,
        ).toBe('t-target');

        // 3. Other task link on line 2 still resolves to t-other.
        const otherTargets = extractWikilinks(outLines[2]!);
        expect(otherTargets.length, `${ctx} other link missing`).toBe(1);
        expect(resolveLinkedTask(otherTargets[0]!, postMap, postIndex)?.id, `${ctx} other link broken`).toBe(
          't-other',
        );

        // 4. Parent frontmatter links contain t-target and t-other, no duplicates, no self-link,
        //    and no dangling broken link fragments.
        const resolvedParentIds = updatedParent.links.map((l) => resolveLinkedTask(l, postMap, postIndex)?.id);
        expect(resolvedParentIds, `${ctx} unresolved fragment in links`).not.toContain(undefined);
        expect(resolvedParentIds, `${ctx} missing t-target in links`).toContain('t-target');
        expect(resolvedParentIds, `${ctx} missing t-other in links`).toContain('t-other');
        expect(new Set(resolvedParentIds).size, `${ctx} duplicate resolved links`).toBe(resolvedParentIds.length);
        expect(resolvedParentIds, `${ctx} self-link`).not.toContain('t-parent');

        // 5. Custom alias styles keep their custom alias; auto-alias styles stay synced.
        if (style === 1) {
          expect(matches[0]!.inner, ctx).toContain('|Custom Note');
        }
        if (style === 4) {
          expect(matches[0]!.inner, ctx).toContain('|Custom Alias');
        }
        if (style === 0) {
          expect(matches[0]!.inner, ctx).toBe(`t-target|${sanitizeWikilinkAlias(nextTitle)}`);
        }
        if (style === 2) {
          expect(matches[0]!.inner, ctx).toBe(`t-target#Details|${sanitizeWikilinkAlias(nextTitle)}`);
        }

        currentTitle = nextTitle;
      }
    }
  });

  it('sanitizeWikilinkAlias is idempotent and always yields a lossless, non-leaking wikilink alias', () => {
    const r = rng(0x14a2);
    const atoms = ['[', ']', '[[', ']]', '[[[', ']]]', '|', '#', 'a', ' ', '\n', '\r\n', 'WIP', '[WIP]', '日本語'];
    for (let iter = 0; iter < 5000; iter++) {
      const n = 1 + Math.floor(r() * 8);
      let raw = '';
      for (let i = 0; i < n; i++) raw += pick(r, atoms);
      const safe = sanitizeWikilinkAlias(raw);
      const ctx = `iter=${iter} raw=${JSON.stringify(raw)} safe=${JSON.stringify(safe)}`;

      expect(sanitizeWikilinkAlias(safe), `${ctx} not idempotent`).toBe(safe);
      expect(safe, `${ctx} contains newline`).not.toMatch(/[\r\n]/);
      expect(safe, `${ctx} contains [[`).not.toContain('[[');
      expect(safe, `${ctx} contains ]]`).not.toContain(']]');

      const link = `[[task-1|${safe}]]`;
      const matches = findWikilinks(link);
      expect(matches, `${ctx} link=${JSON.stringify(link)}`).toEqual([
        {
          start: 0,
          end: link.length,
          full: link,
          inner: `task-1|${safe}`,
        },
      ]);
      expect(extractWikilinks(link), `${ctx} extractWikilinks`).toEqual(['task-1']);
    }
  });

  it('insertWikilinkLineIntoBody always inserts a clean, extractable link and respects fences & anchor placement', () => {
    const r = rng(0x149f);
    for (let iter = 0; iter < 600; iter++) {
      const a = makeTask('a-id', 'Task A', 'todo', 15);
      const b = makeTask('b-id', 'Task B', 'done', 15);
      const n = makeTask('new-id', randomTitle(r), r() < 0.5 ? 'done' : 'todo', 10);
      const map = toTaskMap([a, b, n]);

      const mode = Math.floor(r() * 5);
      const body: string | undefined = (() => {
        switch (mode) {
          case 0:
            return undefined;
          case 1:
            return '# Parent\n- [ ] [[a-id|Task A]]\n- [x] [[b-id|Task B]]\n';
          case 2:
            return '# Parent\n```\n- [ ] [[a-id|Fenced]]\n```\n- [[a-id|Task A]]\n- [[b-id|Task B]]\n';
          case 3:
            return '# Parent\n\nSome prose paragraph.';
          default:
            return '# Parent\n~~~md\n- [ ] [[a-id]]\n~~~\n';
        }
      })();

      const placement = pick(r, [
        {},
        { afterTaskId: 'a-id' },
        { beforeTaskId: 'b-id' },
        { afterTaskId: 'missing' },
      ]);
      const fencedBefore = body ? extractFencedLines(body) : [];
      const out = insertWikilinkLineIntoBody(body, 'Parent', n.id, n.title, map, placement, n.status);
      const ctx = `iter=${iter} mode=${mode} title=${JSON.stringify(n.title)} placement=${JSON.stringify(placement)}\nout:\n${out}`;

      expect(extractFencedLines(out), `${ctx} fence altered`).toEqual(fencedBefore);
      expect(extractWikilinks(out), `${ctx} new-id missing`).toContain('new-id');

      // Find the inserted line (outside fences) and verify clean wikilink without trailing leak.
      const insertedLine = splitLinesWithFenceMask(out).find(
        ({ line, fenced }) => !fenced && extractWikilinks(line).includes('new-id'),
      )?.line;
      expect(insertedLine, `${ctx} inserted line not found`).toBeDefined();
      const matches = findWikilinks(insertedLine!);
      expect(matches.length, `${ctx} wikilink count`).toBe(1);
      expect(insertedLine!.slice(matches[0]!.end), `${ctx} trailing leak on ${JSON.stringify(insertedLine)}`).toBe('');

      // Anchor placement & checkbox parity when anchor exists outside fences.
      if (mode === 1 || mode === 2) {
        const lines = out.replace(/\n$/, '').split('\n');
        const idxNew = lines.findIndex((l) => l === insertedLine);
        if (placement.afterTaskId === 'a-id') {
          const idxA = lines.findIndex((l, idx) => idx !== idxNew && !splitLinesWithFenceMask(out)[idx]!.fenced && extractWikilinks(l).includes('a-id'));
          expect(idxNew, `${ctx} afterTaskId position`).toBe(idxA + 1);
        }
        if (placement.beforeTaskId === 'b-id') {
          const idxB = lines.findIndex((l, idx) => idx !== idxNew && !splitLinesWithFenceMask(out)[idx]!.fenced && extractWikilinks(l).includes('b-id'));
          expect(idxNew, `${ctx} beforeTaskId position`).toBe(idxB - 1);
        }
        if (mode === 1) {
          expect(insertedLine!.startsWith(n.status === 'done' ? '- [x] ' : '- [ ] '), ctx).toBe(true);
        }
      }
    }
  });

  it('swapLinkedLinesInBody preserves fences, never drops links, is an involution on single-link lines, and keeps checkboxes attached', () => {
    const r = rng(0x14a0);
    const a = makeTask('a', 'Alpha', 'todo', 10);
    const b = makeTask('b', 'Beta', 'done', 20);
    const c = makeTask('c', 'Gamma', 'todo', 30);
    const map = toTaskMap([a, b, c]);

    for (let iter = 0; iter < 600; iter++) {
      const style = Math.floor(r() * 4);
      const body = (() => {
        switch (style) {
          case 0:
            return ['# P', '```', '- [ ] [[a]]', '- [x] [[b]]', '```', '- [ ] [[a|Alpha]]', '- [ ] [[c]]', '- [x] [[b|Beta]]', ''].join('\n');
          case 1:
            return ['# P', '- [[Alpha]]', 'middle prose', '- [[Beta]]', ''].join('\n');
          case 2:
            return ['# P', '- [ ] [[a]] and [[c]]', '- [x] [[b]]', ''].join('\n');
          default:
            return ['# P', 'First [[a]] then [[b]] inline.', ''].join('\n');
        }
      })();

      const fencedBefore = extractFencedLines(body);
      const linksBefore = new Set(extractWikilinks(body).map((l) => resolveLinkedTask(l, map)?.id));

      // Self-swap is always a no-op.
      expect(swapLinkedLinesInBody(body, 'a', 'a', map), `iter=${iter} self-swap`).toBe(body);

      const swapped = swapLinkedLinesInBody(body, 'a', 'b', map)!;
      const ctx = `iter=${iter} style=${style}\nbefore:\n${body}\nswapped:\n${swapped}`;
      expect(extractFencedLines(swapped), `${ctx} fence altered`).toEqual(fencedBefore);

      const linksAfter = new Set(extractWikilinks(swapped).map((l) => resolveLinkedTask(l, map)?.id));
      expect(linksAfter, `${ctx} link set drifted`).toEqual(linksBefore);

      // Swapping a second time returns the exact original body.
      const back = swapLinkedLinesInBody(swapped, 'a', 'b', map)!;
      expect(back, `${ctx} not an involution`).toBe(body);

      // On checkbox styles (0 and 2), b's line must remain checked [x] and a's line unchecked [ ].
      if (style === 0 || style === 2) {
        for (const { line, fenced } of splitLinesWithFenceMask(swapped)) {
          if (fenced) continue;
          const ids = extractWikilinks(line).map((l) => resolveLinkedTask(l, map)?.id);
          if (ids.includes('b') && !ids.includes('a')) {
            expect(line, `${ctx} b checkbox desynced`).toMatch(/^- \[x\] /);
          }
          if (ids.includes('a') && !ids.includes('b')) {
            expect(line, `${ctx} a checkbox desynced`).toMatch(/^- \[ \] /);
          }
        }
      }
    }
  });

  it('mergeParentBodyAndHeadLinks and filterBodyLinesOutsideCodeFences hold structural invariants', () => {
    const r = rng(0x14a1);
    const tasks = [
      makeTask('id-0', 'Zero', 'todo', 10),
      makeTask('id-1', 'One', 'done', 10),
      makeTask('id-2', 'Two', 'todo', 10),
    ];
    const map = toTaskMap(tasks);
    const linkPool = ['id-0', 'Zero', 'dir/id-0.md', 'id-1', 'One', 'id-2', 'Two', 'ghost-a', 'ghost-b'];

    for (let iter = 0; iter < 500; iter++) {
      const bodyLinks = Array.from({ length: Math.floor(r() * 6) }, () => pick(r, linkPool));
      const headLinks = Array.from({ length: Math.floor(r() * 6) }, () => pick(r, linkPool));
      const excludeIds = new Set<string>(r() < 0.5 ? ['id-0'] : []);
      const merged = mergeParentBodyAndHeadLinks(bodyLinks, headLinks, map, excludeIds);
      const ctx = `iter=${iter} body=${JSON.stringify(bodyLinks)} head=${JSON.stringify(headLinks)}`;

      expect(new Set(merged).size, `${ctx} duplicate raw`).toBe(merged.length);
      const resolvedIds = merged
        .map((l) => resolveLinkedTask(l, map)?.id)
        .filter((id): id is string => id !== undefined);
      expect(new Set(resolvedIds).size, `${ctx} duplicate resolved`).toBe(resolvedIds.length);
      for (const ex of excludeIds) {
        expect(resolvedIds, `${ctx} excluded leaked`).not.toContain(ex);
      }

      // Every non-excluded input link is represented in merged (by resolved ID or raw string).
      const mergedRawSet = new Set(merged);
      const mergedResolvedSet = new Set(resolvedIds);
      for (const raw of [...bodyLinks, ...headLinks]) {
        const res = resolveLinkedTask(raw, map);
        if (res) {
          if (!excludeIds.has(res.id)) {
            expect(mergedResolvedSet.has(res.id), `${ctx} lost resolved ${raw}`).toBe(true);
          }
        } else {
          expect(mergedRawSet.has(raw), `${ctx} lost unresolved ${raw}`).toBe(true);
        }
      }
    }

    for (let iter = 0; iter < 500; iter++) {
      const lines: string[] = [];
      const count = 1 + Math.floor(r() * 12);
      for (let i = 0; i < count; i++) {
        const roll = r();
        if (roll < 0.25) lines.push(pick(r, ['```', '````', '~~~', '~~~~', '```ts']));
        else if (roll < 0.5) lines.push(`drop-${i}`);
        else if (roll < 0.8) lines.push(`keep-${i}`);
        else lines.push('```inline` drop-inline');
      }
      const trailing = r() < 0.5 ? '\n' : '';
      const body = lines.join('\n') + trailing;
      const keepLine = (l: string) => !l.includes('drop');
      const out = filterBodyLinesOutsideCodeFences(body, keepLine);
      const ctx = `iter=${iter}\nbody=${JSON.stringify(body)}\nout=${JSON.stringify(out)}`;

      expect(out.endsWith('\n'), `${ctx} trailing newline`).toBe(trailing === '\n');
      expect(extractFencedLines(out), `${ctx} fenced lines altered`).toEqual(extractFencedLines(body));
      for (const { line, fenced } of splitLinesWithFenceMask(out)) {
        if (!fenced && line.length > 0) {
          expect(keepLine(line), `${ctx} dropped line survived: ${line}`).toBe(true);
        }
      }
      expect(stripPathAndMdSuffix('  a/b/c.MD  ')).toBe('c');
    }
  });
});
