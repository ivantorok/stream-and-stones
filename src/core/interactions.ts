import { t, type Translator } from './i18n.js';
import { getDirectLinkedTaskIds } from './list-file.js';
import type { EngineState, QuickAddPlacement, WorkflowPhase } from './state.js';

/**
 * Canonical phase order for Tab / Shift+Tab cycling across TUI and Obsidian.
 */
export const PHASE_ORDER: readonly WorkflowPhase[] = ['dump', 'triage', 'agenda'];

/**
 * Cycles workflow phase forward (+1) or backward (-1) with wrap-around.
 */
export function cycleWorkflowPhase(current: WorkflowPhase, direction: 1 | -1): WorkflowPhase {
  const idx = PHASE_ORDER.indexOf(current);
  return PHASE_ORDER[(idx + direction + PHASE_ORDER.length) % PHASE_ORDER.length]!;
}

/**
 * Removes the trailing word (and adjacent whitespace) — shared Ctrl+w behavior.
 */
export function deleteLastWord(text: string): string {
  return text.replace(/\s*\S+\s*$/, '');
}

export interface TextCursorState {
  readonly text: string;
  readonly cursor: number;
}

export function clampCursor(text: string, cursor: number): number {
  if (!Number.isFinite(cursor)) {
    return text.length;
  }
  return Math.max(0, Math.min(text.length, Math.floor(cursor)));
}

export function insertAtCursor(text: string, cursor: number, chunk: string): TextCursorState {
  const pos = clampCursor(text, cursor);
  return {
    text: text.slice(0, pos) + chunk + text.slice(pos),
    cursor: pos + chunk.length,
  };
}

export function backspaceAtCursor(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  if (pos === 0) {
    return { text, cursor: 0 };
  }
  return {
    text: text.slice(0, pos - 1) + text.slice(pos),
    cursor: pos - 1,
  };
}

export function deleteAtCursor(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  if (pos >= text.length) {
    return { text, cursor: pos };
  }
  return {
    text: text.slice(0, pos) + text.slice(pos + 1),
    cursor: pos,
  };
}

export function deleteWordBeforeCursor(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  const before = deleteLastWord(text.slice(0, pos));
  return {
    text: before + text.slice(pos),
    cursor: before.length,
  };
}

export function deleteWordAfterCursor(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  const nextPos = moveCursorWordRight(text, pos);
  return {
    text: text.slice(0, pos) + text.slice(nextPos),
    cursor: pos,
  };
}

export function deleteToLineStart(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  return {
    text: text.slice(pos),
    cursor: 0,
  };
}

export function deleteToLineEnd(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  return {
    text: text.slice(0, pos),
    cursor: pos,
  };
}

export function moveCursorWordLeft(text: string, cursor: number): number {
  let pos = clampCursor(text, cursor);
  while (pos > 0 && /\s/.test(text[pos - 1]!)) {
    pos--;
  }
  while (pos > 0 && !/\s/.test(text[pos - 1]!)) {
    pos--;
  }
  return pos;
}

export function moveCursorWordRight(text: string, cursor: number): number {
  let pos = clampCursor(text, cursor);
  while (pos < text.length && /\s/.test(text[pos]!)) {
    pos++;
  }
  while (pos < text.length && !/\s/.test(text[pos]!)) {
    pos++;
  }
  return pos;
}

export interface VisibleInputWindow {
  readonly visible: string;
  readonly cursorOffset: number;
}

/**
 * Slices a single-line input buffer around `cursor` so rendering `visible` with a 1-cell
 * block cursor at `cursorOffset` always fits within `maxWidth` terminal columns.
 */
export function sliceVisibleInputWindow(
  text: string,
  cursor: number,
  maxWidth: number,
): VisibleInputWindow {
  const width = Math.max(3, Math.floor(maxWidth));
  const pos = clampCursor(text, cursor);
  const renderedWidth = text.length + (pos === text.length ? 1 : 0);

  if (renderedWidth <= width) {
    return { visible: text, cursorOffset: pos };
  }

  if (pos < width - 1) {
    return {
      visible: `${text.slice(0, width - 1)}…`,
      cursorOffset: pos,
    };
  }

  if (text.length - pos <= width - 2) {
    const sliceLen = pos === text.length ? Math.max(1, width - 2) : Math.max(1, width - 1);
    const start = Math.max(0, text.length - sliceLen);
    return {
      visible: `…${text.slice(start)}`,
      cursorOffset: 1 + (pos - start),
    };
  }

  const midLen = Math.max(1, width - 2);
  const start = Math.max(0, Math.min(text.length - midLen, pos - Math.floor(midLen / 2)));
  return {
    visible: `…${text.slice(start, start + midLen)}…`,
    cursorOffset: 1 + (pos - start),
  };
}

