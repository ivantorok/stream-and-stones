import { describe, expect, it } from 'vitest';
import {
  buildSubAgendaPreview,
  buildTaskLinkIndex,
  CoreStateMachine,
  calculateTimeline,
  digestMarkdownForTasks,
  findGroupParentCandidates,
  parseTaskMarkdown,
  projectUnfoldedAgenda,
  serializeTaskMarkdown,
  toTaskMap,
  type EngineState,
  type TaskNode,
  type TimelineSlot,
} from '../../src/core/index.js';

/**
 * Coarse performance regression budgets for the mobile-performance priority.
 * Budgets are deliberately generous (~10-50x typical) so they only trip on
 * accidental algorithmic regressions (e.g. O(n^2) in a hot path), not on slow CI.
 */
const N = 2_000;

function makeTasks(n: number): TaskNode[] {
  const tasks: TaskNode[] = [];
  for (let i = 0; i < n; i++) {
    const anchored = i % 10 === 0;
    const m = (8 * 60 + i) % 1440;
    tasks.push({
      id: `2026-11-28-1200-p${i.toString(36).padStart(4, '0')}-perf`,
      title: `Task number ${i}`,
      status: i % 7 === 0 ? 'done' : 'todo',
      anchored,
      duration: 5 + (i % 12) * 5,
      links: [],
      ...(anchored
        ? { due: `2026-11-28T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00` }
        : {}),
    });
  }
  return tasks;
}

