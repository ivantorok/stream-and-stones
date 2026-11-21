import {
  getReachableTodoDescendants,
  toTaskMap,
  type EngineState,
  type TimelineSlot,
} from '../core/index.js';
import { clampUiSelection, getActiveLaterTaskIds, type TuiUiState } from './model.js';
import { formatHHMM } from './time.js';

export interface Viewport {
  readonly cols: number;
  readonly rows: number;
}

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  inverse: '\x1b[7m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  gray: '\x1b[90m',
  bgBlue: '\x1b[44m',
  white: '\x1b[37m',
} as const;

const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

function truncate(text: string, maxLen: number): string {
  if (maxLen <= 0) {
    return '';
  }
  if (text.length <= maxLen) {
    return text;
  }
  if (maxLen === 1) {
    return '…';
  }
  return text.slice(0, maxLen - 1) + '…';
}

function horizontalRule(cols: number): string {
  return `${ANSI.gray}${'─'.repeat(Math.max(10, cols))}${ANSI.reset}`;
}

function renderHeader(
  state: EngineState,
  ui: TuiUiState,
  now: Date,
  canUndo: boolean,
  canRedo: boolean,
  cols: number,
): string[] {
  const activeNowCount = state.nowOrder.filter((id) => state.tasks[id]?.status === 'todo').length;
  const activeLaterCount = getActiveLaterTaskIds(state).length;
  const triageCount = state.triageQueue.length;

  const tab = (num: string, label: string, active: boolean): string =>
    active
      ? `${ANSI.bold}${ANSI.cyan}[${num}] ${label}${ANSI.reset}`
      : `${ANSI.gray}[${num}] ${label}${ANSI.reset}`;

  const tabs = [
    tab('1', 'Brain Dump', state.phase === 'dump'),
    tab('2', `Triage (${triageCount})`, state.phase === 'triage'),
    tab('3', `Agenda (${activeNowCount})`, state.phase === 'agenda' && !ui.showLater),
  ].join('  ');

  const laterBadge = ui.showLater
    ? `${ANSI.bold}${ANSI.magenta}[L] Later (${activeLaterCount})${ANSI.reset}`
    : `${ANSI.gray}Later: ${activeLaterCount}${ANSI.reset}`;

  const historyBadge = `${canUndo ? ANSI.white : ANSI.gray}u${ANSI.reset}/${
    canRedo ? ANSI.white : ANSI.gray
  }^r${ANSI.reset}`;

  const titleLine = `${ANSI.bold}Stream & Stones${ANSI.reset}  ${tabs}  ${laterBadge}  ${ANSI.yellow}⏱ ${formatHHMM(now)}${ANSI.reset}  ${historyBadge}`;
  const dirLine = `${ANSI.gray}Workspace: ${truncate(ui.workspaceDir, Math.max(10, cols - 12))}${ANSI.reset}`;

  return [titleLine, dirLine, horizontalRule(cols)];
}

function renderDumpPhase(state: EngineState, ui: TuiUiState, cols: number): string[] {
  const lines: string[] = [
    `${ANSI.bold}Phase 1: Brain Dump${ANSI.reset}  ${ANSI.gray}(1 line = 1 thought · immediate .md file · type "done" or Esc/Tab to Triage)${ANSI.reset}`,
    '',
    `${ANSI.cyan}❯${ANSI.reset} ${ui.dumpBuffer}${ANSI.inverse} ${ANSI.reset}`,
    '',
  ];

  if (ui.capturedThisSession.length > 0) {
    lines.push(`${ANSI.gray}Captured this session (${ui.capturedThisSession.length}):${ANSI.reset}`);
    const recent = ui.capturedThisSession.slice(-10);
    for (const id of recent) {
      const task = state.tasks[id];
      if (task) {
        lines.push(`  ${ANSI.green}•${ANSI.reset} ${truncate(task.title, cols - 6)}`);
      }
    }
  } else {
    lines.push(`${ANSI.gray}Type a thought and press Enter. Zero distractions.${ANSI.reset}`);
  }

  return lines;
}

