import {
  calculateRollupSummary,
  formatActionKeyLabel,
  formatDuration,
  formatDurationBadge,
  stepDurationDown,
  stepDurationUp,
  type TaskNode,
} from '../../core/index.js';
import type { DomElement, DomPointerEvent } from '../types.js';
import type { ObsidianViewSnapshot } from '../view-model.js';
import {
  isClientXAtScreenEdge,
  isTouchEdgeGesture,
  safeReleasePointerCapture,
  safeSetPointerCapture,
  type RendererHost,
} from './dom-utils.js';
import { renderInlineRenameForm } from './phase-agenda.js';

/**
 * Outer horizontal screen-edge deadzone (px) for touch pointers so Obsidian Mobile's
 * left/right sidebar drawer edge-swipe gestures are never hijacked by Triage card drags.
 */
export const TOUCH_EDGE_GUARD_PX = 24;

/**
 * Small pointer-move deadzone (px) before locking a Triage gesture as horizontal swipe
 * vs. native vertical scrolling on touchscreens.
 */
export const DRAG_START_SLOP_PX = 6;

export function renderTriagePhase(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
  focusTargets: Map<string, DomElement>,
): DomElement {
  const section = host.el('div', 'sns-triage-section', undefined, { 'data-role': 'triage-view' });

  if (!snapshot.triageCard) {
    const emptyWrap = host.el('div', 'sns-empty-state');
    emptyWrap.appendChild(host.el('div', 'sns-empty', 'Queue clear.'));
    emptyWrap.appendChild(
      host.button(
        'Open Agenda →',
        'sns-ghost-btn is-accent',
        'phase-agenda',
        () => {
          host.switchToPhase('agenda');
        },
        { title: `Switch to Agenda (${formatActionKeyLabel(host.keybindings, 'phase.agenda', 1)} / Enter)` },
      ),
    );
    emptyWrap.appendChild(
      host.button(
        '+ Quick-add thought',
        'sns-ghost-btn',
        'triage-empty-add',
        () => {
          host.openAppendEditor(host.viewModel.getSnapshot());
        },
        { title: `Quick-add thought (${formatActionKeyLabel(host.keybindings, 'task.quickAdd', 1)})` },
      ),
    );
    if (host.onLoadFile) {
      emptyWrap.appendChild(
        host.button(
          'Load .md file…',
          'sns-ghost-btn',
          'triage-load-file',
          () => {
            host.runAsync(async () => host.onLoadFile!('triage'));
          },
          { title: `Load a Markdown file into Triage (${formatActionKeyLabel(host.keybindings, 'triage.loadFile', 1)})` },
        ),
      );
    }
    section.appendChild(emptyWrap);
    return section;
  }

  section.appendChild(
    renderSwipeCard(host, snapshot.triageCard, snapshot.triageCount, focusTargets),
  );

  const triageTask = snapshot.triageCard;
  const controls = host.el('div', 'sns-triage-actions');
  controls.appendChild(
    host.renderKeyedAction(
      formatActionKeyLabel(host.keybindings, 'triage.later', 1),
      '← Later',
      'sns-ghost-btn sns-btn-later',
      'triage-later',
      () => {
        host.clearInlineEditors();
        host.pendingFocusTarget = 'root';
        host.runAsync(() => host.viewModel.triageDecision('later'));
      },
    ),
  );
  controls.appendChild(
    host.button(
      '−',
      'sns-ghost-btn',
      'dur-down',
      () => {
        const hadEditor = host.hasOpenInlineEditor();
        host.clearInlineEditors();
        if (hadEditor || stepDurationDown(triageTask.duration) !== triageTask.duration) {
          host.pendingFocusTarget = 'root';
        }
        host.runAsync(() => host.viewModel.stepDuration(triageTask.id, 'down'));
      },
      {
        title: `Shorter (${formatActionKeyLabel(host.keybindings, 'task.durationDown', 1)})`,
        extraAttrs: { 'data-task-id': triageTask.id },
      },
    ),
  );
  controls.appendChild(
    host.button(
      '+',
      'sns-ghost-btn',
      'dur-up',
      () => {
        const hadEditor = host.hasOpenInlineEditor();
        host.clearInlineEditors();
        if (hadEditor || stepDurationUp(triageTask.duration) !== triageTask.duration) {
          host.pendingFocusTarget = 'root';
        }
        host.runAsync(() => host.viewModel.stepDuration(triageTask.id, 'up'));
      },
      {
        title: `Longer (${formatActionKeyLabel(host.keybindings, 'task.durationUp', 1)})`,
        extraAttrs: { 'data-task-id': triageTask.id },
      },
    ),
  );
  controls.appendChild(
    host.renderKeyedAction(
      formatActionKeyLabel(host.keybindings, 'triage.acceptAll', 1),
      'Accept all',
      'sns-ghost-btn',
      'triage-accept-all',
      () => {
        host.clearInlineEditors();
        host.pendingFocusTarget = 'root';
        host.runAsync(() => host.viewModel.acceptAllTriage());
      },
    ),
  );
  controls.appendChild(
    host.renderKeyedAction(
      formatActionKeyLabel(host.keybindings, 'task.quickAdd', 1),
      '+ Add',
      'sns-ghost-btn sns-btn-add',
      'triage-add',
      () => {
        host.openAppendEditor(host.viewModel.getSnapshot());
      },
    ),
  );
  controls.appendChild(
    host.renderKeyedAction(
      formatActionKeyLabel(host.keybindings, 'triage.now', 1),
      'Now →',
      'sns-ghost-btn sns-btn-now',
      'triage-now',
      () => {
        host.clearInlineEditors();
        host.pendingFocusTarget = 'root';
        host.runAsync(() => host.viewModel.triageDecision('now'));
      },
    ),
  );
  section.appendChild(controls);

  if (snapshot.triageUpcoming.length > 0) {
    const upNext = host.el('div', 'sns-triage-upcoming');
    const list = host.el('ul', 'sns-quiet-list');
    for (const task of snapshot.triageUpcoming.slice(0, 4)) {
      list.appendChild(host.el('li', 'sns-quiet-item', task.title));
    }
    upNext.appendChild(list);
    section.appendChild(upNext);
  }

  return section;
}

