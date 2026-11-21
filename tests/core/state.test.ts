import { describe, expect, it } from 'vitest';
import { CoreStateMachine, formatTimeline } from '../../src/core/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

describe('CoreStateMachine — 3-phase workflow, Undo/Redo & Ghost materialization', () => {
  it('runs Brain Dump -> Triage (Now/Later/Undo/Accept All) -> Agenda reorder', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: (title) => `t-${++seq}-${title.toLowerCase().replace(/\s+/g, '-')}`,
    });

    const a = machine.captureThought('Feladat A', at(17, 23));
    const b = machine.captureThought('Feladat B', at(17, 23));
    const c = machine.captureThought('Feladat C', at(17, 23));
    expect(machine.state.phase).toBe('dump');
    expect(machine.state.triageQueue).toEqual([a.id, b.id, c.id]);

    machine.finishDump();
    expect(machine.state.phase).toBe('triage');

    // Swipe right (Now) for A, swipe left (Later) for B
    machine.triageNext('now');
    machine.triageNext('later');
    expect(machine.state.nowOrder).toEqual([a.id]);
    expect(machine.state.laterOrder).toEqual([b.id]);

    // Undo the Later swipe on B, then Accept All remaining into Now
    machine.undo();
    expect(machine.state.laterOrder).toEqual([]);
    expect(machine.state.triageQueue).toEqual([b.id, c.id]);

    machine.acceptAllTriage();
    expect(machine.state.phase).toBe('agenda');
    expect(machine.state.nowOrder).toEqual([a.id, b.id, c.id]);

    // Reorder C to the front, then undo & redo
    machine.reorderNow(c.id, 0);
    expect(machine.state.nowOrder).toEqual([c.id, a.id, b.id]);

    machine.undo();
    expect(machine.state.nowOrder).toEqual([a.id, b.id, c.id]);

    machine.redo();
    expect(machine.state.nowOrder).toEqual([c.id, a.id, b.id]);
  });

  it('materializes a Ghost slot into a concrete task and vanishes Ghosts when gaps disappear', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `task-${++seq}`,
    });

    const a = machine.captureThought('Feladat A', at(17, 23));
    const meeting = machine.captureThought('Megbeszélés', at(17, 23));
    const b = machine.captureThought('Feladat B', at(17, 23));
    machine.finishDump();
    machine.acceptAllTriage();
    machine.setAnchored(meeting.id, true, '2026-11-19T18:00:00');

    const before = machine.getTimeline(at(17, 23));
    const ghost = before.find((s) => s.kind === 'ghost');
    expect(ghost).toBeDefined();
    expect(ghost?.kind).toBe('ghost');

    // Materialize the 7m Ghost slot into a real quick task
    if (ghost?.kind === 'ghost') {
      machine.materializeGhost(ghost, 'Gyors email', at(17, 23));
    }

    const afterMaterialize = machine.getTimeline(at(17, 23));
    expect(formatTimeline(afterMaterialize)).toBe(
      [
        '17:23 - 17:53 [TASK] Feladat A (30m)',
        '17:53 - 18:00 [TASK] Gyors email (7m)',
        '18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)',
        '18:30 - 19:00 [TASK] Feladat B (30m)',
      ].join('\n'),
    );

    // Undo materialization and instead shrink Feladat B to 5m -> Ghost naturally vanishes
    machine.undo();
    machine.stepTaskDuration(b.id, 'down'); // 25
    machine.stepTaskDuration(b.id, 'down'); // 20
    machine.stepTaskDuration(b.id, 'down'); // 15
    machine.stepTaskDuration(b.id, 'down'); // 10
    machine.stepTaskDuration(b.id, 'down'); // 5

    const afterShrink = machine.getTimeline(at(17, 23));
    expect(formatTimeline(afterShrink)).toBe(
      [
        '17:23 - 17:53 [TASK] Feladat A (30m)',
        '17:53 - 17:58 [TASK] Feladat B (5m)',
        '17:58 - 18:00 [GHOST] Ghost (2m)',
        '18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)',
      ].join('\n'),
    );

    // Completing Feladat A removes it from the timeline
    machine.setStatus(a.id, 'done');
    const afterDone = machine.getTimeline(at(17, 23));
    expect(afterDone.some((s) => s.kind === 'task' && s.task.id === a.id)).toBe(false);
  });

  it('supports Later <-> Now transitions, title/body editing with wikilinks, and storage reconciliation', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `task-${++seq}`,
    });

    const t1 = machine.captureThought('Alpha [[sub-1]]', at(17, 23));
    const t2 = machine.captureThought('Beta', at(17, 23));
    expect(t1.links).toEqual(['sub-1']);

    machine.finishDump();
    machine.acceptAllTriage();

    machine.deferNowToLater(t2.id);
    expect(machine.state.nowOrder).toEqual([t1.id]);
    expect(machine.state.laterOrder).toEqual([t2.id]);

    machine.promoteLaterToNow(t2.id);
    expect(machine.state.nowOrder).toEqual([t1.id, t2.id]);
    expect(machine.state.laterOrder).toEqual([]);

    machine.updateTaskTitle(t1.id, 'Alpha Updated');
    machine.updateTaskBody(t1.id, '# Alpha Updated\n\nSee [[sub-1]] and [[sub-2|Alias]]\n');
    expect(machine.state.tasks[t1.id]?.title).toBe('Alpha Updated');
    expect(machine.state.tasks[t1.id]?.links).toEqual(['sub-1', 'sub-2']);

    expect(() => machine.setAnchored(t1.id, true, 'not-a-date')).toThrow(/invalid "due"/i);

    const meta = machine.getWorkspaceMeta();
    const extraTask = {
      id: '2026-11-19-1725-zzzz-external',
      title: 'External Markdown Note',
      status: 'todo' as const,
      anchored: false,
      duration: 15,
      links: [],
      body: '# External Markdown Note\n',
    };
    const rehydrated = CoreStateMachine.fromStorage(
      [machine.state.tasks[t1.id]!, extraTask],
      meta,
    );
    // t2 was missing from disk so it is pruned; external unindexed note enters triageQueue
    expect(rehydrated.state.nowOrder).toEqual([t1.id]);
    expect(rehydrated.state.triageQueue).toEqual([extraTask.id]);
    expect(rehydrated.state.phase).toBe('agenda');
  });

  it('anchors a task as a Stone at its current timeline position (not now()), including past-midnight rollovers', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `midnight-${++seq}`,
    });

    const lateNow = new Date(2026, 10, 21, 23, 40, 0, 0);
    const first = machine.captureThought('Late Evening Task', lateNow);
    const second = machine.captureThought('Past Midnight Task', lateNow);
    machine.finishDump();
    machine.acceptAllTriage();

    // First task: 23:40 - 00:10; Second task: 00:10 - 00:40 (on 2026-11-22)
    machine.anchorAtCurrentPosition(second.id, lateNow);

    const anchored = machine.state.tasks[second.id]!;
    expect(anchored.anchored).toBe(true);
    // Must bind to 2026-11-22T00:10:00 (task's current position), NOT 2026-11-21T23:40:00 (now) or 2026-11-21T00:10:00 (past)!
    expect(anchored.due).toBe('2026-11-22T00:10:00');

    expect(formatTimeline(machine.getTimeline(lateNow))).toBe(
      [
        '23:40 - 00:10 [TASK] Late Evening Task (30m)',
        '00:10 - 00:40 [TASK] [KŐ] Past Midnight Task (30m)',
      ].join('\n'),
    );

    // If first task shrinks to 15m, anchored second task stays at 00:10 and a 15m Ghost gap appears before it
    machine.stepTaskDuration(first.id, 'down'); // 25
    machine.stepTaskDuration(first.id, 'down'); // 20
    machine.stepTaskDuration(first.id, 'down'); // 15
    expect(formatTimeline(machine.getTimeline(lateNow))).toBe(
      [
        '23:40 - 23:55 [TASK] Late Evening Task (15m)',
        '23:55 - 00:10 [GHOST] Ghost (15m)',
        '00:10 - 00:40 [TASK] [KŐ] Past Midnight Task (30m)',
      ].join('\n'),
    );
  });

  it('inserts quick-added thoughts contextually: next in Triage, directly below cursor in Agenda, and in Later (with Undo/Redo)', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `ctx-${++seq}`,
    });

    const a = machine.captureThought('First', at(17, 23));
    const b = machine.captureThought('Second', at(17, 23));
    const c = machine.captureThought('Third', at(17, 23));
    machine.finishDump();

    // Triage: insertThought('triage-next') places the new item right after the active card (index 1)
    const urgentTriage = machine.insertThought('Next in Triage', { target: 'triage-next' }, at(17, 23));
    expect(machine.state.triageQueue).toEqual([a.id, urgentTriage.id, b.id, c.id]);

    // Accept all into Agenda: [First, Next in Triage, Second, Third]
    machine.acceptAllTriage();
    expect(machine.state.nowOrder).toEqual([a.id, urgentTriage.id, b.id, c.id]);

    // Agenda: insert directly below First (index 0 -> inserted at index 1)
    const belowFirst = machine.insertThought(
      'Right Below First',
      { target: 'now-after', afterTaskId: a.id },
      at(17, 23),
    );
    expect(machine.state.nowOrder).toEqual([a.id, belowFirst.id, urgentTriage.id, b.id, c.id]);

    // Agenda: insert immediately before Second (used when cursor is on an anchored Stone / Ghost before Second)
    const beforeSecond = machine.insertThought(
      'Right Before Second',
      { target: 'now-after', beforeTaskId: b.id },
      at(17, 23),
    );
    expect(machine.state.nowOrder).toEqual([
      a.id,
      belowFirst.id,
      urgentTriage.id,
      beforeSecond.id,
      b.id,
      c.id,
    ]);

    // Undo removes beforeSecond cleanly, Redo restores at the exact same slot
    machine.undo();
    expect(machine.state.nowOrder).toEqual([a.id, belowFirst.id, urgentTriage.id, b.id, c.id]);
    machine.redo();
    expect(machine.state.nowOrder).toEqual([
      a.id,
      belowFirst.id,
      urgentTriage.id,
      beforeSecond.id,
      b.id,
      c.id,
    ]);

    // Later: defer Third and insert directly below it in Later
    machine.deferNowToLater(c.id);
    const laterBelow = machine.insertThought(
      'Later Follow-up',
      { target: 'later-after', afterTaskId: c.id },
      at(17, 23),
    );
    expect(machine.state.laterOrder).toEqual([c.id, laterBelow.id]);
  });
});
