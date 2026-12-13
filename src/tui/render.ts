import {
  buildSubAgendaPreview,
  buildTaskLinkIndex,
  calculateRollupSummary,
  codePointDisplayWidth,
  createTranslator,
  DEFAULT_KEYBINDINGS,
  formatActionKeyLabel,
  formatDuration,
  formatDurationBadge,
  formatKeySpecCompact,
  getDirectLinkedTaskIds,
  isPinnedDoneTask,
  normalizeDuration,
  sliceVisibleInputWindow,
  stringDisplayWidth,
  toTaskMap,
  type ControlActionId,
  type EngineState,
  type KeybindingMap,
  type RollupSummary,
  type TaskLinkIndex,
  type TaskNode,
  type TimeFormatOptions,
  type TimelineSlot,
} from '../core/index.js';
import {
  clampUiSelection,
  getActiveLaterTaskIds,
  resolveAppendPickerView,
  resolveGroupTasksPickerView,
  resolveLoadFilePickerView,
  type AppendPickerView,
  type GroupTasksInputMode,
  type GroupTasksPickerView,
  type LoadFileInputMode,
  type LoadFilePickerView,
  type TuiUiState,
} from './model.js';
import { formatHHMM } from './time.js';

export interface Viewport {
  readonly cols: number;
  readonly rows: number;
}

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  strikethrough: '\x1b[9m',
  inverse: '\x1b[7m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  gray: '\x1b[90m',
  white: '\x1b[37m',
} as const;

const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function getOwnTask(state: EngineState, taskId: string): TaskNode | undefined {
  return hasOwn(state.tasks, taskId) ? state.tasks[taskId] : undefined;
}

function clampNonNegInt(value: number | undefined, maxInclusive: number): number {
  if (maxInclusive <= 0 || value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(Math.floor(value), maxInclusive));
}

function sanitizeTerminalText(text: string): string {
  return text
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '');
}

export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, '');
}

function visibleLength(text: string): number {
  return stringDisplayWidth(stripAnsi(text));
}

function truncate(text: string, maxLen: number): string {
  if (maxLen <= 0) {
    return '';
  }
  if (stringDisplayWidth(text) <= maxLen) {
    return text;
  }
  if (maxLen === 1) {
    return '…';
  }
  const budget = maxLen - 1;
  let width = 0;
  let out = '';
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    const w = codePointDisplayWidth(cp);
    if (width + w > budget) {
      break;
    }
    out += text.slice(i, i + len);
    width += w;
    i += len;
  }
  return out + '…';
}

function horizontalRule(cols: number): string {
  return `${ANSI.gray}${'─'.repeat(Math.max(1, cols))}${ANSI.reset}`;
}

function renderHeader(
  state: EngineState,
  ui: TuiUiState,
  now: Date,
  canUndo: boolean,
  canRedo: boolean,
  cols: number,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
  timeOptions?: TimeFormatOptions,
): string[] {
  const activeNowCount = state.nowOrder.filter((id) => getOwnTask(state, id)?.status === 'todo').length;
  const activeLaterCount = getActiveLaterTaskIds(state).length;
  const triageCount = state.triageQueue.length;

  const k = (action: ControlActionId): string => formatActionKeyLabel(keybindings, action, 1);

  const tab = (num: string, label: string, active: boolean): string =>
    active
      ? `${ANSI.bold}${ANSI.cyan}[${num}] ${label}${ANSI.reset}`
      : `${ANSI.gray}[${num}] ${label}${ANSI.reset}`;

  const dumpKey = k('phase.dump');
  const triageKey = k('phase.triage');
  const agendaKey = k('phase.agenda');
  const laterKey = k('drawer.later');
  const undoKey = k('history.undo');
  const redoKey = k('history.redo');

  const tr = createTranslator(undefined, timeOptions?.locale);
  const dumpFull = tr('phase.dump');
  const dumpShort = tr('phase.dumpShort');
  const triageLabel = tr('phase.triage');
  const agendaLabel = tr('phase.agenda');
  const laterLabel = tr('phase.later');

  const dumpLabel = cols >= 92 ? dumpFull : dumpShort;
  const brand = cols >= 84 ? `${ANSI.bold}Stream & Stones${ANSI.reset}` : `${ANSI.bold}S&S${ANSI.reset}`;

  const tabs = [
    tab(dumpKey, dumpLabel, state.phase === 'dump' && !ui.showLater),
    tab(triageKey, triageCount > 0 ? `${triageLabel} (${triageCount})` : triageLabel, state.phase === 'triage' && !ui.showLater),
    tab(agendaKey, activeNowCount > 0 ? `${agendaLabel} (${activeNowCount})` : agendaLabel, state.phase === 'agenda' && !ui.showLater),
  ].join('  ');

  const left = `${brand}  ${tabs}`;

  const laterBadge = ui.showLater
    ? `${ANSI.bold}${ANSI.magenta}[${laterKey}] ${laterLabel} (${activeLaterCount})${ANSI.reset}`
    : activeLaterCount > 0
      ? `${ANSI.gray}${laterLabel} ${activeLaterCount}${ANSI.reset}`
      : '';

  const historyBadge =
    canUndo || canRedo
      ? `${canUndo ? ANSI.white : ANSI.gray}${undoKey}${ANSI.reset}/${canRedo ? ANSI.white : ANSI.gray}${redoKey}${ANSI.reset}`
      : '';

  const clock = `${ANSI.yellow}${formatHHMM(now, timeOptions)}${ANSI.reset}`;
  const rightParts = [laterBadge, historyBadge, clock].filter(Boolean);
  const right = rightParts.join('  ');

  const gap = cols - visibleLength(left) - visibleLength(right);
  let titleLine: string;
  if (gap >= 2) {
    titleLine = `${left}${' '.repeat(gap)}${right}`;
  } else {
    // Tight terminal fallback: drop optional history/brand/later padding so header never wraps
    const compactTriage = triageLabel.slice(0, 3);
    const compactAgenda = agendaLabel.slice(0, 2);
    const compactTabs = [
      tab(dumpKey, dumpShort, state.phase === 'dump' && !ui.showLater),
      tab(triageKey, triageCount > 0 ? `${compactTriage}(${triageCount})` : compactTriage, state.phase === 'triage' && !ui.showLater),
      tab(agendaKey, activeNowCount > 0 ? `${compactAgenda}(${activeNowCount})` : compactAgenda, state.phase === 'agenda' && !ui.showLater),
    ].join(' ');
    const compactRightWithLater = laterBadge ? `${laterBadge}  ${clock}` : clock;
    const fullTabsFitWithLater = visibleLength(tabs) + 1 + visibleLength(compactRightWithLater) <= cols;
    const fullTabsFit = visibleLength(tabs) + 1 + visibleLength(clock) <= cols;
    const chosenLeft = fullTabsFit ? tabs : compactTabs;
    const compactRight = fullTabsFitWithLater ? compactRightWithLater : clock;
    const remaining = cols - visibleLength(compactRight) - 1;
    if (remaining >= 1 && visibleLength(chosenLeft) <= remaining) {
      const compactGap = Math.max(1, cols - visibleLength(chosenLeft) - visibleLength(compactRight));
      titleLine = `${chosenLeft}${' '.repeat(compactGap)}${compactRight}`;
    } else if (remaining >= 1) {
      const clippedLeft = truncate(stripAnsi(chosenLeft), remaining);
      const compactGap = Math.max(1, cols - visibleLength(clippedLeft) - visibleLength(compactRight));
      titleLine = `${clippedLeft}${' '.repeat(compactGap)}${compactRight}`;
    } else {
      titleLine = truncate(stripAnsi(`${chosenLeft} ${compactRight}`), cols);
    }
  }

  return [titleLine, horizontalRule(cols)];
}

function centerLine(text: string, cols: number): string {
  const len = visibleLength(text);
  const padLeft = Math.max(0, Math.floor((cols - len) / 2));
  return `${' '.repeat(padLeft)}${text}`;
}

function renderTextWithCursor(text: string, cursor: number, maxWidth: number): string {
  const safeText = sanitizeTerminalText(text);
  const safeCursor = Math.max(
    0,
    Math.min(Number.isFinite(cursor) ? Math.floor(cursor) : 0, safeText.length),
  );
  const { visible, cursorOffset } = sliceVisibleInputWindow(safeText, safeCursor, maxWidth);
  const before = visible.slice(0, cursorOffset);
  let atCursor = ' ';
  let after = '';
  if (cursorOffset < visible.length) {
    const cp = visible.codePointAt(cursorOffset)!;
    const cpLen = cp > 0xffff ? 2 : 1;
    atCursor = visible.slice(cursorOffset, cursorOffset + cpLen);
    after = visible.slice(cursorOffset + cpLen);
  }
  return `${before}${ANSI.inverse}${atCursor}${ANSI.reset}${after}`;
}

function renderTextWithCursorAtOffset(text: string, offset: number): string {
  const before = text.slice(0, offset);
  let atCursor = ' ';
  let after = '';
  if (offset < text.length) {
    const cp = text.codePointAt(offset)!;
    const cpLen = cp > 0xffff ? 2 : 1;
    atCursor = text.slice(offset, offset + cpLen);
    after = text.slice(offset + cpLen);
  }
  return `${before}${ANSI.inverse}${atCursor}${ANSI.reset}${after}`;
}

function wrapDumpBuffer(
  rawText: string,
  rawCursor: number,
  maxWidth: number,
  isEditing: boolean,
): string[] {
  const text = sanitizeTerminalText(rawText);
  const cursor = Math.max(
    0,
    Math.min(Number.isFinite(rawCursor) ? Math.floor(rawCursor) : 0, text.length),
  );
  const safeWidth = Math.max(2, maxWidth);

  if (text.length === 0) {
    if (isEditing) {
      const placeholder = truncate('Write a thought…', Math.max(1, safeWidth - 1));
      return [`${ANSI.gray}${placeholder}${ANSI.reset}${ANSI.inverse} ${ANSI.reset}`];
    }
    const normalPrompt = '(press i to write)';
    if (stringDisplayWidth(normalPrompt) + 10 <= safeWidth) {
      return [`${ANSI.gray}${normalPrompt}${ANSI.reset}  ${ANSI.yellow}[NORMAL]${ANSI.reset}`];
    }
    return [
      `${ANSI.gray}${truncate(normalPrompt, safeWidth)}${ANSI.reset}`,
      `${ANSI.yellow}${truncate('[NORMAL]', safeWidth)}${ANSI.reset}`,
    ];
  }

  // Reserve 1 column in insert mode so a trailing inverse-space cursor never overflows maxWidth
  const lineLimit = isEditing ? Math.max(2, safeWidth - 1) : safeWidth;

  if (!isEditing && stringDisplayWidth(text) <= safeWidth - 10) {
    return [`${text}  ${ANSI.yellow}[NORMAL]${ANSI.reset}`];
  }

  const words = text.split(/(\s+)/);
  interface DumpLineSpan {
    text: string;
    start: number;
    end: number;
  }
  const lines: DumpLineSpan[] = [];
  let cur = '';
  let curStart = 0;
  let charPos = 0;

  for (const token of words) {
    if (token.length === 0) continue;
    const tokenStart = charPos;
    charPos += token.length;

    const test = cur + token;
    if (stringDisplayWidth(test) <= lineLimit) {
      if (cur.length === 0) {
        curStart = tokenStart;
      }
      cur = test;
    } else {
      if (cur.length > 0) {
        lines.push({ text: cur, start: curStart, end: tokenStart });
      }
      let rem = token;
      let remStart = tokenStart;
      while (stringDisplayWidth(rem) > lineLimit) {
        const { head, tail } = takeByDisplayWidth(rem, lineLimit);
        lines.push({ text: head, start: remStart, end: remStart + head.length });
        remStart += head.length;
        rem = tail;
      }
      cur = rem;
      curStart = remStart;
    }
  }
  if (cur.length > 0 || lines.length === 0) {
    lines.push({ text: cur, start: curStart, end: text.length });
  }

  if (isEditing) {
    let cursorPlaced = false;
    const rendered: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const isLast = i === lines.length - 1;
      if (!cursorPlaced && (cursor < line.end || (isLast && cursor >= line.start))) {
        cursorPlaced = true;
        const offset = Math.max(0, Math.min(cursor - line.start, line.text.length));
        rendered.push(renderTextWithCursorAtOffset(line.text, offset));
      } else {
        rendered.push(line.text);
      }
    }
    return rendered;
  } else {
    const rendered = lines.map((l) => l.text);
    const lastIdx = rendered.length - 1;
    const badge = `  ${ANSI.yellow}[NORMAL]${ANSI.reset}`;
    if (stringDisplayWidth(rendered[lastIdx]!) + 10 <= safeWidth) {
      rendered[lastIdx] += badge;
    } else {
      rendered.push(`${ANSI.yellow}${truncate('[NORMAL]', safeWidth)}${ANSI.reset}`);
    }
    return rendered;
  }
}

