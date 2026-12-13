import { AGENDA_HISTORY_FILENAME } from './agenda-history.js';
import type { QuickAddScope } from './settings.js';
import type { EngineState } from './state.js';
import type { TaskNode } from './types.js';
import { WORKSPACE_META_FILENAME } from './workspace-meta-file.js';

export interface FuzzyScoreResult {
  readonly score: number;
  readonly matches: boolean;
}

const hasOwn = Object.prototype.hasOwnProperty;

function normalizeSearchLimit(
  raw: number | undefined,
  fallback: number,
  min = 0,
): number {
  if (raw === undefined || Number.isNaN(raw)) {
    return fallback;
  }
  if (!Number.isFinite(raw)) {
    return raw > 0 ? Number.POSITIVE_INFINITY : min;
  }
  return Math.max(min, Math.floor(raw));
}

function finiteMtime(mtimeMs: number | undefined): number {
  return mtimeMs !== undefined && Number.isFinite(mtimeMs) ? mtimeMs : 0;
}

/**
 * Pure, deterministic fuzzy scoring algorithm for matching query needles
 * against task titles and identifiers.
 */
export function fuzzyScore(target: string, query: string): FuzzyScoreResult {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return { score: 0, matches: true };
  }
  const score = fuzzyScoreLower(target.toLowerCase(), needle);
  return score > 0 ? { score, matches: true } : { score: 0, matches: false };
}

const GENERATED_TASK_ID_RE = /^\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9]{4}(?:-(.+))?$/;
const EXTERNAL_TASK_ID_RE = /^ext-[0-9a-f]{8}(?:-(.+))?$/;
const MIN_LITERAL_STRUCTURED_ID_QUERY_LEN = 5;

function scoreTaskIdLower(idLower: string, needle: string): number {
  const structuredMatch = GENERATED_TASK_ID_RE.exec(idLower) ?? EXTERNAL_TASK_ID_RE.exec(idLower);
  if (!structuredMatch) {
    return fuzzyScoreLower(idLower, needle);
  }
  const slugLower = structuredMatch[1];
  const slugScore = slugLower ? fuzzyScoreLower(slugLower, needle) : 0;
  // Avoid matching random ID suffixes, timestamps, or hex hashes on short/subsequence queries,
  // while still matching explicit literal ID/date substrings (e.g. "2026-12-13" or "0619-aq4z").
  const literalIdScore =
    needle.length >= MIN_LITERAL_STRUCTURED_ID_QUERY_LEN && idLower.includes(needle)
      ? fuzzyScoreLower(idLower, needle)
      : 0;
  return Math.max(slugScore, literalIdScore);
}

/**
 * Computes the combined search relevance score for a task's title and ID.
 * Returns `0` for an empty query, or `null` when neither the title nor searchable ID matches.
 */
export function scoreTaskSearchMatch(title: string, id: string, query: string): number | null {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return 0;
  }
  const titleScore = fuzzyScoreLower(title.toLowerCase(), needle);
  const idScore = scoreTaskIdLower(id.toLowerCase(), needle);
  if (titleScore === 0 && idScore === 0) {
    return null;
  }
  return Math.round(Math.max(titleScore * 1.2, idScore));
}

export interface FuzzyTaskMatch {
  readonly task: TaskNode;
  readonly score: number;
  readonly inAgenda: boolean;
  readonly inTriage: boolean;
  readonly inLater: boolean;
}

/**
 * Searches and ranks workspace tasks against a query string.
 * Surfaces both `todo` and `done` tasks with their queue membership indicators.
 */
