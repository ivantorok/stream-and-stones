import { isValidIsoTimestamp } from './time.js';
import {
  DEFAULT_DURATION_MINUTES,
  isSafeManagedTaskId,
  type TaskNode,
  type TaskStatus,
} from './types.js';

const CODE_FENCE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;

export interface WikilinkMatch {
  readonly start: number;
  readonly end: number;
  readonly full: string;
  readonly inner: string;
}

/**
 * Linear-time O(N) wikilink scanner supporting single `[` and `]` inside aliases/targets
 * (e.g. `[[id|[WIP] Refactor auth]]` and `[[id|Fix [WIP]]]`) without regex backtracking.
 */
export function findWikilinks(text: string): WikilinkMatch[] {
  const matches: WikilinkMatch[] = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('[[', i);
    if (open === -1) {
      break;
    }
    let j = open + 2;
    let bracketDepth = 0;
    let closedAt = -1;
    let nestedOpen = -1;
    while (j < text.length) {
      const ch = text[j]!;
      if (ch === '\r' || ch === '\n') {
        break;
      }
      if (ch === '[' && text[j + 1] === '[') {
        nestedOpen = j;
        break;
      }
      if (ch === '[') {
        bracketDepth++;
        j++;
        continue;
      }
      if (ch === ']') {
        if (bracketDepth > 0) {
          if (text[j + 1] === ']' && text[j + 2] !== ']') {
            closedAt = j;
            break;
          }
          bracketDepth--;
          j++;
          continue;
        }
        if (text[j + 1] === ']') {
          closedAt = j;
          break;
        }
      }
      j++;
    }
    if (nestedOpen !== -1) {
      i = nestedOpen;
      continue;
    }
    if (closedAt !== -1 && closedAt > open + 2) {
      const end = closedAt + 2;
      matches.push({
        start: open,
        end,
        full: text.slice(open, end),
        inner: text.slice(open + 2, closedAt),
      });
      i = end;
    } else {
      i = open + 2;
    }
  }
  return matches;
}

export function hasWikilink(text: string): boolean {
  return text.includes('[[') && findWikilinks(text).length > 0;
}

export function replaceWikilinks(
  text: string,
  replacer: (fullMatch: string, inner: string) => string,
): string {
  if (!text.includes('[[')) {
    return text;
  }
  const matches = findWikilinks(text);
  if (matches.length === 0) {
    return text;
  }
  let out = '';
  let cursor = 0;
  for (const m of matches) {
    out += text.slice(cursor, m.start);
    out += replacer(m.full, m.inner);
    cursor = m.end;
  }
  out += text.slice(cursor);
  return out;
}

/**
 * Formats a `[[target|alias]]` wikilink safely, preserving single `[` / `]` tags like `[WIP]`
 * while normalizing nested `[[` / `]]` sequences that would prematurely split a wikilink.
 */
export function sanitizeWikilinkAlias(alias: string): string {
  let clean = alias.replace(/[\r\n]+/g, ' ').trim();
  while (clean.includes('[[')) {
    clean = clean.replace(/\[\[/g, '[');
  }
  while (clean.includes(']]')) {
    clean = clean.replace(/\]\]/g, ']');
  }
  if (clean.endsWith(']')) {
    let depth = 0;
    for (let i = 0; i < clean.length - 1; i++) {
      const ch = clean[i]!;
      if (ch === '[') {
        depth++;
      } else if (ch === ']' && depth > 0) {
        depth--;
      }
    }
    if (depth === 0) {
      clean = `${clean.slice(0, -1)})`;
    }
  }
  return clean;
}

/**
 * Extracts a deduplicated list of wikilink targets from a Markdown body, ignoring fenced code blocks.
 * Supports `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, and `[[target#heading|alias]]`.
 */
