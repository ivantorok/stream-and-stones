import { buildTaskLinkIndex, resolveLinkedTask, toTaskMap } from './graph.js';
import {
  digestMarkdownForTasks,
  exportAgendaMarkdown as buildAgendaExportMarkdown,
  getDirectLinkedTaskIds,
  isAgendaExportMarkdown,
  type DigestMarkdownResult,
  type ExportAgendaOptions,
  type ExtractSingleLayerOptions,
  type SemiPreparedFileInput,
  type SingleLayerLinkResult,
} from './list-file.js';
import {
  extractWikilinks,
  findWikilinks,
  parseSemiPreparedTaskMarkdown,
  parseTaskMarkdown,
  replaceWikilinks,
  sanitizeWikilinkAlias,
  serializeTaskMarkdown,
} from './parser.js';
import {
  areTasksEqual,
  extractWorkspaceMeta,
  reconcileEngineState,
  type WorkspaceMeta,
} from './ports.js';
import {
  DEFAULT_TIME_ZONE,
  formatLocalIsoDateTime,
  isValidTimeZone,
  parseTimestampInTimeZone,
  type TimeFormatOptions,
  type TimeZoneId,
} from './time.js';
import { calculateTimeline } from './timeline.js';
import {
  cloneTaskNode,
  DEFAULT_DURATION_MINUTES,
  generateTaskId,
  stepDurationDown,
  stepDurationUp,
  type GhostSlot,
  type TaskNode,
  type TimelineSlot,
} from './types.js';
import { isWorkspaceMetaMarkdown } from './workspace-meta-file.js';

export const DEFAULT_MAX_HISTORY_SIZE = 100;

export type WorkflowPhase = 'dump' | 'triage' | 'agenda';

/**
 * Target location for contextual quick-add insertion (`a`):
 * - `triage-next`: immediately after the active Triage card (next in line, or index 0 if empty)
 * - `triage-end`: end of the Triage queue (Phase 1 Brain Dump default)
 * - `now-after`: directly below `afterTaskId` (or immediately before `beforeTaskId`, or end of `nowOrder`)
 * - `later-after`: directly below `afterTaskId` (or end of `laterOrder`)
 */
export type QuickAddPlacement =
  | { readonly target: 'triage-next' }
  | { readonly target: 'triage-end' }
  | {
      readonly target: 'now-after';
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
    }
  | { readonly target: 'later-after'; readonly afterTaskId?: string | null };

export interface EngineState {
  readonly phase: WorkflowPhase;
  readonly tasks: Readonly<Record<string, TaskNode>>;
  /** IDs freshly captured in Phase 1 awaiting Triage swipe decisions. */
  readonly triageQueue: readonly string[];
  /** Ordered IDs committed to "Now" (Phase 3 Agenda). */
  readonly nowOrder: readonly string[];
  /** Ordered IDs deferred to "Later". */
  readonly laterOrder: readonly string[];
}

export interface CoreStateMachineOptions {
  initialState?: EngineState;
  idGenerator?: (title: string, timestamp: Date) => string;
  /** Maximum number of Undo snapshots retained in memory (defaults to 100). */
  maxHistorySize?: number;
  /** Default duration (minutes, 1..1440) for newly created tasks (defaults to 30). */
  defaultDurationMinutes?: number;
  /** Timezone identifier (`'local'` or any IANA zone) used for task IDs, Stone anchors, and timelines. */
  timeZone?: TimeZoneId;
}

export interface LoadFromLinkFileOptions extends ExtractSingleLayerOptions {
  /** Optional map of pre-read semi-prepared `.md` files to adopt when referenced by wikilinks. */
  readonly semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput>;
  /** Timestamp used when allocating IDs for newly materialized tasks from plain `- [ ]` todos or uncreated links. */
  readonly timestamp?: Date;
}

export interface DigestSubAgendaOptions {
  /** Optional fresh Markdown content read from disk/Vault for `parentTaskId`. */
  readonly freshMarkdown?: string;
  /** Optional map of pre-read semi-prepared `.md` files to adopt when referenced by wikilinks. */
  readonly semiPreparedFiles?: ReadonlyMap<string, SemiPreparedFileInput>;
  /** Timestamp used when allocating IDs for newly materialized child tasks. */
  readonly timestamp?: Date;
}

export interface DigestSubAgendaResult {
  readonly parentTaskId: string;
  readonly taskIds: readonly string[];
  readonly createdTaskIds: readonly string[];
  readonly adoptedTaskPaths: Readonly<Record<string, string>>;
  readonly changed: boolean;
  /**
   * True when `freshMarkdown` already reflected external edits on disk with zero
   * digestion mutations (reconciled via `syncExternalState` without rewriting disk).
   */
  readonly externalSyncOnly?: boolean;
}

interface MutableEngineState {
  phase: WorkflowPhase;
  tasks: Record<string, TaskNode>;
  triageQueue: string[];
  nowOrder: string[];
  laterOrder: string[];
}

function areStringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  return listA.length === listB.length && listA.every((item, idx) => item === listB[idx]);
}

function areStatesEqual(a: EngineState, b: EngineState): boolean {
  if (
    a.phase !== b.phase ||
    !areStringArraysEqual(a.triageQueue, b.triageQueue) ||
    !areStringArraysEqual(a.nowOrder, b.nowOrder) ||
    !areStringArraysEqual(a.laterOrder, b.laterOrder)
  ) {
    return false;
  }
  const aKeys = Object.keys(a.tasks);
  const bKeys = Object.keys(b.tasks);
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  for (const id of aKeys) {
    const taskA = a.tasks[id];
    const taskB = b.tasks[id];
    if (!taskA || !taskB || !areTasksEqual(taskA, taskB)) {
      return false;
    }
  }
  return true;
}

function cloneStateDeep(state: EngineState): MutableEngineState {
  const clonedTasks: Record<string, TaskNode> = {};
  for (const [id, task] of Object.entries(state.tasks)) {
    clonedTasks[id] = cloneTaskNode(task);
  }
  return {
    phase: state.phase,
    tasks: clonedTasks,
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
  };
}

/**
 * Copy-on-write shallow state clone for internal mutations:
 * unchanged TaskNode objects are shared across history snapshots while
 * only modified TaskNodes are replaced with freshly cloned objects.
 */
function cloneState(state: EngineState): MutableEngineState {
  return {
    phase: state.phase,
    tasks: { ...state.tasks },
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
  };
}

function mergeExternalTaskChange(
  snapTask: TaskNode,
  prevTask: TaskNode,
  incTask: TaskNode,
): TaskNode {
  if (areTasksEqual(snapTask, prevTask)) {
    return cloneTaskNode(incTask);
  }
  const merged = cloneTaskNode(snapTask);

  if (prevTask.title !== incTask.title && snapTask.title === prevTask.title) {
    merged.title = incTask.title;
  }
  if (prevTask.status !== incTask.status && snapTask.status === prevTask.status) {
    merged.status = incTask.status;
  }
  if (prevTask.duration !== incTask.duration && snapTask.duration === prevTask.duration) {
    merged.duration = incTask.duration;
  }
  if (
    (prevTask.anchored !== incTask.anchored || prevTask.due !== incTask.due) &&
    snapTask.anchored === prevTask.anchored &&
    snapTask.due === prevTask.due
  ) {
    merged.anchored = incTask.anchored;
    if (incTask.due !== undefined) {
      merged.due = incTask.due;
    } else {
      delete merged.due;
    }
  }
  if (
    (prevTask.body !== incTask.body || !areStringArraysEqual(prevTask.links, incTask.links)) &&
    snapTask.body === prevTask.body &&
    areStringArraysEqual(snapTask.links, prevTask.links)
  ) {
    if (incTask.body !== undefined) {
      merged.body = incTask.body;
    } else {
      delete merged.body;
    }
    merged.links = [...incTask.links];
  }
  if (
    !areStringArraysEqual(prevTask.extraFrontmatter, incTask.extraFrontmatter) &&
    areStringArraysEqual(snapTask.extraFrontmatter, prevTask.extraFrontmatter)
  ) {
    if (incTask.extraFrontmatter && incTask.extraFrontmatter.length > 0) {
      merged.extraFrontmatter = [...incTask.extraFrontmatter];
    } else {
      delete merged.extraFrontmatter;
    }
  }

  return merged;
}

function rebaseSnapshotAgainstExternal(
  snapshot: EngineState,
  prev: EngineState,
  incoming: EngineState,
): EngineState {
  const tasks: Record<string, TaskNode> = { ...snapshot.tasks };

  const externallyActivatedIds: string[] = [];
  for (const [id, incTask] of Object.entries(incoming.tasks)) {
    const prevTask = prev.tasks[id];
    if (!prevTask) {
      externallyActivatedIds.push(id);
      if (!(id in tasks)) {
        tasks[id] = cloneTaskNode(incTask);
      }
    } else if (!areTasksEqual(prevTask, incTask)) {
      if (prevTask.status !== 'todo' && incTask.status === 'todo') {
        externallyActivatedIds.push(id);
      }
      const snapTask = tasks[id];
      if (snapTask) {
        tasks[id] = mergeExternalTaskChange(snapTask, prevTask, incTask);
      }
    }
  }

  for (const [id, prevTask] of Object.entries(prev.tasks)) {
    if (!(id in incoming.tasks)) {
      const snapTask = tasks[id];
      if (snapTask && areTasksEqual(snapTask, prevTask)) {
        delete tasks[id];
      }
    }
  }

  const keepActive = (id: string): boolean => {
    const task = tasks[id];
    return Boolean(task && task.status === 'todo');
  };
  const keepExists = (id: string): boolean => Boolean(tasks[id]);

  const triageQueue = snapshot.triageQueue.filter(keepActive);
  const nowOrder = snapshot.nowOrder.filter(keepExists);
  const laterOrder = snapshot.laterOrder.filter(keepActive);

  const presentInAnyBucket = new Set<string>([...triageQueue, ...nowOrder, ...laterOrder]);
  for (const id of externallyActivatedIds) {
    const task = tasks[id];
    if (!task || task.status !== 'todo' || presentInAnyBucket.has(id)) {
      continue;
    }
    if (incoming.nowOrder.includes(id)) {
      nowOrder.push(id);
    } else if (incoming.laterOrder.includes(id)) {
      laterOrder.push(id);
    } else if (incoming.triageQueue.includes(id)) {
      triageQueue.push(id);
    }
    presentInAnyBucket.add(id);
  }

  return {
    phase: snapshot.phase,
    tasks,
    triageQueue,
    nowOrder,
    laterOrder,
  };
}

