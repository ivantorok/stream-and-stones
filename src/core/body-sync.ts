// Pure Markdown body helpers: checkbox/wikilink mirroring, link-line insertion/swap and
// code-fence-aware line filtering. Extracted from state.ts (card 095); no behavior change.

import {
  buildTaskLinkIndex,
  resolveLinkedTask,
  toTaskMap,
  type TaskLinkIndex,
} from './graph.js';
import { extractWikilinks, findWikilinks, replaceWikilinks, sanitizeWikilinkAlias } from './parser.js';
import {
  cloneTaskNode,
  getExternalNoteLinkTarget,
  isExternalTask,
  normalizeExternalNotePath,
  type TaskNode,
} from './types.js';

const CHECKBOX_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/;
const PLAIN_CHECKBOX_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+?)\s*$/;
const LIST_WIKILINK_LINE_REGEX = /^\s*[-*+]\s+(?:\[[ xX]\]\s+)?\[\[/;
const BODY_CODE_FENCE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;

function cleanPlainCheckboxTodoText(raw: string): string {
  return raw
    .replace(
      /\s+—\s+(?:\[[^\]]+\]\s+)*(?:\d{1,2}:\d{2}[–-]\d{1,2}:\d{2}\s+)?\(\d+m\)\s*$/,
      '',
    )
    .trim();
}

function setOwnTask(tasks: Record<string, TaskNode>, id: string, task: TaskNode): void {
  if (id === '__proto__') {
    Object.defineProperty(tasks, id, {
      value: task,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  } else {
    tasks[id] = task;
  }
}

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

export function syncReferencingBodyCheckboxes(
  tasks: Record<string, TaskNode>,
  targetTaskId: string,
): void {
  let allTasksMap: ReadonlyMap<string, TaskNode> | null = null;
  let linkIndex: ReturnType<typeof buildTaskLinkIndex> | null = null;
  for (const candidate of Object.values(tasks)) {
    if (isExternalTask(candidate) || !candidate.body || candidate.links.length === 0 || !candidate.body.includes('[')) {
      continue;
    }
    if (!allTasksMap) {
      allTasksMap = toTaskMap(Object.values(tasks));
      linkIndex = buildTaskLinkIndex(allTasksMap);
    }
    const referencesTarget = candidate.links.some(
      (rawLink) => resolveLinkedTask(rawLink, allTasksMap!, linkIndex!)?.id === targetTaskId,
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
        const resolved = resolveLinkedTask(rawLink, allTasksMap, linkIndex!);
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
      const allDone = resolvedNodes.every(
        (node) =>
          (Object.prototype.hasOwnProperty.call(tasks, node.id) ? tasks[node.id]! : node).status ===
          'done',
      );
      const desiredChar = allDone ? 'x' : ' ';
      if (match[2]!.toLowerCase() !== desiredChar) {
        parts[i] = `${match[1]!}${desiredChar}${match[3]!}`;
        changed = true;
      }
    }
    if (changed) {
      setOwnTask(tasks, candidate.id, {
        ...cloneTaskNode(candidate),
        body: parts.join(''),
      });
    }
  }
}

export function stripPathAndMdSuffix(raw: string): string {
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

export function syncReferencingBodyWikilinks(
  tasks: Record<string, TaskNode>,
  targetTaskId: string,
  oldTitle: string,
  newTitle: string,
  preRenameTasksMap: ReadonlyMap<string, TaskNode>,
): void {
  if (oldTitle === newTitle) {
    return;
  }
  const hasAnyReferencingCandidate = Object.values(tasks).some(
    (candidate) =>
      candidate.id !== targetTaskId &&
      !isExternalTask(candidate) &&
      (candidate.links.length > 0 || Boolean(candidate.body && candidate.body.includes('[['))),
  );
  if (!hasAnyReferencingCandidate) {
    return;
  }
  const cleanOldTitle = oldTitle.trim();
  const cleanNewTitle = newTitle.trim();
  const safeNewAlias = sanitizeWikilinkAlias(cleanNewTitle);
  const lowerOldTitle = cleanOldTitle.toLowerCase();
  const lowerSanitizedOldTitle = sanitizeWikilinkAlias(cleanOldTitle).toLowerCase();
  const lowerNewTitle = cleanNewTitle.toLowerCase();
  const preRenameLinkIndex = buildTaskLinkIndex(preRenameTasksMap);
  const postRenameTasksMap = toTaskMap(Object.values(tasks));
  const postRenameLinkIndex = buildTaskLinkIndex(postRenameTasksMap);

  const matchesOldAlias = (raw: string): boolean => {
    const lower = raw.trim().toLowerCase();
    return (
      lower === lowerOldTitle ||
      (lowerSanitizedOldTitle.length > 0 && lower === lowerSanitizedOldTitle)
    );
  };

  const targetNode = preRenameTasksMap.get(targetTaskId);
  const extTarget = targetNode ? getExternalNoteLinkTarget(targetNode) : undefined;
  const canonicalLinkTarget = extTarget ?? targetTaskId;
  const lowerExtTarget = extTarget?.toLowerCase();
  const isExternalTargetMatch = (raw: string): boolean =>
    lowerExtTarget !== undefined &&
    normalizeExternalNotePath(raw).replace(/\.md$/i, '').toLowerCase() === lowerExtTarget;

  let hasTitleCollision = false;
  for (const task of postRenameTasksMap.values()) {
    if (task.id !== targetTaskId && task.title.trim().toLowerCase() === lowerNewTitle) {
      hasTitleCollision = true;
      break;
    }
  }
  const canUseTitleTarget =
    safeNewAlias.length > 0 &&
    safeNewAlias === cleanNewTitle &&
    !/[|#[\]]/.test(safeNewAlias) &&
    !hasTitleCollision &&
    resolveLinkedTask(safeNewAlias, postRenameTasksMap, postRenameLinkIndex)?.id === targetTaskId;

  for (const candidate of Object.values(tasks)) {
    if (candidate.id === targetTaskId || isExternalTask(candidate)) {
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
    const lowerBody = hasBodyWikilinks ? candidate.body!.toLowerCase() : '';
    const mayReference =
      hasMatchingHeadLink ||
      (hasBodyWikilinks &&
        (lowerBody.includes(lowerOldTitle) ||
          (lowerSanitizedOldTitle.length > 0 && lowerBody.includes(lowerSanitizedOldTitle))));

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
          const isExtTarget = isExternalTargetMatch(withoutHeading);
          const resolvedBeforeRename = resolveLinkedTask(
            withoutHeading,
            preRenameTasksMap,
            preRenameLinkIndex,
          );
          const resolvesToTarget = resolvedBeforeRename?.id === targetTaskId;

          if (!isDirectIdMatch && !isExtTarget && !resolvesToTarget) {
            return fullMatch;
          }

          // Direct ID links and clickable external note path links must preserve the file/Vault
          // target so Obsidian wikilinks never dangle; update or attach the display alias instead.
          if (isDirectIdMatch || isExtTarget) {
            if (aliasPart !== null && matchesOldAlias(aliasPart)) {
              bodyChanged = true;
              return `[[${targetPart}|${safeNewAlias}]]`;
            }
            if (
              aliasPart === null &&
              (matchesOldAlias(withoutHeading) ||
                (isExtTarget &&
                  (matchesOldAlias(strippedTarget) || safeNewAlias !== cleanOldTitle)))
            ) {
              bodyChanged = true;
              return `[[${targetPart}|${safeNewAlias}]]`;
            }
            return fullMatch;
          }

          // Pure title-based wikilink (e.g. `[[Old Title]]`, `[[Old Title.md]]`) resolved to targetTaskId.
          // If the new title contains wikilink syntax characters (`|`, `#`, `[`, `]`), was altered
          // during alias sanitization (e.g. `[[`/`]]`/newline), collides with another task title,
          // or fails to resolve back to targetTaskId, upgrade to an explicit `[[targetTaskId|alias]]`.
          bodyChanged = true;
          if (!canUseTitleTarget) {
            const effectiveAlias =
              aliasPart !== null && !matchesOldAlias(aliasPart)
                ? aliasPart
                : safeNewAlias;
            return `[[${canonicalLinkTarget}${headingPart}|${effectiveAlias}]]`;
          }
          const nextTarget = `${safeNewAlias}${headingPart}`;
          const nextAlias =
            aliasPart !== null && !matchesOldAlias(aliasPart)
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
      if (trimmed === targetTaskId || stripped === targetTaskId || isExternalTargetMatch(trimmed)) {
        return l;
      }
      if (resolveLinkedTask(trimmed, preRenameTasksMap, preRenameLinkIndex)?.id === targetTaskId) {
        headChanged = true;
        return canUseTitleTarget ? cleanNewTitle : canonicalLinkTarget;
      }
      return l;
    });

    if (bodyChanged || headChanged) {
      const nextBodyLinks = updatedBody ? extractWikilinks(updatedBody) : [];
      const prevBodySet = new Set(candidate.body ? extractWikilinks(candidate.body) : []);
      const preservedHead = remappedHeadLinks.filter(
        (l, idx) => !prevBodySet.has(candidate.links[idx]!),
      );
      setOwnTask(tasks, candidate.id, {
        ...cloneTaskNode(candidate),
        body: updatedBody,
        links: mergeParentBodyAndHeadLinks(
          nextBodyLinks,
          bodyChanged ? remappedHeadLinks : preservedHead,
          postRenameTasksMap,
          new Set([candidate.id]),
          postRenameLinkIndex,
        ),
      });
    }
  }
}

export function insertWikilinkLineIntoBody(
  body: string | undefined,
  parentTitle: string,
  newTaskId: string,
  newTaskTitle: string,
  allTasks: ReadonlyMap<string, TaskNode>,
  placement: { readonly afterTaskId?: string | null; readonly beforeTaskId?: string | null },
  newTaskStatus: 'todo' | 'done' = 'todo',
  linkIndex?: TaskLinkIndex,
): string {
  const baseBody = body !== undefined && body.length > 0 ? body : `# ${parentTitle}\n`;
  const hasTrailingNewline = baseBody.endsWith('\n');
  const lines = baseBody.replace(/\r?\n$/, '').split(/\r?\n/);

  let activeIndex = linkIndex;
  const resolveLink = (rawLink: string): TaskNode | undefined => {
    if (!activeIndex && !allTasks.has(rawLink)) {
      activeIndex = buildTaskLinkIndex(allTasks);
    }
    return resolveLinkedTask(rawLink, allTasks, activeIndex);
  };

  const findLineIndexForTaskId = (targetId: string): number => {
    const fenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (advanceCodeFenceState(line, fenceState)) {
        continue;
      }
      const lineLinks = extractWikilinks(line);
      for (const link of lineLinks) {
        if (resolveLink(link)?.id === targetId) {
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

export function swapLinkedLinesInBody(
  body: string | undefined,
  taskIdA: string,
  taskIdB: string,
  allTasks: ReadonlyMap<string, TaskNode>,
  linkIndex?: TaskLinkIndex,
): string | undefined {
  if (!body) {
    return body;
  }
  const hasTrailingNewline = body.endsWith('\n');
  const lines = body.replace(/\r?\n$/, '').split(/\r?\n/);

  let activeIndex = linkIndex;
  const resolveLink = (rawLink: string): TaskNode | undefined => {
    if (!activeIndex && !allTasks.has(rawLink)) {
      activeIndex = buildTaskLinkIndex(allTasks);
    }
    return resolveLinkedTask(rawLink, allTasks, activeIndex);
  };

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
      const resolvedId = resolveLink(rawLink)?.id;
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
        const resolvedId = resolveLink(target)?.id;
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

export function mergeParentBodyAndHeadLinks(
  bodyLinks: readonly string[],
  preservedHeadLinks: readonly string[],
  allTasksMap: ReadonlyMap<string, TaskNode>,
  excludeIds?: ReadonlySet<string>,
  linkIndex?: TaskLinkIndex,
): string[] {
  const merged: string[] = [];
  const seenRaw = new Set<string>();
  const seenResolvedIds = new Set<string>();
  let activeIndex = linkIndex;
  const append = (rawLink: string): void => {
    if (!activeIndex && !allTasksMap.has(rawLink)) {
      activeIndex = buildTaskLinkIndex(allTasksMap);
    }
    const resolved = resolveLinkedTask(rawLink, allTasksMap, activeIndex);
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

export function filterBodyLinesOutsideCodeFences(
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

/**
 * Unlinks every task ID in `removeIds` from a parent task's Markdown body outside code fences:
 * - Drops plain checkbox lines (`- [ ] Task A`) that resolve to a removed ID (matching `getDirectLinkedTaskIds`).
 * - Drops lines whose wikilinks all resolve to removed IDs.
 * - On multi-wikilink lines containing sibling non-removed links (e.g. `- [[done]] and [[todo]]`),
 *   unwraps only the removed wikilinks to plain display text so sibling links and prose stay intact
 *   while removed targets never remain linked in the body.
 */
export function unlinkTasksFromParentBody(
  body: string,
  removeIds: ReadonlySet<string>,
  resolve: (rawLink: string) => TaskNode | undefined,
): string {
  if (removeIds.size === 0 || body.length === 0) {
    return body;
  }
  const hasTrailingNewline = body.endsWith('\n');
  const rawLines = body.replace(/\r?\n$/, '').split(/\r?\n/);
  const fenceState: { char: '`' | '~' | null; len: number } = { char: null, len: 0 };
  const keptLines: string[] = [];

  for (const line of rawLines) {
    if (advanceCodeFenceState(line, fenceState)) {
      keptLines.push(line);
      continue;
    }
    const lineLinks = extractWikilinks(line);
    if (lineLinks.length === 0) {
      const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
      if (cbMatch) {
        const todoTitle = cleanPlainCheckboxTodoText(cbMatch[4]!);
        if (todoTitle.length > 0) {
          const resolved = resolve(todoTitle);
          if (resolved && removeIds.has(resolved.id)) {
            continue;
          }
        }
      }
      keptLines.push(line);
      continue;
    }

    let removedCount = 0;
    for (const rawLink of lineLinks) {
      const resolved = resolve(rawLink);
      if (resolved && removeIds.has(resolved.id)) {
        removedCount++;
      }
    }
    if (removedCount === 0) {
      keptLines.push(line);
      continue;
    }
    if (removedCount === lineLinks.length) {
      continue;
    }

    const updatedLine = replaceWikilinks(line, (fullMatch, inner: string) => {
      const pipeIdx = inner.indexOf('|');
      const targetPart = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
      const aliasPart = pipeIdx === -1 ? null : inner.slice(pipeIdx + 1);
      const withoutHeading = (targetPart.split('#')[0] ?? '').trim();
      const resolved = resolve(withoutHeading);
      if (!resolved || !removeIds.has(resolved.id)) {
        return fullMatch;
      }
      const display = (aliasPart?.trim() || resolved.title || withoutHeading).replace(
        /\[\[|\]\]/g,
        '',
      );
      return display;
    });
    keptLines.push(updatedLine);
  }

  return keptLines.join('\n') + (hasTrailingNewline ? '\n' : '');
}
