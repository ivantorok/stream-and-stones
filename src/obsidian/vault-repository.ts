import {
  AGENDA_HISTORY_FILENAME,
  buildExternalTaskId,
  cloneTaskNode,
  isAgendaExportMarkdown,
  isAgendaHistoryMarkdown,
  isLinkListMarkdown,
  isWorkspaceMetaMarkdown,
  LEGACY_WORKSPACE_META_FILENAME,
  normalizeVaultFolder,
  parseLegacyWorkspaceMetaJson,
  parseTaskMarkdown,
  parseWorkspaceMetaMarkdown,
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  toFilename,
  WORKSPACE_META_FILENAME,
  type LoadTasksResult,
  type TaskNode,
  type TaskRepository,
  type WorkspaceMeta,
} from '../core/index.js';
import {
  LEGACY_OBSIDIAN_META_FILENAME,
  OBSIDIAN_META_FILENAME,
  type ObsidianTAbstractFile,
  type ObsidianTFile,
  type ObsidianVault,
} from './types.js';

export { normalizeVaultFolder };

export function joinVaultPath(folder: string, filename: string): string {
  const normalized = normalizeVaultFolder(folder);
  const cleanFile = filename.replace(/^\/+/, '');
  return normalized.length > 0 ? `${normalized}/${cleanFile}` : cleanFile;
}

export function isDirectChildInFolder(filePath: string, folder: string): boolean {
  const normalizedFolder = normalizeVaultFolder(folder);
  const cleanPath = filePath.replace(/^\/+/, '');
  if (normalizedFolder.length === 0) {
    return cleanPath.length > 0 && !cleanPath.includes('/');
  }
  const prefix = `${normalizedFolder}/`;
  if (!cleanPath.startsWith(prefix)) {
    return false;
  }
  const remainder = cleanPath.slice(prefix.length);
  return remainder.length > 0 && !remainder.includes('/');
}

function isTFile(file: ObsidianTAbstractFile | null): file is ObsidianTFile {
  return file !== null && 'extension' in file;
}

/**
 * Obsidian Vault persistence adapter implementing the Checkpoint v1 flat Markdown rules:
 * - Reads and writes direct `.md` children inside `tasksFolder` (never creates `now/` or `later/` subfolders).
 * - Stores ordering & triage metadata in syncable plain-Markdown `stream-and-stones.md` via `vault.adapter`.
 * - Tracks self-initiated writes so external vault watchers avoid redundant reload loops.
 */
const READ_CONCURRENCY = 16;
const SELF_DELETE_ECHO_WINDOW_MS = 2_000;

interface ParsedFileCacheEntry {
  readonly raw: string;
  /** `null` marks a known non-task file (e.g. standalone exported Agenda) cached to skip redundant reloads. */
  readonly task: TaskNode | null;
  readonly mtime?: number;
  readonly size?: number;
}

export class ObsidianVaultRepository implements TaskRepository {
  public readonly tasksFolder: string;
  private readonly idToPath = new Map<string, string>();
  private readonly activeWrites = new Map<string, number>();
  private readonly recentSelfDeletes = new Map<string, number>();
  private readonly parsedCache = new Map<string, ParsedFileCacheEntry>();
  private folderExistsVerified = false;
  private legacyMetaCleaned = false;

  constructor(
    private readonly vault: ObsidianVault,
    tasksFolder: string,
  ) {
    this.tasksFolder = normalizeVaultFolder(tasksFolder);
  }

  private readFileFast(file: ObsidianTFile): Promise<string> {
    return this.vault.cachedRead ? this.vault.cachedRead(file) : this.vault.read(file);
  }

  private isReservedInternalPath(cleanPath: string): boolean {
    const lower = cleanPath.replace(/^\/+/, '').toLowerCase();
    return (
      lower === this.getMetaPath().toLowerCase() ||
      lower === this.getHistoryPath().toLowerCase() ||
      lower === this.getLegacyMetaPath().toLowerCase()
    );
  }

