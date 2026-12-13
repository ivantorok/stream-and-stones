import { DEFAULT_LOCALE, type LocaleCode } from './i18n.js';
import { DEFAULT_TIME_ZONE, isValidTimeZone, type TimeZoneId } from './time.js';
import { DEFAULT_DURATION_MINUTES } from './types.js';

export type ControlActionId =
  | 'phase.dump'
  | 'phase.triage'
  | 'phase.agenda'
  | 'phase.next'
  | 'phase.prev'
  | 'drawer.later'
  | 'overlay.help'
  | 'history.undo'
  | 'history.redo'
  | 'workspace.reload'
  | 'app.quit'
  | 'task.quickAdd'
  | 'view.search'
  | 'view.searchNext'
  | 'view.searchPrev'
  | 'agenda.export'
  | 'agenda.clearDone'
  | 'agenda.toggleHideDone'
  | 'agenda.toggleArrangeMode'
  | 'agenda.toggleSelect'
  | 'agenda.remove'
  | 'agenda.loadFile'
  | 'triage.loadFile'
  | 'nav.down'
  | 'nav.up'
  | 'nav.halfPageDown'
  | 'nav.halfPageUp'
  | 'nav.top'
  | 'nav.bottom'
  | 'triage.now'
  | 'triage.later'
  | 'triage.acceptAll'
  | 'task.reorderDown'
  | 'task.reorderUp'
  | 'task.durationUp'
  | 'task.durationDown'
  | 'task.toggleStone'
  | 'task.setStoneTime'
  | 'task.rename'
  | 'task.done'
  | 'task.defer'
  | 'task.promote'
  | 'task.openEdit'
  | 'task.openSubAgenda'
  | 'subAgenda.back'
  | 'task.group'
  | 'task.elevate'
  | 'task.elevateToRoot'
  | 'task.inspect'
  | 'ghost.materialize';

export type KeybindingMap = Readonly<Record<ControlActionId, readonly string[]>>;
export type KeybindingOverrides = Partial<Record<ControlActionId, readonly string[]>>;

export const DEFAULT_KEYBINDINGS: KeybindingMap = {
  'phase.dump': ['1'],
  'phase.triage': ['2'],
  'phase.agenda': ['3'],
  'phase.next': ['Tab'],
  'phase.prev': ['Shift+Tab'],
  'drawer.later': ['L'],
  'overlay.help': ['?'],
  'history.undo': ['u'],
  'history.redo': ['Ctrl+r'],
  'workspace.reload': ['R'],
  'app.quit': ['q'],
  'task.quickAdd': ['a'],
  'view.search': ['/'],
  'view.searchNext': ['n'],
  'view.searchPrev': ['N'],
  'agenda.export': ['E'],
  'agenda.clearDone': ['X'],
  'agenda.toggleHideDone': ['H'],
  'agenda.toggleArrangeMode': ['M'],
  'agenda.toggleSelect': ['v'],
  'agenda.remove': ['D', 'Delete'],
  'agenda.loadFile': ['f'],
  'triage.loadFile': ['F'],
  'nav.down': ['j', 'ArrowDown'],
  'nav.up': ['k', 'ArrowUp'],
  'nav.halfPageDown': ['Ctrl+d', 'PageDown'],
  'nav.halfPageUp': ['Ctrl+u', 'PageUp'],
  'nav.top': ['g', 'Home'],
  'nav.bottom': ['G', 'End'],
  'triage.now': ['l', 'ArrowRight'],
  'triage.later': ['h', 'ArrowLeft'],
  'triage.acceptAll': ['A'],
  'task.reorderDown': ['J', 'Shift+ArrowDown'],
  'task.reorderUp': ['K', 'Shift+ArrowUp'],
  'task.durationUp': ['+', '=', ']'],
  'task.durationDown': ['-', '['],
  'task.toggleStone': ['s'],
  'task.setStoneTime': ['S'],
  'task.rename': ['r'],
  'task.done': ['x', 'Space'],
  'task.defer': ['d'],
  'task.promote': ['l', 'ArrowRight', 'Enter'],
  'task.openEdit': ['o', 'Enter'],
  'task.openSubAgenda': ['O', '>'],
  'subAgenda.back': ['<', 'Backspace'],
  'task.group': ['p'],
  'task.elevate': ['U'],
  'task.elevateToRoot': ['T'],
  'task.inspect': ['i'],
  'ghost.materialize': ['m', 'Enter'],
};

