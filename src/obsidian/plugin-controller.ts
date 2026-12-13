import {
  AGENDA_HISTORY_FILENAME,
  buildAgendaExportFilename,
  createTranslator,
  isReservedWorkspaceFilename,
  mergeKeybindings,
  WORKSPACE_META_FILENAME,
  type SingleLayerLinkResult,
  type TaskNode,
  type VaultPathIndexEntry,
  type WorkflowPhase,
} from '../core/index.js';
import { PersistentEngine } from '../adapters/persistent-engine.js';
import { StreamAndStonesViewRenderer, type TaskMenuAction } from './renderer.js';
import {
  formatMobileBenchmarkMarkdown,
  runMobileBenchmark,
  type MobileBenchmarkReport,
} from './mobile-benchmark.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  MAX_TICK_INTERVAL_MS,
  MIN_TICK_INTERVAL_MS,
  sanitizeObsidianSettings,
  type DomDocument,
  type DomElement,
  type ObsidianPluginSettings,
  type ObsidianVault,
} from './types.js';
import { joinVaultPath, ObsidianVaultRepository } from './vault-repository.js';
import { VaultSyncController } from './vault-sync.js';
import { ObsidianViewModel } from './view-model.js';

export interface PluginControllerOptions {
  readonly vault: ObsidianVault;
  readonly app?: unknown;
  readonly loadSettings: () => Promise<unknown>;
  readonly saveSettings: (settings: ObsidianPluginSettings) => Promise<void>;
  readonly nowFn?: () => Date;
  readonly syncDebounceMs?: number;
  readonly openTaskFile?: (vaultPath: string) => void | Promise<void>;
  readonly idGenerator?: (title: string, timestamp: Date) => string;
  /**
   * Optional Obsidian `workspace.onLayoutReady` hook. When provided, vault file watchers
   * start only after layout is ready (avoiding startup indexing event storms) and a silent
   * vault reload runs once ready so cold-start files are never missed.
   */
  readonly onLayoutReady?: (callback: () => void) => void;
  /**
   * Optional visibility predicate (e.g. `!document.hidden`) so backgrounded mobile tabs
   * skip idle clock ticks until resumed.
   */
  readonly isVisible?: () => boolean;
  /**
   * Optional local task context menu handler (e.g. Obsidian native Menu).
   */
  readonly onShowTaskMenu?: (
    task: TaskNode,
    pos?: { x: number; y: number },
    actions?: readonly TaskMenuAction[],
  ) => void;
  /**
   * Optional in-view "Load .md file…" handler (e.g. Obsidian Vault Markdown FuzzySuggestModal)
   * wired to the empty Agenda button and the `agenda.loadFile` / `triage.loadFile` shortcuts.
   */
  readonly onLoadFile?: (targetPhase: 'triage' | 'agenda') => void | Promise<unknown>;
  /**
   * Optional lazy Vault path index provider for Quick-Add / Re-Add external note fuzzy search.
   */
  readonly getExternalVaultIndex?: () => readonly VaultPathIndexEntry[];
  /**
   * When true (default when `nowFn` is not injected), schedules clock ticks at the next
   * minute boundary instead of polling every `tickIntervalMs` (up to 60s), eliminating
   * ~92% of idle wakeups on mobile and desktop while staying accurate to ~50ms.
   */
  readonly alignTicksToMinute?: boolean;
}

/**
 * Computes milliseconds until the next clock tick. When `alignToMinute` is enabled and
 * `configuredIntervalMs <= 60_000`, targets 50ms past the next minute boundary so the
 * JS thread sleeps for the whole minute instead of waking every few seconds.
 */