function renderDumpPhase(
  state: EngineState,
  ui: TuiUiState,
  cols: number,
  bodyBudget: number,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
): string[] {
  // Generous margins on all four sides — input stays continuously centered, zero accumulating list below
  const sideMargin = Math.max(4, Math.min(Math.floor(cols * 0.16), Math.floor((cols - 20) / 2)));
  const maxContentWidth = Math.max(16, cols - sideMargin * 2);
  const maxDraftWidth = Math.max(10, maxContentWidth - 4);

  const ruleWidth = Math.min(44, maxContentWidth);
  const underline = `${ANSI.gray}${'─'.repeat(ruleWidth)}${ANSI.reset}`;

  let quietLine: string;
  if (!ui.dumpEditing) {
    const triageKey = formatActionKeyLabel(keybindings, 'phase.triage', 1);
    const agendaKey = formatActionKeyLabel(keybindings, 'phase.agenda', 1);
    quietLine = `${ANSI.gray}${truncate(`i: write · ${triageKey}: triage · ${agendaKey}: agenda`, maxContentWidth)}${ANSI.reset}`;
  } else if (state.triageQueue.length > 0) {
    quietLine = `${ANSI.gray}${state.triageQueue.length} queued${ANSI.reset}`;
  } else {
    quietLine = '';
  }

  const allPromptLines = wrapDumpBuffer(ui.dumpBuffer, ui.dumpCursor, maxDraftWidth, ui.dumpEditing);
  const chromeRows = quietLine.length > 0 ? 2 : 1;
  const maxPromptLines = Math.max(1, bodyBudget - chromeRows);
  let promptLines = allPromptLines;
  if (allPromptLines.length > maxPromptLines) {
    const cursorLineIdx = ui.dumpEditing
      ? Math.max(
          0,
          allPromptLines.findIndex((line) => line.includes(ANSI.inverse)),
        )
      : allPromptLines.length - 1;
    const start = Math.max(
      0,
      Math.min(cursorLineIdx - maxPromptLines + 1, allPromptLines.length - maxPromptLines),
    );
    promptLines = allPromptLines.slice(start, start + maxPromptLines);
  }

  const block = [
    ...promptLines.map((l) => centerLine(l, cols)),
    centerLine(underline, cols),
    quietLine.length > 0 ? centerLine(quietLine, cols) : '',
  ];

  const topPad = Math.max(0, Math.floor((bodyBudget - block.length) / 2));
  const lines: string[] = [];
  for (let i = 0; i < topPad; i++) {
    lines.push('');
  }
  lines.push(...block);
  return lines;
}

