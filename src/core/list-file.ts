import { resolveLinkedTask, toTaskMap, type TaskCollection } from './graph.js';
import { t, type Translator } from './i18n.js';
import { extractWikilinks } from './parser.js';
import {
  formatHHMM,
  formatLocalIsoDate,
  formatLocalIsoDateTime,
  type TimeFormatOptions,
} from './time.js';
import { sanitizeSlug, type TaskNode, type TimelineSlot } from './types.js';

export const AGENDA_EXPORT_FRONTMATTER_TYPE = 'stream-and-stones-agenda';

/**
 * Builds a default standalone Agenda export filename.
 * Root Agenda uses `agenda-YYYY-MM-DD.md`; sub-agendas include a sanitized title slug
 * so exporting a sub-agenda does not overwrite the root daily agenda export.
 */
export function buildAgendaExportFilename(
  date: Date,
  subAgendaTitle?: string | null,
  timeOptions?: TimeFormatOptions,
): string {
  const isoDate = formatLocalIsoDate(date, timeOptions);
  const trimmed = subAgendaTitle?.trim() ?? '';
  if (trimmed.length > 0) {
    return `agenda-${sanitizeSlug(trimmed)}-${isoDate}.md`;
  }
  return `agenda-${isoDate}.md`;
}

/**
 * Builds a standalone dated boundary snapshot filename (e.g. `agenda-YYYY-MM-DD.md`),
 * appending collision counters (`-1`, `-2`) if multiple replacements occur on the same day.
 */
export function buildAgendaSnapshotFilename(
  date: Date,
  existingFilenames: Iterable<string>,
  timeOptions?: TimeFormatOptions,
): string {
  const isoDate = formatLocalIsoDate(date, timeOptions);
  const base = `agenda-${isoDate}`;
  const existingSet = new Set(existingFilenames);
  if (!existingSet.has(`${base}.md`)) {
    return `${base}.md`;
  }
  let index = 1;
  while (existingSet.has(`${base}-${index}.md`)) {
    index++;
  }
  return `${base}-${index}.md`;
}

export interface ParsedLinkFile {
  readonly title: string | null;
  readonly links: readonly string[];
}

export interface SingleLayerLinkResult {
  readonly taskIds: readonly string[];
  readonly unresolvedLinks: readonly string[];
  readonly sourceTitle: string | null;
}

export interface ExtractSingleLayerOptions {
  /** Optional task ID to exclude (prevents self-links when opening a task file as input). */
  readonly excludeTaskId?: string;
  /** When false (default), skips tasks whose status is `'done'`. */
  readonly includeDone?: boolean;
}

export interface ExportAgendaOptions {
  readonly title?: string;
  readonly slots?: readonly TimelineSlot[];
  readonly taskIds?: readonly string[];
  readonly tasks?: TaskCollection;
  readonly exportedAt?: Date;
  readonly includeScheduleInfo?: boolean;
  /** When true (default), includes completed (`status === 'done'`) tasks in exported links. */
  readonly includeDone?: boolean;
  readonly timeOptions?: TimeFormatOptions;
  readonly translate?: Translator;
}

function unquoteScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed
      .slice(1, -1)
      .replace(/\\([\\nrt"])/g, (_match, ch: string) => {
        if (ch === 'n') return '\n';
        if (ch === 'r') return '\r';
        if (ch === 't') return '\t';
        return ch;
      });
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function escapeYamlDoubleQuoted(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

function normalizeFrontmatterLink(raw: string): string {
  const unquoted = unquoteScalar(raw).trim();
  const inner =
    unquoted.startsWith('[[') && unquoted.endsWith(']]') ? unquoted.slice(2, -2) : unquoted;
  const withoutAlias = inner.split('|')[0] ?? '';
  return (withoutAlias.split('#')[0] ?? '').trim();
}

function parseFrontmatterMetadata(yamlText: string): {
  type: string | null;
  title: string | null;
  links: string[];
} {
  let type: string | null = null;
  let title: string | null = null;
  const links: string[] = [];
  let inLinksList = false;

  for (const rawLine of yamlText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      if (trimmed.length === 0) {
        inLinksList = false;
      }
      continue;
    }

    if (inLinksList && /^\s*-(?:\s+.*)?$/.test(rawLine)) {
      const item = normalizeFrontmatterLink(rawLine.replace(/^\s*-(?:\s+|$)/, ''));
      if (item.length > 0 && !links.includes(item)) {
        links.push(item);
      }
      continue;
    }

    if (/^[ \t]+/.test(rawLine)) {
      continue;
    }

    inLinksList = false;
    const colonIdx = rawLine.indexOf(':');
    if (colonIdx === -1) {
      continue;
    }

    const key = rawLine.slice(0, colonIdx).trim();
    const rawValue = rawLine.slice(colonIdx + 1).trim();

    if (key === 'type') {
      type = unquoteScalar(rawValue);
    } else if (key === 'title') {
      const parsed = unquoteScalar(rawValue);
      if (parsed.length > 0) {
        title = parsed;
      }
    } else if (key === 'links') {
      if (rawValue === '') {
        inLinksList = true;
      } else if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
        const inner = rawValue.slice(1, -1).trim();
        if (inner.length > 0) {
          for (const part of inner.split(',')) {
            const normalized = normalizeFrontmatterLink(part);
            if (normalized.length > 0 && !links.includes(normalized)) {
              links.push(normalized);
            }
          }
        }
      }
    }
  }

  return { type, title, links };
}

/**
 * Returns true if the Markdown file is a standalone exported Stream & Stones agenda
 * (so task repositories can skip it cleanly without emitting malformed-task warnings).
 */
export function isAgendaExportMarkdown(markdown: string): boolean {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const match = clean.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) {
    return false;
  }
  const meta = parseFrontmatterMetadata(match[1]!);
  return meta.type === AGENDA_EXPORT_FRONTMATTER_TYPE;
}

/**
 * Extracts the title and single-layer list of wikilinks from any Markdown file
 * (with or without YAML frontmatter).
 */
export function extractLinksFromMarkdown(markdown: string): ParsedLinkFile {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/);

  let title: string | null = null;
  let frontmatterLinks: string[] = [];
  let body = clean;

  if (fmMatch) {
    const meta = parseFrontmatterMetadata(fmMatch[1]!);
    title = meta.title;
    frontmatterLinks = meta.links;
    body = fmMatch[2] ?? '';
  }

  if (!title) {
    const headingMatch = body.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
    if (headingMatch?.[1]) {
      title = headingMatch[1].trim();
    }
  }

  const bodyLinks = extractWikilinks(body);
  return {
    title,
    links: bodyLinks.length > 0 ? bodyLinks : frontmatterLinks,
  };
}

/**
 * Resolves a single-layer list of task IDs linked from a single Markdown file.
 * Strictly non-recursive (no iteration into linked files' own links).
 * Preserves the exact order in which links appear in the file.
 */
export function extractSingleLayerLinkedTaskIds(
  markdown: string,
  tasks: TaskCollection,
  options: ExtractSingleLayerOptions = {},
): SingleLayerLinkResult {
  const parsed = extractLinksFromMarkdown(markdown);
  const taskMap = toTaskMap(tasks);
  const taskIds: string[] = [];
  const unresolvedLinks: string[] = [];
  const seenIds = new Set<string>();

  for (const rawLink of parsed.links) {
    const resolved = resolveLinkedTask(rawLink, taskMap);
    if (!resolved) {
      unresolvedLinks.push(rawLink);
      continue;
    }
    if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
      continue;
    }
    if (!options.includeDone && resolved.status !== 'todo') {
      continue;
    }
    if (seenIds.has(resolved.id)) {
      continue;
    }
    seenIds.add(resolved.id);
    taskIds.push(resolved.id);
  }

  return {
    taskIds,
    unresolvedLinks,
    sourceTitle: parsed.title,
  };
}

/**
 * Resolves direct single-layer linked task IDs from a TaskNode's own `links` array
 * (used when opening a task as a sub-agenda without recursive traversal).
 */
