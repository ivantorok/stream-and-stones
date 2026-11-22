import {
  exportAgendaMarkdown as buildAgendaExportMarkdown,
  extractSingleLayerLinkedTaskIds,
  type ExportAgendaOptions,
  type ExtractSingleLayerOptions,
  type SingleLayerLinkResult,
} from './list-file.js';
import { extractWikilinks } from './parser.js';
import {
  areTasksEqual,
  extractWorkspaceMeta,
  reconcileEngineState,
  type WorkspaceMeta,
} from './ports.js';
import { formatLocalIsoDateTime } from './time.js';
import { calculateTimeline } from './timeline.js';
import {
  cloneTaskNode,
  DEFAULT_DURATION_MINUTES,
  generateTaskId,
  stepDurationDown,
  stepDurationUp,
  type GhostSlot,
  type TaskNode,
  type TimelineSlot,
} from './types.js';

export const DEFAULT_MAX_HISTORY_SIZE = 100;

export type WorkflowPhase = 'dump' | 'triage' | 'agenda';

/**
 * Target location for contextual quick-add insertion (`a`):
 * - `triage-next`: immediately after the active Triage card (next in line, or index 0 if empty)
 * - `triage-end`: end of the Triage queue (Phase 1 Brain Dump default)
 * - `now-after`: directly below `afterTaskId` (or immediately before `beforeTaskId`, or end of `nowOrder`)
 * - `later-after`: directly below `afterTaskId` (or end of `laterOrder`)
 */
export type QuickAddPlacement =
  | { readonly target: 'triage-next' }
  | { readonly target: 'triage-end' }
  | {
      readonly target: 'now-after';
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
    }
  | { readonly target: 'later-after'; readonly afterTaskId?: string | null };

export interface EngineState {
  readonly phase: WorkflowPhase;
  readonly tasks: Readonly<Record<string, TaskNode>>;
  /** IDs freshly captured in Phase 1 awaiting Triage swipe decisions. */
  readonly triageQueue: readonly string[];
  /** Ordered IDs committed to "Now" (Phase 3 Agenda). */
  readonly nowOrder: readonly string[];
  /** Ordered IDs deferred to "Later". */
  readonly laterOrder: readonly string[];
}

export interface CoreStateMachineOptions {
  initialState?: EngineState;
  idGenerator?: (title: string, timestamp: Date) => string;
  /** Maximum number of Undo snapshots retained in memory (defaults to 100). */
  maxHistorySize?: number;
}

interface MutableEngineState {
  phase: WorkflowPhase;
  tasks: Record<string, TaskNode>;
  triageQueue: string[];
  nowOrder: string[];
  laterOrder: string[];
}

function areStringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  return listA.length === listB.length && listA.every((item, idx) => item === listB[idx]);
}

function areStatesEqual(a: EngineState, b: EngineState): boolean {
  if (
    a.phase !== b.phase ||
    !areStringArraysEqual(a.triageQueue, b.triageQueue) ||
    !areStringArraysEqual(a.nowOrder, b.nowOrder) ||
    !areStringArraysEqual(a.laterOrder, b.laterOrder)
  ) {
    return false;
  }
  const aKeys = Object.keys(a.tasks);
  const bKeys = Object.keys(b.tasks);
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  for (const id of aKeys) {
    const taskA = a.tasks[id];
    const taskB = b.tasks[id];
    if (!taskA || !taskB || !areTasksEqual(taskA, taskB)) {
      return false;
    }
  }
  return true;
}

function cloneStateDeep(state: EngineState): MutableEngineState {
  const clonedTasks: Record<string, TaskNode> = {};
  for (const [id, task] of Object.entries(state.tasks)) {
    clonedTasks[id] = cloneTaskNode(task);
  }
  return {
    phase: state.phase,
    tasks: clonedTasks,
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
  };
}

/**
 * Copy-on-write shallow state clone for internal mutations:
 * unchanged TaskNode objects are shared across history snapshots while
 * only modified TaskNodes are replaced with freshly cloned objects.
 */
function cloneState(state: EngineState): MutableEngineState {
  return {
    phase: state.phase,
    tasks: { ...state.tasks },
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
  };
}