export function computeNextTickDelayMs(
  now: Date,
  configuredIntervalMs: number,
  alignToMinute: boolean,
): number {
  const safeInterval =
    typeof configuredIntervalMs === 'number' && Number.isFinite(configuredIntervalMs)
      ? Math.min(MAX_TICK_INTERVAL_MS, Math.max(MIN_TICK_INTERVAL_MS, Math.floor(configuredIntervalMs)))
      : DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs;
  if (
    !alignToMinute ||
    safeInterval > 60_000 ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    return safeInterval;
  }
  const msIntoMinute = now.getSeconds() * 1_000 + now.getMilliseconds();
  return Math.max(250, 60_000 - msIntoMinute + 50);
}

/**
 * Runtime-agnostic controller managing the full Obsidian plugin lifecycle:
 * - Settings loading, sanitization, persistence, and live reconfiguration
 * - Vault repository, PersistentEngine, ObsidianViewModel, and VaultSyncController wiring
 * - Present-time primacy clock tick timer
 * - Mounted view tracking & automatic rebinding on folder changes
 */
export class StreamAndStonesPluginController {
  private _settings: ObsidianPluginSettings = { ...DEFAULT_OBSIDIAN_SETTINGS };
  private _repository: ObsidianVaultRepository | null = null;
  private _engine: PersistentEngine | null = null;
  private _viewModel: ObsidianViewModel | null = null;
  private _syncController: VaultSyncController | null = null;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly mountedViews = new Set<StreamAndStonesViewRenderer>();
  private unloaded = false;
  private visible = true;
  private layoutReady = false;
  private workspaceInitSeq = 0;
  private workspaceInitQueue: Promise<void> = Promise.resolve();
  private settingsSaveQueue: Promise<void> = Promise.resolve();
  private readonly alignTicksToMinute: boolean;

  constructor(private readonly options: PluginControllerOptions) {
    this.alignTicksToMinute = options.alignTicksToMinute ?? !options.nowFn;
  }

  get settings(): ObsidianPluginSettings {
    return this._settings;
  }

  get repository(): ObsidianVaultRepository {
    if (!this._repository) {
      throw new Error('Plugin controller has not been loaded yet.');
    }
    return this._repository;
  }

  get engine(): PersistentEngine {
    if (!this._engine) {
      throw new Error('Plugin controller has not been loaded yet.');
    }
    return this._engine;
  }

  get viewModel(): ObsidianViewModel {
    if (!this._viewModel) {
      throw new Error('Plugin controller has not been loaded yet.');
    }
    return this._viewModel;
  }

  async load(): Promise<void> {
    this.unloaded = false;
    this.layoutReady = !this.options.onLayoutReady;
    const rawSettings = await this.options.loadSettings();
    if (this.unloaded) {
      return;
    }
    this._settings = sanitizeObsidianSettings(rawSettings);
    await this.initializeWorkspace();
    if (this.unloaded) {
      return;
    }
    this.scheduleNextTick();

    if (this.options.onLayoutReady) {
      this.options.onLayoutReady(() => {
        if (this.unloaded) {
          return;
        }
        this.layoutReady = true;
        this._syncController?.start();
        if (this._viewModel) {
          const vm = this._viewModel;
          void vm
            .reloadFromVault({ silentIfUnchanged: true, silentStatusOnSuccess: true })
            .catch(() => {
              // Silent background startup catch-up.
            });
        }
      });
    }
  }

