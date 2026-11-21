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

/**
 * Minimal structural interfaces matching Obsidian's runtime Vault API.
 * Keeping these structural avoids coupling builds to the ambient `obsidian` module
 * while remaining 100% compatible with real Obsidian `App` / `Vault` instances.
 */
export interface ObsidianTAbstractFile {
  readonly path: string;
  readonly name: string;
}

export interface ObsidianTFile extends ObsidianTAbstractFile {
  readonly extension: string;
  readonly basename: string;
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
