import { DEFAULT_DURATION_MINUTES, type TaskNode, type TaskStatus } from './types.js';

const WIKILINK_REGEX = /\[\[([^[\]]+)\]\]/g;

/**
 * Extracts a deduplicated list of wikilink targets from a Markdown body.
 * Supports `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, and `[[target#heading|alias]]`.
 */
export function extractWikilinks(markdownBody: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];

  for (const match of markdownBody.matchAll(WIKILINK_REGEX)) {
    const raw = match[1];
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

  return links;
}

function deduplicate(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function unquoteYamlString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function stripInlineComment(raw: string): string {
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === '"' && !inSingle && raw[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '#' && !inDouble && !inSingle) {
      if (i === 0 || raw[i - 1] === ' ' || raw[i - 1] === '\t') {
        return raw.slice(0, i).trim();
      }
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
    if (ch === '"' && !inSingle && inner[i - 1] !== '\\') {
      inDouble = !inDouble;
      current += ch;
    } else if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === ',' && !inDouble && !inSingle) {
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

function parseYamlBlock(yamlText: string): Record<string, string | string[]> {
  const lines = yamlText.split(/\r?\n/);
  const result: Record<string, string | string[]> = {};
  let currentListKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }

    if (currentListKey !== null && /^\s*-\s+/.test(rawLine)) {
      const itemText = stripInlineComment(rawLine.replace(/^\s*-\s+/, ''));
      const list = result[currentListKey];
      if (Array.isArray(list)) {
        list.push(unquoteYamlString(itemText));
      }
      continue;
    }

    currentListKey = null;
    const colonIdx = rawLine.indexOf(':');
    if (colonIdx === -1) {
      throw new Error(`Invalid YAML frontmatter line: "${rawLine}"`);
    }

    const key = rawLine.slice(0, colonIdx).trim();
    const rawValue = stripInlineComment(rawLine.slice(colonIdx + 1));

    if (rawValue === '') {
      result[key] = [];
      currentListKey = key;
    } else if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      result[key] = parseInlineArray(rawValue);
    } else {
      result[key] = rawValue;
    }
  }

  return result;
}

function parseBoolean(value: string | string[] | undefined, field: string): boolean {
  if (typeof value !== 'string') {
    throw new Error(`Frontmatter field "${field}" must be a boolean.`);
  }
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  throw new Error(`Frontmatter field "${field}" must be "true" or "false", got "${value}".`);
}

function parseStatus(value: string | string[] | undefined): TaskStatus {
  if (typeof value !== 'string') {
    throw new Error('Frontmatter field "status" is required.');
  }
  const unquoted = unquoteYamlString(value);
  if (unquoted === 'todo' || unquoted === 'done') {
    return unquoted;
  }
  throw new Error(`Frontmatter field "status" must be "todo" or "done", got "${unquoted}".`);
}

/**
 * Parses a Checkpoint v1 Markdown task file into a validated TaskNode.
 */
export function parseTaskMarkdown(markdown: string): TaskNode {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match) {
    throw new Error('Markdown content is missing valid YAML frontmatter delimited by "---".');
  }

  const yamlText = match[1]!;
  const body = (match[2] ?? '').replace(/^\r?\n/, '');
  const fields = parseYamlBlock(yamlText);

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

  let due: string | undefined;
  if (typeof fields.due === 'string' && fields.due.length > 0 && fields.due !== 'null') {
    due = unquoteYamlString(fields.due);
    if (Number.isNaN(Date.parse(due))) {
      throw new Error(`Frontmatter field "due" is not a valid ISO timestamp: "${due}".`);
    }
  }
  if (anchored && !due) {
    throw new Error(`Frontmatter field "due" is required when "anchored" is true (task "${id}").`);
  }

  let duration = DEFAULT_DURATION_MINUTES;
  if (typeof fields.duration === 'string' && fields.duration.length > 0) {
    const parsedDuration = Number(fields.duration);
    if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
      throw new Error(`Frontmatter field "duration" must be a non-negative number, got "${fields.duration}".`);
    }
    duration = parsedDuration;
  }

  const bodyLinks = extractWikilinks(body);
  const frontmatterLinks = Array.isArray(fields.links) ? deduplicate(fields.links) : [];
  const links = bodyLinks.length > 0 ? bodyLinks : frontmatterLinks;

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

  return node;
}

function escapeYamlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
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
  const effectiveLinks = bodyLinks.length > 0 ? bodyLinks : deduplicate(task.links);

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

  lines.push(`duration: ${task.duration}`);

  if (effectiveLinks.length === 0) {
    lines.push('links: []');
  } else {
    const serializedItems = effectiveLinks.map((link) => `"${escapeYamlString(link)}"`).join(', ');
    lines.push(`links: [${serializedItems}]`);
  }

  lines.push('---', '', body);
  return lines.join('\n');
}