  private resolveSafeTaskPath(taskId: string): string {
    const existingPath = this.idToPath.get(taskId);
    if (
      existingPath !== undefined &&
      !existingPath.includes('\0') &&
      !existingPath.includes('\\') &&
      this.isManagedMarkdownPath(existingPath) &&
      !this.isReservedInternalPath(existingPath)
    ) {
      return existingPath;
    }
    const trimmed = taskId.trim();
    if (
      trimmed.length === 0 ||
      taskId !== trimmed ||
      taskId === '.' ||
      taskId === '..' ||
      taskId.includes('\0') ||
      taskId.includes('/') ||
      taskId.includes('\\')
    ) {
      throw new Error(`Refusing unsafe task filename for task id "${taskId}".`);
    }
    const candidate = toFilename(taskId);
    const lowerCandidate = candidate.toLowerCase();
    const targetPath = joinVaultPath(this.tasksFolder, candidate);
    if (
      candidate.startsWith('.') ||
      candidate.includes('/') ||
      candidate.includes('\\') ||
      candidate.includes('\0') ||
      lowerCandidate === WORKSPACE_META_FILENAME ||
      lowerCandidate === AGENDA_HISTORY_FILENAME ||
      lowerCandidate === LEGACY_WORKSPACE_META_FILENAME ||
      !this.isManagedMarkdownPath(targetPath) ||
      this.isReservedInternalPath(targetPath)
    ) {
      throw new Error(
        `Refusing unsafe or reserved task filename "${candidate}" for task id "${taskId}".`,
      );
    }
    return targetPath;
  }

  getTaskPath(taskId: string): string {
    return this.idToPath.get(taskId) ?? joinVaultPath(this.tasksFolder, toFilename(taskId));
  }

  /**
   * Associates `taskId` with an existing managed `.md` path inside `tasksFolder`
   * so an adopted semi-prepared Vault file is upgraded in-place rather than duplicated.
   */
  bindTaskFilePath(taskId: string, vaultPath: string): void {
    const clean = vaultPath.trim().replace(/^\/+/, '');
    if (this.isManagedMarkdownPath(clean) && !this.isReservedInternalPath(clean)) {
      this.idToPath.set(taskId, clean);
    }
  }

  getMetaPath(): string {
    return joinVaultPath(this.tasksFolder, OBSIDIAN_META_FILENAME);
  }

  getHistoryPath(): string {
    return joinVaultPath(this.tasksFolder, AGENDA_HISTORY_FILENAME);
  }

  async listMarkdownFileNames(): Promise<string[]> {
    return this.vault
      .getMarkdownFiles()
      .filter((file) => this.isManagedMarkdownPath(file.path))
      .map((file) =>
        file.path.includes('/') ? file.path.slice(file.path.lastIndexOf('/') + 1) : file.path,
      );
  }

  getLegacyMetaPath(): string {
    return joinVaultPath(this.tasksFolder, LEGACY_OBSIDIAN_META_FILENAME);
  }

  isManagedMarkdownPath(path: string): boolean {
    if (!path || path.includes('\0') || path.includes('\\')) {
      return false;
    }
    const clean = path.replace(/^\/+/, '');
    if (!clean.toLowerCase().endsWith('.md')) {
      return false;
    }
    const filename = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
    if (filename.startsWith('.')) {
      return false;
    }
    return isDirectChildInFolder(clean, this.tasksFolder);
  }

  isSelfWrite(path: string): boolean {
    return (this.activeWrites.get(path.replace(/^\/+/, '')) ?? 0) > 0;
  }

  /**
   * Returns true (and consumes the marker) if `path` was deleted by this repository
   * moments ago, allowing VaultSyncController to ignore delayed self-delete echoes
   * without missing genuine external deletions.
   */
  consumeRecentSelfDelete(path: string, nowMs: number = Date.now()): boolean {
    if (!Number.isFinite(nowMs)) {
      return false;
    }
    const clean = path.replace(/^\/+/, '');
    const deletedAt = this.recentSelfDeletes.get(clean);
    if (deletedAt === undefined) {
      return false;
    }
    this.recentSelfDeletes.delete(clean);
    const elapsed = nowMs - deletedAt;
    return elapsed >= -1_000 && elapsed <= SELF_DELETE_ECHO_WINDOW_MS;
  }

