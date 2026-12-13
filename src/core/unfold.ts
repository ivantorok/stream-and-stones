import { getDirectLinkedTaskIds } from './list-file.js';
import {
  buildTaskLinkIndex,
  toTaskMap,
  type TaskCollection,
  type TaskLinkIndex,
} from './graph.js';
import { calculateTimeline } from './timeline.js';
import { formatDuration } from './interactions.js';
import { formatHHMM, type TimeFormatOptions } from './time.js';
import { normalizeDuration, type TaskNode, type TimelineSlot } from './types.js';

const MS_PER_MINUTE = 60_000;

/**
 * One visible Agenda row: a root slot, or a shallow (depth 1) inline child of an unfolded parent.
 */
export interface UnfoldedAgendaRow {
  /** Instance-scoped key: `task:<id>` for root rows, `sub:<parentId>><id>` for inline children. */
  readonly rowKey: string;
  /** Parent task ID for inline children; `null` for root rows. */
  readonly containerParentId: string | null;
  readonly depth: 0 | 1;
  readonly slot: TimelineSlot;
  /** True when a root task row has at least one linked subtask that could be unfolded. */
  readonly expandable: boolean;
  /** True when a root task row is currently unfolded. */
  readonly expanded: boolean;
}

export interface ProjectUnfoldedAgendaOptions {
  readonly timeOptions?: TimeFormatOptions;
  /** Optional pre-built `TaskLinkIndex` to share across repeated projections on the same state. */
  readonly linkIndex?: TaskLinkIndex;
  /** Optional enclosing ancestor task IDs to exclude from child rollup traversals on cyclic graphs. */
  readonly excludeIds?: Iterable<string>;
}

export function buildRootRowKey(taskId: string): string {
  return `task:${taskId}`;
}

export function buildChildRowKey(parentId: string, taskId: string): string {
  return `sub:${parentId}>${taskId}`;
}

function hasPotentialLinks(task: TaskNode): boolean {
  return task.links.length > 0 || (task.body !== undefined && task.body.includes('['));
}

/**
 * Pure view projection for in-place Sub-Agenda disclosure (`I003`, Option B/C foundation).
 *
 * - Root slots are returned unchanged and in the same order (envelope-invariant: unfolding never
 *   shifts root start/end times or Ghost gaps).
 * - Each unfolded root task row is followed by its direct linked subtasks, laid out by
 *   `calculateTimeline` starting at `parentSlot.start + parent own duration`.
 * - Depth is capped at 1; self-links are ignored, while a child that also appears at root receives
 *   an instance-scoped child row key (`sub:<parentId>><id>`) to avoid key collisions.
 * - Shares at most one lazily-built `TaskLinkIndex` across all parents and nested `calculateTimeline`
 *   calls (strict `O(V + E)`), with zero disk IO and zero input mutation.
 */
export function projectUnfoldedAgenda(
  rootSlots: readonly TimelineSlot[],
  tasks: TaskCollection,
  unfoldedTaskIds: ReadonlySet<string>,
  options: ProjectUnfoldedAgendaOptions = {},
): UnfoldedAgendaRow[] {
  const taskMap = toTaskMap(tasks);
  let sharedLinkIndex: TaskLinkIndex | undefined = options.linkIndex;
  const getLinkIndex = (): TaskLinkIndex => {
    if (!sharedLinkIndex) {
      sharedLinkIndex = buildTaskLinkIndex(taskMap);
    }
    return sharedLinkIndex;
  };
  const rows: UnfoldedAgendaRow[] = [];

  for (const slot of rootSlots) {
    if (slot.kind === 'ghost') {
      rows.push({
        rowKey: `ghost:${slot.beforeStoneTaskId}:${slot.start.getTime()}`,
        containerParentId: null,
        depth: 0,
        slot,
        expandable: false,
        expanded: false,
      });
      continue;
    }

    const parent = slot.task;
    const childIds = hasPotentialLinks(parent)
      ? getDirectLinkedTaskIds(parent, taskMap, { includeDone: true, linkIndex: getLinkIndex() })
      : [];
    const expanded = childIds.length > 0 && unfoldedTaskIds.has(parent.id);
    rows.push({
      rowKey: buildRootRowKey(parent.id),
      containerParentId: null,
      depth: 0,
      slot,
      expandable: childIds.length > 0,
      expanded,
    });
    if (!expanded) {
      continue;
    }

    const children: TaskNode[] = [];
    for (const id of childIds) {
      const child = taskMap.get(id);
      if (child) {
        children.push(child);
      }
    }
    const ownMinutes = parent.status === 'todo' ? normalizeDuration(parent.duration) : 0;
    const childStart = new Date(slot.start.getTime() + ownMinutes * MS_PER_MINUTE);
    const childExcludeIds = options.excludeIds
      ? new Set<string>(options.excludeIds)
      : new Set<string>();
    childExcludeIds.add(parent.id);
    const childSlots = calculateTimeline(
      children,
      childStart,
      taskMap,
      options.timeOptions,
      getLinkIndex(),
      childExcludeIds,
    );
    for (const childSlot of childSlots) {
      rows.push({
        rowKey:
          childSlot.kind === 'task'
            ? buildChildRowKey(parent.id, childSlot.task.id)
            : `sub:${parent.id}>ghost:${childSlot.beforeStoneTaskId}:${childSlot.start.getTime()}`,
        containerParentId: parent.id,
        depth: 1,
        slot: childSlot,
        expandable: false,
        expanded: false,
      });
    }
  }

  return rows;
}