const CHECKBOX_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/;
const LIST_WIKILINK_LINE_REGEX = /^\s*[-*+]\s+(?:\[[ xX]\]\s+)?\[\[/;
const BODY_CODE_FENCE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;

function advanceCodeFenceState(
  line: string,
  state: { char: '`' | '~' | null; len: number },
): boolean {
  const fenceMatch = BODY_CODE_FENCE_REGEX.exec(line);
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

function syncReferencingBodyCheckboxes(
  tasks: Record<string, TaskNode>,
  targetTaskId: string,
): void {
  let allTasksMap: ReadonlyMap<string, TaskNode> | null = null;
  for (const candidate of Object.values(tasks)) {
    if (!candidate.body || candidate.links.length === 0 || !candidate.body.includes('[')) {
      continue;
    }
    if (!allTasksMap) {
      allTasksMap = toTaskMap(Object.values(tasks));
    }
    const referencesTarget = candidate.links.some(
      (rawLink) => resolveLinkedTask(rawLink, allTasksMap!)?.id === targetTaskId,
    );
    if (!referencesTarget) {
      continue;
    }
    const parts = candidate.body.split(/(\r?\n)/);
    const fenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
    let changed = false;
    for (let i = 0; i < parts.length; i += 2) {
      const line = parts[i]!;
      if (advanceCodeFenceState(line, fenceState)) {
        continue;
      }
      const match = line.match(CHECKBOX_LINE_REGEX);
      if (!match) {
        continue;
      }
      const lineLinks = extractWikilinks(line);
      if (lineLinks.length === 0) {
        continue;
      }
      const resolvedNodes: TaskNode[] = [];
      let hasTarget = false;
      for (const rawLink of lineLinks) {
        const resolved = resolveLinkedTask(rawLink, allTasksMap);
        if (resolved) {
          resolvedNodes.push(resolved);
          if (resolved.id === targetTaskId) {
            hasTarget = true;
          }
        }
      }
      if (!hasTarget || resolvedNodes.length === 0) {
        continue;
      }
      const allDone = resolvedNodes.every((node) => (tasks[node.id] ?? node).status === 'done');
      const desiredChar = allDone ? 'x' : ' ';
      if (match[2]!.toLowerCase() !== desiredChar) {
        parts[i] = `${match[1]!}${desiredChar}${match[3]!}`;
        changed = true;
      }
    }
    if (changed) {
      tasks[candidate.id] = {
        ...cloneTaskNode(candidate),
        body: parts.join(''),
      };
    }
  }
}

function stripPathAndMdSuffix(raw: string): string {
  let candidate = raw.trim();
  const slashIdx = candidate.lastIndexOf('/');
  if (slashIdx !== -1) {
    candidate = candidate.slice(slashIdx + 1);
  }
  if (candidate.toLowerCase().endsWith('.md')) {
    candidate = candidate.slice(0, -3);
  }
  return candidate;
}

function syncReferencingBodyWikilinks(
  tasks: Record<string, TaskNode>,
  targetTaskId: string,
  oldTitle: string,
  newTitle: string,
  preRenameTasksMap: ReadonlyMap<string, TaskNode>,
): void {
  if (oldTitle === newTitle) {
    return;
  }
  const cleanOldTitle = oldTitle.trim();
  const cleanNewTitle = newTitle.trim();
  const safeNewAlias = sanitizeWikilinkAlias(cleanNewTitle);
  const lowerOldTitle = cleanOldTitle.toLowerCase();
  const preRenameLinkIndex = buildTaskLinkIndex(preRenameTasksMap);
  const postRenameTasksMap = toTaskMap(Object.values(tasks));

  for (const candidate of Object.values(tasks)) {
    if (candidate.id === targetTaskId) {
      continue;
    }
    const hasBodyWikilinks = Boolean(candidate.body && candidate.body.includes('[['));
    const hasMatchingHeadLink = candidate.links.some((l) => {
      const stripped = stripPathAndMdSuffix(l);
      if (l.trim() === targetTaskId || stripped === targetTaskId) {
        return true;
      }
      return resolveLinkedTask(l, preRenameTasksMap, preRenameLinkIndex)?.id === targetTaskId;
    });
    const mayReference =
      hasMatchingHeadLink ||
      (hasBodyWikilinks && candidate.body!.toLowerCase().includes(lowerOldTitle));

    if (!mayReference) {
      continue;
    }

    let bodyChanged = false;
    let updatedBody = candidate.body;
    if (hasBodyWikilinks && candidate.body) {
      const bodyParts = candidate.body.split(/(\r?\n)/);
      const fenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
      for (let i = 0; i < bodyParts.length; i += 2) {
        const line = bodyParts[i]!;
        if (advanceCodeFenceState(line, fenceState) || !line.includes('[[')) {
          continue;
        }
        const nextLine = replaceWikilinks(line, (fullMatch, inner: string) => {
          const parts = inner.split('|');
          const targetPart = parts[0] ?? '';
          const aliasPart = parts.length > 1 ? parts.slice(1).join('|') : null;
          const withoutHeading = (targetPart.split('#')[0] ?? '').trim();
          const headingPart = targetPart.includes('#')
            ? '#' + targetPart.split('#').slice(1).join('#')
            : '';

          const strippedTarget = stripPathAndMdSuffix(withoutHeading);
          const isDirectIdMatch =
            withoutHeading === targetTaskId || strippedTarget === targetTaskId;
          const resolvedBeforeRename = resolveLinkedTask(
            withoutHeading,
            preRenameTasksMap,
            preRenameLinkIndex,
          );
          const resolvesToTarget = resolvedBeforeRename?.id === targetTaskId;

          if (!isDirectIdMatch && !resolvesToTarget) {
            return fullMatch;
          }

          // Direct ID links (including in-place adopted notes whose `id === oldTitle`) must
          // preserve the file target so Obsidian wikilinks never dangle; update or attach alias.
          if (isDirectIdMatch) {
            if (aliasPart !== null && aliasPart.trim().toLowerCase() === lowerOldTitle) {
              bodyChanged = true;
              return `[[${targetPart}|${safeNewAlias}]]`;
            }
            if (aliasPart === null && withoutHeading.toLowerCase() === lowerOldTitle) {
              bodyChanged = true;
              return `[[${targetPart}|${safeNewAlias}]]`;
            }
            return fullMatch;
          }

          // Pure title-based wikilink (e.g. `[[Old Title]]`, `[[Old Title.md]]`) resolved to targetTaskId
          bodyChanged = true;
          const nextTarget = `${safeNewAlias}${headingPart}`;
          const nextAlias =
            aliasPart !== null && aliasPart.trim().toLowerCase() !== lowerOldTitle
              ? `|${aliasPart}`
              : '';
          return `[[${nextTarget}${nextAlias}]]`;
        });
        bodyParts[i] = nextLine;
      }
      if (bodyChanged) {
        updatedBody = bodyParts.join('');
      }
    }

    let headChanged = false;
    const remappedHeadLinks = candidate.links.map((l) => {
      const trimmed = l.trim();
      const stripped = stripPathAndMdSuffix(trimmed);
      if (trimmed === targetTaskId || stripped === targetTaskId) {
        return l;
      }
      if (resolveLinkedTask(trimmed, preRenameTasksMap, preRenameLinkIndex)?.id === targetTaskId) {
        headChanged = true;
        return cleanNewTitle;
      }
      return l;
    });

    if (bodyChanged || headChanged) {
      const nextBodyLinks = updatedBody ? extractWikilinks(updatedBody) : [];
      const prevBodySet = new Set(candidate.body ? extractWikilinks(candidate.body) : []);
      const preservedHead = remappedHeadLinks.filter(
        (l, idx) => !prevBodySet.has(candidate.links[idx]!),
      );
      tasks[candidate.id] = {
        ...cloneTaskNode(candidate),
        body: updatedBody,
        links: mergeParentBodyAndHeadLinks(
          nextBodyLinks,
          bodyChanged ? remappedHeadLinks : preservedHead,
          postRenameTasksMap,
          new Set([candidate.id]),
        ),
      };
    }
  }
}

function insertWikilinkLineIntoBody(
  body: string | undefined,
  parentTitle: string,
  newTaskId: string,
  newTaskTitle: string,
  allTasks: ReadonlyMap<string, TaskNode>,
  placement: { readonly afterTaskId?: string | null; readonly beforeTaskId?: string | null },
  newTaskStatus: 'todo' | 'done' = 'todo',
): string {
  const baseBody = body !== undefined && body.length > 0 ? body : `# ${parentTitle}\n`;
  const hasTrailingNewline = baseBody.endsWith('\n');
  const lines = baseBody.replace(/\r?\n$/, '').split(/\r?\n/);

  const findLineIndexForTaskId = (targetId: string): number => {
    const fenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (advanceCodeFenceState(line, fenceState)) {
        continue;
      }
      const lineLinks = extractWikilinks(line);
      for (const link of lineLinks) {
        if (resolveLinkedTask(link, allTasks)?.id === targetId) {
          return i;
        }
      }
    }
    return -1;
  };

  let anchorIdx = -1;
  let insertAtIdx = -1;
  if (placement.afterTaskId) {
    const idx = findLineIndexForTaskId(placement.afterTaskId);
    if (idx !== -1) {
      anchorIdx = idx;
      insertAtIdx = idx + 1;
    }
  }
  if (insertAtIdx === -1 && placement.beforeTaskId) {
    const idx = findLineIndexForTaskId(placement.beforeTaskId);
    if (idx !== -1) {
      anchorIdx = idx;
      insertAtIdx = idx;
    }
  }

  let hasCheckboxLinkOutsideFence = false;
  if (anchorIdx === -1) {
    const cbFenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
    for (const line of lines) {
      if (advanceCodeFenceState(line, cbFenceState)) {
        continue;
      }
      if (CHECKBOX_LINE_REGEX.test(line) && extractWikilinks(line).length > 0) {
        hasCheckboxLinkOutsideFence = true;
        break;
      }
    }
  }

  const useCheckbox =
    anchorIdx !== -1
      ? CHECKBOX_LINE_REGEX.test(lines[anchorIdx]!)
      : hasCheckboxLinkOutsideFence;
  const checkChar = newTaskStatus === 'done' ? 'x' : ' ';
  const safeAlias = sanitizeWikilinkAlias(newTaskTitle);
  const newLine = useCheckbox
    ? `- [${checkChar}] [[${newTaskId}|${safeAlias}]]`
    : `- [[${newTaskId}|${safeAlias}]]`;

  if (insertAtIdx !== -1) {
    lines.splice(insertAtIdx, 0, newLine);
    return lines.join('\n') + (hasTrailingNewline ? '\n' : '');
  }

  if (
    lines.length > 0 &&
    lines[lines.length - 1]!.trim().length > 0 &&
    !LIST_WIKILINK_LINE_REGEX.test(lines[lines.length - 1]!)
  ) {
    lines.push('');
  }
  lines.push(newLine);
  return lines.join('\n') + '\n';
}

function swapLinkedLinesInBody(
  body: string | undefined,
  taskIdA: string,
  taskIdB: string,
  allTasks: ReadonlyMap<string, TaskNode>,
): string | undefined {
  if (!body) {
    return body;
  }
  const hasTrailingNewline = body.endsWith('\n');
  const lines = body.replace(/\r?\n$/, '').split(/\r?\n/);

  let idxA = -1;
  let idxB = -1;
  const lineFenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (advanceCodeFenceState(line, lineFenceState)) {
      continue;
    }
    const lineLinks = extractWikilinks(line);
    if (lineLinks.length === 0) {
      continue;
    }
    const resolvedTaskIds: string[] = [];
    for (const rawLink of lineLinks) {
      const resolvedId = resolveLinkedTask(rawLink, allTasks)?.id;
      if (resolvedId && !resolvedTaskIds.includes(resolvedId)) {
        resolvedTaskIds.push(resolvedId);
      }
    }
    if (resolvedTaskIds.length !== 1) {
      continue;
    }
    const resolvedId = resolvedTaskIds[0]!;
    if (resolvedId === taskIdA && idxA === -1) {
      idxA = i;
    } else if (resolvedId === taskIdB && idxB === -1) {
      idxB = i;
    }
  }

  if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
    const temp = lines[idxA]!;
    lines[idxA] = lines[idxB]!;
    lines[idxB] = temp;
    return lines.join('\n') + (hasTrailingNewline ? '\n' : '');
  }

  // Fallback: swap the first inline wikilink tokens outside fenced code blocks matching taskIdA and taskIdB
  // (only when they share a line or neither line is a checkbox line, so checkbox markers never desync).
  let matchA: { index: number; text: string; lineIndex: number; isCheckbox: boolean } | null = null;
  let matchB: { index: number; text: string; lineIndex: number; isCheckbox: boolean } | null = null;
  const inlineParts = body.split(/(\r?\n)/);
  const inlineFenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
  let offset = 0;
  for (let i = 0; i < inlineParts.length; i++) {
    const segment = inlineParts[i]!;
    if (i % 2 === 0 && !advanceCodeFenceState(segment, inlineFenceState) && segment.includes('[[')) {
      const isCb = CHECKBOX_LINE_REGEX.test(segment);
      for (const m of findWikilinks(segment)) {
        const inner = m.inner;
        const target = ((inner.split('|')[0] ?? '').split('#')[0] ?? '').trim();
        const resolvedId = resolveLinkedTask(target, allTasks)?.id;
        if (resolvedId === taskIdA && !matchA) {
          matchA = { index: offset + m.start, text: m.full, lineIndex: i, isCheckbox: isCb };
        } else if (resolvedId === taskIdB && !matchB) {
          matchB = { index: offset + m.start, text: m.full, lineIndex: i, isCheckbox: isCb };
        }
      }
    }
    offset += segment.length;
  }
  if (matchA && matchB) {
    if (matchA.lineIndex !== matchB.lineIndex && (matchA.isCheckbox || matchB.isCheckbox)) {
      // Swap whole lines when checkbox lines are involved across different lines
      const lineIdxA = matchA.lineIndex / 2;
      const lineIdxB = matchB.lineIndex / 2;
      const temp = lines[lineIdxA]!;
      lines[lineIdxA] = lines[lineIdxB]!;
      lines[lineIdxB] = temp;
      return lines.join('\n') + (hasTrailingNewline ? '\n' : '');
    }
    const first = matchA.index < matchB.index ? matchA : matchB;
    const second = matchA.index < matchB.index ? matchB : matchA;
    return (
      body.slice(0, first.index) +
      second.text +
      body.slice(first.index + first.text.length, second.index) +
      first.text +
      body.slice(second.index + second.text.length)
    );
  }
  return body;
}