  private initializeWorkspace(): Promise<void> {
    const seq = ++this.workspaceInitSeq;
    const runInit = async (): Promise<void> => {
      if (this.unloaded || seq !== this.workspaceInitSeq) {
        return;
      }
      if (this._syncController) {
        this._syncController.dispose();
        this._syncController = null;
      }
      if (this._engine) {
        await this._engine.flush().catch(() => {});
      }
      if (this.unloaded || seq !== this.workspaceInitSeq) {
        return;
      }

      const repo = new ObsidianVaultRepository(this.options.vault, this._settings.tasksFolder);
      const { engine, warnings } = await PersistentEngine.open(repo, {
        idGenerator: this.options.idGenerator,
        defaultDurationMinutes: this._settings.defaultDurationMinutes,
        timeZone: this._settings.timeZone,
        locale: this._settings.locale,
        recordAgendaHistory: this._settings.recordAgendaHistory,
        nowFn: this.options.nowFn,
        metaDebounceMs: 350,
        metaMaxWaitMs: 1_000,
      });
      if (this.unloaded || seq !== this.workspaceInitSeq) {
        return;
      }
      const vm = new ObsidianViewModel(engine, {
        nowFn: this.options.nowFn,
        initialWarnings: warnings,
      });
      const sync = new VaultSyncController(this.options.vault, repo, vm, {
        debounceMs: this.options.syncDebounceMs,
      });
      if (this.layoutReady) {
        sync.start();
      }

      this._repository = repo;
      this._engine = engine;
      this._viewModel = vm;
      this._syncController = sync;

      for (const view of this.mountedViews) {
        view.rebindViewModel(vm);
      }
    };

    const next = this.workspaceInitQueue.then(runInit, runInit);
    this.workspaceInitQueue = next.catch(() => {});
    return next;
  }

  private isCurrentlyVisible(): boolean {
    if (!this.visible) {
      return false;
    }
    return this.options.isVisible ? this.options.isVisible() : true;
  }

