import {
  DEFAULT_DURATION_MINUTES,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LOCALE,
  DEFAULT_MOBILE_GESTURES,
  DEFAULT_MOUSE_CONTROLS,
  DEFAULT_TIME_ZONE,
  MAX_SWIPE_THRESHOLD_PX_SETTING,
  MAX_TICK_INTERVAL_MS_SETTING,
  mergeKeybindings,
  MIN_SWIPE_THRESHOLD_PX_SETTING,
  MIN_TICK_INTERVAL_MS_SETTING,
  normalizeVaultFolder,
  sanitizeCoreSettings,
  type ControlActionId,
  type KeybindingMap,
  type LocaleCode,
  type MobileGestureSettings,
  type MouseControlSettings,
  type QuickAddScope,
  type TimeZoneId,
} from '../core/index.js';

export const STREAM_AND_STONES_VIEW_TYPE = 'stream-and-stones-view';
export const OBSIDIAN_META_FILENAME = 'stream-and-stones.md';
export const LEGACY_OBSIDIAN_META_FILENAME = '.stream-and-stones.json';

export interface ObsidianPluginSettings {
  /** Vault-relative home folder path storing flat task `.md` files (empty string = vault root). */
  readonly tasksFolder: string;
  /** Default Vault-relative folder for standalone exported Agenda `.md` files (empty = `tasksFolder`). */
  readonly exportFolder: string;
  /** Scope for Quick-Add / Re-Add fuzzy search across Vault Markdown notes. */
  readonly quickAddScope: QuickAddScope;
  /** Vault-relative folders (with subfolders) included when `quickAddScope === 'folders'`. */
  readonly quickAddFolders: readonly string[];
  /** Vault-relative folders excluded from Vault/folder Quick-Add fuzzy search. */
  readonly quickAddExcludeFolders: readonly string[];
  /** Live clock tick interval in milliseconds for present-time primacy updates. */
  readonly tickIntervalMs: number;
  /** Horizontal pointer drag distance (px) required to commit a Triage swipe (synced with `mobile.swipeThresholdPx`). */
  readonly swipeThresholdPx: number;
  /** Default duration in minutes for newly created tasks. */
  readonly defaultDurationMinutes: number;
  /** Record timestamped agenda actions to `agenda-history.md` in the tasks folder. */
  readonly recordAgendaHistory: boolean;
  /** Prepared i18n locale code (`'en'`, `'hu'`, `'de'`). */
  readonly locale: LocaleCode;
  /** Timezone identifier (`'local'` or any IANA zone such as `'America/New_York'`). */
  readonly timeZone: TimeZoneId;
  /** Custom keyboard shortcuts for Desktop (merged over defaults). */
  readonly keybindings: KeybindingMap;
  /** Custom mouse & pointer controls for Desktop. */
  readonly mouse: MouseControlSettings;
  /** Custom touch & swipe gesture controls for Mobile. */
  readonly mobile: MobileGestureSettings;
}

export const DEFAULT_OBSIDIAN_SETTINGS: ObsidianPluginSettings = {
  tasksFolder: 'StreamAndStones',
  exportFolder: '',
  quickAddScope: 'tasks-folder',
  quickAddFolders: [],
  quickAddExcludeFolders: [],
  tickIntervalMs: 5_000,
  swipeThresholdPx: DEFAULT_MOBILE_GESTURES.swipeThresholdPx,
  defaultDurationMinutes: DEFAULT_DURATION_MINUTES,
  recordAgendaHistory: false,
  locale: DEFAULT_LOCALE,
  timeZone: DEFAULT_TIME_ZONE,
  keybindings: DEFAULT_KEYBINDINGS,
  mouse: DEFAULT_MOUSE_CONTROLS,
  mobile: DEFAULT_MOBILE_GESTURES,
};

export const MIN_TICK_INTERVAL_MS = MIN_TICK_INTERVAL_MS_SETTING;
export const MAX_TICK_INTERVAL_MS = MAX_TICK_INTERVAL_MS_SETTING;
export const MIN_SWIPE_THRESHOLD_PX = MIN_SWIPE_THRESHOLD_PX_SETTING;
export const MAX_SWIPE_THRESHOLD_PX = MAX_SWIPE_THRESHOLD_PX_SETTING;

/**
 * Complete catalog of Obsidian-applicable keyboard shortcuts exposed in the Plugin Settings tab
 * (applies to Desktop and Mobile hardware/Bluetooth keyboards; excludes only TUI-specific `app.quit`).
 */
