import { AGENDA_HISTORY_FILENAME, WORKSPACE_META_FILENAME } from '../core/index.js';
import type {
  ObsidianDataAdapter,
  ObsidianEventRef,
  ObsidianTAbstractFile,
  ObsidianTFile,
  ObsidianVault,
  ObsidianVaultEventName,
} from '../obsidian/types.js';

type VaultListener = (file: ObsidianTAbstractFile, oldPath?: string) => void;

export interface VaultSnapshotEntry {
  readonly path: string;
  readonly name: string;
  readonly content: string;
  readonly isMeta: boolean;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
}

function makeTFile(path: string, stat?: { readonly mtime: number; readonly size: number }): ObsidianTFile {
  const clean = normalizePath(path);
  const slashIdx = clean.lastIndexOf('/');
  const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
  const dotIdx = name.lastIndexOf('.');
  const extension = dotIdx <= 0 ? '' : name.slice(dotIdx + 1).toLowerCase();
  const basename = dotIdx <= 0 ? name : name.slice(0, dotIdx);
  return stat ? { path: clean, name, extension, basename, stat } : { path: clean, name, extension, basename };
}

/**
 * In-memory implementation of the Obsidian Vault API for the standalone browser demo
 * and verification scripts. Emits standard `create` / `modify` / `delete` / `rename`
 * events and notifies UI observers whenever any file changes.
 */
export class BrowserMemoryVault implements ObsidianVault {
  private readonly files = new Map<string, string>();
  private readonly stats = new Map<string, { readonly mtime: number; readonly size: number }>();
  private readonly folders = new Set<string>();
  private readonly eventListeners = new Map<
    ObsidianVaultEventName,
    Map<number, VaultListener>
  >();
  private readonly changeListeners = new Set<() => void>();
  private nextEventId = 1;
  private nextMtime = 1;

  public readonly adapter: ObsidianDataAdapter;

  constructor() {
    this.adapter = {
      exists: async (normalizedPath: string): Promise<boolean> => {
        return this.files.has(normalizePath(normalizedPath));
      },
      read: async (normalizedPath: string): Promise<string> => {
        const clean = normalizePath(normalizedPath);
        const content = this.files.get(clean);
        if (content === undefined) {
          throw new Error(`File not found: ${clean}`);
        }
        return content;
      },
      write: async (normalizedPath: string, data: string): Promise<void> => {
        const clean = normalizePath(normalizedPath);
        if (!clean) {
          throw new Error('Invalid empty file path');
        }
        this.ensureParentFolders(clean);
        this.setFileContent(clean, data);
        this.notifyChange();
      },
      remove: async (normalizedPath: string): Promise<void> => {
        const clean = normalizePath(normalizedPath);
        this.files.delete(clean);
        this.stats.delete(clean);
        this.notifyChange();
      },
      rmdir: async (normalizedPath: string, recursive = true): Promise<void> => {
        const clean = normalizePath(normalizedPath);
        if (!clean) {
          return;
        }
        this.folders.delete(clean);
        if (recursive) {
          const prefix = `${clean}/`;
          for (const key of [...this.files.keys()]) {
            if (key.startsWith(prefix) || key === clean) {
              this.files.delete(key);
              this.stats.delete(key);
            }
          }
          for (const f of [...this.folders]) {
            if (f.startsWith(prefix)) {
              this.folders.delete(f);
            }
          }
        }
        this.notifyChange();
      },
    };
  }

  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  private notifyChange(): void {
    for (const listener of [...this.changeListeners]) {
      listener();
    }
  }

  private emit(name: ObsidianVaultEventName, file: ObsidianTAbstractFile, oldPath?: string): void {
    const map = this.eventListeners.get(name);
    if (!map) {
      return;
    }
    for (const listener of [...map.values()]) {
      listener(file, oldPath);
    }
  }

  private ensureParentFolders(filePath: string): void {
    const parts = filePath.split('/');
    let current = '';
    for (let i = 0; i < parts.length - 1; i++) {
      current = current ? `${current}/${parts[i]}` : parts[i]!;
      this.folders.add(current);
    }
  }

  private setFileContent(cleanPath: string, data: string): ObsidianTFile {
    this.files.set(cleanPath, data);
    const stat = { mtime: this.nextMtime++, size: data.length };
    this.stats.set(cleanPath, stat);
    return makeTFile(cleanPath, stat);
  }

  clear(): void {
    this.files.clear();
    this.stats.clear();
    this.folders.clear();
    this.notifyChange();
  }