export const ALL_CONTROL_ACTION_IDS: readonly ControlActionId[] = Object.keys(
  DEFAULT_KEYBINDINGS,
) as ControlActionId[];

export type MouseTitleClickAction = 'open-edit' | 'open-sub-agenda' | 'select-only';
export type MouseTitleDoubleClickAction = 'open-edit' | 'open-sub-agenda' | 'rename' | 'none';
export type MouseMiddleClickAction = 'open-sub-agenda' | 'open-edit' | 'done' | 'none';
export type MouseTimeClickAction = 'set-stone-time' | 'toggle-stone' | 'none';

export interface MouseControlSettings {
  readonly titleClickAction: MouseTitleClickAction;
  readonly titleDoubleClickAction: MouseTitleDoubleClickAction;
  readonly middleClickAction: MouseMiddleClickAction;
  readonly timeClickAction: MouseTimeClickAction;
  readonly enableHoverActions: boolean;
}

export const DEFAULT_MOUSE_CONTROLS: MouseControlSettings = {
  titleClickAction: 'open-edit',
  titleDoubleClickAction: 'open-sub-agenda',
  middleClickAction: 'open-sub-agenda',
  timeClickAction: 'set-stone-time',
  enableHoverActions: true,
};

export type MobileSwipeAction = 'now' | 'later' | 'done' | 'none';
export type MobileTapTitleAction = 'open-edit' | 'open-sub-agenda';

export type MobileAgendaSwipeAction =
  | 'done'
  | 'remove'
  | 'defer'
  | 'toggle-stone'
  | 'open-sub-agenda'
  | 'group'
  | 'elevate'
  | 'menu'
  | 'quick-add'
  | 'none';

export type MobileAgendaLongPressAction =
  | 'menu'
  | 'done'
  | 'toggle-stone'
  | 'rename'
  | 'open-sub-agenda'
  | 'group'
  | 'elevate'
  | 'quick-add'
  | 'none';

export type MobileLaterSwipeAction =
  | 'promote'
  | 'remove'
  | 'done'
  | 'open-sub-agenda'
  | 'menu'
  | 'quick-add'
  | 'none';

export type MobileLaterLongPressAction =
  | 'menu'
  | 'promote'
  | 'remove'
  | 'done'
  | 'rename'
  | 'open-sub-agenda'
  | 'quick-add'
  | 'none';

const LATER_SWIPE_ACTIONS: readonly MobileLaterSwipeAction[] = [
  'promote',
  'remove',
  'done',
  'open-sub-agenda',
  'menu',
  'quick-add',
  'none',
];

const LATER_LONG_PRESS_ACTIONS: readonly MobileLaterLongPressAction[] = [
  'menu',
  'promote',
  'remove',
  'done',
  'rename',
  'open-sub-agenda',
  'quick-add',
  'none',
];

export interface MobileGestureSettings {
  readonly swipeThresholdPx: number;
  readonly swipeRightAction: MobileSwipeAction;
  readonly swipeLeftAction: MobileSwipeAction;
  readonly touchEdgeGuardPx: number;
  readonly dragStartSlopPx: number;
  readonly twoTapTitleOpen: boolean;
  readonly tapTitleAction: MobileTapTitleAction;
  readonly agendaSwipeRightAction: MobileAgendaSwipeAction;
  readonly agendaSwipeLeftAction: MobileAgendaSwipeAction;
  readonly agendaLongPressAction: MobileAgendaLongPressAction;
  readonly laterSwipeLeftAction: MobileLaterSwipeAction;
  readonly laterSwipeRightAction: MobileLaterSwipeAction;
  readonly laterLongPressAction: MobileLaterLongPressAction;
}