function renderTriagePhase(
  state: EngineState,
  ui: TuiUiState,
  cols: number,
  bodyBudget: number,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
  timeOptions?: TimeFormatOptions,
): string[] {
  const queue = state.triageQueue;
  const lines: string[] = ui.showInspector && bodyBudget < 13 ? [] : [''];
  const k = (action: ControlActionId): string => formatActionKeyLabel(keybindings, action, 1);

  if (queue.length === 0) {
    lines.push(`${ANSI.green}${truncate('Queue clear.', cols)}${ANSI.reset}`);
    lines.push(
      `${ANSI.gray}${truncate(`[${k('phase.agenda')}] Agenda · [${k('phase.dump')}] Dump · [${k('task.quickAdd')}] Append · [${k('triage.loadFile')}] Load .md`, cols)}${ANSI.reset}`,
    );
    return lines;
  }

  const topId = queue[0]!;
  const task = getOwnTask(state, topId);
  const cardWidth = Math.min(cols, Math.max(Math.min(36, cols), cols - 8), 72);
  const border = '─'.repeat(Math.max(2, cardWidth - 2));

  const hasLinks = Boolean(task && task.links.length > 0);
  const needsTaskMap = Boolean(task && (ui.showInspector || hasLinks));
  const taskMap = needsTaskMap ? toTaskMap(Object.values(state.tasks)) : null;
  const linkIndex = taskMap && hasLinks ? buildTaskLinkIndex(taskMap) : undefined;
  const summary =
    task && taskMap && hasLinks
      ? calculateRollupSummary(task.id, taskMap, linkIndex)
      : null;
  const durLabel =
    task && summary
      ? formatDurationBadge(task.duration, summary.rollupMinutes, summary.linkedTodoCount) ||
        formatDuration(task.duration)
      : formatDuration(task?.duration ?? 30);
  const stoneTag = createTranslator(undefined, timeOptions?.locale)('timeline.stoneTag');
  const stoneLabel = task?.anchored ? `  ·  ${stoneTag}` : '';
  lines.push(`${ANSI.gray}${truncate(`1 / ${queue.length}  ·  ${durLabel}${stoneLabel}`, cols)}${ANSI.reset}`);
  const inspectorLines =
    ui.showInspector && task && taskMap
      ? renderTaskInspector(taskMap, task, cols, summary, linkIndex)
      : [];
  const innerWidth = Math.max(10, cardWidth - 4);
  const maxTitleLines = Math.max(
    1,
    Math.min(4, bodyBudget - lines.length - inspectorLines.length - 4),
  );
  const wrappedTitleLines = wrapSelectedAgendaLine(
    '',
    task?.title ?? topId,
    innerWidth,
    maxTitleLines,
  );
  lines.push(`┌${border}┐`);
  for (const titleLine of wrappedTitleLines) {
    lines.push(`│ ${ANSI.bold}${padVisibleRight(titleLine, innerWidth)}${ANSI.reset} │`);
  }
  lines.push(`└${border}┘`);
  lines.push('');
  const laterKey = k('triage.later');
  const allKey = k('triage.acceptAll');
  const nowKey = k('triage.now');
  const actionRow =
    cols >= 56
      ? `  ${ANSI.magenta}[${laterKey}] ← Later${ANSI.reset}      ${ANSI.cyan}[${allKey}] All (${queue.length})${ANSI.reset}      ${ANSI.green}Now → [${nowKey}]${ANSI.reset}`
      : `${ANSI.magenta}[${laterKey}] Later${ANSI.reset}  ${ANSI.cyan}[${allKey}] All(${queue.length})${ANSI.reset}  ${ANSI.green}Now [${nowKey}]${ANSI.reset}`;
  lines.push(visibleLength(actionRow) <= cols ? actionRow : truncate(stripAnsi(actionRow), cols));

  if (queue.length > 1) {
    const remainingForUpcoming =
      inspectorLines.length > 0
        ? Math.max(0, bodyBudget - lines.length - inspectorLines.length - 1)
        : 4;
    if (remainingForUpcoming > 0) {
      lines.push('');
      for (const id of queue.slice(1, 1 + Math.min(4, remainingForUpcoming))) {
        const upcoming = getOwnTask(state, id);
        lines.push(
          `  ${ANSI.gray}· ${truncate(sanitizeTerminalText(upcoming?.title ?? id), Math.max(1, cols - 6))}${ANSI.reset}`,
        );
      }
    }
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

interface ScrollWindow {
  readonly start: number;
  readonly end: number;
  readonly hiddenAbove: number;
  readonly hiddenBelow: number;
}

function computeScrollWindow(total: number, selectedIndex: number, maxVisible: number): ScrollWindow {
  if (maxVisible <= 0) {
    return { start: 0, end: 0, hiddenAbove: 0, hiddenBelow: 0 };
  }
  if (total <= maxVisible) {
    return { start: 0, end: total, hiddenAbove: 0, hiddenBelow: 0 };
  }
  if (maxVisible <= 2) {
    const start = Math.max(0, Math.min(total - 1, selectedIndex));
    const end = start + 1;
    if (maxVisible === 1) {
      return { start, end, hiddenAbove: 0, hiddenBelow: 0 };
    }
    const hiddenAbove = start;
    const hiddenBelow = total - end;
    if (hiddenBelow > 0) {
      return { start, end, hiddenAbove: 0, hiddenBelow };
    }
    return { start, end, hiddenAbove, hiddenBelow: 0 };
  }

  let capacity = maxVisible;
  let start = 0;
  let end = total;
  for (let pass = 0; pass < 3; pass++) {
    start = Math.max(0, selectedIndex - Math.floor(capacity / 2));
    end = Math.min(total, start + capacity);
    if (end - start < capacity) {
      start = Math.max(0, end - capacity);
    }
    const indicators = (start > 0 ? 1 : 0) + (end < total ? 1 : 0);
    const nextCapacity = Math.max(1, maxVisible - indicators);
    if (nextCapacity === capacity) {
      break;
    }
    capacity = nextCapacity;
  }

  return {
    start,
    end,
    hiddenAbove: start,
    hiddenBelow: total - end,
  };
}

function renderTaskInspector(
  taskMap: ReadonlyMap<string, TaskNode>,
  task: TaskNode,
  cols: number,
  precomputedSummary?: RollupSummary | null,
  linkIndex?: TaskLinkIndex,
  excludeIds?: Iterable<string>,
): string[] {
  const lines: string[] = [horizontalRule(cols)];
  const summary =
    precomputedSummary !== undefined
      ? precomputedSummary
      : task.links.length > 0
        ? calculateRollupSummary(task.id, taskMap, linkIndex, excludeIds)
        : null;
  const descendants = summary ? summary.descendants : [];
  const ownMinutes = normalizeDuration(task.duration);
  const savedRollup = summary ? summary.rollupMinutes : ownMinutes;
  const childSum = Math.max(0, savedRollup - ownMinutes);
  const stoneInfo = task.anchored && task.due ? ` · Stone due: ${task.due}` : ' · Liquid';
  const doneInfo =
    task.status === 'done' ? ` · Done (0m in Agenda; saved ${formatDuration(savedRollup)})` : '';

  const fileLabel = sanitizeTerminalText(
    task.externalPath ? `${task.externalPath} (read-only)` : `${task.id}.md`,
  );
  const safeTitle = sanitizeTerminalText(task.title);
  lines.push(`${ANSI.cyan}${ANSI.bold}${truncate(`Inspector — ${safeTitle}`, cols)}${ANSI.reset}`);
  lines.push(`${ANSI.gray}${truncate(`File: ${fileLabel}`, cols)}${ANSI.reset}`);
  lines.push(
    `${ANSI.gray}${truncate(`Duration: own ${formatDuration(ownMinutes)} + ${formatDuration(childSum)} children = ${formatDuration(savedRollup)} rollup${stoneInfo}${doneInfo}`, cols)}${ANSI.reset}`,
  );
  if (descendants.length > 0) {
    const childTitles = descendants
      .slice(0, 4)
      .map((id) => {
        const child = taskMap.get(id);
        return child
          ? `${sanitizeTerminalText(child.title)} (${formatDuration(normalizeDuration(child.duration))})`
          : sanitizeTerminalText(id);
      })
      .join(', ');
    const more = descendants.length > 4 ? ` +${descendants.length - 4} more` : '';
    lines.push(
      `${ANSI.gray}${truncate(`Linked todo subtasks (${descendants.length}): ${childTitles}${more}`, cols)}${ANSI.reset}`,
    );
  } else {
    lines.push(`${ANSI.gray}${truncate('Linked todo subtasks: none', cols)}${ANSI.reset}`);
  }
  return lines;
}

function renderInspector(
  taskMap: ReadonlyMap<string, TaskNode>,
  slot: TimelineSlot | undefined,
  cols: number,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
  timeOptions?: TimeFormatOptions,
  hideDone = false,
  existingLinkIndex?: TaskLinkIndex,
  excludeIds?: Iterable<string>,
): string[] {
  if (!slot) {
    return [horizontalRule(cols), `${ANSI.gray}${truncate('Inspector: no slot selected.', cols)}${ANSI.reset}`];
  }

  if (slot.kind === 'ghost') {
    const fillKeys = formatActionKeyLabel(keybindings, 'ghost.materialize', 2, ' or ');
    return [
      horizontalRule(cols),
      `${ANSI.yellow}${ANSI.bold}${truncate(`Inspector — Ephemeral Ghost Slot (${formatDuration(slot.durationMinutes)})`, cols)}${ANSI.reset}`,
      `${ANSI.gray}${truncate(`Window: ${formatHHMM(slot.start, timeOptions)} - ${formatHHMM(slot.end, timeOptions)} · Precedes stone: ${slot.beforeStoneTaskId}`, cols)}${ANSI.reset}`,
      `${ANSI.gray}${truncate(`Press ${fillKeys} to materialize into a flat .md task file.`, cols)}${ANSI.reset}`,
    ];
  }

  const hasPotentialLinks =
    slot.task.links.length > 0 || (slot.task.body !== undefined && slot.task.body.length > 0);
  const sharedLinkIndex =
    existingLinkIndex ?? (hasPotentialLinks ? buildTaskLinkIndex(taskMap) : undefined);
  const lines = renderTaskInspector(
    taskMap,
    slot.task,
    cols,
    undefined,
    sharedLinkIndex,
    excludeIds,
  );
  const preview = renderSubAgendaPreview(
    taskMap,
    slot,
    cols,
    timeOptions,
    hideDone,
    sharedLinkIndex,
    excludeIds,
  );
  if (preview) {
    lines.push(preview);
  }
  return lines;
}

/**
 * Read-only, envelope-invariant preview of the selected task's unfolded Sub-Agenda (`I003`
 * foundation): direct children timed from `parent.start + parent own duration`. One line, no state.
 */
function renderSubAgendaPreview(
  taskMap: ReadonlyMap<string, TaskNode>,
  slot: Extract<TimelineSlot, { kind: 'task' }>,
  cols: number,
  timeOptions?: TimeFormatOptions,
  hideDone = false,
  linkIndex?: TaskLinkIndex,
  excludeIds?: Iterable<string>,
): string | null {
  const preview = buildSubAgendaPreview(slot, taskMap, {
    timeOptions,
    hideDone,
    linkIndex,
    excludeIds,
  });
  if (!preview) {
    return null;
  }
  const shown = preview.items
    .map((item) => {
      const doneMark = item.isDone ? '✓ ' : '';
      return `${item.startFormatted} ${doneMark}${sanitizeTerminalText(item.title)} (${item.durationFormatted})`;
    })
    .join(' · ');
  const more = preview.hiddenMoreCount > 0 ? ` +${preview.hiddenMoreCount} more` : '';
  return `${ANSI.gray}${truncate(`Sub-Agenda preview: ${shown}${more}`, cols)}${ANSI.reset}`;
}

interface LocalizedTimelineTags {
  readonly task: string;
  readonly stone: string;
  readonly done: string;
  readonly ghost: string;
  readonly ghostGap: string;
  readonly rawStone: string;
}

function getLocalizedTimelineTags(timeOptions?: TimeFormatOptions): LocalizedTimelineTags {
  const tr = createTranslator(undefined, timeOptions?.locale);
  const rawTask = tr('timeline.taskTag');
  const rawStone = tr('timeline.stoneTag');
  const rawDone = tr('timeline.doneTag');
  const rawGhost = tr('timeline.ghostTag');
  const maxWidth = Math.max(
    stringDisplayWidth(rawTask),
    stringDisplayWidth(rawStone),
    stringDisplayWidth(rawDone),
    stringDisplayWidth(rawGhost),
  );
  const padTag = (tag: string): string => {
    const w = stringDisplayWidth(tag);
    return w < maxWidth ? `${tag}${' '.repeat(maxWidth - w)}` : tag;
  };
  return {
    task: padTag(rawTask),
    stone: padTag(rawStone),
    done: padTag(rawDone),
    ghost: padTag(rawGhost),
    ghostGap: tr('timeline.ghostGap'),
    rawStone,
  };
}

function countHiddenDoneTasks(
  state: EngineState,
  ui: TuiUiState,
  taskMap?: ReadonlyMap<string, TaskNode>,
  linkIndex?: TaskLinkIndex,
): number {
  if (!ui.hideDone) {
    return 0;
  }
  if (ui.subAgendaStack.length > 0) {
    const parentId = ui.subAgendaStack[ui.subAgendaStack.length - 1]!;
    const parent = getOwnTask(state, parentId);
    if (!parent || (parent.links.length === 0 && !(parent.body && parent.body.length > 0))) {
      return 0;
    }
    return getDirectLinkedTaskIds(parent, taskMap ?? Object.values(state.tasks), {
      includeDone: true,
      linkIndex,
    }).filter((id) => getOwnTask(state, id)?.status === 'done').length;
  }
  let count = 0;
  for (const id of state.nowOrder) {
    if (getOwnTask(state, id)?.status === 'done') {
      count++;
    }
  }
  return count;
}

function buildAgendaTaskParts(
  slot: Extract<TimelineSlot, { kind: 'task' }>,
  timeOptions?: TimeFormatOptions,
  tags?: LocalizedTimelineTags,
): { prefix: string; titleAndDur: string; isDone: boolean } {
  const resolvedTags = tags ?? getLocalizedTimelineTags(timeOptions);
  const startTime = formatHHMM(slot.start, timeOptions);
  const isDone = slot.task.status === 'done';
  const linkedCount = slot.linkedTodoCount ?? 0;
  const durLabel = isDone ? '0m' : formatDuration(slot.durationMinutes);
  let extraRollup = '';
  if (!isDone && slot.durationMinutes > slot.task.duration && linkedCount > 0) {
    const linkWord = linkedCount === 1 ? 'link' : 'links';
    extraRollup =
      slot.task.duration > 0
        ? ` · ${formatDuration(slot.task.duration)} + ${linkedCount} ${linkWord}`
        : ` · ${linkedCount} ${linkWord}`;
  }
  const tag = isDone ? resolvedTags.done : slot.anchored ? resolvedTags.stone : resolvedTags.task;
  return {
    prefix: `${startTime} ${tag} `,
    titleAndDur: `${slot.task.title} (${durLabel}${extraRollup})`,
    isDone,
  };
}

function takeByDisplayWidth(text: string, maxCols: number): { head: string; tail: string } {
  let width = 0;
  let splitIdx = 0;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    const w = codePointDisplayWidth(cp);
    if (width + w > maxCols) {
      if (splitIdx === 0) {
        // Always advance at least one code point so wrapping terminates even on ultra-narrow widths
        splitIdx = i + len;
      }
      break;
    }
    width += w;
    splitIdx = i + len;
    i += len;
  }
  return {
    head: text.slice(0, splitIdx),
    tail: text.slice(splitIdx),
  };
}

function wrapSelectedAgendaLine(
  rawPrefix: string,
  rawTitleAndDur: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const prefix = sanitizeTerminalText(rawPrefix);
  const titleAndDur = sanitizeTerminalText(rawTitleAndDur);
  const safeMaxWidth = Math.max(1, maxWidth);
  const full = `${prefix}${titleAndDur}`;
  if (stringDisplayWidth(full) <= safeMaxWidth || maxLines <= 1) {
    return [truncate(full, safeMaxWidth)];
  }
  const safePrefix =
    stringDisplayWidth(prefix) >= safeMaxWidth
      ? truncate(prefix, Math.max(1, safeMaxWidth - 2))
      : prefix;
  const prefixWidth = stringDisplayWidth(safePrefix);
  const indentWidth = Math.min(prefixWidth, Math.max(0, safeMaxWidth - 4));
  const indent = ' '.repeat(indentWidth);
  const lines: string[] = [];
  let current = safePrefix;
  let currentWidth = prefixWidth;
  const words = titleAndDur.trim().split(/\s+/).filter(Boolean);

  for (const word of words) {
    const minWidth = lines.length === 0 ? prefixWidth : indentWidth;
    const sep = currentWidth > minWidth ? ' ' : '';
    const wordWidth = stringDisplayWidth(word);
    if (currentWidth + sep.length + wordWidth <= safeMaxWidth) {
      current += sep + word;
      currentWidth += sep.length + wordWidth;
      continue;
    }
    if (currentWidth > minWidth) {
      lines.push(current);
      current = indent;
      currentWidth = indentWidth;
    }
    let rem = word;
    while (stringDisplayWidth(rem) > safeMaxWidth - currentWidth) {
      const avail = safeMaxWidth - currentWidth;
      if (avail < 2 && currentWidth > indentWidth) {
        lines.push(current);
        current = indent;
        currentWidth = indentWidth;
        continue;
      }
      const { head, tail } = takeByDisplayWidth(rem, Math.max(1, avail));
      const candidate = current + head;
      lines.push(stringDisplayWidth(candidate) <= safeMaxWidth ? candidate : truncate(candidate, safeMaxWidth));
      rem = tail;
      current = indent;
      currentWidth = indentWidth;
    }
    if (rem.length > 0) {
      const remSep = currentWidth > indentWidth ? ' ' : '';
      current += remSep + rem;
      currentWidth += remSep.length + stringDisplayWidth(rem);
    }
  }
  if (currentWidth > (lines.length === 0 ? 0 : indentWidth) || lines.length === 0) {
    lines.push(stringDisplayWidth(current) <= safeMaxWidth ? current : truncate(current, safeMaxWidth));
  }
  if (lines.length > maxLines) {
    const capped = lines.slice(0, maxLines);
    const lastIdx = maxLines - 1;
    capped[lastIdx] = truncate(`${capped[lastIdx]!}…`, safeMaxWidth);
    return capped;
  }
  return lines;
}

function renderAgendaPhase(
  state: EngineState,
  ui: TuiUiState,
  slots: readonly TimelineSlot[],
  cols: number,
  bodyBudget: number,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
  timeOptions?: TimeFormatOptions,
): string[] {
  const k = (action: ControlActionId): string => formatActionKeyLabel(keybindings, action, 1);
  const tr = createTranslator(undefined, timeOptions?.locale);
  const tags = getLocalizedTimelineTags(timeOptions);
  const backKey = k('subAgenda.back');
  const markedSet = new Set(ui.selectedTaskIds);
  const subAgendaParent =
    ui.hideDone && ui.subAgendaStack.length > 0
      ? getOwnTask(state, ui.subAgendaStack[ui.subAgendaStack.length - 1]!)
      : undefined;
  const subAgendaParentHasLinks = Boolean(
    subAgendaParent &&
      (subAgendaParent.links.length > 0 ||
        (subAgendaParent.body !== undefined && subAgendaParent.body.length > 0)),
  );
  const sharedTaskMap =
    ui.showInspector || subAgendaParentHasLinks ? toTaskMap(Object.values(state.tasks)) : null;
  const sharedLinkIndex =
    sharedTaskMap && subAgendaParentHasLinks ? buildTaskLinkIndex(sharedTaskMap) : undefined;
  const hiddenDoneCount = countHiddenDoneTasks(
    state,
    ui,
    sharedTaskMap ?? undefined,
    sharedLinkIndex,
  );
  const lines: string[] = [];
  const arrangeBadge = ui.arrangeMode ? ' [ARRANGE]' : '';
  const markedBadge =
    ui.selectedTaskIds.length > 0 ? ` [${ui.selectedTaskIds.length} marked]` : '';
  const hiddenBadge =
    hiddenDoneCount > 0
      ? ` [${hiddenDoneCount} done hidden · ${k('agenda.toggleHideDone')}: show]`
      : '';
  if (ui.subAgendaStack.length > 0) {
    const trail = ui.subAgendaStack
      .map((id) => sanitizeTerminalText(getOwnTask(state, id)?.title ?? id))
      .join(' › ');
    const backHint = `(${backKey}: back)`;
    const breadcrumbPlain = `${tr('phase.agenda')} › ${trail}${arrangeBadge}${markedBadge}${hiddenBadge}`;
    const availableForTrail = cols - stringDisplayWidth(backHint) - 2;
    if (availableForTrail >= 6) {
      lines.push(
        `${ANSI.cyan}${ANSI.bold}${truncate(breadcrumbPlain, availableForTrail)}${ANSI.reset}  ${ANSI.gray}${backHint}${ANSI.reset}`,
      );
    } else {
      lines.push(`${ANSI.cyan}${ANSI.bold}${truncate(breadcrumbPlain, cols)}${ANSI.reset}`);
    }
  } else if (ui.selectedTaskIds.length > 0) {
    const prefix = ui.arrangeMode ? '[ARRANGE] ' : '';
    const hint = `${prefix}${ui.selectedTaskIds.length} marked · ${k('task.group')}: group · Esc: clear${hiddenBadge}`;
    lines.push(`${ANSI.yellow}${ANSI.bold}${truncate(hint, cols)}${ANSI.reset}`);
  } else if (ui.arrangeMode && slots.length > 0) {
    const hint = `[ARRANGE] ${k('nav.down')}/${k('nav.up')}: move · →: nest · ${k('agenda.toggleSelect')}: mark · ${k('task.group')}: group · ${k('agenda.toggleArrangeMode')}/Esc: done${hiddenBadge}`;
    lines.push(`${ANSI.cyan}${ANSI.bold}${truncate(hint, cols)}${ANSI.reset}`);
  } else if (hiddenDoneCount > 0 && slots.length > 0) {
    const hint = `${hiddenDoneCount} done hidden · ${k('agenda.toggleHideDone')}: show`;
    lines.push(`${ANSI.gray}${truncate(hint, cols)}${ANSI.reset}`);
  } else if (bodyBudget >= 2 && !(ui.showInspector && bodyBudget < 10)) {
    lines.push('');
  }

  if (slots.length === 0) {
    const subHasHiddenDone = ui.subAgendaStack.length > 0 && hiddenDoneCount > 0;
    const emptyMsg =
      ui.subAgendaStack.length > 0
        ? subHasHiddenDone
          ? `No active subtasks (completed subtasks hidden). [${k('agenda.toggleHideDone')}] Show done · [${k('task.quickAdd')}] Add subtask · [${backKey}] Back`
          : `No linked subtasks yet. [${k('task.quickAdd')}] Add subtask · [${backKey}] Back to parent`
        : ui.hideDone
          ? `No active tasks (completed tasks hidden). [${k('agenda.toggleHideDone')}] Show done · [${k('task.quickAdd')}] Append`
          : `Stream is clear. [${k('phase.dump')}] Dump · [${k('task.quickAdd')}] Append · [${k('agenda.loadFile')}] Load .md · [${k('drawer.later')}] Later`;
    lines.push(`${ANSI.gray}${truncate(emptyMsg, cols)}${ANSI.reset}`);
    return lines;
  }

  const activeSubParentId =
    ui.subAgendaStack.length > 0 ? ui.subAgendaStack[ui.subAgendaStack.length - 1] : undefined;
  const inspectorLines =
    ui.showInspector && sharedTaskMap
      ? renderInspector(
          sharedTaskMap,
          slots[ui.selectedIndex],
          cols,
          keybindings,
          timeOptions,
          ui.hideDone,
          sharedLinkIndex,
          activeSubParentId ? [activeSubParentId] : undefined,
        )
      : [];
  const listBudget = Math.max(1, bodyBudget - lines.length - inspectorLines.length);
  const maxTextWidth = Math.max(10, cols - 4);
  const selectedSlot = slots[ui.selectedIndex];
  const selectedWrapped =
    selectedSlot && selectedSlot.kind === 'task'
      ? (() => {
          const parts = buildAgendaTaskParts(selectedSlot, timeOptions, tags);
          const isLocked = selectedSlot.anchored || isPinnedDoneTask(selectedSlot.task);
          const arrangePrefix = ui.arrangeMode ? (isLocked ? '· ' : '≡ ') : '';
          const markPrefix = markedSet.has(selectedSlot.task.id) ? '[●] ' : '';
          return wrapSelectedAgendaLine(
            `${arrangePrefix}${markPrefix}${parts.prefix}`,
            parts.titleAndDur,
            maxTextWidth,
            listBudget,
          );
        })()
      : null;
  const extraSelectedLines = selectedWrapped ? Math.max(0, selectedWrapped.length - 1) : 0;
  const window = computeScrollWindow(
    slots.length,
    ui.selectedIndex,
    Math.max(1, listBudget - extraSelectedLines),
  );
  const needle = ui.searchQuery.trim().toLowerCase();

  if (window.hiddenAbove > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▲ ${window.hiddenAbove} more above`, cols)}${ANSI.reset}`);
  }

  for (let i = window.start; i < window.end; i++) {
    const slot = slots[i]!;
    const isSelected = i === ui.selectedIndex;
    const pointer = isSelected ? `${ANSI.cyan}▸${ANSI.reset}` : ' ';
    const startTime = formatHHMM(slot.start, timeOptions);

    if (slot.kind === 'ghost') {
      const arrangePad = ui.arrangeMode ? '  ' : '';
      const label = `${arrangePad}${startTime} ${tags.ghost} ${tags.ghostGap} (${formatDuration(slot.durationMinutes)})`;
      const isGhostMatch =
        needle.length > 0 &&
        (tags.ghostGap.toLowerCase().includes(needle) || 'ghost gap'.includes(needle));
      const formatted = isSelected
        ? `${pointer} ${ANSI.inverse}${ANSI.yellow}${truncate(label, maxTextWidth)}${ANSI.reset}`
        : isGhostMatch
          ? `${pointer} ${ANSI.bold}${ANSI.yellow}${truncate(label, maxTextWidth)}${ANSI.reset}`
          : `${pointer} ${ANSI.dim}${ANSI.yellow}${truncate(label, maxTextWidth)}${ANSI.reset}`;
      lines.push(formatted);
      continue;
    }

    const { prefix, titleAndDur, isDone } = buildAgendaTaskParts(slot, timeOptions, tags);
    const isLocked = slot.anchored || isPinnedDoneTask(slot.task);
    const arrangePrefix = ui.arrangeMode ? (isLocked ? '· ' : '≡ ') : '';
    const isMarked = markedSet.has(slot.task.id);
    const markPrefix = isMarked ? '[●] ' : '';
    const rawLine = sanitizeTerminalText(`${arrangePrefix}${markPrefix}${prefix}${titleAndDur}`);
    const isMatch = needle.length > 0 && slot.task.title.toLowerCase().includes(needle);

    if (isSelected) {
      const wrapped = selectedWrapped ?? [truncate(rawLine, maxTextWidth)];
      const stylePrefix = isDone
        ? `${ANSI.inverse}${ANSI.dim}${ANSI.italic}${ANSI.strikethrough}`
        : `${ANSI.inverse}${isMarked ? ANSI.yellow : slot.anchored ? ANSI.magenta : ANSI.cyan}`;
      for (let lineIdx = 0; lineIdx < wrapped.length; lineIdx++) {
        const lead = lineIdx === 0 ? pointer : ' ';
        lines.push(`${lead} ${stylePrefix}${wrapped[lineIdx]!}${ANSI.reset}`);
      }
      continue;
    }

    const clipped = truncate(rawLine, maxTextWidth);
    if (isMarked) {
      lines.push(
        `${pointer} ${ANSI.yellow}${ANSI.bold}${clipped}${ANSI.reset}`,
      );
    } else if (isMatch) {
      lines.push(
        `${pointer} ${ANSI.yellow}${isDone ? `${ANSI.italic}${ANSI.strikethrough}` : ''}${clipped}${ANSI.reset}`,
      );
    } else if (isDone) {
      lines.push(
        `${pointer} ${ANSI.dim}${ANSI.gray}${ANSI.italic}${ANSI.strikethrough}${clipped}${ANSI.reset}`,
      );
    } else if (slot.anchored) {
      lines.push(`${pointer} ${ANSI.magenta}${ANSI.bold}${clipped}${ANSI.reset}`);
    } else {
      lines.push(`${pointer} ${clipped}`);
    }
  }

  if (window.hiddenBelow > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▼ ${window.hiddenBelow} more below`, cols)}${ANSI.reset}`);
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
  timeOptions?: TimeFormatOptions,
): string[] {
  const laterIds = getActiveLaterTaskIds(state);
  const tr = createTranslator(undefined, timeOptions?.locale);
  const laterLabel = tr('phase.later');
  const stoneTagText = tr('timeline.stoneTag');
  const laterHeader = `${ANSI.bold}${ANSI.magenta}${truncate(`${laterLabel} (${laterIds.length})`, cols)}${ANSI.reset}`;
  const lines: string[] =
    bodyBudget < 3 || (ui.showInspector && bodyBudget < 10)
      ? [laterHeader]
      : [laterHeader, ''];

  if (laterIds.length === 0) {
    lines.push(`${ANSI.gray}${truncate('Nothing deferred.', cols)}${ANSI.reset}`);
    return lines;
  }

  const hasAnyLaterLinks = laterIds.some((id) => (getOwnTask(state, id)?.links.length ?? 0) > 0);
  const needsLinkLookup = ui.showInspector || hasAnyLaterLinks;
  const taskMap = needsLinkLookup ? toTaskMap(Object.values(state.tasks)) : null;
  const linkIndex = taskMap && hasAnyLaterLinks ? buildTaskLinkIndex(taskMap) : undefined;

  const selectedLaterId = laterIds[ui.laterSelectedIndex];
  const selectedLaterTask = selectedLaterId ? getOwnTask(state, selectedLaterId) : undefined;
  const selectedLaterSummary =
    taskMap && selectedLaterTask && selectedLaterTask.links.length > 0
      ? calculateRollupSummary(selectedLaterTask.id, taskMap, linkIndex)
      : null;
  const inspectorLines =
    ui.showInspector && taskMap && selectedLaterTask
      ? renderTaskInspector(taskMap, selectedLaterTask, cols, selectedLaterSummary, linkIndex)
      : [];

  const listBudget = Math.max(1, bodyBudget - lines.length - inspectorLines.length);
  const maxTextWidth = Math.max(10, cols - 4);
  const selectedWrapped = selectedLaterTask
    ? (() => {
        const stonePrefix = selectedLaterTask.anchored ? `${stoneTagText} ` : '';
        const durLabel = selectedLaterSummary
          ? formatDurationBadge(
              selectedLaterTask.duration,
              selectedLaterSummary.rollupMinutes,
              selectedLaterSummary.linkedTodoCount,
            ) || formatDuration(selectedLaterTask.duration)
          : formatDuration(selectedLaterTask.duration);
        return wrapSelectedAgendaLine(
          stonePrefix,
          `${selectedLaterTask.title} (${durLabel})`,
          maxTextWidth,
          listBudget,
        );
      })()
    : null;
  const extraSelectedLines = selectedWrapped ? Math.max(0, selectedWrapped.length - 1) : 0;
  const window = computeScrollWindow(
    laterIds.length,
    ui.laterSelectedIndex,
    Math.max(1, listBudget - extraSelectedLines),
  );
  const needle = ui.searchQuery.trim().toLowerCase();

  if (window.hiddenAbove > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▲ ${window.hiddenAbove} more above`, cols)}${ANSI.reset}`);
  }

  for (let i = window.start; i < window.end; i++) {
    const id = laterIds[i]!;
    const task = getOwnTask(state, id);
    if (!task) {
      continue;
    }
    const isSelected = i === ui.laterSelectedIndex;
    const pointer = isSelected ? `${ANSI.magenta}▸${ANSI.reset}` : ' ';
    const stoneTag = task.anchored ? `${stoneTagText} ` : '';
    let durLabel = formatDuration(task.duration);
    if (taskMap && task.links.length > 0) {
      const summary =
        id === selectedLaterId && selectedLaterSummary
          ? selectedLaterSummary
          : calculateRollupSummary(task.id, taskMap, linkIndex);
      durLabel =
        formatDurationBadge(task.duration, summary.rollupMinutes, summary.linkedTodoCount) ||
        formatDuration(task.duration);
    }
    const rawLine = sanitizeTerminalText(`${stoneTag}${task.title} (${durLabel})`);
    const isMatch = needle.length > 0 && task.title.toLowerCase().includes(needle);
    if (isSelected) {
      const wrapped = selectedWrapped ?? [truncate(rawLine, maxTextWidth)];
      for (let lineIdx = 0; lineIdx < wrapped.length; lineIdx++) {
        const lead = lineIdx === 0 ? pointer : ' ';
        lines.push(`${lead} ${ANSI.inverse}${ANSI.magenta}${wrapped[lineIdx]!}${ANSI.reset}`);
      }
      continue;
    }
    const text = truncate(rawLine, maxTextWidth);
    if (isMatch) {
      lines.push(`${pointer} ${ANSI.yellow}${text}${ANSI.reset}`);
    } else {
      lines.push(`${pointer} ${text}`);
    }
  }

  if (window.hiddenBelow > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▼ ${window.hiddenBelow} more below`, cols)}${ANSI.reset}`);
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