export function extractWikilinks(markdownBody: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  let openFenceChar: '`' | '~' | null = null;
  let openFenceLen = 0;

  for (const line of markdownBody.split(/\r?\n/)) {
    const fenceMatch = CODE_FENCE_REGEX.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const rest = (fenceMatch[2] ?? '').trim();
      const ch = marker[0] as '`' | '~';
      if (openFenceChar === null) {
        if (ch === '`' && rest.includes('`')) {
          // Single-line inline backtick span at line start (not a CommonMark fenced block)
        } else {
          openFenceChar = ch;
          openFenceLen = marker.length;
          continue;
        }
      } else if (ch === openFenceChar && marker.length >= openFenceLen && rest.length === 0) {
        openFenceChar = null;
        openFenceLen = 0;
        continue;
      }
    }
    if (openFenceChar !== null || !line.includes('[[')) {
      continue;
    }

    for (const match of findWikilinks(line)) {
      const raw = match.inner;
      if (!raw) {
        continue;
      }
      const withoutAlias = raw.split('|')[0] ?? '';
      const target = (withoutAlias.split('#')[0] ?? '').trim();
      if (target.length > 0 && !seen.has(target)) {
        seen.add(target);
        links.push(target);
      }
    }
  }

  return links;
}

function normalizeLinkTarget(raw: string): string {
  const trimmed = raw.trim();
  const inner =
    trimmed.startsWith('[[') && trimmed.endsWith(']]')
      ? trimmed.slice(2, -2)
      : trimmed;
  const withoutAlias = inner.split('|')[0] ?? '';
  return (withoutAlias.split('#')[0] ?? '').trim();
}

function deduplicate(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const target = normalizeLinkTarget(item);
    if (target.length > 0 && !seen.has(target)) {
      seen.add(target);
      result.push(target);
    }
  }
  return result;
}

function unquoteYamlString(raw: string): string {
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

function stripInlineComment(raw: string): string {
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

function parseInlineArray(raw: string): string[] {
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
      const value = unquoteYamlString(current);
      if (value.length > 0) {
        items.push(value);
      }
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = unquoteYamlString(current);
  if (tail.length > 0) {
    items.push(tail);
  }

  return items;
}

const CORE_FRONTMATTER_KEYS = new Set([
  'id',
  'title',
  'status',
  'anchored',
  'due',
  'completedAt',
  'duration',
  'links',
]);

function parseOptionalIsoTimestampField(
  rawField: string | string[] | undefined,
  fieldName: string,
  strict: boolean,
): string | undefined {
  if (typeof rawField !== 'string') {
    return undefined;
  }
  const unquoted = unquoteYamlString(rawField);
  const lower = unquoted.toLowerCase();
  if (unquoted.length === 0 || lower === 'null' || lower === '~') {
    return undefined;
  }
  if (!isValidIsoTimestamp(unquoted)) {
    if (strict) {
      throw new Error(`Frontmatter field "${fieldName}" is not a valid ISO timestamp: "${unquoted}".`);
    }
    return undefined;
  }
  return unquoted;
}

interface ParsedYamlBlock {
  readonly fields: Record<string, string | string[]>;
  readonly extraLines: string[];
}

function parseYamlBlock(yamlText: string): ParsedYamlBlock {
  const lines = yamlText.split(/\r?\n/);
  const fields: Record<string, string | string[]> = {};
  const extraLines: string[] = [];
  let currentKey: string | null = null;
  let currentListKey: string | null = null;
  let currentExtraList = false;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    const isIndented = /^[ \t]+/.test(rawLine);

    if (trimmed.length === 0) {
      if (currentKey !== null && !CORE_FRONTMATTER_KEYS.has(currentKey)) {
        // Keep blank lines inside multi-line extra YAML blocks (e.g. block scalars)
        let hasIndentedContinuation = false;
        for (let j = i + 1; j < lines.length; j++) {
          const lookahead = lines[j]!;
          if (lookahead.trim().length === 0) {
            continue;
          }
          hasIndentedContinuation = /^[ \t]+/.test(lookahead);
          break;
        }
        if (hasIndentedContinuation) {
          extraLines.push(rawLine);
          continue;
        }
      }
      currentKey = null;
      currentListKey = null;
      currentExtraList = false;
      continue;
    }

    if (!isIndented && trimmed.startsWith('#')) {
      continue;
    }

    if (isIndented) {
      if (currentKey !== null && !CORE_FRONTMATTER_KEYS.has(currentKey)) {
        extraLines.push(rawLine);
        continue;
      }
      if (trimmed.startsWith('#')) {
        continue;
      }
      if (currentListKey !== null && /^\s*-(?:\s+.*)?$/.test(rawLine)) {
        const afterDash = rawLine.replace(/^\s*-(?:\s+|$)/, '');
        const itemText = stripInlineComment(afterDash);
        const list = fields[currentListKey];
        if (Array.isArray(list) && itemText.length > 0) {
          list.push(unquoteYamlString(itemText));
        }
        continue;
      }
      throw new Error(`Invalid YAML frontmatter line: "${rawLine}"`);
    }

    if (/^\s*-(?:\s+.*)?$/.test(rawLine)) {
      if (currentListKey !== null) {
        const afterDash = rawLine.replace(/^\s*-(?:\s+|$)/, '');
        const itemText = stripInlineComment(afterDash);
        const list = fields[currentListKey];
        if (Array.isArray(list) && itemText.length > 0) {
          list.push(unquoteYamlString(itemText));
        }
        continue;
      }
      if (currentExtraList) {
        extraLines.push(rawLine);
        continue;
      }
    }

    currentListKey = null;
    currentExtraList = false;
    const colonIdx = rawLine.indexOf(':');
    if (colonIdx === -1) {
      throw new Error(`Invalid YAML frontmatter line: "${rawLine}"`);
    }

    const key = rawLine.slice(0, colonIdx).trim();
    currentKey = key;

    if (!CORE_FRONTMATTER_KEYS.has(key)) {
      extraLines.push(rawLine);
      currentExtraList = stripInlineComment(rawLine.slice(colonIdx + 1)) === '';
      continue;
    }

    const rawValue = stripInlineComment(rawLine.slice(colonIdx + 1));

    if (key === 'links') {
      if (rawValue === '') {
        fields[key] = [];
        currentListKey = key;
      } else if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
        fields[key] = parseInlineArray(rawValue);
      } else {
        fields[key] = rawValue;
      }
    } else {
      fields[key] = rawValue;
    }
  }

  return { fields, extraLines };
}

