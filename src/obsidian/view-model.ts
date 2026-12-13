import {
  computeLiquidDropTargetIndex,
  computeSubAgendaLiquidDropSteps,
  createTranslator,
  floorToMinute,
  formatDuration,
  formatHHMM,
  formatLinkFileLoadStatus,
  formatQuickAddStatus,
  getDirectLinkedTaskIds,
  getLiquidReorderTargetIndex,
  getSubAgendaLiquidReorderSteps,
  isExternalTask,
  isPinnedDoneTask,
  parseDueInput,
  parseTimestampInTimeZone,
  type ElevateTasksResult,
  type EngineState,
  type GhostSlot,
  type GroupTasksResult,
  type LocaleCode,
  type QuickAddPlacement,
  type SingleLayerLinkResult,
  type TaskNode,
  type TaskStatus,
  type TimeFormatOptions,
  type TimeZoneId,
  type Translator,
  type UngroupParentResult,
  type WorkflowPhase,
} from '../core/index.js';
import type { PersistentEngine } from '../adapters/persistent-engine.js';
import { DEFAULT_OBSIDIAN_SETTINGS } from './types.js';

export interface ObsidianTaskSlotView {
  readonly kind: 'task';
  readonly task: TaskNode;
  readonly start: Date;
  readonly end: Date;
  readonly startFormatted: string;
  readonly endFormatted: string;
  readonly ownDurationMinutes: number;
  readonly rollupDurationMinutes: number;
  readonly linkedTodoCount: number;
  readonly anchored: boolean;
}

export interface ObsidianGhostSlotView {
  readonly kind: 'ghost';
  readonly ghost: GhostSlot;
  readonly start: Date;
  readonly end: Date;
  readonly startFormatted: string;
  readonly endFormatted: string;
  readonly durationMinutes: number;
}

export type ObsidianTimelineSlotView = ObsidianTaskSlotView | ObsidianGhostSlotView;

export interface SubAgendaBreadcrumb {
  readonly id: string;
  readonly title: string;
}

export interface PendingTriagePrompt {
  readonly baselineCount: number;
  readonly newCount: number;
  readonly baselineNowIds: readonly string[];
  readonly newNowIds: readonly string[];
  /** When set, the prompt originated from loading a Markdown file into a non-empty Agenda. */
  readonly sourceLabel?: string;
}

export interface ObsidianViewSnapshot {
  readonly phase: WorkflowPhase;
  readonly now: Date;
  readonly nowFormatted: string;
  readonly triageCard: TaskNode | null;
  readonly triageCount: number;
  readonly triageUpcoming: readonly TaskNode[];
  readonly timeline: readonly ObsidianTimelineSlotView[];
  readonly laterTasks: readonly TaskNode[];
  readonly subAgendaTrail: readonly SubAgendaBreadcrumb[];
  readonly activeSubAgendaParentId: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly warnings: readonly string[];
  readonly statusMessage: string | null;
  readonly statusTone: 'info' | 'error';
  readonly pendingTriagePrompt: PendingTriagePrompt | null;
  readonly hideDone: boolean;
  readonly hiddenDoneCount: number;
  readonly arrangeMode: boolean;
  readonly selectedTaskIds: readonly string[];
}

export type ObsidianSnapshotListener = (snapshot: ObsidianViewSnapshot) => void;

function getOwnTask(state: EngineState, taskId: string): TaskNode | undefined {
  return Object.prototype.hasOwnProperty.call(state.tasks, taskId)
    ? state.tasks[taskId]
    : undefined;
}

/**
 * Resolves a horizontal touch/pointer drag delta into a Triage swipe decision:
 * - Swipe Right (`deltaX >= thresholdPx`) -> `'now'`
 * - Swipe Left (`deltaX <= -thresholdPx`) -> `'later'`
 * - Below threshold -> `null` (snap back)
 */
export function resolveSwipeDecision(
  deltaX: number,
  thresholdPx: number = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx,
): 'now' | 'later' | null {
  if (typeof deltaX !== 'number' || !Number.isFinite(deltaX)) {
    return null;
  }
  const threshold =
    typeof thresholdPx === 'number' && Number.isFinite(thresholdPx) && thresholdPx > 0
      ? thresholdPx
      : DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
  if (deltaX >= threshold) {
    return 'now';
  }
  if (deltaX <= -threshold) {
    return 'later';
  }
  return null;
}

/**
 * Headless reactive ViewModel for the Obsidian Stream & Stones plugin view.
 * Decouples UI rendering (Svelte, React, or native Obsidian DOM) from the PersistentEngine.
 */
export class ObsidianViewModel {
  private readonly listeners = new Set<ObsidianSnapshotListener>();
  private readonly nowFn: () => Date;
  private warnings: readonly string[];
  private statusMessage: string | null = null;
  private statusTone: 'info' | 'error' = 'info';
  private subAgendaStack: string[] = [];
  private triageBaselineNowIds: string[] | null = null;
  private pendingTriagePrompt: PendingTriagePrompt | null = null;
  private hideDone = false;
  private arrangeMode = false;
  private selectedTaskIds: string[] = [];
  private lastEmittedMinuteMs: number | null = null;
  private lastEmittedState: EngineState | null = null;
  private lastEmittedTimeZone: TimeZoneId | null = null;
  private lastEmittedLocale: LocaleCode | undefined = undefined;
  private cachedDerived: {
    readonly state: EngineState;
    readonly minuteMs: number;
    readonly subAgendaKey: string;
    readonly timeZone: TimeZoneId;
    readonly locale: LocaleCode;
    readonly now: Date;
    readonly nowFormatted: string;
    readonly triageCard: TaskNode | null;
    readonly triageCount: number;
    readonly triageUpcoming: readonly TaskNode[];
    readonly timeline: readonly ObsidianTimelineSlotView[];
    readonly laterTasks: readonly TaskNode[];
    readonly subAgendaTrail: readonly SubAgendaBreadcrumb[];
    readonly activeSubAgendaParentId: string | null;
  } | null = null;
  private cachedSnapshot: {
    readonly state: EngineState;
    readonly minuteMs: number;
    readonly subAgendaKey: string;
    readonly timeZone: TimeZoneId;
    readonly locale: LocaleCode;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly warnings: readonly string[];
    readonly statusMessage: string | null;
    readonly statusTone: 'info' | 'error';
    readonly pendingTriagePrompt: PendingTriagePrompt | null;
    readonly hideDone: boolean;
    readonly arrangeMode: boolean;
    readonly selectedTaskIdsKey: string;
    readonly snapshot: ObsidianViewSnapshot;
  } | null = null;

  constructor(
    public readonly engine: PersistentEngine,
    options: {
      nowFn?: () => Date;
      initialWarnings?: readonly string[];
    } = {},
  ) {
    this.nowFn = options.nowFn ?? (() => new Date());
    if (options.nowFn && typeof (this.engine as { setNowFn?: unknown }).setNowFn === 'function') {
      this.engine.setNowFn(() => this.getSafeNowDate());
    }
    this.warnings = options.initialWarnings ?? [];
    if (this.warnings.length > 0) {
      this.statusMessage = `Loaded with ${this.warnings.length} skipped file(s).`;
      this.statusTone = 'error';
    }
  }

