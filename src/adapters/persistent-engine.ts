import {
  AGENDA_HISTORY_FILENAME,
  appendAgendaHistoryEntries,
  buildAgendaSnapshotFilename,
  buildTaskLinkIndex,
  CoreStateMachine,
  deriveAgendaHistoryEvents,
  diffModifiedTasks,
  diffRemovedTaskIds,
  extractDigestCandidateTargets,
  extractWorkspaceMeta,
  isAgendaExportMarkdown,
  isAgendaHistoryMarkdown,
  isExternalTask,
  isLinkListMarkdown,
  isWorkspaceMetaMarkdown,
  normalizeExternalNotePath,
  reconcileEngineState,
  resolveLinkedTask,
  serializeTaskMarkdown,
  toFilename,
  toTaskMap,
  WORKSPACE_META_FILENAME,
  type AgendaHistoryEvent,
  type CoreStateMachineOptions,
  type DigestSubAgendaResult,
  type ElevateDestination,
  type ElevateTasksResult,
  type EngineState,
  type ExportAgendaOptions,
  type ExternalTaskMeta,
  type GhostSlot,
  type GroupTasksResult,
  type LoadFromLinkFileOptions,
  type LocaleCode,
  type QuickAddPlacement,
  type SemiPreparedFileInput,
  type SingleLayerLinkResult,
  type TaskNode,
  type TaskRepository,
  type TimeFormatOptions,
  type TimelineSlot,
  type TimeZoneId,
  type UngroupParentResult,
  type WorkflowPhase,
  type WorkspaceMeta,
} from '../core/index.js';

export interface PersistentEngineOptions
  extends Omit<CoreStateMachineOptions, 'initialState'> {
  /** Debounce window in milliseconds for coalescing rapid ordering-only workspace meta writes (0 = immediate). */
  readonly metaDebounceMs?: number;
  /** Maximum wait time in milliseconds before forcing a pending debounced workspace meta write. */
  readonly metaMaxWaitMs?: number;
  /** Record timestamped agenda actions to `agenda-history.md` (default: false). */
  readonly recordAgendaHistory?: boolean;
  /** Optional clock provider used for default action timestamps and `agenda-history.md` entries. */
  readonly nowFn?: () => Date;
}

export interface OpenPersistentEngineResult {
  readonly engine: PersistentEngine;
  readonly warnings: readonly string[];
}

export interface ReloadPersistentEngineResult {
  readonly state: EngineState;
  readonly warnings: readonly string[];
  readonly changed: boolean;
}

const MAX_SAFE_TIMER_MS = 2_147_483_647;

function sanitizeTimerMs(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(MAX_SAFE_TIMER_MS, Math.max(0, Math.floor(value)));
}

function getOwnTask(
  tasks: Readonly<Record<string, TaskNode>>,
  id: string,
): TaskNode | undefined {
  return Object.prototype.hasOwnProperty.call(tasks, id) ? tasks[id] : undefined;
}

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

function areExternalTaskListsEqual(
  a?: readonly ExternalTaskMeta[],
  b?: readonly ExternalTaskMeta[],
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) {
    return false;
  }
  const byId = new Map<string, ExternalTaskMeta>();
  for (const item of listA) {
    byId.set(item.id, item);
  }
  for (const item of listB) {
    const prev = byId.get(item.id);
    if (
      !prev ||
      prev.externalPath !== item.externalPath ||
      prev.title !== item.title ||
      prev.status !== item.status ||
      prev.anchored !== item.anchored ||
      prev.due !== item.due ||
      prev.completedAt !== item.completedAt ||
      prev.duration !== item.duration
    ) {
      return false;
    }
  }
  return true;
}

function areEngineStatesEqual(a: EngineState, b: EngineState): boolean {
  if (
    a.phase !== b.phase ||
    !areStringArraysEqual(a.triageQueue, b.triageQueue) ||
    !areStringArraysEqual(a.nowOrder, b.nowOrder) ||
    !areStringArraysEqual(a.laterOrder, b.laterOrder)
  ) {
    return false;
  }
  const aIds = Object.keys(a.tasks);
  const bIds = Object.keys(b.tasks);
  if (aIds.length !== bIds.length) {
    return false;
  }
  return diffModifiedTasks(a, b).length === 0 && diffRemovedTaskIds(a, b).length === 0;
}

/**
 * Coordinates CoreStateMachine mutations with a TaskRepository port.
 * Every state transition immediately persists changed/created `.md` files
 * and updates workspace ordering metadata (including Undo / Redo).
 */
export class PersistentEngine {
  private writeQueue: Promise<void> = Promise.resolve();
  private reloadQueue: Promise<unknown> = Promise.resolve();
  private mutationGeneration = 0;
  private hasPersistedMeta: boolean;
  private _machine: CoreStateMachine;
  private readonly machineOptions: PersistentEngineOptions;
  private readonly metaDebounceMs: number;
  private readonly metaMaxWaitMs: number;
  private metaDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private metaMaxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingMetaToWrite: WorkspaceMeta | null = null;
  private recordAgendaHistory: boolean;
  private nowFn?: () => Date;
  private historyCache: string | null | undefined = undefined;
  private pendingHistoryEvents: AgendaHistoryEvent[] = [];
  /**
   * Tracks pre-existing user Markdown files adopted in-place during digestion so Undo
   * restores their pre-adoption content instead of unlinking the user's original note.
   */
  private readonly adoptedTaskOriginals = new Map<
    string,
    { readonly path: string; readonly originalContent?: string }
  >();

