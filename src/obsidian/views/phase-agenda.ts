import {
  canReorderLiquidTask,
  canReorderSubAgendaLiquidTask,
  computeArrangeCardDropZone,
  createTranslator,
  formatActionKeyLabel,
  formatDuration,
  formatDurationBadge,
  getDirectLinkedTaskIds,
  isExternalTask,
  isPinnedDoneTask,
  stepDurationDown,
  stepDurationUp,
  type ControlActionId,
  type MobileAgendaLongPressAction,
  type MobileAgendaSwipeAction,
  type TaskNode,
} from '../../core/index.js';
import type { DomElement, DomEvent, DomKeyboardEvent, DomPointerEvent } from '../types.js';
import type {
  ObsidianGhostSlotView,
  ObsidianTaskSlotView,
  ObsidianViewSnapshot,
} from '../view-model.js';
import {
  getAltPhaseShortcut,
  getSwipeToneForAction,
  ghostKey,
  handleInlineInputEditShortcuts,
  isClientXAtScreenEdge,
  isCoarseTouchDevice,
  isTouchEdgeGesture,
  safeReleasePointerCapture,
  safeSetPointerCapture,
  slotKey,
  type RendererDomRefs,
  type RendererHost,
} from './dom-utils.js';

export function updateAgendaClockInPlace(
  dom: RendererDomRefs,
  snapshot: ObsidianViewSnapshot,
): boolean {
  if (dom.slotCardEls.length === 0 && snapshot.timeline.length === 0) {
    if (dom.clockEl && dom.clockEl.textContent !== snapshot.nowFormatted) {
      dom.clockEl.textContent = snapshot.nowFormatted;
    }
    return true;
  }
  if (
    dom.slotCardEls.length === 0 ||
    dom.slotCardEls.length !== snapshot.timeline.length ||
    dom.slotTimeEls.length !== snapshot.timeline.length ||
    dom.slotDurationEls.length !== snapshot.timeline.length ||
    dom.slotGhostLabelEls.length !== snapshot.timeline.length ||
    dom.renderedSlotKeys.length !== snapshot.timeline.length ||
    dom.renderedSlotDurations.length !== snapshot.timeline.length
  ) {
    return false;
  }

  for (let i = 0; i < snapshot.timeline.length; i++) {
    const slot = snapshot.timeline[i]!;
    if (slotKey(slot) !== dom.renderedSlotKeys[i]) {
      return false;
    }
    if (slot.kind === 'task' && slot.rollupDurationMinutes !== dom.renderedSlotDurations[i]) {
      return false;
    }
    if (
      slot.kind === 'task' &&
      dom.slotCardEls[i]?.classList.contains('is-done') !== (slot.task.status === 'done')
    ) {
      return false;
    }
  }

  if (dom.clockEl && dom.clockEl.textContent !== snapshot.nowFormatted) {
    dom.clockEl.textContent = snapshot.nowFormatted;
  }
  for (let i = 0; i < snapshot.timeline.length; i++) {
    const slot = snapshot.timeline[i]!;
    const nextTime = slot.startFormatted;
    const timeEl = dom.slotTimeEls[i]!;
    if (timeEl.textContent !== nextTime) {
      timeEl.textContent = nextTime;
    }
    if (slot.kind === 'ghost' && slot.durationMinutes !== dom.renderedSlotDurations[i]) {
      dom.renderedSlotDurations[i] = slot.durationMinutes;
      const ghostLabelEl = dom.slotGhostLabelEls[i];
      if (ghostLabelEl) {
        ghostLabelEl.textContent = `${formatDuration(slot.durationMinutes)} gap`;
      }
      const durationEl = dom.slotDurationEls[i]!;
      durationEl.textContent = formatDuration(slot.durationMinutes);
    }
  }
  return true;
}

