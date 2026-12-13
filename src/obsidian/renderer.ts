import {
  buildTaskLinkIndex,
  createTranslator,
  cycleWorkflowPhase,
  DEFAULT_KEYBINDINGS,
  DEFAULT_MOBILE_GESTURES,
  DEFAULT_MOUSE_CONTROLS,
  findLaterSearchMatches,
  findTimelineSearchMatches,
  formatDuration,
  getDirectLinkedTaskIds,
  isExternalTask,
  mergeKeybindings,
  resolveContextualQuickAdd,
  resolveNextSearchMatchIndex,
  sanitizeMobileGestures,
  sanitizeMouseControls,
  toTaskMap,
  type EngineState,
  type KeybindingMap,
  type KeybindingOverrides,
  type MobileGestureSettings,
  type MouseControlSettings,
  type QuickAddPlacement,
  type TaskLinkIndex,
  type TaskNode,
  type VaultPathIndexEntry,
  type WorkflowPhase,
} from '../core/index.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  type DomDocument,
  type DomElement,
  type DomKeyboardEvent,
} from './types.js';
import type {
  ObsidianGhostSlotView,
  ObsidianTaskSlotView,
  ObsidianViewModel,
  ObsidianViewSnapshot,
} from './view-model.js';
import {
  arePendingTriagePromptsEqual,
  clearElement,
  createDomButton,
  createDomElement,
  createDomKeyedAction,
  createEmptyDomRefs,
  ghostKey,
  isEditableTarget,
  scrollElementIntoContainer,
  slotKey,
  type PendingFocusTarget,
  type RendererDomRefs,
  type RendererHost,
} from './views/dom-utils.js';
import { handleRendererKeyDown } from './views/keyboard.js';
import {
  refreshKeyhintsInPlace,
  renderFooter,
  renderGroupTasksBar,
  renderHeader,
  renderHelpOverlay,
  renderLaterDrawer,
  renderQuickAppendBar,
  renderSearchBar,
  renderTaskInspectorPanel,
  updateFooterStatusInPlace,
  updateHeaderChromeInPlace,
  updateTaskInspectorInPlace,
} from './views/overlays.js';
import { renderAgendaPhase, updateAgendaClockInPlace } from './views/phase-agenda.js';
import { renderDumpPhase, updateDumpPhaseInPlace } from './views/phase-dump.js';
import { renderTriagePhase } from './views/phase-triage.js';

export interface TaskMenuAction {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly action: () => void;
}

export interface StreamAndStonesRendererOptions {
  readonly swipeThresholdPx?: number;
  readonly keybindings?: KeybindingMap | KeybindingOverrides;
  readonly mouse?: Partial<MouseControlSettings>;
  readonly mobile?: Partial<MobileGestureSettings>;
  readonly onOpenTask?: (taskId: string) => void | Promise<void>;
  readonly onOpenFile?: (vaultPath: string) => void | Promise<void>;
  readonly onExportAgenda?: () => void | Promise<unknown>;
  readonly onLoadFile?: (targetPhase: 'triage' | 'agenda') => void | Promise<unknown>;
  readonly getExternalVaultIndex?: () => readonly VaultPathIndexEntry[];
  readonly onShowTaskMenu?: (
    task: TaskNode,
    pos?: { x: number; y: number },
    actions?: readonly TaskMenuAction[],
  ) => void;
}

/**
 * Minimalist, keyboard-first, framework-free Obsidian DOM renderer for the 3-phase flow:
 * - Phase 1: Zen Brain Dump (1 line = 1 thought, Enter to capture, Esc/Tab to Triage)
 * - Phase 2: Single-focus Triage (h/← Later, l/→ Now, A Accept All, a Append, + touch swipe)
 * - Phase 3: Calm Stream & Stones Agenda (j/k navigate, J/K reorder, +/- duration, s stone,
 *   r rename, x done, d later, Enter open/materialize, L later drawer, ? shortcuts; hover-revealed actions)
 *
 * Delegates DOM rendering to phase-scoped view modules under `src/obsidian/views/`.
 */
export class StreamAndStonesViewRenderer {
  private unsubscribe: (() => void) | null = null;
  private swipeThresholdPx: number;
  private keybindings: KeybindingMap;
  private mouse: MouseControlSettings;
  private mobile: MobileGestureSettings;
  private onOpenTask?: (taskId: string) => void | Promise<void>;
  private onOpenFile?: (vaultPath: string) => void | Promise<void>;
  private onExportAgenda?: () => void | Promise<unknown>;
  private onLoadFile?: StreamAndStonesRendererOptions['onLoadFile'];
  private getExternalVaultIndex?: StreamAndStonesRendererOptions['getExternalVaultIndex'];
  private onShowTaskMenu?: StreamAndStonesRendererOptions['onShowTaskMenu'];
  private disposed = false;
  private hasRenderedOnce = false;

  // Local transient UI state preserved across ViewModel ticks/updates
  private selectedIndex = 0;
  private selectedSlotKey: string | null = null;
  private laterDrawerOpen = false;
  private laterSelectedIndex = 0;
  private inspectorOpen = false;
  private helpOpen = false;
  private appendOpen = false;
  private groupOpen = false;
  private searchOpen = false;
  private dumpDraft = '';
  private dumpNormalMode = false;
  private appendDraft = '';
  private appendPlacement: QuickAddPlacement = { target: 'triage-next' };
  private appendPlaceholder = 'Add next in Triage…';
  private groupDraft = '';
  private groupChildTaskIds: readonly string[] = [];
  private searchDraft = '';
  private searchQuery = '';
  private anchoringTaskId: string | null = null;
  private anchorDraft = '';
  private anchoringReferenceDate: Date | null = null;
  private renamingTaskId: string | null = null;
  private renameDraft = '';
  private materializingGhostKey: string | null = null;
  private ghostDraft = '';
  private pendingFocusTarget: PendingFocusTarget = null;

  // Live DOM references for zero-rebuild in-place updates & drag-safe rendering
  private dom: RendererDomRefs = createEmptyDomRefs();
  private isDraggingCard = false;
  private swipeRafId: number | null = null;
  private deferredSnapshot: ObsidianViewSnapshot | null = null;
  private stateLookupCache: {
    readonly state: EngineState;
    readonly taskMap: ReadonlyMap<string, TaskNode>;
    readonly linkIndex: TaskLinkIndex;
  } | null = null;

  private readonly host: RendererHost;

  private readonly boundKeyDown = (ev: DomKeyboardEvent): void => {
    handleRendererKeyDown(this.host, ev);
  };

  constructor(
    private readonly container: DomElement,
    private readonly doc: DomDocument,
    private viewModel: ObsidianViewModel,
    options: StreamAndStonesRendererOptions = {},
  ) {
    this.mobile = sanitizeMobileGestures(
      options.mobile,
      DEFAULT_MOBILE_GESTURES,
      options.swipeThresholdPx ?? DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx,
    );
    this.swipeThresholdPx = this.mobile.swipeThresholdPx;
    this.keybindings = options.keybindings
      ? mergeKeybindings(options.keybindings)
      : DEFAULT_KEYBINDINGS;
    this.mouse = sanitizeMouseControls(options.mouse, DEFAULT_MOUSE_CONTROLS);
    this.onOpenTask = options.onOpenTask;
    this.onOpenFile = options.onOpenFile;
    this.onExportAgenda = options.onExportAgenda;
    this.onLoadFile = options.onLoadFile;
    this.getExternalVaultIndex = options.getExternalVaultIndex;
    this.onShowTaskMenu = options.onShowTaskMenu;
    this.host = this.createHostBridge();
    this.container.addEventListener('keydown', this.boundKeyDown);
    this.unsubscribe = this.viewModel.subscribe((snapshot) => {
      this.render(snapshot);
    });
  }