  constructor(
    machine: CoreStateMachine,
    public readonly repository: TaskRepository,
    options: PersistentEngineOptions = {},
    hasPersistedMeta = false,
  ) {
    this._machine = machine;
    this.machineOptions = options;
    this.hasPersistedMeta = hasPersistedMeta;
    this.metaDebounceMs = sanitizeTimerMs(options.metaDebounceMs, 0);
    this.metaMaxWaitMs = sanitizeTimerMs(
      options.metaMaxWaitMs,
      this.metaDebounceMs > 0 ? 1_000 : 0,
    );
    this.recordAgendaHistory = options.recordAgendaHistory ?? false;
    this.nowFn = options.nowFn;
  }

  /**
   * Configures or updates the clock provider used for default timestamps and `agenda-history.md` entries.
   */
  setNowFn(nowFn?: () => Date): void {
    this.nowFn = nowFn;
  }

  private resolveNowDate(explicit?: Date): Date {
    if (explicit instanceof Date && Number.isFinite(explicit.getTime())) {
      return explicit;
    }
    if (this.nowFn) {
      const candidate = this.nowFn();
      if (candidate instanceof Date && Number.isFinite(candidate.getTime())) {
        return candidate;
      }
    }
    return new Date();
  }

  setRecordAgendaHistory(enabled: boolean): void {
    if (this.recordAgendaHistory !== enabled) {
      this.recordAgendaHistory = enabled;
      this.historyCache = undefined;
      if (!enabled) {
        this.pendingHistoryEvents = [];
      }
    }
  }

  /**
   * Drops the cached `agenda-history.md` snapshot so the next history write reads fresh
   * disk/Vault content first (preventing stale-cache overwrites after external sync/edits).
   */
  invalidateHistoryCache(): void {
    this.historyCache = undefined;
  }

  get machine(): CoreStateMachine {
    return this._machine;
  }

  static async open(
    repository: TaskRepository,
    options: PersistentEngineOptions = {},
  ): Promise<OpenPersistentEngineResult> {
    const [{ tasks, warnings }, meta] = await Promise.all([
      repository.loadTasks(),
      repository.loadWorkspaceMeta(),
    ]);
    const machine = CoreStateMachine.fromStorage(tasks, meta, options);
    const engine = new PersistentEngine(machine, repository, options, meta !== null);
    return { engine, warnings };
  }

  /**
   * Waits for any in-flight persistence writes to finish, then reloads all Markdown files
   * and workspace metadata from storage, reconciling external edits cleanly while preserving
   * and rebasing local Undo/Redo history.
   */
  async reload(): Promise<ReloadPersistentEngineResult> {
    const executeReload = async (): Promise<ReloadPersistentEngineResult> => {
      while (true) {
        await this.flush();
        this.historyCache = undefined;
        const gen = this.mutationGeneration;
        const prevState = this._machine.state;
        const [{ tasks, warnings }, meta] = await Promise.all([
          this.repository.loadTasks(),
          this.repository.loadWorkspaceMeta(),
        ]);
        // If a local mutation occurred while reading storage, wait for its write and re-read
        // so stale disk snapshots can never clobber in-flight user actions.
        if (this.mutationGeneration !== gen) {
          continue;
        }
        this.hasPersistedMeta = meta !== null;
        const reconciled = reconcileEngineState(tasks, meta);
        const changed = !areEngineStatesEqual(prevState, reconciled);
        if (changed) {
          this._machine.syncExternalState(reconciled);
          this.mutationGeneration++;
        }
        return { state: this._machine.state, warnings, changed };
      }
    };
    const nextReload = this.reloadQueue.then(executeReload, executeReload);
    this.reloadQueue = nextReload.catch(() => {});
    return nextReload;
  }

  get state(): EngineState {
    return this.machine.state;
  }

  get defaultDurationMinutes(): number {
    return this.machine.defaultDurationMinutes;
  }

  setDefaultDurationMinutes(minutes: number): void {
    this.machine.setDefaultDurationMinutes(minutes);
  }

  get timeZone(): TimeZoneId {
    return this.machine.timeZone;
  }

  get locale(): LocaleCode {
    return this.machine.locale;
  }

  get timeOptions(): TimeFormatOptions {
    return this.machine.timeOptions;
  }

  setTimeZone(timeZone: TimeZoneId): void {
    this.machine.setTimeZone(timeZone);
  }

  setLocale(locale: LocaleCode): void {
    this.machine.setLocale(locale);
  }

  get canUndo(): boolean {
    return this.machine.canUndo;
  }

  get canRedo(): boolean {
    return this.machine.canRedo;
  }

  getTimeline(currentTime: Date): TimelineSlot[] {
    return this.machine.getTimeline(currentTime);
  }

  getSubAgendaTimeline(parentTaskId: string, currentTime: Date): TimelineSlot[] {
    return this.machine.getSubAgendaTimeline(parentTaskId, currentTime);
  }