function padVisibleRight(text: string, width: number): string {
  const len = visibleLength(text);
  if (len >= width) {
    return truncate(stripAnsi(text), width);
  }
  return `${text}${' '.repeat(width - len)}`;
}

function renderHelpOverlay(
  cols: number,
  bodyBudget: number,
  ui: TuiUiState,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
): string[] {
  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(keybindings, action, maxSpecs);
  let allLines: string[];

  if (cols >= 76 && bodyBudget < 28) {
    const leftWidth = Math.floor((cols - 3) / 2);
    const rightWidth = cols - leftWidth - 3;

    const leftRows = [
      `${ANSI.bold}Global${ANSI.reset}`,
      `${k('phase.dump')}/${k('phase.triage')}/${k('phase.agenda')} Alt+1-3 Switch / Jump phase`,
      `${k('phase.next')} / ${k('phase.prev')} Cycle phase`,
      `${k('drawer.later')} / ${k('workspace.reload')}       Later / Reload disk`,
      `${k('history.undo')} / ${k('history.redo')}      Undo / Redo`,
      `${k('overlay.help')} / ${k('app.quit')} / ^c  Help / Quit / Exit`,
      '',
      `${ANSI.bold}Brain Dump & Triage${ANSI.reset}`,
      'Enter       Capture ("done": end)',
      'Esc / ^d    Normal / Finish dump',
      `${k('triage.later', 2)}   ${k('triage.now', 2)}   Later / Now`,
      `${k('task.durationUp')}/${k('task.durationDown')}/${k('task.done')}       Duration / Mark done`,
      `${k('triage.acceptAll')}/${k('task.quickAdd')}/${k('task.rename')}/${k('task.openEdit')}     All/Add/Rename/Edit`,
      `${ANSI.bold}Group & Elevate${ANSI.reset}`,
      `${k('agenda.toggleSelect')}/${k('task.group')}/${k('task.elevate')}/${k('task.elevateToRoot')}     Mark/Group/Up/Top`,
    ];

    const rightRows = [
      `${ANSI.bold}Agenda & Later${ANSI.reset}`,
      `${k('nav.down')}/${k('nav.up')}  ${k('nav.top')}/${k('nav.bottom')}    Move / Ends`,
      `${k('nav.halfPageDown')} / ${k('nav.halfPageUp')}     Half-page scroll`,
      `${k('task.quickAdd')}           Quick-add below`,
      `${k('view.search')}   ${k('view.searchNext')} / ${k('view.searchPrev')}   Find / Next & prev`,
      `${k('task.reorderDown')} / ${k('task.reorderUp')}       Reorder liquid task`,
      `${k('task.durationUp')} / ${k('task.durationDown')}       Step duration`,
      `${k('task.toggleStone')} / ${k('task.setStoneTime')}       Toggle Stone / Time`,
      `${k('task.rename')} / ${k('task.inspect')} / ${k('task.openEdit')}   Rename/Inspect/Edit`,
      `${k('task.openSubAgenda', 2)}  ${k('subAgenda.back')}    Sub-agenda / Back`,
      `${k('ghost.materialize', 2)}   Fill Ghost / Open`,
      `${k('task.done', 2)} / ${k('agenda.clearDone')} / ${k('agenda.remove')}   Done / Clear / Remove`,
      `${k('agenda.toggleHideDone')} / ${k('agenda.toggleArrangeMode')}       Hide done / Arrange mode`,
      `${k('task.defer')} / ${k('task.promote')}       Defer / Promote`,
      `${k('agenda.export')} / ${k('agenda.loadFile')} / ${k('triage.loadFile')}   Export / Load (fuzzy/^t)`,
    ];

    const rowCount = Math.max(leftRows.length, rightRows.length);
    const lines: string[] = [
      `${ANSI.bold}${ANSI.cyan}${truncate('Stream & Stones — Vim Keybindings', cols)}${ANSI.reset}`,
      '',
    ];
    for (let i = 0; i < rowCount; i++) {
      const l = leftRows[i] ?? '';
      const r = rightRows[i] ?? '';
      const leftCol = padVisibleRight(l, leftWidth);
      const rightCol = visibleLength(r) > rightWidth ? truncate(stripAnsi(r), rightWidth) : r;
      lines.push(`${leftCol} ${ANSI.gray}│${ANSI.reset} ${rightCol}`);
    }
    lines.push('');
    lines.push(`${ANSI.gray}${truncate(`Press Esc, ${k('overlay.help')}, or ${k('app.quit')} to close help.`, cols)}${ANSI.reset}`);
    allLines = lines;
  } else {
    const padKey = (label: string): string => `  ${label.padEnd(15)}`;
    allLines = [
      `${ANSI.bold}${ANSI.cyan}Stream & Stones — Vim Keybindings${ANSI.reset}`,
      '',
      `${ANSI.bold}Global:${ANSI.reset}`,
      `${padKey(`${k('phase.dump')} / ${k('phase.triage')} / ${k('phase.agenda')}`)}Switch phase (Dump / Triage / Agenda)`,
      `${padKey('Alt+1/2/3')}Jump to phase directly (even while typing in Dump)`,
      `${padKey(`${k('phase.next')} / ${k('phase.prev')}`)}Cycle phase forward / backward from anywhere`,
      `${padKey(k('drawer.later'))}Toggle Later drawer`,
      `${padKey(`${k('history.undo')} / ${k('history.redo')}`)}Undo / Redo (synced to Markdown files)`,
      `${padKey(k('workspace.reload'))}Reload Markdown tasks from disk`,
      `${padKey(`${k('overlay.help')} / ${k('app.quit')} / ^c`)}Toggle help / Quit (confirm) / Immediate quit`,
      '',
      `${ANSI.bold}Phase 1 — Brain Dump:${ANSI.reset}`,
      `${padKey('Enter')}Capture thought immediately to a flat .md file`,
      `${padKey('Esc')}Exit typing → Normal mode (then ${k('phase.triage')}/${k('phase.agenda')}/${k('drawer.later')}/${k('app.quit')}/${k('overlay.help')}, i to type)`,
      `${padKey('Ctrl+w / ^u')}Delete last word / Clear line`,
      `${padKey('"done"/Esc Esc')}Finish Brain Dump → Triage / Agenda (or ^d)`,
      '',
      `${ANSI.bold}Phase 2 — Triage:${ANSI.reset}`,
      `${padKey(`${k('triage.now', 2)}  ${k('triage.later', 2)}`)}Swipe Right → Now  /  Swipe Left → Later`,
      `${padKey(`${k('task.durationUp')} / ${k('task.durationDown')}  ${k('task.done')}`)}Step duration / Mark done`,
      `${padKey(`${k('triage.acceptAll')} / ${k('task.quickAdd')} / ${k('task.rename')} / ${k('task.openEdit')}`)}Accept All / Add next / Rename / Open in $EDITOR`,
      '',
      `${ANSI.bold}Phase 3 — Agenda & Later:${ANSI.reset}`,
      `${padKey(`${k('nav.down')}/${k('nav.up')} ${k('nav.top')}/${k('nav.bottom')} ${k('nav.halfPageDown')}/${k('nav.halfPageUp')}`)}Move selection (line / ends / half-page)`,
      `${padKey(k('task.quickAdd'))}Quick-add directly below cursor (or in Later)`,
      `${padKey(`${k('view.search')}  ${k('view.searchNext')} / ${k('view.searchPrev')}`)}Search tasks / Next & previous match`,
      `${padKey(`${k('task.reorderDown')} / ${k('task.reorderUp')}`)}Reorder selected liquid task down / up`,
      `${padKey(`${k('task.durationUp')} / ${k('task.durationDown')}`)}Step duration up / down (Checkpoint v1 UX scale)`,
      `${padKey(`${k('task.toggleStone')} / ${k('task.setStoneTime')}`)}Toggle Stone at current position / Set Stone time`,
      `${padKey(`${k('task.rename')} / ${k('task.inspect')} / ${k('task.openEdit')}`)}Rename / Task inspector / Open .md in $EDITOR`,
      `${padKey(`${k('task.openSubAgenda', 2)}  ${k('subAgenda.back', 2)}`)}Open task as sub-agenda / Return to parent agenda`,
      `${padKey(`${k('agenda.toggleSelect')} / ${k('task.group')} / ${k('task.elevate')} / ${k('task.elevateToRoot')}`)}Mark tasks / Group into sub-agenda / Elevate up or ungroup / Elevate to top of root`,
      `${padKey(k('ghost.materialize', 2))}Materialize Ghost (or open/inspect task)`,
      `${padKey(`${k('task.done', 2)} / ${k('agenda.clearDone')} / ${k('agenda.remove')} / ${k('task.defer')}`)}Toggle done / Clear done / Remove from Agenda/Later / Defer (${k('task.promote')}: promote in Later)`,
      `${padKey(`${k('agenda.toggleHideDone')} / ${k('agenda.toggleArrangeMode')}`)}Hide/show completed / Toggle Arrange mode`,
      `${padKey(`${k('agenda.export')} / ${k('agenda.loadFile')} / ${k('triage.loadFile')}`)}Export Agenda (.md) / Load file (fuzzy search & ^t folder tree)`,
      '',
      `${ANSI.gray}Press Esc, ${k('overlay.help')}, or ${k('app.quit')} to close help.${ANSI.reset}`,
    ].map((line) => (visibleLength(line) <= cols ? line : truncate(stripAnsi(line), cols)));
  }

  if (allLines.length <= bodyBudget) {
    ui.helpScrollOffset = 0;
    return allLines;
  }

  // Scrollable viewport when Help exceeds terminal height (e.g. narrow or split panes)
  const navScroll = `${k('nav.down')}/${k('nav.up')}`;
  const closeKeys = `Esc/${k('overlay.help')}/${k('app.quit')}`;
  const footerLine = `${ANSI.gray}${truncate(`${navScroll}: scroll · ${closeKeys}: close help`, cols)}${ANSI.reset}`;
  const contentBudget = Math.max(1, bodyBudget - 1);
  const maxOffset = Math.max(0, allLines.length - contentBudget);
  ui.helpScrollOffset = clampNonNegInt(ui.helpScrollOffset, maxOffset);

  const start = ui.helpScrollOffset;
  const visible = allLines.slice(start, start + contentBudget);
  const moreAbove = start > 0;
  const moreBelow = start + contentBudget < allLines.length;
  const scrollHint = moreAbove && moreBelow ? '▲▼ ' : moreBelow ? '▼ ' : moreAbove ? '▲ ' : '';
  const scrollFooter = `${ANSI.gray}${truncate(`${scrollHint}${navScroll}: scroll · ${closeKeys}: close help`, cols)}${ANSI.reset}`;
  return [...visible, scrollHint ? scrollFooter : footerLine];
}