export const MIN_SWIPE_THRESHOLD_PX_SETTING = 24;
export const MAX_SWIPE_THRESHOLD_PX_SETTING = 300;
export const MIN_TOUCH_EDGE_GUARD_PX = 0;
export const MAX_TOUCH_EDGE_GUARD_PX = 100;
export const MIN_DRAG_START_SLOP_PX = 2;
export const MAX_DRAG_START_SLOP_PX = 32;
export const MIN_TICK_INTERVAL_MS_SETTING = 1_000;
export const MAX_TICK_INTERVAL_MS_SETTING = 300_000;

export const DEFAULT_MOBILE_GESTURES: MobileGestureSettings = {
  swipeThresholdPx: 72,
  swipeRightAction: 'now',
  swipeLeftAction: 'later',
  touchEdgeGuardPx: 24,
  dragStartSlopPx: 6,
  twoTapTitleOpen: true,
  tapTitleAction: 'open-edit',
  agendaSwipeRightAction: 'done',
  agendaSwipeLeftAction: 'remove',
  agendaLongPressAction: 'menu',
  laterSwipeLeftAction: 'promote',
  laterSwipeRightAction: 'remove',
  laterLongPressAction: 'menu',
};

/**
 * Unified UI/UX & workspace settings schema shared across TUI, Obsidian Desktop, and Obsidian Mobile.
 */
export type QuickAddScope = 'tasks-folder' | 'folders' | 'vault';

/**
 * Canonical settings surface shared across TUI, Desktop, and Mobile.
 */
export interface CoreSettings {
  /** Home folder storing flat task `.md` files (vault-relative in Obsidian, path in TUI). */
  readonly homeFolder: string;
  /** Default folder for standalone exported Agenda `.md` files (empty = same as `homeFolder`). */
  readonly exportFolder: string;
  /** Scope for Quick-Add / Re-Add fuzzy search across Vault Markdown notes. */
  readonly quickAddScope: QuickAddScope;
  /** Vault-relative folders (with subfolders) included when `quickAddScope === 'folders'`. */
  readonly quickAddFolders: readonly string[];
  /** Vault-relative folders excluded from Vault/folder Quick-Add fuzzy search. */
  readonly quickAddExcludeFolders: readonly string[];
  /** Prepared i18n locale identifier (`'en'`, `'hu'`, `'de'`). */
  readonly locale: LocaleCode;
  /** Timezone identifier (`'local'` or any IANA zone such as `'America/New_York'`). */
  readonly timeZone: TimeZoneId;
  /** Live clock tick interval in milliseconds. */
  readonly tickIntervalMs: number;
  /** Default duration (minutes) for newly created tasks. */
  readonly defaultDurationMinutes: number;
  /** Record timestamped agenda actions to `agenda-history.md` in the tasks folder. */
  readonly recordAgendaHistory: boolean;
  /** Resolved keyboard shortcut map (user overrides merged over defaults). */
  readonly keybindings: KeybindingMap;
  /** Desktop mouse & pointer control preferences. */
  readonly mouse: MouseControlSettings;
  /** Mobile touch & swipe gesture preferences. */
  readonly mobile: MobileGestureSettings;
}

export const DEFAULT_CORE_SETTINGS: CoreSettings = {
  homeFolder: './tasks',
  exportFolder: '',
  quickAddScope: 'tasks-folder',
  quickAddFolders: [],
  quickAddExcludeFolders: [],
  locale: DEFAULT_LOCALE,
  timeZone: DEFAULT_TIME_ZONE,
  tickIntervalMs: 5_000,
  defaultDurationMinutes: DEFAULT_DURATION_MINUTES,
  recordAgendaHistory: false,
  keybindings: DEFAULT_KEYBINDINGS,
  mouse: DEFAULT_MOUSE_CONTROLS,
  mobile: DEFAULT_MOBILE_GESTURES,
};

export interface NormalizedKeyInput {
  readonly key: string;
  readonly ctrl?: boolean;
  readonly alt?: boolean;
  readonly meta?: boolean;
  readonly shift?: boolean;
}

export interface ParsedKeySpec {
  readonly key: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
}

