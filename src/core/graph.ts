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
  const taskMap = toTaskMap(tasks);
  const root = taskMap.get(rootId);
  if (!root) {
    return 0;
  }

  let total = normalizeDuration(root.duration);
  const visited = new Set<string>([root.id]);
  const queue: string[] = [];

  for (const link of root.links) {
    if (!visited.has(link)) {
      queue.push(link);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++]!;
    if (visited.has(currentId)) {
      continue;
    }
    visited.add(currentId);

    const node = taskMap.get(currentId);
    if (!node) {
      continue;
    }

    if (node.status !== 'todo') {
      continue;
    }

    total += normalizeDuration(node.duration);

    for (const nextLink of node.links) {
      if (!visited.has(nextLink)) {
        queue.push(nextLink);
      }
    }
  }

  return total;
}

/**
 * Returns the deduplicated list of reachable `todo` descendant IDs for a given root task.
 */
export function getReachableTodoDescendants(
  rootId: string,
  tasks: TaskCollection,
): string[] {
  const taskMap = toTaskMap(tasks);
  const root = taskMap.get(rootId);
  if (!root) {
    return [];
  }

  const visited = new Set<string>([root.id]);
  const descendants: string[] = [];
  const queue: string[] = [...root.links];

  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++]!;
    if (visited.has(currentId)) {
      continue;
    }
    visited.add(currentId);

    const node = taskMap.get(currentId);
    if (!node || node.status !== 'todo') {
      continue;
    }

    descendants.push(node.id);
    for (const nextLink of node.links) {
      if (!visited.has(nextLink)) {
        queue.push(nextLink);
      }
    }
  }

  return descendants;
}
