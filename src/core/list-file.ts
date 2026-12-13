import {
  buildTaskLinkIndex,
  createIncrementalTaskLinkIndex,
  resolveLinkedTask,
  toTaskMap,
  type IncrementalTaskLinkIndex,
  type TaskCollection,
  type TaskLinkIndex,
} from './graph.js';
import {
  buildExternalTaskId,
  DEFAULT_DURATION_MINUTES,
  getTaskLinkTarget,
  isSafeManagedTaskId,
  normalizeExternalNotePath,
  sanitizeSlug,
  type TaskNode,
  type TaskStatus,
  type TimelineSlot,
} from './types.js';
import { createTranslator, t, type Translator } from './i18n.js';
import {
  extractWikilinks,
  hasWikilink,
  parseSemiPreparedTaskMarkdown,
  replaceWikilinks,
  sanitizeWikilinkAlias,
} from './parser.js';
import {
  formatHHMM,
  formatHHMMSS,
  formatLocalIsoDate,
  formatLocalIsoDateTime,
  type TimeFormatOptions,
} from './time.js';

export const AGENDA_EXPORT_FRONTMATTER_TYPE = 'stream-and-stones-agenda';
export const LINK_LIST_FRONTMATTER_TYPE = 'stream-and-stones-list';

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
 * Builds an automatic boundary snapshot filename (`agenda-YYYY-MM-DD-HH-mm-ss.md`),
 * appending collision counters (`-1`, `-2`) only if multiple snapshots occur within the same second.
 */
export function buildAgendaSnapshotFilename(
  date: Date,
  existingFilenames: Iterable<string>,
  timeOptions?: TimeFormatOptions,
): string {
  return buildAgendaTimestampedSnapshotFilename(date, existingFilenames, timeOptions);
}

/**
 * Builds a timestamped boundary snapshot filename (`agenda-YYYY-MM-DD-HH-mm-ss.md`),
 * appending collision counters (`-1`, `-2`) only if multiple exports occur within the same second.
 */
export function buildAgendaTimestampedSnapshotFilename(
  date: Date,
  existingFilenames: Iterable<string>,
  timeOptions?: TimeFormatOptions,
): string {
  const isoDate = formatLocalIsoDate(date, timeOptions);
  const hhmmss = formatHHMMSS(date, timeOptions).replace(/:/g, '-');
  const base = `agenda-${isoDate}-${hhmmss}`;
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
  /** Resolved task IDs skipped because they are not `todo` (and `includeDone` was false). */
  readonly skippedDoneIds?: readonly string[];
  /** Task IDs newly materialized or adopted during digestion (e.g. from `- [ ]` todos or uncreated links). */
  readonly createdTaskIds?: readonly string[];
  /** Updated Markdown content with synchronized frontmatter `links:` head and upgraded `- [ ] [[id|title]]` lines. */
  readonly digestedMarkdown?: string;
  /** True when `digestedMarkdown` differs from the input Markdown and should be persisted back to the source file. */
  readonly digestedContentChanged?: boolean;
  /** Map from newly adopted task ID to its existing file path (when adopted from a semi-prepared file). */
  readonly adoptedTaskPaths?: Readonly<Record<string, string>>;
  /**
   * Set by `loadFromLinkFile`: false when 0 tasks resolved and the target phase was left
   * untouched (non-destructive empty-load guard).
   */
  readonly applied?: boolean;
  /** Valid task IDs actually applied to the target phase by `loadFromLinkFile`. */
  readonly appliedTaskIds?: readonly string[];
}

export interface SemiPreparedFileInput {
  readonly content: string;
  readonly path?: string;
  /** Vault- or workspace-relative path used when hydrating a cross-folder file as a read-only external task. */
  readonly externalPath?: string;
  /** True when the file already resides as a direct child of the managed tasksFolder. */
  readonly isInTasksFolder?: boolean;
}

export interface DigestMarkdownOptions {
  /** Existing tasks in the workspace. */
  readonly tasks: TaskCollection;
  /** Allocates a unique task ID for a newly materialized or adopted task. */
  readonly allocateId: (title: string) => string;
  /** Default duration in minutes for newly materialized tasks (defaults to 30). */
  readonly defaultDurationMinutes?: number;
  /** Optional task ID to exclude from taskIds (e.g. parentTaskId to prevent self-links). */
  readonly excludeTaskId?: string;
  /** Whether to include completed (`status === 'done'`) tasks in the returned `taskIds`. */
  readonly includeDone?: boolean;
  /**
   * Whether to materialize uncreated checkbox wikilinks (`- [ ] [[New Task]]`).
   * True for sub-agendas and non-export user Markdown files; false for `stream-and-stones-agenda` snapshots.
   */
  readonly materializeCheckboxWikilinks?: boolean;
  /**
   * Whether to materialize uncreated bullet-list wikilinks (`- [[New Subtask]]`).
   * True when opening a task for Sub-Agenda view or when a semi-prepared file exists in `semiPreparedFiles`.
   */
  readonly materializeBulletWikilinks?: boolean;
  /**
   * Optional map of pre-read semi-prepared `.md` files (keyed by raw link target or normalized target)
   * that exist on disk/Vault but weren't in `state.tasks` yet because they lacked full YAML frontmatter.
   */
  readonly semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput>;
  /**
   * Whether to sync checkbox `[ ]`/`[x]` characters on existing checkbox wikilink lines
   * to match the resolved task's current status.
   */
  readonly syncExistingCheckboxes?: boolean;
  /**
   * When true (e.g. when loading an exported `stream-and-stones-agenda` snapshot), any existing
   * `semiPreparedFiles` outside `tasksFolder` (`isInTasksFolder === false`) are hydrated as
   * read-only external task pointers (`externalPath`, `readOnly: true`) rather than copied into `tasksFolder`.
   */
  readonly hydrateExternalFilesAsReadOnly?: boolean;
  /**
   * When true (e.g. for historical `stream-and-stones-agenda` snapshots), never rewrites or marks
   * the input Markdown as changed even when external or semi-prepared tasks are hydrated.
   */
  readonly preserveSourceMarkdown?: boolean;
}