const KEY_ALIASES: Readonly<Record<string, string>> = {
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  space: 'Space',
  ' ': 'Space',
  bs: 'Backspace',
  backspace: 'Backspace',
  del: 'Delete',
  delete: 'Delete',
  up: 'ArrowUp',
  arrowup: 'ArrowUp',
  down: 'ArrowDown',
  arrowdown: 'ArrowDown',
  left: 'ArrowLeft',
  arrowleft: 'ArrowLeft',
  right: 'ArrowRight',
  arrowright: 'ArrowRight',
  pgup: 'PageUp',
  pageup: 'PageUp',
  pgdn: 'PageDown',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
};

function canonicalizeKeyToken(token: string): string {
  if (token === ' ') {
    return 'Space';
  }
  const trimmed = token.trim();
  if (trimmed.length === 1) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  const alias = Object.prototype.hasOwnProperty.call(KEY_ALIASES, lower)
    ? KEY_ALIASES[lower]
    : undefined;
  return alias ?? trimmed;
}

/**
 * Parses a human-readable key spec such as `'Ctrl+r'`, `'Shift+ArrowDown'`, `'Alt+1'`, `'Space'`, `'+'`, `'>'`.
 */
export function parseKeySpec(spec: string): ParsedKeySpec | null {
  const raw = spec === ' ' ? 'Space' : spec.trim();
  if (raw.length === 0) {
    return null;
  }
  // Literal '+' character
  if (raw === '+') {
    return { key: '+', ctrl: false, alt: false, meta: false, shift: false };
  }

  let ctrl = false;
  let alt = false;
  let meta = false;
  let shift = false;

  // Handle trailing literal '+' such as 'Ctrl++'
  const endsWithDoublePlus = raw.endsWith('++');
  const parts = endsWithDoublePlus
    ? [...raw.slice(0, -2).split('+'), '+']
    : raw.split('+');

  const keyPart = parts.pop();
  if (keyPart === undefined || keyPart.length === 0) {
    return null;
  }

  for (const mod of parts) {
    const lower = mod.trim().toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === '^') {
      ctrl = true;
    } else if (lower === 'alt' || lower === 'opt' || lower === 'option') {
      alt = true;
    } else if (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'super') {
      meta = true;
    } else if (lower === 'shift' || lower === 's') {
      shift = true;
    }
  }

  const key = canonicalizeKeyToken(keyPart);
  return { key, ctrl, alt, meta, shift };
}

/**
 * Normalizes a key spec back to its canonical string representation.
 */
export function normalizeKeySpec(spec: string): string | null {
  const parsed = parseKeySpec(spec);
  if (!parsed) {
    return null;
  }
  const mods: string[] = [];
  if (parsed.ctrl) mods.push('Ctrl');
  if (parsed.alt) mods.push('Alt');
  if (parsed.meta) mods.push('Meta');
  if (parsed.shift) mods.push('Shift');
  return [...mods, parsed.key].join('+');
}

function isNamedNonPrintableKey(key: string): boolean {
  return key.length > 1;
}

/**
 * Matches a normalized keyboard event (from TUI readline or Obsidian DOM) against a key spec.
 */
export function matchesKeySpec(input: NormalizedKeyInput, spec: string): boolean {
  const parsed = parseKeySpec(spec);
  if (!parsed) {
    return false;
  }

  const inputKey = canonicalizeKeyToken(input.key);
  const inputCtrl = Boolean(input.ctrl);
  const inputAlt = Boolean(input.alt);
  const inputMeta = Boolean(input.meta);
  const inputShift = Boolean(input.shift);

  if (parsed.ctrl !== inputCtrl || parsed.alt !== inputAlt || parsed.meta !== inputMeta) {
    return false;
  }

  if (isNamedNonPrintableKey(parsed.key)) {
    return parsed.key === inputKey && parsed.shift === inputShift;
  }

  // For single printable characters:
  // - If Ctrl/Alt/Meta is held, compare case-insensitively and check Shift explicitly.
  // - If unmodified, case & punctuation (e.g. 'j' vs 'J', '>' vs '.') already encode Shift!
  if (parsed.ctrl || parsed.alt || parsed.meta) {
    return parsed.key.toLowerCase() === inputKey.toLowerCase() && parsed.shift === inputShift;
  }

  if (parsed.shift) {
    return parsed.key.toLowerCase() === inputKey.toLowerCase() && inputShift;
  }

  return parsed.key === inputKey;
}