function parseBoolean(value: string | string[] | undefined, field: string): boolean {
  if (Array.isArray(value) && value.length === 0) {
    return false;
  }
  if (typeof value !== 'string') {
    throw new Error(`Frontmatter field "${field}" must be a boolean.`);
  }
  const unquoted = unquoteYamlString(value);
  const lower = unquoted.toLowerCase();
  if (lower === '' || lower === 'null' || lower === '~') {
    return false;
  }
  if (lower === 'true') {
    return true;
  }
  if (lower === 'false') {
    return false;
  }
  throw new Error(`Frontmatter field "${field}" must be "true" or "false", got "${unquoted}".`);
}

function parseStatus(value: string | string[] | undefined): TaskStatus {
  if (typeof value !== 'string') {
    throw new Error('Frontmatter field "status" is required.');
  }
  const unquoted = unquoteYamlString(value);
  const lower = unquoted.toLowerCase();
  if (lower === 'todo' || lower === 'done') {
    return lower;
  }
  throw new Error(`Frontmatter field "status" must be "todo" or "done", got "${unquoted}".`);
}

/**
 * Parses a Checkpoint v1 Markdown task file into a validated TaskNode.
 */
export function parseTaskMarkdown(markdown: string): TaskNode {
  const cleanMarkdown = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const match = cleanMarkdown.match(
    /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/,
  );
  if (!match) {
    throw new Error('Markdown content is missing valid YAML frontmatter delimited by "---".');
  }

  const yamlText = match[1] ?? '';
  const body = (match[2] ?? '').replace(/^\r?\n/, '');
  const { fields, extraLines } = parseYamlBlock(yamlText);

  if (typeof fields.id !== 'string' || unquoteYamlString(fields.id).length === 0) {
    throw new Error('Frontmatter field "id" is required.');
  }
  if (typeof fields.title !== 'string' || unquoteYamlString(fields.title).length === 0) {
    throw new Error('Frontmatter field "title" is required.');
  }

  const id = unquoteYamlString(fields.id);
  const title = unquoteYamlString(fields.title);
  const status = parseStatus(fields.status);
  const anchored =
    fields.anchored === undefined ? false : parseBoolean(fields.anchored, 'anchored');

  const due = parseOptionalIsoTimestampField(fields.due, 'due', true);
  if (anchored && !due) {
    throw new Error(`Frontmatter field "due" is required when "anchored" is true (task "${id}").`);
  }
  const completedAt = parseOptionalIsoTimestampField(fields.completedAt, 'completedAt', true);

  let duration = DEFAULT_DURATION_MINUTES;
  if (typeof fields.duration === 'string' && fields.duration.length > 0) {
    const rawDuration = unquoteYamlString(fields.duration).trim();
    const lowerDuration = rawDuration.toLowerCase();
    if (rawDuration.length > 0 && lowerDuration !== 'null' && lowerDuration !== '~') {
      const parsedDuration = Number(rawDuration);
      if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
        throw new Error(`Frontmatter field "duration" must be a non-negative number (>= 0), got "${fields.duration}".`);
      }
      duration = parsedDuration;
    }
  }

  const bodyLinks = extractWikilinks(body);
  const frontmatterLinks = Array.isArray(fields.links) ? deduplicate(fields.links) : [];
  const links = deduplicate([...bodyLinks, ...frontmatterLinks]);

  const node: TaskNode = {
    id,
    title,
    status,
    anchored,
    duration,
    links,
    body,
  };

  if (due !== undefined) {
    node.due = due;
  }

  if (completedAt !== undefined) {
    node.completedAt = completedAt;
  }

  if (extraLines.length > 0) {
    node.extraFrontmatter = extraLines;
  }

  return node;
}