export interface SearchableTimelineSlot {
  readonly kind: 'task' | 'ghost';
  readonly task?: { readonly title: string };
}

export interface SearchableTask {
  readonly title: string;
}

/**
 * Finds indices of timeline slots matching a case-insensitive search query.
 * Matches task titles as well as `"ghost gap"` for Ghost slots.
 */
export function findTimelineSearchMatches(
  slots: readonly SearchableTimelineSlot[],
  query: string,
): number[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [];
  }
  const matches: number[] = [];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    if (slot.kind === 'task' && slot.task && slot.task.title.toLowerCase().includes(needle)) {
      matches.push(i);
    } else if (slot.kind === 'ghost' && 'ghost gap'.includes(needle)) {
      matches.push(i);
    }
  }
  return matches;
}

/**
 * Finds indices of Later tasks matching a case-insensitive search query.
 */
export function findLaterSearchMatches(
  tasks: readonly SearchableTask[],
  query: string,
): number[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [];
  }
  const matches: number[] = [];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (task && task.title.toLowerCase().includes(needle)) {
      matches.push(i);
    }
  }
  return matches;
}

/**
 * Resolves the next/previous match index with wrap-around for Vim `/` + `n`/`N` navigation.
 */
export function resolveNextSearchMatchIndex(
  matches: readonly number[],
  currentIndex: number,
  direction: 1 | -1,
  includeCurrent = false,
): number | null {
  if (matches.length === 0) {
    return null;
  }
  if (direction === 1) {
    const next = matches.find((idx) => (includeCurrent ? idx >= currentIndex : idx > currentIndex));
    return next ?? matches[0]!;
  }
  for (let i = matches.length - 1; i >= 0; i--) {
    const idx = matches[i]!;
    if (includeCurrent ? idx <= currentIndex : idx < currentIndex) {
      return idx;
    }
  }
  return matches[matches.length - 1]!;
}

export interface QuickAddContextSlot {
  readonly kind: 'task' | 'ghost';
  readonly anchored?: boolean;
  readonly task?: { readonly id: string };
}

export interface QuickAddContextInput {
  readonly phase: WorkflowPhase;
  readonly laterOpen: boolean;
  readonly selectedLaterTaskId?: string | null;
  readonly timeline: readonly QuickAddContextSlot[];
  readonly selectedIndex: number;
}

export interface QuickAddResolution {
  readonly placement: QuickAddPlacement;
  readonly promptLabel: string;
  readonly placeholder: string;
}

/**
 * Resolves the exact contextual insertion placement, TUI prompt label, and Obsidian placeholder
 * for the `a` quick-add shortcut across Later, Triage, and Agenda views.
 */
export function resolveContextualQuickAdd(
  ctx: QuickAddContextInput,
  translate: Translator = t,
): QuickAddResolution {
  if (ctx.laterOpen) {
    const afterTaskId = ctx.selectedLaterTaskId ?? null;
    return {
      placement: { target: 'later-after', afterTaskId },
      promptLabel: translate(afterTaskId ? 'quickAdd.laterBelow.label' : 'quickAdd.later.label'),
      placeholder: translate(
        afterTaskId ? 'quickAdd.laterBelow.placeholder' : 'quickAdd.later.placeholder',
      ),
    };
  }

  if (ctx.phase === 'triage') {
    return {
      placement: { target: 'triage-next' },
      promptLabel: translate('quickAdd.triageNext.label'),
      placeholder: translate('quickAdd.triageNext.placeholder'),
    };
  }

  const selected = ctx.timeline[ctx.selectedIndex];
  if (selected?.kind === 'task' && !selected.anchored && selected.task) {
    return {
      placement: { target: 'now-after', afterTaskId: selected.task.id },
      promptLabel: translate('quickAdd.belowCursor.label'),
      placeholder: translate('quickAdd.belowCursor.placeholder'),
    };
  }

  if (selected) {
    const nextLiquid = ctx.timeline
      .slice(ctx.selectedIndex + 1)
      .find((slot) => slot.kind === 'task' && !slot.anchored && slot.task !== undefined);
    return {
      placement: nextLiquid?.task
        ? { target: 'now-after', beforeTaskId: nextLiquid.task.id }
        : { target: 'now-after' },
      promptLabel: translate('quickAdd.belowCursor.label'),
      placeholder: translate('quickAdd.belowCursor.placeholder'),
    };
  }

  return {
    placement: { target: 'now-after' },
    promptLabel: translate('quickAdd.agenda.label'),
    placeholder: translate('quickAdd.agenda.placeholder'),
  };
}

