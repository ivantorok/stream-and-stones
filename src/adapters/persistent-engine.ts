import {
  CoreStateMachine,
  diffModifiedTasks,
  diffRemovedTaskIds,
  reconcileEngineState,
  type CoreStateMachineOptions,
  type EngineState,
  type ExportAgendaOptions,
  type ExtractSingleLayerOptions,
  type GhostSlot,
  type QuickAddPlacement,
  type SingleLayerLinkResult,
  type TaskNode,
  type TaskRepository,
  type TimelineSlot,
  type WorkflowPhase,
} from '../core/index.js';

export interface OpenPersistentEngineResult {
  readonly engine: PersistentEngine;
  readonly warnings: readonly string[];
}

export interface ReloadPersistentEngineResult {
  readonly state: EngineState;
  readonly warnings: readonly string[];
  readonly changed: boolean;
}

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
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
  private mutationGeneration = 0;
  private hasPersistedMeta: boolean;
  private _machine: CoreStateMachine;
  private readonly machineOptions: Omit<CoreStateMachineOptions, 'initialState'>;

  constructor(
    machine: CoreStateMachine,
    public readonly repository: TaskRepository,
    machineOptions: Omit<CoreStateMachineOptions, 'initialState'> = {},
    hasPersistedMeta = false,
  ) {
    this._machine = machine;
    this.machineOptions = machineOptions;
    this.hasPersistedMeta = hasPersistedMeta;
  }

  get machine(): CoreStateMachine {
    return this._machine;
  }

  static async open(
    repository: TaskRepository,
    options: Omit<CoreStateMachineOptions, 'initialState'> = {},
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
    while (true) {
      await this.writeQueue;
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
      }
      return { state: this._machine.state, warnings, changed };
    }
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
    const metaChanged =
      !this.hasPersistedMeta ||
      prev.phase !== next.phase ||
      !areStringArraysEqual(prev.triageQueue, next.triageQueue) ||
      !areStringArraysEqual(prev.nowOrder, next.nowOrder) ||
      !areStringArraysEqual(prev.laterOrder, next.laterOrder);
    const meta = metaChanged ? this.machine.getWorkspaceMeta() : null;

    const task = async (): Promise<void> => {
      for (const node of modified) {
        await this.repository.saveTask(node);
      }
      if (this.repository.deleteTask) {
        for (const removedId of removedIds) {
          await this.repository.deleteTask(removedId);
        }
      }
      if (meta !== null) {
        await this.repository.saveWorkspaceMeta(meta);
        this.hasPersistedMeta = true;
      }
    };

    const nextQueued = this.writeQueue.then(task, task);
    this.writeQueue = nextQueued.catch(() => {});
    await nextQueued;
  }

  private async run<T>(mutate: () => T): Promise<T> {
    const prev = this.machine.state;
    const result = mutate();
    const next = this.machine.state;
    if (prev !== next) {
      this.mutationGeneration++;
    }
    await this.persistDiff(prev, next);
    return result;
  }

  async captureThought(rawTitle: string, timestamp: Date = new Date()): Promise<TaskNode> {
    return this.run(() => this.machine.captureThought(rawTitle, timestamp));
  }

  async insertThought(
    rawTitle: string,
    placement: QuickAddPlacement,
    timestamp: Date = new Date(),
  ): Promise<TaskNode> {
    return this.run(() => this.machine.insertThought(rawTitle, placement, timestamp));
  }

  async appendThought(
    rawTitle: string,
    timestamp: Date = new Date(),
    placement: QuickAddPlacement = { target: 'triage-next' },
  ): Promise<TaskNode> {
    return this.run(() => this.machine.appendThought(rawTitle, timestamp, placement));
  }

  async finishDump(): Promise<EngineState> {
    return this.run(() => this.machine.finishDump());
  }

  async setPhase(phase: WorkflowPhase): Promise<EngineState> {
    return this.run(() => this.machine.setPhase(phase));
  }

  async triageNext(decision: 'now' | 'later'): Promise<EngineState> {
    return this.run(() => this.machine.triageNext(decision));
  }

  async acceptAllTriage(): Promise<EngineState> {
    return this.run(() => this.machine.acceptAllTriage());
  }

  async reorderNow(taskId: string, toIndex: number): Promise<EngineState> {
    return this.run(() => this.machine.reorderNow(taskId, toIndex));
  }

  async deferNowToLater(taskId: string): Promise<EngineState> {
    return this.run(() => this.machine.deferNowToLater(taskId));
  }

  async promoteLaterToNow(taskId: string): Promise<EngineState> {
    return this.run(() => this.machine.promoteLaterToNow(taskId));
  }

  async stepTaskDuration(taskId: string, direction: 'up' | 'down'): Promise<EngineState> {
    return this.run(() => this.machine.stepTaskDuration(taskId, direction));
  }

  async setAnchored(taskId: string, anchored: boolean, due?: string): Promise<EngineState> {
    return this.run(() => this.machine.setAnchored(taskId, anchored, due));
  }

  async anchorAtCurrentPosition(taskId: string, currentTime: Date): Promise<EngineState> {
    return this.run(() => this.machine.anchorAtCurrentPosition(taskId, currentTime));
  }

  async anchorAtSubAgendaPosition(
    parentTaskId: string,
    taskId: string,
    currentTime: Date,
  ): Promise<EngineState> {
    return this.run(() => this.machine.anchorAtSubAgendaPosition(parentTaskId, taskId, currentTime));
  }

  async addSubtaskToParent(
    parentTaskId: string,
    rawTitle: string,
    options: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly duration?: number;
    } = {},
    timestamp: Date = new Date(),
  ): Promise<TaskNode> {
    return this.run(() =>
      this.machine.addSubtaskToParent(parentTaskId, rawTitle, options, timestamp),
    );
  }

  async materializeGhostInSubAgenda(
    parentTaskId: string,
    ghost: GhostSlot,
    rawTitle: string,
    timestamp: Date = new Date(),
  ): Promise<TaskNode> {
    return this.run(() =>
      this.machine.materializeGhostInSubAgenda(parentTaskId, ghost, rawTitle, timestamp),
    );
  }

  async reorderSubtaskInParent(
    parentTaskId: string,
    taskId: string,
    delta: -1 | 1,
  ): Promise<EngineState> {
    return this.run(() => this.machine.reorderSubtaskInParent(parentTaskId, taskId, delta));
  }

  exportSubAgendaMarkdown(
    parentTaskId: string,
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'>,
  ): string {
    return this.machine.exportSubAgendaMarkdown(parentTaskId, currentTime, options);
  }

  async setStatus(taskId: string, status: 'todo' | 'done'): Promise<EngineState> {
    return this.run(() => this.machine.setStatus(taskId, status));
  }

  async updateTaskTitle(taskId: string, rawTitle: string): Promise<EngineState> {
    return this.run(() => this.machine.updateTaskTitle(taskId, rawTitle));
  }

  async updateTaskBody(taskId: string, body: string): Promise<EngineState> {
    return this.run(() => this.machine.updateTaskBody(taskId, body));
  }

  async materializeGhost(
    ghost: GhostSlot,
    rawTitle: string,
    timestamp: Date = new Date(),
  ): Promise<TaskNode> {
    return this.run(() => this.machine.materializeGhost(ghost, rawTitle, timestamp));
  }

  async loadTaskIdsIntoPhase(
    taskIds: readonly string[],
    targetPhase: 'triage' | 'agenda',
  ): Promise<EngineState> {
    return this.run(() => this.machine.loadTaskIdsIntoPhase(taskIds, targetPhase));
  }

  async loadFromLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: ExtractSingleLayerOptions,
  ): Promise<SingleLayerLinkResult> {
    return this.run(() => this.machine.loadFromLinkFile(markdown, targetPhase, options));
  }

  exportAgendaMarkdown(
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'>,
  ): string {
    return this.machine.exportAgendaMarkdown(currentTime, options);
  }

  async undo(): Promise<EngineState> {
    return this.run(() => this.machine.undo());
  }

  async redo(): Promise<EngineState> {
    return this.run(() => this.machine.redo());
  }
}