export function fuzzySearchTasks(
  tasks: Iterable<TaskNode>,
  query: string,
  state?: EngineState,
  options?: { readonly limit?: number; readonly excludeIds?: Iterable<string> },
): FuzzyTaskMatch[] {
  const q = query.trim().toLowerCase();
  const limit = normalizeSearchLimit(options?.limit, 10, 0);
  const excludeSet = options?.excludeIds ? new Set(options.excludeIds) : null;

  const nowSet = new Set(state?.nowOrder ?? []);
  const triageSet = new Set(state?.triageQueue ?? []);
  const laterSet = new Set(state?.laterOrder ?? []);

  const results: FuzzyTaskMatch[] = [];

  for (const task of tasks) {
    if (excludeSet?.has(task.id)) {
      continue;
    }

    if (!q) {
      results.push({
        task,
        score: 0,
        inAgenda: nowSet.has(task.id),
        inTriage: triageSet.has(task.id),
        inLater: laterSet.has(task.id),
      });
      continue;
    }

    const score = scoreTaskSearchMatch(task.title, task.id, q);
    if (score !== null) {
      results.push({
        task,
        score,
        inAgenda: nowSet.has(task.id),
        inTriage: triageSet.has(task.id),
        inLater: laterSet.has(task.id),
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    // Prefer todo over done when score is identical
    if (a.task.status !== b.task.status) {
      return a.task.status === 'todo' ? -1 : 1;
    }
    return a.task.title.localeCompare(b.task.title);
  });

  return results.slice(0, limit);
}

const AGENDA_FILE_BASENAME_REGEX = /^agenda-/i;

export interface MarkdownFileCandidate {
  readonly name: string;
  readonly mtimeMs?: number;
}

export interface FuzzyMarkdownFileMatch {
  readonly name: string;
  readonly score: number;
  readonly isAgendaExport: boolean;
}

function getFileBasename(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  return slashIdx === -1 ? normalized : normalized.slice(slashIdx + 1);
}

function stripMdExt(name: string): string {
  return name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : name;
}

interface MarkdownPathScoreParts {
  readonly stemScore: number;
  readonly baseScore: number;
  readonly fullScore: number;
}

function scoreMarkdownPathPartsLower(
  rawPath: string,
  needleLower: string,
): MarkdownPathScoreParts {
  const normalizedLower = rawPath.replace(/\\/g, '/').toLowerCase();
  const slashIdx = normalizedLower.lastIndexOf('/');
  const dirPrefixLower = slashIdx === -1 ? '' : normalizedLower.slice(0, slashIdx + 1);
  const baseLower = slashIdx === -1 ? normalizedLower : normalizedLower.slice(slashIdx + 1);
  const hasMdExt = baseLower.endsWith('.md');
  const stemLower = hasMdExt ? baseLower.slice(0, -3) : baseLower;

  const structuredMatch =
    GENERATED_TASK_ID_RE.exec(stemLower) ?? EXTERNAL_TASK_ID_RE.exec(stemLower);
  if (!structuredMatch) {
    const stemScore = fuzzyScoreLower(stemLower, needleLower);
    const baseScore = hasMdExt ? fuzzyScoreLower(baseLower, needleLower) : stemScore;
    const rawLower = rawPath.toLowerCase();
    const fullScore = rawLower === baseLower ? baseScore : fuzzyScoreLower(rawLower, needleLower);
    return { stemScore, baseScore, fullScore };
  }

  const slugLower = structuredMatch[1] ?? '';
  const searchableBaseLower = slugLower ? (hasMdExt ? `${slugLower}.md` : slugLower) : '';
  const searchablePathLower = dirPrefixLower
    ? `${dirPrefixLower}${searchableBaseLower}`
    : searchableBaseLower;

  let stemScore = slugLower ? fuzzyScoreLower(slugLower, needleLower) : 0;
  let baseScore = searchableBaseLower ? fuzzyScoreLower(searchableBaseLower, needleLower) : 0;
  let fullScore = searchablePathLower ? fuzzyScoreLower(searchablePathLower, needleLower) : 0;

  if (needleLower.length >= MIN_LITERAL_STRUCTURED_ID_QUERY_LEN) {
    const rawLower = rawPath.toLowerCase();
    if (stemLower.includes(needleLower)) {
      stemScore = Math.max(stemScore, fuzzyScoreLower(stemLower, needleLower));
    }
    if (baseLower.includes(needleLower)) {
      baseScore = Math.max(baseScore, fuzzyScoreLower(baseLower, needleLower));
    }
    if (rawLower.includes(needleLower) || normalizedLower.includes(needleLower)) {
      fullScore = Math.max(fullScore, fuzzyScoreLower(normalizedLower, needleLower));
    }
  }

  return { stemScore, baseScore, fullScore };
}

/**
 * Computes the combined search relevance score for a Markdown file path (and optional human title),
 * ignoring random ID suffixes, creation timestamps, and hex hashes on structured task filenames
 * while preserving slug, folder, `.md` extension, and `>= 5`-char literal ID matches.
 * Returns `0` for an empty query, or `null` when neither the searchable path nor title matches.
 */
export function scoreMarkdownFileSearchMatch(
  rawPath: string,
  query: string,
  title?: string,
): number | null {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return 0;
  }
  const { stemScore, baseScore, fullScore } = scoreMarkdownPathPartsLower(rawPath, needle);
  const pathScore = Math.max(stemScore * 1.15, baseScore * 1.1, fullScore);
  const titleScore = title ? fuzzyScoreLower(title.toLowerCase(), needle) * 1.2 : 0;
  if (pathScore === 0 && titleScore === 0) {
    return null;
  }
  return Math.round(Math.max(titleScore, pathScore));
}

/**
 * Orders Markdown files for the Load-File picker: excludes internal workspace state files
 * (`stream-and-stones.md`, `agenda-history.md`) and hidden dotfiles, puts exported/snapshot
 * `agenda-*.md` files first, then other `.md` files, each group newest-first (ties broken
 * deterministically by name).
 */
export function sortMarkdownFileCandidates<T extends MarkdownFileCandidate>(
  files: readonly T[],
): T[] {
  const isAgenda = (f: T): boolean => AGENDA_FILE_BASENAME_REGEX.test(getFileBasename(f.name));
  return files
    .filter((f) => {
      const base = getFileBasename(f.name);
      const lower = base.toLowerCase();
      return (
        base.length > 0 &&
        !base.startsWith('.') &&
        lower !== WORKSPACE_META_FILENAME &&
        lower !== AGENDA_HISTORY_FILENAME
      );
    })
    .sort((a, b) => {
      const agendaDiff = Number(isAgenda(b)) - Number(isAgenda(a));
      if (agendaDiff !== 0) {
        return agendaDiff;
      }
      const mtimeDiff = finiteMtime(b.mtimeMs) - finiteMtime(a.mtimeMs);
      return mtimeDiff !== 0 ? mtimeDiff : a.name.localeCompare(b.name);
    });
}

export interface DirectoryEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: 'dir' | 'file';
  readonly mtimeMs?: number;
}