  /**
   * Returns true iff every given vault path is currently cached in `parsedCache` AND
   * its current vault content is byte-for-byte identical to the cached copy.
   * Lets VaultSyncController skip expensive full-vault reloads on delayed self-write echoes.
   */
  async hasUnchangedCachedFiles(paths: Iterable<string>): Promise<boolean> {
    let checkedAny = false;
    const metaPathLower = this.getMetaPath().toLowerCase();
    const historyPathLower = this.getHistoryPath().toLowerCase();
    for (const rawPath of paths) {
      checkedAny = true;
      const clean = rawPath.replace(/^\/+/, '');
      const cached = this.parsedCache.get(clean);
      if (!cached) {
        return false;
      }
      const abstractFile = this.vault.getAbstractFileByPath(clean);
      const cleanLower = clean.toLowerCase();
      if (cleanLower === metaPathLower || cleanLower === historyPathLower) {
        if (
          isTFile(abstractFile) &&
          abstractFile.stat &&
          cached.mtime !== undefined &&
          cached.size !== undefined &&
          abstractFile.stat.mtime === cached.mtime &&
          abstractFile.stat.size === cached.size
        ) {
          continue;
        }
        try {
          const content = await this.vault.adapter.read(clean);
          if (content !== cached.raw) {
            return false;
          }
          if (isTFile(abstractFile) && abstractFile.stat) {
            this.parsedCache.set(clean, {
              raw: content,
              task: null,
              mtime: abstractFile.stat.mtime,
              size: abstractFile.stat.size,
            });
          }
        } catch {
          return false;
        }
        continue;
      }
      if (!isTFile(abstractFile)) {
        return false;
      }
      if (
        abstractFile.stat &&
        cached.mtime !== undefined &&
        cached.size !== undefined &&
        abstractFile.stat.mtime === cached.mtime &&
        abstractFile.stat.size === cached.size
      ) {
        continue;
      }
      try {
        const content = await this.readFileFast(abstractFile);
        if (content !== cached.raw) {
          return false;
        }
        if (abstractFile.stat) {
          this.parsedCache.set(clean, {
            raw: content,
            task: cached.task,
            mtime: abstractFile.stat.mtime,
            size: abstractFile.stat.size,
          });
        }
      } catch {
        return false;
      }
    }
    return checkedAny;
  }

  private async ensureFolderExists(): Promise<void> {
    if (this.tasksFolder.length === 0) {
      return;
    }
    if (this.folderExistsVerified && this.vault.getAbstractFileByPath(this.tasksFolder)) {
      return;
    }
    const segments = this.tasksFolder.split('/').filter((s) => s.length > 0);
    let current = '';
    for (const segment of segments) {
      current = current.length > 0 ? `${current}/${segment}` : segment;
      const existing = this.vault.getAbstractFileByPath(current);
      if (!existing) {
        try {
          await this.vault.createFolder(current);
        } catch (err) {
          if (!this.vault.getAbstractFileByPath(current)) {
            throw err;
          }
        }
      }
    }
    this.folderExistsVerified = true;
  }

  cacheParsedTask(path: string, raw: string, task: TaskNode): void {
    const clean = path.trim().replace(/^\/+/, '');
    if (!this.isManagedMarkdownPath(clean) || this.isReservedInternalPath(clean)) {
      return;
    }
    const existing = this.vault.getAbstractFileByPath(clean);
    const stat = isTFile(existing) ? existing.stat : undefined;
    this.parsedCache.set(clean, {
      raw,
      task: cloneTaskNode(task),
      mtime: stat?.mtime,
      size: stat?.size,
    });
  }

  private async withSelfWriteGuard<T>(path: string, operation: () => Promise<T>): Promise<T> {
    const clean = path.replace(/^\/+/, '');
    this.activeWrites.set(clean, (this.activeWrites.get(clean) ?? 0) + 1);
    try {
      return await operation();
    } finally {
      const nextCount = (this.activeWrites.get(clean) ?? 1) - 1;
      if (nextCount <= 0) {
        this.activeWrites.delete(clean);
      } else {
        this.activeWrites.set(clean, nextCount);
      }
    }
  }