function renderTriagePhase(state: EngineState, cols: number): string[] {
  const queue = state.triageQueue;
  const lines: string[] = [
    `${ANSI.bold}Phase 2: Triage${ANSI.reset}  ${ANSI.gray}(← h: Later · → l: Now · A: Accept All · a: Append)${ANSI.reset}`,
    '',
  ];

  if (queue.length === 0) {
    lines.push(`${ANSI.green}Triage queue is clear!${ANSI.reset}`);
    lines.push(`${ANSI.gray}Press [3] for Agenda, [1] for Brain Dump, or [a] to append a thought.${ANSI.reset}`);
    return lines;
  }

  const topId = queue[0]!;
  const task = state.tasks[topId];
  const cardWidth = Math.min(Math.max(36, cols - 8), 76);
  const border = '─'.repeat(cardWidth - 2);

  lines.push(`${ANSI.gray}Item 1 of ${queue.length}${ANSI.reset}`);
  lines.push(`┌${border}┐`);
  lines.push(`│ ${ANSI.bold}${truncate(task?.title ?? topId, cardWidth - 4).padEnd(cardWidth - 4)}${ANSI.reset} │`);
  lines.push(
    `│ ${ANSI.gray}${`Duration: ${task?.duration ?? 30}m   File: ${topId}.md`.slice(0, cardWidth - 4).padEnd(cardWidth - 4)}${ANSI.reset} │`,
  );
  lines.push(`└${border}┘`);
  lines.push('');
  lines.push(
    `  ${ANSI.magenta}[h / ←] Later${ANSI.reset}        ${ANSI.green}[l / →] Now${ANSI.reset}        ${ANSI.cyan}[A] Accept All (${queue.length})${ANSI.reset}`,
  );

  if (queue.length > 1) {
    lines.push('');
    lines.push(`${ANSI.gray}Up next:${ANSI.reset}`);
    for (const id of queue.slice(1, 6)) {
      const upcoming = state.tasks[id];
      lines.push(`  ${ANSI.gray}· ${truncate(upcoming?.title ?? id, cols - 6)}${ANSI.reset}`);
    }
  }

  return lines;
}

interface ScrollWindow {
  readonly start: number;
  readonly end: number;
  readonly hiddenAbove: number;
  readonly hiddenBelow: number;
}

function computeScrollWindow(total: number, selectedIndex: number, maxVisible: number): ScrollWindow {
  if (total <= maxVisible || maxVisible <= 0) {
    return { start: 0, end: total, hiddenAbove: 0, hiddenBelow: 0 };
  }

  // Reserve up to 2 lines for above/below indicators when scrolling
  let capacity = Math.max(1, maxVisible);
  let start = Math.max(0, selectedIndex - Math.floor(capacity / 2));
  let end = Math.min(total, start + capacity);
  if (end - start < capacity) {
    start = Math.max(0, end - capacity);
  }

  // Re-adjust capacity accounting for visible overflow indicator lines
  const indicators = (start > 0 ? 1 : 0) + (end < total ? 1 : 0);
  if (indicators > 0 && maxVisible > indicators) {
    capacity = maxVisible - indicators;
    start = Math.max(0, selectedIndex - Math.floor(capacity / 2));
    end = Math.min(total, start + capacity);
    if (end - start < capacity) {
      start = Math.max(0, end - capacity);
    }
  }

  return {
    start,
    end,
    hiddenAbove: start,
    hiddenBelow: total - end,
  };
}