  subscribe(listener: ObsidianSnapshotListener): () => void {
    this.listeners.add(listener);
    const snapshot = this.getSnapshot();
    this.lastEmittedMinuteMs = snapshot.now.getTime();
    this.lastEmittedState = this.engine.state;
    this.lastEmittedTimeZone = this.engine.timeZone;
    this.lastEmittedLocale = this.engine.locale;
    listener(snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    this.lastEmittedMinuteMs = snapshot.now.getTime();
    this.lastEmittedState = this.engine.state;
    this.lastEmittedTimeZone = this.engine.timeZone;
    this.lastEmittedLocale = this.engine.locale;
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  refresh(): void {
    this.emit();
  }

  private setStatus(message: string | null, tone: 'info' | 'error' = 'info'): void {
    this.statusMessage = message;
    this.statusTone = tone;
  }

  /**
   * Surfaces a lightweight UI feedback message (e.g. search match count or ephemeral Ghost hint)
   * without mutating engine state or rebuilding the timeline.
   */
  setTransientStatus(message: string | null, tone: 'info' | 'error' = 'info'): void {
    if (this.statusMessage === message && this.statusTone === tone) {
      return;
    }
    this.setStatus(message, tone);
    this.emit();
  }

  private pruneSubAgendaStack(state: EngineState = this.engine.state): void {
    if (state.phase !== 'agenda') {
      this.subAgendaStack = [];
      this.arrangeMode = false;
      this.selectedTaskIds = [];
      return;
    }
    if (this.subAgendaStack.length === 0) {
      return;
    }
    const missingIdx = this.subAgendaStack.findIndex((id) => {
      const task = getOwnTask(state, id);
      return !task || isExternalTask(task);
    });
    if (missingIdx !== -1) {
      this.subAgendaStack = this.subAgendaStack.slice(0, missingIdx);
    }
  }

  get activeSubAgendaParentId(): string | null {
    this.pruneSubAgendaStack();
    return this.subAgendaStack.length > 0
      ? this.subAgendaStack[this.subAgendaStack.length - 1]!
      : null;
  }

  async openSubAgenda(taskId: string): Promise<void> {
    const task = getOwnTask(this.engine.state, taskId);
    if (!task) {
      return;
    }
    if (isExternalTask(task)) {
      this.setTransientStatus(
        `Read-only external note "${task.title}" cannot be opened as a Sub-Agenda; use Open note (o) or Load .md file (f).`,
      );
      return;
    }
    await this.engine.digestSubAgenda(taskId, this.getSafeNowDate());
    const freshTask = getOwnTask(this.engine.state, taskId);
    if (!freshTask || isExternalTask(freshTask)) {
      return;
    }
    const existingIdx = this.subAgendaStack.indexOf(taskId);
    if (existingIdx !== -1) {
      this.subAgendaStack = this.subAgendaStack.slice(0, existingIdx + 1);
    } else {
      this.subAgendaStack = [...this.subAgendaStack, taskId];
    }
    this.pendingTriagePrompt = null;
    this.triageBaselineNowIds = null;
    this.selectedTaskIds = [];
    if (this.engine.state.phase !== 'agenda') {
      await this.engine.setPhase('agenda');
    }
    const tr = this.getTranslator();
    this.setStatus(tr('status.openedSubAgenda', { title: freshTask.title }));
    this.emit();
  }

  closeSubAgenda(): boolean {
    this.pruneSubAgendaStack();
    if (this.subAgendaStack.length === 0) {
      return false;
    }
    this.subAgendaStack = this.subAgendaStack.slice(0, -1);
    this.selectedTaskIds = [];
    const parentId = this.activeSubAgendaParentId;
    const tr = this.getTranslator();
    const target = parentId
      ? (getOwnTask(this.engine.state, parentId)?.title ?? 'Sub-agenda')
      : tr('phase.agenda');
    this.setStatus(tr('status.closedSubAgenda', { target }));
    this.emit();
    return true;
  }

  jumpToSubAgendaDepth(depth: number): void {
    this.pruneSubAgendaStack();
    if (typeof depth !== 'number' || !Number.isFinite(depth)) {
      return;
    }
    const clamped = Math.max(0, Math.min(this.subAgendaStack.length, Math.floor(depth)));
    if (clamped === this.subAgendaStack.length) {
      return;
    }
    this.subAgendaStack = this.subAgendaStack.slice(0, clamped);
    this.selectedTaskIds = [];
    const parentId = this.activeSubAgendaParentId;
    const tr = this.getTranslator();
    const target = parentId
      ? (getOwnTask(this.engine.state, parentId)?.title ?? 'Sub-agenda')
      : tr('phase.agenda');
    this.setStatus(tr('status.closedSubAgenda', { target }));
    this.emit();
  }

  private getTranslator(): Translator {
    return createTranslator(undefined, this.timeOptions.locale);
  }

  get timeOptions(): TimeFormatOptions {
    return this.engine.timeOptions;
  }

  private getSafeNowDate(): Date {
    const raw = this.nowFn();
    return raw instanceof Date && Number.isFinite(raw.getTime()) ? raw : new Date();
  }

  getNow(): Date {
    return floorToMinute(this.getSafeNowDate(), this.timeOptions);
  }

  getSnapshot(): ObsidianViewSnapshot {
    const state = this.engine.state;
    this.pruneSubAgendaStack(state);
    const subAgendaKey = this.subAgendaStack.join('\0');
    const timeZone = this.engine.timeZone;
    const locale = this.engine.locale;
    const activeSubAgendaParentId =
      this.subAgendaStack.length > 0 ? this.subAgendaStack[this.subAgendaStack.length - 1]! : null;
    const now = this.getNow();
    const minuteMs = now.getTime();
    const canUndo = this.engine.canUndo;
    const canRedo = this.engine.canRedo;
    const selectedTaskIdsKey = this.selectedTaskIds.join('\0');

    const cached = this.cachedSnapshot;
    if (
      cached !== null &&
      cached.state === state &&
      cached.minuteMs === minuteMs &&
      cached.subAgendaKey === subAgendaKey &&
      cached.timeZone === timeZone &&
      cached.locale === locale &&
      cached.canUndo === canUndo &&
      cached.canRedo === canRedo &&
      cached.warnings === this.warnings &&
      cached.statusMessage === this.statusMessage &&
      cached.statusTone === this.statusTone &&
      cached.pendingTriagePrompt === this.pendingTriagePrompt &&
      cached.hideDone === this.hideDone &&
      cached.arrangeMode === this.arrangeMode &&
      cached.selectedTaskIdsKey === selectedTaskIdsKey
    ) {
      return cached.snapshot;
    }

    let derived = this.cachedDerived;
    if (
      derived === null ||
      derived.state !== state ||
      derived.minuteMs !== minuteMs ||
      derived.subAgendaKey !== subAgendaKey ||
      derived.timeZone !== timeZone ||
      derived.locale !== locale
    ) {
      const rawSlots = activeSubAgendaParentId
        ? this.engine.getSubAgendaTimeline(activeSubAgendaParentId, now)
        : this.engine.getTimeline(now);

      const timeOpts = this.timeOptions;
      const timeline: ObsidianTimelineSlotView[] = rawSlots.map((slot) => {
        if (slot.kind === 'ghost') {
          return {
            kind: 'ghost',
            ghost: slot,
            start: slot.start,
            end: slot.end,
            startFormatted: formatHHMM(slot.start, timeOpts),
            endFormatted: formatHHMM(slot.end, timeOpts),
            durationMinutes: slot.durationMinutes,
          };
        }
        return {
          kind: 'task',
          task: slot.task,
          start: slot.start,
          end: slot.end,
          startFormatted: formatHHMM(slot.start, timeOpts),
          endFormatted: formatHHMM(slot.end, timeOpts),
          ownDurationMinutes: slot.task.duration,
          rollupDurationMinutes: slot.durationMinutes,
          linkedTodoCount: slot.linkedTodoCount ?? 0,
          anchored: slot.anchored,
        };
      });

      const topTriageId = state.triageQueue[0];
      const triageCard = topTriageId ? (getOwnTask(state, topTriageId) ?? null) : null;
      const triageUpcoming: TaskNode[] = [];
      for (const id of state.triageQueue.slice(1, 6)) {
        const task = getOwnTask(state, id);
        if (task) {
          triageUpcoming.push(task);
        }
      }

      const laterTasks: TaskNode[] = [];
      for (const id of state.laterOrder) {
        const task = getOwnTask(state, id);
        if (task && task.status === 'todo') {
          laterTasks.push(task);
        }
      }

      const subAgendaTrail: SubAgendaBreadcrumb[] = this.subAgendaStack.map((id) => ({
        id,
        title: getOwnTask(state, id)?.title ?? id,
      }));

      derived = {
        state,
        minuteMs,
        subAgendaKey,
        timeZone,
        locale,
        now,
        nowFormatted: formatHHMM(now, timeOpts),
        triageCard,
        triageCount: state.triageQueue.length,
        triageUpcoming,
        timeline,
        laterTasks,
        subAgendaTrail,
        activeSubAgendaParentId,
      };
      this.cachedDerived = derived;
    }

    const hiddenDoneCount = this.hideDone
      ? derived.timeline.filter((s) => s.kind === 'task' && s.task.status === 'done').length
      : 0;
    const visibleTimeline = this.hideDone
      ? derived.timeline.filter((s) => !(s.kind === 'task' && s.task.status === 'done'))
      : derived.timeline;

    if (this.selectedTaskIds.length > 0) {
      const visibleIds = new Set<string>();
      for (const s of visibleTimeline) {
        if (s.kind === 'task') {
          visibleIds.add(s.task.id);
        }
      }
      const pruned = this.selectedTaskIds.filter((id) => visibleIds.has(id));
      if (pruned.length !== this.selectedTaskIds.length) {
        this.selectedTaskIds = pruned;
      }
    }
    const effectiveSelectedIds = [...this.selectedTaskIds];
    const effectiveSelectedKey = effectiveSelectedIds.join('\0');

    const snapshot: ObsidianViewSnapshot = {
      phase: state.phase,
      now: derived.now,
      nowFormatted: derived.nowFormatted,
      triageCard: derived.triageCard,
      triageCount: derived.triageCount,
      triageUpcoming: derived.triageUpcoming,
      timeline: visibleTimeline,
      laterTasks: derived.laterTasks,
      subAgendaTrail: derived.subAgendaTrail,
      activeSubAgendaParentId: derived.activeSubAgendaParentId,
      canUndo,
      canRedo,
      warnings: this.warnings,
      statusMessage: this.statusMessage,
      statusTone: this.statusTone,
      pendingTriagePrompt: this.pendingTriagePrompt,
      hideDone: this.hideDone,
      hiddenDoneCount,
      arrangeMode: this.arrangeMode,
      selectedTaskIds: effectiveSelectedIds,
    };

    this.cachedSnapshot = {
      state,
      minuteMs,
      subAgendaKey,
      timeZone,
      locale,
      canUndo,
      canRedo,
      warnings: this.warnings,
      statusMessage: this.statusMessage,
      statusTone: this.statusTone,
      pendingTriagePrompt: this.pendingTriagePrompt,
      hideDone: this.hideDone,
      arrangeMode: this.arrangeMode,
      selectedTaskIdsKey: effectiveSelectedKey,
      snapshot,
    };

    return snapshot;
  }

  /**
   * Triggers a timeline recalculation for present-time primacy ticks.
   * Skips redundant work when the floored minute, timezone, and engine state are unchanged,
   * eliminating ~92% of idle CPU/DOM churn on mobile and desktop.
   */
  tick(): void {
    const minuteMs = this.getNow().getTime();
    if (
      minuteMs === this.lastEmittedMinuteMs &&
      this.engine.state === this.lastEmittedState &&
      this.engine.timeZone === this.lastEmittedTimeZone &&
      this.engine.locale === this.lastEmittedLocale
    ) {
      return;
    }
    this.emit();
  }

  async submitDumpLine(rawLine: string): Promise<TaskNode | null> {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      return null;
    }
    if (trimmed.toLowerCase() === 'done') {
      await this.finishDump();
      return null;
    }
    let emitted = false;
    const task = await this.engine.captureThought(trimmed, this.getSafeNowDate(), (created) => {
      emitted = true;
      this.setStatus(`Captured "${created.title}" → ${created.id}.md`);
      this.emit();
    });
    if (!emitted) {
      this.setStatus(`Captured "${task.title}" → ${task.id}.md`);
      this.emit();
    }
    return task;
  }

  private initTriageTracking(): void {
    if (this.triageBaselineNowIds === null) {
      this.triageBaselineNowIds = [...this.engine.state.nowOrder];
      this.pendingTriagePrompt = null;
    }
  }

  private checkTriageFinishedPrompt(): void {
    if (this.engine.state.triageQueue.length > 0) {
      return;
    }
    if (this.triageBaselineNowIds !== null) {
      const baselineNowIds = this.triageBaselineNowIds.filter((id) =>
        Boolean(getOwnTask(this.engine.state, id)),
      );
      const baselineSet = new Set(baselineNowIds);
      const newNowIds = this.engine.state.nowOrder.filter((id) => !baselineSet.has(id));
      if (baselineNowIds.length > 0 && newNowIds.length > 0) {
        this.pendingTriagePrompt = {
          baselineCount: baselineNowIds.length,
          newCount: newNowIds.length,
          baselineNowIds,
          newNowIds,
        };
        return;
      }
    }
    this.pendingTriagePrompt = null;
    this.triageBaselineNowIds = null;
  }

  async finishDump(): Promise<void> {
    this.triageBaselineNowIds =
      this.engine.state.triageQueue.length > 0 ? [...this.engine.state.nowOrder] : null;
    this.pendingTriagePrompt = null;
    let emitted = false;
    await this.engine.finishDump(() => {
      emitted = true;
      this.setStatus(
        this.engine.state.phase === 'triage'
          ? `Entered Triage (${this.engine.state.triageQueue.length} item(s)).`
          : 'Entered Agenda.',
      );
      this.emit();
    });
    if (!emitted) {
      this.setStatus(
        this.engine.state.phase === 'triage'
          ? `Entered Triage (${this.engine.state.triageQueue.length} item(s)).`
          : 'Entered Agenda.',
      );
      this.emit();
    }
  }

  async setPhase(phase: WorkflowPhase): Promise<void> {
    if (phase !== 'agenda') {
      this.subAgendaStack = [];
      this.arrangeMode = false;
      this.selectedTaskIds = [];
    }
    if (phase === 'triage') {
      this.initTriageTracking();
    } else {
      this.pendingTriagePrompt = null;
      this.triageBaselineNowIds = null;
    }
    let emitted = false;
    await this.engine.setPhase(phase, () => {
      emitted = true;
      this.emit();
    });
    if (!emitted) {
      this.emit();
    }
  }

  async triageDecision(decision: 'now' | 'later', expectedTaskId?: string): Promise<boolean> {
    const topId = this.engine.state.triageQueue[0];
    if (!topId) {
      return false;
    }
    if (expectedTaskId !== undefined && topId !== expectedTaskId) {
      return false;
    }
    this.initTriageTracking();
    const title = getOwnTask(this.engine.state, topId)?.title ?? topId;
    let emitted = false;
    await this.engine.triageNext(decision, () => {
      emitted = true;
      this.checkTriageFinishedPrompt();
      this.setStatus(decision === 'now' ? `→ Now: "${title}"` : `← Later: "${title}"`);
      this.emit();
    });
    if (!emitted) {
      this.checkTriageFinishedPrompt();
      this.setStatus(decision === 'now' ? `→ Now: "${title}"` : `← Later: "${title}"`);
      this.emit();
    }
    return true;
  }

  async handleSwipeEnd(
    deltaX: number,
    thresholdPx: number = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx,
  ): Promise<'now' | 'later' | null> {
    const decision = resolveSwipeDecision(deltaX, thresholdPx);
    if (decision) {
      await this.triageDecision(decision);
    }
    return decision;
  }

  async acceptAllTriage(): Promise<void> {
    this.initTriageTracking();
    const count = this.engine.state.triageQueue.length;
    if (count === 0) {
      await this.setPhase('agenda');
      return;
    }
    let emitted = false;
    await this.engine.acceptAllTriage(() => {
      emitted = true;
      this.checkTriageFinishedPrompt();
      this.setStatus(`Accepted all ${count} item(s) into Now.`);
      this.emit();
    });
    if (!emitted) {
      this.checkTriageFinishedPrompt();
      this.setStatus(`Accepted all ${count} item(s) into Now.`);
      this.emit();
    }
  }

  async commitTriageChoice(
    choice: 'replace' | 'replace-timestamped' | 'replace-no-snapshot' | 'append',
  ): Promise<void> {
    const prompt = this.pendingTriagePrompt;
    this.pendingTriagePrompt = null;
    this.triageBaselineNowIds = null;
    if (!prompt) {
      return;
    }
    if (choice !== 'append') {
      const snapshotPath =
        choice === 'replace-no-snapshot'
          ? null
          : await this.engine
              .createAgendaSnapshot(this.getSafeNowDate(), prompt.baselineNowIds)
              .catch(() => null);
      const statusText = snapshotPath
        ? `Replaced Agenda with ${prompt.newCount} item(s) (snapshot saved to ${snapshotPath}).`
        : `Replaced Agenda with ${prompt.newCount} item(s).`;
      let emitted = false;
      await this.engine.replaceAgenda(prompt.newNowIds, () => {
        emitted = true;
        this.setStatus(statusText);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(statusText);
        this.emit();
      }
    } else {
      this.setStatus(`Appended ${prompt.newCount} item(s) to Agenda.`);
      this.emit();
    }
  }

  async appendThought(
    rawTitle: string,
    placement: QuickAddPlacement = { target: 'triage-next' },
  ): Promise<TaskNode | null> {
    const trimmed = rawTitle.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const tr = this.getTranslator();
    const subParentId = placement.target === 'now-after' ? this.activeSubAgendaParentId : null;
    if (subParentId && placement.target === 'now-after') {
      let emitted = false;
      const child = await this.engine.addSubtaskToParent(
        subParentId,
        trimmed,
        {
          afterTaskId: placement.afterTaskId,
          beforeTaskId: placement.beforeTaskId,
        },
        this.getSafeNowDate(),
        (created) => {
          emitted = true;
          this.setStatus(tr('status.addedSubtask', { title: created.title }));
          this.emit();
        },
      );
      if (!emitted) {
        this.setStatus(tr('status.addedSubtask', { title: child.title }));
        this.emit();
      }
      return child;
    }
    let emitted = false;
    const task = await this.engine.insertThought(trimmed, placement, this.getSafeNowDate(), (created) => {
      emitted = true;
      this.setStatus(formatQuickAddStatus(created.title, placement, tr));
      this.emit();
    });
    if (!emitted) {
      this.setStatus(formatQuickAddStatus(task.title, placement, tr));
      this.emit();
    }
    return task;
  }

  async readdExistingTask(
    taskId: string,
    placement: QuickAddPlacement = { target: 'triage-next' },
    options?: { readonly reopen?: boolean },
  ): Promise<TaskNode | null> {
    const task = getOwnTask(this.engine.state, taskId);
    if (!task) {
      return null;
    }
    const subParentId = placement.target === 'now-after' ? this.activeSubAgendaParentId : null;
    if (subParentId && placement.target === 'now-after') {
      try {
        let emitted = false;
        await this.engine.addExistingSubtaskToParent(
          subParentId,
          taskId,
          {
            afterTaskId: placement.afterTaskId,
            beforeTaskId: placement.beforeTaskId,
            reopen: options?.reopen,
          },
          () => {
            emitted = true;
            this.setStatus(`Re-added "${task.title}" to sub-agenda.`);
            this.emit();
          },
        );
        if (!emitted) {
          this.setStatus(`Re-added "${task.title}" to sub-agenda.`);
          this.emit();
        }
        return getOwnTask(this.engine.state, taskId) ?? task;
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), 'error');
        this.emit();
        return null;
      }
    }

    let emitted = false;
    await this.engine.readdExistingTask(taskId, placement, options, () => {
      emitted = true;
      const targetLabel =
        placement.target === 'now-after'
          ? 'Agenda'
          : placement.target === 'later-after'
            ? 'Later'
            : 'Triage';
      this.setStatus(`Re-added "${task.title}" to ${targetLabel}.`);
      this.emit();
    });
    if (!emitted) {
      const targetLabel =
        placement.target === 'now-after'
          ? 'Agenda'
          : placement.target === 'later-after'
            ? 'Later'
            : 'Triage';
      this.setStatus(`Re-added "${task.title}" to ${targetLabel}.`);
      this.emit();
    }
    return getOwnTask(this.engine.state, taskId) ?? task;
  }

