import { AGENDA_HISTORY_FILENAME } from './agenda-history.js';
import type { WorkflowPhase } from './state.js';
import type { ExternalTaskMeta, WorkspaceMeta } from './ports.js';
import { isValidIsoTimestamp } from './time.js';

export const WORKSPACE_META_FILENAME = 'stream-and-stones.md';
export const LEGACY_WORKSPACE_META_FILENAME = '.stream-and-stones.json';
export const WORKSPACE_META_FRONTMATTER_TYPE = 'stream-and-stones-workspace';

/**
 * Returns true when `pathOrName` resolves to a reserved internal workspace metadata or audit
 * filename (`stream-and-stones.md`, `.stream-and-stones.json`, or `agenda-history.md`),
 * including bare stems before `.md` extension normalization (e.g. `"stream-and-stones"`).
 */
export function isReservedWorkspaceFilename(pathOrName: string): boolean {
  if (typeof pathOrName !== 'string') {
    return false;
  }
  const normalized = pathOrName.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalized.length === 0) {
    return false;
  }
  const basename = (normalized.split('/').pop() ?? '').trim().toLowerCase();
  if (basename.length === 0) {
    return false;
  }
  if (
    basename === WORKSPACE_META_FILENAME ||
    basename === LEGACY_WORKSPACE_META_FILENAME ||
    basename === AGENDA_HISTORY_FILENAME
  ) {
    return true;
  }
  const withMd =
    basename.endsWith('.md') || basename.endsWith('.json') ? basename : `${basename}.md`;
  return withMd === WORKSPACE_META_FILENAME || withMd === AGENDA_HISTORY_FILENAME;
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

function normalizeFrontmatterLink(raw: string): string {
  const unquoted = unquoteScalar(raw).trim();
  const inner =
    unquoted.startsWith('[[') && unquoted.endsWith(']]') ? unquoted.slice(2, -2) : unquoted;
  const withoutAlias = inner.split('|')[0] ?? '';
  return (withoutAlias.split('#')[0] ?? '').trim();
}

function isValidPhase(value: unknown): value is WorkflowPhase {
  return value === 'dump' || value === 'triage' || value === 'agenda';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Parses legacy JSON workspace metadata (`.stream-and-stones.json`).
 */
export function parseLegacyWorkspaceMetaJson(raw: string): WorkspaceMeta | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return null;
    }
    const phase = parsed.phase;
    if (phase !== 'dump' && phase !== 'triage' && phase !== 'agenda') {
      return null;
    }
    if (
      !isStringArray(parsed.triageQueue) ||
      !isStringArray(parsed.nowOrder) ||
      !isStringArray(parsed.laterOrder)
    ) {
      return null;
    }
    return {
      version: 1,
      phase,
      triageQueue: [...parsed.triageQueue],
      nowOrder: [...parsed.nowOrder],
      laterOrder: [...parsed.laterOrder],
    };
  } catch {
    return null;
  }
}

/**
 * Serializes workspace ordering and active phase into a plain, human-readable
 * non-dot Markdown note (`stream-and-stones.md`).
 */
