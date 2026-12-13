import { isAgendaHistoryMarkdown } from './agenda-history.js';
import {
  insertWikilinkLineIntoBody,
  mergeParentBodyAndHeadLinks,
  swapLinkedLinesInBody,
  syncReferencingBodyCheckboxes,
  syncReferencingBodyWikilinks,
  unlinkTasksFromParentBody,
} from './body-sync.js';
import {
  buildTaskLinkIndex,
  calculateRollupSummary,
  collectReachableTaskIds,
  resolveLinkedTask,
  toTaskMap,
  type TaskLinkIndex,
} from './graph.js';
import { createTranslator, DEFAULT_LOCALE, type LocaleCode } from './i18n.js';
import {
  digestMarkdownForTasks,
  exportAgendaMarkdown as buildAgendaExportMarkdown,
  getDirectLinkedTaskIds,
  isAgendaExportMarkdown,
  type DigestMarkdownResult,
  type ExportAgendaOptions,
  type ExtractSingleLayerOptions,
  type SemiPreparedFileInput,
  type SingleLayerLinkResult,
} from './list-file.js';
import {
  extractWikilinks,
  parseSemiPreparedTaskMarkdown,
  parseTaskMarkdown,
  serializeTaskMarkdown,
} from './parser.js';
import {
  areTasksEqual,
  extractWorkspaceMeta,
  reconcileEngineState,
  type WorkspaceMeta,
} from './ports.js';
import {
  DEFAULT_TIME_ZONE,
  formatLocalIsoDateTime,
  isValidIsoTimestamp,
  isValidTimeZone,
  parseTimestampInTimeZone,
  type TimeFormatOptions,
  type TimeZoneId,
} from './time.js';
import { calculateTimeline } from './timeline.js';
import {
  buildExternalTaskId,
  cloneTaskNode,
  DEFAULT_DURATION_MINUTES,
  generateTaskId,
  getTaskLinkTarget,
  isExternalTask,
  normalizeDuration,
  stepDurationDown,
  stepDurationUp,
  type GhostSlot,
  type TaskNode,
  type TimelineSlot,
} from './types.js';
import { isWorkspaceMetaMarkdown } from './workspace-meta-file.js';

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
  /** Default duration (minutes, 1..1440) for newly created tasks (defaults to 30). */
  defaultDurationMinutes?: number;
  /** Timezone identifier (`'local'` or any IANA zone) used for task IDs, Stone anchors, and timelines. */
  timeZone?: TimeZoneId;
  /** Locale identifier (`'en'`, `'hu'`, `'de'`) used for localized core messages. */
  locale?: LocaleCode;
}

export interface LoadFromLinkFileOptions extends ExtractSingleLayerOptions {
  /** Optional map of pre-read semi-prepared `.md` files to adopt when referenced by wikilinks. */
  readonly semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput>;
  /** Timestamp used when allocating IDs for newly materialized tasks from plain `- [ ]` todos or uncreated links. */
  readonly timestamp?: Date;
  /** When loading into `agenda`, `'append'` preserves existing `nowOrder` items before the loaded ones; defaults to `'replace'`. */
  readonly mode?: 'replace' | 'append';
}

export interface DigestSubAgendaOptions {
  /** Optional fresh Markdown content read from disk/Vault for `parentTaskId`. */
  readonly freshMarkdown?: string;
  /** Optional map of pre-read semi-prepared `.md` files to adopt when referenced by wikilinks. */
  readonly semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput>;
  /** Timestamp used when allocating IDs for newly materialized child tasks. */
  readonly timestamp?: Date;
}

export interface DigestSubAgendaResult {
  readonly parentTaskId: string;
  readonly taskIds: readonly string[];
  readonly createdTaskIds: readonly string[];
  readonly adoptedTaskPaths: Readonly<Record<string, string>>;
  readonly changed: boolean;
  /**
   * True when `freshMarkdown` already reflected external edits on disk with zero
   * digestion mutations (reconciled via `syncExternalState` without rewriting disk).
   */
  readonly externalSyncOnly?: boolean;
}

export interface GroupTasksResult {
  readonly parentTaskId: string;
  readonly groupedTaskIds: readonly string[];
  readonly createdParent: boolean;
}

export type ElevateDestination =
  | {
      readonly target: 'parent';
      readonly targetParentId: string;
      readonly afterTaskId?: string | null;
    }
  | {
      readonly target: 'root';
      readonly placement?: 'after-parent' | 'top' | 'end';
      readonly anchorTaskId?: string | null;
    };

export interface ElevateTasksResult {
  readonly elevatedTaskIds: readonly string[];
  readonly destination: ElevateDestination;
}

export interface UngroupParentResult {
  readonly parentTaskId: string;
  readonly ungroupedTaskIds: readonly string[];
}

interface MutableEngineState {
  phase: WorkflowPhase;
  tasks: Record<string, TaskNode>;
  triageQueue: string[];
  nowOrder: string[];
  laterOrder: string[];
}

function hasOwnTask(tasks: Readonly<Record<string, TaskNode>>, id: string): boolean {
  return Object.prototype.hasOwnProperty.call(tasks, id);
}

function getOwnTask(tasks: Readonly<Record<string, TaskNode>>, id: string): TaskNode | undefined {
  return hasOwnTask(tasks, id) ? tasks[id] : undefined;
}