export interface FileTreeRow {
  readonly kind: 'parent' | 'dir' | 'file';
  readonly label: string;
  readonly path: string;
  readonly depth: number;
  readonly expanded?: boolean;
  readonly isAgendaExport?: boolean;
}

export interface FuzzyDirectoryEntryMatch {
  readonly entry: DirectoryEntry;
  readonly score: number;
  readonly isAgendaExport: boolean;
}

export interface PathPrefixQuery {
  readonly dirPrefix: string;
  readonly nameQuery: string;
  readonly isExternalOrRoot: boolean;
}

const SKIPPED_TREE_DIRS = new Set(['node_modules']);

/**
 * Sorts direct directory entries for the TUI file tree and path-prefix picker:
 * non-hidden directories alphabetically first, followed by Markdown files
 * (`agenda-*.md` newest-first, then other `.md` files newest-first).
 */
export function sortDirectoryEntries(entries: readonly DirectoryEntry[]): DirectoryEntry[] {
  const dirs: DirectoryEntry[] = [];
  const files: DirectoryEntry[] = [];

  for (const entry of entries) {
    const base = getFileBasename(entry.name);
    if (!base || base.startsWith('.')) {
      continue;
    }
    if (entry.kind === 'dir') {
      if (SKIPPED_TREE_DIRS.has(base)) {
        continue;
      }
      dirs.push(entry);
    } else if (
      base.toLowerCase().endsWith('.md') &&
      base.toLowerCase() !== WORKSPACE_META_FILENAME &&
      base.toLowerCase() !== AGENDA_HISTORY_FILENAME
    ) {
      files.push(entry);
    }
  }

  dirs.sort((a, b) => {
    const ci = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    return ci !== 0 ? ci : a.name.localeCompare(b.name);
  });

  const sortedFiles = sortMarkdownFileCandidates(
    files.map((entry) => ({
      name: entry.name,
      mtimeMs: entry.mtimeMs,
      entry,
    })),
  ).map((item) => item.entry);

  return [...dirs, ...sortedFiles];
}

/**
 * Flattens cached directory listings and expanded directory paths into deterministic
 * visible tree rows for keyboard navigation and scrolling in the TUI Load-File picker.
 */