  async loadTasks(): Promise<LoadTasksResult> {
    const tasks: TaskNode[] = [];
    const warnings: string[] = [];
    const nextIdToPath = new Map<string, string>();
    const nextIdToTaskIndex = new Map<string, number>();

    const metaPathLower = this.getMetaPath().toLowerCase();
    const historyPathLower = this.getHistoryPath().toLowerCase();
    const files = this.vault
      .getMarkdownFiles()
      .map((file) => ({ file, cleanPath: file.path.replace(/^\/+/, '') }))
      .filter(
        ({ cleanPath }) =>
          this.isManagedMarkdownPath(cleanPath) && !this.isReservedInternalPath(cleanPath),
      )
      .sort((a, b) => a.cleanPath.localeCompare(b.cleanPath));

    const livePaths = new Set<string>();
    for (const { cleanPath } of files) {
      livePaths.add(cleanPath);
    }
    for (const cachedPath of this.parsedCache.keys()) {
      const lower = cachedPath.toLowerCase();
      if (lower !== metaPathLower && lower !== historyPathLower && !livePaths.has(cachedPath)) {
        this.parsedCache.delete(cachedPath);
      }
    }

    for (let offset = 0; offset < files.length; offset += READ_CONCURRENCY) {
      const batch = files.slice(offset, offset + READ_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map(async ({ file, cleanPath }): Promise<{ task?: TaskNode; warning?: string; path: string }> => {
          try {
            const cached = this.parsedCache.get(cleanPath);
            if (
              cached &&
              file.stat &&
              cached.mtime !== undefined &&
              cached.size !== undefined &&
              cached.mtime === file.stat.mtime &&
              cached.size === file.stat.size
            ) {
              return cached.task
                ? { task: cloneTaskNode(cached.task), path: cleanPath }
                : { path: cleanPath };
            }
            const content = await this.readFileFast(file);
            if (cached && cached.raw === content) {
              if (file.stat && (cached.mtime !== file.stat.mtime || cached.size !== file.stat.size)) {
                this.parsedCache.set(cleanPath, {
                  raw: content,
                  task: cached.task,
                  mtime: file.stat.mtime,
                  size: file.stat.size,
                });
              }
              return cached.task
                ? { task: cloneTaskNode(cached.task), path: cleanPath }
                : { path: cleanPath };
            }
            if (
              isWorkspaceMetaMarkdown(content) ||
              isAgendaExportMarkdown(content) ||
              isAgendaHistoryMarkdown(content) ||
              isLinkListMarkdown(content)
            ) {
              this.parsedCache.set(cleanPath, {
                raw: content,
                task: null,
                mtime: file.stat?.mtime,
                size: file.stat?.size,
              });
              return { path: cleanPath };
            }
            const task = parseTaskMarkdown(content);
            this.parsedCache.set(cleanPath, {
              raw: content,
              task: cloneTaskNode(task),
              mtime: file.stat?.mtime,
              size: file.stat?.size,
            });
            return { task, path: cleanPath };
          } catch (err) {
            this.parsedCache.delete(cleanPath);
            const message = err instanceof Error ? err.message : String(err);
            return { warning: `Skipped "${cleanPath}": ${message}`, path: cleanPath };
          }
        }),
      );

      for (const result of batchResults) {
        if (result.task) {
          const existingPath = nextIdToPath.get(result.task.id);
          if (existingPath !== undefined) {
            const canonicalPath = joinVaultPath(this.tasksFolder, toFilename(result.task.id));
            if (result.path === canonicalPath && existingPath !== canonicalPath) {
              const existingIdx = nextIdToTaskIndex.get(result.task.id)!;
              tasks[existingIdx] = result.task;
              nextIdToPath.set(result.task.id, result.path);
              warnings.push(
                `Skipped "${existingPath}": duplicate task id "${result.task.id}" (preferring canonical "${result.path}").`,
              );
            } else {
              warnings.push(
                `Skipped "${result.path}": duplicate task id "${result.task.id}" (already loaded from "${existingPath}").`,
              );
            }
            continue;
          }
          nextIdToPath.set(result.task.id, result.path);
          nextIdToTaskIndex.set(result.task.id, tasks.length);
          tasks.push(result.task);
        } else if (result.warning) {
          warnings.push(result.warning);
        }
      }
    }

    this.idToPath.clear();
    for (const [id, path] of nextIdToPath) {
      this.idToPath.set(id, path);
    }

    return { tasks, warnings };
  }

