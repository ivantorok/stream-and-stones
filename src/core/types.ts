import { getDateParts, type TimeFormatOptions } from './time.js';

export type TaskStatus = 'todo' | 'done';

export interface TaskNode {
  id: string;
  title: string;
  status: TaskStatus;
  anchored: boolean;
  due?: string;
  /** ISO timestamp recorded when the task was marked `done`; cleared when reopened to `todo`. */
  completedAt?: string;
  duration: number;
  links: string[];
  body?: string;
  /**
   * Preserved raw YAML frontmatter lines for non-core Obsidian properties
   * (e.g. tags, aliases, project, nested metadata) so round-trip edits never drop them.
   */
  extraFrontmatter?: string[];
  /**
   * Vault-relative path for read-only external Markdown notes referenced in `stream-and-stones.md`
   * without creating proxy files or mutating the target `.md` file.
   */
  externalPath?: string;
  /**
   * True when this task is a read-only external Vault note pointer whose target file must never be written.
   */
  readOnly?: boolean;
}

/**
 * Returns true if the task is a read-only external note reference (never written to its target `.md` file).
 */
export function isExternalTask(task: Pick<TaskNode, 'externalPath' | 'readOnly'>): boolean {
  return Boolean(task.readOnly || task.externalPath !== undefined);
}

/**
 * Normalizes a Vault-relative external note path (forward slashes, trimmed, no leading `/`).
 */
