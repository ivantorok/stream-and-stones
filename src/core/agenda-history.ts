import { buildTaskLinkIndex, toTaskMap } from './graph.js';
import { formatDuration } from './interactions.js';
import { getDirectLinkedTaskIds } from './list-file.js';
import { sanitizeWikilinkAlias as sanitizeCoreWikilinkAlias } from './parser.js';
import type { EngineState } from './state.js';
import { formatHHMM, formatLocalIsoDate, type TimeFormatOptions } from './time.js';
import { getExternalNoteLinkTarget, type TaskNode } from './types.js';

export const AGENDA_HISTORY_FILENAME = 'agenda-history.md';
export const AGENDA_HISTORY_FRONTMATTER_KEY = 'stream-and-stones-history';

export type AgendaHistoryAction =
  | 'added'
  | 'done'
  | 'reopened'
  | 'removed'
  | 'deferred'
  | 'promoted'
  | 'moved'
  | 'resized'
  | 'renamed'
  | 'anchored'
  | 'unanchored'
  | 'stone-time';

export interface AgendaHistoryEvent {
  readonly timestamp: Date;
  readonly action: AgendaHistoryAction;
  readonly taskId: string;
  readonly title: string;
  /** Optional wikilink target overriding `taskId` (e.g. `externalPath` without `.md` for read-only notes). */
  readonly linkTarget?: string;
  readonly detail?: string;
}

const HISTORY_HEADER = [
  '---',
  `${AGENDA_HISTORY_FRONTMATTER_KEY}: true`,
  '---',
  '',
  '# Agenda History',
].join('\n');

/**
 * Returns true if the Markdown note has `stream-and-stones-history: true`
 * in its leading YAML frontmatter so task loaders/digestion never ingest it.
 */
export function isAgendaHistoryMarkdown(markdown: string): boolean {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = normalized.match(
    /^---[ \t]*\n(?:---[ \t]*(?:\n|$)|([\s\S]*?)\n---[ \t]*(?:\n|$))/,
  );
  if (!match || match[1] === undefined) {
    return false;
  }
  const frontmatter = match[1];
  return /^\s*stream-and-stones-history\s*:\s*true\s*$/im.test(frontmatter);
}

function getOwnTask(
  tasks: Readonly<Record<string, TaskNode>>,
  id: string,
): TaskNode | undefined {
  return Object.prototype.hasOwnProperty.call(tasks, id) ? tasks[id] : undefined;
}

function sanitizeHistoryWikilinkPart(raw: string): string {
  return sanitizeCoreWikilinkAlias(raw.replace(/\|/g, '/'));
}

function sanitizeWikilinkAlias(title: string): string {
  return sanitizeHistoryWikilinkPart(title) || 'Untitled';
}

function sanitizeHistoryDetail(detail: string): string {
  return detail.replace(/[\r\n]+/g, ' ').trim();
}

function findPrimaryMovedTask(
  prevOrder: readonly string[],
  nextOrder: readonly string[],
): { id: string; fromIndex: number; toIndex: number } | null {
  const prevIdx = new Map<string, number>();
  for (let i = 0; i < prevOrder.length; i++) {
    prevIdx.set(prevOrder[i]!, i);
  }
  const nextIdx = new Map<string, number>();
  for (let i = 0; i < nextOrder.length; i++) {
    nextIdx.set(nextOrder[i]!, i);
  }

  // Compare only IDs present in both lists to avoid reporting shifts caused solely by add/remove.
  const commonPrev = prevOrder.filter((id) => nextIdx.has(id));
  const commonNext = nextOrder.filter((id) => prevIdx.has(id));
  if (commonPrev.length <= 1 || commonPrev.length !== commonNext.length) {
    return null;
  }

  let best: { id: string; fromIndex: number; toIndex: number; delta: number } | null = null;
  for (let i = 0; i < commonNext.length; i++) {
    const id = commonNext[i]!;
    const oldCommonPos = commonPrev.indexOf(id);
    if (oldCommonPos === i) {
      continue;
    }
    const delta = Math.abs(i - oldCommonPos);
    const fromIndex = prevIdx.get(id)!;
    const toIndex = nextIdx.get(id)!;
    if (!best || delta > best.delta) {
      best = { id, fromIndex, toIndex, delta };
    }
  }
  return best ? { id: best.id, fromIndex: best.fromIndex, toIndex: best.toIndex } : null;
}

