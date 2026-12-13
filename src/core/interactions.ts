import { fuzzyScore } from './fuzzy.js';
import {
  buildTaskLinkIndex,
  collectReachableTaskIds,
  toTaskMap,
  type TaskLinkIndex,
} from './graph.js';
import { t, type Translator } from './i18n.js';
import { getDirectLinkedTaskIds } from './list-file.js';
import type { EngineState, QuickAddPlacement, WorkflowPhase } from './state.js';
import { isValidIsoTimestamp } from './time.js';
import { isExternalTask, type TaskNode } from './types.js';

const hasOwn = Object.prototype.hasOwnProperty;

function getOwnTask(
  tasks: Readonly<Record<string, TaskNode>>,
  taskId: string,
): TaskNode | undefined {
  return hasOwn.call(tasks, taskId) ? tasks[taskId] : undefined;
}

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

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Returns the terminal display cell width (0, 1, or 2) of a Unicode code point
 * without external dependencies (pure TypeScript).
 */
export function codePointDisplayWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  // Combining diacritical marks, variation selectors, and zero-width joiners
  if (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  ) {
    return 0;
  }
  // East Asian Wide / Fullwidth & standard wide Emoji blocks
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x231a ||
    cp === 0x231b ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x23e9 && cp <= 0x23ec) ||
    cp === 0x23f0 ||
    cp === 0x23f3 ||
    (cp >= 0x25fd && cp <= 0x25fe) ||
    cp === 0x2614 ||
    cp === 0x2615 ||
    (cp >= 0x2648 && cp <= 0x2653) ||
    cp === 0x267f ||
    cp === 0x2693 ||
    cp === 0x26a1 ||
    cp === 0x26aa ||
    cp === 0x26ab ||
    cp === 0x26bd ||
    cp === 0x26be ||
    cp === 0x26c4 ||
    cp === 0x26c5 ||
    cp === 0x26ce ||
    cp === 0x26d4 ||
    cp === 0x26ea ||
    cp === 0x26f2 ||
    cp === 0x26f3 ||
    cp === 0x26f5 ||
    cp === 0x26fa ||
    cp === 0x26fd ||
    cp === 0x2705 ||
    cp === 0x270a ||
    cp === 0x270b ||
    cp === 0x2728 ||
    cp === 0x274c ||
    cp === 0x274e ||
    (cp >= 0x2753 && cp <= 0x2755) ||
    cp === 0x2757 ||
    (cp >= 0x2795 && cp <= 0x2797) ||
    cp === 0x27b0 ||
    cp === 0x27bf ||
    cp === 0x2b1b ||
    cp === 0x2b1c ||
    cp === 0x2b50 ||
    cp === 0x2b55 ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97c) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f680 && cp <= 0x1f6ff) ||
    (cp >= 0x1f900 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function stringDisplayWidth(text: string): number {
  let width = 0;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    width += codePointDisplayWidth(cp);
    i += cp > 0xffff ? 2 : 1;
  }
  return width;
}

export function clampCursor(text: string, cursor: number): number {
  if (!Number.isFinite(cursor)) {
    return text.length;
  }
  let pos = Math.max(0, Math.min(text.length, Math.floor(cursor)));
  // Never leave cursor stranded mid-UTF-16-surrogate-pair
  if (
    pos > 0 &&
    pos < text.length &&
    isLowSurrogate(text.charCodeAt(pos)) &&
    isHighSurrogate(text.charCodeAt(pos - 1))
  ) {
    pos--;
  }
  return pos;
}

export function stepCursorLeft(text: string, cursor: number): number {
  const pos = clampCursor(text, cursor);
  if (pos === 0) {
    return 0;
  }
  if (
    pos >= 2 &&
    isLowSurrogate(text.charCodeAt(pos - 1)) &&
    isHighSurrogate(text.charCodeAt(pos - 2))
  ) {
    return pos - 2;
  }
  return pos - 1;
}

export function stepCursorRight(text: string, cursor: number): number {
  const pos = clampCursor(text, cursor);
  if (pos >= text.length) {
    return text.length;
  }
  if (
    pos + 1 < text.length &&
    isHighSurrogate(text.charCodeAt(pos)) &&
    isLowSurrogate(text.charCodeAt(pos + 1))
  ) {
    return pos + 2;
  }
  return pos + 1;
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
  const prev = stepCursorLeft(text, pos);
  return {
    text: text.slice(0, prev) + text.slice(pos),
    cursor: prev,
  };
}

