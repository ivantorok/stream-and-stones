import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  ALL_CONTROL_ACTION_IDS,
  buildVaultPathIndex,
  buildVisibleFileTreeRows,
  createTranslator,
  formatActionKeyLabel,
  formatLinkFileLoadStatus,
  backspaceAtCursor,
  buildAgendaExportFilename,
  clampCursor,
  cycleWorkflowPhase,
  DEFAULT_CORE_SETTINGS,
  deleteAtCursor,
  deleteToLineEnd,
  deleteToLineStart,
  deleteWordAfterCursor,
  deleteWordBeforeCursor,
  findLaterSearchMatches,
  findTimelineSearchMatches,
  formatDuration,
  formatQuickAddStatus,
  getLiquidReorderTargetIndex,
  getSubAgendaLiquidReorderSteps,
  insertAtCursor,
  isExternalTask,
  isPinnedDoneTask,
  isReservedWorkspaceFilename,
  matchesControlAction,
  moveCursorWordLeft,
  moveCursorWordRight,
  parseTimestampInTimeZone,
  resolveContextualQuickAdd,
  resolveNextSearchMatchIndex,
  sanitizeCoreSettings,
  sortMarkdownFileCandidates,
  splitPathPrefixQuery,
  stepCursorLeft,
  stepCursorRight,
  type ControlActionId,
  type CoreSettings,
  type Translator,
  type DirectoryEntry,
  type EngineState,
  type KeybindingMap,
  type LocaleCode,
  type MarkdownFileCandidate,
  type NormalizedKeyInput,
  type TaskNode,
  type TaskSlot,
  type TextCursorState,
  type TimeFormatOptions,
  type TimelineSlot,
  type TimeZoneId,
  type VaultPathIndexEntry,
  type WorkflowPhase,
} from '../core/index.js';
import {
  detectObsidianVaultRoot,
  type ListExternalQuickAddPathsOptions,
  type ListMarkdownFilesOptions,
  type PersistentEngine,
} from '../adapters/index.js';
import {
  clampUiSelection,
  createInitialUiState,
  getActiveLaterTaskIds,
  resetTimelineSelection,
  resolveAppendPickerView,
  resolveGroupTasksPickerView,
  resolveLoadFilePickerView,
  selectTimelineSlot,
  type LoadFileInputMode,
  type TuiUiState,
} from './model.js';
import {
  expandHomePath,
  formatCrossPlatformDirLabel,
  isCrossPlatformAbsolutePath,
} from './platform.js';
import { floorToMinute, formatHHMM, parseDueInput } from './time.js';

export interface KeyEvent {
  name?: string;
  sequence?: string;
  ctrl?: boolean;
  shift?: boolean;
  meta?: boolean;
}

export interface TuiControllerOptions {
  readonly settings?: Partial<CoreSettings>;
  /** Override base directory used to resolve vault-relative external note paths (defaults to detected Obsidian vault root or workspaceDir). */
  readonly externalBaseDir?: string;
  readonly onOpenTaskFile?: (filePath: string) => void | Promise<void>;
  readonly onReadMarkdownFile?: (filePath: string) => Promise<{ resolvedPath: string; content: string }>;
  readonly onWriteMarkdownFile?: (filePath: string, content: string) => Promise<string>;
  readonly onListMarkdownFiles?: () => Promise<readonly (string | MarkdownFileCandidate)[]>;
  readonly onListDirectoryEntries?: (
    dirPath: string,
    relativePrefix?: string,
  ) => Promise<readonly DirectoryEntry[]>;
  readonly onGetExternalVaultIndex?: () =>
    | Promise<readonly VaultPathIndexEntry[]>
    | readonly VaultPathIndexEntry[];
}

const TUI_NAMED_KEY_MAP: Readonly<Record<string, string>> = {
  return: 'Enter',
  enter: 'Enter',
  escape: 'Escape',
  tab: 'Tab',
  space: 'Space',
  backspace: 'Backspace',
  delete: 'Delete',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
  f1: 'F1',
  f2: 'F2',
  f3: 'F3',
  f4: 'F4',
  f5: 'F5',
  f6: 'F6',
  f7: 'F7',
  f8: 'F8',
  f9: 'F9',
  f10: 'F10',
  f11: 'F11',
  f12: 'F12',
};

const ANSI_SEQUENCE_KEY_MAP: Readonly<Record<string, { readonly name: string; readonly ctrl?: boolean; readonly shift?: boolean; readonly meta?: boolean }>> = {
  '\x1b[Z': { name: 'tab', shift: true },
  '\x1b\x7f': { name: 'backspace', meta: true },
  '\x1b\x08': { name: 'backspace', meta: true },
  // Arrows (normal & application mode)
  '\x1b[A': { name: 'up' },
  '\x1b[B': { name: 'down' },
  '\x1b[C': { name: 'right' },
  '\x1b[D': { name: 'left' },
  '\x1bOA': { name: 'up' },
  '\x1bOB': { name: 'down' },
  '\x1bOC': { name: 'right' },
  '\x1bOD': { name: 'left' },
  // rxvt / PuTTY Ctrl+Arrows
  '\x1bOa': { name: 'up', ctrl: true },
  '\x1bOb': { name: 'down', ctrl: true },
  '\x1bOc': { name: 'right', ctrl: true },
  '\x1bOd': { name: 'left', ctrl: true },
  '\x1b[5A': { name: 'up', ctrl: true },
  '\x1b[5B': { name: 'down', ctrl: true },
  '\x1b[5C': { name: 'right', ctrl: true },
  '\x1b[5D': { name: 'left', ctrl: true },
  // Home / End / Delete / PageUp / PageDown across xterm, rxvt, VT, macOS Terminal.app, ConPTY
  '\x1b[H': { name: 'home' },
  '\x1b[F': { name: 'end' },
  '\x1bOH': { name: 'home' },
  '\x1bOF': { name: 'end' },
  '\x1b[1~': { name: 'home' },
  '\x1b[4~': { name: 'end' },
  '\x1b[7~': { name: 'home' },
  '\x1b[8~': { name: 'end' },
  '\x1b[3~': { name: 'delete' },
  '\x1b[5~': { name: 'pageup' },
  '\x1b[6~': { name: 'pagedown' },
  // Function keys F1-F12 across xterm, Linux console, rxvt, macOS, Windows Terminal / ConPTY
  '\x1bOP': { name: 'f1' },
  '\x1bOQ': { name: 'f2' },
  '\x1bOR': { name: 'f3' },
  '\x1bOS': { name: 'f4' },
  '\x1b[P': { name: 'f1' },
  '\x1b[Q': { name: 'f2' },
  '\x1b[R': { name: 'f3' },
  '\x1b[S': { name: 'f4' },
  '\x1b[[A': { name: 'f1' },
  '\x1b[[B': { name: 'f2' },
  '\x1b[[C': { name: 'f3' },
  '\x1b[[D': { name: 'f4' },
  '\x1b[[E': { name: 'f5' },
  '\x1b[11~': { name: 'f1' },
  '\x1b[12~': { name: 'f2' },
  '\x1b[13~': { name: 'f3' },
  '\x1b[14~': { name: 'f4' },
  '\x1b[15~': { name: 'f5' },
  '\x1b[17~': { name: 'f6' },
  '\x1b[18~': { name: 'f7' },
  '\x1b[19~': { name: 'f8' },
  '\x1b[20~': { name: 'f9' },
  '\x1b[21~': { name: 'f10' },
  '\x1b[23~': { name: 'f11' },
  '\x1b[24~': { name: 'f12' },
};

const CSI_TILDE_KEY_MAP: Readonly<Record<string, string>> = {
  '1': 'home',
  '3': 'delete',
  '4': 'end',
  '5': 'pageup',
  '6': 'pagedown',
  '7': 'home',
  '8': 'end',
  '11': 'f1',
  '12': 'f2',
  '13': 'f3',
  '14': 'f4',
  '15': 'f5',
  '17': 'f6',
  '18': 'f7',
  '19': 'f8',
  '20': 'f9',
  '21': 'f10',
  '23': 'f11',
  '24': 'f12',
};

const CSI_FINAL_KEY_MAP: Readonly<Record<string, string>> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  P: 'f1',
  Q: 'f2',
  R: 'f3',
  S: 'f4',
};

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function getOwnTask(state: EngineState, taskId: string): TaskNode | undefined {
  return hasOwn(state.tasks, taskId) ? state.tasks[taskId] : undefined;
}

function decodeXtermModifierBits(mod: number): {
  readonly shift: boolean;
  readonly meta: boolean;
  readonly ctrl: boolean;
} {
  const safeMod = Number.isSafeInteger(mod) ? mod : 1;
  const bits = Math.max(0, safeMod - 1);
  return {
    shift: Boolean(bits & 1),
    meta: Boolean((bits & 2) || (bits & 8)),
    ctrl: Boolean(bits & 4),
  };
}