function hasPotentialSubtaskLinks(task: TaskNode): boolean {
  return task.links.length > 0 || (task.body !== undefined && task.body.includes('['));
}

function collectSubAgendaMembership(state: EngineState): {
  readonly parentsByChild: ReadonlyMap<string, ReadonlySet<string>>;
  readonly childrenByParent: ReadonlyMap<string, readonly string[]>;
} {
  const tasksList = Object.values(state.tasks);
  if (!tasksList.some(hasPotentialSubtaskLinks)) {
    return { parentsByChild: new Map(), childrenByParent: new Map() };
  }
  const taskMap = toTaskMap(tasksList);
  const linkIndex = buildTaskLinkIndex(taskMap);
  const parentsByChild = new Map<string, Set<string>>();
  const childrenByParent = new Map<string, readonly string[]>();
  for (const parent of tasksList) {
    if (!hasPotentialSubtaskLinks(parent)) {
      continue;
    }
    const directIds = getDirectLinkedTaskIds(parent, taskMap, {
      includeDone: true,
      linkIndex,
    });
    if (directIds.length === 0) {
      continue;
    }
    childrenByParent.set(parent.id, directIds);
    for (const childId of directIds) {
      let set = parentsByChild.get(childId);
      if (!set) {
        set = new Set<string>();
        parentsByChild.set(childId, set);
      }
      set.add(parent.id);
    }
  }
  return { parentsByChild, childrenByParent };
}

/**
 * Derives concise, human- and AI-readable history events from a state transition.
 */
