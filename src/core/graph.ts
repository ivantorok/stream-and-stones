import {
  isExternalTask,
  normalizeDuration,
  normalizeExternalNotePath,
  type TaskNode,
} from './types.js';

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

interface IndexedTaskEntry {
  readonly task: TaskNode;
  readonly order: number;
}

export interface TaskLinkIndex {
  readonly byId: ReadonlyMap<string, TaskNode>;
  readonly byExactExternalPath: ReadonlyMap<string, IndexedTaskEntry>;
  readonly byLowerExternalPath: ReadonlyMap<string, IndexedTaskEntry>;
  readonly byExactTitle: ReadonlyMap<string, IndexedTaskEntry>;
  readonly byLowerTitle: ReadonlyMap<string, IndexedTaskEntry>;
}

export interface IncrementalTaskLinkIndex {
  readonly index: TaskLinkIndex;
  /** Indexes a newly added task in O(1) while preserving exact `buildTaskLinkIndex` encounter-order parity. */
  add(task: TaskNode): void;
}

function normalizeExternalLinkKey(raw: string): string {
  return normalizeExternalNotePath(raw).replace(/\.md$/i, '');
}

function upsertIndexedTaskEntry(
  map: Map<string, IndexedTaskEntry>,
  key: string,
  task: TaskNode,
  order: number,
): void {
  const existing = map.get(key);
  if (!existing || (existing.task.status !== 'todo' && task.status === 'todo')) {
    map.set(key, { task, order });
  }
}

function indexSingleTask(
  task: TaskNode,
  order: number,
  byExactExternalPath: Map<string, IndexedTaskEntry>,
  byLowerExternalPath: Map<string, IndexedTaskEntry>,
  byExactTitle: Map<string, IndexedTaskEntry>,
  byLowerTitle: Map<string, IndexedTaskEntry>,
): void {
  if (isExternalTask(task) && task.externalPath) {
    const extKey = normalizeExternalLinkKey(task.externalPath);
    if (extKey.length > 0) {
      upsertIndexedTaskEntry(byExactExternalPath, extKey, task, order);
      upsertIndexedTaskEntry(byLowerExternalPath, extKey.toLowerCase(), task, order);
    }
  }
  upsertIndexedTaskEntry(byExactTitle, task.title, task, order);
  upsertIndexedTaskEntry(byLowerTitle, task.title.toLowerCase(), task, order);
}

/**
 * Builds an incrementally-updatable `TaskLinkIndex` backed by an append-only `taskMap`
 * (e.g. during Markdown digestion when new tasks are materialized into a mutable map).
 */
export function createIncrementalTaskLinkIndex(
  taskMap: ReadonlyMap<string, TaskNode>,
): IncrementalTaskLinkIndex {
  const byExactExternalPath = new Map<string, IndexedTaskEntry>();
  const byLowerExternalPath = new Map<string, IndexedTaskEntry>();
  const byExactTitle = new Map<string, IndexedTaskEntry>();
  const byLowerTitle = new Map<string, IndexedTaskEntry>();
  let order = 0;

  for (const task of taskMap.values()) {
    indexSingleTask(
      task,
      order++,
      byExactExternalPath,
      byLowerExternalPath,
      byExactTitle,
      byLowerTitle,
    );
  }

  const index: TaskLinkIndex = {
    byId: taskMap,
    byExactExternalPath,
    byLowerExternalPath,
    byExactTitle,
    byLowerTitle,
  };

  return {
    index,
    add(task: TaskNode): void {
      indexSingleTask(
        task,
        order++,
        byExactExternalPath,
        byLowerExternalPath,
        byExactTitle,
        byLowerTitle,
      );
    },
  };
}

/**
 * Builds an O(N) lookup index for `resolveLinkedTask`, avoiding O(N²) linear scans
 * when resolving external paths, title-based links, or unresolved Obsidian prose wikilinks.
 */
export function buildTaskLinkIndex(taskMap: ReadonlyMap<string, TaskNode>): TaskLinkIndex {
  return createIncrementalTaskLinkIndex(taskMap).index;
}

function pickHigherScoredCandidate(
  a: IndexedTaskEntry | undefined,
  b: IndexedTaskEntry | undefined,
): TaskNode | undefined {
  if (!a) return b?.task;
  if (!b) return a.task;
  const aTodo = a.task.status === 'todo' ? 1 : 0;
  const bTodo = b.task.status === 'todo' ? 1 : 0;
  if (aTodo !== bTodo) {
    return aTodo > bTodo ? a.task : b.task;
  }
  return a.order <= b.order ? a.task : b.task;
}

function scoreFallbackMatch(exactMatch: boolean, status: TaskNode['status']): number {
  return (exactMatch ? 2 : 0) + (status === 'todo' ? 1 : 0) + 1;
}