  private createHostBridge(): RendererHost {
    const self = this;
    return {
      get doc() {
        return self.doc;
      },
      get viewModel() {
        return self.viewModel;
      },
      get disposed() {
        return self.disposed;
      },
      get swipeThresholdPx() {
        return self.swipeThresholdPx;
      },
      get keybindings() {
        return self.keybindings;
      },
      get mouse() {
        return self.mouse;
      },
      get mobile() {
        return self.mobile;
      },
      get onOpenTask() {
        return self.onOpenTask;
      },
      get onOpenFile() {
        return self.onOpenFile;
      },
      get onExportAgenda() {
        return self.onExportAgenda;
      },
      get onLoadFile() {
        return self.onLoadFile;
      },
      get getExternalVaultIndex() {
        return self.getExternalVaultIndex;
      },
      get dom() {
        return self.dom;
      },
      get selectedIndex() {
        return self.selectedIndex;
      },
      set selectedIndex(v) {
        self.selectedIndex = v;
      },
      get selectedSlotKey() {
        return self.selectedSlotKey;
      },
      set selectedSlotKey(v) {
        self.selectedSlotKey = v;
      },
      get laterDrawerOpen() {
        return self.laterDrawerOpen;
      },
      set laterDrawerOpen(v) {
        self.laterDrawerOpen = v;
      },
      get laterSelectedIndex() {
        return self.laterSelectedIndex;
      },
      set laterSelectedIndex(v) {
        self.laterSelectedIndex = v;
      },
      get inspectorOpen() {
        return self.inspectorOpen;
      },
      set inspectorOpen(v) {
        self.inspectorOpen = v;
      },
      get helpOpen() {
        return self.helpOpen;
      },
      set helpOpen(v) {
        self.helpOpen = v;
      },
      get appendOpen() {
        return self.appendOpen;
      },
      set appendOpen(v) {
        self.appendOpen = v;
      },
      get groupOpen() {
        return self.groupOpen;
      },
      set groupOpen(v) {
        self.groupOpen = v;
      },
      get searchOpen() {
        return self.searchOpen;
      },
      set searchOpen(v) {
        self.searchOpen = v;
      },
      get dumpDraft() {
        return self.dumpDraft;
      },
      set dumpDraft(v) {
        self.dumpDraft = v;
      },
      get dumpNormalMode() {
        return self.dumpNormalMode;
      },
      set dumpNormalMode(v) {
        self.dumpNormalMode = v;
      },
      get appendDraft() {
        return self.appendDraft;
      },
      set appendDraft(v) {
        self.appendDraft = v;
      },
      get appendPlacement() {
        return self.appendPlacement;
      },
      set appendPlacement(v) {
        self.appendPlacement = v;
      },
      get appendPlaceholder() {
        return self.appendPlaceholder;
      },
      set appendPlaceholder(v) {
        self.appendPlaceholder = v;
      },
      get groupDraft() {
        return self.groupDraft;
      },
      set groupDraft(v) {
        self.groupDraft = v;
      },
      get groupChildTaskIds() {
        return self.groupChildTaskIds;
      },
      set groupChildTaskIds(v) {
        self.groupChildTaskIds = v;
      },
      get searchDraft() {
        return self.searchDraft;
      },
      set searchDraft(v) {
        self.searchDraft = v;
      },
      get searchQuery() {
        return self.searchQuery;
      },
      set searchQuery(v) {
        self.searchQuery = v;
      },
      get anchoringTaskId() {
        return self.anchoringTaskId;
      },
      set anchoringTaskId(v) {
        self.anchoringTaskId = v;
      },
      get anchorDraft() {
        return self.anchorDraft;
      },
      set anchorDraft(v) {
        self.anchorDraft = v;
      },
      get anchoringReferenceDate() {
        return self.anchoringReferenceDate;
      },
      set anchoringReferenceDate(v) {
        self.anchoringReferenceDate = v;
      },
      get renamingTaskId() {
        return self.renamingTaskId;
      },
      set renamingTaskId(v) {
        self.renamingTaskId = v;
      },
      get renameDraft() {
        return self.renameDraft;
      },
      set renameDraft(v) {
        self.renameDraft = v;
      },
      get materializingGhostKey() {
        return self.materializingGhostKey;
      },
      set materializingGhostKey(v) {
        self.materializingGhostKey = v;
      },
      get ghostDraft() {
        return self.ghostDraft;
      },
      set ghostDraft(v) {
        self.ghostDraft = v;
      },
      get pendingFocusTarget() {
        return self.pendingFocusTarget;
      },
      set pendingFocusTarget(v) {
        self.pendingFocusTarget = v;
      },
      get isDraggingCard() {
        return self.isDraggingCard;
      },
      set isDraggingCard(v) {
        self.isDraggingCard = v;
      },
      get swipeRafId() {
        return self.swipeRafId;
      },
      set swipeRafId(v) {
        self.swipeRafId = v;
      },
      get deferredSnapshot() {
        return self.deferredSnapshot;
      },
      set deferredSnapshot(v) {
        self.deferredSnapshot = v;
      },

      el: (tag, className, text, attrs) => createDomElement(self.doc, tag, className, text, attrs),
      button: (label, className, action, onClick, options) =>
        createDomButton(self.doc, () => self.disposed, label, className, action, onClick, options),
      renderKeyedAction: (shortcut, label, className, action, onClick) =>
        createDomKeyedAction(self.doc, () => self.disposed, shortcut, label, className, action, onClick),
      runAsync: (op) => self.runAsync(op),
      renderSnapshot: (snap) => self.render(snap),
      switchToPhase: (phase) => self.switchToPhase(phase),
      cyclePhase: (phase, dir) => self.cyclePhase(phase, dir),
      setDumpNormalMode: (normal, snap) => self.setDumpNormalMode(normal, snap),
      selectSlotAt: (idx, snap) => self.selectSlotAt(idx, snap),
      selectLaterAt: (idx, snap) => self.selectLaterAt(idx, snap),
      jumpToSearchMatch: (snap, dir, inc) => self.jumpToSearchMatch(snap, dir, inc),
      openAnchorEditor: (slot) => self.openAnchorEditor(slot),
      openRenameEditor: (slot) => self.openRenameEditor(slot),
      openRenameEditorForTask: (task, selectAgendaSlot) =>
        self.openRenameEditorForTask(task, selectAgendaSlot),
      openTaskMenu: (slot, pos) => self.openTaskMenu(slot, pos),
      openLaterTaskMenu: (task, pos) => self.openLaterTaskMenu(task, pos),
      openGhostEditor: (slot) => self.openGhostEditor(slot),
      openSearchEditor: () => self.openSearchEditor(),
      openAppendEditor: (snap) => self.openAppendEditor(snap),
      openGroupEditor: (childIds, snap) => self.openGroupEditor(childIds, snap),
      openSubAgenda: (taskId) => self.openSubAgenda(taskId),
      closeSubAgenda: () => self.closeSubAgenda(),
      jumpToSubAgendaDepth: (depth) => self.jumpToSubAgendaDepth(depth),
      toggleLaterDrawer: (snap) => self.toggleLaterDrawer(snap),
      toggleInspector: (snap) => self.toggleInspector(snap),
      toggleHelpOverlay: (snap) => self.toggleHelpOverlay(snap),
      getStateLookup: () => self.getStateLookup(),
      clearInlineEditors: () => self.clearInlineEditors(),
      hasOpenInlineEditor: () => self.hasOpenInlineEditor(),
    };
  }

  updateOptions(options: Partial<StreamAndStonesRendererOptions>): void {
    let keybindingsChanged = false;
    const prevHasLoadFile = Boolean(this.onLoadFile);
    const prevHasExportAgenda = Boolean(this.onExportAgenda);
    const prevHasOpenFile = Boolean(this.onOpenFile);
    if (options.mobile !== undefined || options.swipeThresholdPx !== undefined) {
      this.mobile = sanitizeMobileGestures(
        { ...this.mobile, ...(options.mobile ?? {}) },
        this.mobile,
        options.swipeThresholdPx,
      );
      if (options.swipeThresholdPx !== undefined && options.mobile?.swipeThresholdPx === undefined) {
        this.mobile = sanitizeMobileGestures(
          { ...this.mobile, swipeThresholdPx: options.swipeThresholdPx },
          this.mobile,
        );
      }
      this.swipeThresholdPx = this.mobile.swipeThresholdPx;
    }
    if (options.keybindings !== undefined) {
      const nextKeybindings = mergeKeybindings(options.keybindings);
      const prevKeybindings = this.keybindings;
      for (const action of Object.keys(nextKeybindings) as Array<keyof KeybindingMap>) {
        const prevList = prevKeybindings[action];
        const nextList = nextKeybindings[action];
        if (
          prevList.length !== nextList.length ||
          prevList.some((spec, idx) => spec !== nextList[idx])
        ) {
          keybindingsChanged = true;
          break;
        }
      }
      this.keybindings = nextKeybindings;
    }
    if (options.mouse !== undefined) {
      this.mouse = sanitizeMouseControls({ ...this.mouse, ...options.mouse }, this.mouse);
    }
    if ('onOpenTask' in options) {
      this.onOpenTask = options.onOpenTask;
    }
    if ('onOpenFile' in options) {
      this.onOpenFile = options.onOpenFile;
    }
    if ('onExportAgenda' in options) {
      this.onExportAgenda = options.onExportAgenda;
    }
    if ('onLoadFile' in options) {
      this.onLoadFile = options.onLoadFile;
    }
    if ('getExternalVaultIndex' in options) {
      this.getExternalVaultIndex = options.getExternalVaultIndex;
    }
    if ('onShowTaskMenu' in options) {
      this.onShowTaskMenu = options.onShowTaskMenu;
    }
    const loadFileChanged = prevHasLoadFile !== Boolean(this.onLoadFile);
    const exportAgendaChanged = prevHasExportAgenda !== Boolean(this.onExportAgenda);
    const openFileChanged = prevHasOpenFile !== Boolean(this.onOpenFile);
    if (!this.disposed && this.dom.rootEl) {
      this.dom.rootEl.classList.toggle('sns-no-hover-actions', !this.mouse.enableHoverActions);
      const snapshot = this.viewModel.getSnapshot();
      refreshKeyhintsInPlace(this.host, snapshot);
      if (openFileChanged) {
        this.dom.lastRenderedStatusMessage = null;
        updateFooterStatusInPlace(this.host, snapshot);
      }
      const shouldRebuild = keybindingsChanged || loadFileChanged || exportAgendaChanged;
      if (
        this.helpOpen ||
        (shouldRebuild && !this.hasOpenInlineEditor() && !this.isDraggingCard)
      ) {
        this.render(snapshot, shouldRebuild);
      }
    }
  }