export function deleteAtCursor(text: string, cursor: number): TextCursorState {
  const pos = clampCursor(text, cursor);
  if (pos >= text.length) {
    return { text, cursor: pos };
  }
  const next = stepCursorRight(text, pos);
  return {
    text: text.slice(0, pos) + text.slice(next),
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
  const width = Number.isNaN(maxWidth)
    ? 3
    : Number.isFinite(maxWidth)
      ? Math.max(3, Math.floor(maxWidth))
      : Number.POSITIVE_INFINITY;
  const pos = clampCursor(text, cursor);

  // Split into Unicode codepoint atoms so surrogate pairs are never split and wide CJK/emoji widths stay bounded
  const atoms: Array<{ start: number; end: number; width: number }> = [];
  let totalWidth = 0;
  let cursorAtomIdx = 0;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    const w = codePointDisplayWidth(cp);
    if (i < pos) {
      cursorAtomIdx = atoms.length + 1;
    }
    atoms.push({ start: i, end: i + len, width: w });
    totalWidth += w;
    i += len;
  }
  if (pos === 0) {
    cursorAtomIdx = 0;
  } else if (pos >= text.length) {
    cursorAtomIdx = atoms.length;
  }

  const trailingCursorCell = pos === text.length ? 1 : 0;
  if (totalWidth + trailingCursorCell <= width) {
    return { visible: text, cursorOffset: pos };
  }

  // Compute display width before cursor and from cursor to end
  let widthBeforeCursor = 0;
  for (let i = 0; i < cursorAtomIdx; i++) {
    widthBeforeCursor += atoms[i]!.width;
  }
  const cursorCellWidth =
    cursorAtomIdx < atoms.length ? Math.max(1, atoms[cursorAtomIdx]!.width) : 1;
  const widthFromCursor = totalWidth - widthBeforeCursor;

  // Case 1: Cursor fits near start (show prefix + trailing `…`)
  if (widthBeforeCursor + cursorCellWidth <= width - 1) {
    let used = 0;
    let endIdx = 0;
    while (endIdx < atoms.length && used + atoms[endIdx]!.width <= width - 1) {
      used += atoms[endIdx]!.width;
      endIdx++;
    }
    const sliceEnd = endIdx > 0 ? atoms[endIdx - 1]!.end : 0;
    return {
      visible: `${text.slice(0, sliceEnd)}…`,
      cursorOffset: pos,
    };
  }

  // Case 2: Cursor fits near end (show leading `…` + suffix)
  if (widthFromCursor + trailingCursorCell <= width - 1) {
    const budget = width - 1 - trailingCursorCell;
    let used = 0;
    let startIdx = atoms.length;
    while (startIdx > 0 && used + atoms[startIdx - 1]!.width <= budget) {
      startIdx--;
      used += atoms[startIdx]!.width;
    }
    const sliceStart = startIdx < atoms.length ? atoms[startIdx]!.start : text.length;
    return {
      visible: `…${text.slice(sliceStart)}`,
      cursorOffset: 1 + (pos - sliceStart),
    };
  }

  // Case 3: Middle slice (`…` + centered atoms around cursor + `…`)
  const hasRoomForBothEllipses = width - 2 >= cursorCellWidth;
  const midBudget = hasRoomForBothEllipses ? width - 2 : Math.max(cursorCellWidth, width - 1);
  let leftIdx = cursorAtomIdx;
  let rightIdx = cursorAtomIdx < atoms.length ? cursorAtomIdx + 1 : cursorAtomIdx;
  let used = cursorAtomIdx < atoms.length ? atoms[cursorAtomIdx]!.width : 0;
  const targetLeftBudget = Math.floor((midBudget - used) / 2);
  let leftUsed = 0;
  while (leftIdx > 0 && leftUsed + atoms[leftIdx - 1]!.width <= targetLeftBudget) {
    leftIdx--;
    leftUsed += atoms[leftIdx]!.width;
    used += atoms[leftIdx]!.width;
  }
  while (rightIdx < atoms.length && used + atoms[rightIdx]!.width <= midBudget) {
    used += atoms[rightIdx]!.width;
    rightIdx++;
  }
  while (leftIdx > 0 && used + atoms[leftIdx - 1]!.width <= midBudget) {
    leftIdx--;
    used += atoms[leftIdx]!.width;
  }
  const sliceStart = leftIdx < atoms.length ? atoms[leftIdx]!.start : text.length;
  const sliceEnd = rightIdx > 0 ? atoms[rightIdx - 1]!.end : sliceStart;
  const trailingEllipsis = hasRoomForBothEllipses ? '…' : '';
  return {
    visible: `…${text.slice(sliceStart, sliceEnd)}${trailingEllipsis}`,
    cursorOffset: 1 + (pos - sliceStart),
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
 * Returns true when a completed (`done`) task carries a valid `completedAt` timestamp
 * and is therefore pinned chronologically on the timeline (independent of `nowOrder`).
 */
export function isPinnedDoneTask(
  task: Pick<TaskNode, 'status' | 'completedAt'> | undefined,
): boolean {
  return (
    Boolean(task) &&
    task!.status === 'done' &&
    Boolean(task!.completedAt) &&
    isValidIsoTimestamp(task!.completedAt!)
  );
}

/**
 * Computes the target index in `state.nowOrder` when moving a liquid task up (-1) or down (+1)
 * in the Agenda (including moving across Stone boundaries while skipping pinned `done` tasks).
 * Returns `null` if the move is not possible (boundary, Stone, pinned `done`, or task not found).
 */
export function getLiquidReorderTargetIndex(
  state: EngineState,
  taskId: string,
  delta: -1 | 1,
): number | null {
  const target = getOwnTask(state.tasks, taskId);
  if (!target || target.anchored || isPinnedDoneTask(target)) {
    return null;
  }

  const currentIdx = state.nowOrder.indexOf(taskId);
  if (currentIdx === -1) {
    return null;
  }

  let targetIdx = currentIdx + delta;
  while (targetIdx >= 0 && targetIdx < state.nowOrder.length) {
    const neighbor = getOwnTask(state.tasks, state.nowOrder[targetIdx]!);
    if (!isPinnedDoneTask(neighbor)) {
      return targetIdx;
    }
    targetIdx += delta;
  }

  return null;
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
 * Computes the signed step count (`-1`, `-2`, … or `+1`, `+2`, …) required to move a liquid
 * subtask one visible position up or down inside `parentTaskId`'s sub-agenda while skipping
 * pinned completed (`done` + `completedAt`) subtasks.
 */
export function getSubAgendaLiquidReorderSteps(
  state: EngineState,
  parentTaskId: string,
  taskId: string,
  delta: -1 | 1,
  precomputedDirectIds?: readonly string[],
): number | null {
  const parent = getOwnTask(state.tasks, parentTaskId);
  const target = getOwnTask(state.tasks, taskId);
  if (!parent || !target || target.anchored || isPinnedDoneTask(target)) {
    return null;
  }
  const directIds =
    precomputedDirectIds ??
    getDirectLinkedTaskIds(parent, Object.values(state.tasks), {
      includeDone: true,
    });
  const currentPos = directIds.indexOf(taskId);
  if (currentPos === -1) {
    return null;
  }
  let nextPos = currentPos + delta;
  while (nextPos >= 0 && nextPos < directIds.length) {
    const neighbor = getOwnTask(state.tasks, directIds[nextPos]!);
    if (!isPinnedDoneTask(neighbor)) {
      return nextPos - currentPos;
    }
    nextPos += delta;
  }
  return null;
}

/**
 * Returns whether a liquid task can be reordered inside a parent task's sub-agenda.
 */
export function canReorderSubAgendaLiquidTask(
  state: EngineState,
  parentTaskId: string,
  taskId: string,
  delta: -1 | 1,
  precomputedDirectIds?: readonly string[],
): boolean {
  return (
    getSubAgendaLiquidReorderSteps(state, parentTaskId, taskId, delta, precomputedDirectIds) !==
    null
  );
}

export interface TimelineDropSlotDescriptor {
  readonly kind: 'task' | 'ghost';
  readonly taskId?: string;
  readonly anchored?: boolean;
  readonly done?: boolean;
}

/**
 * Computes the target `nowOrder` index when a liquid task is dropped before
 * `dropBeforeSlotIndex` (`0 .. timelineSlots.length`) in the visible timeline.
 * Respects active Stone boundaries (so dragging across a Stone places the task
 * before or after that Stone in `nowOrder`) and ignores pinned `done` slots.
 * Returns `null` when the drop would be a no-op or the task is not in `nowOrder`.
 */
export function computeLiquidDropTargetIndex(
  timelineSlots: readonly TimelineDropSlotDescriptor[],
  nowOrder: readonly string[],
  draggedTaskId: string,
  dropBeforeSlotIndex: number,
): number | null {
  const currentIdx = nowOrder.indexOf(draggedTaskId);
  if (currentIdx === -1 || Number.isNaN(dropBeforeSlotIndex)) {
    return null;
  }

  const clampedDrop = Math.max(0, Math.min(Math.floor(dropBeforeSlotIndex), timelineSlots.length));
  const remainingNow = nowOrder.filter((id) => id !== draggedTaskId);
  const remainingSet = new Set(remainingNow);

  const isAnchorable = (
    slot: TimelineDropSlotDescriptor,
  ): slot is TimelineDropSlotDescriptor & { readonly taskId: string } =>
    slot.kind === 'task' &&
    !slot.done &&
    Boolean(slot.taskId) &&
    slot.taskId !== draggedTaskId &&
    remainingSet.has(slot.taskId!);

  let minIdxAfterPriorStones = 0;
  for (let i = 0; i < clampedDrop; i++) {
    const slot = timelineSlots[i]!;
    if (slot.anchored && isAnchorable(slot)) {
      const stoneIdx = remainingNow.indexOf(slot.taskId);
      if (stoneIdx !== -1 && stoneIdx + 1 > minIdxAfterPriorStones) {
        minIdxAfterPriorStones = stoneIdx + 1;
      }
    }
  }

  let maxIdxBeforeLaterStones = remainingNow.length;
  for (let i = clampedDrop; i < timelineSlots.length; i++) {
    const slot = timelineSlots[i]!;
    if (slot.anchored && isAnchorable(slot)) {
      const stoneIdx = remainingNow.indexOf(slot.taskId);
      if (stoneIdx !== -1 && stoneIdx < maxIdxBeforeLaterStones) {
        maxIdxBeforeLaterStones = stoneIdx;
      }
    }
  }

  let nextAnchorId: string | null = null;
  let minLaterLiquidIdx = remainingNow.length;
  for (let i = clampedDrop; i < timelineSlots.length; i++) {
    const slot = timelineSlots[i]!;
    if (isAnchorable(slot)) {
      if (nextAnchorId === null) {
        nextAnchorId = slot.taskId;
      }
      if (!slot.anchored) {
        const idx = remainingNow.indexOf(slot.taskId);
        if (idx !== -1 && idx < minLaterLiquidIdx) {
          minLaterLiquidIdx = idx;
        }
      }
    }
  }

  let prevAnchorId: string | null = null;
  for (let i = clampedDrop - 1; i >= 0; i--) {
    const slot = timelineSlots[i]!;
    if (isAnchorable(slot)) {
      prevAnchorId = slot.taskId;
      break;
    }
  }

  let targetIdx = currentIdx;
  if (nextAnchorId !== null) {
    targetIdx = Math.min(remainingNow.indexOf(nextAnchorId), minLaterLiquidIdx);
  } else if (prevAnchorId !== null) {
    targetIdx = remainingNow.indexOf(prevAnchorId) + 1;
  }

  if (minIdxAfterPriorStones <= maxIdxBeforeLaterStones) {
    targetIdx = Math.max(minIdxAfterPriorStones, Math.min(maxIdxBeforeLaterStones, targetIdx));
  } else {
    targetIdx = Math.max(minIdxAfterPriorStones, targetIdx);
  }

  const clampedTarget = Math.max(0, Math.min(targetIdx, nowOrder.length - 1));
  return clampedTarget === currentIdx ? null : clampedTarget;
}

/**
 * Computes the signed step count (`negative` = up, `positive` = down) needed to move
 * a liquid subtask to `dropBeforeSlotIndex` inside a sub-agenda timeline.
 */
export function computeSubAgendaLiquidDropSteps(
  timelineSlots: readonly TimelineDropSlotDescriptor[],
  directTaskIds: readonly string[],
  draggedTaskId: string,
  dropBeforeSlotIndex: number,
): number {
  const currentIdx = directTaskIds.indexOf(draggedTaskId);
  if (currentIdx === -1) {
    return 0;
  }
  const targetIdx = computeLiquidDropTargetIndex(
    timelineSlots,
    directTaskIds,
    draggedTaskId,
    dropBeforeSlotIndex,
  );
  if (targetIdx === null) {
    return 0;
  }
  return targetIdx - currentIdx;
}

export type ArrangeCardDropZone = 'before' | 'into' | 'after';

/**
 * Classifies a pointer `clientY` over a card bounding box in Arrange mode:
 * - When `allowGroupInto` is true, the top/bottom 25% edges (capped at 16px) reorder before/after,
 *   while the middle zone targets grouping the dragged task(s) into that card's sub-agenda.
 * - When `allowGroupInto` is false (e.g. Ghost slot, external note, or cycle), falls back to 50/50 reorder.
 */
export function computeArrangeCardDropZone(
  clientY: number,
  rectTop: number,
  rectHeight: number,
  allowGroupInto: boolean,
): ArrangeCardDropZone {
  if (!Number.isFinite(rectHeight) || rectHeight <= 0) {
    return 'before';
  }
  if (!allowGroupInto) {
    return clientY < rectTop + rectHeight / 2 ? 'before' : 'after';
  }
  const edgeZone = Math.min(16, rectHeight * 0.25);
  if (clientY < rectTop + edgeZone) {
    return 'before';
  }
  if (clientY > rectTop + rectHeight - edgeZone) {
    return 'after';
  }
  return 'into';
}

export interface GroupParentCandidate {
  readonly task: TaskNode;
  readonly score: number;
  readonly inCurrentAgenda: boolean;
  readonly inAgenda: boolean;
  readonly inTriage: boolean;
  readonly inLater: boolean;
}

/**
 * Returns valid existing parent task candidates for grouping `childTaskIds` into a sub-agenda:
 * - Excludes all `childTaskIds`, `sourceParentId`, read-only external notes, and any candidate
 *   that would introduce a cycle.
 * - Prioritizes sibling tasks in the current visible Agenda/sub-agenda first, then workspace tasks.
 */
export function findGroupParentCandidates(
  state: EngineState,
  childTaskIds: readonly string[],
  query: string,
  options?: {
    readonly sourceParentId?: string | null;
    readonly limit?: number;
    readonly taskMap?: ReadonlyMap<string, TaskNode>;
    readonly linkIndex?: TaskLinkIndex;
  },
): GroupParentCandidate[] {
  const q = query.trim().toLowerCase();
  const rawLimit = options?.limit;
  const limit =
    rawLimit === undefined || Number.isNaN(rawLimit)
      ? 20
      : !Number.isFinite(rawLimit)
        ? rawLimit > 0
          ? Number.POSITIVE_INFINITY
          : 0
        : Math.max(0, Math.floor(rawLimit));
  const sourceParentId = options?.sourceParentId ?? null;
  const taskMap = options?.taskMap ?? toTaskMap(Object.values(state.tasks));

  const validChildIds = childTaskIds.filter((id) => taskMap.has(id));
  const anyChildHasLinks = validChildIds.some((id) => (taskMap.get(id)?.links.length ?? 0) > 0);
  const sourceParent = sourceParentId
    ? (taskMap.get(sourceParentId) ?? getOwnTask(state.tasks, sourceParentId))
    : undefined;
  const sourceParentHasLinks = Boolean(
    sourceParent &&
      (sourceParent.links.length > 0 ||
        (sourceParent.body !== undefined && sourceParent.body.length > 0)),
  );
  let sharedLinkIndex: TaskLinkIndex | undefined = options?.linkIndex;
  if (!sharedLinkIndex && sourceParentHasLinks) {
    sharedLinkIndex = buildTaskLinkIndex(taskMap);
  }

  // Single O(V + E) multi-source BFS computes every cycle-creating parent candidate at once
  // (replaces O(V * |children| * (V + E)) per-candidate cycle checks on every keystroke).
  const excluded = anyChildHasLinks
    ? collectReachableTaskIds(validChildIds, taskMap, sharedLinkIndex)
    : new Set<string>(validChildIds);
  if (sourceParentId) {
    excluded.add(sourceParentId);
  }

  const nowSet = new Set(state.nowOrder);
  const triageSet = new Set(state.triageQueue);
  const laterSet = new Set(state.laterOrder);

  let currentOrder: readonly string[];
  if (sourceParentId) {
    currentOrder =
      sourceParent && sourceParentHasLinks
        ? getDirectLinkedTaskIds(sourceParent, taskMap, {
            includeDone: true,
            linkIndex: sharedLinkIndex,
          })
        : [];
  } else {
    currentOrder = state.nowOrder;
  }
  const currentPosMap = new Map<string, number>();
  for (let i = 0; i < currentOrder.length; i++) {
    currentPosMap.set(currentOrder[i]!, i);
  }

  const results: Array<GroupParentCandidate & { readonly currentPos: number }> = [];

  for (const task of taskMap.values()) {
    if (excluded.has(task.id) || isExternalTask(task)) {
      continue;
    }

    const currentPos = currentPosMap.get(task.id) ?? Number.MAX_SAFE_INTEGER;
    const inCurrentAgenda = currentPos !== Number.MAX_SAFE_INTEGER;

    if (!q) {
      results.push({
        task,
        score: inCurrentAgenda ? 100 : 0,
        inCurrentAgenda,
        inAgenda: nowSet.has(task.id),
        inTriage: triageSet.has(task.id),
        inLater: laterSet.has(task.id),
        currentPos,
      });
      continue;
    }

    const titleScore = fuzzyScore(task.title, q);
    const idScore = fuzzyScore(task.id, q);
    if (titleScore.matches || idScore.matches) {
      const base = Math.max(titleScore.score * 1.2, idScore.score);
      const localBoost = inCurrentAgenda ? 120 : 0;
      results.push({
        task,
        score: Math.round(base + localBoost),
        inCurrentAgenda,
        inAgenda: nowSet.has(task.id),
        inTriage: triageSet.has(task.id),
        inLater: laterSet.has(task.id),
        currentPos,
      });
    }
  }

  results.sort((a, b) => {
    if (!q) {
      if (a.inCurrentAgenda !== b.inCurrentAgenda) {
        return a.inCurrentAgenda ? -1 : 1;
      }
      if (a.task.status !== b.task.status) {
        return a.task.status === 'todo' ? -1 : 1;
      }
      if (a.inCurrentAgenda && b.inCurrentAgenda && a.currentPos !== b.currentPos) {
        return a.currentPos - b.currentPos;
      }
      return a.task.title.localeCompare(b.task.title);
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.inCurrentAgenda !== b.inCurrentAgenda) {
      return a.inCurrentAgenda ? -1 : 1;
    }
    if (a.task.status !== b.task.status) {
      return a.task.status === 'todo' ? -1 : 1;
    }
    return a.task.title.localeCompare(b.task.title);
  });

  return results.slice(0, limit).map(({ currentPos: _pos, ...rest }) => rest);
}

/**
 * Formats a duration in minutes into a human-friendly compact string.
 * Minutes up until 60 display as minutes (e.g. 5m, 30m, 60m).
 * Anything above 60 displays as hours and minutes (e.g. 90m -> "1h 30m", 240m -> "4h").
 */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return '0m';
  }
  const rounded = Math.round(minutes);
  if (rounded <= 60) {
    return `${rounded}m`;
  }
  const hours = Math.floor(rounded / 60);
  const remainingMinutes = rounded % 60;
  if (remainingMinutes === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${remainingMinutes}m`;
}

/**
 * Formats a compact duration badge, including subtask rollup breakdown when linked todos exist.
 */
export function formatDurationBadge(
  ownDurationMinutes: number,
  rollupDurationMinutes: number,
  linkedTodoCount: number,
): string {
  if (!Number.isFinite(rollupDurationMinutes) || Math.round(rollupDurationMinutes) <= 0) {
    return '';
  }
  const safeOwn = Math.round(
    Math.max(0, Number.isFinite(ownDurationMinutes) ? ownDurationMinutes : 0),
  );
  const safeLinked = Number.isFinite(linkedTodoCount)
    ? Math.max(0, Math.floor(linkedTodoCount))
    : 0;
  if (safeLinked > 0 && Math.round(rollupDurationMinutes) !== safeOwn) {
    if (safeOwn === 0) {
      return `${formatDuration(rollupDurationMinutes)} (${safeLinked} ${safeLinked === 1 ? 'link' : 'links'})`;
    }
    return `${formatDuration(rollupDurationMinutes)} (${formatDuration(safeOwn)} + ${safeLinked})`;
  }
  return formatDuration(rollupDurationMinutes);
}