export function normalizeExternalNotePath(externalPath: string): string {
  return externalPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Returns the wikilink target path (without leading `/` or `.md`) for a read-only external Vault note,
 * or `undefined` if not an external note or if the path contains wikilink-unsafe characters.
 */
export function getExternalNoteLinkTarget(
  task: Pick<TaskNode, 'externalPath' | 'readOnly'>,
): string | undefined {
  if (!isExternalTask(task) || !task.externalPath) {
    return undefined;
  }
  const clean = normalizeExternalNotePath(task.externalPath).replace(/\.md$/i, '');
  if (!clean || /[|\[\]#\r\n]/.test(clean)) {
    return undefined;
  }
  return clean;
}

/**
 * Returns the canonical wikilink target for referencing `task` inside parent notes and exports:
 * Vault-relative external note path when safe, falling back to `task.id`.
 */
export function getTaskLinkTarget(
  task: Pick<TaskNode, 'id' | 'externalPath' | 'readOnly'>,
): string {
  return getExternalNoteLinkTarget(task) ?? task.id;
}

/**
 * Computes a deterministic, wikilink-safe opaque task ID (`ext-<hash>-<slug>`) for an external Vault path.
 * Avoids raw `#`, `|`, `[`, `]` characters from filenames inside `stream-and-stones.md` wikilinks.
 */
export function buildExternalTaskId(externalPath: string): string {
  const normalized = externalPath.replace(/\\/g, '/').replace(/^[\s/]+/, '').trimEnd();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const hashHex = hash.toString(16).padStart(8, '0');
  const baseName = normalized.split('/').pop()?.replace(/\.md$/i, '') ?? 'note';
  const slug = sanitizeSlug(baseName) || 'note';
  return `ext-${hashHex}-${slug}`;
}

export function cloneTaskNode(task: TaskNode): TaskNode {
  const cloned: TaskNode = {
    ...task,
    links: [...task.links],
  };
  if (task.extraFrontmatter && task.extraFrontmatter.length > 0) {
    cloned.extraFrontmatter = [...task.extraFrontmatter];
  } else {
    delete cloned.extraFrontmatter;
  }
  return cloned;
}

export interface TaskSlot {
  kind: 'task';
  task: TaskNode;
  start: Date;
  end: Date;
  durationMinutes: number;
  anchored: boolean;
  linkedTodoCount?: number;
}

export interface GhostSlot {
  kind: 'ghost';
  start: Date;
  end: Date;
  durationMinutes: number;
  /**
   * The liquid task ID that jumped over the stone creating this gap,
   * or undefined if this gap precedes a trailing stone with no following liquid task.
   */
  beforeLiquidTaskId?: string;
  /**
   * The anchored stone task ID immediately following this Ghost gap.
   */
  beforeStoneTaskId: string;
}

export type TimelineSlot = TaskSlot | GhostSlot;

export const DEFAULT_DURATION_MINUTES = 30;

/**
 * Discrete UX stepping scale (in minutes):
 * 0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50 min, then 1, 1.5, 2, 3, 4, 5 hours.
 * Beyond the last step, stepping continues in 60-minute (1-hour) increments
 * up to 24 hours (1440 min).
 */
export const DURATION_STEPS_MINUTES = [
  0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50, 60, 90, 120, 180, 240, 300,
] as const;

/** Increment used for stepping beyond the last discrete step (60 min = 1 hour). */
const DURATION_OVERFLOW_STEP = 60;

/** Maximum duration in minutes (24 hours). */
const MAX_DURATION_MINUTES = 1440;

export function stepDurationUp(currentMinutes: number): number {
  if (Number.isNaN(currentMinutes)) {
    return DURATION_STEPS_MINUTES[0]!;
  }
  for (const step of DURATION_STEPS_MINUTES) {
    if (step > currentMinutes) {
      return step;
    }
  }
  // Beyond the discrete scale: advance in 60-minute increments, capped at 24h.
  const last = DURATION_STEPS_MINUTES[DURATION_STEPS_MINUTES.length - 1]!;
  const next =
    currentMinutes >= last
      ? currentMinutes + DURATION_OVERFLOW_STEP
      : last + DURATION_OVERFLOW_STEP;
  return Math.min(next, MAX_DURATION_MINUTES);
}

export function stepDurationDown(currentMinutes: number): number {
  if (Number.isNaN(currentMinutes)) {
    return DURATION_STEPS_MINUTES[0]!;
  }
  const last = DURATION_STEPS_MINUTES[DURATION_STEPS_MINUTES.length - 1]!;
  // Beyond the discrete scale: descend in 60-minute increments back to the last step.
  if (currentMinutes > last + DURATION_OVERFLOW_STEP) {
    return Math.min(currentMinutes - DURATION_OVERFLOW_STEP, MAX_DURATION_MINUTES);
  }
  for (let i = DURATION_STEPS_MINUTES.length - 1; i >= 0; i--) {
    const step = DURATION_STEPS_MINUTES[i]!;
    if (step < currentMinutes) {
      return step;
    }
  }
  return DURATION_STEPS_MINUTES[0]!;
}

const SLUG_MAX_LENGTH = 60;
const RANDOM_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Produces a filesystem- and Obsidian-fuzzy-search-friendly ASCII slug.
 */
export function sanitizeSlug(rawText: string): string {
  const normalized = rawText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');

  return normalized.length > 0 ? normalized : 'untitled';
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function generateRandomSuffix(
  length = 4,
  randomFn: () => number = Math.random,
): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(randomFn() * RANDOM_ALPHABET.length) % RANDOM_ALPHABET.length;
    result += RANDOM_ALPHABET[idx]!;
  }
  return result;
}

/**
 * Generates a deterministic task ID:
 * YYYY-MM-DD-HHmm-abcd-[sanitized-text]
 */
export function generateTaskId(
  rawText: string,
  timestamp: Date,
  suffix?: string,
  timeOptions?: TimeFormatOptions,
): string {
  const parts = getDateParts(timestamp, timeOptions);
  const yyyy = String(parts.year);
  const mm = pad2(parts.month);
  const dd = pad2(parts.day);
  const hh = pad2(parts.hours);
  const min = pad2(parts.minutes);
  const code = suffix ?? generateRandomSuffix(4);
  const slug = sanitizeSlug(rawText);
  return `${yyyy}-${mm}-${dd}-${hh}${min}-${code}-${slug}`;
}

const RESERVED_MANAGED_FILENAMES = new Set([
  'stream-and-stones.md',
  '.stream-and-stones.json',
  'agenda-history.md',
]);

/**
 * Returns true when `id` is safe to persist as a flat `<id>.md` file inside `tasksFolder`
 * (no path separators, leading dot, control chars, wikilink delimiters, or reserved workspace filenames).
 */
export function isSafeManagedTaskId(id: string): boolean {
  if (typeof id !== 'string') {
    return false;
  }
  const trimmed = id.trim();
  if (trimmed.length === 0 || trimmed !== id) {
    return false;
  }
  if (trimmed.startsWith('.') || /[/\\\x00-\x1f\x7f[\]|#]/.test(trimmed)) {
    return false;
  }
  return !RESERVED_MANAGED_FILENAMES.has(toFilename(trimmed).toLowerCase());
}

export function toFilename(taskId: string): string {
  return taskId.endsWith('.md') ? taskId : `${taskId}.md`;
}

export function normalizeDuration(duration: number | undefined): number {
  if (duration === undefined || !Number.isFinite(duration) || duration < 0) {
    return DEFAULT_DURATION_MINUTES;
  }
  return duration;
}