  private runDomCleanups(): void {
    const callbacks = this.dom.cleanupCallbacks;
    if (callbacks.length > 0) {
      this.dom.cleanupCallbacks = [];
      for (const cb of callbacks) {
        try {
          cb();
        } catch {
          // Ignore individual teardown errors
        }
      }
    }
    if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this.swipeRafId);
      this.swipeRafId = null;
    }
    this.isDraggingCard = false;
  }

  private resetDomRefs(): void {
    this.runDomCleanups();
    this.dom = createEmptyDomRefs();
  }

  /**
   * Focuses the primary interactive element for the current phase (the Brain Dump input,
   * an open inline editor, or the keyboard-navigable root container).
   */
  focusPrimary(): void {
    if (this.disposed) {
      return;
    }
    if (this.dom.activeInlineInputEl && this.dom.activeInlineInputEl.isConnected !== false) {
      this.dom.activeInlineInputEl.focus?.({ preventScroll: true });
      return;
    }
    if (
      this.dom.lastRenderedPhase === 'dump' &&
      !this.dumpNormalMode &&
      !this.helpOpen &&
      !this.laterDrawerOpen &&
      this.dom.dumpInputEl &&
      this.dom.dumpInputEl.isConnected !== false
    ) {
      this.dom.dumpInputEl.focus?.({ preventScroll: true });
      return;
    }
    this.dom.rootEl?.focus?.({ preventScroll: true });
  }

  getSelectedTaskId(): string | null {
    const snapshot = this.viewModel.getSnapshot();
    if (snapshot.phase !== 'agenda' || snapshot.timeline.length === 0) {
      return null;
    }
    const safeIdx = this.clampIndex(this.selectedIndex, snapshot.timeline.length);
    const slot = snapshot.timeline[safeIdx];
    return slot && slot.kind === 'task' ? slot.task.id : null;
  }

  getSelectedLaterTaskId(): string | null {
    if (!this.laterDrawerOpen) {
      return null;
    }
    const tasks = this.viewModel.getSnapshot().laterTasks;
    if (tasks.length === 0) {
      return null;
    }
    return tasks[this.clampIndex(this.laterSelectedIndex, tasks.length)]?.id ?? null;
  }

  openGroupEditorForSelection(): boolean {
    const snapshot = this.viewModel.getSnapshot();
    if (snapshot.phase !== 'agenda') {
      return false;
    }
    const selectedId = this.getSelectedTaskId();
    const batch =
      snapshot.selectedTaskIds.length > 0
        ? snapshot.selectedTaskIds
        : selectedId
          ? [selectedId]
          : [];
    if (batch.length === 0) {
      return false;
    }
    this.openGroupEditor(batch, snapshot);
    return true;
  }

  toggleInspectorFromCommand(): 'opened' | 'closed' | 'unavailable' {
    if (this.disposed) {
      return 'unavailable';
    }
    const snapshot = this.viewModel.getSnapshot();
    if (!this.laterDrawerOpen && snapshot.phase === 'dump') {
      return 'unavailable';
    }
    if (!this.inspectorOpen && this.helpOpen) {
      this.helpOpen = false;
    }
    this.toggleInspector(snapshot);
    return this.inspectorOpen ? 'opened' : 'closed';
  }

  private switchToPhase(phase: WorkflowPhase): void {
    this.runDomCleanups();
    this.laterDrawerOpen = false;
    this.searchQuery = '';
    this.clearInlineEditors();
    this.dumpNormalMode = false;
    this.pendingFocusTarget = phase === 'dump' ? 'dump' : 'root';
    this.runAsync(() => this.viewModel.setPhase(phase));
  }

  private toggleLaterDrawer(snapshot: ObsidianViewSnapshot = this.viewModel.getSnapshot()): void {
    this.runDomCleanups();
    this.clearInlineEditors();
    this.searchQuery = '';
    this.laterDrawerOpen = !this.laterDrawerOpen;
    this.pendingFocusTarget =
      !this.laterDrawerOpen && !this.helpOpen && snapshot.phase === 'dump' && !this.dumpNormalMode
        ? 'dump'
        : 'root';
    this.render(snapshot);
  }

  private isInspectorVisible(snapshot: ObsidianViewSnapshot): boolean {
    return this.inspectorOpen && (this.laterDrawerOpen || snapshot.phase !== 'dump');
  }

  private getStateLookup(): {
    readonly taskMap: ReadonlyMap<string, TaskNode>;
    readonly linkIndex: TaskLinkIndex;
  } {
    const state = this.viewModel.engine.state;
    if (this.stateLookupCache && this.stateLookupCache.state === state) {
      return this.stateLookupCache;
    }
    const taskMap = toTaskMap(Object.values(state.tasks));
    const linkIndex = buildTaskLinkIndex(taskMap);
    this.stateLookupCache = { state, taskMap, linkIndex };
    return this.stateLookupCache;
  }

  private toggleInspector(snapshot: ObsidianViewSnapshot = this.viewModel.getSnapshot()): void {
    this.runDomCleanups();
    this.clearInlineEditors();
    this.inspectorOpen = !this.inspectorOpen;
    this.pendingFocusTarget = 'root';
    this.render(snapshot);
  }

  private toggleHelpOverlay(snapshot: ObsidianViewSnapshot = this.viewModel.getSnapshot()): void {
    this.runDomCleanups();
    this.clearInlineEditors();
    this.helpOpen = !this.helpOpen;
    this.pendingFocusTarget =
      !this.helpOpen && !this.laterDrawerOpen && snapshot.phase === 'dump' && !this.dumpNormalMode
        ? 'dump'
        : 'root';
    this.render(snapshot);
  }

  private cyclePhase(currentPhase: WorkflowPhase, direction: 1 | -1): void {
    this.switchToPhase(cycleWorkflowPhase(currentPhase, direction));
  }

  private setDumpNormalMode(normal: boolean, snapshot: ObsidianViewSnapshot): void {
    this.dumpNormalMode = normal;
    if (!normal) {
      this.pendingFocusTarget = null;
    }
    if (this.dom.dumpPromptEl) {
      this.dom.dumpPromptEl.classList.toggle('is-normal', normal);
      this.dom.dumpPromptEl.setAttribute('data-dump-mode', normal ? 'normal' : 'insert');
    }
    refreshKeyhintsInPlace(this.host, snapshot);
  }

  private hasOpenInlineEditor(): boolean {
    return Boolean(
      this.appendOpen ||
        this.groupOpen ||
        this.searchOpen ||
        this.anchoringTaskId ||
        this.renamingTaskId ||
        this.materializingGhostKey,
    );
  }

  /**
   * Rebinds this mounted view to a new ObsidianViewModel (e.g. after changing `tasksFolder`).
   */
  rebindViewModel(nextViewModel: ObsidianViewModel): void {
    if (this.disposed) {
      return;
    }
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.clearInlineEditors();
    if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this.swipeRafId);
      this.swipeRafId = null;
    }
    this.resetDomRefs();
    this.laterDrawerOpen = false;
    this.inspectorOpen = false;
    this.helpOpen = false;
    this.dumpDraft = '';
    this.dumpNormalMode = false;
    this.searchQuery = '';
    this.selectedIndex = 0;
    this.selectedSlotKey = null;
    this.laterSelectedIndex = 0;
    this.isDraggingCard = false;
    this.deferredSnapshot = null;
    this.stateLookupCache = null;
    this.viewModel = nextViewModel;
    this.unsubscribe = this.viewModel.subscribe((snapshot) => {
      this.render(snapshot);
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.isDraggingCard = false;
    if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this.swipeRafId);
      this.swipeRafId = null;
    }
    this.deferredSnapshot = null;
    this.stateLookupCache = null;
    this.resetDomRefs();
    this.container.removeEventListener('keydown', this.boundKeyDown);
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    clearElement(this.container);
  }

  private clearInlineEditors(): void {
    this.anchoringTaskId = null;
    this.anchorDraft = '';
    this.anchoringReferenceDate = null;
    this.renamingTaskId = null;
    this.renameDraft = '';
    this.materializingGhostKey = null;
    this.ghostDraft = '';
    this.appendOpen = false;
    this.appendDraft = '';
    this.groupOpen = false;
    this.groupDraft = '';
    this.groupChildTaskIds = [];
    this.searchOpen = false;
    this.searchDraft = '';
    this.dom.activeInlineInputEl = null;
  }

  private runAsync(operation: () => Promise<unknown>): void {
    void operation().catch((err: unknown) => {
      if (this.disposed) {
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg) {
        return;
      }
      const snap = this.viewModel.getSnapshot();
      if (snap.statusTone !== 'error' || snap.statusMessage !== msg) {
        this.viewModel.setTransientStatus(msg, 'error');
      }
    });
  }

  private clampIndex(index: number, length: number): number {
    if (length <= 0 || !Number.isFinite(index)) {
      return 0;
    }
    return Math.max(0, Math.min(length - 1, Math.trunc(index)));
  }

  private syncSelection(snapshot: ObsidianViewSnapshot): void {
    const timeline = snapshot.timeline;
    if (timeline.length === 0) {
      this.selectedIndex = 0;
      this.selectedSlotKey = null;
    } else {
      if (this.selectedSlotKey) {
        const matchIdx = timeline.findIndex((s) => slotKey(s) === this.selectedSlotKey);
        if (matchIdx !== -1) {
          this.selectedIndex = matchIdx;
        }
      }
      this.selectedIndex = this.clampIndex(this.selectedIndex, timeline.length);
      this.selectedSlotKey = slotKey(timeline[this.selectedIndex]!);
    }

    if (snapshot.laterTasks.length === 0) {
      this.laterSelectedIndex = 0;
    } else {
      this.laterSelectedIndex = this.clampIndex(this.laterSelectedIndex, snapshot.laterTasks.length);
    }
  }

  /**
   * Dismisses transient drawers/overlays/editors when navigating via Command Palette
   * (e.g. Open Phase 1/2/3 or Load Markdown file) so the target phase is never hidden behind Later/Help.
   */
  dismissOverlaysForNavigation(rerender = false): void {
    const hadOverlay =
      this.isDraggingCard ||
      this.laterDrawerOpen ||
      this.inspectorOpen ||
      this.helpOpen ||
      this.searchQuery.length > 0 ||
      this.hasOpenInlineEditor();
    this.runDomCleanups();
    this.laterDrawerOpen = false;
    this.inspectorOpen = false;
    this.helpOpen = false;
    this.searchQuery = '';
    this.dumpNormalMode = false;
    this.clearInlineEditors();
    this.pendingFocusTarget = 'root';
    if (rerender && hadOverlay && !this.disposed) {
      this.render(this.viewModel.getSnapshot());
    }
  }

  private selectSlotAt(index: number, snapshot: ObsidianViewSnapshot): void {
    if (snapshot.timeline.length === 0) {
      return;
    }
    const prev = this.clampIndex(this.selectedIndex, snapshot.timeline.length);
    const clamped = this.clampIndex(index, snapshot.timeline.length);
    this.selectedIndex = clamped;
    this.selectedSlotKey = slotKey(snapshot.timeline[clamped]!);

    if (this.laterDrawerOpen) {
      this.laterDrawerOpen = false;
      this.clearInlineEditors();
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    if (this.hasOpenInlineEditor()) {
      this.clearInlineEditors();
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    // Fast path: update selection classes & scroll into view without destroying DOM
    if (
      !this.laterDrawerOpen &&
      this.dom.slotCardEls.length === snapshot.timeline.length &&
      this.dom.slotCardEls[clamped]
    ) {
      const nextCard = this.dom.slotCardEls[clamped]!;
      if (prev === clamped && nextCard.getAttribute('data-selected') === 'true') {
        this.dom.rootEl?.focus?.({ preventScroll: true });
        return;
      }
      if (prev !== clamped && this.dom.slotCardEls[prev]) {
        this.dom.slotCardEls[prev]!.classList.remove('is-selected');
        this.dom.slotCardEls[prev]!.setAttribute('data-selected', 'false');
      }
      nextCard.classList.add('is-selected');
      nextCard.setAttribute('data-selected', 'true');
      scrollElementIntoContainer(this.dom.bodyEl, nextCard);
      refreshKeyhintsInPlace(this.host, snapshot);
      updateTaskInspectorInPlace(this.host, snapshot);
      this.dom.rootEl?.focus?.({ preventScroll: true });
      return;
    }

    this.pendingFocusTarget = 'root';
    this.render(snapshot);
  }

  private selectLaterAt(index: number, snapshot: ObsidianViewSnapshot): void {
    if (snapshot.laterTasks.length === 0) {
      return;
    }
    const prev = this.clampIndex(this.laterSelectedIndex, snapshot.laterTasks.length);
    const clamped = this.clampIndex(index, snapshot.laterTasks.length);
    this.laterSelectedIndex = clamped;

    if (this.hasOpenInlineEditor()) {
      this.clearInlineEditors();
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    if (this.dom.laterItemEls.length === snapshot.laterTasks.length && this.dom.laterItemEls[clamped]) {
      const nextRow = this.dom.laterItemEls[clamped]!;
      if (prev === clamped && nextRow.getAttribute('data-selected') === 'true') {
        this.dom.rootEl?.focus?.({ preventScroll: true });
        return;
      }
      if (prev !== clamped && this.dom.laterItemEls[prev]) {
        this.dom.laterItemEls[prev]!.classList.remove('is-selected');
        this.dom.laterItemEls[prev]!.setAttribute('data-selected', 'false');
      }
      nextRow.classList.add('is-selected');
      nextRow.setAttribute('data-selected', 'true');
      scrollElementIntoContainer(this.dom.bodyEl, nextRow);
      updateTaskInspectorInPlace(this.host, snapshot);
      this.dom.rootEl?.focus?.({ preventScroll: true });
      return;
    }

    this.pendingFocusTarget = 'root';
    this.render(snapshot);
  }

  private openSearchEditor(): void {
    const snapshot = this.viewModel.getSnapshot();
    if (snapshot.phase === 'dump' && !this.laterDrawerOpen) {
      return;
    }
    this.clearInlineEditors();
    this.searchOpen = true;
    this.searchDraft = this.searchQuery;
    this.pendingFocusTarget = 'search';
    this.render(snapshot);
  }

  private jumpToSearchMatch(
    snapshot: ObsidianViewSnapshot,
    direction: 1 | -1,
    includeCurrent = false,
  ): void {
    const matches = this.laterDrawerOpen
      ? findLaterSearchMatches(snapshot.laterTasks, this.searchQuery)
      : findTimelineSearchMatches(snapshot.timeline, this.searchQuery);
    const current = this.laterDrawerOpen ? this.laterSelectedIndex : this.selectedIndex;
    const target = resolveNextSearchMatchIndex(matches, current, direction, includeCurrent);
    if (target === null) {
      this.viewModel.setTransientStatus(`No match for "/${this.searchQuery}".`, 'error');
      return;
    }
    if (this.laterDrawerOpen) {
      this.selectLaterAt(target, snapshot);
    } else {
      this.selectSlotAt(target, snapshot);
    }
    const pos = matches.indexOf(target) + 1;
    this.viewModel.setTransientStatus(`/${this.searchQuery} (${pos}/${matches.length})`);
  }

  private openAnchorEditor(slot: ObsidianTaskSlotView): void {
    this.laterDrawerOpen = false;
    this.clearInlineEditors();
    this.anchoringTaskId = slot.task.id;
    this.anchorDraft = slot.startFormatted;
    this.anchoringReferenceDate = slot.start;
    this.selectedSlotKey = `task:${slot.task.id}`;
    this.pendingFocusTarget = 'anchor';
    this.render(this.viewModel.getSnapshot());
  }

  private openRenameEditorForTask(task: TaskNode, selectAgendaSlot = false): void {
    if (selectAgendaSlot) {
      this.laterDrawerOpen = false;
    }
    this.clearInlineEditors();
    this.renamingTaskId = task.id;
    this.renameDraft = task.title;
    if (selectAgendaSlot) {
      this.selectedSlotKey = `task:${task.id}`;
    }
    this.pendingFocusTarget = 'rename';
    this.render(this.viewModel.getSnapshot());
  }

  private openRenameEditor(slot: ObsidianTaskSlotView): void {
    this.openRenameEditorForTask(slot.task, true);
  }

  private openTaskMenu(slot: ObsidianTaskSlotView, pos?: { x: number; y: number }): void {
    const hasOwnTask = (id: string): boolean =>
      Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, id);
    const resolveFreshSlot = (): ObsidianTaskSlotView | null => {
      const snap = this.viewModel.getSnapshot();
      const found = snap.timeline.find(
        (s): s is ObsidianTaskSlotView => s.kind === 'task' && s.task.id === slot.task.id,
      );
      if (found) {
        return found;
      }
      return hasOwnTask(slot.task.id) ? slot : null;
    };
    const liveSlot = resolveFreshSlot() ?? slot;
    const isDone = liveSlot.task.status === 'done';
    const isExt = isExternalTask(liveSlot.task);
    const liveSnap = this.viewModel.getSnapshot();
    const inRootNowOrder = this.viewModel.engine.state.nowOrder.includes(liveSlot.task.id);
    const inSubAgenda = Boolean(liveSnap.activeSubAgendaParentId);
    const hasPotentialDirectLinks =
      liveSlot.task.links.length > 0 ||
      (liveSlot.task.body !== undefined && liveSlot.task.body.length > 0);
    const directSubtasks = hasPotentialDirectLinks
      ? (() => {
          const { taskMap, linkIndex } = this.getStateLookup();
          return getDirectLinkedTaskIds(liveSlot.task, taskMap, {
            includeDone: true,
            linkIndex,
          });
        })()
      : [];
    const groupBatch = liveSnap.selectedTaskIds.includes(liveSlot.task.id)
      ? liveSnap.selectedTaskIds
      : [liveSlot.task.id];
    const actions: TaskMenuAction[] = [
      {
        id: 'toggle-done',
        label: isDone ? 'Reopen task' : 'Mark done',
        icon: isDone ? 'rotate-ccw' : 'check',
        action: () => {
          const curTask = hasOwnTask(liveSlot.task.id)
            ? this.viewModel.engine.state.tasks[liveSlot.task.id]
            : undefined;
          if (!curTask) {
            return;
          }
          this.clearInlineEditors();
          this.selectedSlotKey = `task:${liveSlot.task.id}`;
          this.pendingFocusTarget = 'root';
          this.runAsync(() =>
            this.viewModel.setTaskStatus(
              liveSlot.task.id,
              curTask.status === 'done' ? 'todo' : 'done',
            ),
          );
        },
      },
      {
        id: 'duration-up',
        label: 'Increase duration (+)',
        icon: 'plus-square',
        action: () => {
          if (!hasOwnTask(liveSlot.task.id)) {
            return;
          }
          this.clearInlineEditors();
          this.selectedSlotKey = `task:${liveSlot.task.id}`;
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.stepDuration(liveSlot.task.id, 'up'));
        },
      },
      {
        id: 'duration-down',
        label: 'Decrease duration (−)',
        icon: 'minus-square',
        action: () => {
          if (!hasOwnTask(liveSlot.task.id)) {
            return;
          }
          this.clearInlineEditors();
          this.selectedSlotKey = `task:${liveSlot.task.id}`;
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.stepDuration(liveSlot.task.id, 'down'));
        },
      },
      {
        id: 'toggle-stone',
        label: liveSlot.anchored ? 'Unanchor back to liquid' : 'Anchor as Stone',
        icon: liveSlot.anchored ? 'sun' : 'anchor',
        action: () => {
          const fresh = resolveFreshSlot();
          if (!fresh) {
            return;
          }
          this.clearInlineEditors();
          this.selectedSlotKey = `task:${liveSlot.task.id}`;
          this.pendingFocusTarget = 'root';
          if (fresh.anchored) {
            this.runAsync(() => this.viewModel.unanchorStone(liveSlot.task.id));
          } else {
            this.runAsync(() => this.viewModel.anchorStoneAtCurrentPosition(liveSlot.task.id));
          }
        },
      },
      {
        id: 'set-stone-time',
        label: 'Set Stone time…',
        icon: 'clock',
        action: () => {
          const fresh = resolveFreshSlot();
          if (fresh) {
            this.openAnchorEditor(fresh);
          }
        },
      },
      ...(!isExt
        ? [
            {
              id: 'open-sub-agenda',
              label: 'Open sub-agenda',
              icon: 'folder-tree',
              action: () => {
                this.openSubAgenda(liveSlot.task.id);
              },
            },
          ]
        : []),
      {
        id: 'group-into-sub-agenda',
        label:
          groupBatch.length > 1
            ? `Group ${groupBatch.length} marked tasks into sub-agenda…`
            : 'Group into sub-agenda…',
        icon: 'folder-plus',
        action: () => {
          this.openGroupEditor(groupBatch, this.viewModel.getSnapshot());
        },
      },
      ...(inSubAgenda
        ? [
            {
              id: 'elevate-up',
              label:
                groupBatch.length > 1
                  ? `Elevate ${groupBatch.length} marked tasks up one level`
                  : 'Elevate up one level',
              icon: 'arrow-up-left',
              action: () => {
                this.clearInlineEditors();
                this.pendingFocusTarget = 'root';
                this.runAsync(() => this.viewModel.elevateTasksUpOneLevel(groupBatch));
              },
            },
            {
              id: 'elevate-root-top',
              label:
                groupBatch.length > 1
                  ? `Elevate ${groupBatch.length} marked tasks to top of root Agenda`
                  : 'Elevate to top of root Agenda',
              icon: 'arrow-up-to-line',
              action: () => {
                this.clearInlineEditors();
                this.pendingFocusTarget = 'root';
                this.runAsync(() => this.viewModel.elevateTasksToRootTop(groupBatch));
              },
            },
          ]
        : []),
      ...(directSubtasks.length > 0
        ? [
            {
              id: 'ungroup-subtasks',
              label: `Ungroup ${directSubtasks.length} subtask${directSubtasks.length === 1 ? '' : 's'} out`,
              icon: 'folder-open',
              action: () => {
                this.clearInlineEditors();
                this.selectedSlotKey = `task:${liveSlot.task.id}`;
                this.pendingFocusTarget = 'root';
                this.runAsync(() => this.viewModel.ungroupParentTask(liveSlot.task.id));
              },
            },
          ]
        : []),
      {
        id: 'quick-add',
        label: 'Add task below…',
        icon: 'plus',
        action: () => {
          this.laterDrawerOpen = false;
          this.clearInlineEditors();
          this.selectedSlotKey = `task:${liveSlot.task.id}`;
          const fresh = this.viewModel.getSnapshot();
          const idx = fresh.timeline.findIndex(
            (s) => s.kind === 'task' && s.task.id === liveSlot.task.id,
          );
          if (idx !== -1) {
            this.selectSlotAt(idx, fresh);
          }
          this.openAppendEditor(fresh);
        },
      },
      ...(!isExt
        ? [
            {
              id: 'add-subtask',
              label: 'Add linked subtask…',
              icon: 'plus-circle',
              action: () => {
                this.laterDrawerOpen = false;
                this.searchQuery = '';
                this.clearInlineEditors();
                this.selectedIndex = 0;
                this.selectedSlotKey = null;
                this.runAsync(async () => {
                  await this.viewModel.openSubAgenda(liveSlot.task.id);
                  if (!this.disposed && this.viewModel.activeSubAgendaParentId === liveSlot.task.id) {
                    this.openAppendEditor(this.viewModel.getSnapshot());
                  }
                });
              },
            },
          ]
        : []),
      {
        id: 'rename',
        label: 'Rename…',
        icon: 'pencil',
        action: () => {
          const fresh = resolveFreshSlot();
          if (fresh) {
            this.openRenameEditor(fresh);
          }
        },
      },
      ...(this.onOpenTask
        ? [
            {
              id: 'open-note',
              label: 'Open note',
              icon: 'file-text',
              action: () => {
                this.runAsync(async () => this.onOpenTask!(liveSlot.task.id));
              },
            },
          ]
        : []),
      {
        id: 'toggle-inspector',
        label:
          this.inspectorOpen && this.getSelectedTaskId() === liveSlot.task.id
            ? 'Hide task inspector'
            : 'Inspect task',
        icon: 'info',
        action: () => {
          const fresh = this.viewModel.getSnapshot();
          const idx = fresh.timeline.findIndex(
            (s) => s.kind === 'task' && s.task.id === liveSlot.task.id,
          );
          const sameSelected = this.inspectorOpen && this.getSelectedTaskId() === liveSlot.task.id;
          if (sameSelected) {
            this.toggleInspector(fresh);
            return;
          }
          if (idx === -1) {
            return;
          }
          if (this.inspectorOpen && !this.laterDrawerOpen && !this.hasOpenInlineEditor()) {
            this.selectSlotAt(idx, fresh);
            return;
          }
          this.selectedIndex = idx;
          this.selectedSlotKey = `task:${liveSlot.task.id}`;
          this.runDomCleanups();
          this.clearInlineEditors();
          this.inspectorOpen = true;
          this.pendingFocusTarget = 'root';
          this.render(fresh);
        },
      },
      ...(inRootNowOrder && !isDone
        ? [
            {
              id: 'defer',
              label: 'Defer to Later',
              icon: 'clock-forward',
              action: () => {
                this.clearInlineEditors();
                this.selectedSlotKey = null;
                this.pendingFocusTarget = 'root';
                this.runAsync(() => this.viewModel.deferToLater(liveSlot.task.id));
              },
            },
          ]
        : []),
      {
        id: 'remove',
        label: this.viewModel.activeSubAgendaParentId
          ? 'Remove from sub-agenda'
          : 'Remove from Agenda',
        icon: 'trash',
        action: () => {
          this.clearInlineEditors();
          this.selectedSlotKey = null;
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.removeFromAgenda(liveSlot.task.id));
        },
      },
      {
        id: 'toggle-hide-done',
        label: liveSnap.hideDone ? 'Show done tasks' : 'Hide done tasks',
        icon: liveSnap.hideDone ? 'eye' : 'eye-off',
        action: () => {
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.viewModel.toggleHideDone();
        },
      },
      {
        id: 'toggle-arrange-mode',
        label: liveSnap.arrangeMode ? 'Exit Arrange mode' : 'Arrange mode (drag & drop)',
        icon: 'grip-vertical',
        action: () => {
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.viewModel.toggleArrangeMode();
        },
      },
      ...(this.onExportAgenda
        ? [
            {
              id: 'export-agenda',
              label: this.viewModel.activeSubAgendaParentId
                ? 'Export sub-agenda to .md'
                : 'Export Agenda to .md',
              icon: 'download',
              action: () => {
                this.runAsync(async () => this.onExportAgenda!());
              },
            },
          ]
        : []),
      ...(this.onLoadFile && !this.viewModel.activeSubAgendaParentId
        ? [
            {
              id: 'load-file',
              label: 'Load .md file into Agenda…',
              icon: 'folder-open',
              action: () => {
                this.runAsync(async () => this.onLoadFile!('agenda'));
              },
            },
          ]
        : []),
    ];

    this.onShowTaskMenu?.(liveSlot.task, pos, actions);
  }

  private openLaterTaskMenu(task: TaskNode, pos?: { x: number; y: number }): void {
    const hasOwnTask = (id: string): boolean =>
      Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, id);
    const resolveFreshTask = (): TaskNode | null =>
      hasOwnTask(task.id) ? this.viewModel.engine.state.tasks[task.id]! : null;
    const liveTask = resolveFreshTask() ?? task;
    const isDone = liveTask.status === 'done';
    const isExt = isExternalTask(liveTask);
    const actions: TaskMenuAction[] = [
      {
        id: 'promote',
        label: 'Back to Agenda (Now)',
        icon: 'arrow-left',
        action: () => {
          if (!resolveFreshTask()) {
            return;
          }
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.promoteToNow(liveTask.id));
        },
      },
      {
        id: 'toggle-done',
        label: isDone ? 'Reopen task' : 'Mark done',
        icon: isDone ? 'rotate-ccw' : 'check',
        action: () => {
          const curTask = resolveFreshTask();
          if (!curTask) {
            return;
          }
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.runAsync(() =>
            this.viewModel.setTaskStatus(
              liveTask.id,
              curTask.status === 'done' ? 'todo' : 'done',
            ),
          );
        },
      },
      {
        id: 'duration-up',
        label: 'Increase duration (+)',
        icon: 'plus-square',
        action: () => {
          if (!resolveFreshTask()) {
            return;
          }
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.stepDuration(liveTask.id, 'up'));
        },
      },
      {
        id: 'duration-down',
        label: 'Decrease duration (−)',
        icon: 'minus-square',
        action: () => {
          if (!resolveFreshTask()) {
            return;
          }
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.stepDuration(liveTask.id, 'down'));
        },
      },
      ...(liveTask.anchored
        ? [
            {
              id: 'unanchor-stone',
              label: 'Unanchor Stone',
              icon: 'sun',
              action: () => {
                const curTask = resolveFreshTask();
                if (!curTask || !curTask.anchored) {
                  return;
                }
                this.clearInlineEditors();
                this.pendingFocusTarget = 'root';
                this.runAsync(() => this.viewModel.unanchorStone(liveTask.id));
              },
            },
          ]
        : []),
      ...(!isExt
        ? [
            {
              id: 'open-sub-agenda',
              label: 'Open sub-agenda',
              icon: 'folder-tree',
              action: () => {
                if (resolveFreshTask()) {
                  this.openSubAgenda(liveTask.id);
                }
              },
            },
          ]
        : []),
      {
        id: 'quick-add',
        label: 'Add deferred task below…',
        icon: 'plus',
        action: () => {
          const fresh = this.viewModel.getSnapshot();
          const idx = fresh.laterTasks.findIndex((t) => t.id === liveTask.id);
          if (idx !== -1) {
            this.laterDrawerOpen = true;
            this.selectLaterAt(idx, fresh);
          }
          this.openAppendEditor(fresh);
        },
      },
      {
        id: 'rename',
        label: 'Rename…',
        icon: 'pencil',
        action: () => {
          const curTask = resolveFreshTask();
          if (curTask) {
            this.openRenameEditorForTask(curTask, false);
          }
        },
      },
      ...(this.onOpenTask
        ? [
            {
              id: 'open-note',
              label: 'Open note',
              icon: 'file-text',
              action: () => {
                this.runAsync(async () => this.onOpenTask!(liveTask.id));
              },
            },
          ]
        : []),
      {
        id: 'toggle-inspector',
        label:
          this.inspectorOpen && this.getSelectedLaterTaskId() === liveTask.id
            ? 'Hide task inspector'
            : 'Inspect task',
        icon: 'info',
        action: () => {
          const fresh = this.viewModel.getSnapshot();
          const idx = fresh.laterTasks.findIndex((t) => t.id === liveTask.id);
          const sameSelected =
            this.inspectorOpen && this.getSelectedLaterTaskId() === liveTask.id;
          if (sameSelected) {
            this.toggleInspector(fresh);
            return;
          }
          if (idx === -1) {
            return;
          }
          if (this.inspectorOpen && this.laterDrawerOpen && !this.hasOpenInlineEditor()) {
            this.selectLaterAt(idx, fresh);
            return;
          }
          this.laterDrawerOpen = true;
          this.laterSelectedIndex = idx;
          this.runDomCleanups();
          this.clearInlineEditors();
          this.inspectorOpen = true;
          this.pendingFocusTarget = 'root';
          this.render(fresh);
        },
      },
      {
        id: 'remove',
        label: 'Remove from Later',
        icon: 'trash',
        action: () => {
          this.clearInlineEditors();
          this.pendingFocusTarget = 'root';
          this.runAsync(() => this.viewModel.removeFromLater(liveTask.id));
        },
      },
    ];

    this.onShowTaskMenu?.(liveTask, pos, actions);
  }

  private openGhostEditor(slot: ObsidianGhostSlotView): void {
    const key = ghostKey(slot.ghost);
    this.laterDrawerOpen = false;
    this.clearInlineEditors();
    this.materializingGhostKey = key;
    this.ghostDraft = '';
    this.selectedSlotKey = `ghost:${key}`;
    this.pendingFocusTarget = 'ghost';
    this.render(this.viewModel.getSnapshot());
  }

  private openSubAgenda(taskId: string): void {
    const target = Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, taskId)
      ? this.viewModel.engine.state.tasks[taskId]
      : undefined;
    if (!target || isExternalTask(target)) {
      this.runAsync(() => this.viewModel.openSubAgenda(taskId));
      return;
    }
    this.runDomCleanups();
    this.laterDrawerOpen = false;
    this.searchQuery = '';
    this.clearInlineEditors();
    this.selectedIndex = 0;
    this.selectedSlotKey = null;
    this.pendingFocusTarget = 'root';
    this.runAsync(() => this.viewModel.openSubAgenda(taskId));
  }

  private closeSubAgenda(): void {
    this.runDomCleanups();
    const closedId = this.viewModel.activeSubAgendaParentId;
    this.searchQuery = '';
    this.clearInlineEditors();
    this.selectedIndex = 0;
    this.selectedSlotKey = closedId ? `task:${closedId}` : null;
    this.pendingFocusTarget = 'root';
    this.viewModel.closeSubAgenda();
  }

  private jumpToSubAgendaDepth(depth: number): void {
    if (!Number.isFinite(depth)) {
      return;
    }
    this.runDomCleanups();
    const trail = this.viewModel.getSnapshot().subAgendaTrail;
    const clampedDepth = Math.max(0, Math.min(trail.length, Math.trunc(depth)));
    const restoredId = trail[clampedDepth]?.id ?? null;
    this.searchQuery = '';
    this.clearInlineEditors();
    this.selectedIndex = 0;
    this.selectedSlotKey = restoredId ? `task:${restoredId}` : null;
    this.pendingFocusTarget = 'root';
    this.viewModel.jumpToSubAgendaDepth(clampedDepth);
  }

  private openAppendEditor(snapshot: ObsidianViewSnapshot = this.viewModel.getSnapshot()): void {
    if (snapshot.phase === 'dump' && !this.laterDrawerOpen) {
      return;
    }
    this.clearInlineEditors();
    const translate = createTranslator(undefined, this.viewModel.timeOptions.locale);
    const safeLaterIdx = this.clampIndex(this.laterSelectedIndex, snapshot.laterTasks.length);
    const safeTimelineIdx = this.clampIndex(this.selectedIndex, snapshot.timeline.length);
    const resolved = resolveContextualQuickAdd(
      {
        phase: snapshot.phase,
        laterOpen: this.laterDrawerOpen,
        selectedLaterTaskId: snapshot.laterTasks[safeLaterIdx]?.id ?? null,
        timeline: snapshot.timeline,
        selectedIndex: safeTimelineIdx,
      },
      translate,
    );
    this.appendPlacement = resolved.placement;
    this.appendPlaceholder =
      !this.laterDrawerOpen && snapshot.activeSubAgendaParentId
        ? translate('quickAdd.subAgenda.placeholder')
        : resolved.placeholder;
    this.appendOpen = true;
    this.appendDraft = '';
    this.pendingFocusTarget = 'append';
    this.render(snapshot);
  }

  private openGroupEditor(
    childTaskIds: readonly string[],
    snapshot: ObsidianViewSnapshot = this.viewModel.getSnapshot(),
  ): void {
    if (snapshot.phase !== 'agenda') {
      return;
    }
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const id of childTaskIds) {
      if (
        !seen.has(id) &&
        Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, id)
      ) {
        seen.add(id);
        valid.push(id);
      }
    }
    if (valid.length === 0) {
      return;
    }
    this.clearInlineEditors();
    this.laterDrawerOpen = false;
    this.groupChildTaskIds = valid;
    this.groupDraft = '';
    this.groupOpen = true;
    this.pendingFocusTarget = 'group';
    this.render(snapshot);
  }

  private render(snapshot: ObsidianViewSnapshot, forceRebuild = false): void {
    if (this.disposed) {
      return;
    }

    // Never tear down the DOM under a user's finger during an active touch/pointer swipe
    if (this.isDraggingCard) {
      this.deferredSnapshot = snapshot;
      return;
    }

    if (snapshot.phase !== 'dump') {
      this.dumpNormalMode = false;
    }

    const engineState = this.viewModel.engine.state;
    const sameScrollContext =
      this.dom.rootEl !== null &&
      snapshot.phase === this.dom.lastRenderedPhase &&
      snapshot.activeSubAgendaParentId === this.dom.lastRenderedSubAgendaParentId &&
      this.laterDrawerOpen === this.dom.lastRenderedLaterOpen;
    const currentLocale = this.viewModel.timeOptions.locale;
    const currentTimeZone = this.viewModel.timeOptions.timeZone;
    const selectedTaskIdsKey = snapshot.selectedTaskIds.join('\0');
    const inspectorVisible = this.isInspectorVisible(snapshot);
    const sameChrome =
      !forceRebuild &&
      sameScrollContext &&
      currentLocale === this.dom.lastRenderedLocale &&
      currentTimeZone === this.dom.lastRenderedTimeZone &&
      inspectorVisible === this.dom.lastRenderedInspectorOpen &&
      this.helpOpen === this.dom.lastRenderedHelpOpen &&
      snapshot.arrangeMode === this.dom.lastRenderedArrangeMode &&
      snapshot.hideDone === this.dom.lastRenderedHideDone &&
      selectedTaskIdsKey === this.dom.lastRenderedSelectedTaskIdsKey &&
      arePendingTriagePromptsEqual(
        this.dom.lastRenderedPendingTriagePrompt,
        snapshot.pendingTriagePrompt,
      );

    // Fast path 0: Never tear down an open inline input (quick-add, rename, stone time, ghost, search)
    // due to background clock ticks or VaultSync updates while the user is actively typing.
    // Explicit user actions (Undo, Done, Move, etc.) set pendingFocusTarget !== null and must always re-render.
    // If an external VaultSync reload deleted/completed the specific task being renamed, anchored, or grouped,
    // bail out so the orphaned editor is dismissed cleanly instead of letting Enter fail on a missing task.
    const inlineEditorTargetMissing =
      ((this.appendOpen || this.searchOpen) &&
        snapshot.phase === 'dump' &&
        !this.laterDrawerOpen) ||
      (this.groupOpen &&
        (snapshot.phase !== 'agenda' ||
          this.laterDrawerOpen ||
          !this.groupChildTaskIds.some((id) =>
            Object.prototype.hasOwnProperty.call(engineState.tasks, id),
          ))) ||
      (this.anchoringTaskId !== null &&
        !(
          snapshot.phase === 'agenda' &&
          !this.laterDrawerOpen &&
          snapshot.timeline.some(
            (slot) => slot.kind === 'task' && slot.task.id === this.anchoringTaskId,
          )
        )) ||
      (this.materializingGhostKey !== null &&
        (snapshot.phase !== 'agenda' || this.laterDrawerOpen)) ||
      (this.renamingTaskId !== null &&
        !(
          snapshot.phase === 'agenda' &&
          !this.laterDrawerOpen &&
          snapshot.timeline.some(
            (slot) => slot.kind === 'task' && slot.task.id === this.renamingTaskId,
          )
        ) &&
        !(
          snapshot.phase === 'triage' &&
          !this.laterDrawerOpen &&
          snapshot.triageCard?.id === this.renamingTaskId
        ) &&
        !(
          this.laterDrawerOpen &&
          snapshot.laterTasks.some((task) => task.id === this.renamingTaskId)
        ));

    if (
      sameChrome &&
      this.hasOpenInlineEditor() &&
      !inlineEditorTargetMissing &&
      this.dom.activeInlineInputEl !== null &&
      this.dom.activeInlineInputEl.isConnected !== false &&
      this.pendingFocusTarget === null
    ) {
      if (snapshot.phase === 'agenda') {
        updateAgendaClockInPlace(this.dom, snapshot);
      }
      if (inspectorVisible) {
        updateTaskInspectorInPlace(this.host, snapshot);
      }
      updateHeaderChromeInPlace(this.host, snapshot);
      if (this.materializingGhostKey) {
        const liveGhostIdx = snapshot.timeline.findIndex(
          (slot) => slot.kind === 'ghost' && ghostKey(slot.ghost) === this.materializingGhostKey,
        );
        if (liveGhostIdx !== -1) {
          const liveGhost = snapshot.timeline[liveGhostIdx]!;
          if (liveGhost.kind === 'ghost') {
            this.dom.activeInlineInputEl.placeholder = `Fill ${formatDuration(liveGhost.durationMinutes)} gap…`;
            const renderedIdx = this.dom.renderedSlotKeys.indexOf(`ghost:${this.materializingGhostKey}`);
            if (renderedIdx !== -1) {
              const timeEl = this.dom.slotTimeEls[renderedIdx];
              if (timeEl) {
                timeEl.textContent = liveGhost.startFormatted;
              }
              const durEl = this.dom.slotDurationEls[renderedIdx];
              if (durEl) {
                durEl.textContent = formatDuration(liveGhost.durationMinutes);
              }
            }
          }
        } else {
          this.dom.activeInlineInputEl.placeholder = 'Gap closed — Enter to add task…';
          const renderedIdx = this.dom.renderedSlotKeys.indexOf(`ghost:${this.materializingGhostKey}`);
          if (renderedIdx !== -1) {
            const durEl = this.dom.slotDurationEls[renderedIdx];
            if (durEl) {
              durEl.textContent = '0m';
            }
          }
        }
      }
      updateFooterStatusInPlace(this.host, snapshot);
      this.deferredSnapshot = snapshot;
      return;
    }

    // Fast path 1: Clock/status-only tick when not displaying a live Agenda
    if (
      sameChrome &&
      this.dom.clockEl !== null &&
      engineState === this.dom.lastRenderedState &&
      snapshot.phase !== 'agenda' &&
      this.pendingFocusTarget === null
    ) {
      updateHeaderChromeInPlace(this.host, snapshot);
      if (!snapshot.pendingTriagePrompt && this.dom.triagePromptBannerEl) {
        if (typeof this.dom.triagePromptBannerEl.remove === 'function') {
          this.dom.triagePromptBannerEl.remove();
        } else if (this.dom.triagePromptBannerEl.parentElement) {
          this.dom.triagePromptBannerEl.parentElement.removeChild(this.dom.triagePromptBannerEl);
        }
        this.dom.triagePromptBannerEl = null;
      }
      updateFooterStatusInPlace(this.host, snapshot);
      return;
    }

    // Fast path 1b: Routine Agenda minute tick where slot order & durations are unchanged —
    // patch only clock, slot timestamps, and footer status in-place (zero DOM teardown / zero mobile scroll reset!)
    if (
      sameChrome &&
      this.dom.clockEl !== null &&
      engineState === this.dom.lastRenderedState &&
      snapshot.phase === 'agenda' &&
      !this.hasOpenInlineEditor() &&
      this.pendingFocusTarget === null &&
      updateAgendaClockInPlace(this.dom, snapshot)
    ) {
      updateHeaderChromeInPlace(this.host, snapshot);
      updateTaskInspectorInPlace(this.host, snapshot);
      if (!snapshot.pendingTriagePrompt && this.dom.triagePromptBannerEl) {
        if (typeof this.dom.triagePromptBannerEl.remove === 'function') {
          this.dom.triagePromptBannerEl.remove();
        } else if (this.dom.triagePromptBannerEl.parentElement) {
          this.dom.triagePromptBannerEl.parentElement.removeChild(this.dom.triagePromptBannerEl);
        }
        this.dom.triagePromptBannerEl = null;
      }
      updateFooterStatusInPlace(this.host, snapshot);
      return;
    }

    // Fast path 2: Stay in Phase 1 Brain Dump without EVER unmounting the live dump <input>
    if (
      sameChrome &&
      snapshot.phase === 'dump' &&
      !this.laterDrawerOpen &&
      !this.helpOpen &&
      this.dom.dumpInputEl !== null &&
      this.dom.dumpInputEl.isConnected !== false
    ) {
      updateDumpPhaseInPlace(this.host, snapshot);
      return;
    }

    const activeEl = this.doc.activeElement ?? null;
    const hadFocusInside = Boolean(activeEl && this.container.contains?.(activeEl));
    const preservedFocusKey = hadFocusInside ? (activeEl?.getAttribute('data-focus-key') ?? null) : null;
    const preservedSelStart = hadFocusInside ? (activeEl?.selectionStart ?? null) : null;
    const preservedSelEnd = hadFocusInside ? (activeEl?.selectionEnd ?? null) : null;

    if (!this.hasRenderedOnce) {
      this.hasRenderedOnce = true;
      if (this.pendingFocusTarget === null) {
        this.pendingFocusTarget = snapshot.phase === 'dump' ? 'dump' : 'root';
      }
    }

    this.syncSelection(snapshot);

    // Clear stale inline editors if their target disappeared or phase changed externally
    if (
      this.dom.lastRenderedPhase !== null &&
      this.dom.lastRenderedPhase !== snapshot.phase &&
      (this.appendOpen || this.groupOpen || (this.searchOpen && snapshot.phase === 'dump' && !this.laterDrawerOpen))
    ) {
      this.appendOpen = false;
      this.appendDraft = '';
      this.groupOpen = false;
      this.groupDraft = '';
      this.groupChildTaskIds = [];
      if (snapshot.phase === 'dump' && !this.laterDrawerOpen) {
        this.searchOpen = false;
        this.searchDraft = '';
      }
    }
    if (snapshot.phase === 'dump' && !this.laterDrawerOpen) {
      if (this.appendOpen) {
        this.appendOpen = false;
        this.appendDraft = '';
      }
      if (this.searchOpen) {
        this.searchOpen = false;
        this.searchDraft = '';
      }
    }
    if (this.groupOpen) {
      const surviving = this.groupChildTaskIds.filter((id) =>
        Object.prototype.hasOwnProperty.call(engineState.tasks, id),
      );
      if (snapshot.phase !== 'agenda' || this.laterDrawerOpen || surviving.length === 0) {
        this.groupOpen = false;
        this.groupDraft = '';
        this.groupChildTaskIds = [];
      } else if (surviving.length !== this.groupChildTaskIds.length) {
        this.groupChildTaskIds = surviving;
      }
    }
    if (this.anchoringTaskId) {
      const exists =
        snapshot.phase === 'agenda' &&
        !this.laterDrawerOpen &&
        snapshot.timeline.some(
          (slot) => slot.kind === 'task' && slot.task.id === this.anchoringTaskId,
        );
      if (!exists) {
        this.anchoringTaskId = null;
        this.anchorDraft = '';
        this.anchoringReferenceDate = null;
      }
    }
    if (this.renamingTaskId) {
      const existsInTimeline =
        snapshot.phase === 'agenda' &&
        !this.laterDrawerOpen &&
        snapshot.timeline.some(
          (slot) => slot.kind === 'task' && slot.task.id === this.renamingTaskId,
        );
      const existsInTriage =
        snapshot.phase === 'triage' &&
        !this.laterDrawerOpen &&
        snapshot.triageCard?.id === this.renamingTaskId;
      const existsInLater =
        this.laterDrawerOpen &&
        snapshot.laterTasks.some((task) => task.id === this.renamingTaskId);
      if (!existsInTimeline && !existsInTriage && !existsInLater) {
        this.renamingTaskId = null;
        this.renameDraft = '';
      }
    }
    if (this.materializingGhostKey) {
      const exists =
        snapshot.phase === 'agenda' &&
        !this.laterDrawerOpen &&
        snapshot.timeline.some(
          (slot) => slot.kind === 'ghost' && ghostKey(slot.ghost) === this.materializingGhostKey,
        );
      if (!exists) {
        this.materializingGhostKey = null;
        this.ghostDraft = '';
      }
    }

    const wasLaterOpen = this.dom.lastRenderedLaterOpen;
    const prevBodyScrollTop =
      sameScrollContext && this.dom.bodyEl && typeof this.dom.bodyEl.scrollTop === 'number'
        ? this.dom.bodyEl.scrollTop
        : null;
    this.resetDomRefs();
    this.deferredSnapshot = null;

    const focusTargets = new Map<string, DomElement>();

    clearElement(this.container);
    const rootClass = this.mouse.enableHoverActions
      ? 'sns-root'
      : 'sns-root sns-no-hover-actions';
    const root = this.host.el('div', rootClass, undefined, {
      'data-phase': snapshot.phase,
      tabindex: '-1',
    });
    root.tabIndex = -1;
    root.addEventListener('click', (ev: { target?: DomElement | null }) => {
      if (this.disposed) {
        return;
      }
      const clicked = ev?.target ?? null;
      if (isEditableTarget(clicked)) {
        return;
      }
      const tag = typeof clicked?.tagName === 'string' ? clicked.tagName.toUpperCase() : '';
      if (tag === 'BUTTON' || tag === 'A') {
        return;
      }
      if (this.dom.activeInlineInputEl && this.dom.activeInlineInputEl.isConnected !== false) {
        return;
      }
      if (
        this.dom.lastRenderedPhase === 'dump' &&
        !this.dumpNormalMode &&
        !this.laterDrawerOpen &&
        !this.helpOpen &&
        this.dom.dumpInputEl &&
        this.dom.dumpInputEl.isConnected !== false
      ) {
        return;
      }
      const currentActive = this.doc.activeElement ?? null;
      if (!currentActive || !this.container.contains?.(currentActive)) {
        root.focus?.({ preventScroll: true });
      }
    });
    this.dom.rootEl = root;
    focusTargets.set('root', root);

    const shell = this.host.el('div', 'sns-shell');
    root.appendChild(shell);

    shell.appendChild(renderHeader(this.host, snapshot));

    if (this.appendOpen && (snapshot.phase !== 'dump' || this.laterDrawerOpen)) {
      const { bar, input } = renderQuickAppendBar(this.host);
      this.dom.activeInlineInputEl = input;
      focusTargets.set('append', input);
      shell.appendChild(bar);
    }

    if (this.groupOpen && snapshot.phase === 'agenda' && !this.laterDrawerOpen) {
      const { bar, input } = renderGroupTasksBar(this.host);
      this.dom.activeInlineInputEl = input;
      focusTargets.set('group', input);
      shell.appendChild(bar);
    }

    if (this.searchOpen && (snapshot.phase !== 'dump' || this.laterDrawerOpen)) {
      const { bar, input } = renderSearchBar(this.host);
      this.dom.activeInlineInputEl = input;
      focusTargets.set('search', input);
      shell.appendChild(bar);
    }

    const body = this.host.el('div', 'sns-body');
    this.dom.bodyEl = body;
    shell.appendChild(body);

    if (snapshot.phase === 'dump') {
      if (!this.laterDrawerOpen) {
        const { section, input } = renderDumpPhase(this.host, snapshot);
        this.dom.dumpInputEl = input;
        focusTargets.set('dump', input);
        body.appendChild(section);
      }
    } else if (snapshot.phase === 'triage') {
      body.appendChild(renderTriagePhase(this.host, snapshot, focusTargets));
    } else {
      body.appendChild(renderAgendaPhase(this.host, snapshot, focusTargets));
    }

    if (this.laterDrawerOpen) {
      body.appendChild(renderLaterDrawer(this.host, snapshot.laterTasks, focusTargets));
    }

    if (inspectorVisible) {
      shell.appendChild(renderTaskInspectorPanel(this.host, snapshot));
    }

    shell.appendChild(renderFooter(this.host, snapshot));

    if (this.helpOpen) {
      root.appendChild(renderHelpOverlay(this.host));
    }

    // Attach the entire tree BEFORE focusing any element (detached .focus() is a no-op in browsers/Electron)
    this.container.appendChild(root);

    if (prevBodyScrollTop !== null && typeof body.scrollTop === 'number') {
      body.scrollTop = prevBodyScrollTop;
    }

    this.dom.lastRenderedPhase = snapshot.phase;
    this.dom.lastRenderedState = engineState;
    this.dom.lastRenderedSubAgendaParentId = snapshot.activeSubAgendaParentId;
    this.dom.lastRenderedLaterOpen = this.laterDrawerOpen;
    this.dom.lastRenderedInspectorOpen = inspectorVisible;
    this.dom.lastRenderedHelpOpen = this.helpOpen;
    this.dom.lastRenderedArrangeMode = snapshot.arrangeMode;
    this.dom.lastRenderedHideDone = snapshot.hideDone;
    this.dom.lastRenderedSelectedTaskIdsKey = selectedTaskIdsKey;
    this.dom.lastRenderedPendingTriagePrompt = snapshot.pendingTriagePrompt;
    this.dom.lastRenderedStatusMessage = snapshot.statusMessage;
    this.dom.lastRenderedStatusTone = snapshot.statusTone;
    this.dom.lastRenderedLocale = currentLocale;
    this.dom.lastRenderedTimeZone = currentTimeZone;

    // Restore focus cleanly without stealing focus from other Obsidian panes during background ticks
    const target = this.pendingFocusTarget;
    this.pendingFocusTarget = null;

    if (this.laterDrawerOpen && !wasLaterOpen) {
      scrollElementIntoContainer(body, this.dom.laterDrawerEl, { alignTopIfTaller: true });
    } else if (target !== null) {
      if (this.laterDrawerOpen) {
        scrollElementIntoContainer(body, this.dom.laterItemEls[this.laterSelectedIndex]);
      } else if (snapshot.phase === 'agenda') {
        scrollElementIntoContainer(body, this.dom.slotCardEls[this.selectedIndex]);
      }
    }

    let resolvedFocusKey: string | null = null;
    if (target !== null) {
      resolvedFocusKey =
        target === 'root' &&
        snapshot.phase === 'dump' &&
        !this.dumpNormalMode &&
        !this.helpOpen &&
        !this.laterDrawerOpen &&
        !this.hasOpenInlineEditor() &&
        focusTargets.has('dump')
          ? 'dump'
          : target;
    } else if (hadFocusInside) {
      if (preservedFocusKey && focusTargets.has(preservedFocusKey)) {
        resolvedFocusKey = preservedFocusKey;
      } else if (snapshot.phase === 'dump' && !this.dumpNormalMode && !this.helpOpen && !this.laterDrawerOpen) {
        resolvedFocusKey = 'dump';
      } else {
        resolvedFocusKey = 'root';
      }
    }

    if (resolvedFocusKey) {
      const focusEl = focusTargets.get(resolvedFocusKey) ?? focusTargets.get('root');
      if (focusEl) {
        focusEl.focus?.({ preventScroll: true });
        if (
          preservedFocusKey === resolvedFocusKey &&
          preservedSelStart !== null &&
          preservedSelEnd !== null &&
          typeof focusEl.setSelectionRange === 'function'
        ) {
          try {
            focusEl.setSelectionRange(preservedSelStart, preservedSelEnd);
          } catch {
            // Ignore non-text inputs that disallow selection ranges
          }
        }
      }
    }
  }
}