export function serializeWorkspaceMetaMarkdown(meta: WorkspaceMeta): string {
  const lines: string[] = [
    '---',
    `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
    'version: 1',
    `phase: "${meta.phase}"`,
    '---',
    '',
    '# Stream & Stones Workspace',
    '',
    '## Now',
  ];

  for (const id of meta.nowOrder) {
    lines.push(`- [[${id}]]`);
  }

  lines.push('', '## Triage');
  for (const id of meta.triageQueue) {
    lines.push(`- [[${id}]]`);
  }

  lines.push('', '## Later');
  for (const id of meta.laterOrder) {
    lines.push(`- [[${id}]]`);
  }

  if (meta.externalTasks && meta.externalTasks.length > 0) {
    lines.push('', '## External');
    for (const ext of meta.externalTasks) {
      const payload: Record<string, unknown> = {
        externalPath: ext.externalPath,
        title: ext.title,
        status: ext.status,
        duration: ext.duration,
        anchored: ext.anchored,
      };
      if (ext.due !== undefined) {
        payload.due = ext.due;
      }
      if (ext.status === 'done' && ext.completedAt !== undefined) {
        payload.completedAt = ext.completedAt;
      }
      lines.push(`- \`${ext.id}\`: ${JSON.stringify(payload)}`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Returns true if the Markdown content represents the workspace state note
 * (`stream-and-stones.md`), allowing task loaders to skip it cleanly without
 * emitting malformed-task warnings.
 */
export function isWorkspaceMetaMarkdown(markdown: string): boolean {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const match = clean.match(
    /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))/,
  );
  if (!match || match[1] === undefined) {
    return false;
  }
  const fm = match[1];
  for (const line of fm.split(/\r?\n/)) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    if (key === 'type') {
      const val = unquoteScalar(line.slice(colonIdx + 1).trim());
      return val === WORKSPACE_META_FRONTMATTER_TYPE;
    }
  }
  return false;
}

function extractSectionListItems(sectionText: string): string[] {
  const items: string[] = [];
  const lines = sectionText.split(/\r?\n/);
  for (const line of lines) {
    const listMatch = line.match(/^[ \t]*-[ \t]+(.*)$/);
    if (!listMatch) {
      continue;
    }
    const rawItem = listMatch[1]!.trim();
    const linkMatch = rawItem.match(/\[\[([^\]]+)\]\]/);
    let resolved = linkMatch ? linkMatch[1]!.trim() : rawItem;
    if (resolved.includes('|')) {
      resolved = resolved.split('|')[0]!.trim();
    }
    if (resolved.includes('#')) {
      resolved = resolved.split('#')[0]!.trim();
    }
    resolved = unquoteScalar(resolved).trim();
    if (resolved.length > 0 && !items.includes(resolved)) {
      items.push(resolved);
    }
  }
  return items;
}