export function buildVisibleFileTreeRows(
  childrenByDir: Readonly<Record<string, readonly DirectoryEntry[]>>,
  expandedDirs: ReadonlySet<string> | readonly string[],
  options?: { readonly includeParent?: boolean },
): FileTreeRow[] {
  const expandedSet = expandedDirs instanceof Set ? expandedDirs : new Set(expandedDirs);
  const rows: FileTreeRow[] = [];

  if (options?.includeParent) {
    rows.push({
      kind: 'parent',
      label: '../',
      path: '..',
      depth: 0,
    });
  }

  const visited = new Set<string>();
  const appendDir = (dirKey: string, depth: number): void => {
    if (visited.has(dirKey)) {
      return;
    }
    visited.add(dirKey);
    const rawChildren = hasOwn.call(childrenByDir, dirKey) ? childrenByDir[dirKey] : undefined;
    const entries = sortDirectoryEntries(rawChildren ?? []);
    for (const entry of entries) {
      if (entry.kind === 'dir') {
        const expanded = expandedSet.has(entry.path);
        rows.push({
          kind: 'dir',
          label: `${entry.name}/`,
          path: entry.path,
          depth,
          expanded,
        });
        if (expanded) {
          appendDir(entry.path, depth + 1);
        }
      } else {
        rows.push({
          kind: 'file',
          label: entry.name,
          path: entry.path,
          depth,
          isAgendaExport: AGENDA_FILE_BASENAME_REGEX.test(getFileBasename(entry.name)),
        });
      }
    }
  };

  appendDir('', 0);
  return rows;
}

/**
 * Fuzzy-searches direct entries (directories and `.md` files) inside a targeted directory
 * during live path-prefix entry (e.g. `../notes/ag` or `/tmp/spr`).
 */
export function fuzzySearchDirectoryEntries(
  entries: readonly DirectoryEntry[],
  query: string,
  options?: { readonly limit?: number },
): FuzzyDirectoryEntryMatch[] {
  const sorted = sortDirectoryEntries(entries);
  const limit = normalizeSearchLimit(options?.limit, 50, 0);
  const q = query.trim().toLowerCase();

  if (!q) {
    return sorted.slice(0, limit).map((entry) => ({
      entry,
      score: 0,
      isAgendaExport:
        entry.kind === 'file' && AGENDA_FILE_BASENAME_REGEX.test(getFileBasename(entry.name)),
    }));
  }

  const scored: Array<FuzzyDirectoryEntryMatch & { readonly index: number }> = [];
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i]!;
    let best = 0;
    if (entry.kind === 'dir') {
      const dirScore = fuzzyScoreLower(entry.name.toLowerCase(), q);
      if (dirScore > 0) {
        best = dirScore * 1.15;
      }
    } else {
      const { stemScore, baseScore } = scoreMarkdownPathPartsLower(entry.name, q);
      best = Math.max(stemScore * 1.15, baseScore);
    }
    if (best > 0) {
      scored.push({
        entry,
        score: Math.round(best),
        isAgendaExport:
          entry.kind === 'file' && AGENDA_FILE_BASENAME_REGEX.test(getFileBasename(entry.name)),
        index: i,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.isAgendaExport !== b.isAgendaExport) {
      return a.isAgendaExport ? -1 : 1;
    }
    return a.index - b.index;
  });

  return scored.slice(0, limit).map(({ entry, score, isAgendaExport }) => ({
    entry,
    score,
    isAgendaExport,
  }));
}

/**
 * Parses an explicit path-prefix query when the user types a directory separator
 * (e.g. `../notes/spr`, `./`, `~/vault/`, `/tmp/`, or `exports/`).
 */
export function splitPathPrefixQuery(rawBuffer: string): PathPrefixQuery | null {
  const trimmed = rawBuffer.trimStart();
  if (!trimmed) {
    return null;
  }
  const normalized = trimmed.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash === -1) {
    return null;
  }
  const dirPrefix = normalized.slice(0, lastSlash + 1);
  const nameQuery = normalized.slice(lastSlash + 1);
  const isExternalOrRoot =
    dirPrefix.startsWith('/') ||
    dirPrefix.startsWith('~/') ||
    dirPrefix.startsWith('../') ||
    dirPrefix.startsWith('./') ||
    /^[a-zA-Z]:\//.test(dirPrefix);
  return {
    dirPrefix,
    nameQuery,
    isExternalOrRoot,
  };
}

/**
 * Searches and ranks Markdown filenames against a query string (used by TUI `f` / `F` picker).
 * When `query` is empty, preserves the input priority order (e.g. `agenda-*.md` newest-first).
 */