function formatBoundedInputPrompt(
  prefixAnsi: string,
  buffer: string,
  cursor: number,
  hintText: string,
  cols: number,
): string {
  const minInputCols = Math.min(6, Math.max(3, Math.floor(cols * 0.25)));
  let safePrefix = prefixAnsi;
  let prefixLen = visibleLength(safePrefix);
  if (prefixLen + minInputCols > cols) {
    const clippedPlain = truncate(stripAnsi(prefixAnsi).trimEnd(), Math.max(1, cols - minInputCols - 1));
    safePrefix = `${clippedPlain} `;
    prefixLen = visibleLength(safePrefix);
  }
  const fullHint = `  ${ANSI.gray}${hintText}${ANSI.reset}`;
  const fullHintLen = 2 + stringDisplayWidth(hintText);

  // Keep cursor visible at its exact offset; drop optional hint when space gets tight
  const renderedBufWidth = stringDisplayWidth(buffer) + (cursor >= buffer.length ? 1 : 0);
  const includeHint = prefixLen + renderedBufWidth + fullHintLen <= cols;
  const suffix = includeHint ? fullHint : '';
  const suffixLen = includeHint ? fullHintLen : 0;
  const maxWidth = Math.max(3, cols - prefixLen - suffixLen);
  const renderedInput = renderTextWithCursor(buffer, cursor, maxWidth);

  const composed = `${safePrefix}${renderedInput}${suffix}`;
  return visibleLength(composed) <= cols ? composed : truncate(stripAnsi(composed), cols);
}

