import { normalizeDuration, type TaskNode } from './types.js';

export type TaskCollection = ReadonlyMap<string, TaskNode> | readonly TaskNode[];

export function toTaskMap(tasks: TaskCollection): ReadonlyMap<string, TaskNode> {
  if (tasks instanceof Map) {
    return tasks;
  }
  const map = new Map<string, TaskNode>();
  for (const task of tasks as readonly TaskNode[]) {
    map.set(task.id, task);
  }
  return map;
}

export interface RollupSummary {
  readonly rollupMinutes: number;
  readonly linkedTodoCount: number;
  readonly descendants: readonly string[];
}

export function resolveLinkedTask(
  link: string,
  taskMap: ReadonlyMap<string, TaskNode>,
): TaskNode | undefined {
  const direct = taskMap.get(link);
  if (direct) {
    return direct;
  }
  let candidate = link.trim();
  const slashIdx = candidate.lastIndexOf('/');
  if (slashIdx !== -1) {
    candidate = candidate.slice(slashIdx + 1);
  }
  if (candidate.toLowerCase().endsWith('.md')) {
    candidate = candidate.slice(0, -3);
  }
  if (candidate.length > 0 && candidate !== link) {
    const byStrippedId = taskMap.get(candidate);
    if (byStrippedId) {
      return byStrippedId;
    }
  }
  // Fallback: match by exact task title, preferring exact case and active 'todo' tasks
  const trimmedLink = link.trim();
  const trimmedCandidate = candidate.trim();
  const lowerLink = trimmedLink.toLowerCase();
  const lowerCandidate = trimmedCandidate.toLowerCase();
  if (lowerLink.length > 0 || lowerCandidate.length > 0) {
    let bestTask: TaskNode | undefined;
    let bestScore = 0;
    for (const task of taskMap.values()) {
      const exactMatch =
        task.title === trimmedLink ||
        (trimmedCandidate.length > 0 && task.title === trimmedCandidate);
      const lowerTitle = task.title.toLowerCase();
      const ciMatch =
        lowerTitle === lowerLink || (lowerCandidate.length > 0 && lowerTitle === lowerCandidate);
      if (!exactMatch && !ciMatch) {
        continue;
      }
      const score = (exactMatch ? 2 : 0) + (task.status === 'todo' ? 1 : 0) + 1;
      if (score > bestScore) {
        bestScore = score;
        bestTask = task;
        if (bestScore === 4) {
          return bestTask;
        }
      }
    }
    if (bestTask) {
      return bestTask;
    }
  }
  return undefined;
}

/**
 * Single-pass queue-based BFS rollup calculator returning total rollup duration,
 * reachable `todo` descendant IDs, and linked subtask count with full cycle protection.
 */
export function calculateRollupSummary(
  rootId: string,
  tasks: TaskCollection,
): RollupSummary {
  const taskMap = toTaskMap(tasks);
  const root = taskMap.get(rootId);
  if (!root) {
    return { rollupMinutes: 0, linkedTodoCount: 0, descendants: [] };
  }

  let total = normalizeDuration(root.duration);
  const visited = new Set<string>([root.id]);
  const descendants: string[] = [];
  const queue: string[] = [...root.links];

  let head = 0;
  while (head < queue.length) {
    const rawLink = queue[head++]!;
    const node = resolveLinkedTask(rawLink, taskMap);
    if (!node) {
      continue;
    }
    if (visited.has(node.id)) {
      continue;
    }
    visited.add(node.id);

    if (node.status !== 'todo') {
      continue;
    }

    total += normalizeDuration(node.duration);
    descendants.push(node.id);

    for (const nextLink of node.links) {
      queue.push(nextLink);
    }
  }

  return {
    rollupMinutes: total,
    linkedTodoCount: descendants.length,
    descendants,
  };
}

/**
 * Queue-based BFS rollup duration calculator.
 *
 * Rules (Checkpoint v1, Section 2.3):
 * - Dynamically calculated; never persisted.
 * - Uses a queue and a `visited` set to safely prevent cyclic references and double-counting.
 * - Adds only reachable descendants with `status === 'todo'` to the root's own duration.
 */
export function calculateRollupDuration(
  rootId: string,
  tasks: TaskCollection,
): number {
  return calculateRollupSummary(rootId, tasks).rollupMinutes;
}

/**
 * Returns the deduplicated list of reachable `todo` descendant IDs for a given root task.
 */
export function getReachableTodoDescendants(
  rootId: string,
  tasks: TaskCollection,
): string[] {
  return [...calculateRollupSummary(rootId, tasks).descendants];
}
