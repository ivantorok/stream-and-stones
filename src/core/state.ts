import { extractWikilinks } from './parser.js';
import { extractWorkspaceMeta, reconcileEngineState, type WorkspaceMeta } from './ports.js';
import { formatLocalIsoDateTime } from './time.js';
import { calculateTimeline } from './timeline.js';
import {
  DEFAULT_DURATION_MINUTES,
  generateTaskId,
  stepDurationDown,
  stepDurationUp,
  type GhostSlot,
  type TaskNode,
  type TimelineSlot,
} from './types.js';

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
}

interface MutableEngineState {
  phase: WorkflowPhase;
  tasks: Record<string, TaskNode>;
  triageQueue: string[];
  nowOrder: string[];
  laterOrder: string[];
}

function cloneState(state: EngineState): MutableEngineState {
  const clonedTasks: Record<string, TaskNode> = {};
  for (const [id, task] of Object.entries(state.tasks)) {
    clonedTasks[id] = { ...task, links: [...task.links] };
  }
  return {
    phase: state.phase,
    tasks: clonedTasks,
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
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

  constructor(options: CoreStateMachineOptions = {}) {
    this.current = options.initialState ? cloneState(options.initialState) : createEmptyState();
    this.idGenerator =
      options.idGenerator ?? ((title, timestamp) => generateTaskId(title, timestamp));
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

  private commit(next: EngineState): EngineState {
    this.undoStack.push(this.current);
    this.redoStack = [];
    this.current = next;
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
    this.undoStack.push(this.current);
    this.current = next;
    return this.current;
  }

  /**
   * Phase 1 (Brain Dump): 1 line = 1 thought. Immediately creates a TaskNode and enqueues it for Triage.
   */
  captureThought(rawTitle: string, timestamp: Date = new Date()): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.idGenerator(title, timestamp);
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
    const next = cloneState(this.current);
    next.phase = next.triageQueue.length > 0 ? 'triage' : 'agenda';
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

    const id = this.idGenerator(title, timestamp);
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
      ...existing,
      links: [...existing.links],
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
   * Updates a task's title cleanly.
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

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...existing,
      links: [...existing.links],
      title,
    };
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
      ...existing,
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
    }

    const next = cloneState(this.current);
    const updated: TaskNode = {
      ...existing,
      links: [...existing.links],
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
      ...existing,
      links: [...existing.links],
      status,
    };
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

    const id = this.idGenerator(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration: ghost.durationMinutes,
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