export function renderAgendaPhase(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
  focusTargets: Map<string, DomElement>,
): DomElement {
  const section = host.el('div', 'sns-agenda-section', undefined, { 'data-role': 'agenda-view' });

  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs, ' / ');

  if (snapshot.pendingTriagePrompt && !snapshot.activeSubAgendaParentId) {
    const prompt = snapshot.pendingTriagePrompt;
    const banner = host.el('div', 'sns-triage-prompt-banner', undefined, {
      'data-role': 'triage-prompt-banner',
    });
    host.dom.triagePromptBannerEl = banner;
    const message = host.el(
      'div',
      'sns-triage-prompt-msg',
      prompt.sourceLabel
        ? `Agenda has ${prompt.baselineCount} item(s). Replace with ${prompt.newCount} item(s) from "${prompt.sourceLabel}" (saves snapshot) or append?`
        : `Agenda has ${prompt.baselineCount} item(s). Replace with ${prompt.newCount} newly triaged item(s) (saves snapshot) or append?`,
    );
    banner.appendChild(message);

    const btnGroup = host.el('div', 'sns-triage-prompt-actions');
    const promptButtons: DomElement[] = [];
    const promptSpecs: ReadonlyArray<{
      label: string;
      cls: string;
      role: string;
      choice: 'replace' | 'replace-no-snapshot' | 'append';
      title: string;
    }> = [
      {
        label: 'Replace (save snapshot)',
        cls: 'sns-ghost-btn is-destructive',
        role: 'triage-prompt-replace',
        choice: 'replace',
        title: 'Replace existing Agenda and export timestamped snapshot (agenda-YYYY-MM-DD-HH-mm-ss.md) (R)',
      },
      {
        label: 'Replace (no export)',
        cls: 'sns-ghost-btn is-destructive',
        role: 'triage-prompt-replace-no-snapshot',
        choice: 'replace-no-snapshot',
        title: 'Replace existing Agenda without saving a snapshot (N)',
      },
      {
        label: 'Append',
        cls: 'sns-ghost-btn is-accent',
        role: 'triage-prompt-append',
        choice: 'append',
        title: 'Append new items to existing Agenda (A / Enter)',
      },
    ];
    for (const spec of promptSpecs) {
      const btn = host.button(
        spec.label,
        spec.cls,
        spec.role,
        () => {
          for (const other of promptButtons) {
            other.disabled = true;
          }
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.commitTriageChoice(spec.choice));
        },
        { title: spec.title },
      );
      promptButtons.push(btn);
      btnGroup.appendChild(btn);
    }
    banner.appendChild(btnGroup);
    section.appendChild(banner);
  } else {
    host.dom.triagePromptBannerEl = null;
  }

  if (snapshot.subAgendaTrail.length > 0) {
    const bar = host.el('div', 'sns-sub-agenda-bar', undefined, { 'data-role': 'sub-agenda-bar' });
    const backBtn = host.button(
      '← Back',
      'sns-ghost-btn sns-btn-compact',
      'sub-agenda-back',
      () => {
        host.closeSubAgenda();
      },
      { title: `Return to parent agenda (${k('subAgenda.back', 2)})` },
    );
    host.dom.subAgendaDropTargets.push({
      el: backBtn,
      targetDepth: snapshot.subAgendaTrail.length - 1,
    });
    bar.appendChild(backBtn);
    const trail = host.el('div', 'sns-sub-agenda-trail');
    const tr = createTranslator(undefined, host.viewModel.timeOptions.locale);
    const rootCrumb = host.button(
      tr('phase.agenda'),
      'sns-breadcrumb-btn',
      'sub-agenda-root',
      () => {
        host.jumpToSubAgendaDepth(0);
      },
      { title: 'Return to root Agenda (or drop task here in Arrange mode to elevate to root)' },
    );
    host.dom.subAgendaDropTargets.push({ el: rootCrumb, targetDepth: 0 });
    trail.appendChild(rootCrumb);
    for (let i = 0; i < snapshot.subAgendaTrail.length; i++) {
      const crumb = snapshot.subAgendaTrail[i]!;
      trail.appendChild(host.el('span', 'sns-breadcrumb-sep', '›'));
      if (i === snapshot.subAgendaTrail.length - 1) {
        trail.appendChild(host.el('span', 'sns-breadcrumb-current', crumb.title));
      } else {
        const depth = i + 1;
        const crumbBtn = host.button(
          crumb.title,
          'sns-breadcrumb-btn',
          'sub-agenda-jump',
          () => {
            host.jumpToSubAgendaDepth(depth);
          },
          {
            title: `Jump to ${crumb.title} (or drop task here in Arrange mode to elevate)`,
            extraAttrs: { 'data-depth': String(depth) },
          },
        );
        host.dom.subAgendaDropTargets.push({ el: crumbBtn, targetDepth: depth });
        trail.appendChild(crumbBtn);
      }
    }
    bar.appendChild(trail);
    section.appendChild(bar);
  }

  if (snapshot.timeline.length === 0) {
    const emptyWrap = host.el('div', 'sns-empty-state');
    if (snapshot.activeSubAgendaParentId) {
      emptyWrap.appendChild(
        host.el(
          'div',
          'sns-empty',
          snapshot.hiddenDoneCount > 0
            ? `All ${snapshot.hiddenDoneCount} completed subtask(s) hidden.`
            : 'No linked subtasks yet.',
        ),
      );
      if (snapshot.hiddenDoneCount > 0) {
        emptyWrap.appendChild(
          host.button(
            `Show done (${snapshot.hiddenDoneCount})`,
            'sns-ghost-btn is-accent',
            'agenda-show-done',
            () => {
              host.viewModel.toggleHideDone();
            },
            { title: `Show completed subtasks (${k('agenda.toggleHideDone')})` },
          ),
        );
        if (host.onExportAgenda) {
          emptyWrap.appendChild(
            host.button(
              'Export .md',
              'sns-ghost-btn',
              'agenda-export',
              () => {
                host.runAsync(async () => host.onExportAgenda!());
              },
              { title: `Export sub-agenda to Markdown (${k('agenda.export')})` },
            ),
          );
        }
      }
      emptyWrap.appendChild(
        host.button(
          'Add subtask',
          'sns-ghost-btn is-accent',
          'sub-agenda-add',
          () => {
            host.openAppendEditor(host.viewModel.getSnapshot());
          },
          { title: `Add linked subtask (${k('task.quickAdd')})` },
        ),
      );
    } else {
      emptyWrap.appendChild(
        host.el(
          'div',
          'sns-empty',
          snapshot.hiddenDoneCount > 0
            ? `All ${snapshot.hiddenDoneCount} completed task(s) hidden.`
            : 'Stream is clear.',
        ),
      );
      if (snapshot.hiddenDoneCount > 0) {
        emptyWrap.appendChild(
          host.button(
            `Show done (${snapshot.hiddenDoneCount})`,
            'sns-ghost-btn is-accent',
            'agenda-show-done',
            () => {
              host.viewModel.toggleHideDone();
            },
            { title: `Show completed tasks (${k('agenda.toggleHideDone')})` },
          ),
        );
      }
      emptyWrap.appendChild(
        host.button(
          'Capture a thought',
          'sns-ghost-btn is-accent',
          'phase-dump',
          () => {
            host.switchToPhase('dump');
          },
          { title: `Switch to Brain Dump (${k('phase.dump')})` },
        ),
      );
      emptyWrap.appendChild(
        host.button(
          '+ Quick-add task',
          'sns-ghost-btn',
          'agenda-empty-add',
          () => {
            host.openAppendEditor(host.viewModel.getSnapshot());
          },
          { title: `Quick-add task (${k('task.quickAdd')})` },
        ),
      );
      if (snapshot.hiddenDoneCount > 0 && host.onExportAgenda) {
        emptyWrap.appendChild(
          host.button(
            'Export .md',
            'sns-ghost-btn',
            'agenda-export',
            () => {
              host.runAsync(async () => host.onExportAgenda!());
            },
            { title: `Export Agenda to Markdown (${k('agenda.export')})` },
          ),
        );
      }
      if (host.onLoadFile) {
        emptyWrap.appendChild(
          host.button(
            'Load .md file…',
            'sns-ghost-btn',
            'agenda-load-file',
            () => {
              host.runAsync(async () => host.onLoadFile!('agenda'));
            },
            { title: `Load a Markdown file into Agenda (${k('agenda.loadFile')})` },
          ),
        );
      }
    }
    section.appendChild(emptyWrap);
    return section;
  }

  const modeBar = host.el('div', 'sns-agenda-mode-bar', undefined, {
    'data-role': 'agenda-mode-bar',
  });
  modeBar.appendChild(
    host.button(
      snapshot.arrangeMode ? 'Done arranging' : 'Arrange',
      `sns-ghost-btn sns-btn-compact${snapshot.arrangeMode ? ' is-active' : ''}`,
      'toggle-arrange-mode',
      () => {
        host.clearInlineEditors();
        host.pendingFocusTarget = 'root';
        host.viewModel.toggleArrangeMode();
      },
      { title: `Toggle Arrange & Group mode (${k('agenda.toggleArrangeMode')})` },
    ),
  );
  const markedCount = snapshot.selectedTaskIds.length;
  if (markedCount > 0) {
    const selActions = host.el('div', 'sns-selection-actions', undefined, {
      'data-role': 'selection-actions',
    });
    selActions.appendChild(
      host.button(
        `Group (${markedCount})…`,
        'sns-ghost-btn sns-btn-compact is-accent',
        'group-selected',
        () => {
          const fresh = host.viewModel.getSnapshot();
          if (fresh.selectedTaskIds.length > 0) {
            host.openGroupEditor(fresh.selectedTaskIds, fresh);
          }
        },
        { title: `Group marked task(s) into a sub-agenda (${k('task.group')})` },
      ),
    );
    if (snapshot.activeSubAgendaParentId) {
      selActions.appendChild(
        host.button(
          '↑ Up',
          'sns-ghost-btn sns-btn-compact',
          'elevate-selected',
          () => {
            host.clearInlineEditors();
            host.pendingFocusTarget = 'root';
            const ids = host.viewModel.getSnapshot().selectedTaskIds;
            if (ids.length > 0) {
              host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(ids));
            }
          },
          { title: `Elevate marked task(s) up one level (${k('task.elevate')})` },
        ),
      );
      selActions.appendChild(
        host.button(
          '⤒ Root',
          'sns-ghost-btn sns-btn-compact',
          'elevate-root-selected',
          () => {
            host.clearInlineEditors();
            host.pendingFocusTarget = 'root';
            const ids = host.viewModel.getSnapshot().selectedTaskIds;
            if (ids.length > 0) {
              host.runAsync(() => host.viewModel.elevateTasksToRootTop(ids));
            }
          },
          { title: `Elevate marked task(s) to top of root Agenda (${k('task.elevateToRoot')})` },
        ),
      );
    }
    selActions.appendChild(
      host.button(
        'Clear',
        'sns-ghost-btn sns-btn-compact',
        'clear-selection',
        () => {
          host.pendingFocusTarget = 'root';
          host.viewModel.clearTaskSelection();
        },
        { title: 'Clear marked selection (Esc)' },
      ),
    );
    modeBar.appendChild(selActions);
  } else if (snapshot.arrangeMode) {
    modeBar.appendChild(
      host.el(
        'span',
        'sns-agenda-mode-hint',
        snapshot.activeSubAgendaParentId
          ? 'Drag ≡ to reorder, onto card to group, or breadcrumb to elevate'
          : 'Drag ≡ to reorder or onto card to group · Scroll on right',
      ),
    );
  }
  section.appendChild(modeBar);

  const list = host.el('div', 'sns-timeline-list', undefined, { 'data-role': 'timeline-list' });
  const nowOrderSet = new Set(host.viewModel.engine.state.nowOrder);
  const markedSet = new Set(snapshot.selectedTaskIds);
  const isSubAgenda = Boolean(snapshot.activeSubAgendaParentId);
  const subParentId = snapshot.activeSubAgendaParentId;
  const engineState = host.viewModel.engine.state;
  const subParentNode =
    isSubAgenda &&
    subParentId &&
    Object.prototype.hasOwnProperty.call(engineState.tasks, subParentId)
      ? engineState.tasks[subParentId]
      : undefined;
  let subDirectIds: readonly string[] | undefined;
  if (subParentNode) {
    if (
      subParentNode.links.length > 0 ||
      (subParentNode.body !== undefined && subParentNode.body.length > 0)
    ) {
      const { taskMap, linkIndex } = host.getStateLookup();
      subDirectIds = getDirectLinkedTaskIds(subParentNode, taskMap, {
        includeDone: true,
        linkIndex,
      });
    } else {
      subDirectIds = [];
    }
  }

  for (let i = 0; i < snapshot.timeline.length; i++) {
    const slot = snapshot.timeline[i]!;
    const isSelected = !host.laterDrawerOpen && i === host.selectedIndex;
    let cardEl: DomElement;
    if (slot.kind === 'ghost') {
      cardEl = renderGhostCard(host, slot, i, isSelected, focusTargets);
    } else {
      const canMoveUp =
        !slot.anchored &&
        (isSubAgenda && subParentId
          ? canReorderSubAgendaLiquidTask(engineState, subParentId, slot.task.id, -1, subDirectIds)
          : canReorderLiquidTask(engineState, slot.task.id, -1));
      const canMoveDown =
        !slot.anchored &&
        (isSubAgenda && subParentId
          ? canReorderSubAgendaLiquidTask(engineState, subParentId, slot.task.id, 1, subDirectIds)
          : canReorderLiquidTask(engineState, slot.task.id, 1));
      cardEl = renderTaskCard(
        host,
        slot,
        i,
        isSelected,
        {
          canMoveUp,
          canMoveDown,
          inRootNowOrder: nowOrderSet.has(slot.task.id),
          isSubAgenda,
          arrangeMode: snapshot.arrangeMode,
          isMarked: markedSet.has(slot.task.id),
          hasAnyMarked: markedSet.size > 0,
        },
        focusTargets,
      );
    }
    host.dom.slotCardEls.push(cardEl);
    host.dom.renderedSlotKeys.push(slotKey(slot));
    host.dom.renderedSlotDurations.push(
      slot.kind === 'ghost' ? slot.durationMinutes : slot.rollupDurationMinutes,
    );
    list.appendChild(cardEl);
  }

  section.appendChild(list);

  const addWrap = host.el('div', 'sns-agenda-add-wrap');
  addWrap.appendChild(
    host.button(
      '+ Quick-add task',
      'sns-ghost-btn sns-agenda-add-btn',
      'agenda-quick-add',
      () => {
        host.openAppendEditor(host.viewModel.getSnapshot());
      },
      { title: `Quick-add task (${k('task.quickAdd')})` },
    ),
  );
  if (host.onExportAgenda) {
    addWrap.appendChild(
      host.button(
        'Export .md',
        'sns-ghost-btn sns-agenda-add-btn',
        'agenda-export',
        () => {
          host.runAsync(async () => host.onExportAgenda!());
        },
        {
          title: snapshot.activeSubAgendaParentId
            ? `Export sub-agenda to Markdown (${k('agenda.export')})`
            : `Export Agenda to Markdown (${k('agenda.export')})`,
        },
      ),
    );
  }
  if (!snapshot.activeSubAgendaParentId && host.onLoadFile) {
    addWrap.appendChild(
      host.button(
        'Load .md file…',
        'sns-ghost-btn sns-agenda-add-btn',
        'agenda-load-file',
        () => {
          host.runAsync(async () => host.onLoadFile!('agenda'));
        },
        { title: `Load a Markdown file into Agenda (${k('agenda.loadFile')})` },
      ),
    );
  }
  section.appendChild(addWrap);

  return section;
}