function decodeAnsiSequence(seq: string): KeyEvent | null {
  const exact = hasOwn(ANSI_SEQUENCE_KEY_MAP, seq) ? ANSI_SEQUENCE_KEY_MAP[seq] : undefined;
  if (exact) {
    return {
      name: exact.name,
      sequence: seq,
      ctrl: Boolean(exact.ctrl),
      shift: Boolean(exact.shift),
      meta: Boolean(exact.meta),
    };
  }

  // CSI u / Kitty keyboard protocol: \x1b[<codepoint>(;<mod>(:<eventType>)?)?u
  const csiUMatch = /^\x1b\[(\d+)(?:;(\d+)(?::(\d+))?)?u$/.exec(seq);
  if (csiUMatch) {
    const eventType = csiUMatch[3] ? Number.parseInt(csiUMatch[3], 10) : 1;
    if (eventType === 3) {
      // Key release event: ignore cleanly
      return { name: undefined, sequence: undefined, ctrl: false, shift: false, meta: false };
    }
    const codepoint = Number.parseInt(csiUMatch[1]!, 10);
    const mod = csiUMatch[2] ? Number.parseInt(csiUMatch[2], 10) : 1;
    const mods = decodeXtermModifierBits(mod);
    if (codepoint === 9) {
      return { name: 'tab', sequence: seq, ...mods };
    }
    if (codepoint === 13) {
      return { name: 'return', sequence: seq, ...mods };
    }
    if (codepoint === 27) {
      return { name: 'escape', sequence: seq, ...mods };
    }
    if (codepoint === 32) {
      return { name: 'space', sequence: ' ', ...mods };
    }
    if (codepoint === 8 || codepoint === 127) {
      return { name: 'backspace', sequence: seq, ...mods };
    }
    if (codepoint >= 33 && codepoint <= 126) {
      const ch = String.fromCharCode(codepoint);
      const lower = ch.toLowerCase();
      return {
        name: lower,
        sequence: mods.ctrl || mods.meta ? seq : mods.shift ? ch.toUpperCase() : ch,
        ...mods,
      };
    }
  }

  // xterm modified CSI arrows/Home/End/F1-F4: \x1b[1;<mod><final>
  const csiFinalMatch = /^\x1b\[1;(\d+)([ABCDHFPQRS])$/.exec(seq);
  if (csiFinalMatch) {
    const finalKey = csiFinalMatch[2]!;
    const keyName = hasOwn(CSI_FINAL_KEY_MAP, finalKey) ? CSI_FINAL_KEY_MAP[finalKey] : undefined;
    if (keyName) {
      const mods = decodeXtermModifierBits(Number.parseInt(csiFinalMatch[1]!, 10));
      return { name: keyName, sequence: seq, ...mods };
    }
  }

  // xterm modified CSI tilde keys (Delete, PageUp/Down, Home/End, F1-F12): \x1b[<code>;<mod>~
  const csiTildeMatch = /^\x1b\[(\d+);(\d+)~$/.exec(seq);
  if (csiTildeMatch) {
    const codeKey = csiTildeMatch[1]!;
    const keyName = hasOwn(CSI_TILDE_KEY_MAP, codeKey) ? CSI_TILDE_KEY_MAP[codeKey] : undefined;
    if (keyName) {
      const mods = decodeXtermModifierBits(Number.parseInt(csiTildeMatch[2]!, 10));
      return { name: keyName, sequence: seq, ...mods };
    }
  }

  return null;
}

/**
 * Canonicalizes raw Node `readline` keypress events across Linux, macOS (Terminal.app / iTerm2 /
 * Option-as-Meta), and Windows (Windows Terminal / ConPTY / PowerShell / cmd.exe / WSL),
 * including CSI u sequences (`\x1b[9;2u`, `\x1b[127;5u`, `\x1b[49;3u`), double-ESC Option+Arrow
 * sequences (`\x1b\x1b[D`), and Node's literal `'undefined'` key name for unknown escape sequences.
 */
export function canonicalizeTuiKeyEvent(key: KeyEvent): KeyEvent {
  const cleanName = key.name && key.name !== 'undefined' ? key.name : undefined;
  const seq = key.sequence;

  // Double-ESC sequences (\x1b\x1b[D, \x1b\x1b[C, etc.): macOS Terminal.app / tmux Option+Key
  if (seq && seq.startsWith('\x1b\x1b') && seq.length > 2) {
    const inner = decodeAnsiSequence(seq.slice(1));
    if (inner && inner.name === undefined && inner.sequence === undefined) {
      return inner;
    }
    return {
      name: cleanName ?? inner?.name,
      sequence: seq,
      ctrl: Boolean(key.ctrl || inner?.ctrl),
      shift: Boolean(key.shift || inner?.shift),
      meta: true,
    };
  }

  if (seq) {
    const decoded = decodeAnsiSequence(seq);
    if (decoded) {
      // CSI u key-release no-op must never inherit a raw key name or modifier flags
      if (decoded.name === undefined && decoded.sequence === undefined) {
        return decoded;
      }
      return {
        name: cleanName ?? decoded.name,
        sequence: decoded.sequence,
        ctrl: Boolean(key.ctrl || decoded.ctrl),
        shift: Boolean(key.shift || decoded.shift),
        meta: Boolean(key.meta || decoded.meta),
      };
    }

    // ESC + single printable ASCII (e.g. \x1b1, \x1bb, \x1bf, \x1bd)
    if (seq.length === 2 && seq.charCodeAt(0) === 0x1b) {
      const code = seq.charCodeAt(1);
      if (code >= 0x20 && code <= 0x7e) {
        const ch = seq[1]!;
        const isUpperAlpha = ch >= 'A' && ch <= 'Z';
        return {
          name: cleanName ?? (ch === ' ' ? 'space' : ch.toLowerCase()),
          sequence: seq,
          ctrl: Boolean(key.ctrl),
          shift: Boolean(key.shift || isUpperAlpha),
          meta: true,
        };
      }
    }
  }

  if (cleanName !== key.name) {
    return {
      ...key,
      name: cleanName,
    };
  }

  return key;
}

export function normalizeTuiKeyEvent(rawKey: KeyEvent): NormalizedKeyInput {
  if (rawKey.sequence === '\x1b[Z') {
    return { key: 'Tab', shift: true };
  }
  const key = canonicalizeTuiKeyEvent(rawKey);
  const lowerName = key.name ? key.name.toLowerCase() : undefined;
  const named =
    lowerName !== undefined && hasOwn(TUI_NAMED_KEY_MAP, lowerName)
      ? TUI_NAMED_KEY_MAP[lowerName]
      : undefined;
  if (named) {
    return {
      key: named,
      ctrl: Boolean(key.ctrl),
      alt: Boolean(key.meta),
      meta: false,
      shift: Boolean(key.shift),
    };
  }
  if (key.ctrl || key.meta) {
    let rawKeyName = key.name ?? key.sequence ?? '';
    if (key.meta && !key.name && rawKeyName.startsWith('\x1b') && rawKeyName.length > 1) {
      rawKeyName = rawKeyName.slice(1);
    }
    return {
      key: rawKeyName === ' ' ? 'Space' : rawKeyName,
      ctrl: Boolean(key.ctrl),
      alt: Boolean(key.meta),
      meta: false,
      shift: Boolean(key.shift),
    };
  }
  const seq = key.sequence ?? key.name ?? '';
  return {
    key: seq === ' ' ? 'Space' : seq,
    ctrl: false,
    alt: false,
    meta: false,
    shift: Boolean(key.shift),
  };
}

const HALF_PAGE_STEP = 10;

function sanitizeSingleLineInput(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '');
}

function isPrintableChar(key: KeyEvent): boolean {
  if (key.ctrl || key.meta) {
    return false;
  }
  const seq = key.sequence;
  if (!seq || seq.length === 0) {
    return false;
  }
  // Ignore leading C0 control characters (0x00 - 0x1F), DEL (0x7F), and C1 controls (0x80 - 0x9F)
  const code = seq.charCodeAt(0);
  if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
    return false;
  }
  return sanitizeSingleLineInput(seq).length > 0;
}

function getAltPhaseShortcut(key: KeyEvent): WorkflowPhase | null {
  if (key.ctrl) {
    return null;
  }
  const seq = key.sequence ?? '';
  if (seq === '\x1b1' || (key.meta && (key.name === '1' || seq === '1'))) {
    return 'dump';
  }
  if (seq === '\x1b2' || (key.meta && (key.name === '2' || seq === '2'))) {
    return 'triage';
  }
  if (seq === '\x1b3' || (key.meta && (key.name === '3' || seq === '3'))) {
    return 'agenda';
  }
  return null;
}

function applyTextEditKey(
  text: string,
  cursor: number,
  key: KeyEvent,
): TextCursorState | null {
  const pos = clampCursor(text, cursor);

  if (
    (key.ctrl && key.name === 'left') ||
    (key.meta && (key.name === 'b' || key.name === 'left')) ||
    key.sequence === '\x1bb'
  ) {
    return { text, cursor: moveCursorWordLeft(text, pos) };
  }
  if (
    (key.ctrl && key.name === 'right') ||
    (key.meta && (key.name === 'f' || key.name === 'right')) ||
    key.sequence === '\x1bf'
  ) {
    return { text, cursor: moveCursorWordRight(text, pos) };
  }
  if (key.name === 'left' && !key.ctrl && !key.meta) {
    return { text, cursor: stepCursorLeft(text, pos) };
  }
  if (key.name === 'right' && !key.ctrl && !key.meta) {
    return { text, cursor: stepCursorRight(text, pos) };
  }
  if (key.name === 'home' || (key.ctrl && key.name === 'a')) {
    return { text, cursor: 0 };
  }
  if (key.name === 'end' || (key.ctrl && key.name === 'e')) {
    return { text, cursor: text.length };
  }
  if (key.ctrl && key.name === 'u') {
    return deleteToLineStart(text, pos);
  }
  if (key.ctrl && key.name === 'k') {
    return deleteToLineEnd(text, pos);
  }
  if (
    (key.ctrl && key.name === 'w') ||
    ((key.meta || key.ctrl) && key.name === 'backspace') ||
    key.sequence === '\x1b\x7f' ||
    key.sequence === '\x1b\x08'
  ) {
    return deleteWordBeforeCursor(text, pos);
  }
  if (
    (key.meta && key.name === 'd') ||
    ((key.ctrl || key.meta) && key.name === 'delete') ||
    key.sequence === '\x1bd'
  ) {
    return deleteWordAfterCursor(text, pos);
  }
  if (key.name === 'backspace' || (key.ctrl && key.name === 'h')) {
    return backspaceAtCursor(text, pos);
  }
  if (key.name === 'delete') {
    return deleteAtCursor(text, pos);
  }
  if (isPrintableChar(key)) {
    const clean = sanitizeSingleLineInput(key.sequence!);
    return clean.length > 0 ? insertAtCursor(text, pos, clean) : null;
  }
  return null;
}

export class TuiController {
  public readonly ui: TuiUiState;
  public readonly settings: CoreSettings;
  private readonly keybindings: KeybindingMap;
  private readonly nowFn: () => Date;
  private readonly externalBaseDir: string;
  private readonly onOpenTaskFile?: (filePath: string) => void | Promise<void>;
  private readonly onReadMarkdownFile?: (
    filePath: string,
  ) => Promise<{ resolvedPath: string; content: string }>;
  private readonly onWriteMarkdownFile?: (filePath: string, content: string) => Promise<string>;
  private readonly onListMarkdownFiles?: () => Promise<readonly (string | MarkdownFileCandidate)[]>;
  private readonly onListDirectoryEntries?: (
    dirPath: string,
    relativePrefix?: string,
  ) => Promise<readonly DirectoryEntry[]>;
  private readonly onGetExternalVaultIndex?: () =>
    | Promise<readonly VaultPathIndexEntry[]>
    | readonly VaultPathIndexEntry[];
  private cachedTimeline: {
    readonly state: EngineState;
    readonly minuteMs: number;
    readonly subAgendaParentId: string | null;
    readonly timeZone: TimeZoneId;
    readonly locale: LocaleCode;
    readonly slots: TimelineSlot[];
  } | null = null;
  private triageBaselineNowIds: string[] | null = null;

  constructor(
    public readonly engine: PersistentEngine,
    workspaceDir: string,
    nowFn?: () => Date,
    options: TuiControllerOptions = {},
  ) {
    this.ui = createInitialUiState(workspaceDir);
    this.settings = sanitizeCoreSettings(options.settings, {
      ...DEFAULT_CORE_SETTINGS,
      homeFolder: workspaceDir,
      timeZone: engine.timeZone,
      locale: engine.locale,
    });
    if (options.settings?.timeZone !== undefined) {
      this.engine.setTimeZone(this.settings.timeZone);
    }
    if (options.settings?.locale !== undefined) {
      this.engine.setLocale(this.settings.locale);
    }
    this.keybindings = this.settings.keybindings;
    this.nowFn = nowFn ?? (() => new Date());
    if (nowFn && typeof (this.engine as { setNowFn?: unknown }).setNowFn === 'function') {
      this.engine.setNowFn(() => this.getSafeNowDate());
    }
    this.externalBaseDir = options.externalBaseDir
      ? resolve(expandHomePath(options.externalBaseDir))
      : (detectObsidianVaultRoot(workspaceDir) ?? resolve(expandHomePath(workspaceDir)));
    this.onOpenTaskFile = options.onOpenTaskFile;
    this.onReadMarkdownFile = options.onReadMarkdownFile;
    this.onWriteMarkdownFile = options.onWriteMarkdownFile;
    this.onListMarkdownFiles = options.onListMarkdownFiles;
    this.onListDirectoryEntries = options.onListDirectoryEntries;
    this.onGetExternalVaultIndex = options.onGetExternalVaultIndex;
  }

  private getTranslator(): Translator {
    return createTranslator(undefined, this.timeOptions.locale);
  }

  get timeOptions(): TimeFormatOptions {
    return this.engine.timeOptions;
  }

  private matchesAction(key: KeyEvent, action: ControlActionId): boolean {
    return matchesControlAction(normalizeTuiKeyEvent(key), this.keybindings, action);
  }

  private getSafeNowDate(): Date {
    const raw = this.nowFn();
    return raw instanceof Date && Number.isFinite(raw.getTime()) ? raw : new Date();
  }

  getNow(): Date {
    return floorToMinute(this.getSafeNowDate(), this.timeOptions);
  }

  getActiveSubAgendaParentId(): string | null {
    this.reconcileSubAgendaStack();
    return this.ui.subAgendaStack.length > 0
      ? this.ui.subAgendaStack[this.ui.subAgendaStack.length - 1]!
      : null;
  }

  private initTriageTracking(): void {
    if (this.triageBaselineNowIds === null) {
      this.triageBaselineNowIds = [...this.engine.state.nowOrder];
    }
  }

  private checkTriageFinishedPrompt(): void {
    if (this.engine.state.triageQueue.length > 0) {
      return;
    }
    if (this.triageBaselineNowIds !== null) {
      const baselineNowIds = this.triageBaselineNowIds.filter((id) =>
        Boolean(getOwnTask(this.engine.state, id)),
      );
      const baselineSet = new Set(baselineNowIds);
      const newNowIds = this.engine.state.nowOrder.filter((id) => !baselineSet.has(id));
      if (baselineNowIds.length > 0 && newNowIds.length > 0) {
        this.ui.inputMode = {
          kind: 'triage-finish',
          baselineNowIds,
          newNowIds,
        };
        return;
      }
    }
    this.triageBaselineNowIds = null;
  }

  async openTaskAsSubAgenda(taskId: string): Promise<void> {
    const task = getOwnTask(this.engine.state, taskId);
    if (!task) {
      return;
    }
    if (isExternalTask(task)) {
      this.setStatus(
        `Read-only external note "${task.title}" cannot be opened as a Sub-Agenda; use Open note or Load .md file.`,
        'info',
      );
      return;
    }
    const currentParent = this.getActiveSubAgendaParentId();
    if (currentParent === taskId) {
      return;
    }
    try {
      await this.engine.digestSubAgenda(taskId, this.getNow());
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      return;
    }
    const freshTask = getOwnTask(this.engine.state, taskId);
    if (!freshTask || isExternalTask(freshTask)) {
      return;
    }
    const existingIdx = this.ui.subAgendaStack.indexOf(taskId);
    if (existingIdx !== -1) {
      this.ui.subAgendaStack.splice(existingIdx + 1);
    } else {
      this.ui.subAgendaStack.push(taskId);
    }
    this.ui.showLater = false;
    this.ui.searchQuery = '';
    this.ui.selectedTaskIds = [];
    resetTimelineSelection(this.ui);
    this.triageBaselineNowIds = null;
    if (this.engine.state.phase !== 'agenda') {
      await this.engine.setPhase('agenda');
    }
    this.setStatus(this.getTranslator()('status.openedSubAgenda', { title: freshTask.title }));
  }

  closeSubAgenda(): boolean {
    if (this.ui.subAgendaStack.length === 0) {
      return false;
    }
    const closedId = this.ui.subAgendaStack.pop()!;
    this.ui.searchQuery = '';
    this.ui.selectedTaskIds = [];
    resetTimelineSelection(this.ui);
    this.followTaskInTimeline(closedId);
    const parentId = this.getActiveSubAgendaParentId();
    const tr = this.getTranslator();
    const targetTitle = parentId
      ? (getOwnTask(this.engine.state, parentId)?.title ?? 'Sub-agenda')
      : tr('phase.agenda');
    this.setStatus(tr('status.closedSubAgenda', { target: targetTitle }));
    return true;
  }

  private getRawTimeline(): TimelineSlot[] {
    const state = this.engine.state;
    const now = this.getNow();
    const minuteMs = now.getTime();
    const subAgendaParentId = this.getActiveSubAgendaParentId();
    const timeZone = this.engine.timeZone;
    const locale = this.engine.locale;
    let slots: TimelineSlot[];
    if (
      this.cachedTimeline !== null &&
      this.cachedTimeline.state === state &&
      this.cachedTimeline.minuteMs === minuteMs &&
      this.cachedTimeline.subAgendaParentId === subAgendaParentId &&
      this.cachedTimeline.timeZone === timeZone &&
      this.cachedTimeline.locale === locale
    ) {
      slots = this.cachedTimeline.slots;
    } else {
      slots = subAgendaParentId
        ? this.engine.getSubAgendaTimeline(subAgendaParentId, now)
        : this.engine.getTimeline(now);
      this.cachedTimeline = { state, minuteMs, subAgendaParentId, timeZone, locale, slots };
    }
    return slots;
  }

  getTimeline(): TimelineSlot[] {
    const rawSlots = this.getRawTimeline();
    const slots = this.ui.hideDone
      ? rawSlots.filter((s) => !(s.kind === 'task' && s.task.status === 'done'))
      : rawSlots;
    clampUiSelection(this.ui, this.engine.state, slots);
    return slots;
  }

  private setStatus(message: string, tone: 'info' | 'error' = 'info'): void {
    this.ui.statusMessage = message;
    this.ui.statusTone = tone;
  }

  private resolveTaskFilePath(taskId: string): string {
    const extPath = getOwnTask(this.engine.state, taskId)?.externalPath;
    if (extPath) {
      const expanded = expandHomePath(extPath);
      if (isAbsolute(expanded) || isCrossPlatformAbsolutePath(expanded)) {
        return expanded;
      }
      const baseCandidate = resolve(this.externalBaseDir, expanded);
      const workspaceResolved = resolve(expandHomePath(this.ui.workspaceDir));
      if (this.externalBaseDir !== workspaceResolved && !existsSync(baseCandidate)) {
        const wsCandidate = resolve(workspaceResolved, expanded);
        if (existsSync(wsCandidate)) {
          return wsCandidate;
        }
      }
      return baseCandidate;
    }
    const repo = this.engine.repository as { getTaskFilePath?: (id: string) => string };
    if (typeof repo.getTaskFilePath === 'function') {
      return repo.getTaskFilePath(taskId);
    }
    return join(this.ui.workspaceDir, `${taskId}.md`);
  }

  private async loadExternalVaultIndex(): Promise<readonly VaultPathIndexEntry[] | undefined> {
    try {
      if (this.onGetExternalVaultIndex) {
        const index = await this.onGetExternalVaultIndex();
        return index.length > 0 ? index : undefined;
      }
      if (this.settings.quickAddScope === 'tasks-folder') {
        return undefined;
      }
      const repo = this.engine.repository as {
        listExternalQuickAddPaths?: (
          options: ListExternalQuickAddPathsOptions,
        ) => Promise<readonly string[]>;
      };
      if (typeof repo.listExternalQuickAddPaths !== 'function') {
        return undefined;
      }
      const paths = await repo.listExternalQuickAddPaths({
        scope: this.settings.quickAddScope,
        baseDir: this.externalBaseDir,
        includeFolders: this.settings.quickAddFolders,
        excludeFolders: this.settings.quickAddExcludeFolders,
      });
      return paths.length > 0 ? buildVaultPathIndex(paths) : undefined;
    } catch {
      return undefined;
    }
  }

  private async readMarkdownFile(
    filePath: string,
  ): Promise<{ readonly resolvedPath: string; readonly content: string }> {
    if (this.onReadMarkdownFile) {
      return this.onReadMarkdownFile(filePath);
    }
    const repo = this.engine.repository as {
      readMarkdownFile?: (
        path: string,
      ) => Promise<{ readonly resolvedPath: string; readonly content: string }>;
    };
    if (typeof repo.readMarkdownFile === 'function') {
      return repo.readMarkdownFile(filePath);
    }
    throw new Error('Reading external Markdown files is not supported by this repository.');
  }

  private async writeMarkdownFile(filePath: string, content: string): Promise<string> {
    if (this.onWriteMarkdownFile) {
      return this.onWriteMarkdownFile(filePath, content);
    }
    const repo = this.engine.repository as {
      writeMarkdownFile?: (path: string, content: string) => Promise<string>;
    };
    if (typeof repo.writeMarkdownFile === 'function') {
      return repo.writeMarkdownFile(filePath, content);
    }
    throw new Error('Exporting Markdown files is not supported by this repository.');
  }

  private openExportAgendaPrompt(): void {
    const subParentId = this.getActiveSubAgendaParentId();
    const subTitle = subParentId ? getOwnTask(this.engine.state, subParentId)?.title : null;
    const filename = buildAgendaExportFilename(this.getNow(), subTitle, this.timeOptions);
    const folder = this.settings.exportFolder.trim().replace(/^[/\\]+|[/\\]+$/g, '');
    const defaultName = folder.length > 0 ? join(folder, filename) : filename;
    this.ui.inputMode = {
      kind: 'export-agenda',
      buffer: defaultName,
      cursor: defaultName.length,
    };
  }

  private async clearDoneFromAgenda(): Promise<void> {
    const subParentId = this.getActiveSubAgendaParentId();
    const slotsBefore = this.getRawTimeline();
    const doneCount = slotsBefore.filter(
      (s) => s.kind === 'task' && s.task.status === 'done',
    ).length;
    const tr = this.getTranslator();
    if (doneCount === 0) {
      this.setStatus(tr('status.noDoneToClear'));
      return;
    }
    await this.engine.clearDoneFromAgenda(subParentId);
    this.getTimeline();
    this.setStatus(tr('status.clearedDone', { count: doneCount }));
  }

  private formatBrowseDirLabel(dirPath: string): string {
    return formatCrossPlatformDirLabel(dirPath, this.ui.workspaceDir);
  }

  private resolveDirectoryTarget(dirPrefix: string, browseDir: string): string {
    const expanded = expandHomePath(dirPrefix);
    return isAbsolute(expanded) ? resolve(expanded) : resolve(browseDir, expanded);
  }

  private hasSharedVaultBaseDir(): boolean {
    const workspaceResolved = resolve(expandHomePath(this.ui.workspaceDir));
    return this.externalBaseDir !== workspaceResolved;
  }

  private resolveExportTargetPath(targetPath: string): string {
    if (this.onWriteMarkdownFile || !this.hasSharedVaultBaseDir()) {
      return targetPath;
    }
    const isHomeShorthand =
      targetPath === '~' || targetPath.startsWith('~/') || targetPath.startsWith('~\\');
    if (
      isHomeShorthand ||
      isAbsolute(targetPath) ||
      isCrossPlatformAbsolutePath(targetPath) ||
      targetPath.startsWith('./') ||
      targetPath.startsWith('.\\')
    ) {
      return targetPath;
    }
    const cleanSegments = targetPath.replace(/\\/g, '/').split('/').filter(Boolean);
    if (cleanSegments.length < 2 || cleanSegments.includes('..') || cleanSegments.includes('.')) {
      return targetPath;
    }
    const workspaceResolved = resolve(expandHomePath(this.ui.workspaceDir));
    if (existsSync(join(workspaceResolved, cleanSegments[0]!))) {
      return targetPath;
    }
    const vaultCandidate = resolve(this.externalBaseDir, targetPath);
    const relToVault = relative(this.externalBaseDir, vaultCandidate);
    if (
      relToVault.length === 0 ||
      relToVault.startsWith('..') ||
      isAbsolute(relToVault) ||
      /^[a-zA-Z]:/.test(relToVault)
    ) {
      return targetPath;
    }
    return vaultCandidate;
  }

  private resolveLoadTargetPath(rawTarget: string, browseDir: string): string {
    const isHomeShorthand =
      rawTarget === '~' || rawTarget.startsWith('~/') || rawTarget.startsWith('~\\');
    if (
      isHomeShorthand ||
      isAbsolute(rawTarget) ||
      isCrossPlatformAbsolutePath(rawTarget) ||
      resolve(browseDir) === resolve(expandHomePath(this.ui.workspaceDir))
    ) {
      return rawTarget;
    }
    return resolve(browseDir, rawTarget);
  }

  private async listLoadFileCandidates(baseDir?: string): Promise<string[]> {
    try {
      const workspaceResolved = resolve(expandHomePath(this.ui.workspaceDir));
      const isWorkspaceRoot = !baseDir || resolve(baseDir) === workspaceResolved;
      let rawEntries: readonly (string | MarkdownFileCandidate)[];
      if (this.onListMarkdownFiles && isWorkspaceRoot) {
        rawEntries = await this.onListMarkdownFiles();
      } else {
        const repo = this.engine.repository as {
          listMarkdownFilesWithMeta?: (
            options?: ListMarkdownFilesOptions,
          ) => Promise<readonly MarkdownFileCandidate[]>;
          listMarkdownFileNames?: () => Promise<readonly string[]>;
        };
        if (typeof repo.listMarkdownFilesWithMeta === 'function') {
          if (isWorkspaceRoot && this.hasSharedVaultBaseDir()) {
            const [wsEntries, vaultEntries] = await Promise.all([
              repo.listMarkdownFilesWithMeta(),
              repo.listMarkdownFilesWithMeta({ baseDir: this.externalBaseDir }),
            ]);
            const wsRel = relative(this.externalBaseDir, workspaceResolved).replace(/\\/g, '/');
            const isInsideWs = (relPath: string): boolean =>
              wsRel.length > 0 &&
              !wsRel.startsWith('..') &&
              !isAbsolute(wsRel) &&
              !/^[a-zA-Z]:/.test(wsRel) &&
              (relPath === wsRel || relPath.startsWith(`${wsRel}/`));
            const seenNames = new Set<string>(wsEntries.map((e) => e.name));
            const merged: MarkdownFileCandidate[] = [...wsEntries];
            for (const entry of vaultEntries) {
              if (!isInsideWs(entry.name) && !seenNames.has(entry.name)) {
                seenNames.add(entry.name);
                merged.push(entry);
              }
            }
            rawEntries = merged;
          } else {
            rawEntries = await repo.listMarkdownFilesWithMeta(baseDir ? { baseDir } : undefined);
          }
        } else if (isWorkspaceRoot && typeof repo.listMarkdownFileNames === 'function') {
          rawEntries = await repo.listMarkdownFileNames();
        } else {
          return [];
        }
      }
      const normalized: MarkdownFileCandidate[] = rawEntries.map((entry) =>
        typeof entry === 'string' ? { name: entry } : entry,
      );
      return sortMarkdownFileCandidates(normalized).map((c) => c.name);
    } catch {
      return [];
    }
  }

  private async listDirectoryEntries(
    dirPath: string,
    relativePrefix = '',
  ): Promise<DirectoryEntry[]> {
    try {
      if (this.onListDirectoryEntries) {
        return [...(await this.onListDirectoryEntries(dirPath, relativePrefix))];
      }
      const repo = this.engine.repository as {
        listDirectoryEntries?: (
          targetDir?: string,
          relativePrefix?: string,
        ) => Promise<readonly DirectoryEntry[]>;
      };
      if (typeof repo.listDirectoryEntries === 'function') {
        return [...(await repo.listDirectoryEntries(dirPath, relativePrefix))];
      }
      return [];
    } catch {
      return [];
    }
  }

  private async openLoadFilePrompt(targetPhase: 'triage' | 'agenda'): Promise<void> {
    const browseDir = resolve(expandHomePath(this.ui.workspaceDir));
    const hasParentDir = dirname(browseDir) !== browseDir;
    const [candidates, rootEntries] = await Promise.all([
      this.listLoadFileCandidates(browseDir),
      this.listDirectoryEntries(browseDir, ''),
    ]);
    this.ui.inputMode = {
      kind: 'load-file',
      targetPhase,
      buffer: '',
      cursor: 0,
      candidates,
      selectedMatchIndex: 0,
      viewMode: 'fuzzy',
      browseDir,
      browseDirLabel: this.formatBrowseDirLabel(browseDir),
      hasParentDir,
      treeChildrenByDir: { '': rootEntries },
      expandedDirs: [],
    };
  }

  private async navigateLoadFileBrowseDir(
    mode: LoadFileInputMode,
    nextDir: string,
  ): Promise<void> {
    const browseDir = resolve(nextDir);
    const hasParentDir = dirname(browseDir) !== browseDir;
    const [candidates, rootEntries] = await Promise.all([
      this.listLoadFileCandidates(browseDir),
      this.listDirectoryEntries(browseDir, ''),
    ]);
    this.ui.inputMode = {
      ...mode,
      buffer: '',
      cursor: 0,
      candidates,
      selectedMatchIndex: 0,
      browseDir,
      browseDirLabel: this.formatBrowseDirLabel(browseDir),
      hasParentDir,
      treeChildrenByDir: { '': rootEntries },
      expandedDirs: [],
      pathPrefixDir: undefined,
      pathPrefixEntries: undefined,
    };
  }

  private async syncLoadFilePathPrefix(mode: LoadFileInputMode): Promise<LoadFileInputMode> {
    const pathQuery = splitPathPrefixQuery(mode.buffer);
    if (!pathQuery) {
      if (mode.pathPrefixDir !== undefined || mode.pathPrefixEntries !== undefined) {
        return {
          ...mode,
          pathPrefixDir: undefined,
          pathPrefixEntries: undefined,
        };
      }
      return mode;
    }
    if (mode.pathPrefixDir === pathQuery.dirPrefix && mode.pathPrefixEntries !== undefined) {
      return mode;
    }
    const workspaceResolved = resolve(expandHomePath(this.ui.workspaceDir));
    const browseDir = mode.browseDir ?? workspaceResolved;
    const targetDir = this.resolveDirectoryTarget(pathQuery.dirPrefix, browseDir);
    let entries = await this.listDirectoryEntries(targetDir, '');
    if (
      entries.length === 0 &&
      !pathQuery.isExternalOrRoot &&
      this.hasSharedVaultBaseDir() &&
      resolve(browseDir) === workspaceResolved &&
      !existsSync(targetDir) &&
      !pathQuery.dirPrefix.replace(/\\/g, '/').split('/').includes('..')
    ) {
      const vaultDir = resolve(this.externalBaseDir, pathQuery.dirPrefix);
      const relToVault = relative(this.externalBaseDir, vaultDir);
      if (
        relToVault.length > 0 &&
        !relToVault.startsWith('..') &&
        !isAbsolute(relToVault) &&
        !/^[a-zA-Z]:/.test(relToVault)
      ) {
        entries = await this.listDirectoryEntries(vaultDir, '');
      }
    }
    return {
      ...mode,
      pathPrefixDir: pathQuery.dirPrefix,
      pathPrefixEntries: entries,
    };
  }

  private async toggleTreeFolderExpanded(
    mode: LoadFileInputMode,
    dirRelPath: string,
    forceExpand?: boolean,
  ): Promise<LoadFileInputMode> {
    const currentExpanded = mode.expandedDirs ?? [];
    const isExpanded = currentExpanded.includes(dirRelPath);
    if (isExpanded && !forceExpand) {
      const nextExpanded = currentExpanded.filter(
        (p) => p !== dirRelPath && !p.startsWith(`${dirRelPath}/`),
      );
      return { ...mode, expandedDirs: nextExpanded };
    }
    if (isExpanded && forceExpand) {
      return mode;
    }
    const browseDir = mode.browseDir ?? resolve(expandHomePath(this.ui.workspaceDir));
    const existingChildren = mode.treeChildrenByDir ?? {};
    let nextChildren = existingChildren;
    if (!hasOwn(existingChildren, dirRelPath)) {
      const loaded = await this.listDirectoryEntries(join(browseDir, dirRelPath), dirRelPath);
      nextChildren = { ...existingChildren, [dirRelPath]: loaded };
    }
    return {
      ...mode,
      treeChildrenByDir: nextChildren,
      expandedDirs: [...currentExpanded, dirRelPath],
    };
  }

  private async executeLoadMarkdownFile(
    targetPhase: 'triage' | 'agenda',
    readPath: string,
    displayLabel: string,
  ): Promise<void> {
    const { resolvedPath, content } = await this.readMarkdownFile(readPath);
    const baselineNowIds = targetPhase === 'agenda' ? [...this.engine.state.nowOrder] : [];
    const shouldPromptReplaceOrAppend =
      targetPhase === 'agenda' && baselineNowIds.length > 0;
    const result = await this.engine.loadFromLinkFile(
      content,
      targetPhase,
      {
        sourcePath: resolvedPath,
        ...(shouldPromptReplaceOrAppend ? { mode: 'append' as const } : {}),
      },
      undefined,
      this.getSafeNowDate(),
    );
    if (result.applied !== false) {
      this.ui.subAgendaStack.length = 0;
      this.ui.showLater = false;
      this.ui.searchQuery = '';
      resetTimelineSelection(this.ui);
      this.triageBaselineNowIds = null;
      const appliedIds = result.appliedTaskIds ?? [];
      if (shouldPromptReplaceOrAppend && appliedIds.length > 0) {
        this.ui.inputMode = {
          kind: 'triage-finish',
          baselineNowIds,
          newNowIds: [...appliedIds],
          sourceLabel: result.sourceTitle ?? displayLabel,
        };
      }
    }
    const tr = this.getTranslator();
    const status = formatLinkFileLoadStatus(result, {
      source: result.sourceTitle ?? displayLabel,
      phase: targetPhase === 'triage' ? tr('phase.triage') : tr('phase.agenda'),
      translate: tr,
    });
    this.setStatus(status.message, status.level === 'warning' ? 'error' : 'info');
  }

  private async openTaskInEditor(taskId: string): Promise<void> {
    if (!this.onOpenTaskFile) {
      this.ui.showInspector = !this.ui.showInspector;
      this.setStatus(this.ui.showInspector ? 'Opened task inspector.' : 'Closed task inspector.');
      return;
    }
    const filePath = this.resolveTaskFilePath(taskId);
    try {
      // Flush any debounced workspace meta writes before launching blocking $EDITOR so
      // stream-and-stones.md is up-to-date on disk and reloadWorkspace() cannot overwrite external edits.
      await this.engine.flush();
      await this.onOpenTaskFile(filePath);
      await this.reloadWorkspace();
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private findSearchMatches(query: string): number[] {
    if (this.ui.showLater) {
      const laterTasks = getActiveLaterTaskIds(this.engine.state)
        .map((id) => getOwnTask(this.engine.state, id))
        .filter((t): t is NonNullable<typeof t> => t !== undefined);
      return findLaterSearchMatches(laterTasks, query);
    }
    return findTimelineSearchMatches(this.getTimeline(), query);
  }

  private jumpToSearchMatch(direction: 1 | -1, includeCurrent = false): void {
    const matches = this.findSearchMatches(this.ui.searchQuery);
    const current = this.ui.showLater ? this.ui.laterSelectedIndex : this.ui.selectedIndex;
    const target = resolveNextSearchMatchIndex(matches, current, direction, includeCurrent);
    if (target === null) {
      this.setStatus(`No match for "/${this.ui.searchQuery}".`, 'error');
      return;
    }

    if (this.ui.showLater) {
      this.ui.laterSelectedIndex = target;
    } else {
      selectTimelineSlot(this.ui, this.getTimeline(), target);
    }
    const pos = matches.indexOf(target) + 1;
    this.setStatus(`/${this.ui.searchQuery} (${pos}/${matches.length})`);
  }

  private requestQuit(): 'continue' {
    this.ui.inputMode = { kind: 'confirm-quit' };
    return 'continue';
  }

  private async openAppendPrompt(): Promise<void> {
    const subParentId = !this.ui.showLater && this.engine.state.phase === 'agenda'
      ? this.getActiveSubAgendaParentId()
      : null;
    const laterIds = this.ui.showLater ? getActiveLaterTaskIds(this.engine.state) : [];
    const selectedLaterTaskId = laterIds[this.ui.laterSelectedIndex] ?? null;
    const timeline = this.ui.showLater || this.engine.state.phase === 'triage' ? [] : this.getTimeline();
    const translate = createTranslator(undefined, this.timeOptions.locale);
    const resolved = resolveContextualQuickAdd(
      {
        phase: this.engine.state.phase,
        laterOpen: this.ui.showLater,
        selectedLaterTaskId,
        timeline,
        selectedIndex: this.ui.selectedIndex,
      },
      translate,
    );
    const externalIndex = await this.loadExternalVaultIndex();

    this.ui.inputMode = {
      kind: 'append',
      buffer: '',
      cursor: 0,
      placement: resolved.placement,
      promptLabel: subParentId ? translate('quickAdd.subAgenda.label') : resolved.promptLabel,
      ...(externalIndex ? { externalIndex } : {}),
    };
  }

  private async stepTaskDurationWithStatus(
    taskId: string,
    direction: 'up' | 'down',
    followInTimeline = false,
  ): Promise<void> {
    const prevDuration = getOwnTask(this.engine.state, taskId)?.duration;
    await this.engine.stepTaskDuration(taskId, direction);
    if (followInTimeline) {
      this.followTaskInTimeline(taskId);
    }
    const updated = getOwnTask(this.engine.state, taskId);
    if (!updated) {
      return;
    }
    if (prevDuration !== undefined && updated.duration === prevDuration) {
      this.setStatus(
        direction === 'up'
          ? `Already at maximum duration (${formatDuration(updated.duration)}).`
          : `Already at minimum duration (${formatDuration(updated.duration)}).`,
      );
      return;
    }
    this.setStatus(`Duration of "${updated.title}" → ${formatDuration(updated.duration)}.`);
  }

  private reconcileSubAgendaStack(): void {
    if (this.engine.state.phase !== 'agenda') {
      this.ui.subAgendaStack.length = 0;
      return;
    }
    const missingIdx = this.ui.subAgendaStack.findIndex((id) => {
      const task = getOwnTask(this.engine.state, id);
      return !task || isExternalTask(task);
    });
    if (missingIdx !== -1) {
      this.ui.subAgendaStack.splice(missingIdx);
    }
  }

  private hasCustomActionBindingForKey(key: KeyEvent): boolean {
    const normalized = normalizeTuiKeyEvent(key);
    for (const action of ALL_CONTROL_ACTION_IDS) {
      if (action === 'phase.dump' || action === 'phase.triage' || action === 'phase.agenda') {
        continue;
      }
      if (matchesControlAction(normalized, this.keybindings, action)) {
        return true;
      }
    }
    return false;
  }

  private async performUndo(): Promise<void> {
    const tr = this.getTranslator();
    if (!this.engine.canUndo) {
      this.setStatus(tr('status.nothingToUndo'));
      return;
    }
    const prevPhase = this.engine.state.phase;
    await this.engine.undo();
    this.reconcileSubAgendaStack();
    if (this.engine.state.phase !== 'agenda') {
      this.ui.arrangeMode = false;
      this.ui.selectedTaskIds = [];
    }
    if (prevPhase !== 'dump' && this.engine.state.phase === 'dump') {
      this.ui.dumpEditing = true;
    }
    this.setStatus(tr('status.undid'));
  }

  private async performRedo(): Promise<void> {
    const tr = this.getTranslator();
    if (!this.engine.canRedo) {
      this.setStatus(tr('status.nothingToRedo'));
      return;
    }
    const prevPhase = this.engine.state.phase;
    await this.engine.redo();
    this.reconcileSubAgendaStack();
    if (this.engine.state.phase !== 'agenda') {
      this.ui.arrangeMode = false;
      this.ui.selectedTaskIds = [];
    }
    if (prevPhase !== 'dump' && this.engine.state.phase === 'dump') {
      this.ui.dumpEditing = true;
    }
    this.setStatus(tr('status.redid'));
  }

  private async switchToPhase(phase: WorkflowPhase): Promise<void> {
    this.ui.showLater = false;
    this.ui.searchQuery = '';
    this.ui.selectedTaskIds = [];
    if (phase !== 'agenda') {
      this.ui.subAgendaStack.length = 0;
      this.ui.arrangeMode = false;
    }
    if (phase === 'triage') {
      this.initTriageTracking();
    } else {
      this.triageBaselineNowIds = null;
    }
    if (phase === 'dump') {
      this.ui.dumpEditing = true;
    }
    await this.engine.setPhase(phase);
    const tr = this.getTranslator();
    const label = tr(phase === 'dump' ? 'phase.dump' : phase === 'triage' ? 'phase.triage' : 'phase.agenda');
    this.setStatus(tr('status.switchedPhase', { label }));
  }

  private async cyclePhase(direction: 1 | -1): Promise<void> {
    await this.switchToPhase(cycleWorkflowPhase(this.engine.state.phase, direction));
  }

  async handleKey(rawKey: KeyEvent): Promise<'continue' | 'quit'> {
    const key = canonicalizeTuiKeyEvent(rawKey);
    if (key.ctrl && key.name === 'c') {
      return 'quit';
    }

    // Help overlay closes on Escape, overlay.help, or app.quit and supports configured nav scrolling
    if (this.ui.showHelp) {
      if (
        key.name === 'escape' ||
        this.matchesAction(key, 'overlay.help') ||
        this.matchesAction(key, 'app.quit')
      ) {
        this.ui.showHelp = false;
        this.ui.helpScrollOffset = 0;
      } else if (this.matchesAction(key, 'nav.down')) {
        this.ui.helpScrollOffset++;
      } else if (this.matchesAction(key, 'nav.up')) {
        this.ui.helpScrollOffset = Math.max(0, this.ui.helpScrollOffset - 1);
      } else if (this.matchesAction(key, 'nav.halfPageDown')) {
        this.ui.helpScrollOffset += HALF_PAGE_STEP;
      } else if (this.matchesAction(key, 'nav.halfPageUp')) {
        this.ui.helpScrollOffset = Math.max(0, this.ui.helpScrollOffset - HALF_PAGE_STEP);
      } else if (this.matchesAction(key, 'nav.top')) {
        this.ui.helpScrollOffset = 0;
      } else if (this.matchesAction(key, 'nav.bottom')) {
        this.ui.helpScrollOffset = 1_000;
      }
      return 'continue';
    }

    // Modal inline prompt (including quit confirmation) takes precedence
    if (this.ui.inputMode.kind !== 'none') {
      return this.handlePromptKey(key);
    }

    // Global Alt+1/2/3 direct phase jump (works everywhere, including while typing in Brain Dump,
    // unless the user explicitly bound Alt+1/2/3 to another action).
    const altPhase = getAltPhaseShortcut(key);
    if (altPhase && !this.hasCustomActionBindingForKey(key)) {
      await this.switchToPhase(altPhase);
      return 'continue';
    }

    const phase = this.engine.state.phase;
    const isTypingInDump = phase === 'dump' && !this.ui.showLater && this.ui.dumpEditing;

    // Global Tab / Shift+Tab phase cycle (works while typing in Brain Dump unless rebound to a printable char)
    if (!isTypingInDump || !isPrintableChar(key)) {
      if (this.matchesAction(key, 'phase.prev')) {
        await this.cyclePhase(-1);
        return 'continue';
      }
      if (this.matchesAction(key, 'phase.next')) {
        await this.cyclePhase(1);
        return 'continue';
      }
    }

    if (phase === 'dump') {
      if (this.ui.showLater) {
        return this.handleGlobalOrLaterKey(key);
      }
      return this.ui.dumpEditing ? this.handleDumpInsertKey(key) : this.handleDumpNormalKey(key);
    }

    if (this.ui.showLater) {
      return this.handleGlobalOrLaterKey(key);
    }

    if (phase === 'triage') {
      return this.handleTriageKey(key);
    }

    return this.handleAgendaKey(key);
  }

  private async handleDumpInsertKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    if (key.name === 'escape') {
      this.ui.dumpEditing = false;
      const triageKey = formatActionKeyLabel(this.keybindings, 'phase.triage', 1);
      const agendaKey = formatActionKeyLabel(this.keybindings, 'phase.agenda', 1);
      this.setStatus(`Normal mode — press ${triageKey} (Triage), ${agendaKey} (Agenda), or i to write.`);
      return 'continue';
    }

    if (key.ctrl && key.name === 'd') {
      this.ui.dumpBuffer = '';
      this.ui.dumpCursor = 0;
      this.triageBaselineNowIds =
        this.engine.state.triageQueue.length > 0 ? [...this.engine.state.nowOrder] : null;
      await this.engine.finishDump();
      this.setStatus(
        this.engine.state.phase === 'triage'
          ? `Entered Triage (${this.engine.state.triageQueue.length} items).`
          : 'Entered Agenda.',
      );
      return 'continue';
    }

    if (key.name === 'return' || key.name === 'enter') {
      const trimmed = this.ui.dumpBuffer.trim();
      this.ui.dumpBuffer = '';
      this.ui.dumpCursor = 0;

      if (trimmed.length === 0) {
        return 'continue';
      }

      if (trimmed.toLowerCase() === 'done') {
        this.triageBaselineNowIds =
          this.engine.state.triageQueue.length > 0 ? [...this.engine.state.nowOrder] : null;
        await this.engine.finishDump();
        this.setStatus(
          this.engine.state.phase === 'triage'
            ? `Dump complete — ${this.engine.state.triageQueue.length} item(s) ready for Triage.`
            : 'Dump complete — switched to Agenda.',
        );
        return 'continue';
      }

      const task = await this.engine.captureThought(trimmed, this.getSafeNowDate());
      this.ui.capturedThisSession.push(task.id);
      this.setStatus(`Captured "${task.title}" → ${task.id}.md`);
      return 'continue';
    }

    const edited = applyTextEditKey(this.ui.dumpBuffer, this.ui.dumpCursor, key);
    if (edited) {
      this.ui.dumpBuffer = edited.text;
      this.ui.dumpCursor = edited.cursor;
    }

    return 'continue';
  }

  private async handleDumpNormalKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';

    if (this.matchesAction(key, 'app.quit')) {
      return this.requestQuit();
    }
    if (this.matchesAction(key, 'overlay.help')) {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.dump')) {
      this.ui.dumpEditing = true;
      this.setStatus('Insert mode — write a thought and press Enter.');
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.triage')) {
      await this.switchToPhase('triage');
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.agenda')) {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (key.name === 'escape' || (key.ctrl && key.name === 'd')) {
      this.ui.dumpEditing = true;
      this.triageBaselineNowIds =
        this.engine.state.triageQueue.length > 0 ? [...this.engine.state.nowOrder] : null;
      await this.engine.finishDump();
      this.setStatus(
        this.engine.state.phase === 'triage'
          ? `Entered Triage (${this.engine.state.triageQueue.length} items).`
          : 'Entered Agenda.',
      );
      return 'continue';
    }
    if (this.matchesAction(key, 'drawer.later')) {
      this.ui.showLater = true;
      this.ui.searchQuery = '';
      this.setStatus('Opened Later list.');
      return 'continue';
    }
    if (this.matchesAction(key, 'history.undo')) {
      await this.performUndo();
      return 'continue';
    }
    if (this.matchesAction(key, 'history.redo')) {
      await this.performRedo();
      return 'continue';
    }
    if (this.matchesAction(key, 'workspace.reload')) {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.loadFile')) {
      await this.openLoadFilePrompt('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.loadFile')) {
      await this.openLoadFilePrompt('triage');
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.export')) {
      this.openExportAgendaPrompt();
      return 'continue';
    }
    // Vim insert-mode fallbacks (checked after configured actions so custom bindings are never shadowed)
    if (seq === 'i' || seq === 'a' || key.name === 'return' || key.name === 'enter') {
      this.ui.dumpEditing = true;
      this.setStatus('Insert mode — write a thought and press Enter.');
      return 'continue';
    }
    if (seq === 'I') {
      this.ui.dumpCursor = 0;
      this.ui.dumpEditing = true;
      this.setStatus('Insert mode — write a thought and press Enter.');
      return 'continue';
    }
    if (seq === 'A') {
      this.ui.dumpCursor = this.ui.dumpBuffer.length;
      this.ui.dumpEditing = true;
      this.setStatus('Insert mode — write a thought and press Enter.');
      return 'continue';
    }

    return 'continue';
  }

  private async handlePromptKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const mode = this.ui.inputMode;
    if (mode.kind === 'none') {
      return 'continue';
    }

    if (mode.kind === 'confirm-quit') {
      const seq = key.sequence ?? '';
      this.ui.inputMode = { kind: 'none' };
      if (seq === 'y' || seq === 'Y') {
        return 'quit';
      }
      this.setStatus('Quit cancelled.');
      return 'continue';
    }

    if (mode.kind === 'triage-finish') {
      const altPhase = getAltPhaseShortcut(key);
      if (altPhase && !this.hasCustomActionBindingForKey(key)) {
        this.ui.inputMode = { kind: 'none' };
        await this.switchToPhase(altPhase);
        return 'continue';
      }
      const seq = (key.sequence ?? key.name ?? '').toLowerCase();
      if (seq === 'r' || seq === 't' || seq === 'n') {
        this.ui.inputMode = { kind: 'none' };
        try {
          const snapshotPath =
            seq === 'n'
              ? null
              : await this.engine
                  .createAgendaSnapshot(this.getSafeNowDate(), mode.baselineNowIds)
                  .catch(() => null);
          await this.engine.replaceAgenda(mode.newNowIds);
          this.triageBaselineNowIds = null;
          this.setStatus(
            snapshotPath
              ? `Replaced Agenda with ${mode.newNowIds.length} item(s) (snapshot saved to ${snapshotPath}).`
              : `Replaced Agenda with ${mode.newNowIds.length} item(s).`,
          );
        } catch (err) {
          this.setStatus(err instanceof Error ? err.message : String(err), 'error');
        }
        return 'continue';
      }
      if (seq === 'a' || key.name === 'return' || key.name === 'enter' || key.name === 'escape') {
        this.ui.inputMode = { kind: 'none' };
        this.triageBaselineNowIds = null;
        this.setStatus(`Appended ${mode.newNowIds.length} item(s) to Agenda.`);
        return 'continue';
      }
      if (this.matchesAction(key, 'history.undo')) {
        this.ui.inputMode = { kind: 'none' };
        await this.performUndo();
        return 'continue';
      }
      return 'continue';
    }

    const altPhase = getAltPhaseShortcut(key);
    if (altPhase && !this.hasCustomActionBindingForKey(key)) {
      this.ui.inputMode = { kind: 'none' };
      await this.switchToPhase(altPhase);
      return 'continue';
    }

    if (key.name === 'escape') {
      this.ui.inputMode = { kind: 'none' };
      this.setStatus('Cancelled.');
      return 'continue';
    }

    if (mode.kind === 'append') {
      const view = resolveAppendPickerView(this.engine.state, mode, this.ui.subAgendaStack);
      const maxIdx = view.candidates.length;
      if (key.name === 'down' || (key.ctrl && (key.name === 'n' || key.sequence === '\x0e'))) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.min(maxIdx, view.selectedIndex + 1),
        };
        return 'continue';
      }
      if (key.name === 'up' || (key.ctrl && (key.name === 'p' || key.sequence === '\x10'))) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.max(0, view.selectedIndex - 1),
        };
        return 'continue';
      }
      if (key.name === 'pagedown') {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.min(maxIdx, view.selectedIndex + HALF_PAGE_STEP),
        };
        return 'continue';
      }
      if (key.name === 'pageup') {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.max(0, view.selectedIndex - HALF_PAGE_STEP),
        };
        return 'continue';
      }
    }

    if (mode.kind === 'group-tasks') {
      const view = resolveGroupTasksPickerView(this.engine.state, mode);
      const maxIdx = Math.max(0, view.totalCount - 1);
      if (key.name === 'down' || (key.ctrl && (key.name === 'n' || key.sequence === '\x0e'))) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.min(maxIdx, view.selectedIndex + 1),
        };
        return 'continue';
      }
      if (key.name === 'up' || (key.ctrl && (key.name === 'p' || key.sequence === '\x10'))) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.max(0, view.selectedIndex - 1),
        };
        return 'continue';
      }
      if (key.name === 'pagedown') {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.min(maxIdx, view.selectedIndex + HALF_PAGE_STEP),
        };
        return 'continue';
      }
      if (key.name === 'pageup') {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.max(0, view.selectedIndex - HALF_PAGE_STEP),
        };
        return 'continue';
      }
    }

    if (mode.kind === 'load-file') {
      const browseDir = mode.browseDir ?? resolve(this.ui.workspaceDir);
      // Ctrl+t toggles between Fuzzy search list and expandable Tree folder browser
      if (key.ctrl && (key.name === 't' || key.sequence === '\x14')) {
        const nextViewMode = mode.viewMode === 'tree' ? 'fuzzy' : 'tree';
        let treeChildrenByDir = mode.treeChildrenByDir;
        if (nextViewMode === 'tree' && !treeChildrenByDir?.['']) {
          const rootEntries = await this.listDirectoryEntries(browseDir, '');
          treeChildrenByDir = { ...(treeChildrenByDir ?? {}), '': rootEntries };
        }
        this.ui.inputMode = {
          ...mode,
          viewMode: nextViewMode,
          ...(nextViewMode === 'tree'
            ? {
                buffer: '',
                cursor: 0,
                pathPrefixDir: undefined,
                pathPrefixEntries: undefined,
              }
            : {}),
          treeChildrenByDir,
          selectedMatchIndex: 0,
        };
        return 'continue';
      }

      const view = resolveLoadFilePickerView(mode);
      const maxIdx = Math.max(0, view.totalCount - 1);

      if (key.name === 'down' || (key.ctrl && (key.name === 'n' || key.sequence === '\x0e'))) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.min(maxIdx, view.selectedIndex + 1),
        };
        return 'continue';
      }
      if (key.name === 'up' || (key.ctrl && (key.name === 'p' || key.sequence === '\x10'))) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.max(0, view.selectedIndex - 1),
        };
        return 'continue';
      }
      if (key.name === 'pagedown') {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.min(maxIdx, view.selectedIndex + HALF_PAGE_STEP),
        };
        return 'continue';
      }
      if (key.name === 'pageup') {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: Math.max(0, view.selectedIndex - HALF_PAGE_STEP),
        };
        return 'continue';
      }
      if (mode.buffer.length === 0 && key.name === 'home') {
        this.ui.inputMode = { ...mode, selectedMatchIndex: 0 };
        return 'continue';
      }
      if (mode.buffer.length === 0 && key.name === 'end') {
        this.ui.inputMode = { ...mode, selectedMatchIndex: maxIdx };
        return 'continue';
      }

      // Tree-mode keyboard-first folder controls when prompt buffer is empty
      if (view.activeKind === 'tree') {
        const selectedRow = view.treeRows[view.selectedIndex];
        if (key.name === 'right' && !key.ctrl && !key.meta && selectedRow) {
          if (selectedRow.kind === 'parent') {
            await this.navigateLoadFileBrowseDir(mode, dirname(browseDir));
            return 'continue';
          }
          if (selectedRow.kind === 'dir') {
            if (!selectedRow.expanded) {
              this.ui.inputMode = await this.toggleTreeFolderExpanded(mode, selectedRow.path, true);
              return 'continue';
            }
            const nextRow = view.treeRows[view.selectedIndex + 1];
            if (nextRow && nextRow.depth > selectedRow.depth) {
              this.ui.inputMode = { ...mode, selectedMatchIndex: view.selectedIndex + 1 };
              return 'continue';
            }
            await this.navigateLoadFileBrowseDir(mode, join(browseDir, selectedRow.path));
            return 'continue';
          }
        }
        if (key.name === 'left' && !key.ctrl && !key.meta) {
          if (selectedRow?.kind === 'dir' && selectedRow.expanded) {
            this.ui.inputMode = await this.toggleTreeFolderExpanded(mode, selectedRow.path, false);
            return 'continue';
          }
          if (selectedRow && selectedRow.depth > 0) {
            const parentRel = selectedRow.path.includes('/')
              ? selectedRow.path.slice(0, selectedRow.path.lastIndexOf('/'))
              : '';
            if (parentRel) {
              const collapsed = await this.toggleTreeFolderExpanded(mode, parentRel, false);
              const nextRows = buildVisibleFileTreeRows(
                collapsed.treeChildrenByDir ?? {},
                collapsed.expandedDirs ?? [],
                { includeParent: Boolean(collapsed.hasParentDir) },
              );
              const parentIdx = nextRows.findIndex(
                (r) => r.kind === 'dir' && r.path === parentRel,
              );
              this.ui.inputMode = {
                ...collapsed,
                selectedMatchIndex: parentIdx !== -1 ? parentIdx : 0,
              };
              return 'continue';
            }
          }
          if (mode.hasParentDir) {
            await this.navigateLoadFileBrowseDir(mode, dirname(browseDir));
            return 'continue';
          }
        }
        if ((key.name === 'backspace' || (key.ctrl && key.name === 'h')) && mode.hasParentDir) {
          await this.navigateLoadFileBrowseDir(mode, dirname(browseDir));
          return 'continue';
        }
      }

      if (key.name === 'tab' && !key.shift && view.totalCount > 0) {
        let filled: string | null = null;
        if (view.activeKind === 'tree') {
          const row = view.treeRows[view.selectedIndex];
          if (row) {
            filled =
              row.kind === 'parent'
                ? '../'
                : row.kind === 'dir'
                  ? `${row.path}/`
                  : row.path;
          }
        } else if (view.activeKind === 'path') {
          const chosen = view.pathMatches[view.selectedIndex];
          if (chosen) {
            filled = `${view.pathQuery.dirPrefix}${chosen.entry.name}${chosen.entry.kind === 'dir' ? '/' : ''}`;
          }
        } else {
          const chosen = view.fuzzyMatches[view.selectedIndex];
          if (chosen) {
            filled = chosen.name;
          }
        }
        if (filled !== null) {
          const updated: LoadFileInputMode = {
            ...mode,
            buffer: filled,
            cursor: filled.length,
            selectedMatchIndex: 0,
          };
          this.ui.inputMode = await this.syncLoadFilePathPrefix(updated);
        }
        return 'continue';
      }
    }

    if (key.name === 'return' || key.name === 'enter') {
      const value = mode.buffer.trim();
      this.ui.inputMode = { kind: 'none' };

      try {
        if (mode.kind === 'search') {
          this.ui.searchQuery = value;
          if (value.length === 0) {
            this.setStatus('Search cleared.');
          } else {
            this.jumpToSearchMatch(1, true);
          }
        } else if (mode.kind === 'append') {
          const subParentId =
            mode.placement.target === 'now-after' ? this.getActiveSubAgendaParentId() : null;
          const view = resolveAppendPickerView(this.engine.state, mode, this.ui.subAgendaStack);
          const chosenCandidate =
            view.selectedIndex > 0 ? view.candidates[view.selectedIndex - 1] : undefined;

          if (value.length === 0 && !chosenCandidate) {
            this.setStatus('Empty thought ignored.');
            return 'continue';
          }

          if (chosenCandidate?.kind === 'external') {
            const em = chosenCandidate.match;
            if (subParentId) {
              const placement = mode.placement as {
                readonly target: 'now-after';
                readonly afterTaskId?: string | null;
                readonly beforeTaskId?: string | null;
              };
              const task = await this.engine.addExternalSubtaskToParent(subParentId, em.path, {
                title: em.stem,
                afterTaskId: placement.afterTaskId,
                beforeTaskId: placement.beforeTaskId,
              });
              this.followTaskInTimeline(task.id);
              this.setStatus(`Added external note "${task.title}" to sub-agenda.`);
            } else {
              const task = await this.engine.addExternalNote(em.path, {
                title: em.stem,
                placement: mode.placement,
              });
              if (mode.placement.target === 'now-after') {
                this.followTaskInTimeline(task.id);
              } else if (mode.placement.target === 'later-after') {
                const laterIds = getActiveLaterTaskIds(this.engine.state);
                const insertedIdx = laterIds.indexOf(task.id);
                if (insertedIdx !== -1) {
                  this.ui.laterSelectedIndex = insertedIdx;
                }
              }
              const targetLabel =
                mode.placement.target === 'now-after'
                  ? 'Agenda'
                  : mode.placement.target === 'later-after'
                    ? 'Later'
                    : 'Triage';
              this.setStatus(`Added external note "${task.title}" to ${targetLabel}.`);
            }
          } else if (chosenCandidate?.kind === 'task') {
            const targetMatch = chosenCandidate.match;
            if (subParentId) {
              const placement = mode.placement as {
                readonly target: 'now-after';
                readonly afterTaskId?: string | null;
                readonly beforeTaskId?: string | null;
              };
              await this.engine.addExistingSubtaskToParent(subParentId, targetMatch.task.id, {
                afterTaskId: placement.afterTaskId,
                beforeTaskId: placement.beforeTaskId,
              });
              this.followTaskInTimeline(targetMatch.task.id);
              this.setStatus(`Re-added "${targetMatch.task.title}" to sub-agenda.`);
            } else {
              await this.engine.readdExistingTask(targetMatch.task.id, mode.placement);
              if (mode.placement.target === 'now-after') {
                this.followTaskInTimeline(targetMatch.task.id);
              } else if (mode.placement.target === 'later-after') {
                const laterIds = getActiveLaterTaskIds(this.engine.state);
                const insertedIdx = laterIds.indexOf(targetMatch.task.id);
                if (insertedIdx !== -1) {
                  this.ui.laterSelectedIndex = insertedIdx;
                }
              }
              const targetLabel =
                mode.placement.target === 'now-after'
                  ? 'Agenda'
                  : mode.placement.target === 'later-after'
                    ? 'Later'
                    : 'Triage';
              this.setStatus(`Re-added "${targetMatch.task.title}" to ${targetLabel}.`);
            }
          } else if (subParentId) {
            const placement = mode.placement as {
              readonly target: 'now-after';
              readonly afterTaskId?: string | null;
              readonly beforeTaskId?: string | null;
            };
            const child = await this.engine.addSubtaskToParent(
              subParentId,
              value,
              {
                afterTaskId: placement.afterTaskId,
                beforeTaskId: placement.beforeTaskId,
              },
              this.getSafeNowDate(),
            );
            this.followTaskInTimeline(child.id);
            this.setStatus(this.getTranslator()('status.addedSubtask', { title: child.title }));
          } else {
            const task = await this.engine.insertThought(
              value,
              mode.placement,
              this.getSafeNowDate(),
            );
            if (mode.placement.target === 'now-after') {
              this.followTaskInTimeline(task.id);
            } else if (mode.placement.target === 'later-after') {
              const laterIds = getActiveLaterTaskIds(this.engine.state);
              const insertedIdx = laterIds.indexOf(task.id);
              if (insertedIdx !== -1) {
                this.ui.laterSelectedIndex = insertedIdx;
              }
            }
            this.setStatus(formatQuickAddStatus(task.title, mode.placement, this.getTranslator()));
          }
        } else if (mode.kind === 'materialize') {
          if (value.length === 0) {
            this.setStatus('Empty title ignored.');
            return 'continue';
          }
          const freshGhost = this.getTimeline().find(
            (slot) =>
              slot.kind === 'ghost' &&
              slot.beforeStoneTaskId === mode.ghost.beforeStoneTaskId &&
              slot.beforeLiquidTaskId === mode.ghost.beforeLiquidTaskId,
          );
          const ghostToMaterialize = freshGhost?.kind === 'ghost' ? freshGhost : mode.ghost;
          const subParentId = this.getActiveSubAgendaParentId();
          const task = subParentId
            ? await this.engine.materializeGhostInSubAgenda(
                subParentId,
                ghostToMaterialize,
                value,
                this.getSafeNowDate(),
              )
            : await this.engine.materializeGhost(ghostToMaterialize, value, this.getSafeNowDate());
          this.followTaskInTimeline(task.id);
          this.setStatus(`Materialized Ghost (${formatDuration(task.duration)}) → "${task.title}".`);
        } else if (mode.kind === 'anchor') {
          const dueIso = parseDueInput(value, mode.referenceDate, this.timeOptions);
          await this.engine.setAnchored(mode.taskId, true, dueIso);
          this.followTaskInTimeline(mode.taskId);
          const hhmm = formatHHMM(
            new Date(parseTimestampInTimeZone(dueIso, this.timeOptions)),
            this.timeOptions,
          );
          this.setStatus(`Anchored "${mode.taskTitle}" as Stone at ${hhmm}.`);
        } else if (mode.kind === 'rename') {
          if (value.length === 0) {
            this.setStatus('Empty title ignored.');
            return 'continue';
          }
          const prevTitle = getOwnTask(this.engine.state, mode.taskId)?.title;
          if (prevTitle === value) {
            this.setStatus('Title unchanged.');
            return 'continue';
          }
          await this.engine.updateTaskTitle(mode.taskId, value);
          this.setStatus(`Renamed task → "${value}".`);
        } else if (mode.kind === 'export-agenda') {
          if (value.length === 0) {
            this.setStatus('Export path cannot be empty.', 'error');
            return 'continue';
          }
          const rawBasename = value.replace(/\\/g, '/').split('/').pop() ?? '';
          if (
            value.includes('\0') ||
            value.endsWith('/') ||
            value.endsWith('\\') ||
            rawBasename === '.' ||
            rawBasename === '..'
          ) {
            this.setStatus(`Refusing unsafe export path "${value}".`, 'error');
            return 'continue';
          }
          if (isReservedWorkspaceFilename(value)) {
            this.setStatus(
              `Refusing to overwrite reserved workspace file "${value}" with an export.`,
              'error',
            );
            return 'continue';
          }
          const targetPath = value.toLowerCase().endsWith('.md') ? value : `${value}.md`;
          if (isReservedWorkspaceFilename(targetPath)) {
            this.setStatus(
              `Refusing to overwrite reserved workspace file "${targetPath}" with an export.`,
              'error',
            );
            return 'continue';
          }
          const now = this.getNow();
          const slots = this.getRawTimeline();
          const taskCount = slots.filter((s) => s.kind === 'task').length;
          const subParentId = this.getActiveSubAgendaParentId();
          const markdown = subParentId
            ? this.engine.exportSubAgendaMarkdown(subParentId, now)
            : this.engine.exportAgendaMarkdown(now);
          const resolvedTargetPath = this.resolveExportTargetPath(targetPath);
          const writtenPath = await this.writeMarkdownFile(resolvedTargetPath, markdown);
          this.setStatus(
            this.getTranslator()('status.exportedAgenda', { count: taskCount, path: writtenPath }),
          );
        } else if (mode.kind === 'load-file') {
          const browseDir = mode.browseDir ?? resolve(expandHomePath(this.ui.workspaceDir));
          const view = resolveLoadFilePickerView(mode);

          if (view.activeKind === 'tree') {
            const row = view.treeRows[view.selectedIndex];
            if (!row) {
              this.setStatus('No file selected.', 'error');
              return 'continue';
            }
            if (row.kind === 'parent') {
              await this.navigateLoadFileBrowseDir(mode, dirname(browseDir));
              return 'continue';
            }
            if (row.kind === 'dir') {
              this.ui.inputMode = await this.toggleTreeFolderExpanded(mode, row.path);
              return 'continue';
            }
            const readPath = this.resolveLoadTargetPath(row.path, browseDir);
            await this.executeLoadMarkdownFile(mode.targetPhase, readPath, row.path);
          } else if (view.activeKind === 'path') {
            const chosen = view.pathMatches[view.selectedIndex];
            if (chosen && chosen.entry.kind === 'dir') {
              const nextBuf = `${view.pathQuery.dirPrefix}${chosen.entry.name}/`;
              const updated: LoadFileInputMode = {
                ...mode,
                buffer: nextBuf,
                cursor: nextBuf.length,
                selectedMatchIndex: 0,
              };
              this.ui.inputMode = await this.syncLoadFilePathPrefix(updated);
              return 'continue';
            }
            const rawTarget = chosen
              ? `${view.pathQuery.dirPrefix}${chosen.entry.name}`
              : value;
            if (rawTarget.length === 0) {
              this.setStatus('File path cannot be empty.', 'error');
              return 'continue';
            }
            const readPath = this.resolveLoadTargetPath(rawTarget, browseDir);
            await this.executeLoadMarkdownFile(mode.targetPhase, readPath, rawTarget);
          } else {
            const chosenMatch = view.fuzzyMatches[view.selectedIndex];
            const targetFile = chosenMatch?.name ?? value;
            if (targetFile.length === 0) {
              this.setStatus('File path cannot be empty.', 'error');
              return 'continue';
            }
            const readPath = this.resolveLoadTargetPath(targetFile, browseDir);
            await this.executeLoadMarkdownFile(mode.targetPhase, readPath, targetFile);
          }
        } else if (mode.kind === 'group-tasks') {
          const view = resolveGroupTasksPickerView(this.engine.state, mode);
          const chosen = view.rows[view.selectedIndex];
          if (chosen?.kind === 'create') {
            const result = await this.engine.groupTasksIntoNewParent(
              mode.childTaskIds,
              chosen.title,
              {
                sourceParentId: mode.sourceParentId,
                timestamp: this.getSafeNowDate(),
              },
            );
            this.ui.selectedTaskIds = [];
            this.followTaskInTimeline(result.parentTaskId);
            this.setStatus(
              `Grouped ${result.groupedTaskIds.length} task(s) into new sub-agenda "${chosen.title}".`,
            );
          } else if (chosen?.kind === 'existing') {
            const targetTitle = chosen.candidate.task.title;
            const result = await this.engine.groupTasksIntoParent(
              mode.childTaskIds,
              chosen.candidate.task.id,
              { sourceParentId: mode.sourceParentId },
            );
            this.ui.selectedTaskIds = [];
            this.followTaskInTimeline(result.parentTaskId);
            this.setStatus(
              `Grouped ${result.groupedTaskIds.length} task(s) into "${targetTitle}".`,
            );
          } else if (value.length > 0) {
            const result = await this.engine.groupTasksIntoNewParent(mode.childTaskIds, value, {
              sourceParentId: mode.sourceParentId,
              timestamp: this.getSafeNowDate(),
            });
            this.ui.selectedTaskIds = [];
            this.followTaskInTimeline(result.parentTaskId);
            this.setStatus(
              `Grouped ${result.groupedTaskIds.length} task(s) into new sub-agenda "${value}".`,
            );
          } else {
            this.setStatus('Select a target task or type a new sub-agenda name.', 'error');
          }
        }
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      }
      return 'continue';
    }

    const edited = applyTextEditKey(mode.buffer, mode.cursor, key);
    if (edited) {
      if (mode.kind === 'load-file') {
        const textChanged = edited.text !== mode.buffer;
        const nextMode: LoadFileInputMode = {
          ...mode,
          buffer: edited.text,
          cursor: edited.cursor,
          selectedMatchIndex: textChanged ? 0 : (mode.selectedMatchIndex ?? 0),
        };
        this.ui.inputMode = textChanged
          ? await this.syncLoadFilePathPrefix(nextMode)
          : nextMode;
      } else if (mode.kind === 'append' || mode.kind === 'group-tasks') {
        const textChanged = edited.text !== mode.buffer;
        this.ui.inputMode = {
          ...mode,
          buffer: edited.text,
          cursor: edited.cursor,
          selectedMatchIndex: textChanged ? 0 : (mode.selectedMatchIndex ?? 0),
        };
      } else {
        this.ui.inputMode = {
          ...mode,
          buffer: edited.text,
          cursor: edited.cursor,
        };
      }
    }
    return 'continue';
  }

  private async handleTriageKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    if (this.matchesAction(key, 'app.quit')) {
      return this.requestQuit();
    }
    if (this.matchesAction(key, 'overlay.help')) {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.dump')) {
      await this.switchToPhase('dump');
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.agenda')) {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'drawer.later')) {
      this.ui.showLater = true;
      this.ui.searchQuery = '';
      this.setStatus('Opened Later list.');
      return 'continue';
    }
    if (this.matchesAction(key, 'task.inspect')) {
      this.ui.showInspector = !this.ui.showInspector;
      this.setStatus(this.ui.showInspector ? 'Opened task inspector.' : 'Closed task inspector.');
      return 'continue';
    }
    if (this.matchesAction(key, 'task.quickAdd')) {
      await this.openAppendPrompt();
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.loadFile')) {
      await this.openLoadFilePrompt('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.loadFile')) {
      await this.openLoadFilePrompt('triage');
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.export')) {
      this.openExportAgendaPrompt();
      return 'continue';
    }
    if (this.matchesAction(key, 'task.rename')) {
      const topId = this.engine.state.triageQueue[0];
      const topTask = topId ? getOwnTask(this.engine.state, topId) : undefined;
      if (topTask) {
        this.ui.inputMode = {
          kind: 'rename',
          taskId: topTask.id,
          buffer: topTask.title,
          cursor: topTask.title.length,
        };
      }
      return 'continue';
    }
    const topTriageId = this.engine.state.triageQueue[0];
    if (topTriageId && this.matchesAction(key, 'task.openSubAgenda')) {
      await this.openTaskAsSubAgenda(topTriageId);
      return 'continue';
    }
    if (
      (key.name === 'return' || key.name === 'enter') &&
      this.engine.state.triageQueue.length === 0
    ) {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'task.openEdit') && key.name !== 'return' && key.name !== 'enter') {
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        await this.openTaskInEditor(topId);
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'workspace.reload')) {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (this.matchesAction(key, 'history.undo')) {
      await this.performUndo();
      return 'continue';
    }
    if (this.matchesAction(key, 'history.redo')) {
      await this.performRedo();
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.acceptAll')) {
      const count = this.engine.state.triageQueue.length;
      if (count > 0) {
        this.initTriageTracking();
        await this.engine.acceptAllTriage();
        this.checkTriageFinishedPrompt();
        if (this.ui.inputMode.kind !== 'triage-finish') {
          this.setStatus(`Accepted all ${count} item(s) into Now.`);
        }
      } else {
        await this.switchToPhase('agenda');
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.now')) {
      this.initTriageTracking();
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        const title = getOwnTask(this.engine.state, topId)?.title ?? topId;
        await this.engine.triageNext('now');
        this.checkTriageFinishedPrompt();
        if (this.ui.inputMode.kind !== 'triage-finish') {
          this.setStatus(`→ Now: "${title}"`);
        }
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.later')) {
      this.initTriageTracking();
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        const title = getOwnTask(this.engine.state, topId)?.title ?? topId;
        await this.engine.triageNext('later');
        this.checkTriageFinishedPrompt();
        if (this.ui.inputMode.kind !== 'triage-finish') {
          this.setStatus(`← Later: "${title}"`);
        }
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'task.durationUp')) {
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        await this.stepTaskDurationWithStatus(topId, 'up');
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'task.durationDown')) {
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        await this.stepTaskDurationWithStatus(topId, 'down');
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'task.done')) {
      this.initTriageTracking();
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        const title = getOwnTask(this.engine.state, topId)?.title ?? topId;
        await this.engine.setStatus(topId, 'done', undefined, this.getSafeNowDate());
        this.checkTriageFinishedPrompt();
        if (this.ui.inputMode.kind !== 'triage-finish') {
          this.setStatus(`Marked "${title}" done.`);
        }
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'task.toggleStone')) {
      const topId = this.engine.state.triageQueue[0];
      const topTask = topId ? getOwnTask(this.engine.state, topId) : undefined;
      if (topTask?.anchored) {
        await this.engine.setAnchored(topTask.id, false);
        this.setStatus(`Unanchored "${topTask.title}" back to Liquid.`);
      } else if (topTask) {
        const nowKey = formatActionKeyLabel(this.keybindings, 'triage.now', 1);
        this.setStatus(`Send to Now (${nowKey}) to anchor as a Stone on the timeline.`);
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'task.setStoneTime')) {
      const topId = this.engine.state.triageQueue[0];
      if (topId && getOwnTask(this.engine.state, topId)) {
        const nowKey = formatActionKeyLabel(this.keybindings, 'triage.now', 1);
        this.setStatus(`Send to Now (${nowKey}) to schedule as a Stone on the timeline.`);
      }
      return 'continue';
    }

    return 'continue';
  }

  private async handleGlobalOrLaterKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    if (this.matchesAction(key, 'app.quit')) {
      return this.requestQuit();
    }
    if (this.matchesAction(key, 'overlay.help')) {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.dump')) {
      await this.switchToPhase('dump');
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.triage')) {
      await this.switchToPhase('triage');
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.agenda')) {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'history.undo')) {
      await this.performUndo();
      return 'continue';
    }
    if (this.matchesAction(key, 'history.redo')) {
      await this.performRedo();
      return 'continue';
    }
    if (this.matchesAction(key, 'task.quickAdd')) {
      await this.openAppendPrompt();
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.loadFile')) {
      await this.openLoadFilePrompt('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.loadFile')) {
      await this.openLoadFilePrompt('triage');
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.export')) {
      this.openExportAgendaPrompt();
      return 'continue';
    }
    if (this.matchesAction(key, 'workspace.reload')) {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (this.matchesAction(key, 'drawer.later')) {
      this.ui.showLater = false;
      this.ui.searchQuery = '';
      this.setStatus('Closed Later list.');
      return 'continue';
    }
    if (this.matchesAction(key, 'task.inspect')) {
      this.ui.showInspector = !this.ui.showInspector;
      this.setStatus(this.ui.showInspector ? 'Opened task inspector.' : 'Closed task inspector.');
      return 'continue';
    }

    return this.handleLaterDrawerKey(key);
  }

  private async handleAgendaKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    if (this.matchesAction(key, 'app.quit')) {
      return this.requestQuit();
    }
    if (this.matchesAction(key, 'overlay.help')) {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.dump')) {
      await this.switchToPhase('dump');
      return 'continue';
    }
    if (this.matchesAction(key, 'phase.triage')) {
      await this.switchToPhase('triage');
      return 'continue';
    }
    if (key.name === 'escape') {
      if (this.ui.searchQuery.length > 0) {
        this.ui.searchQuery = '';
        this.setStatus('Search cleared.');
        return 'continue';
      }
      if (this.ui.selectedTaskIds.length > 0) {
        const cleared = this.ui.selectedTaskIds.length;
        this.ui.selectedTaskIds = [];
        this.setStatus(`Cleared ${cleared} marked task(s).`);
        return 'continue';
      }
      if (this.ui.arrangeMode) {
        this.ui.arrangeMode = false;
        this.setStatus('Scroll mode restored.');
        return 'continue';
      }
      if (this.closeSubAgenda()) {
        return 'continue';
      }
    }
    if (this.matchesAction(key, 'subAgenda.back') && this.ui.subAgendaStack.length > 0) {
      this.closeSubAgenda();
      return 'continue';
    }
    if (this.matchesAction(key, 'history.undo')) {
      await this.performUndo();
      return 'continue';
    }
    if (this.matchesAction(key, 'history.redo')) {
      await this.performRedo();
      return 'continue';
    }
    if (this.matchesAction(key, 'task.quickAdd')) {
      await this.openAppendPrompt();
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.loadFile')) {
      await this.openLoadFilePrompt('agenda');
      return 'continue';
    }
    if (this.matchesAction(key, 'triage.loadFile')) {
      await this.openLoadFilePrompt('triage');
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.export')) {
      this.openExportAgendaPrompt();
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.clearDone')) {
      await this.clearDoneFromAgenda();
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.toggleHideDone')) {
      this.ui.hideDone = !this.ui.hideDone;
      this.getTimeline();
      this.setStatus(
        this.ui.hideDone
          ? 'Completed tasks hidden in Agenda.'
          : 'Showing completed tasks in Agenda.',
      );
      return 'continue';
    }
    if (this.matchesAction(key, 'agenda.toggleArrangeMode')) {
      this.ui.arrangeMode = !this.ui.arrangeMode;
      const navPair = `${formatActionKeyLabel(this.keybindings, 'nav.down', 1)}/${formatActionKeyLabel(this.keybindings, 'nav.up', 1)}`;
      const markKey = formatActionKeyLabel(this.keybindings, 'agenda.toggleSelect', 1);
      const groupKey = formatActionKeyLabel(this.keybindings, 'task.group', 1);
      this.setStatus(
        this.ui.arrangeMode
          ? `Arrange mode: ${navPair} move · ${markKey} mark · ${groupKey}/→ group · ← elevate (Esc to exit).`
          : 'Scroll mode restored.',
      );
      return 'continue';
    }
    if (this.matchesAction(key, 'view.search')) {
      this.ui.inputMode = { kind: 'search', buffer: '', cursor: 0 };
      return 'continue';
    }
    if (this.matchesAction(key, 'view.searchNext') && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(1, false);
      return 'continue';
    }
    if (this.matchesAction(key, 'view.searchPrev') && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(-1, false);
      return 'continue';
    }
    if (this.matchesAction(key, 'workspace.reload')) {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (this.matchesAction(key, 'drawer.later')) {
      this.ui.showLater = true;
      this.ui.searchQuery = '';
      this.ui.selectedTaskIds = [];
      this.ui.arrangeMode = false;
      this.setStatus('Opened Later list.');
      return 'continue';
    }
    if (this.matchesAction(key, 'task.inspect')) {
      this.ui.showInspector = !this.ui.showInspector;
      this.setStatus(this.ui.showInspector ? 'Opened task inspector.' : 'Closed task inspector.');
      return 'continue';
    }

    const slots = this.getTimeline();
    const selected = slots[this.ui.selectedIndex];

    if (this.matchesAction(key, 'nav.down')) {
      if (this.ui.arrangeMode && this.ui.selectedTaskIds.length === 0 && selected?.kind === 'task') {
        if (selected.anchored) {
          if (this.ui.selectedIndex < slots.length - 1) {
            selectTimelineSlot(this.ui, slots, this.ui.selectedIndex + 1);
            this.setStatus('Skipped anchored Stone (unanchor to move).');
          } else {
            this.setStatus('Stones are anchored to due time (unanchor to move).');
          }
        } else if (isPinnedDoneTask(selected.task)) {
          if (this.ui.selectedIndex < slots.length - 1) {
            selectTimelineSlot(this.ui, slots, this.ui.selectedIndex + 1);
            this.setStatus('Skipped pinned completed task.');
          } else {
            this.setStatus('Completed task is pinned at completion time.');
          }
        } else {
          await this.reorderLiquidRelative(selected.task.id, 1);
        }
        return 'continue';
      }
      if (slots.length > 0) {
        selectTimelineSlot(this.ui, slots, this.ui.selectedIndex + 1);
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'nav.up')) {
      if (this.ui.arrangeMode && this.ui.selectedTaskIds.length === 0 && selected?.kind === 'task') {
        if (selected.anchored) {
          if (this.ui.selectedIndex > 0) {
            selectTimelineSlot(this.ui, slots, this.ui.selectedIndex - 1);
            this.setStatus('Skipped anchored Stone (unanchor to move).');
          } else {
            this.setStatus('Stones are anchored to due time (unanchor to move).');
          }
        } else if (isPinnedDoneTask(selected.task)) {
          if (this.ui.selectedIndex > 0) {
            selectTimelineSlot(this.ui, slots, this.ui.selectedIndex - 1);
            this.setStatus('Skipped pinned completed task.');
          } else {
            this.setStatus('Completed task is pinned at completion time.');
          }
        } else {
          await this.reorderLiquidRelative(selected.task.id, -1);
        }
        return 'continue';
      }
      if (slots.length > 0) {
        selectTimelineSlot(this.ui, slots, this.ui.selectedIndex - 1);
      }
      return 'continue';
    }
    if (this.ui.arrangeMode && !key.ctrl && !key.meta) {
      const seq = key.sequence ?? '';
      const isRight = key.name === 'right' || seq === 'l';
      const isLeft = key.name === 'left' || seq === 'h';
      const isEnter = key.name === 'return' || key.name === 'enter';

      if ((isRight || isEnter) && this.ui.selectedTaskIds.length > 0) {
        const groupKey = formatActionKeyLabel(this.keybindings, 'task.group', 1);
        if (selected?.kind !== 'task') {
          this.setStatus(
            `Move cursor to an unmarked task to group, or press ${groupKey}.`,
            'error',
          );
          return 'continue';
        }
        if (this.ui.selectedTaskIds.includes(selected.task.id)) {
          this.setStatus(
            `Cannot group into a marked task — move to another task or press ${groupKey}.`,
            'error',
          );
          return 'continue';
        }
        if (isExternalTask(selected.task)) {
          this.setStatus(
            `Read-only external note "${selected.task.title}" cannot be used as a Sub-Agenda group — move to an editable task or press ${groupKey}.`,
            'error',
          );
          return 'continue';
        }
        try {
          const sourceParentId = this.getActiveSubAgendaParentId();
          const result = await this.engine.groupTasksIntoParent(
            this.ui.selectedTaskIds,
            selected.task.id,
            { sourceParentId },
          );
          if (result.groupedTaskIds.length > 0) {
            this.ui.selectedTaskIds = [];
            this.followTaskInTimeline(result.parentTaskId);
            this.setStatus(
              `Grouped ${result.groupedTaskIds.length} task(s) into "${selected.task.title}".`,
            );
          } else {
            this.setStatus(`No tasks grouped into "${selected.task.title}".`);
          }
        } catch (err) {
          this.setStatus(err instanceof Error ? err.message : String(err), 'error');
        }
        return 'continue';
      }

      if (isRight && this.ui.selectedTaskIds.length === 0 && selected?.kind === 'task') {
        const groupKey = formatActionKeyLabel(this.keybindings, 'task.group', 1);
        let prevTaskSlot: TaskSlot | null = null;
        for (let i = this.ui.selectedIndex - 1; i >= 0; i--) {
          const candidate = slots[i];
          if (candidate?.kind === 'task') {
            prevTaskSlot = candidate;
            break;
          }
        }
        if (!prevTaskSlot) {
          this.setStatus(
            `No task above to nest into (press ${groupKey} to choose or create a group).`,
          );
          return 'continue';
        }
        if (isExternalTask(prevTaskSlot.task)) {
          this.setStatus(
            `Read-only external note "${prevTaskSlot.task.title}" cannot be used as a Sub-Agenda group (press ${groupKey} to choose or create a group).`,
            'error',
          );
          return 'continue';
        }
        try {
          const sourceParentId = this.getActiveSubAgendaParentId();
          const result = await this.engine.groupTasksIntoParent(
            [selected.task.id],
            prevTaskSlot.task.id,
            { sourceParentId },
          );
          if (result.groupedTaskIds.length > 0) {
            this.followTaskInTimeline(prevTaskSlot.task.id);
            this.setStatus(`Nested "${selected.task.title}" into "${prevTaskSlot.task.title}".`);
          }
        } catch (err) {
          this.setStatus(err instanceof Error ? err.message : String(err), 'error');
        }
        return 'continue';
      }

      if (isLeft) {
        const subParentId = this.getActiveSubAgendaParentId();
        if (!subParentId) {
          this.setStatus('Already at root Agenda.');
          return 'continue';
        }
        const batch =
          this.ui.selectedTaskIds.length > 0
            ? [...this.ui.selectedTaskIds]
            : selected?.kind === 'task'
              ? [selected.task.id]
              : [];
        if (batch.length > 0) {
          await this.elevateBatchUpOneLevel(batch, subParentId);
        }
        return 'continue';
      }
    }
    if (this.matchesAction(key, 'nav.halfPageDown')) {
      if (slots.length > 0) {
        selectTimelineSlot(this.ui, slots, this.ui.selectedIndex + HALF_PAGE_STEP);
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'nav.halfPageUp')) {
      if (slots.length > 0) {
        selectTimelineSlot(this.ui, slots, this.ui.selectedIndex - HALF_PAGE_STEP);
      }
      return 'continue';
    }
    if (this.matchesAction(key, 'nav.top')) {
      selectTimelineSlot(this.ui, slots, 0);
      return 'continue';
    }
    if (this.matchesAction(key, 'nav.bottom')) {
      selectTimelineSlot(this.ui, slots, slots.length - 1);
      return 'continue';
    }

    if (this.matchesAction(key, 'agenda.toggleSelect')) {
      if (selected?.kind === 'task') {
        const existingIdx = this.ui.selectedTaskIds.indexOf(selected.task.id);
        if (existingIdx !== -1) {
          this.ui.selectedTaskIds.splice(existingIdx, 1);
        } else {
          this.ui.selectedTaskIds.push(selected.task.id);
          if (this.ui.selectedIndex < slots.length - 1) {
            selectTimelineSlot(this.ui, slots, this.ui.selectedIndex + 1);
          }
        }
        const count = this.ui.selectedTaskIds.length;
        if (count === 0) {
          this.setStatus('Marked selection cleared.');
        } else {
          const groupKey = formatActionKeyLabel(this.keybindings, 'task.group', 1);
          const elevateHint =
            this.ui.subAgendaStack.length > 0
              ? ` · ${formatActionKeyLabel(this.keybindings, 'task.elevate', 1)}: elevate · ${formatActionKeyLabel(this.keybindings, 'task.elevateToRoot', 1)}: root top`
              : '';
          this.setStatus(`${count} task(s) marked (${groupKey}: group${elevateHint} · Esc: clear).`);
        }
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'task.group')) {
      const batch =
        this.ui.selectedTaskIds.length > 0
          ? [...this.ui.selectedTaskIds]
          : selected?.kind === 'task'
            ? [selected.task.id]
            : [];
      if (batch.length === 0) {
        this.setStatus('Highlight or mark a task to group into a sub-agenda.');
        return 'continue';
      }
      this.ui.inputMode = {
        kind: 'group-tasks',
        childTaskIds: batch,
        sourceParentId: this.getActiveSubAgendaParentId(),
        buffer: '',
        cursor: 0,
        selectedMatchIndex: 0,
      };
      return 'continue';
    }

    if (this.matchesAction(key, 'task.elevate')) {
      const subParentId = this.getActiveSubAgendaParentId();
      if (subParentId) {
        const batch =
          this.ui.selectedTaskIds.length > 0
            ? [...this.ui.selectedTaskIds]
            : selected?.kind === 'task'
              ? [selected.task.id]
              : [];
        if (batch.length === 0) {
          this.setStatus('Highlight or mark a subtask to elevate.');
          return 'continue';
        }
        await this.elevateBatchUpOneLevel(batch, subParentId);
        return 'continue';
      }
      if (this.ui.selectedTaskIds.length === 0 && selected?.kind === 'task') {
        try {
          const result = await this.engine.ungroupParentTask(selected.task.id, null);
          if (result.ungroupedTaskIds.length > 0) {
            this.followTaskInTimeline(selected.task.id);
            this.setStatus(
              `Ungrouped ${result.ungroupedTaskIds.length} subtask(s) out of "${selected.task.title}".`,
            );
          } else {
            this.setStatus(`"${selected.task.title}" has no direct subtasks to ungroup.`);
          }
        } catch (err) {
          this.setStatus(err instanceof Error ? err.message : String(err), 'error');
        }
        return 'continue';
      }
      this.setStatus('Open a sub-agenda to elevate tasks, or highlight a parent task to ungroup.');
      return 'continue';
    }

    if (this.matchesAction(key, 'task.elevateToRoot')) {
      const subParentId = this.getActiveSubAgendaParentId();
      if (!subParentId) {
        this.setStatus('Already at root Agenda.');
        return 'continue';
      }
      const batch =
        this.ui.selectedTaskIds.length > 0
          ? [...this.ui.selectedTaskIds]
          : selected?.kind === 'task'
            ? [selected.task.id]
            : [];
      if (batch.length === 0) {
        this.setStatus('Highlight or mark a subtask to elevate to root Agenda.');
        return 'continue';
      }
      try {
        const result = await this.engine.elevateTasksFromSubAgenda(batch, subParentId, {
          target: 'root',
          placement: 'top',
        });
        this.ui.selectedTaskIds = [];
        this.setStatus(
          result.elevatedTaskIds.length > 0
            ? `Elevated ${result.elevatedTaskIds.length} task(s) to top of root Agenda.`
            : 'No subtasks elevated.',
        );
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      }
      return 'continue';
    }

    if (!selected) {
      return 'continue';
    }

    // Ghost slot actions
    if (selected.kind === 'ghost') {
      if (this.matchesAction(key, 'ghost.materialize')) {
        this.ui.inputMode = { kind: 'materialize', ghost: selected, buffer: '', cursor: 0 };
      } else if (
        this.matchesAction(key, 'task.reorderDown') ||
        this.matchesAction(key, 'task.reorderUp') ||
        this.matchesAction(key, 'task.durationUp') ||
        this.matchesAction(key, 'task.durationDown') ||
        this.matchesAction(key, 'task.toggleStone') ||
        this.matchesAction(key, 'task.setStoneTime') ||
        this.matchesAction(key, 'task.done') ||
        this.matchesAction(key, 'task.defer') ||
        this.matchesAction(key, 'agenda.remove') ||
        this.matchesAction(key, 'task.rename') ||
        this.matchesAction(key, 'task.openEdit') ||
        this.matchesAction(key, 'task.openSubAgenda')
      ) {
        const fillKeys = formatActionKeyLabel(this.keybindings, 'ghost.materialize', 2, ' or ');
        this.setStatus(`Ghost slot is ephemeral — press ${fillKeys} to materialize it.`);
      }
      return 'continue';
    }

    // Concrete TaskSlot actions
    return this.handleTaskSlotKey(key, selected);
  }

  private async elevateBatchUpOneLevel(
    batch: readonly string[],
    subParentId: string,
  ): Promise<void> {
    try {
      const stack = this.ui.subAgendaStack;
      const grandParentId = stack.length >= 2 ? stack[stack.length - 2]! : null;
      const destination = grandParentId
        ? ({ target: 'parent', targetParentId: grandParentId, afterTaskId: subParentId } as const)
        : ({ target: 'root', placement: 'after-parent', anchorTaskId: subParentId } as const);
      const result = await this.engine.elevateTasksFromSubAgenda(batch, subParentId, destination);
      this.ui.selectedTaskIds = [];
      if (result.elevatedTaskIds.length === 0) {
        this.setStatus('No subtasks elevated.');
        return;
      }
      const targetName = grandParentId
        ? `"${getOwnTask(this.engine.state, grandParentId)?.title ?? grandParentId}"`
        : 'root Agenda';
      this.setStatus(`Elevated ${result.elevatedTaskIds.length} task(s) to ${targetName}.`);
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private followTaskInTimeline(taskId: string): void {
    const nextSlots = this.getTimeline();
    const idx = nextSlots.findIndex((s) => s.kind === 'task' && s.task.id === taskId);
    if (idx !== -1) {
      selectTimelineSlot(this.ui, nextSlots, idx);
    }
  }

  private async handleTaskSlotKey(
    key: KeyEvent,
    selected: TaskSlot,
  ): Promise<'continue' | 'quit'> {
    const task = selected.task;

    if (this.matchesAction(key, 'task.durationUp')) {
      await this.stepTaskDurationWithStatus(task.id, 'up', true);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.durationDown')) {
      await this.stepTaskDurationWithStatus(task.id, 'down', true);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.done')) {
      const nextStatus = task.status === 'done' ? 'todo' : 'done';
      await this.engine.setStatus(task.id, nextStatus, undefined, this.getSafeNowDate());
      this.followTaskInTimeline(task.id);
      this.setStatus(
        nextStatus === 'done' ? `Marked "${task.title}" done.` : `Reopened "${task.title}".`,
      );
      return 'continue';
    }

    if (this.matchesAction(key, 'task.defer')) {
      if (!this.engine.state.nowOrder.includes(task.id)) {
        const backKey = formatActionKeyLabel(this.keybindings, 'subAgenda.back', 1);
        this.setStatus(`Subtask is not in root Now agenda (${backKey} to return).`);
        return 'continue';
      }
      if (task.status === 'done') {
        this.setStatus(
          `Cannot defer completed task "${task.title}" to Later (reopen or clear it instead).`,
          'error',
        );
        return 'continue';
      }
      await this.engine.deferNowToLater(task.id);
      this.setStatus(`Deferred "${task.title}" to Later.`);
      return 'continue';
    }

    if (this.matchesAction(key, 'agenda.remove')) {
      const subParentId = this.getActiveSubAgendaParentId();
      const undoKey = formatActionKeyLabel(this.keybindings, 'history.undo', 1);
      await this.engine.removeFromAgenda(task.id, subParentId);
      this.setStatus(
        subParentId
          ? `Removed "${task.title}" from sub-agenda (${undoKey} to undo).`
          : `Removed "${task.title}" from Agenda (${undoKey} to undo).`,
      );
      return 'continue';
    }

    if (this.matchesAction(key, 'task.setStoneTime')) {
      const initial = formatHHMM(selected.start, this.timeOptions);
      this.ui.inputMode = {
        kind: 'anchor',
        taskId: task.id,
        taskTitle: task.title,
        buffer: initial,
        cursor: initial.length,
        referenceDate: selected.start,
      };
      return 'continue';
    }

    if (this.matchesAction(key, 'task.toggleStone')) {
      const subParentId = this.getActiveSubAgendaParentId();
      if (task.anchored) {
        await this.engine.setAnchored(task.id, false);
        this.followTaskInTimeline(task.id);
        this.setStatus(`Unanchored "${task.title}" back to Liquid.`);
      } else {
        if (subParentId) {
          await this.engine.anchorAtSubAgendaPosition(subParentId, task.id, this.getNow());
        } else {
          await this.engine.anchorAtCurrentPosition(task.id, this.getNow());
        }
        this.followTaskInTimeline(task.id);
        const persistedDue = getOwnTask(this.engine.state, task.id)?.due;
        const hhmm = persistedDue
          ? formatHHMM(
              new Date(parseTimestampInTimeZone(persistedDue, this.timeOptions)),
              this.timeOptions,
            )
          : formatHHMM(selected.start, this.timeOptions);
        this.setStatus(`Anchored "${task.title}" as Stone at ${hhmm}.`);
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'task.rename')) {
      this.ui.inputMode = {
        kind: 'rename',
        taskId: task.id,
        buffer: task.title,
        cursor: task.title.length,
      };
      return 'continue';
    }

    if (this.matchesAction(key, 'task.openSubAgenda')) {
      await this.openTaskAsSubAgenda(task.id);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.openEdit')) {
      await this.openTaskInEditor(task.id);
      return 'continue';
    }

    if (
      this.matchesAction(key, 'task.reorderDown') ||
      this.matchesAction(key, 'task.reorderUp')
    ) {
      if (task.anchored) {
        const timeKey = formatActionKeyLabel(this.keybindings, 'task.setStoneTime', 1);
        const toggleKey = formatActionKeyLabel(this.keybindings, 'task.toggleStone', 1);
        this.setStatus(
          `Stones are ordered chronologically by due time (press ${timeKey} to reschedule or ${toggleKey} to unanchor).`,
        );
        return 'continue';
      }
      if (isPinnedDoneTask(task)) {
        this.setStatus('Completed task is pinned at completion time.');
        return 'continue';
      }
      const delta: 1 | -1 = this.matchesAction(key, 'task.reorderDown') ? 1 : -1;
      await this.reorderLiquidRelative(task.id, delta);
      return 'continue';
    }

    return 'continue';
  }

  reconcileUiAfterReload(changed = false): void {
    this.reconcileSubAgendaStack();
    if (this.engine.state.phase !== 'agenda') {
      this.ui.arrangeMode = false;
      this.ui.selectedTaskIds = [];
    }
    const mode = this.ui.inputMode;
    if (mode.kind === 'rename' || mode.kind === 'anchor') {
      const task = getOwnTask(this.engine.state, mode.taskId);
      if (!task) {
        this.ui.inputMode = { kind: 'none' };
      }
    } else if (mode.kind === 'append') {
      const view = resolveAppendPickerView(this.engine.state, mode, this.ui.subAgendaStack);
      if (view.selectedIndex !== (mode.selectedMatchIndex ?? 0)) {
        this.ui.inputMode = {
          ...mode,
          selectedMatchIndex: view.selectedIndex,
        };
      }
    } else if (mode.kind === 'group-tasks') {
      const validChildIds = mode.childTaskIds.filter((id) =>
        Boolean(getOwnTask(this.engine.state, id)),
      );
      const sourceMissing = Boolean(
        mode.sourceParentId && !getOwnTask(this.engine.state, mode.sourceParentId),
      );
      if (this.engine.state.phase !== 'agenda' || validChildIds.length === 0 || sourceMissing) {
        this.ui.inputMode = { kind: 'none' };
      } else {
        const updatedMode =
          validChildIds.length !== mode.childTaskIds.length
            ? { ...mode, childTaskIds: validChildIds }
            : mode;
        const view = resolveGroupTasksPickerView(this.engine.state, updatedMode);
        if (updatedMode !== mode || view.selectedIndex !== (mode.selectedMatchIndex ?? 0)) {
          this.ui.inputMode = {
            ...updatedMode,
            selectedMatchIndex: view.selectedIndex,
          };
        }
      }
    } else if (mode.kind === 'triage-finish') {
      const missingReferencedTask =
        mode.baselineNowIds.some((id) => !getOwnTask(this.engine.state, id)) ||
        mode.newNowIds.some((id) => !getOwnTask(this.engine.state, id));
      if (changed || this.engine.state.phase !== 'agenda' || missingReferencedTask) {
        this.ui.inputMode = { kind: 'none' };
        this.triageBaselineNowIds = null;
      }
    }
    if (changed && this.engine.state.phase !== 'triage') {
      this.triageBaselineNowIds = null;
    }
    this.getTimeline();
  }

  private async reloadWorkspace(): Promise<void> {
    try {
      const { warnings, changed } = await this.engine.reload();
      this.reconcileUiAfterReload(changed);
      if (warnings.length > 0) {
        this.setStatus(`Reloaded from disk (${warnings.length} skipped file(s)).`, 'error');
      } else {
        const count = Object.keys(this.engine.state.tasks).length;
        this.setStatus(`Reloaded ${count} task(s) from disk.`);
      }
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private async reorderLiquidRelative(taskId: string, delta: -1 | 1): Promise<void> {
    const state: EngineState = this.engine.state;
    const subParentId = this.getActiveSubAgendaParentId();
    if (subParentId) {
      const steps = getSubAgendaLiquidReorderSteps(state, subParentId, taskId, delta);
      if (steps === null) {
        this.setStatus(
          delta < 0 ? 'Already at top of sub-agenda.' : 'Already at bottom of sub-agenda.',
        );
        return;
      }
      await this.engine.reorderSubtaskInParent(subParentId, taskId, steps);
      this.followTaskInTimeline(taskId);
      this.setStatus(
        `Moved "${getOwnTask(state, taskId)?.title ?? taskId}" ${delta > 0 ? 'down' : 'up'}.`,
      );
      return;
    }

    const targetNowIndex = getLiquidReorderTargetIndex(state, taskId, delta);
    if (targetNowIndex === null) {
      this.setStatus(
        delta < 0 ? 'Already at top of liquid stream.' : 'Already at bottom of liquid stream.',
      );
      return;
    }

    await this.engine.reorderNow(taskId, targetNowIndex);

    // Follow the moved task in the recomputed timeline
    this.followTaskInTimeline(taskId);
    this.setStatus(`Moved "${getOwnTask(state, taskId)?.title ?? taskId}" ${delta > 0 ? 'down' : 'up'}.`);
  }

  private async handleLaterDrawerKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const laterIds = getActiveLaterTaskIds(this.engine.state);
    clampUiSelection(this.ui, this.engine.state, this.getTimeline());

    if (key.name === 'escape') {
      if (this.ui.searchQuery.length > 0) {
        this.ui.searchQuery = '';
        this.setStatus('Search cleared.');
        return 'continue';
      }
      this.ui.showLater = false;
      this.setStatus('Closed Later list.');
      return 'continue';
    }

    if (this.matchesAction(key, 'view.search')) {
      this.ui.inputMode = { kind: 'search', buffer: '', cursor: 0 };
      return 'continue';
    }
    if (this.matchesAction(key, 'view.searchNext') && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(1, false);
      return 'continue';
    }
    if (this.matchesAction(key, 'view.searchPrev') && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(-1, false);
      return 'continue';
    }

    if (this.matchesAction(key, 'nav.down')) {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.min(laterIds.length - 1, this.ui.laterSelectedIndex + 1);
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'nav.up')) {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.max(0, this.ui.laterSelectedIndex - 1);
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'nav.halfPageDown')) {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.min(
          laterIds.length - 1,
          this.ui.laterSelectedIndex + HALF_PAGE_STEP,
        );
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'nav.halfPageUp')) {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.max(0, this.ui.laterSelectedIndex - HALF_PAGE_STEP);
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'nav.top')) {
      this.ui.laterSelectedIndex = 0;
      return 'continue';
    }

    if (this.matchesAction(key, 'nav.bottom')) {
      this.ui.laterSelectedIndex = Math.max(0, laterIds.length - 1);
      return 'continue';
    }

    const selectedId = laterIds[this.ui.laterSelectedIndex];
    if (!selectedId) {
      return 'continue';
    }

    if (this.matchesAction(key, 'task.promote')) {
      const title = getOwnTask(this.engine.state, selectedId)?.title ?? selectedId;
      await this.engine.promoteLaterToNow(selectedId);
      this.setStatus(`Promoted "${title}" to Now.`);
      return 'continue';
    }

    if (this.matchesAction(key, 'agenda.remove')) {
      const title = getOwnTask(this.engine.state, selectedId)?.title ?? selectedId;
      const undoKey = formatActionKeyLabel(this.keybindings, 'history.undo', 1);
      await this.engine.removeFromLater(selectedId);
      const remaining = getActiveLaterTaskIds(this.engine.state).length;
      this.ui.laterSelectedIndex = Math.max(
        0,
        Math.min(this.ui.laterSelectedIndex, remaining - 1),
      );
      this.setStatus(`Removed "${title}" from Later (${undoKey} to undo).`);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.done')) {
      const title = getOwnTask(this.engine.state, selectedId)?.title ?? selectedId;
      await this.engine.setStatus(selectedId, 'done', undefined, this.getSafeNowDate());
      this.setStatus(`Marked "${title}" done.`);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.durationUp')) {
      await this.stepTaskDurationWithStatus(selectedId, 'up');
      return 'continue';
    }

    if (this.matchesAction(key, 'task.durationDown')) {
      await this.stepTaskDurationWithStatus(selectedId, 'down');
      return 'continue';
    }

    if (this.matchesAction(key, 'task.toggleStone')) {
      const task = getOwnTask(this.engine.state, selectedId);
      if (task?.anchored) {
        await this.engine.setAnchored(selectedId, false);
        this.setStatus(`Unanchored "${task.title}" back to Liquid.`);
      } else {
        const promoteKey = formatActionKeyLabel(this.keybindings, 'task.promote', 1);
        this.setStatus(`Promote to Now (${promoteKey}) to anchor as a Stone on the timeline.`);
      }
      return 'continue';
    }

    if (this.matchesAction(key, 'task.setStoneTime')) {
      const promoteKey = formatActionKeyLabel(this.keybindings, 'task.promote', 1);
      this.setStatus(`Promote to Now (${promoteKey}) to schedule as a Stone on the timeline.`);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.rename')) {
      const title = getOwnTask(this.engine.state, selectedId)?.title ?? '';
      this.ui.inputMode = {
        kind: 'rename',
        taskId: selectedId,
        buffer: title,
        cursor: title.length,
      };
      return 'continue';
    }

    if (this.matchesAction(key, 'task.openSubAgenda')) {
      await this.openTaskAsSubAgenda(selectedId);
      return 'continue';
    }

    if (this.matchesAction(key, 'task.openEdit')) {
      await this.openTaskInEditor(selectedId);
      return 'continue';
    }

    return 'continue';
  }
}
