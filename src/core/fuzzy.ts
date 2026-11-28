import type { EngineState } from './state.js';
import type { TaskNode } from './types.js';
import { WORKSPACE_META_FILENAME } from './workspace-meta-file.js';

export interface FuzzyScoreResult {
  readonly score: number;
  readonly matches: boolean;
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
  const haystack = target.toLowerCase();
  if (haystack === needle) {
    return { score: 1000, matches: true };
  }

  // Exact prefix match
  if (haystack.startsWith(needle)) {
    return { score: 600 + needle.length * 10, matches: true };
  }

  // Exact substring match
  const subIdx = haystack.indexOf(needle);
  if (subIdx !== -1) {
    const boundaryBonus =
      subIdx === 0 || ' -_/.'.includes(haystack[subIdx - 1] ?? '') ? 150 : 0;
    return {
      score: Math.max(10, 400 + boundaryBonus + needle.length * 8 - subIdx * 2),
      matches: true,
    };
  }

  // Character subsequence fuzzy matching
  let hIdx = 0;
  let score = 0;
  let consecutive = 0;

  for (let nIdx = 0; nIdx < needle.length; nIdx++) {
    const char = needle[nIdx]!;
    let found = false;

    while (hIdx < haystack.length) {
      const hChar = haystack[hIdx]!;
      if (hChar === char) {
        found = true;
        let charScore = 10;
        // Word boundary bonus
        if (hIdx === 0 || ' -_/.'.includes(haystack[hIdx - 1] ?? '')) {
          charScore += 40;
        }
        // Consecutive match bonus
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
      return { score: 0, matches: false };
    }
  }

  return { score: Math.max(1, score), matches: true };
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
  const limit = options?.limit ?? 10;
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

    const titleScore = fuzzyScore(task.title, q);
    const idScore = fuzzyScore(task.id, q);

    if (titleScore.matches || idScore.matches) {
      const best = Math.max(titleScore.score * 1.2, idScore.score);
      results.push({
        task,
        score: Math.round(best),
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

/**
 * Orders Markdown files for the Load-File picker: excludes internal workspace state files
 * (`stream-and-stones.md`) and hidden dotfiles, puts exported/snapshot `agenda-*.md` files first,
 * then other `.md` files, each group newest-first (ties broken deterministically by name).
 */
export function sortMarkdownFileCandidates<T extends MarkdownFileCandidate>(
  files: readonly T[],
): T[] {
  const isAgenda = (f: T): boolean => AGENDA_FILE_BASENAME_REGEX.test(getFileBasename(f.name));
  return files
    .filter((f) => {
      const base = getFileBasename(f.name);
      return base.length > 0 && !base.startsWith('.') && base !== WORKSPACE_META_FILENAME;
    })
    .sort((a, b) => {
      const agendaDiff = Number(isAgenda(b)) - Number(isAgenda(a));
      if (agendaDiff !== 0) {
        return agendaDiff;
      }
      const mtimeDiff = (b.mtimeMs ?? 0) - (a.mtimeMs ?? 0);
      return mtimeDiff !== 0 ? mtimeDiff : a.name.localeCompare(b.name);
    });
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
  const limit = options?.limit ?? 20;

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
    const stem = stripMdExt(base);
    const fullScore = fuzzyScore(name, q);
    const baseScore = fuzzyScore(base, q);
    const stemScore = fuzzyScore(stem, q);
    if (fullScore.matches || baseScore.matches || stemScore.matches) {
      const best = Math.max(stemScore.score * 1.15, baseScore.score * 1.1, fullScore.score);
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
