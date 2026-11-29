import { describe, expect, it } from 'vitest';
import { calculateTimeline, formatTimeline, type TaskNode } from '../../src/core/index.js';

function makeTask(overrides: Partial<TaskNode> & { id: string; title: string }): TaskNode {
  return {
    status: 'todo',
    anchored: false,
    duration: 30,
    links: [],
    ...overrides,
  };
}

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

function isoLocal(hour: number, minute: number): string {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `2026-11-19T${hh}:${mm}:00`;
}

describe('calculateTimeline — Checkpoint v1 verification log & rules', () => {
  it('Verification Test 1: baseline with 3 liquid 30m tasks', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'a', title: 'Task A', duration: 30 }),
      makeTask({ id: 'b', title: 'Task B', duration: 30 }),
      makeTask({ id: 'c', title: 'Task C', duration: 30 }),
    ];

    const slots = calculateTimeline(tasks, at(17, 23));

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:23 [TASK] Task B (30m)',
        '18:23 - 18:53 [TASK] Task C (30m)',
      ].join('\n'),
    );
  });

  it('Verification Test 2: stone in the stream + full jump + Ghost gap', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'a', title: 'Task A', duration: 30 }),
      makeTask({
        id: 'meeting',
        title: 'Meeting',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 30,
      }),
      makeTask({ id: 'b', title: 'Task B', duration: 30 }),
    ];

    const slots = calculateTimeline(tasks, at(17, 23));

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [GHOST] Ghost (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );

    const ghost = slots[1];
    expect(ghost?.kind).toBe('ghost');
    if (ghost?.kind === 'ghost') {
      expect(ghost.durationMinutes).toBe(7);
      expect(ghost.beforeLiquidTaskId).toBe('b');
      expect(ghost.beforeStoneTaskId).toBe('meeting');
    }
  });

  it('Verification Test 3: present-time primacy pushes overdue stone to now()', () => {
    const tasks: TaskNode[] = [
      makeTask({
        id: 'past-stone',
        title: 'Past Stone',
        anchored: true,
        due: isoLocal(17, 0),
        duration: 20,
      }),
      makeTask({ id: 'liquid', title: 'Liquid Task', duration: 15 }),
    ];

    const slots = calculateTimeline(tasks, at(17, 23));

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 17:43 [TASK] [STONE] Past Stone (20m)',
        '17:43 - 17:58 [TASK] Liquid Task (15m)',
      ].join('\n'),
    );
  });

  it('enforces strict liquid ordering (no Tetris jumping into smaller gaps)', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'big', title: 'Large Task', duration: 45 }),
      makeTask({ id: 'small', title: 'Small Task', duration: 15 }),
      makeTask({
        id: 'stone',
        title: 'Stone',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 30,
      }),
    ];

    // Gap before stone is 37m (17:23 -> 18:00).
    // "Large Task" (45m) does not fit; "Small Task" (15m) MUST NOT overtake it.
    const slots = calculateTimeline(tasks, at(17, 23));

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 18:00 [GHOST] Ghost (37m)',
        '18:00 - 18:30 [TASK] [STONE] Stone (30m)',
        '18:30 - 19:15 [TASK] Large Task (45m)',
        '19:15 - 19:30 [TASK] Small Task (15m)',
      ].join('\n'),
    );
  });

  it('resolves stone-stone collisions sequentially without allowing liquid tasks to push stones', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'liquid', title: 'Liquid', duration: 60 }),
      makeTask({
        id: 'stone-2',
        title: 'Second Stone',
        anchored: true,
        due: isoLocal(18, 15),
        duration: 30,
      }),
      makeTask({
        id: 'stone-1',
        title: 'First Stone',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 45,
      }),
      makeTask({
        id: 'stone-3',
        title: 'Third Stone',
        anchored: true,
        due: isoLocal(19, 0),
        duration: 20,
      }),
    ];

    // Stone 1: 18:00 - 18:45
    // Stone 2 (due 18:15) collides with Stone 1 -> pushed to 18:45 - 19:15
    // Stone 3 (due 19:00) collides with Stone 2 -> pushed to 19:15 - 19:35
    // Liquid (60m) cannot fit in 37m before Stone 1, jumps past all 3 contiguous stones!
    const slots = calculateTimeline(tasks, at(17, 23));

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 18:00 [GHOST] Ghost (37m)',
        '18:00 - 18:45 [TASK] [STONE] First Stone (45m)',
        '18:45 - 19:15 [TASK] [STONE] Second Stone (30m)',
        '19:15 - 19:35 [TASK] [STONE] Third Stone (20m)',
        '19:35 - 20:35 [TASK] Liquid (60m)',
      ].join('\n'),
    );
  });

  it('handles multiple overdue stones colliding from now()', () => {
    const tasks: TaskNode[] = [
      makeTask({
        id: 's1',
        title: 'Past Stone 1',
        anchored: true,
        due: isoLocal(16, 0),
        duration: 20,
      }),
      makeTask({
        id: 's2',
        title: 'Past Stone 2',
        anchored: true,
        due: isoLocal(16, 10),
        duration: 15,
      }),
    ];

    const slots = calculateTimeline(tasks, at(17, 0));

    expect(formatTimeline(slots)).toBe(
      [
        '17:00 - 17:20 [TASK] [STONE] Past Stone 1 (20m)',
        '17:20 - 17:35 [TASK] [STONE] Past Stone 2 (15m)',
      ].join('\n'),
    );
  });

  it('creates no Ghost when a liquid task fits the gap before a stone exactly', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'a', title: 'Exact Task', duration: 30 }),
      makeTask({
        id: 's1',
        title: 'Stone',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 30,
      }),
    ];

    const slots = calculateTimeline(tasks, at(17, 30));

    expect(formatTimeline(slots)).toBe(
      [
        '17:30 - 18:00 [TASK] Exact Task (30m)',
        '18:00 - 18:30 [TASK] [STONE] Stone (30m)',
      ].join('\n'),
    );
  });

  it('jumps across multiple separated stones with Ghost gaps when a large task fits neither gap', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'big', title: 'Long Focus', duration: 45 }),
      makeTask({
        id: 's1',
        title: 'Stone 1',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 30,
      }),
      makeTask({
        id: 's2',
        title: 'Stone 2',
        anchored: true,
        due: isoLocal(18, 45),
        duration: 15,
      }),
    ];

    const slots = calculateTimeline(tasks, at(17, 30));

    expect(formatTimeline(slots)).toBe(
      [
        '17:30 - 18:00 [GHOST] Ghost (30m)',
        '18:00 - 18:30 [TASK] [STONE] Stone 1 (30m)',
        '18:30 - 18:45 [GHOST] Ghost (15m)',
        '18:45 - 19:00 [TASK] [STONE] Stone 2 (15m)',
        '19:00 - 19:45 [TASK] Long Focus (45m)',
      ].join('\n'),
    );
  });

  it('emits a Ghost gap before a trailing future stone when there are no liquid tasks', () => {
    const tasks: TaskNode[] = [
      makeTask({
        id: 's1',
        title: 'Evening Call',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 30,
      }),
    ];

    const slots = calculateTimeline(tasks, at(17, 23));

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 18:00 [GHOST] Ghost (37m)',
        '18:00 - 18:30 [TASK] [STONE] Evening Call (30m)',
      ].join('\n'),
    );
  });

  it('keeps status: done tasks visible in the Agenda timeline with 0m effective duration while excluding done subtasks from parent rollup', () => {
    const subtaskTodo = makeTask({ id: 'sub-todo', title: 'Subtask Todo', duration: 20 });
    const subtaskDone = makeTask({
      id: 'sub-done',
      title: 'Subtask Done',
      status: 'done',
      duration: 50,
    });
    const parent = makeTask({
      id: 'parent',
      title: 'Project Task',
      duration: 20,
      links: ['sub-todo', 'sub-done'],
    });
    const stone = makeTask({
      id: 'stone',
      title: 'Meeting',
      anchored: true,
      due: isoLocal(18, 0),
      duration: 30,
    });

    // Parent rollup = 20 + 20 = 40m (sub-done excluded from rollup). Gap before stone is 37m -> jumps!
    // And sub-done itself in the Agenda list stays visible at 19:10 - 19:10 with 0m timeline duration!
    const slots = calculateTimeline(
      [parent, stone, subtaskDone],
      at(17, 23),
      [parent, stone, subtaskTodo, subtaskDone],
    );

    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 18:00 [GHOST] Ghost (37m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:10 [TASK] Project Task (40m)',
        '19:10 - 19:10 [DONE] Subtask Done (0m)',
      ].join('\n'),
    );
    expect(subtaskDone.duration).toBe(50);

    // A completed future Stone (anchored + status: done) must NOT act as a blocking barrier or generate a Ghost gap
    const completedFutureStone = makeTask({
      id: 'stone-done',
      title: 'Finished Future Stone',
      status: 'done',
      anchored: true,
      due: isoLocal(17, 40),
      duration: 30,
    });
    const activeLiquid = makeTask({ id: 'active-liq', title: 'Active Focus', duration: 30 });
    const slotsWithDoneStone = calculateTimeline([completedFutureStone, activeLiquid], at(17, 23));
    expect(formatTimeline(slotsWithDoneStone)).toBe(
      [
        '17:23 - 17:23 [DONE] [STONE] Finished Future Stone (0m)',
        '17:23 - 17:53 [TASK] Active Focus (30m)',
      ].join('\n'),
    );
    expect(slotsWithDoneStone.some((s) => s.kind === 'ghost')).toBe(false);
  });

  it('throws on anchored tasks missing a valid due timestamp', () => {
    const badStone = makeTask({ id: 'bad', title: 'Invalid Stone', anchored: true });
    expect(() => calculateTimeline([badStone], at(17, 0))).toThrow(/missing a required "due"/i);

    const invalidDateStone = makeTask({
      id: 'bad-date',
      title: 'Invalid Date',
      anchored: true,
      due: 'not-a-date',
    });
    expect(() => calculateTimeline([invalidDateStone], at(17, 0))).toThrow(/invalid "due"/i);
  });

  it('does not emit bogus 0m Ghost slots for sub-minute gaps before a Stone', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'a', title: 'Task A', duration: 30 }),
      makeTask({
        id: 'stone',
        title: 'Meeting',
        anchored: true,
        due: isoLocal(18, 0),
        duration: 30,
      }),
    ];

    // 17:59:45 is 15 seconds before the 18:00 Stone (rounds to 0m) -> no 0m Ghost!
    const slots = calculateTimeline(tasks, new Date(2026, 10, 19, 17, 59, 45, 0));
    expect(slots.some((s) => s.kind === 'ghost')).toBe(false);
    expect(slots.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual(['stone', 'a']);
  });

  it('formats slots with duration > 60m into human-friendly hours and minutes in formatTimeline (Card 109)', () => {
    const tasks: TaskNode[] = [
      makeTask({ id: 'long', title: 'Deep Work Session', duration: 90 }),
      makeTask({
        id: 'stone',
        title: 'Executive Review',
        anchored: true,
        due: isoLocal(20, 0),
        duration: 240,
      }),
    ];

    const slots = calculateTimeline(tasks, at(17, 0));
    // 17:00 - 18:30 Deep Work (90m -> 1h 30m)
    // 18:30 - 20:00 Ghost gap (90m -> 1h 30m)
    // 20:00 - 00:00 Executive Review (240m -> 4h)
    expect(formatTimeline(slots)).toBe(
      [
        '17:00 - 18:30 [TASK] Deep Work Session (1h 30m)',
        '18:30 - 20:00 [GHOST] Ghost (1h 30m)',
        '20:00 - 00:00 [TASK] [STONE] Executive Review (4h)',
      ].join('\n'),
    );
  });
});