  private async persistDiff(prev: EngineState, next: EngineState): Promise<void> {
    if (prev === next) {
      return;
    }

    const modified = diffModifiedTasks(prev, next);
    const removedIds = diffRemovedTaskIds(prev, next);
    const managedModified = modified.filter((node) => !isExternalTask(node));
    const managedRemovedIds = removedIds.filter((id) => {
      const prevTask = getOwnTask(prev.tasks, id);
      return !prevTask || !isExternalTask(prevTask);
    });
    const externalChanged =
      managedModified.length !== modified.length ||
      managedRemovedIds.length !== removedIds.length;

    const externalSubAgendaLinksChanged = (() => {
      if (externalChanged) {
        return false;
      }
      const linksMutated =
        managedRemovedIds.some((id) => (getOwnTask(prev.tasks, id)?.links.length ?? 0) > 0) ||
        managedModified.some((node) => {
          const prevNode = getOwnTask(prev.tasks, node.id);
          return !prevNode
            ? node.links.length > 0
            : !areStringArraysEqual(prevNode.links, node.links);
        });
      if (!linksMutated) {
        return false;
      }
      const hasAnyExternal =
        Object.values(next.tasks).some(isExternalTask) ||
        Object.values(prev.tasks).some(isExternalTask);
      if (!hasAnyExternal) {
        return false;
      }
      return !areExternalTaskListsEqual(
        extractWorkspaceMeta(prev).externalTasks,
        extractWorkspaceMeta(next).externalTasks,
      );
    })();

    const metaChanged =
      !this.hasPersistedMeta ||
      externalChanged ||
      externalSubAgendaLinksChanged ||
      prev.phase !== next.phase ||
      !areStringArraysEqual(prev.triageQueue, next.triageQueue) ||
      !areStringArraysEqual(prev.nowOrder, next.nowOrder) ||
      !areStringArraysEqual(prev.laterOrder, next.laterOrder);
    const hasPendingMeta = this.pendingMetaToWrite !== null;
    const meta = metaChanged || hasPendingMeta ? this.machine.getWorkspaceMeta() : null;

    if (
      meta !== null &&
      managedModified.length === 0 &&
      managedRemovedIds.length === 0 &&
      this.hasPersistedMeta &&
      this.metaDebounceMs > 0
    ) {
      // Rapid ordering-only or external-meta-only burst: coalesce workspace meta writes via trailing debounce
      this.pendingMetaToWrite = meta;
      this.scheduleDebouncedMetaWrite();
      return;
    }

    // Discrete task action or cold first write: cancel debounced timer and persist immediately
    // (including any pending debounced workspace meta so ordering/phase edits are never dropped)
    if (meta !== null) {
      this.cancelDebouncedMetaTimers();
      this.pendingMetaToWrite = null;
    }

    const ensureAdoptedPathBinding = (taskId: string): void => {
      const adopted = this.adoptedTaskOriginals.get(taskId);
      if (!adopted) {
        return;
      }
      const repoWithBind = this.repository as TaskRepository & {
        bindTaskFilePath?(id: string, filePath: string): void;
      };
      repoWithBind.bindTaskFilePath?.(taskId, adopted.path);
    };

    const removeOrRestoreTask = (removedId: string): Promise<void> | null => {
      const adopted = this.adoptedTaskOriginals.get(removedId);
      if (adopted) {
        // Never unlink a pre-existing user note adopted in-place; restore pre-adoption bytes on Undo.
        const repoWithWrite = this.repository as TaskRepository & {
          writeMarkdownFile?(
            path: string,
            content: string,
            options?: { readonly exactPath?: boolean },
          ): Promise<string>;
        };
        if (adopted.originalContent !== undefined && repoWithWrite.writeMarkdownFile) {
          return repoWithWrite
            .writeMarkdownFile(adopted.path, adopted.originalContent, { exactPath: true })
            .then(() => {});
        }
        return null;
      }
      if (this.repository.deleteTask) {
        return this.repository.deleteTask(removedId);
      }
      return null;
    };

    const task = async (): Promise<void> => {
      for (const node of managedModified) {
        ensureAdoptedPathBinding(node.id);
      }
      if (managedModified.length === 1 && managedRemovedIds.length === 0 && meta === null) {
        await this.repository.saveTask(managedModified[0]!);
        await this.flushPendingHistory();
        return;
      }
      // On cold first write before workspace meta exists, ensure the first write initializes
      // the target directory before fanning out remaining file writes in parallel.
      if (!this.hasPersistedMeta && managedModified.length > 0) {
        await this.repository.saveTask(managedModified[0]!);
        const remainingWrites: Array<Promise<void>> = [];
        for (let i = 1; i < managedModified.length; i++) {
          remainingWrites.push(this.repository.saveTask(managedModified[i]!));
        }
        for (const removedId of managedRemovedIds) {
          const op = removeOrRestoreTask(removedId);
          if (op) {
            remainingWrites.push(op);
          }
        }
        if (meta !== null) {
          remainingWrites.push(
            this.repository.saveWorkspaceMeta(meta).then(() => {
              this.hasPersistedMeta = true;
            }),
          );
        }
        if (remainingWrites.length > 0) {
          await Promise.all(remainingWrites);
        }
        await this.flushPendingHistory();
        return;
      }

      const writes: Array<Promise<void>> = [];
      for (const node of managedModified) {
        writes.push(this.repository.saveTask(node));
      }
      for (const removedId of managedRemovedIds) {
        const op = removeOrRestoreTask(removedId);
        if (op) {
          writes.push(op);
        }
      }
      if (meta !== null) {
        writes.push(
          this.repository.saveWorkspaceMeta(meta).then(() => {
            this.hasPersistedMeta = true;
          }),
        );
      }
      if (writes.length > 0) {
        await Promise.all(writes);
      }
      await this.flushPendingHistory();
    };

    const nextQueued = this.writeQueue.then(task, task);
    this.writeQueue = nextQueued.catch(() => {});
    await nextQueued;
  }