/**
 * Returns true if `input` matches any keybinding assigned to `action`.
 */
export function matchesControlAction(
  input: NormalizedKeyInput,
  keybindings: KeybindingMap,
  action: ControlActionId,
): boolean {
  const specs = keybindings[action];
  if (!specs || specs.length === 0) {
    return false;
  }
  for (const spec of specs) {
    if (matchesKeySpec(input, spec)) {
      return true;
    }
  }
  return false;
}

/**
 * Formats a single key spec into a compact display label (e.g. `Ctrl+r` → `^r`, `Shift+Tab` → `S-Tab`, `ArrowRight` → `→`).
 */
export function formatKeySpecCompact(spec: string): string {
  return spec
    .replace(/^Ctrl\+/i, '^')
    .replace(/^Shift\+Tab$/i, 'S-Tab')
    .replace(/ArrowRight/g, '→')
    .replace(/ArrowLeft/g, '←')
    .replace(/ArrowUp/g, '↑')
    .replace(/ArrowDown/g, '↓')
    .replace(/Backspace/g, 'BS');
}

/**
 * Formats the primary (or first `maxSpecs`) configured keybinding(s) for a control action
 * for display in headers, buttons, contextual keyhints, and help overlays.
 */
export function formatActionKeyLabel(
  keybindings: KeybindingMap,
  action: ControlActionId,
  maxSpecs = 1,
  separator = '/',
): string {
  const specs = keybindings[action] ?? DEFAULT_KEYBINDINGS[action];
  return specs.slice(0, maxSpecs).map(formatKeySpecCompact).join(separator);
}

/**
 * Formats a comma-separated list of key specs for display in settings inputs.
 */
export function formatKeybindingList(specs: readonly string[]): string {
  return specs.join(', ');
}

/**
 * Parses a comma-separated string of key specs entered by a user in settings UI.
 */
export function parseKeybindingListInput(raw: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const normalized = normalizeKeySpec(part);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

/**
 * Merges partial user keybinding overrides over `DEFAULT_KEYBINDINGS`.
 */
export function mergeKeybindings(overrides?: unknown): KeybindingMap {
  const merged: Record<ControlActionId, readonly string[]> = { ...DEFAULT_KEYBINDINGS };
  if (typeof overrides !== 'object' || overrides === null) {
    return merged;
  }
  const record = overrides as Record<string, unknown>;
  for (const action of ALL_CONTROL_ACTION_IDS) {
    const raw = record[action];
    if (Array.isArray(raw)) {
      const cleaned: string[] = [];
      const seen = new Set<string>();
      for (const entry of raw) {
        if (typeof entry === 'string') {
          const normalized = normalizeKeySpec(entry);
          if (normalized && !seen.has(normalized)) {
            seen.add(normalized);
            cleaned.push(normalized);
          }
        }
      }
      if (cleaned.length > 0) {
        merged[action] = cleaned;
      }
    } else if (typeof raw === 'string') {
      const cleaned = parseKeybindingListInput(raw);
      if (cleaned.length > 0) {
        merged[action] = cleaned;
      }
    }
  }
  return merged;
}

/**
 * Extracts only the keybindings that differ from `DEFAULT_KEYBINDINGS` for compact persistence.
 */
export function extractKeybindingOverrides(keybindings: KeybindingMap): KeybindingOverrides {
  const diff: KeybindingOverrides = {};
  for (const action of ALL_CONTROL_ACTION_IDS) {
    const current = keybindings[action];
    const base = DEFAULT_KEYBINDINGS[action];
    if (
      current.length !== base.length ||
      current.some((item, idx) => item !== base[idx])
    ) {
      diff[action] = [...current];
    }
  }
  return diff;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(num)));
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