export interface ParseSemiPreparedTaskOptions {
  readonly fallbackTitle: string;
  readonly allocateId: (title: string) => string;
  /**
   * Optional preferred ID (such as the existing filename stem when adopting a semi-prepared
   * `.md` file already inside `tasksFolder` that has no YAML `id:`), keeping Obsidian
   * wikilinks and `toFilename(id)` aligned under production timestamped ID generators.
   */
  readonly preferredId?: string;
  readonly defaultStatus?: TaskStatus;
  readonly defaultDurationMinutes?: number;
}

/**
 * Parses either a full Checkpoint v1 task Markdown file or a random/semi-prepared
 * Markdown file (missing frontmatter or missing `id`/`title`/`status`) into a valid TaskNode,
 * preserving its body, heading/title, wikilinks, and any existing YAML frontmatter properties.
 */
export function parseSemiPreparedTaskMarkdown(
  markdown: string,
  options: ParseSemiPreparedTaskOptions,
): { readonly task: TaskNode; readonly upgraded: boolean } {
  try {
    const task = parseTaskMarkdown(markdown);
    return { task, upgraded: false };
  } catch {
    // Fall through to semi-prepared adoption
  }

  const cleanMarkdown = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const match = cleanMarkdown.match(
    /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/,
  );

  let fields: Record<string, string | string[]> = {};
  let extraLines: string[] = [];
  let rawBody = cleanMarkdown.replace(/^\r?\n/, '');

  if (match) {
    rawBody = (match[2] ?? '').replace(/^\r?\n/, '');
    if (match[1] !== undefined) {
      try {
        const parsedYaml = parseYamlBlock(match[1]);
        fields = parsedYaml.fields;
        extraLines = parsedYaml.extraLines;
      } catch {
        fields = {};
        extraLines = [];
      }
    }
  }

  let title = '';
  if (typeof fields.title === 'string') {
    title = unquoteYamlString(fields.title).trim();
  }
  if (title.length === 0) {
    const headingMatch = rawBody.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
    if (headingMatch?.[1]) {
      title = headingMatch[1].trim();
    }
  }
  if (title.length === 0) {
    title = options.fallbackTitle.trim() || 'Untitled';
  }

  let id = '';
  if (typeof fields.id === 'string') {
    const candidate = unquoteYamlString(fields.id).trim();
    if (isSafeManagedTaskId(candidate)) {
      id = candidate;
    }
  }
  if (id.length === 0 && options.preferredId) {
    const candidate = options.preferredId.trim();
    if (isSafeManagedTaskId(candidate)) {
      id = candidate;
    }
  }
  if (id.length === 0) {
    id = options.allocateId(title);
  }

  let status: TaskStatus = options.defaultStatus ?? 'todo';
  try {
    if (fields.status !== undefined) {
      status = parseStatus(fields.status);
    }
  } catch {
    status = options.defaultStatus ?? 'todo';
  }

  let duration =
    options.defaultDurationMinutes !== undefined &&
    Number.isFinite(options.defaultDurationMinutes) &&
    options.defaultDurationMinutes >= 0
      ? Math.round(options.defaultDurationMinutes)
      : DEFAULT_DURATION_MINUTES;
  if (typeof fields.duration === 'string' && fields.duration.length > 0) {
    const rawDuration = unquoteYamlString(fields.duration).trim();
    const lowerDuration = rawDuration.toLowerCase();
    if (rawDuration.length > 0 && lowerDuration !== 'null' && lowerDuration !== '~') {
      const parsedDuration = Number(rawDuration);
      if (Number.isFinite(parsedDuration) && parsedDuration >= 0) {
        duration = Math.round(parsedDuration);
      }
    }
  }

  let anchored = false;
  let due: string | undefined;
  try {
    if (fields.anchored !== undefined) {
      anchored = parseBoolean(fields.anchored, 'anchored');
    }
    due = parseOptionalIsoTimestampField(fields.due, 'due', false);
    if (anchored && !due) {
      anchored = false;
    }
  } catch {
    anchored = false;
    due = undefined;
  }
  const completedAt = parseOptionalIsoTimestampField(fields.completedAt, 'completedAt', false);

  const body = rawBody.trim().length > 0 ? rawBody : `# ${title}\n`;
  const bodyLinks = extractWikilinks(body);
  const frontmatterLinks = Array.isArray(fields.links) ? deduplicate(fields.links) : [];
  const links = deduplicate([...bodyLinks, ...frontmatterLinks]);

  const node: TaskNode = {
    id,
    title,
    status,
    anchored,
    duration,
    links,
    body,
  };
  if (due !== undefined) {
    node.due = due;
  }

  if (completedAt !== undefined) {
    node.completedAt = completedAt;
  }
  if (extraLines.length > 0) {
    node.extraFrontmatter = extraLines;
  }
  return { task: node, upgraded: true };
}

