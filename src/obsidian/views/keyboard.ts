import {
  canReorderLiquidTask,
  canReorderSubAgendaLiquidTask,
  stepDurationDown,
  stepDurationUp,
} from '../../core/index.js';
import type { DomKeyboardEvent } from '../types.js';
import type { ObsidianViewSnapshot } from '../view-model.js';
import {
  getAltPhaseShortcut,
  isEditableTarget,
  type RendererHost,
} from './dom-utils.js';

const HALF_PAGE_STEP = 10;

export function handleRendererKeyDown(host: RendererHost, ev: DomKeyboardEvent): void {
  if (host.disposed) {
    return;
  }

  // Do not hijack typing inside inputs/textareas; inline handlers manage Enter/Escape/Tab/Ctrl+u.
  if (isEditableTarget(ev.target)) {
    return;
  }

  const key = ev.key;
  const mod = Boolean(ev.ctrlKey || ev.metaKey);
  const snapshot = host.viewModel.getSnapshot();

  // Help overlay captures Escape / ? / q to close and j/k/arrows/PageUp/Down/g/G to scroll
  if (host.helpOpen) {
    const dialog = host.dom.helpDialogEl;
    if (key === 'Escape' || key === '?' || (!mod && !ev.altKey && key === 'q')) {
      ev.preventDefault();
      host.toggleHelpOverlay(snapshot);
    } else if (dialog && typeof dialog.scrollTop === 'number') {
      if (key === 'j' || key === 'ArrowDown') {
        ev.preventDefault();
        dialog.scrollTop += 48;
      } else if (key === 'k' || key === 'ArrowUp') {
        ev.preventDefault();
        dialog.scrollTop = Math.max(0, dialog.scrollTop - 48);
      } else if (
        key === 'PageDown' ||
        (ev.ctrlKey && !ev.metaKey && !ev.altKey && key.toLowerCase() === 'd')
      ) {
        ev.preventDefault();
        dialog.scrollTop += 180;
      } else if (
        key === 'PageUp' ||
        (ev.ctrlKey && !ev.metaKey && !ev.altKey && key.toLowerCase() === 'u')
      ) {
        ev.preventDefault();
        dialog.scrollTop = Math.max(0, dialog.scrollTop - 180);
      } else if (key === 'g' || key === 'Home') {
        ev.preventDefault();
        dialog.scrollTop = 0;
      } else if (key === 'G' || key === 'End') {
        ev.preventDefault();
        dialog.scrollTop = dialog.scrollHeight ?? 10_000;
      }
    }
    return;
  }

  // Mod+Z / Ctrl+R Undo & Redo
  const isDumpInsertVisible =
    snapshot.phase === 'dump' && !host.dumpNormalMode && !host.laterDrawerOpen && !host.helpOpen;
  if (mod && key.toLowerCase() === 'z') {
    ev.preventDefault();
    const canRun = ev.shiftKey ? snapshot.canRedo : snapshot.canUndo;
    if (canRun) {
      host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    }
    host.runAsync(() => (ev.shiftKey ? host.viewModel.redo() : host.viewModel.undo()));
    return;
  }
  if (ev.ctrlKey && !ev.metaKey && !ev.altKey && key.toLowerCase() === 'r') {
    ev.preventDefault();
    if (snapshot.canRedo) {
      host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    }
    host.runAsync(() => host.viewModel.redo());
    return;
  }

  // Ctrl+d finishes Brain Dump from Normal mode as well (parity with Insert mode & TUI)
  if (
    ev.ctrlKey &&
    !ev.metaKey &&
    !ev.altKey &&
    key.toLowerCase() === 'd' &&
    snapshot.phase === 'dump' &&
    !host.laterDrawerOpen
  ) {
    ev.preventDefault();
    host.dumpNormalMode = false;
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.finishDump());
    return;
  }

  // Vim Ctrl+d / Ctrl+u half-page navigation in Agenda and Later drawer
  if (ev.ctrlKey && !ev.metaKey && !ev.altKey && (host.laterDrawerOpen || snapshot.phase === 'agenda')) {
    const lower = key.toLowerCase();
    if (lower === 'd' || lower === 'u') {
      ev.preventDefault();
      const delta = lower === 'd' ? HALF_PAGE_STEP : -HALF_PAGE_STEP;
      if (host.laterDrawerOpen) {
        host.selectLaterAt(host.laterSelectedIndex + delta, snapshot);
      } else {
        host.selectSlotAt(host.selectedIndex + delta, snapshot);
      }
      return;
    }
  }

  // Global Alt+1/2/3 direct phase jump
  const altPhase = getAltPhaseShortcut(ev);
  if (altPhase && !host.helpOpen) {
    ev.preventDefault();
    host.switchToPhase(altPhase);
    return;
  }

  // Ignore other Alt/Ctrl/Meta combos so Obsidian global hotkeys (Cmd+P, Cmd+O, etc.) work untouched!
  if (mod || ev.altKey) {
    return;
  }

  // Global Tab / Shift+Tab phase cycle (Dump ↔ Triage ↔ Agenda)
  if (key === 'Tab' && !host.hasOpenInlineEditor()) {
    ev.preventDefault();
    host.cyclePhase(snapshot.phase, ev.shiftKey ? -1 : 1);
    return;
  }

  // Toggle shortcuts overlay
  if (key === '?') {
    ev.preventDefault();
    host.toggleHelpOverlay(snapshot);
    return;
  }

  // Global phase switching (1 / 2 / 3)
  if (key === '1') {
    ev.preventDefault();
    if (snapshot.phase === 'dump' && !host.laterDrawerOpen && host.dumpNormalMode) {
      host.setDumpNormalMode(false, snapshot);
      host.dom.dumpInputEl?.focus?.();
      return;
    }
    host.switchToPhase('dump');
    return;
  }
  if (key === '2') {
    ev.preventDefault();
    host.switchToPhase('triage');
    return;
  }
  if (key === '3') {
    ev.preventDefault();
    host.switchToPhase('agenda');
    return;
  }

  // Global Undo / Sync / Later / Quick Append
  if (key === 'u') {
    ev.preventDefault();
    if (snapshot.canUndo) {
      host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    }
    host.runAsync(() => host.viewModel.undo());
    return;
  }
  if (key === 'R') {
    ev.preventDefault();
    host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    host.runAsync(() => host.viewModel.reloadFromVault());
    return;
  }
  if (key === 'L') {
    ev.preventDefault();
    host.toggleLaterDrawer(snapshot);
    return;
  }

  if (key === 'E' && host.onExportAgenda && snapshot.phase === 'agenda' && !host.laterDrawerOpen) {
    ev.preventDefault();
    host.runAsync(async () => host.onExportAgenda!());
    return;
  }

  // Later drawer keyboard navigation takes priority when open
  if (host.laterDrawerOpen) {
    if (key === 'a') {
      ev.preventDefault();
      host.openAppendEditor(snapshot);
      return;
    }
    handleLaterKeyDown(host, ev, snapshot);
    return;
  }

  if (key === 'a' && snapshot.phase !== 'dump') {
    ev.preventDefault();
    host.openAppendEditor(snapshot);
    return;
  }

  if (snapshot.phase === 'dump') {
    if (key === 'Escape') {
      ev.preventDefault();
      host.dumpNormalMode = false;
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.finishDump());
    } else if (key === 'i' || key === 'a' || key === 'I' || key === 'A' || key === 'Enter') {
      ev.preventDefault();
      host.setDumpNormalMode(false, snapshot);
      if (host.dom.dumpInputEl && host.dom.dumpInputEl.isConnected !== false) {
        host.dom.dumpInputEl.focus?.();
        if ((key === 'I' || key === 'A') && typeof host.dom.dumpInputEl.setSelectionRange === 'function') {
          const pos = key === 'I' ? 0 : (host.dom.dumpInputEl.value ?? '').length;
          try {
            host.dom.dumpInputEl.setSelectionRange(pos, pos);
          } catch {
            // Ignore inputs that disallow selection ranges
          }
        }
      } else {
        host.pendingFocusTarget = 'dump';
        host.renderSnapshot(snapshot);
      }
    }
    return;
  }

  if (snapshot.phase === 'triage') {
    handleTriageKeyDown(host, ev, snapshot);
    return;
  }

  handleAgendaKeyDown(host, ev, snapshot);
}