/**
 * Formats a consistent status confirmation message after contextual quick-add.
 */
export function formatQuickAddStatus(
  title: string,
  placement: QuickAddPlacement,
  translate: Translator = t,
): string {
  if (placement.target === 'now-after') {
    return translate('status.addedAgenda', { title });
  }
  if (placement.target === 'later-after') {
    return translate('status.addedLater', { title });
  }
  if (placement.target === 'triage-next') {
    return translate('status.addedTriageNext', { title });
  }
  return translate('status.appendedTriage', { title });
}

/**
 * Computes the target index in `state.nowOrder` when moving a liquid task up (-1) or down (+1)
 * relative to other active liquid tasks (skipping Stones and completed tasks).
 * Returns `null` if the move is not possible (boundary, Stone, or task not found).
 */
export function getLiquidReorderTargetIndex(
  state: EngineState,
  taskId: string,
  delta: -1 | 1,
): number | null {
  const target = state.tasks[taskId];
  if (!target || target.anchored || target.status !== 'todo') {
    return null;
  }

  const liquidIndices: number[] = [];
  for (let i = 0; i < state.nowOrder.length; i++) {
    const id = state.nowOrder[i]!;
    const task = state.tasks[id];
    if (task && task.status === 'todo' && !task.anchored) {
      liquidIndices.push(i);
    }
  }

  const currentPos = liquidIndices.findIndex((idx) => state.nowOrder[idx] === taskId);
  if (currentPos === -1) {
    return null;
  }

  const nextPos = currentPos + delta;
  if (nextPos < 0 || nextPos >= liquidIndices.length) {
    return null;
  }

  return liquidIndices[nextPos]!;
}

/**
 * Returns whether a liquid task can be reordered in the given direction (`-1` up, `+1` down).
 */
export function canReorderLiquidTask(
  state: EngineState,
  taskId: string,
  delta: -1 | 1,
): boolean {
  return getLiquidReorderTargetIndex(state, taskId, delta) !== null;
}

/**
 * Returns whether a liquid task can be reordered inside a parent task's sub-agenda.
 */
export function canReorderSubAgendaLiquidTask(
  state: EngineState,
  parentTaskId: string,
  taskId: string,
  delta: -1 | 1,
): boolean {
  const parent = state.tasks[parentTaskId];
  const target = state.tasks[taskId];
  if (!parent || !target || target.anchored || target.status !== 'todo') {
    return false;
  }
  const directIds = getDirectLinkedTaskIds(parent, Object.values(state.tasks));
  const liquidIds = directIds.filter((id) => {
    const task = state.tasks[id];
    return task !== undefined && task.status === 'todo' && !task.anchored;
  });
  const currentPos = liquidIds.indexOf(taskId);
  if (currentPos === -1) {
    return false;
  }
  const nextPos = currentPos + delta;
  return nextPos >= 0 && nextPos < liquidIds.length;
}

/**
 * Formats a compact duration badge, including subtask rollup breakdown when linked todos exist.
 */
export function formatDurationBadge(
  ownDurationMinutes: number,
  rollupDurationMinutes: number,
  linkedTodoCount: number,
): string {
  if (linkedTodoCount > 0 && rollupDurationMinutes !== ownDurationMinutes) {
    return `${rollupDurationMinutes}m (${ownDurationMinutes}m + ${linkedTodoCount})`;
  }
  return `${rollupDurationMinutes}m`;
}