export function fuzzySearchMarkdownFiles(
  candidates: readonly string[],
  query: string,
  options?: { readonly limit?: number },
): FuzzyMarkdownFileMatch[] {
  const q = query.trim().toLowerCase();
  const limit = normalizeSearchLimit(options?.limit, 20, 0);

  if (!q) {
    return candidates.slice(0, limit).map((name) => ({
      name,
      score: 0,
      isAgendaExport: AGENDA_FILE_BASENAME_REGEX.test(getFileBasename(name)),
    }));
  }

  const scored: Array<FuzzyMarkdownFileMatch & { readonly index: number }> = [];
  for (let i = 0; i < candidates.length; i++) {
    const name = candidates[i]!;
    const base = getFileBasename(name);
    const { stemScore, baseScore, fullScore } = scoreMarkdownPathPartsLower(name, q);
    if (fullScore > 0 || baseScore > 0 || stemScore > 0) {
      const best = Math.max(stemScore * 1.15, baseScore * 1.1, fullScore);
      scored.push({
        name,
        score: Math.round(best),
        isAgendaExport: AGENDA_FILE_BASENAME_REGEX.test(base),
        index: i,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.isAgendaExport !== b.isAgendaExport) {
      return a.isAgendaExport ? -1 : 1;
    }
    return a.index - b.index;
  });

  return scored.slice(0, limit).map(({ name, score, isAgendaExport }) => ({
    name,
    score,
    isAgendaExport,
  }));
}

export interface QuickAddScopeOptions {
  readonly tasksFolder: string;
  readonly scope: QuickAddScope;
  readonly includeFolders?: readonly string[];
  readonly excludeFolders?: readonly string[];
}

export function normalizeVaultFolder(folder: string): string {
  const clean = folder
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\/+|\.\/)+/, '')
    .replace(/\/+$/g, '');
  return clean === '.' ? '' : clean;
}

function isDirectChildInNormalizedFolder(cleanPath: string, folder: string): boolean {
  if (!folder) {
    return !cleanPath.includes('/');
  }
  if (!cleanPath.startsWith(`${folder}/`)) {
    return false;
  }
  return !cleanPath.slice(folder.length + 1).includes('/');
}

function isUnderNormalizedFolder(cleanPath: string, folder: string): boolean {
  if (!folder) {
    return true;
  }
  return cleanPath === folder || cleanPath.startsWith(`${folder}/`);
}

/**
 * Returns true when a vault-relative `.md` path is eligible as an external Quick-Add target
 * under the configured `quickAddScope`, `quickAddFolders`, and `quickAddExcludeFolders`.
 * Always excludes `tasksFolder` direct children (managed tasks), `stream-and-stones.md`,
 * hidden dot-segments (`.obsidian`, `.git`, `.trash`), and `node_modules`.
 */
export function isPathInQuickAddScope(
  rawPath: string,
  options: QuickAddScopeOptions,
): boolean {
  if (options.scope === 'tasks-folder') {
    return false;
  }
  const clean = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || !clean.toLowerCase().endsWith('.md')) {
    return false;
  }
  const segments = clean.split('/');
  for (const seg of segments) {
    if (!seg || seg.startsWith('.') || seg === 'node_modules') {
      return false;
    }
  }
  const baseLower = (segments[segments.length - 1] ?? '').toLowerCase();
  if (baseLower === WORKSPACE_META_FILENAME || baseLower === AGENDA_HISTORY_FILENAME) {
    return false;
  }
  const normalizedTasksFolder = normalizeVaultFolder(options.tasksFolder);
  if (isDirectChildInNormalizedFolder(clean, normalizedTasksFolder)) {
    return false;
  }
  if (options.excludeFolders) {
    for (const rawEx of options.excludeFolders) {
      const ex = normalizeVaultFolder(rawEx);
      if (ex && isUnderNormalizedFolder(clean, ex)) {
        return false;
      }
    }
  }
  if (options.scope === 'folders') {
    const includes = options.includeFolders ?? [];
    if (includes.length === 0) {
      return false;
    }
    return includes.some((rawInc) => {
      const inc = normalizeVaultFolder(rawInc);
      return inc.length > 0 && isUnderNormalizedFolder(clean, inc);
    });
  }
  return true;
}

