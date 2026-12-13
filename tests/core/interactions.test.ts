import { describe, expect, it } from 'vitest';
import {
  backspaceAtCursor,
  canReorderLiquidTask,
  canReorderSubAgendaLiquidTask,
  clampCursor,
  computeLiquidDropTargetIndex,
  CoreStateMachine,
  cycleWorkflowPhase,
  deleteAtCursor,
  deleteLastWord,
  deleteToLineEnd,
  deleteToLineStart,
  deleteWordAfterCursor,
  deleteWordBeforeCursor,
  findGroupParentCandidates,
  findLaterSearchMatches,
  findTimelineSearchMatches,
  formatDuration,
  formatDurationBadge,
  formatQuickAddStatus,
  getLiquidReorderTargetIndex,
  getSubAgendaLiquidReorderSteps,
  insertAtCursor,
  isPinnedDoneTask,
  moveCursorWordLeft,
  moveCursorWordRight,
  resolveContextualQuickAdd,
  resolveNextSearchMatchIndex,
  scoreTaskSearchMatch,
  sliceVisibleInputWindow,
  stepCursorLeft,
  stepCursorRight,
  stringDisplayWidth,
} from '../../src/core/index.js';

describe('Shared headless UI interaction helpers (TUI & Obsidian parity)', () => {
  it('cycles workflow phases cleanly forward and backward with wrap-around', () => {
    expect(cycleWorkflowPhase('dump', 1)).toBe('triage');
    expect(cycleWorkflowPhase('triage', 1)).toBe('agenda');
    expect(cycleWorkflowPhase('agenda', 1)).toBe('dump');
    expect(cycleWorkflowPhase('dump', -1)).toBe('agenda');
    expect(cycleWorkflowPhase('agenda', -1)).toBe('triage');
  });

  it('deletes the last word cleanly for Ctrl+w', () => {
    expect(deleteLastWord('hello world')).toBe('hello');
    expect(deleteLastWord('hello   world   ')).toBe('hello');
    expect(deleteLastWord('single')).toBe('');
  });

  it('finds and navigates search matches across Agenda timeline and Later list with wrap-around', () => {
    const timeline = [
      { kind: 'task' as const, task: { title: 'Review release notes' } },
      { kind: 'ghost' as const },
      { kind: 'task' as const, task: { title: 'Team sync meeting' } },
      { kind: 'task' as const, task: { title: 'Release announcement' } },
    ];
    const matches = findTimelineSearchMatches(timeline, 'release');
    expect(matches).toEqual([0, 3]);
    expect(findTimelineSearchMatches(timeline, 'ghost')).toEqual([1]);

    expect(resolveNextSearchMatchIndex(matches, 0, 1, true)).toBe(0);
    expect(resolveNextSearchMatchIndex(matches, 0, 1, false)).toBe(3);
    expect(resolveNextSearchMatchIndex(matches, 3, 1, false)).toBe(0);
    expect(resolveNextSearchMatchIndex(matches, 0, -1, false)).toBe(3);
    expect(resolveNextSearchMatchIndex([], 0, 1, true)).toBeNull();

    const laterMatches = findLaterSearchMatches(
      [{ title: 'Clean backlog' }, { title: 'Deep clean desk' }],
      'CLEAN',
    );
    expect(laterMatches).toEqual([0, 1]);
  });

  it('resolves contextual quick-add placement consistently across Later, Triage, Liquid, Stone, Ghost, and empty Agenda', () => {
    expect(
      resolveContextualQuickAdd({
        phase: 'agenda',
        laterOpen: true,
        selectedLaterTaskId: 'later-1',
        timeline: [],
        selectedIndex: 0,
      }).placement,
    ).toEqual({ target: 'later-after', afterTaskId: 'later-1' });

    expect(
      resolveContextualQuickAdd({
        phase: 'triage',
        laterOpen: false,
        timeline: [],
        selectedIndex: 0,
      }).placement,
    ).toEqual({ target: 'triage-next' });

    const timeline = [
      { kind: 'task' as const, anchored: false, task: { id: 'a' } },
      { kind: 'ghost' as const },
      { kind: 'task' as const, anchored: true, task: { id: 'stone' } },
      { kind: 'task' as const, anchored: false, task: { id: 'b' } },
    ];

    // On Liquid 'a' -> insert directly after 'a'
    expect(
      resolveContextualQuickAdd({
        phase: 'agenda',
        laterOpen: false,
        timeline,
        selectedIndex: 0,
      }).placement,
    ).toEqual({ target: 'now-after', afterTaskId: 'a' });

    // On Stone -> insert directly before next liquid 'b'
    expect(
      resolveContextualQuickAdd({
        phase: 'agenda',
        laterOpen: false,
        timeline,
        selectedIndex: 2,
      }).placement,
    ).toEqual({ target: 'now-after', beforeTaskId: 'b' });

    // Status formatting
    expect(formatQuickAddStatus('Test', { target: 'now-after' })).toBe('Added "Test" to Agenda.');
    expect(formatQuickAddStatus('Test', { target: 'later-after' })).toBe('Added "Test" to Later.');
    expect(formatQuickAddStatus('Test', { target: 'triage-next' })).toBe(
      'Added "Test" next in Triage.',
    );
  });

  it('computes liquid reorder targets skipping Stones and formats duration rollup badges', () => {
    let seq = 0;
    const machine = new CoreStateMachine({ idGenerator: () => `liq-${++seq}` });
    const a = machine.captureThought('A');
    const stone = machine.captureThought('Stone');
    const b = machine.captureThought('B');
    machine.finishDump();
    machine.acceptAllTriage();
    machine.setAnchored(stone.id, true, '2026-11-22T18:00:00');

    expect(canReorderLiquidTask(machine.state, a.id, -1)).toBe(false);
    expect(canReorderLiquidTask(machine.state, a.id, 1)).toBe(true);
    expect(getLiquidReorderTargetIndex(machine.state, a.id, 1)).toBe(1);
    expect(getLiquidReorderTargetIndex(machine.state, stone.id, 1)).toBeNull();
    expect(getLiquidReorderTargetIndex(machine.state, b.id, -1)).toBe(1);

    // Reorder A below stone: nowOrder becomes [stone, a, b]
    machine.reorderNow(a.id, 1);
    expect(machine.state.nowOrder).toEqual([stone.id, a.id, b.id]);
    expect(getLiquidReorderTargetIndex(machine.state, a.id, -1)).toBe(0);
    expect(getLiquidReorderTargetIndex(machine.state, a.id, 1)).toBe(2);

    // Verify sub-agenda reordering across anchored subtasks
    const parent = machine.captureThought('Parent with Subagenda');
    machine.addSubtaskToParent(parent.id, 'Sub Liquid 1');
    machine.addSubtaskToParent(parent.id, 'Sub Stone');
    machine.addSubtaskToParent(parent.id, 'Sub Liquid 2');
    const subTasks = Object.values(machine.state.tasks).filter((t) => t.title.startsWith('Sub '));
    const subLiq1 = subTasks.find((t) => t.title === 'Sub Liquid 1')!;
    const subStone = subTasks.find((t) => t.title === 'Sub Stone')!;
    const subLiq2 = subTasks.find((t) => t.title === 'Sub Liquid 2')!;
    machine.setAnchored(subStone.id, true, '2026-11-22T19:00:00');

    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, subLiq1.id, 1)).toBe(true);
    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, subStone.id, 1)).toBe(false);
    machine.reorderSubtaskInParent(parent.id, subLiq1.id, 1);
    // Sub Liq 1 now swapped below Sub Stone in parent body
    expect(machine.state.tasks[parent.id]?.body).toContain(`[[${subStone.id}|Sub Stone]]`);
    expect(machine.state.tasks[parent.id]?.body).toContain(`[[${subLiq1.id}|Sub Liquid 1]]`);

    expect(formatDurationBadge(30, 30, 0)).toBe('30m');
    expect(formatDurationBadge(20, 50, 2)).toBe('50m (20m + 2)');
  });

  it('refuses reordering pinned done tasks and skips pinned done neighbors in root Agenda and Sub-Agenda', () => {
    let seq = 0;
    const machine = new CoreStateMachine({ idGenerator: () => `pin-${++seq}` });
    const doneTop = machine.captureThought('Done Top');
    const liq1 = machine.captureThought('Liquid 1');
    const doneMid = machine.captureThought('Done Mid');
    const liq2 = machine.captureThought('Liquid 2');
    machine.finishDump();
    machine.acceptAllTriage();

    const completedAt = new Date(2026, 10, 19, 9, 15, 0, 0);
    machine.setStatus(doneTop.id, 'done', completedAt);
    machine.setStatus(doneMid.id, 'done', completedAt);

    expect(isPinnedDoneTask(machine.state.tasks[doneTop.id])).toBe(true);
    expect(isPinnedDoneTask(machine.state.tasks[liq1.id])).toBe(false);
    expect(isPinnedDoneTask({ status: 'done' })).toBe(false);
    expect(isPinnedDoneTask({ status: 'done', completedAt: '2026-02-30T10:00:00' })).toBe(false);

    // Pinned done tasks cannot be reordered themselves
    expect(canReorderLiquidTask(machine.state, doneTop.id, 1)).toBe(false);
    expect(canReorderLiquidTask(machine.state, doneMid.id, -1)).toBe(false);

    // liq1 has only pinned doneTop above it -> cannot move up; moving down skips doneMid straight to liq2 (index 3)
    expect(canReorderLiquidTask(machine.state, liq1.id, -1)).toBe(false);
    expect(getLiquidReorderTargetIndex(machine.state, liq1.id, 1)).toBe(3);

    // liq2 moving up skips doneMid straight to liq1 (index 1)
    expect(getLiquidReorderTargetIndex(machine.state, liq2.id, -1)).toBe(1);
    expect(canReorderLiquidTask(machine.state, liq2.id, 1)).toBe(false);

    // Sub-agenda parity: liquid subtasks skip pinned done subtasks in 1 atomic step
    const parent = machine.captureThought('Parent');
    const subDoneTop = machine.addSubtaskToParent(parent.id, 'Sub Done Top');
    const subA = machine.addSubtaskToParent(parent.id, 'Sub A');
    const subDoneMid = machine.addSubtaskToParent(parent.id, 'Sub Done Mid');
    const subB = machine.addSubtaskToParent(parent.id, 'Sub B');
    machine.setStatus(subDoneTop.id, 'done', completedAt);
    machine.setStatus(subDoneMid.id, 'done', completedAt);

    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, subDoneMid.id, 1)).toBe(false);
    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, subA.id, -1)).toBe(false);
    expect(getSubAgendaLiquidReorderSteps(machine.state, parent.id, subA.id, 1)).toBe(2);
    expect(getSubAgendaLiquidReorderSteps(machine.state, parent.id, subB.id, -1)).toBe(-2);

    const beforeSubOrder = machine.getSubAgendaTimeline(parent.id, new Date(2026, 10, 19, 10, 0, 0, 0))
      .filter((s) => s.kind === 'task' && s.task.status === 'todo')
      .map((s) => (s.kind === 'task' ? s.task.id : ''));
    expect(beforeSubOrder).toEqual([subA.id, subB.id]);

    machine.reorderSubtaskInParent(parent.id, subA.id, 2);
    const afterSubOrder = machine.getSubAgendaTimeline(parent.id, new Date(2026, 10, 19, 10, 0, 0, 0))
      .filter((s) => s.kind === 'task' && s.task.status === 'todo')
      .map((s) => (s.kind === 'task' ? s.task.id : ''));
    expect(afterSubOrder).toEqual([subB.id, subA.id]);
  });

  it('supports mid-line text cursor editing and width-bounded horizontal windowing', () => {
    expect(insertAtCursor('hello world', 5, ' calm')).toEqual({
      text: 'hello calm world',
      cursor: 10,
    });
    expect(backspaceAtCursor('hello world', 5)).toEqual({
      text: 'hell world',
      cursor: 4,
    });
    expect(deleteAtCursor('hello world', 5)).toEqual({
      text: 'helloworld',
      cursor: 5,
    });
    expect(deleteWordBeforeCursor('draft release notes', 13)).toEqual({
      text: 'draft notes',
      cursor: 5,
    });
    expect(deleteWordAfterCursor('draft release notes', 5)).toEqual({
      text: 'draft notes',
      cursor: 5,
    });
    expect(deleteWordAfterCursor('draft release notes', 0)).toEqual({
      text: ' release notes',
      cursor: 0,
    });
    expect(deleteToLineStart('prefix keep', 7)).toEqual({
      text: 'keep',
      cursor: 0,
    });
    expect(deleteToLineEnd('keep suffix', 4)).toEqual({
      text: 'keep',
      cursor: 4,
    });
    expect(moveCursorWordLeft('hello   world', 13)).toBe(8);
    expect(moveCursorWordLeft('hello   world', 8)).toBe(0);
    expect(moveCursorWordLeft('hello   world', 0)).toBe(0);
    expect(moveCursorWordRight('hello   world', 0)).toBe(5);
    expect(moveCursorWordRight('hello   world', 5)).toBe(13);
    expect(moveCursorWordRight('hello   world', 13)).toBe(13);

    // Bounded window keeps rendered width (including trailing cursor cell) <= maxWidth for every cursor position
    const longText = '0123456789abcdefghijklmnopqrstuvwxyz';
    for (let pos = 0; pos <= longText.length; pos++) {
      const win = sliceVisibleInputWindow(longText, pos, 12);
      const renderedCols = win.visible.length + (win.cursorOffset === win.visible.length ? 1 : 0);
      expect(renderedCols).toBeLessThanOrEqual(12);
      expect(win.cursorOffset).toBeGreaterThanOrEqual(0);
      expect(win.cursorOffset).toBeLessThanOrEqual(win.visible.length);
    }

    // Surrogate-pair emoji & wide CJK safety (089)
    const emojiStr = 'a🚀b'; // 'a'(0), '🚀'(1..2), 'b'(3)
    expect(stringDisplayWidth(emojiStr)).toBe(4);
    expect(stringDisplayWidth('日本語')).toBe(6);
    expect(clampCursor(emojiStr, 2)).toBe(1); // snaps out of mid-surrogate
    expect(stepCursorLeft(emojiStr, 3)).toBe(1);
    expect(stepCursorRight(emojiStr, 1)).toBe(3);
    expect(backspaceAtCursor('🚀', 2)).toEqual({ text: '', cursor: 0 });
    expect(deleteAtCursor('🚀x', 0)).toEqual({ text: 'x', cursor: 0 });

    const cjkLong = '日本語の長いタスクタイトル確認🚀テスト';
    for (let pos = 0; pos <= cjkLong.length; ) {
      const win = sliceVisibleInputWindow(cjkLong, pos, 12);
      const cols =
        stringDisplayWidth(win.visible) + (win.cursorOffset === win.visible.length ? 1 : 0);
      expect(cols).toBeLessThanOrEqual(12);
      if (pos === cjkLong.length) break;
      pos = stepCursorRight(cjkLong, pos);
    }
  });

  describe('formatDuration and formatDurationBadge (Card 109)', () => {
    it('formats durations up to 60 minutes as minutes (Nm)', () => {
      expect(formatDuration(0)).toBe('0m');
      expect(formatDuration(-10)).toBe('0m');
      expect(formatDuration(Number.NaN)).toBe('0m');
      expect(formatDuration(1)).toBe('1m');
      expect(formatDuration(5)).toBe('5m');
      expect(formatDuration(15)).toBe('15m');
      expect(formatDuration(30)).toBe('30m');
      expect(formatDuration(45)).toBe('45m');
      expect(formatDuration(50)).toBe('50m');
      expect(formatDuration(60)).toBe('60m');
    });

    it('formats durations above 60 minutes as hours and minutes (Xh Ym or Xh)', () => {
      expect(formatDuration(61)).toBe('1h 1m');
      expect(formatDuration(90)).toBe('1h 30m');
      expect(formatDuration(119)).toBe('1h 59m');
      expect(formatDuration(120)).toBe('2h');
      expect(formatDuration(125)).toBe('2h 5m');
      expect(formatDuration(180)).toBe('3h');
      expect(formatDuration(240)).toBe('4h');
      expect(formatDuration(300)).toBe('5h');
      expect(formatDuration(90.2)).toBe('1h 30m');
    });

    it('formats duration badge with subtask rollup breakdown and human-friendly duration strings', () => {
      expect(formatDurationBadge(0, 0, 0)).toBe('');
      expect(formatDurationBadge(30, 30, 0)).toBe('30m');
      expect(formatDurationBadge(20, 50, 2)).toBe('50m (20m + 2)');
      expect(formatDurationBadge(30, 60, 1)).toBe('60m (30m + 1)');
      expect(formatDurationBadge(30, 90, 2)).toBe('1h 30m (30m + 2)');
      expect(formatDurationBadge(60, 120, 1)).toBe('2h (60m + 1)');
      expect(formatDurationBadge(90, 240, 3)).toBe('4h (1h 30m + 3)');
      expect(formatDurationBadge(240, 240, 0)).toBe('4h');
    });
  });

  it('accepts precomputed directIds in getSubAgendaLiquidReorderSteps and canReorderSubAgendaLiquidTask (141)', () => {
    const machine = new CoreStateMachine();
    const parent = machine.captureThought('Parent');
    const c1 = machine.addSubtaskToParent(parent.id, 'Child 1');
    const c2 = machine.addSubtaskToParent(parent.id, 'Child 2');
    const c3 = machine.addSubtaskToParent(parent.id, 'Child 3');
    machine.setStatus(c2.id, 'done', new Date('2026-12-05T10:00:00.000Z'));

    const directIds = [c1.id, c2.id, c3.id];
    expect(getSubAgendaLiquidReorderSteps(machine.state, parent.id, c1.id, 1, directIds)).toBe(2);
    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, c1.id, 1, directIds)).toBe(true);
    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, c1.id, -1, directIds)).toBe(false);
    expect(canReorderSubAgendaLiquidTask(machine.state, parent.id, c2.id, 1, directIds)).toBe(false);
  });

  it('places a liquid task dropped at the top ahead of a pushed liquid task even when a Stone renders earlier (141)', () => {
    // nowOrder = ['pushed-liquid' (30m), 'stone' (at 10:15), 'short-drag' (10m)]
    // At 10:00, 'pushed-liquid' (30m) cannot fit before 'stone' (10:15), so timeline renders:
    //   [0] ghost (15m), [1] stone (anchored), [2] pushed-liquid, [3] short-drag
    const nowOrder = ['pushed-liquid', 'stone', 'short-drag'];
    const timelineSlots = [
      { kind: 'ghost' as const },
      { kind: 'task' as const, taskId: 'stone', anchored: true },
      { kind: 'task' as const, taskId: 'pushed-liquid', anchored: false },
      { kind: 'task' as const, taskId: 'short-drag', anchored: false },
    ];
    // Dropping 'short-drag' before slot 0 must target index 0 (ahead of 'pushed-liquid'), not index 1
    expect(computeLiquidDropTargetIndex(timelineSlots, nowOrder, 'short-drag', 0)).toBe(0);
    expect(computeLiquidDropTargetIndex(timelineSlots, nowOrder, 'short-drag', Number.NaN)).toBeNull();
  });

  it('enforces sliceVisibleInputWindow width bounds on tight CJK/NaN widths, guards prototype keys, and hides non-positive badges (151)', () => {
    const tightCjk = sliceVisibleInputWindow('a漢b', 1, 3);
    expect(
      stringDisplayWidth(tightCjk.visible) +
        (tightCjk.cursorOffset === tightCjk.visible.length ? 1 : 0),
    ).toBeLessThanOrEqual(3);
    expect(tightCjk.visible.codePointAt(tightCjk.cursorOffset)).toBe('漢'.codePointAt(0));

    const nanWidth = sliceVisibleInputWindow('abcdef', 3, Number.NaN);
    expect(
      stringDisplayWidth(nanWidth.visible) +
        (nanWidth.cursorOffset === nanWidth.visible.length ? 1 : 0),
    ).toBeLessThanOrEqual(3);

    const machine = new CoreStateMachine();
    const task = machine.captureThought('Alpha');
    machine.finishDump();
    machine.acceptAllTriage();
    expect(getLiquidReorderTargetIndex(machine.state, 'constructor', 1)).toBeNull();
    expect(getSubAgendaLiquidReorderSteps(machine.state, 'constructor', task.id, 1)).toBeNull();
    expect(
      findGroupParentCandidates(machine.state, [task.id], '', { sourceParentId: 'constructor' }),
    ).toEqual([]);
    expect(findGroupParentCandidates(machine.state, [], '', { limit: -1 })).toEqual([]);

    expect(formatDurationBadge(0, -5, 0)).toBe('');
    expect(formatDurationBadge(0, Number.NaN, 0)).toBe('');
    expect(formatDurationBadge(0, 0.2, 0)).toBe('');
    expect(formatDurationBadge(0, 30, 1)).toBe('30m (1 link)');
    expect(formatDurationBadge(0, 45, 2)).toBe('45m (2 links)');
    expect(formatDurationBadge(-10, 60, 1)).toBe('60m (1 link)');
    expect(formatDurationBadge(30, 60, Number.NaN)).toBe('60m');
  });

  it('scores tasks via scoreTaskSearchMatch and filters structured-ID noise in findGroupParentCandidates (183)', () => {
    expect(scoreTaskSearchMatch('Seed task', '2026-12-13-0619-aq4z-seed-task', '   ')).toBe(0);
    expect(scoreTaskSearchMatch('Seed task', '2026-12-13-0619-aq4z-seed-task', 'q4')).toBeNull();
    expect(scoreTaskSearchMatch('Seed task', '2026-12-13-0619-aq4z-seed-task', '2026')).toBeNull();
    expect(scoreTaskSearchMatch('Daily Notes', 'ext-a12c4e80-notes', 'ext')).toBeNull();
    expect(scoreTaskSearchMatch('Seed task', '2026-12-13-0619-aq4z-seed-task', '0619-aq4z')).toBeGreaterThan(0);
    expect(scoreTaskSearchMatch('Café Notes', '2026-12-13-0619-abcd-cafe-notes', 'cafe')).toBeGreaterThan(0);
    expect(scoreTaskSearchMatch('Custom Item', 'custom-t1', 't1')).toBeGreaterThan(0);

    const ids = [
      '2026-12-13-0619-aq4z-seed-task',
      '2026-12-13-0619-bcde-q4-planning',
      '2026-12-13-0619-ffff-child-work',
    ];
    let nextId = 0;
    const machine = new CoreStateMachine({ idGenerator: () => ids[nextId++]! });
    const seed = machine.captureThought('Seed task');
    const q4Plan = machine.captureThought('Q4 Planning');
    const child = machine.captureThought('Child work');
    machine.finishDump();
    machine.acceptAllTriage();

    expect(findGroupParentCandidates(machine.state, [child.id], 'q4').map((c) => c.task.id)).toEqual([
      q4Plan.id,
    ]);
    expect(findGroupParentCandidates(machine.state, [child.id], '2026')).toEqual([]);
    expect(findGroupParentCandidates(machine.state, [child.id], '0619-aq4z').map((c) => c.task.id)).toEqual([
      seed.id,
    ]);
  });
});