function getAppendPromptView(
  state: EngineState,
  ui: TuiUiState,
): AppendPickerView | null {
  if (ui.inputMode.kind !== 'append') {
    return null;
  }
  return resolveAppendPickerView(state, ui.inputMode, ui.subAgendaStack);
}

function renderLoadFileOverlay(
  mode: LoadFileInputMode,
  cols: number,
  bodyBudget: number,
  precomputedView?: LoadFilePickerView | null,
): string[] {
  if (bodyBudget <= 0) {
    return [];
  }

  const view = precomputedView ?? resolveLoadFilePickerView(mode);
  const targetLabel = mode.targetPhase === 'triage' ? 'Triage' : 'Agenda';
  const modePill =
    view.activeKind === 'tree'
      ? '[Tree]'
      : view.activeKind === 'path'
        ? '[Path]'
        : '[Fuzzy]';
  const dirLabel = sanitizeTerminalText(
    view.activeKind === 'path' ? view.pathQuery.dirPrefix : (mode.browseDirLabel ?? '.'),
  );
  const countLabel =
    view.activeKind === 'tree'
      ? `${view.totalCount} ${view.totalCount === 1 ? 'item' : 'items'}`
      : mode.buffer.trim().length > 0
        ? `${view.totalCount} ${view.totalCount === 1 ? 'match' : 'matches'}`
        : `${view.totalCount} ${view.totalCount === 1 ? 'file' : 'files'}`;

  const leftTitle = `${ANSI.bold}${ANSI.cyan}Load .md → ${targetLabel}${ANSI.reset} ${ANSI.yellow}${modePill}${ANSI.reset}`;
  const rightMetaPlain = `${dirLabel} · ${countLabel}`;
  const rightMeta = `${ANSI.gray}${rightMetaPlain}${ANSI.reset}`;
  const headerGap = cols - visibleLength(leftTitle) - visibleLength(rightMeta);
  let headerLine: string;
  if (headerGap >= 2) {
    headerLine = `${leftTitle}${' '.repeat(headerGap)}${rightMeta}`;
  } else {
    const compact = `Load → ${targetLabel} ${modePill} · ${rightMetaPlain}`;
    headerLine = `${ANSI.cyan}${truncate(compact, cols)}${ANSI.reset}`;
  }

  const lines: string[] = [headerLine];
  if (bodyBudget >= 6) {
    lines.push('');
  }

  const listBudget = Math.max(0, bodyBudget - lines.length);
  if (listBudget === 0) {
    return lines;
  }

  if (view.totalCount === 0) {
    if (view.activeKind === 'tree') {
      lines.push(
        `${ANSI.gray}${truncate('  Folder has no subfolders or .md files.', cols)}${ANSI.reset}`,
      );
    } else if (view.activeKind === 'path') {
      lines.push(
        `${ANSI.gray}${truncate(`  No matching folders or .md files in ${view.pathQuery.dirPrefix}`, cols)}${ANSI.reset}`,
      );
      if (lines.length < bodyBudget) {
        lines.push(
          `${ANSI.gray}${truncate('  Press Enter to try the typed path verbatim, or Backspace to edit.', cols)}${ANSI.reset}`,
        );
      }
    } else if (mode.buffer.trim().length > 0) {
      lines.push(
        `${ANSI.gray}${truncate(`  No .md files match "${mode.buffer.trim()}".`, cols)}${ANSI.reset}`,
      );
      if (lines.length < bodyBudget) {
        lines.push(
          `${ANSI.gray}${truncate('  Press Ctrl+t for folder tree, or Enter to try path verbatim.', cols)}${ANSI.reset}`,
        );
      }
    } else {
      lines.push(
        `${ANSI.gray}${truncate('  No .md files in this folder.', cols)}${ANSI.reset}`,
      );
      if (lines.length < bodyBudget) {
        lines.push(
          `${ANSI.gray}${truncate('  Press Ctrl+t to browse parent/subfolders, or type a path (e.g. ../).', cols)}${ANSI.reset}`,
        );
      }
    }
    return lines;
  }

  const window = computeScrollWindow(view.totalCount, view.selectedIndex, listBudget);
  const maxTextWidth = Math.max(4, cols - 2);

  if (window.hiddenAbove > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▲ ${window.hiddenAbove} more above`, cols)}${ANSI.reset}`);
  }

  for (let i = window.start; i < window.end; i++) {
    const isSelected = i === view.selectedIndex;
    const pointer = isSelected ? `${ANSI.cyan}▸${ANSI.reset}` : ' ';

    if (view.activeKind === 'tree') {
      const row = view.treeRows[i]!;
      const maxIndentLevels = Math.max(0, Math.floor((maxTextWidth - 8) / 2));
      const indent = '  '.repeat(Math.min(row.depth, maxIndentLevels));
      const agendaSuffix =
        row.kind === 'file' && row.isAgendaExport && maxTextWidth >= 24 ? ' [agenda]' : '';
      const rawText =
        row.kind === 'parent'
          ? `${indent}../`
          : row.kind === 'dir'
            ? `${indent}${row.expanded ? '▾' : '▸'} ${row.label}`
            : `${indent}· ${row.label}${agendaSuffix}`;
      const clipped = truncate(rawText, maxTextWidth);
      if (isSelected) {
        lines.push(`${pointer} ${ANSI.inverse}${ANSI.cyan}${clipped}${ANSI.reset}`);
      } else if (row.kind === 'parent') {
        lines.push(`${pointer} ${ANSI.yellow}${clipped}${ANSI.reset}`);
      } else if (row.kind === 'dir') {
        lines.push(`${pointer} ${ANSI.cyan}${clipped}${ANSI.reset}`);
      } else {
        lines.push(`${pointer} ${clipped}`);
      }
    } else if (view.activeKind === 'path') {
      const match = view.pathMatches[i]!;
      const isDir = match.entry.kind === 'dir';
      const agendaSuffix =
        !isDir && match.isAgendaExport && maxTextWidth >= 24 ? ' [agenda]' : '';
      const rawText = isDir
        ? `▸ ${match.entry.name}/`
        : `· ${match.entry.name}${agendaSuffix}`;
      const clipped = truncate(rawText, maxTextWidth);
      if (isSelected) {
        lines.push(`${pointer} ${ANSI.inverse}${ANSI.cyan}${clipped}${ANSI.reset}`);
      } else if (isDir) {
        lines.push(`${pointer} ${ANSI.cyan}${clipped}${ANSI.reset}`);
      } else {
        lines.push(`${pointer} ${clipped}`);
      }
    } else {
      const match = view.fuzzyMatches[i]!;
      const agendaSuffix = match.isAgendaExport && maxTextWidth >= 24 ? ' [agenda]' : '';
      const fullPlain = `${match.name}${agendaSuffix}`;
      if (isSelected) {
        lines.push(
          `${pointer} ${ANSI.inverse}${ANSI.cyan}${truncate(fullPlain, maxTextWidth)}${ANSI.reset}`,
        );
      } else {
        const slashIdx = match.name.lastIndexOf('/');
        if (slashIdx !== -1 && stringDisplayWidth(fullPlain) <= maxTextWidth) {
          const dirPart = match.name.slice(0, slashIdx + 1);
          const filePart = match.name.slice(slashIdx + 1);
          const tagPart = agendaSuffix ? `${ANSI.cyan}${agendaSuffix}${ANSI.reset}` : '';
          lines.push(`${pointer} ${ANSI.gray}${dirPart}${ANSI.reset}${filePart}${tagPart}`);
        } else if (agendaSuffix && stringDisplayWidth(fullPlain) <= maxTextWidth) {
          lines.push(`${pointer} ${match.name}${ANSI.cyan}${agendaSuffix}${ANSI.reset}`);
        } else {
          lines.push(`${pointer} ${truncate(fullPlain, maxTextWidth)}`);
        }
      }
    }
  }

  if (window.hiddenBelow > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▼ ${window.hiddenBelow} more below`, cols)}${ANSI.reset}`);
  }

  return lines;
}