function executeAgendaGestureAction(
  host: RendererHost,
  slot: ObsidianTaskSlotView,
  reorder: { inRootNowOrder?: boolean },
  action: MobileAgendaSwipeAction | MobileAgendaLongPressAction,
  pos?: { x: number; y: number },
): void {
  switch (action) {
    case 'done': {
      const nextStatus = slot.task.status === 'done' ? 'todo' : 'done';
      host.clearInlineEditors();
      host.selectedSlotKey = `task:${slot.task.id}`;
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.setTaskStatus(slot.task.id, nextStatus));
      break;
    }
    case 'remove': {
      host.clearInlineEditors();
      host.selectedSlotKey = null;
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.removeFromAgenda(slot.task.id));
      break;
    }
    case 'defer': {
      const inRootNowOrder =
        reorder.inRootNowOrder ?? host.viewModel.engine.state.nowOrder.includes(slot.task.id);
      const backKey = formatActionKeyLabel(host.keybindings, 'subAgenda.back', 1);
      if (inRootNowOrder && slot.task.status !== 'done') {
        host.clearInlineEditors();
        host.selectedSlotKey = null;
        host.pendingFocusTarget = 'root';
      }
      host.runAsync(() => host.viewModel.deferToLater(slot.task.id, backKey));
      break;
    }
    case 'toggle-stone': {
      host.clearInlineEditors();
      host.selectedSlotKey = `task:${slot.task.id}`;
      host.pendingFocusTarget = 'root';
      if (slot.anchored) {
        host.runAsync(() => host.viewModel.unanchorStone(slot.task.id));
      } else {
        host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
      }
      break;
    }
    case 'rename': {
      host.openRenameEditor(slot);
      break;
    }
    case 'open-sub-agenda': {
      host.openSubAgenda(slot.task.id);
      break;
    }
    case 'group': {
      const fresh = host.viewModel.getSnapshot();
      const batch = fresh.selectedTaskIds.includes(slot.task.id)
        ? fresh.selectedTaskIds
        : [slot.task.id];
      host.openGroupEditor(batch, fresh);
      break;
    }
    case 'elevate': {
      const fresh = host.viewModel.getSnapshot();
      host.clearInlineEditors();
      host.pendingFocusTarget = 'root';
      if (fresh.activeSubAgendaParentId) {
        const batch = fresh.selectedTaskIds.includes(slot.task.id)
          ? fresh.selectedTaskIds
          : [slot.task.id];
        host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(batch));
      } else {
        host.runAsync(() => host.viewModel.ungroupParentTask(slot.task.id));
      }
      break;
    }
    case 'quick-add': {
      host.laterDrawerOpen = false;
      host.clearInlineEditors();
      host.selectedSlotKey = `task:${slot.task.id}`;
      const fresh = host.viewModel.getSnapshot();
      const idx = fresh.timeline.findIndex(
        (s) => s.kind === 'task' && s.task.id === slot.task.id,
      );
      if (idx !== -1) {
        host.selectSlotAt(idx, fresh);
      }
      host.openAppendEditor(fresh);
      break;
    }
    case 'menu': {
      host.openTaskMenu(slot, pos);
      break;
    }
    case 'none':
    default:
      break;
  }
}