export function resolveLinkedTask(
  link: string,
  taskMap: ReadonlyMap<string, TaskNode>,
  linkIndex?: TaskLinkIndex,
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
  // Fallback: match external Vault paths first, then exact/case-insensitive task title
  const normalizedExtQuery = normalizeExternalLinkKey(link);
  const lowerExtQuery = normalizedExtQuery.toLowerCase();
  const trimmedLink = link.trim();
  const trimmedCandidate = candidate.trim();
  const lowerLink = trimmedLink.toLowerCase();
  const lowerCandidate = trimmedCandidate.toLowerCase();

  if (linkIndex) {
    if (normalizedExtQuery.length > 0) {
      const exactExt = linkIndex.byExactExternalPath.get(normalizedExtQuery);
      if (exactExt) {
        return exactExt.task;
      }
      const ciExt = linkIndex.byLowerExternalPath.get(lowerExtQuery);
      if (ciExt) {
        return ciExt.task;
      }
    }

    const exactA = trimmedLink.length > 0 ? linkIndex.byExactTitle.get(trimmedLink) : undefined;
    const exactB =
      trimmedCandidate.length > 0 && trimmedCandidate !== trimmedLink
        ? linkIndex.byExactTitle.get(trimmedCandidate)
        : undefined;
    const exactMatch = pickHigherScoredCandidate(exactA, exactB);
    if (exactMatch) {
      return exactMatch;
    }

    const ciA = lowerLink.length > 0 ? linkIndex.byLowerTitle.get(lowerLink) : undefined;
    const ciB =
      lowerCandidate.length > 0 && lowerCandidate !== lowerLink
        ? linkIndex.byLowerTitle.get(lowerCandidate)
        : undefined;
    return pickHigherScoredCandidate(ciA, ciB);
  }

  if (normalizedExtQuery.length > 0 || lowerLink.length > 0 || lowerCandidate.length > 0) {
    let bestExtTask: TaskNode | undefined;
    let bestExtScore = 0;
    let bestTitleTask: TaskNode | undefined;
    let bestTitleScore = 0;
    for (const task of taskMap.values()) {
      if (normalizedExtQuery.length > 0 && isExternalTask(task) && task.externalPath) {
        const extKey = normalizeExternalLinkKey(task.externalPath);
        if (extKey.length > 0) {
          const exactExtMatch = extKey === normalizedExtQuery;
          const ciExtMatch = extKey.toLowerCase() === lowerExtQuery;
          if (exactExtMatch || ciExtMatch) {
            const extScore = scoreFallbackMatch(exactExtMatch, task.status);
            if (extScore > bestExtScore) {
              bestExtScore = extScore;
              bestExtTask = task;
              if (bestExtScore === 4) {
                return bestExtTask;
              }
            }
          }
        }
      }

      const exactMatch =
        task.title === trimmedLink ||
        (trimmedCandidate.length > 0 && task.title === trimmedCandidate);
      const lowerTitle = task.title.toLowerCase();
      const ciMatch =
        lowerTitle === lowerLink || (lowerCandidate.length > 0 && lowerTitle === lowerCandidate);
      if (!exactMatch && !ciMatch) {
        continue;
      }
      const score = scoreFallbackMatch(exactMatch, task.status);
      if (score > bestTitleScore) {
        bestTitleScore = score;
        bestTitleTask = task;
      }
    }
    if (bestExtTask) {
      return bestExtTask;
    }
    if (bestTitleTask) {
      return bestTitleTask;
    }
  }
  return undefined;
}

/**
 * Single-pass queue-based BFS rollup calculator returning total rollup duration,
 * reachable `todo` descendant IDs, and linked subtask count with full cycle protection.
 *
 * When `excludeIds` is supplied (e.g. an enclosing Sub-Agenda parent ID), those IDs are
 * pre-marked visited so cyclic back-edges do not double-count the enclosing parent's minutes,
 * while `rootId`'s own duration is still included.
 */