export interface DigestMarkdownResult {
  readonly taskIds: readonly string[];
  readonly unresolvedLinks: readonly string[];
  readonly skippedDoneIds: readonly string[];
  readonly createdTasks: readonly TaskNode[];
  readonly adoptedTaskPaths: Readonly<Record<string, string>>;
  readonly headLinks: readonly string[];
  readonly updatedBody: string;
  readonly digestedMarkdown: string;
  readonly contentChanged: boolean;
  readonly sourceTitle: string | null;
}

export interface LinkFileLoadStatus {
  readonly message: string;
  readonly level: 'info' | 'warning';
}

/**
 * Builds a human-readable, diagnostic status line for a single-file load result:
 * how many tasks were loaded vs. links unresolved vs. skipped as done. When nothing
 * was loaded, emits a warning that the phase was left unchanged (with a Tasks folder hint
 * when links could not be resolved).
 */
export function formatLinkFileLoadStatus(
  result: SingleLayerLinkResult,
  params: { readonly source: string; readonly phase: string; readonly translate?: Translator },
): LinkFileLoadStatus {
  const translate = params.translate ?? t;
  const unresolved = result.unresolvedLinks.length;
  const skippedDone = result.skippedDoneIds?.length ?? 0;
  const empty = result.taskIds.length === 0;
  const notes: string[] = [];
  if (unresolved > 0) {
    notes.push(
      translate(empty ? 'status.loadedFile.unresolvedHint' : 'status.loadedFile.unresolved', {
        count: unresolved,
      }),
    );
  }
  if (skippedDone > 0) {
    notes.push(translate('status.loadedFile.skippedDone', { count: skippedDone }));
  }
  const suffix = notes.length > 0 ? ` (${notes.join('; ')})` : '';
  if (empty) {
    return {
      message: `${translate('status.loadedFileEmpty', { source: params.source, phase: params.phase })}${suffix}`,
      level: 'warning',
    };
  }
  return {
    message: `${translate('status.loadedFile', {
      count: result.taskIds.length,
      source: params.source,
      phase: params.phase,
    })}${suffix}`,
    level: 'info',
  };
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

const FRONTMATTER_REGEX =
  /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/;

function stripInlineYamlComment(raw: string): string {
  let inDouble = false;
  let inSingle = false;
  let tokenStart = true;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (inDouble) {
      if (ch === '\\' && i + 1 < raw.length) {
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
        tokenStart = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && raw[i + 1] === "'") {
        i++;
        continue;
      }
      if (ch === "'") {
        inSingle = false;
        tokenStart = false;
      }
      continue;
    }
    if (ch === '"' && tokenStart) {
      inDouble = true;
      tokenStart = false;
    } else if (ch === "'" && tokenStart) {
      inSingle = true;
      tokenStart = false;
    } else if (ch === '#' && (i === 0 || raw[i - 1] === ' ' || raw[i - 1] === '\t')) {
      return raw.slice(0, i).trim();
    } else if (ch === '[' || ch === ',') {
      tokenStart = true;
    } else if (ch !== ' ' && ch !== '\t') {
      tokenStart = false;
    }
  }
  return raw.trim();
}

