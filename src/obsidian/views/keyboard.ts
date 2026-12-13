import {
  canReorderLiquidTask,
  canReorderSubAgendaLiquidTask,
  formatActionKeyLabel,
  getDirectLinkedTaskIds,
  isExternalTask,
  matchesControlAction,
  stepDurationDown,
  stepDurationUp,
  type ControlActionId,
} from '../../core/index.js';
import type { DomKeyboardEvent } from '../types.js';
import type { ObsidianViewSnapshot } from '../view-model.js';
import {
  getAltPhaseShortcut,
  isEditableTarget,
  normalizeDomKeyEvent,
  slotKey,
  type RendererHost,
} from './dom-utils.js';

const HALF_PAGE_STEP = 10;

function matchesDomAction(
  host: RendererHost,
  ev: DomKeyboardEvent,
  action: ControlActionId,
): boolean {
  return matchesControlAction(normalizeDomKeyEvent(ev), host.keybindings, action);
}

export function handleRendererKeyDown(host: RendererHost, ev: DomKeyboardEvent): void {
  if (host.disposed) {
    return;
  }

  if (!ev || typeof ev.key !== 'string') {
    return;
  }

  // Do not hijack typing inside inputs/textareas; inline handlers manage Enter/Escape/Tab/Ctrl+u.
  if (isEditableTarget(ev.target)) {
    return;
  }

  const key = ev.key;
  const mod = Boolean(ev.ctrlKey || ev.metaKey);

  // Do not intercept unmodified Enter/Space on focused interactive buttons/links so native activation works
  const targetTag =
    typeof ev.target?.tagName === 'string' ? ev.target.tagName.toUpperCase() : undefined;
  if (
    (targetTag === 'BUTTON' || targetTag === 'A') &&
    !mod &&
    !ev.altKey &&
    (key === 'Enter' || key === ' ')
  ) {
    return;
  }

  const snapshot = host.viewModel.getSnapshot();

  // Help overlay captures Escape / overlay.help / q to close and nav bindings to scroll
  if (host.helpOpen) {
    const dialog = host.dom.helpDialogEl;
    if (
      (!mod && !ev.altKey && (key === 'Escape' || key === 'q')) ||
      matchesDomAction(host, ev, 'overlay.help')
    ) {
      ev.preventDefault();
      host.toggleHelpOverlay(snapshot);
    } else if (dialog && typeof dialog.scrollTop === 'number') {
      if (matchesDomAction(host, ev, 'nav.down')) {
        ev.preventDefault();
        dialog.scrollTop += 48;
      } else if (matchesDomAction(host, ev, 'nav.up')) {
        ev.preventDefault();
        dialog.scrollTop = Math.max(0, dialog.scrollTop - 48);
      } else if (matchesDomAction(host, ev, 'nav.halfPageDown')) {
        ev.preventDefault();
        dialog.scrollTop += 180;
      } else if (matchesDomAction(host, ev, 'nav.halfPageUp')) {
        ev.preventDefault();
        dialog.scrollTop = Math.max(0, dialog.scrollTop - 180);
      } else if (matchesDomAction(host, ev, 'nav.top')) {
        ev.preventDefault();
        dialog.scrollTop = 0;
      } else if (matchesDomAction(host, ev, 'nav.bottom')) {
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
  if (matchesDomAction(host, ev, 'history.redo')) {
    ev.preventDefault();
    if (snapshot.canRedo) {
      host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    }
    host.runAsync(() => host.viewModel.redo());
    return;
  }

  // Pending Triage Replace-vs-Append Prompt captures r/t/n/a/Enter/Escape on root Agenda (not while Later drawer is open)
  if (snapshot.pendingTriagePrompt && !snapshot.activeSubAgendaParentId && !host.laterDrawerOpen) {
    if (!mod && !ev.altKey) {
      const lower = key.toLowerCase();
      const choice =
        lower === 'r' || lower === 't'
          ? 'replace'
          : lower === 'n'
            ? 'replace-no-snapshot'
            : lower === 'a' || key === 'Enter' || key === 'Escape'
              ? 'append'
              : null;
      if (choice) {
        ev.preventDefault();
        host.pendingFocusTarget = 'root';
        host.runAsync(() => host.viewModel.commitTriageChoice(choice));
        return;
      }
    }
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

  // Vim half-page navigation (e.g. Ctrl+d / Ctrl+u / PageDown / PageUp) in Agenda and Later drawer
  if (host.laterDrawerOpen || snapshot.phase === 'agenda') {
    if (matchesDomAction(host, ev, 'nav.halfPageDown')) {
      ev.preventDefault();
      if (host.laterDrawerOpen) {
        host.selectLaterAt(host.laterSelectedIndex + HALF_PAGE_STEP, snapshot);
      } else {
        host.selectSlotAt(host.selectedIndex + HALF_PAGE_STEP, snapshot);
      }
      return;
    }
    if (matchesDomAction(host, ev, 'nav.halfPageUp')) {
      ev.preventDefault();
      if (host.laterDrawerOpen) {
        host.selectLaterAt(host.laterSelectedIndex - HALF_PAGE_STEP, snapshot);
      } else {
        host.selectSlotAt(host.selectedIndex - HALF_PAGE_STEP, snapshot);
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

  // Global phase cycle (default Tab / Shift+Tab)
  if (!host.hasOpenInlineEditor()) {
    if (matchesDomAction(host, ev, 'phase.prev')) {
      ev.preventDefault();
      host.cyclePhase(snapshot.phase, -1);
      return;
    }
    if (matchesDomAction(host, ev, 'phase.next')) {
      ev.preventDefault();
      host.cyclePhase(snapshot.phase, 1);
      return;
    }
  }

  // Ignore other Alt/Ctrl/Meta combos unless explicitly bound by user keybindings,
  // so Obsidian global hotkeys (Cmd+P, Cmd+O, etc.) work untouched!
  const isCustomBound = (action: ControlActionId): boolean => matchesDomAction(host, ev, action);

  if (isCustomBound('overlay.help')) {
    ev.preventDefault();
    host.toggleHelpOverlay(snapshot);
    return;
  }

  // Global phase switching (default 1 / 2 / 3)
  if (isCustomBound('phase.dump')) {
    ev.preventDefault();
    if (snapshot.phase === 'dump' && !host.laterDrawerOpen && host.dumpNormalMode) {
      host.setDumpNormalMode(false, snapshot);
      host.dom.dumpInputEl?.focus?.();
      return;
    }
    host.switchToPhase('dump');
    return;
  }
  if (isCustomBound('phase.triage')) {
    ev.preventDefault();
    host.switchToPhase('triage');
    return;
  }
  if (isCustomBound('phase.agenda')) {
    ev.preventDefault();
    host.switchToPhase('agenda');
    return;
  }

  // Global Undo / Sync / Later / Export
  if (isCustomBound('history.undo')) {
    ev.preventDefault();
    if (snapshot.canUndo) {
      host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    }
    host.runAsync(() => host.viewModel.undo());
    return;
  }
  if (isCustomBound('workspace.reload')) {
    ev.preventDefault();
    host.pendingFocusTarget = isDumpInsertVisible ? 'dump' : 'root';
    host.runAsync(() => host.viewModel.reloadFromVault());
    return;
  }
  if (isCustomBound('drawer.later')) {
    ev.preventDefault();
    host.toggleLaterDrawer(snapshot);
    return;
  }

  if (isCustomBound('agenda.export') && host.onExportAgenda) {
    ev.preventDefault();
    host.runAsync(async () => host.onExportAgenda!());
    return;
  }

  if (host.onLoadFile && !host.hasOpenInlineEditor()) {
    if (isCustomBound('agenda.loadFile')) {
      ev.preventDefault();
      host.runAsync(async () => host.onLoadFile!('agenda'));
      return;
    }
    if (isCustomBound('triage.loadFile')) {
      ev.preventDefault();
      host.runAsync(async () => host.onLoadFile!('triage'));
      return;
    }
  }

  if (isCustomBound('agenda.clearDone') && snapshot.phase === 'agenda' && !host.laterDrawerOpen) {
    ev.preventDefault();
    const hasDone =
      snapshot.hiddenDoneCount > 0 ||
      snapshot.timeline.some((s) => s.kind === 'task' && s.task.status === 'done');
    if (hasDone) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.clearDoneFromAgenda());
    return;
  }

  if (isCustomBound('agenda.toggleHideDone') && snapshot.phase === 'agenda' && !host.laterDrawerOpen) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.viewModel.toggleHideDone();
    return;
  }

  if (isCustomBound('agenda.toggleArrangeMode') && snapshot.phase === 'agenda' && !host.laterDrawerOpen) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.viewModel.toggleArrangeMode();
    return;
  }

  // Later drawer keyboard navigation takes priority when open
  if (host.laterDrawerOpen) {
    if (isCustomBound('task.quickAdd')) {
      ev.preventDefault();
      host.openAppendEditor(snapshot);
      return;
    }
    handleLaterKeyDown(host, ev, snapshot);
    return;
  }

  if (isCustomBound('task.quickAdd') && snapshot.phase !== 'dump') {
    ev.preventDefault();
    host.openAppendEditor(snapshot);
    return;
  }

  if (snapshot.phase === 'dump') {
    if (mod || ev.altKey) {
      return;
    }
    if (key === 'Escape' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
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

  if (key === 'Escape' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    if (host.searchQuery.length > 0) {
      host.searchQuery = '';
      host.pendingFocusTarget = 'root';
      host.renderSnapshot(snapshot);
      return;
    }
    if (host.inspectorOpen) {
      host.toggleInspector(snapshot);
      return;
    }
    host.toggleLaterDrawer(snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'task.inspect')) {
    ev.preventDefault();
    host.toggleInspector(snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'view.search')) {
    ev.preventDefault();
    host.openSearchEditor();
    return;
  }

  if (matchesDomAction(host, ev, 'view.searchNext') && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, 1, false);
    return;
  }

  if (matchesDomAction(host, ev, 'view.searchPrev') && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, -1, false);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.down')) {
    ev.preventDefault();
    host.selectLaterAt(host.laterSelectedIndex + 1, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.up')) {
    ev.preventDefault();
    host.selectLaterAt(host.laterSelectedIndex - 1, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.top')) {
    ev.preventDefault();
    host.selectLaterAt(0, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.bottom')) {
    ev.preventDefault();
    host.selectLaterAt(tasks.length - 1, snapshot);
    return;
  }

  const selected = tasks[host.laterSelectedIndex];
  if (!selected) {
    return;
  }

  if (matchesDomAction(host, ev, 'task.promote')) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.promoteToNow(selected.id));
    return;
  }

  if (matchesDomAction(host, ev, 'agenda.remove')) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.removeFromLater(selected.id));
    return;
  }

  if (matchesDomAction(host, ev, 'task.done')) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.setTaskStatus(selected.id, 'done'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.durationUp')) {
    ev.preventDefault();
    if (stepDurationUp(selected.duration) !== selected.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(selected.id, 'up'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.durationDown')) {
    ev.preventDefault();
    if (stepDurationDown(selected.duration) !== selected.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(selected.id, 'down'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.toggleStone')) {
    ev.preventDefault();
    if (selected.anchored) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.unanchorStone(selected.id));
    } else {
      const promoteKey = formatActionKeyLabel(host.keybindings, 'task.promote', 1);
      host.viewModel.setTransientStatus(
        `Promote to Now (${promoteKey}) to anchor as a Stone on the timeline.`,
      );
    }
    return;
  }

  if (matchesDomAction(host, ev, 'task.setStoneTime')) {
    ev.preventDefault();
    const promoteKey = formatActionKeyLabel(host.keybindings, 'task.promote', 1);
    host.viewModel.setTransientStatus(
      `Promote to Now (${promoteKey}) to schedule as a Stone on the timeline.`,
    );
    return;
  }

  if (matchesDomAction(host, ev, 'task.rename')) {
    ev.preventDefault();
    host.openRenameEditorForTask(selected, false);
    return;
  }

  if (matchesDomAction(host, ev, 'task.openSubAgenda')) {
    ev.preventDefault();
    host.openSubAgenda(selected.id);
    return;
  }

  if (matchesDomAction(host, ev, 'task.openEdit') && host.onOpenTask) {
    ev.preventDefault();
    host.runAsync(async () => host.onOpenTask!(selected.id));
  }
}

function handleTriageKeyDown(
  host: RendererHost,
  ev: DomKeyboardEvent,
  snapshot: ObsidianViewSnapshot,
): void {
  const key = ev.key;

  if (key === 'Escape' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && host.inspectorOpen) {
    ev.preventDefault();
    host.toggleInspector(snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'task.inspect')) {
    ev.preventDefault();
    host.toggleInspector(snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'triage.now')) {
    ev.preventDefault();
    if (snapshot.triageCard) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.triageDecision('now'));
    }
    return;
  }

  if (matchesDomAction(host, ev, 'triage.later')) {
    ev.preventDefault();
    if (snapshot.triageCard) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.triageDecision('later'));
    }
    return;
  }

  if (matchesDomAction(host, ev, 'triage.acceptAll')) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.acceptAllTriage());
    return;
  }

  if (matchesDomAction(host, ev, 'task.durationUp') && snapshot.triageCard) {
    ev.preventDefault();
    if (stepDurationUp(snapshot.triageCard.duration) !== snapshot.triageCard.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(snapshot.triageCard!.id, 'up'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.durationDown') && snapshot.triageCard) {
    ev.preventDefault();
    if (stepDurationDown(snapshot.triageCard.duration) !== snapshot.triageCard.duration) {
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(snapshot.triageCard!.id, 'down'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.toggleStone') && snapshot.triageCard) {
    ev.preventDefault();
    if (snapshot.triageCard.anchored) {
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.unanchorStone(snapshot.triageCard!.id));
    } else {
      const nowKey = formatActionKeyLabel(host.keybindings, 'triage.now', 1);
      host.viewModel.setTransientStatus(
        `Send to Now (${nowKey}) to anchor as a Stone on the timeline.`,
      );
    }
    return;
  }

  if (matchesDomAction(host, ev, 'task.setStoneTime') && snapshot.triageCard) {
    ev.preventDefault();
    const nowKey = formatActionKeyLabel(host.keybindings, 'triage.now', 1);
    host.viewModel.setTransientStatus(
      `Send to Now (${nowKey}) to schedule as a Stone on the timeline.`,
    );
    return;
  }

  if (matchesDomAction(host, ev, 'task.done') && snapshot.triageCard) {
    ev.preventDefault();
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.setTaskStatus(snapshot.triageCard!.id, 'done'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.rename') && snapshot.triageCard) {
    ev.preventDefault();
    host.openRenameEditorForTask(snapshot.triageCard, false);
    return;
  }

  if (matchesDomAction(host, ev, 'task.openSubAgenda') && snapshot.triageCard) {
    ev.preventDefault();
    host.openSubAgenda(snapshot.triageCard.id);
    return;
  }

  if (key === 'Enter' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !snapshot.triageCard) {
    ev.preventDefault();
    host.switchToPhase('agenda');
    return;
  }

  if (
    matchesDomAction(host, ev, 'task.openEdit') &&
    key !== 'Enter' &&
    snapshot.triageCard &&
    host.onOpenTask
  ) {
    ev.preventDefault();
    host.runAsync(async () => host.onOpenTask!(snapshot.triageCard!.id));
  }
}

function runArrangeGroupIntoTarget(
  host: RendererHost,
  childTaskIds: readonly string[],
  targetTaskId: string,
): void {
  const prevSelectedKey = host.selectedSlotKey;
  host.selectedSlotKey = `task:${targetTaskId}`;
  host.pendingFocusTarget = 'root';
  host.runAsync(async () => {
    const res = await host.viewModel.groupTasksIntoParent(childTaskIds, targetTaskId);
    if ((!res || res.groupedTaskIds.length === 0) && !host.disposed) {
      host.selectedSlotKey = prevSelectedKey;
      const fresh = host.viewModel.getSnapshot();
      const prevIdx = prevSelectedKey
        ? fresh.timeline.findIndex((s) => slotKey(s) === prevSelectedKey)
        : -1;
      if (prevIdx !== -1) {
        host.selectSlotAt(prevIdx, fresh);
      }
    }
  });
}

function handleAgendaKeyDown(
  host: RendererHost,
  ev: DomKeyboardEvent,
  snapshot: ObsidianViewSnapshot,
): void {
  const key = ev.key;
  const timeline = snapshot.timeline;

  if (key === 'Escape' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    if (host.searchQuery.length > 0) {
      ev.preventDefault();
      host.searchQuery = '';
      host.pendingFocusTarget = 'root';
      host.renderSnapshot(snapshot);
      return;
    }
    if (snapshot.selectedTaskIds.length > 0) {
      ev.preventDefault();
      host.pendingFocusTarget = 'root';
      host.viewModel.clearTaskSelection();
      return;
    }
    if (snapshot.arrangeMode) {
      ev.preventDefault();
      host.pendingFocusTarget = 'root';
      host.viewModel.setArrangeMode(false);
      return;
    }
    if (host.inspectorOpen) {
      ev.preventDefault();
      host.toggleInspector(snapshot);
      return;
    }
    if (snapshot.activeSubAgendaParentId) {
      ev.preventDefault();
      host.closeSubAgenda();
      return;
    }
  }

  if (matchesDomAction(host, ev, 'task.inspect')) {
    ev.preventDefault();
    host.toggleInspector(snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'subAgenda.back') && snapshot.activeSubAgendaParentId) {
    ev.preventDefault();
    host.closeSubAgenda();
    return;
  }

  if (matchesDomAction(host, ev, 'view.search')) {
    ev.preventDefault();
    host.openSearchEditor();
    return;
  }

  if (matchesDomAction(host, ev, 'view.searchNext') && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, 1, false);
    return;
  }

  if (matchesDomAction(host, ev, 'view.searchPrev') && host.searchQuery.length > 0) {
    ev.preventDefault();
    host.jumpToSearchMatch(snapshot, -1, false);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.down')) {
    ev.preventDefault();
    host.selectSlotAt(host.selectedIndex + 1, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.up')) {
    ev.preventDefault();
    host.selectSlotAt(host.selectedIndex - 1, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.top')) {
    ev.preventDefault();
    host.selectSlotAt(0, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'nav.bottom')) {
    ev.preventDefault();
    host.selectSlotAt(timeline.length - 1, snapshot);
    return;
  }

  const selected = timeline[host.selectedIndex];

  if (snapshot.arrangeMode && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    const isRight = key === 'ArrowRight' || key === 'l';
    const isLeft = key === 'ArrowLeft' || key === 'h';
    const isEnter = key === 'Enter';

    if ((isRight || isEnter) && snapshot.selectedTaskIds.length > 0) {
      ev.preventDefault();
      const groupKey = formatActionKeyLabel(host.keybindings, 'task.group', 1);
      if (selected?.kind !== 'task') {
        host.viewModel.setTransientStatus(
          `Move cursor to an unmarked task to group, or press ${groupKey}.`,
          'error',
        );
        return;
      }
      if (snapshot.selectedTaskIds.includes(selected.task.id)) {
        host.viewModel.setTransientStatus(
          `Cannot group into a marked task — move to another task or press ${groupKey}.`,
          'error',
        );
        return;
      }
      if (isExternalTask(selected.task)) {
        host.viewModel.setTransientStatus(
          `Read-only external note "${selected.task.title}" cannot be used as a Sub-Agenda group — move to an editable task or press ${groupKey}.`,
          'error',
        );
        return;
      }
      runArrangeGroupIntoTarget(host, snapshot.selectedTaskIds, selected.task.id);
      return;
    }

    if (isRight && snapshot.selectedTaskIds.length === 0 && selected?.kind === 'task') {
      ev.preventDefault();
      const groupKey = formatActionKeyLabel(host.keybindings, 'task.group', 1);
      let prevTask: ObsidianViewSnapshot['timeline'][number] | null = null;
      for (let i = host.selectedIndex - 1; i >= 0; i--) {
        const candidate = timeline[i];
        if (candidate?.kind === 'task') {
          prevTask = candidate;
          break;
        }
      }
      if (prevTask?.kind !== 'task') {
        host.viewModel.setTransientStatus(
          `No task above to nest into (press ${groupKey} to choose or create a group).`,
        );
        return;
      }
      if (isExternalTask(prevTask.task)) {
        host.viewModel.setTransientStatus(
          `Read-only external note "${prevTask.task.title}" cannot be used as a Sub-Agenda group (press ${groupKey} to choose or create a group).`,
          'error',
        );
        return;
      }
      runArrangeGroupIntoTarget(host, [selected.task.id], prevTask.task.id);
      return;
    }

    if (isLeft) {
      ev.preventDefault();
      if (!snapshot.activeSubAgendaParentId) {
        host.viewModel.setTransientStatus('Already at root Agenda.');
        return;
      }
      const batch =
        snapshot.selectedTaskIds.length > 0
          ? snapshot.selectedTaskIds
          : selected?.kind === 'task'
            ? [selected.task.id]
            : [];
      if (batch.length > 0) {
        host.pendingFocusTarget = 'root';
        host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(batch));
      }
      return;
    }
  }

  if (matchesDomAction(host, ev, 'agenda.toggleSelect')) {
    ev.preventDefault();
    if (selected?.kind === 'task') {
      const wasMarked = snapshot.selectedTaskIds.includes(selected.task.id);
      if (!wasMarked && host.selectedIndex < timeline.length - 1) {
        host.selectedIndex++;
        const nextSlot = timeline[host.selectedIndex];
        host.selectedSlotKey = nextSlot ? slotKey(nextSlot) : null;
      } else {
        host.selectedSlotKey = slotKey(selected);
      }
      host.pendingFocusTarget = 'root';
      host.viewModel.toggleTaskSelection(selected.task.id);
    }
    return;
  }

  if (matchesDomAction(host, ev, 'task.group')) {
    ev.preventDefault();
    const batch =
      snapshot.selectedTaskIds.length > 0
        ? snapshot.selectedTaskIds
        : selected?.kind === 'task'
          ? [selected.task.id]
          : [];
    if (batch.length === 0) {
      host.viewModel.setTransientStatus('Select or mark a task to group into a sub-agenda.');
      return;
    }
    host.openGroupEditor(batch, snapshot);
    return;
  }

  if (matchesDomAction(host, ev, 'task.elevate')) {
    ev.preventDefault();
    if (snapshot.activeSubAgendaParentId) {
      const batch =
        snapshot.selectedTaskIds.length > 0
          ? snapshot.selectedTaskIds
          : selected?.kind === 'task'
            ? [selected.task.id]
            : [];
      if (batch.length === 0) {
        host.viewModel.setTransientStatus('Select or mark a subtask to elevate.');
        return;
      }
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(batch));
      return;
    }
    if (snapshot.selectedTaskIds.length === 0 && selected?.kind === 'task') {
      host.selectedSlotKey = `task:${selected.task.id}`;
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.ungroupParentTask(selected.task.id));
      return;
    }
    host.viewModel.setTransientStatus(
      'Open a sub-agenda to elevate tasks, or highlight a parent task to ungroup.',
    );
    return;
  }

  if (matchesDomAction(host, ev, 'task.elevateToRoot')) {
    ev.preventDefault();
    if (!snapshot.activeSubAgendaParentId) {
      host.viewModel.setTransientStatus('Already at root Agenda.');
      return;
    }
    const batch =
      snapshot.selectedTaskIds.length > 0
        ? snapshot.selectedTaskIds
        : selected?.kind === 'task'
          ? [selected.task.id]
          : [];
    if (batch.length === 0) {
      host.viewModel.setTransientStatus('Select or mark a subtask to elevate to root Agenda.');
      return;
    }
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.elevateTasksToRootTop(batch));
    return;
  }

  if (!selected) {
    return;
  }

  if (selected.kind === 'ghost') {
    if (matchesDomAction(host, ev, 'ghost.materialize')) {
      ev.preventDefault();
      host.openGhostEditor(selected);
    } else if (
      matchesDomAction(host, ev, 'task.reorderDown') ||
      matchesDomAction(host, ev, 'task.reorderUp') ||
      matchesDomAction(host, ev, 'task.durationUp') ||
      matchesDomAction(host, ev, 'task.durationDown') ||
      matchesDomAction(host, ev, 'task.toggleStone') ||
      matchesDomAction(host, ev, 'task.setStoneTime') ||
      matchesDomAction(host, ev, 'task.done') ||
      matchesDomAction(host, ev, 'task.defer') ||
      matchesDomAction(host, ev, 'agenda.remove') ||
      matchesDomAction(host, ev, 'task.rename') ||
      matchesDomAction(host, ev, 'task.openEdit') ||
      matchesDomAction(host, ev, 'task.openSubAgenda')
    ) {
      ev.preventDefault();
      const fillKeys = formatActionKeyLabel(host.keybindings, 'ghost.materialize', 2, ' or ');
      host.viewModel.setTransientStatus(
        `Ghost slot is ephemeral — press ${fillKeys} to materialize it.`,
      );
    }
    return;
  }

  const task = selected.task;

  const canReorder = (delta: -1 | 1): boolean => {
    if (!snapshot.activeSubAgendaParentId) {
      return canReorderLiquidTask(host.viewModel.engine.state, task.id, delta);
    }
    const engineState = host.viewModel.engine.state;
    const parentId = snapshot.activeSubAgendaParentId;
    const parent = Object.prototype.hasOwnProperty.call(engineState.tasks, parentId)
      ? engineState.tasks[parentId]
      : undefined;
    if (!parent) {
      return false;
    }
    const { taskMap, linkIndex } = host.getStateLookup();
    const directIds = getDirectLinkedTaskIds(parent, taskMap, { includeDone: true, linkIndex });
    return canReorderSubAgendaLiquidTask(engineState, parentId, task.id, delta, directIds);
  };

  if (matchesDomAction(host, ev, 'task.reorderDown')) {
    ev.preventDefault();
    if (!selected.anchored && canReorder(1)) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    const stoneKeyLabels = {
      setStoneTimeKey: formatActionKeyLabel(host.keybindings, 'task.setStoneTime', 1),
      toggleStoneKey: formatActionKeyLabel(host.keybindings, 'task.toggleStone', 1),
    };
    host.runAsync(() => host.viewModel.reorderLiquid(task.id, 1, stoneKeyLabels));
    return;
  }

  if (matchesDomAction(host, ev, 'task.reorderUp')) {
    ev.preventDefault();
    if (!selected.anchored && canReorder(-1)) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    const stoneKeyLabels = {
      setStoneTimeKey: formatActionKeyLabel(host.keybindings, 'task.setStoneTime', 1),
      toggleStoneKey: formatActionKeyLabel(host.keybindings, 'task.toggleStone', 1),
    };
    host.runAsync(() => host.viewModel.reorderLiquid(task.id, -1, stoneKeyLabels));
    return;
  }

  if (matchesDomAction(host, ev, 'task.durationUp')) {
    ev.preventDefault();
    if (stepDurationUp(task.duration) !== task.duration) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(task.id, 'up'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.durationDown')) {
    ev.preventDefault();
    if (stepDurationDown(task.duration) !== task.duration) {
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = 'root';
    }
    host.runAsync(() => host.viewModel.stepDuration(task.id, 'down'));
    return;
  }

  if (matchesDomAction(host, ev, 'task.setStoneTime')) {
    ev.preventDefault();
    host.openAnchorEditor(selected);
    return;
  }

  if (matchesDomAction(host, ev, 'task.toggleStone')) {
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

  if (matchesDomAction(host, ev, 'task.rename')) {
    ev.preventDefault();
    host.openRenameEditor(selected);
    return;
  }

  if (matchesDomAction(host, ev, 'task.done')) {
    ev.preventDefault();
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    host.selectedSlotKey = `task:${task.id}`;
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.setTaskStatus(task.id, nextStatus));
    return;
  }

  if (matchesDomAction(host, ev, 'agenda.remove')) {
    ev.preventDefault();
    host.selectedSlotKey = null;
    host.pendingFocusTarget = 'root';
    host.runAsync(() => host.viewModel.removeFromAgenda(task.id));
    return;
  }

  if (matchesDomAction(host, ev, 'task.defer')) {
    ev.preventDefault();
    if (task.status !== 'done' && host.viewModel.engine.state.nowOrder.includes(task.id)) {
      host.selectedSlotKey = null;
      host.pendingFocusTarget = 'root';
    }
    const backKey = formatActionKeyLabel(host.keybindings, 'subAgenda.back', 1);
    host.runAsync(() => host.viewModel.deferToLater(task.id, backKey));
    return;
  }

  if (matchesDomAction(host, ev, 'task.openSubAgenda')) {
    ev.preventDefault();
    host.openSubAgenda(task.id);
    return;
  }

  if (matchesDomAction(host, ev, 'task.openEdit')) {
    if (host.onOpenTask) {
      ev.preventDefault();
      host.runAsync(async () => host.onOpenTask!(task.id));
    }
  }
}