export function sanitizeMouseControls(
  raw: unknown,
  defaults: MouseControlSettings = DEFAULT_MOUSE_CONTROLS,
): MouseControlSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...defaults };
  }
  const r = raw as Record<string, unknown>;
  return {
    titleClickAction: isOneOf(r.titleClickAction, ['open-edit', 'open-sub-agenda', 'select-only'])
      ? r.titleClickAction
      : defaults.titleClickAction,
    titleDoubleClickAction: isOneOf(r.titleDoubleClickAction, [
      'open-edit',
      'open-sub-agenda',
      'rename',
      'none',
    ])
      ? r.titleDoubleClickAction
      : defaults.titleDoubleClickAction,
    middleClickAction: isOneOf(r.middleClickAction, [
      'open-sub-agenda',
      'open-edit',
      'done',
      'none',
    ])
      ? r.middleClickAction
      : defaults.middleClickAction,
    timeClickAction: isOneOf(r.timeClickAction, ['set-stone-time', 'toggle-stone', 'none'])
      ? r.timeClickAction
      : defaults.timeClickAction,
    enableHoverActions:
      typeof r.enableHoverActions === 'boolean'
        ? r.enableHoverActions
        : defaults.enableHoverActions,
  };
}

export function sanitizeMobileGestures(
  raw: unknown,
  defaults: MobileGestureSettings = DEFAULT_MOBILE_GESTURES,
  legacySwipeThresholdPx?: unknown,
): MobileGestureSettings {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const rawThreshold =
    typeof r.swipeThresholdPx === 'number' ? r.swipeThresholdPx : legacySwipeThresholdPx;
  return {
    swipeThresholdPx: clampInt(
      rawThreshold,
      MIN_SWIPE_THRESHOLD_PX_SETTING,
      MAX_SWIPE_THRESHOLD_PX_SETTING,
      defaults.swipeThresholdPx,
    ),
    swipeRightAction: isOneOf(r.swipeRightAction, ['now', 'later', 'done', 'none'])
      ? r.swipeRightAction
      : defaults.swipeRightAction,
    swipeLeftAction: isOneOf(r.swipeLeftAction, ['later', 'now', 'done', 'none'])
      ? r.swipeLeftAction
      : defaults.swipeLeftAction,
    touchEdgeGuardPx: clampInt(
      r.touchEdgeGuardPx,
      MIN_TOUCH_EDGE_GUARD_PX,
      MAX_TOUCH_EDGE_GUARD_PX,
      defaults.touchEdgeGuardPx,
    ),
    dragStartSlopPx: clampInt(
      r.dragStartSlopPx,
      MIN_DRAG_START_SLOP_PX,
      MAX_DRAG_START_SLOP_PX,
      defaults.dragStartSlopPx,
    ),
    twoTapTitleOpen:
      typeof r.twoTapTitleOpen === 'boolean' ? r.twoTapTitleOpen : defaults.twoTapTitleOpen,
    tapTitleAction: isOneOf(r.tapTitleAction, ['open-edit', 'open-sub-agenda'])
      ? r.tapTitleAction
      : defaults.tapTitleAction,
    agendaSwipeRightAction: isOneOf(r.agendaSwipeRightAction, [
      'done',
      'remove',
      'defer',
      'toggle-stone',
      'open-sub-agenda',
      'group',
      'elevate',
      'menu',
      'quick-add',
      'none',
    ])
      ? r.agendaSwipeRightAction
      : defaults.agendaSwipeRightAction,
    agendaSwipeLeftAction: isOneOf(r.agendaSwipeLeftAction, [
      'done',
      'remove',
      'defer',
      'toggle-stone',
      'open-sub-agenda',
      'group',
      'elevate',
      'menu',
      'quick-add',
      'none',
    ])
      ? r.agendaSwipeLeftAction
      : defaults.agendaSwipeLeftAction,
    agendaLongPressAction: isOneOf(r.agendaLongPressAction, [
      'menu',
      'done',
      'toggle-stone',
      'rename',
      'open-sub-agenda',
      'group',
      'elevate',
      'quick-add',
      'none',
    ])
      ? r.agendaLongPressAction
      : defaults.agendaLongPressAction,
    laterSwipeLeftAction: isOneOf(r.laterSwipeLeftAction, LATER_SWIPE_ACTIONS)
      ? r.laterSwipeLeftAction
      : defaults.laterSwipeLeftAction,
    laterSwipeRightAction: isOneOf(r.laterSwipeRightAction, LATER_SWIPE_ACTIONS)
      ? r.laterSwipeRightAction
      : defaults.laterSwipeRightAction,
    laterLongPressAction: isOneOf(r.laterLongPressAction, LATER_LONG_PRESS_ACTIONS)
      ? r.laterLongPressAction
      : defaults.laterLongPressAction,
  };
}