  async addExternalNote(
    externalPath: string,
    placement: QuickAddPlacement = { target: 'triage-next' },
    options?: { readonly title?: string; readonly duration?: number },
  ): Promise<TaskNode> {
    const subParentId = placement.target === 'now-after' ? this.activeSubAgendaParentId : null;
    if (subParentId && placement.target === 'now-after') {
      let emitted = false;
      const added = await this.engine.addExternalSubtaskToParent(
        subParentId,
        externalPath,
        {
          ...options,
          afterTaskId: placement.afterTaskId,
          beforeTaskId: placement.beforeTaskId,
          reopen: true,
        },
        (created) => {
          emitted = true;
          this.setStatus(`Added external note "${created.title}" to sub-agenda.`);
          this.emit();
        },
      );
      if (!emitted) {
        this.setStatus(`Added external note "${added.title}" to sub-agenda.`);
        this.emit();
      }
      return getOwnTask(this.engine.state, added.id) ?? added;
    }

    let emitted = false;
    const node = await this.engine.addExternalNote(
      externalPath,
      { ...options, placement },
      (created) => {
        emitted = true;
        const targetLabel =
          placement.target === 'now-after'
            ? 'Agenda'
            : placement.target === 'later-after'
              ? 'Later'
              : 'Triage';
        this.setStatus(`Added "${created.title}" to ${targetLabel}.`);
        this.emit();
      },
    );
    if (!emitted) {
      const targetLabel =
        placement.target === 'now-after'
          ? 'Agenda'
          : placement.target === 'later-after'
            ? 'Later'
            : 'Triage';
      this.setStatus(`Added "${node.title}" to ${targetLabel}.`);
      this.emit();
    }
    return getOwnTask(this.engine.state, node.id) ?? node;
  }