  private scheduleDebouncedMetaWrite(): void {
    if (this.metaDebounceTimer !== null) {
      clearTimeout(this.metaDebounceTimer);
    }
    this.metaDebounceTimer = setTimeout(() => {
      this.metaDebounceTimer = null;
      void this.flushPendingDebouncedMeta()?.catch(() => {});
    }, this.metaDebounceMs);

    if (this.metaMaxWaitTimer === null && this.metaMaxWaitMs > 0) {
      this.metaMaxWaitTimer = setTimeout(() => {
        this.metaMaxWaitTimer = null;
        void this.flushPendingDebouncedMeta()?.catch(() => {});
      }, this.metaMaxWaitMs);
    }
  }

  private cancelDebouncedMetaTimers(): void {
    if (this.metaDebounceTimer !== null) {
      clearTimeout(this.metaDebounceTimer);
      this.metaDebounceTimer = null;
    }
    if (this.metaMaxWaitTimer !== null) {
      clearTimeout(this.metaMaxWaitTimer);
      this.metaMaxWaitTimer = null;
    }
  }

  private flushPendingDebouncedMeta(): Promise<void> | null {
    this.cancelDebouncedMetaTimers();
    const meta = this.pendingMetaToWrite;
    if (meta === null) {
      return null;
    }
    this.pendingMetaToWrite = null;
    const writeTask = async (): Promise<void> => {
      try {
        await this.repository.saveWorkspaceMeta(meta);
        this.hasPersistedMeta = true;
        await this.flushPendingHistory();
      } catch (err) {
        if (this.pendingMetaToWrite === null) {
          this.pendingMetaToWrite = meta;
        }
        throw err;
      }
    };
    const nextQueued = this.writeQueue.then(writeTask, writeTask);
    this.writeQueue = nextQueued.catch(() => {});
    return nextQueued;
  }

  private async flushPendingHistory(): Promise<void> {
    if (!this.recordAgendaHistory || !this.repository.saveAgendaHistory) {
      this.pendingHistoryEvents = [];
      return;
    }
    if (this.pendingHistoryEvents.length === 0) {
      return;
    }
    const events = this.pendingHistoryEvents;
    this.pendingHistoryEvents = [];
    try {
      if (this.historyCache === undefined) {
        this.historyCache = (await this.repository.loadAgendaHistory?.()) ?? null;
      }
      const updated = appendAgendaHistoryEntries(this.historyCache, events, this.timeOptions);
      await this.repository.saveAgendaHistory(updated);
      this.historyCache = updated;
    } catch {
      // Non-fatal: history audit must never block primary task persistence.
      // Reset cache so the next flush re-reads ground truth from storage.
      this.historyCache = undefined;
    }
  }

  /**
   * Waits for all queued persistence operations and any pending debounced
   * workspace metadata writes to settle on disk/Vault.
   */
  async flush(): Promise<void> {
    const metaWrite = this.flushPendingDebouncedMeta();
    if (metaWrite) {
      await metaWrite;
    }
    if (this.pendingHistoryEvents.length > 0) {
      const nextQueued = this.writeQueue.then(
        () => this.flushPendingHistory(),
        () => this.flushPendingHistory(),
      );
      this.writeQueue = nextQueued.catch(() => {});
      await nextQueued;
    }
    await this.writeQueue;
  }

  private async run<T>(
    mutate: () => T,
    onMutated?: (result: T) => void,
    historyTimestamp?: Date,
  ): Promise<T> {
    const resolvedTimestamp = this.resolveNowDate(historyTimestamp);
    const prev = this.machine.state;
    const result = mutate();
    const next = this.machine.state;
    if (prev !== next) {
      this.mutationGeneration++;
      if (this.recordAgendaHistory && this.repository.saveAgendaHistory) {
        const events = deriveAgendaHistoryEvents(prev, next, resolvedTimestamp);
        if (events.length > 0) {
          this.pendingHistoryEvents.push(...events);
        }
      }
    }
    const persistPromise = this.persistDiff(prev, next);
    onMutated?.(result);
    await persistPromise;
    return result;
  }

  async captureThought(
    rawTitle: string,
    timestamp?: Date,
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(() => this.machine.captureThought(rawTitle, ts), onMutated, ts);
  }

  async insertThought(
    rawTitle: string,
    placement: QuickAddPlacement,
    timestamp?: Date,
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(
      () => this.machine.insertThought(rawTitle, placement, ts),
      onMutated,
      ts,
    );
  }

  async appendThought(
    rawTitle: string,
    timestamp?: Date,
    placement: QuickAddPlacement = { target: 'triage-next' },
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(
      () => this.machine.appendThought(rawTitle, ts, placement),
      onMutated,
      ts,
    );
  }