function handleLaterKeyDown(
  host: RendererHost,
  ev: DomKeyboardEvent,
  snapshot: ObsidianViewSnapshot,
): void {
  const key = ev.key;
  const tasks = snapshot.laterTasks;

  if (key === 'Escape') {
    ev.preventDefault();
    if (host.searchQuery.length > 0) {
      host.searchQuery = '';
      host.pendingFocusTarget = 'root';
      host.renderSnapshot(snapshot);
      return;
    }
    host.toggleLaterDrawer(snapshot);
    return;
  }

  if (key === '/') {
    ev.preventDefault();
    host.openSearchEditor();
    return;
  }

  if (key === 'n' && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, 1, false);
    return;
  }

  if (key === 'N' && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, -1, false);
    return;
  }

  if (key === 'j' || key === 'ArrowDown') {
    ev.preventDefault();
    host.selectLaterAt(host.laterSelectedIndex + 1, snapshot);
    return;
  }

  if (key === 'k' || key === 'ArrowUp') {
    ev.preventDefault();
    host.selectLaterAt(host.laterSelectedIndex - 1, snapshot);
    return;
  }

  if (key === 'PageDown') {
    ev.preventDefault();
    host.selectLaterAt(host.laterSelectedIndex + HALF_PAGE_STEP, snapshot);
    return;
  }

  if (key === 'PageUp') {
    ev.preventDefault();
    host.selectLaterAt(host.laterSelectedIndex - HALF_PAGE_STEP, snapshot);
    return;
  }

  if (key === 'g' || key === 'Home') {
    ev.preventDefault();
    host.selectLaterAt(0, snapshot);
    return;
  }

  if (key === 'G' || key === 'End') {
    ev.preventDefault();
    host.selectLaterAt(tasks.length - 1, snapshot);
    return;
  }

  const selected = tasks[host.laterSelectedIndex];
  if (!selected) {
    return;
  }

  if (key === 'l' || key === 'ArrowRight' || key === 'Enter') {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.promoteToNow(selected.id));
    return;
  }

  if (key === 'x' || key === ' ') {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.setTaskStatus(selected.id, 'done'));
    return;
  }

  if (key === '+' || key === '=' || key === ']') {
    ev.preventDefault();
    if (stepDurationUp(selected.duration) !== selected.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(selected.id, 'up'));
    return;
  }

  if (key === '-' || key === '[') {
    ev.preventDefault();
    if (stepDurationDown(selected.duration) !== selected.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(selected.id, 'down'));
    return;
  }

  if (key === 's') {
    ev.preventDefault();
    if (selected.anchored) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.unanchorStone(selected.id));
    } else {
      host.viewModel.setTransientStatus('Promote to Now (l) to anchor as a Stone on the timeline.');
    }
    return;
  }

  if (key === 'r') {
    ev.preventDefault();
    host.openRenameEditorForTask(selected, false);
    return;
  }

  if (key === 'o' && host.onOpenTask) {
    ev.preventDefault();
    host.runAsync(async () => host.onOpenTask!(selected.id));
    return;
  }

  if (key === 'O' || key === '>') {
    ev.preventDefault();
    host.openSubAgenda(selected.id);
  }
}

