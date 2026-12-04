import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CoreStateMachine } from '../../src/core/state.js';
import { FsTaskRepository } from '../../src/adapters/fs-repository.js';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import { ObsidianViewModel } from '../../src/obsidian/view-model.js';
import { extractSingleLayerLinkedTaskIds } from '../../src/core/list-file.js';

const at = (h: number, m: number): Date => new Date(2026, 10, 22, h, m, 0, 0);

describe('063: User-controlled Agenda curation, triage prompt, snapshots, and done exports', () => {
  it('removeFromAgenda removes any task (todo or done) from nowOrder with Undo, leaving task file on disk', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-curation-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });

      const t1 = await engine.captureThought('Task One', at(8, 0));
      const t2 = await engine.captureThought('Task Two', at(8, 1));
      const t3 = await engine.captureThought('Task Three', at(8, 2));

      await engine.finishDump();
      await engine.triageNext('now'); // t1 -> now
      await engine.triageNext('now'); // t2 -> now
      await engine.triageNext('now'); // t3 -> now
      await engine.setStatus(t2.id, 'done');

      expect(engine.state.nowOrder).toEqual([t1.id, t2.id, t3.id]);

      // Remove done task t2 from Agenda without deleting file
      await engine.removeFromAgenda(t2.id);
      expect(engine.state.nowOrder).toEqual([t1.id, t3.id]);
      expect(engine.state.tasks[t2.id]).toBeDefined();
      expect(await repo.hasUnchangedCachedFiles([`${t2.id}.md`])).toBe(true);

      // Remove todo task t1 from Agenda without deleting file
      await engine.removeFromAgenda(t1.id);
      expect(engine.state.nowOrder).toEqual([t3.id]);
      expect(engine.state.tasks[t1.id]).toBeDefined();
      expect(await repo.hasUnchangedCachedFiles([`${t1.id}.md`])).toBe(true);

      // Undo restores t1, then t2 to nowOrder
      await engine.undo();
      expect(engine.state.nowOrder).toEqual([t1.id, t3.id]);

      await engine.undo();
      expect(engine.state.nowOrder).toEqual([t1.id, t2.id, t3.id]);

      // Redo removes t2 again
      await engine.redo();
      expect(engine.state.nowOrder).toEqual([t1.id, t3.id]);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('removeFromAgenda removes subtasks from parent task body and links with Undo', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-curation-sub-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });

      const parent = await engine.captureThought('Parent Project', at(8, 0));
      await engine.finishDump();
      await engine.triageNext('now');

      const sub1 = await engine.addSubtaskToParent(parent.id, 'Sub Alpha', {}, at(8, 5));
      const sub2 = await engine.addSubtaskToParent(parent.id, 'Sub Beta', {}, at(8, 6));

      expect(engine.state.tasks[parent.id]?.links).toEqual([sub1.id, sub2.id]);
      expect(engine.state.tasks[parent.id]?.body).toContain(`[[${sub1.id}|Sub Alpha]]`);
      expect(engine.state.tasks[parent.id]?.body).toContain(`[[${sub2.id}|Sub Beta]]`);

      // Remove Sub Alpha from parent's sub-agenda
      await engine.removeFromAgenda(sub1.id, parent.id);
      expect(engine.state.tasks[parent.id]?.links).toEqual([sub2.id]);
      expect(engine.state.tasks[parent.id]?.body).not.toContain(`[[${sub1.id}`);
      expect(engine.state.tasks[parent.id]?.body).toContain(`[[${sub2.id}|Sub Beta]]`);
      // File sub1 still exists
      expect(engine.state.tasks[sub1.id]).toBeDefined();

      // Undo restores sub1 to parent's body & links
      await engine.undo();
      expect(engine.state.tasks[parent.id]?.links).toEqual([sub1.id, sub2.id]);
      expect(engine.state.tasks[parent.id]?.body).toContain(`[[${sub1.id}|Sub Alpha]]`);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('ObsidianViewModel surfaces Replace-vs-Append prompt when Agenda has baseline tasks and writes boundary snapshot on Replace', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-triage-prompt-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => at(9, 0) });

      // Baseline Agenda with 2 tasks from yesterday
      const old1 = await engine.captureThought('Old Focus 1', at(8, 0));
      const old2 = await engine.captureThought('Old Focus 2', at(8, 1));
      await engine.finishDump();
      await engine.triageNext('now');
      await engine.triageNext('now');
      expect(engine.state.nowOrder).toEqual([old1.id, old2.id]);

      // Morning dump session with 2 new tasks
      await vm.setPhase('dump');
      await vm.submitDumpLine('New Morning Task A');
      await vm.submitDumpLine('New Morning Task B');
      await vm.finishDump();

      expect(vm.getSnapshot().phase).toBe('triage');
      expect(vm.getSnapshot().triageCount).toBe(2);

      // Triage Task A -> now, Task B -> now
      await vm.triageDecision('now');
      expect(vm.getSnapshot().pendingTriagePrompt).toBeNull(); // Still 1 item in queue

      await vm.triageDecision('now'); // Queue now empty!
      const snap = vm.getSnapshot();
      expect(snap.pendingTriagePrompt).not.toBeNull();
      expect(snap.pendingTriagePrompt?.baselineCount).toBe(2);
      expect(snap.pendingTriagePrompt?.newCount).toBe(2);

      // User chooses Replace -> writes boundary snapshot and sets nowOrder to only the 2 new items
      await vm.commitTriageChoice('replace');
      expect(engine.state.nowOrder).toEqual(['new-morning-task-a', 'new-morning-task-b']);
      expect(vm.getSnapshot().pendingTriagePrompt).toBeNull();

      // Check snapshot was created on disk preserving old tasks
      const files = await repo.listMarkdownFileNames();
      const snapshotFiles = files.filter((f) => f.startsWith('agenda-2026-11-22'));
      expect(snapshotFiles.length).toBe(1);
      const { content: snapshotContent } = await repo.readMarkdownFile(snapshotFiles[0]!);
      expect(snapshotContent).toContain(`[[${old1.id}|Old Focus 1]]`);
      expect(snapshotContent).toContain(`[[${old2.id}|Old Focus 2]]`);

      // Undo restores the pre-replace state
      await vm.undo();
      expect(engine.state.nowOrder).toEqual([
        old1.id,
        old2.id,
        'new-morning-task-a',
        'new-morning-task-b',
      ]);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('ObsidianViewModel Append choice keeps baseline tasks and appends new items without extra snapshot', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-triage-append-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => at(9, 0) });

      const old = await engine.captureThought('Existing Item', at(8, 0));
      await engine.finishDump();
      await engine.triageNext('now');
      expect(engine.state.nowOrder).toEqual([old.id]);

      await vm.setPhase('dump');
      await vm.submitDumpLine('Added Item');
      await vm.finishDump();
      await vm.triageDecision('now');

      expect(vm.getSnapshot().pendingTriagePrompt).not.toBeNull();
      await vm.commitTriageChoice('append');

      expect(engine.state.nowOrder).toEqual([old.id, 'added-item']);
      expect(vm.getSnapshot().pendingTriagePrompt).toBeNull();

      // No snapshot created on append
      const files = await repo.listMarkdownFileNames();
      const snapshotFiles = files.filter((f) => f.startsWith('agenda-2026-11-22'));
      expect(snapshotFiles.length).toBe(0);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('loading a link file over non-empty Agenda writes boundary snapshot with collision avoidance and done tasks', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-boundary-snap-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });

      const t1 = await engine.captureThought('Active Task', at(8, 0));
      const t2 = await engine.captureThought('Completed Task', at(8, 1));
      const target1 = await engine.captureThought('New Target 1', at(8, 2));
      const target2 = await engine.captureThought('New Target 2', at(8, 3));
      await engine.finishDump();
      await engine.triageNext('now'); // t1
      await engine.triageNext('now'); // t2
      await engine.triageNext('later'); // target1
      await engine.triageNext('later'); // target2
      await engine.setStatus(t2.id, 'done');

      // First replacement: loads link file into Agenda at 08:10:00 -> timestamped snapshot
      const linkFileMd1 = [
        '# Day 2 Focus',
        `- [[${target1.id}|New Target 1]]`,
      ].join('\n');
      await engine.loadFromLinkFile(linkFileMd1, 'agenda', undefined, undefined, at(8, 10));

      let files = await repo.listMarkdownFileNames();
      expect(files).toContain('agenda-2026-11-22-08-10-00.md');
      const { content: snap1 } = await repo.readMarkdownFile('agenda-2026-11-22-08-10-00.md');
      expect(snap1).toContain(`- [ ] [[${t1.id}|Active Task]]`);
      expect(snap1).toContain(`- [x] [[${t2.id}|Completed Task]]`);

      // Second replacement later the same day gets its own second-precision timestamp (no date+index)
      const linkFileMd2 = [
        '# Day 3 Focus',
        `- [[${target2.id}|New Target 2]]`,
      ].join('\n');
      await engine.loadFromLinkFile(
        linkFileMd2,
        'agenda',
        undefined,
        undefined,
        new Date(2026, 10, 22, 8, 15, 37, 0),
      );

      files = await repo.listMarkdownFileNames();
      expect(files).toContain('agenda-2026-11-22-08-15-37.md');

      // Same-second collision still avoids overwriting with -1 suffix
      const sameSecondSnap = await engine.createAgendaSnapshot(new Date(2026, 10, 22, 8, 15, 37, 0));
      expect(sameSecondSnap).toContain('agenda-2026-11-22-08-15-37-1.md');

      // Single-layer linked task extraction works on the snapshot
      const extracted = extractSingleLayerLinkedTaskIds(
        snap1,
        Object.values(engine.state.tasks),
        { includeDone: true },
      );
      expect(extracted.taskIds).toEqual([t1.id, t2.id]);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('preserves task position on self-anchored readdExistingTask, skips no-op undo snapshots, and deduplicates replaceAgenda buckets', () => {
    const machine = new CoreStateMachine({
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const a = machine.captureThought('Alpha', at(8, 0));
    const b = machine.captureThought('Beta', at(8, 1));
    const c = machine.captureThought('Gamma', at(8, 2));
    machine.finishDump();
    machine.acceptAllTriage();
    expect(machine.state.nowOrder).toEqual([a.id, b.id, c.id]);

    // Self-anchored re-add in Agenda (`afterTaskId === taskId`) must keep Alpha at index 0, NOT yank it to the end,
    // and must not push a no-op Undo entry when status is already todo!
    const undoBefore = machine.undoDepth;
    machine.readdExistingTask(a.id, { target: 'now-after', afterTaskId: a.id });
    expect(machine.state.nowOrder).toEqual([a.id, b.id, c.id]);
    expect(machine.undoDepth).toBe(undoBefore);

    // Self-anchored re-add of a completed task in Agenda reopens it IN PLACE at index 0
    machine.setStatus(a.id, 'done');
    machine.readdExistingTask(a.id, { target: 'now-after', afterTaskId: a.id });
    expect(machine.state.nowOrder).toEqual([a.id, b.id, c.id]);
    expect(machine.state.tasks[a.id]?.status).toBe('todo');

    // Self-anchored re-add in Later keeps task at its original index
    machine.deferNowToLater(a.id);
    machine.deferNowToLater(b.id);
    expect(machine.state.laterOrder).toEqual([a.id, b.id]);
    const laterUndoBefore = machine.undoDepth;
    machine.readdExistingTask(a.id, { target: 'later-after', afterTaskId: a.id });
    expect(machine.state.laterOrder).toEqual([a.id, b.id]);
    expect(machine.undoDepth).toBe(laterUndoBefore);

    // Re-adding top Triage item with triage-next keeps it at index 0 (not moved behind index 1)
    const d = machine.captureThought('Delta', at(8, 3));
    const e = machine.captureThought('Echo', at(8, 4));
    expect(machine.state.triageQueue).toEqual([d.id, e.id]);
    const triageUndoBefore = machine.undoDepth;
    machine.readdExistingTask(d.id, { target: 'triage-next' });
    expect(machine.state.triageQueue).toEqual([d.id, e.id]);
    expect(machine.undoDepth).toBe(triageUndoBefore);

    // replaceAgenda deduplicates IDs and removes them from laterOrder / triageQueue
    machine.replaceAgenda([a.id, a.id, d.id]);
    expect(machine.state.nowOrder).toEqual([a.id, d.id]);
    expect(machine.state.laterOrder).not.toContain(a.id);
    expect(machine.state.triageQueue).not.toContain(d.id);
  });

  it('reconciles Triage Replace-vs-Append prompt accurately across Undo and marking the final Triage card done', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-triage-undo-done-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => at(9, 0) });

      // Seed existing baseline Agenda
      const old1 = await engine.captureThought('Old Baseline', at(8, 0));
      await engine.finishDump();
      await engine.triageNext('now');
      expect(engine.state.nowOrder).toEqual([old1.id]);

      // Case 1: Send new1 -> Now, Undo, then send new1 -> Later -> MUST NOT prompt Replace!
      await vm.setPhase('dump');
      const new1 = await vm.submitDumpLine('Undecided Task');
      await vm.finishDump();
      await vm.triageDecision('now');
      expect(vm.getSnapshot().pendingTriagePrompt).not.toBeNull();

      await vm.undo();
      expect(vm.getSnapshot().phase).toBe('triage');
      await vm.triageDecision('later');
      expect(vm.getSnapshot().phase).toBe('agenda');
      expect(vm.getSnapshot().pendingTriagePrompt).toBeNull();
      expect(engine.state.nowOrder).toEqual([old1.id]);
      expect(engine.state.laterOrder).toContain(new1!.id);

      // Case 2: Send first -> Now, mark second (last card in Triage) -> done -> MUST prompt Replace with only [first]!
      await vm.setPhase('dump');
      const keep = await vm.submitDumpLine('Keep For Today');
      const doneInTriage = await vm.submitDumpLine('Already Done');
      await vm.finishDump();
      await vm.triageDecision('now');
      await vm.setTaskStatus(doneInTriage!.id, 'done');

      const snap = vm.getSnapshot();
      expect(snap.phase).toBe('agenda');
      expect(snap.pendingTriagePrompt).not.toBeNull();
      expect(snap.pendingTriagePrompt?.newNowIds).toEqual([keep!.id]);
      expect(snap.pendingTriagePrompt?.baselineNowIds).toEqual([old1.id]);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('ObsidianViewModel supports timestamped snapshot and no-export options on Replace (128)', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-triage-replace-opts-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const vm = new ObsidianViewModel(engine, {
        nowFn: () => new Date(2026, 10, 22, 14, 35, 29, 0),
      });

      await engine.captureThought('Baseline Item', at(8, 0));
      await engine.finishDump();
      await engine.triageNext('now');
      expect(engine.state.nowOrder).toEqual(['baseline-item']);

      // 1. Replace with timestamped export (includes exact seconds from nowFn, not minute-floored)
      await vm.setPhase('dump');
      await vm.submitDumpLine('Replacement One');
      await vm.finishDump();
      await vm.triageDecision('now');
      expect(vm.getSnapshot().pendingTriagePrompt).not.toBeNull();

      await vm.commitTriageChoice('replace-timestamped');
      expect(engine.state.nowOrder).toEqual(['replacement-one']);
      const filesAfterTimestamped = await repo.listMarkdownFileNames();
      expect(filesAfterTimestamped).toContain('agenda-2026-11-22-14-35-29.md');
      const { content: tsContent } = await repo.readMarkdownFile('agenda-2026-11-22-14-35-29.md');
      expect(tsContent).toContain('[[baseline-item|Baseline Item]]');

      // 2. Replace without exporting a snapshot
      await vm.setPhase('dump');
      await vm.submitDumpLine('Replacement Two');
      await vm.finishDump();
      await vm.triageDecision('now');
      expect(vm.getSnapshot().pendingTriagePrompt).not.toBeNull();

      await vm.commitTriageChoice('replace-no-snapshot');
      expect(engine.state.nowOrder).toEqual(['replacement-two']);
      const filesAfterNoSnapshot = await repo.listMarkdownFileNames();
      expect(filesAfterNoSnapshot.filter((f) => f.startsWith('agenda-'))).toEqual([
        'agenda-2026-11-22-14-35-29.md',
      ]);
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