function parseInlineYamlArray(raw: string): string[] {
  const inner = raw.slice(1, -1).trim();
  if (inner.length === 0) {
    return [];
  }
  const items: string[] = [];
  let current = '';
  let inDouble = false;
  let inSingle = false;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (inDouble) {
      if (ch === '\\' && i + 1 < inner.length) {
        current += ch + inner[i + 1]!;
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      current += ch;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && inner[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      if (ch === "'") {
        inSingle = false;
      }
      current += ch;
      continue;
    }
    if (ch === '"' && current.trim().length === 0) {
      inDouble = true;
      current += ch;
    } else if (ch === "'" && current.trim().length === 0) {
      inSingle = true;
      current += ch;
    } else if (ch === ',') {
      const normalized = normalizeFrontmatterLink(current);
      if (normalized.length > 0) {
        items.push(normalized);
      }
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = normalizeFrontmatterLink(current);
  if (tail.length > 0) {
    items.push(tail);
  }
  return items;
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
      const itemRaw = stripInlineYamlComment(rawLine.replace(/^\s*-(?:\s+|$)/, ''));
      const item = normalizeFrontmatterLink(itemRaw);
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
    const rawValue = stripInlineYamlComment(rawLine.slice(colonIdx + 1));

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
        for (const normalized of parseInlineYamlArray(rawValue)) {
          if (normalized.length > 0 && !links.includes(normalized)) {
            links.push(normalized);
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
  const match = clean.match(FRONTMATTER_REGEX);
  if (!match || match[1] === undefined) {
    return false;
  }
  const meta = parseFrontmatterMetadata(match[1]);
  return meta.type === AGENDA_EXPORT_FRONTMATTER_TYPE;
}

/**
 * Returns true if the Markdown file is a digested Stream & Stones link-list note
 * (`type: stream-and-stones-list`) so task repositories skip it without warnings.
 */
export function isLinkListMarkdown(markdown: string): boolean {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const match = clean.match(FRONTMATTER_REGEX);
  if (!match || match[1] === undefined) {
    return false;
  }
  const meta = parseFrontmatterMetadata(match[1]);
  return meta.type === LINK_LIST_FRONTMATTER_TYPE;
}

function stripPathAndMdExtension(raw: string): string {
  let candidate = raw.trim();
  const slashIdx = candidate.lastIndexOf('/');
  if (slashIdx !== -1) {
    candidate = candidate.slice(slashIdx + 1);
  }
  if (candidate.toLowerCase().endsWith('.md')) {
    candidate = candidate.slice(0, -3);
  }
  return candidate.trim();
}

function cleanPlainTodoText(raw: string): string {
  return raw
    .replace(
      /\s+—\s+(?:\[[^\]]+\]\s+)*(?:\d{1,2}:\d{2}[–-]\d{1,2}:\d{2}\s+)?\(\d+m\)\s*$/,
      '',
    )
    .trim();
}

const PLAIN_CHECKBOX_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+?)\s*$/;
const BULLET_LINE_REGEX = /^\s*[-*+]\s+/;
const CODE_FENCE_LINE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;

interface CodeFenceState {
  char: '`' | '~' | null;
  len: number;
}

function advanceCodeFenceState(line: string, state: CodeFenceState): boolean {
  const fenceMatch = CODE_FENCE_LINE_REGEX.exec(line);
  if (!fenceMatch) {
    return state.char !== null;
  }
  const marker = fenceMatch[1]!;
  const rest = (fenceMatch[2] ?? '').trim();
  const ch = marker[0] as '`' | '~';
  if (state.char === null) {
    if (ch === '`' && rest.includes('`')) {
      return false;
    }
    state.char = ch;
    state.len = marker.length;
    return true;
  }
  if (ch === state.char && marker.length >= state.len && rest.length === 0) {
    state.char = null;
    state.len = 0;
    return true;
  }
  return true;
}

function serializeYamlLinksInline(links: readonly string[]): string {
  if (links.length === 0) {
    return 'links: []';
  }
  const items = links.map((link) => `"${escapeYamlDoubleQuoted(link)}"`).join(', ');
  return `links: [${items}]`;
}

/**
 * Updates or inserts the `links: [...]` list in the YAML frontmatter head of a Markdown file
 * and replaces its body with `updatedBody`. If the file had no YAML frontmatter head yet,
 * prepends a minimal `type: stream-and-stones-list` frontmatter head so the head and body stay synchronized.
 */
export function upsertMarkdownFrontmatterLinks(
  markdown: string,
  updatedBody: string,
  headLinks: readonly string[],
  fallbackTitle?: string | null,
): string {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(FRONTMATTER_REGEX);
  const linksLine = serializeYamlLinksInline(headLinks);

  if (fmMatch) {
    const rawLines =
      fmMatch[1] !== undefined && fmMatch[1].length > 0 ? fmMatch[1].split(/\r?\n/) : [];
    const nextYamlLines: string[] = [];
    let replacedLinks = false;
    let skippingLinksList = false;

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (skippingLinksList) {
        if (trimmed.length === 0) {
          skippingLinksList = false;
          nextYamlLines.push(rawLine);
          continue;
        }
        if (/^\s*-(?:\s+.*)?$/.test(rawLine) || (/^[ \t]+/.test(rawLine) && trimmed.startsWith('#'))) {
          continue;
        }
        skippingLinksList = false;
      }

      if (!/^[ \t]+/.test(rawLine)) {
        const colonIdx = rawLine.indexOf(':');
        if (colonIdx !== -1) {
          const key = rawLine.slice(0, colonIdx).trim();
          const rawVal = stripInlineYamlComment(rawLine.slice(colonIdx + 1));
          if (key === 'links') {
            if (!replacedLinks) {
              nextYamlLines.push(linksLine);
              replacedLinks = true;
            }
            if (rawVal === '') {
              skippingLinksList = true;
            }
            continue;
          }
        }
      }

      nextYamlLines.push(rawLine);
    }

    if (!replacedLinks) {
      nextYamlLines.push(linksLine);
    }

    const cleanBody = updatedBody.replace(/^\r?\n/, '');
    return ['---', ...nextYamlLines, '---', '', cleanBody].join('\n');
  }

  const title = (fallbackTitle ?? '').trim() || 'Task List';
  const cleanBody = updatedBody.replace(/^\r?\n/, '');
  return [
    '---',
    `type: ${LINK_LIST_FRONTMATTER_TYPE}`,
    `title: "${escapeYamlDoubleQuoted(title)}"`,
    linksLine,
    '---',
    '',
    cleanBody,
  ].join('\n');
}

function findSemiPreparedFile(
  rawTarget: string,
  semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput>,
): SemiPreparedFileInput | undefined {
  if (!semiPreparedFiles || semiPreparedFiles.size === 0) {
    return undefined;
  }
  const trimmed = rawTarget.trim();
  const stripped = stripPathAndMdExtension(trimmed);
  const candidates = [trimmed, stripped, trimmed.toLowerCase(), stripped.toLowerCase()];
  for (const key of candidates) {
    const match = semiPreparedFiles.get(key);
    if (match) {
      return match;
    }
  }
  return undefined;
}

function extractCleanStemFromPath(filePath?: string): string | undefined {
  if (!filePath) {
    return undefined;
  }
  const normalized = filePath.trim().replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  const filename = slashIdx === -1 ? normalized : normalized.slice(slashIdx + 1);
  if (filename.length === 0 || filename.startsWith('.')) {
    return undefined;
  }
  const stem = filename.toLowerCase().endsWith('.md')
    ? filename.slice(0, -3).trim()
    : filename.trim();
  if (!isSafeManagedTaskId(stem)) {
    return undefined;
  }
  return stem;
}

/**
 * Unified Markdown Digestion Engine:
 * Reads both the body (plain `- [ ]` / `- [x]` todos, checkbox wikilinks `- [ ] [[...]]`,
 * bullet wikilinks `- [[...]]`, inline wikilinks `[[...]]`) and the YAML frontmatter head (`links: [...]`),
 * resolves or materializes/adopts tasks in single-layer file order, upgrades plain `- [ ] Title` lines
 * and newly materialized wikilinks in the body to `[[id|Title]]`, and keeps the `links: [...]` list
 * in the head up to date without mutating unrelated prose notes.
 */
export function digestMarkdownForTasks(
  markdown: string,
  options: DigestMarkdownOptions,
): DigestMarkdownResult {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(FRONTMATTER_REGEX);

  let sourceTitle: string | null = null;
  let frontmatterLinks: string[] = [];
  let body = clean;

  if (fmMatch) {
    const meta = fmMatch[1] !== undefined ? parseFrontmatterMetadata(fmMatch[1]) : null;
    sourceTitle = meta?.title ?? null;
    frontmatterLinks = meta?.links ?? [];
    body = fmMatch[2] ?? '';
  }

  if (!sourceTitle) {
    const headingMatch = body.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
    if (headingMatch?.[1]) {
      sourceTitle = headingMatch[1].trim();
    }
  }

  const mutableTasks = new Map<string, TaskNode>(toTaskMap(options.tasks));
  let digestLinkIndex: IncrementalTaskLinkIndex | null = null;
  const resolveInDigest = (rawTarget: string): TaskNode | undefined => {
    const direct = mutableTasks.get(rawTarget);
    if (direct) {
      return direct;
    }
    if (!digestLinkIndex) {
      digestLinkIndex = createIncrementalTaskLinkIndex(mutableTasks);
    }
    return resolveLinkedTask(rawTarget, mutableTasks, digestLinkIndex.index);
  };
  const registerMutableTask = (task: TaskNode): void => {
    mutableTasks.set(task.id, task);
    digestLinkIndex?.add(task);
  };
  const createdTasks: TaskNode[] = [];
  const adoptedTaskPaths: Record<string, string> = {};
  const orderedResolvedTasks: TaskNode[] = [];
  const seenTaskIds = new Set<string>();
  const headLinks: string[] = [];
  const seenHeadLinks = new Set<string>();
  const seenHeadTaskIds = new Set<string>();
  const skippedProseUnresolved = new Set<string>();
  const unresolvedLinks: string[] = [];
  const seenUnresolved = new Set<string>();
  const defaultDuration =
    options.defaultDurationMinutes !== undefined &&
    Number.isFinite(options.defaultDurationMinutes) &&
    options.defaultDurationMinutes >= 0
      ? Math.round(options.defaultDurationMinutes)
      : DEFAULT_DURATION_MINUTES;

  const addHeadLink = (rawLink: string, resolvedTaskId?: string): void => {
    if (resolvedTaskId) {
      if (options.excludeTaskId && resolvedTaskId === options.excludeTaskId) {
        return;
      }
      if (seenHeadTaskIds.has(resolvedTaskId)) {
        return;
      }
    }
    const target = normalizeFrontmatterLink(rawLink);
    if (target.length === 0 || seenHeadLinks.has(target)) {
      if (resolvedTaskId) {
        seenHeadTaskIds.add(resolvedTaskId);
      }
      return;
    }
    seenHeadLinks.add(target);
    if (resolvedTaskId) {
      seenHeadTaskIds.add(resolvedTaskId);
    }
    headLinks.push(target);
  };

  const recordResolvedTask = (task: TaskNode): void => {
    if (options.excludeTaskId && task.id === options.excludeTaskId) {
      return;
    }
    if (!seenTaskIds.has(task.id)) {
      seenTaskIds.add(task.id);
      orderedResolvedTasks.push(task);
    }
  };

  const allocateNonCollidingId = (title: string): string => {
    const base = options.allocateId(title);
    if (!mutableTasks.has(base) && base !== options.excludeTaskId) {
      return base;
    }
    let suffix = 2;
    while (mutableTasks.has(`${base}-${suffix}`) || `${base}-${suffix}` === options.excludeTaskId) {
      suffix++;
    }
    return `${base}-${suffix}`;
  };

  const materializeOrAdoptTask = (
    rawTarget: string,
    rawAlias: string | null,
    status: TaskStatus,
  ): { readonly task: TaskNode; readonly wasCreated: boolean; readonly adoptedInPlace: boolean } => {
    const semiFile = findSemiPreparedFile(rawTarget, options.semiPreparedFiles);
    const fallbackTitle =
      (rawAlias && rawAlias.trim().length > 0
        ? rawAlias.trim()
        : stripPathAndMdExtension(rawTarget)) || 'Untitled';
    if (semiFile) {
      if (options.hydrateExternalFilesAsReadOnly && semiFile.isInTasksFolder === false) {
        const rawExternalPath = (semiFile.externalPath ?? semiFile.path ?? '').trim();
        const isUnixAbs = rawExternalPath.startsWith('/');
        const cleanExternalPath = isUnixAbs
          ? rawExternalPath.replace(/\\/g, '/')
          : normalizeExternalNotePath(rawExternalPath);
        if (cleanExternalPath.length > 0) {
          const extId = buildExternalTaskId(cleanExternalPath);
          const existingExt =
            mutableTasks.get(extId) ??
            Array.from(mutableTasks.values()).find((t) => t.externalPath === cleanExternalPath);
          if (existingExt) {
            return { task: existingExt, wasCreated: false, adoptedInPlace: true };
          }
          const parsed = parseSemiPreparedTaskMarkdown(semiFile.content, {
            fallbackTitle,
            allocateId: () => extId,
            preferredId: extId,
            defaultStatus: status,
            defaultDurationMinutes: defaultDuration,
          });
          const extTitle =
            parsed.upgraded && rawAlias && rawAlias.trim().length > 0
              ? rawAlias.trim()
              : parsed.task.title;
          const extStatus: TaskStatus = parsed.upgraded ? status : parsed.task.status;
          const extTask: TaskNode = {
            id: extId,
            title: extTitle,
            status: extStatus,
            anchored: parsed.task.anchored,
            ...(parsed.task.anchored && parsed.task.due !== undefined
              ? { due: parsed.task.due }
              : {}),
            ...(extStatus === 'done' && parsed.task.completedAt !== undefined
              ? { completedAt: parsed.task.completedAt }
              : {}),
            duration: Math.max(0, Math.round(parsed.task.duration)),
            links: [],
            externalPath: cleanExternalPath,
            readOnly: true,
          };
          registerMutableTask(extTask);
          createdTasks.push(extTask);
          return { task: extTask, wasCreated: true, adoptedInPlace: true };
        }
      }

      const candidateStem =
        semiFile.isInTasksFolder !== false ? extractCleanStemFromPath(semiFile.path) : undefined;
      const preferredId =
        candidateStem &&
        !mutableTasks.has(candidateStem) &&
        candidateStem !== options.excludeTaskId
          ? candidateStem
          : undefined;
      const { task } = parseSemiPreparedTaskMarkdown(semiFile.content, {
        fallbackTitle,
        allocateId: allocateNonCollidingId,
        preferredId,
        defaultStatus: status,
        defaultDurationMinutes: defaultDuration,
      });
      const existingById = mutableTasks.get(task.id);
      if (existingById) {
        return { task: existingById, wasCreated: false, adoptedInPlace: true };
      }
      registerMutableTask(task);
      createdTasks.push(task);
      const adoptedInPlace = Boolean(semiFile.path && semiFile.isInTasksFolder !== false);
      if (adoptedInPlace && semiFile.path) {
        adoptedTaskPaths[task.id] = semiFile.path;
      }
      return { task, wasCreated: true, adoptedInPlace };
    }

    const id = allocateNonCollidingId(fallbackTitle);
    const childBody = `# ${fallbackTitle}\n`;
    const newTask: TaskNode = {
      id,
      title: fallbackTitle,
      status,
      anchored: false,
      duration: defaultDuration,
      links: [],
      body: childBody,
    };
    registerMutableTask(newTask);
    createdTasks.push(newTask);
    return { task: newTask, wasCreated: true, adoptedInPlace: false };
  };

  const processWikilinkSegment = (
    text: string,
    config: {
      readonly isListItem: boolean;
      readonly canMaterialize: boolean;
      readonly materializeStatus: TaskStatus;
      readonly lineTasks?: TaskNode[];
    },
  ): { readonly text: string; readonly modified: boolean } => {
    let modified = false;
    const nextText = replaceWikilinks(text, (fullMatch, inner: string) => {
      const aliasParts = inner.split('|');
      const targetPart = aliasParts[0] ?? '';
      const aliasPart = aliasParts.length > 1 ? aliasParts.slice(1).join('|').trim() : null;
      const hashIdx = targetPart.indexOf('#');
      const target = (hashIdx === -1 ? targetPart : targetPart.slice(0, hashIdx)).trim();
      const headingPart = hashIdx === -1 ? '' : targetPart.slice(hashIdx);
      if (target.length === 0) {
        return fullMatch;
      }

      let resolved = resolveInDigest(target);
      if (!resolved && aliasPart && aliasPart.length > 0) {
        resolved = resolveInDigest(aliasPart);
      }

      if (
        !resolved &&
        (config.canMaterialize ||
          (config.isListItem && Boolean(findSemiPreparedFile(target, options.semiPreparedFiles))))
      ) {
        const outcome = materializeOrAdoptTask(target, aliasPart, config.materializeStatus);
        resolved = outcome.task;
        if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
          return fullMatch;
        }
        config.lineTasks?.push(resolved);
        recordResolvedTask(resolved);
        const targetResolves = resolveInDigest(target)?.id === resolved.id;
        if (!outcome.adoptedInPlace || !targetResolves) {
          addHeadLink(resolved.id, resolved.id);
          const upgraded = `[[${resolved.id}${headingPart}|${sanitizeWikilinkAlias(resolved.title)}]]`;
          if (upgraded !== fullMatch) {
            modified = true;
          }
          return upgraded;
        }
        addHeadLink(target, resolved.id);
        return fullMatch;
      }

      if (resolved) {
        if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
          return fullMatch;
        }
        config.lineTasks?.push(resolved);
        recordResolvedTask(resolved);
        const targetResolves = resolveInDigest(target)?.id === resolved.id;
        addHeadLink(targetResolves ? target : resolved.id, resolved.id);
        return fullMatch;
      }

      if (config.isListItem) {
        addHeadLink(target);
      } else {
        skippedProseUnresolved.add(normalizeFrontmatterLink(target));
      }
      if (!seenUnresolved.has(target)) {
        seenUnresolved.add(target);
        unresolvedLinks.push(target);
      }
      return fullMatch;
    });

    return { text: nextText, modified };
  };

  const parts = body.split(/(\r?\n)/);
  const fenceState: CodeFenceState = { char: null, len: 0 };
  let bodyChanged = false;

  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i]!;
    if (advanceCodeFenceState(line, fenceState)) {
      continue;
    }

    const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
    if (cbMatch) {
      const lead = cbMatch[1]!;
      const checkChar = cbMatch[2]!;
      const mid = cbMatch[3]!;
      const rest = cbMatch[4]!;
      const isChecked = checkChar.toLowerCase() === 'x';

      if (!hasWikilink(rest)) {
        const todoTitle = cleanPlainTodoText(rest);
        if (todoTitle.length === 0) {
          continue;
        }
        let resolved = resolveInDigest(todoTitle);
        if (resolved && options.excludeTaskId && resolved.id === options.excludeTaskId) {
          continue;
        }
        if (!resolved) {
          resolved = materializeOrAdoptTask(todoTitle, null, isChecked ? 'done' : 'todo').task;
        }
        recordResolvedTask(resolved);
        const linkTarget = getTaskLinkTarget(resolved);
        addHeadLink(linkTarget, resolved.id);
        const effectiveCheck = options.syncExistingCheckboxes
          ? resolved.status === 'done'
            ? 'x'
            : ' '
          : resolved.status === 'done' || isChecked
            ? 'x'
            : ' ';
        const upgradedLine = `${lead}${effectiveCheck}${mid}[[${linkTarget}|${sanitizeWikilinkAlias(resolved.title)}]]`;
        if (parts[i] !== upgradedLine) {
          parts[i] = upgradedLine;
          bodyChanged = true;
        }
        continue;
      }

      const lineTasks: TaskNode[] = [];
      const processed = processWikilinkSegment(rest, {
        isListItem: true,
        canMaterialize: Boolean(options.materializeCheckboxWikilinks),
        materializeStatus: isChecked ? 'done' : 'todo',
        lineTasks,
      });

      const desiredCheck =
        options.syncExistingCheckboxes && lineTasks.length > 0
          ? lineTasks.every((t) => t.status === 'done')
            ? 'x'
            : ' '
          : checkChar;
      const nextLine = `${lead}${desiredCheck}${mid}${processed.text}`;
      if (processed.modified || nextLine !== parts[i]) {
        parts[i] = nextLine;
        bodyChanged = true;
      }
      continue;
    }

    if (!line.includes('[[')) {
      continue;
    }

    const isBulletLine = BULLET_LINE_REGEX.test(line);
    const processed = processWikilinkSegment(line, {
      isListItem: isBulletLine,
      canMaterialize: isBulletLine && Boolean(options.materializeBulletWikilinks),
      materializeStatus: 'todo',
    });
    if (processed.modified && processed.text !== parts[i]) {
      parts[i] = processed.text;
      bodyChanged = true;
    }
  }

  for (const fmLink of frontmatterLinks) {
    let resolved = resolveInDigest(fmLink);
    if (!resolved && findSemiPreparedFile(fmLink, options.semiPreparedFiles)) {
      resolved = materializeOrAdoptTask(fmLink, null, 'todo').task;
    }
    if (resolved) {
      if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
        continue;
      }
      recordResolvedTask(resolved);
      const targetResolves = resolveInDigest(fmLink)?.id === resolved.id;
      addHeadLink(targetResolves ? fmLink : resolved.id, resolved.id);
    } else if (!skippedProseUnresolved.has(normalizeFrontmatterLink(fmLink))) {
      addHeadLink(fmLink);
      if (!seenUnresolved.has(fmLink)) {
        seenUnresolved.add(fmLink);
        unresolvedLinks.push(fmLink);
      }
    }
  }

  const taskIds: string[] = [];
  const skippedDoneIds: string[] = [];
  for (const task of orderedResolvedTasks) {
    if (!options.includeDone && task.status !== 'todo') {
      skippedDoneIds.push(task.id);
    } else {
      taskIds.push(task.id);
    }
  }

  const updatedBody = bodyChanged ? parts.join('') : body;
  const headLinksChanged =
    frontmatterLinks.length !== headLinks.length ||
    frontmatterLinks.some((l, idx) => l !== headLinks[idx]);
  const hasAnyTaskActivity = orderedResolvedTasks.length > 0 || createdTasks.length > 0;
  const cleanedStaleFrontmatter =
    fmMatch !== null && frontmatterLinks.length > 0 && headLinks.length < frontmatterLinks.length;
  const shouldUpdateFile =
    !options.preserveSourceMarkdown &&
    (bodyChanged || (headLinksChanged && (hasAnyTaskActivity || cleanedStaleFrontmatter)));
  const digestedMarkdown = shouldUpdateFile
    ? upsertMarkdownFrontmatterLinks(clean, updatedBody, headLinks, sourceTitle)
    : markdown;

  return {
    taskIds,
    unresolvedLinks,
    skippedDoneIds,
    createdTasks,
    adoptedTaskPaths,
    headLinks,
    updatedBody,
    digestedMarkdown,
    contentChanged: shouldUpdateFile && digestedMarkdown !== markdown,
    sourceTitle,
  };
}

