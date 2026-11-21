import type { GhostSlot, TaskNode } from '../core/index.js';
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
  ObsidianViewModel,
  ObsidianViewSnapshot,
} from './view-model.js';

export interface StreamAndStonesRendererOptions {
  readonly swipeThresholdPx?: number;
  readonly onOpenTask?: (taskId: string) => void | Promise<void>;
}

function clearElement(el: DomElement): void {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function ghostKey(ghost: GhostSlot): string {
  return `${ghost.beforeStoneTaskId}:${ghost.beforeLiquidTaskId ?? ''}`;
}

function formatDurationBadge(slot: ObsidianTaskSlotView): string {
  if (slot.linkedTodoCount > 0 && slot.rollupDurationMinutes !== slot.ownDurationMinutes) {
    return `${slot.rollupDurationMinutes}m (${slot.ownDurationMinutes}m + ${slot.linkedTodoCount})`;
  }
  return `${slot.rollupDurationMinutes}m`;
}

/**
 * Interactive, framework-free Obsidian DOM renderer for the 3-phase Checkpoint v1 flow:
 * - Phase 1: Brain Dump (zero-distraction 1-line capture + immediate `.md` creation)
 * - Phase 2: Touch / Pointer Swipe Triage (Left = Later, Right = Now, Accept All, Append, Undo)
 * - Phase 3: "Patak és Kövek" Agenda (uniform card height, Stone anchoring, 1-click Ghost
 *   materialization, strict liquid reorder, duration stepping, rename, Later drawer)
 */
export class StreamAndStonesViewRenderer {
  private unsubscribe: (() => void) | null = null;
  private swipeThresholdPx: number;
  private onOpenTask?: (taskId: string) => void | Promise<void>;
  private disposed = false;

  // Local transient UI state preserved across ViewModel ticks/updates
  private laterDrawerOpen = false;
  private dumpDraft = '';
  private appendDraft = '';
  private anchoringTaskId: string | null = null;
  private anchorDraft = '';
  private renamingTaskId: string | null = null;
  private renameDraft = '';
  private materializingGhostKey: string | null = null;
  private ghostDraft = '';
  private activeFocusKey: string | null = null;

  constructor(
    private readonly container: DomElement,
    private readonly doc: DomDocument,
    private viewModel: ObsidianViewModel,
    options: StreamAndStonesRendererOptions = {},
  ) {
    this.swipeThresholdPx = options.swipeThresholdPx ?? DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
    this.onOpenTask = options.onOpenTask;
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
    this.anchoringTaskId = null;
    this.renamingTaskId = null;
    this.materializingGhostKey = null;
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
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    clearElement(this.container);
  }

  private runAsync(operation: () => Promise<unknown>): void {
    void operation().catch(() => {
      // Errors are surfaced via ViewModel statusMessage/statusTone.
    });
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

  private render(snapshot: ObsidianViewSnapshot): void {
    if (this.disposed) {
      return;
    }

    // Clear stale inline editors if their target disappeared
    if (this.anchoringTaskId) {
      const exists = snapshot.timeline.some(
        (slot) => slot.kind === 'task' && slot.task.id === this.anchoringTaskId,
      );
      if (!exists) {
        this.anchoringTaskId = null;
        this.anchorDraft = '';
      }
    }
    if (this.renamingTaskId) {
      const exists = snapshot.timeline.some(
        (slot) => slot.kind === 'task' && slot.task.id === this.renamingTaskId,
      );
      if (!exists) {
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

    clearElement(this.container);
    const root = this.el('div', 'sns-root', undefined, { 'data-phase': snapshot.phase });
    this.container.appendChild(root);

    root.appendChild(this.renderHeader(snapshot));

    if (snapshot.statusMessage) {
      const toneClass = snapshot.statusTone === 'error' ? 'is-error' : 'is-info';
      const statusEl = this.el('div', `sns-status ${toneClass}`, snapshot.statusMessage, {
        'data-role': 'status',
      });
      root.appendChild(statusEl);
    }

    const body = this.el('div', 'sns-body');
    root.appendChild(body);

    if (snapshot.phase === 'dump') {
      body.appendChild(this.renderDumpPhase(snapshot));
    } else if (snapshot.phase === 'triage') {
      body.appendChild(this.renderTriagePhase(snapshot));
    } else {
      body.appendChild(this.renderAgendaPhase(snapshot));
    }

    if (this.laterDrawerOpen) {
      root.appendChild(this.renderLaterDrawer(snapshot.laterTasks));
    }
  }

  private renderHeader(snapshot: ObsidianViewSnapshot): DomElement {
    const header = this.el('div', 'sns-header');

    const tabs = this.el('div', 'sns-tabs');
    tabs.appendChild(
      this.button(
        '1. Dump',
        `sns-tab${snapshot.phase === 'dump' ? ' is-active' : ''}`,
        'phase-dump',
        () => this.runAsync(() => this.viewModel.setPhase('dump')),
      ),
    );
    tabs.appendChild(
      this.button(
        `2. Triage (${snapshot.triageCount})`,
        `sns-tab${snapshot.phase === 'triage' ? ' is-active' : ''}`,
        'phase-triage',
        () => this.runAsync(() => this.viewModel.setPhase('triage')),
      ),
    );
    tabs.appendChild(
      this.button(
        '3. Agenda',
        `sns-tab${snapshot.phase === 'agenda' ? ' is-active' : ''}`,
        'phase-agenda',
        () => this.runAsync(() => this.viewModel.setPhase('agenda')),
      ),
    );
    header.appendChild(tabs);

    const toolbar = this.el('div', 'sns-toolbar');
    toolbar.appendChild(this.el('span', 'sns-clock', snapshot.nowFormatted, { 'data-role': 'clock' }));
    toolbar.appendChild(
      this.button(
        `Later (${snapshot.laterTasks.length})`,
        `sns-btn${this.laterDrawerOpen ? ' is-active' : ''}`,
        'toggle-later',
        () => {
          this.laterDrawerOpen = !this.laterDrawerOpen;
          this.render(this.viewModel.getSnapshot());
        },
      ),
    );
    toolbar.appendChild(
      this.button(
        'Undo',
        'sns-btn',
        'undo',
        () => this.runAsync(() => this.viewModel.undo()),
        { disabled: !snapshot.canUndo },
      ),
    );
    toolbar.appendChild(
      this.button(
        'Redo',
        'sns-btn',
        'redo',
        () => this.runAsync(() => this.viewModel.redo()),
        { disabled: !snapshot.canRedo },
      ),
    );
    toolbar.appendChild(
      this.button('Sync', 'sns-btn', 'reload', () =>
        this.runAsync(() => this.viewModel.reloadFromVault()),
      ),
    );

    header.appendChild(toolbar);
    return header;
  }

  private renderDumpPhase(snapshot: ObsidianViewSnapshot): DomElement {
    const section = this.el('div', 'sns-dump-section', undefined, { 'data-role': 'dump-view' });
    section.appendChild(
      this.el(
        'p',
        'sns-hint',
        '1 line = 1 thought. Every Enter immediately creates a flat Markdown file. Type "done" to move to Triage.',
      ),
    );

    const row = this.el('div', 'sns-input-row');
    const input = this.el('input', 'sns-input', undefined, {
      'data-role': 'dump-input',
      'data-focus-key': 'dump-input',
    });
    input.type = 'text';
    input.placeholder = 'Capture a thought...';
    input.value = this.dumpDraft;

    const submit = (): void => {
      const value = input.value ?? '';
      this.dumpDraft = '';
      input.value = '';
      this.activeFocusKey = 'dump-input';
      this.runAsync(() => this.viewModel.submitDumpLine(value));
    };

    input.addEventListener('input', () => {
      this.dumpDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submit();
      }
    });

    row.appendChild(input);
    row.appendChild(this.button('Capture', 'sns-btn sns-btn-primary', 'dump-submit', submit));
    row.appendChild(
      this.button('Done → Triage', 'sns-btn', 'finish-dump', () => {
        this.activeFocusKey = null;
        this.runAsync(() => this.viewModel.finishDump());
      }),
    );
    section.appendChild(row);

    if (this.activeFocusKey === 'dump-input') {
      input.focus?.();
    }

    const summary = this.el(
      'div',
      'sns-dump-queue',
      `Queued for Triage: ${snapshot.triageCount}`,
      { 'data-role': 'dump-queue-count' },
    );
    section.appendChild(summary);

    const previewItems: TaskNode[] = [];
    if (snapshot.triageCard) {
      previewItems.push(snapshot.triageCard);
    }
    previewItems.push(...snapshot.triageUpcoming);

    if (previewItems.length > 0) {
      const list = this.el('ul', 'sns-mini-list');
      for (const task of previewItems) {
        list.appendChild(this.el('li', 'sns-mini-item', task.title));
      }
      section.appendChild(list);
    }

    return section;
  }

  private renderTriagePhase(snapshot: ObsidianViewSnapshot): DomElement {
    const section = this.el('div', 'sns-triage-section', undefined, { 'data-role': 'triage-view' });

    if (!snapshot.triageCard) {
      section.appendChild(
        this.el('div', 'sns-empty', 'Triage queue is empty. Everything has been sorted.'),
      );
      section.appendChild(
        this.button('Go to Agenda →', 'sns-btn sns-btn-primary', 'phase-agenda', () =>
          this.runAsync(() => this.viewModel.setPhase('agenda')),
        ),
      );
    } else {
      const card = this.renderSwipeCard(snapshot.triageCard, snapshot.triageCount);
      section.appendChild(card);

      const controls = this.el('div', 'sns-triage-actions');
      controls.appendChild(
        this.button('← Later', 'sns-btn sns-btn-later', 'triage-later', () =>
          this.runAsync(() => this.viewModel.triageDecision('later')),
        ),
      );
      controls.appendChild(
        this.button('Accept All', 'sns-btn', 'triage-accept-all', () =>
          this.runAsync(() => this.viewModel.acceptAllTriage()),
        ),
      );
      controls.appendChild(
        this.button('Now →', 'sns-btn sns-btn-now', 'triage-now', () =>
          this.runAsync(() => this.viewModel.triageDecision('now')),
        ),
      );
      section.appendChild(controls);

      if (snapshot.triageUpcoming.length > 0) {
        const upNext = this.el('div', 'sns-triage-upcoming');
        upNext.appendChild(this.el('div', 'sns-section-label', 'Up next'));
        const list = this.el('ul', 'sns-mini-list');
        for (const task of snapshot.triageUpcoming) {
          list.appendChild(this.el('li', 'sns-mini-item', task.title));
        }
        upNext.appendChild(list);
        section.appendChild(upNext);
      }
    }

    // Inline Append Thought row (Checkpoint v1 Section 1: Undo / Accept All / Append)
    const appendRow = this.el('div', 'sns-input-row sns-append-row');
    const appendInput = this.el('input', 'sns-input', undefined, {
      'data-role': 'append-input',
    });
    appendInput.type = 'text';
    appendInput.placeholder = 'Append another thought to Triage...';
    appendInput.value = this.appendDraft;

    const submitAppend = (): void => {
      const value = appendInput.value ?? '';
      this.appendDraft = '';
      appendInput.value = '';
      this.runAsync(() => this.viewModel.appendThought(value));
    };

    appendInput.addEventListener('input', () => {
      this.appendDraft = appendInput.value ?? '';
    });
    appendInput.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitAppend();
      }
    });

    appendRow.appendChild(appendInput);
    appendRow.appendChild(this.button('Append', 'sns-btn', 'triage-append', submitAppend));
    section.appendChild(appendRow);

    return section;
  }

  private renderSwipeCard(task: TaskNode, remainingCount: number): DomElement {
    const card = this.el('div', 'sns-triage-card', undefined, {
      'data-role': 'triage-card',
      'data-task-id': task.id,
    });

    card.appendChild(
      this.el('div', 'sns-triage-meta', `Card 1 of ${remainingCount} · ${task.duration}m`),
    );
    card.appendChild(this.el('div', 'sns-triage-title', task.title, { 'data-role': 'triage-title' }));
    card.appendChild(
      this.el('div', 'sns-triage-hint', 'Swipe ← Later   |   Swipe → Now'),
    );

    let activePointerId: number | null = null;
    let startX = 0;
    let currentDeltaX = 0;

    const resetVisual = (): void => {
      card.style.transform = '';
      card.classList.remove('swipe-now', 'swipe-later', 'is-dragging');
    };

    card.addEventListener('pointerdown', (ev: DomPointerEvent) => {
      if (ev.button !== undefined && ev.button !== 0) {
        return;
      }
      activePointerId = ev.pointerId;
      startX = ev.clientX;
      currentDeltaX = 0;
      card.classList.add('is-dragging');
      card.setPointerCapture?.(ev.pointerId);
    });

    card.addEventListener('pointermove', (ev: DomPointerEvent) => {
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      currentDeltaX = ev.clientX - startX;
      const rotation = Math.max(-12, Math.min(12, currentDeltaX / 18));
      card.style.transform = `translateX(${currentDeltaX}px) rotate(${rotation.toFixed(1)}deg)`;
      card.classList.toggle('swipe-now', currentDeltaX >= this.swipeThresholdPx);
      card.classList.toggle('swipe-later', currentDeltaX <= -this.swipeThresholdPx);
    });

    const finishDrag = (ev: DomPointerEvent, cancelled: boolean): void => {
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      const deltaX = cancelled ? 0 : ev.clientX - startX;
      const pointerId = activePointerId;
      activePointerId = null;
      currentDeltaX = 0;
      card.releasePointerCapture?.(pointerId);
      resetVisual();
      if (!cancelled && deltaX !== 0) {
        this.runAsync(() => this.viewModel.handleSwipeEnd(deltaX, this.swipeThresholdPx));
      }
    };

    card.addEventListener('pointerup', (ev: DomPointerEvent) => finishDrag(ev, false));
    card.addEventListener('pointercancel', (ev: DomPointerEvent) => finishDrag(ev, true));

    return card;
  }

  private renderAgendaPhase(snapshot: ObsidianViewSnapshot): DomElement {
    const section = this.el('div', 'sns-agenda-section', undefined, { 'data-role': 'agenda-view' });

    if (snapshot.timeline.length === 0) {
      section.appendChild(
        this.el(
          'div',
          'sns-empty',
          'Agenda is empty. Capture thoughts in Brain Dump or promote items from Later.',
        ),
      );
      return section;
    }

    const list = this.el('div', 'sns-timeline-list', undefined, { 'data-role': 'timeline-list' });
    const liquidIds = snapshot.timeline
      .filter((s): s is ObsidianTaskSlotView => s.kind === 'task' && !s.anchored)
      .map((s) => s.task.id);

    for (const slot of snapshot.timeline) {
      if (slot.kind === 'ghost') {
        list.appendChild(this.renderGhostCard(slot));
      } else {
        const liquidPos = liquidIds.indexOf(slot.task.id);
        list.appendChild(
          this.renderTaskCard(slot, {
            canMoveUp: liquidPos > 0,
            canMoveDown: liquidPos !== -1 && liquidPos < liquidIds.length - 1,
          }),
        );
      }
    }

    section.appendChild(list);
    return section;
  }

  private renderTaskCard(
    slot: ObsidianTaskSlotView,
    reorder: { canMoveUp: boolean; canMoveDown: boolean },
  ): DomElement {
    const classes = slot.anchored ? 'sns-slot-card is-stone' : 'sns-slot-card is-liquid';
    const card = this.el('div', classes, undefined, {
      'data-slot-kind': 'task',
      'data-task-id': slot.task.id,
      'data-anchored': String(slot.anchored),
    });

    const left = this.el('div', 'sns-slot-main');
    left.appendChild(
      this.el('span', 'sns-slot-time', `${slot.startFormatted} – ${slot.endFormatted}`, {
        'data-role': 'slot-time',
      }),
    );

    if (slot.anchored) {
      left.appendChild(this.el('span', 'sns-badge-stone', '[KŐ]'));
    }

    if (this.renamingTaskId === slot.task.id) {
      left.appendChild(this.renderInlineRenameForm(slot.task));
    } else {
      const titleBtn = this.el('button', 'sns-slot-title', slot.task.title, {
        'data-action': 'open-task',
        'data-task-id': slot.task.id,
      });
      titleBtn.type = 'button';
      titleBtn.title = `Open ${slot.task.id}.md`;
      titleBtn.addEventListener('click', (ev: DomEvent) => {
        ev.preventDefault();
        if (this.onOpenTask) {
          this.runAsync(async () => this.onOpenTask!(slot.task.id));
        }
      });
      left.appendChild(titleBtn);
    }

    left.appendChild(
      this.el('span', 'sns-slot-duration', formatDurationBadge(slot), {
        'data-role': 'slot-duration',
      }),
    );
    card.appendChild(left);

    const actions = this.el('div', 'sns-slot-actions');

    if (this.anchoringTaskId === slot.task.id) {
      actions.appendChild(this.renderInlineAnchorForm(slot.task));
    } else {
      actions.appendChild(
        this.button(
          '✓',
          'sns-icon-btn',
          'done',
          () => this.runAsync(() => this.viewModel.setTaskStatus(slot.task.id, 'done')),
          { title: 'Mark done', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );

      if (!slot.anchored) {
        actions.appendChild(
          this.button(
            '↑',
            'sns-icon-btn',
            'move-up',
            () => this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, -1)),
            {
              disabled: !reorder.canMoveUp,
              title: 'Move up',
              extraAttrs: { 'data-task-id': slot.task.id },
            },
          ),
        );
        actions.appendChild(
          this.button(
            '↓',
            'sns-icon-btn',
            'move-down',
            () => this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, 1)),
            {
              disabled: !reorder.canMoveDown,
              title: 'Move down',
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
          () => this.runAsync(() => this.viewModel.stepDuration(slot.task.id, 'down')),
          { title: 'Decrease duration', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          '+',
          'sns-icon-btn',
          'dur-up',
          () => this.runAsync(() => this.viewModel.stepDuration(slot.task.id, 'up')),
          { title: 'Increase duration', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          slot.anchored ? 'Unanchor' : '⚓',
          'sns-icon-btn',
          'toggle-anchor',
          () => {
            if (slot.anchored) {
              this.runAsync(() => this.viewModel.unanchorStone(slot.task.id));
            } else {
              this.anchoringTaskId = slot.task.id;
              this.anchorDraft = slot.startFormatted;
              this.renamingTaskId = null;
              this.materializingGhostKey = null;
              this.activeFocusKey = `anchor:${slot.task.id}`;
              this.render(this.viewModel.getSnapshot());
            }
          },
          {
            title: slot.anchored ? 'Unanchor back to Liquid' : 'Anchor as Stone (HH:MM)',
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
      actions.appendChild(
        this.button(
          '✎',
          'sns-icon-btn',
          'start-rename',
          () => {
            this.renamingTaskId = slot.task.id;
            this.renameDraft = slot.task.title;
            this.anchoringTaskId = null;
            this.materializingGhostKey = null;
            this.activeFocusKey = `rename:${slot.task.id}`;
            this.render(this.viewModel.getSnapshot());
          },
          { title: 'Rename task', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          'Later',
          'sns-icon-btn',
          'defer',
          () => this.runAsync(() => this.viewModel.deferToLater(slot.task.id)),
          { title: 'Defer to Later', extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
    }

    card.appendChild(actions);
    return card;
  }

  private renderInlineAnchorForm(task: TaskNode): DomElement {
    const form = this.el('div', 'sns-inline-form', undefined, {
      'data-role': 'anchor-form',
      'data-task-id': task.id,
    });
    const input = this.el('input', 'sns-inline-input', undefined, {
      'data-role': 'anchor-input',
      'data-task-id': task.id,
    });
    input.type = 'text';
    input.placeholder = 'HH:MM';
    input.value = this.anchorDraft;

    const commit = (): void => {
      const value = input.value ?? '';
      this.anchoringTaskId = null;
      this.anchorDraft = '';
      this.activeFocusKey = null;
      this.runAsync(() => this.viewModel.anchorStone(task.id, value));
    };

    const cancel = (): void => {
      this.anchoringTaskId = null;
      this.anchorDraft = '';
      this.activeFocusKey = null;
      this.render(this.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      this.anchorDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        cancel();
      }
    });

    form.appendChild(input);
    form.appendChild(this.button('Set', 'sns-btn sns-btn-primary', 'anchor-confirm', commit));
    form.appendChild(this.button('×', 'sns-icon-btn', 'anchor-cancel', cancel));

    if (this.activeFocusKey === `anchor:${task.id}`) {
      input.focus?.();
    }
    return form;
  }

  private renderInlineRenameForm(task: TaskNode): DomElement {
    const form = this.el('div', 'sns-inline-form', undefined, {
      'data-role': 'rename-form',
      'data-task-id': task.id,
    });
    const input = this.el('input', 'sns-inline-input', undefined, {
      'data-role': 'rename-input',
      'data-task-id': task.id,
    });
    input.type = 'text';
    input.value = this.renameDraft;

    const commit = (): void => {
      const value = input.value ?? '';
      this.renamingTaskId = null;
      this.renameDraft = '';
      this.activeFocusKey = null;
      this.runAsync(() => this.viewModel.renameTask(task.id, value));
    };

    const cancel = (): void => {
      this.renamingTaskId = null;
      this.renameDraft = '';
      this.activeFocusKey = null;
      this.render(this.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      this.renameDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        cancel();
      }
    });

    form.appendChild(input);
    form.appendChild(this.button('Save', 'sns-btn sns-btn-primary', 'rename-confirm', commit));
    form.appendChild(this.button('×', 'sns-icon-btn', 'rename-cancel', cancel));

    if (this.activeFocusKey === `rename:${task.id}`) {
      input.focus?.();
    }
    return form;
  }

  private renderGhostCard(slot: ObsidianGhostSlotView): DomElement {
    const key = ghostKey(slot.ghost);
    const isMaterializing = this.materializingGhostKey === key;

    const card = this.el('div', 'sns-slot-card is-ghost', undefined, {
      'data-slot-kind': 'ghost',
      'data-ghost-key': key,
    });

    const left = this.el('div', 'sns-slot-main');
    left.appendChild(
      this.el('span', 'sns-slot-time', `${slot.startFormatted} – ${slot.endFormatted}`, {
        'data-role': 'slot-time',
      }),
    );

    if (isMaterializing) {
      const form = this.el('div', 'sns-inline-form', undefined, { 'data-role': 'ghost-form' });
      const input = this.el('input', 'sns-inline-input', undefined, {
        'data-role': 'ghost-input',
        'data-ghost-key': key,
      });
      input.type = 'text';
      input.placeholder = `Fill ${slot.durationMinutes}m gap...`;
      input.value = this.ghostDraft;

      const commit = (): void => {
        const title = (input.value ?? '').trim();
        if (title.length === 0) {
          return;
        }
        this.materializingGhostKey = null;
        this.ghostDraft = '';
        this.activeFocusKey = null;
        this.runAsync(() => this.viewModel.materializeGhost(slot.ghost, title));
      };

      const cancel = (): void => {
        this.materializingGhostKey = null;
        this.ghostDraft = '';
        this.activeFocusKey = null;
        this.render(this.viewModel.getSnapshot());
      };

      input.addEventListener('input', () => {
        this.ghostDraft = input.value ?? '';
      });
      input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commit();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          cancel();
        }
      });

      form.appendChild(input);
      form.appendChild(this.button('Create', 'sns-btn sns-btn-primary', 'ghost-confirm', commit));
      form.appendChild(this.button('×', 'sns-icon-btn', 'ghost-cancel', cancel));
      left.appendChild(form);

      if (this.activeFocusKey === `ghost:${key}`) {
        input.focus?.();
      }
    } else {
      left.appendChild(
        this.el('span', 'sns-ghost-label', `Ghost (${slot.durationMinutes}m) — click to fill`),
      );
      card.addEventListener('click', () => {
        if (this.disposed) {
          return;
        }
        this.materializingGhostKey = key;
        this.ghostDraft = '';
        this.anchoringTaskId = null;
        this.renamingTaskId = null;
        this.activeFocusKey = `ghost:${key}`;
        this.render(this.viewModel.getSnapshot());
      });
    }

    card.appendChild(left);
    card.appendChild(
      this.el('span', 'sns-slot-duration', `${slot.durationMinutes}m`, {
        'data-role': 'slot-duration',
      }),
    );

    return card;
  }

  private renderLaterDrawer(laterTasks: readonly TaskNode[]): DomElement {
    const drawer = this.el('div', 'sns-later-drawer', undefined, { 'data-role': 'later-drawer' });
    drawer.appendChild(
      this.el('div', 'sns-section-label', `Later (${laterTasks.length})`),
    );

    if (laterTasks.length === 0) {
      drawer.appendChild(this.el('div', 'sns-empty', 'No deferred tasks.'));
      return drawer;
    }

    const list = this.el('div', 'sns-later-list');
    for (const task of laterTasks) {
      const row = this.el('div', 'sns-later-item', undefined, { 'data-task-id': task.id });
      row.appendChild(this.el('span', 'sns-later-title', `${task.title} (${task.duration}m)`));
      const actions = this.el('div', 'sns-slot-actions');
      actions.appendChild(
        this.button(
          '→ Now',
          'sns-btn',
          'promote',
          () => this.runAsync(() => this.viewModel.promoteToNow(task.id)),
          { extraAttrs: { 'data-task-id': task.id } },
        ),
      );
      actions.appendChild(
        this.button(
          '✓',
          'sns-icon-btn',
          'done',
          () => this.runAsync(() => this.viewModel.setTaskStatus(task.id, 'done')),
          { title: 'Mark done', extraAttrs: { 'data-task-id': task.id } },
        ),
      );
      row.appendChild(actions);
      list.appendChild(row);
    }

    drawer.appendChild(list);
    return drawer;
  }
}