export interface SubAgendaPreviewItem {
  readonly taskId: string;
  readonly title: string;
  readonly startFormatted: string;
  readonly durationFormatted: string;
  readonly isDone: boolean;
}

export interface SubAgendaPreview {
  readonly items: readonly SubAgendaPreviewItem[];
  readonly totalCount: number;
  readonly hiddenMoreCount: number;
}

export interface BuildSubAgendaPreviewOptions {
  readonly timeOptions?: TimeFormatOptions;
  readonly hideDone?: boolean;
  readonly maxItems?: number;
  /** Optional pre-built `TaskLinkIndex` to reuse in hot UI loops (selection/tick updates). */
  readonly linkIndex?: TaskLinkIndex;
  /** Optional enclosing ancestor task IDs to exclude from child rollup traversals on cyclic graphs. */
  readonly excludeIds?: Iterable<string>;
}

const DEFAULT_SUB_AGENDA_PREVIEW_LIMIT = 3;

/**
 * Pure, read-only timed preview of a single Agenda task slot's direct linked subtasks
 * (`I003` foundation shared by TUI and Obsidian Task Inspectors).
 *
 * - Returns `null` when the task has no resolvable direct subtasks (or all are hidden via
 *   `hideDone`), or if a child Stone has a malformed/unscheduled timestamp.
 * - Never mutates inputs or performs disk IO.
 */
export function buildSubAgendaPreview(
  slot: Extract<TimelineSlot, { kind: 'task' }>,
  tasks: TaskCollection,
  options: BuildSubAgendaPreviewOptions = {},
): SubAgendaPreview | null {
  if (!hasPotentialLinks(slot.task)) {
    return null;
  }
  let projected: UnfoldedAgendaRow[];
  try {
    projected = projectUnfoldedAgenda([slot], tasks, new Set([slot.task.id]), {
      timeOptions: options.timeOptions,
      linkIndex: options.linkIndex,
      excludeIds: options.excludeIds,
    });
  } catch {
    return null;
  }
  const hideDone = Boolean(options.hideDone);
  const children = projected.filter(
    (row) =>
      row.depth === 1 &&
      row.slot.kind === 'task' &&
      (!hideDone || row.slot.task.status !== 'done'),
  );
  if (children.length === 0) {
    return null;
  }
  const rawLimit = options.maxItems;
  const maxItems =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.floor(rawLimit)
      : DEFAULT_SUB_AGENDA_PREVIEW_LIMIT;
  const items: SubAgendaPreviewItem[] = children.slice(0, maxItems).map((row) => {
    const child = row.slot as Extract<TimelineSlot, { kind: 'task' }>;
    return {
      taskId: child.task.id,
      title: child.task.title,
      startFormatted: formatHHMM(child.start, options.timeOptions),
      durationFormatted: formatDuration(child.durationMinutes),
      isDone: child.task.status === 'done',
    };
  });
  return {
    items,
    totalCount: children.length,
    hiddenMoreCount: Math.max(0, children.length - items.length),
  };
}