function renderInspector(
  state: EngineState,
  slot: TimelineSlot | undefined,
  cols: number,
): string[] {
  const lines: string[] = [horizontalRule(cols)];
  if (!slot) {
    lines.push(`${ANSI.gray}Inspector: no slot selected.${ANSI.reset}`);
    return lines;
  }

  if (slot.kind === 'ghost') {
    lines.push(
      `${ANSI.yellow}${ANSI.bold}Inspector — Ephemeral Ghost Slot (${slot.durationMinutes}m)${ANSI.reset}`,
    );
    lines.push(
      `${ANSI.gray}Window: ${formatHHMM(slot.start)} - ${formatHHMM(slot.end)} · Precedes stone: ${slot.beforeStoneTaskId}${ANSI.reset}`,
    );
    lines.push(`${ANSI.gray}Press m or Enter to materialize into a flat .md task file.${ANSI.reset}`);
    return lines;
  }

  const task = slot.task;
  const taskMap = toTaskMap(Object.values(state.tasks));
  const descendants = getReachableTodoDescendants(task.id, taskMap);
  const childSum = slot.durationMinutes - task.duration;
  const stoneInfo = task.anchored && task.due ? ` · Stone due: ${task.due}` : ' · Liquid';

  lines.push(`${ANSI.cyan}${ANSI.bold}Inspector — ${truncate(task.title, cols - 15)}${ANSI.reset}`);
  lines.push(
    `${ANSI.gray}File: ${truncate(`${task.id}.md`, cols - 6)}${ANSI.reset}`,
  );
  lines.push(
    `${ANSI.gray}Duration: own ${task.duration}m + ${childSum}m children = ${slot.durationMinutes}m rollup${stoneInfo}${ANSI.reset}`,
  );
  if (descendants.length > 0) {
    const childTitles = descendants
      .slice(0, 4)
      .map((id) => {
        const child = taskMap.get(id);
        return child ? `${child.title} (${child.duration}m)` : id;
      })
      .join(', ');
    const more = descendants.length > 4 ? ` +${descendants.length - 4} more` : '';
    lines.push(
      `${ANSI.gray}Linked todo subtasks (${descendants.length}): ${truncate(childTitles + more, cols - 28)}${ANSI.reset}`,
    );
  } else {
    lines.push(`${ANSI.gray}Linked todo subtasks: none${ANSI.reset}`);
  }
  return lines;
}

function renderAgendaPhase(
  state: EngineState,
  ui: TuiUiState,
  slots: readonly TimelineSlot[],
  cols: number,
  bodyBudget: number,
): string[] {
  if (ui.showLater) {
    return renderLaterDrawer(state, ui, cols, bodyBudget);
  }

  const lines: string[] = [
    `${ANSI.bold}Phase 3: Agenda ("Patak és Kövek")${ANSI.reset}  ${ANSI.gray}(Uniform cards · Strict liquid order · Present-time primacy)${ANSI.reset}`,
    '',
  ];

  if (slots.length === 0) {
    lines.push(`${ANSI.gray}Your stream is empty.${ANSI.reset}`);
    lines.push(
      `${ANSI.gray}Press [1] for Brain Dump, [a] to append a thought, or [L] to pull from Later.${ANSI.reset}`,
    );
    return lines;
  }

  const inspectorLines = ui.showInspector
    ? renderInspector(state, slots[ui.selectedIndex], cols)
    : [];
  const listBudget = Math.max(1, bodyBudget - lines.length - inspectorLines.length);
  const window = computeScrollWindow(slots.length, ui.selectedIndex, listBudget);
  const taskMap = toTaskMap(Object.values(state.tasks));

  if (window.hiddenAbove > 0) {
    lines.push(`${ANSI.gray}  ▲ ${window.hiddenAbove} more above${ANSI.reset}`);
  }

  for (let i = window.start; i < window.end; i++) {
    const slot = slots[i]!;
    const isSelected = i === ui.selectedIndex;
    const pointer = isSelected ? `${ANSI.cyan}▸${ANSI.reset}` : ' ';
    const range = `${formatHHMM(slot.start)} - ${formatHHMM(slot.end)}`;

    if (slot.kind === 'ghost') {
      const label = `${range} [GHOST] Ghost gap (${slot.durationMinutes}m) — press m/Enter to materialize`;
      const formatted = isSelected
        ? `${pointer} ${ANSI.inverse}${ANSI.yellow}${truncate(label, cols - 4)}${ANSI.reset}`
        : `${pointer} ${ANSI.dim}${ANSI.yellow}${truncate(label, cols - 4)}${ANSI.reset}`;
      lines.push(formatted);
      continue;
    }

    const extraRollup =
      slot.durationMinutes > slot.task.duration
        ? ` · +${slot.durationMinutes - slot.task.duration}m (${getReachableTodoDescendants(slot.task.id, taskMap).length} links)`
        : '';
    const tag = slot.anchored ? '[KŐ]  ' : '[TASK]';
    const rawLine = `${range} ${tag} ${slot.task.title} (${slot.durationMinutes}m${extraRollup})`;
    const clipped = truncate(rawLine, cols - 4);

    if (isSelected) {
      const color = slot.anchored ? ANSI.magenta : ANSI.cyan;
      lines.push(`${pointer} ${ANSI.inverse}${color}${clipped}${ANSI.reset}`);
    } else if (slot.anchored) {
      lines.push(`${pointer} ${ANSI.magenta}${ANSI.bold}${clipped}${ANSI.reset}`);
    } else {
      lines.push(`${pointer} ${clipped}`);
    }
  }

  if (window.hiddenBelow > 0) {
    lines.push(`${ANSI.gray}  ▼ ${window.hiddenBelow} more below${ANSI.reset}`);
  }

  if (inspectorLines.length > 0) {
    const listTarget = Math.max(lines.length, bodyBudget - inspectorLines.length);
    while (lines.length < listTarget) {
      lines.push('');
    }
    lines.push(...inspectorLines);
  }

  return lines;
}