  async reorderLiquid(
    taskId: string,
    delta: -1 | 1,
    keyLabels?: { readonly setStoneTimeKey?: string; readonly toggleStoneKey?: string },
  ): Promise<void> {
    const state = this.engine.state;
    const target = getOwnTask(state, taskId);
    if (!target) {
      return;
    }
    if (target.anchored) {
      const timeKey = keyLabels?.setStoneTimeKey ?? 'S';
      const toggleKey = keyLabels?.toggleStoneKey ?? 's';
      this.setTransientStatus(
        `Stones are ordered chronologically by due time (press ${timeKey} to reschedule or ${toggleKey} to unanchor).`,
      );
      return;
    }
    if (isPinnedDoneTask(target)) {
      this.setTransientStatus('Completed task is pinned at completion time.');
      return;
    }
    const subParentId = this.activeSubAgendaParentId;
    if (subParentId) {
      const steps = getSubAgendaLiquidReorderSteps(state, subParentId, taskId, delta);
      if (steps === null) {
        this.setTransientStatus(
          delta < 0 ? 'Already at top of sub-agenda.' : 'Already at bottom of sub-agenda.',
        );
        return;
      }
      let emitted = false;
      await this.engine.reorderSubtaskInParent(subParentId, taskId, steps, () => {
        emitted = true;
        this.setStatus(`Moved "${target.title}" ${delta > 0 ? 'down' : 'up'}.`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Moved "${target.title}" ${delta > 0 ? 'down' : 'up'}.`);
        this.emit();
      }
      return;
    }
    const targetNowIndex = getLiquidReorderTargetIndex(state, taskId, delta);
    if (targetNowIndex === null) {
      this.setTransientStatus(
        delta < 0 ? 'Already at top of liquid stream.' : 'Already at bottom of liquid stream.',
      );
      return;
    }

    let emitted = false;
    await this.engine.reorderNow(taskId, targetNowIndex, () => {
      emitted = true;
      this.setStatus(`Moved "${target.title}" ${delta > 0 ? 'down' : 'up'}.`);
      this.emit();
    });
    if (!emitted) {
      this.setStatus(`Moved "${target.title}" ${delta > 0 ? 'down' : 'up'}.`);
      this.emit();
    }
  }

  async stepDuration(taskId: string, direction: 'up' | 'down'): Promise<void> {
    const prevDuration = getOwnTask(this.engine.state, taskId)?.duration;
    let emitted = false;
    const applyStatus = (): void => {
      const updated = getOwnTask(this.engine.state, taskId);
      if (updated) {
        if (prevDuration !== undefined && updated.duration === prevDuration) {
          this.setStatus(
            direction === 'up'
              ? `Already at maximum duration (${formatDuration(updated.duration)}).`
              : `Already at minimum duration (${formatDuration(updated.duration)}).`,
          );
        } else {
          this.setStatus(`Duration of "${updated.title}" → ${formatDuration(updated.duration)}.`);
        }
      }
      this.emit();
    };
    await this.engine.stepTaskDuration(taskId, direction, () => {
      emitted = true;
      applyStatus();
    });
    if (!emitted) {
      applyStatus();
    }
  }

  async anchorStoneAtCurrentPosition(taskId: string): Promise<void> {
    try {
      const subParentId = this.activeSubAgendaParentId;
      let emitted = false;
      const applyStatus = (): void => {
        const updated = getOwnTask(this.engine.state, taskId);
        const title = updated?.title ?? taskId;
        const hhmm = updated?.due
          ? formatHHMM(
              new Date(parseTimestampInTimeZone(updated.due, this.timeOptions)),
              this.timeOptions,
            )
          : '';
        this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
        this.emit();
      };
      if (subParentId) {
        await this.engine.anchorAtSubAgendaPosition(subParentId, taskId, this.getNow(), () => {
          emitted = true;
          applyStatus();
        });
      } else {
        await this.engine.anchorAtCurrentPosition(taskId, this.getNow(), () => {
          emitted = true;
          applyStatus();
        });
      }
      if (!emitted) {
        applyStatus();
      }
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      throw err;
    }
  }

  async anchorStone(taskId: string, rawDueInput: string, referenceDate?: Date): Promise<void> {
    try {
      const now = this.getNow();
      let refDate = referenceDate;
      if (!refDate) {
        const subParentId = this.activeSubAgendaParentId;
        const slots = subParentId
          ? this.engine.getSubAgendaTimeline(subParentId, now)
          : this.engine.getTimeline(now);
        const slot = slots.find((s) => s.kind === 'task' && s.task.id === taskId);
        refDate = slot?.kind === 'task' ? slot.start : now;
      }
      const dueIso = parseDueInput(rawDueInput, refDate, this.timeOptions);
      const hhmm = formatHHMM(
        new Date(parseTimestampInTimeZone(dueIso, this.timeOptions)),
        this.timeOptions,
      );
      let emitted = false;
      await this.engine.setAnchored(taskId, true, dueIso, () => {
        emitted = true;
        const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
        this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
        this.emit();
      });
      if (!emitted) {
        const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
        this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
        this.emit();
      }
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      throw err;
    }
  }

  async unanchorStone(taskId: string): Promise<void> {
    let emitted = false;
    await this.engine.setAnchored(taskId, false, undefined, () => {
      emitted = true;
      const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
      this.setStatus(`Unanchored "${title}" back to Liquid.`);
      this.emit();
    });
    if (!emitted) {
      const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
      this.setStatus(`Unanchored "${title}" back to Liquid.`);
      this.emit();
    }
  }

  async materializeGhost(ghost: GhostSlot, rawTitle: string): Promise<TaskNode> {
    const subParentId = this.activeSubAgendaParentId;
    let emitted = false;
    const onCreated = (created: TaskNode): void => {
      emitted = true;
      this.setStatus(`Materialized Ghost (${formatDuration(created.duration)}) → "${created.title}".`);
      this.emit();
    };
    const task = subParentId
      ? await this.engine.materializeGhostInSubAgenda(
          subParentId,
          ghost,
          rawTitle,
          this.getSafeNowDate(),
          onCreated,
        )
      : await this.engine.materializeGhost(ghost, rawTitle, this.getSafeNowDate(), onCreated);
    if (!emitted) {
      onCreated(task);
    }
    return task;
  }

  async setTaskStatus(taskId: string, status: TaskStatus): Promise<void> {
    const wasInTriage =
      status === 'done' &&
      this.engine.state.phase === 'triage' &&
      this.engine.state.triageQueue.includes(taskId);
    if (wasInTriage) {
      this.initTriageTracking();
    }
    const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
    let emitted = false;
    await this.engine.setStatus(
      taskId,
      status,
      () => {
        emitted = true;
        if (wasInTriage) {
          this.checkTriageFinishedPrompt();
        }
        this.setStatus(status === 'done' ? `Marked "${title}" done.` : `Reopened "${title}".`);
        this.emit();
      },
      this.getSafeNowDate(),
    );
    if (!emitted) {
      if (wasInTriage) {
        this.checkTriageFinishedPrompt();
      }
      this.setStatus(status === 'done' ? `Marked "${title}" done.` : `Reopened "${title}".`);
      this.emit();
    }
  }

  toggleHideDone(): boolean {
    this.hideDone = !this.hideDone;
    this.setStatus(
      this.hideDone
        ? 'Completed tasks hidden in Agenda (press H to show).'
        : 'Showing completed tasks in Agenda.',
    );
    this.emit();
    return this.hideDone;
  }

  toggleArrangeMode(): boolean {
    this.arrangeMode = !this.arrangeMode;
    this.setStatus(
      this.arrangeMode
        ? 'Arrange mode: drag ≡ to reorder or onto a card to group · tap ○ to mark · scroll on right.'
        : 'Scroll mode restored.',
    );
    this.emit();
    return this.arrangeMode;
  }

  setArrangeMode(enabled: boolean): void {
    if (this.arrangeMode === enabled) {
      return;
    }
    this.arrangeMode = enabled;
    this.emit();
  }

  toggleTaskSelection(taskId: string): boolean {
    if (!getOwnTask(this.engine.state, taskId)) {
      return false;
    }
    const idx = this.selectedTaskIds.indexOf(taskId);
    let nowSelected: boolean;
    if (idx !== -1) {
      this.selectedTaskIds = this.selectedTaskIds.filter((id) => id !== taskId);
      nowSelected = false;
    } else {
      const snap = this.getSnapshot();
      const isVisibleInAgenda =
        snap.phase === 'agenda' &&
        snap.timeline.some((s) => s.kind === 'task' && s.task.id === taskId);
      if (!isVisibleInAgenda) {
        return false;
      }
      this.selectedTaskIds = [...this.selectedTaskIds, taskId];
      nowSelected = true;
    }
    const count = this.selectedTaskIds.length;
    this.setStatus(
      count === 0
        ? 'Marked selection cleared.'
        : `${count} task(s) marked (press p to group${this.activeSubAgendaParentId ? ', U to elevate, T for root top' : ''}).`,
    );
    this.emit();
    return nowSelected;
  }

  clearTaskSelection(): void {
    if (this.selectedTaskIds.length === 0) {
      return;
    }
    const cleared = this.selectedTaskIds.length;
    this.selectedTaskIds = [];
    this.setStatus(`Cleared ${cleared} marked task(s).`);
    this.emit();
  }

  async groupTasksIntoParent(
    childTaskIds: readonly string[],
    targetParentId: string,
  ): Promise<GroupTasksResult | null> {
    try {
      const targetTitle = getOwnTask(this.engine.state, targetParentId)?.title ?? targetParentId;
      let emitted = false;
      const result = await this.engine.groupTasksIntoParent(
        childTaskIds,
        targetParentId,
        { sourceParentId: this.activeSubAgendaParentId },
        (res) => {
          emitted = true;
          this.selectedTaskIds = [];
          this.setStatus(
            res.groupedTaskIds.length > 0
              ? `Grouped ${res.groupedTaskIds.length} task(s) into "${targetTitle}".`
              : `No tasks grouped into "${targetTitle}".`,
          );
          this.emit();
        },
      );
      if (!emitted) {
        this.selectedTaskIds = [];
        this.setStatus(
          result.groupedTaskIds.length > 0
            ? `Grouped ${result.groupedTaskIds.length} task(s) into "${targetTitle}".`
            : `No tasks grouped into "${targetTitle}".`,
        );
        this.emit();
      }
      return result;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      return null;
    }
  }

  async groupTasksIntoNewParent(
    childTaskIds: readonly string[],
    rawParentTitle: string,
  ): Promise<GroupTasksResult | null> {
    try {
      const title = rawParentTitle.trim();
      let emitted = false;
      const result = await this.engine.groupTasksIntoNewParent(
        childTaskIds,
        title,
        {
          sourceParentId: this.activeSubAgendaParentId,
          timestamp: this.getSafeNowDate(),
        },
        (res) => {
          emitted = true;
          this.selectedTaskIds = [];
          this.setStatus(
            `Grouped ${res.groupedTaskIds.length} task(s) into new sub-agenda "${title}".`,
          );
          this.emit();
        },
      );
      if (!emitted) {
        this.selectedTaskIds = [];
        this.setStatus(
          `Grouped ${result.groupedTaskIds.length} task(s) into new sub-agenda "${title}".`,
        );
        this.emit();
      }
      return result;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      return null;
    }
  }

  async elevateTasksUpOneLevel(
    taskIds: readonly string[],
  ): Promise<ElevateTasksResult | null> {
    const subParentId = this.activeSubAgendaParentId;
    if (!subParentId) {
      this.setTransientStatus('Already at root Agenda.');
      return null;
    }
    return this.elevateTasksToSubAgendaDepth(taskIds, this.subAgendaStack.length - 1);
  }

  async elevateTasksToSubAgendaDepth(
    taskIds: readonly string[],
    targetDepth: number,
  ): Promise<ElevateTasksResult | null> {
    this.pruneSubAgendaStack();
    const subParentId = this.activeSubAgendaParentId;
    if (!subParentId) {
      this.setTransientStatus('Already at root Agenda.');
      return null;
    }
    if (typeof targetDepth !== 'number' || !Number.isFinite(targetDepth)) {
      return null;
    }
    const clampedDepth = Math.max(0, Math.min(this.subAgendaStack.length - 1, Math.floor(targetDepth)));
    const targetParentId = clampedDepth > 0 ? this.subAgendaStack[clampedDepth - 1]! : null;
    const anchorInTarget = this.subAgendaStack[clampedDepth] ?? subParentId;
    const destination = targetParentId
      ? ({ target: 'parent', targetParentId, afterTaskId: anchorInTarget } as const)
      : ({ target: 'root', placement: 'after-parent', anchorTaskId: anchorInTarget } as const);
    const targetLabel = targetParentId
      ? `"${getOwnTask(this.engine.state, targetParentId)?.title ?? targetParentId}"`
      : 'root Agenda';

    try {
      let emitted = false;
      const result = await this.engine.elevateTasksFromSubAgenda(
        taskIds,
        subParentId,
        destination,
        (res) => {
          emitted = true;
          this.selectedTaskIds = [];
          this.setStatus(
            res.elevatedTaskIds.length > 0
              ? `Elevated ${res.elevatedTaskIds.length} task(s) to ${targetLabel}.`
              : 'No subtasks elevated.',
          );
          this.emit();
        },
      );
      if (!emitted) {
        this.selectedTaskIds = [];
        this.setStatus(
          result.elevatedTaskIds.length > 0
            ? `Elevated ${result.elevatedTaskIds.length} task(s) to ${targetLabel}.`
            : 'No subtasks elevated.',
        );
        this.emit();
      }
      return result;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      return null;
    }
  }

  async elevateTasksToRootTop(
    taskIds: readonly string[],
  ): Promise<ElevateTasksResult | null> {
    const subParentId = this.activeSubAgendaParentId;
    if (!subParentId) {
      this.setTransientStatus('Already at root Agenda.');
      return null;
    }
    try {
      let emitted = false;
      const result = await this.engine.elevateTasksFromSubAgenda(
        taskIds,
        subParentId,
        { target: 'root', placement: 'top' },
        (res) => {
          emitted = true;
          this.selectedTaskIds = [];
          this.setStatus(
            res.elevatedTaskIds.length > 0
              ? `Elevated ${res.elevatedTaskIds.length} task(s) to top of root Agenda.`
              : 'No subtasks elevated.',
          );
          this.emit();
        },
      );
      if (!emitted) {
        this.selectedTaskIds = [];
        this.setStatus(
          result.elevatedTaskIds.length > 0
            ? `Elevated ${result.elevatedTaskIds.length} task(s) to top of root Agenda.`
            : 'No subtasks elevated.',
        );
        this.emit();
      }
      return result;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      return null;
    }
  }

  async ungroupParentTask(parentTaskId: string): Promise<UngroupParentResult | null> {
    const parentTitle = getOwnTask(this.engine.state, parentTaskId)?.title ?? parentTaskId;
    try {
      let emitted = false;
      const result = await this.engine.ungroupParentTask(
        parentTaskId,
        this.activeSubAgendaParentId,
        (res) => {
          emitted = true;
          this.selectedTaskIds = [];
          this.setStatus(
            res.ungroupedTaskIds.length > 0
              ? `Ungrouped ${res.ungroupedTaskIds.length} subtask(s) out of "${parentTitle}".`
              : `"${parentTitle}" has no direct subtasks to ungroup.`,
          );
          this.emit();
        },
      );
      if (!emitted) {
        this.selectedTaskIds = [];
        this.setStatus(
          result.ungroupedTaskIds.length > 0
            ? `Ungrouped ${result.ungroupedTaskIds.length} subtask(s) out of "${parentTitle}".`
            : `"${parentTitle}" has no direct subtasks to ungroup.`,
        );
        this.emit();
      }
      return result;
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      return null;
    }
  }

  async reorderLiquidToSlot(taskId: string, dropBeforeSlotIndex: number): Promise<boolean> {
    if (typeof dropBeforeSlotIndex !== 'number' || !Number.isFinite(dropBeforeSlotIndex)) {
      return false;
    }
    const state = this.engine.state;
    const target = getOwnTask(state, taskId);
    if (!target || target.anchored || isPinnedDoneTask(target)) {
      return false;
    }
    const snap = this.getSnapshot();
    const descriptors = snap.timeline.map((s) =>
      s.kind === 'task'
        ? {
            kind: 'task' as const,
            taskId: s.task.id,
            anchored: s.anchored,
            done: s.task.status === 'done',
          }
        : { kind: 'ghost' as const },
    );

    const subParentId = this.activeSubAgendaParentId;
    if (subParentId) {
      const parent = getOwnTask(state, subParentId);
      if (!parent) {
        return false;
      }
      const directIds = getDirectLinkedTaskIds(parent, Object.values(state.tasks), {
        includeDone: true,
      });
      const steps = computeSubAgendaLiquidDropSteps(
        descriptors,
        directIds,
        taskId,
        dropBeforeSlotIndex,
      );
      if (steps === 0) {
        return false;
      }
      let emitted = false;
      await this.engine.reorderSubtaskInParent(subParentId, taskId, steps, () => {
        emitted = true;
        this.setStatus(`Moved "${target.title}".`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Moved "${target.title}".`);
        this.emit();
      }
      return true;
    }

    const targetNowIndex = computeLiquidDropTargetIndex(
      descriptors,
      state.nowOrder,
      taskId,
      dropBeforeSlotIndex,
    );
    if (targetNowIndex === null) {
      return false;
    }

    let emitted = false;
    await this.engine.reorderNow(taskId, targetNowIndex, () => {
      emitted = true;
      this.setStatus(`Moved "${target.title}".`);
      this.emit();
    });
    if (!emitted) {
      this.setStatus(`Moved "${target.title}".`);
      this.emit();
    }
    return true;
  }

  async clearDoneFromAgenda(): Promise<number> {
    const subParentId = this.activeSubAgendaParentId;
    const snap = this.getSnapshot();
    const doneCount =
      snap.hiddenDoneCount +
      snap.timeline.filter((s) => s.kind === 'task' && s.task.status === 'done').length;
    const tr = this.getTranslator();
    if (doneCount === 0) {
      this.setTransientStatus(tr('status.noDoneToClear'));
      return 0;
    }
    let emitted = false;
    await this.engine.clearDoneFromAgenda(subParentId, () => {
      emitted = true;
      this.setStatus(tr('status.clearedDone', { count: doneCount }));
      this.emit();
    });
    if (!emitted) {
      this.setStatus(tr('status.clearedDone', { count: doneCount }));
      this.emit();
    }
    return doneCount;
  }

  async removeFromAgenda(taskId: string): Promise<void> {
    const subParentId = this.activeSubAgendaParentId;
    const task = getOwnTask(this.engine.state, taskId);
    const title = task?.title ?? taskId;
    let emitted = false;
    await this.engine.removeFromAgenda(taskId, subParentId, () => {
      emitted = true;
      this.setStatus(
        subParentId
          ? `Removed "${title}" from sub-agenda (press Mod+Z to undo).`
          : `Removed "${title}" from Agenda (press Mod+Z to undo).`,
      );
      this.emit();
    });
    if (!emitted) {
      this.setStatus(
        subParentId
          ? `Removed "${title}" from sub-agenda (press Mod+Z to undo).`
          : `Removed "${title}" from Agenda (press Mod+Z to undo).`,
      );
      this.emit();
    }
  }

  async removeFromLater(taskId: string): Promise<void> {
    const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
    const message = `Removed "${title}" from Later (press Mod+Z to undo).`;
    let emitted = false;
    await this.engine.removeFromLater(taskId, () => {
      emitted = true;
      this.setStatus(message);
      this.emit();
    });
    if (!emitted) {
      this.emit();
    }
  }

  async deferToLater(taskId: string, subAgendaBackKey = '<'): Promise<void> {
    if (!this.engine.state.nowOrder.includes(taskId)) {
      this.setTransientStatus(`Subtask is not in root Now agenda (${subAgendaBackKey} to return).`);
      return;
    }
    const existing = getOwnTask(this.engine.state, taskId);
    if (existing?.status === 'done') {
      this.setTransientStatus(
        `Cannot defer completed task "${existing.title}" to Later (reopen or clear it instead).`,
        'error',
      );
      return;
    }
    const title = existing?.title ?? taskId;
    let emitted = false;
    await this.engine.deferNowToLater(taskId, () => {
      emitted = true;
      this.setStatus(`Deferred "${title}" to Later.`);
      this.emit();
    });
    if (!emitted) {
      this.setStatus(`Deferred "${title}" to Later.`);
      this.emit();
    }
  }

  async promoteToNow(taskId: string): Promise<void> {
    const title = getOwnTask(this.engine.state, taskId)?.title ?? taskId;
    let emitted = false;
    await this.engine.promoteLaterToNow(taskId, () => {
      emitted = true;
      this.setStatus(`Promoted "${title}" to Now.`);
      this.emit();
    });
    if (!emitted) {
      this.setStatus(`Promoted "${title}" to Now.`);
      this.emit();
    }
  }

  async renameTask(taskId: string, rawTitle: string): Promise<void> {
    try {
      const trimmed = rawTitle.trim();
      const existing = getOwnTask(this.engine.state, taskId);
      if (existing && existing.title === trimmed) {
        this.emit();
        return;
      }
      let emitted = false;
      await this.engine.updateTaskTitle(taskId, rawTitle, () => {
        emitted = true;
        this.setStatus(`Renamed task → "${trimmed}".`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Renamed task → "${trimmed}".`);
        this.emit();
      }
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.emit();
      throw err;
    }
  }

  async updateTaskBody(taskId: string, body: string): Promise<void> {
    let emitted = false;
    await this.engine.updateTaskBody(taskId, body, () => {
      emitted = true;
      this.emit();
    });
    if (!emitted) {
      this.emit();
    }
  }

  async undo(): Promise<void> {
    const tr = this.getTranslator();
    if (!this.engine.canUndo) {
      this.setTransientStatus(tr('status.nothingToUndo'));
      return;
    }
    this.pendingTriagePrompt = null;
    let emitted = false;
    await this.engine.undo(() => {
      emitted = true;
      this.pruneSubAgendaStack();
      this.setStatus(tr('status.undid'));
      this.emit();
    });
    if (!emitted) {
      this.pruneSubAgendaStack();
      this.setStatus(tr('status.undid'));
      this.emit();
    }
  }

  async redo(): Promise<void> {
    const tr = this.getTranslator();
    if (!this.engine.canRedo) {
      this.setTransientStatus(tr('status.nothingToRedo'));
      return;
    }
    this.pendingTriagePrompt = null;
    let emitted = false;
    await this.engine.redo(() => {
      emitted = true;
      this.pruneSubAgendaStack();
      this.setStatus(tr('status.redid'));
      this.emit();
    });
    if (!emitted) {
      this.pruneSubAgendaStack();
      this.setStatus(tr('status.redid'));
      this.emit();
    }
  }

  /**
   * Loads single-layer wikilinks from a single Markdown file into Triage or Agenda
   * without moving any files.
   */
  async loadFromLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    sourceLabel?: string,
  ): Promise<SingleLayerLinkResult> {
    const baselineNowIds =
      targetPhase === 'agenda' ? [...this.engine.state.nowOrder] : [];
    const shouldPromptReplaceOrAppend =
      targetPhase === 'agenda' && baselineNowIds.length > 0;
    const result = await this.engine.loadFromLinkFile(
      markdown,
      targetPhase,
      sourceLabel || shouldPromptReplaceOrAppend
        ? {
            ...(sourceLabel ? { sourcePath: sourceLabel } : {}),
            ...(shouldPromptReplaceOrAppend ? { mode: 'append' as const } : {}),
          }
        : undefined,
      undefined,
      this.getSafeNowDate(),
    );
    if (result.applied !== false) {
      this.subAgendaStack = [];
      this.selectedTaskIds = [];
      if (targetPhase !== 'agenda') {
        this.arrangeMode = false;
      }
      this.triageBaselineNowIds = null;
      const appliedIds = result.appliedTaskIds ?? [];
      if (shouldPromptReplaceOrAppend && appliedIds.length > 0) {
        this.pendingTriagePrompt = {
          baselineCount: baselineNowIds.length,
          newCount: appliedIds.length,
          baselineNowIds,
          newNowIds: [...appliedIds],
          sourceLabel: result.sourceTitle ?? sourceLabel ?? 'file',
        };
      } else {
        this.pendingTriagePrompt = null;
      }
    }
    const tr = this.getTranslator();
    const status = formatLinkFileLoadStatus(result, {
      source: result.sourceTitle ?? sourceLabel ?? 'file',
      phase: targetPhase === 'triage' ? tr('phase.triage') : tr('phase.agenda'),
      translate: tr,
    });
    this.setStatus(status.message, status.level === 'warning' ? 'error' : 'info');
    this.emit();
    return result;
  }

  /**
   * Generates standalone Markdown for the current Agenda (or active Sub-agenda) timeline
   * so it can be saved and reloaded later into Triage or Agenda.
   */
  exportAgendaMarkdown(title?: string): string {
    const subParentId = this.activeSubAgendaParentId;
    if (subParentId) {
      return this.engine.exportSubAgendaMarkdown(
        subParentId,
        this.getNow(),
        title ? { title } : undefined,
      );
    }
    return this.engine.exportAgendaMarkdown(this.getNow(), title ? { title } : undefined);
  }

  /**
   * Flushes all queued persistence operations and any pending debounced workspace state writes.
   */
  async flush(): Promise<void> {
    await this.engine.flush();
  }

  async reloadFromVault(
    options: { silentIfUnchanged?: boolean; silentStatusOnSuccess?: boolean } = {},
  ): Promise<void> {
    const prevWarnings = this.warnings;
    const { warnings, changed } = await this.engine.reload();
    this.warnings = warnings;
    const warningsChanged =
      warnings.length !== prevWarnings.length ||
      warnings.some((w, idx) => w !== prevWarnings[idx]);
    if (changed) {
      this.pruneSubAgendaStack();
      if (this.pendingTriagePrompt !== null) {
        this.pendingTriagePrompt = null;
        this.triageBaselineNowIds = null;
      } else if (this.triageBaselineNowIds !== null && this.engine.state.phase !== 'triage') {
        this.triageBaselineNowIds = null;
      }
    }
    if (options.silentIfUnchanged && !changed && !warningsChanged) {
      return;
    }
    if (warnings.length > 0) {
      this.setStatus(`Synced from Vault (${warnings.length} skipped file(s)).`, 'error');
    } else if (!options.silentStatusOnSuccess) {
      this.setStatus('Synced with Obsidian Vault.');
    }
    this.emit();
  }
}