  async saveTask(task: TaskNode): Promise<void> {
    const targetPath = this.resolveSafeTaskPath(task.id);
    const markdown = serializeTaskMarkdown(task);
    await this.ensureFolderExists();

    await this.withSelfWriteGuard(targetPath, async () => {
      const existing = this.vault.getAbstractFileByPath(targetPath);
      if (isTFile(existing)) {
        await this.vault.modify(existing, markdown);
      } else {
        await this.vault.create(targetPath, markdown);
      }
    });
    this.idToPath.set(task.id, targetPath);
    this.recentSelfDeletes.delete(targetPath.replace(/^\/+/, ''));
    const saved = this.vault.getAbstractFileByPath(targetPath);
    const stat = isTFile(saved) ? saved.stat : undefined;
    let cachedTask: TaskNode;
    try {
      cachedTask = parseTaskMarkdown(markdown);
    } catch {
      cachedTask = cloneTaskNode(task);
    }
    this.parsedCache.set(targetPath, {
      raw: markdown,
      task: cachedTask,
      mtime: stat?.mtime,
      size: stat?.size,
    });
  }

  async deleteTask(taskId: string): Promise<void> {
    const targetPath = this.resolveSafeTaskPath(taskId);
    const cleanPath = targetPath.replace(/^\/+/, '');
    const existing = this.vault.getAbstractFileByPath(targetPath);
    if (!existing) {
      this.idToPath.delete(taskId);
      this.parsedCache.delete(targetPath);
      return;
    }
    await this.withSelfWriteGuard(targetPath, async () => {
      await this.vault.delete(existing);
    });
    this.idToPath.delete(taskId);
    this.parsedCache.delete(targetPath);
    this.recentSelfDeletes.set(cleanPath, Date.now());
  }

  async loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
    const metaPath = this.getMetaPath();
    const exists = await this.vault.adapter.exists(metaPath);
    if (exists) {
      const raw = await this.vault.adapter.read(metaPath);
      const parsed = parseWorkspaceMetaMarkdown(raw);
      if (parsed) {
        const file = this.vault.getAbstractFileByPath(metaPath);
        const stat = isTFile(file) ? file.stat : undefined;
        this.parsedCache.set(metaPath, {
          raw,
          task: null,
          mtime: stat?.mtime,
          size: stat?.size,
        });
        return parsed;
      }
    }

    const legacyMetaPath = this.getLegacyMetaPath();
    const legacyExists = await this.vault.adapter.exists(legacyMetaPath);
    if (legacyExists) {
      this.legacyMetaCleaned = false;
      const legacyRaw = await this.vault.adapter.read(legacyMetaPath);
      return parseLegacyWorkspaceMetaJson(legacyRaw);
    }