function sanitizeFolderList(raw: unknown, fallback: readonly string[]): readonly string[] {
  if (!Array.isArray(raw)) {
    return [...fallback];
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item
      .trim()
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/)+/, '')
      .replace(/^\/+|\/+$/g, '');
    const clean = trimmed === '.' ? '' : trimmed;
    if (clean.length > 0 && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

function sanitizeQuickAddScope(raw: unknown, fallback: QuickAddScope): QuickAddScope {
  if (raw === 'tasks-folder' || raw === 'folders' || raw === 'vault') {
    return raw;
  }
  return fallback;
}

/**
 * Sanitizes and merges raw JSON settings into a validated `CoreSettings` object.
 */
export function sanitizeCoreSettings(
  raw: unknown,
  defaults: CoreSettings = DEFAULT_CORE_SETTINGS,
): CoreSettings {
  if (typeof raw !== 'object' || raw === null) {
    return {
      ...defaults,
      quickAddFolders: [...defaults.quickAddFolders],
      quickAddExcludeFolders: [...defaults.quickAddExcludeFolders],
      keybindings: mergeKeybindings(defaults.keybindings),
      mouse: { ...defaults.mouse },
      mobile: { ...defaults.mobile },
    };
  }
  const r = raw as Record<string, unknown>;
  const homeFolderRaw =
    typeof r.homeFolder === 'string'
      ? r.homeFolder
      : typeof r.tasksFolder === 'string'
        ? r.tasksFolder
        : defaults.homeFolder;

  const exportFolderRaw =
    typeof r.exportFolder === 'string' ? r.exportFolder.trim() : defaults.exportFolder;

  const locale =
    typeof r.locale === 'string' && r.locale.trim().length > 0 ? r.locale.trim() : defaults.locale;

  const rawTimeZone =
    typeof r.timeZone === 'string' && r.timeZone.trim().length > 0
      ? r.timeZone.trim()
      : defaults.timeZone;
  const timeZone = isValidTimeZone(rawTimeZone) ? rawTimeZone : defaults.timeZone;

  return {
    homeFolder: homeFolderRaw.trim(),
    exportFolder: exportFolderRaw,
    quickAddScope: sanitizeQuickAddScope(r.quickAddScope, defaults.quickAddScope),
    quickAddFolders: sanitizeFolderList(r.quickAddFolders, defaults.quickAddFolders),
    quickAddExcludeFolders: sanitizeFolderList(
      r.quickAddExcludeFolders,
      defaults.quickAddExcludeFolders,
    ),
    locale,
    timeZone,
    tickIntervalMs: clampInt(
      r.tickIntervalMs,
      MIN_TICK_INTERVAL_MS_SETTING,
      MAX_TICK_INTERVAL_MS_SETTING,
      defaults.tickIntervalMs,
    ),
    defaultDurationMinutes: clampInt(
      r.defaultDurationMinutes,
      1,
      1_440,
      defaults.defaultDurationMinutes,
    ),
    recordAgendaHistory:
      typeof r.recordAgendaHistory === 'boolean'
        ? r.recordAgendaHistory
        : defaults.recordAgendaHistory,
    keybindings: mergeKeybindings(r.keybindings),
    mouse: sanitizeMouseControls(r.mouse, defaults.mouse),
    mobile: sanitizeMobileGestures(r.mobile, defaults.mobile, r.swipeThresholdPx),
  };
}