export function renderTaskCard(
  host: RendererHost,
  slot: ObsidianTaskSlotView,
  index: number,
  isSelected: boolean,
  reorder: {
    canMoveUp: boolean;
    canMoveDown: boolean;
    inRootNowOrder?: boolean;
    isSubAgenda?: boolean;
    arrangeMode?: boolean;
    isMarked?: boolean;
    hasAnyMarked?: boolean;
  },
  focusTargets: Map<string, DomElement>,
): DomElement {
  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs, ' / ');
  const isDone = slot.task.status === 'done';
  const isArrangeMode = Boolean(reorder.arrangeMode);
  const isMarked = Boolean(reorder.isMarked);
  const showMarkToggle = isArrangeMode || Boolean(reorder.hasAnyMarked);
  const isDragLocked = slot.anchored || isPinnedDoneTask(slot.task);
  const isEditing =
    !host.laterDrawerOpen &&
    (host.anchoringTaskId === slot.task.id || host.renamingTaskId === slot.task.id);
  const isSearchMatch =
    host.searchQuery.length > 0 &&
    slot.task.title.toLowerCase().includes(host.searchQuery.toLowerCase());
  const classes = [
    'sns-slot-card',
    slot.anchored ? 'is-stone' : 'is-liquid',
    isDone ? 'is-done' : '',
    isSelected ? 'is-selected' : '',
    isEditing ? 'is-editing' : '',
    isSearchMatch ? 'is-search-match' : '',
    isArrangeMode ? 'is-arrange-mode' : '',
    isMarked ? 'is-marked' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const card = host.el('div', classes, undefined, {
    'data-slot-kind': 'task',
    'data-task-id': slot.task.id,
    'data-status': slot.task.status,
    'data-anchored': String(slot.anchored),
    'data-selected': String(isSelected),
    'data-marked': String(isMarked),
    'data-ignore-swipe': 'true',
  });

  type ArrangeDropTarget =
    | { readonly kind: 'reorder'; readonly beforeSlotIndex: number }
    | { readonly kind: 'group'; readonly targetTaskId: string }
    | { readonly kind: 'elevate'; readonly targetDepth: number };

  let activePointerId: number | null = null;
  let longPressPointerId: number | null = null;
  let activeTouchAllowed = false;
  let startX = 0;
  let startY = 0;
  let lastClientX = 0;
  let lastClientY = 0;
  let pendingDeltaX = 0;
  let dragLock: 'pending' | 'horizontal' | 'vertical' | 'arrange' = 'pending';
  let longPressTriggered = false;
  let horizontalDragCommitted = false;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let gestureResetTimer: ReturnType<typeof setTimeout> | null = null;
  let autoScrollRafId: number | null = null;
  let arrangeScrollEl: DomElement | null = null;
  let initialScrollTop = 0;
  let arrangeDropTarget: ArrangeDropTarget | null = null;
  let arrangeDragCache: {
    readonly timeline: ObsidianViewSnapshot['timeline'];
    readonly blockedGroupTargetIds: ReadonlySet<string>;
  } | null = null;

  const cancelAutoScrollRaf = (): void => {
    if (autoScrollRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(autoScrollRafId);
      autoScrollRafId = null;
    }
  };

  const clearDropIndicators = (): void => {
    for (const el of host.dom.slotCardEls) {
      el.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into');
    }
    for (const target of host.dom.subAgendaDropTargets) {
      target.el.classList.remove('is-drop-elevate');
    }
  };

  const findScrollContainer = (): DomElement | null => {
    const candidates = [host.dom.bodyEl, host.dom.rootEl];
    for (const el of candidates) {
      if (el && (el.scrollHeight ?? 0) > (el.clientHeight ?? 0)) {
        return el;
      }
    }
    return host.dom.bodyEl ?? host.dom.rootEl;
  };

  const getDraggedBatchIds = (): readonly string[] => {
    const selected = host.viewModel.getSnapshot().selectedTaskIds;
    return selected.includes(slot.task.id) ? selected : [slot.task.id];
  };

  const updateDropTarget = (clientX: number, clientY: number): void => {
    const cards = host.dom.slotCardEls;
    clearDropIndicators();

    // 1. Sub-agenda breadcrumb drop zones (elevate out of sub-agenda)
    if (reorder.isSubAgenda && host.dom.subAgendaDropTargets.length > 0) {
      for (const target of host.dom.subAgendaDropTargets) {
        const rect = target.el.getBoundingClientRect?.();
        if (!rect || rect.height <= 0) {
          continue;
        }
        const inY = clientY >= rect.top && clientY <= rect.bottom;
        const hasXBounds =
          typeof rect.left === 'number' &&
          typeof rect.right === 'number' &&
          rect.right > rect.left;
        const inX = !hasXBounds || (clientX >= rect.left! && clientX <= rect.right!);
        if (inY && inX) {
          arrangeDropTarget = { kind: 'elevate', targetDepth: target.targetDepth };
          target.el.classList.add('is-drop-elevate');
          return;
        }
      }
    }

    if (cards.length === 0) {
      arrangeDropTarget = null;
      return;
    }

    const dragCache = arrangeDragCache;
    const timeline = dragCache ? dragCache.timeline : host.viewModel.getSnapshot().timeline;
    const blockedGroupTargetIds = dragCache
      ? dragCache.blockedGroupTargetIds
      : new Set(getDraggedBatchIds());

    const canGroupIntoTarget = (targetTask: TaskNode): boolean =>
      !isExternalTask(targetTask) && !blockedGroupTargetIds.has(targetTask.id);

    let nextDropIdx = cards.length;
    for (let i = 0; i < cards.length; i++) {
      // Skip the dragged card itself: its CSS transform moves its bounding rect with the pointer.
      if (i === index) {
        continue;
      }
      const rect = cards[i]?.getBoundingClientRect?.();
      if (!rect) {
        continue;
      }
      if (clientY < rect.top) {
        nextDropIdx = i;
        break;
      }
      if (clientY <= rect.bottom) {
        const targetSlot = timeline[i];
        const canGroupInto =
          targetSlot?.kind === 'task' ? canGroupIntoTarget(targetSlot.task) : false;
        const zone = computeArrangeCardDropZone(clientY, rect.top, rect.height, canGroupInto);
        if (zone === 'into' && targetSlot?.kind === 'task') {
          arrangeDropTarget = { kind: 'group', targetTaskId: targetSlot.task.id };
          cards[i]?.classList.add('is-drop-into');
          return;
        }
        nextDropIdx = zone === 'before' ? i : i + 1;
        break;
      }
    }

    arrangeDropTarget = { kind: 'reorder', beforeSlotIndex: nextDropIdx };
    if (nextDropIdx === index || nextDropIdx === index + 1) {
      return;
    }
    if (nextDropIdx < cards.length) {
      cards[nextDropIdx]?.classList.add('is-drop-before');
    } else {
      cards[cards.length - 1]?.classList.add('is-drop-after');
    }
  };

  const stepAutoScroll = (): void => {
    autoScrollRafId = null;
    if (dragLock !== 'arrange' || activePointerId === null || host.disposed || !arrangeScrollEl) {
      return;
    }
    const rect = arrangeScrollEl.getBoundingClientRect?.();
    if (
      !rect ||
      !Number.isFinite(rect.top) ||
      !Number.isFinite(rect.bottom) ||
      typeof arrangeScrollEl.scrollTop !== 'number' ||
      !Number.isFinite(arrangeScrollEl.scrollTop)
    ) {
      return;
    }
    const edgePx = 48;
    let scrollDelta = 0;
    if (lastClientY < rect.top + edgePx) {
      const ratio = Math.min(1, Math.max(0, (rect.top + edgePx - lastClientY) / edgePx));
      scrollDelta = -Math.max(3, Math.round(ratio * 12));
    } else if (lastClientY > rect.bottom - edgePx) {
      const ratio = Math.min(1, Math.max(0, (lastClientY - (rect.bottom - edgePx)) / edgePx));
      scrollDelta = Math.max(3, Math.round(ratio * 12));
    }
    if (scrollDelta === 0) {
      return;
    }
    const maxScroll = Math.max(
      0,
      (arrangeScrollEl.scrollHeight ?? 0) - (arrangeScrollEl.clientHeight ?? 0),
    );
    const prevScroll = arrangeScrollEl.scrollTop;
    const nextScroll = Math.max(0, Math.min(maxScroll, prevScroll + scrollDelta));
    if (nextScroll !== prevScroll) {
      arrangeScrollEl.scrollTop = nextScroll;
      const dy = lastClientY - startY + (nextScroll - initialScrollTop);
      card.style.transform = `translate3d(0, ${dy}px, 0)`;
      updateDropTarget(lastClientX, lastClientY);
    }
    if (typeof globalThis.requestAnimationFrame === 'function') {
      autoScrollRafId = globalThis.requestAnimationFrame(stepAutoScroll);
    }
  };

  const clearLongPress = (): void => {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const clearGestureResetTimer = (): void => {
    if (gestureResetTimer !== null) {
      clearTimeout(gestureResetTimer);
      gestureResetTimer = null;
    }
  };

  const scheduleGestureFlagReset = (): void => {
    clearGestureResetTimer();
    gestureResetTimer = setTimeout(() => {
      gestureResetTimer = null;
      longPressTriggered = false;
      horizontalDragCommitted = false;
    }, 60);
  };

  const cancelSwipeRaf = (): void => {
    if (host.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(host.swipeRafId);
      host.swipeRafId = null;
    }
  };

  host.dom?.cleanupCallbacks?.push(() => {
    clearLongPress();
    clearGestureResetTimer();
    cancelAutoScrollRaf();
    cancelSwipeRaf();
    if (activePointerId !== null) {
      if (dragLock === 'horizontal' || dragLock === 'arrange') {
        safeReleasePointerCapture(card, activePointerId);
      }
      activePointerId = null;
    }
    longPressPointerId = null;
    dragLock = 'pending';
    arrangeScrollEl = null;
    arrangeDropTarget = null;
    arrangeDragCache = null;
    longPressTriggered = false;
    horizontalDragCommitted = false;
  });

  const applyAgendaDragFrame = (dx: number): void => {
    const rightAction = host.mobile.agendaSwipeRightAction;
    const leftAction = host.mobile.agendaSwipeLeftAction;
    const rightEnabled = rightAction !== 'none';
    const leftEnabled = leftAction !== 'none';
    const visualDx =
      (dx > 0 && !rightEnabled) || (dx < 0 && !leftEnabled) ? 0 : dx;
    const rightActive = rightEnabled && dx >= host.swipeThresholdPx;
    const leftActive = leftEnabled && dx <= -host.swipeThresholdPx;
    const activeTone = rightActive
      ? getSwipeToneForAction(rightAction)
      : leftActive
        ? getSwipeToneForAction(leftAction)
        : null;
    card.style.transform = visualDx === 0 ? '' : `translate3d(${visualDx}px, 0, 0)`;
    card.classList.toggle('swipe-right-active', rightActive);
    card.classList.toggle('swipe-left-active', leftActive);
    card.classList.toggle('swipe-tone-positive', activeTone === 'positive');
    card.classList.toggle('swipe-tone-destructive', activeTone === 'destructive');
    card.classList.toggle('swipe-tone-accent', activeTone === 'accent');
  };

  card.addEventListener('click', (ev: DomEvent) => {
    if (longPressTriggered || horizontalDragCommitted) {
      ev.stopPropagation?.();
      ev.preventDefault?.();
      return;
    }
    if (!host.disposed && !isEditing) {
      host.selectSlotAt(index, host.viewModel.getSnapshot());
    }
  });

  if (isArrangeMode) {
    if (!isDragLocked) {
      const handle = host.el('button', 'sns-drag-handle', '≡', {
        type: 'button',
        'data-role': 'drag-handle',
        'data-task-id': slot.task.id,
        'data-ignore-swipe': 'true',
        'aria-label': `Drag ${slot.task.title} to reorder`,
        title: 'Drag to reorder',
      });
      card.appendChild(handle);
    } else {
      const lockedHandle = host.el(
        'span',
        'sns-drag-handle is-locked',
        slot.anchored ? '⚓' : '✓',
        {
          'data-role': 'drag-handle-locked',
          'aria-hidden': 'true',
          title: slot.anchored ? 'Stone is anchored to due time' : 'Pinned at completion time',
        },
      );
      card.appendChild(lockedHandle);
    }
  }

  if (showMarkToggle) {
    card.appendChild(
      host.button(
        isMarked ? '●' : '○',
        `sns-mark-btn${isMarked ? ' is-marked' : ''}`,
        'toggle-mark',
        () => {
          host.pendingFocusTarget = 'root';
          host.viewModel.toggleTaskSelection(slot.task.id);
        },
        {
          title: isMarked
            ? `Unmark task (${k('agenda.toggleSelect')})`
            : `Mark task for grouping/elevating (${k('agenda.toggleSelect')})`,
          extraAttrs: {
            'data-role': 'mark-toggle',
            'data-task-id': slot.task.id,
            'data-ignore-swipe': 'true',
            'aria-pressed': String(isMarked),
          },
        },
      ),
    );
  }

  const main = host.el('div', 'sns-slot-main', undefined, { 'data-ignore-swipe': 'true' });
  const timeBtn = host.el(
    'button',
    'sns-slot-time',
    slot.startFormatted,
    {
      'data-role': 'slot-time',
      'data-action': 'reschedule-anchor',
      'data-task-id': slot.task.id,
      'data-ignore-swipe': 'true',
    },
  );
  host.dom.slotTimeEls.push(timeBtn);
  timeBtn.type = 'button';
  timeBtn.title = `Set / reschedule Stone time (${k('task.setStoneTime')})`;
  timeBtn.addEventListener('click', (ev: DomEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (longPressTriggered || horizontalDragCommitted) {
      return;
    }
    if (host.disposed || host.mouse.timeClickAction === 'none') {
      return;
    }
    const timeline = host.viewModel.getSnapshot().timeline;
    const freshIdx = timeline.findIndex((s) => s.kind === 'task' && s.task.id === slot.task.id);
    const freshSlot = freshIdx !== -1 ? timeline[freshIdx] : undefined;
    host.selectedIndex = freshIdx !== -1 ? freshIdx : index;
    if (host.mouse.timeClickAction === 'toggle-stone') {
      host.clearInlineEditors();
      host.selectedSlotKey = `task:${slot.task.id}`;
      host.pendingFocusTarget = 'root';
      if (slot.anchored) {
        host.runAsync(() => host.viewModel.unanchorStone(slot.task.id));
      } else {
        host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
      }
      return;
    }
    host.openAnchorEditor(freshSlot?.kind === 'task' ? freshSlot : slot);
  });
  main.appendChild(timeBtn);

  if (slot.anchored) {
    const tr = createTranslator(undefined, host.viewModel.timeOptions.locale);
    main.appendChild(host.el('span', 'sns-badge-stone', '◆', { title: tr('badge.stoneTitle') }));
  }
  if (isDone) {
    main.appendChild(host.el('span', 'sns-badge-done', '✓', { title: 'Completed (0m in Agenda)' }));
  }

  if (!host.laterDrawerOpen && host.renamingTaskId === slot.task.id) {
    const { form, input } = renderInlineRenameForm(host, slot.task);
    host.dom.activeInlineInputEl = input;
    focusTargets.set('rename', input);
    main.appendChild(form);
  } else {
    const titleBtn = host.el('button', 'sns-slot-title', slot.task.title, {
      'data-role': 'slot-title',
      'data-action': 'open-task',
      'data-task-id': slot.task.id,
      'data-ignore-swipe': 'true',
    });
    titleBtn.type = 'button';
    const fileDisplay = slot.task.externalPath ?? `${slot.task.id}.md`;
    titleBtn.title = `Open ${fileDisplay} (${k('task.openEdit', 2)})`;
    titleBtn.addEventListener('click', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (longPressTriggered || horizontalDragCommitted) {
        return;
      }
      const wasSelected = !host.laterDrawerOpen && host.selectedIndex === index;
      host.selectSlotAt(index, host.viewModel.getSnapshot());
      if (isCoarseTouchDevice()) {
        if (host.mobile.twoTapTitleOpen && !wasSelected) {
          return;
        }
        if (host.mobile.tapTitleAction === 'open-sub-agenda') {
          host.openSubAgenda(slot.task.id);
        } else if (host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask!(slot.task.id));
        }
        return;
      }
      if (host.mouse.titleClickAction === 'open-sub-agenda') {
        host.openSubAgenda(slot.task.id);
      } else if (host.mouse.titleClickAction === 'open-edit' && host.onOpenTask) {
        host.runAsync(async () => host.onOpenTask!(slot.task.id));
      }
    });
    titleBtn.addEventListener('dblclick', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (host.disposed || isCoarseTouchDevice() || longPressTriggered || horizontalDragCommitted) {
        return;
      }
      const action = host.mouse.titleDoubleClickAction;
      if (action === 'open-sub-agenda') {
        host.openSubAgenda(slot.task.id);
      } else if (action === 'open-edit' && host.onOpenTask) {
        host.runAsync(async () => host.onOpenTask!(slot.task.id));
      } else if (action === 'rename') {
        host.openRenameEditor(slot);
      }
    });
    titleBtn.addEventListener('auxclick', (ev: { button?: number } & DomEvent) => {
      if (ev.button !== 1 || host.disposed) {
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      const action = host.mouse.middleClickAction;
      if (action === 'open-sub-agenda') {
        host.openSubAgenda(slot.task.id);
      } else if (action === 'open-edit' && host.onOpenTask) {
        host.runAsync(async () => host.onOpenTask!(slot.task.id));
      } else if (action === 'done') {
        const nextStatus = slot.task.status === 'done' ? 'todo' : 'done';
        host.clearInlineEditors();
        host.selectedSlotKey = `task:${slot.task.id}`;
        host.pendingFocusTarget = 'root';
        host.runAsync(() => host.viewModel.setTaskStatus(slot.task.id, nextStatus));
      }
    });
    main.appendChild(titleBtn);
  }

  const durationEl = host.el(
    'span',
    'sns-slot-duration',
    isDone
      ? '0m'
      : formatDurationBadge(
          slot.ownDurationMinutes,
          slot.rollupDurationMinutes,
          slot.linkedTodoCount,
        ),
    { 'data-role': 'slot-duration' },
  );
  host.dom.slotDurationEls.push(durationEl);
  host.dom.slotGhostLabelEls.push(null);
  main.appendChild(durationEl);
  card.appendChild(main);

  const actions = host.el('div', 'sns-slot-actions');

  if (host.anchoringTaskId === slot.task.id) {
    const { form, input } = renderInlineAnchorForm(host, slot.task);
    host.dom.activeInlineInputEl = input;
    focusTargets.set('anchor', input);
    actions.appendChild(form);
  } else if (isCoarseTouchDevice()) {
    // Touch/Mobile: minimal action bar with generous buttons (>= 44x38px, at most 5 buttons)
    if (!slot.anchored) {
      actions.appendChild(
        host.button(
          '↑',
          'sns-icon-btn',
          'move-up',
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
            host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, -1));
          },
          {
            disabled: !reorder.canMoveUp,
            title: `Move up (${k('task.reorderUp')})`,
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
      actions.appendChild(
        host.button(
          '↓',
          'sns-icon-btn',
          'move-down',
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
            host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, 1));
          },
          {
            disabled: !reorder.canMoveDown,
            title: `Move down (${k('task.reorderDown')})`,
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
    }

    actions.appendChild(
      host.button(
        '−',
        'sns-icon-btn',
        'dur-down',
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationDown(slot.task.duration) !== slot.task.duration) {
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
          }
          host.runAsync(() => host.viewModel.stepDuration(slot.task.id, 'down'));
        },
        { title: `Shorter (${k('task.durationDown')})`, extraAttrs: { 'data-task-id': slot.task.id } },
      ),
    );
    actions.appendChild(
      host.button(
        '+',
        'sns-icon-btn',
        'dur-up',
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationUp(slot.task.duration) !== slot.task.duration) {
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
          }
          host.runAsync(() => host.viewModel.stepDuration(slot.task.id, 'up'));
        },
        { title: `Longer (${k('task.durationUp')})`, extraAttrs: { 'data-task-id': slot.task.id } },
      ),
    );
    actions.appendChild(
      host.button(
        '···',
        'sns-icon-btn',
        'task-menu',
        (ev) => {
          const mouseEv = ev as { clientX?: number; clientY?: number };
          const pos =
            typeof mouseEv?.clientX === 'number' && typeof mouseEv?.clientY === 'number'
              ? { x: mouseEv.clientX, y: mouseEv.clientY }
              : undefined;
          host.openTaskMenu(slot, pos);
        },
        {
          title: 'Task actions menu (…)',
          extraAttrs: { 'data-task-id': slot.task.id, 'data-action': 'task-menu' },
        },
      ),
    );
  } else {
    // Desktop: full compact icon strip with Local Menu button
    const nextStatus = isDone ? 'todo' : 'done';
    actions.appendChild(
      host.button(
        '✓',
        `sns-icon-btn${isDone ? ' is-active' : ''}`,
        'done',
        () => {
          host.clearInlineEditors();
          host.selectedSlotKey = `task:${slot.task.id}`;
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.setTaskStatus(slot.task.id, nextStatus));
        },
        {
          title: isDone ? `Reopen task (${k('task.done')})` : `Done (${k('task.done')})`,
          extraAttrs: { 'data-task-id': slot.task.id },
        },
      ),
    );

    if (!slot.anchored) {
      actions.appendChild(
        host.button(
          '↑',
          'sns-icon-btn',
          'move-up',
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
            host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, -1));
          },
          {
            disabled: !reorder.canMoveUp,
            title: `Move up (${k('task.reorderUp')})`,
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
      actions.appendChild(
        host.button(
          '↓',
          'sns-icon-btn',
          'move-down',
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
            host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, 1));
          },
          {
            disabled: !reorder.canMoveDown,
            title: `Move down (${k('task.reorderDown')})`,
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
    }

    actions.appendChild(
      host.button(
        '−',
        'sns-icon-btn',
        'dur-down',
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationDown(slot.task.duration) !== slot.task.duration) {
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
          }
          host.runAsync(() => host.viewModel.stepDuration(slot.task.id, 'down'));
        },
        { title: `Shorter (${k('task.durationDown')})`, extraAttrs: { 'data-task-id': slot.task.id } },
      ),
    );
    actions.appendChild(
      host.button(
        '+',
        'sns-icon-btn',
        'dur-up',
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationUp(slot.task.duration) !== slot.task.duration) {
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = 'root';
          }
          host.runAsync(() => host.viewModel.stepDuration(slot.task.id, 'up'));
        },
        { title: `Longer (${k('task.durationUp')})`, extraAttrs: { 'data-task-id': slot.task.id } },
      ),
    );
    actions.appendChild(
      host.button(
        slot.anchored ? '◇' : '◆',
        'sns-icon-btn',
        'toggle-anchor',
        () => {
          host.clearInlineEditors();
          host.selectedSlotKey = `task:${slot.task.id}`;
          host.pendingFocusTarget = 'root';
          if (slot.anchored) {
            host.runAsync(() => host.viewModel.unanchorStone(slot.task.id));
          } else {
            host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
          }
        },
        {
          title: slot.anchored
            ? `Unanchor back to Liquid (${k('task.toggleStone')})`
            : `Anchor as Stone at current position (${k('task.toggleStone')})`,
          extraAttrs: { 'data-task-id': slot.task.id },
        },
      ),
    );
    if (!isExternalTask(slot.task)) {
      actions.appendChild(
        host.button(
          '↳',
          'sns-icon-btn',
          'open-sub-agenda',
          () => host.openSubAgenda(slot.task.id),
          {
            title: `Open as sub-agenda (${k('task.openSubAgenda', 2)})`,
            extraAttrs: { 'data-task-id': slot.task.id },
          },
        ),
      );
    }
    actions.appendChild(
      host.button(
        '✎',
        'sns-icon-btn',
        'start-rename',
        () => host.openRenameEditor(slot),
        { title: `Rename (${k('task.rename')})`, extraAttrs: { 'data-task-id': slot.task.id } },
      ),
    );
    const inRootNowOrder =
      reorder.inRootNowOrder ?? host.viewModel.engine.state.nowOrder.includes(slot.task.id);
    if (inRootNowOrder && !isDone) {
      actions.appendChild(
        host.button(
          '→',
          'sns-icon-btn',
          'defer',
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = null;
            host.pendingFocusTarget = 'root';
            host.runAsync(() => host.viewModel.deferToLater(slot.task.id));
          },
          { title: `Defer to Later (${k('task.defer')})`, extraAttrs: { 'data-task-id': slot.task.id } },
        ),
      );
    }
    actions.appendChild(
      host.button(
        '×',
        'sns-icon-btn',
        'remove-from-agenda',
        () => {
          host.clearInlineEditors();
          host.selectedSlotKey = null;
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.removeFromAgenda(slot.task.id));
        },
        {
          title: reorder.isSubAgenda
            ? `Remove from sub-agenda (${k('agenda.remove')})`
            : `Remove from Agenda (${k('agenda.remove')})`,
          extraAttrs: { 'data-task-id': slot.task.id, 'data-action': 'remove' },
        },
      ),
    );
    actions.appendChild(
      host.button(
        '···',
        'sns-icon-btn',
        'task-menu',
        (ev) => {
          const mouseEv = ev as { clientX?: number; clientY?: number };
          const pos =
            typeof mouseEv?.clientX === 'number' && typeof mouseEv?.clientY === 'number'
              ? { x: mouseEv.clientX, y: mouseEv.clientY }
              : undefined;
          host.openTaskMenu(slot, pos);
        },
        {
          title: 'Task actions menu (…)',
          extraAttrs: { 'data-task-id': slot.task.id, 'data-action': 'task-menu' },
        },
      ),
    );
  }

  card.appendChild(actions);

  // Touch and pointer gestures: long-press and horizontal swipe with scroll & drawer protection
  card.addEventListener(
    'touchstart',
    (ev: {
      target?: { closest?: (s: string) => unknown };
      touches?: ArrayLike<{ clientX: number }>;
      stopPropagation?: () => void;
    }) => {
      if (isEditing) {
        activeTouchAllowed = false;
        return;
      }
      const onArrangeHandle =
        isArrangeMode &&
        !isDragLocked &&
        Boolean(ev.target?.closest?.('.sns-drag-handle:not(.is-locked)'));
      if (onArrangeHandle) {
        activeTouchAllowed = true;
        ev.stopPropagation?.();
        return;
      }
      const firstTouch = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
      if (firstTouch && isClientXAtScreenEdge(firstTouch.clientX, host.mobile.touchEdgeGuardPx)) {
        activeTouchAllowed = false;
        return;
      }
      activeTouchAllowed = true;
      ev.stopPropagation?.();
    },
  );

  card.addEventListener(
    'touchmove',
    (ev: { stopPropagation?: () => void; preventDefault?: () => void }) => {
      if (!activeTouchAllowed) {
        return;
      }
      ev.stopPropagation?.();
      if (dragLock === 'horizontal' || dragLock === 'arrange') {
        ev.preventDefault?.();
      }
    },
  );

  card.addEventListener('touchend', (ev: { stopPropagation?: () => void }) => {
    if (!activeTouchAllowed) {
      return;
    }
    activeTouchAllowed = false;
    ev.stopPropagation?.();
  });

  card.addEventListener('touchcancel', (ev: { stopPropagation?: () => void }) => {
    if (!activeTouchAllowed) {
      return;
    }
    activeTouchAllowed = false;
    clearLongPress();
    ev.stopPropagation?.();
  });

  card.addEventListener('pointerdown', (ev: DomPointerEvent) => {
    if (isEditing || activePointerId !== null || !Number.isFinite(ev.clientX)) {
      return;
    }
    if (ev.button !== undefined && ev.button !== 0) {
      return;
    }
    const target = ev.target as { closest?: (s: string) => unknown } | undefined;
    if (
      target &&
      typeof target.closest === 'function' &&
      (target.closest('.sns-slot-actions button') ||
        target.closest('.sns-mark-btn') ||
        target.closest('input') ||
        target.closest('form'))
    ) {
      return;
    }
    if (isArrangeMode) {
      const onHandle =
        target &&
        typeof target.closest === 'function' &&
        Boolean(target.closest('.sns-drag-handle:not(.is-locked)'));
      if (!onHandle || isDragLocked) {
        return;
      }
      ev.preventDefault?.();
      ev.stopPropagation?.();
      clearGestureResetTimer();
      activePointerId = ev.pointerId;
      longPressPointerId = null;
      startX = ev.clientX;
      startY = typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : 0;
      lastClientX = startX;
      lastClientY = startY;
      dragLock = 'arrange';
      longPressTriggered = false;
      horizontalDragCommitted = false;
      arrangeScrollEl = findScrollContainer();
      initialScrollTop = arrangeScrollEl?.scrollTop ?? 0;
      arrangeDropTarget = { kind: 'reorder', beforeSlotIndex: index };
      const dragSnap = host.viewModel.getSnapshot();
      const blockedGroupTargetIds: ReadonlySet<string> = new Set(getDraggedBatchIds());
      arrangeDragCache = {
        timeline: dragSnap.timeline,
        blockedGroupTargetIds,
      };
      host.isDraggingCard = true;
      card.classList.add('is-arranging');
      safeSetPointerCapture(card, ev.pointerId);
      updateDropTarget(lastClientX, lastClientY);
      return;
    }

    if (isTouchEdgeGesture(ev, host.mobile.touchEdgeGuardPx)) {
      return;
    }

    ev.stopPropagation?.();
    clearGestureResetTimer();
    activePointerId = ev.pointerId;
    longPressPointerId = null;
    startX = ev.clientX;
    startY = typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : 0;
    lastClientX = startX;
    lastClientY = startY;
    pendingDeltaX = 0;
    dragLock = 'pending';
    longPressTriggered = false;
    horizontalDragCommitted = false;

    clearLongPress();
    if (host.mobile.agendaLongPressAction !== 'none') {
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        if (
          activePointerId !== null &&
          dragLock === 'pending' &&
          !host.disposed &&
          card.parentElement !== null &&
          card.isConnected !== false &&
          host.mobile.agendaLongPressAction !== 'none'
        ) {
          longPressTriggered = true;
          longPressPointerId = activePointerId;
          // Detach active pointer so dragging sideways after long-press cannot trigger horizontal swipe;
          // keep longPressTriggered armed until pointerup/pointercancel so synthetic click is suppressed.
          activePointerId = null;
          executeAgendaGestureAction(
            host,
            slot,
            reorder,
            host.mobile.agendaLongPressAction,
            { x: lastClientX, y: lastClientY },
          );
        }
      }, 400);
    }
  });

  card.addEventListener('pointermove', (ev: DomPointerEvent) => {
    if (
      activePointerId === null ||
      ev.pointerId !== activePointerId ||
      !Number.isFinite(ev.clientX)
    ) {
      return;
    }
    ev.stopPropagation?.();
    lastClientX = ev.clientX;
    lastClientY =
      typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : lastClientY;
    const dx = ev.clientX - startX;
    const dy =
      (typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : startY) -
      startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (dragLock === 'arrange') {
      const scrollOffset = (arrangeScrollEl?.scrollTop ?? 0) - initialScrollTop;
      const dy = lastClientY - startY + scrollOffset;
      card.style.transform = `translate3d(0, ${dy}px, 0)`;
      updateDropTarget(lastClientX, lastClientY);
      if (autoScrollRafId === null && arrangeScrollEl && typeof globalThis.requestAnimationFrame === 'function') {
        const rect = arrangeScrollEl.getBoundingClientRect?.();
        if (rect && (lastClientY < rect.top + 48 || lastClientY > rect.bottom - 48)) {
          autoScrollRafId = globalThis.requestAnimationFrame(stepAutoScroll);
        }
      }
      return;
    }

    if (absX > host.mobile.dragStartSlopPx || absY > host.mobile.dragStartSlopPx) {
      clearLongPress();
    }

    if (dragLock === 'pending') {
      const slop = host.mobile.dragStartSlopPx;
      if (absX < slop && absY < slop) {
        return;
      }
      const hasAnySwipeAction =
        host.mobile.agendaSwipeRightAction !== 'none' ||
        host.mobile.agendaSwipeLeftAction !== 'none';
      if (absY >= absX || !hasAnySwipeAction) {
        dragLock = 'vertical';
        activePointerId = null;
        return;
      }
      dragLock = 'horizontal';
      host.isDraggingCard = true;
      card.classList.add('is-dragging');
      safeSetPointerCapture(card, ev.pointerId);
    }

    if (dragLock === 'horizontal') {
      pendingDeltaX = dx;
      if (typeof globalThis.requestAnimationFrame === 'function') {
        if (host.swipeRafId === null) {
          host.swipeRafId = globalThis.requestAnimationFrame(() => {
            host.swipeRafId = null;
            if (!host.disposed && activePointerId !== null && dragLock === 'horizontal') {
              applyAgendaDragFrame(pendingDeltaX);
            }
          });
        }
      } else {
        applyAgendaDragFrame(pendingDeltaX);
      }
    }
  });

  const finishCardDrag = (ev: DomPointerEvent, cancelled: boolean): void => {
    clearLongPress();
    if (longPressPointerId !== null && ev.pointerId === longPressPointerId) {
      longPressPointerId = null;
      scheduleGestureFlagReset();
      return;
    }
    if (activePointerId === null || ev.pointerId !== activePointerId) {
      return;
    }
    const wasArrange = dragLock === 'arrange';
    const wasHorizontal = dragLock === 'horizontal';
    const deltaX =
      cancelled || !wasHorizontal || !Number.isFinite(ev.clientX) ? 0 : ev.clientX - startX;
    const finalDropTarget = arrangeDropTarget;
    const pointerId = activePointerId;
    activePointerId = null;
    dragLock = 'pending';
    arrangeDropTarget = null;

    if (wasArrange) {
      cancelAutoScrollRaf();
      arrangeScrollEl = null;
      arrangeDragCache = null;
      host.isDraggingCard = false;
      safeReleasePointerCapture(card, pointerId);
      card.classList.remove('is-arranging');
      clearDropIndicators();
      card.style.transform = '';
      horizontalDragCommitted = true;
      scheduleGestureFlagReset();

      const pending = host.deferredSnapshot;
      host.deferredSnapshot = null;

      if (!cancelled && finalDropTarget !== null) {
        if (finalDropTarget.kind === 'group') {
          const dragBatch = getDraggedBatchIds();
          const prevSelectedKey = host.selectedSlotKey;
          host.selectedSlotKey = `task:${finalDropTarget.targetTaskId}`;
          host.pendingFocusTarget = 'root';
          host.runAsync(async () => {
            const res = await host.viewModel.groupTasksIntoParent(
              dragBatch,
              finalDropTarget.targetTaskId,
            );
            if ((!res || res.groupedTaskIds.length === 0) && !host.disposed) {
              host.selectedSlotKey = prevSelectedKey;
              if (pending) {
                host.renderSnapshot(pending);
              }
            }
          });
        } else if (finalDropTarget.kind === 'elevate') {
          const dragBatch = getDraggedBatchIds();
          host.pendingFocusTarget = 'root';
          host.runAsync(async () => {
            const res = await host.viewModel.elevateTasksToSubAgendaDepth(
              dragBatch,
              finalDropTarget.targetDepth,
            );
            if ((!res || res.elevatedTaskIds.length === 0) && pending && !host.disposed) {
              host.renderSnapshot(pending);
            }
          });
        } else {
          host.selectedSlotKey = `task:${slot.task.id}`;
          host.runAsync(async () => {
            const moved = await host.viewModel.reorderLiquidToSlot(
              slot.task.id,
              finalDropTarget.beforeSlotIndex,
            );
            if (!moved && pending && !host.disposed) {
              host.renderSnapshot(pending);
            }
          });
        }
      } else if (pending && !host.disposed) {
        host.renderSnapshot(pending);
      }
      return;
    }

    if (wasHorizontal) {
      cancelSwipeRaf();
      host.isDraggingCard = false;
      safeReleasePointerCapture(card, pointerId);
      card.classList.remove(
        'is-dragging',
        'swipe-right-active',
        'swipe-left-active',
        'swipe-tone-positive',
        'swipe-tone-destructive',
        'swipe-tone-accent',
      );
      card.style.transform = '';
      // Suppress synthetic post-pointerup click even on cancelled / sub-threshold horizontal drags
      horizontalDragCommitted = true;
      scheduleGestureFlagReset();

      const pending = host.deferredSnapshot;
      host.deferredSnapshot = null;

      let committed = false;
      const gesturePos =
        Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)
          ? { x: ev.clientX, y: ev.clientY }
          : undefined;
      if (!cancelled) {
        if (deltaX >= host.swipeThresholdPx && host.mobile.agendaSwipeRightAction !== 'none') {
          committed = true;
          executeAgendaGestureAction(
            host,
            slot,
            reorder,
            host.mobile.agendaSwipeRightAction,
            gesturePos,
          );
        } else if (
          deltaX <= -host.swipeThresholdPx &&
          host.mobile.agendaSwipeLeftAction !== 'none'
        ) {
          committed = true;
          executeAgendaGestureAction(
            host,
            slot,
            reorder,
            host.mobile.agendaSwipeLeftAction,
            gesturePos,
          );
        }
      }
      if (!committed && pending && !host.disposed) {
        host.renderSnapshot(pending);
      }
    }
  };

  card.addEventListener('pointerup', (ev: DomPointerEvent) => finishCardDrag(ev, false));
  card.addEventListener('pointercancel', (ev: DomPointerEvent) => finishCardDrag(ev, true));
  card.addEventListener('lostpointercapture', (ev: { target?: unknown } & DomPointerEvent) => {
    if (ev.target && ev.target !== card) {
      return;
    }
    finishCardDrag(ev, true);
  });

  return card;
}