function renderGroupTasksOverlay(
  state: EngineState,
  mode: GroupTasksInputMode,
  cols: number,
  bodyBudget: number,
  precomputedView?: GroupTasksPickerView | null,
): string[] {
  if (bodyBudget <= 0) {
    return [];
  }

  const view = precomputedView ?? resolveGroupTasksPickerView(state, mode);
  const count = mode.childTaskIds.length;
  const firstChildId = mode.childTaskIds[0];
  const firstChildTitle = firstChildId
    ? sanitizeTerminalText(getOwnTask(state, firstChildId)?.title ?? firstChildId)
    : '';
  const targetLabel =
    count === 1
      ? `"${truncate(firstChildTitle, Math.max(4, cols - 26))}"`
      : `${count} tasks`;
  const leftTitle = `${ANSI.bold}${ANSI.cyan}Group ${targetLabel} → Sub-Agenda${ANSI.reset}`;
  const rightMeta = `${ANSI.gray}${view.totalCount} option(s)${ANSI.reset}`;
  const headerGap = cols - visibleLength(leftTitle) - visibleLength(rightMeta);
  const headerLine =
    headerGap >= 2
      ? `${leftTitle}${' '.repeat(headerGap)}${rightMeta}`
      : `${ANSI.cyan}${truncate(`Group ${targetLabel} → Sub-Agenda`, cols)}${ANSI.reset}`;

  const lines: string[] = [headerLine];
  if (bodyBudget >= 6) {
    lines.push('');
  }

  const listBudget = Math.max(0, bodyBudget - lines.length);
  if (listBudget === 0) {
    return lines;
  }

  if (view.totalCount === 0) {
    lines.push(
      `${ANSI.gray}${truncate('  Type a name to create a new common sub-agenda, then press Enter.', cols)}${ANSI.reset}`,
    );
    return lines;
  }

  const window = computeScrollWindow(view.totalCount, view.selectedIndex, listBudget);
  const maxTextWidth = Math.max(4, cols - 2);

  if (window.hiddenAbove > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▲ ${window.hiddenAbove} more above`, cols)}${ANSI.reset}`);
  }

  for (let i = window.start; i < window.end; i++) {
    const row = view.rows[i]!;
    const isSelected = i === view.selectedIndex;
    const pointer = isSelected ? `${ANSI.cyan}▸${ANSI.reset}` : ' ';

    if (row.kind === 'create') {
      const text = `+ Create new sub-agenda: "${row.title}"`;
      const clipped = truncate(text, maxTextWidth);
      lines.push(
        isSelected
          ? `${pointer} ${ANSI.inverse}${ANSI.green}${clipped}${ANSI.reset}`
          : `${pointer} ${ANSI.green}${ANSI.bold}${clipped}${ANSI.reset}`,
      );
      continue;
    }

    const c = row.candidate;
    const statusMark = c.task.status === 'done' ? '[✓]' : '[○]';
    const badge = c.inCurrentAgenda
      ? '[Here]'
      : c.inAgenda
        ? '[Agenda]'
        : c.inLater
          ? '[Later]'
          : c.inTriage
            ? '[Triage]'
            : '[Vault]';
    const rawText = `${statusMark} ${c.task.title} ${badge}`;
    const clipped = truncate(rawText, maxTextWidth);
    if (isSelected) {
      lines.push(`${pointer} ${ANSI.inverse}${ANSI.cyan}${clipped}${ANSI.reset}`);
    } else if (c.task.status === 'done') {
      lines.push(`${pointer} ${ANSI.dim}${ANSI.gray}${clipped}${ANSI.reset}`);
    } else {
      lines.push(`${pointer} ${clipped}`);
    }
  }

  if (window.hiddenBelow > 0) {
    lines.push(`${ANSI.gray}${truncate(`  ▼ ${window.hiddenBelow} more below`, cols)}${ANSI.reset}`);
  }

  return lines;
}

function getGroupTasksPromptView(
  state: EngineState,
  ui: TuiUiState,
): GroupTasksPickerView | null {
  if (ui.inputMode.kind !== 'group-tasks') {
    return null;
  }
  return resolveGroupTasksPickerView(state, ui.inputMode);
}

function getLoadFilePromptView(ui: TuiUiState): LoadFilePickerView | null {
  if (ui.inputMode.kind !== 'load-file') {
    return null;
  }
  return resolveLoadFilePickerView(ui.inputMode);
}

function renderPrompt(
  state: EngineState,
  ui: TuiUiState,
  slots: readonly TimelineSlot[],
  cols: number,
  appendView: AppendPickerView | null,
  loadFileView: LoadFilePickerView | null,
  groupView: GroupTasksPickerView | null,
): string | null {
  const mode = ui.inputMode;
  if (mode.kind === 'none') {
    return null;
  }
  if (mode.kind === 'confirm-quit') {
    const full = `${ANSI.yellow}${ANSI.bold}Quit Stream & Stones?${ANSI.reset} [y/N]  ${ANSI.gray}(y: quit · n/Esc: cancel)${ANSI.reset}`;
    if (visibleLength(full) <= cols) {
      return full;
    }
    const short = `${ANSI.yellow}${ANSI.bold}Quit Stream & Stones?${ANSI.reset} [y/N]`;
    if (visibleLength(short) <= cols) {
      return short;
    }
    return `${ANSI.yellow}${ANSI.bold}${truncate('Quit? [y/N]', cols)}${ANSI.reset}`;
  }
  if (mode.kind === 'search') {
    return formatBoundedInputPrompt(
      `${ANSI.yellow}/${ANSI.reset}`,
      mode.buffer,
      mode.cursor,
      '(Enter: jump · Esc: cancel)',
      cols,
    );
  }
  if (mode.kind === 'append') {
    const candidates = appendView?.candidates ?? [];
    const selectedIdx = appendView?.selectedIndex ?? 0;
    const q = sanitizeTerminalText(mode.buffer).trim();
    let suffix = '(Enter: save · ^w/^u: edit · Esc: cancel)';
    if (q.length > 0) {
      const chosenCandidate = selectedIdx > 0 ? candidates[selectedIdx - 1] : undefined;
      if (chosenCandidate?.kind === 'external') {
        const em = chosenCandidate.match;
        const folderLabel = truncate(sanitizeTerminalText(em.folder || 'Vault'), 16);
        suffix = `(Add note: "${truncate(sanitizeTerminalText(em.stem), 20)}" [Note] <${folderLabel}> · Enter: add · ↓/↑: choose)`;
      } else if (chosenCandidate?.kind === 'task') {
        const chosen = chosenCandidate.match;
        const statusMark = chosen.task.status === 'done' ? '[✓]' : '[○]';
        const qLabel = chosen.inAgenda
          ? 'Agenda'
          : chosen.inTriage
            ? 'Triage'
            : chosen.inLater
              ? 'Later'
              : chosen.task.externalPath
                ? 'Note'
                : 'Vault';
        suffix = `(Re-add: "${truncate(sanitizeTerminalText(chosen.task.title), 20)}" ${statusMark} <${qLabel}> · Enter: re-add · ↓/↑: choose)`;
      } else if (candidates.length > 0) {
        suffix = `(Create new · ${candidates.length} match(es) · ↓/↑: choose match · Enter: save)`;
      }
    }
    return formatBoundedInputPrompt(
      `${ANSI.cyan}${mode.promptLabel}:${ANSI.reset} `,
      mode.buffer,
      mode.cursor,
      suffix,
      cols,
    );
  }
  if (mode.kind === 'materialize') {
    const liveGhost = slots.find(
      (slot) =>
        slot.kind === 'ghost' &&
        slot.beforeStoneTaskId === mode.ghost.beforeStoneTaskId &&
        slot.beforeLiquidTaskId === mode.ghost.beforeLiquidTaskId,
    );
    const prefix =
      liveGhost?.kind === 'ghost'
        ? `${ANSI.yellow}Fill ${formatDuration(liveGhost.durationMinutes)} gap:${ANSI.reset} `
        : `${ANSI.yellow}Gap closed — add task:${ANSI.reset} `;
    return formatBoundedInputPrompt(
      prefix,
      mode.buffer,
      mode.cursor,
      '(Enter: create · Esc: cancel)',
      cols,
    );
  }
  if (mode.kind === 'rename') {
    return formatBoundedInputPrompt(
      `${ANSI.cyan}Rename:${ANSI.reset} `,
      mode.buffer,
      mode.cursor,
      '(Enter: save · ^w/^u: edit · Esc: cancel)',
      cols,
    );
  }
  if (mode.kind === 'export-agenda') {
    return formatBoundedInputPrompt(
      `${ANSI.green}Export Agenda (.md):${ANSI.reset} `,
      mode.buffer,
      mode.cursor,
      '(Enter: export · Esc: cancel)',
      cols,
    );
  }
  if (mode.kind === 'load-file') {
    const targetLabel = mode.targetPhase === 'triage' ? 'Triage' : 'Agenda';
    let hint = '(Enter: load · ^t: tree · Esc: cancel)';
    if (loadFileView?.activeKind === 'tree') {
      hint = '(type to filter · ^t: fuzzy · Enter: open/load)';
    } else if (loadFileView?.activeKind === 'path') {
      hint = '(↓/↑: choose · Tab: complete · Enter: open/load)';
    } else if (loadFileView && loadFileView.totalCount > 0) {
      hint = '(↓/↑: choose · Tab: fill · ^t: tree · Enter: load)';
    }
    return formatBoundedInputPrompt(
      `${ANSI.cyan}Load file → ${targetLabel}:${ANSI.reset} `,
      mode.buffer,
      mode.cursor,
      hint,
      cols,
    );
  }
  if (mode.kind === 'group-tasks') {
    const chosen = groupView?.rows[groupView.selectedIndex];
    const hint =
      chosen?.kind === 'create'
        ? '(Enter: create group · ↓/↑: pick existing · Esc: cancel)'
        : '(Enter: group · type to filter/create · ↓/↑: choose · Esc: cancel)';
    return formatBoundedInputPrompt(
      `${ANSI.cyan}Group into:${ANSI.reset} `,
      mode.buffer,
      mode.cursor,
      hint,
      cols,
    );
  }
  if (mode.kind === 'triage-finish') {
    const baseCount = mode.baselineNowIds.length;
    const newCount = mode.newNowIds.length;
    const safeSource = mode.sourceLabel ? sanitizeTerminalText(mode.sourceLabel) : undefined;
    const full = safeSource
      ? `Agenda has ${baseCount} task(s). [R]eplace (timestamped snapshot), [N]o-export replace, or [A]ppend ${newCount} from "${safeSource}"? (r/n/a):`
      : `Agenda has ${baseCount} task(s). [R]eplace (timestamped snapshot), [N]o-export replace, or [A]ppend ${newCount}? (r/n/a):`;
    const compact = `Agenda (${baseCount}): [R]eplace [N]o-exp [A]ppend ${newCount}?`;
    const chosen = stringDisplayWidth(full) <= cols ? full : truncate(compact, cols);
    return `${ANSI.yellow}${chosen}${ANSI.reset}`;
  }
  const compactAnchor = cols < 54;
  const anchorLabel = compactAnchor ? 'Stone (HH:MM) "' : 'Stone time (HH:MM) for "';
  const anchorFixedLen = anchorLabel.length + 3; // closing `": `
  const maxAnchorTitleCols = Math.max(
    4,
    Math.min(Math.floor(cols * 0.35), cols - anchorFixedLen - 10),
  );
  const clippedTitle = truncate(sanitizeTerminalText(mode.taskTitle), maxAnchorTitleCols);
  return formatBoundedInputPrompt(
    `${ANSI.magenta}${anchorLabel}${clippedTitle}":${ANSI.reset} `,
    mode.buffer,
    mode.cursor,
    '(Enter: set · Esc: cancel)',
    cols,
  );
}