export function deriveAgendaHistoryEvents(
  prev: EngineState,
  next: EngineState,
  timestamp: Date = new Date(),
): AgendaHistoryEvent[] {
  if (prev === next) {
    return [];
  }

  const events: AgendaHistoryEvent[] = [];
  const prevNow = new Set(prev.nowOrder);
  const nextNow = new Set(next.nowOrder);
  const prevLater = new Set(prev.laterOrder);
  const nextLater = new Set(next.laterOrder);
  const prevTriage = new Set(prev.triageQueue);
  const nextTriage = new Set(next.triageQueue);
  const prevSub = collectSubAgendaMembership(prev);
  const nextSub = collectSubAgendaMembership(next);

  // 1. Newly created tasks
  for (const [id, task] of Object.entries(next.tasks)) {
    if (getOwnTask(prev.tasks, id)) {
      continue;
    }
    const bucket = nextNow.has(id)
      ? 'agenda'
      : nextLater.has(id)
        ? 'later'
        : nextTriage.has(id)
          ? 'triage'
          : nextSub.parentsByChild.has(id)
            ? 'sub-agenda'
            : 'dump';
    const linkTarget = getExternalNoteLinkTarget(task);
    events.push({
      timestamp,
      action: 'added',
      taskId: id,
      title: task.title,
      ...(linkTarget ? { linkTarget } : {}),
      detail: `(${formatDuration(task.duration)}) → ${bucket}`,
    });
  }

  // 2. Deleted tasks
  for (const [id, prevTask] of Object.entries(prev.tasks)) {
    if (getOwnTask(next.tasks, id)) {
      continue;
    }
    const detail = prevNow.has(id)
      ? 'from agenda'
      : prevLater.has(id)
        ? 'from later'
        : prevTriage.has(id)
          ? 'from triage'
          : prevSub.parentsByChild.has(id)
            ? 'from sub-agenda'
            : undefined;
    const linkTarget = getExternalNoteLinkTarget(prevTask);
    events.push({
      timestamp,
      action: 'removed',
      taskId: id,
      title: prevTask.title,
      ...(linkTarget ? { linkTarget } : {}),
      ...(detail ? { detail } : {}),
    });
  }

  // 3. Modified or bucket-transitioned tasks
  for (const [id, nextTask] of Object.entries(next.tasks)) {
    const prevTask = getOwnTask(prev.tasks, id);
    if (!prevTask) {
      continue;
    }

    const linkTarget = getExternalNoteLinkTarget(nextTask);
    const targetField = linkTarget ? { linkTarget } : {};

    if (prevTask.status !== nextTask.status) {
      events.push({
        timestamp,
        action: nextTask.status === 'done' ? 'done' : 'reopened',
        taskId: id,
        title: nextTask.title,
        ...targetField,
      });
    }

    if (prevTask.title !== nextTask.title) {
      events.push({
        timestamp,
        action: 'renamed',
        taskId: id,
        title: nextTask.title,
        ...targetField,
        detail: `"${prevTask.title.replace(/[\r\n]+/g, ' ')}" → "${nextTask.title.replace(/[\r\n]+/g, ' ')}"`,
      });
    }

    if (prevTask.duration !== nextTask.duration) {
      events.push({
        timestamp,
        action: 'resized',
        taskId: id,
        title: nextTask.title,
        ...targetField,
        detail: `${formatDuration(prevTask.duration)} → ${formatDuration(nextTask.duration)}`,
      });
    }

    if (prevTask.anchored !== nextTask.anchored) {
      events.push({
        timestamp,
        action: nextTask.anchored ? 'anchored' : 'unanchored',
        taskId: id,
        title: nextTask.title,
        ...targetField,
        ...(nextTask.anchored && nextTask.due ? { detail: `at ${nextTask.due}` } : {}),
      });
    } else if (prevTask.anchored && nextTask.anchored && prevTask.due !== nextTask.due) {
      events.push({
        timestamp,
        action: 'stone-time',
        taskId: id,
        title: nextTask.title,
        ...targetField,
        detail: `${prevTask.due ?? '—'} → ${nextTask.due ?? '—'}`,
      });
    }

    const wasInNow = prevNow.has(id);
    const isInNow = nextNow.has(id);
    const prevParents = prevSub.parentsByChild.get(id);
    const nextParents = nextSub.parentsByChild.get(id);
    const wasInSub = (prevParents?.size ?? 0) > 0;
    const isInSub = (nextParents?.size ?? 0) > 0;
    const gainedParent =
      isInSub && [...nextParents!].some((parentId) => !prevParents?.has(parentId));
    const lostParent =
      wasInSub && [...prevParents!].some((parentId) => !nextParents?.has(parentId));
    if (wasInNow && !isInNow) {
      if (nextLater.has(id)) {
        events.push({
          timestamp,
          action: 'deferred',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'agenda → later',
        });
      } else {
        events.push({
          timestamp,
          action: 'removed',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: isInSub ? 'agenda → sub-agenda' : 'from agenda',
        });
      }
    } else if (!wasInNow && isInNow) {
      if (prevLater.has(id)) {
        events.push({
          timestamp,
          action: 'promoted',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'later → agenda',
        });
      } else if (prevTriage.has(id)) {
        events.push({
          timestamp,
          action: 'added',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'triage → agenda',
        });
      } else {
        events.push({
          timestamp,
          action: 'added',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: wasInSub ? 'sub-agenda → agenda' : '→ agenda',
        });
      }
    } else {
      // Handles both !wasInNow && !isInNow AND tasks present in root nowOrder (wasInNow && isInNow)
      // that are linked into or unlinked from Sub-Agendas.
      if (!wasInSub && isInSub) {
        events.push({
          timestamp,
          action: 'added',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: prevLater.has(id)
            ? 'later → sub-agenda'
            : prevTriage.has(id)
              ? 'triage → sub-agenda'
              : '→ sub-agenda',
        });
      } else if (wasInSub && !isInSub) {
        events.push({
          timestamp,
          action: 'removed',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'from sub-agenda',
        });
      } else if (gainedParent && lostParent) {
        events.push({
          timestamp,
          action: 'added',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'sub-agenda → sub-agenda',
        });
      } else if (gainedParent) {
        events.push({
          timestamp,
          action: 'added',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: '→ sub-agenda',
        });
      } else if (lostParent) {
        events.push({
          timestamp,
          action: 'removed',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'from sub-agenda',
        });
      } else if (
        prevLater.has(id) &&
        !nextLater.has(id) &&
        !nextTriage.has(id) &&
        !isInNow &&
        !isInSub &&
        nextTask.status !== 'done'
      ) {
        events.push({
          timestamp,
          action: 'removed',
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: 'from later',
        });
      }
    }
  }

  // 4. Agenda ordering changes among tasks remaining in nowOrder (or within a Sub-Agenda)
  const moved = findPrimaryMovedTask(prev.nowOrder, next.nowOrder);
  if (moved) {
    const task = getOwnTask(next.tasks, moved.id);
    if (task) {
      const linkTarget = getExternalNoteLinkTarget(task);
      events.push({
        timestamp,
        action: 'moved',
        taskId: moved.id,
        title: task.title,
        ...(linkTarget ? { linkTarget } : {}),
        detail: `pos ${moved.fromIndex + 1} → ${moved.toIndex + 1}`,
      });
    }
  } else if (prevSub.childrenByParent.size > 0 && nextSub.childrenByParent.size > 0) {
    for (const [parentId, nextChildren] of nextSub.childrenByParent.entries()) {
      const prevChildren = prevSub.childrenByParent.get(parentId);
      if (!prevChildren) {
        continue;
      }
      const subMoved = findPrimaryMovedTask(prevChildren, nextChildren);
      if (subMoved) {
        const task = getOwnTask(next.tasks, subMoved.id);
        if (task) {
          const linkTarget = getExternalNoteLinkTarget(task);
          events.push({
            timestamp,
            action: 'moved',
            taskId: subMoved.id,
            title: task.title,
            ...(linkTarget ? { linkTarget } : {}),
            detail: `sub-agenda pos ${subMoved.fromIndex + 1} → ${subMoved.toIndex + 1}`,
          });
          break;
        }
      }
    }
  }

  return events;
}