export const EDITABLE_OBSIDIAN_SHORTCUTS: ReadonlyArray<readonly [ControlActionId, string]> = [
  ['task.durationUp', 'Increase task duration'],
  ['task.durationDown', 'Decrease task duration'],
  ['nav.down', 'Move selection down'],
  ['nav.up', 'Move selection up'],
  ['nav.halfPageDown', 'Move selection half-page down'],
  ['nav.halfPageUp', 'Move selection half-page up'],
  ['nav.top', 'Jump to top slot'],
  ['nav.bottom', 'Jump to bottom slot'],
  ['task.reorderDown', 'Reorder liquid task down'],
  ['task.reorderUp', 'Reorder liquid task up'],
  ['task.done', 'Mark task done / Reopen'],
  ['task.defer', 'Defer task to Later'],
  ['task.promote', 'Promote task from Later to Now'],
  ['task.rename', 'Rename task inline'],
  ['task.openEdit', 'Open task for editing'],
  ['task.openSubAgenda', 'Open task as sub-agenda'],
  ['subAgenda.back', 'Return from sub-agenda'],
  ['task.inspect', 'Toggle read-only Task Inspector'],
  ['task.toggleStone', 'Toggle Stone at current position'],
  ['task.setStoneTime', 'Set / reschedule Stone time'],
  ['ghost.materialize', 'Materialize Ghost gap'],
  ['task.quickAdd', 'Quick-add task'],
  ['agenda.toggleSelect', 'Mark / unmark task for batch grouping or elevating'],
  ['task.group', 'Group selected task(s) into sub-agenda'],
  ['task.elevate', 'Elevate selected task(s) up one level (or ungroup subtasks at root)'],
  ['task.elevateToRoot', 'Elevate selected task(s) to top of root Agenda'],
  ['agenda.remove', 'Remove task from Agenda / Later'],
  ['agenda.clearDone', 'Clear completed tasks from Agenda'],
  ['agenda.toggleHideDone', 'Hide / show completed tasks in Agenda'],
  ['agenda.toggleArrangeMode', 'Toggle Arrange (drag-and-drop & grouping) mode in Agenda'],
  ['agenda.export', 'Export Agenda to Markdown'],
  ['agenda.loadFile', 'Load Markdown file into Agenda'],
  ['triage.loadFile', 'Load Markdown file into Triage'],
  ['triage.now', 'Triage → Now'],
  ['triage.later', 'Triage → Later'],
  ['triage.acceptAll', 'Triage → Accept all to Now'],
  ['view.search', 'Find task in Agenda / Later'],
  ['view.searchNext', 'Jump to next search match'],
  ['view.searchPrev', 'Jump to previous search match'],
  ['phase.dump', 'Switch to Phase 1: Brain Dump'],
  ['phase.triage', 'Switch to Phase 2: Triage'],
  ['phase.agenda', 'Switch to Phase 3: Agenda'],
  ['phase.next', 'Cycle to next workflow phase'],
  ['phase.prev', 'Cycle to previous workflow phase'],
  ['drawer.later', 'Toggle Later drawer'],
  ['history.undo', 'Undo'],
  ['history.redo', 'Redo'],
  ['workspace.reload', 'Reload / sync from Vault'],
  ['overlay.help', 'Toggle keyboard shortcuts help'],
];

/**
 * Sanitizes persisted plugin settings, clamping numeric bounds, normalizing folder paths,
 * and merging custom keyboard/mouse/mobile control overrides over defaults.
 */
export function sanitizeObsidianSettings(raw: unknown): ObsidianPluginSettings {
  const core = sanitizeCoreSettings(raw, {
    homeFolder: DEFAULT_OBSIDIAN_SETTINGS.tasksFolder,
    exportFolder: DEFAULT_OBSIDIAN_SETTINGS.exportFolder,
    quickAddScope: DEFAULT_OBSIDIAN_SETTINGS.quickAddScope,
    quickAddFolders: DEFAULT_OBSIDIAN_SETTINGS.quickAddFolders,
    quickAddExcludeFolders: DEFAULT_OBSIDIAN_SETTINGS.quickAddExcludeFolders,
    locale: DEFAULT_OBSIDIAN_SETTINGS.locale,
    timeZone: DEFAULT_OBSIDIAN_SETTINGS.timeZone,
    tickIntervalMs: DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs,
    defaultDurationMinutes: DEFAULT_OBSIDIAN_SETTINGS.defaultDurationMinutes,
    recordAgendaHistory: DEFAULT_OBSIDIAN_SETTINGS.recordAgendaHistory,
    keybindings: mergeKeybindings(DEFAULT_OBSIDIAN_SETTINGS.keybindings),
    mouse: DEFAULT_OBSIDIAN_SETTINGS.mouse,
    mobile: DEFAULT_OBSIDIAN_SETTINGS.mobile,
  });

  const tasksFolder = normalizeVaultFolder(core.homeFolder);
  const exportFolder = normalizeVaultFolder(core.exportFolder);

  return {
    tasksFolder,
    exportFolder,
    quickAddScope: core.quickAddScope,
    quickAddFolders: core.quickAddFolders,
    quickAddExcludeFolders: core.quickAddExcludeFolders,
    tickIntervalMs: core.tickIntervalMs,
    swipeThresholdPx: core.mobile.swipeThresholdPx,
    defaultDurationMinutes: core.defaultDurationMinutes,
    recordAgendaHistory: core.recordAgendaHistory,
    locale: core.locale,
    timeZone: core.timeZone,
    keybindings: core.keybindings,
    mouse: core.mouse,
    mobile: core.mobile,
  };
}