export function renderInlineAnchorForm(
  host: RendererHost,
  task: TaskNode,
): { form: DomElement; input: DomElement } {
  const form = host.el('div', 'sns-inline-form', undefined, {
    'data-role': 'anchor-form',
    'data-task-id': task.id,
  });
  const input = host.el('input', 'sns-inline-input sns-time-input', undefined, {
    'data-role': 'anchor-input',
    'data-task-id': task.id,
    'data-focus-key': 'anchor',
  });
  input.type = 'text';
  input.placeholder = 'HH:MM or 1800';
  input.value = host.anchorDraft;

  const commit = (): void => {
    const value = input.value ?? '';
    const refDate = host.anchoringReferenceDate ?? undefined;
    host.anchoringTaskId = null;
    host.anchorDraft = '';
    host.anchoringReferenceDate = null;
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.anchorStone(task.id, value, refDate));
  };

  const cancel = (): void => {
    host.anchoringTaskId = null;
    host.anchorDraft = '';
    host.anchoringReferenceDate = null;
    host.pendingFocusTarget = 'root';
    host.renderSnapshot(host.viewModel.getSnapshot());
  };

  input.addEventListener('input', () => {
    host.anchorDraft = input.value ?? '';
  });
  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      commit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    } else {
      handleInlineInputEditShortcuts(ev, input, (value) => {
        host.anchorDraft = value;
      });
    }
  });

  form.appendChild(input);
  form.appendChild(
    host.button('Set', 'sns-btn-primary sns-btn-compact', 'anchor-confirm', commit),
  );
  form.appendChild(host.button('×', 'sns-ghost-icon', 'anchor-cancel', cancel));

  return { form, input };
}

