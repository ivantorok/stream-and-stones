import { AGENDA_HISTORY_FILENAME, WORKSPACE_META_FILENAME } from '../core/index.js';
import type { ObsidianTFile } from './types.js';

const AGENDA_FILE_PATTERN = /^agenda-/i;

/**
 * Orders Vault Markdown files for the "Load .md file…" picker: excludes internal
 * workspace state (`stream-and-stones.md`) and audit history (`agenda-history.md`)
 * files, puts exported/snapshot `agenda-*.md` files first, then everything else,
 * each group newest-first (ties broken by path for a stable, deterministic list).
 */
export function sortMarkdownFilesForLoadPicker<T extends ObsidianTFile>(files: readonly T[]): T[] {
  const isAgenda = (f: T): boolean => AGENDA_FILE_PATTERN.test(f.basename || f.name);
  const safeMtime = (f: T): number =>
    typeof f.stat?.mtime === 'number' && Number.isFinite(f.stat.mtime) ? f.stat.mtime : 0;
  return files
    .filter((f) => {
      const lower = f.name.toLowerCase();
      return lower !== WORKSPACE_META_FILENAME && lower !== AGENDA_HISTORY_FILENAME;
    })
    .sort((a, b) => {
      const agendaDiff = Number(isAgenda(b)) - Number(isAgenda(a));
      if (agendaDiff !== 0) {
        return agendaDiff;
      }
      const mtimeDiff = safeMtime(b) - safeMtime(a);
      return mtimeDiff !== 0 ? mtimeDiff : a.path.localeCompare(b.path);
    });
}
