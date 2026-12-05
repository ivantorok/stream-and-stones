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

    const a = machine.captureThought('Task A', at(17, 23));
    const b = machine.captureThought('Task B', at(17, 23));
    const c = machine.captureThought('Task C', at(17, 23));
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

    const a = machine.captureThought('Task A', at(17, 23));
    const meeting = machine.captureThought('Meeting', at(17, 23));
    const b = machine.captureThought('Task B', at(17, 23));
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
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [TASK] Gyors email (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );

    // Undo materialization and reorder Task B before Meeting (Card 111), shrinking to 5m -> fits in earlier gap
    machine.undo();
    machine.reorderNow(b.id, 1);
    machine.stepTaskDuration(b.id, 'down'); // 25
    machine.stepTaskDuration(b.id, 'down'); // 20
    machine.stepTaskDuration(b.id, 'down'); // 15
    machine.stepTaskDuration(b.id, 'down'); // 10
    machine.stepTaskDuration(b.id, 'down'); // 5

    const afterShrink = machine.getTimeline(at(17, 23));
    expect(formatTimeline(afterShrink)).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 17:58 [TASK] Task B (5m)',
        '17:58 - 18:00 [GHOST] Ghost (2m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
      ].join('\n'),
    );

    // Completing Task A keeps it visible in the Agenda timeline with 0m duration (while preserving saved 30m duration)
    machine.setStatus(a.id, 'done');
    const afterDone = machine.getTimeline(at(17, 23));
    const doneSlot = afterDone.find((s) => s.kind === 'task' && s.task.id === a.id);
    expect(doneSlot?.kind).toBe('task');
    if (doneSlot?.kind === 'task') {
      expect(doneSlot.durationMinutes).toBe(0);
      expect(doneSlot.task.duration).toBe(30);
    }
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
    // t2 was missing from disk so it is pruned; external unindexed note quietly stays in state.tasks without auto-ingest
    expect(rehydrated.state.nowOrder).toEqual([t1.id]);
    expect(rehydrated.state.triageQueue).toEqual([]);
    expect(rehydrated.state.tasks[extraTask.id]).toBeDefined();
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
        '00:10 - 00:40 [TASK] [STONE] Past Midnight Task (30m)',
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
        '00:10 - 00:40 [TASK] [STONE] Past Midnight Task (30m)',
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

  it('keeps completed (done) Agenda tasks visible in nowOrder with 0m timeline duration while pruning done tasks from Later/Triage', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `prune-${++seq}`,
    });

    const a = machine.captureThought('First', at(17, 23));
    const b = machine.captureThought('Second', at(17, 23));
    const c = machine.captureThought('Third', at(17, 23));
    machine.finishDump();
    machine.acceptAllTriage();
    machine.deferNowToLater(c.id);

    // Mark 'Second' done in Agenda -> stays in nowOrder at its completion time, with status='done' and 0m timeline duration!
    machine.setStatus(b.id, 'done', at(17, 53));
    expect(machine.state.nowOrder).toEqual([a.id, b.id]);
    expect(machine.state.tasks[b.id]?.status).toBe('done');
    expect(machine.state.tasks[b.id]?.completedAt).toBe(at(17, 53).toISOString());
    expect(machine.state.tasks[b.id]?.duration).toBe(30);
    expect(formatTimeline(machine.getTimeline(at(17, 23)))).toBe(
      [
        '17:23 - 17:53 [TASK] First (30m)',
        '17:53 - 17:53 [DONE] Second (0m)',
      ].join('\n'),
    );

    // Advancing now() does not push 'Second' forward while it remains done
    expect(formatTimeline(machine.getTimeline(at(18, 10)))).toBe(
      [
        '17:53 - 17:53 [DONE] Second (0m)',
        '18:10 - 18:40 [TASK] First (30m)',
      ].join('\n'),
    );

    // Mark 'Third' done from Later -> removed from laterOrder
    machine.setStatus(c.id, 'done');
    expect(machine.state.laterOrder).toEqual([]);
    expect(machine.state.tasks[c.id]?.status).toBe('done');

    // Undo restores 'Third' back to laterOrder and 'Second' back to todo
    machine.undo();
    expect(machine.state.laterOrder).toEqual([c.id]);
    machine.undo();
    expect(machine.state.nowOrder).toEqual([a.id, b.id]);
    expect(machine.state.tasks[b.id]?.status).toBe('todo');

    // Reopening a done task in Agenda keeps it in place, clears completedAt, and restores its full 30m timeline duration
    machine.setStatus(b.id, 'done', at(17, 53));
    expect(machine.state.nowOrder).toEqual([a.id, b.id]);
    machine.setStatus(b.id, 'todo');
    expect(machine.state.nowOrder).toEqual([a.id, b.id]);
    expect(machine.state.tasks[b.id]?.completedAt).toBeUndefined();

    // Reconciling persisted meta keeps done tasks in nowOrder while stripping done tasks from laterOrder/triageQueue
    const staleMeta = {
      version: 1 as const,
      phase: 'agenda' as const,
      triageQueue: [],
      nowOrder: [a.id, b.id],
      laterOrder: [c.id],
    };
    const reconciled = CoreStateMachine.fromStorage(
      [
        machine.state.tasks[a.id]!,
        { ...machine.state.tasks[b.id]!, status: 'done' },
        { ...machine.state.tasks[c.id]!, status: 'done' },
      ],
      staleMeta,
    );
    expect(reconciled.state.nowOrder).toEqual([a.id, b.id]);
    expect(reconciled.state.laterOrder).toEqual([]);
    expect(reconciled.state.tasks[b.id]?.status).toBe('done');

    // clearDoneFromAgenda() prunes completed tasks out of nowOrder (with full Undo/Redo support) while keeping the .md TaskNode intact
    machine.setStatus(b.id, 'done');
    expect(machine.state.nowOrder).toEqual([a.id, b.id]);
    machine.clearDoneFromAgenda();
    expect(machine.state.nowOrder).toEqual([a.id]);
    expect(machine.state.tasks[b.id]?.status).toBe('done');
    machine.undo();
    expect(machine.state.nowOrder).toEqual([a.id, b.id]);
    machine.redo();
    expect(machine.state.nowOrder).toEqual([a.id]);
  });

  it('bounds Undo history via maxHistorySize and shares unchanged TaskNode references', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `cap-${++seq}`,
      maxHistorySize: 3,
    });

    const a = machine.captureThought('Alpha', at(17, 23));
    const b = machine.captureThought('Beta', at(17, 23));
    const refA = machine.state.tasks[a.id];

    // Mutating Beta should share Alpha's immutable TaskNode reference (copy-on-write)
    machine.stepTaskDuration(b.id, 'up'); // 45
    expect(machine.state.tasks[a.id]).toBe(refA);

    machine.stepTaskDuration(b.id, 'up'); // 50
    machine.stepTaskDuration(b.id, 'up'); // 60
    expect(machine.undoDepth).toBe(3);

    // Can undo 3 times (60 -> 50 -> 45 -> 30), then stack is exhausted
    machine.undo();
    expect(machine.state.tasks[b.id]?.duration).toBe(50);
    machine.undo();
    expect(machine.state.tasks[b.id]?.duration).toBe(45);
    machine.undo();
    expect(machine.state.tasks[b.id]?.duration).toBe(30);
    expect(machine.canUndo).toBe(false);
  });

  it('rebases Undo/Redo history across syncExternalState without losing external edits', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `sync-${++seq}`,
    });

    const a = machine.captureThought('Alpha', at(17, 23));
    const b = machine.captureThought('Beta', at(17, 23));
    machine.finishDump();
    machine.acceptAllTriage();

    // Local edit: step Alpha 30m -> 45m
    machine.stepTaskDuration(a.id, 'up');
    expect(machine.state.tasks[a.id]?.duration).toBe(45);
    expect(machine.canUndo).toBe(true);

    // External sync: adds Gamma to triage, adds tags/body to Alpha, and deletes Beta
    const gamma = {
      id: 'ext-gamma',
      title: 'Gamma from Mobile',
      status: 'todo' as const,
      anchored: false,
      duration: 20,
      links: [],
      body: '# Gamma from Mobile\n',
    };
    const extAlpha = {
      ...machine.state.tasks[a.id]!,
      body: '# Alpha\n\nSynced note from mobile\n',
      extraFrontmatter: ['tags: [mobile-sync]'],
    };
    machine.syncExternalState({
      phase: 'agenda',
      tasks: {
        [a.id]: extAlpha,
        [gamma.id]: gamma,
      },
      triageQueue: [gamma.id],
      nowOrder: [a.id],
      laterOrder: [],
    });

    // Undo history survives external reload!
    expect(machine.canUndo).toBe(true);
    machine.undo();

    // Local duration edit is undone (45m -> 30m), while ALL external edits are preserved!
    expect(machine.state.tasks[a.id]?.duration).toBe(30);
    expect(machine.state.tasks[a.id]?.body).toContain('Synced note from mobile');
    expect(machine.state.tasks[a.id]?.extraFrontmatter).toEqual(['tags: [mobile-sync]']);
    expect(machine.state.tasks[gamma.id]?.title).toBe('Gamma from Mobile');
    expect(machine.state.triageQueue).toEqual([gamma.id]);
    expect(machine.state.tasks[b.id]).toBeUndefined();

    // Redo re-applies local duration 30m -> 45m while still preserving external edits
    machine.redo();
    expect(machine.state.tasks[a.id]?.duration).toBe(45);
    expect(machine.state.tasks[a.id]?.extraFrontmatter).toEqual(['tags: [mobile-sync]']);
    expect(machine.state.tasks[gamma.id]).toBeDefined();
  });

  it('keeps matching default H1 heading in sync on updateTaskTitle while preserving note body and custom headings', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `rename-${++seq}`,
    });

    const a = machine.captureThought('Old Title', at(17, 23));
    machine.updateTaskBody(a.id, '# Old Title\n\nDetails and [[sub-1]]\n');
    machine.updateTaskTitle(a.id, 'New Title');

    expect(machine.state.tasks[a.id]?.title).toBe('New Title');
    expect(machine.state.tasks[a.id]?.body).toBe('# New Title\n\nDetails and [[sub-1]]\n');
    expect(machine.state.tasks[a.id]?.links).toEqual(['sub-1']);

    // Custom H1 that does not match the old title is left untouched
    const b = machine.captureThought('Task B', at(17, 23));
    machine.updateTaskBody(b.id, '# Custom Heading\n\nKeep me\n');
    machine.updateTaskTitle(b.id, 'Renamed B');
    expect(machine.state.tasks[b.id]?.body).toBe('# Custom Heading\n\nKeep me\n');
  });

  it('auto-transitions from Triage to Agenda when the last triage card is marked done (and restores on Undo)', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `triage-done-${++seq}`,
    });

    const a = machine.captureThought('Already finished', at(17, 23));
    machine.finishDump();
    expect(machine.state.phase).toBe('triage');
    expect(machine.state.triageQueue).toEqual([a.id]);

    machine.setStatus(a.id, 'done');
    expect(machine.state.phase).toBe('agenda');
    expect(machine.state.triageQueue).toEqual([]);
    expect(machine.state.tasks[a.id]?.status).toBe('done');

    machine.undo();
    expect(machine.state.phase).toBe('triage');
    expect(machine.state.triageQueue).toEqual([a.id]);
    expect(machine.state.tasks[a.id]?.status).toBe('todo');
  });

  it('does not push duplicate Undo snapshots on no-op setAnchored or finishDump calls', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `noop-${++seq}`,
    });

    const a = machine.captureThought('Alpha', at(17, 23));
    machine.finishDump();
    const depthAfterFinish = machine.undoDepth;
    // Calling finishDump again while already in triage is a no-op
    machine.finishDump();
    expect(machine.undoDepth).toBe(depthAfterFinish);

    machine.acceptAllTriage();
    const depthBeforeUnanchor = machine.undoDepth;
    // Unanchoring an already-liquid task is a no-op
    machine.setAnchored(a.id, false);
    expect(machine.undoDepth).toBe(depthBeforeUnanchor);

    // Anchoring once commits; re-anchoring at the exact same due timestamp is a no-op
    machine.setAnchored(a.id, true, '2026-11-19T18:00:00');
    const depthAfterAnchor = machine.undoDepth;
    expect(depthAfterAnchor).toBe(depthBeforeUnanchor + 1);
    machine.setAnchored(a.id, true, '2026-11-19T18:00:00');
    expect(machine.undoDepth).toBe(depthAfterAnchor);
  });

  it('preserves externally reopened done->todo tasks in active buckets across Undo and clamps 0m Ghost materialization', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: () => `reopen-${++seq}`,
    });

    const a = machine.captureThought('Alpha', at(17, 23));
    const b = machine.captureThought('Beta', at(17, 23));
    machine.finishDump();
    machine.triageNext('now'); // Alpha -> Now
    machine.triageNext('later'); // Beta -> Later
    machine.setStatus(b.id, 'done'); // Beta marked done from Later -> removed from laterOrder
    machine.stepTaskDuration(a.id, 'up'); // 30 -> 45

    // External sync reopens Beta (done -> todo) into triageQueue
    const reopenedBeta = { ...machine.state.tasks[b.id]!, status: 'todo' as const };
    machine.syncExternalState({
      phase: 'agenda',
      tasks: {
        [a.id]: machine.state.tasks[a.id]!,
        [b.id]: reopenedBeta,
      },
      triageQueue: [b.id],
      nowOrder: [a.id],
      laterOrder: [],
    });

    // Undo Alpha's duration step -> Beta must remain active in triageQueue (never orphaned!)
    machine.undo();
    expect(machine.state.tasks[a.id]?.duration).toBe(30);
    expect(machine.state.tasks[b.id]?.status).toBe('todo');
    expect(machine.state.triageQueue).toContain(b.id);

    // Degenerate 0m Ghost slot clamps duration to at least 1m on materialization
    const clamped = machine.materializeGhost(
      {
        kind: 'ghost',
        start: at(17, 53),
        end: at(17, 53),
        durationMinutes: 0,
        beforeStoneTaskId: a.id,
      },
      'Quick micro-task',
      at(17, 53),
    );
    expect(clamped.duration).toBe(1);
  });

  it('deduplicates colliding task IDs cleanly across capture, insert, and materializeGhost', () => {
    const machine = new CoreStateMachine({
      idGenerator: () => '2026-11-22-0600-same-id',
    });

    const first = machine.captureThought('First', at(17, 23));
    const second = machine.captureThought('Second', at(17, 23));
    const third = machine.insertThought('Third', { target: 'triage-next' }, at(17, 23));
    expect([first.id, second.id, third.id]).toEqual([
      '2026-11-22-0600-same-id',
      '2026-11-22-0600-same-id-2',
      '2026-11-22-0600-same-id-3',
    ]);
    expect(Object.keys(machine.state.tasks)).toHaveLength(3);
    expect(machine.state.triageQueue).toEqual([first.id, third.id, second.id]);

    const ghostTask = machine.materializeGhost(
      {
        kind: 'ghost',
        start: at(17, 53),
        end: at(18, 0),
        durationMinutes: 7,
        beforeStoneTaskId: first.id,
      },
      'Ghost Fill',
      at(17, 53),
    );
    expect(ghostTask.id).toBe('2026-11-22-0600-same-id-4');
    expect(Object.keys(machine.state.tasks)).toHaveLength(4);
  });

  it('clears completedAt when reopening completed tasks via readdExistingTask and addExistingSubtaskToParent', () => {
    let seq = 0;
    const machine = new CoreStateMachine({ idGenerator: () => `readd-done-${++seq}` });
    const a = machine.captureThought('Alpha', at(9, 0));
    const b = machine.captureThought('Beta', at(9, 1));
    const parent = machine.captureThought('Parent', at(9, 2));
    machine.finishDump();
    machine.acceptAllTriage();

    const completedTime = at(10, 15);
    machine.setStatus(a.id, 'done', completedTime);
    machine.setStatus(b.id, 'done', completedTime);
    expect(machine.state.tasks[a.id]?.completedAt).toBe(completedTime.toISOString());
    expect(machine.state.tasks[b.id]?.completedAt).toBe(completedTime.toISOString());

    // 1. Re-adding with reopen: false preserves done status & completedAt
    machine.readdExistingTask(a.id, { target: 'now-after' }, { reopen: false });
    expect(machine.state.tasks[a.id]?.status).toBe('done');
    expect(machine.state.tasks[a.id]?.completedAt).toBe(completedTime.toISOString());

    // 2. Re-adding with default reopen: true clears completedAt cleanly
    machine.readdExistingTask(a.id, { target: 'now-after' });
    expect(machine.state.tasks[a.id]?.status).toBe('todo');
    expect(machine.state.tasks[a.id]?.completedAt).toBeUndefined();

    // 3. Linking a completed task into a sub-agenda with default reopen: true clears completedAt cleanly
    machine.addExistingSubtaskToParent(parent.id, b.id);
    expect(machine.state.tasks[b.id]?.status).toBe('todo');
    expect(machine.state.tasks[b.id]?.completedAt).toBeUndefined();
  });

  it('merges external status and completedAt changes cleanly across Undo/Redo rebase', () => {
    let seq = 0;
    const machine = new CoreStateMachine({ idGenerator: () => `rebase-done-${++seq}` });
    const a = machine.captureThought('Alpha', at(9, 0));
    machine.finishDump();
    machine.acceptAllTriage();

    // Local edit: step duration 30m -> 45m
    machine.stepTaskDuration(a.id, 'up');
    expect(machine.state.tasks[a.id]?.duration).toBe(45);

    // External device marks Alpha done with a completedAt timestamp
    const completedIso = at(9, 45).toISOString();
    machine.syncExternalState({
      ...machine.state,
      tasks: {
        [a.id]: {
          ...machine.state.tasks[a.id]!,
          status: 'done',
          completedAt: completedIso,
        },
      },
    });

    // Undoing local duration edit must keep BOTH external status: 'done' AND completedAt!
    machine.undo();
    expect(machine.state.tasks[a.id]?.duration).toBe(30);
    expect(machine.state.tasks[a.id]?.status).toBe('done');
    expect(machine.state.tasks[a.id]?.completedAt).toBe(completedIso);

    // External device reopens Alpha (clearing completedAt)
    const reopenedTask = { ...machine.state.tasks[a.id]!, status: 'todo' as const };
    delete reopenedTask.completedAt;
    machine.syncExternalState({
      ...machine.state,
      tasks: { [a.id]: reopenedTask },
    });

    // Redoing local duration edit must keep Alpha reopened with completedAt cleared!
    machine.redo();
    expect(machine.state.tasks[a.id]?.duration).toBe(45);
    expect(machine.state.tasks[a.id]?.status).toBe('todo');
    expect(machine.state.tasks[a.id]?.completedAt).toBeUndefined();
  });

  it('guards readdExistingTask with { reopen: false } against placing done tasks into Later or Triage (141)', () => {
    const machine = new CoreStateMachine();
    const doneTask = machine.captureThought('Finished Item', at(9, 0));
    machine.finishDump();
    machine.acceptAllTriage();
    machine.setStatus(doneTask.id, 'done', at(9, 15));
    machine.clearDoneFromAgenda();

    expect(() =>
      machine.readdExistingTask(doneTask.id, { target: 'later-after' }, { reopen: false }),
    ).toThrow(/without reopening/i);
    expect(() =>
      machine.readdExistingTask(doneTask.id, { target: 'triage-next' }, { reopen: false }),
    ).toThrow(/without reopening/i);

    // Re-adding to Agenda (`now-after`) with `{ reopen: false }` remains allowed (done tasks stay visible in Agenda)
    machine.readdExistingTask(doneTask.id, { target: 'now-after' }, { reopen: false });
    expect(machine.state.nowOrder).toContain(doneTask.id);
    expect(machine.state.tasks[doneTask.id]?.status).toBe('done');
  });
});
