import type { EngineState, WorkflowPhase } from './state.js';
import { cloneTaskNode, type TaskNode } from './types.js';

export interface WorkspaceMeta {
  readonly version: 1;
  readonly phase: WorkflowPhase;
  readonly triageQueue: readonly string[];
  readonly nowOrder: readonly string[];
  readonly laterOrder: readonly string[];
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

  const assigned = new Set<string>();
  const nowOrder: string[] = [];
  const laterOrder: string[] = [];
  const triageQueue: string[] = [];

  if (meta) {
    for (const id of meta.nowOrder) {
      const task = taskRecord[id];
      if (task && task.status === 'todo' && !assigned.has(id)) {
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

  // Deterministically order any unindexed tasks by ID (which begins with YYYY-MM-DD-HHmm)
  const unindexed = Object.values(taskRecord)
    .filter((t) => !assigned.has(t.id) && t.status === 'todo')
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const task of unindexed) {
    triageQueue.push(task.id);
    assigned.add(task.id);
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
  return {
    version: 1,
    phase: state.phase,
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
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
    a.duration !== b.duration ||
    a.body !== b.body ||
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