    this.legacyMetaCleaned = true;
    return null;
  }

  async saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
    await this.ensureFolderExists();
    const metaPath = this.getMetaPath();
    const markdown = serializeWorkspaceMetaMarkdown(meta);
    await this.withSelfWriteGuard(metaPath, async () => {
      await this.vault.adapter.write(metaPath, markdown);
    });
    const saved = this.vault.getAbstractFileByPath(metaPath);
    const stat = isTFile(saved) ? saved.stat : undefined;
    this.parsedCache.set(metaPath, {
      raw: markdown,
      task: null,
      mtime: stat?.mtime,
      size: stat?.size,
    });

    // One-time migration: delete legacy .stream-and-stones.json if present
    if (!this.legacyMetaCleaned) {
      this.legacyMetaCleaned = true;
      const legacyMetaPath = this.getLegacyMetaPath();
      try {
        const legacyExists = await this.vault.adapter.exists(legacyMetaPath);
        if (legacyExists && this.vault.adapter.remove) {
          await this.withSelfWriteGuard(legacyMetaPath, async () => {
            await this.vault.adapter.remove!(legacyMetaPath);
          });
        }
      } catch {
        // Ignore migration cleanup error
      }
    }
  }

  async loadAgendaHistory(): Promise<string | null> {
    const historyPath = this.getHistoryPath();
    const exists = await this.vault.adapter.exists(historyPath);
    if (!exists) {
      this.parsedCache.delete(historyPath);
      return null;
    }
    const raw = await this.vault.adapter.read(historyPath);
    const file = this.vault.getAbstractFileByPath(historyPath);
    const stat = isTFile(file) ? file.stat : undefined;
    this.parsedCache.set(historyPath, {
      raw,
      task: null,
      mtime: stat?.mtime,
      size: stat?.size,
    });
    return raw;
  }

  async saveAgendaHistory(markdown: string): Promise<void> {
    await this.ensureFolderExists();
    const historyPath = this.getHistoryPath();
    await this.withSelfWriteGuard(historyPath, async () => {
      await this.vault.adapter.write(historyPath, markdown);
    });
    const saved = this.vault.getAbstractFileByPath(historyPath);
    const stat = isTFile(saved) ? saved.stat : undefined;
    this.parsedCache.set(historyPath, {
      raw: markdown,
      task: null,
      mtime: stat?.mtime,
      size: stat?.size,
    });
  }

  private async ensureParentFoldersForPath(vaultPath: string): Promise<void> {
    const clean = vaultPath.replace(/^\/+/, '');
    const slashIdx = clean.lastIndexOf('/');
    if (slashIdx === -1) {
      return;
    }
    const folder = clean.slice(0, slashIdx);
    const segments = folder.split('/').filter((s) => s.length > 0);
    let current = '';
    for (const segment of segments) {
      current = current.length > 0 ? `${current}/${segment}` : segment;
      if (!this.vault.getAbstractFileByPath(current)) {
        try {
          await this.vault.createFolder(current);
        } catch (err) {
          if (!this.vault.getAbstractFileByPath(current)) {
            throw err;
          }
        }
      }
    }
  }

  /**
   * Reads any single Markdown file in the Vault (accepting a full vault path, a path relative
   * to `fromPath`'s folder, a path relative to `tasksFolder`, or an Obsidian shortest-path basename,
   * with or without `.md`).
   */
  async readMarkdownFile(
    rawPath: string,
    fromPath?: string,
  ): Promise<{ readonly vaultPath: string; readonly content: string }> {
    const trimmed = rawPath.trim().replace(/^\/+/, '').replace(/^(?:\.\/)+/, '');
    if (trimmed.length === 0) {
      throw new Error('Markdown file path cannot be empty.');
    }
    const withExt = trimmed.toLowerCase().endsWith('.md') ? trimmed : `${trimmed}.md`;
    const candidates: string[] = [trimmed, withExt];
    if (fromPath) {
      const cleanFrom = fromPath.trim().replace(/^\/+/, '').replace(/^(?:\.\/)+/, '');
      const slashIdx = cleanFrom.lastIndexOf('/');
      if (slashIdx > 0) {
        const sourceFolder = cleanFrom.slice(0, slashIdx);
        if (!trimmed.startsWith(`${sourceFolder}/`)) {
          candidates.push(joinVaultPath(sourceFolder, trimmed));
          candidates.push(joinVaultPath(sourceFolder, withExt));
        }
      }
    }
    if (this.tasksFolder.length > 0 && !trimmed.startsWith(`${this.tasksFolder}/`)) {
      candidates.push(joinVaultPath(this.tasksFolder, trimmed));
      candidates.push(joinVaultPath(this.tasksFolder, withExt));
    }
    const seenCandidates = new Set<string>();
    for (const candidate of candidates) {
      if (seenCandidates.has(candidate)) {
        continue;
      }
      seenCandidates.add(candidate);
      const file = this.vault.getAbstractFileByPath(candidate);
      if (isTFile(file)) {
        const content = await this.vault.read(file);
        return { vaultPath: file.path, content };
      }
    }
    if (!trimmed.includes('/')) {
      const targetStem = trimmed.toLowerCase().endsWith('.md')
        ? trimmed.slice(0, -3)
        : trimmed;
      const lowerStem = targetStem.toLowerCase();
      const isOpaqueExtStem = /^ext-[0-9a-f]{8}-/.test(lowerStem);
      const metaPathLower = this.getMetaPath().toLowerCase();
      const historyPathLower = this.getHistoryPath().toLowerCase();
      let bestMatch: ObsidianTFile | null = null;
      let bestScore = 0;
      for (const file of this.vault.getMarkdownFiles()) {
        const cleanFilePath = file.path.replace(/^\/+/, '');
        const lowerFilePath = cleanFilePath.toLowerCase();
        const lowerName = file.name.toLowerCase();
        if (
          lowerFilePath === metaPathLower ||
          lowerFilePath === historyPathLower ||
          lowerName === WORKSPACE_META_FILENAME ||
          lowerName === AGENDA_HISTORY_FILENAME
        ) {
          continue;
        }
        if (isOpaqueExtStem && buildExternalTaskId(cleanFilePath).toLowerCase() === lowerStem) {
          const content = await this.vault.read(file);
          return { vaultPath: file.path, content };
        }
        const exact = file.basename === targetStem;
        const ci = !exact && file.basename.toLowerCase() === lowerStem;
        if (!exact && !ci) {
          continue;
        }
        const inFolder = this.isManagedMarkdownPath(cleanFilePath) ? 2 : 0;
        const score = inFolder + (exact ? 2 : 1);
        if (
          score > bestScore ||
          (score === bestScore &&
            bestMatch !== null &&
            cleanFilePath.localeCompare(bestMatch.path.replace(/^\/+/, '')) < 0)
        ) {
          bestScore = score;
          bestMatch = file;
        }
      }
      if (bestMatch) {
        const content = await this.vault.read(bestMatch);
        return { vaultPath: bestMatch.path, content };
      }
    }
    throw new Error(`Markdown file not found in Vault: "${rawPath}".`);
  }

  /**
   * Writes a standalone Markdown file (such as an exported Agenda) into the Vault with self-write protection.
   */
  async writeMarkdownFile(
    rawPath: string,
    content: string,
    options?: { readonly exactPath?: boolean },
  ): Promise<string> {
    if (rawPath.includes('\0') || rawPath.includes('\\')) {
      throw new Error(`Refusing unsafe Vault Markdown path: "${rawPath}".`);
    }
    const trimmed = rawPath.trim().replace(/^\/+/, '').replace(/^(?:\.\/)+/, '');
    if (
      trimmed.length === 0 ||
      trimmed.endsWith('/') ||
      trimmed.split('/').some((seg) => seg === '..' || seg === '.')
    ) {
      throw new Error(`Refusing empty or unsafe Vault Markdown path: "${rawPath}".`);
    }
    const normalized = trimmed.toLowerCase().endsWith('.md') ? trimmed : `${trimmed}.md`;
    const vaultPath =
      options?.exactPath ||
      normalized.includes('/') ||
      this.tasksFolder.length === 0
        ? normalized
        : joinVaultPath(this.tasksFolder, normalized);
    await this.ensureParentFoldersForPath(vaultPath);
    await this.withSelfWriteGuard(vaultPath, async () => {
      const existing = this.vault.getAbstractFileByPath(vaultPath);
      if (isTFile(existing)) {
        await this.vault.modify(existing, content);
      } else {
        await this.vault.create(vaultPath, content);
      }
    });
    if (this.isManagedMarkdownPath(vaultPath)) {
      if (
        this.isReservedInternalPath(vaultPath) ||
        isWorkspaceMetaMarkdown(content) ||
        isAgendaExportMarkdown(content) ||
        isLinkListMarkdown(content) ||
        isAgendaHistoryMarkdown(content)
      ) {
        const saved = this.vault.getAbstractFileByPath(vaultPath);
        const stat = isTFile(saved) ? saved.stat : undefined;
        this.parsedCache.set(vaultPath, {
          raw: content,
          task: null,
          mtime: stat?.mtime,
          size: stat?.size,
        });
      } else {
        this.parsedCache.delete(vaultPath);
      }
    }
    return vaultPath;
  }
}