export function renderInlineRenameForm(
  host: RendererHost,
  task: TaskNode,
): { form: DomElement; input: DomElement } {
  const form = host.el('div', 'sns-inline-form', undefined, {
    'data-role': 'rename-form',
    'data-task-id': task.id,
  });
  const input = host.el('input', 'sns-inline-input', undefined, {
    'data-role': 'rename-input',
    'data-task-id': task.id,
    'data-focus-key': 'rename',
  });
  input.type = 'text';
  input.value = host.renameDraft;

  const commit = (): void => {
    const value = (input.value ?? '').trim();
    host.renamingTaskId = null;
    host.renameDraft = '';
    host.pendingFocusTarget = 'root';
    if (value.length === 0 || value === task.title) {
      host.renderSnapshot(host.viewModel.getSnapshot());
      return;
    }
    host.runAsync(() => host.viewModel.renameTask(task.id, value));
  };

  const cancel = (): void => {
    host.renamingTaskId = null;
    host.renameDraft = '';
    host.pendingFocusTarget = 'root';
    host.renderSnapshot(host.viewModel.getSnapshot());
  };

  input.addEventListener('input', () => {
    host.renameDraft = input.value ?? '';
  });
  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      commit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    } else {
      handleInlineInputEditShortcuts(ev, input, (value) => {
        host.renameDraft = value;
      });
    }
  });

  form.appendChild(input);
  form.appendChild(
    host.button('Save', 'sns-btn-primary sns-btn-compact', 'rename-confirm', commit),
  );
  form.appendChild(host.button('×', 'sns-ghost-icon', 'rename-cancel', cancel));

  return { form, input };
}

