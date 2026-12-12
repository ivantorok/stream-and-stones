import { getDirectLinkedTaskIds } from './list-file.js';
import {
  buildTaskLinkIndex,
  toTaskMap,
  type TaskCollection,
  type TaskLinkIndex,
} from './graph.js';
import { calculateTimeline } from './timeline.js';
import type { TimeFormatOptions } from './time.js';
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
}

export function buildRootRowKey(taskId: string): string {
  return `task:${taskId}`;
}

export function buildChildRowKey(parentId: string, taskId: string): string {
  return `sub:${parentId}>${taskId}`;
}

function hasPotentialLinks(task: TaskNode): boolean {
  return task.links.length > 0 || (task.body !== undefined && task.body.length > 0);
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
  let sharedLinkIndex: TaskLinkIndex | undefined;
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
    const childSlots = calculateTimeline(
      children,
      childStart,
      taskMap,
      options.timeOptions,
      getLinkIndex(),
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