/**
 * Extracts the title and single-layer list of wikilinks from any Markdown file
 * (with or without YAML frontmatter), merging body wikilinks and frontmatter `links:`.
 */
export function extractLinksFromMarkdown(markdown: string): ParsedLinkFile {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(FRONTMATTER_REGEX);

  let title: string | null = null;
  let frontmatterLinks: string[] = [];
  let body = clean;

  if (fmMatch) {
    const meta = fmMatch[1] !== undefined ? parseFrontmatterMetadata(fmMatch[1]) : null;
    title = meta?.title ?? null;
    frontmatterLinks = meta?.links ?? [];
    body = fmMatch[2] ?? '';
  }

  if (!title) {
    const headingMatch = body.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
    if (headingMatch?.[1]) {
      title = headingMatch[1].trim();
    }
  }

  const bodyLinks = extractWikilinks(body);
  const mergedLinks: string[] = [...bodyLinks];
  for (const fmLink of frontmatterLinks) {
    if (!mergedLinks.includes(fmLink)) {
      mergedLinks.push(fmLink);
    }
  }
  return {
    title,
    links: mergedLinks,
  };
}

/**
 * Extracts all candidate targets from a Markdown file that could reference an existing
 * semi-prepared `.md` note during boundary digestion: body wikilinks, plain `- [ ] Title` /
 * `- [x] Title` checkboxes (outside fenced code blocks), and YAML frontmatter `links:`.
 */