function mergeExternalTaskChange(
  snapTask: TaskNode,
  prevTask: TaskNode,
  incTask: TaskNode,
): TaskNode {
  if (areTasksEqual(snapTask, prevTask)) {
    return cloneTaskNode(incTask);
  }
  const merged = cloneTaskNode(snapTask);

  if (prevTask.title !== incTask.title && snapTask.title === prevTask.title) {
    merged.title = incTask.title;
  }
  if (prevTask.status !== incTask.status && snapTask.status === prevTask.status) {
    merged.status = incTask.status;
  }
  if (prevTask.duration !== incTask.duration && snapTask.duration === prevTask.duration) {
    merged.duration = incTask.duration;
  }
  if (
    (prevTask.anchored !== incTask.anchored || prevTask.due !== incTask.due) &&
    snapTask.anchored === prevTask.anchored &&
    snapTask.due === prevTask.due
  ) {
    merged.anchored = incTask.anchored;
    if (incTask.due !== undefined) {
      merged.due = incTask.due;
    } else {
      delete merged.due;
    }
  }
  if (
    (prevTask.body !== incTask.body || !areStringArraysEqual(prevTask.links, incTask.links)) &&
    snapTask.body === prevTask.body &&
    areStringArraysEqual(snapTask.links, prevTask.links)
  ) {
    if (incTask.body !== undefined) {
      merged.body = incTask.body;
    } else {
      delete merged.body;
    }
    merged.links = [...incTask.links];
  }
  if (
    !areStringArraysEqual(prevTask.extraFrontmatter, incTask.extraFrontmatter) &&
    areStringArraysEqual(snapTask.extraFrontmatter, prevTask.extraFrontmatter)
  ) {
    if (incTask.extraFrontmatter && incTask.extraFrontmatter.length > 0) {
      merged.extraFrontmatter = [...incTask.extraFrontmatter];
    } else {
      delete merged.extraFrontmatter;
    }
  }

  return merged;
}

function rebaseSnapshotAgainstExternal(
  snapshot: EngineState,
  prev: EngineState,
  incoming: EngineState,
): EngineState {
  const tasks: Record<string, TaskNode> = { ...snapshot.tasks };

  const externallyActivatedIds: string[] = [];
  for (const [id, incTask] of Object.entries(incoming.tasks)) {
    const prevTask = prev.tasks[id];
    if (!prevTask) {
      externallyActivatedIds.push(id);
      if (!(id in tasks)) {
        tasks[id] = cloneTaskNode(incTask);
      }
    } else if (!areTasksEqual(prevTask, incTask)) {
      if (prevTask.status !== 'todo' && incTask.status === 'todo') {
        externallyActivatedIds.push(id);
      }
      const snapTask = tasks[id];
      if (snapTask) {
        tasks[id] = mergeExternalTaskChange(snapTask, prevTask, incTask);
      }
    }
  }

  for (const [id, prevTask] of Object.entries(prev.tasks)) {
    if (!(id in incoming.tasks)) {
      const snapTask = tasks[id];
      if (snapTask && areTasksEqual(snapTask, prevTask)) {
        delete tasks[id];
      }
    }
  }

  const keepActive = (id: string): boolean => {
    const task = tasks[id];
    return Boolean(task && task.status === 'todo');
  };

  const triageQueue = snapshot.triageQueue.filter(keepActive);
  const nowOrder = snapshot.nowOrder.filter(keepActive);
  const laterOrder = snapshot.laterOrder.filter(keepActive);

  const presentInAnyBucket = new Set<string>([...triageQueue, ...nowOrder, ...laterOrder]);
  for (const id of externallyActivatedIds) {
    const task = tasks[id];
    if (!task || task.status !== 'todo' || presentInAnyBucket.has(id)) {
      continue;
    }
    if (incoming.nowOrder.includes(id)) {
      nowOrder.push(id);
    } else if (incoming.laterOrder.includes(id)) {
      laterOrder.push(id);
    } else if (incoming.triageQueue.includes(id)) {
      triageQueue.push(id);
    }
    presentInAnyBucket.add(id);
  }

  return {
    phase: snapshot.phase,
    tasks,
    triageQueue,
    nowOrder,
    laterOrder,
  };
}

