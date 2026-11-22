export const STREAM_AND_STONES_VIEW_TYPE = 'stream-and-stones-view';
export const OBSIDIAN_META_FILENAME = '.stream-and-stones.json';

export interface ObsidianPluginSettings {
  /** Vault-relative folder path storing flat task `.md` files (empty string = vault root). */
  readonly tasksFolder: string;
  /** Live clock tick interval in milliseconds for present-time primacy updates. */
  readonly tickIntervalMs: number;
  /** Horizontal pointer drag distance (px) required to commit a Triage swipe. */
  readonly swipeThresholdPx: number;
}

export const DEFAULT_OBSIDIAN_SETTINGS: ObsidianPluginSettings = {
  tasksFolder: 'StreamAndStones',
  tickIntervalMs: 5_000,
  swipeThresholdPx: 72,
};

export const MIN_TICK_INTERVAL_MS = 1_000;
export const MAX_TICK_INTERVAL_MS = 300_000;
export const MIN_SWIPE_THRESHOLD_PX = 24;
export const MAX_SWIPE_THRESHOLD_PX = 300;

/**
 * Sanitizes persisted plugin settings, clamping numeric bounds and normalizing folder paths.
 */
export function sanitizeObsidianSettings(raw: unknown): ObsidianPluginSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_OBSIDIAN_SETTINGS };
  }
  const record = raw as Record<string, unknown>;

  const tasksFolder =
    typeof record.tasksFolder === 'string'
      ? record.tasksFolder.trim().replace(/^\/+|\/+$/g, '')
      : DEFAULT_OBSIDIAN_SETTINGS.tasksFolder;

  const rawTick = typeof record.tickIntervalMs === 'number' ? record.tickIntervalMs : Number.NaN;
  const tickIntervalMs = Number.isFinite(rawTick)
    ? Math.max(MIN_TICK_INTERVAL_MS, Math.min(MAX_TICK_INTERVAL_MS, Math.round(rawTick)))
    : DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs;

  const rawSwipe =
    typeof record.swipeThresholdPx === 'number' ? record.swipeThresholdPx : Number.NaN;
  const swipeThresholdPx = Number.isFinite(rawSwipe)
    ? Math.max(MIN_SWIPE_THRESHOLD_PX, Math.min(MAX_SWIPE_THRESHOLD_PX, Math.round(rawSwipe)))
    : DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;

  return {
    tasksFolder,
    tickIntervalMs,
    swipeThresholdPx,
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
  readonly isConnected?: boolean;
  appendChild<T extends DomElement>(node: T): T;
  removeChild<T extends DomElement>(child: T): T;
  readonly firstChild: DomElement | null;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
  focus?(): void;
  blur?(): void;
  setSelectionRange?(start: number, end: number): void;
  contains?(other: DomElement | null): boolean;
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
