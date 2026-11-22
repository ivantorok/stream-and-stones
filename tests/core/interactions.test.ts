import { describe, expect, it } from 'vitest';
import {
  backspaceAtCursor,
  canReorderLiquidTask,
  CoreStateMachine,
  cycleWorkflowPhase,
  deleteAtCursor,
  deleteLastWord,
  deleteToLineEnd,
  deleteToLineStart,
  deleteWordAfterCursor,
  deleteWordBeforeCursor,
  findLaterSearchMatches,
  findTimelineSearchMatches,
  formatDurationBadge,
  formatQuickAddStatus,
  getLiquidReorderTargetIndex,
  insertAtCursor,
  moveCursorWordLeft,
  moveCursorWordRight,
  resolveContextualQuickAdd,
  resolveNextSearchMatchIndex,
  sliceVisibleInputWindow,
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
    expect(getLiquidReorderTargetIndex(machine.state, a.id, 1)).toBe(2);
    expect(getLiquidReorderTargetIndex(machine.state, stone.id, 1)).toBeNull();
    expect(getLiquidReorderTargetIndex(machine.state, b.id, -1)).toBe(0);

    expect(formatDurationBadge(30, 30, 0)).toBe('30m');
    expect(formatDurationBadge(20, 50, 2)).toBe('50m (20m + 2)');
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
  });
});