function handleTriageKeyDown(
  host: RendererHost,
  ev: DomKeyboardEvent,
  snapshot: ObsidianViewSnapshot,
): void {
  const key = ev.key;

  if (key === 'l' || key === 'ArrowRight') {
    ev.preventDefault();
    if (snapshot.triageCard) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.triageDecision('now'));
    }
    return;
  }

  if (key === 'h' || key === 'ArrowLeft') {
    ev.preventDefault();
    if (snapshot.triageCard) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.triageDecision('later'));
    }
    return;
  }

  if (key === 'A') {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.acceptAllTriage());
    return;
  }

  if ((key === '+' || key === '=' || key === ']') && snapshot.triageCard) {
    ev.preventDefault();
    if (stepDurationUp(snapshot.triageCard.duration) !== snapshot.triageCard.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(snapshot.triageCard!.id, 'up'));
    return;
  }

  if ((key === '-' || key === '[') && snapshot.triageCard) {
    ev.preventDefault();
    if (stepDurationDown(snapshot.triageCard.duration) !== snapshot.triageCard.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(snapshot.triageCard!.id, 'down'));
    return;
  }

  if (key === 's' && snapshot.triageCard) {
    ev.preventDefault();
    if (snapshot.triageCard.anchored) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.unanchorStone(snapshot.triageCard!.id));
    } else {
      host.viewModel.setTransientStatus('Send to Now (l) to anchor as a Stone on the timeline.');
    }
    return;
  }

  if ((key === 'x' || key === ' ') && snapshot.triageCard) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.setTaskStatus(snapshot.triageCard!.id, 'done'));
    return;
  }

  if (key === 'r' && snapshot.triageCard) {
    ev.preventDefault();
    host.openRenameEditorForTask(snapshot.triageCard, false);
    return;
  }

  if (key === 'o' && snapshot.triageCard && host.onOpenTask) {
    ev.preventDefault();
    host.runAsync(async () => host.onOpenTask!(snapshot.triageCard!.id));
    return;
  }

  if ((key === 'O' || key === '>') && snapshot.triageCard) {
    ev.preventDefault();
    host.openSubAgenda(snapshot.triageCard.id);
    return;
  }

  if (key === 'Enter' && !snapshot.triageCard) {
    ev.preventDefault();
    host.switchToPhase('agenda');
  }
}