  async readdExistingTask(
    taskId: string,
    placement: QuickAddPlacement = { target: 'triage-next' },
    options?: { readonly reopen?: boolean },
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.readdExistingTask(taskId, placement, options), onMutated);
  }

  async addExternalNote(
    externalPath: string,
    options?: {
      readonly title?: string;
      readonly placement?: QuickAddPlacement;
      readonly duration?: number;
      readonly reopen?: boolean;
    },
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    return this.run(() => this.machine.addExternalNote(externalPath, options), onMutated);
  }

  async addExternalSubtaskToParent(
    parentTaskId: string,
    externalPath: string,
    options?: {
      readonly title?: string;
      readonly duration?: number;
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly reopen?: boolean;
    },
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    return this.run(
      () => this.machine.addExternalSubtaskToParent(parentTaskId, externalPath, options),
      onMutated,
    );
  }

  async addExistingSubtaskToParent(
    parentTaskId: string,
    childTaskId: string,
    options?: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly reopen?: boolean;
    },
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(
      () => this.machine.addExistingSubtaskToParent(parentTaskId, childTaskId, options),
      onMutated,
    );
  }

  async finishDump(onMutated?: (state: EngineState) => void): Promise<EngineState> {
    return this.run(() => this.machine.finishDump(), onMutated);
  }

  async setPhase(
    phase: WorkflowPhase,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.setPhase(phase), onMutated);
  }

  async triageNext(
    decision: 'now' | 'later',
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.triageNext(decision), onMutated);
  }

  async acceptAllTriage(onMutated?: (state: EngineState) => void): Promise<EngineState> {
    return this.run(() => this.machine.acceptAllTriage(), onMutated);
  }

  async reorderNow(
    taskId: string,
    toIndex: number,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.reorderNow(taskId, toIndex), onMutated);
  }

  async deferNowToLater(
    taskId: string,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.deferNowToLater(taskId), onMutated);
  }

  async promoteLaterToNow(
    taskId: string,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.promoteLaterToNow(taskId), onMutated);
  }

  async stepTaskDuration(
    taskId: string,
    direction: 'up' | 'down',
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.stepTaskDuration(taskId, direction), onMutated);
  }

  async setAnchored(
    taskId: string,
    anchored: boolean,
    due?: string,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.setAnchored(taskId, anchored, due), onMutated);
  }

  async anchorAtCurrentPosition(
    taskId: string,
    currentTime: Date,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(
      () => this.machine.anchorAtCurrentPosition(taskId, currentTime),
      onMutated,
      currentTime,
    );
  }

  async anchorAtSubAgendaPosition(
    parentTaskId: string,
    taskId: string,
    currentTime: Date,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(
      () => this.machine.anchorAtSubAgendaPosition(parentTaskId, taskId, currentTime),
      onMutated,
      currentTime,
    );
  }

  async addSubtaskToParent(
    parentTaskId: string,
    rawTitle: string,
    options: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly duration?: number;
    } = {},
    timestamp?: Date,
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(
      () => this.machine.addSubtaskToParent(parentTaskId, rawTitle, options, ts),
      onMutated,
      ts,
    );
  }

  async materializeGhostInSubAgenda(
    parentTaskId: string,
    ghost: GhostSlot,
    rawTitle: string,
    timestamp?: Date,
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(
      () => this.machine.materializeGhostInSubAgenda(parentTaskId, ghost, rawTitle, ts),
      onMutated,
      ts,
    );
  }

  async reorderSubtaskInParent(
    parentTaskId: string,
    taskId: string,
    delta: number,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(
      () => this.machine.reorderSubtaskInParent(parentTaskId, taskId, delta),
      onMutated,
    );
  }

  async groupTasksIntoParent(
    childTaskIds: readonly string[],
    targetParentId: string,
    options?: {
      readonly sourceParentId?: string | null;
      readonly removeFromSource?: boolean;
    },
    onMutated?: (result: GroupTasksResult) => void,
  ): Promise<GroupTasksResult> {
    return this.run(
      () => this.machine.groupTasksIntoParent(childTaskIds, targetParentId, options),
      onMutated,
    );
  }

  async groupTasksIntoNewParent(
    childTaskIds: readonly string[],
    rawParentTitle: string,
    options?: {
      readonly sourceParentId?: string | null;
      readonly duration?: number;
      readonly timestamp?: Date;
    },
    onMutated?: (result: GroupTasksResult) => void,
  ): Promise<GroupTasksResult> {
    const ts = this.resolveNowDate(options?.timestamp);
    return this.run(
      () =>
        this.machine.groupTasksIntoNewParent(childTaskIds, rawParentTitle, {
          ...options,
          timestamp: ts,
        }),
      onMutated,
      ts,
    );
  }

  async elevateTasksFromSubAgenda(
    taskIds: readonly string[],
    sourceParentId: string,
    destination: ElevateDestination,
    onMutated?: (result: ElevateTasksResult) => void,
  ): Promise<ElevateTasksResult> {
    return this.run(
      () => this.machine.elevateTasksFromSubAgenda(taskIds, sourceParentId, destination),
      onMutated,
    );
  }

  async ungroupParentTask(
    parentTaskId: string,
    containerParentId?: string | null,
    onMutated?: (result: UngroupParentResult) => void,
  ): Promise<UngroupParentResult> {
    return this.run(
      () => this.machine.ungroupParentTask(parentTaskId, containerParentId),
      onMutated,
    );
  }

  exportSubAgendaMarkdown(
    parentTaskId: string,
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'>,
  ): string {
    return this.machine.exportSubAgendaMarkdown(parentTaskId, currentTime, options);
  }

  async setStatus(
    taskId: string,
    status: 'todo' | 'done',
    onMutated?: (state: EngineState) => void,
    timestamp?: Date,
  ): Promise<EngineState> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(() => this.machine.setStatus(taskId, status, ts), onMutated, ts);
  }

  async clearDoneFromAgenda(
    parentTaskId?: string | null,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.clearDoneFromAgenda(parentTaskId), onMutated);
  }

  async removeFromAgenda(
    taskId: string,
    parentTaskId?: string | null,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.removeFromAgenda(taskId, parentTaskId), onMutated);
  }

  async removeFromLater(
    taskId: string,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.removeFromLater(taskId), onMutated);
  }

  async replaceAgenda(
    taskIds: readonly string[],
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.replaceAgenda(taskIds), onMutated);
  }

  async createAgendaSnapshot(
    currentTime?: Date,
    taskIds?: readonly string[],
    _options?: { timestamped?: boolean },
  ): Promise<string | null> {
    const resolvedTime = this.resolveNowDate(currentTime);
    const idsToSnapshot = taskIds ?? this.state.nowOrder;
    if (idsToSnapshot.length === 0) {
      return null;
    }
    const repoWithFiles = this.repository as TaskRepository & {
      listMarkdownFileNames?(): Promise<string[]>;
    };
    const existingNames = repoWithFiles.listMarkdownFileNames
      ? await repoWithFiles.listMarkdownFileNames().catch(() => [])
      : [];
    const filename = buildAgendaSnapshotFilename(resolvedTime, existingNames, this.timeOptions);
    const markdown = this.exportAgendaMarkdown(resolvedTime, {
      taskIds: idsToSnapshot,
      includeDone: true,
    });
    const repoWithWrite = this.repository as TaskRepository & {
      writeMarkdownFile?(path: string, content: string): Promise<string>;
    };
    if (repoWithWrite.writeMarkdownFile) {
      return repoWithWrite.writeMarkdownFile(filename, markdown);
    }
    return filename;
  }

  async replaceAgendaWithSnapshot(
    taskIds: readonly string[],
    currentTime?: Date,
    onMutated?: (state: EngineState) => void,
    options?: { timestamped?: boolean },
  ): Promise<string | null> {
    const resolvedTime = this.resolveNowDate(currentTime);
    let snapshotPath: string | null = null;
    if (this.state.nowOrder.length > 0) {
      snapshotPath = await this.createAgendaSnapshot(resolvedTime, undefined, options).catch(
        () => null,
      );
    }
    await this.run(() => this.machine.replaceAgenda(taskIds), onMutated, resolvedTime);
    return snapshotPath;
  }

  async updateTaskTitle(
    taskId: string,
    rawTitle: string,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.updateTaskTitle(taskId, rawTitle), onMutated);
  }

  async updateTaskBody(
    taskId: string,
    body: string,
    onMutated?: (state: EngineState) => void,
  ): Promise<EngineState> {
    return this.run(() => this.machine.updateTaskBody(taskId, body), onMutated);
  }

  async materializeGhost(
    ghost: GhostSlot,
    rawTitle: string,
    timestamp?: Date,
    onMutated?: (task: TaskNode) => void,
  ): Promise<TaskNode> {
    const ts = this.resolveNowDate(timestamp);
    return this.run(
      () => this.machine.materializeGhost(ghost, rawTitle, ts),
      onMutated,
      ts,
    );
  }

  private bindAdoptedTaskPaths(
    adoptedTaskPaths?: Readonly<Record<string, string>>,
    semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput> | Readonly<Record<string, SemiPreparedFileInput>>,
  ): void {
    if (!adoptedTaskPaths) {
      return;
    }
    const repoWithBind = this.repository as TaskRepository & {
      bindTaskFilePath?(taskId: string, filePath: string): void;
    };
    const findOriginalContent = (filePath: string): string | undefined => {
      if (!semiPreparedFiles) {
        return undefined;
      }
      const entries =
        semiPreparedFiles instanceof Map
          ? semiPreparedFiles.values()
          : Object.values(semiPreparedFiles);
      for (const entry of entries) {
        if (entry.path === filePath) {
          return entry.content;
        }
      }
      return undefined;
    };
    for (const [taskId, filePath] of Object.entries(adoptedTaskPaths)) {
      if (!filePath) {
        continue;
      }
      if (!this.adoptedTaskOriginals.has(taskId)) {
        this.adoptedTaskOriginals.set(taskId, {
          path: filePath,
          originalContent: findOriginalContent(filePath),
        });
      }
      repoWithBind.bindTaskFilePath?.(taskId, filePath);
    }
  }

  private getRepositoryTaskPath(taskId: string): string {
    const repoWithPaths = this.repository as TaskRepository & {
      getTaskPath?(id: string): string;
      getTaskFilePath?(id: string): string;
    };
    if (repoWithPaths.getTaskPath) {
      return repoWithPaths.getTaskPath(taskId);
    }
    if (repoWithPaths.getTaskFilePath) {
      return repoWithPaths.getTaskFilePath(taskId);
    }
    return toFilename(taskId);
  }

  private async collectSemiPreparedFiles(
    markdown: string,
    sourcePath?: string,
  ): Promise<ReadonlyMap<string, SemiPreparedFileInput> | undefined> {
    const repoWithRead = this.repository as TaskRepository & {
      isManagedMarkdownPath?(path: string): boolean;
      toExternalNotePath?(path: string): string | undefined;
      readMarkdownFile?(
        path: string,
        fromPath?: string,
      ): Promise<{ readonly vaultPath?: string; readonly resolvedPath?: string; readonly content: string }>;
    };
    if (!repoWithRead.readMarkdownFile) {
      return undefined;
    }
    const candidates = extractDigestCandidateTargets(markdown);
    if (candidates.length === 0) {
      return undefined;
    }
    const isSafeCandidateTarget = (raw: string): boolean => {
      const trimmed = raw.trim();
      if (
        trimmed.length === 0 ||
        trimmed.includes('\0') ||
        trimmed === '~' ||
        trimmed.startsWith('~/') ||
        trimmed.startsWith('~\\') ||
        trimmed.startsWith('/') ||
        trimmed.startsWith('\\') ||
        /^[a-zA-Z]:/.test(trimmed)
      ) {
        return false;
      }
      const segments = trimmed.replace(/\\/g, '/').split('/');
      return !segments.some((seg) => seg === '..');
    };
    const taskMap = toTaskMap(Object.values(this.state.tasks));
    const linkIndex = buildTaskLinkIndex(taskMap);
    const map = new Map<string, SemiPreparedFileInput>();
    for (const rawTarget of candidates) {
      if (!isSafeCandidateTarget(rawTarget)) {
        continue;
      }
      if (resolveLinkedTask(rawTarget, taskMap, linkIndex)) {
        continue;
      }
      try {
        const readRes = await repoWithRead.readMarkdownFile(rawTarget, sourcePath);
        if (
          isWorkspaceMetaMarkdown(readRes.content) ||
          isAgendaExportMarkdown(readRes.content) ||
          isAgendaHistoryMarkdown(readRes.content) ||
          isLinkListMarkdown(readRes.content)
        ) {
          continue;
        }
        const path = readRes.vaultPath ?? readRes.resolvedPath;
        const isInTasksFolder =
          path && repoWithRead.isManagedMarkdownPath
            ? repoWithRead.isManagedMarkdownPath(path)
            : undefined;
        const externalPath =
          isInTasksFolder === false
            ? readRes.vaultPath !== undefined
              ? normalizeExternalNotePath(readRes.vaultPath)
              : path && repoWithRead.toExternalNotePath
                ? repoWithRead.toExternalNotePath(path)
                : path
            : undefined;
        const entry: SemiPreparedFileInput = {
          content: readRes.content,
          path,
          ...(externalPath ? { externalPath } : {}),
          isInTasksFolder,
        };
        map.set(rawTarget, entry);
        map.set(rawTarget.toLowerCase(), entry);
      } catch {
        // File does not exist on disk/Vault yet; will be materialized if it is a todo/subtask link.
      }
    }
    return map.size > 0 ? map : undefined;
  }

  /**
   * Digests a parent task's Markdown file on-demand when opening it for Sub-Agenda view:
   * - Waits for any queued writes to settle before reading fresh external edits from disk/Vault
   * - Converts plain `- [ ] Title` / `- [x] Title` todos into real task `.md` files and `- [ ] [[id|Title]]` wikilinks
   * - Adopts existing semi-prepared `.md` files or creates new task `.md` files for uncreated subtask links
   * - Updates and persists `links: [...]` in the parent `.md` file's YAML frontmatter head.
   */
  async digestSubAgenda(
    parentTaskId: string,
    currentTime?: Date,
    onMutated?: (result: DigestSubAgendaResult) => void,
  ): Promise<DigestSubAgendaResult> {
    const resolvedTime = this.resolveNowDate(currentTime);
    while (true) {
      // Wait for any in-flight local writes before inspecting disk/Vault so recent edits are never clobbered
      await this.writeQueue;

      const gen = this.mutationGeneration;
      const existingParent = getOwnTask(this.state.tasks, parentTaskId);
      if (!existingParent || isExternalTask(existingParent)) {
        return {
          parentTaskId,
          taskIds: [],
          createdTaskIds: [],
          adoptedTaskPaths: {},
          changed: false,
        };
      }

      let freshMarkdown: string | undefined;
      const repoWithRead = this.repository as TaskRepository & {
        hasUnchangedCachedFiles?(paths: Iterable<string>): Promise<boolean>;
        cacheParsedTask?(path: string, raw: string, task: TaskNode): void;
        readMarkdownFile?(
          path: string,
        ): Promise<{ readonly vaultPath?: string; readonly resolvedPath?: string; readonly content: string }>;
      };
      const taskPath = this.getRepositoryTaskPath(parentTaskId);
      if (repoWithRead.readMarkdownFile) {
        const unchangedOnDisk = repoWithRead.hasUnchangedCachedFiles
          ? await repoWithRead.hasUnchangedCachedFiles([taskPath]).catch(() => false)
          : false;
        if (!unchangedOnDisk) {
          try {
            const readRes = await repoWithRead.readMarkdownFile(taskPath);
            freshMarkdown = readRes.content;
          } catch {
            freshMarkdown = undefined;
          }
        }
      }

      const sourceMarkdown = freshMarkdown ?? serializeTaskMarkdown(existingParent);
      const semiPreparedFiles = await this.collectSemiPreparedFiles(sourceMarkdown, taskPath);

      // Guard against TOCTOU race: if a local mutation ran while we were reading disk/Vault,
      // wait for its write to land and retry instead of clobbering with pre-mutation markdown.
      if (this.mutationGeneration !== gen) {
        continue;
      }

      const prev = this.machine.state;
      const result = this.machine.digestSubAgenda(parentTaskId, {
        freshMarkdown,
        semiPreparedFiles,
        timestamp: resolvedTime,
      });
      this.bindAdoptedTaskPaths(result.adoptedTaskPaths, semiPreparedFiles);

      const next = this.machine.state;
      if (prev !== next) {
        this.mutationGeneration++;
        if (
          !result.externalSyncOnly &&
          this.recordAgendaHistory &&
          this.repository.saveAgendaHistory
        ) {
          const events = deriveAgendaHistoryEvents(prev, next, resolvedTime);
          if (events.length > 0) {
            this.pendingHistoryEvents.push(...events);
          }
        }
      }

      if (result.externalSyncOnly) {
        // Disk already contains the exact external edit; refresh parsedCache so subsequent opens skip I/O.
        const syncedParent = getOwnTask(this.state.tasks, parentTaskId);
        if (freshMarkdown !== undefined && syncedParent) {
          repoWithRead.cacheParsedTask?.(taskPath, freshMarkdown, syncedParent);
        }
        onMutated?.(result);
        return result;
      }

      const persistPromise = this.persistDiff(prev, next);
      onMutated?.(result);
      await persistPromise;
      return result;
    }
  }

  async loadTaskIdsIntoPhase(
    taskIds: readonly string[],
    targetPhase: 'triage' | 'agenda',
    options?: { readonly includeDone?: boolean },
    onMutated?: (state: EngineState) => void,
    currentTime?: Date,
  ): Promise<EngineState> {
    const resolvedTime = this.resolveNowDate(currentTime);
    if (targetPhase === 'agenda' && this.state.nowOrder.length > 0) {
      await this.createAgendaSnapshot(resolvedTime).catch(() => null);
    }
    return this.run(
      () => this.machine.loadTaskIdsIntoPhase(taskIds, targetPhase, options),
      onMutated,
      resolvedTime,
    );
  }

  async loadFromLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: LoadFromLinkFileOptions & { readonly sourcePath?: string },
    onMutated?: (result: SingleLayerLinkResult) => void,
    currentTime?: Date,
  ): Promise<SingleLayerLinkResult> {
    const resolvedTime = this.resolveNowDate(currentTime);
    if (isWorkspaceMetaMarkdown(markdown) || isAgendaHistoryMarkdown(markdown)) {
      const empty = this.machine.loadFromLinkFile(markdown, targetPhase, options);
      onMutated?.(empty);
      return empty;
    }

    // Wait for any queued writes/unlinks (e.g. an in-flight Undo deleting a task file)
    // before scanning disk for semi-prepared files to adopt.
    await this.writeQueue;

    const semiPreparedFiles =
      options?.semiPreparedFiles ??
      (await this.collectSemiPreparedFiles(markdown, options?.sourcePath));
    const effectiveOptions: LoadFromLinkFileOptions = {
      ...options,
      semiPreparedFiles,
      timestamp: options?.timestamp ?? resolvedTime,
    };

    if (
      targetPhase === 'agenda' &&
      options?.mode !== 'append' &&
      this.state.nowOrder.length > 0 &&
      this.machine.previewLinkFile(markdown, targetPhase, effectiveOptions).taskIds.length > 0
    ) {
      await this.createAgendaSnapshot(resolvedTime).catch(() => null);
    }

    const result = await this.run(
      () => {
        const r = this.machine.loadFromLinkFile(markdown, targetPhase, effectiveOptions);
        this.bindAdoptedTaskPaths(r.adoptedTaskPaths, effectiveOptions.semiPreparedFiles);
        return r;
      },
      onMutated,
      effectiveOptions.timestamp,
    );

    const hasAppliedOrCreated =
      result.applied !== false || (result.createdTaskIds?.length ?? 0) > 0;
    if (
      hasAppliedOrCreated &&
      options?.sourcePath &&
      result.digestedContentChanged &&
      result.digestedMarkdown
    ) {
      const repoWithWrite = this.repository as TaskRepository & {
        resolveMarkdownPath?(path: string): string;
        writeMarkdownFile?(
          path: string,
          content: string,
          writeOptions?: { readonly exactPath?: boolean },
        ): Promise<string>;
      };
      if (repoWithWrite.writeMarkdownFile) {
        const normalizeComparablePath = (p: string): string => {
          const resolved = repoWithWrite.resolveMarkdownPath
            ? repoWithWrite.resolveMarkdownPath(p)
            : p;
          return resolved.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
        };
        const cleanSource = normalizeComparablePath(options.sourcePath);
        const sourceBasenameLower = cleanSource.split('/').pop()?.toLowerCase() ?? '';
        const isReservedInternalFile =
          sourceBasenameLower === WORKSPACE_META_FILENAME ||
          sourceBasenameLower === AGENDA_HISTORY_FILENAME;
        const isManagedTaskAlreadySaved = Object.keys(this.state.tasks).some(
          (id) => normalizeComparablePath(this.getRepositoryTaskPath(id)) === cleanSource,
        );
        if (!isReservedInternalFile && !isManagedTaskAlreadySaved) {
          const writeSource = async (): Promise<void> => {
            await repoWithWrite
              .writeMarkdownFile!(options.sourcePath!, result.digestedMarkdown!, {
                exactPath: true,
              })
              .catch(() => {});
          };
          const nextQueued = this.writeQueue.then(writeSource, writeSource);
          this.writeQueue = nextQueued.catch(() => {});
          await nextQueued;
        }
      }
    }

    return result;
  }

  exportAgendaMarkdown(
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'> & {
      readonly taskIds?: readonly string[];
    },
  ): string {
    return this.machine.exportAgendaMarkdown(currentTime, options);
  }

  async undo(onMutated?: (state: EngineState) => void): Promise<EngineState> {
    return this.run(() => this.machine.undo(), onMutated);
  }

  async redo(onMutated?: (state: EngineState) => void): Promise<EngineState> {
    return this.run(() => this.machine.redo(), onMutated);
  }
}