/**
 * Minimal structural DOM interfaces satisfied natively by browser/Electron `HTMLElement`
 * and `Document`, allowing headless unit tests of the Obsidian view renderer without jsdom.
 */
export interface DomClassList {
  add(...tokens: string[]): void;
  remove(...tokens: string[]): void;
  toggle(token: string, force?: boolean): boolean;
  contains(token: string): boolean;
}

export interface DomStyle {
  transform: string;
  opacity: string;
  display?: string;
  height?: string;
}

export interface DomEvent {
  preventDefault(): void;
  stopPropagation(): void;
}

export interface DomPointerEvent extends DomEvent {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerId: number;
  readonly button?: number;
  readonly pointerType?: string;
  readonly target?: unknown;
}

export interface DomKeyboardEvent extends DomEvent {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly target?: DomElement | null;
}

export interface DomElement {
  readonly tagName: string;
  className: string;
  readonly classList: DomClassList;
  readonly style: DomStyle;
  textContent: string | null;
  value?: string;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
  tabIndex?: number;
  title: string;
  selectionStart?: number | null;
  selectionEnd?: number | null;
  scrollTop?: number;
  readonly scrollHeight?: number;
  readonly clientHeight?: number;
  readonly isConnected?: boolean;
  appendChild<T extends DomElement>(node: T): T;
  removeChild<T extends DomElement>(child: T): T;
  remove?(): void;
  readonly parentElement?: DomElement | null;
  readonly firstChild: DomElement | null;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
  focus?(options?: { preventScroll?: boolean }): void;
  blur?(): void;
  setSelectionRange?(start: number, end: number): void;
  contains?(other: DomElement | null): boolean;
  getBoundingClientRect?(): {
    readonly top: number;
    readonly bottom: number;
    readonly height: number;
    readonly left?: number;
    readonly right?: number;
    readonly width?: number;
  };
  scrollIntoView?(options?: { block?: 'nearest' | 'center' | 'start' | 'end' }): void;
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
}

export interface DomDocument {
  readonly activeElement?: DomElement | null;
  createElement(tagName: string): DomElement;
}

/**
 * Minimal structural interfaces matching Obsidian's runtime Vault API.
 * Keeping these structural avoids coupling builds to the ambient `obsidian` module
 * while remaining 100% compatible with real Obsidian `App` / `Vault` instances.
 */
export interface ObsidianTAbstractFile {
  readonly path: string;
  readonly name: string;
}

export interface ObsidianFileStat {
  readonly mtime: number;
  readonly size: number;
}

export interface ObsidianTFile extends ObsidianTAbstractFile {
  readonly extension: string;
  readonly basename: string;
  readonly stat?: ObsidianFileStat;
}

export interface ObsidianEventRef {
  readonly id?: string | number;
}

export interface ObsidianDataAdapter {
  exists(normalizedPath: string): Promise<boolean>;
  read(normalizedPath: string): Promise<string>;
  write(normalizedPath: string, data: string): Promise<void>;
  remove?(normalizedPath: string): Promise<void>;
  rmdir?(normalizedPath: string, recursive?: boolean): Promise<void>;
}

export type ObsidianVaultEventName = 'create' | 'modify' | 'delete' | 'rename';

export interface ObsidianVault {
  readonly adapter: ObsidianDataAdapter;
  getMarkdownFiles(): ObsidianTFile[];
  getAbstractFileByPath(path: string): ObsidianTAbstractFile | null;
  read(file: ObsidianTFile): Promise<string>;
  cachedRead?(file: ObsidianTFile): Promise<string>;
  create(path: string, data: string): Promise<ObsidianTFile>;
  modify(file: ObsidianTFile, data: string): Promise<void>;
  delete(file: ObsidianTAbstractFile): Promise<void>;
  createFolder(path: string): Promise<void>;
  on(
    name: 'create' | 'modify' | 'delete',
    callback: (file: ObsidianTAbstractFile) => void,
  ): ObsidianEventRef;
  on(
    name: 'rename',
    callback: (file: ObsidianTAbstractFile, oldPath: string) => void,
  ): ObsidianEventRef;
  offref(ref: ObsidianEventRef): void;
}
