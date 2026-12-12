import { describe, expect, it } from 'vitest';
import {
  buildChildRowKey,
  buildRootRowKey,
  buildSubAgendaPreview,
  buildTaskLinkIndex,
  calculateTimeline,
  DEFAULT_DURATION_MINUTES,
  projectUnfoldedAgenda,
  toTaskMap,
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

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

  it('normalizes hostile parent durations and starts done-parent children at parent slot start', () => {
    const child = task('child', { duration: 15 });
    const nanParent = task('nan-parent', { duration: Number.NaN, links: ['child'] });
    const negParent = task('neg-parent', { duration: -25, links: ['child'] });
    const doneParent = task('done-parent', {
      status: 'done',
      duration: 45,
      completedAt: '2026-12-12T08:30:00',
      links: ['child'],
    });
    const all = [nanParent, negParent, doneParent, child];
    const roots = calculateTimeline([nanParent, negParent, doneParent], NOW, all);
    const rows = projectUnfoldedAgenda(
      roots,
      all,
      new Set(['nan-parent', 'neg-parent', 'done-parent']),
    );

    const nanRoot = rows.find((r) => r.rowKey === buildRootRowKey('nan-parent'))!;
    const nanChild = rows.find((r) => r.rowKey === buildChildRowKey('nan-parent', 'child'))!;
    expect(nanChild.slot.start.getTime()).toBe(
      nanRoot.slot.start.getTime() + DEFAULT_DURATION_MINUTES * 60_000,
    );

    const negRoot = rows.find((r) => r.rowKey === buildRootRowKey('neg-parent'))!;
    const negChild = rows.find((r) => r.rowKey === buildChildRowKey('neg-parent', 'child'))!;
    expect(negChild.slot.start.getTime()).toBe(
      negRoot.slot.start.getTime() + DEFAULT_DURATION_MINUTES * 60_000,
    );

    const doneRoot = rows.find((r) => r.rowKey === buildRootRowKey('done-parent'))!;
    const doneChild = rows.find((r) => r.rowKey === buildChildRowKey('done-parent', 'child'))!;
    expect(doneChild.slot.start.getTime()).toBe(doneRoot.slot.start.getTime());
  });

  it('preserves root Ghost slots and inline child Stone + Ghost rows without shifting root envelope', () => {
    const childLiquid = task('sub-liq', { duration: 30 });
    const childStone = task('sub-stone', {
      anchored: true,
      due: '2026-12-12T09:20:00',
      duration: 15,
    });
    const parent = task('parent', { duration: 10, links: ['sub-liq', 'sub-stone'] });
    const rootStone = task('root-stone', {
      anchored: true,
      due: '2026-12-12T10:30:00',
      duration: 20,
    });
    const trailing = task('trailing', { duration: 40 });
    const all = [parent, childLiquid, childStone, rootStone, trailing];
    const roots = calculateTimeline([parent, rootStone, trailing], NOW, all);
    expect(roots.some((s) => s.kind === 'ghost')).toBe(true);

    const rows = projectUnfoldedAgenda(roots, all, new Set(['parent']));
    expect(rows.filter((r) => r.depth === 0).map((r) => r.slot)).toEqual(roots);
    const rootGhost = rows.find((r) => r.depth === 0 && r.slot.kind === 'ghost')!;
    expect(rootGhost.expandable).toBe(false);
    expect(rootGhost.expanded).toBe(false);

    const childRows = rows.filter((r) => r.containerParentId === 'parent');
    expect(childRows.some((r) => r.slot.kind === 'ghost')).toBe(true);
    expect(childRows.map((r) => r.rowKey)).toContain(buildChildRowKey('parent', 'sub-stone'));
    expect(childRows.map((r) => r.rowKey)).toContain(buildChildRowKey('parent', 'sub-liq'));
  });

  it('preserves invariants across seeded random DAG/cyclic/stone/hostile-duration graphs (fuzz)', () => {
    const rand = mulberry32(0x172f00d);
    const protoIds = ['constructor', 'toString', '__proto__', 'valueOf'];
    const durations = [0, 5, 10, 15, 30, 60, -5, Number.NaN, Number.POSITIVE_INFINITY];

    for (let trial = 0; trial < 120; trial++) {
      const count = 2 + Math.floor(rand() * 14);
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        ids.push(i < protoIds.length && rand() < 0.25 ? protoIds[i]! : `t${trial}-${i}`);
      }
      const uniqueIds = [...new Set(ids)];
      const tasks: TaskNode[] = uniqueIds.map((id, idx) => {
        const isDone = rand() < 0.25;
        const isStone = rand() < 0.2;
        const dueMin = 9 * 60 + Math.floor(rand() * 180);
        const due = `2026-12-12T${String(Math.floor(dueMin / 60)).padStart(2, '0')}:${String(dueMin % 60).padStart(2, '0')}:00`;
        const completedMin = 8 * 60 + Math.floor(rand() * 60);
        const completedAt = `2026-12-12T${String(Math.floor(completedMin / 60)).padStart(2, '0')}:${String(completedMin % 60).padStart(2, '0')}:00`;

        const links: string[] = [];
        const bodyLines: string[] = [];
        const edgeCount = Math.floor(rand() * 4);
        for (let e = 0; e < edgeCount; e++) {
          const target = uniqueIds[Math.floor(rand() * uniqueIds.length)]!;
          if (rand() < 0.5) {
            links.push(target);
          } else {
            bodyLines.push(`- [${rand() < 0.5 ? ' ' : 'x'}] [[${target}]]`);
          }
        }
        return {
          id,
          title: `Task ${idx}`,
          status: isDone ? 'done' : 'todo',
          anchored: isStone,
          ...(isStone ? { due } : {}),
          ...(isDone && rand() < 0.6 ? { completedAt } : {}),
          duration: durations[Math.floor(rand() * durations.length)]!,
          links,
          ...(bodyLines.length > 0 ? { body: bodyLines.join('\n') } : {}),
        };
      });

      const rootTasks = tasks.filter(() => rand() < 0.55);
      const rootSlots = calculateTimeline(rootTasks, NOW, tasks);
      const unfolded = new Set(tasks.filter(() => rand() < 0.5).map((t) => t.id));
      const beforeTasks = JSON.stringify(tasks);
      const beforeRoots = rootSlots.map((s) => ({
        kind: s.kind,
        start: s.start.getTime(),
        end: s.end.getTime(),
        dur: s.durationMinutes,
        id: s.kind === 'task' ? s.task.id : s.beforeStoneTaskId,
      }));

      const rows = projectUnfoldedAgenda(rootSlots, tasks, unfolded);
      const rowsAgain = projectUnfoldedAgenda(rootSlots, tasks, unfolded);

      // Zero input mutation & deterministic output
      expect(JSON.stringify(tasks)).toBe(beforeTasks);
      expect(rows.map((r) => r.rowKey)).toEqual(rowsAgain.map((r) => r.rowKey));

      // Envelope invariance: depth-0 rows match rootSlots identically
      const depth0 = rows.filter((r) => r.depth === 0);
      expect(depth0.map((r) => r.slot)).toEqual(rootSlots);
      expect(
        depth0.map((r) => ({
          kind: r.slot.kind,
          start: r.slot.start.getTime(),
          end: r.slot.end.getTime(),
          dur: r.slot.durationMinutes,
          id: r.slot.kind === 'task' ? r.slot.task.id : r.slot.beforeStoneTaskId,
        })),
      ).toEqual(beforeRoots);

      // Unique instance-scoped keys, strict depth <= 1, parent ordering, no self-links
      const seenKeys = new Set<string>();
      let activeParentId: string | null = null;
      for (const row of rows) {
        expect(seenKeys.has(row.rowKey)).toBe(false);
        seenKeys.add(row.rowKey);
        if (row.depth === 0) {
          expect(row.containerParentId).toBeNull();
          activeParentId = row.slot.kind === 'task' && row.expanded ? row.slot.task.id : null;
        } else {
          expect(row.depth).toBe(1);
          expect(row.expandable).toBe(false);
          expect(row.expanded).toBe(false);
          expect(row.containerParentId).toBe(activeParentId);
          if (row.slot.kind === 'task') {
            expect(row.slot.task.id).not.toBe(row.containerParentId);
          }
        }
      }
    }
  });

  it('buildSubAgendaPreview formats timed direct children, respects hideDone & maxItems, and guards corrupt child Stones', () => {
    const c1 = task('c1', { title: 'Draft', duration: 15 });
    const c2 = task('c2', { title: 'Review', duration: 10, status: 'done', completedAt: '2026-12-12T08:30:00' });
    const c3 = task('c3', { title: 'Polish', duration: 20 });
    const c4 = task('c4', { title: 'Ship', duration: 5 });
    const parent = task('parent', {
      title: 'Release',
      duration: 10,
      links: [],
      body: '- [ ] [[c1]]\n- [x] [[c2]]\n- [ ] [[c3]]\n- [ ] [[c4]]',
    });
    const leaf = task('leaf', { title: 'Solo', duration: 15 });
    const all = [parent, c1, c2, c3, c4, leaf];
    const [parentSlot, leafSlot] = calculateTimeline([parent, leaf], NOW, all);

    expect(buildSubAgendaPreview(leafSlot as Extract<typeof leafSlot, { kind: 'task' }>, all)).toBeNull();

    const fullPreview = buildSubAgendaPreview(
      parentSlot as Extract<typeof parentSlot, { kind: 'task' }>,
      all,
      { maxItems: 3 },
    )!;
    expect(fullPreview.totalCount).toBe(4);
    expect(fullPreview.hiddenMoreCount).toBe(1);
    expect(fullPreview.items.map((it) => `${it.startFormatted} ${it.isDone ? '✓ ' : ''}${it.title} (${it.durationFormatted})`)).toEqual([
      '08:30 ✓ Review (0m)',
      '09:10 Draft (15m)',
      '09:25 Polish (20m)',
    ]);

    const hiddenDonePreview = buildSubAgendaPreview(
      parentSlot as Extract<typeof parentSlot, { kind: 'task' }>,
      all,
      { hideDone: true, maxItems: Number.NaN },
    )!;
    expect(hiddenDonePreview.totalCount).toBe(3);
    expect(hiddenDonePreview.hiddenMoreCount).toBe(0);
    expect(hiddenDonePreview.items.every((it) => !it.isDone)).toBe(true);

    // All children done + hideDone => null
    const doneOnlyParent = task('done-only', { duration: 10, links: ['c2'] });
    const [doneOnlySlot] = calculateTimeline([doneOnlyParent], NOW, [doneOnlyParent, c2]);
    expect(
      buildSubAgendaPreview(doneOnlySlot as Extract<typeof doneOnlySlot, { kind: 'task' }>, [doneOnlyParent, c2], {
        hideDone: true,
      }),
    ).toBeNull();

    // Corrupt unscheduled child Stone must fail gracefully to null instead of throwing
    const badStone = task('bad-stone', { anchored: true, due: undefined });
    const badParent = task('bad-parent', { duration: 10, links: ['bad-stone'] });
    const [badSlot] = calculateTimeline([badParent], NOW, [badParent, badStone]);
    expect(
      buildSubAgendaPreview(badSlot as Extract<typeof badSlot, { kind: 'task' }>, [badParent, badStone]),
    ).toBeNull();
  });

  it('reuses caller-supplied TaskLinkIndex in projectUnfoldedAgenda and buildSubAgendaPreview with identical output (174)', () => {
    const child = task('c-title', { title: 'Linked Child Title', duration: 15 });
    const parent = task('p-title', {
      title: 'Title Link Parent',
      duration: 10,
      links: ['Linked Child Title'],
    });
    const all = [parent, child];
    const taskMap = toTaskMap(all);
    const linkIndex = buildTaskLinkIndex(taskMap);
    const roots = calculateTimeline([parent], NOW, taskMap, undefined, linkIndex);

    const projectedDefault = projectUnfoldedAgenda(roots, taskMap, new Set(['p-title']));
    const projectedShared = projectUnfoldedAgenda(roots, taskMap, new Set(['p-title']), {
      linkIndex,
    });
    expect(projectedShared).toEqual(projectedDefault);

    const parentSlot = roots[0] as Extract<(typeof roots)[number], { kind: 'task' }>;
    const previewDefault = buildSubAgendaPreview(parentSlot, taskMap);
    const previewShared = buildSubAgendaPreview(parentSlot, taskMap, { linkIndex });
    expect(previewShared).toEqual(previewDefault);
    expect(previewShared?.items[0]?.title).toBe('Linked Child Title');
  });
});