function renderFooter(
  state: EngineState,
  ui: TuiUiState,
  slots: readonly TimelineSlot[],
  cols: number,
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
  precomputedLoadFileView?: LoadFilePickerView | null,
  precomputedGroupView?: GroupTasksPickerView | null,
): string[] {
  const lines: string[] = [horizontalRule(cols)];
  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(keybindings, action, maxSpecs);
  const navPair = `${k('nav.down')}/${k('nav.up')}`;
  const movePair = `${k('task.reorderDown')}/${k('task.reorderUp')}`;
  const durPair = `${k('task.durationUp')}/${k('task.durationDown')}`;
  const openSubSpecs = keybindings['task.openSubAgenda'];
  const preferredSubSpec = openSubSpecs[Math.min(1, openSubSpecs.length - 1)] ?? openSubSpecs[0];
  const subOpenKey = preferredSubSpec ? formatKeySpecCompact(preferredSubSpec) : k('task.openSubAgenda');
  const subBackKey = k('subAgenda.back');

  const appendView = getAppendPromptView(state, ui);
  const loadFileView =
    precomputedLoadFileView !== undefined ? precomputedLoadFileView : getLoadFilePromptView(ui);
  const groupView =
    precomputedGroupView !== undefined ? precomputedGroupView : getGroupTasksPromptView(state, ui);
  const prompt = renderPrompt(state, ui, slots, cols, appendView, loadFileView, groupView);
  if (prompt) {
    lines.push(prompt);
  } else if (ui.statusMessage) {
    const color = ui.statusTone === 'error' ? ANSI.red : ANSI.green;
    for (const wrappedLine of wrapSelectedAgendaLine('', ui.statusMessage, cols, 6)) {
      lines.push(`${color}${wrappedLine}${ANSI.reset}`);
    }
  } else {
    lines.push('');
  }

  let hints: string;
  if (ui.inputMode.kind === 'triage-finish') {
    const undoLabel = ui.inputMode.sourceLabel ? 'undo load' : 'undo triage';
    hints = `r: replace (snapshot) · n: no export · a/Enter: append · ${k('history.undo')}: ${undoLabel}`;
  } else if (ui.inputMode.kind === 'confirm-quit') {
    hints = 'y: quit · n/Esc: cancel · ^c: immediate quit';
  } else if (ui.inputMode.kind === 'group-tasks') {
    const pos =
      groupView && groupView.totalCount > 0
        ? `[${groupView.selectedIndex + 1}/${groupView.totalCount}] `
        : '';
    hints = `${pos}↓/↑: pick · type to filter/create · Enter: group · Esc: cancel`;
  } else if (ui.inputMode.kind === 'load-file') {
    if (loadFileView?.activeKind === 'tree') {
      const pos =
        loadFileView.totalCount > 0
          ? `[${loadFileView.selectedIndex + 1}/${loadFileView.totalCount}] `
          : '';
      hints = `${pos}↓/↑: nav · →/Enter: open · ←: up · Tab: fill · ^t: fuzzy · Esc: cancel`;
    } else if (loadFileView?.activeKind === 'path') {
      const pos =
        loadFileView.totalCount > 0
          ? `[${loadFileView.selectedIndex + 1}/${loadFileView.totalCount}] `
          : '';
      hints = `${pos}↓/↑: pick · Tab: complete · Enter: open · ^t: tree · Esc: cancel`;
    } else if (loadFileView && loadFileView.totalCount > 0) {
      hints = `[${loadFileView.selectedIndex + 1}/${loadFileView.totalCount}] ↓/↑: pick · Tab: fill · ^t: tree · Enter: load · Esc: cancel`;
    } else {
      hints = 'Type .md path · ^t: folder tree · Enter: load · Esc: cancel';
    }
  } else if (ui.inputMode.kind === 'append') {
    const q = sanitizeTerminalText(ui.inputMode.buffer).trim();
    const candidates = appendView?.candidates ?? [];
    const selectedIdx = appendView?.selectedIndex ?? 0;
    const totalChoices = appendView?.totalChoices ?? 0;
    if (candidates.length > 0) {
      const chosenCandidate = selectedIdx > 0 ? candidates[selectedIdx - 1] : undefined;
      const posPrefix = `[${selectedIdx + 1}/${totalChoices}] `;
      const ctrlSuffix = ' · ↓/↑: pick · Enter: ok · Esc: cancel';
      const maxLabelCols = Math.max(
        10,
        cols - stringDisplayWidth(posPrefix) - stringDisplayWidth(ctrlSuffix),
      );
      let rawChoice: string;
      if (chosenCandidate?.kind === 'external') {
        const em = chosenCandidate.match;
        const folderLabel = sanitizeTerminalText(em.folder || 'Vault');
        rawChoice = `Add [Note]: "${sanitizeTerminalText(em.stem)}" <${folderLabel}>`;
      } else if (chosenCandidate?.kind === 'task') {
        rawChoice = `Re-add: "${sanitizeTerminalText(chosenCandidate.match.task.title)}" (${chosenCandidate.match.task.status})`;
      } else {
        rawChoice = `Create new: "${q}"`;
      }
      hints = `${posPrefix}${truncate(rawChoice, maxLabelCols)}${ctrlSuffix}`;
    } else {
      hints = 'Enter: create · ^w/^u: edit · Esc: cancel';
    }
  } else if (ui.showLater) {
    hints = ui.searchQuery
      ? `/${ui.searchQuery} · ${k('view.searchNext')}/${k('view.searchPrev')}: next · ${k('task.promote')}: now · ${k('agenda.remove')}: remove · ${k('task.done')}: done · Esc: clear`
      : cols >= 90
        ? `${navPair}: nav · ${k('task.promote')}: now · ${durPair}: dur · ${k('task.done')}: done · ${k('agenda.remove')}: remove · ${k('task.rename')}: rename · ${k('view.search')}: find · ${k('drawer.later')}/Esc: back`
        : `${navPair}: nav · ${k('task.promote')}: now · ${durPair}: dur · ${k('task.done')}: done · ${k('agenda.remove')}: remove · ${k('task.rename')}: rename · ${k('drawer.later')}/Esc: back`;
  } else if (state.phase === 'dump') {
    hints = ui.dumpEditing
      ? `Enter: capture · Esc: normal (${k('phase.triage')}/${k('phase.agenda')}) · ${k('phase.next')}/${k('phase.prev')}: phase · Alt+1-3: jump`
      : `i: type · ${k('phase.triage')}: triage · ${k('phase.agenda')}: agenda · ${k('phase.next')}: next · ${k('drawer.later')}: later · ${k('overlay.help')}: keys · ${k('app.quit')}: quit`;
  } else if (state.phase === 'triage') {
    hints = `${k('triage.later')}: later · ${k('triage.now')}: now · ${durPair}: dur · ${k('task.done')}: done · ${k('triage.acceptAll')}: all · ${k('task.quickAdd')}: add · ${k('task.rename')}: rename · ${k('overlay.help')}: keys`;
  } else {
    const selected = slots[ui.selectedIndex];
    const doneLabel = selected?.kind === 'task' && selected.task.status === 'done' ? 'todo' : 'done';
    if (ui.searchQuery) {
      const openOrFillKey =
        selected?.kind === 'ghost' ? k('ghost.materialize') : k('task.openEdit');
      const openOrFillLabel = selected?.kind === 'ghost' ? 'fill' : 'open';
      hints = `/${ui.searchQuery} · ${k('view.searchNext')}/${k('view.searchPrev')}: match · Esc: clear · ${openOrFillKey}: ${openOrFillLabel} · ${k('overlay.help')}: keys`;
    } else if (ui.arrangeMode) {
      const markKey = k('agenda.toggleSelect');
      const groupKey = k('task.group');
      const elevKey = k('task.elevate');
      const topKey = k('task.elevateToRoot');
      if (ui.selectedTaskIds.length > 0) {
        hints = ui.subAgendaStack.length > 0
          ? `[ARRANGE · ${ui.selectedTaskIds.length}] ${navPair}: target · Enter/→: group · ←/${elevKey}: up · ${topKey}: top · Esc: clear`
          : `[ARRANGE · ${ui.selectedTaskIds.length}] ${navPair}: target · Enter/→: group · ${groupKey}: pick · Esc: clear`;
      } else {
        hints = ui.subAgendaStack.length > 0
          ? `[ARRANGE] ${navPair}: move · →: nest · ${markKey}: mark · ←/${elevKey}: up · ${topKey}: top · ${k('agenda.toggleArrangeMode')}/Esc: done`
          : `[ARRANGE] ${navPair}: move · →: nest · ${markKey}: mark · ${groupKey}: group · ${elevKey}: ungroup · ${k('agenda.toggleArrangeMode')}/Esc: done`;
      }
    } else if (selected?.kind === 'ghost') {
      hints = `${k('ghost.materialize', 2)}: fill gap · ${navPair}: nav · ${k('view.search')}: find · ${k('task.quickAdd')}: add · ${k('history.undo')}: undo · ${k('overlay.help')}: keys · ${k('app.quit')}: quit`;
    } else if (selected?.kind === 'task' && selected.anchored) {
      hints = ui.subAgendaStack.length > 0
        ? `${navPair}: nav · ${durPair}: dur · ${k('task.setStoneTime')}: time · ${subOpenKey}: sub · ${subBackKey}: back · ${k('task.openEdit')}: edit · ${k('task.done')}: ${doneLabel} · ${k('overlay.help')}: keys`
        : `${navPair}: nav · ${durPair}: dur · ${k('task.setStoneTime')}: time · ${k('task.toggleStone')}: liquid · ${subOpenKey}: sub · ${k('task.openEdit')}: edit · ${k('task.done')}: ${doneLabel} · ${k('overlay.help')}: keys`;
    } else if (cols >= 84) {
      hints = ui.subAgendaStack.length > 0
        ? `${navPair}: nav · ${movePair}: move · ${k('task.quickAdd')}: sub · ${subOpenKey}: open sub · ${subBackKey}: back · ${k('task.openEdit')}: edit · ${k('task.done')}: ${doneLabel} · ${k('overlay.help')}: keys`
        : `${navPair}: nav · ${movePair}: move · ${durPair}: dur · ${k('task.toggleStone')}: stone · ${subOpenKey}: sub · ${k('task.openEdit')}: edit · ${k('task.done')}: ${doneLabel} · ${k('overlay.help')}: keys`;
    } else {
      hints = ui.subAgendaStack.length > 0
        ? `${navPair}: nav · ${movePair}: move · ${k('task.quickAdd')}: sub · ${subOpenKey}: sub · ${subBackKey}: back · ${k('task.done')}: ${doneLabel} · ${k('overlay.help')}: keys`
        : `${navPair}: nav · ${movePair}: move · ${durPair}: dur · ${k('task.toggleStone')}: stone · ${subOpenKey}: sub · ${k('task.done')}: ${doneLabel} · ${k('overlay.help')}: keys`;
    }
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
  keybindings: KeybindingMap = DEFAULT_KEYBINDINGS,
  timeOptions?: TimeFormatOptions,
): string {
  clampUiSelection(ui, state, slots);
  ui.helpScrollOffset = Number.isFinite(ui.helpScrollOffset)
    ? Math.max(0, Math.floor(ui.helpScrollOffset))
    : 0;
  const cols = Number.isFinite(viewport.cols) ? Math.max(20, Math.floor(viewport.cols)) : 100;
  const totalRows = Number.isFinite(viewport.rows) ? Math.max(1, Math.floor(viewport.rows)) : 30;

  const loadFileView = getLoadFilePromptView(ui);
  const groupView = getGroupTasksPromptView(state, ui);
  const header = renderHeader(state, ui, now, canUndo, canRedo, cols, keybindings, timeOptions);
  const footer = renderFooter(
    state,
    ui,
    slots,
    cols,
    keybindings,
    loadFileView,
    groupView,
  );
  const bodyBudget = Math.max(0, totalRows - header.length - footer.length);

  let body: string[];
  if (bodyBudget === 0) {
    body = [];
  } else if (ui.showHelp) {
    body = renderHelpOverlay(cols, bodyBudget, ui, keybindings);
  } else if (ui.inputMode.kind === 'load-file') {
    body = renderLoadFileOverlay(ui.inputMode, cols, bodyBudget, loadFileView);
  } else if (ui.inputMode.kind === 'group-tasks') {
    body = renderGroupTasksOverlay(state, ui.inputMode, cols, bodyBudget, groupView);
  } else if (ui.showLater) {
    body = renderLaterDrawer(state, ui, cols, bodyBudget, timeOptions);
  } else if (state.phase === 'dump') {
    body = renderDumpPhase(state, ui, cols, bodyBudget, keybindings);
  } else if (state.phase === 'triage') {
    body = renderTriagePhase(state, ui, cols, bodyBudget, keybindings, timeOptions);
  } else {
    body = renderAgendaPhase(state, ui, slots, cols, bodyBudget, keybindings, timeOptions);
  }

  const clippedBody = body.slice(0, bodyBudget);
  while (clippedBody.length < bodyBudget) {
    clippedBody.push('');
  }

  const allLines = [...header, ...clippedBody, ...footer];
  const boundedLines = (allLines.length > totalRows ? allLines.slice(0, totalRows) : allLines).map(
    (line) => {
      const plain = stripAnsi(line);
      if (/[\x00-\x1f\x7f-\x9f]/.test(plain)) {
        return truncate(sanitizeTerminalText(plain), cols);
      }
      return stringDisplayWidth(plain) <= cols ? line : truncate(plain, cols);
    },
  );
  return boundedLines.join('\n');
}