function renderLaterDrawer(
  state: EngineState,
  ui: TuiUiState,
  cols: number,
  bodyBudget: number,
): string[] {
  const laterIds = getActiveLaterTaskIds(state);
  const lines: string[] = [
    `${ANSI.bold}${ANSI.magenta}Later List${ANSI.reset}  ${ANSI.gray}(j/k: move · l/Enter: promote to Now · x: done · L/Esc: back)${ANSI.reset}`,
    '',
  ];

  if (laterIds.length === 0) {
    lines.push(`${ANSI.gray}No tasks in Later.${ANSI.reset}`);
    return lines;
  }

  const listBudget = Math.max(1, bodyBudget - lines.length);
  const window = computeScrollWindow(laterIds.length, ui.laterSelectedIndex, listBudget);

  if (window.hiddenAbove > 0) {
    lines.push(`${ANSI.gray}  ▲ ${window.hiddenAbove} more above${ANSI.reset}`);
  }

  for (let i = window.start; i < window.end; i++) {
    const id = laterIds[i]!;
    const task = state.tasks[id]!;
    const isSelected = i === ui.laterSelectedIndex;
    const pointer = isSelected ? `${ANSI.magenta}▸${ANSI.reset}` : ' ';
    const stoneTag = task.anchored ? '[KŐ] ' : '';
    const text = truncate(`${stoneTag}${task.title} (${task.duration}m)`, cols - 4);
    lines.push(
      isSelected ? `${pointer} ${ANSI.inverse}${ANSI.magenta}${text}${ANSI.reset}` : `${pointer} ${text}`,
    );
  }

  if (window.hiddenBelow > 0) {
    lines.push(`${ANSI.gray}  ▼ ${window.hiddenBelow} more below${ANSI.reset}`);
  }

  return lines;
}

function renderHelpOverlay(): string[] {
  return [
    `${ANSI.bold}${ANSI.cyan}Stream & Stones — Vim Keybindings${ANSI.reset}`,
    '',
    `${ANSI.bold}Global:${ANSI.reset}`,
    '  1 / 2 / 3      Switch phase (Brain Dump / Triage / Agenda)',
    '  u / Ctrl+r     Undo / Redo (synced to Markdown files)',
    '  R              Reload Markdown tasks from disk',
    '  ?              Toggle this help screen',
    '  q / Ctrl+c     Quit',
    '',
    `${ANSI.bold}Phase 1 — Brain Dump:${ANSI.reset}`,
    '  Enter          Capture thought immediately to a flat .md file',
    '  Ctrl+u         Clear current input line',
    '  "done" + Enter Finish Brain Dump and enter Triage / Agenda',
    '  Esc / Tab      Finish Brain Dump',
    '',
    `${ANSI.bold}Phase 2 — Triage:${ANSI.reset}`,
    '  l / →          Swipe Right → Now (Agenda)',
    '  h / ←          Swipe Left  → Later',
    '  A              Accept All remaining items into Now',
    '  a              Append a new thought',
    '',
    `${ANSI.bold}Phase 3 — Agenda ("Patak és Kövek"):${ANSI.reset}`,
    '  j / k          Move selection down / up (g / G: top / bottom)',
    '  J / K          Reorder selected liquid task down / up',
    '  + / - (] / [)  Step duration up / down (Checkpoint v1 UX scale)',
    '  s              Anchor as Stone (HH:MM) or unanchor back to Liquid',
    '  r              Rename selected task',
    '  i              Toggle task inspector (file, rollup & linked subtasks)',
    '  m / Enter      Materialize selected Ghost gap into a concrete task',
    '  x / Space      Mark task done',
    '  d              Defer task to Later',
    '  L              Toggle Later drawer (promote with l / Enter)',
    '  a              Append new thought to Triage',
    '',
    `${ANSI.gray}Press Esc, ?, or q to close help.${ANSI.reset}`,
  ];
}