function mergeParentBodyAndHeadLinks(
  bodyLinks: readonly string[],
  preservedHeadLinks: readonly string[],
  allTasksMap: ReadonlyMap<string, TaskNode>,
  excludeIds?: ReadonlySet<string>,
): string[] {
  const merged: string[] = [];
  const seenRaw = new Set<string>();
  const seenResolvedIds = new Set<string>();
  const append = (rawLink: string): void => {
    const resolved = resolveLinkedTask(rawLink, allTasksMap);
    if (resolved) {
      if (excludeIds?.has(resolved.id) || seenResolvedIds.has(resolved.id)) {
        return;
      }
      seenResolvedIds.add(resolved.id);
      seenRaw.add(rawLink);
      merged.push(rawLink);
      return;
    }
    if (seenRaw.has(rawLink)) {
      return;
    }
    seenRaw.add(rawLink);
    merged.push(rawLink);
  };
  for (const link of bodyLinks) {
    append(link);
  }
  for (const link of preservedHeadLinks) {
    append(link);
  }
  return merged;
}

function filterBodyLinesOutsideCodeFences(
  body: string,
  keepLine: (line: string) => boolean,
): string {
  const hasTrailingNewline = body.endsWith('\n');
  const rawLines = body.replace(/\r?\n$/, '').split(/\r?\n/);
  const fenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
  const keptLines: string[] = [];

  for (const line of rawLines) {
    if (advanceCodeFenceState(line, fenceState)) {
      keptLines.push(line);
      continue;
    }
    if (keepLine(line)) {
      keptLines.push(line);
    }
  }

  return keptLines.join('\n') + (hasTrailingNewline ? '\n' : '');
}

export function createEmptyState(): EngineState {
  return {
    phase: 'dump',
    tasks: {},
    triageQueue: [],
    nowOrder: [],
    laterOrder: [],
  };
}

function clampDefaultDuration(minutes: number | undefined): number {
  if (minutes === undefined || !Number.isFinite(minutes)) {
    return DEFAULT_DURATION_MINUTES;
  }
  return Math.max(1, Math.min(1_440, Math.round(minutes)));
}

/**
 * Pure in-memory state machine for the 3-phase Checkpoint v1 workflow:
 * Phase 1 (Brain Dump) -> Phase 2 (Triage: Now / Later / Accept All / Append) -> Phase 3 (Agenda).
 * Includes deterministic Undo / Redo history and Ghost materialization.
 */
export class CoreStateMachine {
  private current: EngineState;
  private undoStack: EngineState[] = [];
  private redoStack: EngineState[] = [];
  private readonly idGenerator: (title: string, timestamp: Date) => string;
  private readonly maxHistorySize: number;
  private _defaultDurationMinutes: number;
  private _timeZone: TimeZoneId;

  constructor(options: CoreStateMachineOptions = {}) {
    this.current = options.initialState ? cloneStateDeep(options.initialState) : createEmptyState();
    this._timeZone =
      options.timeZone && isValidTimeZone(options.timeZone)
        ? options.timeZone.trim()
        : DEFAULT_TIME_ZONE;
    this.idGenerator =
      options.idGenerator ??
      ((title, timestamp) => generateTaskId(title, timestamp, undefined, this.timeOptions));
    this.maxHistorySize = Math.max(
      0,
      Math.floor(options.maxHistorySize ?? DEFAULT_MAX_HISTORY_SIZE),
    );
    this._defaultDurationMinutes = clampDefaultDuration(options.defaultDurationMinutes);
  }