export function extractDigestCandidateTargets(markdown: string): string[] {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(FRONTMATTER_REGEX);
  const frontmatterLinks =
    fmMatch && fmMatch[1] !== undefined ? parseFrontmatterMetadata(fmMatch[1]).links : [];
  const body = fmMatch ? (fmMatch[2] ?? '') : clean;

  const targets: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string): void => {
    const trimmed = raw.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      targets.push(trimmed);
    }
  };

  const fenceState: CodeFenceState = { char: null, len: 0 };
  for (const line of body.split(/\r?\n/)) {
    if (advanceCodeFenceState(line, fenceState)) {
      continue;
    }

    const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
    if (cbMatch) {
      if (!hasWikilink(cbMatch[4]!)) {
        const todoTitle = cleanPlainTodoText(cbMatch[4]!);
        if (todoTitle.length > 0) {
          add(todoTitle);
        }
      } else {
        for (const link of extractWikilinks(cbMatch[4]!)) {
          add(link);
        }
      }
      continue;
    }
    if (BULLET_LINE_REGEX.test(line) && line.includes('[[')) {
      for (const link of extractWikilinks(line)) {
        add(link);
      }
    }
  }

  for (const fmLink of frontmatterLinks) {
    add(fmLink);
  }

  return targets;
}

/**
 * Resolves a single-layer list of task IDs linked from a single Markdown file
 * (including plain `- [ ] Title` todos that match existing tasks as well as wikilinks in body and head).
 * Strictly non-recursive (no iteration into linked files' own links).
 * Preserves the exact order in which items appear in the file.
 */
