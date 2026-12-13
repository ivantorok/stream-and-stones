import { describe, expect, it } from 'vitest';
import {
  buildTaskLinkIndex,
  calculateRollupSummary,
  CoreStateMachine,
  getDirectLinkedTaskIds,
  parseTaskMarkdown,
  serializeTaskMarkdown,
  toTaskMap,
  type EngineState,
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

const NASTY = [
  'a: b', '"quoted"', "it's", 'back\\slash', '#hash', '[[link]]', '- [ ] x', 'émoji ✓', '日本語',
  '---', '{brace}', '[bracket]', '50%', '& and', '? q', '| pipe',
];

const NOW = new Date(2026, 10, 19, 9, 0, 0, 0);

function snapshot(state: EngineState): string {
  return JSON.stringify(state);
}

/** Structural invariants every reachable state must satisfy. */
function checkInvariants(state: EngineState, ctx: string): void {
  const seen = new Map<string, string>();
  const buckets: Array<[string, readonly string[]]> = [
    ['triage', state.triageQueue],
    ['now', state.nowOrder],
    ['later', state.laterOrder],
  ];
  for (const [name, ids] of buckets) {
    for (const id of ids) {
      expect(state.tasks[id], `${ctx}: ${name} references unknown task ${id}`).toBeDefined();
      expect(seen.get(id), `${ctx}: ${id} is in both ${seen.get(id)} and ${name}`).toBeUndefined();
      seen.set(id, name);
    }
  }

  for (const task of Object.values(state.tasks)) {
    expect(Number.isInteger(task.duration), `${ctx}: ${task.id} duration ${task.duration}`).toBe(true);
    expect(task.duration, `${ctx}: ${task.id} duration >= 0`).toBeGreaterThanOrEqual(0);
    expect(new Set(task.links).size, `${ctx}: ${task.id} has duplicate links`).toBe(task.links.length);
    expect(task.links, `${ctx}: ${task.id} links to itself`).not.toContain(task.id);

    // Persistence: every reachable task survives Markdown serialize → parse unchanged.
    const md = serializeTaskMarkdown(task);
    const parsed = parseTaskMarkdown(md);
    const pctx = `${ctx}: ${task.id} title=${JSON.stringify(task.title)}`;
    expect(parsed.id, pctx).toBe(task.id);
    expect(parsed.title, pctx).toBe(task.title);
    expect(parsed.status, pctx).toBe(task.status);
    expect(parsed.anchored, pctx).toBe(task.anchored);
    expect(parsed.due, pctx).toBe(task.due);
    expect(parsed.duration, pctx).toBe(task.duration);
    expect(parsed.links, pctx).toEqual(task.links);
    expect(serializeTaskMarkdown(parsed), pctx).toBe(md);
  }

  // Multi-task loops are allowed (185), while direct self-links (A -> A) are strictly forbidden.
  for (const task of Object.values(state.tasks)) {
    expect(task.links, `${ctx}: direct self-link in ${task.id}`).not.toContain(task.id);
  }
}

function checkGraphInvariants(machine: CoreStateMachine, ctx: string): void {
  const allTasks = Object.values(machine.state.tasks);
  const taskMap = toTaskMap(allTasks);
  const linkIndex = buildTaskLinkIndex(taskMap);
  for (const task of allTasks) {
    const directIds = getDirectLinkedTaskIds(task, taskMap, { includeDone: true, linkIndex });
    expect(directIds, `${ctx}: direct self-link resolved in ${task.id}`).not.toContain(task.id);
    const summary = calculateRollupSummary(task.id, taskMap, linkIndex);
    expect(Number.isFinite(summary.rollupMinutes) && summary.rollupMinutes >= 0, ctx).toBe(true);
    expect(summary.descendants.length, ctx).toBeLessThan(allTasks.length);
  }
}

describe('Fuzz: CoreStateMachine operations keep invariants, throw atomically, and undo/redo exactly', () => {
  it('survives random operation sequences (seeded, deterministic)', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const r = rng(seed * 104729);
      const title = (base: string): string => `${base} ${NASTY[Math.floor(r() * NASTY.length)]!}`;
      const pick = <T>(items: readonly T[]): T | undefined =>
        items.length === 0 ? undefined : items[Math.floor(r() * items.length)];

      let seq = 0;
      const machine = new CoreStateMachine({
        idGenerator: (title) => `f${seed}-${(++seq).toString(36)}-${title.length}`,
      });
      const ids = () => Object.keys(machine.state.tasks);
      const log: string[] = [];

      const ops: Array<[string, () => unknown]> = [
        ['capture', () => machine.captureThought(title(`thought ${Math.floor(r() * 1000)}`), NOW)],
        ['finishDump', () => machine.finishDump()],
        ['triageNow', () => machine.triageNext('now')],
        ['triageLater', () => machine.triageNext('later')],
        ['acceptAll', () => machine.acceptAllTriage()],
        ['reorderNow', () => machine.reorderNow(pick(ids())!, Math.floor(r() * 6) - 1)],
        ['step', () => machine.stepTaskDuration(pick(ids())!, r() < 0.5 ? 'up' : 'down')],
        ['defer', () => machine.deferNowToLater(pick(ids())!)],
        ['promote', () => machine.promoteLaterToNow(pick(ids())!)],
        ['rename', () => machine.updateTaskTitle(pick(ids())!, title(`renamed ${Math.floor(r() * 100)}`))],
        ['done', () => machine.setStatus(pick(ids())!, r() < 0.7 ? 'done' : 'todo', NOW)],
        ['clearDone', () => machine.clearDoneFromAgenda(r() < 0.5 ? null : pick(ids()))],
        ['remove', () => machine.removeFromAgenda(pick(ids())!, r() < 0.5 ? null : pick(ids()))],
        ['addSub', () => machine.addSubtaskToParent(pick(ids())!, title(`sub ${Math.floor(r() * 100)}`), {}, NOW)],
        ['addExistingSub', () => machine.addExistingSubtaskToParent(pick(ids())!, pick(ids())!)],
        ['reorderSub', () => machine.reorderSubtaskInParent(pick(ids())!, pick(ids())!, r() < 0.5 ? -1 : 1)],
        ['group', () => machine.groupTasksIntoParent([pick(ids())!, pick(ids())!], pick(ids())!)],
        ['groupNew', () => machine.groupTasksIntoNewParent([pick(ids())!, pick(ids())!], 'grp')],
        ['ungroup', () => machine.ungroupParentTask(pick(ids())!)],
        [
          'elevate',
          () => machine.elevateTasksFromSubAgenda([pick(ids())!], pick(ids())!, { target: 'root' }),
        ],
        ['readd', () => machine.readdExistingTask(pick(ids())!, { target: 'now-after' })],
        ['setAnchored', () => machine.setAnchored(pick(ids())!, r() < 0.5, '2026-11-19T15:00:00')],
        ['undo', () => machine.undo()],
        ['redo', () => machine.redo()],
      ];

      for (let step = 0; step < 100; step++) {
        const [name, run] = pick(ops)!;
        const ctx = `seed=${seed} step=${step} op=${name} log=[${log.slice(-6).join(' > ')}]`;
        const before = machine.state;
        const beforeJson = snapshot(before);
        const depthBefore = machine.undoDepth;
        const redoBefore = machine.redoDepth;
        log.push(name);

        let threw = false;
        try {
          run();
        } catch {
          threw = true;
        }

        if (threw) {
          expect(snapshot(machine.state), `${ctx}: state mutated by a throwing op`).toBe(beforeJson);
          expect(machine.undoDepth, `${ctx}: undo depth changed by a throwing op`).toBe(depthBefore);
          expect(machine.redoDepth, `${ctx}: redo depth changed by a throwing op`).toBe(redoBefore);
          continue;
        }

        checkInvariants(machine.state, ctx);

        // A single-snapshot mutation must be exactly reversible by Undo and re-appliable by Redo.
        if (name !== 'undo' && name !== 'redo' && machine.undoDepth === depthBefore + 1) {
          const afterJson = snapshot(machine.state);
          machine.undo();
          expect(snapshot(machine.state), `${ctx}: undo did not restore prior state`).toBe(beforeJson);
          machine.redo();
          expect(snapshot(machine.state), `${ctx}: redo did not restore resulting state`).toBe(afterJson);
        }
      }
      checkGraphInvariants(machine, `seed=${seed} final`);
    }
  }, 30_000);
});