  get timeZone(): TimeZoneId {
    return this._timeZone;
  }

  get timeOptions(): TimeFormatOptions {
    return { timeZone: this._timeZone };
  }

  setTimeZone(timeZone: TimeZoneId): void {
    this._timeZone = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIME_ZONE;
  }

  get defaultDurationMinutes(): number {
    return this._defaultDurationMinutes;
  }

  setDefaultDurationMinutes(minutes: number): void {
    this._defaultDurationMinutes = clampDefaultDuration(minutes);
  }

  static fromStorage(
    tasks: readonly TaskNode[],
    meta?: WorkspaceMeta | null,
    options: Omit<CoreStateMachineOptions, 'initialState'> = {},
  ): CoreStateMachine {
    return new CoreStateMachine({
      ...options,
      initialState: reconcileEngineState(tasks, meta),
    });
  }

  get state(): EngineState {
    return this.current;
  }

  getWorkspaceMeta(): WorkspaceMeta {
    return extractWorkspaceMeta(this.current);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }

  private pushUndoSnapshot(snapshot: EngineState): void {
    if (this.maxHistorySize <= 0) {
      return;
    }
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxHistorySize) {
      this.undoStack.splice(0, this.undoStack.length - this.maxHistorySize);
    }
  }

  private commit(next: EngineState): EngineState {
    this.pushUndoSnapshot(this.current);
    this.redoStack = [];
    this.current = next;
    return this.current;
  }

  /**
   * Reconciles externally loaded state (e.g. from disk or Obsidian Sync) into the machine
   * while preserving and rebasing local Undo/Redo history against non-conflicting external edits.
   */
  syncExternalState(nextState: EngineState): EngineState {
    const incoming = cloneStateDeep(nextState);
    const prev = this.current;

    if (this.undoStack.length > 0) {
      this.undoStack = this.undoStack.map((snap) =>
        rebaseSnapshotAgainstExternal(snap, prev, incoming),
      );
      while (
        this.undoStack.length > 0 &&
        areStatesEqual(this.undoStack[this.undoStack.length - 1]!, incoming)
      ) {
        this.undoStack.pop();
      }
    }

    if (this.redoStack.length > 0) {
      this.redoStack = this.redoStack.map((snap) =>
        rebaseSnapshotAgainstExternal(snap, prev, incoming),
      );
      while (
        this.redoStack.length > 0 &&
        areStatesEqual(this.redoStack[this.redoStack.length - 1]!, incoming)
      ) {
        this.redoStack.pop();
      }
    }

    this.current = incoming;
    return this.current;
  }

  undo(): EngineState {
    const previous = this.undoStack.pop();
    if (!previous) {
      return this.current;
    }
    this.redoStack.push(this.current);
    this.current = previous;
    return this.current;
  }

  redo(): EngineState {
    const next = this.redoStack.pop();
    if (!next) {
      return this.current;
    }
    this.pushUndoSnapshot(this.current);
    this.current = next;
    return this.current;
  }

  private allocateUniqueId(title: string, timestamp: Date): string {
    const base = this.idGenerator(title, timestamp);
    if (!(base in this.current.tasks)) {
      return base;
    }
    let suffix = 2;
    while (`${base}-${suffix}` in this.current.tasks) {
      suffix++;
    }
    return `${base}-${suffix}`;
  }

  private allocateUniqueIdWithReserved(
    title: string,
    timestamp: Date,
    reservedIds: Set<string>,
  ): string {
    const base = this.idGenerator(title, timestamp);
    if (!(base in this.current.tasks) && !reservedIds.has(base)) {
      reservedIds.add(base);
      return base;
    }
    let suffix = 2;
    while (`${base}-${suffix}` in this.current.tasks || reservedIds.has(`${base}-${suffix}`)) {
      suffix++;
    }
    const allocated = `${base}-${suffix}`;
    reservedIds.add(allocated);
    return allocated;
  }

  /**
   * Phase 1 (Brain Dump): 1 line = 1 thought. Immediately creates a TaskNode and enqueues it for Triage.
   */
  captureThought(rawTitle: string, timestamp: Date = new Date()): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration: this._defaultDurationMinutes,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = task;
    next.triageQueue.push(id);
    this.commit(next);
    return task;
  }

  /**
   * Switches workflow phase explicitly (e.g. from TUI or Obsidian view tabs).
   */
  setPhase(phase: WorkflowPhase): EngineState {
    if (this.current.phase === phase) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.phase = phase;
    return this.commit(next);
  }

  /**
   * Transitions from Brain Dump to Triage (or directly to Agenda if triageQueue is empty).
   */
  finishDump(): EngineState {
    const targetPhase: WorkflowPhase = this.current.triageQueue.length > 0 ? 'triage' : 'agenda';
    if (this.current.phase === targetPhase) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.phase = targetPhase;
    return this.commit(next);
  }

  /**
   * Inserts a new thought at an explicit contextual position (e.g. next in Triage,
   * directly below the cursor in Agenda, or below the selected item in Later).
   */
  insertThought(
    rawTitle: string,
    placement: QuickAddPlacement,
    timestamp: Date = new Date(),
  ): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration: this._defaultDurationMinutes,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = task;

    if (placement.target === 'triage-next') {
      if (next.triageQueue.length === 0) {
        next.triageQueue.push(id);
      } else {
        next.triageQueue.splice(1, 0, id);
      }
    } else if (placement.target === 'triage-end') {
      next.triageQueue.push(id);
    } else if (placement.target === 'now-after') {
      if (placement.afterTaskId) {
        const idx = next.nowOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx + 1, 0, id);
        } else {
          next.nowOrder.push(id);
        }
      } else if (placement.beforeTaskId) {
        const idx = next.nowOrder.indexOf(placement.beforeTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx, 0, id);
        } else {
          next.nowOrder.push(id);
        }
      } else {
        next.nowOrder.push(id);
      }
    } else {
      if (placement.afterTaskId) {
        const idx = next.laterOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.laterOrder.splice(idx + 1, 0, id);
        } else {
          next.laterOrder.push(id);
        }
      } else {
        next.laterOrder.push(id);
      }
    }

    this.commit(next);
    return task;
  }

  /**
   * Quick-adds a new thought contextually (defaults to next in the Triage queue).
   */
  appendThought(
    rawTitle: string,
    timestamp: Date = new Date(),
    placement: QuickAddPlacement = { target: 'triage-next' },
  ): TaskNode {
    return this.insertThought(rawTitle, placement, timestamp);
  }

  /**
   * Re-adds an existing task into Triage or Agenda at the specified placement position
   * without creating a duplicate task note. Optionally reopens completed tasks.
   */
  readdExistingTask(
    taskId: string,
    placement: QuickAddPlacement = { target: 'triage-next' },
    options?: { readonly reopen?: boolean },
  ): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }

    const next = cloneState(this.current);
    const reopen = options?.reopen ?? true;
    if (reopen && existing.status === 'done') {
      next.tasks[taskId] = {
        ...cloneTaskNode(existing),
        status: 'todo',
      };
      syncReferencingBodyCheckboxes(next.tasks, taskId);
    }

    const prevNowIdx = this.current.nowOrder.indexOf(taskId);
    const prevLaterIdx = this.current.laterOrder.indexOf(taskId);
    const prevTriageIdx = this.current.triageQueue.indexOf(taskId);

    // Remove from existing queues to prevent duplicates
    next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
    next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
    next.laterOrder = next.laterOrder.filter((id) => id !== taskId);

    if (placement.target === 'triage-next') {
      if (prevTriageIdx === 0) {
        next.triageQueue.unshift(taskId);
      } else if (next.triageQueue.length === 0) {
        next.triageQueue.push(taskId);
      } else {
        next.triageQueue.splice(1, 0, taskId);
      }
    } else if (placement.target === 'triage-end') {
      next.triageQueue.push(taskId);
    } else if (placement.target === 'now-after') {
      if (
        (placement.afterTaskId === taskId || placement.beforeTaskId === taskId) &&
        prevNowIdx !== -1
      ) {
        next.nowOrder.splice(Math.min(prevNowIdx, next.nowOrder.length), 0, taskId);
      } else if (placement.afterTaskId) {
        const idx = next.nowOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx + 1, 0, taskId);
        } else {
          next.nowOrder.push(taskId);
        }
      } else if (placement.beforeTaskId) {
        const idx = next.nowOrder.indexOf(placement.beforeTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx, 0, taskId);
        } else {
          next.nowOrder.push(taskId);
        }
      } else {
        next.nowOrder.push(taskId);
      }
    } else {
      if (placement.afterTaskId === taskId && prevLaterIdx !== -1) {
        next.laterOrder.splice(Math.min(prevLaterIdx, next.laterOrder.length), 0, taskId);
      } else if (placement.afterTaskId) {
        const idx = next.laterOrder.indexOf(placement.afterTaskId);
        if (idx !== -1) {
          next.laterOrder.splice(idx + 1, 0, taskId);
        } else {
          next.laterOrder.push(taskId);
        }
      } else {
        next.laterOrder.push(taskId);
      }
    }

    if (areStatesEqual(this.current, next)) {
      return this.current;
    }
    return this.commit(next);
  }

  /**
   * Links an existing task into a parent task's sub-agenda body & links.
   * Optionally reopens completed tasks.
   */
  addExistingSubtaskToParent(
    parentTaskId: string,
    childTaskId: string,
    options?: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly reopen?: boolean;
    },
  ): EngineState {
    const parent = this.current.tasks[parentTaskId];
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    const child = this.current.tasks[childTaskId];
    if (!child) {
      throw new Error(`Child task "${childTaskId}" not found.`);
    }
    if (parentTaskId === childTaskId) {
      throw new Error(`Cannot link task "${parentTaskId}" as a subtask of itself.`);
    }

    const reopen = options?.reopen ?? true;
    const allCurrentTasks = Object.values(this.current.tasks);
    const alreadyLinked = getDirectLinkedTaskIds(parent, allCurrentTasks, {
      includeDone: true,
    }).includes(childTaskId);

    if (alreadyLinked && (!reopen || child.status !== 'done')) {
      return this.current;
    }

    const next = cloneState(this.current);
    if (reopen && child.status === 'done') {
      next.tasks[childTaskId] = {
        ...cloneTaskNode(child),
        status: 'todo',
      };
      syncReferencingBodyCheckboxes(next.tasks, childTaskId);
    }

    if (alreadyLinked) {
      return this.commit(next);
    }

    const effectiveChild = next.tasks[childTaskId] ?? child;
    const allTasksMap = toTaskMap(Object.values(next.tasks));
    const updatedParent = cloneTaskNode(next.tasks[parentTaskId] ?? parent);
    const updatedBody = insertWikilinkLineIntoBody(
      updatedParent.body,
      updatedParent.title,
      childTaskId,
      effectiveChild.title,
      allTasksMap,
      {
        afterTaskId: options?.afterTaskId,
        beforeTaskId: options?.beforeTaskId,
      },
      effectiveChild.status,
    );
    updatedParent.body = updatedBody;
    const extractedLinks = extractWikilinks(updatedBody);
    updatedParent.links = mergeParentBodyAndHeadLinks(
      extractedLinks,
      [...updatedParent.links, childTaskId],
      allTasksMap,
      new Set([parentTaskId]),
    );
    next.tasks[parentTaskId] = updatedParent;

    return this.commit(next);
  }

  /**
   * Phase 2 (Triage): Swipe right -> Now, swipe left -> Later.
   */
  triageNext(decision: 'now' | 'later'): EngineState {
    if (this.current.triageQueue.length === 0) {
      return this.current;
    }
    const next = cloneState(this.current);
    const taskId = next.triageQueue.shift()!;

    if (decision === 'now') {
      next.nowOrder.push(taskId);
    } else {
      next.laterOrder.push(taskId);
    }

    if (next.triageQueue.length === 0) {
      next.phase = 'agenda';
    }

    return this.commit(next);
  }

  /**
   * Phase 2 (Triage): Accept all remaining triage items into "Now" and move to Agenda.
   */
  acceptAllTriage(): EngineState {
    if (this.current.triageQueue.length === 0) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.nowOrder.push(...next.triageQueue);
    next.triageQueue.length = 0;
    next.phase = 'agenda';
    return this.commit(next);
  }

  /**
   * Phase 3 (Agenda): Reorders a task within `nowOrder`.
   */
  reorderNow(taskId: string, toIndex: number): EngineState {
    const fromIndex = this.current.nowOrder.indexOf(taskId);
    if (fromIndex === -1) {
      throw new Error(`Task "${taskId}" is not in the Now agenda.`);
    }
    const clampedTarget = Math.max(0, Math.min(toIndex, this.current.nowOrder.length - 1));
    if (fromIndex === clampedTarget) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.nowOrder.splice(fromIndex, 1);
    next.nowOrder.splice(clampedTarget, 0, taskId);
    return this.commit(next);
  }

  /**
   * Adjusts a task's duration using the discrete Checkpoint v1 stepping scale.
   */
  stepTaskDuration(taskId: string, direction: 'up' | 'down'): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const nextDuration =
      direction === 'up' ? stepDurationUp(existing.duration) : stepDurationDown(existing.duration);
    if (nextDuration === existing.duration) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...cloneTaskNode(existing),
      duration: nextDuration,
    };
    return this.commit(next);
  }

  /**
   * Moves a task from `nowOrder` to `laterOrder`.
   */
  deferNowToLater(taskId: string): EngineState {
    const idx = this.current.nowOrder.indexOf(taskId);
    if (idx === -1) {
      throw new Error(`Task "${taskId}" is not in the Now agenda.`);
    }
    const existing = this.current.tasks[taskId];
    if (existing?.status === 'done') {
      throw new Error(
        `Cannot defer completed task "${existing.title}" to Later (reopen or clear it instead).`,
      );
    }
    const next = cloneState(this.current);
    next.nowOrder.splice(idx, 1);
    if (!next.laterOrder.includes(taskId)) {
      next.laterOrder.push(taskId);
    }
    return this.commit(next);
  }

  /**
   * Moves a task from `laterOrder` back into `nowOrder`.
   */
  promoteLaterToNow(taskId: string): EngineState {
    const idx = this.current.laterOrder.indexOf(taskId);
    if (idx === -1) {
      throw new Error(`Task "${taskId}" is not in the Later list.`);
    }
    const next = cloneState(this.current);
    next.laterOrder.splice(idx, 1);
    if (!next.nowOrder.includes(taskId)) {
      next.nowOrder.push(taskId);
    }
    return this.commit(next);
  }

  /**
   * Updates a task's title cleanly and keeps a matching default H1 heading (`# <old title>`)
   * in sync without touching custom headings or note content.
   */
  updateTaskTitle(taskId: string, rawTitle: string): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Task title cannot be empty.');
    }
    if (existing.title === title) {
      return this.current;
    }

    const preRenameTasksMap = toTaskMap(Object.values(this.current.tasks));
    const updated = cloneTaskNode(existing);
    updated.title = title;
    if (updated.body !== undefined) {
      const firstNewline = updated.body.indexOf('\n');
      const firstLine = firstNewline === -1 ? updated.body : updated.body.slice(0, firstNewline);
      const cleanFirstLine = firstLine.replace(/\r$/, '');
      if (cleanFirstLine === `# ${existing.title}`) {
        const prevBodyLinks = extractWikilinks(updated.body);
        const lineEnding = firstLine.endsWith('\r') ? '\r' : '';
        const rest = firstNewline === -1 ? '' : updated.body.slice(firstNewline);
        updated.body = `# ${title}${lineEnding}${rest}`;
        const nextBodyLinks = extractWikilinks(updated.body);
        if (nextBodyLinks.length > 0 || prevBodyLinks.length > 0) {
          const prevBodySet = new Set(prevBodyLinks);
          const headOnlyLinks = existing.links.filter((l) => !prevBodySet.has(l));
          updated.links = mergeParentBodyAndHeadLinks(
            nextBodyLinks,
            headOnlyLinks,
            preRenameTasksMap,
            new Set([taskId]),
          );
        }
      }
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = updated;
    syncReferencingBodyWikilinks(next.tasks, taskId, existing.title, title, preRenameTasksMap);
    return this.commit(next);
  }

  /**
   * Updates a task's Markdown body and recomputes deduplicated wikilinks.
   */
  updateTaskBody(taskId: string, body: string): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const links = extractWikilinks(body);
    if (
      existing.body === body &&
      existing.links.length === links.length &&
      existing.links.every((l, i) => l === links[i])
    ) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...cloneTaskNode(existing),
      body,
      links,
    };
    return this.commit(next);
  }

  /**
   * Anchors a task as a Stone (`anchored: true` + `due`) or unanchors it back to Liquid.
   */
  setAnchored(taskId: string, anchored: boolean, due?: string): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (anchored) {
      if (!due) {
        throw new Error(`Setting anchored=true on task "${taskId}" requires a "due" timestamp.`);
      }
      if (Number.isNaN(parseTimestampInTimeZone(due, this.timeOptions))) {
        throw new Error(`Invalid "due" timestamp for task "${taskId}": "${due}".`);
      }
      if (existing.anchored && existing.due === due) {
        return this.current;
      }
    } else if (!existing.anchored && existing.due === undefined) {
      return this.current;
    }

    const next = cloneState(this.current);
    const updated: TaskNode = {
      ...cloneTaskNode(existing),
      anchored,
    };
    if (anchored && due) {
      updated.due = due;
    } else if (!anchored) {
      delete updated.due;
    }

    next.tasks[taskId] = updated;
    return this.commit(next);
  }

  /**
   * Anchors a task as a Stone at its current calculated position on the Agenda timeline
   * (`slot.start`, preserving the full calendar date across midnight rollovers) — never `now()`.
   */
  anchorAtCurrentPosition(taskId: string, currentTime: Date): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const slots = this.getTimeline(currentTime);
    const slot = slots.find((s) => s.kind === 'task' && s.task.id === taskId);
    if (!slot || slot.kind !== 'task') {
      throw new Error(`Task "${taskId}" is not on the active Agenda timeline.`);
    }
    const dueIso = formatLocalIsoDateTime(slot.start, this.timeOptions);
    return this.setAnchored(taskId, true, dueIso);
  }

  /**
   * Marks a task as 'done' or 'todo'.
   * Completed tasks remain in `nowOrder` (so they stay visible in the Agenda view with 0m timeline
   * duration and completed styling), while completed tasks in `laterOrder` or `triageQueue` are
   * pruned from those queues.
   */
  setStatus(taskId: string, status: 'todo' | 'done'): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    if (existing.status === status) {
      return this.current;
    }

    const next = cloneState(this.current);
    next.tasks[taskId] = {
      ...cloneTaskNode(existing),
      status,
    };
    syncReferencingBodyCheckboxes(next.tasks, taskId);

    if (status === 'done') {
      next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
      next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
      if (next.phase === 'triage' && next.triageQueue.length === 0) {
        next.phase = 'agenda';
      }
    }

    return this.commit(next);
  }

  /**
   * Clears all completed (`status === 'done'`) task IDs from `nowOrder` (or removes completed
   * direct subtask wikilinks from `parentTaskId` when clearing inside a sub-agenda) so `nowOrder`
   * and `.stream-and-stones.json` never accumulate unboundedly while task `.md` files remain intact.
   */
  clearDoneFromAgenda(parentTaskId?: string | null): EngineState {
    if (parentTaskId) {
      const parent = this.current.tasks[parentTaskId];
      if (!parent) {
        return this.current;
      }
      const allTasks = Object.values(this.current.tasks);
      const allTasksMap = toTaskMap(allTasks);
      const doneDirectIds = new Set(
        getDirectLinkedTaskIds(parent, allTasks, { includeDone: true }).filter(
          (id) => this.current.tasks[id]?.status === 'done',
        ),
      );
      if (doneDirectIds.size === 0) {
        return this.current;
      }
      const updatedParent = cloneTaskNode(parent);
      const filteredLinks = updatedParent.links.filter((rawLink) => {
        const resolved = resolveLinkedTask(rawLink, allTasksMap);
        return !resolved || !doneDirectIds.has(resolved.id);
      });
      if (updatedParent.body !== undefined) {
        updatedParent.body = filterBodyLinesOutsideCodeFences(updatedParent.body, (line) => {
          const lineLinks = extractWikilinks(line);
          if (lineLinks.length === 0) {
            return true;
          }
          return !lineLinks.every((l) => {
            const resolved = resolveLinkedTask(l, allTasksMap);
            return Boolean(resolved && doneDirectIds.has(resolved.id));
          });
        });
        const bodyLinks = extractWikilinks(updatedParent.body);
        updatedParent.links = mergeParentBodyAndHeadLinks(
          bodyLinks,
          filteredLinks,
          allTasksMap,
          doneDirectIds,
        );
      } else {
        updatedParent.links = filteredLinks;
      }
      const next = cloneState(this.current);
      next.tasks[parentTaskId] = updatedParent;
      return this.commit(next);
    }

    const filteredNow = this.current.nowOrder.filter(
      (id) => this.current.tasks[id]?.status !== 'done',
    );
    if (filteredNow.length === this.current.nowOrder.length) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.nowOrder = filteredNow;
    return this.commit(next);
  }

  /**
   * Removes any item (`todo` or `done`) from the active Agenda (or from parent task's
   * sub-agenda links) with full Undo/Redo support, without deleting its .md file.
   */
  removeFromAgenda(taskId: string, parentTaskId?: string | null): EngineState {
    if (parentTaskId) {
      const parent = this.current.tasks[parentTaskId];
      if (!parent) {
        return this.current;
      }
      const allTasks = Object.values(this.current.tasks);
      const allTasksMap = toTaskMap(allTasks);
      const targetResolved = resolveLinkedTask(taskId, allTasksMap);
      const targetId = targetResolved ? targetResolved.id : taskId;

      const updatedParent = cloneTaskNode(parent);
      const filteredLinks = updatedParent.links.filter((rawLink) => {
        const resolved = resolveLinkedTask(rawLink, allTasksMap);
        return !resolved || resolved.id !== targetId;
      });
      const hadDirectLink = getDirectLinkedTaskIds(parent, allTasks, {
        includeDone: true,
      }).includes(targetId);
      if (!hadDirectLink && filteredLinks.length === updatedParent.links.length) {
        return this.current;
      }
      const excluded = new Set([targetId]);
      if (updatedParent.body !== undefined) {
        updatedParent.body = filterBodyLinesOutsideCodeFences(updatedParent.body, (line) => {
          const lineLinks = extractWikilinks(line);
          if (lineLinks.length === 0) {
            return true;
          }
          return !lineLinks.some((l) => {
            const resolved = resolveLinkedTask(l, allTasksMap);
            return Boolean(resolved && resolved.id === targetId);
          });
        });
        const bodyLinks = extractWikilinks(updatedParent.body);
        updatedParent.links = mergeParentBodyAndHeadLinks(
          bodyLinks,
          filteredLinks,
          allTasksMap,
          excluded,
        );
      } else {
        updatedParent.links = filteredLinks;
      }
      const next = cloneState(this.current);
      next.tasks[parentTaskId] = updatedParent;
      return this.commit(next);
    }

    if (!this.current.nowOrder.includes(taskId)) {
      return this.current;
    }
    const next = cloneState(this.current);
    next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
    return this.commit(next);
  }

  /**
   * Replaces the active Agenda (`nowOrder`) with the given task IDs, transitioning to 'agenda'.
   */
  replaceAgenda(taskIds: readonly string[]): EngineState {
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of taskIds) {
      if (!seen.has(id) && Boolean(this.current.tasks[id])) {
        seen.add(id);
        validIds.push(id);
      }
    }
    const next = cloneState(this.current);
    next.nowOrder = validIds;
    next.triageQueue = next.triageQueue.filter((id) => !seen.has(id));
    next.laterOrder = next.laterOrder.filter((id) => !seen.has(id));
    next.phase = 'agenda';
    if (areStatesEqual(this.current, next)) {
      return this.current;
    }
    return this.commit(next);
  }

  /**
   * Materializes an ephemeral Ghost slot into a concrete liquid TaskNode
   * inserted right before the task that jumped over the stone.
   */
  materializeGhost(
    ghost: GhostSlot,
    rawTitle: string,
    timestamp: Date = new Date(),
  ): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot materialize a Ghost slot with an empty title.');
    }

    const duration = Math.max(1, Math.round(ghost.durationMinutes));
    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const task: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = task;

    if (ghost.beforeLiquidTaskId !== undefined) {
      const idx = next.nowOrder.indexOf(ghost.beforeLiquidTaskId);
      if (idx !== -1) {
        next.nowOrder.splice(idx, 0, id);
      } else {
        next.nowOrder.push(id);
      }
    } else {
      next.nowOrder.push(id);
    }

    this.commit(next);
    return task;
  }

  /**
   * Loads an explicit single-layer list of task IDs into either Triage or Agenda
   * without moving or deleting any task files. Commits through Undo/Redo history.
   */
  loadTaskIdsIntoPhase(
    taskIds: readonly string[],
    targetPhase: 'triage' | 'agenda',
    options?: { readonly includeDone?: boolean },
  ): EngineState {
    const allowDone = Boolean(options?.includeDone && targetPhase === 'agenda');
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of taskIds) {
      if (seen.has(id)) {
        continue;
      }
      const task = this.current.tasks[id];
      if (task && (task.status === 'todo' || (allowDone && task.status === 'done'))) {
        seen.add(id);
        validIds.push(id);
      }
    }

    const next = cloneState(this.current);
    next.phase = targetPhase;
    if (targetPhase === 'triage') {
      next.triageQueue = validIds;
      next.nowOrder = [];
      next.laterOrder = [];
    } else {
      next.nowOrder = validIds;
      next.triageQueue = [];
      next.laterOrder = [];
    }

    if (areStatesEqual(this.current, next)) {
      return this.current;
    }
    return this.commit(next);
  }

  /**
   * Digests a single Markdown file's single-layer links & todos (no recursive traversal):
   * - Resolves existing tasks from wikilinks and plain `- [ ]` / `- [x]` todos in the body & head
   * - Materializes new tasks (or adopts semi-prepared `.md` files) for plain `- [ ]` todos and uncreated `- [ ] [[...]]` links
   * - Synchronizes the `links: [...]` list in the YAML frontmatter head and upgrades plain `- [ ]` lines to `- [ ] [[id|title]]`
   * - Loads the resolved tasks into Triage or Agenda without moving files (with non-destructive empty-load guard).
   */
  loadFromLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: LoadFromLinkFileOptions,
  ): SingleLayerLinkResult {
    // Never digest or overwrite the internal workspace state file (stream-and-stones.md)
    if (isWorkspaceMetaMarkdown(markdown)) {
      return {
        taskIds: [],
        unresolvedLinks: [],
        sourceTitle: 'Stream & Stones Workspace',
        skippedDoneIds: [],
        createdTaskIds: [],
        adoptedTaskPaths: {},
        digestedMarkdown: markdown,
        digestedContentChanged: false,
        applied: false,
      };
    }

    const includeDone = this.resolveLinkFileIncludeDone(markdown, targetPhase, options);
    const digested = this.runLinkFileDigestion(markdown, includeDone, options);
    const createdTaskIds = digested.createdTasks.map((t) => t.id);

    let parsedSourceTask: TaskNode | null = null;
    if (!isAgendaExportMarkdown(markdown)) {
      try {
        const parsedTask = parseTaskMarkdown(markdown);
        if (this.current.tasks[parsedTask.id]) {
          parsedSourceTask = parsedTask;
        }
      } catch {
        parsedSourceTask = null;
      }
    }

    // Non-destructive guard: never wipe the current Agenda/Triage when nothing resolved.
    if (digested.taskIds.length === 0) {
      if (digested.createdTasks.length > 0 || parsedSourceTask) {
        const next = cloneState(this.current);
        for (const created of digested.createdTasks) {
          next.tasks[created.id] = created;
        }
        if (parsedSourceTask && next.tasks[parsedSourceTask.id]) {
          next.tasks[parsedSourceTask.id] = {
            ...cloneTaskNode(parsedSourceTask),
            body: digested.updatedBody.replace(/^\r?\n/, ''),
            links: [...digested.headLinks],
          };
        }
        if (!areStatesEqual(this.current, next)) {
          this.commit(next);
        }
      }
      return {
        taskIds: [],
        unresolvedLinks: digested.unresolvedLinks,
        sourceTitle: digested.sourceTitle,
        skippedDoneIds: digested.skippedDoneIds,
        createdTaskIds,
        adoptedTaskPaths: digested.adoptedTaskPaths,
        digestedMarkdown: digested.digestedMarkdown,
        digestedContentChanged: digested.contentChanged,
        applied: false,
      };
    }

    const next = cloneState(this.current);
    for (const created of digested.createdTasks) {
      next.tasks[created.id] = created;
    }
    if (parsedSourceTask && next.tasks[parsedSourceTask.id]) {
      next.tasks[parsedSourceTask.id] = {
        ...cloneTaskNode(parsedSourceTask),
        body: digested.updatedBody.replace(/^\r?\n/, ''),
        links: [...digested.headLinks],
      };
    }

    const allowDone = Boolean(includeDone && targetPhase === 'agenda');
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of digested.taskIds) {
      if (seen.has(id)) {
        continue;
      }
      const task = next.tasks[id];
      if (task && (task.status === 'todo' || (allowDone && task.status === 'done'))) {
        seen.add(id);
        validIds.push(id);
      }
    }

    next.phase = targetPhase;
    if (targetPhase === 'triage') {
      next.triageQueue = validIds;
      next.nowOrder = [];
      next.laterOrder = [];
    } else {
      next.nowOrder = validIds;
      next.triageQueue = [];
      next.laterOrder = [];
    }

    if (!areStatesEqual(this.current, next)) {
      this.commit(next);
    }

    return {
      taskIds: digested.taskIds,
      unresolvedLinks: digested.unresolvedLinks,
      sourceTitle: digested.sourceTitle,
      skippedDoneIds: digested.skippedDoneIds,
      createdTaskIds,
      adoptedTaskPaths: digested.adoptedTaskPaths,
      digestedMarkdown: digested.digestedMarkdown,
      digestedContentChanged: digested.contentChanged,
      applied: true,
    };
  }

  /**
   * Resolves which tasks a single Markdown link file would load (pure, no commit).
   */
  previewLinkFile(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: LoadFromLinkFileOptions,
  ): SingleLayerLinkResult {
    if (isWorkspaceMetaMarkdown(markdown)) {
      return {
        taskIds: [],
        unresolvedLinks: [],
        sourceTitle: 'Stream & Stones Workspace',
        skippedDoneIds: [],
        createdTaskIds: [],
        adoptedTaskPaths: {},
        digestedMarkdown: markdown,
        digestedContentChanged: false,
      };
    }
    const includeDone = this.resolveLinkFileIncludeDone(markdown, targetPhase, options);
    const digested = this.runLinkFileDigestion(markdown, includeDone, options);
    return {
      taskIds: digested.taskIds,
      unresolvedLinks: digested.unresolvedLinks,
      sourceTitle: digested.sourceTitle,
      skippedDoneIds: digested.skippedDoneIds,
      createdTaskIds: digested.createdTasks.map((t) => t.id),
      adoptedTaskPaths: digested.adoptedTaskPaths,
      digestedMarkdown: digested.digestedMarkdown,
      digestedContentChanged: digested.contentChanged,
    };
  }

  private runLinkFileDigestion(
    markdown: string,
    includeDone: boolean,
    options?: LoadFromLinkFileOptions,
  ): DigestMarkdownResult {
    const timestamp = options?.timestamp ?? new Date();
    const reservedIds = new Set<string>();
    const isExportSnapshot = isAgendaExportMarkdown(markdown);
    let excludeTaskId = options?.excludeTaskId;
    if (!excludeTaskId && !isExportSnapshot) {
      try {
        const parsed = parseTaskMarkdown(markdown);
        if (this.current.tasks[parsed.id]) {
          excludeTaskId = parsed.id;
        }
      } catch {
        // Not a strict task file
      }
    }
    return digestMarkdownForTasks(markdown, {
      tasks: Object.values(this.current.tasks),
      allocateId: (title) => this.allocateUniqueIdWithReserved(title, timestamp, reservedIds),
      defaultDurationMinutes: this._defaultDurationMinutes,
      excludeTaskId,
      includeDone,
      materializeCheckboxWikilinks: !isExportSnapshot,
      materializeBulletWikilinks: false,
      semiPreparedFiles: options?.semiPreparedFiles,
      syncExistingCheckboxes: !isExportSnapshot,
    });
  }

  /**
   * Digests a parent task's Markdown body and head when opening it for Sub-Agenda view:
   * - Incorporates optional fresh Markdown read from disk/Vault
   * - Converts plain `- [ ] Title` / `- [x] Title` todos into linked tasks (`- [ ] [[id|Title]]`)
   * - Materializes or adopts uncreated `- [ ] [[Target]]` and `- [[Target]]` subtasks
   * - Synchronizes the `links: [...]` array in the parent task's YAML frontmatter head.
   */
  digestSubAgenda(
    parentTaskId: string,
    options: DigestSubAgendaOptions = {},
  ): DigestSubAgendaResult {
    const existingParent = this.current.tasks[parentTaskId];
    if (!existingParent) {
      return {
        parentTaskId,
        taskIds: [],
        createdTaskIds: [],
        adoptedTaskPaths: {},
        changed: false,
      };
    }

    const timestamp = options.timestamp ?? new Date();
    const reservedIds = new Set<string>([parentTaskId]);
    let baseParent = cloneTaskNode(existingParent);

    if (options.freshMarkdown !== undefined) {
      const { task: parsedFresh } = parseSemiPreparedTaskMarkdown(options.freshMarkdown, {
        fallbackTitle: existingParent.title,
        allocateId: () => parentTaskId,
        defaultStatus: existingParent.status,
        defaultDurationMinutes: existingParent.duration,
      });
      baseParent = {
        ...parsedFresh,
        id: parentTaskId,
      };
    }

    const parentMarkdown =
      options.freshMarkdown !== undefined
        ? options.freshMarkdown
        : serializeTaskMarkdown(baseParent);

    const digested = digestMarkdownForTasks(parentMarkdown, {
      tasks: Object.values(this.current.tasks),
      allocateId: (title) => this.allocateUniqueIdWithReserved(title, timestamp, reservedIds),
      defaultDurationMinutes: this._defaultDurationMinutes,
      excludeTaskId: parentTaskId,
      includeDone: true,
      materializeCheckboxWikilinks: true,
      materializeBulletWikilinks: true,
      semiPreparedFiles: options.semiPreparedFiles,
      syncExistingCheckboxes: true,
    });

    const updatedParent: TaskNode = {
      ...baseParent,
      body: digested.updatedBody.replace(/^\r?\n/, ''),
      links: [...digested.headLinks],
    };

    const changed =
      digested.createdTasks.length > 0 || !areTasksEqual(existingParent, updatedParent);
    let proseOnlyLinksDrift = false;
    if (
      changed &&
      options.freshMarkdown === undefined &&
      digested.createdTasks.length === 0 &&
      existingParent.body === updatedParent.body
    ) {
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const nextHeadSet = new Set(updatedParent.links);
      const bodyWikilinksSet = new Set(extractWikilinks(existingParent.body ?? ''));
      const removedLinks = existingParent.links.filter((l) => !nextHeadSet.has(l));
      const addedLinks = updatedParent.links.filter((l) => !existingParent.links.includes(l));
      proseOnlyLinksDrift =
        addedLinks.length === 0 &&
        removedLinks.length > 0 &&
        removedLinks.every(
          (l) => bodyWikilinksSet.has(l) && !resolveLinkedTask(l, allTasksMap),
        );
    }
    const externalSyncOnly =
      (options.freshMarkdown !== undefined &&
        digested.createdTasks.length === 0 &&
        !digested.contentChanged) ||
      proseOnlyLinksDrift;

    if (changed) {
      const next = cloneState(this.current);
      for (const created of digested.createdTasks) {
        next.tasks[created.id] = created;
      }
      next.tasks[parentTaskId] = updatedParent;
      if (!areStatesEqual(this.current, next)) {
        if (externalSyncOnly) {
          this.syncExternalState(next);
        } else {
          this.commit(next);
        }
      }
    }

    return {
      parentTaskId,
      taskIds: digested.taskIds,
      createdTaskIds: digested.createdTasks.map((t) => t.id),
      adoptedTaskPaths: digested.adoptedTaskPaths,
      changed,
      externalSyncOnly: changed && externalSyncOnly,
    };
  }

  /**
   * Exported Agenda files (`type: stream-and-stones-agenda`) reload faithfully into Agenda,
   * including `done` tasks (shown at 0m per 060/063), unless the caller decides explicitly.
   */
  private resolveLinkFileIncludeDone(
    markdown: string,
    targetPhase: 'triage' | 'agenda',
    options?: ExtractSingleLayerOptions,
  ): boolean {
    return options?.includeDone ?? (targetPhase === 'agenda' && isAgendaExportMarkdown(markdown));
  }

  /**
   * Exports the current calculated Agenda timeline into a standalone Markdown file
   * containing single-layer wikilinks that can later be loaded back into Triage or Agenda.
   */
  exportAgendaMarkdown(
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'> & {
      readonly taskIds?: readonly string[];
    },
  ): string {
    const targetIds = options?.taskIds ?? this.current.nowOrder;
    const agendaTasks: TaskNode[] = [];
    for (const id of targetIds) {
      const task = this.current.tasks[id];
      if (task) {
        agendaTasks.push(task);
      }
    }
    const allTasks = Object.values(this.current.tasks);
    const timeOptions = options?.timeOptions ?? this.timeOptions;
    const slots = calculateTimeline(agendaTasks, currentTime, allTasks, timeOptions);
    return buildAgendaExportMarkdown({
      ...options,
      timeOptions,
      slots,
      exportedAt: currentTime,
    });
  }

  /**
   * Computes a single-layer sub-agenda timeline for `parentTaskId` using its direct linked
   * subtasks (including completed `done` subtasks, which collapse to 0m timeline duration)
   * while preserving full-workspace rollup lookups for each subtask.
   */
  getSubAgendaTimeline(parentTaskId: string, currentTime: Date): TimelineSlot[] {
    const parent = this.current.tasks[parentTaskId];
    if (!parent) {
      return [];
    }
    const allTasks = Object.values(this.current.tasks);
    const directIds = getDirectLinkedTaskIds(parent, allTasks, { includeDone: true });
    const directTasks: TaskNode[] = [];
    for (const id of directIds) {
      const child = this.current.tasks[id];
      if (child) {
        directTasks.push(child);
      }
    }
    return calculateTimeline(directTasks, currentTime, allTasks, this.timeOptions);
  }

  /**
   * Anchors a subtask as a Stone at its calculated position inside a parent task's sub-agenda.
   */
  anchorAtSubAgendaPosition(
    parentTaskId: string,
    taskId: string,
    currentTime: Date,
  ): EngineState {
    const existing = this.current.tasks[taskId];
    if (!existing) {
      throw new Error(`Task "${taskId}" not found.`);
    }
    const slots = this.getSubAgendaTimeline(parentTaskId, currentTime);
    const slot = slots.find((s) => s.kind === 'task' && s.task.id === taskId);
    if (!slot || slot.kind !== 'task') {
      throw new Error(`Task "${taskId}" is not on the active sub-agenda timeline.`);
    }
    const dueIso = formatLocalIsoDateTime(slot.start, this.timeOptions);
    return this.setAnchored(taskId, true, dueIso);
  }

  /**
   * Creates a new flat task file and links it directly into `parentTaskId`'s body/links
   * so it appears immediately inside that task's sub-agenda.
   */
  addSubtaskToParent(
    parentTaskId: string,
    rawTitle: string,
    options: {
      readonly afterTaskId?: string | null;
      readonly beforeTaskId?: string | null;
      readonly duration?: number;
    } = {},
    timestamp: Date = new Date(),
  ): TaskNode {
    const parent = this.current.tasks[parentTaskId];
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot capture an empty thought.');
    }

    const id = this.allocateUniqueId(title, timestamp);
    const body = `# ${title}\n`;
    const duration =
      options.duration !== undefined && Number.isFinite(options.duration) && options.duration >= 1
        ? Math.round(options.duration)
        : this._defaultDurationMinutes;
    const child: TaskNode = {
      id,
      title,
      status: 'todo',
      anchored: false,
      duration,
      links: extractWikilinks(body),
      body,
    };

    const next = cloneState(this.current);
    next.tasks[id] = child;
    const allTasksMap = toTaskMap(Object.values(next.tasks));
    const updatedParent = cloneTaskNode(parent);
    const updatedBody = insertWikilinkLineIntoBody(
      updatedParent.body,
      updatedParent.title,
      id,
      title,
      allTasksMap,
      options,
    );
    updatedParent.body = updatedBody;
    const extractedLinks = extractWikilinks(updatedBody);
    updatedParent.links = mergeParentBodyAndHeadLinks(
      extractedLinks,
      [...updatedParent.links, id],
      allTasksMap,
      new Set([parentTaskId]),
    );
    next.tasks[parentTaskId] = updatedParent;

    this.commit(next);
    return child;
  }

  /**
   * Materializes an ephemeral Ghost slot inside a task's sub-agenda by creating a new flat task
   * with the gap's duration and linking it directly before the jumped subtask.
   */
  materializeGhostInSubAgenda(
    parentTaskId: string,
    ghost: GhostSlot,
    rawTitle: string,
    timestamp: Date = new Date(),
  ): TaskNode {
    const title = rawTitle.trim();
    if (title.length === 0) {
      throw new Error('Cannot materialize a Ghost slot with an empty title.');
    }
    return this.addSubtaskToParent(
      parentTaskId,
      title,
      {
        beforeTaskId: ghost.beforeLiquidTaskId ?? null,
        duration: Math.max(1, Math.round(ghost.durationMinutes)),
      },
      timestamp,
    );
  }

  /**
   * Reorders a liquid subtask up (-1) or down (+1) among a parent task's direct liquid subtasks,
   * updating both `parent.links` and the parent's Markdown wikilink order.
   */
  reorderSubtaskInParent(
    parentTaskId: string,
    taskId: string,
    delta: -1 | 1,
  ): EngineState {
    const parent = this.current.tasks[parentTaskId];
    if (!parent) {
      throw new Error(`Parent task "${parentTaskId}" not found.`);
    }
    const target = this.current.tasks[taskId];
    if (!target || target.anchored) {
      return this.current;
    }

    const allTasks = Object.values(this.current.tasks);
    const allTasksMap = toTaskMap(allTasks);
    const directIds = getDirectLinkedTaskIds(parent, allTasks, { includeDone: true });
    const liquidIds = directIds.filter((id) => {
      const t = this.current.tasks[id];
      return t !== undefined && !t.anchored;
    });
    const currentPos = liquidIds.indexOf(taskId);
    if (currentPos === -1) {
      return this.current;
    }
    const nextPos = currentPos + delta;
    if (nextPos < 0 || nextPos >= liquidIds.length) {
      return this.current;
    }
    const swapWithId = liquidIds[nextPos]!;

    const updatedParent = cloneTaskNode(parent);
    const nextBody = swapLinkedLinesInBody(updatedParent.body, taskId, swapWithId, allTasksMap);
    if (nextBody !== undefined && nextBody !== updatedParent.body) {
      updatedParent.body = nextBody;
      updatedParent.links = mergeParentBodyAndHeadLinks(
        extractWikilinks(nextBody),
        updatedParent.links,
        allTasksMap,
        new Set([parentTaskId]),
      );
    } else {
      // Check if one task is in body and the other is head-only: since `getDirectLinkedTaskIds`
      // always orders body links ahead of head-only links, materialize the head-only link into
      // the body at the swapped position so the reorder takes effect immediately.
      const bodyLinkIds = new Set(
        updatedParent.body
          ? extractWikilinks(updatedParent.body)
              .map((l) => resolveLinkedTask(l, allTasksMap)?.id)
              .filter((id): id is string => Boolean(id))
          : [],
      );
      const taskInBody = bodyLinkIds.has(taskId);
      const swapInBody = bodyLinkIds.has(swapWithId);

      if (taskInBody !== swapInBody) {
        const headOnlyId = taskInBody ? swapWithId : taskId;
        const bodyAnchorId = taskInBody ? taskId : swapWithId;
        const headOnlyTask = this.current.tasks[headOnlyId];
        if (headOnlyTask) {
          // If moving the head-only task UP (`delta < 0`), place it before the body anchor;
          // if moving the body task DOWN (`delta > 0`), place the head-only task before it too.
          const placeBefore =
            (headOnlyId === taskId && delta < 0) || (bodyAnchorId === taskId && delta > 0);
          updatedParent.body = insertWikilinkLineIntoBody(
            updatedParent.body,
            updatedParent.title,
            headOnlyTask.id,
            headOnlyTask.title,
            allTasksMap,
            placeBefore ? { beforeTaskId: bodyAnchorId } : { afterTaskId: bodyAnchorId },
            headOnlyTask.status,
          );
          updatedParent.links = mergeParentBodyAndHeadLinks(
            extractWikilinks(updatedParent.body),
            updatedParent.links,
            allTasksMap,
            new Set([parentTaskId]),
          );
        } else {
          return this.current;
        }
      } else {
        const links = [...updatedParent.links];
        const linkIdxA = links.findIndex((l) => resolveLinkedTask(l, allTasksMap)?.id === taskId);
        const linkIdxB = links.findIndex((l) => resolveLinkedTask(l, allTasksMap)?.id === swapWithId);
        if (linkIdxA === -1 || linkIdxB === -1) {
          return this.current;
        }
        const tmp = links[linkIdxA]!;
        links[linkIdxA] = links[linkIdxB]!;
        links[linkIdxB] = tmp;
        updatedParent.links = links;
      }
    }

    const next = cloneState(this.current);
    next.tasks[parentTaskId] = updatedParent;
    return this.commit(next);
  }

  /**
   * Exports a task's sub-agenda timeline into a standalone Markdown file.
   */
  exportSubAgendaMarkdown(
    parentTaskId: string,
    currentTime: Date,
    options?: Omit<ExportAgendaOptions, 'slots' | 'exportedAt'>,
  ): string {
    const parent = this.current.tasks[parentTaskId];
    const slots = this.getSubAgendaTimeline(parentTaskId, currentTime);
    const timeOptions = options?.timeOptions ?? this.timeOptions;
    return buildAgendaExportMarkdown({
      title: parent?.title,
      ...options,
      timeOptions,
      slots,
      exportedAt: currentTime,
    });
  }

  /**
   * Computes the current Agenda timeline from `nowOrder` using all tasks for graph rollup lookup.
   */
  getTimeline(currentTime: Date): TimelineSlot[] {
    const agendaTasks: TaskNode[] = [];
    for (const id of this.current.nowOrder) {
      const task = this.current.tasks[id];
      if (task) {
        agendaTasks.push(task);
      }
    }
    const allTasks = Object.values(this.current.tasks);
    return calculateTimeline(agendaTasks, currentTime, allTasks, this.timeOptions);
  }
}