function setOwnTask(tasks: Record<string, TaskNode>, id: string, task: TaskNode): void {
  if (id === '__proto__') {
    Object.defineProperty(tasks, id, {
      value: task,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  } else {
    tasks[id] = task;
  }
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
    const taskA = getOwnTask(a.tasks, id);
    const taskB = getOwnTask(b.tasks, id);
    if (!taskA || !taskB || !areTasksEqual(taskA, taskB)) {
      return false;
    }
  }
  return true;
}

function cloneStateDeep(state: EngineState): MutableEngineState {
  const clonedTasks: Record<string, TaskNode> = {};
  for (const [id, task] of Object.entries(state.tasks)) {
    setOwnTask(clonedTasks, id, cloneTaskNode(task));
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
  if (
    (prevTask.status !== incTask.status || prevTask.completedAt !== incTask.completedAt) &&
    snapTask.status === prevTask.status &&
    snapTask.completedAt === prevTask.completedAt
  ) {
    merged.status = incTask.status;
    if (incTask.completedAt !== undefined) {
      merged.completedAt = incTask.completedAt;
    } else {
      delete merged.completedAt;
    }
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
    const prevTask = getOwnTask(prev.tasks, id);
    if (!prevTask) {
      externallyActivatedIds.push(id);
      if (!hasOwnTask(tasks, id)) {
        setOwnTask(tasks, id, cloneTaskNode(incTask));
      }
    } else if (!areTasksEqual(prevTask, incTask)) {
      if (prevTask.status !== 'todo' && incTask.status === 'todo') {
        externallyActivatedIds.push(id);
      }
      const snapTask = getOwnTask(tasks, id);
      if (snapTask) {
        setOwnTask(tasks, id, mergeExternalTaskChange(snapTask, prevTask, incTask));
      }
    }
  }

  for (const [id, prevTask] of Object.entries(prev.tasks)) {
    if (!hasOwnTask(incoming.tasks, id)) {
      const snapTask = getOwnTask(tasks, id);
      if (snapTask && areTasksEqual(snapTask, prevTask)) {
        delete tasks[id];
      }
    }
  }

  const keepActive = (id: string): boolean => {
    const task = getOwnTask(tasks, id);
    return Boolean(task && task.status === 'todo');
  };
  const keepExists = (id: string): boolean => hasOwnTask(tasks, id);

  const triageQueue = snapshot.triageQueue.filter(keepActive);
  const nowOrder = snapshot.nowOrder.filter(keepExists);
  const laterOrder = snapshot.laterOrder.filter(keepActive);

  const presentInAnyBucket = new Set<string>([...triageQueue, ...nowOrder, ...laterOrder]);
  for (const id of externallyActivatedIds) {
    const task = getOwnTask(tasks, id);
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

function clampDefaultDuration(minutes: number | undefined): number {
  if (minutes === undefined || !Number.isFinite(minutes)) {
    return DEFAULT_DURATION_MINUTES;
  }
  return Math.max(1, Math.min(1_440, Math.round(minutes)));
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
  private _defaultDurationMinutes: number;
  private _timeZone: TimeZoneId;
  private _locale: LocaleCode;

  constructor(options: CoreStateMachineOptions = {}) {
    this.current = options.initialState ? cloneStateDeep(options.initialState) : createEmptyState();
    this._timeZone =
      options.timeZone && isValidTimeZone(options.timeZone)
        ? options.timeZone.trim()
        : DEFAULT_TIME_ZONE;
    this._locale =
      options.locale && options.locale.trim().length > 0
        ? options.locale.trim()
        : DEFAULT_LOCALE;
    this.idGenerator =
      options.idGenerator ??
      ((title, timestamp) => generateTaskId(title, timestamp, undefined, this.timeOptions));
    this.maxHistorySize = Math.max(
      0,
      Math.floor(options.maxHistorySize ?? DEFAULT_MAX_HISTORY_SIZE),
    );
    this._defaultDurationMinutes = clampDefaultDuration(options.defaultDurationMinutes);
  }

  get timeZone(): TimeZoneId {
    return this._timeZone;
  }

  get locale(): LocaleCode {
    return this._locale;
  }

  get timeOptions(): TimeFormatOptions {
    return { timeZone: this._timeZone, locale: this._locale };
  }

  setTimeZone(timeZone: TimeZoneId): void {
    this._timeZone = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIME_ZONE;
  }

  setLocale(locale: LocaleCode): void {
    this._locale = locale && locale.trim().length > 0 ? locale.trim() : DEFAULT_LOCALE;
  }

  get defaultDurationMinutes(): number {
    return this._defaultDurationMinutes;
  }

  setDefaultDurationMinutes(minutes: number): void {
    this._defaultDurationMinutes = clampDefaultDuration(minutes);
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
    if (!hasOwnTask(this.current.tasks, base)) {
      return base;
    }
    let suffix = 2;
    while (hasOwnTask(this.current.tasks, `${base}-${suffix}`)) {
      suffix++;
    }
    return `${base}-${suffix}`;
  }

  private allocateUniqueIdWithReserved(
    title: string,
    timestamp: Date,
    reservedIds: Set<string>,
  ): string {
    const base = this.idGenerator(title, timestamp);
    if (!hasOwnTask(this.current.tasks, base) && !reservedIds.has(base)) {
      reservedIds.add(base);
      return base;
    }
    let suffix = 2;
    while (
      hasOwnTask(this.current.tasks, `${base}-${suffix}`) ||
      reservedIds.has(`${base}-${suffix}`)
    ) {
      suffix++;
    }
    const allocated = `${base}-${suffix}`;
    reservedIds.add(allocated);
    return allocated;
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
      duration: this._defaultDurationMinutes,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    setOwnTask(next.tasks, id, task);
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
      duration: this._defaultDurationMinutes,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    setOwnTask(next.tasks, id, task);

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
   * Re-adds an existing task into Triage or Agenda at the specified placement position
   * without creating a duplicate task note. Optionally reopens completed tasks.
   */
  readdExistingTask(
    taskId: string,
    placement: QuickAddPlacement = { target: 'triage-next' },
    options?: { readonly reopen?: boolean },
  ): EngineState {
    const existing = getOwnTask(this.current.tasks, taskId);
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }

    const reopen = options?.reopen ?? true;
    if (!reopen && existing.status === 'done' && placement.target !== 'now-after') {
      const bucket = placement.target === 'later-after' ? 'Later' : 'Triage';
      throw new Error(
        `Cannot add completed task "${existing.title}" to ${bucket} without reopening it.`,
      );
    }

    const next = cloneState(this.current);
    if (reopen && existing.status === 'done') {
      const reopened = cloneTaskNode(existing);
      reopened.status = 'todo';
      delete reopened.completedAt;
      setOwnTask(next.tasks, taskId, reopened);
      syncReferencingBodyCheckboxes(next.tasks, taskId);
    }

    const prevNowIdx = this.current.nowOrder.indexOf(taskId);
    const prevLaterIdx = this.current.laterOrder.indexOf(taskId);
    const prevTriageIdx = this.current.triageQueue.indexOf(taskId);

    // Remove from existing queues to prevent duplicates
    next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
    next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
    next.laterOrder = next.laterOrder.filter((id) => id !== taskId);

    if (placement.target === 'triage-next') {
      if (prevTriageIdx === 0) {
        next.triageQueue.unshift(taskId);
      } else if (next.triageQueue.length === 0) {
        next.triageQueue.push(taskId);
      } else {
        next.triageQueue.splice(1, 0, taskId);
      }
    } else if (placement.target === 'triage-end') {
      next.triageQueue.push(taskId);
    } else if (placement.target === 'now-after') {
      if (
        (placement.afterTaskId === taskId || placement.beforeTaskId === taskId) &&
        prevNowIdx !== -1
      ) {
        next.nowOrder.splice(Math.min(prevNowIdx, next.nowOrder.length), 0, taskId);
      } else if (placement.afterTaskId) {
        const idx = next.nowOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx + 1, 0, taskId);
        } else {
          next.nowOrder.push(taskId);
        }
      } else if (placement.beforeTaskId) {
        const idx = next.nowOrder.indexOf(placement.beforeTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx, 0, taskId);
        } else {
          next.nowOrder.push(taskId);
        }
      } else {
        next.nowOrder.push(taskId);
      }
    } else {
      if (placement.afterTaskId === taskId && prevLaterIdx !== -1) {
        next.laterOrder.splice(Math.min(prevLaterIdx, next.laterOrder.length), 0, taskId);
      } else if (placement.afterTaskId) {
        const idx = next.laterOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.laterOrder.splice(idx + 1, 0, taskId);
        } else {
          next.laterOrder.push(taskId);
        }
      } else {
        next.laterOrder.push(taskId);
      }
    }

    if (areStatesEqual(this.current, next)) {
      return this.current;
    }
    return this.commit(next);
  }

  /**
   * Adds a read-only external Vault Markdown note reference into Triage or Agenda
   * without creating a proxy `.md` file or modifying the target note.
   * If an external reference for `externalPath` already exists, re-adds/reopens it.
   */
  addExternalNote(
    externalPath: string,
    options?: {
      readonly title?: string;
      readonly placement?: QuickAddPlacement;
      readonly duration?: number;
      readonly reopen?: boolean;
    },
  ): TaskNode {
    const normalizedPath = externalPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedPath) {
      throw new Error('External note path cannot be empty.');
    }
    const placement = options?.placement ?? { target: 'triage-next' };
    const id = buildExternalTaskId(normalizedPath);
    const existing =
      getOwnTask(this.current.tasks, id) ??
      Object.values(this.current.tasks).find((t) => t.externalPath === normalizedPath);

    if (existing) {
      this.readdExistingTask(existing.id, placement, { reopen: options?.reopen ?? true });
      return getOwnTask(this.current.tasks, existing.id)!;
    }

    const baseName = normalizedPath.split('/').pop() ?? normalizedPath;
    const defaultTitle = baseName.toLowerCase().endsWith('.md')
      ? baseName.slice(0, -3)
      : baseName;
    const title = options?.title?.trim() || defaultTitle;
    const duration =
      options?.duration !== undefined && Number.isFinite(options.duration) && options.duration >= 0
        ? Math.round(options.duration)
        : this._defaultDurationMinutes;

    const node: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration,
      links: [],
      externalPath: normalizedPath,
      readOnly: true,
    };

    const next = cloneState(this.current);
    setOwnTask(next.tasks, id, node);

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
    return node;
  }

  /**
   * Registers (or reuses) a read-only external Vault Markdown note reference and links it
   * directly into `parentTaskId`'s sub-agenda in a single atomic Undo commit without adding
   * the note to `nowOrder`, `laterOrder`, or `triageQueue`.
   */
  addExternalSubtaskToParent(
    parentTaskId: string,
    externalPath: string,
    options?: {
      readonly title?: string;
      readonly duration?: number;
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly reopen?: boolean;
    },
  ): TaskNode {
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    if (isExternalTask(parent)) {
      throw new Error(
        `Read-only external note "${parent.title}" cannot be modified as a Sub-Agenda; use Open note or Load .md file.`,
      );
    }
    const normalizedPath = externalPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedPath) {
      throw new Error('External note path cannot be empty.');
    }

    const id = buildExternalTaskId(normalizedPath);
    const existing =
      getOwnTask(this.current.tasks, id) ??
      Object.values(this.current.tasks).find((t) => t.externalPath === normalizedPath);
    const targetId = existing?.id ?? id;
    if (targetId === parentTaskId) {
      throw new Error(`Cannot link task "${parentTaskId}" as a subtask of itself.`);
    }

    const reopen = options?.reopen ?? true;
    const currentTaskMap = existing !== undefined ? toTaskMap(Object.values(this.current.tasks)) : null;
    const currentLinkIndex = currentTaskMap ? this.buildLinkIndexIfNeeded(parent, currentTaskMap) : undefined;
    const alreadyLinked =
      existing !== undefined &&
      currentTaskMap !== null &&
      getDirectLinkedTaskIds(parent, currentTaskMap, {
        includeDone: true,
        linkIndex: currentLinkIndex,
      }).includes(targetId);

    if (existing && alreadyLinked && (!reopen || existing.status !== 'done')) {
      return existing;
    }

    const next = cloneState(this.current);
    let childNode: TaskNode;
    if (existing) {
      if (reopen && existing.status === 'done') {
        const reopened = cloneTaskNode(existing);
        reopened.status = 'todo';
        delete reopened.completedAt;
        setOwnTask(next.tasks, targetId, reopened);
        syncReferencingBodyCheckboxes(next.tasks, targetId);
        childNode = reopened;
      } else {
        childNode = existing;
      }
    } else {
      const baseName = normalizedPath.split('/').pop() ?? normalizedPath;
      const defaultTitle = baseName.toLowerCase().endsWith('.md')
        ? baseName.slice(0, -3)
        : baseName;
      const title = options?.title?.trim() || defaultTitle;
      const duration =
        options?.duration !== undefined && Number.isFinite(options.duration) && options.duration >= 0
          ? Math.round(options.duration)
          : this._defaultDurationMinutes;
      childNode = {
        id: targetId,
        title,
        status: 'todo',
        anchored: false,
        duration,
        links: [],
        externalPath: normalizedPath,
        readOnly: true,
      };
      setOwnTask(next.tasks, targetId, childNode);
    }

    if (!alreadyLinked) {
      const allTasksMap = toTaskMap(Object.values(next.tasks));
      const linkIndex = buildTaskLinkIndex(allTasksMap);
      setOwnTask(
        next.tasks,
        parentTaskId,
        this.linkChildIntoParentNode(
          getOwnTask(next.tasks, parentTaskId) ?? parent,
          childNode,
          allTasksMap,
          {
            afterTaskId: options?.afterTaskId,
            beforeTaskId: options?.beforeTaskId,
          },
          linkIndex,
        ),
      );
    }

    this.commit(next);
    return getOwnTask(this.current.tasks, targetId) ?? childNode;
  }

  /**
   * Links an existing task into a parent task's sub-agenda body & links.
   * Optionally reopens completed tasks.
   */
  addExistingSubtaskToParent(
    parentTaskId: string,
    childTaskId: string,
    options?: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly reopen?: boolean;
    },
  ): EngineState {
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    if (isExternalTask(parent)) {
      throw new Error(
        `Read-only external note "${parent.title}" cannot be modified as a Sub-Agenda; use Open note or Load .md file.`,
      );
    }
    const child = getOwnTask(this.current.tasks, childTaskId);
    if (!child) {
      throw new Error(`Child task "${childTaskId}" not found.`);
    }
    if (parentTaskId === childTaskId) {
      throw new Error(`Cannot link task "${parentTaskId}" as a subtask of itself.`);
    }

    const allCurrentTasks = Object.values(this.current.tasks);
    const currentTaskMap = toTaskMap(allCurrentTasks);
    const currentLinkIndex = buildTaskLinkIndex(currentTaskMap);

    const reopen = options?.reopen ?? true;
    const alreadyLinked = getDirectLinkedTaskIds(parent, currentTaskMap, {
      includeDone: true,
      linkIndex: currentLinkIndex,
    }).includes(childTaskId);

    if (alreadyLinked && (!reopen || child.status !== 'done')) {
      return this.current;
    }

    const next = cloneState(this.current);
    const childReopened = reopen && child.status === 'done';
    if (childReopened) {
      const reopened = cloneTaskNode(child);
      reopened.status = 'todo';
      delete reopened.completedAt;
      setOwnTask(next.tasks, childTaskId, reopened);
      syncReferencingBodyCheckboxes(next.tasks, childTaskId);
    }

    if (alreadyLinked) {
      return this.commit(next);
    }

    const effectiveChild = getOwnTask(next.tasks, childTaskId) ?? child;
    const allTasksMap = childReopened ? toTaskMap(Object.values(next.tasks)) : currentTaskMap;
    const nextLinkIndex = childReopened ? buildTaskLinkIndex(allTasksMap) : currentLinkIndex;
    setOwnTask(
      next.tasks,
      parentTaskId,
      this.linkChildIntoParentNode(
        getOwnTask(next.tasks, parentTaskId) ?? parent,
        effectiveChild,
        allTasksMap,
        {
          afterTaskId: options?.afterTaskId,
          beforeTaskId: options?.beforeTaskId,
        },
        nextLinkIndex,
      ),
    );

    return this.commit(next);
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
    const existing = getOwnTask(this.current.tasks, taskId);
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const nextDuration =
      direction === 'up' ? stepDurationUp(existing.duration) : stepDurationDown(existing.duration);
    if (nextDuration === existing.duration) {
      return this.current;
    }

    const next = cloneState(this.current);
    setOwnTask(next.tasks, taskId, {
      ...cloneTaskNode(existing),
      duration: nextDuration,
    });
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
    const existing = getOwnTask(this.current.tasks, taskId);
    if (existing?.status === 'done') {
      throw new Error(
        `Cannot defer completed task "${existing.title}" to Later (reopen or clear it instead).`,
      );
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
   * Removes a task from the Later drawer without deleting its note or marking it done.
   * No-op (returns the current state) when the task is not in Later.
   */
  removeFromLater(taskId: string): EngineState {
    if (!this.current.laterOrder.includes(taskId)) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
    return this.commit(next);
  }

  /**
   * Updates a task's title cleanly and keeps a matching default H1 heading (`# <old title>`)
   * in sync without touching custom headings or note content.
   */
  updateTaskTitle(taskId: string, rawTitle: string): EngineState {
    const existing = getOwnTask(this.current.tasks, taskId);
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

    const preRenameTasksMap = toTaskMap(Object.values(this.current.tasks));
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
          const prevBodySet = new Set(prevBodyLinks);
          const headOnlyLinks = existing.links.filter((l) => !prevBodySet.has(l));
          updated.links = mergeParentBodyAndHeadLinks(
            nextBodyLinks,
            headOnlyLinks,
            preRenameTasksMap,
            new Set([taskId]),
          );
        }
      }
    }

    const next = cloneState(this.current);
    setOwnTask(next.tasks, taskId, updated);
    syncReferencingBodyWikilinks(next.tasks, taskId, existing.title, title, preRenameTasksMap);
    return this.commit(next);
  }

  /**
   * Updates a task's Markdown body and recomputes deduplicated wikilinks.
   */
  updateTaskBody(taskId: string, body: string): EngineState {
    const existing = getOwnTask(this.current.tasks, taskId);
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (isExternalTask(existing)) {
      throw new Error(
        `Read-only external note "${existing.title}" body cannot be modified; open the note directly instead.`,
      );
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
    setOwnTask(next.tasks, taskId, {
      ...cloneTaskNode(existing),
      body,
      links,
    });
    return this.commit(next);
  }

  /**
   * Anchors a task as a Stone (`anchored: true` + `due`) or unanchors it back to Liquid.
   */
  setAnchored(taskId: string, anchored: boolean, due?: string): EngineState {
    const existing = getOwnTask(this.current.tasks, taskId);
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (anchored) {
      if (!due) {
        throw new Error(`Setting anchored=true on task "${taskId}" requires a "due" timestamp.`);
      }
      if (Number.isNaN(parseTimestampInTimeZone(due, this.timeOptions))) {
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

    setOwnTask(next.tasks, taskId, updated);
    return this.commit(next);
  }

  /**
   * Anchors a task as a Stone at its current calculated position on the Agenda timeline
   * (`slot.start`, preserving the full calendar date across midnight rollovers) — never `now()`.
   */
  anchorAtCurrentPosition(taskId: string, currentTime: Date): EngineState {
    const existing = getOwnTask(this.current.tasks, taskId);
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const slots = this.getTimeline(currentTime);
    const slot = slots.find((s) => s.kind === 'task' && s.task.id === taskId);
    if (!slot || slot.kind !== 'task') {
      throw new Error(`Task "${taskId}" is not on the active Agenda timeline.`);
    }
    const dueIso = formatLocalIsoDateTime(slot.start, this.timeOptions);
    return this.setAnchored(taskId, true, dueIso);
  }

  /**
   * Marks a task as 'done' or 'todo'.
   * Completed tasks remain in `nowOrder` (so they stay visible in the Agenda view with 0m timeline
   * duration and completed styling), while completed tasks in `laterOrder` or `triageQueue` are
   * pruned from those queues.
   */
  setStatus(taskId: string, status: 'todo' | 'done', timestamp: Date = new Date()): EngineState {
    const existing = getOwnTask(this.current.tasks, taskId);
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (existing.status === status) {
      return this.current;
    }

    const next = cloneState(this.current);
    const updatedTask: TaskNode = {
      ...cloneTaskNode(existing),
      status,
    };
    if (status === 'done') {
      updatedTask.completedAt = timestamp.toISOString();
    } else {
      delete updatedTask.completedAt;
    }
    setOwnTask(next.tasks, taskId, updatedTask);
    syncReferencingBodyCheckboxes(next.tasks, taskId);

    if (status === 'done') {
      next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
      next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
      if (next.phase === 'triage' && next.triageQueue.length === 0) {
        next.phase = 'agenda';
      }
    }

    return this.commit(next);
  }

  /**
   * Clears all completed (`status === 'done'`) task IDs from `nowOrder` (or removes completed
   * direct subtask wikilinks/checkboxes from `parentTaskId` when clearing inside a sub-agenda) so
   * `nowOrder` and `stream-and-stones.md` never accumulate unboundedly while task `.md` files remain intact.
   */
  clearDoneFromAgenda(parentTaskId?: string | null): EngineState {
    if (parentTaskId) {
      const parent = getOwnTask(this.current.tasks, parentTaskId);
      if (!parent || isExternalTask(parent)) {
        return this.current;
      }
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
      const doneDirectIds = new Set(
        getDirectLinkedTaskIds(parent, allTasksMap, { includeDone: true, linkIndex }).filter(
          (id) => getOwnTask(this.current.tasks, id)?.status === 'done',
        ),
      );
      if (doneDirectIds.size === 0) {
        return this.current;
      }
      const updatedParent = this.unlinkTasksFromParentNode(
        parent,
        doneDirectIds,
        allTasksMap,
        linkIndex,
      );
      const next = cloneState(this.current);
      setOwnTask(next.tasks, parentTaskId, updatedParent);
      return this.commit(next);
    }

    const filteredNow = this.current.nowOrder.filter(
      (id) => getOwnTask(this.current.tasks, id)?.status !== 'done',
    );
    if (filteredNow.length === this.current.nowOrder.length) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.nowOrder = filteredNow;
    return this.commit(next);
  }

  /**
   * Removes any item (`todo` or `done`) from the active Agenda (or from parent task's
   * sub-agenda links) with full Undo/Redo support, without deleting its .md file.
   */
  removeFromAgenda(taskId: string, parentTaskId?: string | null): EngineState {
    if (parentTaskId) {
      const parent = getOwnTask(this.current.tasks, parentTaskId);
      if (!parent || isExternalTask(parent)) {
        return this.current;
      }
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      let activeIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
      const resolve = (rawLink: string): TaskNode | undefined => {
        if (!activeIndex && !allTasksMap.has(rawLink)) {
          activeIndex = buildTaskLinkIndex(allTasksMap);
        }
        return resolveLinkedTask(rawLink, allTasksMap, activeIndex);
      };
      const targetResolved = resolve(taskId);
      const targetId = targetResolved ? targetResolved.id : taskId;

      const hadHeadLink = parent.links.some((rawLink) => resolve(rawLink)?.id === targetId);
      const hadDirectLink = getDirectLinkedTaskIds(parent, allTasksMap, {
        includeDone: true,
        linkIndex: activeIndex,
      }).includes(targetId);
      if (!hadDirectLink && !hadHeadLink) {
        return this.current;
      }
      const updatedParent = this.unlinkTasksFromParentNode(
        parent,
        new Set([targetId]),
        allTasksMap,
        activeIndex,
      );
      const next = cloneState(this.current);
      setOwnTask(next.tasks, parentTaskId, updatedParent);
      return this.commit(next);
    }

    if (!this.current.nowOrder.includes(taskId)) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
    return this.commit(next);
  }

  /**
   * Replaces the active Agenda (`nowOrder`) with the given task IDs, transitioning to 'agenda'.
   */
  replaceAgenda(taskIds: readonly string[]): EngineState {
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of taskIds) {
      if (!seen.has(id) && hasOwnTask(this.current.tasks, id)) {
        seen.add(id);
        validIds.push(id);
      }
    }
    const next = cloneState(this.current);
    next.nowOrder = validIds;
    next.triageQueue = next.triageQueue.filter((id) => !seen.has(id));
    next.laterOrder = next.laterOrder.filter((id) => !seen.has(id));
    next.phase = 'agenda';
    if (areStatesEqual(this.current, next)) {
      return this.current;
    }
    return this.commit(next);
  }

  /**
   * Computes the exact insertion index in `order` so a materialized Ghost fills `[ghost.start, ghost.end]`:
   * - Inserts before the earlier of `ghost.beforeLiquidTaskId` and `ghost.beforeStoneTaskId`
   *   (preventing a jumped liquid task ahead of the Stone from re-emitting the same Ghost gap).
   * - Also inserts ahead of any earlier out-of-order active Stone whose scheduled end extends past
   *   `ghost.start` (which would otherwise constrain the materialized task's `minStartMs`).
   */
  private resolveGhostInsertIndex(
    order: readonly string[],
    ghost: GhostSlot,
    allTasksMap: ReadonlyMap<string, TaskNode>,
    linkIndex?: TaskLinkIndex,
    excludeRollupIds?: Iterable<string>,
  ): number {
    let insertIdx = order.length;
    const stoneIdx = order.indexOf(ghost.beforeStoneTaskId);
    if (stoneIdx !== -1 && stoneIdx < insertIdx) {
      insertIdx = stoneIdx;
    }
    if (ghost.beforeLiquidTaskId !== undefined) {
      const liquidIdx = order.indexOf(ghost.beforeLiquidTaskId);
      if (liquidIdx !== -1 && liquidIdx < insertIdx) {
        insertIdx = liquidIdx;
      }
    }

    const ghostStartMs = ghost.start.getTime();
    if (!Number.isNaN(ghostStartMs)) {
      let activeIndex = linkIndex;
      for (let k = 0; k < insertIdx; k++) {
        const task = allTasksMap.get(order[k]!);
        if (!task || !task.anchored || task.status === 'done' || !task.due) {
          continue;
        }
        const dueMs = parseTimestampInTimeZone(task.due, this.timeOptions);
        if (Number.isNaN(dueMs)) {
          continue;
        }
        if (dueMs > ghostStartMs) {
          insertIdx = k;
          break;
        }
        let durationMinutes = normalizeDuration(task.duration);
        if (dueMs + durationMinutes * 60_000 <= ghostStartMs && task.links.length > 0) {
          if (!activeIndex) {
            activeIndex = buildTaskLinkIndex(allTasksMap);
          }
          durationMinutes = calculateRollupSummary(
            task.id,
            allTasksMap,
            activeIndex,
            excludeRollupIds,
          ).rollupMinutes;
        }
        if (dueMs + durationMinutes * 60_000 > ghostStartMs) {
          insertIdx = k;
          break;
        }
      }
    }

    return insertIdx;
  }

  /**
   * Materializes an ephemeral Ghost slot into a concrete liquid TaskNode
   * inserted at the exact slot that fills the Ghost gap.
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
    const allTasksMap = toTaskMap(Object.values(this.current.tasks));
    const insertIdx = this.resolveGhostInsertIndex(next.nowOrder, ghost, allTasksMap);
    setOwnTask(next.tasks, id, task);
    next.nowOrder.splice(insertIdx, 0, id);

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
    options?: { readonly includeDone?: boolean },
  ): EngineState {
    const allowDone = Boolean(options?.includeDone && targetPhase === 'agenda');
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of taskIds) {
      if (seen.has(id)) {
        continue;
      }
      const task = getOwnTask(this.current.tasks, id);
      if (task && (task.status === 'todo' || (allowDone && task.status === 'done'))) {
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
   * Digests a single Markdown file's single-layer links & todos (no recursive traversal):
   * - Resolves existing tasks from wikilinks and plain `- [ ]` / `- [x]` todos in the body & head
   * - Materializes new tasks (or adopts semi-prepared `.md` files) for plain `- [ ]` todos and uncreated `- [ ] [[...]]` links
   * - Synchronizes the `links: [...]` list in the YAML frontmatter head and upgrades plain `- [ ]` lines to `- [ ] [[id|title]]`
   * - Loads the resolved tasks into Triage or Agenda without moving files (with non-destructive empty-load guard).
   */
  loadFromLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: LoadFromLinkFileOptions,
  ): SingleLayerLinkResult {
    // Never digest or overwrite internal workspace state (`stream-and-stones.md`)
    // or audit history (`agenda-history.md`) files.
    if (isWorkspaceMetaMarkdown(markdown) || isAgendaHistoryMarkdown(markdown)) {
      return {
        taskIds: [],
        unresolvedLinks: [],
        sourceTitle: isAgendaHistoryMarkdown(markdown)
          ? 'Agenda History'
          : 'Stream & Stones Workspace',
        skippedDoneIds: [],
        createdTaskIds: [],
        adoptedTaskPaths: {},
        digestedMarkdown: markdown,
        digestedContentChanged: false,
        applied: false,
      };
    }

    const includeDone = this.resolveLinkFileIncludeDone(markdown, targetPhase, options);
    const digested = this.runLinkFileDigestion(markdown, includeDone, options);
    const createdTaskIds = digested.createdTasks.map((t) => t.id);

    let parsedSourceTask: TaskNode | null = null;
    if (!isAgendaExportMarkdown(markdown)) {
      try {
        const parsedTask = parseTaskMarkdown(markdown);
        if (hasOwnTask(this.current.tasks, parsedTask.id)) {
          parsedSourceTask = parsedTask;
        }
      } catch {
        parsedSourceTask = null;
      }
    }

    // Non-destructive guard: never wipe the current Agenda/Triage when nothing resolved.
    if (digested.taskIds.length === 0) {
      if (digested.createdTasks.length > 0 || parsedSourceTask) {
        const next = cloneState(this.current);
        for (const created of digested.createdTasks) {
          setOwnTask(next.tasks, created.id, created);
        }
        if (parsedSourceTask && hasOwnTask(next.tasks, parsedSourceTask.id)) {
          setOwnTask(next.tasks, parsedSourceTask.id, {
            ...cloneTaskNode(parsedSourceTask),
            body: digested.updatedBody.replace(/^\r?\n/, ''),
            links: [...digested.headLinks],
          });
        }
        if (!areStatesEqual(this.current, next)) {
          this.commit(next);
        }
      }
      return {
        taskIds: [],
        unresolvedLinks: digested.unresolvedLinks,
        sourceTitle: digested.sourceTitle,
        skippedDoneIds: digested.skippedDoneIds,
        createdTaskIds,
        adoptedTaskPaths: digested.adoptedTaskPaths,
        digestedMarkdown: digested.digestedMarkdown,
        digestedContentChanged: digested.contentChanged,
        applied: false,
      };
    }

    const next = cloneState(this.current);
    for (const created of digested.createdTasks) {
      setOwnTask(next.tasks, created.id, created);
    }
    if (parsedSourceTask && hasOwnTask(next.tasks, parsedSourceTask.id)) {
      setOwnTask(next.tasks, parsedSourceTask.id, {
        ...cloneTaskNode(parsedSourceTask),
        body: digested.updatedBody.replace(/^\r?\n/, ''),
        links: [...digested.headLinks],
      });
    }

    const allowDone = Boolean(includeDone && targetPhase === 'agenda');
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of digested.taskIds) {
      if (seen.has(id)) {
        continue;
      }
      const task = getOwnTask(next.tasks, id);
      if (task && (task.status === 'todo' || (allowDone && task.status === 'done'))) {
        seen.add(id);
        validIds.push(id);
      }
    }

    next.phase = targetPhase;
    if (targetPhase === 'triage') {
      next.triageQueue = validIds;
      next.nowOrder = [];
      next.laterOrder = [];
    } else if (options?.mode === 'append') {
      const loadedSet = new Set(validIds);
      const existingNowSet = new Set(this.current.nowOrder);
      next.nowOrder = [...this.current.nowOrder, ...validIds.filter((id) => !existingNowSet.has(id))];
      next.triageQueue = this.current.triageQueue.filter((id) => !loadedSet.has(id));
      next.laterOrder = this.current.laterOrder.filter((id) => !loadedSet.has(id));
    } else {
      next.nowOrder = validIds;
      next.triageQueue = [];
      next.laterOrder = [];
    }

    if (!areStatesEqual(this.current, next)) {
      this.commit(next);
    }

    return {
      taskIds: digested.taskIds,
      unresolvedLinks: digested.unresolvedLinks,
      sourceTitle: digested.sourceTitle,
      skippedDoneIds: digested.skippedDoneIds,
      createdTaskIds,
      adoptedTaskPaths: digested.adoptedTaskPaths,
      digestedMarkdown: digested.digestedMarkdown,
      digestedContentChanged: digested.contentChanged,
      applied: true,
      appliedTaskIds: validIds,
    };
  }

  /**
   * Resolves which tasks a single Markdown link file would load (pure, no commit).
   */
  previewLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: LoadFromLinkFileOptions,
  ): SingleLayerLinkResult {
    if (isWorkspaceMetaMarkdown(markdown) || isAgendaHistoryMarkdown(markdown)) {
      return {
        taskIds: [],
        unresolvedLinks: [],
        sourceTitle: isAgendaHistoryMarkdown(markdown)
          ? 'Agenda History'
          : 'Stream & Stones Workspace',
        skippedDoneIds: [],
        createdTaskIds: [],
        adoptedTaskPaths: {},
        digestedMarkdown: markdown,
        digestedContentChanged: false,
      };
    }
    const includeDone = this.resolveLinkFileIncludeDone(markdown, targetPhase, options);
    const digested = this.runLinkFileDigestion(markdown, includeDone, options);
    return {
      taskIds: digested.taskIds,
      unresolvedLinks: digested.unresolvedLinks,
      sourceTitle: digested.sourceTitle,
      skippedDoneIds: digested.skippedDoneIds,
      createdTaskIds: digested.createdTasks.map((t) => t.id),
      adoptedTaskPaths: digested.adoptedTaskPaths,
      digestedMarkdown: digested.digestedMarkdown,
      digestedContentChanged: digested.contentChanged,
    };
  }

  private runLinkFileDigestion(
    markdown: string,
    includeDone: boolean,
    options?: LoadFromLinkFileOptions,
  ): DigestMarkdownResult {
    const timestamp = options?.timestamp ?? new Date();
    const reservedIds = new Set<string>();
    const isExportSnapshot = isAgendaExportMarkdown(markdown);
    let excludeTaskId = options?.excludeTaskId;
    if (!excludeTaskId && !isExportSnapshot) {
      try {
        const parsed = parseTaskMarkdown(markdown);
        if (hasOwnTask(this.current.tasks, parsed.id)) {
          excludeTaskId = parsed.id;
        }
      } catch {
        // Not a strict task file
      }
    }
    return digestMarkdownForTasks(markdown, {
      tasks: Object.values(this.current.tasks),
      allocateId: (title) => this.allocateUniqueIdWithReserved(title, timestamp, reservedIds),
      defaultDurationMinutes: this._defaultDurationMinutes,
      excludeTaskId,
      includeDone,
      materializeCheckboxWikilinks: !isExportSnapshot,
      materializeBulletWikilinks: false,
      semiPreparedFiles: options?.semiPreparedFiles,
      syncExistingCheckboxes: !isExportSnapshot,
      hydrateExternalFilesAsReadOnly: isExportSnapshot,
      preserveSourceMarkdown: isExportSnapshot,
    });
  }

  /**
   * Digests a parent task's Markdown body and head when opening it for Sub-Agenda view:
   * - Incorporates optional fresh Markdown read from disk/Vault
   * - Converts plain `- [ ] Title` / `- [x] Title` todos into linked tasks (`- [ ] [[id|Title]]`)
   * - Materializes or adopts uncreated `- [ ] [[Target]]` and `- [[Target]]` subtasks
   * - Synchronizes the `links: [...]` array in the parent task's YAML frontmatter head.
   */
  digestSubAgenda(
    parentTaskId: string,
    options: DigestSubAgendaOptions = {},
  ): DigestSubAgendaResult {
    const existingParent = Object.prototype.hasOwnProperty.call(this.current.tasks, parentTaskId)
      ? this.current.tasks[parentTaskId]
      : undefined;
    if (!existingParent || isExternalTask(existingParent)) {
      return {
        parentTaskId,
        taskIds: [],
        createdTaskIds: [],
        adoptedTaskPaths: {},
        changed: false,
      };
    }

    const timestamp = options.timestamp ?? new Date();
    const reservedIds = new Set<string>([parentTaskId]);
    let baseParent = cloneTaskNode(existingParent);

    if (options.freshMarkdown !== undefined) {
      const { task: parsedFresh } = parseSemiPreparedTaskMarkdown(options.freshMarkdown, {
        fallbackTitle: existingParent.title,
        allocateId: () => parentTaskId,
        defaultStatus: existingParent.status,
        defaultDurationMinutes: existingParent.duration,
      });
      baseParent = {
        ...parsedFresh,
        id: parentTaskId,
      };
    }

    const parentMarkdown =
      options.freshMarkdown !== undefined
        ? options.freshMarkdown
        : serializeTaskMarkdown(baseParent);

    const digested = digestMarkdownForTasks(parentMarkdown, {
      tasks: Object.values(this.current.tasks),
      allocateId: (title) => this.allocateUniqueIdWithReserved(title, timestamp, reservedIds),
      defaultDurationMinutes: this._defaultDurationMinutes,
      excludeTaskId: parentTaskId,
      includeDone: true,
      materializeCheckboxWikilinks: true,
      materializeBulletWikilinks: true,
      semiPreparedFiles: options.semiPreparedFiles,
      syncExistingCheckboxes: true,
    });

    const updatedParent: TaskNode = {
      ...baseParent,
      body: digested.updatedBody.replace(/^\r?\n/, ''),
      links: [...digested.headLinks],
    };

    const changed =
      digested.createdTasks.length > 0 || !areTasksEqual(existingParent, updatedParent);
    let proseOnlyLinksDrift = false;
    if (
      changed &&
      options.freshMarkdown === undefined &&
      digested.createdTasks.length === 0 &&
      existingParent.body === updatedParent.body
    ) {
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const nextHeadSet = new Set(updatedParent.links);
      const bodyWikilinksSet = new Set(extractWikilinks(existingParent.body ?? ''));
      const removedLinks = existingParent.links.filter((l) => !nextHeadSet.has(l));
      const addedLinks = updatedParent.links.filter((l) => !existingParent.links.includes(l));
      let driftLinkIndex: TaskLinkIndex | undefined;
      proseOnlyLinksDrift =
        addedLinks.length === 0 &&
        removedLinks.length > 0 &&
        removedLinks.every((l) => {
          if (!bodyWikilinksSet.has(l)) {
            return false;
          }
          if (!driftLinkIndex && !allTasksMap.has(l)) {
            driftLinkIndex = buildTaskLinkIndex(allTasksMap);
          }
          return !resolveLinkedTask(l, allTasksMap, driftLinkIndex);
        });
    }
    const externalSyncOnly =
      (options.freshMarkdown !== undefined &&
        digested.createdTasks.length === 0 &&
        !digested.contentChanged) ||
      proseOnlyLinksDrift;

    if (changed) {
      const next = cloneState(this.current);
      for (const created of digested.createdTasks) {
        setOwnTask(next.tasks, created.id, created);
      }
      setOwnTask(next.tasks, parentTaskId, updatedParent);
      if (!areStatesEqual(this.current, next)) {
        if (externalSyncOnly) {
          this.syncExternalState(next);
        } else {
          this.commit(next);
        }
      }
    }

    return {
      parentTaskId,
      taskIds: digested.taskIds,
      createdTaskIds: digested.createdTasks.map((t) => t.id),
      adoptedTaskPaths: digested.adoptedTaskPaths,
      changed,
      externalSyncOnly: changed && externalSyncOnly,
    };
  }

  /**
   * Exported Agenda files (`type: stream-and-stones-agenda`) reload faithfully into Agenda,
   * including `done` tasks (shown at 0m per 060/063), unless the caller decides explicitly.
   */
  private resolveLinkFileIncludeDone(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: ExtractSingleLayerOptions,
  ): boolean {
    return options?.includeDone ?? (targetPhase === 'agenda' && isAgendaExportMarkdown(markdown));
  }

  /**
   * Exports the current calculated Agenda timeline into a standalone Markdown file
   * containing single-layer wikilinks that can later be loaded back into Triage or Agenda.
   */
  exportAgendaMarkdown(
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'> & {
      readonly taskIds?: readonly string[];
    },
  ): string {
    const targetIds = options?.taskIds ?? this.current.nowOrder;
    const agendaTasks: TaskNode[] = [];
    for (const id of targetIds) {
      const task = getOwnTask(this.current.tasks, id);
      if (task) {
        agendaTasks.push(task);
      }
    }
    const allTasks = Object.values(this.current.tasks);
    const timeOptions = options?.timeOptions ?? this.timeOptions;
    const translate = options?.translate ?? createTranslator(undefined, timeOptions.locale);
    const slots = calculateTimeline(agendaTasks, currentTime, allTasks, timeOptions);
    return buildAgendaExportMarkdown({
      ...options,
      timeOptions,
      translate,
      slots,
      exportedAt: currentTime,
    });
  }

  /**
   * Computes a single-layer sub-agenda timeline for `parentTaskId` using its direct linked
   * subtasks (including completed `done` subtasks, which collapse to 0m timeline duration)
   * while preserving full-workspace rollup lookups for each subtask.
   */
  getSubAgendaTimeline(parentTaskId: string, currentTime: Date): TimelineSlot[] {
    const parent = Object.prototype.hasOwnProperty.call(this.current.tasks, parentTaskId)
      ? this.current.tasks[parentTaskId]
      : undefined;
    if (!parent || (!parent.body && parent.links.length === 0)) {
      return [];
    }
    const allTasksMap = toTaskMap(Object.values(this.current.tasks));
    const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
    const directIds = getDirectLinkedTaskIds(parent, allTasksMap, {
      includeDone: true,
      linkIndex,
    });
    const directTasks: TaskNode[] = [];
    for (const id of directIds) {
      const child = allTasksMap.get(id);
      if (child) {
        directTasks.push(child);
      }
    }
    return calculateTimeline(
      directTasks,
      currentTime,
      allTasksMap,
      this.timeOptions,
      linkIndex,
      [parentTaskId],
    );
  }

  /**
   * Anchors a subtask as a Stone at its calculated position inside a parent task's sub-agenda.
   */
  anchorAtSubAgendaPosition(
    parentTaskId: string,
    taskId: string,
    currentTime: Date,
  ): EngineState {
    const existing = Object.prototype.hasOwnProperty.call(this.current.tasks, taskId)
      ? this.current.tasks[taskId]
      : undefined;
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const slots = this.getSubAgendaTimeline(parentTaskId, currentTime);
    const slot = slots.find((s) => s.kind === 'task' && s.task.id === taskId);
    if (!slot || slot.kind !== 'task') {
      throw new Error(`Task "${taskId}" is not on the active sub-agenda timeline.`);
    }
    const dueIso = formatLocalIsoDateTime(slot.start, this.timeOptions);
    return this.setAnchored(taskId, true, dueIso);
  }

  /**
   * Creates a new flat task file and links it directly into `parentTaskId`'s body/links
   * so it appears immediately inside that task's sub-agenda.
   */
  addSubtaskToParent(
    parentTaskId: string,
    rawTitle: string,
    options: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly duration?: number;
    } = {},
    timestamp: Date = new Date(),
  ): TaskNode {
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    if (isExternalTask(parent)) {
      throw new Error(
        `Read-only external note "${parent.title}" cannot be modified as a Sub-Agenda; use Open note or Load .md file.`,
      );
    }
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const duration =
      options.duration !== undefined && Number.isFinite(options.duration) && options.duration >= 0
        ? Math.round(options.duration)
        : this._defaultDurationMinutes;
    const child: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    setOwnTask(next.tasks, id, child);
    const allTasksMap = toTaskMap(Object.values(next.tasks));
    const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
    setOwnTask(
      next.tasks,
      parentTaskId,
      this.linkChildIntoParentNode(parent, child, allTasksMap, options, linkIndex),
    );

    this.commit(next);
    return child;
  }

  /**
   * Materializes an ephemeral Ghost slot inside a task's sub-agenda by creating a new flat task
   * with the gap's duration and linking it at the exact slot that fills the Ghost gap.
   */
  materializeGhostInSubAgenda(
    parentTaskId: string,
    ghost: GhostSlot,
    rawTitle: string,
    timestamp: Date = new Date(),
  ): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot materialize a Ghost slot with an empty title.');
    }
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    let beforeTaskId: string | null = ghost.beforeLiquidTaskId ?? ghost.beforeStoneTaskId ?? null;
    if (parent && !isExternalTask(parent)) {
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
      const directIds = getDirectLinkedTaskIds(parent, allTasksMap, {
        includeDone: true,
        linkIndex,
      });
      const insertIdx = this.resolveGhostInsertIndex(directIds, ghost, allTasksMap, linkIndex, [
        parentTaskId,
      ]);
      beforeTaskId = insertIdx < directIds.length ? directIds[insertIdx]! : null;
    }
    return this.addSubtaskToParent(
      parentTaskId,
      title,
      {
        beforeTaskId,
        duration: Math.max(1, Math.round(ghost.durationMinutes)),
      },
      timestamp,
    );
  }

  /**
   * Reorders a liquid subtask up (negative `delta`) or down (positive `delta`) among a parent
   * task's direct subtasks in a single atomic commit, updating both `parent.links` and the
   * parent's Markdown wikilink order.
   */
  reorderSubtaskInParent(
    parentTaskId: string,
    taskId: string,
    delta: number,
  ): EngineState {
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    if (isExternalTask(parent)) {
      return this.current;
    }
    const target = getOwnTask(this.current.tasks, taskId);
    const totalSteps = Math.abs(Math.trunc(delta));
    if (
      !target ||
      target.anchored ||
      (target.status === 'done' &&
        Boolean(target.completedAt) &&
        isValidIsoTimestamp(target.completedAt!)) ||
      totalSteps === 0
    ) {
      return this.current;
    }

    const stepDir: -1 | 1 = delta < 0 ? -1 : 1;
    const allTasksMap = toTaskMap(Object.values(this.current.tasks));
    const updatedParent = cloneTaskNode(parent);
    let sharedLinkIndex = this.buildLinkIndexIfNeeded(updatedParent, allTasksMap);
    const resolveLink = (rawLink: string): TaskNode | undefined => {
      if (!sharedLinkIndex && !allTasksMap.has(rawLink)) {
        sharedLinkIndex = buildTaskLinkIndex(allTasksMap);
      }
      return resolveLinkedTask(rawLink, allTasksMap, sharedLinkIndex);
    };
    let changed = false;

    for (let step = 0; step < totalSteps; step++) {
      const directIds = getDirectLinkedTaskIds(updatedParent, allTasksMap, {
        includeDone: true,
        linkIndex: sharedLinkIndex,
      });
      const currentPos = directIds.indexOf(taskId);
      if (currentPos === -1) {
        break;
      }
      const nextPos = currentPos + stepDir;
      if (nextPos < 0 || nextPos >= directIds.length) {
        break;
      }
      const swapWithId = directIds[nextPos]!;

      const nextBody = swapLinkedLinesInBody(
        updatedParent.body,
        taskId,
        swapWithId,
        allTasksMap,
        sharedLinkIndex,
      );
      if (nextBody !== undefined && nextBody !== updatedParent.body) {
        updatedParent.body = nextBody;
        updatedParent.links = mergeParentBodyAndHeadLinks(
          extractWikilinks(nextBody),
          updatedParent.links,
          allTasksMap,
          new Set([parentTaskId]),
          sharedLinkIndex,
        );
        changed = true;
      } else {
        // Check if one task is in body and the other is head-only: since `getDirectLinkedTaskIds`
        // always orders body links ahead of head-only links, materialize the head-only link into
        // the body at the swapped position so the reorder takes effect immediately.
        const bodyLinkIds = new Set(
          updatedParent.body
            ? extractWikilinks(updatedParent.body)
                .map((l) => resolveLink(l)?.id)
                .filter((id): id is string => Boolean(id))
            : [],
        );
        const taskInBody = bodyLinkIds.has(taskId);
        const swapInBody = bodyLinkIds.has(swapWithId);

        if (taskInBody !== swapInBody) {
          const headOnlyId = taskInBody ? swapWithId : taskId;
          const bodyAnchorId = taskInBody ? taskId : swapWithId;
          const headOnlyTask = getOwnTask(this.current.tasks, headOnlyId);
          if (headOnlyTask) {
            // If moving the head-only task UP (`stepDir < 0`), place it before the body anchor;
            // if moving the body task DOWN (`stepDir > 0`), place the head-only task before it too.
            const placeBefore =
              (headOnlyId === taskId && stepDir < 0) || (bodyAnchorId === taskId && stepDir > 0);
            const linkedParent = this.linkChildIntoParentNode(
              updatedParent,
              headOnlyTask,
              allTasksMap,
              placeBefore ? { beforeTaskId: bodyAnchorId } : { afterTaskId: bodyAnchorId },
              sharedLinkIndex,
            );
            updatedParent.body = linkedParent.body;
            updatedParent.links = linkedParent.links;
            changed = true;
          } else {
            break;
          }
        } else {
          const links = [...updatedParent.links];
          const linkIdxA = links.findIndex((l) => resolveLink(l)?.id === taskId);
          const linkIdxB = links.findIndex((l) => resolveLink(l)?.id === swapWithId);
          if (linkIdxA === -1 || linkIdxB === -1) {
            break;
          }
          const tmp = links[linkIdxA]!;
          links[linkIdxA] = links[linkIdxB]!;
          links[linkIdxB] = tmp;
          updatedParent.links = links;
          changed = true;
        }
      }
    }

    if (!changed) {
      return this.current;
    }

    const next = cloneState(this.current);
    setOwnTask(next.tasks, parentTaskId, updatedParent);
    return this.commit(next);
  }

  /**
   * Exports a task's sub-agenda timeline into a standalone Markdown file.
   */
  exportSubAgendaMarkdown(
    parentTaskId: string,
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'>,
  ): string {
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    const slots = this.getSubAgendaTimeline(parentTaskId, currentTime);
    const timeOptions = options?.timeOptions ?? this.timeOptions;
    const translate = options?.translate ?? createTranslator(undefined, timeOptions.locale);
    return buildAgendaExportMarkdown({
      title: parent?.title,
      ...options,
      timeOptions,
      translate,
      slots,
      exportedAt: currentTime,
    });
  }

  /**
   * Builds a `TaskLinkIndex` only when `task` contains at least one non-ID link
   * (title, path, external note, unresolved prose, or plain checkbox) that would
   * otherwise trigger fallback scans inside `resolveLinkedTask`.
   */
  private buildLinkIndexIfNeeded(
    task: TaskNode,
    allTasksMap: ReadonlyMap<string, TaskNode>,
  ): TaskLinkIndex | undefined {
    for (const rawLink of task.links) {
      if (!allTasksMap.has(rawLink)) {
        return buildTaskLinkIndex(allTasksMap);
      }
    }
    if (task.body) {
      for (const rawLink of extractWikilinks(task.body)) {
        if (!allTasksMap.has(rawLink)) {
          return buildTaskLinkIndex(allTasksMap);
        }
      }
      if (/^[ \t]*[-*+]\s+\[[ xX]\]\s+/m.test(task.body)) {
        return buildTaskLinkIndex(allTasksMap);
      }
    }
    return undefined;
  }

  /**
   * Returns a cloned parent task with `child` linked into its body & frontmatter `links`
   * using the canonical wikilink target (`externalPath` when safe, otherwise `child.id`).
   */
  private linkChildIntoParentNode(
    parent: TaskNode,
    child: TaskNode,
    allTasksMap: ReadonlyMap<string, TaskNode>,
    placement: { readonly afterTaskId?: string | null; readonly beforeTaskId?: string | null },
    linkIndex?: TaskLinkIndex,
  ): TaskNode {
    const updatedParent = cloneTaskNode(parent);
    const linkTarget = getTaskLinkTarget(child);
    const updatedBody = insertWikilinkLineIntoBody(
      updatedParent.body,
      updatedParent.title,
      linkTarget,
      child.title,
      allTasksMap,
      placement,
      child.status,
      linkIndex,
    );
    updatedParent.body = updatedBody;
    updatedParent.links = mergeParentBodyAndHeadLinks(
      extractWikilinks(updatedBody),
      [...updatedParent.links, linkTarget],
      allTasksMap,
      new Set([parent.id]),
      linkIndex,
    );
    return updatedParent;
  }

  /**
   * Returns a cloned parent task with all links/body lines referencing `removeIds` stripped cleanly.
   */
  private unlinkTasksFromParentNode(
    parent: TaskNode,
    removeIds: ReadonlySet<string>,
    allTasksMap: ReadonlyMap<string, TaskNode>,
    linkIndex?: TaskLinkIndex,
  ): TaskNode {
    const updatedParent = cloneTaskNode(parent);
    let activeIndex = linkIndex;
    const resolve = (rawLink: string): TaskNode | undefined => {
      if (!activeIndex && !allTasksMap.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(allTasksMap);
      }
      return resolveLinkedTask(rawLink, allTasksMap, activeIndex);
    };
    const filteredLinks = updatedParent.links.filter((rawLink) => {
      const resolved = resolve(rawLink);
      return !resolved || !removeIds.has(resolved.id);
    });
    if (updatedParent.body !== undefined) {
      updatedParent.body = unlinkTasksFromParentBody(updatedParent.body, removeIds, resolve);
      const bodyLinks = extractWikilinks(updatedParent.body);
      updatedParent.links = mergeParentBodyAndHeadLinks(
        bodyLinks,
        filteredLinks,
        allTasksMap,
        removeIds,
        activeIndex,
      );
    } else {
      updatedParent.links = filteredLinks;
    }
    return updatedParent;
  }

  /**
   * Deduplicates `taskIds` against existing tasks and sorts IDs appearing in the active source
   * list (`nowOrder` or `sourceParentId`'s direct subtasks) in their visible source order.
   */
  private orderBatchInSource(
    taskIds: readonly string[],
    sourceParentId?: string | null,
    lookup?: { readonly taskMap: ReadonlyMap<string, TaskNode>; readonly linkIndex?: TaskLinkIndex },
  ): string[] {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const id of taskIds) {
      if (!seen.has(id) && hasOwnTask(this.current.tasks, id)) {
        seen.add(id);
        unique.push(id);
      }
    }
    if (unique.length <= 1) {
      return unique;
    }
    let sourceOrder: readonly string[];
    if (sourceParentId) {
      const parent = getOwnTask(this.current.tasks, sourceParentId);
      sourceOrder = parent
        ? getDirectLinkedTaskIds(
            parent,
            lookup?.taskMap ?? Object.values(this.current.tasks),
            { includeDone: true, linkIndex: lookup?.linkIndex },
          )
        : [];
    } else {
      sourceOrder = this.current.nowOrder;
    }
    if (sourceOrder.length === 0) {
      return unique;
    }
    const ordered: string[] = [];
    const placed = new Set<string>();
    for (const id of sourceOrder) {
      if (seen.has(id) && !placed.has(id)) {
        ordered.push(id);
        placed.add(id);
      }
    }
    for (const id of unique) {
      if (!placed.has(id)) {
        ordered.push(id);
      }
    }
    return ordered;
  }

  /**
   * Groups one or more existing tasks into an existing target parent task's sub-agenda
   * in a single atomic Undo commit, removing them from the active source (`nowOrder` or
   * `sourceParentId`) when `removeFromSource !== false`.
   */
  groupTasksIntoParent(
    childTaskIds: readonly string[],
    targetParentId: string,
    options?: {
      readonly sourceParentId?: string | null;
      readonly removeFromSource?: boolean;
    },
  ): GroupTasksResult {
    const targetParent = getOwnTask(this.current.tasks, targetParentId);
    if (!targetParent) {
      throw new Error(`Target parent task "${targetParentId}" not found.`);
    }
    if (isExternalTask(targetParent)) {
      throw new Error(
        `Read-only external note "${targetParent.title}" cannot be used as a Sub-Agenda group.`,
      );
    }

    const sourceParentId = options?.sourceParentId ?? null;
    if (sourceParentId) {
      const sourceParent = getOwnTask(this.current.tasks, sourceParentId);
      if (!sourceParent) {
        throw new Error(`Source parent task "${sourceParentId}" not found.`);
      }
      if (isExternalTask(sourceParent)) {
        throw new Error(
          `Read-only external note "${sourceParent.title}" cannot be modified as a Sub-Agenda.`,
        );
      }
    }

    const allTasksMap = toTaskMap(Object.values(this.current.tasks));
    const linkIndex = buildTaskLinkIndex(allTasksMap);
    const ordered = this.orderBatchInSource(childTaskIds, sourceParentId, {
      taskMap: allTasksMap,
      linkIndex,
    }).filter((id) => id !== targetParentId);
    if (ordered.length === 0) {
      return { parentTaskId: targetParentId, groupedTaskIds: [], createdParent: false };
    }

    const removeFromSource = options?.removeFromSource ?? true;
    const targetWasReachableFromOrdered =
      removeFromSource &&
      collectReachableTaskIds(ordered, allTasksMap, linkIndex).has(targetParentId);

    const next = cloneState(this.current);
    let updatedTarget = cloneTaskNode(targetParent);
    const existingTargetChildren = new Set(
      getDirectLinkedTaskIds(targetParent, allTasksMap, { includeDone: true, linkIndex }),
    );
    let targetChanged = false;

    for (const childId of ordered) {
      const child = getOwnTask(next.tasks, childId);
      if (!child || existingTargetChildren.has(childId)) {
        continue;
      }
      updatedTarget = this.linkChildIntoParentNode(updatedTarget, child, allTasksMap, {}, linkIndex);
      existingTargetChildren.add(childId);
      targetChanged = true;
    }

    if (targetChanged) {
      setOwnTask(next.tasks, targetParentId, updatedTarget);
    }

    if (removeFromSource) {
      const removeSet = new Set(ordered);
      if (sourceParentId && sourceParentId !== targetParentId) {
        const sourceParent = getOwnTask(next.tasks, sourceParentId);
        if (sourceParent) {
          let unlinkedSource = this.unlinkTasksFromParentNode(
            sourceParent,
            removeSet,
            allTasksMap,
            linkIndex,
          );
          setOwnTask(next.tasks, sourceParentId, unlinkedSource);
          if (targetWasReachableFromOrdered) {
            const afterMap = toTaskMap(Object.values(next.tasks));
            const afterIndex = buildTaskLinkIndex(afterMap);
            if (!collectReachableTaskIds([sourceParentId], afterMap, afterIndex).has(targetParentId)) {
              const targetNode = getOwnTask(next.tasks, targetParentId);
              if (targetNode) {
                const withTarget = this.linkChildIntoParentNode(
                  sourceParent,
                  targetNode,
                  afterMap,
                  { beforeTaskId: ordered[0]! },
                  afterIndex,
                );
                unlinkedSource = this.unlinkTasksFromParentNode(
                  withTarget,
                  removeSet,
                  afterMap,
                  afterIndex,
                );
                setOwnTask(next.tasks, sourceParentId, unlinkedSource);
              }
            }
          }
        }
      } else if (!sourceParentId) {
        let firstRemovedNowIdx = -1;
        for (let i = 0; i < next.nowOrder.length; i++) {
          if (removeSet.has(next.nowOrder[i]!)) {
            firstRemovedNowIdx = i;
            break;
          }
        }
        next.nowOrder = next.nowOrder.filter((id) => !removeSet.has(id));
        if (targetWasReachableFromOrdered && firstRemovedNowIdx !== -1) {
          const afterMap = toTaskMap(Object.values(next.tasks));
          const afterIndex = buildTaskLinkIndex(afterMap);
          const reachableFromActiveBuckets = collectReachableTaskIds(
            [...next.nowOrder, ...next.laterOrder, ...next.triageQueue],
            afterMap,
            afterIndex,
          );
          if (!reachableFromActiveBuckets.has(targetParentId)) {
            const clampedIdx = Math.max(0, Math.min(firstRemovedNowIdx, next.nowOrder.length));
            next.nowOrder.splice(clampedIdx, 0, targetParentId);
          }
        }
      }
    }

    if (areStatesEqual(this.current, next)) {
      return { parentTaskId: targetParentId, groupedTaskIds: [], createdParent: false };
    }

    this.commit(next);
    return { parentTaskId: targetParentId, groupedTaskIds: ordered, createdParent: false };
  }

  /**
   * Creates a new common parent task (default own duration 0m so timeline rollup equals the
   * exact sum of its children), links all selected tasks into it, places it at the first
   * grouped task's slot, and removes the grouped tasks from the active source in one atomic Undo commit.
   */
  groupTasksIntoNewParent(
    childTaskIds: readonly string[],
    rawParentTitle: string,
    options?: {
      readonly sourceParentId?: string | null;
      readonly duration?: number;
      readonly timestamp?: Date;
    },
  ): GroupTasksResult {
    const title = rawParentTitle.trim();
    if (title.length === 0) {
      throw new Error('Group title cannot be empty.');
    }
    const sourceParentId = options?.sourceParentId ?? null;
    let currentLookup: { taskMap: ReadonlyMap<string, TaskNode>; linkIndex: TaskLinkIndex } | undefined;
    if (sourceParentId) {
      const sourceParent = getOwnTask(this.current.tasks, sourceParentId);
      if (!sourceParent) {
        throw new Error(`Source parent task "${sourceParentId}" not found.`);
      }
      if (isExternalTask(sourceParent)) {
        throw new Error(
          `Read-only external note "${sourceParent.title}" cannot be modified as a Sub-Agenda.`,
        );
      }
      const currentTasksMap = toTaskMap(Object.values(this.current.tasks));
      currentLookup = { taskMap: currentTasksMap, linkIndex: buildTaskLinkIndex(currentTasksMap) };
    }

    const ordered = this.orderBatchInSource(childTaskIds, sourceParentId, currentLookup).filter(
      (id) => !sourceParentId || id !== sourceParentId,
    );
    if (ordered.length === 0) {
      throw new Error('Select at least one task to group.');
    }

    const timestamp = options?.timestamp ?? new Date();
    const parentId = this.allocateUniqueId(title, timestamp);
    const duration =
      options?.duration !== undefined && Number.isFinite(options.duration) && options.duration >= 0
        ? Math.round(options.duration)
        : 0;

    const next = cloneState(this.current);
    let newParent: TaskNode = {
      id: parentId,
      title,
      status: 'todo',
      anchored: false,
      duration,
      links: [],
      body: `# ${title}\n`,
    };
    setOwnTask(next.tasks, parentId, newParent);

    const allTasksMap = toTaskMap(Object.values(next.tasks));
    const nextLinkIndex = buildTaskLinkIndex(allTasksMap);
    for (const childId of ordered) {
      const child = getOwnTask(next.tasks, childId)!;
      newParent = this.linkChildIntoParentNode(newParent, child, allTasksMap, {}, nextLinkIndex);
    }
    setOwnTask(next.tasks, parentId, newParent);

    const removeSet = new Set(ordered);
    if (sourceParentId) {
      const sourceParent = getOwnTask(next.tasks, sourceParentId);
      if (sourceParent) {
        const firstChildId = ordered[0]!;
        const updatedSource = this.linkChildIntoParentNode(
          sourceParent,
          newParent,
          allTasksMap,
          { beforeTaskId: firstChildId },
          nextLinkIndex,
        );
        setOwnTask(
          next.tasks,
          sourceParentId,
          this.unlinkTasksFromParentNode(updatedSource, removeSet, allTasksMap, nextLinkIndex),
        );
      }
    } else {
      let insertIndex = next.nowOrder.length;
      for (let i = 0; i < next.nowOrder.length; i++) {
        if (removeSet.has(next.nowOrder[i]!)) {
          insertIndex = i;
          break;
        }
      }
      const filteredNow = next.nowOrder.filter((id) => !removeSet.has(id));
      const clampedIdx = Math.max(0, Math.min(insertIndex, filteredNow.length));
      filteredNow.splice(clampedIdx, 0, parentId);
      next.nowOrder = filteredNow;
    }

    this.commit(next);
    return { parentTaskId: parentId, groupedTaskIds: ordered, createdParent: true };
  }

  /**
   * Elevates one or more tasks out of `sourceParentId`'s sub-agenda to either an ancestor
   * sub-agenda (`target: 'parent'`) or the root Agenda (`target: 'root'`, either directly
   * after the parent task or straight to index 0 when `placement: 'top'`), in one atomic Undo commit.
   */
  elevateTasksFromSubAgenda(
    taskIds: readonly string[],
    sourceParentId: string,
    destination: ElevateDestination,
  ): ElevateTasksResult {
    const sourceParent = getOwnTask(this.current.tasks, sourceParentId);
    if (!sourceParent) {
      throw new Error(`Source parent task "${sourceParentId}" not found.`);
    }
    if (isExternalTask(sourceParent)) {
      throw new Error(
        `Read-only external note "${sourceParent.title}" cannot be modified as a Sub-Agenda.`,
      );
    }

    const allTasksMap = toTaskMap(Object.values(this.current.tasks));
    const linkIndex = buildTaskLinkIndex(allTasksMap);
    const directSet = new Set(
      getDirectLinkedTaskIds(sourceParent, allTasksMap, { includeDone: true, linkIndex }),
    );
    const ordered = this.orderBatchInSource(taskIds, sourceParentId, {
      taskMap: allTasksMap,
      linkIndex,
    }).filter((id) => directSet.has(id));
    if (ordered.length === 0) {
      return { elevatedTaskIds: [], destination };
    }

    if (destination.target === 'parent') {
      const targetParent = getOwnTask(this.current.tasks, destination.targetParentId);
      if (!targetParent) {
        throw new Error(`Destination parent task "${destination.targetParentId}" not found.`);
      }
      if (isExternalTask(targetParent)) {
        throw new Error(
          `Read-only external note "${targetParent.title}" cannot be modified as a Sub-Agenda.`,
        );
      }
      if (destination.targetParentId === sourceParentId) {
        return { elevatedTaskIds: [], destination };
      }
    }

    const next = cloneState(this.current);
    const removeSet = new Set(ordered);
    setOwnTask(
      next.tasks,
      sourceParentId,
      this.unlinkTasksFromParentNode(sourceParent, removeSet, allTasksMap, linkIndex),
    );

    if (destination.target === 'parent') {
      let updatedTarget = cloneTaskNode(getOwnTask(next.tasks, destination.targetParentId)!);
      const existingTargetDirect = new Set(
        getDirectLinkedTaskIds(updatedTarget, allTasksMap, { includeDone: true, linkIndex }),
      );
      let afterId: string | null = destination.afterTaskId ?? sourceParentId;
      for (const childId of ordered) {
        const child = getOwnTask(next.tasks, childId);
        if (!child) {
          continue;
        }
        if (childId === destination.targetParentId) {
          continue;
        }
        if (!existingTargetDirect.has(childId)) {
          updatedTarget = this.linkChildIntoParentNode(
            updatedTarget,
            child,
            allTasksMap,
            afterId ? { afterTaskId: afterId } : {},
            linkIndex,
          );
          existingTargetDirect.add(childId);
        }
        afterId = childId;
      }
      setOwnTask(next.tasks, destination.targetParentId, updatedTarget);
    } else {
      const placement = destination.placement ?? 'after-parent';
      next.triageQueue = next.triageQueue.filter((id) => !removeSet.has(id));
      next.laterOrder = next.laterOrder.filter((id) => !removeSet.has(id));

      if (placement === 'top') {
        const remainingNow = next.nowOrder.filter((id) => !removeSet.has(id));
        next.nowOrder = [...ordered, ...remainingNow];
      } else if (placement === 'end') {
        const existingNow = new Set(next.nowOrder);
        next.nowOrder = [...next.nowOrder, ...ordered.filter((id) => !existingNow.has(id))];
      } else {
        const existingNow = new Set(next.nowOrder);
        const toInsert = ordered.filter((id) => !existingNow.has(id));
        const anchorId = destination.anchorTaskId ?? sourceParentId;
        const anchorIdx = anchorId ? next.nowOrder.indexOf(anchorId) : -1;
        if (anchorIdx !== -1) {
          next.nowOrder.splice(anchorIdx + 1, 0, ...toInsert);
        } else {
          next.nowOrder.push(...toInsert);
        }
      }
    }

    if (areStatesEqual(this.current, next)) {
      return { elevatedTaskIds: [], destination };
    }
    this.commit(next);
    return { elevatedTaskIds: ordered, destination };
  }

  /**
   * Ungroups (unpacks) all direct subtasks of `parentTaskId` into the surrounding container
   * (`containerParentId` sub-agenda or root Agenda) directly after `parentTaskId` in one atomic
   * Undo commit, leaving `parentTaskId` itself intact.
   */
  ungroupParentTask(
    parentTaskId: string,
    containerParentId?: string | null,
  ): UngroupParentResult {
    const parent = getOwnTask(this.current.tasks, parentTaskId);
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    if (isExternalTask(parent)) {
      throw new Error(
        `Read-only external note "${parent.title}" cannot be ungrouped.`,
      );
    }
    const allTasksMap = toTaskMap(Object.values(this.current.tasks));
    const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
    const directIds = getDirectLinkedTaskIds(parent, allTasksMap, {
      includeDone: true,
      linkIndex,
    });
    if (directIds.length === 0) {
      return { parentTaskId, ungroupedTaskIds: [] };
    }

    const destination: ElevateDestination = containerParentId
      ? { target: 'parent', targetParentId: containerParentId, afterTaskId: parentTaskId }
      : { target: 'root', placement: 'after-parent', anchorTaskId: parentTaskId };

    const result = this.elevateTasksFromSubAgenda(directIds, parentTaskId, destination);
    return {
      parentTaskId,
      ungroupedTaskIds: result.elevatedTaskIds,
    };
  }

  /**
   * Computes the current Agenda timeline from `nowOrder` using all tasks for graph rollup lookup.
   */
  getTimeline(currentTime: Date): TimelineSlot[] {
    const agendaTasks: TaskNode[] = [];
    for (const id of this.current.nowOrder) {
      const task = getOwnTask(this.current.tasks, id);
      if (task) {
        agendaTasks.push(task);
      }
    }
    const allTasks = Object.values(this.current.tasks);
    return calculateTimeline(agendaTasks, currentTime, allTasks, this.timeOptions);
  }
}