function time(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

describe('Performance budgets (coarse, local-only)', () => {
  const tasks = makeTasks(N);
  const now = new Date('2026-11-28T08:00:00');

  it(`calculateTimeline over ${N} tasks stays within budget`, () => {
    calculateTimeline(tasks, now); // warm-up
    expect(time(() => calculateTimeline(tasks, now))).toBeLessThan(500);
  });

  it(`serialize + parse of ${N} tasks stays within budget`, () => {
    expect(
      time(() => {
        for (const t of tasks) parseTaskMarkdown(serializeTaskMarkdown(t));
      }),
    ).toBeLessThan(1_000);
  });

  it(`state machine getTimeline and edits over ${N} Agenda tasks stay within budget`, () => {
    const map: Record<string, TaskNode> = {};
    for (const t of tasks) map[t.id] = t;
    const state: EngineState = {
      phase: 'agenda',
      tasks: map,
      triageQueue: [],
      nowOrder: tasks.map((t) => t.id),
      laterOrder: [],
    };
    const machine = new CoreStateMachine({ initialState: state });
    machine.getTimeline(now); // warm-up
    expect(time(() => machine.getTimeline(now))).toBeLessThan(500);
    expect(
      time(() => {
        for (let i = 0; i < 20; i++) machine.stepTaskDuration(tasks[i * 3 + 1]!.id, 'up');
      }),
    ).toBeLessThan(1_500);
  });

  it(`calculateTimeline over ${N} tasks with unresolved Obsidian wikilinks & title links stays O(N) within budget (088)`, () => {
    const linkedTasks: TaskNode[] = tasks.map((t, i) => ({
      ...t,
      links: [
        `Daily Note ${i}`,
        `People/Contact ${i % 50}`,
        i > 0 && i % 5 === 0 ? `Task number ${i - 1}` : `Unresolved Ref ${i}`,
      ],
    }));
    calculateTimeline(linkedTasks, now); // warm-up
    expect(time(() => calculateTimeline(linkedTasks, now))).toBeLessThan(500);
  });

  it('projectUnfoldedAgenda over 2,400-task depth-3 tree with all 200 parents unfolded stays O(V+E) within budget (172)', () => {
    const parents: TaskNode[] = [];
    const all: TaskNode[] = [];
    for (let p = 0; p < 200; p++) {
      const childIds: string[] = [];
      for (let c = 0; c < 3; c++) {
        const grandChildIds: string[] = [];
        for (let g = 0; g < 3; g++) {
          const gId = `g-${p}-${c}-${g}`;
          grandChildIds.push(gId);
          all.push({
            id: gId,
            title: `Grandchild ${p}-${c}-${g}`,
            status: 'todo',
            anchored: false,
            duration: 5,
            links: [],
          });
        }
        const cId = `c-${p}-${c}`;
        childIds.push(cId);
        all.push({
          id: cId,
          title: `Child ${p}-${c}`,
          status: 'todo',
          anchored: false,
          duration: 10,
          links: grandChildIds,
        });
      }
      const pNode: TaskNode = {
        id: `p-${p}`,
        title: `Parent ${p}`,
        status: 'todo',
        anchored: false,
        duration: 15,
        links: childIds,
      };
      parents.push(pNode);
      all.push(pNode);
    }
    const rootSlots = calculateTimeline(parents, now, all);
    const unfolded = new Set(parents.map((p) => p.id));
    projectUnfoldedAgenda(rootSlots, all, unfolded); // warm-up
    const elapsed = time(() => {
      const rows = projectUnfoldedAgenda(rootSlots, all, unfolded);
      expect(rows.length).toBe(200 + 200 * 3);
    });
    expect(elapsed).toBeLessThan(500);

    // Simulates 200 consecutive j/k Inspector selections sharing one cached TaskLinkIndex (174)
    const taskMap = toTaskMap(all);
    const sharedIndex = buildTaskLinkIndex(taskMap);
    const taskSlots = rootSlots.filter(
      (s): s is Extract<TimelineSlot, { kind: 'task' }> => s.kind === 'task',
    );
    const previewElapsed = time(() => {
      for (const slot of taskSlots) {
        const preview = buildSubAgendaPreview(slot, taskMap, { linkIndex: sharedIndex });
        expect(preview?.totalCount).toBe(3);
      }
    });
    expect(previewElapsed).toBeLessThan(500);
  });

  it('findGroupParentCandidates, digestMarkdownForTasks, and reorderSubtaskInParent avoid quadratic scans over 2,000 linked tasks (177)', () => {
    const taskRecord: Record<string, TaskNode> = {};
    const nowOrder: string[] = [];
    for (let i = 0; i < N; i++) {
      const id = `chain-${i}`;
      taskRecord[id] = {
        id,
        title: `Chain Task ${i}`,
        status: 'todo',
        anchored: false,
        duration: 15,
        links: i < 400 ? [`chain-${i + 1}`] : [],
      };
      nowOrder.push(id);
    }
    const state: EngineState = {
      phase: 'agenda',
      tasks: taskRecord,
      triageQueue: [],
      nowOrder,
      laterOrder: [],
    };
    const taskMap = toTaskMap(Object.values(taskRecord));
    const linkIndex = buildTaskLinkIndex(taskMap);

    // 1. 20 Group-picker keystrokes with 3 marked tasks anchored on a 400-node chain
    findGroupParentCandidates(state, ['chain-0', 'chain-5', 'chain-10'], 'Chain Task 19', {
      limit: 20,
      taskMap,
      linkIndex,
    });
    const groupElapsed = time(() => {
      for (let k = 0; k < 20; k++) {
        const cands = findGroupParentCandidates(
          state,
          ['chain-0', 'chain-5', 'chain-10'],
          `Chain Task ${1900 + k}`,
          { limit: 20, taskMap, linkIndex },
        );
        expect(cands.length).toBeGreaterThan(0);
        expect(cands.some((c) => c.task.id === 'chain-200')).toBe(false);
      }
    });
    expect(groupElapsed).toBeLessThan(500);

    // 2. Digesting 400 plain todos (200 title-matched + 200 newly materialized) against 2,000 tasks
    const mdLines = ['# Bulk Digest', ''];
    for (let i = 0; i < 200; i++) {
      mdLines.push(`- [ ] Chain Task ${1500 + i}`);
      mdLines.push(`- [ ] Fresh Todo ${i}`);
    }
    const md = `${mdLines.join('\n')}\n`;
    let seq = 0;
    digestMarkdownForTasks(md, {
      tasks: taskMap,
      allocateId: () => `warm-${++seq}`,
      materializeCheckboxWikilinks: true,
    });
    const digestElapsed = time(() => {
      const result = digestMarkdownForTasks(md, {
        tasks: taskMap,
        allocateId: () => `dig-${++seq}`,
        materializeCheckboxWikilinks: true,
      });
      expect(result.taskIds.length).toBe(400);
      expect(result.createdTasks.length).toBe(200);
    });
    expect(digestElapsed).toBeLessThan(500);

    // 3. Multi-step Sub-Agenda reorder across 100 title-linked subtasks over 2,000-task vault
    const parentLinks: string[] = [];
    const parentBodyLines = ['# Big Sub-Agenda', ''];
    for (let i = 0; i < 100; i++) {
      parentLinks.push(`Chain Task ${1000 + i}`);
      parentBodyLines.push(`- [ ] [[Chain Task ${1000 + i}]]`);
    }
    taskRecord['big-parent'] = {
      id: 'big-parent',
      title: 'Big Sub-Agenda',
      status: 'todo',
      anchored: false,
      duration: 0,
      links: parentLinks,
      body: `${parentBodyLines.join('\n')}\n`,
    };
    const machine = new CoreStateMachine({ initialState: state });
    machine.reorderSubtaskInParent('big-parent', 'chain-1000', 80); // warm-up
    const reorderElapsed = time(() => {
      machine.reorderSubtaskInParent('big-parent', 'chain-1000', -80);
    });
    expect(reorderElapsed).toBeLessThan(500);
    expect(machine.state.tasks['big-parent']?.links[0]).toBe('Chain Task 1000');
  });
});
