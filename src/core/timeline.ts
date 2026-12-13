import {
  buildTaskLinkIndex,
  calculateRollupSummary,
  toTaskMap,
  type TaskCollection,
  type TaskLinkIndex,
} from './graph.js';
import { createTranslator, t, type Translator } from './i18n.js';
import { formatDuration } from './interactions.js';
import { formatHHMM, parseTimestampInTimeZone, type TimeFormatOptions } from './time.js';
import type { GhostSlot, TaskNode, TaskSlot, TimelineSlot } from './types.js';

const MS_PER_MINUTE = 60_000;

interface ResolvedStone {
  task: TaskNode;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  linkedTodoCount: number;
}

interface PinnedDoneEntry {
  task: TaskNode;
  completedMs: number;
  index: number;
  linkedTodoCount: number;
}

function floorToMinuteMs(ms: number): number {
  return Math.floor(ms / MS_PER_MINUTE) * MS_PER_MINUTE;
}

function createPinnedDoneSlot(pinned: PinnedDoneEntry): TaskSlot {
  // Align pinned done slot time to the timeline's 1-minute resolution so sub-minute seconds on
  // completedAt never invert same-minute index tie-breaks or ping-pong across minute rollovers.
  const minuteMs = floorToMinuteMs(pinned.completedMs);
  return createTaskSlot(pinned.task, minuteMs, minuteMs, 0, pinned.linkedTodoCount);
}