function escapeYamlString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

/**
 * Serializes a TaskNode into strict Checkpoint v1 Markdown with YAML frontmatter.
 */
export function serializeTaskMarkdown(task: TaskNode): string {
  if (task.anchored && !task.due) {
    throw new Error(`Cannot serialize anchored task "${task.id}" without a "due" timestamp.`);
  }
  if (task.status !== 'todo' && task.status !== 'done') {
    throw new Error(`Invalid status "${String(task.status)}" on task "${task.id}".`);
  }

  const body = task.body !== undefined && task.body.length > 0 ? task.body : `# ${task.title}\n`;
  const bodyLinks = extractWikilinks(body);
  const rawLinks =
    task.body === undefined
      ? task.links.length > 0
        ? task.links
        : bodyLinks
      : task.links;
  const effectiveLinks = deduplicate(rawLinks).filter((link) => link !== task.id);

  const lines: string[] = [
    '---',
    `id: "${escapeYamlString(task.id)}"`,
    `title: "${escapeYamlString(task.title)}"`,
    `status: ${task.status}`,
    `anchored: ${task.anchored}`,
  ];

  if (task.due !== undefined) {
    lines.push(`due: "${escapeYamlString(task.due)}"`);
  }

  if (task.completedAt !== undefined) {
    lines.push(`completedAt: "${escapeYamlString(task.completedAt)}"`);
  }

  lines.push(`duration: ${task.duration}`);

  if (effectiveLinks.length === 0) {
    lines.push('links: []');
  } else {
    const serializedItems = effectiveLinks.map((link) => `"${escapeYamlString(link)}"`).join(', ');
    lines.push(`links: [${serializedItems}]`);
  }

  if (task.extraFrontmatter && task.extraFrontmatter.length > 0) {
    lines.push(...task.extraFrontmatter);
  }

  lines.push('---', '', body);
  return lines.join('\n');
}
