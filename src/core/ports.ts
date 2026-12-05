import { buildTaskLinkIndex, resolveLinkedTask, toTaskMap } from './graph.js';
import type { EngineState, WorkflowPhase } from './state.js';
import { cloneTaskNode, isExternalTask, type TaskNode, type TaskStatus } from './types.js';

export interface ExternalTaskMeta {
  readonly id: string;
  readonly externalPath: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly anchored: boolean;
  readonly due?: string;
  readonly completedAt?: string;
  readonly duration: number;
}

export interface WorkspaceMeta {
  readonly version: 1;
  readonly phase: WorkflowPhase;
  readonly triageQueue: readonly string[];
  readonly nowOrder: readonly string[];
  readonly laterOrder: readonly string[];
  readonly externalTasks?: readonly ExternalTaskMeta[];
}

export interface LoadTasksResult {
  readonly tasks: TaskNode[];
  readonly warnings: string[];
}

/**
 * Hexagonal output port for task & workspace persistence.
 * Implementations (e.g., Node File IO adapter or Obsidian Vault adapter) live outside `src/core/`.
 */
export interface TaskRepository {
  loadTasks(): Promise<LoadTasksResult>;
  saveTask(task: TaskNode): Promise<void>;
  deleteTask?(taskId: string): Promise<void>;
  loadWorkspaceMeta(): Promise<WorkspaceMeta | null>;
  saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void>;
  loadAgendaHistory?(): Promise<string | null>;
  saveAgendaHistory?(markdown: string): Promise<void>;
}

function isValidPhase(value: unknown): value is WorkflowPhase {
  return value === 'dump' || value === 'triage' || value === 'agenda';
}

/**
 * Reconciles flat Markdown TaskNodes loaded from storage with optional persisted WorkspaceMeta.
 *
 * Rules:
 * - Preserves persisted orderings for IDs that still exist on disk.
 * - Drops stale IDs that no longer exist on disk.
 * - Ensures every task ID appears in at most one bucket (`nowOrder`, `laterOrder`, `triageQueue`).
 * - Any newly discovered `todo` Markdown task not referenced in `meta` is queued in `triageQueue`
 *   (or if no `meta` exists at all, all discovered `todo` tasks start in `nowOrder` if there are
 *   existing tasks and we want immediate agenda visibility, or wait: putting unindexed `todo` tasks
 *   into `triageQueue` when `meta` exists and into `triageQueue` when starting fresh lets the user
 *   triage newly dropped-in `.md` files cleanly).
 */
export function reconcileEngineState(
  tasks: readonly TaskNode[],
  meta?: WorkspaceMeta | null,
): EngineState {
  const taskRecord: Record<string, TaskNode> = {};
  for (const task of tasks) {
    if (!(task.id in taskRecord)) {
      taskRecord[task.id] = cloneTaskNode(task);
    }
  }
  if (meta?.externalTasks) {
    for (const ext of meta.externalTasks) {
      if (!(ext.id in taskRecord)) {
        taskRecord[ext.id] = {
          id: ext.id,
          title: ext.title,
          status: ext.status,
          anchored: ext.anchored,
          ...(ext.due !== undefined ? { due: ext.due } : {}),
          ...(ext.completedAt !== undefined ? { completedAt: ext.completedAt } : {}),
          duration: ext.duration,
          links: [],
          externalPath: ext.externalPath,
          readOnly: true,
        };
      }
    }
  }

  const assigned = new Set<string>();
  const nowOrder: string[] = [];
  const laterOrder: string[] = [];
  const triageQueue: string[] = [];

  if (meta) {
    for (const id of meta.nowOrder) {
      const task = taskRecord[id];
      if (task && !assigned.has(id)) {
        nowOrder.push(id);
        assigned.add(id);
      }
    }
    for (const id of meta.laterOrder) {
      const task = taskRecord[id];
      if (task && task.status === 'todo' && !assigned.has(id)) {
        laterOrder.push(id);
        assigned.add(id);
      }
    }
    for (const id of meta.triageQueue) {
      const task = taskRecord[id];
      if (task && task.status === 'todo' && !assigned.has(id)) {
        triageQueue.push(id);
        assigned.add(id);
      }
    }
  }

  let phase: WorkflowPhase;
  if (meta && isValidPhase(meta.phase)) {
    phase = meta.phase;
    if (phase === 'triage' && triageQueue.length === 0) {
      phase = nowOrder.length > 0 || laterOrder.length > 0 ? 'agenda' : 'dump';
    }
  } else if (nowOrder.length > 0) {
    phase = 'agenda';
  } else if (triageQueue.length > 0) {
    phase = 'triage';
  } else {
    phase = 'dump';
  }

  return {
    phase,
    tasks: taskRecord,
    triageQueue,
    nowOrder,
    laterOrder,
  };
}

