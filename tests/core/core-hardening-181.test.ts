import { describe, expect, it } from 'vitest';
import {
  buildSubAgendaPreview,
  calculateTimeline,
  CoreStateMachine,
  deriveAgendaHistoryEvents,
  digestMarkdownForTasks,
  formatHHMM,
  getDateParts,
  getDirectLinkedTaskIds,
  isPathInQuickAddScope,
  isSafeManagedTaskId,
  isValidIsoTimestamp,
  parseDueInput,
  parseSemiPreparedTaskMarkdown,
  parseTaskMarkdown,
  parseTimestampInTimeZone,
  projectUnfoldedAgenda,
  sanitizeCoreSettings,
  unlinkTasksFromParentBody,
  type GhostSlot,
  type TaskNode,
} from '../../src/core/index.js';

function atLocal(hours: number, minutes: number): Date {
  return new Date(2026, 10, 21, hours, minutes, 0, 0);
}

function isoLocal(hours: number, minutes: number): string {
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return `2026-11-21T${hh}:${mm}:00`;
}

function seqIdGenerator(): (title: string) => string {
  let seq = 0;
  return (title: string) => {
    seq++;
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `t${seq}-${slug || 'task'}`;
  };
}

describe('Core hardening regression suite (181)', () => {
  describe('materializeGhost & materializeGhostInSubAgenda placement', () => {
    it('fills the Ghost gap when a jumped liquid task precedes the Stone', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const a = m.captureThought('Task A', atLocal(17, 0));
      const b = m.captureThought('Long Task B', atLocal(17, 0));
      const s = m.captureThought('Stone Meeting', atLocal(17, 0));
      m.finishDump();
      m.acceptAllTriage();
      // A=30m, B=60m, S=30m @ 18:00 -> nowOrder = [A, B, S]
      m.stepTaskDuration(b.id, 'up'); // 45
      m.stepTaskDuration(b.id, 'up'); // 50
      m.stepTaskDuration(b.id, 'up'); // 60
      m.setAnchored(s.id, true, isoLocal(18, 0));

      const before = m.getTimeline(atLocal(17, 0));
      const ghost = before.find((slot): slot is GhostSlot => slot.kind === 'ghost');
      expect(ghost).toBeDefined();
      expect(ghost!.durationMinutes).toBe(30);
      expect(ghost!.beforeStoneTaskId).toBe(s.id);
      expect(ghost!.beforeLiquidTaskId).toBe(b.id);

      const filled = m.materializeGhost(ghost!, 'Fill Gap', atLocal(17, 0));
      const after = m.getTimeline(atLocal(17, 0));

      expect(after.some((slot) => slot.kind === 'ghost')).toBe(false);
      expect(
        after.map((slot) => (slot.kind === 'task' ? `${slot.task.id}@${formatHHMM(slot.start)}` : 'ghost')),
      ).toEqual([
        `${a.id}@17:00`,
        `${filled.id}@17:30`,
        `${s.id}@18:00`,
        `${b.id}@18:30`,
      ]);
    });

    it('fills the Ghost gap when a liquid task follows the Stone', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const a = m.captureThought('Task A', atLocal(17, 0));
      const s = m.captureThought('Stone Meeting', atLocal(17, 0));
      const b = m.captureThought('After Stone B', atLocal(17, 0));
      m.finishDump();
      m.acceptAllTriage();
      m.setAnchored(s.id, true, isoLocal(18, 0));

      const before = m.getTimeline(atLocal(17, 0));
      const ghost = before.find((slot): slot is GhostSlot => slot.kind === 'ghost');
      expect(ghost).toBeDefined();
      expect(ghost!.durationMinutes).toBe(30);

      const filled = m.materializeGhost(ghost!, 'Quick Win', atLocal(17, 0));
      const after = m.getTimeline(atLocal(17, 0));

      expect(after.some((slot) => slot.kind === 'ghost')).toBe(false);
      expect(
        after.map((slot) => (slot.kind === 'task' ? `${slot.task.id}@${formatHHMM(slot.start)}` : 'ghost')),
      ).toEqual([
        `${a.id}@17:00`,
        `${filled.id}@17:30`,
        `${s.id}@18:00`,
        `${b.id}@18:30`,
      ]);
    });

    it('fills the Ghost gap even when an out-of-order later Stone appears before an earlier Stone', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const lateStone = m.captureThought('Late Stone', atLocal(17, 0));
      const earlyStone = m.captureThought('Early Stone', atLocal(17, 0));
      m.finishDump();
      m.acceptAllTriage();
      m.setAnchored(lateStone.id, true, isoLocal(19, 0));
      m.setAnchored(earlyStone.id, true, isoLocal(18, 0));

      const before = m.getTimeline(atLocal(17, 30));
      const firstGhost = before.find((slot): slot is GhostSlot => slot.kind === 'ghost');
      expect(firstGhost).toBeDefined();
      expect(firstGhost!.beforeStoneTaskId).toBe(earlyStone.id);

      const filled = m.materializeGhost(firstGhost!, 'Before Early Stone', atLocal(17, 30));
      const after = m.getTimeline(atLocal(17, 30));

      const filledSlot = after.find((slot) => slot.kind === 'task' && slot.task.id === filled.id);
      expect(filledSlot).toBeDefined();
      expect(formatHHMM(filledSlot!.start)).toBe('17:30');
      expect(formatHHMM(filledSlot!.end)).toBe('18:00');
      expect(after.filter((slot) => slot.kind === 'ghost')).toHaveLength(1); // Only the 18:30-19:00 gap remains
    });

    it('fills the Sub-Agenda Ghost gap when a jumped liquid subtask precedes a Stone subtask', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const parent = m.captureThought('Parent', atLocal(17, 0));
      m.finishDump();
      m.acceptAllTriage();
      const subA = m.addSubtaskToParent(parent.id, 'Sub A', { duration: 30 }, atLocal(17, 0));
      const subB = m.addSubtaskToParent(parent.id, 'Sub Long B', { duration: 60 }, atLocal(17, 0));
      const subS = m.addSubtaskToParent(parent.id, 'Sub Stone', { duration: 30 }, atLocal(17, 0));
      m.setAnchored(subS.id, true, isoLocal(18, 0));

      const before = m.getSubAgendaTimeline(parent.id, atLocal(17, 0));
      const ghost = before.find((slot): slot is GhostSlot => slot.kind === 'ghost');
      expect(ghost).toBeDefined();
      expect(ghost!.beforeLiquidTaskId).toBe(subB.id);
      expect(ghost!.beforeStoneTaskId).toBe(subS.id);

      const filled = m.materializeGhostInSubAgenda(parent.id, ghost!, 'Sub Fill', atLocal(17, 0));
      const after = m.getSubAgendaTimeline(parent.id, atLocal(17, 0));

      expect(after.some((slot) => slot.kind === 'ghost')).toBe(false);
      expect(
        after.map((slot) => (slot.kind === 'task' ? `${slot.task.id}@${formatHHMM(slot.start)}` : 'ghost')),
      ).toEqual([
        `${subA.id}@17:00`,
        `${filled.id}@17:30`,
        `${subS.id}@18:00`,
        `${subB.id}@18:30`,
      ]);
    });
  });

  describe('Sub-Agenda unlinking of plain checkboxes and multi-wikilink lines', () => {
    it('unlinks plain-checkbox subtasks on removeFromAgenda, clearDoneFromAgenda, and ungroupParentTask', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const parent = m.captureThought('Parent', atLocal(10, 0));
      const childA = m.captureThought('Plain Task A', atLocal(10, 0));
      const childB = m.captureThought('Plain Task B', atLocal(10, 0));
      const childC = m.captureThought('Plain Task C', atLocal(10, 0));
      m.finishDump();
      m.acceptAllTriage();

      m.updateTaskBody(
        parent.id,
        ['# Parent', '- [ ] Plain Task A', '- [x] Plain Task B', '- [ ] Plain Task C', ''].join('\n'),
      );
      m.setStatus(childB.id, 'done', atLocal(10, 5));

      expect(getDirectLinkedTaskIds(m.state.tasks[parent.id]!, Object.values(m.state.tasks), { includeDone: true })).toEqual([
        childA.id,
        childB.id,
        childC.id,
      ]);

      // 1. clearDoneFromAgenda strips plain checkbox for done childB without touching childA or childC
      m.clearDoneFromAgenda(parent.id);
      expect(m.state.tasks[parent.id]!.body).not.toContain('Plain Task B');
      expect(getDirectLinkedTaskIds(m.state.tasks[parent.id]!, Object.values(m.state.tasks), { includeDone: true })).toEqual([
        childA.id,
        childC.id,
      ]);

      // 2. removeFromAgenda strips plain checkbox for childA without touching childC
      m.removeFromAgenda(childA.id, parent.id);
      expect(m.state.tasks[parent.id]!.body).not.toContain('Plain Task A');
      expect(getDirectLinkedTaskIds(m.state.tasks[parent.id]!, Object.values(m.state.tasks), { includeDone: true })).toEqual([
        childC.id,
      ]);

      // 3. ungroupParentTask strips remaining plain checkbox for childC so it never resurrects
      const res = m.ungroupParentTask(parent.id);
      expect(res.ungroupedTaskIds).toEqual([childC.id]);
      expect(m.state.tasks[parent.id]!.body).not.toContain('Plain Task C');
      expect(getDirectLinkedTaskIds(m.state.tasks[parent.id]!, Object.values(m.state.tasks), { includeDone: true })).toEqual([]);
    });

    it('unwraps only removed wikilinks on multi-link lines while preserving sibling links and code fences', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const parent = m.captureThought('Parent', atLocal(10, 0));
      const doneTask = m.captureThought('Done Task', atLocal(10, 0));
      const keepTask = m.captureThought('Keep Task', atLocal(10, 0));
      m.finishDump();
      m.acceptAllTriage();
      m.setStatus(doneTask.id, 'done', atLocal(10, 5));

      m.updateTaskBody(
        parent.id,
        [
          '# Parent',
          `- Compare [[${doneTask.id}|Done Task]] and [[${keepTask.id}|Keep Task]]`,
          '```md',
          `- [[${doneTask.id}|Code Example]]`,
          '```',
          '',
        ].join('\n'),
      );

      m.clearDoneFromAgenda(parent.id);
      const body = m.state.tasks[parent.id]!.body!;
      expect(body).toContain(`- Compare Done Task and [[${keepTask.id}|Keep Task]]`);
      expect(body).toContain(`- [[${doneTask.id}|Code Example]]`);
      expect(getDirectLinkedTaskIds(m.state.tasks[parent.id]!, Object.values(m.state.tasks), { includeDone: true })).toEqual([
        keepTask.id,
      ]);

      // Removing keepTask from a now single-link line removes the line cleanly
      m.removeFromAgenda(keepTask.id, parent.id);
      expect(m.state.tasks[parent.id]!.body).not.toContain(`[[${keepTask.id}|Keep Task]]`);
      expect(getDirectLinkedTaskIds(m.state.tasks[parent.id]!, Object.values(m.state.tasks), { includeDone: true })).toEqual([]);
    });

    it('unlinkTasksFromParentBody is pure and respects code fences', () => {
      const t1: TaskNode = { id: 'a', title: 'Alpha', status: 'todo', anchored: false, duration: 15, links: [] };
      const t2: TaskNode = { id: 'b', title: 'Beta', status: 'todo', anchored: false, duration: 15, links: [] };
      const map = new Map<string, TaskNode>([['a', t1], ['b', t2]]);
      const body = '# Note\n- [ ] Alpha\n- [[a]] with [[b]]\n```\n- [ ] Alpha\n```\n';
      const out = unlinkTasksFromParentBody(body, new Set(['a']), (raw) =>
        map.get(raw) ?? (raw === 'Alpha' ? t1 : raw === 'Beta' ? t2 : undefined),
      );
      expect(out).toBe('# Note\n- Alpha with [[b]]\n```\n- [ ] Alpha\n```\n');
    });
  });

  describe('Object.prototype key safety in CoreStateMachine', () => {
    it('rejects prototype keys without crashing or corrupting nowOrder', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const real = m.captureThought('Real Task', atLocal(10, 0));
      m.finishDump();
      m.acceptAllTriage();

      const protoKeys = ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__'];

      m.replaceAgenda([...protoKeys, real.id]);
      expect(m.state.nowOrder).toEqual([real.id]);
      expect(m.getTimeline(atLocal(10, 0)).map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([real.id]);

      for (const key of protoKeys) {
        expect(() => m.stepTaskDuration(key, 'up')).toThrow(/not found/i);
        expect(() => m.setStatus(key, 'done')).toThrow(/not found/i);
        expect(() => m.updateTaskTitle(key, 'X')).toThrow(/not found/i);
        expect(() => m.readdExistingTask(key)).toThrow(/not found/i);
        expect(() => m.ungroupParentTask(key)).toThrow(/not found/i);
        expect(m.removeFromAgenda(key, key)).toBe(m.state);
        expect(m.clearDoneFromAgenda(key)).toBe(m.state);
      }

      const groupRes = m.groupTasksIntoParent(['toString', 'constructor'], real.id);
      expect(groupRes.groupedTaskIds).toEqual([]);
    });
  });

  describe('Timezone & DST parsing correctness', () => {
    it('trims whitespace around timeZone in getDateParts and parseTimestampInTimeZone', () => {
      const instant = new Date('2026-07-01T12:00:00.000Z');
      expect(getDateParts(instant, { timeZone: '  Europe/Budapest  ' }).hours).toBe(14);
      expect(getDateParts(instant, { timeZone: '  local  ' }).hours).toBe(instant.getHours());

      const parsed = parseTimestampInTimeZone('2026-07-01T14:00:00', {
        timeZone: '  Europe/Budapest  ',
      });
      expect(parsed).toBe(instant.getTime());
    });

    it('shifts nonexistent DST spring-forward wall times forward in both positive- and negative-UTC zones', () => {
      // Europe/Berlin springs forward 2026-03-29 02:00 CET -> 03:00 CEST (UTC+1 -> UTC+2)
      const berlinMs = parseTimestampInTimeZone('2026-03-29T02:30:00', {
        timeZone: 'Europe/Berlin',
      });
      expect(formatHHMM(new Date(berlinMs), { timeZone: 'Europe/Berlin' })).toBe('03:30');
      expect(new Date(berlinMs).toISOString()).toBe('2026-03-29T01:30:00.000Z');

      // Europe/Budapest springs forward identically
      const budapestMs = parseTimestampInTimeZone('2026-03-29T02:30:00', {
        timeZone: 'Europe/Budapest',
      });
      expect(formatHHMM(new Date(budapestMs), { timeZone: 'Europe/Budapest' })).toBe('03:30');

      // America/New_York springs forward 2026-03-08 02:00 EST -> 03:00 EDT (UTC-5 -> UTC-4)
      const nyMs = parseTimestampInTimeZone('2026-03-08T02:30:00', {
        timeZone: 'America/New_York',
      });
      expect(formatHHMM(new Date(nyMs), { timeZone: 'America/New_York' })).toBe('03:30');

      // Australia/Lord_Howe 30-minute DST spring-forward 2026-10-04 02:00 (+10:30) -> 02:30 (+11:00)
      const lhMs = parseTimestampInTimeZone('2026-10-04T02:15:00', {
        timeZone: 'Australia/Lord_Howe',
      });
      expect(formatHHMM(new Date(lhMs), { timeZone: 'Australia/Lord_Howe' })).toBe('02:45');
    });

    it('rejects non-ISO and out-of-range clock timestamps consistently across local and IANA zones', () => {
      expect(isValidIsoTimestamp('1')).toBe(false);
      expect(isValidIsoTimestamp('2026-2-30')).toBe(false);
      expect(isValidIsoTimestamp('2026-05-01T24:00:00')).toBe(false);
      expect(isValidIsoTimestamp('2026-05-01T10:00:00+25:00')).toBe(false);
      expect(isValidIsoTimestamp('2026-05-01T10:00:00z')).toBe(true);

      expect(Number.isNaN(parseTimestampInTimeZone('2026-05-01T24:00:00', { timeZone: 'local' }))).toBe(true);
      expect(Number.isNaN(parseTimestampInTimeZone('2026-05-01T24:00:00', { timeZone: 'Europe/Berlin' }))).toBe(true);

      expect(parseDueInput('2026-05-01T10:00:00z', atLocal(9, 0))).toBe('2026-05-01T10:00:00z');
      expect(() => parseDueInput('2026-05-01T10:00:00+25:00', atLocal(9, 0))).toThrow();
    });
  });

  describe('Later completion audit log, Quick-Add ./ scope, external rename, and parser safety', () => {
    it('does not log a spurious "removed from later" event when completing a Later task', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const t = m.captureThought('Deferred Task', atLocal(10, 0));
      m.finishDump();
      m.triageNext('later');

      const beforeDone = m.state;
      const afterDone = m.setStatus(t.id, 'done', atLocal(10, 15));
      const events = deriveAgendaHistoryEvents(beforeDone, afterDone, atLocal(10, 15));
      expect(events.map((e) => `${e.action}:${e.detail ?? ''}`)).toEqual(['done:']);

      // Explicit removeFromLater on a todo task still logs `removed ... from later`
      const m2 = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const t2 = m2.captureThought('Remove Later Task', atLocal(10, 0));
      m2.finishDump();
      m2.triageNext('later');
      const beforeRemove = m2.state;
      const afterRemove = m2.removeFromLater(t2.id);
      const removeEvents = deriveAgendaHistoryEvents(beforeRemove, afterRemove, atLocal(10, 20));
      expect(removeEvents.map((e) => `${e.action}:${e.detail ?? ''}`)).toEqual(['removed:from later']);
    });

    it('normalizes ./ and . folders in isPathInQuickAddScope and sanitizeCoreSettings', () => {
      // Default TUI homeFolder './tasks' must exclude managed tasks from external Quick-Add
      expect(
        isPathInQuickAddScope('tasks/2026-11-21-1000-abcd-demo.md', {
          tasksFolder: './tasks',
          scope: 'vault',
        }),
      ).toBe(false);
      expect(
        isPathInQuickAddScope('Projects/Spec.md', {
          tasksFolder: './tasks',
          scope: 'folders',
          includeFolders: ['./Projects/'],
          excludeFolders: ['./Archive/'],
        }),
      ).toBe(true);
      expect(
        isPathInQuickAddScope('Archive/Old.md', {
          tasksFolder: './tasks',
          scope: 'vault',
          excludeFolders: ['./Archive'],
        }),
      ).toBe(false);
      expect(
        isPathInQuickAddScope('root-task.md', {
          tasksFolder: '.',
          scope: 'vault',
        }),
      ).toBe(false);

      const settings = sanitizeCoreSettings({
        quickAddFolders: ['./Projects/', '.\\Notes\\', '.'],
        quickAddExcludeFolders: ['./Archive/'],
      });
      expect(settings.quickAddFolders).toEqual(['Projects', 'Notes']);
      expect(settings.quickAddExcludeFolders).toEqual(['Archive']);
    });

    it('preserves clickable external Vault path instead of ext-* ID when renaming a title-linked external note to a non-title-linkable title', () => {
      const m = new CoreStateMachine({ idGenerator: seqIdGenerator() });
      const parent = m.captureThought('Parent', atLocal(10, 0));
      m.finishDump();
      m.acceptAllTriage();
      const ext = m.addExternalNote('Notes/Roadmap.md', { title: 'Roadmap' });
      m.updateTaskBody(parent.id, '# Parent\n- [[Roadmap]]\n');

      // Rename external note to a title with wikilink syntax chars (`|`) so canUseTitleTarget is false
      m.updateTaskTitle(ext.id, 'Roadmap | Q4');
      const updatedParent = m.state.tasks[parent.id]!;
      expect(updatedParent.body).toContain('[[Notes/Roadmap|Roadmap | Q4]]');
      expect(updatedParent.body).not.toContain(ext.id);
      expect(updatedParent.links).toEqual(['Notes/Roadmap']);
    });

    it('rejects unsafe/reserved YAML id and quoted whitespace duration in parser and digestion', () => {
      expect(isSafeManagedTaskId('2026-12-13-0900-abcd-ok')).toBe(true);
      expect(isSafeManagedTaskId('../escape')).toBe(false);
      expect(isSafeManagedTaskId('stream-and-stones')).toBe(false);
      expect(isSafeManagedTaskId('agenda-history')).toBe(false);
      expect(isSafeManagedTaskId('.hidden')).toBe(false);

      const { task: safeFromTraversal } = parseSemiPreparedTaskMarkdown(
        '---\nid: "../escaped"\ntitle: "Safe Title"\nduration: "   "\n---\n# Safe Title\n',
        {
          fallbackTitle: 'Fallback',
          allocateId: () => 'allocated-safe-id',
          defaultDurationMinutes: 25,
        },
      );
      expect(safeFromTraversal.id).toBe('allocated-safe-id');
      expect(safeFromTraversal.duration).toBe(25);

      const { task: safeFromReserved } = parseSemiPreparedTaskMarkdown(
        '---\nid: "stream-and-stones"\ntitle: "Meta Spoof"\n---\n# Meta Spoof\n',
        {
          fallbackTitle: 'Fallback',
          allocateId: () => 'allocated-meta-id',
        },
      );
      expect(safeFromReserved.id).toBe('allocated-meta-id');

      const strictParsed = parseTaskMarkdown(
        '---\nid: "ok-1"\ntitle: "Whitespace Dur"\nstatus: todo\nanchored: false\nduration: "   "\nlinks: []\n---\n# Whitespace Dur\n',
      );
      expect(strictParsed.duration).toBe(30);

      const digested = digestMarkdownForTasks('- [ ] [[stream-and-stones]]\n', {
        tasks: [],
        allocateId: () => 'allocated-digest-id',
        materializeCheckboxWikilinks: true,
        semiPreparedFiles: new Map([
          [
            'stream-and-stones',
            {
              path: 'tasks/stream-and-stones.md',
              isInTasksFolder: true,
              content: '# Stream Note\n',
            },
          ],
        ]),
      });
      expect(digested.createdTasks[0]?.id).toBe('allocated-digest-id');
    });

    it('preserves O(L + S) stone-boundary ordering in calculateTimeline and skips linkless bodies in unfold', () => {
      const tasks: TaskNode[] = [
        { id: 's2', title: 'Later Stone', status: 'todo', anchored: true, due: isoLocal(19, 0), duration: 30, links: [] },
        { id: 's1', title: 'Earlier Stone', status: 'todo', anchored: true, due: isoLocal(18, 0), duration: 30, links: [] },
        { id: 'l1', title: 'After Both', status: 'todo', anchored: false, duration: 15, links: [], body: '# After Both\n' },
      ];
      const slots = calculateTimeline(tasks, atLocal(17, 0));
      const l1Slot = slots.find((s) => s.kind === 'task' && s.task.id === 'l1')!;
      expect(formatHHMM(l1Slot.start)).toBe('19:30');

      const rows = projectUnfoldedAgenda(slots, tasks, new Set(['l1']));
      expect(rows.find((r) => r.rowKey === 'task:l1')?.expandable).toBe(false);
      expect(buildSubAgendaPreview(l1Slot as Extract<typeof l1Slot, { kind: 'task' }>, tasks)).toBeNull();
    });
  });
});