  private stopTickTimer(): void {
    if (this.tickTimer !== null) {
      clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private scheduleNextTick(): void {
    this.stopTickTimer();
    if (this.unloaded || this.mountedViews.size === 0 || !this.isCurrentlyVisible()) {
      return;
    }
    const now = (this.options.nowFn ?? (() => new Date()))();
    const delayMs = computeNextTickDelayMs(
      now,
      this._settings.tickIntervalMs,
      this.alignTicksToMinute,
    );
    this.tickTimer = setTimeout(() => {
      this.tickTimer = null;
      if (this.unloaded || this.mountedViews.size === 0 || !this.isCurrentlyVisible()) {
        return;
      }
      this._viewModel?.tick();
      this.scheduleNextTick();
    }, delayMs);
  }

  /**
   * Updates foreground visibility state: pauses background tick timers while hidden
   * and immediately checks present-time primacy + resumes ticks when visible again.
   */
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (this.unloaded) {
      return;
    }
    if (visible) {
      this.tickNow();
      this.scheduleNextTick();
    } else {
      this.stopTickTimer();
    }
  }

  /**
   * Flushes all queued persistence operations and debounced workspace state writes.
   */
  async flush(): Promise<void> {
    if (this._engine) {
      await this._engine.flush();
    }
  }

  /**
   * Immediately checks present-time primacy when the app/tab returns to the foreground.
   */
  tickNow(): void {
    if (!this.unloaded && this._viewModel && this.mountedViews.size > 0) {
      this._viewModel.tick();
    }
  }

  async updateSettings(patch: Partial<ObsidianPluginSettings>): Promise<ObsidianPluginSettings> {
    if (this.unloaded) {
      return this._settings;
    }
    const prev = this._settings;
    const mergedMobile = {
      ...prev.mobile,
      ...(patch.mobile ?? {}),
      ...(patch.swipeThresholdPx !== undefined &&
      (patch.mobile?.swipeThresholdPx === undefined ||
        patch.mobile.swipeThresholdPx === prev.mobile.swipeThresholdPx)
        ? { swipeThresholdPx: patch.swipeThresholdPx }
        : {}),
    };
    const mergedMouse = {
      ...prev.mouse,
      ...(patch.mouse ?? {}),
    };
    const mergedKeybindings =
      patch.keybindings !== undefined
        ? mergeKeybindings({ ...prev.keybindings, ...patch.keybindings })
        : prev.keybindings;

    const next = sanitizeObsidianSettings({
      ...prev,
      ...patch,
      keybindings: mergedKeybindings,
      mouse: mergedMouse,
      mobile: mergedMobile,
      swipeThresholdPx: mergedMobile.swipeThresholdPx,
    });
    this._settings = next;
    const queuedSave = this.settingsSaveQueue.then(
      () => this.options.saveSettings(this._settings),
      () => this.options.saveSettings(this._settings),
    );
    this.settingsSaveQueue = queuedSave.catch(() => {});
    await queuedSave;
    if (this.unloaded) {
      return this._settings;
    }

    const active = this._settings;
    if (this._repository !== null && active.tasksFolder !== this._repository.tasksFolder) {
      await this.initializeWorkspace();
      if (this.unloaded) {
        return this._settings;
      }
    } else if (this._engine !== null) {
      if (active.defaultDurationMinutes !== prev.defaultDurationMinutes) {
        this._engine.setDefaultDurationMinutes(active.defaultDurationMinutes);
      }
      if (active.timeZone !== this._engine.timeZone) {
        this._engine.setTimeZone(active.timeZone);
        this._viewModel?.refresh();
      }
      if (active.locale !== this._engine.locale) {
        this._engine.setLocale(active.locale);
        this._viewModel?.refresh();
      }
      if (active.recordAgendaHistory !== prev.recordAgendaHistory) {
        this._engine.setRecordAgendaHistory(active.recordAgendaHistory);
      }
    }
    const latest = this._settings;
    if (latest.tickIntervalMs !== prev.tickIntervalMs) {
      this.scheduleNextTick();
    }
    for (const view of this.mountedViews) {
      view.updateOptions({
        swipeThresholdPx: latest.swipeThresholdPx,
        keybindings: latest.keybindings,
        mouse: latest.mouse,
        mobile: latest.mobile,
      });
    }

    return this._settings;
  }

  mountView(container: DomElement, doc: DomDocument): StreamAndStonesViewRenderer {
    const renderer = new StreamAndStonesViewRenderer(container, doc, this.viewModel, {
      swipeThresholdPx: this._settings.swipeThresholdPx,
      keybindings: this._settings.keybindings,
      mouse: this._settings.mouse,
      mobile: this._settings.mobile,
      onOpenTask: (taskId) => this.openTask(taskId),
      onOpenFile: this.options.openTaskFile
        ? (vaultPath) => this.openVaultFile(vaultPath)
        : undefined,
      onExportAgenda: () => this.exportAgendaToFile(),
      onShowTaskMenu: this.options.onShowTaskMenu,
      onLoadFile: this.options.onLoadFile,
      getExternalVaultIndex: this.options.getExternalVaultIndex,
    });
    this.mountedViews.add(renderer);
    if (this.mountedViews.size === 1) {
      this.scheduleNextTick();
    }
    return renderer;
  }

  unmountView(renderer: StreamAndStonesViewRenderer): void {
    this.mountedViews.delete(renderer);
    renderer.dispose();
    if (this.mountedViews.size === 0) {
      this.stopTickTimer();
    }
  }

  getSelectedTaskId(): string | null {
    for (const view of this.mountedViews) {
      const id = view.getSelectedTaskId();
      if (id) {
        return id;
      }
    }
    return null;
  }

  getSelectedLaterTaskId(): string | null {
    for (const view of this.mountedViews) {
      const id = view.getSelectedLaterTaskId();
      if (id) {
        return id;
      }
    }
    return null;
  }

  openGroupEditorForSelection(): boolean {
    for (const view of this.mountedViews) {
      if (view.openGroupEditorForSelection()) {
        return true;
      }
    }
    return false;
  }

  toggleInspector(): 'opened' | 'closed' | 'unavailable' {
    for (const view of this.mountedViews) {
      const result = view.toggleInspectorFromCommand();
      if (result !== 'unavailable') {
        return result;
      }
    }
    return 'unavailable';
  }

  /**
   * Steps the duration of the currently focused task (Later drawer selection if open,
   * active Triage card in Phase 2, or selected Agenda slot in Phase 3) up or down.
   */
  async stepSelectedTaskDuration(direction: 'up' | 'down'): Promise<TaskNode | null> {
    const vm = this.viewModel;
    const snap = vm.getSnapshot();
    let targetId = this.getSelectedLaterTaskId();
    if (!targetId && snap.phase === 'triage' && snap.triageCard) {
      targetId = snap.triageCard.id;
    }
    if (!targetId && snap.phase === 'agenda') {
      targetId =
        this.getSelectedTaskId() ??
        (snap.timeline.find((s) => s.kind === 'task') as { task: TaskNode } | undefined)?.task.id ??
        null;
    }
    if (!targetId) {
      return null;
    }
    await vm.stepDuration(targetId, direction);
    const tasks = vm.engine.state.tasks;
    return Object.prototype.hasOwnProperty.call(tasks, targetId) ? tasks[targetId]! : null;
  }

  getTaskFilePath(taskId: string): string {
    const tasks = this._engine?.state.tasks;
    const extPath =
      tasks && Object.prototype.hasOwnProperty.call(tasks, taskId)
        ? tasks[taskId]?.externalPath
        : undefined;
    if (extPath) {
      return extPath;
    }
    return this.repository.getTaskPath(taskId);
  }

  resolveVaultFilePath(vaultPath: string): string {
    const clean = vaultPath.trim().replace(/^\/+/, '');
    if (
      clean.length > 0 &&
      !clean.includes('/') &&
      this._repository !== null &&
      this._repository.tasksFolder.length > 0 &&
      !this.options.vault.getAbstractFileByPath(clean)
    ) {
      const inTasksFolder = joinVaultPath(this._repository.tasksFolder, clean);
      if (this.options.vault.getAbstractFileByPath(inTasksFolder)) {
        return inTasksFolder;
      }
    }
    return vaultPath;
  }

  async openVaultFile(vaultPath: string): Promise<void> {
    if (!this.options.openTaskFile) {
      return;
    }
    await this.options.openTaskFile(this.resolveVaultFilePath(vaultPath));
  }

  async openTask(taskId: string): Promise<void> {
    if (!this.options.openTaskFile) {
      return;
    }
    await this.options.openTaskFile(this.getTaskFilePath(taskId));
  }

  async quickCapture(rawTitle: string): Promise<TaskNode | null> {
    return this.viewModel.submitDumpLine(rawTitle);
  }

  async openPhase(phase: WorkflowPhase): Promise<void> {
    for (const view of this.mountedViews) {
      view.dismissOverlaysForNavigation();
    }
    await this.viewModel.setPhase(phase);
  }

  async reloadFromVault(): Promise<void> {
    await this.viewModel.reloadFromVault();
  }

  private assertNotReservedExportPath(targetPath: string): void {
    const cleanTarget = targetPath.replace(/^\/+/, '').replace(/^(?:\.\/)+/, '');
    const normalizedTarget = cleanTarget.toLowerCase().endsWith('.md')
      ? cleanTarget
      : `${cleanTarget}.md`;
    const resolvedTarget =
      normalizedTarget.includes('/') || this.repository.tasksFolder.length === 0
        ? normalizedTarget
        : joinVaultPath(this.repository.tasksFolder, normalizedTarget);
    const resolvedLower = resolvedTarget.toLowerCase();
    const basenameLower = resolvedLower.split('/').pop() ?? '';
    if (
      resolvedLower === this.repository.getMetaPath().toLowerCase() ||
      resolvedLower === this.repository.getHistoryPath().toLowerCase() ||
      basenameLower === WORKSPACE_META_FILENAME ||
      basenameLower === AGENDA_HISTORY_FILENAME ||
      isReservedWorkspaceFilename(targetPath) ||
      isReservedWorkspaceFilename(resolvedTarget)
    ) {
      throw new Error(
        `Refusing to overwrite reserved workspace file "${resolvedTarget}" with an export.`,
      );
    }
  }

  /**
   * Exports the current Agenda timeline into a standalone Markdown file in the Vault
   * so the user can return to it later and load it into Triage or Agenda.
   */
  async exportAgendaToFile(
    vaultPath?: string,
    title?: string,
  ): Promise<{ readonly path: string; readonly count: number }> {
    const now = this.viewModel.getNow();
    const snapshot = this.viewModel.getSnapshot();
    const subTitle =
      snapshot.subAgendaTrail.length > 0
        ? snapshot.subAgendaTrail[snapshot.subAgendaTrail.length - 1]!.title
        : null;
    const defaultFilename = buildAgendaExportFilename(now, subTitle, this._engine?.timeOptions);
    const defaultPath =
      this._settings.exportFolder.length > 0
        ? joinVaultPath(this._settings.exportFolder, defaultFilename)
        : defaultFilename;
    const targetPath = vaultPath?.trim() || defaultPath;
    this.assertNotReservedExportPath(targetPath);
    const count =
      snapshot.timeline.filter((s) => s.kind === 'task').length + snapshot.hiddenDoneCount;
    const markdown = this.viewModel.exportAgendaMarkdown(title);
    const writtenPath = await this.repository.writeMarkdownFile(targetPath, markdown);
    const translate = createTranslator(undefined, this._engine?.timeOptions.locale);
    this.viewModel.setTransientStatus(
      translate('status.exportedAgenda', { count, path: writtenPath }),
    );
    return { path: writtenPath, count };
  }

  /**
   * Loads single-layer wikilinks from a single Vault Markdown file into Triage or Agenda
   * with zero file movement.
   */
  async loadInputFile(
    vaultPath: string,
    targetPhase: 'triage' | 'agenda',
  ): Promise<SingleLayerLinkResult> {
    const { vaultPath: resolvedPath, content } = await this.repository.readMarkdownFile(vaultPath);
    const result = await this.viewModel.loadFromLinkFile(content, targetPhase, resolvedPath);
    if (result.applied !== false) {
      for (const view of this.mountedViews) {
        view.dismissOverlaysForNavigation(true);
      }
    }
    return result;
  }

  /**
   * Runs the self-cleaning mobile UI & performance benchmark in an isolated temporary Vault folder
   * and writes a standalone Markdown report (`StreamAndStones-Mobile-Report.md`) into the Vault.
   */
  async runMobileBenchmarkAndExport(
    vaultPath?: string,
    doc?: DomDocument,
  ): Promise<{
    readonly path: string;
    readonly report: MobileBenchmarkReport;
    readonly markdown: string;
  }> {
    const activeDoc =
      doc ??
      (typeof document !== 'undefined' ? (document as unknown as DomDocument) : undefined);
    const report = await runMobileBenchmark({
      vault: this.options.vault,
      app: this.options.app,
      doc: activeDoc,
      nowFn: this.options.nowFn,
    });
    const markdown = formatMobileBenchmarkMarkdown(report);
    const defaultFilename = 'StreamAndStones-Mobile-Report.md';
    const defaultPath =
      this._settings.exportFolder.length > 0
        ? joinVaultPath(this._settings.exportFolder, defaultFilename)
        : defaultFilename;
    const targetPath = vaultPath?.trim() || defaultPath;
    this.assertNotReservedExportPath(targetPath);
    const writtenPath = await this.repository.writeMarkdownFile(targetPath, markdown);
    this.viewModel.setTransientStatus(
      `Mobile benchmark (${report.passed ? 'PASS' : 'WARN'}) exported → ${writtenPath}`,
      report.passed ? 'info' : 'error',
    );
    return { path: writtenPath, report, markdown };
  }

  unload(): void {
    if (this.unloaded) {
      return;
    }
    this.unloaded = true;
    this.stopTickTimer();
    if (this._syncController) {
      this._syncController.dispose();
      this._syncController = null;
    }
    if (this._engine) {
      void this._engine.flush().catch(() => {});
    }
    for (const view of [...this.mountedViews]) {
      view.dispose();
    }
    this.mountedViews.clear();
  }
}