export function calculateRollupSummary(
  rootId: string,
  tasks: TaskCollection,
  linkIndex?: TaskLinkIndex,
  excludeIds?: Iterable<string>,
): RollupSummary {
  const taskMap = toTaskMap(tasks);
  const root = taskMap.get(rootId);
  if (!root) {
    return { rollupMinutes: 0, linkedTodoCount: 0, descendants: [] };
  }

  let total = normalizeDuration(root.duration);
  const visited = new Set<string>([root.id]);
  if (excludeIds) {
    for (const excludedId of excludeIds) {
      visited.add(excludedId);
    }
  }
  const descendants: string[] = [];
  const queue: string[] = [...root.links];
  let activeIndex = linkIndex;

  let head = 0;
  while (head < queue.length) {
    const rawLink = queue[head++]!;
    if (!activeIndex && !taskMap.has(rawLink)) {
      activeIndex = buildTaskLinkIndex(taskMap);
    }
    const node = resolveLinkedTask(rawLink, taskMap, activeIndex);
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

/**
 * Collects every task ID reachable from `startIds` (inclusive of `startIds` themselves)
 * in a single O(V + E) multi-source BFS across all resolved links regardless of task status.
 *
 * A candidate `parentId` would introduce a cycle with at least one `childId` in `startIds`
 * iff `collectReachableTaskIds(startIds, tasks, linkIndex).has(parentId)` is `true`.
 */
export function collectReachableTaskIds(
  startIds: Iterable<string>,
  tasks: TaskCollection,
  linkIndex?: TaskLinkIndex,
): Set<string> {
  const taskMap = toTaskMap(tasks);
  const visited = new Set<string>();
  const queue: string[] = [];

  for (const startId of startIds) {
    if (visited.has(startId)) {
      continue;
    }
    visited.add(startId);
    const startTask = taskMap.get(startId);
    if (startTask && startTask.links.length > 0) {
      for (const link of startTask.links) {
        queue.push(link);
      }
    }
  }

  let activeIndex = linkIndex;
  let head = 0;
  while (head < queue.length) {
    const rawLink = queue[head++]!;
    if (!activeIndex && !taskMap.has(rawLink)) {
      activeIndex = buildTaskLinkIndex(taskMap);
    }
    const node = resolveLinkedTask(rawLink, taskMap, activeIndex);
    if (!node || visited.has(node.id)) {
      continue;
    }
    visited.add(node.id);
    for (const nextLink of node.links) {
      queue.push(nextLink);
    }
  }

  return visited;
}

/**
 * Collects every candidate child task ID `c` (inclusive of `parentId` itself) for which linking
 * `c` under `parentId` would introduce a cycle (`wouldCreateTaskCycle(parentId, c, tasks, linkIndex) === true`),
 * in a single O(V + E) reverse-BFS pass across all resolved links regardless of task status.
 */
export function collectCycleCreatingChildIds(
  parentId: string,
  tasks: TaskCollection,
  linkIndex?: TaskLinkIndex,
): Set<string> {
  const blocked = new Set<string>([parentId]);
  const taskMap = toTaskMap(tasks);
  if (taskMap.size === 0) {
    return blocked;
  }

  let activeIndex = linkIndex;
  const reverseEdges = new Map<string, string[]>();
  for (const task of taskMap.values()) {
    if (task.links.length === 0) {
      continue;
    }
    for (const rawLink of task.links) {
      if (!activeIndex && !taskMap.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(taskMap);
      }
      const target = resolveLinkedTask(rawLink, taskMap, activeIndex);
      if (!target) {
        continue;
      }
      let parents = reverseEdges.get(target.id);
      if (!parents) {
        parents = [];
        reverseEdges.set(target.id, parents);
      }
      parents.push(task.id);
    }
  }

  const queue: string[] = [parentId];
  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++]!;
    const incoming = reverseEdges.get(currentId);
    if (!incoming) {
      continue;
    }
    for (const ancestorId of incoming) {
      if (!blocked.has(ancestorId)) {
        blocked.add(ancestorId);
        queue.push(ancestorId);
      }
    }
  }

  return blocked;
}

/**
 * Returns `true` if linking `childId` as a direct subtask of `parentId` would introduce
 * a cycle (including self-links `parentId === childId` or indirect chains `child -> ... -> parent`).
 * Traverses all resolved links regardless of task status (`todo` or `done`) because link
 * structure is independent of completion state.
 */
export function wouldCreateTaskCycle(
  parentId: string,
  childId: string,
  tasks: TaskCollection,
  linkIndex?: TaskLinkIndex,
): boolean {
  if (parentId === childId) {
    return true;
  }
  const taskMap = toTaskMap(tasks);
  const child = taskMap.get(childId);
  if (!child || child.links.length === 0) {
    return false;
  }

  const visited = new Set<string>([child.id]);
  const queue: string[] = [...child.links];
  let activeIndex = linkIndex;
  let head = 0;

  while (head < queue.length) {
    const rawLink = queue[head++]!;
    if (!activeIndex && !taskMap.has(rawLink)) {
      activeIndex = buildTaskLinkIndex(taskMap);
    }
    const node = resolveLinkedTask(rawLink, taskMap, activeIndex);
    if (!node) {
      continue;
    }
    if (node.id === parentId) {
      return true;
    }
    if (visited.has(node.id)) {
      continue;
    }
    visited.add(node.id);
    for (const nextLink of node.links) {
      queue.push(nextLink);
    }
  }

  return false;
}