  listAllFiles(): VaultSnapshotEntry[] {
    return [...this.files.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, content]) => {
        const slashIdx = path.lastIndexOf('/');
        const name = slashIdx === -1 ? path : path.slice(slashIdx + 1);
        const lowerName = name.toLowerCase();
        return {
          path,
          name,
          content,
          isMeta:
            name.startsWith('.') ||
            lowerName === WORKSPACE_META_FILENAME ||
            lowerName === AGENDA_HISTORY_FILENAME,
        };
      });
  }

  readRaw(path: string): string | undefined {
    return this.files.get(normalizePath(path));
  }

  /**
   * Simulates an external edit (e.g., editing the `.md` file in Obsidian or Vim),
   * triggering Obsidian's `create` or `modify` Vault event.
   */
  async writeExternalFile(path: string, data: string): Promise<ObsidianTFile> {
    const clean = normalizePath(path);
    if (!clean) {
      throw new Error('Invalid empty file path');
    }
    const existed = this.files.has(clean);
    this.ensureParentFolders(clean);
    const file = this.setFileContent(clean, data);
    this.emit(existed ? 'modify' : 'create', file);
    this.notifyChange();
    return file;
  }

  getMarkdownFiles(): ObsidianTFile[] {
    const result: ObsidianTFile[] = [];
    for (const path of this.files.keys()) {
      const f = makeTFile(path, this.stats.get(path));
      if (f.extension === 'md') {
        result.push(f);
      }
    }
    return result;
  }

  getAbstractFileByPath(path: string): ObsidianTAbstractFile | null {
    const clean = normalizePath(path);
    if (this.files.has(clean)) {
      return makeTFile(clean, this.stats.get(clean));
    }
    if (this.folders.has(clean)) {
      const slashIdx = clean.lastIndexOf('/');
      const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
      return { path: clean, name };
    }
    return null;
  }

  async read(file: ObsidianTFile): Promise<string> {
    const clean = normalizePath(file.path);
    const content = this.files.get(clean);
    if (content === undefined) {
      throw new Error(`File not found: ${clean}`);
    }
    return content;
  }

  async create(path: string, data: string): Promise<ObsidianTFile> {
    const clean = normalizePath(path);
    if (!clean) {
      throw new Error('Invalid empty file path');
    }
    this.ensureParentFolders(clean);
    const file = this.setFileContent(clean, data);
    this.emit('create', file);
    this.notifyChange();
    return file;
  }

  async modify(file: ObsidianTFile, data: string): Promise<void> {
    const clean = normalizePath(file.path);
    if (!clean || !this.files.has(clean)) {
      throw new Error(`File not found: ${clean}`);
    }
    const updated = this.setFileContent(clean, data);
    this.emit('modify', updated);
    this.notifyChange();
  }

  async delete(file: ObsidianTAbstractFile): Promise<void> {
    const clean = normalizePath(file.path);
    if (!clean) {
      return;
    }
    const wasFolder = this.folders.delete(clean);
    if (wasFolder) {
      const prefix = `${clean}/`;
      for (const key of [...this.files.keys()]) {
        if (key.startsWith(prefix)) {
          this.files.delete(key);
          this.stats.delete(key);
        }
      }
      for (const sub of [...this.folders]) {
        if (sub.startsWith(prefix)) {
          this.folders.delete(sub);
        }
      }
    }
    this.files.delete(clean);
    this.stats.delete(clean);
    const slashIdx = clean.lastIndexOf('/');
    const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
    const normalizedFile: ObsidianTAbstractFile =
      file.path === clean ? file : { ...file, path: clean, name };
    this.emit('delete', normalizedFile);
    this.notifyChange();
  }

  async createFolder(path: string): Promise<void> {
    const clean = normalizePath(path);
    if (clean.length > 0) {
      this.ensureParentFolders(clean);
      this.folders.add(clean);
    }
  }

  on(
    name: 'create' | 'modify' | 'delete',
    callback: (file: ObsidianTAbstractFile) => void,
  ): ObsidianEventRef;
  on(
    name: 'rename',
    callback: (file: ObsidianTAbstractFile, oldPath: string) => void,
  ): ObsidianEventRef;
  on(
    name: ObsidianVaultEventName,
    callback:
      | ((file: ObsidianTAbstractFile) => void)
      | ((file: ObsidianTAbstractFile, oldPath: string) => void),
  ): ObsidianEventRef {
    let map = this.eventListeners.get(name);
    if (!map) {
      map = new Map();
      this.eventListeners.set(name, map);
    }
    const id = this.nextEventId++;
    map.set(id, callback as VaultListener);
    return { id };
  }

  offref(ref: ObsidianEventRef): void {
    if (!ref || typeof ref.id !== 'number') {
      return;
    }
    for (const map of this.eventListeners.values()) {
      map.delete(ref.id);
    }
  }
}
