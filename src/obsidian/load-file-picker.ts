import type { ObsidianTFile } from './types.js';

const AGENDA_FILE_PATTERN = /^agenda-/i;

/**
 * Orders Vault Markdown files for the "Load .md file…" picker: exported/snapshot
 * `agenda-*.md` files first, then everything else, each group newest-first
 * (ties broken by path for a stable, deterministic list).
 */
export function sortMarkdownFilesForLoadPicker<T extends ObsidianTFile>(files: readonly T[]): T[] {
  const isAgenda = (f: T): boolean => AGENDA_FILE_PATTERN.test(f.basename || f.name);
  return [...files].sort((a, b) => {
    const agendaDiff = Number(isAgenda(b)) - Number(isAgenda(a));
    if (agendaDiff !== 0) {
      return agendaDiff;
    }
    const mtimeDiff = (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0);
    return mtimeDiff !== 0 ? mtimeDiff : a.path.localeCompare(b.path);
  });
}
