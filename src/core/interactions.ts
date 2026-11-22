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
export function resolveContextualQuickAdd(ctx: QuickAddContextInput): QuickAddResolution {
  if (ctx.laterOpen) {
    const afterTaskId = ctx.selectedLaterTaskId ?? null;
    return {
      placement: { target: 'later-after', afterTaskId },
      promptLabel: afterTaskId ? 'Add below (Later)' : 'Add to Later',
      placeholder: afterTaskId ? 'Add task below selected (Later)…' : 'Add task to Later…',
    };
  }

  if (ctx.phase === 'triage') {
    return {
      placement: { target: 'triage-next' },
      promptLabel: 'Add next (Triage)',
      placeholder: 'Add next in Triage…',
    };
  }

  const selected = ctx.timeline[ctx.selectedIndex];
  if (selected?.kind === 'task' && !selected.anchored && selected.task) {
    return {
      placement: { target: 'now-after', afterTaskId: selected.task.id },
      promptLabel: 'Add below cursor',
      placeholder: 'Add task below cursor…',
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
      promptLabel: 'Add below cursor',
      placeholder: 'Add task below cursor…',
    };
  }

  return {
    placement: { target: 'now-after' },
    promptLabel: 'Add to Agenda',
    placeholder: 'Add task to Agenda…',
  };
}

/**
 * Formats a consistent status confirmation message after contextual quick-add.
 */
export function formatQuickAddStatus(title: string, placement: QuickAddPlacement): string {
  if (placement.target === 'now-after') {
    return `Added "${title}" to Agenda.`;
  }
  if (placement.target === 'later-after') {
    return `Added "${title}" to Later.`;
  }
  if (placement.target === 'triage-next') {
    return `Added "${title}" next in Triage.`;
  }
  return `Appended "${title}" to Triage.`;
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