export function renderGhostCard(
  host: RendererHost,
  slot: ObsidianGhostSlotView,
  index: number,
  isSelected: boolean,
  focusTargets: Map<string, DomElement>,
): DomElement {
  const key = ghostKey(slot.ghost);
  const isMaterializing = !host.laterDrawerOpen && host.materializingGhostKey === key;
  const isSearchMatch =
    host.searchQuery.length > 0 && 'ghost gap'.includes(host.searchQuery.toLowerCase());

  const classes = [
    'sns-slot-card',
    'is-ghost',
    isSelected ? 'is-selected' : '',
    isMaterializing ? 'is-editing' : '',
    isSearchMatch ? 'is-search-match' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const card = host.el('div', classes, undefined, {
    'data-slot-kind': 'ghost',
    'data-ghost-key': key,
    'data-selected': String(isSelected),
  });

  const main = host.el('div', 'sns-slot-main');
  const ghostTimeEl = host.el('span', 'sns-slot-time', slot.startFormatted, {
    'data-role': 'slot-time',
  });
  host.dom.slotTimeEls.push(ghostTimeEl);
  main.appendChild(ghostTimeEl);

  if (isMaterializing) {
    const form = host.el('div', 'sns-inline-form', undefined, { 'data-role': 'ghost-form' });
    const input = host.el('input', 'sns-inline-input', undefined, {
      'data-role': 'ghost-input',
      'data-ghost-key': key,
      'data-focus-key': 'ghost',
    });
    input.type = 'text';
    input.placeholder = `Fill ${formatDuration(slot.durationMinutes)} gap…`;
    input.value = host.ghostDraft;

    const commit = (): void => {
      const title = (input.value ?? '').trim();
      host.materializingGhostKey = null;
      host.ghostDraft = '';
      host.pendingFocusTarget = 'root';
      if (title.length === 0) {
        host.renderSnapshot(host.viewModel.getSnapshot());
        return;
      }
      host.runAsync(async () => {
        const liveSlot = host.viewModel
          .getSnapshot()
          .timeline.find((s) => s.kind === 'ghost' && ghostKey(s.ghost) === key);
        const targetGhost = liveSlot?.kind === 'ghost' ? liveSlot.ghost : slot.ghost;
        const created = await host.viewModel.materializeGhost(targetGhost, title);
        if (!host.disposed) {
          host.selectedSlotKey = `task:${created.id}`;
          const fresh = host.viewModel.getSnapshot();
          if (fresh.phase === 'agenda' && !host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
            const idx = fresh.timeline.findIndex(
              (s) => s.kind === 'task' && s.task.id === created.id,
            );
            if (idx !== -1) {
              host.selectSlotAt(idx, fresh);
            }
          }
        }
      });
    };

    const cancel = (): void => {
      host.materializingGhostKey = null;
      host.ghostDraft = '';
      host.pendingFocusTarget = 'root';
      host.renderSnapshot(host.viewModel.getSnapshot());
    };

    input.addEventListener('input', () => {
      host.ghostDraft = input.value ?? '';
    });
    input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else {
        handleInlineInputEditShortcuts(ev, input, (value) => {
          host.ghostDraft = value;
        });
      }
    });

    form.appendChild(input);
    form.appendChild(
      host.button('Fill', 'sns-btn-primary sns-btn-compact', 'ghost-confirm', commit),
    );
    form.appendChild(host.button('×', 'sns-ghost-icon', 'ghost-cancel', cancel));
    main.appendChild(form);

    host.dom.activeInlineInputEl = input;
    host.dom.slotGhostLabelEls.push(null);
    focusTargets.set('ghost', input);
  } else {
    const ghostLabelEl = host.el('span', 'sns-ghost-label', `${formatDuration(slot.durationMinutes)} gap`, {
      'data-role': 'ghost-label',
    });
    host.dom.slotGhostLabelEls.push(ghostLabelEl);
    main.appendChild(ghostLabelEl);
    card.addEventListener('click', () => {
      if (host.disposed) {
        return;
      }
      const timeline = host.viewModel.getSnapshot().timeline;
      const freshIdx = timeline.findIndex((s) => s.kind === 'ghost' && ghostKey(s.ghost) === key);
      const freshSlot = freshIdx !== -1 ? timeline[freshIdx] : undefined;
      host.selectedIndex = freshIdx !== -1 ? freshIdx : index;
      host.openGhostEditor(freshSlot?.kind === 'ghost' ? freshSlot : slot);
    });
  }

  const ghostDurationEl = host.el('span', 'sns-slot-duration', formatDuration(slot.durationMinutes), {
    'data-role': 'slot-duration',
  });
  host.dom.slotDurationEls.push(ghostDurationEl);
  main.appendChild(ghostDurationEl);

  card.appendChild(main);
  return card;
}
