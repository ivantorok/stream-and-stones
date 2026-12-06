import { describe, expect, it } from 'vitest';
import {
  AGENDA_HISTORY_FILENAME,
  CoreStateMachine,
  appendAgendaHistoryEntries,
  areTasksEqual,
  cloneTaskNode,
  deriveAgendaHistoryEvents,
  diffModifiedTasks,
  diffRemovedTaskIds,
  extractWorkspaceMeta,
  findWikilinks,
  formatAgendaHistoryLine,
  formatLocalIsoDate,
  isAgendaHistoryMarkdown,
  isExternalTask,
  isWorkspaceMetaMarkdown,
  parseTaskMarkdown,
  parseWorkspaceMetaMarkdown,
  reconcileEngineState,
  serializeWorkspaceMetaMarkdown,
  type AgendaHistoryAction,
  type AgendaHistoryEvent,
  type EngineState,
  type ExternalTaskMeta,
  type TaskNode,
  type TimeFormatOptions,
  type WorkflowPhase,
  type WorkspaceMeta,
} from '../../src/core/index.js';

/** Deterministic mulberry32 PRNG so failures are reproducible by seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

function shuffle<T>(r: () => number, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const HOSTILE_TITLES = [
  'Alpha',
  'Write spec',
  'Release #2',
  'A | B',
  'A | B | C',
  'Review [[PR]]',
  'Double [[a]] and [[b]]',
  'Check ]] now',
  'Triple ]]] end',
  'Quad ]]]] end',
  'Open [[ bracket',
  'Fix [WIP]',
  'End]',
  ']',
  '[',
  ']]',
  '[[',
  'Line1\nLine2',
  'Line1\r\n## 2026-12-03\r\nLine2',
  'Review ## 2026-12-05 agenda',
  '## 2026-12-02',
  '   ',
  '',
  '"quoted"',
  "it's `code`: {obj}",
  'back\\slash',
  'émoji ✓ 🚀',
  '日本語タスク',
];

const HOSTILE_PATHS = [
  'Projects/Spec.md',
  'Notes/Daily Note.md',
  'deep/nested/folder/Task [WIP].md',
  'path\\with\\backslashes.md',
  '/leading/slash.md',
  'weird/A | B.md',
  'weird/Review [[PR]].md',
  'weird/End].md',
  'weird/Line1\nLine2.md',
  'NoExtension',
  '.md',
  '   ',
  '日本語/メモ.md',
];

const HISTORY_ACTIONS: readonly AgendaHistoryAction[] = [
  'added',
  'done',
  'reopened',
  'removed',
  'deferred',
  'promoted',
  'moved',
  'resized',
  'renamed',
  'anchored',
  'unanchored',
  'stone-time',
];

const TIME_ZONES = ['UTC', 'America/New_York', 'Europe/Budapest', 'Asia/Tokyo', 'Pacific/Auckland'];

const PROTO_KEYS = ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__'];

function setRecordEntry(record: Record<string, TaskNode>, id: string, task: TaskNode): void {
  if (id === '__proto__') {
    Object.defineProperty(record, id, {
      value: task,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  } else {
    record[id] = task;
  }
}

function cloneStateDeep(state: EngineState): EngineState {
  const tasks: Record<string, TaskNode> = {};
  for (const [id, task] of Object.entries(state.tasks)) {
    setRecordEntry(tasks, id, cloneTaskNode(task));
  }
  return {
    phase: state.phase,
    tasks,
    triageQueue: [...state.triageQueue],
    nowOrder: [...state.nowOrder],
    laterOrder: [...state.laterOrder],
  };
}

function makeTask(overrides: Partial<TaskNode> & { id: string }): TaskNode {
  return {
    id: overrides.id,
    title: overrides.title ?? `Task ${overrides.id}`,
    status: overrides.status ?? 'todo',
    anchored: overrides.anchored ?? false,
    ...(overrides.due !== undefined ? { due: overrides.due } : {}),
    ...(overrides.completedAt !== undefined ? { completedAt: overrides.completedAt } : {}),
    duration: overrides.duration ?? 15,
    ...(overrides.body !== undefined ? { body: overrides.body } : {}),
    links: overrides.links ? [...overrides.links] : [],
    ...(overrides.extraFrontmatter !== undefined
      ? { extraFrontmatter: [...overrides.extraFrontmatter] }
      : {}),
    ...(overrides.externalPath !== undefined ? { externalPath: overrides.externalPath } : {}),
    ...(overrides.readOnly !== undefined ? { readOnly: overrides.readOnly } : {}),
  };
}

function parseHistorySections(doc: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let currentDate: string | null = null;
  for (const line of doc.split('\n')) {
    const headingMatch = line.match(/^## (\d{4}-\d{2}-\d{2})[ \t]*$/);
    if (headingMatch) {
      const key = headingMatch[1]!;
      currentDate = key;
      if (!sections.has(key)) {
        sections.set(key, []);
      }
      continue;
    }
    if (line.startsWith('## ')) {
      currentDate = null;
      continue;
    }
    if (currentDate !== null && line.startsWith('- ')) {
      sections.get(currentDate)!.push(line);
    }
  }
  return sections;
}

describe('Fuzz: core/agenda-history invariants (seeded)', () => {
  it('isAgendaHistoryMarkdown recognizes valid frontmatter and rejects spoofed/empty-frontmatter/body markers', () => {
    const r = rng(0x150a);
    const keyCases = [
      'stream-and-stones-history: true',
      'STREAM-AND-STONES-HISTORY: TRUE',
      '  stream-and-stones-history :   true  ',
      'stream-and-stones-history: True',
    ];
    const extraFmLines = [
      'title: "Agenda History"',
      'tags: [log, daily]',
      'version: 1',
      '# comment',
      'note: "---"',
    ];
    const bodies = [
      '',
      '# Agenda History\n',
      '## 2026-12-05\n\n- `09:00` **added** [[a|A]]\n',
      '---\nstream-and-stones-history: false\n---\n',
    ];

    for (let i = 0; i < 600; i++) {
      const eol = r() < 0.5 ? '\n' : '\r\n';
      const bom = r() < 0.3 ? '\uFEFF' : '';
      const trailOpen = r() < 0.3 ? '  \t' : '';
      const trailClose = r() < 0.3 ? ' \t ' : '';
      const extrasBefore = r() < 0.5 ? [pick(r, extraFmLines)] : [];
      const extrasAfter = r() < 0.5 ? [pick(r, extraFmLines)] : [];
      const fm = [...extrasBefore, pick(r, keyCases), ...extrasAfter].join(eol);
      const doc = `${bom}---${trailOpen}${eol}${fm}${eol}---${trailClose}${eol}${pick(r, bodies)}`;
      expect(isAgendaHistoryMarkdown(doc), `valid seed iter=${i}`).toBe(true);
    }

    const falseCases = [
      'stream-and-stones-history: false',
      'stream-and-stones-history: trueish',
      'stream-and-stones-history: "true"',
      'other-stream-and-stones-history: true',
      'id: t-1\ntitle: stream-and-stones-history: true',
    ];
    for (let i = 0; i < 600; i++) {
      const eol = r() < 0.5 ? '\n' : '\r\n';
      const bom = r() < 0.3 ? '\uFEFF' : '';
      const mode = i % 5;
      let doc: string;
      if (mode === 0) {
        // Plain body without frontmatter
        doc = `${bom}# Notes${eol}stream-and-stones-history: true${eol}`;
      } else if (mode === 1) {
        // Non-matching frontmatter with marker in body
        doc = `${bom}---${eol}${pick(r, falseCases)}${eol}---${eol}stream-and-stones-history: true${eol}---${eol}`;
      } else if (mode === 2) {
        // Empty frontmatter followed by marker + horizontal rule in body
        doc = `${bom}---${eol}---${eol}stream-and-stones-history: true${eol}---${eol}`;
      } else if (mode === 3) {
        // Unclosed frontmatter
        doc = `${bom}---${eol}stream-and-stones-history: true${eol}# Heading`;
      } else {
        // Blank-line frontmatter followed by marker + horizontal rule
        doc = `${bom}---${eol}${eol}---${eol}stream-and-stones-history: true${eol}---${eol}`;
      }
      expect(isAgendaHistoryMarkdown(doc), `false seed iter=${i} mode=${mode}`).toBe(false);
    }
  });

  it('formatAgendaHistoryLine always emits a single line with a clean non-leaking wikilink across hostile inputs', () => {
    const r = rng(0x150b);
    for (let i = 0; i < 2000; i++) {
      const ts = new Date(Date.UTC(2026, 0, 1) + Math.floor(r() * 365 * 24 * 60) * 60_000);
      const action = pick(r, HISTORY_ACTIONS);
      const taskId = `task-${i % 25}-${Math.floor(r() * 999)}`;
      const title =
        r() < 0.75
          ? pick(r, HOSTILE_TITLES)
          : `${pick(r, HOSTILE_TITLES)} ${pick(r, HOSTILE_TITLES)}`;
      const hasLinkTarget = r() < 0.35;
      const linkTarget = hasLinkTarget ? pick(r, HOSTILE_PATHS) : undefined;
      const detail =
        r() < 0.5
          ? undefined
          : r() < 0.5
            ? `"${pick(r, HOSTILE_TITLES)}" → "${pick(r, HOSTILE_TITLES)}"`
            : pick(r, ['(15m) → agenda', 'pos 1 → 3', 'from agenda', `at 2026-12-05T10:00:00\n## 2026-12-06`]);
      const tz = pick(r, TIME_ZONES);

      const event: AgendaHistoryEvent = {
        timestamp: ts,
        action,
        taskId,
        title,
        ...(linkTarget !== undefined ? { linkTarget } : {}),
        ...(detail !== undefined ? { detail } : {}),
      };

      const line = formatAgendaHistoryLine(event, { timeZone: tz });

      // Must be strictly single-line so bullets and date headings can never be forged
      expect(line, `newline in line iter=${i}`).not.toMatch(/[\r\n]/);

      // Must match canonical prefix
      const prefixRe = new RegExp(`^- \`\\d{2}:\\d{2}\` \\*\\*${action}\\*\\* `);
      expect(line, `bad prefix iter=${i}`).toMatch(prefixRe);
      const prefixLen = line.match(prefixRe)![0].length;

      // Primary wikilink must start right after prefix, contain target|alias, and never leak trailing ]
      const links = findWikilinks(line);
      expect(links.length, `missing wikilink iter=${i}: ${line}`).toBeGreaterThanOrEqual(1);
      const first = links[0]!;
      expect(first.start, `wikilink shifted iter=${i}: ${line}`).toBe(prefixLen);
      const afterChar = line[first.end];
      expect(
        afterChar === undefined || afterChar === ' ',
        `trailing leak after wikilink iter=${i}: ${line}`,
      ).toBe(true);

      const pipeIdx = first.inner.indexOf('|');
      expect(pipeIdx, `missing alias separator iter=${i}: ${line}`).toBeGreaterThan(0);
      const targetPart = first.inner.slice(0, pipeIdx);
      const aliasPart = first.inner.slice(pipeIdx + 1);
      expect(targetPart.length, `empty target iter=${i}: ${line}`).toBeGreaterThan(0);
      expect(aliasPart.length, `empty alias iter=${i}: ${line}`).toBeGreaterThan(0);
      expect(aliasPart, `nested pipe in alias iter=${i}: ${line}`).not.toContain('|');
      expect(aliasPart, `nested [[ in alias iter=${i}: ${line}`).not.toContain('[[');
      expect(aliasPart, `nested ]] in alias iter=${i}: ${line}`).not.toContain(']]');
    }
  });

  it('appendAgendaHistoryEntries preserves monotonic append durability, unique date headings, and isolation across out-of-order multi-batch appends', () => {
    const r = rng(0x150c);
    const dayPool = [
      Date.UTC(2026, 11, 1),
      Date.UTC(2026, 11, 2),
      Date.UTC(2026, 11, 3),
      Date.UTC(2026, 11, 4),
      Date.UTC(2026, 11, 5),
    ];

    for (let trial = 0; trial < 300; trial++) {
      const tz = pick(r, TIME_ZONES);
      const timeOpts: TimeFormatOptions = { timeZone: tz };
      const initialChoice = trial % 4;
      let doc: string | null | undefined =
        initialChoice === 0
          ? null
          : initialChoice === 1
            ? undefined
            : initialChoice === 2
              ? '   \r\n  '
              : '\uFEFF  ';

      const expectedByDate = new Map<string, string[]>();
      const batches = 1 + Math.floor(r() * 6);

      for (let b = 0; b < batches; b++) {
        const count = Math.floor(r() * 6);
        const events: AgendaHistoryEvent[] = [];
        for (let k = 0; k < count; k++) {
          const dayBase = pick(r, dayPool);
          const minuteOffset = Math.floor(r() * 24 * 60);
          const ts = new Date(dayBase + minuteOffset * 60_000);
          const title = pick(r, HOSTILE_TITLES);
          const detail =
            r() < 0.4
              ? `"${pick(r, HOSTILE_TITLES)}" → "${pick(r, HOSTILE_TITLES)}"`
              : r() < 0.5
                ? '(15m) → agenda'
                : undefined;
          const event: AgendaHistoryEvent = {
            timestamp: ts,
            action: pick(r, HISTORY_ACTIONS),
            taskId: `t-${trial}-${b}-${k}`,
            title,
            ...(r() < 0.25 ? { linkTarget: pick(r, HOSTILE_PATHS) } : {}),
            ...(detail !== undefined ? { detail } : {}),
          };
          events.push(event);

          const dateKey = formatLocalIsoDate(ts, timeOpts);
          const line = formatAgendaHistoryLine(event, timeOpts);
          let arr = expectedByDate.get(dateKey);
          if (!arr) {
            arr = [];
            expectedByDate.set(dateKey, arr);
          }
          arr.push(line);
        }

        const nextDoc = appendAgendaHistoryEntries(doc, events, timeOpts);
        expect(nextDoc.endsWith('\n'), `trailing newline trial=${trial} b=${b}`).toBe(true);
        expect(nextDoc.includes('\r'), `no CR trial=${trial} b=${b}`).toBe(false);
        expect(isAgendaHistoryMarkdown(nextDoc), `history frontmatter trial=${trial} b=${b}`).toBe(true);

        // Appending zero events to an already-normalized doc must be an exact no-op
        expect(appendAgendaHistoryEntries(nextDoc, [], timeOpts)).toBe(nextDoc);

        // No duplicate date headings anywhere in the document
        const headingMatches = [...nextDoc.matchAll(/^## (\d{4}-\d{2}-\d{2})[ \t]*$/gm)].map(
          (m) => m[1]!,
        );
        expect(
          new Set(headingMatches).size,
          `duplicate date heading trial=${trial} b=${b}: ${headingMatches.join(',')}`,
        ).toBe(headingMatches.length);
        expect(headingMatches.length).toBe(expectedByDate.size);

        // Every expected entry is under its exact date heading in exact insertion order
        const parsed = parseHistorySections(nextDoc);
        expect(parsed.size).toBe(expectedByDate.size);
        for (const [dateKey, lines] of expectedByDate.entries()) {
          expect(parsed.get(dateKey), `section mismatch trial=${trial} b=${b} date=${dateKey}`).toEqual(
            lines,
          );
        }

        // Also simulate CRLF round-trip from another platform on alternating batches
        doc = b % 2 === 1 ? nextDoc.replace(/\n/g, '\r\n') : nextDoc;
      }

      // Resulting history file must never be ingested as an Agenda/Triage list
      if (typeof doc === 'string') {
        const machine = new CoreStateMachine();
        const preview = machine.previewLinkFile(doc, 'agenda');
        expect(preview.taskIds).toEqual([]);
      }
    }
  });

  it('deriveAgendaHistoryEvents matches CoreStateMachine transitions, stays empty on no-op clones, and handles prototype-key IDs', () => {
    const r = rng(0x150d);

    for (let trial = 0; trial < 80; trial++) {
      let idSeq = 0;
      const machine = new CoreStateMachine({
        idGenerator: () => `id-${trial}-${++idSeq}`,
        timeZone: 'UTC',
      });
      const baseTime = new Date(Date.UTC(2026, 11, 5, 8, 0, 0));
      let historyDoc: string | null = null;

      for (let step = 0; step < 35; step++) {
        const now = new Date(baseTime.getTime() + step * 60_000);
        const before = machine.state;
        const beforeSnap = cloneStateDeep(before);

        // Identical-content clone must emit zero events
        expect(deriveAgendaHistoryEvents(before, beforeSnap, now)).toEqual([]);
        expect(deriveAgendaHistoryEvents(before, before, now)).toEqual([]);

        const op = Math.floor(r() * 14);
        const allIds = Object.keys(before.tasks);
        const nowIds = before.nowOrder;
        const laterIds = before.laterOrder;

        try {
          if (op === 0) {
            machine.captureThought(pick(r, HOSTILE_TITLES) || 'Captured', now);
          } else if (op === 1) {
            machine.finishDump();
          } else if (op === 2 && before.triageQueue.length > 0) {
            machine.triageNext(r() < 0.7 ? 'now' : 'later');
          } else if (op === 3) {
            const title = pick(r, HOSTILE_TITLES).trim() || 'Quick task';
            machine.appendThought(title, now, { target: 'now-after' });
          } else if (op === 4) {
            const extPath = pick(r, ['Projects/Spec.md', 'Notes/Daily [WIP].md', 'Refs/A | B.md']);
            machine.addExternalNote(extPath, {
              title: pick(r, HOSTILE_TITLES).trim() || 'External',
              placement: { target: 'now-after' },
            });
          } else if (op === 5 && allIds.length > 0) {
            const id = pick(r, allIds);
            const t = before.tasks[id]!;
            machine.setStatus(id, t.status === 'todo' ? 'done' : 'todo', now);
          } else if (op === 6 && allIds.length > 0) {
            const id = pick(r, allIds);
            const newTitle = pick(r, HOSTILE_TITLES).trim() || 'Renamed';
            if (!isExternalTask(before.tasks[id]!)) {
              machine.updateTaskTitle(id, newTitle);
            }
          } else if (op === 7 && allIds.length > 0) {
            const id = pick(r, allIds);
            machine.stepTaskDuration(id, r() < 0.5 ? 1 : -1);
          } else if (op === 8 && nowIds.length > 0) {
            const id = pick(r, nowIds);
            const t = before.tasks[id]!;
            if (!t.anchored) {
              machine.anchorAsStone(id, `2026-12-05T${String(10 + (step % 10)).padStart(2, '0')}:00:00Z`);
            } else {
              machine.unanchorStone(id);
            }
          } else if (op === 9 && nowIds.length >= 2) {
            const id = pick(r, nowIds);
            const toIdx = Math.floor(r() * nowIds.length);
            machine.reorderNow(id, toIdx);
          } else if (op === 10 && nowIds.length > 0) {
            const id = pick(r, nowIds);
            if (before.tasks[id]!.status === 'todo') {
              machine.deferNowToLater(id);
            }
          } else if (op === 11 && laterIds.length > 0) {
            machine.promoteLaterToNow(pick(r, laterIds));
          } else if (op === 12 && nowIds.length > 0) {
            machine.removeFromAgenda(pick(r, nowIds));
          } else if (op === 13) {
            if (r() < 0.7 && machine.canUndo) {
              machine.undo();
            } else if (machine.canRedo) {
              machine.redo();
            }
          }
        } catch {
          // Expected validation throws on invalid ops; state must remain unchanged
        }

        const after = machine.state;
        const events = deriveAgendaHistoryEvents(before, after, now);

        // Input states must never be mutated
        expect(before).toEqual(beforeSnap);

        // Verify structural correspondence for added/removed/status/title/duration
        for (const [id, nextTask] of Object.entries(after.tasks)) {
          const prevTask = Object.prototype.hasOwnProperty.call(before.tasks, id)
            ? before.tasks[id]
            : undefined;
          if (!prevTask) {
            expect(events.some((e) => e.action === 'added' && e.taskId === id)).toBe(true);
            continue;
          }
          if (prevTask.status !== nextTask.status) {
            const expectedAction = nextTask.status === 'done' ? 'done' : 'reopened';
            expect(events.some((e) => e.action === expectedAction && e.taskId === id)).toBe(true);
          }
          if (prevTask.title !== nextTask.title) {
            expect(events.some((e) => e.action === 'renamed' && e.taskId === id)).toBe(true);
          }
          if (prevTask.duration !== nextTask.duration) {
            expect(events.some((e) => e.action === 'resized' && e.taskId === id)).toBe(true);
          }
        }
        for (const id of Object.keys(before.tasks)) {
          if (!Object.prototype.hasOwnProperty.call(after.tasks, id)) {
            expect(events.some((e) => e.action === 'removed' && e.taskId === id)).toBe(true);
          }
        }

        // Verify exact moved-event correspondence on common nowOrder elements
        const beforeNowSet = new Set(before.nowOrder);
        const afterNowSet = new Set(after.nowOrder);
        const commonBefore = before.nowOrder.filter((id) => afterNowSet.has(id));
        const commonAfter = after.nowOrder.filter((id) => beforeNowSet.has(id));
        const relativeOrderChanged =
          commonBefore.length > 1 &&
          commonBefore.length === commonAfter.length &&
          commonBefore.some((id, idx) => commonAfter[idx] !== id);
        expect(events.some((e) => e.action === 'moved')).toBe(relativeOrderChanged);

        // Feed every batch directly into appendAgendaHistoryEntries
        if (events.length > 0) {
          historyDoc = appendAgendaHistoryEntries(historyDoc, events, { timeZone: 'UTC' });
          expect(isAgendaHistoryMarkdown(historyDoc)).toBe(true);
          expect(historyDoc.includes('\r')).toBe(false);
        }
      }
    }

    // Prototype-property task IDs must be tracked accurately as own properties
    for (const key of PROTO_KEYS) {
      const empty: EngineState = {
        phase: 'agenda',
        tasks: {},
        triageQueue: [],
        nowOrder: [],
        laterOrder: [],
      };
      const withProto: EngineState = {
        phase: 'agenda',
        tasks: { [key]: makeTask({ id: key, title: `Proto ${key}` }) },
        triageQueue: [],
        nowOrder: [key],
        laterOrder: [],
      };
      const addEvents = deriveAgendaHistoryEvents(empty, withProto, new Date('2026-12-05T10:00:00Z'));
      expect(addEvents.some((e) => e.action === 'added' && e.taskId === key)).toBe(true);

      const remEvents = deriveAgendaHistoryEvents(withProto, empty, new Date('2026-12-05T10:05:00Z'));
      expect(remEvents.some((e) => e.action === 'removed' && e.taskId === key)).toBe(true);
    }
  });

  it('prevents empty-frontmatter spoofing in isWorkspaceMetaMarkdown, parseWorkspaceMetaMarkdown, and parseTaskMarkdown', () => {
    const spoofedMeta = [
      '---',
      '---',
      'type: "stream-and-stones-workspace"',
      'phase: "agenda"',
      '---',
      '',
      '## Now',
      '- [[t1]]',
    ].join('\n');
    expect(isWorkspaceMetaMarkdown(spoofedMeta)).toBe(false);
    expect(parseWorkspaceMetaMarkdown(spoofedMeta)).toBeNull();

    const spoofedTask = [
      '---',
      '---',
      'id: "spoof-1"',
      'title: "Spoofed Body"',
      '---',
    ].join('\n');
    expect(() => parseTaskMarkdown(spoofedTask)).toThrow(/Frontmatter field "id" is required/i);
  });

  it('deriveAgendaHistoryEvents maintains Sub-Agenda transition invariants across randomized grouping, linking, reordering, and ungrouping (161)', () => {
    const r = rng(0x161a);

    for (let trial = 0; trial < 40; trial++) {
      let idSeq = 0;
      const machine = new CoreStateMachine({
        idGenerator: () => `sub-${trial}-${++idSeq}`,
        timeZone: 'UTC',
      });
      const baseTime = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));
      let historyDoc: string | null = null;

      // Seed initial root tasks
      for (let k = 0; k < 4; k++) {
        machine.appendThought(`Root ${k}`, baseTime, { target: 'now-after' });
      }
      machine.appendThought('Later Seed', baseTime, { target: 'later' });

      for (let step = 0; step < 30; step++) {
        const now = new Date(baseTime.getTime() + (step + 1) * 60_000);
        const before = machine.state;
        const allIds = Object.keys(before.tasks);
        const nonExternalIds = allIds.filter((id) => !isExternalTask(before.tasks[id]!));
        const op = Math.floor(r() * 9);

        try {
          if (op === 0 && nonExternalIds.length > 0) {
            const parentId = pick(r, nonExternalIds);
            const sub = machine.addSubtaskToParent(
              parentId,
              pick(r, HOSTILE_TITLES).trim() || 'Subtask',
              {},
              now,
            );
            const evs = deriveAgendaHistoryEvents(before, machine.state, now);
            expect(
              evs.some(
                (e) =>
                  e.action === 'added' &&
                  e.taskId === sub.id &&
                  e.detail?.endsWith('→ sub-agenda'),
              ),
            ).toBe(true);
          } else if (op === 1 && nonExternalIds.length >= 2) {
            const parentId = pick(r, nonExternalIds);
            const childId = pick(
              r,
              allIds.filter((id) => id !== parentId),
            );
            machine.addExistingSubtaskToParent(parentId, childId);
          } else if (op === 2 && nonExternalIds.length > 0) {
            const parentId = pick(r, nonExternalIds);
            const parent = before.tasks[parentId]!;
            if (parent.links.length >= 2) {
              const childId = pick(r, parent.links);
              if (before.tasks[childId] && before.tasks[childId]!.status === 'todo') {
                machine.reorderSubtaskInParent(parentId, childId, r() < 0.5 ? 1 : -1);
              }
            }
          } else if (op === 3 && before.nowOrder.length >= 2) {
            const picked = shuffle(r, before.nowOrder).slice(0, 2);
            machine.groupTasksIntoNewParent(
              picked,
              pick(r, HOSTILE_TITLES).trim() || 'Group',
              { timestamp: now },
            );
          } else if (op === 4 && nonExternalIds.length > 0) {
            const parentId = pick(r, nonExternalIds);
            const parent = before.tasks[parentId]!;
            if (parent.links.length > 0) {
              const childId = pick(r, parent.links);
              if (before.tasks[childId]) {
                const otherParents = nonExternalIds.filter((id) => id !== parentId && id !== childId);
                const dest =
                  r() < 0.5 && otherParents.length > 0
                    ? ({ target: 'parent', targetParentId: pick(r, otherParents) } as const)
                    : ({ target: 'root' } as const);
                machine.elevateTasksFromSubAgenda([childId], parentId, dest);
              }
            }
          } else if (op === 5 && before.nowOrder.length > 0) {
            const parentId = pick(r, before.nowOrder);
            if (before.tasks[parentId]?.links.length) {
              machine.ungroupParentTask(parentId);
            }
          } else if (op === 6 && nonExternalIds.length > 0) {
            const parentId = pick(r, nonExternalIds);
            const parent = before.tasks[parentId]!;
            if (parent.links.length > 0) {
              const childId = pick(r, parent.links);
              if (before.tasks[childId]) {
                machine.removeFromAgenda(childId, parentId);
              }
            }
          } else if (op === 7 && machine.canUndo) {
            machine.undo();
          } else if (op === 8 && machine.canRedo) {
            machine.redo();
          }
        } catch {
          // Validation errors (e.g. cycle guards) leave state untouched
        }

        const after = machine.state;
        const events = deriveAgendaHistoryEvents(before, after, now);
        for (const ev of events) {
          const line = formatAgendaHistoryLine(ev, { timeZone: 'UTC' });
          expect(line).not.toMatch(/[\r\n]/);
        }
        if (events.length > 0) {
          historyDoc = appendAgendaHistoryEntries(historyDoc, events, { timeZone: 'UTC' });
          expect(isAgendaHistoryMarkdown(historyDoc)).toBe(true);
        }
      }
    }
  });
});

describe('Fuzz: core/ports reconciliation, equality, diffing, and WorkspaceMeta round-trip (seeded)', () => {
  function randomTask(r: () => number, id: string, allowExternal = false): TaskNode {
    const status = r() < 0.7 ? 'todo' : 'done';
    const hasDue = r() < 0.4;
    const due = hasDue
      ? `2026-12-05T${String(8 + Math.floor(r() * 12)).padStart(2, '0')}:00:00Z`
      : undefined;
    const anchored = hasDue && r() < 0.6;
    const completedAt =
      status === 'done' && r() < 0.7
        ? `2026-12-05T${String(8 + Math.floor(r() * 10)).padStart(2, '0')}:15:00.000Z`
        : undefined;
    const isExt = allowExternal && r() < 0.25;
    return {
      id,
      title: pick(r, HOSTILE_TITLES),
      status,
      anchored,
      ...(due !== undefined ? { due } : {}),
      ...(completedAt !== undefined ? { completedAt } : {}),
      duration: pick(r, [0, 1, 5, 15, 30, 60, 120]),
      ...(r() < 0.5 && !isExt ? { body: `Body ${pick(r, HOSTILE_TITLES)}` } : {}),
      links: isExt ? [] : Array.from({ length: Math.floor(r() * 3) }, () => `t-${Math.floor(r() * 8)}`),
      ...(r() < 0.3 && !isExt ? { extraFrontmatter: ['custom: 1', 'tag: focus'] } : {}),
      ...(isExt
        ? {
            externalPath: `Folder/Note-${id}.md`,
            readOnly: true,
          }
        : {}),
    };
  }

  it('areTasksEqual is reflexive, symmetric, clone-invariant, and detects any single-field mutation', () => {
    const r = rng(0x150e);
    for (let i = 0; i < 1200; i++) {
      const a = randomTask(r, `t-${i}`, true);
      const b = randomTask(r, `t-${i}`, true);
      const cloneA = cloneTaskNode(a);

      expect(areTasksEqual(a, a)).toBe(true);
      expect(areTasksEqual(a, cloneA)).toBe(true);
      expect(areTasksEqual(cloneA, a)).toBe(true);
      expect(areTasksEqual(a, b)).toBe(areTasksEqual(b, a));

      // Single-field mutations must always break equality
      expect(areTasksEqual(a, { ...a, id: `${a.id}-x` })).toBe(false);
      expect(areTasksEqual(a, { ...a, title: `${a.title}!` })).toBe(false);
      expect(areTasksEqual(a, { ...a, status: a.status === 'todo' ? 'done' : 'todo' })).toBe(false);
      expect(areTasksEqual(a, { ...a, anchored: !a.anchored })).toBe(false);
      expect(areTasksEqual(a, { ...a, due: a.due ? undefined : '2026-12-05T12:00:00Z' })).toBe(false);
      expect(
        areTasksEqual(a, {
          ...a,
          completedAt: a.completedAt ? undefined : '2026-12-05T11:00:00.000Z',
        }),
      ).toBe(false);
      expect(areTasksEqual(a, { ...a, duration: a.duration + 5 })).toBe(false);
      expect(areTasksEqual(a, { ...a, body: a.body === undefined ? '' : `${a.body}x` })).toBe(false);
      expect(areTasksEqual(a, { ...a, links: [...a.links, 'extra-link'] })).toBe(false);
      expect(
        areTasksEqual(a, { ...a, extraFrontmatter: [...(a.extraFrontmatter ?? []), 'k: v'] }),
      ).toBe(false);
      expect(
        areTasksEqual(a, { ...a, externalPath: a.externalPath ? `${a.externalPath}.x` : 'ext.md' }),
      ).toBe(false);
      expect(areTasksEqual(a, { ...a, readOnly: !a.readOnly })).toBe(false);
    }
  });

  it('diffModifiedTasks and diffRemovedTaskIds match exact own-property set semantics including prototype keys', () => {
    const r = rng(0x150f);
    const idPool = ['t-0', 't-1', 't-2', 't-3', 't-4', 't-5', ...PROTO_KEYS];

    for (let trial = 0; trial < 600; trial++) {
      const prevTasks: Record<string, TaskNode> = {};
      const nextTasks: Record<string, TaskNode> = {};

      for (const id of idPool) {
        const inPrev = r() < 0.55;
        const inNext = r() < 0.55;
        if (inPrev) {
          setRecordEntry(prevTasks, id, randomTask(r, id, true));
        }
        if (inNext) {
          if (inPrev && r() < 0.5) {
            setRecordEntry(nextTasks, id, cloneTaskNode(prevTasks[id]!));
          } else {
            setRecordEntry(nextTasks, id, randomTask(r, id, true));
          }
        }
      }

      const prev: EngineState = {
        phase: 'agenda',
        tasks: prevTasks,
        triageQueue: [],
        nowOrder: [],
        laterOrder: [],
      };
      const next: EngineState = {
        phase: 'agenda',
        tasks: nextTasks,
        triageQueue: [],
        nowOrder: [],
        laterOrder: [],
      };

      expect(diffModifiedTasks(prev, cloneStateDeep(prev))).toEqual([]);
      expect(diffRemovedTaskIds(prev, cloneStateDeep(prev))).toEqual([]);

      const modified = diffModifiedTasks(prev, next);
      const removed = diffRemovedTaskIds(prev, next);

      const expectedModIds = Object.keys(nextTasks).filter((id) => {
        if (!Object.prototype.hasOwnProperty.call(prevTasks, id)) return true;
        return !areTasksEqual(prevTasks[id]!, nextTasks[id]!);
      });
      const expectedRemIds = Object.keys(prevTasks).filter(
        (id) => !Object.prototype.hasOwnProperty.call(nextTasks, id),
      );

      expect(modified.map((t) => t.id).sort()).toEqual(expectedModIds.sort());
      expect([...removed].sort()).toEqual(expectedRemIds.sort());

      // Disjointness between modified and removed
      const remSet = new Set(removed);
      for (const t of modified) {
        expect(remSet.has(t.id)).toBe(false);
      }
    }
  });

  it('reconcileEngineState enforces disjoint buckets, priority, status filters, phase normalization, and prototype-key safety', () => {
    const r = rng(0x1510);
    const phases: Array<WorkflowPhase | string> = ['dump', 'triage', 'agenda', 'invalid', ''];

    for (let trial = 0; trial < 1000; trial++) {
      const taskCount = Math.floor(r() * 10);
      const diskTasks: TaskNode[] = [];
      const allCandidateIds: string[] = ['stale-1', 'stale-2', ...PROTO_KEYS];

      for (let i = 0; i < taskCount; i++) {
        const id = i === 0 && trial % 10 === 0 ? pick(r, PROTO_KEYS) : `t-${i}`;
        const task = randomTask(r, id, false);
        diskTasks.push(task);
        allCandidateIds.push(id);
        // Occasionally inject duplicate disk task IDs
        if (r() < 0.15) {
          diskTasks.push({ ...task, title: `${task.title} DUP` });
        }
      }

      const externalTasks: ExternalTaskMeta[] = [];
      const extCount = Math.floor(r() * 4);
      for (let e = 0; e < extCount; e++) {
        const extId = r() < 0.2 && diskTasks.length > 0 ? diskTasks[0]!.id : `ext-${e}`;
        allCandidateIds.push(extId);
        const status = r() < 0.7 ? 'todo' : 'done';
        const due = r() < 0.4 ? '2026-12-05T14:00:00Z' : undefined;
        externalTasks.push({
          id: extId,
          externalPath: `Vault/Ext-${e}.md`,
          title: pick(r, HOSTILE_TITLES),
          status,
          anchored: Boolean(due && r() < 0.5),
          ...(due ? { due } : {}),
          ...(status === 'done' && r() < 0.6 ? { completedAt: '2026-12-05T10:00:00.000Z' } : {}),
          duration: pick(r, [0, 15, 30, 60]),
        });
      }

      const randBucket = (): string[] =>
        Array.from({ length: Math.floor(r() * 12) }, () => pick(r, allCandidateIds));

      const meta: WorkspaceMeta | null =
        r() < 0.12
          ? null
          : {
              version: 1,
              phase: pick(r, phases) as WorkflowPhase,
              nowOrder: randBucket(),
              laterOrder: randBucket(),
              triageQueue: randBucket(),
              ...(externalTasks.length > 0 ? { externalTasks } : {}),
            };

      const diskSnap = diskTasks.map(cloneTaskNode);
      const state = reconcileEngineState(diskTasks, meta);

      // Inputs must not be mutated
      expect(diskTasks).toEqual(diskSnap);

      // Phase must be valid and never 'triage' with empty triageQueue
      expect(['dump', 'triage', 'agenda']).toContain(state.phase);
      if (state.phase === 'triage') {
        expect(state.triageQueue.length).toBeGreaterThan(0);
      }

      // Every bucket ID must be an own property of state.tasks (never Object.prototype!)
      const checkOwnTask = (id: string): TaskNode => {
        expect(
          Object.prototype.hasOwnProperty.call(state.tasks, id),
          `non-own task leaked into bucket trial=${trial} id=${id}`,
        ).toBe(true);
        return state.tasks[id]!;
      };

      const seen = new Set<string>();
      for (const id of state.nowOrder) {
        checkOwnTask(id);
        expect(seen.has(id), `duplicate in nowOrder trial=${trial} id=${id}`).toBe(false);
        seen.add(id);
      }
      for (const id of state.laterOrder) {
        const task = checkOwnTask(id);
        expect(task.status, `done task in laterOrder trial=${trial}`).toBe('todo');
        expect(seen.has(id), `overlap in laterOrder trial=${trial} id=${id}`).toBe(false);
        seen.add(id);
      }
      for (const id of state.triageQueue) {
        const task = checkOwnTask(id);
        expect(task.status, `done task in triageQueue trial=${trial}`).toBe('todo');
        expect(seen.has(id), `overlap in triageQueue trial=${trial} id=${id}`).toBe(false);
        seen.add(id);
      }

      // Managed disk tasks always take precedence over externalTasks with colliding IDs
      const firstDiskById = new Map<string, TaskNode>();
      for (const t of diskTasks) {
        if (!firstDiskById.has(t.id)) firstDiskById.set(t.id, t);
      }
      for (const [id, firstDisk] of firstDiskById.entries()) {
        expect(Object.prototype.hasOwnProperty.call(state.tasks, id)).toBe(true);
        expect(state.tasks[id]!.title).toBe(firstDisk.title);
        expect(isExternalTask(state.tasks[id]!)).toBe(false);
      }

      // Idempotence: extracting meta from reconciled state and reconciling again is exact
      const extracted = extractWorkspaceMeta(state);
      const managedOnly = Object.values(state.tasks).filter((t) => !isExternalTask(t));
      const reconciledAgain = reconcileEngineState(managedOnly, extracted);
      expect(reconciledAgain.phase).toBe(state.phase);
      expect(reconciledAgain.nowOrder).toEqual(state.nowOrder);
      expect(reconciledAgain.laterOrder).toEqual(state.laterOrder);
      expect(reconciledAgain.triageQueue).toEqual(state.triageQueue);
    }
  });

  it('extractWorkspaceMeta -> serializeWorkspaceMetaMarkdown -> parseWorkspaceMetaMarkdown -> reconcileEngineState round-trips managed & sub-agenda external tasks', () => {
    const r = rng(0x1511);

    for (let trial = 0; trial < 500; trial++) {
      const managedCount = 1 + Math.floor(r() * 6);
      const extCount = Math.floor(r() * 5);
      const tasks: Record<string, TaskNode> = {};
      const managedIds: string[] = [];
      const extIds: string[] = [];

      for (let i = 0; i < extCount; i++) {
        const id = `ext-note-${trial}-${i}`;
        extIds.push(id);
        const status = r() < 0.7 ? 'todo' : 'done';
        const due = r() < 0.4 ? `2026-12-05T${String(9 + i).padStart(2, '0')}:00:00Z` : undefined;
        const anchored = Boolean(due && r() < 0.5);
        tasks[id] = {
          id,
          title: pick(r, HOSTILE_TITLES),
          status,
          anchored,
          ...(due ? { due } : {}),
          ...(status === 'done' && r() < 0.6 ? { completedAt: '2026-12-05T09:30:00.000Z' } : {}),
          duration: pick(r, [0, 5, 15, 45, 90]),
          links: [],
          externalPath: `Notes/Folder-${i}/Ref-${trial}-${i}.md`,
          readOnly: true,
        };
      }

      const subAgendaLinkedExtIds = new Set<string>();
      for (let i = 0; i < managedCount; i++) {
        const id = `task-${trial}-${i}`;
        managedIds.push(id);
        const links: string[] = [];
        for (const extId of extIds) {
          if (r() < 0.3) {
            links.push(extId);
            subAgendaLinkedExtIds.add(extId);
          }
        }
        tasks[id] = makeTask({
          id,
          title: pick(r, HOSTILE_TITLES),
          status: r() < 0.75 ? 'todo' : 'done',
          duration: pick(r, [0, 15, 30, 60]),
          links,
        });
      }

      // Partition tasks into disjoint buckets (leaving some unindexed on purpose)
      const shuffled = shuffle(r, [...managedIds, ...extIds]);
      const nowOrder: string[] = [];
      const laterOrder: string[] = [];
      const triageQueue: string[] = [];
      for (const id of shuffled) {
        const task = tasks[id]!;
        const bucket = Math.floor(r() * 4);
        if (bucket === 0) {
          nowOrder.push(id);
        } else if (bucket === 1 && task.status === 'todo') {
          laterOrder.push(id);
        } else if (bucket === 2 && task.status === 'todo') {
          triageQueue.push(id);
        }
      }

      const rawPhase = pick(r, ['dump', 'triage', 'agenda'] as const);
      const state: EngineState = {
        phase: rawPhase === 'triage' && triageQueue.length === 0 ? 'agenda' : rawPhase,
        tasks,
        nowOrder,
        laterOrder,
        triageQueue,
      };

      const meta = extractWorkspaceMeta(state);
      const markdown = serializeWorkspaceMetaMarkdown(meta);
      expect(isWorkspaceMetaMarkdown(markdown), `isWorkspaceMetaMarkdown trial=${trial}`).toBe(true);

      const parsed = parseWorkspaceMetaMarkdown(markdown);
      expect(parsed, `parseWorkspaceMetaMarkdown trial=${trial}`).not.toBeNull();
      expect(parsed!.phase).toBe(meta.phase);
      expect(parsed!.nowOrder).toEqual(meta.nowOrder);
      expect(parsed!.laterOrder).toEqual(meta.laterOrder);
      expect(parsed!.triageQueue).toEqual(meta.triageQueue);

      const managedList = managedIds.map((id) => tasks[id]!);
      const reconciled = reconcileEngineState(managedList, parsed);
      expect(reconciled.phase).toBe(state.phase);
      expect(reconciled.nowOrder).toEqual(state.nowOrder);
      expect(reconciled.laterOrder).toEqual(state.laterOrder);
      expect(reconciled.triageQueue).toEqual(state.triageQueue);

      // Every active OR sub-agenda-linked external task must survive full disk round-trip intact
      const expectedKeptExt = new Set<string>([
        ...nowOrder.filter((id) => extIds.includes(id)),
        ...laterOrder.filter((id) => extIds.includes(id)),
        ...triageQueue.filter((id) => extIds.includes(id)),
        ...subAgendaLinkedExtIds,
      ]);

      for (const extId of extIds) {
        if (expectedKeptExt.has(extId)) {
          const orig = tasks[extId]!;
          const restored = reconciled.tasks[extId];
          expect(restored, `lost external task trial=${trial} id=${extId}`).toBeDefined();
          expect(areTasksEqual(orig, restored!), `external task mutated trial=${trial} id=${extId}`).toBe(
            true,
          );
        } else {
          // Unreferenced external tasks are garbage-collected cleanly
          expect(reconciled.tasks[extId], `orphan external kept trial=${trial} id=${extId}`).toBeUndefined();
        }
      }
    }
  });
});