export function extractWorkspaceMeta(state: EngineState): WorkspaceMeta {
  const activeIds = new Set<string>([
    ...state.triageQueue,
    ...state.nowOrder,
    ...state.laterOrder,
  ]);
  const allExternalIds = new Set<string>();
  for (const task of Object.values(state.tasks)) {
    if (isExternalTask(task) && task.externalPath) {
      allExternalIds.add(task.id);
    }
  }
  // Preserve read-only external tasks linked inside managed Sub-Agendas even when they
  // are not in root `nowOrder` / `laterOrder` / `triageQueue`.
  if (allExternalIds.size > 0) {
    let taskMap: ReadonlyMap<string, TaskNode> | null = null;
    let linkIndex: ReturnType<typeof buildTaskLinkIndex> | null = null;
    for (const task of Object.values(state.tasks)) {
      if (isExternalTask(task) || task.links.length === 0) {
        continue;
      }
      for (const rawLink of task.links) {
        if (allExternalIds.has(rawLink)) {
          activeIds.add(rawLink);
          continue;
        }
        if (!taskMap) {
          taskMap = toTaskMap(Object.values(state.tasks));
          linkIndex = buildTaskLinkIndex(taskMap);
        }
        const resolved = resolveLinkedTask(rawLink, taskMap, linkIndex!);
        if (resolved && allExternalIds.has(resolved.id)) {
          activeIds.add(resolved.id);
        }
      }
    }
  }
  const externalTasks: ExternalTaskMeta[] = [];
  for (const id of activeIds) {
    const task = state.tasks[id];
    if (task && isExternalTask(task) && task.externalPath) {
      externalTasks.push({
        id: task.id,
        externalPath: task.externalPath,
        title: task.title,
        status: task.status,
        anchored: task.anchored,
        ...(task.due !== undefined ? { due: task.due } : {}),
        ...(task.status === 'done' && task.completedAt !== undefined
          ? { completedAt: task.completedAt }
          : {}),
        duration: task.duration,
      });
    }
  }
  return {
    version: 1,
    phase: state.phase,
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
    ...(externalTasks.length > 0 ? { externalTasks } : {}),
  };
}

/**
 * Compares two EngineStates and returns all TaskNodes that were added or modified in `next`.
 */
export function diffModifiedTasks(prev: EngineState, next: EngineState): TaskNode[] {
  const modified: TaskNode[] = [];

  for (const [id, nextTask] of Object.entries(next.tasks)) {
    const prevTask = prev.tasks[id];
    if (!prevTask || !areTasksEqual(prevTask, nextTask)) {
      modified.push(nextTask);
    }
  }

  return modified;
}

/**
 * Returns task IDs that existed in `prev` but were removed in `next` (e.g. after Undo of a capture).
 */
export function diffRemovedTaskIds(prev: EngineState, next: EngineState): string[] {
  const removed: string[] = [];
  for (const id of Object.keys(prev.tasks)) {
    if (!(id in next.tasks)) {
      removed.push(id);
    }
  }
  return removed;
}

export function areTasksEqual(a: TaskNode, b: TaskNode): boolean {
  const aExtra = a.extraFrontmatter ?? [];
  const bExtra = b.extraFrontmatter ?? [];
  if (
    a.id !== b.id ||
    a.title !== b.title ||
    a.status !== b.status ||
    a.anchored !== b.anchored ||
    a.due !== b.due ||
    a.completedAt !== b.completedAt ||
    a.duration !== b.duration ||
    a.body !== b.body ||
    a.externalPath !== b.externalPath ||
    Boolean(a.readOnly) !== Boolean(b.readOnly) ||
    a.links.length !== b.links.length ||
    aExtra.length !== bExtra.length
  ) {
    return false;
  }
  for (let i = 0; i < a.links.length; i++) {
    if (a.links[i] !== b.links[i]) {
      return false;
    }
  }
  for (let i = 0; i < aExtra.length; i++) {
    if (aExtra[i] !== bExtra[i]) {
      return false;
    }
  }
  return true;
}