function handleAgendaKeyDown(
  host: RendererHost,
  ev: DomKeyboardEvent,
  snapshot: ObsidianViewSnapshot,
): void {
  const key = ev.key;
  const timeline = snapshot.timeline;

  if (key === 'Escape') {
    if (host.searchQuery.length > 0) {
      ev.preventDefault();
      host.searchQuery = '';
      host.pendingFocusTarget = 'root';
      host.renderSnapshot(snapshot);
      return;
    }
    if (snapshot.activeSubAgendaParentId) {
      ev.preventDefault();
      host.closeSubAgenda();
      return;
    }
  }

  if ((key === '<' || key === 'Backspace') && snapshot.activeSubAgendaParentId) {
    ev.preventDefault();
    host.closeSubAgenda();
    return;
  }

  if (key === '/') {
    ev.preventDefault();
    host.openSearchEditor();
    return;
  }

  if (key === 'n' && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, 1, false);
    return;
  }

  if (key === 'N' && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, -1, false);
    return;
  }

  if (key === 'j' || (key === 'ArrowDown' && !ev.shiftKey)) {
    ev.preventDefault();
    host.selectSlotAt(host.selectedIndex + 1, snapshot);
    return;
  }

  if (key === 'k' || (key === 'ArrowUp' && !ev.shiftKey)) {
    ev.preventDefault();
    host.selectSlotAt(host.selectedIndex - 1, snapshot);
    return;
  }

  if (key === 'PageDown') {
    ev.preventDefault();
    host.selectSlotAt(host.selectedIndex + HALF_PAGE_STEP, snapshot);
    return;
  }

  if (key === 'PageUp') {
    ev.preventDefault();
    host.selectSlotAt(host.selectedIndex - HALF_PAGE_STEP, snapshot);
    return;
  }

  if (key === 'g' || key === 'Home') {
    ev.preventDefault();
    host.selectSlotAt(0, snapshot);
    return;
  }

  if (key === 'G' || key === 'End') {
    ev.preventDefault();
    host.selectSlotAt(timeline.length - 1, snapshot);
    return;
  }

  const selected = timeline[host.selectedIndex];
  if (!selected) {
    return;
  }

  if (selected.kind === 'ghost') {
    if (key === 'm' || key === 'Enter') {
      ev.preventDefault();
      host.openGhostEditor(selected);
    } else if (
      key === 'J' ||
      key === 'K' ||
      (ev.shiftKey && (key === 'ArrowDown' || key === 'ArrowUp')) ||
      key === '+' ||
      key === '=' ||
      key === ']' ||
      key === '-' ||
      key === '[' ||
      key === 's' ||
      key === 'S' ||
      key === 'x' ||
      key === ' ' ||
      key === 'd' ||
      key === 'r' ||
      key === 'o'
    ) {
      ev.preventDefault();
      host.viewModel.setTransientStatus(
        'Ghost slot is ephemeral — press m or Enter to materialize it.',
      );
    }
    return;
  }

  const task = selected.task;

  const canReorder = (delta: -1 | 1): boolean =>
    snapshot.activeSubAgendaParentId
      ? canReorderSubAgendaLiquidTask(
          host.viewModel.engine.state,
          snapshot.activeSubAgendaParentId,
          task.id,
          delta,
        )
      : canReorderLiquidTask(host.viewModel.engine.state, task.id, delta);

  if (key === 'J' || (key === 'ArrowDown' && ev.shiftKey)) {
    ev.preventDefault();
    if (!selected.anchored && canReorder(1)) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.reorderLiquid(task.id, 1));
    return;
  }

  if (key === 'K' || (key === 'ArrowUp' && ev.shiftKey)) {
    ev.preventDefault();
    if (!selected.anchored && canReorder(-1)) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.reorderLiquid(task.id, -1));
    return;
  }

  if (key === '+' || key === '=' || key === ']') {
    ev.preventDefault();
    if (stepDurationUp(task.duration) !== task.duration) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(task.id, 'up'));
    return;
  }

  if (key === '-' || key === '[') {
    ev.preventDefault();
    if (stepDurationDown(task.duration) !== task.duration) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(task.id, 'down'));
    return;
  }

  if (key === 'S') {
    ev.preventDefault();
    host.openAnchorEditor(selected);
    return;
  }

  if (key === 's') {
    ev.preventDefault();
    host.selectedSlotKey = `task:${task.id}`;
    host.pendingFocusTarget = 'root';
    if (selected.anchored) {
      host.runAsync(() => host.viewModel.unanchorStone(task.id));
    } else {
      host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(task.id));
    }
    return;
  }

  if (key === 'r') {
    ev.preventDefault();
    host.openRenameEditor(selected);
    return;
  }

  if (key === 'x' || key === ' ') {
    ev.preventDefault();
    host.selectedSlotKey = null;
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.setTaskStatus(task.id, 'done'));
    return;
  }

  if (key === 'd') {
    ev.preventDefault();
    host.selectedSlotKey = null;
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.deferToLater(task.id));
    return;
  }

  if (key === 'O' || key === '>') {
    ev.preventDefault();
    host.openSubAgenda(task.id);
    return;
  }

  if (key === 'o' || key === 'Enter') {
    if (host.onOpenTask) {
      ev.preventDefault();
      host.runAsync(async () => host.onOpenTask!(task.id));
    }
  }
}
