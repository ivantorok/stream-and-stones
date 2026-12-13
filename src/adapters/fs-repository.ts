import { statSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  AGENDA_HISTORY_FILENAME,
  buildExternalTaskId,
  cloneTaskNode,
  isAgendaExportMarkdown,
  isAgendaHistoryMarkdown,
  isLinkListMarkdown,
  isPathInQuickAddScope,
  isWorkspaceMetaMarkdown,
  LEGACY_WORKSPACE_META_FILENAME,
  normalizeVaultFolder,
  parseLegacyWorkspaceMetaJson,
  parseTaskMarkdown,
  parseWorkspaceMetaMarkdown,
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  sortDirectoryEntries,
  toFilename,
  WORKSPACE_META_FILENAME,
  type DirectoryEntry,
  type LoadTasksResult,
  type MarkdownFileCandidate,
  type QuickAddScope,
  type TaskNode,
  type TaskRepository,
  type WorkspaceMeta,
} from '../core/index.js';

export { WORKSPACE_META_FILENAME, LEGACY_WORKSPACE_META_FILENAME };

export interface ListMarkdownFilesOptions {
  readonly baseDir?: string;
  readonly recursive?: boolean;
  readonly maxDepth?: number;
  readonly maxEntries?: number;
  readonly maxDirs?: number;
}

export interface ListExternalQuickAddPathsOptions {
  readonly scope: QuickAddScope;
  readonly baseDir?: string;
  readonly tasksFolder?: string;
  readonly includeFolders?: readonly string[];
  readonly excludeFolders?: readonly string[];
  readonly maxDepth?: number;
  readonly maxEntries?: number;
  readonly maxDirs?: number;
}

const SKIPPED_SCAN_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage']);

function expandHomePath(rawPath: string): string {
  if (rawPath === '~') {
    return homedir();
  }
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return join(homedir(), rawPath.slice(2));
  }
  return rawPath;
}

/**
 * Walks up from `startDir` looking for an Obsidian vault marker (`.obsidian/` directory).
 * Returns the nearest vault root path, or `null` when `startDir` is not inside an Obsidian vault.
 */
export function detectObsidianVaultRoot(startDir: string): string | null {
  if (typeof startDir !== 'string' || !startDir || startDir.includes('\0')) {
    return null;
  }
  let cur = resolve(expandHomePath(startDir));
  for (let depth = 0; depth < 32; depth++) {
    try {
      if (statSync(join(cur, '.obsidian')).isDirectory()) {
        return cur;
      }
    } catch {
      // Not an Obsidian vault root at this directory level
    }
    const parent = dirname(cur);
    if (parent === cur) {
      break;
    }
    cur = parent;
  }
  return null;
}

function computeRelativeTasksFolder(baseDir: string, rootDir: string): string {
  const rel = relative(resolve(baseDir), resolve(rootDir)).replace(/\\/g, '/');
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) {
    return '';
  }
  return rel;
}

/**
 * Direct File IO adapter implementing the Checkpoint v1 flat Markdown rules:
 * - Every task lives as a top-level `.md` file inside `rootDir`.
 * - No `now/` or `later/` folder moves ever occur.
 * - Workspace ordering & triage state are persisted in syncable plain-Markdown `stream-and-stones.md`
 *   so every task `.md` file keeps strict Checkpoint v1 YAML frontmatter.
 */
const READ_CONCURRENCY = 16;
const SELF_DELETE_ECHO_WINDOW_MS = 2_000;
const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const TRANSIENT_RENAME_BACKOFF_MS = [15, 35, 75] as const;
const CANDIDATE_MISS_ERROR_CODES = new Set(['ENOENT', 'EISDIR', 'ENOTDIR']);

function sanitizeNonNegInt(value: number | undefined, fallback: number, maxCap: number): number {
  if (value === undefined || Number.isNaN(value)) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? maxCap : 0;
  }
  return Math.min(maxCap, Math.max(0, Math.floor(value)));
}