function extractExternalTasksSection(sectionText: string): ExternalTaskMeta[] {
  const result: ExternalTaskMeta[] = [];
  const seen = new Set<string>();
  for (const line of sectionText.split(/\r?\n/)) {
    const match = line.match(/^[ \t]*-[ \t]+`([^`]+)`:[ \t]*(\{.*\})[ \t]*$/);
    if (!match) {
      continue;
    }
    const id = match[1]!.trim();
    if (!id || seen.has(id)) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(match[2]!);
      if (!isRecord(parsed)) continue;
      const externalPath = typeof parsed.externalPath === 'string' ? parsed.externalPath.trim() : '';
      const title = typeof parsed.title === 'string' ? parsed.title : externalPath;
      const status = parsed.status === 'done' ? 'done' : 'todo';
      const duration = typeof parsed.duration === 'number' && Number.isFinite(parsed.duration)
        ? Math.max(0, Math.round(parsed.duration))
        : 30;
      const rawDue = typeof parsed.due === 'string' ? parsed.due.trim() : '';
      const validDue = rawDue && isValidIsoTimestamp(rawDue) ? rawDue : undefined;
      const anchored = Boolean(parsed.anchored && validDue);
      const rawCompletedAt =
        status === 'done' && typeof parsed.completedAt === 'string' ? parsed.completedAt.trim() : '';
      const validCompletedAt =
        rawCompletedAt && isValidIsoTimestamp(rawCompletedAt) ? rawCompletedAt : undefined;
      if (!externalPath) continue;
      seen.add(id);
      result.push({
        id,
        externalPath,
        title,
        status,
        duration,
        anchored,
        ...(validDue ? { due: validDue } : {}),
        ...(validCompletedAt ? { completedAt: validCompletedAt } : {}),
      });
    } catch {
      // Ignore malformed external entry lines
    }
  }
  return result;
}

/**
 * Parses a plain Markdown workspace state note (`stream-and-stones.md`).
 */
export function parseWorkspaceMetaMarkdown(markdown: string): WorkspaceMeta | null {
  const clean = markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  const fmMatch = clean.match(
    /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/,
  );
  if (!fmMatch || fmMatch[1] === undefined) {
    return null;
  }

  const fm = fmMatch[1];
  const body = fmMatch[2] ?? '';

  let type: string | null = null;
  let phase: WorkflowPhase = 'dump';
  const fmLists: Record<string, string[]> = {
    nowOrder: [],
    triageQueue: [],
    laterOrder: [],
  };
  let currentFmListKey: string | null = null;

  for (const rawLine of fm.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      if (trimmed.length === 0) {
        currentFmListKey = null;
      }
      continue;
    }

    if (currentFmListKey && /^\s*-(?:\s+.*)?$/.test(rawLine)) {
      const item = normalizeFrontmatterLink(rawLine.replace(/^\s*-(?:\s+|$)/, ''));
      if (item.length > 0 && !fmLists[currentFmListKey]!.includes(item)) {
        fmLists[currentFmListKey]!.push(item);
      }
      continue;
    }

    if (/^[ \t]+/.test(rawLine)) {
      continue;
    }

    currentFmListKey = null;
    const colonIdx = rawLine.indexOf(':');
    if (colonIdx === -1) {
      continue;
    }

    const key = rawLine.slice(0, colonIdx).trim();
    const rawVal = rawLine.slice(colonIdx + 1).trim();

    if (key === 'type') {
      type = unquoteScalar(rawVal);
    } else if (key === 'phase') {
      const parsedPhase = unquoteScalar(rawVal);
      if (isValidPhase(parsedPhase)) {
        phase = parsedPhase;
      }
    } else if (key === 'nowOrder' || key === 'triageQueue' || key === 'laterOrder') {
      if (rawVal === '') {
        currentFmListKey = key;
      } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        const inner = rawVal.slice(1, -1).trim();
        if (inner.length > 0) {
          for (const part of inner.split(',')) {
            const normalized = normalizeFrontmatterLink(part);
            if (normalized.length > 0 && !fmLists[key]!.includes(normalized)) {
              fmLists[key]!.push(normalized);
            }
          }
        }
      }
    }
  }

  if (type !== WORKSPACE_META_FRONTMATTER_TYPE) {
    return null;
  }

  // Parse markdown body sections: ## Now, ## Triage, ## Later
  const sectionHeaders = [...body.matchAll(/^[ \t]*##[ \t]+([A-Za-z0-9_-]+)[ \t]*$/gim)];
  const sections: Record<string, string> = {};

  for (let i = 0; i < sectionHeaders.length; i++) {
    const headerMatch = sectionHeaders[i]!;
    const headerName = headerMatch[1]!.toLowerCase();
    const startIndex = headerMatch.index! + headerMatch[0].length;
    const endIndex =
      i + 1 < sectionHeaders.length ? sectionHeaders[i + 1]!.index! : body.length;
    sections[headerName] = body.slice(startIndex, endIndex);
  }

  const nowOrder =
    'now' in sections
      ? extractSectionListItems(sections['now']!)
      : (fmLists['nowOrder'] ?? []);
  const triageQueue =
    'triage' in sections
      ? extractSectionListItems(sections['triage']!)
      : (fmLists['triageQueue'] ?? []);
  const laterOrder =
    'later' in sections
      ? extractSectionListItems(sections['later']!)
      : (fmLists['laterOrder'] ?? []);
  const externalTasks =
    'external' in sections ? extractExternalTasksSection(sections['external']!) : [];

  return {
    version: 1,
    phase,
    nowOrder,
    triageQueue,
    laterOrder,
    ...(externalTasks.length > 0 ? { externalTasks } : {}),
  };
}