function renderPrompt(ui: TuiUiState): string | null {
  const mode = ui.inputMode;
  if (mode.kind === 'none') {
    return null;
  }
  if (mode.kind === 'append') {
    return `${ANSI.cyan}Append thought:${ANSI.reset} ${mode.buffer}${ANSI.inverse} ${ANSI.reset}  ${ANSI.gray}(Enter: save · Ctrl+u: clear · Esc: cancel)${ANSI.reset}`;
  }
  if (mode.kind === 'materialize') {
    return `${ANSI.yellow}Materialize Ghost (${mode.ghost.durationMinutes}m):${ANSI.reset} ${mode.buffer}${ANSI.inverse} ${ANSI.reset}  ${ANSI.gray}(Enter: create · Esc: cancel)${ANSI.reset}`;
  }
  if (mode.kind === 'rename') {
    return `${ANSI.cyan}Rename task:${ANSI.reset} ${mode.buffer}${ANSI.inverse} ${ANSI.reset}  ${ANSI.gray}(Enter: save · Ctrl+u: clear · Esc: cancel)${ANSI.reset}`;
  }
  return `${ANSI.magenta}Stone due time (HH:MM or ISO) for "${mode.taskTitle}":${ANSI.reset} ${mode.buffer}${ANSI.inverse} ${ANSI.reset}  ${ANSI.gray}(Enter: anchor · Esc: cancel)${ANSI.reset}`;
}

function renderFooter(state: EngineState, ui: TuiUiState, cols: number): string[] {
  const lines: string[] = [horizontalRule(cols)];

  const prompt = renderPrompt(ui);
  if (prompt) {
    lines.push(prompt);
  } else if (ui.statusMessage) {
    const color = ui.statusTone === 'error' ? ANSI.red : ANSI.green;
    lines.push(`${color}${truncate(ui.statusMessage, cols)}${ANSI.reset}`);
  } else {
    lines.push('');
  }

  let hints: string;
  if (state.phase === 'dump') {
    hints = 'Enter: capture thought · Ctrl+u: clear · "done"/Esc/Tab: Triage · Ctrl+c: quit';
  } else if (state.phase === 'triage') {
    hints = 'h/←: Later · l/→: Now · A: Accept All · a: Append · R: Reload · u/^r: Undo/Redo · ?: Help · q: Quit';
  } else if (ui.showLater) {
    hints = 'j/k: nav · l/Enter: promote to Now · x: done · L/Esc: Agenda · R: Reload · u/^r: Undo/Redo · q: Quit';
  } else {
    hints =
      'j/k: nav · J/K: move · +/-: dur · s: stone · r: rename · i: info · m: ghost · x: done · d: later · L: Later · R: reload · ?: help · q: quit';
  }

  lines.push(`${ANSI.gray}${truncate(hints, cols)}${ANSI.reset}`);
  return lines;
}

/**
 * Pure deterministic TUI screen renderer.
 */
export function renderTui(
  state: EngineState,
  ui: TuiUiState,
  slots: readonly TimelineSlot[],
  now: Date,
  canUndo: boolean,
  canRedo: boolean,
  viewport: Viewport = { cols: 100, rows: 30 },
): string {
  clampUiSelection(ui, state, slots);
  const cols = Math.max(40, viewport.cols);

  const header = renderHeader(state, ui, now, canUndo, canRedo, cols);
  const footer = renderFooter(state, ui, cols);
  const bodyBudget = Math.max(4, viewport.rows - header.length - footer.length);

  let body: string[];
  if (ui.showHelp) {
    body = renderHelpOverlay();
  } else if (state.phase === 'dump') {
    body = renderDumpPhase(state, ui, cols);
  } else if (state.phase === 'triage') {
    body = renderTriagePhase(state, cols);
  } else {
    body = renderAgendaPhase(state, ui, slots, cols, bodyBudget);
  }

  const clippedBody = body.slice(0, bodyBudget);
  while (clippedBody.length < bodyBudget) {
    clippedBody.push('');
  }

  return [...header, ...clippedBody, ...footer].join('\n');
}