function normalizeWatchKey(rawFilename: string): string {
  return rawFilename.normalize('NFC').replace(/\\/g, '/').replace(/^\.\//, '');
}

async function renameAtomicWithRetry(
  tmpPath: string,
  targetPath: string,
  content: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= TRANSIENT_RENAME_BACKOFF_MS.length; attempt++) {
    try {
      await rename(tmpPath, targetPath);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException).code;
      if (!code || !TRANSIENT_RENAME_ERROR_CODES.has(code)) {
        throw err;
      }
      const delayMs = TRANSIENT_RENAME_BACKOFF_MS[attempt];
      if (delayMs !== undefined) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  // On Windows, AV / Search Indexer / cloud sync may hold a brief read handle preventing rename().
  // Fall back to direct UTF-8 overwrite rather than failing the user's save.
  if (platform === 'win32') {
    await writeFile(targetPath, content, 'utf8');
    await unlink(tmpPath).catch(() => {});
    return;
  }
  throw lastErr;
}

interface ParsedFileCacheEntry {
  readonly raw: string;
  /** `null` marks a known non-task file (e.g. standalone exported Agenda) cached to skip redundant reloads. */
  readonly task: TaskNode | null;
}

export class FsTaskRepository implements TaskRepository {
  private readonly idToFilename = new Map<string, string>();
  private readonly parsedCache = new Map<string, ParsedFileCacheEntry>();
  private readonly activeWrites = new Map<string, number>();
  private readonly recentSelfDeletes = new Map<string, number>();
  private lastMetaRaw: string | null = null;
  private lastHistoryRaw: string | null = null;
  private legacyMetaCleaned = false;
  private writeCounter = 0;
  private cachedVaultRoot: string | null | undefined = undefined;

  constructor(public readonly rootDir: string) {}

  private getDetectedVaultRoot(): string | null {
    if (this.cachedVaultRoot === undefined) {
      this.cachedVaultRoot = detectObsidianVaultRoot(this.rootDir);
    }
    return this.cachedVaultRoot;
  }

  isSelfWrite(filename: string): boolean {
    return (this.activeWrites.get(normalizeWatchKey(filename)) ?? 0) > 0;
  }

  private normalizeManagedFilename(rawFilename: string): string {
    const cleaned = normalizeWatchKey(rawFilename);
    const absRoot = resolve(this.rootDir);
    if (isAbsolute(rawFilename) || /^[a-zA-Z]:[\\/]/.test(rawFilename)) {
      return normalizeWatchKey(relative(absRoot, rawFilename));
    }
    const relToRoot = normalizeWatchKey(relative(absRoot, resolve(cleaned)));
    if (
      relToRoot.length > 0 &&
      !isAbsolute(relToRoot) &&
      !/^[a-zA-Z]:/.test(relToRoot) &&
      !relToRoot.startsWith('..') &&
      !relToRoot.includes('/') &&
      !relToRoot.includes('\\')
    ) {
      return relToRoot;
    }
    return cleaned;
  }

  cacheParsedTask(rawFilename: string, raw: string, task: TaskNode): void {
    const filename = this.normalizeManagedFilename(rawFilename);
    if (
      filename.length > 0 &&
      !isAbsolute(filename) &&
      !/^[a-zA-Z]:/.test(filename) &&
      !filename.startsWith('..') &&
      !filename.includes('/') &&
      !filename.includes('\\')
    ) {
      this.parsedCache.set(filename, { raw, task: cloneTaskNode(task) });
    }
  }

  consumeRecentSelfDelete(filename: string, nowMs: number = Date.now()): boolean {
    const key = normalizeWatchKey(filename);
    const deletedAt = this.recentSelfDeletes.get(key);
    if (deletedAt === undefined) {
      return false;
    }
    this.recentSelfDeletes.delete(key);
    return nowMs - deletedAt <= SELF_DELETE_ECHO_WINDOW_MS;
  }

  /**
   * Returns true iff every given filename is cached and matches the current disk bytes.
   * Lets TUI fs.watch skip redundant full-directory reloads on delayed self-write echoes.
   */
  async hasUnchangedCachedFiles(filenames: Iterable<string>): Promise<boolean> {
    let checkedAny = false;
    for (const rawFilename of filenames) {
      checkedAny = true;
      const filename = this.normalizeManagedFilename(rawFilename);
      const fullPath = join(this.rootDir, filename);
      const lowerFilename = filename.toLowerCase();
      if (
        lowerFilename === WORKSPACE_META_FILENAME ||
        lowerFilename === LEGACY_WORKSPACE_META_FILENAME
      ) {
        if (this.lastMetaRaw === null) {
          return false;
        }
        try {
          const content = await readFile(fullPath, 'utf8');
          if (content !== this.lastMetaRaw) {
            return false;
          }
        } catch {
          return false;
        }
        continue;
      }
      if (lowerFilename === AGENDA_HISTORY_FILENAME) {
        if (this.lastHistoryRaw === null) {
          return false;
        }
        try {
          const content = await readFile(fullPath, 'utf8');
          if (content !== this.lastHistoryRaw) {
            return false;
          }
        } catch {
          return false;
        }
        continue;
      }
      const cached = this.parsedCache.get(filename);
      if (!cached) {
        return false;
      }
      try {
        const content = await readFile(fullPath, 'utf8');
        if (content !== cached.raw) {
          return false;
        }
      } catch {
        return false;
      }
    }
    return checkedAny;
  }

  private async ensureRootDir(): Promise<void> {
    await mkdir(this.rootDir, { recursive: true });
  }

  private async withSelfWriteGuard<T>(filename: string, operation: () => Promise<T>): Promise<T> {
    const key = normalizeWatchKey(filename);
    this.activeWrites.set(key, (this.activeWrites.get(key) ?? 0) + 1);
    try {
      return await operation();
    } finally {
      const nextCount = (this.activeWrites.get(key) ?? 1) - 1;
      if (nextCount <= 0) {
        this.activeWrites.delete(key);
      } else {
        this.activeWrites.set(key, nextCount);
      }
    }
  }

  private async writeFileAtomic(targetPath: string, content: string): Promise<void> {
    await this.ensureRootDir();
    const tmpName = `.tmp-${process.pid}-${Date.now()}-${++this.writeCounter}`;
    const tmpPath = join(this.rootDir, tmpName);
    try {
      await writeFile(tmpPath, content, 'utf8');
      await renameAtomicWithRetry(tmpPath, targetPath, content);
    } catch (err) {
      await unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  /**
   * Resolves a Markdown path (supporting `~` home expansion and relative paths against `rootDir`)
   * to a canonical absolute path.
   */
  resolveMarkdownPath(filePath: string): string {
    const expanded = expandHomePath(filePath);
    return isAbsolute(expanded) ? resolve(expanded) : resolve(this.rootDir, expanded);
  }

  private resolveSafeTaskFilename(taskId: string): string {
    const existingName = this.idToFilename.get(taskId);
    if (
      existingName !== undefined &&
      !existingName.includes('\0') &&
      this.isManagedMarkdownPath(join(this.rootDir, existingName))
    ) {
      return existingName;
    }
    const trimmed = taskId.trim();
    if (
      trimmed.length === 0 ||
      taskId !== trimmed ||
      taskId.includes('\0') ||
      taskId.includes('/') ||
      taskId.includes('\\')
    ) {
      throw new Error(`Refusing unsafe task filename for task id "${taskId}".`);
    }
    const candidate = toFilename(taskId);
    const lower = candidate.toLowerCase();
    if (
      candidate.startsWith('.') ||
      candidate.includes('/') ||
      candidate.includes('\\') ||
      candidate.includes('\0') ||
      lower === WORKSPACE_META_FILENAME ||
      lower === AGENDA_HISTORY_FILENAME ||
      lower === LEGACY_WORKSPACE_META_FILENAME ||
      !this.isManagedMarkdownPath(join(this.rootDir, candidate))
    ) {
      throw new Error(`Refusing unsafe or reserved task filename "${candidate}" for task id "${taskId}".`);
    }
    return candidate;
  }

  getTaskFilePath(taskId: string): string {
    const existingName = this.idToFilename.get(taskId);
    return join(this.rootDir, existingName ?? toFilename(taskId));
  }

  /**
   * Returns true iff `filePath` is a direct non-hidden `.md` child of `rootDir`
   * (excluding workspace metadata `stream-and-stones.md` and `agenda-history.md`).
   */
  isManagedMarkdownPath(filePath: string): boolean {
    if (!filePath || filePath.includes('\0')) {
      return false;
    }
    const expanded = expandHomePath(filePath);
    const resolvedPath = isAbsolute(expanded) ? resolve(expanded) : resolve(this.rootDir, expanded);
    const rel = relative(this.rootDir, resolvedPath);
    const lower = rel.toLowerCase();
    return (
      rel.length > 0 &&
      !isAbsolute(rel) &&
      !/^[a-zA-Z]:/.test(rel) &&
      !rel.startsWith('..') &&
      !rel.includes('/') &&
      !rel.includes('\\') &&
      lower.endsWith('.md') &&
      !rel.startsWith('.') &&
      lower !== WORKSPACE_META_FILENAME &&
      lower !== AGENDA_HISTORY_FILENAME
    );
  }

  /**
   * Associates `taskId` with an existing direct child `.md` filename inside `rootDir`
   * so an adopted semi-prepared file is upgraded in-place rather than duplicated.
   */
  bindTaskFilePath(taskId: string, filePath: string): void {
    if (!filePath || filePath.includes('\0')) {
      return;
    }
    const resolvedPath = this.resolveMarkdownPath(filePath);
    const rel = relative(this.rootDir, resolvedPath);
    if (this.isManagedMarkdownPath(resolvedPath)) {
      this.idToFilename.set(taskId, rel);
    }
  }

  /**
   * Formats a filesystem path outside `rootDir` as a clean vault-relative (or workspace-relative)
   * forward-slash `externalPath` for `stream-and-stones.md`, falling back to the resolved path
   * when located outside both the detected Obsidian Vault root and `rootDir`.
   */
  toExternalNotePath(filePath: string): string | undefined {
    if (!filePath || filePath.includes('\0')) {
      return undefined;
    }
    const expanded = expandHomePath(filePath);
    const resolvedPath = isAbsolute(expanded) ? resolve(expanded) : resolve(this.rootDir, expanded);
    const baseDir = this.getDetectedVaultRoot() ?? resolve(this.rootDir);
    const rel = relative(baseDir, resolvedPath).replace(/\\/g, '/');
    if (
      rel.length > 0 &&
      !rel.startsWith('..') &&
      !isAbsolute(rel) &&
      !/^[a-zA-Z]:/.test(rel)
    ) {
      return rel;
    }
    return resolvedPath.replace(/\\/g, '/');
  }

  getMetaFilePath(): string {
    return join(this.rootDir, WORKSPACE_META_FILENAME);
  }

  async listMarkdownFileNames(): Promise<string[]> {
    await this.ensureRootDir();
    const entries = await readdir(this.rootDir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map((e) => e.name);
  }

  /**
   * Lists non-hidden `.md` files (excluding workspace metadata and agenda history)
   * along with their modification timestamps for the TUI fuzzy file picker.
   * Performs a bounded BFS walk so shallow workspace files are always discovered first
   * and nested subdirectories (e.g. `exports/`, `notes/`) are searchable without manual typing.
   */
  async listMarkdownFilesWithMeta(
    options: ListMarkdownFilesOptions = {},
  ): Promise<MarkdownFileCandidate[]> {
    const rawBase = options.baseDir ? expandHomePath(options.baseDir) : this.rootDir;
    const baseDir = isAbsolute(rawBase) ? rawBase : resolve(this.rootDir, rawBase);
    const recursive = options.recursive ?? true;
    const maxDepth = sanitizeNonNegInt(options.maxDepth, 4, 64);
    const maxEntries = sanitizeNonNegInt(options.maxEntries, 500, 100_000);
    const maxDirs = sanitizeNonNegInt(options.maxDirs, 150, 50_000);

    if (maxEntries === 0 || maxDirs === 0) {
      return [];
    }

    if (resolve(baseDir) === resolve(this.rootDir)) {
      await this.ensureRootDir();
    }

    const discovered: Array<{ readonly relPath: string; readonly absPath: string }> = [];
    const queue: Array<{ readonly absDir: string; readonly relDir: string; readonly depth: number }> = [
      { absDir: baseDir, relDir: '', depth: 0 },
    ];
    let visitedDirs = 0;

    while (queue.length > 0 && discovered.length < maxEntries && visitedDirs < maxDirs) {
      const current = queue.shift()!;
      visitedDirs++;
      let entries;
      try {
        entries = await readdir(current.absDir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        if (entry.isFile()) {
          const lower = entry.name.toLowerCase();
          if (
            lower.endsWith('.md') &&
            lower !== WORKSPACE_META_FILENAME &&
            lower !== AGENDA_HISTORY_FILENAME
          ) {
            const relPath = current.relDir ? `${current.relDir}/${entry.name}` : entry.name;
            discovered.push({ relPath, absPath: join(current.absDir, entry.name) });
            if (discovered.length >= maxEntries) {
              break;
            }
          }
        } else if (
          recursive &&
          entry.isDirectory() &&
          current.depth < maxDepth &&
          !SKIPPED_SCAN_DIRS.has(entry.name)
        ) {
          const nextRel = current.relDir ? `${current.relDir}/${entry.name}` : entry.name;
          queue.push({
            absDir: join(current.absDir, entry.name),
            relDir: nextRel,
            depth: current.depth + 1,
          });
        }
      }
    }

    const results: MarkdownFileCandidate[] = [];
    for (let offset = 0; offset < discovered.length; offset += READ_CONCURRENCY) {
      const batch = discovered.slice(offset, offset + READ_CONCURRENCY);
      const batchMeta = await Promise.all(
        batch.map(async (item): Promise<MarkdownFileCandidate> => {
          try {
            const info = await stat(item.absPath);
            return { name: item.relPath, mtimeMs: info.mtimeMs };
          } catch {
            return { name: item.relPath, mtimeMs: 0 };
          }
        }),
      );
      results.push(...batchMeta);
    }
    return results;
  }

  /**
   * Discovers read-only external `.md` paths eligible for Quick-Add fuzzy search under
   * `quickAddScope` (`'tasks-folder' | 'folders' | 'vault'`), returning paths normalized
   * relative to the resolved vault/workspace base directory (matching Obsidian's
   * `stream-and-stones.md` format without per-file `stat()` overhead).
   */
  async listExternalQuickAddPaths(
    options: ListExternalQuickAddPathsOptions,
  ): Promise<string[]> {
    if (options.scope === 'tasks-folder') {
      return [];
    }

    const maxDepth = sanitizeNonNegInt(options.maxDepth, 10, 64);
    const maxEntries = sanitizeNonNegInt(options.maxEntries, 10_000, 100_000);
    const maxDirs = sanitizeNonNegInt(options.maxDirs, 1_000, 50_000);
    if (maxEntries === 0 || maxDirs === 0) {
      return [];
    }

    const baseDir = options.baseDir
      ? resolve(expandHomePath(options.baseDir))
      : (this.getDetectedVaultRoot() ?? resolve(this.rootDir));
    const tasksFolder =
      options.tasksFolder !== undefined
        ? normalizeVaultFolder(options.tasksFolder)
        : computeRelativeTasksFolder(baseDir, this.rootDir);

    const excludedFolders = (options.excludeFolders ?? [])
      .map(normalizeVaultFolder)
      .filter((f) => f.length > 0);
    const isDirExcluded = (relDir: string): boolean =>
      excludedFolders.some((ex) => relDir === ex || relDir.startsWith(`${ex}/`));

    const queue: Array<{ readonly absDir: string; readonly relDir: string; readonly depth: number }> = [];
    const seenDirs = new Set<string>();

    if (options.scope === 'folders') {
      const includes = options.includeFolders ?? [];
      for (const rawInc of includes) {
        const clean = normalizeVaultFolder(rawInc);
        if (!clean || clean.includes('\0')) {
          continue;
        }
        const segments = clean.split('/');
        if (
          segments.some(
            (seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.') || seg === 'node_modules',
          )
        ) {
          continue;
        }
        if (isDirExcluded(clean) || seenDirs.has(clean)) {
          continue;
        }
        const absDir = resolve(baseDir, ...segments);
        const relCheck = relative(baseDir, absDir);
        if (relCheck.startsWith('..') || isAbsolute(relCheck)) {
          continue;
        }
        seenDirs.add(clean);
        queue.push({ absDir, relDir: clean, depth: 0 });
      }
    } else {
      seenDirs.add('');
      queue.push({ absDir: baseDir, relDir: '', depth: 0 });
    }

    const scopeOptions = {
      tasksFolder,
      scope: options.scope,
      includeFolders: options.includeFolders,
      excludeFolders: options.excludeFolders,
    };

    const discovered: string[] = [];
    const seenPaths = new Set<string>();
    let visitedDirs = 0;

    while (queue.length > 0 && discovered.length < maxEntries && visitedDirs < maxDirs) {
      const current = queue.shift()!;
      visitedDirs++;
      let entries;
      try {
        entries = await readdir(current.absDir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') {
          continue;
        }
        if (entry.isFile()) {
          if (!entry.name.toLowerCase().endsWith('.md')) {
            continue;
          }
          const relPath = current.relDir ? `${current.relDir}/${entry.name}` : entry.name;
          if (!seenPaths.has(relPath) && isPathInQuickAddScope(relPath, scopeOptions)) {
            seenPaths.add(relPath);
            discovered.push(relPath);
            if (discovered.length >= maxEntries) {
              break;
            }
          }
        } else if (entry.isDirectory() && current.depth < maxDepth) {
          const nextRel = current.relDir ? `${current.relDir}/${entry.name}` : entry.name;
          if (!isDirExcluded(nextRel) && !seenDirs.has(nextRel)) {
            seenDirs.add(nextRel);
            queue.push({
              absDir: join(current.absDir, entry.name),
              relDir: nextRel,
              depth: current.depth + 1,
            });
          }
        }
      }
    }

    return discovered;
  }

  /**
   * Lists direct non-hidden subdirectories and `.md` files in `targetDir`
   * (defaulting to `rootDir`) for TUI tree browsing and live path-prefix completion.
   */
  async listDirectoryEntries(
    targetDir?: string,
    relativePrefix = '',
  ): Promise<DirectoryEntry[]> {
    const rawDir = targetDir ? expandHomePath(targetDir) : this.rootDir;
    const resolvedDir = isAbsolute(rawDir) ? rawDir : resolve(this.rootDir, rawDir);

    if (resolve(resolvedDir) === resolve(this.rootDir)) {
      await this.ensureRootDir();
    }

    let entries;
    try {
      entries = await readdir(resolvedDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs: DirectoryEntry[] = [];
    const fileNames: string[] = [];
    const cleanPrefix = relativePrefix.replace(/\\/g, '/').replace(/\/+$/, '');

    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') {
          continue;
        }
        const relPath = cleanPrefix ? `${cleanPrefix}/${entry.name}` : entry.name;
        dirs.push({ name: entry.name, path: relPath, kind: 'dir' });
      } else if (
        entry.isFile() &&
        entry.name.toLowerCase().endsWith('.md') &&
        entry.name.toLowerCase() !== WORKSPACE_META_FILENAME &&
        entry.name.toLowerCase() !== AGENDA_HISTORY_FILENAME
      ) {
        fileNames.push(entry.name);
      }
    }

    const files: DirectoryEntry[] = [];
    for (let offset = 0; offset < fileNames.length; offset += READ_CONCURRENCY) {
      const batch = fileNames.slice(offset, offset + READ_CONCURRENCY);
      const batchEntries = await Promise.all(
        batch.map(async (name): Promise<DirectoryEntry> => {
          const relPath = cleanPrefix ? `${cleanPrefix}/${name}` : name;
          try {
            const info = await stat(join(resolvedDir, name));
            return { name, path: relPath, kind: 'file', mtimeMs: info.mtimeMs };
          } catch {
            return { name, path: relPath, kind: 'file', mtimeMs: 0 };
          }
        }),
      );
      files.push(...batchEntries);
    }

    return sortDirectoryEntries([...dirs, ...files]);
  }

  getLegacyMetaFilePath(): string {
    return join(this.rootDir, LEGACY_WORKSPACE_META_FILENAME);
  }

  async loadTasks(): Promise<LoadTasksResult> {
    await this.ensureRootDir();
    const entries = await readdir(this.rootDir, { withFileTypes: true });
    const tasks: TaskNode[] = [];
    const warnings: string[] = [];
    const nextIdToFilename = new Map<string, string>();
    const nextIdToTaskIndex = new Map<string, number>();

    const mdEntries = entries
      .filter((entry) => {
        const lower = entry.name.toLowerCase();
        return (
          entry.isFile() &&
          lower.endsWith('.md') &&
          !entry.name.startsWith('.') &&
          lower !== WORKSPACE_META_FILENAME &&
          lower !== AGENDA_HISTORY_FILENAME
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const liveNames = new Set<string>(mdEntries.map((entry) => normalizeWatchKey(entry.name)));
    for (const cachedName of this.parsedCache.keys()) {
      if (!liveNames.has(cachedName)) {
        this.parsedCache.delete(cachedName);
      }
    }

    for (let offset = 0; offset < mdEntries.length; offset += READ_CONCURRENCY) {
      const batch = mdEntries.slice(offset, offset + READ_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map(async (entry): Promise<{ task?: TaskNode; warning?: string; name: string }> => {
          const fullPath = join(this.rootDir, entry.name);
          const cacheKey = normalizeWatchKey(entry.name);
          try {
            const content = await readFile(fullPath, 'utf8');
            const cached = this.parsedCache.get(cacheKey);
            if (cached && cached.raw === content) {
              return cached.task
                ? { task: cloneTaskNode(cached.task), name: entry.name }
                : { name: entry.name };
            }
            if (
              isWorkspaceMetaMarkdown(content) ||
              isAgendaExportMarkdown(content) ||
              isAgendaHistoryMarkdown(content) ||
              isLinkListMarkdown(content)
            ) {
              this.parsedCache.set(cacheKey, { raw: content, task: null });
              return { name: entry.name };
            }
            const task = parseTaskMarkdown(content);
            this.parsedCache.set(cacheKey, { raw: content, task: cloneTaskNode(task) });
            return { task, name: entry.name };
          } catch (err) {
            this.parsedCache.delete(cacheKey);
            const message = err instanceof Error ? err.message : String(err);
            return { warning: `Skipped "${entry.name}": ${message}`, name: entry.name };
          }
        }),
      );

      for (const result of batchResults) {
        if (result.task) {
          const existingName = nextIdToFilename.get(result.task.id);
          if (existingName !== undefined) {
            const canonicalName = toFilename(result.task.id);
            if (result.name === canonicalName && existingName !== canonicalName) {
              const existingIdx = nextIdToTaskIndex.get(result.task.id)!;
              tasks[existingIdx] = result.task;
              nextIdToFilename.set(result.task.id, result.name);
              warnings.push(
                `Skipped "${existingName}": duplicate task id "${result.task.id}" (preferring canonical "${result.name}").`,
              );
            } else {
              warnings.push(
                `Skipped "${result.name}": duplicate task id "${result.task.id}" (already loaded from "${existingName}").`,
              );
            }
            continue;
          }
          nextIdToFilename.set(result.task.id, result.name);
          nextIdToTaskIndex.set(result.task.id, tasks.length);
          tasks.push(result.task);
        } else if (result.warning) {
          warnings.push(result.warning);
        }
      }
    }

    this.idToFilename.clear();
    for (const [id, name] of nextIdToFilename) {
      this.idToFilename.set(id, name);
    }

    return { tasks, warnings };
  }

  async saveTask(task: TaskNode): Promise<void> {
    const filename = this.resolveSafeTaskFilename(task.id);
    const cacheKey = normalizeWatchKey(filename);
    const fullPath = join(this.rootDir, filename);
    const markdown = serializeTaskMarkdown(task);
    await this.withSelfWriteGuard(filename, async () => {
      await this.writeFileAtomic(fullPath, markdown);
      this.recentSelfDeletes.delete(cacheKey);
    });
    this.idToFilename.set(task.id, filename);
    let cachedTask: TaskNode;
    try {
      cachedTask = parseTaskMarkdown(markdown);
    } catch {
      cachedTask = cloneTaskNode(task);
    }
    this.parsedCache.set(cacheKey, { raw: markdown, task: cachedTask });
  }

  async deleteTask(taskId: string): Promise<void> {
    const filename = this.resolveSafeTaskFilename(taskId);
    const cacheKey = normalizeWatchKey(filename);
    const fullPath = join(this.rootDir, filename);
    await this.withSelfWriteGuard(filename, async () => {
      try {
        await unlink(fullPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw err;
        }
      }
      this.recentSelfDeletes.set(cacheKey, Date.now());
    });
    this.idToFilename.delete(taskId);
    this.parsedCache.delete(cacheKey);
  }

  async loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
    // 1. Try reading the plain Markdown workspace state note (stream-and-stones.md)
    try {
      const raw = await readFile(this.getMetaFilePath(), 'utf8');
      this.lastMetaRaw = raw;
      const parsed = parseWorkspaceMetaMarkdown(raw);
      if (parsed) {
        return parsed;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }

    // 2. Fall back to legacy .stream-and-stones.json if present
    try {
      const legacyRaw = await readFile(this.getLegacyMetaFilePath(), 'utf8');
      this.lastMetaRaw = legacyRaw;
      this.legacyMetaCleaned = false;
      return parseLegacyWorkspaceMetaJson(legacyRaw);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this.lastMetaRaw = null;
        this.legacyMetaCleaned = true;
        return null;
      }
      throw err;
    }
  }

  async saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
    const markdown = serializeWorkspaceMetaMarkdown(meta);
    await this.withSelfWriteGuard(WORKSPACE_META_FILENAME, async () => {
      await this.writeFileAtomic(this.getMetaFilePath(), markdown);
    });
    this.lastMetaRaw = markdown;

    // One-time migration: delete legacy .stream-and-stones.json if it exists
    if (!this.legacyMetaCleaned) {
      this.legacyMetaCleaned = true;
      try {
        await this.withSelfWriteGuard(LEGACY_WORKSPACE_META_FILENAME, async () => {
          await unlink(this.getLegacyMetaFilePath()).catch(() => {});
        });
      } catch {
        // Ignore migration cleanup error
      }
    }
  }

  async loadAgendaHistory(): Promise<string | null> {
    try {
      const content = await readFile(join(this.rootDir, AGENDA_HISTORY_FILENAME), 'utf8');
      this.lastHistoryRaw = content;
      return content;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this.lastHistoryRaw = null;
        return null;
      }
      throw err;
    }
  }

  async saveAgendaHistory(markdown: string): Promise<void> {
    await this.withSelfWriteGuard(AGENDA_HISTORY_FILENAME, async () => {
      await this.writeFileAtomic(join(this.rootDir, AGENDA_HISTORY_FILENAME), markdown);
    });
    this.lastHistoryRaw = markdown;
  }

  /**
   * Resolves a user-supplied Markdown file path (relative to `fromPath`'s directory if provided,
   * relative to `rootDir`, or absolute) and reads its UTF-8 content for single-file input / digestion.
   */
  async readMarkdownFile(
    filePath: string,
    fromPath?: string,
  ): Promise<{ readonly resolvedPath: string; readonly content: string }> {
    const candidates: string[] = [];
    const pushWithOptionalExt = (candidate: string): void => {
      if (!candidates.includes(candidate)) {
        candidates.push(candidate);
      }
      if (!candidate.toLowerCase().endsWith('.md')) {
        const withExt = `${candidate}.md`;
        if (!candidates.includes(withExt)) {
          candidates.push(withExt);
        }
      }
    };

    const expandedPath = expandHomePath(filePath);
    const vaultRoot = this.getDetectedVaultRoot();
    const hasSharedVaultRoot =
      vaultRoot !== null && resolve(vaultRoot) !== resolve(this.rootDir);
    const normalizedSegments = expandedPath.replace(/\\/g, '/').split('/');
    const hasDotDotTraversal = normalizedSegments.includes('..');

    if (isAbsolute(expandedPath)) {
      pushWithOptionalExt(expandedPath);
    } else {
      if (fromPath) {
        const expandedFrom = expandHomePath(fromPath);
        const fromDir = dirname(
          isAbsolute(expandedFrom) ? expandedFrom : resolve(this.rootDir, expandedFrom),
        );
        pushWithOptionalExt(resolve(fromDir, expandedPath));
        if (
          hasSharedVaultRoot &&
          !isAbsolute(expandedFrom) &&
          !hasDotDotTraversal &&
          !expandedFrom.replace(/\\/g, '/').split('/').includes('..')
        ) {
          const vaultFromDir = dirname(resolve(vaultRoot, expandedFrom));
          const vaultSibling = resolve(vaultFromDir, expandedPath);
          const relSibling = relative(vaultRoot, vaultSibling);
          if (
            relSibling.length > 0 &&
            !relSibling.startsWith('..') &&
            !isAbsolute(relSibling) &&
            !/^[a-zA-Z]:/.test(relSibling)
          ) {
            pushWithOptionalExt(vaultSibling);
          }
        }
      }
      pushWithOptionalExt(resolve(this.rootDir, expandedPath));
      if (hasSharedVaultRoot && !hasDotDotTraversal) {
        const vaultCandidate = resolve(vaultRoot, expandedPath);
        const relToVault = relative(vaultRoot, vaultCandidate);
        if (
          relToVault.length > 0 &&
          !relToVault.startsWith('..') &&
          !isAbsolute(relToVault) &&
          !/^[a-zA-Z]:/.test(relToVault)
        ) {
          pushWithOptionalExt(vaultCandidate);
        }
      }
    }

    let lastErr: unknown;
    for (const candidate of candidates) {
      try {
        const content = await readFile(candidate, 'utf8');
        return { resolvedPath: candidate, content };
      } catch (err) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException).code;
        if (!code || !CANDIDATE_MISS_ERROR_CODES.has(code)) {
          throw err;
        }
      }
    }

    // Bare-stem fallback: case-insensitive rootDir match (+2 inFolder bonus) and shared Obsidian Vault
    // shortest-path wikilink fallback (e.g. `[[Spec Note]]` -> `<vault>/Projects/Spec Note.md`).
    const trimmedBare = expandedPath.trim();
    if (
      trimmedBare.length > 0 &&
      !isAbsolute(trimmedBare) &&
      !hasDotDotTraversal &&
      !trimmedBare.includes('/') &&
      !trimmedBare.includes('\\')
    ) {
      const targetStem = trimmedBare.toLowerCase().endsWith('.md')
        ? trimmedBare.slice(0, -3)
        : trimmedBare;
      const lowerStem = targetStem.toLowerCase();
      if (targetStem.length > 0) {
        let bestAbsPath: string | null = null;
        let bestTieKey = '';
        let bestScore = 0;

        const isOpaqueExtStem = /^ext-[0-9a-f]{8}-/.test(lowerStem);
        const considerCandidate = (absPath: string, tieKey: string, baseName: string, inFolder: boolean): void => {
          const lowerBase = baseName.toLowerCase();
          if (
            baseName.startsWith('.') ||
            !lowerBase.endsWith('.md') ||
            lowerBase === WORKSPACE_META_FILENAME ||
            lowerBase === AGENDA_HISTORY_FILENAME ||
            lowerBase === LEGACY_WORKSPACE_META_FILENAME
          ) {
            return;
          }
          const stem = baseName.slice(0, -3);
          const exact =
            stem === targetStem ||
            (isOpaqueExtStem && buildExternalTaskId(tieKey) === targetStem);
          const ci =
            !exact &&
            (stem.toLowerCase() === lowerStem ||
              (isOpaqueExtStem && buildExternalTaskId(tieKey).toLowerCase() === lowerStem));
          if (!exact && !ci) {
            return;
          }
          const score = (inFolder ? 2 : 0) + (exact ? 2 : 1);
          if (score > bestScore || (score === bestScore && tieKey.localeCompare(bestTieKey) < 0)) {
            bestScore = score;
            bestAbsPath = absPath;
            bestTieKey = tieKey;
          }
        };

        try {
          const rootEntries = await readdir(this.rootDir, { withFileTypes: true });
          for (const entry of rootEntries) {
            if (entry.isFile()) {
              considerCandidate(join(this.rootDir, entry.name), entry.name, entry.name, true);
            }
          }
        } catch {
          // Ignore missing/unreadable rootDir during fallback scan
        }

        if (hasSharedVaultRoot) {
          const externalPaths = await this.listExternalQuickAddPaths({
            scope: 'vault',
            baseDir: vaultRoot,
          });
          for (const relPath of externalPaths) {
            const baseName = relPath.split('/').pop() ?? relPath;
            considerCandidate(resolve(vaultRoot, relPath), relPath, baseName, false);
          }
        }

        if (bestAbsPath !== null) {
          try {
            const content = await readFile(bestAbsPath, 'utf8');
            return { resolvedPath: bestAbsPath, content };
          } catch (err) {
            lastErr = err;
            const code = (err as NodeJS.ErrnoException).code;
            if (!code || !CANDIDATE_MISS_ERROR_CODES.has(code)) {
              throw err;
            }
          }
        }
      }
    }

    throw lastErr ?? new Error(`Markdown file not found: "${filePath}".`);
  }

  /**
   * Writes a standalone Markdown file (e.g. an exported Agenda) atomically, creating
   * parent directories as needed and guarding against watcher echoes if written inside `rootDir`.
   */
  async writeMarkdownFile(filePath: string, content: string): Promise<string> {
    const expanded = expandHomePath(filePath);
    const resolvedPath = isAbsolute(expanded) ? expanded : resolve(this.rootDir, expanded);
    const parentDir = dirname(resolvedPath);
    await mkdir(parentDir, { recursive: true });
    const rel = relative(this.rootDir, resolvedPath);
    const isDirectRootChild =
      rel.length > 0 &&
      !isAbsolute(rel) &&
      !/^[a-zA-Z]:/.test(rel) &&
      !rel.startsWith('..') &&
      !rel.includes('/') &&
      !rel.includes('\\');

    const doWrite = async (): Promise<void> => {
      const tmpName = `.tmp-${process.pid}-${Date.now()}-${++this.writeCounter}`;
      const tmpPath = join(parentDir, tmpName);
      try {
        await writeFile(tmpPath, content, 'utf8');
        await renameAtomicWithRetry(tmpPath, resolvedPath, content);
      } catch (err) {
        await unlink(tmpPath).catch(() => {});
        throw err;
      }
    };

    if (isDirectRootChild) {
      const cacheKey = normalizeWatchKey(rel);
      await this.withSelfWriteGuard(rel, doWrite);
      const lowerRel = rel.toLowerCase();
      if (lowerRel === WORKSPACE_META_FILENAME) {
        this.lastMetaRaw = content;
      } else if (lowerRel === AGENDA_HISTORY_FILENAME) {
        this.lastHistoryRaw = content;
      } else if (
        isWorkspaceMetaMarkdown(content) ||
        isAgendaExportMarkdown(content) ||
        isLinkListMarkdown(content) ||
        isAgendaHistoryMarkdown(content)
      ) {
        this.parsedCache.set(cacheKey, { raw: content, task: null });
      } else {
        this.parsedCache.delete(cacheKey);
      }
    } else {
      await doWrite();
    }
    return resolvedPath;
  }
}
