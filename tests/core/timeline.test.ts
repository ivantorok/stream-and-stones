import { describe, expect, it } from 'vitest';
import * as coreBarrel from '../../src/core/index.js';
import { calculateTimeline, formatTimeline, type TaskNode } from '../../src/core/index.js';
import * as timelineDirect from '../../src/core/timeline.js';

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

  it('keeps sub-minute completedAt pinned tasks ordered at minute granularity across minute rollovers (162)', () => {
    const tasks: TaskNode[] = [
      makeTask({
        id: 'done-top',
        title: 'Done task',
        status: 'done',
        duration: 30,
        completedAt: '2026-11-19T14:33:59.200',
      }),
      makeTask({ id: 'stone-meeting', title: 'Stone meeting', duration: 30 }),
      makeTask({ id: 'liquid-task', title: 'Liquid task', duration: 30 }),
    ];

    // At 14:33:00 (minute-floored), sub-minute :59 completion in 14:33 stays at index 0 above Stone meeting
    const slotsAt33 = calculateTimeline(tasks, at(14, 33));
    expect(slotsAt33.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
      'done-top',
      'stone-meeting',
      'liquid-task',
    ]);
    expect(slotsAt33[0]?.start.getTime()).toBe(at(14, 33).getTime());

    // Rolling over to 14:34:00 preserves the exact same ordering (no ping-pong)
    const slotsAt34 = calculateTimeline(tasks, at(14, 34));
    expect(slotsAt34.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
      'done-top',
      'stone-meeting',
      'liquid-task',
    ]);

    // Same-minute chronological completion ordering stays stable: task finished at :10 precedes task finished at :45
    const multiDone: TaskNode[] = [
      makeTask({
        id: 'done-second',
        title: 'Second Finished',
        status: 'done',
        duration: 30,
        completedAt: '2026-11-19T14:33:45.000',
      }),
      makeTask({
        id: 'done-first',
        title: 'First Finished',
        status: 'done',
        duration: 30,
        completedAt: '2026-11-19T14:33:10.000',
      }),
      makeTask({ id: 'active-after', title: 'Active After', duration: 30 }),
    ];
    expect(
      calculateTimeline(multiDone, at(14, 33)).map((s) => (s.kind === 'task' ? s.task.id : 'ghost')),
    ).toEqual(['done-first', 'done-second', 'active-after']);
    expect(
      calculateTimeline(multiDone, at(14, 34)).map((s) => (s.kind === 'task' ? s.task.id : 'ghost')),
    ).toEqual(['done-first', 'done-second', 'active-after']);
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

  describe('Card 111 — Tasks flowing after stones & stone-boundary reordering', () => {
    it('schedules a liquid task ordered after a stone strictly after the stone, preserving the earlier gap as a Ghost', () => {
      const tasks: TaskNode[] = [
        makeTask({
          id: 'train',
          title: 'Train to Vienna',
          anchored: true,
          due: isoLocal(14, 0),
          duration: 60,
        }),
        makeTask({ id: 'unpack', title: 'Unpack luggage', duration: 15 }),
      ];

      // At 10:00, "Unpack luggage" (15m) would physically fit into 10:00-14:00 (4 hours),
      // but because it appears AFTER "Train to Vienna" in tasks, it must only flow after the train!
      const slots = calculateTimeline(tasks, at(10, 0));

      expect(formatTimeline(slots)).toBe(
        [
          '10:00 - 14:00 [GHOST] Ghost (4h)',
          '14:00 - 15:00 [TASK] [STONE] Train to Vienna (60m)',
          '15:00 - 15:15 [TASK] Unpack luggage (15m)',
        ].join('\n'),
      );

      const ghost = slots[0];
      expect(ghost?.kind).toBe('ghost');
      if (ghost?.kind === 'ghost') {
        expect(ghost.durationMinutes).toBe(240);
        expect(ghost.beforeStoneTaskId).toBe('train');
        expect(ghost.beforeLiquidTaskId).toBe('unpack');
      }
    });

    it('flows liquid tasks before and after a stone according to their position in tasks', () => {
      const tasks: TaskNode[] = [
        makeTask({ id: 'pack', title: 'Pack clothes', duration: 30 }),
        makeTask({
          id: 'train',
          title: 'Train to Vienna',
          anchored: true,
          due: isoLocal(14, 0),
          duration: 60,
        }),
        makeTask({ id: 'unpack', title: 'Unpack luggage', duration: 20 }),
        makeTask({ id: 'dinner', title: 'Dinner in Vienna', duration: 45 }),
      ];

      const slots = calculateTimeline(tasks, at(10, 0));

      expect(formatTimeline(slots)).toBe(
        [
          '10:00 - 10:30 [TASK] Pack clothes (30m)',
          '10:30 - 14:00 [GHOST] Ghost (3h 30m)',
          '14:00 - 15:00 [TASK] [STONE] Train to Vienna (60m)',
          '15:00 - 15:20 [TASK] Unpack luggage (20m)',
          '15:20 - 16:05 [TASK] Dinner in Vienna (45m)',
        ].join('\n'),
      );
    });

    it('handles multiple stones with interleaved liquid tasks without backwards time leakage', () => {
      const tasks: TaskNode[] = [
        makeTask({ id: 'prep', title: 'Morning Prep', duration: 30 }),
        makeTask({
          id: 'meeting',
          title: 'Team Sync',
          anchored: true,
          due: isoLocal(11, 0),
          duration: 60,
        }),
        makeTask({ id: 'write', title: 'Write Report', duration: 30 }),
        makeTask({
          id: 'dentist',
          title: 'Dentist Appointment',
          anchored: true,
          due: isoLocal(15, 0),
          duration: 30,
        }),
        makeTask({ id: 'relax', title: 'Evening Walk', duration: 40 }),
      ];

      const slots = calculateTimeline(tasks, at(10, 0));

      expect(formatTimeline(slots)).toBe(
        [
          '10:00 - 10:30 [TASK] Morning Prep (30m)',
          '10:30 - 11:00 [GHOST] Ghost (30m)',
          '11:00 - 12:00 [TASK] [STONE] Team Sync (60m)',
          '12:00 - 12:30 [TASK] Write Report (30m)',
          '12:30 - 15:00 [GHOST] Ghost (2h 30m)',
          '15:00 - 15:30 [TASK] [STONE] Dentist Appointment (30m)',
          '15:30 - 16:10 [TASK] Evening Walk (40m)',
        ].join('\n'),
      );
    });

    it('shifts post-stone liquid tasks automatically when an overdue stone is pushed by now()', () => {
      const tasks: TaskNode[] = [
        makeTask({
          id: 'past-stone',
          title: 'Morning Sync',
          anchored: true,
          due: isoLocal(8, 0),
          duration: 30,
        }),
        makeTask({ id: 'followup', title: 'Follow-up actions', duration: 20 }),
      ];

      // At 10:15, the 8:00 Stone is overdue; present-time primacy pushes it to 10:15-10:45,
      // and "Follow-up actions" streams seamlessly at 10:45-11:05.
      const slots = calculateTimeline(tasks, at(10, 15));

      expect(formatTimeline(slots)).toBe(
        [
          '10:15 - 10:45 [TASK] [STONE] Morning Sync (30m)',
          '10:45 - 11:05 [TASK] Follow-up actions (20m)',
        ].join('\n'),
      );
    });

    it('does not constrain subsequent liquid tasks when preceding stones are completed (status: done)', () => {
      const tasks: TaskNode[] = [
        makeTask({
          id: 'done-stone',
          title: 'Morning Flight',
          anchored: true,
          status: 'done',
          due: isoLocal(8, 0),
          duration: 60,
        }),
        makeTask({ id: 'city-tour', title: 'City Tour', duration: 30 }),
      ];

      // Completed stone collapses to 0m and does not block or push
      const slots = calculateTimeline(tasks, at(10, 0));

      expect(formatTimeline(slots)).toBe(
        [
          '10:00 - 10:00 [DONE] [STONE] Morning Flight (0m)',
          '10:00 - 10:30 [TASK] City Tour (30m)',
        ].join('\n'),
      );
    });
  });

  describe('Card 115 — Direct pure unit tests for core/timeline.ts', () => {
    it('verifies barrel export parity between src/core/timeline.ts and src/core/index.ts', () => {
      expect(coreBarrel.calculateTimeline).toBe(timelineDirect.calculateTimeline);
      expect(coreBarrel.formatTimeline).toBe(timelineDirect.formatTimeline);
    });

    it('validates currentTime and throws on NaN or invalid Date', () => {
      expect(() => calculateTimeline([], new Date(NaN))).toThrow(
        'Invalid currentTime provided to calculateTimeline.',
      );
      expect(() => calculateTimeline([], new Date('invalid-date'))).toThrow(
        'Invalid currentTime provided to calculateTimeline.',
      );
    });

    it('validates anchored task due timestamps and throws descriptive errors on missing or invalid due', () => {
      const activeMissingDue = makeTask({ id: 's-missing', title: 'Stone Missing', anchored: true });
      expect(() => calculateTimeline([activeMissingDue], at(10, 0))).toThrow(
        'Anchored task "s-missing" is missing a required "due" timestamp.',
      );

      const activeInvalidDue = makeTask({
        id: 's-invalid',
        title: 'Stone Invalid',
        anchored: true,
        due: 'not-a-timestamp',
      });
      expect(() => calculateTimeline([activeInvalidDue], at(10, 0))).toThrow(
        'Anchored task "s-invalid" has an invalid "due" timestamp: "not-a-timestamp".',
      );

      const doneMissingDue = makeTask({
        id: 'done-missing',
        title: 'Done Stone Missing',
        anchored: true,
        status: 'done',
      });
      expect(() => calculateTimeline([doneMissingDue], at(10, 0))).toThrow(
        'Anchored task "done-missing" is missing a required "due" timestamp.',
      );

      const doneInvalidDue = makeTask({
        id: 'done-invalid',
        title: 'Done Stone Invalid',
        anchored: true,
        status: 'done',
        due: 'gibberish',
      });
      expect(() => calculateTimeline([doneInvalidDue], at(10, 0))).toThrow(
        'Anchored task "done-invalid" has an invalid "due" timestamp: "gibberish".',
      );
    });

    it('returns an empty array when given an empty task list and empty string for empty slots', () => {
      expect(calculateTimeline([], at(10, 0))).toEqual([]);
      expect(formatTimeline([])).toBe('');
    });

    it('resolves subtask duration rollups and linkedTodoCount using custom taskLookup Map and Array', () => {
      const parentTask = makeTask({
        id: 'parent',
        title: 'Parent Project',
        duration: 30,
        links: ['sub1', 'sub2', 'sub-done'],
      });
      const sub1 = makeTask({ id: 'sub1', title: 'Subtask 1', duration: 15 });
      const sub2 = makeTask({ id: 'sub2', title: 'Subtask 2', duration: 25 });
      const subDone = makeTask({ id: 'sub-done', title: 'Subtask Done', status: 'done', duration: 40 });

      // Only parentTask is in tasks schedule; subtasks are provided via external taskLookup Map
      const lookupMap = new Map<string, TaskNode>([
        [parentTask.id, parentTask],
        [sub1.id, sub1],
        [sub2.id, sub2],
        [subDone.id, subDone],
      ]);

      const slotsFromMap = calculateTimeline([parentTask], at(10, 0), lookupMap);
      expect(slotsFromMap).toHaveLength(1);
      const parentSlot = slotsFromMap[0]!;
      expect(parentSlot.kind).toBe('task');
      if (parentSlot.kind === 'task') {
        // Rollup = 30 (parent) + 15 (sub1) + 25 (sub2) = 70 minutes. subDone is excluded from todo rollup.
        expect(parentSlot.durationMinutes).toBe(70);
        expect(parentSlot.linkedTodoCount).toBe(2);
        expect(parentSlot.end.getTime() - parentSlot.start.getTime()).toBe(70 * 60 * 1000);
      }

      // taskLookup also accepts TaskCollection array
      const slotsFromArray = calculateTimeline([parentTask], at(10, 0), [parentTask, sub1, sub2, subDone]);
      expect(slotsFromArray).toHaveLength(1);
      if (slotsFromArray[0]?.kind === 'task') {
        expect(slotsFromArray[0].durationMinutes).toBe(70);
        expect(slotsFromArray[0].linkedTodoCount).toBe(2);
      }

      // Also verifies rollup on anchored stone tasks using taskLookup
      const stoneParent = makeTask({
        id: 'stone-parent',
        title: 'Stone with Subtasks',
        anchored: true,
        due: isoLocal(12, 0),
        duration: 20,
        links: ['sub1', 'sub2'],
      });
      lookupMap.set(stoneParent.id, stoneParent);
      const stoneSlots = calculateTimeline([stoneParent], at(10, 0), lookupMap);
      expect(stoneSlots).toHaveLength(2); // Ghost gap (10:00 - 12:00) + Stone
      const stoneSlot = stoneSlots[1]!;
      if (stoneSlot.kind === 'task') {
        // 20 (stone) + 15 + 25 = 60m
        expect(stoneSlot.durationMinutes).toBe(60);
        expect(stoneSlot.linkedTodoCount).toBe(2);
        expect(stoneSlot.end.getTime() - stoneSlot.start.getTime()).toBe(60 * 60 * 1000);
      }
    });

    it('resolves deterministic tie-breaking for stones with identical due times preserving input order', () => {
      const stoneA = makeTask({
        id: 'stone-a',
        title: 'First Created Stone',
        anchored: true,
        due: isoLocal(14, 0),
        duration: 30,
      });
      const stoneB = makeTask({
        id: 'stone-b',
        title: 'Second Created Stone',
        anchored: true,
        due: isoLocal(14, 0),
        duration: 20,
      });

      // Order [stoneA, stoneB]: stoneA scheduled at 14:00-14:30, stoneB pushed to 14:30-14:50
      const slotsAB = calculateTimeline([stoneA, stoneB], at(10, 0));
      expect(slotsAB.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
        'ghost',
        'stone-a',
        'stone-b',
      ]);
      const slotA = slotsAB[1] as TaskSlot;
      const slotB = slotsAB[2] as TaskSlot;
      expect(slotA.start).toEqual(at(14, 0));
      expect(slotA.end).toEqual(at(14, 30));
      expect(slotB.start).toEqual(at(14, 30));
      expect(slotB.end).toEqual(at(14, 50));

      // Reversed order [stoneB, stoneA]: stoneB scheduled at 14:00-14:20, stoneA pushed to 14:20-14:50
      const slotsBA = calculateTimeline([stoneB, stoneA], at(10, 0));
      expect(slotsBA.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
        'ghost',
        'stone-b',
        'stone-a',
      ]);
      const slotB2 = slotsBA[1] as TaskSlot;
      const slotA2 = slotsBA[2] as TaskSlot;
      expect(slotB2.start).toEqual(at(14, 0));
      expect(slotB2.end).toEqual(at(14, 20));
      expect(slotA2.start).toEqual(at(14, 20));
      expect(slotA2.end).toEqual(at(14, 50));
    });

    it('verifies GhostSlot metadata when trailing vs when jumping past a stone', () => {
      // 1. Trailing ghost before a single future stone without preceding liquid tasks
      const futureStone = makeTask({
        id: 'future-meeting',
        title: 'Future Meeting',
        anchored: true,
        due: isoLocal(15, 0),
        duration: 30,
      });
      const trailingSlots = calculateTimeline([futureStone], at(12, 0));
      expect(trailingSlots).toHaveLength(2);
      const trailingGhost = trailingSlots[0]!;
      expect(trailingGhost.kind).toBe('ghost');
      if (trailingGhost.kind === 'ghost') {
        expect(trailingGhost.durationMinutes).toBe(180);
        expect(trailingGhost.beforeStoneTaskId).toBe('future-meeting');
        expect(trailingGhost.beforeLiquidTaskId).toBeUndefined();
      }

      // 2. Jumping ghost when a liquid task cannot fit before a stone
      const bigTask = makeTask({ id: 'big-liquid', title: 'Big Task', duration: 120 });
      const tightStone = makeTask({
        id: 'tight-stone',
        title: 'Tight Stone',
        anchored: true,
        due: isoLocal(13, 0),
        duration: 30,
      });
      const jumpingSlots = calculateTimeline([bigTask, tightStone], at(12, 0));
      expect(jumpingSlots.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
        'ghost',
        'tight-stone',
        'big-liquid',
      ]);
      const jumpingGhost = jumpingSlots[0]!;
      expect(jumpingGhost.kind).toBe('ghost');
      if (jumpingGhost.kind === 'ghost') {
        expect(jumpingGhost.durationMinutes).toBe(60);
        expect(jumpingGhost.beforeStoneTaskId).toBe('tight-stone');
        expect(jumpingGhost.beforeLiquidTaskId).toBe('big-liquid');
      }
    });

    it('supports IANA timezone parsing in calculateTimeline and formatting in formatTimeline', () => {
      // Fixed UTC instant: 2026-11-19T14:00:00Z
      // In America/New_York (EST, UTC-5): this is 09:00:00
      // In Asia/Tokyo (JST, UTC+9): this is 23:00:00
      const utcInstant = new Date('2026-11-19T14:00:00Z');
      const nyStone = makeTask({
        id: 'ny-meeting',
        title: 'NY Client Call',
        anchored: true,
        due: '2026-11-19T11:00:00', // 11:00 EST -> 16:00 UTC
        duration: 30,
      });

      const nySlots = calculateTimeline([nyStone], utcInstant, undefined, {
        timeZone: 'America/New_York',
      });
      expect(nySlots).toHaveLength(2);
      const ghost = nySlots[0]!;
      const stone = nySlots[1]!;

      // At 09:00 EST, stone due at 11:00 EST -> 2h (120m) Ghost gap
      expect(ghost.durationMinutes).toBe(120);
      expect(stone.durationMinutes).toBe(30);

      // formatTimeline in America/New_York
      const formattedNy = formatTimeline(nySlots, { timeZone: 'America/New_York' });
      expect(formattedNy).toBe(
        ['09:00 - 11:00 [GHOST] Ghost (2h)', '11:00 - 11:30 [TASK] [STONE] NY Client Call (30m)'].join(
          '\n',
        ),
      );

      // formatTimeline in Asia/Tokyo for the same slots
      // 14:00 UTC = 23:00 JST, 16:00 UTC = 01:00 JST (next day)
      const formattedTokyo = formatTimeline(nySlots, { timeZone: 'Asia/Tokyo' });
      expect(formattedTokyo).toBe(
        ['23:00 - 01:00 [GHOST] Ghost (2h)', '01:00 - 01:30 [TASK] [STONE] NY Client Call (30m)'].join(
          '\n',
        ),
      );
    });

    it('formats all slot variants with custom translator function', () => {
      const customTranslator = (key: string, params?: Record<string, string | number>) => {
        const dict: Record<string, string> = {
          'timeline.taskTag': '[FELADAT]',
          'timeline.doneTag': '[KÉSZ]',
          'timeline.stoneTag': '[KŐ]',
          'timeline.ghostTag': '[SZELLEM]',
          'timeline.ghostLabel': 'Üres Blokkolatlan Idő',
        };
        return dict[key] ?? key;
      };

      const tasks: TaskNode[] = [
        makeTask({ id: 'done-task', title: 'Finished Liquid', status: 'done', duration: 30 }),
        makeTask({ id: 'active-task', title: 'Active Liquid', duration: 30 }),
        makeTask({
          id: 'done-stone',
          title: 'Finished Milestone',
          status: 'done',
          anchored: true,
          due: isoLocal(11, 0),
          duration: 30,
        }),
        makeTask({
          id: 'active-stone',
          title: 'Upcoming Flight',
          anchored: true,
          due: isoLocal(12, 0),
          duration: 45,
        }),
      ];

      const slots = calculateTimeline(tasks, at(10, 0));
      const formatted = formatTimeline(slots, { translate: customTranslator });

      expect(formatted).toBe(
        [
          '10:00 - 10:00 [KÉSZ] Finished Liquid (0m)',
          '10:00 - 10:30 [FELADAT] Active Liquid (30m)',
          '10:30 - 10:30 [KÉSZ] [KŐ] Finished Milestone (0m)',
          '10:30 - 12:00 [SZELLEM] Üres Blokkolatlan Idő (1h 30m)',
          '12:00 - 12:45 [FELADAT] [KŐ] Upcoming Flight (45m)',
        ].join('\n'),
      );
    });

    it('keeps active (todo) 0m liquid tasks and 0m stones visible in Agenda without spurious Ghosts', () => {
      const tasks: TaskNode[] = [
        makeTask({ id: 'zero-liquid', title: 'Zero Ping', duration: 0 }),
        makeTask({ id: 'normal-liquid', title: 'Deep Work', duration: 30 }),
        makeTask({
          id: 'zero-stone',
          title: 'Exact Milestone',
          anchored: true,
          due: isoLocal(11, 0),
          duration: 0,
        }),
        makeTask({ id: 'after-stone', title: 'Follow Up', duration: 15 }),
      ];

      const slots = calculateTimeline(tasks, at(10, 0));

      expect(formatTimeline(slots)).toBe(
        [
          '10:00 - 10:00 [TASK] Zero Ping (0m)',
          '10:00 - 10:30 [TASK] Deep Work (30m)',
          '10:30 - 11:00 [GHOST] Ghost (30m)',
          '11:00 - 11:00 [TASK] [STONE] Exact Milestone (0m)',
          '11:00 - 11:15 [TASK] Follow Up (15m)',
        ].join('\n'),
      );
    });

    it('pins done tasks with completedAt at their completion time without being pushed by now() or stones', () => {
      const tasks: TaskNode[] = [
        makeTask({
          id: 'done-early',
          title: 'Morning Done',
          status: 'done',
          completedAt: isoLocal(9, 15),
          duration: 30,
        }),
        makeTask({
          id: 'done-stone',
          title: 'Completed Stone',
          status: 'done',
          anchored: true,
          due: isoLocal(9, 30),
          completedAt: isoLocal(9, 40),
          duration: 20,
        }),
        makeTask({
          id: 'todo-liquid',
          title: 'Active Work',
          duration: 30,
        }),
        makeTask({
          id: 'future-stone',
          title: 'Noon Meeting',
          anchored: true,
          due: isoLocal(10, 45),
          duration: 30,
        }),
      ];

      // Even at 10:50 (past both completedAt times and past Noon Meeting), done tasks stay pinned at 09:15 and 09:40
      const slots = calculateTimeline(tasks, at(10, 50));

      expect(formatTimeline(slots)).toBe(
        [
          '09:15 - 09:15 [DONE] Morning Done (0m)',
          '09:40 - 09:40 [DONE] [STONE] Completed Stone (0m)',
          '10:50 - 11:20 [TASK] [STONE] Noon Meeting (30m)',
          '11:20 - 11:50 [TASK] Active Work (30m)',
        ].join('\n'),
      );
    });

    it('parses naive local ISO completedAt in the configured IANA timeZone and rejects calendar rollover dates', () => {
      const tasks: TaskNode[] = [
        makeTask({
          id: 'done-ny',
          title: 'NY Morning Done',
          status: 'done',
          completedAt: '2026-11-19T09:15:00',
          duration: 30,
        }),
        makeTask({
          id: 'done-rollover',
          title: 'Invalid Date Done',
          status: 'done',
          completedAt: '2026-02-30T08:00:00',
          duration: 15,
        }),
        makeTask({
          id: 'todo-ny',
          title: 'NY Active',
          duration: 30,
        }),
      ];

      // 2026-11-19T15:00:00Z = 10:00 in America/New_York (EST, UTC-5)
      const nowUtc = new Date('2026-11-19T15:00:00.000Z');
      const timeOpts = { timeZone: 'America/New_York' };
      const slots = calculateTimeline(tasks, nowUtc, tasks, timeOpts);

      // done-ny is pinned at 09:15 EST (before 10:00 EST); done-rollover has an invalid calendar date so it falls back to unpinned 0m at 10:00 EST
      expect(formatTimeline(slots, timeOpts)).toBe(
        [
          '09:15 - 09:15 [DONE] NY Morning Done (0m)',
          '10:00 - 10:00 [DONE] Invalid Date Done (0m)',
          '10:00 - 10:30 [TASK] NY Active (30m)',
        ].join('\n'),
      );
    });
  });
});