export function extractSingleLayerLinkedTaskIds(
  markdown: string,
  tasks: TaskCollection,
  options: ExtractSingleLayerOptions = {},
): SingleLayerLinkResult {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(FRONTMATTER_REGEX);
  const body = fmMatch ? (fmMatch[2] ?? '') : clean;
  const parsed = extractLinksFromMarkdown(markdown);
  const taskMap = toTaskMap(tasks);
  let linkIndex: TaskLinkIndex | undefined;
  const taskIds: string[] = [];
  const unresolvedLinks: string[] = [];
  const skippedDoneIds: string[] = [];
  const seenIds = new Set<string>();
  const seenUnresolved = new Set<string>();

  const recordCandidate = (rawTarget: string, reportUnresolved: boolean): void => {
    if (!linkIndex && !taskMap.has(rawTarget)) {
      linkIndex = buildTaskLinkIndex(taskMap);
    }
    const resolved = resolveLinkedTask(rawTarget, taskMap, linkIndex);
    if (!resolved) {
      if (reportUnresolved && !seenUnresolved.has(rawTarget)) {
        seenUnresolved.add(rawTarget);
        unresolvedLinks.push(rawTarget);
      }
      return;
    }
    if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
      return;
    }
    if (seenIds.has(resolved.id)) {
      return;
    }
    seenIds.add(resolved.id);
    if (!options.includeDone && resolved.status !== 'todo') {
      skippedDoneIds.push(resolved.id);
      return;
    }
    taskIds.push(resolved.id);
  };

  const fenceState: CodeFenceState = { char: null, len: 0 };
  for (const line of body.split(/\r?\n/)) {
    if (advanceCodeFenceState(line, fenceState)) {
      continue;
    }
    const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
    if (cbMatch && !hasWikilink(cbMatch[4]!)) {
      const todoTitle = cleanPlainTodoText(cbMatch[4]!);
      if (todoTitle.length > 0) {
        recordCandidate(todoTitle, false);
      }
      continue;
    }
    if (line.includes('[[')) {
      for (const link of extractWikilinks(line)) {
        recordCandidate(link, true);
      }
    }
  }

  for (const rawLink of parsed.links) {
    recordCandidate(rawLink, true);
  }

  return {
    taskIds,
    unresolvedLinks,
    sourceTitle: parsed.title,
    skippedDoneIds,
  };
}

