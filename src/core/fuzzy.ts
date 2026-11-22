import type { EngineState } from './state.js';
import type { TaskNode } from './types.js';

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