export function formatAgendaHistoryLine(
  event: AgendaHistoryEvent,
  timeOptions?: TimeFormatOptions,
): string {
  const time = formatHHMM(event.timestamp, timeOptions);
  const alias = sanitizeWikilinkAlias(event.title);
  const target =
    (event.linkTarget !== undefined ? sanitizeHistoryWikilinkPart(event.linkTarget) : '') ||
    sanitizeHistoryWikilinkPart(event.taskId) ||
    'task';
  const cleanDetail = event.detail ? sanitizeHistoryDetail(event.detail) : '';
  const detail = cleanDetail ? ` ${cleanDetail}` : '';
  return `- \`${time}\` **${event.action}** [[${target}|${alias}]]${detail}`;
}

/**
 * Appends history events into an existing (or new) `agenda-history.md` note,
 * grouped under `## YYYY-MM-DD` date headings.
 */
export function appendAgendaHistoryEntries(
  existingMarkdown: string | null | undefined,
  events: readonly AgendaHistoryEvent[],
  timeOptions?: TimeFormatOptions,
): string {
  const base = existingMarkdown?.trim() ? existingMarkdown.replace(/\r\n?/g, '\n').trimEnd() : HISTORY_HEADER;
  if (events.length === 0) {
    return `${base}\n`;
  }

  const byDate = new Map<string, string[]>();
  for (const event of events) {
    const dateKey = formatLocalIsoDate(event.timestamp, timeOptions);
    let list = byDate.get(dateKey);
    if (!list) {
      list = [];
      byDate.set(dateKey, list);
    }
    list.push(formatAgendaHistoryLine(event, timeOptions));
  }

  let doc = base;
  for (const [dateKey, lines] of byDate.entries()) {
    const heading = `## ${dateKey}`;
    const headingRe = new RegExp(`^## ${dateKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*$`, 'm');
    const headingMatch = headingRe.exec(doc);
    const block = lines.join('\n');
    if (!headingMatch) {
      doc = `${doc}\n\n${heading}\n\n${block}`;
    } else {
      const afterHeadingStart = headingMatch.index + headingMatch[0].length;
      const nextHeadingMatch = doc.slice(afterHeadingStart).match(/\n## /);
      if (nextHeadingMatch && nextHeadingMatch.index !== undefined) {
        const insertAt = afterHeadingStart + nextHeadingMatch.index;
        const prefix = doc.slice(0, insertAt).trimEnd();
        const suffix = doc.slice(insertAt);
        doc = `${prefix}\n${block}${suffix}`;
      } else {
        doc = `${doc.trimEnd()}\n${block}`;
      }
    }
  }

  return `${doc.trimEnd()}\n`;
}