function mergePinnedDoneSlots(
  slots: TimelineSlot[],
  pinnedDone: PinnedDoneEntry[],
  taskIndexMap: ReadonlyMap<string, number>,
): TimelineSlot[] {
  if (pinnedDone.length === 0) {
    return slots;
  }

  const sortedPinned = [...pinnedDone].sort((a, b) =>
    a.completedMs !== b.completedMs ? a.completedMs - b.completedMs : a.index - b.index,
  );

  const merged: TimelineSlot[] = [];
  let pIdx = 0;

  for (const slot of slots) {
    const slotStartMinuteMs = floorToMinuteMs(slot.start.getTime());
    const slotTaskIdx =
      slot.kind === 'task' ? (taskIndexMap.get(slot.task.id) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;

    while (pIdx < sortedPinned.length) {
      const pinned = sortedPinned[pIdx]!;
      const pinnedMinuteMs = floorToMinuteMs(pinned.completedMs);
      if (
        pinnedMinuteMs < slotStartMinuteMs ||
        (pinnedMinuteMs === slotStartMinuteMs && pinned.index < slotTaskIdx)
      ) {
        merged.push(createPinnedDoneSlot(pinned));
        pIdx++;
      } else {
        break;
      }
    }
    merged.push(slot);
  }

  while (pIdx < sortedPinned.length) {
    const pinned = sortedPinned[pIdx]!;
    merged.push(createPinnedDoneSlot(pinned));
    pIdx++;
  }

  return merged;
}

interface LiquidEntry {
  task: TaskNode;
  durationMinutes: number;
  linkedTodoCount: number;
  priorStoneCount: number;
}

function parseStoneDueMs(task: TaskNode, timeOptions?: TimeFormatOptions): number {
  if (!task.due) {
    throw new Error(`Anchored task "${task.id}" is missing a required "due" timestamp.`);
  }
  const parsed = parseTimestampInTimeZone(task.due, timeOptions);
  if (Number.isNaN(parsed)) {
    throw new Error(`Anchored task "${task.id}" has an invalid "due" timestamp: "${task.due}".`);
  }
  return parsed;
}

function createTaskSlot(
  task: TaskNode,
  startMs: number,
  endMs: number,
  durationMinutes: number,
  linkedTodoCount: number,
): TaskSlot {
  return {
    kind: 'task',
    task,
    start: new Date(startMs),
    end: new Date(endMs),
    durationMinutes,
    anchored: task.anchored,
    linkedTodoCount,
  };
}

function createGhostSlot(
  startMs: number,
  endMs: number,
  beforeStoneTaskId: string,
  beforeLiquidTaskId?: string,
): GhostSlot {
  const durationMinutes = Math.round((endMs - startMs) / MS_PER_MINUTE);
  const slot: GhostSlot = {
    kind: 'ghost',
    start: new Date(startMs),
    end: new Date(endMs),
    durationMinutes,
    beforeStoneTaskId,
  };
  if (beforeLiquidTaskId !== undefined) {
    slot.beforeLiquidTaskId = beforeLiquidTaskId;
  }
  return slot;
}

/**
 * Calculates the deterministic Stream & Stones timeline.
 *
 * Rules:
 * 1. Present-time primacy: `currentTime` pushes every item forward, including overdue stones.
 * 2. Stone-stone collisions: stones push later overlapping stones forward; liquid tasks never push stones.
 * 3. Strict ordering: liquid tasks never overtake each other (no Tetris jumping).
 * 4. Full jump & Ghost slots: if a liquid task's rollup duration does not fit before the next stone,
 *    it jumps completely past the stone, leaving an ephemeral Ghost slot for the gap.
 */
export function calculateTimeline(
  tasks: readonly TaskNode[],
  currentTime: Date,
  taskLookup?: TaskCollection,
  timeOptions?: TimeFormatOptions,
  precomputedLinkIndex?: TaskLinkIndex,
  excludeRollupTaskIds?: Iterable<string>,
): TimelineSlot[] {
  const nowMs = currentTime.getTime();
  if (Number.isNaN(nowMs)) {
    throw new Error('Invalid currentTime provided to calculateTimeline.');
  }

  const lookupMap = toTaskMap(taskLookup ?? tasks);
  const excludedRollupSet: ReadonlySet<string> | undefined = excludeRollupTaskIds
    ? excludeRollupTaskIds instanceof Set
      ? excludeRollupTaskIds
      : new Set(excludeRollupTaskIds)
    : undefined;

  // 1. Collect active (todo) stones and sort chronologically (preserving input order on ties).
  //    Completed tasks (status === 'done') remain visible in the Agenda timeline with their
  //    effective timeline duration collapsed to 0 minutes (preserving their saved & rollup durations).
  //    A completed Stone (anchored && status === 'done') no longer acts as a future blocking barrier
  //    (it never forces liquid tasks to jump over it or emits a Ghost gap before a finished task).
  const rawStones: Array<{ task: TaskNode; dueMs: number; index: number }> = [];
  const liquidTasks: LiquidEntry[] = [];
  const pinnedDoneTasks: PinnedDoneEntry[] = [];
  const taskIndexMap = new Map<string, number>();
  let linkIndex: TaskLinkIndex | undefined = precomputedLinkIndex;
  const getLinkIndex = (): TaskLinkIndex => {
    if (!linkIndex) {
      linkIndex = buildTaskLinkIndex(lookupMap);
    }
    return linkIndex;
  };

  const currentPriorStoneIds: string[] = [];
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i]!;
    taskIndexMap.set(task.id, i);
    const isDone = task.status === 'done';
    if (task.anchored && !isDone) {
      rawStones.push({ task, dueMs: parseStoneDueMs(task, timeOptions), index: i });
      currentPriorStoneIds.push(task.id);
    } else {
      if (task.anchored) {
        parseStoneDueMs(task, timeOptions);
      }
      const summary = calculateRollupSummary(
        task.id,
        lookupMap,
        task.links.length > 0 ? getLinkIndex() : undefined,
        excludedRollupSet,
      );
      if (isDone && task.completedAt) {
        const completedMs = parseTimestampInTimeZone(task.completedAt, timeOptions);
        if (!Number.isNaN(completedMs)) {
          pinnedDoneTasks.push({
            task,
            completedMs,
            index: i,
            linkedTodoCount: summary.linkedTodoCount,
          });
          continue;
        }
      }
      liquidTasks.push({
        task,
        durationMinutes: isDone ? 0 : summary.rollupMinutes,
        linkedTodoCount: summary.linkedTodoCount,
        priorStoneCount: currentPriorStoneIds.length,
      });
    }
  }

  rawStones.sort((a, b) => (a.dueMs !== b.dueMs ? a.dueMs - b.dueMs : a.index - b.index));

  // 2. Push stones by now() and resolve stone-stone collisions
  const resolvedStones: ResolvedStone[] = [];
  const resolvedStoneMap = new Map<string, ResolvedStone>();
  let stoneCursorMs = nowMs;

  for (const entry of rawStones) {
    const isDone = entry.task.status === 'done';
    const summary = calculateRollupSummary(
      entry.task.id,
      lookupMap,
      entry.task.links.length > 0 ? getLinkIndex() : undefined,
      excludedRollupSet,
    );
    const durationMinutes = isDone ? 0 : summary.rollupMinutes;
    const startMs = Math.max(entry.dueMs, stoneCursorMs);
    const endMs = startMs + durationMinutes * MS_PER_MINUTE;
    const resolved: ResolvedStone = {
      task: entry.task,
      startMs,
      endMs,
      durationMinutes,
      linkedTodoCount: summary.linkedTodoCount,
    };
    resolvedStones.push(resolved);
    resolvedStoneMap.set(entry.task.id, resolved);
    stoneCursorMs = endMs;
  }

  // Prefix-max of resolved endMs across active stones in input order so each liquid task's
  // prior-stone lower bound is O(1) instead of O(S).
  const priorStoneMaxEndMs = new Array<number>(currentPriorStoneIds.length + 1);
  priorStoneMaxEndMs[0] = nowMs;
  for (let k = 0; k < currentPriorStoneIds.length; k++) {
    const stone = resolvedStoneMap.get(currentPriorStoneIds[k]!);
    priorStoneMaxEndMs[k + 1] = Math.max(priorStoneMaxEndMs[k]!, stone ? stone.endMs : nowMs);
  }

  // 3. Stream liquid tasks strictly in order with full stone-jumping and Ghost generation
  const slots: TimelineSlot[] = [];
  let cursorMs = nowMs;
  let stoneIdx = 0;

  for (const liquid of liquidTasks) {
    const liquidDurationMs = liquid.durationMinutes * MS_PER_MINUTE;
    const minStartMs = priorStoneMaxEndMs[liquid.priorStoneCount]!;

    while (stoneIdx < resolvedStones.length) {
      const stone = resolvedStones[stoneIdx]!;

      if (cursorMs >= stone.startMs) {
        slots.push(
          createTaskSlot(
            stone.task,
            stone.startMs,
            stone.endMs,
            stone.durationMinutes,
            stone.linkedTodoCount,
          ),
        );
        cursorMs = stone.endMs;
        stoneIdx++;
        continue;
      }

      const gapMs = stone.startMs - cursorMs;
      if (liquidDurationMs <= gapMs && minStartMs <= cursorMs) {
        break;
      }

      // Liquid task does not fit in the gap (or is constrained to flow after this stone):
      // emit Ghost (if >= 1 rounded minute), then emit Stone, and jump past it
      if (Math.round(gapMs / MS_PER_MINUTE) > 0) {
        slots.push(createGhostSlot(cursorMs, stone.startMs, stone.task.id, liquid.task.id));
      }
      slots.push(
        createTaskSlot(
          stone.task,
          stone.startMs,
          stone.endMs,
          stone.durationMinutes,
          stone.linkedTodoCount,
        ),
      );
      cursorMs = stone.endMs;
      stoneIdx++;
    }

    if (cursorMs < minStartMs) {
      cursorMs = minStartMs;
    }

    const endMs = cursorMs + liquidDurationMs;
    slots.push(
      createTaskSlot(
        liquid.task,
        cursorMs,
        endMs,
        liquid.durationMinutes,
        liquid.linkedTodoCount,
      ),
    );
    cursorMs = endMs;
  }

  // 4. Close any remaining stones and preceding gaps
  while (stoneIdx < resolvedStones.length) {
    const stone = resolvedStones[stoneIdx]!;
    if (cursorMs < stone.startMs && Math.round((stone.startMs - cursorMs) / MS_PER_MINUTE) > 0) {
      slots.push(createGhostSlot(cursorMs, stone.startMs, stone.task.id));
    }
    slots.push(
      createTaskSlot(
        stone.task,
        stone.startMs,
        stone.endMs,
        stone.durationMinutes,
        stone.linkedTodoCount,
      ),
    );
    cursorMs = stone.endMs;
    stoneIdx++;
  }

  return mergePinnedDoneSlots(slots, pinnedDoneTasks, taskIndexMap);
}