/**
 * Resolves direct single-layer linked task IDs from a TaskNode's body (wikilinks and plain
 * `- [ ] Title` todos matching existing tasks) and frontmatter `links` array
 * (used when opening a task as a sub-agenda without recursive traversal).
 */
export function getDirectLinkedTaskIds(
  parentTask: TaskNode,
  tasks: TaskCollection,
  options: { readonly includeDone?: boolean; readonly linkIndex?: TaskLinkIndex } = {},
): string[] {
  if (!parentTask.body && parentTask.links.length === 0) {
    return [];
  }
  const taskMap = toTaskMap(tasks);
  let activeIndex = options.linkIndex;
  const seen = new Set<string>([parentTask.id]);
  const ids: string[] = [];

  const tryAdd = (rawTarget: string): void => {
    if (!activeIndex && !taskMap.has(rawTarget)) {
      activeIndex = buildTaskLinkIndex(taskMap);
    }
    const resolved = resolveLinkedTask(rawTarget, taskMap, activeIndex);
    if (!resolved || seen.has(resolved.id)) {
      return;
    }
    if (!options.includeDone && resolved.status !== 'todo') {
      return;
    }
    seen.add(resolved.id);
    ids.push(resolved.id);
  };

  if (parentTask.body) {
    const fenceState: CodeFenceState = { char: null, len: 0 };
    for (const line of parentTask.body.split(/\r?\n/)) {
      if (advanceCodeFenceState(line, fenceState)) {
        continue;
      }
      const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
      if (cbMatch && !hasWikilink(cbMatch[4]!)) {
        const todoTitle = cleanPlainTodoText(cbMatch[4]!);
        if (todoTitle.length > 0) {
          tryAdd(todoTitle);
        }
        continue;
      }
      if (line.includes('[[')) {
        for (const link of extractWikilinks(line)) {
          tryAdd(link);
        }
      }
    }
  }

  for (const rawLink of parentTask.links) {
    tryAdd(rawLink);
  }

  return ids;
}

