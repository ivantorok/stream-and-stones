import type {
  EngineState,
  GhostSlot,
  QuickAddPlacement,
  TaskNode,
  WorkflowPhase,
} from '../core/index.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  type DomDocument,
  type DomElement,
  type DomEvent,
  type DomKeyboardEvent,
  type DomPointerEvent,
} from './types.js';
import type {
  ObsidianGhostSlotView,
  ObsidianTaskSlotView,
  ObsidianTimelineSlotView,
  ObsidianViewModel,
  ObsidianViewSnapshot,
} from './view-model.js';

export interface StreamAndStonesRendererOptions {
  readonly swipeThresholdPx?: number;
  readonly onOpenTask?: (taskId: string) => void | Promise<void>;
}

type PendingFocusTarget =
  | 'root'
  | 'dump'
  | 'append'
  | 'anchor'
  | 'rename'
  | 'ghost'
  | 'search'
  | null;

function deleteLastWord(text: string): string {
  return text.replace(/\s*\S+\s*$/, '');
}

function clearElement(el: DomElement): void {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function ghostKey(ghost: GhostSlot): string {
  return `${ghost.beforeStoneTaskId}:${ghost.beforeLiquidTaskId ?? ''}`;
}

function slotKey(slot: ObsidianTimelineSlotView): string {
  return slot.kind === 'task' ? `task:${slot.task.id}` : `ghost:${ghostKey(slot.ghost)}`;
}

function formatDurationBadge(slot: ObsidianTaskSlotView): string {
  if (slot.linkedTodoCount > 0 && slot.rollupDurationMinutes !== slot.ownDurationMinutes) {
    return `${slot.rollupDurationMinutes}m (${slot.ownDurationMinutes}m + ${slot.linkedTodoCount})`;
  }
  return `${slot.rollupDurationMinutes}m`;
}

function isEditableTarget(target: DomElement | null | undefined): boolean {
  if (!target) {
    return false;
  }
  const tag = target.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

const PHASE_ORDER: readonly WorkflowPhase[] = ['dump', 'triage', 'agenda'];

function getAltPhaseShortcut(ev: DomKeyboardEvent): WorkflowPhase | null {
  if (!ev.altKey || ev.ctrlKey || ev.metaKey) {
    return null;
  }
  if (ev.key === '1' || ev.code === 'Digit1') {
    return 'dump';
  }
  if (ev.key === '2' || ev.code === 'Digit2') {
    return 'triage';
  }
  if (ev.key === '3' || ev.code === 'Digit3') {
    return 'agenda';
  }
  return null;
}

interface ShortcutHint {
  readonly key: string;
  readonly label: string;
}

/**
 * Minimalist, keyboard-first, framework-free Obsidian DOM renderer for the 3-phase flow:
 * - Phase 1: Zen Brain Dump (1 line = 1 thought, Enter to capture, Esc/Tab to Triage)
 * - Phase 2: Single-focus Triage (h/← Later, l/→ Now, A Accept All, a Append, + touch swipe)
 * - Phase 3: Calm "Patak és Kövek" Stream (j/k navigate, J/K reorder, +/- duration, s stone,
 *   r rename, x done, d later, Enter open/materialize, L later drawer, ? shortcuts; hover-revealed actions)
 */
export class StreamAndStonesViewRenderer {
  private unsubscribe: (() => void) | null = null;
  private swipeThresholdPx: number;
  private onOpenTask?: (taskId: string) => void | Promise<void>;
  private disposed = false;
  private hasRenderedOnce = false;

  // Local transient UI state preserved across ViewModel ticks/updates
  private selectedIndex = 0;
  private selectedSlotKey: string | null = null;
  private laterDrawerOpen = false;
  private laterSelectedIndex = 0;
  private helpOpen = false;
  private appendOpen = false;
  private searchOpen = false;
  private dumpDraft = '';
  private dumpNormalMode = false;
  private appendDraft = '';
  private appendPlacement: QuickAddPlacement = { target: 'triage-next' };
  private appendPlaceholder = 'Add next in Triage…';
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

  // Live DOM references for zero-rebuild in-place selection, clock/dump updates & drag-safe rendering
  private rootEl: DomElement | null = null;
  private clockEl: DomElement | null = null;
  private dumpPromptEl: DomElement | null = null;
  private dumpInputEl: DomElement | null = null;
  private dumpCountEl: DomElement | null = null;
  private footerStatusEl: DomElement | null = null;
  private triageTabEl: DomElement | null = null;
  private triageCountBadgeEl: DomElement | null = null;
  private laterToggleBtnEl: DomElement | null = null;
  private undoBtnEl: DomElement | null = null;
  private redoBtnEl: DomElement | null = null;
  private activeInlineInputEl: DomElement | null = null;
  private slotCardEls: DomElement[] = [];
  private slotTimeEls: DomElement[] = [];
  private renderedSlotKeys: string[] = [];
  private renderedSlotDurations: number[] = [];
  private laterItemEls: DomElement[] = [];
  private keyhintsEl: DomElement | null = null;
  private lastRenderedPhase: WorkflowPhase | null = null;
  private lastRenderedState: EngineState | null = null;
  private lastRenderedLaterOpen = false;
  private lastRenderedHelpOpen = false;
  private isDraggingCard = false;
  private swipeRafId: number | null = null;
  private deferredSnapshot: ObsidianViewSnapshot | null = null;

  private readonly boundKeyDown = (ev: DomKeyboardEvent): void => {
    this.handleKeyDown(ev);
  };

  constructor(
    private readonly container: DomElement,
    private readonly doc: DomDocument,
    private viewModel: ObsidianViewModel,
    options: StreamAndStonesRendererOptions = {},
  ) {
    this.swipeThresholdPx = options.swipeThresholdPx ?? DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
    this.onOpenTask = options.onOpenTask;
    this.container.addEventListener('keydown', this.boundKeyDown);
    this.unsubscribe = this.viewModel.subscribe((snapshot) => {
      this.render(snapshot);
    });
  }

  updateOptions(options: Partial<StreamAndStonesRendererOptions>): void {
    if (options.swipeThresholdPx !== undefined) {
      this.swipeThresholdPx = options.swipeThresholdPx;
    }
    if ('onOpenTask' in options) {
      this.onOpenTask = options.onOpenTask;
    }
  }

  private resetDomRefs(): void {
    this.rootEl = null;
    this.clockEl = null;
    this.dumpPromptEl = null;
    this.dumpInputEl = null;
    this.dumpCountEl = null;
    this.footerStatusEl = null;
    this.triageTabEl = null;
    this.triageCountBadgeEl = null;
    this.laterToggleBtnEl = null;
    this.undoBtnEl = null;
    this.redoBtnEl = null;
    this.activeInlineInputEl = null;
    this.slotCardEls = [];
    this.slotTimeEls = [];
    this.renderedSlotKeys = [];
    this.renderedSlotDurations = [];
    this.laterItemEls = [];
    this.keyhintsEl = null;
    this.lastRenderedPhase = null;
    this.lastRenderedState = null;
    this.lastRenderedLaterOpen = false;
    this.lastRenderedHelpOpen = false;
  }

  /**
   * Focuses the primary interactive element for the current phase (the Brain Dump input,
   * an open inline editor, or the keyboard-navigable root container).
   */
  focusPrimary(): void {
    if (this.disposed) {
      return;
    }
    if (this.activeInlineInputEl && this.activeInlineInputEl.isConnected !== false) {
      this.activeInlineInputEl.focus?.();
      return;
    }
    if (
      this.lastRenderedPhase === 'dump' &&
      !this.dumpNormalMode &&
      !this.helpOpen &&
      !this.laterDrawerOpen &&
      this.dumpInputEl &&
      this.dumpInputEl.isConnected !== false
    ) {
      this.dumpInputEl.focus?.();
      return;
    }
    this.rootEl?.focus?.();
  }

  private switchToPhase(phase: WorkflowPhase): void {
    this.laterDrawerOpen = false;
    this.clearInlineEditors();
    this.dumpNormalMode = false;
    this.pendingFocusTarget = phase === 'dump' ? 'dump' : 'root';
    this.runAsync(() => this.viewModel.setPhase(phase));
  }

  private cyclePhase(currentPhase: WorkflowPhase, direction: 1 | -1): void {
    const idx = PHASE_ORDER.indexOf(currentPhase);
    const next = PHASE_ORDER[(idx + direction + PHASE_ORDER.length) % PHASE_ORDER.length]!;
    this.switchToPhase(next);
  }

  private setDumpNormalMode(normal: boolean, snapshot: ObsidianViewSnapshot): void {
    this.dumpNormalMode = normal;
    if (!normal) {
      this.pendingFocusTarget = null;
    }
    if (this.dumpPromptEl) {
      this.dumpPromptEl.classList.toggle('is-normal', normal);
      this.dumpPromptEl.setAttribute('data-dump-mode', normal ? 'normal' : 'insert');
    }
    this.refreshKeyhintsInPlace(snapshot);
  }

  private hasOpenInlineEditor(): boolean {
    return Boolean(
      this.appendOpen ||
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
    this.resetDomRefs();
    this.searchQuery = '';
    this.selectedIndex = 0;
    this.selectedSlotKey = null;
    this.laterSelectedIndex = 0;
    this.isDraggingCard = false;
    this.deferredSnapshot = null;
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
    this.searchOpen = false;
    this.searchDraft = '';
    this.activeInlineInputEl = null;
  }

  private runAsync(operation: () => Promise<unknown>): void {
    void operation().catch(() => {
      // Errors are surfaced via ViewModel statusMessage/statusTone.
    });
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
      this.selectedIndex = Math.max(0, Math.min(timeline.length - 1, this.selectedIndex));
      this.selectedSlotKey = slotKey(timeline[this.selectedIndex]!);
    }

    if (snapshot.laterTasks.length === 0) {
      this.laterSelectedIndex = 0;
    } else {
      this.laterSelectedIndex = Math.max(
        0,
        Math.min(snapshot.laterTasks.length - 1, this.laterSelectedIndex),
      );
    }
  }

  private refreshKeyhintsInPlace(snapshot: ObsidianViewSnapshot): void {
    if (!this.keyhintsEl) {
      return;
    }
    clearElement(this.keyhintsEl);
    for (const item of this.getContextualHints(snapshot)) {
      const pair = this.el('span', 'sns-keyhint');
      pair.appendChild(this.el('kbd', 'sns-kbd', item.key));
      pair.appendChild(this.el('span', undefined, item.label));
      this.keyhintsEl.appendChild(pair);
    }
  }

  private selectSlotAt(index: number, snapshot: ObsidianViewSnapshot): void {
    if (snapshot.timeline.length === 0) {
      return;
    }
    const prev = this.selectedIndex;
    const clamped = Math.max(0, Math.min(snapshot.timeline.length - 1, index));
    this.selectedIndex = clamped;
    this.selectedSlotKey = slotKey(snapshot.timeline[clamped]!);

    // Fast path: update selection classes & scroll into view without destroying DOM
    if (
      !this.laterDrawerOpen &&
      this.slotCardEls.length === snapshot.timeline.length &&
      this.slotCardEls[clamped]
    ) {
      if (prev !== clamped && this.slotCardEls[prev]) {
        this.slotCardEls[prev]!.classList.remove('is-selected');
        this.slotCardEls[prev]!.setAttribute('data-selected', 'false');
      }
      const nextCard = this.slotCardEls[clamped]!;
      nextCard.classList.add('is-selected');
      nextCard.setAttribute('data-selected', 'true');
      nextCard.scrollIntoView?.({ block: 'nearest' });
      this.refreshKeyhintsInPlace(snapshot);
      this.rootEl?.focus?.();
      return;
    }

    this.pendingFocusTarget = 'root';
    this.render(snapshot);
  }

  private selectLaterAt(index: number, snapshot: ObsidianViewSnapshot): void {
    if (snapshot.laterTasks.length === 0) {
      return;
    }
    const prev = this.laterSelectedIndex;
    const clamped = Math.max(0, Math.min(snapshot.laterTasks.length - 1, index));
    this.laterSelectedIndex = clamped;

    if (this.laterItemEls.length === snapshot.laterTasks.length && this.laterItemEls[clamped]) {
      if (prev !== clamped && this.laterItemEls[prev]) {
        this.laterItemEls[prev]!.classList.remove('is-selected');
        this.laterItemEls[prev]!.setAttribute('data-selected', 'false');
      }
      const nextRow = this.laterItemEls[clamped]!;
      nextRow.classList.add('is-selected');
      nextRow.setAttribute('data-selected', 'true');
      nextRow.scrollIntoView?.({ block: 'nearest' });
      this.rootEl?.focus?.();
      return;
    }

    this.pendingFocusTarget = 'root';
    this.render(snapshot);
  }

  private openSearchEditor(): void {
    this.clearInlineEditors();
    this.searchOpen = true;
    this.searchDraft = this.searchQuery;
    this.pendingFocusTarget = 'search';
    this.render(this.viewModel.getSnapshot());
  }

  private findSearchMatches(snapshot: ObsidianViewSnapshot, query: string): number[] {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return [];
    }
    const matches: number[] = [];
    if (this.laterDrawerOpen) {
      for (let i = 0; i < snapshot.laterTasks.length; i++) {
        if (snapshot.laterTasks[i]!.title.toLowerCase().includes(needle)) {
          matches.push(i);
        }
      }
      return matches;
    }
    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i]!;
      if (slot.kind === 'task' && slot.task.title.toLowerCase().includes(needle)) {
        matches.push(i);
      } else if (slot.kind === 'ghost' && 'ghost gap'.includes(needle)) {
        matches.push(i);
      }
    }
    return matches;
  }

  private jumpToSearchMatch(
    snapshot: ObsidianViewSnapshot,
    direction: 1 | -1,
    includeCurrent = false,
  ): void {
    const matches = this.findSearchMatches(snapshot, this.searchQuery);
    if (matches.length === 0) {
      return;
    }
    const current = this.laterDrawerOpen ? this.laterSelectedIndex : this.selectedIndex;
    let target: number;
    if (direction === 1) {
      target = matches.find((idx) => (includeCurrent ? idx >= current : idx > current)) ?? matches[0]!;
    } else {
      let prev: number | undefined;
      for (let i = matches.length - 1; i >= 0; i--) {
        if (includeCurrent ? matches[i]! <= current : matches[i]! < current) {
          prev = matches[i]!;
          break;
        }
      }
      target = prev ?? matches[matches.length - 1]!;
    }

    if (this.laterDrawerOpen) {
      this.selectLaterAt(target, snapshot);
    } else {
      this.selectSlotAt(target, snapshot);
    }
  }

  private openAnchorEditor(slot: ObsidianTaskSlotView): void {
    this.clearInlineEditors();
    this.anchoringTaskId = slot.task.id;
    this.anchorDraft = slot.startFormatted;
    this.anchoringReferenceDate = slot.start;
    this.selectedSlotKey = `task:${slot.task.id}`;
    this.pendingFocusTarget = 'anchor';
    this.render(this.viewModel.getSnapshot());
  }

  private openRenameEditorForTask(task: TaskNode, selectAgendaSlot = false): void {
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

  private openGhostEditor(slot: ObsidianGhostSlotView): void {
    const key = ghostKey(slot.ghost);
    this.clearInlineEditors();
    this.materializingGhostKey = key;
    this.ghostDraft = '';
    this.selectedSlotKey = `ghost:${key}`;
    this.pendingFocusTarget = 'ghost';
    this.render(this.viewModel.getSnapshot());
  }

  private resolveAppendContext(snapshot: ObsidianViewSnapshot): {
    placement: QuickAddPlacement;
    placeholder: string;
  } {
    if (this.laterDrawerOpen) {
      const selectedLater = snapshot.laterTasks[this.laterSelectedIndex];
      return {
        placement: { target: 'later-after', afterTaskId: selectedLater?.id ?? null },
        placeholder: selectedLater ? 'Add task below selected (Later)…' : 'Add task to Later…',
      };
    }

    if (snapshot.phase === 'triage') {
      return {
        placement: { target: 'triage-next' },
        placeholder: 'Add next in Triage…',
      };
    }

    const selected = snapshot.timeline[this.selectedIndex];
    if (selected?.kind === 'task' && !selected.anchored) {
      return {
        placement: { target: 'now-after', afterTaskId: selected.task.id },
        placeholder: 'Add task below cursor…',
      };
    }
    if (selected) {
      const nextLiquid = snapshot.timeline
        .slice(this.selectedIndex + 1)
        .find((s): s is ObsidianTaskSlotView => s.kind === 'task' && !s.anchored);
      return {
        placement: nextLiquid
          ? { target: 'now-after', beforeTaskId: nextLiquid.task.id }
          : { target: 'now-after' },
        placeholder: 'Add task below cursor…',
      };
    }
    return {
      placement: { target: 'now-after' },
      placeholder: 'Add task to Agenda…',
    };
  }

  private openAppendEditor(snapshot: ObsidianViewSnapshot = this.viewModel.getSnapshot()): void {
    this.clearInlineEditors();
    const context = this.resolveAppendContext(snapshot);
    this.appendPlacement = context.placement;
    this.appendPlaceholder = context.placeholder;
    this.appendOpen = true;
    this.appendDraft = '';
    this.pendingFocusTarget = 'append';
    this.render(snapshot);
  }

  private handleKeyDown(ev: DomKeyboardEvent): void {
    if (this.disposed) {
      return;
    }

    // Do not hijack typing inside inputs/textareas; inline handlers manage Enter/Escape/Tab/Ctrl+u.
    if (isEditableTarget(ev.target)) {
      return;
    }

    const key = ev.key;
    const mod = Boolean(ev.ctrlKey || ev.metaKey);
    const snapshot = this.viewModel.getSnapshot();

    // Help overlay captures Escape / ?
    if (this.helpOpen) {
      if (key === 'Escape' || key === '?') {
        ev.preventDefault();
        this.helpOpen = false;
        this.pendingFocusTarget = 'root';
        this.render(snapshot);
      }
      return;
    }

    // Mod+Z / Ctrl+R Undo & Redo
    if (mod && key.toLowerCase() === 'z') {
      ev.preventDefault();
      const canRun = ev.shiftKey ? snapshot.canRedo : snapshot.canUndo;
      if (canRun) {
        this.pendingFocusTarget =
          snapshot.phase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
        this.runAsync(() => (ev.shiftKey ? this.viewModel.redo() : this.viewModel.undo()));
      }
      return;
    }
    if (ev.ctrlKey && !ev.metaKey && !ev.altKey && key.toLowerCase() === 'r') {
      ev.preventDefault();
      if (snapshot.canRedo) {
        this.pendingFocusTarget =
          snapshot.phase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
        this.runAsync(() => this.viewModel.redo());
      }
      return;
    }

    // Global Alt+1/2/3 direct phase jump (even when help is closed and focus is on root)
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase && !this.helpOpen) {
      ev.preventDefault();
      this.switchToPhase(altPhase);
      return;
    }

    // Ignore other Alt/Ctrl/Meta combos so Obsidian global hotkeys (Cmd+P, Cmd+O, etc.) work untouched!
    if (mod || ev.altKey) {
      return;
    }

    // Global Tab / Shift+Tab phase cycle (Dump ↔ Triage ↔ Agenda)
    if (key === 'Tab' && !this.hasOpenInlineEditor()) {
      ev.preventDefault();
      this.cyclePhase(snapshot.phase, ev.shiftKey ? -1 : 1);
      return;
    }

    // Toggle shortcuts overlay
    if (key === '?') {
      ev.preventDefault();
      this.helpOpen = true;
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    // Global phase switching (1 / 2 / 3)
    if (key === '1') {
      ev.preventDefault();
      if (snapshot.phase === 'dump' && !this.laterDrawerOpen && this.dumpNormalMode) {
        this.setDumpNormalMode(false, snapshot);
        this.dumpInputEl?.focus?.();
        return;
      }
      this.switchToPhase('dump');
      return;
    }
    if (key === '2') {
      ev.preventDefault();
      this.switchToPhase('triage');
      return;
    }
    if (key === '3') {
      ev.preventDefault();
      this.switchToPhase('agenda');
      return;
    }

    // Global Undo / Sync / Later / Quick Append
    if (key === 'u') {
      ev.preventDefault();
      if (snapshot.canUndo) {
        this.pendingFocusTarget =
          snapshot.phase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
        this.runAsync(() => this.viewModel.undo());
      }
      return;
    }
    if (key === 'R') {
      ev.preventDefault();
      this.pendingFocusTarget =
        snapshot.phase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
      this.runAsync(() => this.viewModel.reloadFromVault());
      return;
    }
    if (key === 'L') {
      ev.preventDefault();
      this.laterDrawerOpen = !this.laterDrawerOpen;
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    // Later drawer keyboard navigation takes priority when open
    if (this.laterDrawerOpen) {
      if (key === 'a') {
        ev.preventDefault();
        this.openAppendEditor(snapshot);
        return;
      }
      this.handleLaterKeyDown(ev, snapshot);
      return;
    }

    if (key === 'a' && snapshot.phase !== 'dump') {
      ev.preventDefault();
      this.openAppendEditor(snapshot);
      return;
    }

    if (snapshot.phase === 'dump') {
      if (key === 'Escape') {
        ev.preventDefault();
        this.dumpNormalMode = false;
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.finishDump());
      } else if (key === 'i' || key === 'a' || key === 'Enter') {
        ev.preventDefault();
        this.setDumpNormalMode(false, snapshot);
        if (this.dumpInputEl && this.dumpInputEl.isConnected !== false) {
          this.dumpInputEl.focus?.();
        } else {
          this.pendingFocusTarget = 'dump';
          this.render(snapshot);
        }
      }
      return;
    }

    if (snapshot.phase === 'triage') {
      this.handleTriageKeyDown(ev, snapshot);
      return;
    }

    this.handleAgendaKeyDown(ev, snapshot);
  }

  private handleLaterKeyDown(ev: DomKeyboardEvent, snapshot: ObsidianViewSnapshot): void {
    const key = ev.key;
    const tasks = snapshot.laterTasks;

    if (key === 'Escape') {
      ev.preventDefault();
      if (this.searchQuery.length > 0) {
        this.searchQuery = '';
        this.pendingFocusTarget = 'root';
        this.render(snapshot);
        return;
      }
      this.laterDrawerOpen = false;
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    if (key === '/') {
      ev.preventDefault();
      this.openSearchEditor();
      return;
    }

    if (key === 'n' && this.searchQuery.length > 0) {
      ev.preventDefault();
      this.jumpToSearchMatch(snapshot, 1, false);
      return;
    }

    if (key === 'N' && this.searchQuery.length > 0) {
      ev.preventDefault();
      this.jumpToSearchMatch(snapshot, -1, false);
      return;
    }

    if (key === 'j' || key === 'ArrowDown') {
      ev.preventDefault();
      this.selectLaterAt(this.laterSelectedIndex + 1, snapshot);
      return;
    }

    if (key === 'k' || key === 'ArrowUp') {
      ev.preventDefault();
      this.selectLaterAt(this.laterSelectedIndex - 1, snapshot);
      return;
    }

    if (key === 'g') {
      ev.preventDefault();
      this.selectLaterAt(0, snapshot);
      return;
    }

    if (key === 'G') {
      ev.preventDefault();
      this.selectLaterAt(tasks.length - 1, snapshot);
      return;
    }

    const selected = tasks[this.laterSelectedIndex];
    if (!selected) {
      return;
    }

    if (key === 'l' || key === 'Enter') {
      ev.preventDefault();
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.promoteToNow(selected.id));
      return;
    }

    if (key === 'x' || key === ' ') {
      ev.preventDefault();
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.setTaskStatus(selected.id, 'done'));
      return;
    }

    if (key === 'r') {
      ev.preventDefault();
      this.openRenameEditorForTask(selected, false);
      return;
    }

    if (key === 'o' && this.onOpenTask) {
      ev.preventDefault();
      this.runAsync(async () => this.onOpenTask!(selected.id));
    }
  }

  private handleTriageKeyDown(ev: DomKeyboardEvent, snapshot: ObsidianViewSnapshot): void {
    const key = ev.key;

    if (key === 'l' || key === 'ArrowRight') {
      ev.preventDefault();
      if (snapshot.triageCard) {
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.triageDecision('now'));
      }
      return;
    }

    if (key === 'h' || key === 'ArrowLeft') {
      ev.preventDefault();
      if (snapshot.triageCard) {
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.triageDecision('later'));
      }
      return;
    }

    if (key === 'A') {
      ev.preventDefault();
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.acceptAllTriage());
      return;
    }

    if (key === 'r' && snapshot.triageCard) {
      ev.preventDefault();
      this.openRenameEditorForTask(snapshot.triageCard, false);
      return;
    }

    if (key === 'o' && snapshot.triageCard && this.onOpenTask) {
      ev.preventDefault();
      this.runAsync(async () => this.onOpenTask!(snapshot.triageCard!.id));
      return;
    }

    if (key === 'Enter' && !snapshot.triageCard) {
      ev.preventDefault();
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.setPhase('agenda'));
    }
  }

  private handleAgendaKeyDown(ev: DomKeyboardEvent, snapshot: ObsidianViewSnapshot): void {
    const key = ev.key;
    const timeline = snapshot.timeline;

    if (key === 'Escape' && this.searchQuery.length > 0) {
      ev.preventDefault();
      this.searchQuery = '';
      this.pendingFocusTarget = 'root';
      this.render(snapshot);
      return;
    }

    if (key === '/') {
      ev.preventDefault();
      this.openSearchEditor();
      return;
    }

    if (key === 'n' && this.searchQuery.length > 0) {
      ev.preventDefault();
      this.jumpToSearchMatch(snapshot, 1, false);
      return;
    }

    if (key === 'N' && this.searchQuery.length > 0) {
      ev.preventDefault();
      this.jumpToSearchMatch(snapshot, -1, false);
      return;
    }

    if (key === 'j' || (key === 'ArrowDown' && !ev.shiftKey)) {
      ev.preventDefault();
      this.selectSlotAt(this.selectedIndex + 1, snapshot);
      return;
    }

    if (key === 'k' || (key === 'ArrowUp' && !ev.shiftKey)) {
      ev.preventDefault();
      this.selectSlotAt(this.selectedIndex - 1, snapshot);
      return;
    }

    if (key === 'g') {
      ev.preventDefault();
      this.selectSlotAt(0, snapshot);
      return;
    }

    if (key === 'G') {
      ev.preventDefault();
      this.selectSlotAt(timeline.length - 1, snapshot);
      return;
    }

    const selected = timeline[this.selectedIndex];
    if (!selected) {
      return;
    }

    if (selected.kind === 'ghost') {
      if (key === 'm' || key === 'Enter') {
        ev.preventDefault();
        this.openGhostEditor(selected);
      }
      return;
    }

    const task = selected.task;

    if (key === 'J' || (key === 'ArrowDown' && ev.shiftKey)) {
      ev.preventDefault();
      if (!selected.anchored && this.canReorderLiquid(snapshot, task.id, 1)) {
        this.selectedSlotKey = `task:${task.id}`;
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.reorderLiquid(task.id, 1));
      }
      return;
    }

    if (key === 'K' || (key === 'ArrowUp' && ev.shiftKey)) {
      ev.preventDefault();
      if (!selected.anchored && this.canReorderLiquid(snapshot, task.id, -1)) {
        this.selectedSlotKey = `task:${task.id}`;
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.reorderLiquid(task.id, -1));
      }
      return;
    }

    if (key === '+' || key === '=' || key === ']') {
      ev.preventDefault();
      this.selectedSlotKey = `task:${task.id}`;
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.stepDuration(task.id, 'up'));
      return;
    }

    if (key === '-' || key === '[') {
      ev.preventDefault();
      this.selectedSlotKey = `task:${task.id}`;
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.stepDuration(task.id, 'down'));
      return;
    }

    if (key === 'S') {
      ev.preventDefault();
      this.openAnchorEditor(selected);
      return;
    }

    if (key === 's') {
      ev.preventDefault();
      this.selectedSlotKey = `task:${task.id}`;
      this.pendingFocusTarget = 'root';
      if (selected.anchored) {
        this.runAsync(() => this.viewModel.unanchorStone(task.id));
      } else {
        this.runAsync(() => this.viewModel.anchorStoneAtCurrentPosition(task.id));
      }
      return;
    }

    if (key === 'r') {
      ev.preventDefault();
      this.openRenameEditor(selected);
      return;
    }

    if (key === 'x' || key === ' ') {
      ev.preventDefault();
      this.selectedSlotKey = null;
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.setTaskStatus(task.id, 'done'));
      return;
    }

    if (key === 'd') {
      ev.preventDefault();
      this.selectedSlotKey = null;
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.deferToLater(task.id));
      return;
    }

    if (key === 'o' || key === 'Enter') {
      if (this.onOpenTask) {
        ev.preventDefault();
        this.runAsync(async () => this.onOpenTask!(task.id));
      }
    }
  }

  private el(
    tag: string,
    className?: string,
    text?: string,
    attrs?: Record<string, string>,
  ): DomElement {
    const node = this.doc.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        node.setAttribute(key, value);
      }
    }
    return node;
  }

  private button(
    label: string,
    className: string,
    action: string,
    onClick: () => void,
    options: { disabled?: boolean; title?: string; extraAttrs?: Record<string, string> } = {},
  ): DomElement {
    const btn = this.el('button', className, label, {
      'data-action': action,
      ...options.extraAttrs,
    });
    btn.type = 'button';
    if (options.disabled) {
      btn.disabled = true;
    }
    if (options.title) {
      btn.title = options.title;
    }
    btn.addEventListener('click', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!btn.disabled && !this.disposed) {
        onClick();
      }
    });
    return btn;
  }

  private updateDumpPhaseInPlace(snapshot: ObsidianViewSnapshot): void {
    this.lastRenderedState = this.viewModel.engine.state;
    if (this.clockEl) {
      this.clockEl.textContent = snapshot.nowFormatted;
    }
    if (this.laterToggleBtnEl) {
      this.laterToggleBtnEl.textContent =
        snapshot.laterTasks.length > 0 ? `Later ${snapshot.laterTasks.length}` : 'Later';
    }
    if (this.undoBtnEl) {
      this.undoBtnEl.disabled = !snapshot.canUndo;
    }
    if (this.redoBtnEl) {
      this.redoBtnEl.disabled = !snapshot.canRedo;
      this.redoBtnEl.classList.toggle('sns-is-hidden', !snapshot.canRedo);
    }
    if (this.triageTabEl) {
      if (snapshot.triageCount > 0) {
        if (!this.triageCountBadgeEl) {
          this.triageCountBadgeEl = this.el('span', 'sns-tab-count', String(snapshot.triageCount));
          this.triageTabEl.appendChild(this.triageCountBadgeEl);
        } else {
          this.triageCountBadgeEl.textContent = String(snapshot.triageCount);
        }
      } else if (this.triageCountBadgeEl) {
        this.triageTabEl.removeChild(this.triageCountBadgeEl);
        this.triageCountBadgeEl = null;
      }
    }
    if (this.dumpCountEl) {
      this.dumpCountEl.textContent =
        snapshot.triageCount === 0 ? '' : `${snapshot.triageCount} queued`;
    }
    if (this.footerStatusEl) {
      clearElement(this.footerStatusEl);
      if (snapshot.statusMessage) {
        const toneClass = snapshot.statusTone === 'error' ? 'is-error' : 'is-info';
        this.footerStatusEl.appendChild(
          this.el('span', `sns-status ${toneClass}`, snapshot.statusMessage, {
            'data-role': 'status',
          }),
        );
      }
    }
    const target = this.pendingFocusTarget;
    this.pendingFocusTarget = null;
    const dumpIsActivelyFocused =
      this.dumpInputEl !== null &&
      this.doc.activeElement === this.dumpInputEl &&
      !this.dumpNormalMode;
    if (target === 'dump' && this.dumpInputEl) {
      this.dumpInputEl.focus?.();
    } else if (target === 'root' && this.rootEl && !dumpIsActivelyFocused) {
      this.rootEl.focus?.();
    }
  }

  private updateAgendaClockInPlace(snapshot: ObsidianViewSnapshot): boolean {
    if (
      this.slotCardEls.length === 0 ||
      this.slotCardEls.length !== snapshot.timeline.length ||
      this.slotTimeEls.length !== snapshot.timeline.length ||
      this.renderedSlotKeys.length !== snapshot.timeline.length ||
      this.renderedSlotDurations.length !== snapshot.timeline.length
    ) {
      return false;
    }

    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i]!;
      if (slotKey(slot) !== this.renderedSlotKeys[i]) {
        return false;
      }
      const duration = slot.kind === 'ghost' ? slot.durationMinutes : slot.rollupDurationMinutes;
      if (duration !== this.renderedSlotDurations[i]) {
        return false;
      }
    }

    if (this.clockEl) {
      this.clockEl.textContent = snapshot.nowFormatted;
    }
    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i]!;
      this.slotTimeEls[i]!.textContent = `${slot.startFormatted} – ${slot.endFormatted}`;
    }
    return true;
  }

  private render(snapshot: ObsidianViewSnapshot): void {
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
    const sameChrome =
      this.rootEl !== null &&
      snapshot.phase === this.lastRenderedPhase &&
      this.laterDrawerOpen === this.lastRenderedLaterOpen &&
      this.helpOpen === this.lastRenderedHelpOpen;

    // Fast path 0: Never tear down an open inline input (quick-add, rename, stone time, ghost, search)
    // due to background clock ticks or VaultSync updates while the user is actively typing.
    if (
      sameChrome &&
      this.hasOpenInlineEditor() &&
      this.activeInlineInputEl !== null &&
      this.activeInlineInputEl.isConnected !== false &&
      (this.pendingFocusTarget === null || this.pendingFocusTarget === 'root')
    ) {
      this.pendingFocusTarget = null;
      if (this.clockEl) {
        this.clockEl.textContent = snapshot.nowFormatted;
      }
      this.deferredSnapshot = snapshot;
      return;
    }

    // Fast path 1: Clock-only tick when not displaying a live Agenda
    if (
      sameChrome &&
      this.clockEl !== null &&
      engineState === this.lastRenderedState &&
      snapshot.phase !== 'agenda' &&
      this.pendingFocusTarget === null
    ) {
      this.clockEl.textContent = snapshot.nowFormatted;
      return;
    }

    // Fast path 1b: Routine Agenda minute tick where slot order & durations are unchanged —
    // patch only clock + slot timestamps in-place (zero DOM teardown / zero mobile scroll reset!)
    if (
      sameChrome &&
      this.clockEl !== null &&
      engineState === this.lastRenderedState &&
      snapshot.phase === 'agenda' &&
      !this.hasOpenInlineEditor() &&
      this.pendingFocusTarget === null &&
      this.updateAgendaClockInPlace(snapshot)
    ) {
      return;
    }

    // Fast path 2: Stay in Phase 1 Brain Dump without EVER unmounting the live dump <input>
    if (
      sameChrome &&
      snapshot.phase === 'dump' &&
      !this.laterDrawerOpen &&
      !this.helpOpen &&
      this.dumpInputEl !== null &&
      this.dumpInputEl.isConnected !== false
    ) {
      this.updateDumpPhaseInPlace(snapshot);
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

    // Clear stale inline editors if their target disappeared
    if (this.anchoringTaskId) {
      const exists = snapshot.timeline.some(
        (slot) => slot.kind === 'task' && slot.task.id === this.anchoringTaskId,
      );
      if (!exists) {
        this.anchoringTaskId = null;
        this.anchorDraft = '';
        this.anchoringReferenceDate = null;
      }
    }
    if (this.renamingTaskId) {
      const existsInTimeline = snapshot.timeline.some(
        (slot) => slot.kind === 'task' && slot.task.id === this.renamingTaskId,
      );
      const existsInTriage = snapshot.triageCard?.id === this.renamingTaskId;
      const existsInLater =
        this.laterDrawerOpen &&
        snapshot.laterTasks.some((task) => task.id === this.renamingTaskId);
      if (!existsInTimeline && !existsInTriage && !existsInLater) {
        this.renamingTaskId = null;
        this.renameDraft = '';
      }
    }
    if (this.materializingGhostKey) {
      const exists = snapshot.timeline.some(
        (slot) => slot.kind === 'ghost' && ghostKey(slot.ghost) === this.materializingGhostKey,
      );
      if (!exists) {
        this.materializingGhostKey = null;
        this.ghostDraft = '';
      }
    }

    this.resetDomRefs();
    this.deferredSnapshot = null;

    const focusTargets = new Map<string, DomElement>();

    clearElement(this.container);
    const root = this.el('div', 'sns-root', undefined, {
      'data-phase': snapshot.phase,
      tabindex: '-1',
    });
    root.tabIndex = -1;
    this.rootEl = root;
    focusTargets.set('root', root);

    const shell = this.el('div', 'sns-shell');
    root.appendChild(shell);

    shell.appendChild(this.renderHeader(snapshot));

    const body = this.el('div', 'sns-body');
    shell.appendChild(body);

    if (this.appendOpen && (snapshot.phase !== 'dump' || this.laterDrawerOpen)) {
      const { bar, input } = this.renderQuickAppendBar();
      this.activeInlineInputEl = input;
      focusTargets.set('append', input);
      body.appendChild(bar);
    }

    if (this.searchOpen && snapshot.phase !== 'dump') {
      const { bar, input } = this.renderSearchBar(snapshot);
      this.activeInlineInputEl = input;
      focusTargets.set('search', input);
      body.appendChild(bar);
    }

    if (snapshot.phase === 'dump') {
      const { section, input } = this.renderDumpPhase(snapshot);
      this.dumpInputEl = input;
      focusTargets.set('dump', input);
      body.appendChild(section);
    } else if (snapshot.phase === 'triage') {
      body.appendChild(this.renderTriagePhase(snapshot, focusTargets));
    } else {
      body.appendChild(this.renderAgendaPhase(snapshot, focusTargets));
    }

    if (this.laterDrawerOpen) {
      body.appendChild(this.renderLaterDrawer(snapshot.laterTasks, focusTargets));
    }

    shell.appendChild(this.renderFooter(snapshot));

    if (this.helpOpen) {
      root.appendChild(this.renderHelpOverlay(snapshot));
    }

    // Attach the entire tree BEFORE focusing any element (detached .focus() is a no-op in browsers/Electron)
    this.container.appendChild(root);

    this.lastRenderedPhase = snapshot.phase;
    this.lastRenderedState = engineState;
    this.lastRenderedLaterOpen = this.laterDrawerOpen;
    this.lastRenderedHelpOpen = this.helpOpen;

    // Restore focus cleanly without stealing focus from other Obsidian panes during background ticks
    const target = this.pendingFocusTarget;
    this.pendingFocusTarget = null;

    let resolvedFocusKey: string | null = null;
    if (target !== null) {
      resolvedFocusKey = target;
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
      const focusEl = focusTargets.get(resolvedFocusKey);
      if (focusEl) {
        focusEl.focus?.();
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

  private renderHeader(snapshot: ObsidianViewSnapshot): DomElement {
    const header = this.el('header', 'sns-header');

    const tabs = this.el('nav', 'sns-tabs', undefined, { 'aria-label': 'Workflow phases' });
    tabs.appendChild(
      this.renderPhaseTab('1', 'Dump', snapshot.phase === 'dump', 'phase-dump', () => {
        this.switchToPhase('dump');
      }).button,
    );
    const triageTab = this.renderPhaseTab(
      '2',
      'Triage',
      snapshot.phase === 'triage',
      'phase-triage',
      () => {
        this.switchToPhase('triage');
      },
      snapshot.triageCount > 0 ? snapshot.triageCount : undefined,
    );
    this.triageTabEl = triageTab.button;
    this.triageCountBadgeEl = triageTab.countEl;
    tabs.appendChild(triageTab.button);
    tabs.appendChild(
      this.renderPhaseTab('3', 'Agenda', snapshot.phase === 'agenda', 'phase-agenda', () => {
        this.switchToPhase('agenda');
      }).button,
    );
    header.appendChild(tabs);

    const toolbar = this.el('div', 'sns-toolbar');

    const laterBtn = this.button(
      snapshot.laterTasks.length > 0 ? `Later ${snapshot.laterTasks.length}` : 'Later',
      `sns-ghost-btn${this.laterDrawerOpen ? ' is-active' : ''}`,
      'toggle-later',
      () => {
        this.laterDrawerOpen = !this.laterDrawerOpen;
        this.pendingFocusTarget = 'root';
        this.render(this.viewModel.getSnapshot());
      },
      { title: 'Toggle Later drawer (L)' },
    );
    this.laterToggleBtnEl = laterBtn;
    toolbar.appendChild(laterBtn);

    const undoBtn = this.button(
      '↶',
      'sns-ghost-icon',
      'undo',
      () => {
        if (!this.viewModel.getSnapshot().canUndo) {
          return;
        }
        this.pendingFocusTarget =
          this.lastRenderedPhase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
        this.runAsync(() => this.viewModel.undo());
      },
      { disabled: !snapshot.canUndo, title: 'Undo (u)' },
    );
    this.undoBtnEl = undoBtn;
    toolbar.appendChild(undoBtn);

    const redoBtn = this.button(
      '↷',
      `sns-ghost-icon${snapshot.canRedo ? '' : ' sns-is-hidden'}`,
      'redo',
      () => {
        if (!this.viewModel.getSnapshot().canRedo) {
          return;
        }
        this.pendingFocusTarget =
          this.lastRenderedPhase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
        this.runAsync(() => this.viewModel.redo());
      },
      { disabled: !snapshot.canRedo, title: 'Redo (Ctrl+r)' },
    );
    this.redoBtnEl = redoBtn;
    toolbar.appendChild(redoBtn);

    toolbar.appendChild(
      this.button(
        '↻',
        'sns-ghost-icon',
        'reload',
        () => {
          this.pendingFocusTarget =
            this.lastRenderedPhase === 'dump' && !this.dumpNormalMode ? 'dump' : 'root';
          this.runAsync(() => this.viewModel.reloadFromVault());
        },
        { title: 'Sync from Vault (R)' },
      ),
    );

    toolbar.appendChild(
      this.button(
        '?',
        `sns-ghost-icon${this.helpOpen ? ' is-active' : ''}`,
        'toggle-help',
        () => {
          this.helpOpen = !this.helpOpen;
          this.pendingFocusTarget = 'root';
          this.render(this.viewModel.getSnapshot());
        },
        { title: 'Keyboard shortcuts (?)' },
      ),
    );

    const clockEl = this.el('span', 'sns-clock', snapshot.nowFormatted, { 'data-role': 'clock' });
    this.clockEl = clockEl;
    toolbar.appendChild(clockEl);

    header.appendChild(toolbar);
    return header;
  }

  private renderPhaseTab(
    shortcut: string,
    label: string,
    active: boolean,
    action: string,
    onClick: () => void,
    count?: number,
  ): { button: DomElement; countEl: DomElement | null } {
    const btn = this.el('button', `sns-tab${active ? ' is-active' : ''}`, undefined, {
      'data-action': action,
    });
    btn.type = 'button';
    btn.title = `${label} (${shortcut})`;
    btn.appendChild(this.el('span', 'sns-tab-key', shortcut));
    btn.appendChild(this.el('span', 'sns-tab-label', label));
    let countEl: DomElement | null = null;
    if (count !== undefined) {
      countEl = this.el('span', 'sns-tab-count', String(count));
      btn.appendChild(countEl);
    }
    btn.addEventListener('click', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!this.disposed) {
        onClick();
      }
    });
    return { button: btn, countEl };
  }

  private canReorderLiquid(snapshot: ObsidianViewSnapshot, taskId: string, delta: -1 | 1): boolean {
    const liquidIds = snapshot.timeline
      .filter((s): s is ObsidianTaskSlotView => s.kind === 'task' && !s.anchored)
      .map((s) => s.task.id);
    const pos = liquidIds.indexOf(taskId);
    const nextPos = pos + delta;
    return pos !== -1 && nextPos >= 0 && nextPos < liquidIds.length;
  }

  private renderDumpPhase(
    snapshot: ObsidianViewSnapshot,
  ): { section: DomElement; input: DomElement } {
    const section = this.el('div', 'sns-dump-section', undefined, { 'data-role': 'dump-view' });
    const stage = this.el('div', 'sns-dump-stage', undefined, { 'data-role': 'dump-stage' });

    const promptRow = this.el(
      'div',
      `sns-dump-prompt${this.dumpNormalMode ? ' is-normal' : ''}`,
      undefined,
      {
        'data-role': 'dump-prompt',
        'data-dump-mode': this.dumpNormalMode ? 'normal' : 'insert',
      },
    );
    this.dumpPromptEl = promptRow;

    const input = this.el('input', 'sns-dump-input', undefined, {
      'data-role': 'dump-input',
      'data-focus-key': 'dump',
      enterkeyhint: 'send',
    });
    input.type = 'text';
    input.placeholder = 'Write a thought…';
    input.value = this.dumpDraft;

    const submit = (): void => {
      const value = input.value ?? '';
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        return;
      }
      const isDone = trimmed.toLowerCase() === 'done';
      this.dumpDraft = '';
      this.dumpNormalMode = false;
      input.value = '';
      this.pendingFocusTarget = isDone ? 'root' : 'dump';
      this.runAsync(() => this.viewModel.submitDumpLine(value));
    };

    input.addEventListener('focus', () => {
      this.pendingFocusTarget = null;
      if (this.dumpNormalMode && !this.disposed) {
        this.setDumpNormalMode(false, this.viewModel.getSnapshot());
      }
    });
    input.addEventListener('input', () => {
      this.pendingFocusTarget = null;
      this.dumpDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        this.switchToPhase(altPhase);
        return;
      }
      if (ev.key === 'Tab' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        ev.stopPropagation();
        this.cyclePhase('dump', ev.shiftKey ? -1 : 1);
        return;
      }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        submit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.setDumpNormalMode(true, this.viewModel.getSnapshot());
        input.blur?.();
        this.rootEl?.focus?.();
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
        ev.preventDefault();
        ev.stopPropagation();
        this.dumpDraft = '';
        input.value = '';
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'w') {
        ev.preventDefault();
        ev.stopPropagation();
        this.dumpDraft = deleteLastWord(input.value ?? '');
        input.value = this.dumpDraft;
      }
    });

    promptRow.appendChild(input);
    stage.appendChild(promptRow);

    const metaRow = this.el('div', 'sns-dump-meta');
    const countEl = this.el(
      'span',
      'sns-dump-count',
      snapshot.triageCount === 0 ? '' : `${snapshot.triageCount} queued`,
      { 'data-role': 'dump-queue-count' },
    );
    this.dumpCountEl = countEl;
    metaRow.appendChild(countEl);
    stage.appendChild(metaRow);

    section.addEventListener('click', () => {
      if (!this.disposed && !this.dumpNormalMode && this.doc.activeElement !== input) {
        input.focus?.();
      }
    });

    section.appendChild(stage);
    return { section, input };
  }

  private renderQuickAppendBar(): { bar: DomElement; input: DomElement } {
    const bar = this.el('div', 'sns-quick-append', undefined, { 'data-role': 'append-bar' });
    bar.appendChild(this.el('span', 'sns-prompt-glyph', '+'));

    const input = this.el('input', 'sns-inline-input sns-append-input', undefined, {
      'data-role': 'append-input',
      'data-focus-key': 'append',
    });
    input.type = 'text';
    input.placeholder = this.appendPlaceholder;
    input.value = this.appendDraft;

    const commit = (): void => {
      const value = input.value ?? '';
      const placement = this.appendPlacement;
      this.appendDraft = '';
      input.value = '';
      if (value.trim().length === 0) {
        this.appendOpen = false;
        this.pendingFocusTarget = 'root';
        this.render(this.viewModel.getSnapshot());
        return;
      }
      this.appendOpen = false;
      this.pendingFocusTarget = 'root';
      this.runAsync(async () => {
        const created = await this.viewModel.appendThought(value, placement);
        if (!created || this.disposed) {
          return;
        }
        const fresh = this.viewModel.getSnapshot();
        if (placement.target === 'now-after') {
          const insertedIdx = fresh.timeline.findIndex(
            (slot) => slot.kind === 'task' && slot.task.id === created.id,
          );
          if (insertedIdx !== -1) {
            this.selectSlotAt(insertedIdx, fresh);
          }
        } else if (placement.target === 'later-after') {
          const insertedIdx = fresh.laterTasks.findIndex((t) => t.id === created.id);
          if (insertedIdx !== -1) {
            this.selectLaterAt(insertedIdx, fresh);
          }
        }
      });
    };

    const cancel = (): void => {
      this.appendOpen = false;
      this.appendDraft = '';
      this.pendingFocusTarget = 'root';
      this.render(this.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      this.appendDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
        ev.preventDefault();
        ev.stopPropagation();
        this.appendDraft = '';
        input.value = '';
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'w') {
        ev.preventDefault();
        ev.stopPropagation();
        this.appendDraft = deleteLastWord(input.value ?? '');
        input.value = this.appendDraft;
      }
    });

    bar.appendChild(input);
    bar.appendChild(
      this.button('Add', 'sns-btn-primary sns-btn-compact', 'triage-append', commit),
    );
    bar.appendChild(this.button('×', 'sns-ghost-icon', 'append-cancel', cancel));

    return { bar, input };
  }

  private renderSearchBar(snapshot: ObsidianViewSnapshot): { bar: DomElement; input: DomElement } {
    const bar = this.el('div', 'sns-search-bar', undefined, { 'data-role': 'search-bar' });
    bar.appendChild(this.el('span', 'sns-prompt-glyph', '/'));

    const input = this.el('input', 'sns-inline-input sns-append-input', undefined, {
      'data-role': 'search-input',
      'data-focus-key': 'search',
    });
    input.type = 'text';
    input.placeholder = 'Jump to task…';
    input.value = this.searchDraft;

    const commit = (): void => {
      const value = (input.value ?? '').trim();
      this.searchOpen = false;
      this.searchDraft = '';
      this.searchQuery = value;
      this.pendingFocusTarget = 'root';
      const fresh = this.viewModel.getSnapshot();
      this.render(fresh);
      if (value.length > 0) {
        this.jumpToSearchMatch(fresh, 1, true);
      }
    };

    const cancel = (): void => {
      this.searchOpen = false;
      this.searchDraft = '';
      this.pendingFocusTarget = 'root';
      this.render(this.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      this.searchDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
        ev.preventDefault();
        ev.stopPropagation();
        this.searchDraft = '';
        input.value = '';
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'w') {
        ev.preventDefault();
        ev.stopPropagation();
        this.searchDraft = deleteLastWord(input.value ?? '');
        input.value = this.searchDraft;
      }
    });

    bar.appendChild(input);
    bar.appendChild(this.button('Jump', 'sns-btn-primary sns-btn-compact', 'search-confirm', commit));
    bar.appendChild(this.button('×', 'sns-ghost-icon', 'search-cancel', cancel));

    return { bar, input };
  }

  private renderTriagePhase(
    snapshot: ObsidianViewSnapshot,
    focusTargets: Map<string, DomElement>,
  ): DomElement {
    const section = this.el('div', 'sns-triage-section', undefined, { 'data-role': 'triage-view' });

    if (!snapshot.triageCard) {
      const emptyWrap = this.el('div', 'sns-empty-state');
      emptyWrap.appendChild(this.el('div', 'sns-empty', 'Queue clear.'));
      emptyWrap.appendChild(
        this.button(
          'Open Agenda →',
          'sns-ghost-btn is-accent',
          'phase-agenda',
          () => {
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.setPhase('agenda'));
          },
          { title: 'Switch to Agenda (3 / Enter)' },
        ),
      );
      section.appendChild(emptyWrap);
      return section;
    }

    section.appendChild(
      this.renderSwipeCard(snapshot.triageCard, snapshot.triageCount, focusTargets),
    );

    const controls = this.el('div', 'sns-triage-actions');
    controls.appendChild(
      this.renderKeyedAction('h', '← Later', 'sns-ghost-btn sns-btn-later', 'triage-later', () => {
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.triageDecision('later'));
      }),
    );
    controls.appendChild(
      this.renderKeyedAction('A', 'Accept all', 'sns-ghost-btn', 'triage-accept-all', () => {
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.acceptAllTriage());
      }),
    );
    controls.appendChild(
      this.renderKeyedAction('l', 'Now →', 'sns-ghost-btn sns-btn-now', 'triage-now', () => {
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.triageDecision('now'));
      }),
    );
    section.appendChild(controls);

    if (snapshot.triageUpcoming.length > 0) {
      const upNext = this.el('div', 'sns-triage-upcoming');
      const list = this.el('ul', 'sns-quiet-list');
      for (const task of snapshot.triageUpcoming.slice(0, 4)) {
        list.appendChild(this.el('li', 'sns-quiet-item', task.title));
      }
      upNext.appendChild(list);
      section.appendChild(upNext);
    }

    return section;
  }

  private renderKeyedAction(
    shortcut: string,
    label: string,
    className: string,
    action: string,
    onClick: () => void,
  ): DomElement {
    const btn = this.el('button', className, undefined, { 'data-action': action });
    btn.type = 'button';
    btn.appendChild(this.el('kbd', 'sns-kbd', shortcut));
    btn.appendChild(this.el('span', undefined, label));
    btn.addEventListener('click', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!this.disposed) {
        onClick();
      }
    });
    return btn;
  }

  private renderSwipeCard(
    task: TaskNode,
    remainingCount: number,
    focusTargets: Map<string, DomElement>,
  ): DomElement {
    const isRenaming = this.renamingTaskId === task.id;
    const card = this.el('div', `sns-triage-card${isRenaming ? ' is-editing' : ''}`, undefined, {
      'data-role': 'triage-card',
      'data-task-id': task.id,
    });

    card.appendChild(
      this.el('div', 'sns-triage-meta', `1 / ${remainingCount}  ·  ${task.duration}m`),
    );

    if (isRenaming) {
      const { form, input } = this.renderInlineRenameForm(task);
      this.activeInlineInputEl = input;
      focusTargets.set('rename', input);
      card.appendChild(form);
      return card;
    }

    card.appendChild(
      this.el('div', 'sns-triage-title', task.title, { 'data-role': 'triage-title' }),
    );

    let activePointerId: number | null = null;
    let startX = 0;
    let pendingDeltaX = 0;
    let swipeZone: -1 | 0 | 1 = 0;

    const applyDragFrame = (deltaX: number): void => {
      const rotation = Math.max(-10, Math.min(10, deltaX / 20));
      card.style.transform = `translate3d(${deltaX}px, 0, 0) rotate(${rotation.toFixed(1)}deg)`;
      const nextZone: -1 | 0 | 1 =
        deltaX >= this.swipeThresholdPx ? 1 : deltaX <= -this.swipeThresholdPx ? -1 : 0;
      if (nextZone !== swipeZone) {
        swipeZone = nextZone;
        card.classList.toggle('swipe-now', nextZone === 1);
        card.classList.toggle('swipe-later', nextZone === -1);
      }
    };

    const cancelSwipeRaf = (): void => {
      if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(this.swipeRafId);
        this.swipeRafId = null;
      }
    };

    const resetVisual = (): void => {
      cancelSwipeRaf();
      card.style.transform = '';
      swipeZone = 0;
      card.classList.remove('swipe-now', 'swipe-later', 'is-dragging');
    };

    card.addEventListener('pointerdown', (ev: DomPointerEvent) => {
      if (ev.button !== undefined && ev.button !== 0) {
        return;
      }
      activePointerId = ev.pointerId;
      startX = ev.clientX;
      pendingDeltaX = 0;
      swipeZone = 0;
      this.isDraggingCard = true;
      card.classList.add('is-dragging');
      card.setPointerCapture?.(ev.pointerId);
    });

    card.addEventListener('pointermove', (ev: DomPointerEvent) => {
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      pendingDeltaX = ev.clientX - startX;
      if (typeof globalThis.requestAnimationFrame === 'function') {
        if (this.swipeRafId === null) {
          this.swipeRafId = globalThis.requestAnimationFrame(() => {
            this.swipeRafId = null;
            if (!this.disposed && activePointerId !== null) {
              applyDragFrame(pendingDeltaX);
            }
          });
        }
      } else {
        applyDragFrame(pendingDeltaX);
      }
    });

    const finishDrag = (ev: DomPointerEvent, cancelled: boolean): void => {
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      const deltaX = cancelled ? 0 : ev.clientX - startX;
      const pointerId = activePointerId;
      activePointerId = null;
      this.isDraggingCard = false;
      card.releasePointerCapture?.(pointerId);
      resetVisual();

      const pending = this.deferredSnapshot;
      this.deferredSnapshot = null;

      const committed = !cancelled && Math.abs(deltaX) >= this.swipeThresholdPx;
      if (!cancelled && deltaX !== 0) {
        if (committed) {
          this.pendingFocusTarget = 'root';
        }
        this.runAsync(() => this.viewModel.handleSwipeEnd(deltaX, this.swipeThresholdPx));
      }
      if (!committed && pending) {
        this.render(pending);
      }
    };

    card.addEventListener('pointerup', (ev: DomPointerEvent) => finishDrag(ev, false));
    card.addEventListener('pointercancel', (ev: DomPointerEvent) => finishDrag(ev, true));

    return card;
  }

  private renderAgendaPhase(
    snapshot: ObsidianViewSnapshot,
    focusTargets: Map<string, DomElement>,
  ): DomElement {
    const section = this.el('div', 'sns-agenda-section', undefined, { 'data-role': 'agenda-view' });

    if (snapshot.timeline.length === 0) {
      const emptyWrap = this.el('div', 'sns-empty-state');
      emptyWrap.appendChild(this.el('div', 'sns-empty', 'Stream is clear.'));
      emptyWrap.appendChild(
        this.button(
          'Capture a thought',
          'sns-ghost-btn is-accent',
          'phase-dump',
          () => {
            this.pendingFocusTarget = 'dump';
            this.runAsync(() => this.viewModel.setPhase('dump'));
          },
          { title: 'Switch to Brain Dump (1)' },
        ),
      );
      section.appendChild(emptyWrap);
      return section;
    }

    const list = this.el('div', 'sns-timeline-list', undefined, { 'data-role': 'timeline-list' });
    const liquidIds = snapshot.timeline
      .filter((s): s is ObsidianTaskSlotView => s.kind === 'task' && !s.anchored)
      .map((s) => s.task.id);

    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i]!;
      const isSelected = !this.laterDrawerOpen && i === this.selectedIndex;
      let cardEl: DomElement;
      if (slot.kind === 'ghost') {
        cardEl = this.renderGhostCard(slot, i, isSelected, snapshot, focusTargets);
      } else {
        const liquidPos = liquidIds.indexOf(slot.task.id);
        cardEl = this.renderTaskCard(
          slot,
          i,
          isSelected,
          snapshot,
          {
            canMoveUp: liquidPos > 0,
            canMoveDown: liquidPos !== -1 && liquidPos < liquidIds.length - 1,
          },
          focusTargets,
        );
      }
      this.slotCardEls.push(cardEl);
      this.renderedSlotKeys.push(slotKey(slot));
      this.renderedSlotDurations.push(
        slot.kind === 'ghost' ? slot.durationMinutes : slot.rollupDurationMinutes,
      );
      list.appendChild(cardEl);
    }

    section.appendChild(list);
    return section;
  }

  private renderTaskCard(
    slot: ObsidianTaskSlotView,
    index: number,
    isSelected: boolean,
    snapshot: ObsidianViewSnapshot,
    reorder: { canMoveUp: boolean; canMoveDown: boolean },
    focusTargets: Map<string, DomElement>,
  ): DomElement {
    const isEditing =
      this.anchoringTaskId === slot.task.id || this.renamingTaskId === slot.task.id;
    const isSearchMatch =
      this.searchQuery.length > 0 &&
      slot.task.title.toLowerCase().includes(this.searchQuery.toLowerCase());
    const classes = [
      'sns-slot-card',
      slot.anchored ? 'is-stone' : 'is-liquid',
      isSelected ? 'is-selected' : '',
      isEditing ? 'is-editing' : '',
      isSearchMatch ? 'is-search-match' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const card = this.el('div', classes, undefined, {
      'data-slot-kind': 'task',
      'data-task-id': slot.task.id,
      'data-anchored': String(slot.anchored),
      'data-selected': String(isSelected),
    });

    card.addEventListener('click', () => {
      if (!this.disposed && !isEditing && this.selectedIndex !== index) {
        this.selectSlotAt(index, this.viewModel.getSnapshot());
      }
    });

    const main = this.el('div', 'sns-slot-main');
    const timeBtn = this.el(
      'button',
      'sns-slot-time',
      `${slot.startFormatted} – ${slot.endFormatted}`,
      {
        'data-role': 'slot-time',
        'data-action': 'reschedule-anchor',
        'data-task-id': slot.task.id,
      },
    );
    this.slotTimeEls.push(timeBtn);
    timeBtn.type = 'button';
    timeBtn.title = 'Set / reschedule Stone time (S)';
    timeBtn.addEventListener('click', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!this.disposed) {
        this.selectedIndex = index;
        const freshSlot = this.viewModel.getSnapshot().timeline[index];
        this.openAnchorEditor(freshSlot?.kind === 'task' ? freshSlot : slot);
      }
    });
    main.appendChild(timeBtn);

    if (slot.anchored) {
      main.appendChild(this.el('span', 'sns-badge-stone', '◆', { title: 'Anchored Stone (Kő)' }));
    }

    if (this.renamingTaskId === slot.task.id) {
      const { form, input } = this.renderInlineRenameForm(slot.task);
      this.activeInlineInputEl = input;
      focusTargets.set('rename', input);
      main.appendChild(form);
    } else {
      const titleBtn = this.el('button', 'sns-slot-title', slot.task.title, {
        'data-action': 'open-task',
        'data-task-id': slot.task.id,
      });
      titleBtn.type = 'button';
      titleBtn.title = `Open ${slot.task.id}.md (Enter / o)`;
      titleBtn.addEventListener('click', (ev: DomEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.selectedIndex = index;
        this.selectedSlotKey = `task:${slot.task.id}`;
        if (this.onOpenTask) {
          this.runAsync(async () => this.onOpenTask!(slot.task.id));
        }
      });
      main.appendChild(titleBtn);
    }

    main.appendChild(
      this.el('span', 'sns-slot-duration', formatDurationBadge(slot), {
        'data-role': 'slot-duration',
      }),
    );
    card.appendChild(main);

    const actions = this.el('div', 'sns-slot-actions');

    if (this.anchoringTaskId === slot.task.id) {
      const { form, input } = this.renderInlineAnchorForm(slot.task);
      this.activeInlineInputEl = input;
      focusTargets.set('anchor', input);
      actions.appendChild(form);
    } else {
      actions.appendChild(
        this.button(
          '✓',
          'sns-icon-btn',
          'done',
          () => {
            this.selectedSlotKey = null;
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.setTaskStatus(slot.task.id, 'done'));
          },
          { title: 'Done (x)', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );

      if (!slot.anchored) {
        actions.appendChild(
          this.button(
            '↑',
            'sns-icon-btn',
            'move-up',
            () => {
              this.selectedSlotKey = `task:${slot.task.id}`;
              this.pendingFocusTarget = 'root';
              this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, -1));
            },
            {
              disabled: !reorder.canMoveUp,
              title: 'Move up (K)',
              extraAttrs: { 'data-task-id': slot.task.id },
            },
          ),
        );
        actions.appendChild(
          this.button(
            '↓',
            'sns-icon-btn',
            'move-down',
            () => {
              this.selectedSlotKey = `task:${slot.task.id}`;
              this.pendingFocusTarget = 'root';
              this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, 1));
            },
            {
              disabled: !reorder.canMoveDown,
              title: 'Move down (J)',
              extraAttrs: { 'data-task-id': slot.task.id },
            },
          ),
        );
      }

      actions.appendChild(
        this.button(
          '−',
          'sns-icon-btn',
          'dur-down',
          () => {
            this.selectedSlotKey = `task:${slot.task.id}`;
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.stepDuration(slot.task.id, 'down'));
          },
          { title: 'Shorter (-)', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          '+',
          'sns-icon-btn',
          'dur-up',
          () => {
            this.selectedSlotKey = `task:${slot.task.id}`;
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.stepDuration(slot.task.id, 'up'));
          },
          { title: 'Longer (+)', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          slot.anchored ? '◇' : '◆',
          'sns-icon-btn',
          'toggle-anchor',
          () => {
            this.selectedSlotKey = `task:${slot.task.id}`;
            this.pendingFocusTarget = 'root';
            if (slot.anchored) {
              this.runAsync(() => this.viewModel.unanchorStone(slot.task.id));
            } else {
              this.runAsync(() => this.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
            }
          },
          {
            title: slot.anchored
              ? 'Unanchor back to Liquid (s)'
              : 'Anchor as Stone at current position (s)',
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
      actions.appendChild(
        this.button(
          '✎',
          'sns-icon-btn',
          'start-rename',
          () => this.openRenameEditor(slot),
          { title: 'Rename (r)', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          '→',
          'sns-icon-btn',
          'defer',
          () => {
            this.selectedSlotKey = null;
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.deferToLater(slot.task.id));
          },
          { title: 'Defer to Later (d)', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
    }

    card.appendChild(actions);
    return card;
  }

  private renderInlineAnchorForm(task: TaskNode): { form: DomElement; input: DomElement } {
    const form = this.el('div', 'sns-inline-form', undefined, {
      'data-role': 'anchor-form',
      'data-task-id': task.id,
    });
    const input = this.el('input', 'sns-inline-input sns-time-input', undefined, {
      'data-role': 'anchor-input',
      'data-task-id': task.id,
      'data-focus-key': 'anchor',
    });
    input.type = 'text';
    input.placeholder = 'HH:MM';
    input.value = this.anchorDraft;

    const commit = (): void => {
      const value = input.value ?? '';
      const refDate = this.anchoringReferenceDate ?? undefined;
      this.anchoringTaskId = null;
      this.anchorDraft = '';
      this.anchoringReferenceDate = null;
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.anchorStone(task.id, value, refDate));
    };

    const cancel = (): void => {
      this.anchoringTaskId = null;
      this.anchorDraft = '';
      this.anchoringReferenceDate = null;
      this.pendingFocusTarget = 'root';
      this.render(this.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      this.anchorDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
        ev.preventDefault();
        ev.stopPropagation();
        this.anchorDraft = '';
        input.value = '';
      }
    });

    form.appendChild(input);
    form.appendChild(
      this.button('Set', 'sns-btn-primary sns-btn-compact', 'anchor-confirm', commit),
    );
    form.appendChild(this.button('×', 'sns-ghost-icon', 'anchor-cancel', cancel));

    return { form, input };
  }

  private renderInlineRenameForm(task: TaskNode): { form: DomElement; input: DomElement } {
    const form = this.el('div', 'sns-inline-form', undefined, {
      'data-role': 'rename-form',
      'data-task-id': task.id,
    });
    const input = this.el('input', 'sns-inline-input', undefined, {
      'data-role': 'rename-input',
      'data-task-id': task.id,
      'data-focus-key': 'rename',
    });
    input.type = 'text';
    input.value = this.renameDraft;

    const commit = (): void => {
      const value = input.value ?? '';
      this.renamingTaskId = null;
      this.renameDraft = '';
      this.pendingFocusTarget = 'root';
      this.runAsync(() => this.viewModel.renameTask(task.id, value));
    };

    const cancel = (): void => {
      this.renamingTaskId = null;
      this.renameDraft = '';
      this.pendingFocusTarget = 'root';
      this.render(this.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      this.renameDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
        ev.preventDefault();
        ev.stopPropagation();
        this.renameDraft = '';
        input.value = '';
      } else if (ev.ctrlKey && ev.key.toLowerCase() === 'w') {
        ev.preventDefault();
        ev.stopPropagation();
        this.renameDraft = deleteLastWord(input.value ?? '');
        input.value = this.renameDraft;
      }
    });

    form.appendChild(input);
    form.appendChild(
      this.button('Save', 'sns-btn-primary sns-btn-compact', 'rename-confirm', commit),
    );
    form.appendChild(this.button('×', 'sns-ghost-icon', 'rename-cancel', cancel));

    return { form, input };
  }

  private renderGhostCard(
    slot: ObsidianGhostSlotView,
    index: number,
    isSelected: boolean,
    snapshot: ObsidianViewSnapshot,
    focusTargets: Map<string, DomElement>,
  ): DomElement {
    const key = ghostKey(slot.ghost);
    const isMaterializing = this.materializingGhostKey === key;

    const classes = [
      'sns-slot-card',
      'is-ghost',
      isSelected ? 'is-selected' : '',
      isMaterializing ? 'is-editing' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const card = this.el('div', classes, undefined, {
      'data-slot-kind': 'ghost',
      'data-ghost-key': key,
      'data-selected': String(isSelected),
    });

    const main = this.el('div', 'sns-slot-main');
    const ghostTimeEl = this.el('span', 'sns-slot-time', `${slot.startFormatted} – ${slot.endFormatted}`, {
      'data-role': 'slot-time',
    });
    this.slotTimeEls.push(ghostTimeEl);
    main.appendChild(ghostTimeEl);

    if (isMaterializing) {
      const form = this.el('div', 'sns-inline-form', undefined, { 'data-role': 'ghost-form' });
      const input = this.el('input', 'sns-inline-input', undefined, {
        'data-role': 'ghost-input',
        'data-ghost-key': key,
        'data-focus-key': 'ghost',
      });
      input.type = 'text';
      input.placeholder = `Fill ${slot.durationMinutes}m gap…`;
      input.value = this.ghostDraft;

      const commit = (): void => {
        const title = (input.value ?? '').trim();
        if (title.length === 0) {
          return;
        }
        this.materializingGhostKey = null;
        this.ghostDraft = '';
        this.pendingFocusTarget = 'root';
        this.runAsync(() => this.viewModel.materializeGhost(slot.ghost, title));
      };

      const cancel = (): void => {
        this.materializingGhostKey = null;
        this.ghostDraft = '';
        this.pendingFocusTarget = 'root';
        this.render(this.viewModel.getSnapshot());
      };

      input.addEventListener('input', () => {
        this.ghostDraft = input.value ?? '';
      });
      input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
          ev.preventDefault();
          ev.stopPropagation();
          this.ghostDraft = '';
          input.value = '';
        } else if (ev.ctrlKey && ev.key.toLowerCase() === 'w') {
          ev.preventDefault();
          ev.stopPropagation();
          this.ghostDraft = deleteLastWord(input.value ?? '');
          input.value = this.ghostDraft;
        }
      });

      form.appendChild(input);
      form.appendChild(
        this.button('Fill', 'sns-btn-primary sns-btn-compact', 'ghost-confirm', commit),
      );
      form.appendChild(this.button('×', 'sns-ghost-icon', 'ghost-cancel', cancel));
      main.appendChild(form);

      this.activeInlineInputEl = input;
      focusTargets.set('ghost', input);
    } else {
      main.appendChild(this.el('span', 'sns-ghost-label', `${slot.durationMinutes}m gap`));
      card.addEventListener('click', () => {
        if (this.disposed) {
          return;
        }
        this.selectedIndex = index;
        const freshSlot = this.viewModel.getSnapshot().timeline[index];
        this.openGhostEditor(freshSlot?.kind === 'ghost' ? freshSlot : slot);
      });
    }

    main.appendChild(
      this.el('span', 'sns-slot-duration', `${slot.durationMinutes}m`, {
        'data-role': 'slot-duration',
      }),
    );

    card.appendChild(main);
    return card;
  }

  private renderLaterDrawer(
    laterTasks: readonly TaskNode[],
    focusTargets: Map<string, DomElement>,
  ): DomElement {
    const drawer = this.el('section', 'sns-later-drawer', undefined, {
      'data-role': 'later-drawer',
    });

    const head = this.el('div', 'sns-later-header');
    head.appendChild(this.el('span', 'sns-section-label', `Later · ${laterTasks.length}`));
    head.appendChild(
      this.button(
        '×',
        'sns-ghost-icon',
        'close-later',
        () => {
          this.laterDrawerOpen = false;
          this.pendingFocusTarget = 'root';
          this.render(this.viewModel.getSnapshot());
        },
        { title: 'Close Later (L / Esc)' },
      ),
    );
    drawer.appendChild(head);

    if (laterTasks.length === 0) {
      drawer.appendChild(this.el('div', 'sns-empty', 'Nothing deferred.'));
      return drawer;
    }

    const list = this.el('div', 'sns-later-list');
    const needle = this.searchQuery.toLowerCase();
    for (let i = 0; i < laterTasks.length; i++) {
      const task = laterTasks[i]!;
      const isSelected = i === this.laterSelectedIndex;
      const isRenaming = this.renamingTaskId === task.id;
      const isMatch = needle.length > 0 && task.title.toLowerCase().includes(needle);
      const rowClass = [
        'sns-later-item',
        isSelected ? 'is-selected' : '',
        isRenaming ? 'is-editing' : '',
        isMatch ? 'is-search-match' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const row = this.el('div', rowClass, undefined, {
        'data-task-id': task.id,
        'data-selected': String(isSelected),
      });
      this.laterItemEls.push(row);

      row.addEventListener('click', () => {
        if (!this.disposed && !isRenaming && this.laterSelectedIndex !== i) {
          this.selectLaterAt(i, this.viewModel.getSnapshot());
        }
      });

      if (isRenaming) {
        const { form, input } = this.renderInlineRenameForm(task);
        this.activeInlineInputEl = input;
        focusTargets.set('rename', input);
        row.appendChild(form);
      } else {
        const titleBtn = this.el('button', 'sns-slot-title', task.title, {
          'data-action': 'open-task',
          'data-task-id': task.id,
        });
        titleBtn.type = 'button';
        titleBtn.addEventListener('click', (ev: DomEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
          this.laterSelectedIndex = i;
          if (this.onOpenTask) {
            this.runAsync(async () => this.onOpenTask!(task.id));
          }
        });
        row.appendChild(titleBtn);
      }
      row.appendChild(this.el('span', 'sns-slot-duration', `${task.duration}m`));

      const actions = this.el('div', 'sns-later-actions');
      actions.appendChild(
        this.button(
          '→ Now',
          'sns-ghost-btn',
          'promote',
          () => {
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.promoteToNow(task.id));
          },
          { title: 'Promote to Now (l / Enter)', extraAttrs: { 'data-task-id': task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          '✓',
          'sns-icon-btn',
          'done',
          () => {
            this.pendingFocusTarget = 'root';
            this.runAsync(() => this.viewModel.setTaskStatus(task.id, 'done'));
          },
          { title: 'Done (x)', extraAttrs: { 'data-task-id': task.id } },
        ),
      );
      row.appendChild(actions);
      list.appendChild(row);
    }

    drawer.appendChild(list);
    return drawer;
  }

  private getContextualHints(snapshot: ObsidianViewSnapshot): readonly ShortcutHint[] {
    if (this.laterDrawerOpen) {
      return [
        { key: 'j/k', label: 'nav' },
        { key: 'l', label: 'now' },
        { key: 'r', label: 'rename' },
        { key: 'x', label: 'done' },
        { key: 'Esc', label: 'close' },
      ];
    }
    if (snapshot.phase === 'dump') {
      if (this.dumpNormalMode) {
        return [
          { key: 'i', label: 'type' },
          { key: '2', label: 'triage' },
          { key: '3', label: 'agenda' },
          { key: 'Tab', label: 'next' },
          { key: '?', label: 'keys' },
        ];
      }
      return [
        { key: 'Enter', label: 'capture' },
        { key: 'Esc', label: 'normal (2/3)' },
        { key: 'Tab', label: 'phase' },
        { key: 'Alt+1-3', label: 'jump' },
      ];
    }
    if (snapshot.phase === 'triage') {
      return [
        { key: 'h', label: 'later' },
        { key: 'l', label: 'now' },
        { key: 'A', label: 'all' },
        { key: 'r', label: 'rename' },
        { key: 'a', label: 'add' },
        { key: 'u', label: 'undo' },
      ];
    }
    const selected = snapshot.timeline[this.selectedIndex];
    if (this.searchQuery) {
      return [
        { key: 'n/N', label: 'match' },
        { key: 'Esc', label: 'clear' },
        { key: 'Enter', label: 'open' },
      ];
    }
    if (selected?.kind === 'ghost') {
      return [
        { key: 'Enter', label: 'fill gap' },
        { key: 'j/k', label: 'nav' },
        { key: '/', label: 'find' },
        { key: '?', label: 'keys' },
      ];
    }
    if (selected?.kind === 'task' && selected.anchored) {
      return [
        { key: 'j/k', label: 'nav' },
        { key: '+/-', label: 'dur' },
        { key: 'S', label: 'time' },
        { key: 's', label: 'liquid' },
        { key: 'x', label: 'done' },
        { key: '?', label: 'keys' },
      ];
    }
    return [
      { key: 'j/k', label: 'nav' },
      { key: 'J/K', label: 'move' },
      { key: 'a', label: 'add' },
      { key: '+/-', label: 'dur' },
      { key: 's', label: 'stone' },
      { key: 'x', label: 'done' },
      { key: '?', label: 'keys' },
    ];
  }

  private renderFooter(snapshot: ObsidianViewSnapshot): DomElement {
    const footer = this.el('footer', 'sns-footer');

    const statusWrap = this.el('div', 'sns-footer-status');
    this.footerStatusEl = statusWrap;
    if (snapshot.statusMessage) {
      const toneClass = snapshot.statusTone === 'error' ? 'is-error' : 'is-info';
      statusWrap.appendChild(
        this.el('span', `sns-status ${toneClass}`, snapshot.statusMessage, {
          'data-role': 'status',
        }),
      );
    }
    footer.appendChild(statusWrap);

    const hints = this.el('div', 'sns-keyhints', undefined, { 'data-role': 'keyhints' });
    this.keyhintsEl = hints;
    this.refreshKeyhintsInPlace(snapshot);
    footer.appendChild(hints);

    return footer;
  }

  private renderHelpOverlay(snapshot: ObsidianViewSnapshot): DomElement {
    const backdrop = this.el('div', 'sns-help-backdrop', undefined, {
      'data-role': 'help-overlay',
    });
    backdrop.addEventListener('click', () => {
      if (!this.disposed) {
        this.helpOpen = false;
        this.pendingFocusTarget = 'root';
        this.render(this.viewModel.getSnapshot());
      }
    });

    const dialog = this.el('div', 'sns-help-dialog');
    dialog.addEventListener('click', (ev: DomEvent) => {
      ev.stopPropagation();
    });

    const head = this.el('div', 'sns-help-header');
    head.appendChild(this.el('span', 'sns-help-title', 'Keyboard shortcuts'));
    head.appendChild(
      this.button(
        '×',
        'sns-ghost-icon',
        'close-help',
        () => {
          this.helpOpen = false;
          this.pendingFocusTarget = 'root';
          this.render(this.viewModel.getSnapshot());
        },
        { title: 'Close (Esc / ?)' },
      ),
    );
    dialog.appendChild(head);

    const groups: Array<{ title: string; rows: Array<[string, string]> }> = [
      {
        title: 'Global',
        rows: [
          ['1 / 2 / 3', 'Switch Dump / Triage / Agenda'],
          ['Alt+1/2/3', 'Jump directly (even while typing)'],
          ['Tab / S-Tab', 'Cycle phase forward / backward'],
          ['a', 'Quick-add here (below cursor / next in Triage)'],
          ['L', 'Toggle Later drawer'],
          ['u / ^r', 'Undo / Redo'],
          ['R', 'Sync from Vault'],
          ['?', 'Toggle this guide'],
        ],
      },
      {
        title: 'Brain Dump & Triage',
        rows: [
          ['Enter', 'Capture thought (type "done" to finish)'],
          ['Esc', 'Exit input → Normal mode (then 2/3, i to type)'],
          ['Esc Esc', 'Finish Dump → Triage / Agenda'],
          ['h / ←', 'Triage → Later'],
          ['l / →', 'Triage → Now'],
          ['A / r / o', 'Accept all / Rename / Open note'],
        ],
      },
      {
        title: 'Agenda',
        rows: [
          ['j / k / g / G', 'Move selection'],
          ['/  n / N', 'Find task / Next & prev'],
          ['J / K', 'Reorder liquid task'],
          ['+ / -', 'Step duration'],
          ['s / S', 'Toggle Stone at position / Set time'],
          ['r', 'Rename task'],
          ['x / Space', 'Mark done'],
          ['d', 'Defer to Later'],
          ['Enter / o', 'Open note / Materialize ghost'],
        ],
      },
    ];

    const grid = this.el('div', 'sns-help-grid');
    for (const group of groups) {
      const col = this.el('div', 'sns-help-group');
      col.appendChild(this.el('div', 'sns-section-label', group.title));
      for (const [k, desc] of group.rows) {
        const row = this.el('div', 'sns-help-row');
        row.appendChild(this.el('kbd', 'sns-kbd', k));
        row.appendChild(this.el('span', 'sns-help-desc', desc));
        col.appendChild(row);
      }
      grid.appendChild(col);
    }

    dialog.appendChild(grid);
    backdrop.appendChild(dialog);
    return backdrop;
  }
}