export function createEmptyState(): EngineState {
  return {
    phase: 'dump',
    tasks: {},
    triageQueue: [],
    nowOrder: [],
    laterOrder: [],
  };
}

/**
 * Pure in-memory state machine for the 3-phase Checkpoint v1 workflow:
 * Phase 1 (Brain Dump) -> Phase 2 (Triage: Now / Later / Accept All / Append) -> Phase 3 (Agenda).
 * Includes deterministic Undo / Redo history and Ghost materialization.
 */
export class CoreStateMachine {
  private current: EngineState;
  private undoStack: EngineState[] = [];
  private redoStack: EngineState[] = [];
  private readonly idGenerator: (title: string, timestamp: Date) => string;
  private readonly maxHistorySize: number;

  constructor(options: CoreStateMachineOptions = {}) {
    this.current = options.initialState ? cloneStateDeep(options.initialState) : createEmptyState();
    this.idGenerator =
      options.idGenerator ?? ((title, timestamp) => generateTaskId(title, timestamp));
    this.maxHistorySize = Math.max(
      0,
      Math.floor(options.maxHistorySize ?? DEFAULT_MAX_HISTORY_SIZE),
    );
  }

  static fromStorage(
    tasks: readonly TaskNode[],
    meta?: WorkspaceMeta | null,
    options: Omit<CoreStateMachineOptions, 'initialState'> = {},
  ): CoreStateMachine {
    return new CoreStateMachine({
      ...options,
      initialState: reconcileEngineState(tasks, meta),
    });
  }

  get state(): EngineState {
    return this.current;
  }

  getWorkspaceMeta(): WorkspaceMeta {
    return extractWorkspaceMeta(this.current);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }

  private pushUndoSnapshot(snapshot: EngineState): void {
    if (this.maxHistorySize <= 0) {
      return;
    }
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxHistorySize) {
      this.undoStack.splice(0, this.undoStack.length - this.maxHistorySize);
    }
  }

  private commit(next: EngineState): EngineState {
    this.pushUndoSnapshot(this.current);
    this.redoStack = [];
    this.current = next;
    return this.current;
  }

  /**
   * Reconciles externally loaded state (e.g. from disk or Obsidian Sync) into the machine
   * while preserving and rebasing local Undo/Redo history against non-conflicting external edits.
   */
  syncExternalState(nextState: EngineState): EngineState {
    const incoming = cloneStateDeep(nextState);
    const prev = this.current;

    if (this.undoStack.length > 0) {
      this.undoStack = this.undoStack.map((snap) =>
        rebaseSnapshotAgainstExternal(snap, prev, incoming),
      );
      while (
        this.undoStack.length > 0 &&
        areStatesEqual(this.undoStack[this.undoStack.length - 1]!, incoming)
      ) {
        this.undoStack.pop();
      }
    }

    if (this.redoStack.length > 0) {
      this.redoStack = this.redoStack.map((snap) =>
        rebaseSnapshotAgainstExternal(snap, prev, incoming),
      );
      while (
        this.redoStack.length > 0 &&
        areStatesEqual(this.redoStack[this.redoStack.length - 1]!, incoming)
      ) {
        this.redoStack.pop();
      }
    }

    this.current = incoming;
    return this.current;
  }

  undo(): EngineState {
    const previous = this.undoStack.pop();
    if (!previous) {
      return this.current;
    }
    this.redoStack.push(this.current);
    this.current = previous;
    return this.current;
  }

  redo(): EngineState {
    const next = this.redoStack.pop();
    if (!next) {
      return this.current;
    }
    this.pushUndoSnapshot(this.current);
    this.current = next;
    return this.current;
  }

  private allocateUniqueId(title: string, timestamp: Date): string {
    const base = this.idGenerator(title, timestamp);
    if (!(base in this.current.tasks)) {
      return base;
    }
    let suffix = 2;
    while (`${base}-${suffix}` in this.current.tasks) {
      suffix++;
    }
    return `${base}-${suffix}`;
  }

  /**
   * Phase 1 (Brain Dump): 1 line = 1 thought. Immediately creates a TaskNode and enqueues it for Triage.
   */
  captureThought(rawTitle: string, timestamp: Date = new Date()): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration: DEFAULT_DURATION_MINUTES,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = task;
    next.triageQueue.push(id);
    this.commit(next);
    return task;
  }

  /**
   * Switches workflow phase explicitly (e.g. from TUI or Obsidian view tabs).
   */
  setPhase(phase: WorkflowPhase): EngineState {
    if (this.current.phase === phase) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.phase = phase;
    return this.commit(next);
  }

  /**
   * Transitions from Brain Dump to Triage (or directly to Agenda if triageQueue is empty).
   */
  finishDump(): EngineState {
    const targetPhase: WorkflowPhase = this.current.triageQueue.length > 0 ? 'triage' : 'agenda';
    if (this.current.phase === targetPhase) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.phase = targetPhase;
    return this.commit(next);
  }

  /**
   * Inserts a new thought at an explicit contextual position (e.g. next in Triage,
   * directly below the cursor in Agenda, or below the selected item in Later).
   */
  insertThought(
    rawTitle: string,
    placement: QuickAddPlacement,
    timestamp: Date = new Date(),
  ): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration: DEFAULT_DURATION_MINUTES,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = task;

    if (placement.target === 'triage-next') {
      if (next.triageQueue.length === 0) {
        next.triageQueue.push(id);
      } else {
        next.triageQueue.splice(1, 0, id);
      }
    } else if (placement.target === 'triage-end') {
      next.triageQueue.push(id);
    } else if (placement.target === 'now-after') {
      if (placement.afterTaskId) {
        const idx = next.nowOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx + 1, 0, id);
        } else {
          next.nowOrder.push(id);
        }
      } else if (placement.beforeTaskId) {
        const idx = next.nowOrder.indexOf(placement.beforeTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx, 0, id);
        } else {
          next.nowOrder.push(id);
        }
      } else {
        next.nowOrder.push(id);
      }
    } else {
      if (placement.afterTaskId) {
        const idx = next.laterOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.laterOrder.splice(idx + 1, 0, id);
        } else {
          next.laterOrder.push(id);
        }
      } else {
        next.laterOrder.push(id);
      }
    }

    this.commit(next);
    return task;
  }

  /**
   * Quick-adds a new thought contextually (defaults to next in the Triage queue).
   */
  appendThought(
    rawTitle: string,
    timestamp: Date = new Date(),
    placement: QuickAddPlacement = { target: 'triage-next' },
  ): TaskNode {
    return this.insertThought(rawTitle, placement, timestamp);
  }

  /**
   * Phase 2 (Triage): Swipe right -> Now, swipe left -> Later.
   */
  triageNext(decision: 'now' | 'later'): EngineState {
    if (this.current.triageQueue.length === 0) {
      return this.current;
    }
    const next = cloneState(this.current);
    const taskId = next.triageQueue.shift()!;

    if (decision === 'now') {
      next.nowOrder.push(taskId);
    } else {
      next.laterOrder.push(taskId);
    }

    if (next.triageQueue.length === 0) {
      next.phase = 'agenda';
    }

    return this.commit(next);
  }

  /**
   * Phase 2 (Triage): Accept all remaining triage items into "Now" and move to Agenda.
   */
  acceptAllTriage(): EngineState {
    if (this.current.triageQueue.length === 0) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.nowOrder.push(...next.triageQueue);
    next.triageQueue.length = 0;
    next.phase = 'agenda';
    return this.commit(next);
  }

  /**
   * Phase 3 (Agenda): Reorders a task within `nowOrder`.
   */
  reorderNow(taskId: string, toIndex: number): EngineState {
    const fromIndex = this.current.nowOrder.indexOf(taskId);
    if (fromIndex === -1) {
      throw new Error(`Task "${taskId}" is not in the Now agenda.`);
    }
    const clampedTarget = Math.max(0, Math.min(toIndex, this.current.nowOrder.length - 1));
    if (fromIndex === clampedTarget) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.nowOrder.splice(fromIndex, 1);
    next.nowOrder.splice(clampedTarget, 0, taskId);
    return this.commit(next);
  }

  /**
   * Adjusts a task's duration using the discrete Checkpoint v1 stepping scale.
   */
  stepTaskDuration(taskId: string, direction: 'up' | 'down'): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const nextDuration =
      direction === 'up' ? stepDurationUp(existing.duration) : stepDurationDown(existing.duration);
    if (nextDuration === existing.duration) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...cloneTaskNode(existing),
      duration: nextDuration,
    };
    return this.commit(next);
  }

  /**
   * Moves a task from `nowOrder` to `laterOrder`.
   */
  deferNowToLater(taskId: string): EngineState {
    const idx = this.current.nowOrder.indexOf(taskId);
    if (idx === -1) {
      throw new Error(`Task "${taskId}" is not in the Now agenda.`);
    }
    const next = cloneState(this.current);
    next.nowOrder.splice(idx, 1);
    if (!next.laterOrder.includes(taskId)) {
      next.laterOrder.push(taskId);
    }
    return this.commit(next);
  }

  /**
   * Moves a task from `laterOrder` back into `nowOrder`.
   */
  promoteLaterToNow(taskId: string): EngineState {
    const idx = this.current.laterOrder.indexOf(taskId);
    if (idx === -1) {
      throw new Error(`Task "${taskId}" is not in the Later list.`);
    }
    const next = cloneState(this.current);
    next.laterOrder.splice(idx, 1);
    if (!next.nowOrder.includes(taskId)) {
      next.nowOrder.push(taskId);
    }
    return this.commit(next);
  }

  /**
   * Updates a task's title cleanly and keeps a matching default H1 heading (`# <old title>`)
   * in sync without touching custom headings or note content.
   */
  updateTaskTitle(taskId: string, rawTitle: string): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Task title cannot be empty.');
    }
    if (existing.title === title) {
      return this.current;
    }

    const updated = cloneTaskNode(existing);
    updated.title = title;
    if (updated.body !== undefined) {
      const firstNewline = updated.body.indexOf('\n');
      const firstLine = firstNewline === -1 ? updated.body : updated.body.slice(0, firstNewline);
      const cleanFirstLine = firstLine.replace(/\r$/, '');
      if (cleanFirstLine === `# ${existing.title}`) {
        const prevBodyLinks = extractWikilinks(updated.body);
        const lineEnding = firstLine.endsWith('\r') ? '\r' : '';
        const rest = firstNewline === -1 ? '' : updated.body.slice(firstNewline);
        updated.body = `# ${title}${lineEnding}${rest}`;
        const nextBodyLinks = extractWikilinks(updated.body);
        if (nextBodyLinks.length > 0 || prevBodyLinks.length > 0) {
          updated.links = nextBodyLinks;
        }
      }
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = updated;
    return this.commit(next);
  }

  /**
   * Updates a task's Markdown body and recomputes deduplicated wikilinks.
   */
  updateTaskBody(taskId: string, body: string): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const links = extractWikilinks(body);
    if (
      existing.body === body &&
      existing.links.length === links.length &&
      existing.links.every((l, i) => l === links[i])
    ) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...cloneTaskNode(existing),
      body,
      links,
    };
    return this.commit(next);
  }

  /**
   * Anchors a task as a Stone (`anchored: true` + `due`) or unanchors it back to Liquid.
   */
  setAnchored(taskId: string, anchored: boolean, due?: string): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (anchored) {
      if (!due) {
        throw new Error(`Setting anchored=true on task "${taskId}" requires a "due" timestamp.`);
      }
      if (Number.isNaN(Date.parse(due))) {
        throw new Error(`Invalid "due" timestamp for task "${taskId}": "${due}".`);
      }
      if (existing.anchored && existing.due === due) {
        return this.current;
      }
    } else if (!existing.anchored && existing.due === undefined) {
      return this.current;
    }

    const next = cloneState(this.current);
    const updated: TaskNode = {
      ...cloneTaskNode(existing),
      anchored,
    };
    if (anchored && due) {
      updated.due = due;
    } else if (!anchored) {
      delete updated.due;
    }

    next.tasks[taskId] = updated;
    return this.commit(next);
  }

  /**
   * Anchors a task as a Stone at its current calculated position on the Agenda timeline
   * (`slot.start`, preserving the full calendar date across midnight rollovers) — never `now()`.
   */
  anchorAtCurrentPosition(taskId: string, currentTime: Date): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const slots = this.getTimeline(currentTime);
    const slot = slots.find((s) => s.kind === 'task' && s.task.id === taskId);
    if (!slot || slot.kind !== 'task') {
      throw new Error(`Task "${taskId}" is not on the active Agenda timeline.`);
    }
    const dueIso = formatLocalIsoDateTime(slot.start);
    return this.setAnchored(taskId, true, dueIso);
  }

  /**
   * Marks a task as 'done' or 'todo'.
   * Completed tasks are pruned from active ordering buckets (`nowOrder`, `laterOrder`, `triageQueue`)
   * so workspace metadata stays lean over time; Undo restores the exact previous bucket & position.
   */
  setStatus(taskId: string, status: 'todo' | 'done'): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (existing.status === status) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...cloneTaskNode(existing),
      status,
    };

    if (status === 'done') {
      next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
      next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
      next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
      if (next.phase === 'triage' && next.triageQueue.length === 0) {
        next.phase = 'agenda';
      }
    } else if (
      !next.nowOrder.includes(taskId) &&
      !next.laterOrder.includes(taskId) &&
      !next.triageQueue.includes(taskId)
    ) {
      next.nowOrder.push(taskId);
    }

    return this.commit(next);
  }

  /**
   * Materializes an ephemeral Ghost slot into a concrete liquid TaskNode
   * inserted right before the task that jumped over the stone.
   */
  materializeGhost(
    ghost: GhostSlot,
    rawTitle: string,
    timestamp: Date = new Date(),
  ): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot materialize a Ghost slot with an empty title.');
    }

    const duration = Math.max(1, Math.round(ghost.durationMinutes));
    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = task;

    if (ghost.beforeLiquidTaskId !== undefined) {
      const idx = next.nowOrder.indexOf(ghost.beforeLiquidTaskId);
      if (idx !== -1) {
        next.nowOrder.splice(idx, 0, id);
      } else {
        next.nowOrder.push(id);
      }
    } else {
      next.nowOrder.push(id);
    }

    this.commit(next);
    return task;
  }

  /**
   * Loads an explicit single-layer list of task IDs into either Triage or Agenda
   * without moving or deleting any task files. Commits through Undo/Redo history.
   */
  loadTaskIdsIntoPhase(
    taskIds: readonly string[],
    targetPhase: 'triage' | 'agenda',
  ): EngineState {
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of taskIds) {
      if (seen.has(id)) {
        continue;
      }
      const task = this.current.tasks[id];
      if (task && task.status === 'todo') {
        seen.add(id);
        validIds.push(id);
      }
    }

    const next = cloneState(this.current);
    next.phase = targetPhase;
    if (targetPhase === 'triage') {
      next.triageQueue = validIds;
      next.nowOrder = [];
      next.laterOrder = [];
    } else {
      next.nowOrder = validIds;
      next.triageQueue = [];
      next.laterOrder = [];
    }

    if (areStatesEqual(this.current, next)) {
      return this.current;
    }
    return this.commit(next);
  }

  /**
   * Parses a single Markdown file's single-layer wikilinks (no recursive traversal)
   * and loads the resolved `todo` tasks into Triage or Agenda without moving files.
   */
  loadFromLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: ExtractSingleLayerOptions,
  ): SingleLayerLinkResult {
    const extracted = extractSingleLayerLinkedTaskIds(
      markdown,
      Object.values(this.current.tasks),
      options,
    );
    this.loadTaskIdsIntoPhase(extracted.taskIds, targetPhase);
    return extracted;
  }

  /**
   * Exports the current calculated Agenda timeline into a standalone Markdown file
   * containing single-layer wikilinks that can later be loaded back into Triage or Agenda.
   */
  exportAgendaMarkdown(
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'>,
  ): string {
    const slots = this.getTimeline(currentTime);
    return buildAgendaExportMarkdown({
      ...options,
      slots,
      exportedAt: currentTime,
    });
  }

  /**
   * Computes the current Agenda timeline from `nowOrder` using all tasks for graph rollup lookup.
   */
  getTimeline(currentTime: Date): TimelineSlot[] {
    const agendaTasks: TaskNode[] = [];
    for (const id of this.current.nowOrder) {
      const task = this.current.tasks[id];
      if (task) {
        agendaTasks.push(task);
      }
    }
    const allTasks = Object.values(this.current.tasks);
    return calculateTimeline(agendaTasks, currentTime, allTasks);
  }
}