/**
 * Exports an Agenda (either calculated TimelineSlots or ordered task IDs) into a standalone
 * Markdown file containing single-layer wikilinks (`- [[task-id|Title]]`) and `links: [...]` in the head.
 * The exported file can be loaded back into Triage or Agenda later with zero file movement.
 */
export function exportAgendaMarkdown(options: ExportAgendaOptions): string {
  const exportedAt = options.exportedAt ?? new Date();
  const timeOptions = options.timeOptions;
  const translate =
    options.translate ??
    (timeOptions?.locale ? createTranslator(undefined, timeOptions.locale) : t);
  const includeScheduleInfo = options.includeScheduleInfo ?? true;
  const includeDone = options.includeDone ?? true;
  const defaultTitle = `${translate('phase.agenda')} ${formatLocalIsoDate(exportedAt, timeOptions)}`;
  const title = (options.title ?? defaultTitle).trim() || defaultTitle;

  const entryLines: string[] = [];
  const exportedLinkIds: string[] = [];
  const seenExportedIds = new Set<string>();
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
      const target = getTaskLinkTarget(slot.task);
      if (!seenExportedIds.has(slot.task.id)) {
        seenExportedIds.add(slot.task.id);
        exportedLinkIds.push(target);
      }
      const check = slot.task.status === 'done' ? '- [x] ' : '- [ ] ';
      const wikilink = `[[${target}|${sanitizeWikilinkAlias(slot.task.title)}]]`;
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
      const target = getTaskLinkTarget(task);
      if (!seenExportedIds.has(task.id)) {
        seenExportedIds.add(task.id);
        exportedLinkIds.push(target);
      }
      const check = task.status === 'done' ? '- [x] ' : '- [ ] ';
      const wikilink = `[[${target}|${sanitizeWikilinkAlias(task.title)}]]`;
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
    serializeYamlLinksInline(exportedLinkIds),
    '---',
    '',
    // Heading is body text: neutralize `[[`/`]]` and newlines so a title can never inject a link.
    `# ${sanitizeWikilinkAlias(title)}`,
    '',
  ];

  if (entryLines.length > 0) {
    lines.push(...entryLines, '');
  }

  return lines.join('\n');
}