export function getDirectLinkedTaskIds(
  parentTask: TaskNode,
  tasks: TaskCollection,
  options: { readonly includeDone?: boolean } = {},
): string[] {
  const taskMap = toTaskMap(tasks);
  const seen = new Set<string>([parentTask.id]);
  const ids: string[] = [];

  for (const rawLink of parentTask.links) {
    const resolved = resolveLinkedTask(rawLink, taskMap);
    if (!resolved || seen.has(resolved.id)) {
      continue;
    }
    if (!options.includeDone && resolved.status !== 'todo') {
      continue;
    }
    seen.add(resolved.id);
    ids.push(resolved.id);
  }

  return ids;
}

/**
 * Exports an Agenda (either calculated TimelineSlots or ordered task IDs) into a standalone
 * Markdown file containing single-layer wikilinks (`- [[task-id|Title]]`).
 * The exported file can be loaded back into Triage or Agenda later with zero file movement.
 */
export function exportAgendaMarkdown(options: ExportAgendaOptions): string {
  const exportedAt = options.exportedAt ?? new Date();
  const timeOptions = options.timeOptions;
  const translate = options.translate ?? t;
  const includeScheduleInfo = options.includeScheduleInfo ?? true;
  const includeDone = options.includeDone ?? true;
  const defaultTitle = `${translate('phase.agenda')} ${formatLocalIsoDate(exportedAt, timeOptions)}`;
  const title = (options.title ?? defaultTitle).trim() || defaultTitle;

  const entryLines: string[] = [];
  if (options.slots) {
    const stoneTag = translate('timeline.stoneTag');
    const doneTag = translate('timeline.doneTag');
    for (const slot of options.slots) {
      if (slot.kind !== 'task') {
        continue;
      }
      if (!includeDone && slot.task.status !== 'todo') {
        continue;
      }
      const check = slot.task.status === 'done' ? '- [x] ' : '- [ ] ';
      const wikilink = `[[${slot.task.id}|${slot.task.title}]]`;
      if (includeScheduleInfo) {
        const range = `${formatHHMM(slot.start, timeOptions)}–${formatHHMM(slot.end, timeOptions)}`;
        const donePrefix = slot.task.status === 'done' ? `${doneTag} ` : '';
        const stonePrefix = slot.anchored ? `${stoneTag} ` : '';
        entryLines.push(`${check}${wikilink} — ${donePrefix}${stonePrefix}${range} (${slot.durationMinutes}m)`);
      } else {
        entryLines.push(`${check}${wikilink}`);
      }
    }
  } else if (options.taskIds && options.tasks) {
    const taskMap = toTaskMap(options.tasks);
    for (const id of options.taskIds) {
      const task = taskMap.get(id);
      if (!task || (!includeDone && task.status !== 'todo')) {
        continue;
      }
      const check = task.status === 'done' ? '- [x] ' : '- [ ] ';
      const wikilink = `[[${task.id}|${task.title}]]`;
      if (includeScheduleInfo) {
        const donePrefix = task.status === 'done' ? `${translate('timeline.doneTag')} ` : '';
        const stonePrefix = task.anchored ? `${translate('timeline.stoneTag')} ` : '';
        const dur = task.status === 'done' ? 0 : task.duration;
        entryLines.push(`${check}${wikilink} — ${donePrefix}${stonePrefix}(${dur}m)`);
      } else {
        entryLines.push(`${check}${wikilink}`);
      }
    }
  }

  const lines: string[] = [
    '---',
    `type: ${AGENDA_EXPORT_FRONTMATTER_TYPE}`,
    `title: "${escapeYamlDoubleQuoted(title)}"`,
    `exportedAt: "${formatLocalIsoDateTime(exportedAt, timeOptions)}"`,
    `count: ${entryLines.length}`,
    '---',
    '',
    `# ${title}`,
    '',
  ];

  if (entryLines.length > 0) {
    lines.push(...entryLines, '');
  }

  return lines.join('\n');
}