export function renderSwipeCard(
  host: RendererHost,
  task: TaskNode,
  remainingCount: number,
  focusTargets: Map<string, DomElement>,
): DomElement {
  const isRenaming = !host.laterDrawerOpen && host.renamingTaskId === task.id;
  const card = host.el('div', `sns-triage-card${isRenaming ? ' is-editing' : ''}`, undefined, {
    'data-role': 'triage-card',
    'data-task-id': task.id,
    'data-ignore-swipe': 'true',
  });

  let durLabel = formatDuration(task.duration);
  if (task.links.length > 0) {
    const { taskMap, linkIndex } = host.getStateLookup();
    const summary = calculateRollupSummary(task.id, taskMap, linkIndex);
    durLabel =
      formatDurationBadge(task.duration, summary.rollupMinutes, summary.linkedTodoCount) ||
      formatDuration(task.duration);
  }
  const stoneSuffix = task.anchored ? '  ·  ◆' : '';
  card.appendChild(
    host.el('div', 'sns-triage-meta', `1 / ${remainingCount}  ·  ${durLabel}${stoneSuffix}`),
  );

  if (isRenaming) {
    const { form, input } = renderInlineRenameForm(host, task);
    host.dom.activeInlineInputEl = input;
    focusTargets.set('rename', input);
    card.appendChild(form);
    return card;
  }

  card.appendChild(
    host.el('div', 'sns-triage-title', task.title, { 'data-role': 'triage-title' }),
  );

  let activePointerId: number | null = null;
  let activeTouchAllowed = false;
  let startX = 0;
  let startY = 0;
  let dragLock: 'pending' | 'horizontal' | 'vertical' = 'pending';
  let pendingDeltaX = 0;
  let swipeZone: 'none' | 'now' | 'later' | 'done' = 'none';
  let swipeSubmitted = false;

  // Prevent Obsidian Mobile's workspace-level sliding sidebar drawer from hijacking
  // horizontal touch swipes initiated on the Triage card body (outside the edge guard).
  card.addEventListener(
    'touchstart',
    (ev: { touches?: ArrayLike<{ clientX: number }>; stopPropagation?: () => void }) => {
      if (swipeSubmitted) {
        activeTouchAllowed = false;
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
      if (dragLock === 'horizontal') {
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
    ev.stopPropagation?.();
  });

  const applyDragFrame = (deltaX: number): void => {
    const rightEnabled = host.mobile.swipeRightAction !== 'none';
    const leftEnabled = host.mobile.swipeLeftAction !== 'none';
    const visualDx = (deltaX > 0 && !rightEnabled) || (deltaX < 0 && !leftEnabled) ? 0 : deltaX;
    if (visualDx === 0) {
      card.style.transform = '';
    } else {
      const rotation = Math.max(-10, Math.min(10, visualDx / 20));
      card.style.transform = `translate3d(${visualDx}px, 0, 0) rotate(${rotation.toFixed(1)}deg)`;
    }
    const nextZone: 'none' | 'now' | 'later' | 'done' =
      rightEnabled && deltaX >= host.swipeThresholdPx
        ? host.mobile.swipeRightAction
        : leftEnabled && deltaX <= -host.swipeThresholdPx
          ? host.mobile.swipeLeftAction
          : 'none';
    if (nextZone !== swipeZone) {
      swipeZone = nextZone;
      card.classList.toggle('swipe-now', nextZone === 'now');
      card.classList.toggle('swipe-later', nextZone === 'later');
      card.classList.toggle('swipe-done', nextZone === 'done');
    }
  };

  const cancelSwipeRaf = (): void => {
    if (host.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(host.swipeRafId);
      host.swipeRafId = null;
    }
  };

  const resetVisual = (): void => {
    cancelSwipeRaf();
    card.style.transform = '';
    swipeZone = 'none';
    card.classList.remove('swipe-now', 'swipe-later', 'swipe-done', 'is-dragging');
  };

  host.dom?.cleanupCallbacks?.push(() => {
    cancelSwipeRaf();
    if (activePointerId !== null) {
      if (dragLock === 'horizontal') {
        safeReleasePointerCapture(card, activePointerId);
      }
      activePointerId = null;
      dragLock = 'pending';
    }
    card.classList.remove('is-dragging');
  });

  card.addEventListener('pointerdown', (ev: DomPointerEvent) => {
    if (swipeSubmitted || activePointerId !== null || !Number.isFinite(ev.clientX)) {
      return;
    }
    if (ev.button !== undefined && ev.button !== 0) {
      return;
    }
    if (isTouchEdgeGesture(ev, host.mobile.touchEdgeGuardPx)) {
      return;
    }
    ev.stopPropagation?.();
    activePointerId = ev.pointerId;
    startX = ev.clientX;
    startY = typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : 0;
    dragLock = 'pending';
    pendingDeltaX = 0;
    swipeZone = 'none';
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
    const dx = ev.clientX - startX;
    const dy =
      (typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : startY) -
      startY;

    if (dragLock === 'pending') {
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const slop = host.mobile.dragStartSlopPx;
      if (absX < slop && absY < slop) {
        return;
      }
      const hasAnySwipeAction =
        host.mobile.swipeRightAction !== 'none' || host.mobile.swipeLeftAction !== 'none';
      if (absY > absX || !hasAnySwipeAction) {
        dragLock = 'vertical';
        activePointerId = null;
        return;
      }
      dragLock = 'horizontal';
      host.isDraggingCard = true;
      card.classList.add('is-dragging');
      safeSetPointerCapture(card, ev.pointerId);
    }

    if (dragLock !== 'horizontal') {
      return;
    }

    pendingDeltaX = dx;
    if (typeof globalThis.requestAnimationFrame === 'function') {
      if (host.swipeRafId === null) {
        host.swipeRafId = globalThis.requestAnimationFrame(() => {
          host.swipeRafId = null;
          if (!host.disposed && activePointerId !== null && dragLock === 'horizontal') {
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
    const wasHorizontal = dragLock === 'horizontal';
    const deltaX =
      cancelled || !wasHorizontal || !Number.isFinite(ev.clientX) ? 0 : ev.clientX - startX;
    const pointerId = activePointerId;
    activePointerId = null;
    dragLock = 'pending';

    const swipeAction =
      deltaX >= host.swipeThresholdPx
        ? host.mobile.swipeRightAction
        : deltaX <= -host.swipeThresholdPx
          ? host.mobile.swipeLeftAction
          : 'none';
    const committed = !cancelled && wasHorizontal && swipeAction !== 'none';

    if (wasHorizontal) {
      host.isDraggingCard = false;
      safeReleasePointerCapture(card, pointerId);
      if (committed) {
        // Keep the committed card gliding off-axis until Vault write + re-render swaps to the next card
        // (avoids a snap-back flicker on slower mobile flash storage)
        cancelSwipeRaf();
        card.classList.remove('is-dragging');
        const exitDir = deltaX >= 0 ? 1 : -1;
        card.style.transform = `translate3d(${exitDir * 120}%, 0, 0) rotate(${exitDir * 10}deg)`;
        card.style.opacity = '0';
      } else {
        resetVisual();
      }
    }

    const pending = host.deferredSnapshot;
    host.deferredSnapshot = null;

    if (committed) {
      const liveTopId = host.viewModel.engine.state.triageQueue[0];
      const taskStillExists = Object.prototype.hasOwnProperty.call(
        host.viewModel.engine.state.tasks,
        task.id,
      );
      if (!taskStillExists || liveTopId !== task.id) {
        // External VaultSync removed/replaced the card mid-drag; render latest state instead of triaging an unseen card
        card.style.opacity = '';
        resetVisual();
        if (!host.disposed) {
          host.renderSnapshot(pending ?? host.viewModel.getSnapshot());
        }
        return;
      }

      swipeSubmitted = true;
      host.clearInlineEditors();
      host.pendingFocusTarget = 'root';
      host.runAsync(async () => {
        try {
          if (swipeAction === 'done') {
            await host.viewModel.setTaskStatus(task.id, 'done');
          } else {
            const applied = await host.viewModel.triageDecision(swipeAction, task.id);
            if (!applied && !host.disposed) {
              swipeSubmitted = false;
              card.style.opacity = '';
              resetVisual();
              host.renderSnapshot(pending ?? host.viewModel.getSnapshot());
            }
          }
        } catch (err) {
          swipeSubmitted = false;
          card.style.opacity = '';
          resetVisual();
          if (
            !host.disposed &&
            (pending ||
              !Object.prototype.hasOwnProperty.call(host.viewModel.engine.state.tasks, task.id))
          ) {
            host.renderSnapshot(pending ?? host.viewModel.getSnapshot());
          }
          throw err;
        }
      });
    } else if (pending) {
      host.renderSnapshot(pending);
    }
  };

  card.addEventListener('pointerup', (ev: DomPointerEvent) => finishDrag(ev, false));
  card.addEventListener('pointercancel', (ev: DomPointerEvent) => finishDrag(ev, true));
  card.addEventListener('lostpointercapture', (ev: { target?: unknown } & DomPointerEvent) => {
    if (ev.target && ev.target !== card) {
      return;
    }
    finishDrag(ev, true);
  });

  return card;
}