export interface FormatTimelineOptions extends TimeFormatOptions {
  readonly translate?: Translator;
}

/**
 * Formats a timeline into a deterministic human-readable text representation.
 */
export function formatTimeline(
  slots: readonly TimelineSlot[],
  options?: FormatTimelineOptions,
): string {
  const translate =
    options?.translate ??
    (options?.locale ? createTranslator(undefined, options.locale) : t);
  const taskTag = translate('timeline.taskTag');
  const doneTag = translate('timeline.doneTag');
  const stoneLabel = translate('timeline.stoneTag');
  const ghostTag = translate('timeline.ghostTag');
  const ghostLabel = translate('timeline.ghostLabel');

  return slots
    .map((slot) => {
      const range = `${formatHHMM(slot.start, options)} - ${formatHHMM(slot.end, options)}`;
      if (slot.kind === 'ghost') {
        return `${range} ${ghostTag} ${ghostLabel} (${formatDuration(slot.durationMinutes)})`;
      }
      const primaryTag = slot.task.status === 'done' ? doneTag : taskTag;
      const stoneTag = slot.anchored ? ` ${stoneLabel}` : '';
      return `${range} ${primaryTag}${stoneTag} ${slot.task.title} (${formatDuration(slot.durationMinutes)})`;
    })
    .join('\n');
}