export interface VaultPathIndexEntry {
  readonly path: string;
  readonly folder: string;
  readonly stem: string;
  readonly pathLower: string;
  readonly stemLower: string;
}

export interface VaultPathSearchMatch {
  readonly path: string;
  readonly folder: string;
  readonly stem: string;
  readonly score: number;
}

/**
 * Builds a lightweight pre-lowercased index of external Vault `.md` paths for fast keystroke search.
 */
export function buildVaultPathIndex(paths: readonly string[]): VaultPathIndexEntry[] {
  const entries: VaultPathIndexEntry[] = [];
  const seen = new Set<string>();
  for (const raw of paths) {
    const clean = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    const slashIdx = clean.lastIndexOf('/');
    const folder = slashIdx === -1 ? '' : clean.slice(0, slashIdx);
    const base = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
    const stem = stripMdExt(base);
    entries.push({
      path: clean,
      folder,
      stem,
      pathLower: clean.toLowerCase(),
      stemLower: stem.toLowerCase(),
    });
  }
  return entries;
}

function fuzzyScoreLower(haystackLower: string, needleLower: string): number {
  if (haystackLower === needleLower) {
    return 1000;
  }
  const prefixScore = Math.min(990, 600 + needleLower.length * 10);
  if (haystackLower.startsWith(needleLower)) {
    return prefixScore;
  }
  const subIdx = haystackLower.indexOf(needleLower);
  if (subIdx !== -1) {
    const boundaryBonus =
      subIdx === 0 || ' -_/\\.'.includes(haystackLower[subIdx - 1] ?? '') ? 150 : 0;
    return Math.min(
      prefixScore - 1,
      Math.max(10, 400 + boundaryBonus + needleLower.length * 8 - subIdx * 2),
    );
  }
  let hIdx = 0;
  let score = 0;
  let consecutive = 0;
  for (let nIdx = 0; nIdx < needleLower.length; nIdx++) {
    const ch = needleLower[nIdx]!;
    let found = false;
    while (hIdx < haystackLower.length) {
      if (haystackLower[hIdx] === ch) {
        found = true;
        let charScore = 10;
        if (hIdx === 0 || ' -_/\\.'.includes(haystackLower[hIdx - 1] ?? '')) {
          charScore += 40;
        }
        charScore += consecutive * 20;
        consecutive++;
        score += charScore;
        hIdx++;
        break;
      }
      consecutive = 0;
      hIdx++;
    }
    if (!found) {
      return 0;
    }
  }
  return Math.min(599, Math.max(1, score));
}

/**
 * Searches a pre-built `VaultPathIndexEntry[]` using pre-lowercased basename-first scoring
 * and bounded top-K retention (mobile performance safe on 5,000+ note vaults).
 */
export function fastSearchVaultIndex(
  index: readonly VaultPathIndexEntry[],
  query: string,
  options?: { readonly limit?: number; readonly excludePaths?: ReadonlySet<string> },
): VaultPathSearchMatch[] {
  const q = query.trim().toLowerCase();
  const limit = normalizeSearchLimit(options?.limit, 5, 1);
  const excludePaths = options?.excludePaths;

  if (!q) {
    const initial: VaultPathSearchMatch[] = [];
    for (const entry of index) {
      if (excludePaths?.has(entry.path)) continue;
      initial.push({
        path: entry.path,
        folder: entry.folder,
        stem: entry.stem,
        score: 0,
      });
      if (initial.length >= limit) break;
    }
    return initial;
  }

  const top: VaultPathSearchMatch[] = [];
  for (const entry of index) {
    if (excludePaths?.has(entry.path)) continue;
    const stemScore = fuzzyScoreLower(entry.stemLower, q);
    const pathScore = fuzzyScoreLower(entry.pathLower, q);
    if (stemScore === 0 && pathScore === 0) {
      continue;
    }
    const best = Math.round(Math.max(stemScore * 1.15, pathScore));
    if (top.length === limit && best <= top[top.length - 1]!.score) {
      continue;
    }
    const candidate: VaultPathSearchMatch = {
      path: entry.path,
      folder: entry.folder,
      stem: entry.stem,
      score: best,
    };
    let insertAt = top.length;
    while (insertAt > 0 && top[insertAt - 1]!.score < best) {
      insertAt--;
    }
    top.splice(insertAt, 0, candidate);
    if (top.length > limit) {
      top.pop();
    }
  }
  return top;
}
