import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FsTaskRepository } from '../../src/adapters/fs-repository.js';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import {
  AGENDA_HISTORY_FILENAME,
  appendAgendaHistoryEntries,
  CoreStateMachine,
  deriveAgendaHistoryEvents,
  findWikilinks,
  formatAgendaHistoryLine,
  isAgendaHistoryMarkdown,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  ObsidianVaultRepository,
  ObsidianViewModel,
  VaultSyncController,
} from '../../src/obsidian/index.js';

describe('agenda-history core & persistence', () => {
  it('recognizes agenda-history frontmatter and rejects ordinary notes', () => {
    expect(
      isAgendaHistoryMarkdown('---\nstream-and-stones-history: true\n---\n\n# Agenda History\n'),
    ).toBe(true);
    expect(
      isAgendaHistoryMarkdown('\uFEFF---\r\nstream-and-stones-history: true\r\n---\r\n'),
    ).toBe(true);
    expect(isAgendaHistoryMarkdown('---\nid: foo\ntitle: Foo\n---\n')).toBe(false);
    expect(isAgendaHistoryMarkdown('# Plain note\n')).toBe(false);
  });

  it('derives history events for add, move, done, reopen, rename, resize, stone, defer, and remove', () => {
    const t0 = new Date('2026-12-02T09:00:00.000Z');
    const machine = new CoreStateMachine({ idGenerator: () => '1' });

    const s0 = machine.state;
    const taskA = machine.captureThought('Write spec', t0);
    const s1 = machine.state;
    const evAdd = deriveAgendaHistoryEvents(s0, s1, t0);
    expect(evAdd.some((e) => e.action === 'added' && e.taskId === taskA.id)).toBe(true);

    machine.triageNext('now');
    const s2 = machine.state;
    expect(deriveAgendaHistoryEvents(s1, s2, t0).some((e) => e.action === 'added' && e.detail === 'triage → agenda')).toBe(true);

    const taskB = machine.appendThought('Review PR', t0);
    machine.triageNext('now');
    const s3 = machine.state;
    expect(deriveAgendaHistoryEvents(s2, s3, t0).some((e) => e.action === 'added' && e.taskId === taskB.id)).toBe(true);

    machine.reorderNow(taskB.id, 0);
    const s4 = machine.state;
    expect(deriveAgendaHistoryEvents(s3, s4, t0).some((e) => e.action === 'moved' && e.taskId === taskB.id)).toBe(true);

    machine.stepTaskDuration(taskA.id, 1);
    const s5 = machine.state;
    expect(deriveAgendaHistoryEvents(s4, s5, t0).some((e) => e.action === 'resized' && e.taskId === taskA.id)).toBe(true);

    machine.updateTaskTitle(taskA.id, 'Write v2 spec');
    const s6 = machine.state;
    expect(deriveAgendaHistoryEvents(s5, s6, t0).some((e) => e.action === 'renamed' && e.taskId === taskA.id)).toBe(true);

    machine.setStatus(taskA.id, 'done', t0);
    const s7 = machine.state;
    expect(deriveAgendaHistoryEvents(s6, s7, t0).some((e) => e.action === 'done' && e.taskId === taskA.id)).toBe(true);

    machine.setStatus(taskA.id, 'todo', t0);
    const s8 = machine.state;
    expect(deriveAgendaHistoryEvents(s7, s8, t0).some((e) => e.action === 'reopened' && e.taskId === taskA.id)).toBe(true);

    machine.deferNowToLater(taskB.id);
    const s9 = machine.state;
    expect(deriveAgendaHistoryEvents(s8, s9, t0).some((e) => e.action === 'deferred' && e.taskId === taskB.id)).toBe(true);

    machine.removeFromAgenda(taskA.id);
    const s10 = machine.state;
    expect(deriveAgendaHistoryEvents(s9, s10, t0).some((e) => e.action === 'removed' && e.taskId === taskA.id)).toBe(true);
  });

  it('appends entries grouped by date heading', () => {
    const d1 = new Date('2026-12-02T09:15:00.000Z');
    const d2 = new Date('2026-12-03T10:30:00.000Z');
    const first = appendAgendaHistoryEntries(
      null,
      [{ timestamp: d1, action: 'added', taskId: 'a-1', title: 'First task', detail: '(15m) → agenda' }],
      { timeZone: 'UTC' },
    );
    expect(first).toContain('stream-and-stones-history: true');
    expect(first).toContain('## 2026-12-02');
    expect(first).toContain('- `09:15` **added** [[a-1|First task]] (15m) → agenda');

    const second = appendAgendaHistoryEntries(
      first,
      [
        { timestamp: d1, action: 'done', taskId: 'a-1', title: 'First task' },
        { timestamp: d2, action: 'added', taskId: 'b-2', title: 'Next day' },
      ],
      { timeZone: 'UTC' },
    );
    expect(second.match(/## 2026-12-02/g)?.length).toBe(1);
    expect(second).toContain('## 2026-12-03');
    expect(second).toContain('- `09:15` **done** [[a-1|First task]]');
    expect(second).toContain('- `10:30` **added** [[b-2|Next day]]');
  });

  it('persists agenda-history.md via FsTaskRepository and ignores it on reload', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sns-history-'));
    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo, { recordAgendaHistory: true });
      const task = await engine.appendThought('Test history');
      await engine.triageNext('now');
      await engine.setStatus(task.id, 'done');
      await engine.flush();

      const historyContent = readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8');
      expect(historyContent).toContain('stream-and-stones-history: true');
      expect(historyContent).toContain(`[[${task.id}|Test history]]`);
      expect(historyContent).toContain('**done**');

      const reloaded = await repo.loadTasks();
      expect(reloaded.tasks.map((t) => t.id)).toEqual([task.id]);

      // Toggling hideDone in ObsidianViewModel hides done tasks without deleting them
      const vm = new ObsidianViewModel(engine);
      expect(vm.getSnapshot().timeline.some((s) => s.kind === 'task' && s.task.status === 'done')).toBe(true);
      expect(vm.toggleHideDone()).toBe(true);
      const hiddenSnap = vm.getSnapshot();
      expect(hiddenSnap.hideDone).toBe(true);
      expect(hiddenSnap.hiddenDoneCount).toBe(1);
      expect(hiddenSnap.timeline.some((s) => s.kind === 'task' && s.task.status === 'done')).toBe(false);
      expect(vm.toggleHideDone()).toBe(false);
      expect(vm.getSnapshot().timeline.some((s) => s.kind === 'task' && s.task.status === 'done')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses updated PersistentEngine timezone when appending subsequent agenda-history entries', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sns-history-tz-'));
    const utcInstant = new Date('2026-12-02T22:30:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(utcInstant);
    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo, {
        recordAgendaHistory: true,
        timeZone: 'UTC',
      });
      await engine.appendThought('UTC entry', utcInstant);
      await engine.flush();

      // Switch live to UTC+13 (Pacific/Auckland in December: 2026-12-03 11:30)
      engine.setTimeZone('Pacific/Auckland');
      await engine.appendThought('Auckland entry', utcInstant);
      await engine.flush();

      const historyContent = readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8');
      expect(historyContent).toContain('## 2026-12-02');
      expect(historyContent).toContain('- `22:30` **added**');
      expect(historyContent).toContain('## 2026-12-03');
      expect(historyContent).toContain('- `11:30` **added**');
    } finally {
      vi.useRealTimers();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('invalidates historyCache on PersistentEngine.reload() so external agenda-history.md edits are never clobbered', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sns-history-reload-'));
    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo, { recordAgendaHistory: true });
      await engine.appendThought('First device task');
      await engine.flush();

      // Simulate another synced device appending to agenda-history.md on disk
      const historyPath = join(dir, AGENDA_HISTORY_FILENAME);
      const before = readFileSync(historyPath, 'utf8');
      const remoteLine = '- `08:00` **added** [[remote-id|Synced from phone]] (15m) → agenda\n';
      writeFileSync(historyPath, `${before}${remoteLine}`, 'utf8');

      await engine.reload();
      await engine.appendThought('Second local task');
      await engine.flush();

      const after = readFileSync(historyPath, 'utf8');
      expect(after).toContain('First device task');
      expect(after).toContain('Synced from phone');
      expect(after).toContain('Second local task');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips reading agenda-history.md during Obsidian loadTasks() and invalidates historyCache on external sync without triggering full reload', async () => {
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'Tasks');
    const { engine } = await PersistentEngine.open(repo, { recordAgendaHistory: true });
    const vm = new ObsidianViewModel(engine);
    const sync = new VaultSyncController(vault, repo, vm, { debounceMs: 20 });
    sync.start();

    try {
      await vm.appendThought('Local Obsidian task', { target: 'now-after' });
      await engine.flush();

      const historyPath = repo.getHistoryPath();
      expect(historyPath).toBe('Tasks/agenda-history.md');

      // Cold loadTasks() should never read agenda-history.md
      const readSpy = vi.spyOn(vault, 'read');
      await repo.loadTasks();
      expect(readSpy.mock.calls.some(([f]) => f.path === historyPath)).toBe(false);
      readSpy.mockRestore();

      // External sync edit to agenda-history.md invalidates cache without triggering reloadFromVault()
      const reloadSpy = vi.spyOn(vm, 'reloadFromVault');
      const before = vault.readRaw(historyPath) ?? '';
      await vault.writeExternalFile(
        historyPath,
        `${before}- \`07:45\` **done** [[mobile-1|Done on mobile]]\n`,
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(reloadSpy).not.toHaveBeenCalled();

      // Subsequent local action preserves the externally synced line instead of overwriting with stale cache
      await vm.appendThought('Follow-up local task', { target: 'now-after' });
      await engine.flush();
      const after = vault.readRaw(historyPath) ?? '';
      expect(after).toContain('Done on mobile');
      expect(after).toContain('Follow-up local task');
      reloadSpy.mockRestore();
    } finally {
      sync.dispose();
    }
  });

  it('matches date headings strictly on line boundaries, preserves FsTaskRepository history cache across loadTasks(), and resets historyCache on write failure', async () => {
    // 1. A task title mentioning "## 2026-12-03" under 2026-12-02 must not hijack the 2026-12-03 section heading
    const d1 = new Date('2026-12-02T09:00:00.000Z');
    const d2 = new Date('2026-12-03T10:00:00.000Z');
    const doc1 = appendAgendaHistoryEntries(
      null,
      [{ timestamp: d1, action: 'added', taskId: 't-1', title: 'Review ## 2026-12-03 agenda' }],
      { timeZone: 'UTC' },
    );
    const doc2 = appendAgendaHistoryEntries(
      doc1,
      [{ timestamp: d2, action: 'added', taskId: 't-2', title: 'Real Dec 3 task' }],
      { timeZone: 'UTC' },
    );
    expect(doc2).toMatch(/^## 2026-12-03$/m);
    expect(doc2).toContain('- `09:00` **added** [[t-1|Review ## 2026-12-03 agenda]]');
    expect(doc2).toContain('## 2026-12-03\n\n- `10:00` **added** [[t-2|Real Dec 3 task]]');

    // 2. FsTaskRepository.hasUnchangedCachedFiles([AGENDA_HISTORY_FILENAME]) remains true after loadTasks()
    const dir = mkdtempSync(join(tmpdir(), 'sns-history-cache-'));
    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo, { recordAgendaHistory: true });
      await engine.appendThought('Cache Survivor');
      await engine.flush();

      await repo.loadTasks();
      expect(await repo.hasUnchangedCachedFiles([AGENDA_HISTORY_FILENAME])).toBe(true);

      // 3. If saveAgendaHistory fails transiently, historyCache is invalidated so subsequent writes re-read disk
      let failOnce = true;
      const origSave = repo.saveAgendaHistory.bind(repo);
      const spy = vi.spyOn(repo, 'saveAgendaHistory').mockImplementation(async (md) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('simulated disk busy');
        }
        return origSave(md);
      });

      await engine.appendThought('Dropped during busy disk');
      await engine.flush();
      expect(readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8')).not.toContain(
        'Dropped during busy disk',
      );

      // Simulate another device writing while cache was invalidated
      const historyPath = join(dir, AGENDA_HISTORY_FILENAME);
      writeFileSync(
        historyPath,
        `${readFileSync(historyPath, 'utf8')}- \`11:00\` **done** [[ext-1|External after error]]\n`,
        'utf8',
      );

      await engine.appendThought('Recovered write');
      await engine.flush();
      const finalHistory = readFileSync(historyPath, 'utf8');
      expect(finalHistory).toContain('External after error');
      expect(finalHistory).toContain('Recovered write');
      expect(finalHistory).not.toContain('Dropped during busy disk');
      spy.mockRestore();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects agenda-history.md in loadFromLinkFile/previewLinkFile, tolerates trailing delimiter spaces, links externalPath, uses operation timestamps, and caches ObsidianVaultRepository history reads (141)', async () => {
    // 1. Trailing whitespace on YAML frontmatter delimiters is tolerated
    expect(
      isAgendaHistoryMarkdown('---  \nstream-and-stones-history: true\n--- \t\n\n# Agenda History\n'),
    ).toBe(true);

    // 2. CoreStateMachine & PersistentEngine never ingest agenda-history.md into Agenda/Triage
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'Tasks');
    const { engine } = await PersistentEngine.open(repo, {
      recordAgendaHistory: true,
      timeZone: 'UTC',
    });
    const opTime = new Date('2026-12-05T08:15:00.000Z');
    const t1 = await engine.captureThought('Active Focus', opTime);
    const t2 = await engine.captureThought('Historical Only', opTime);
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.triageNext('later');
    await engine.flush();

    const historyMd = await repo.loadAgendaHistory();
    expect(historyMd).toBeTruthy();
    expect(historyMd).toContain(`[[${t1.id}|Active Focus]]`);
    expect(historyMd).toContain(`[[${t2.id}|Historical Only]]`);
    // Operation timestamp (08:15 UTC) is recorded instead of wall-clock time
    expect(historyMd).toContain('## 2026-12-05');
    expect(historyMd).toContain('- `08:15` **added**');

    // ObsidianVaultRepository.loadAgendaHistory() populates parsedCache so echo check passes
    expect(await repo.hasUnchangedCachedFiles([repo.getHistoryPath()])).toBe(true);

    // previewLinkFile and loadFromLinkFile refuse to digest agenda-history.md
    const preview = engine.machine.previewLinkFile(historyMd!, 'agenda');
    expect(preview.taskIds).toEqual([]);
    const coreRes = engine.machine.loadFromLinkFile(historyMd!, 'agenda');
    expect(coreRes.applied).toBe(false);
    expect(coreRes.taskIds).toEqual([]);
    const engRes = await engine.loadFromLinkFile(historyMd!, 'agenda');
    expect(engRes.applied).toBe(false);
    expect(engRes.taskIds).toEqual([]);
    expect(engine.state.nowOrder).toEqual([t1.id]);

    // 3. External read-only notes log clickable vault-relative externalPath wikilink targets
    const ext = await engine.addExternalNote('Projects/Spec.md', {
      title: 'Project Spec',
      placement: { target: 'now-after' },
    });
    await engine.flush();
    const updatedHistory = await repo.loadAgendaHistory();
    expect(updatedHistory).toContain('[[Projects/Spec|Project Spec]]');
    expect(updatedHistory).not.toContain(`[[${ext.id}|`);

    // 4. ObsidianVaultRepository shortest-path fallback skips agenda-history.md (case-insensitive)
    await expect(repo.readMarkdownFile('AGENDA-HISTORY')).rejects.toThrow();
  });

  it('rejects empty-frontmatter spoofing, sanitizes hostile wikilinks/newlines in history lines, and handles prototype-key IDs (150)', () => {
    // 1. Empty frontmatter followed by marker + horizontal rule in body is NOT history markdown
    expect(
      isAgendaHistoryMarkdown('---\n---\nstream-and-stones-history: true\n---\n'),
    ).toBe(false);

    // 2. Hostile titles with nested [[ ]], trailing unbalanced ], and multiline rename details stay single-line & non-leaking
    const ts = new Date('2026-12-05T10:15:00.000Z');
    const nestedLine = formatAgendaHistoryLine(
      { timestamp: ts, action: 'added', taskId: 't-1', title: 'Review [[PR]] and End]' },
      { timeZone: 'UTC' },
    );
    expect(nestedLine).not.toMatch(/[\r\n]/);
    const links = findWikilinks(nestedLine);
    expect(links).toHaveLength(1);
    expect(links[0]!.inner).toBe('t-1|Review [PR] and End)');
    expect(nestedLine.endsWith(']]')).toBe(true);

    const renameLine = formatAgendaHistoryLine(
      {
        timestamp: ts,
        action: 'renamed',
        taskId: 't-2',
        linkTarget: '.md',
        title: 'After\n## 2026-12-06\nTitle',
        detail: '"Before" → "After\n## 2026-12-06\nTitle"',
      },
      { timeZone: 'UTC' },
    );
    expect(renameLine).not.toMatch(/[\r\n]/);
    const doc = appendAgendaHistoryEntries(
      null,
      [
        {
          timestamp: ts,
          action: 'renamed',
          taskId: 't-2',
          title: 'After\n## 2026-12-06\nTitle',
          detail: '"Before" → "After\n## 2026-12-06\nTitle"',
        },
      ],
      { timeZone: 'UTC' },
    );
    expect(doc).not.toMatch(/^## 2026-12-06$/m);

    // 3. Prototype-property task IDs are tracked as own properties in deriveAgendaHistoryEvents
    const emptyState = { phase: 'agenda' as const, tasks: {}, triageQueue: [], nowOrder: [], laterOrder: [] };
    const protoState = {
      phase: 'agenda' as const,
      tasks: {
        constructor: {
          id: 'constructor',
          title: 'Constructor task',
          status: 'todo' as const,
          anchored: false,
          duration: 15,
          links: [],
        },
      },
      triageQueue: [],
      nowOrder: ['constructor'],
      laterOrder: [],
    };
    expect(deriveAgendaHistoryEvents(emptyState, protoState, ts).map((e) => e.action)).toContain('added');
    expect(deriveAgendaHistoryEvents(protoState, emptyState, ts).map((e) => e.action)).toContain('removed');
  });

  it('tracks Sub-Agenda curation transitions (create, link, multi-parent DAG, reorder, group, elevate, ungroup, remove, digest) and propagates PersistentEngine/ViewModel nowFn clocks (161)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sns-history-subagenda-161-'));
    let clockMs = Date.parse('2026-12-06T14:05:00.000Z');
    const stepClock = (mins = 1): Date => {
      clockMs += mins * 60_000;
      return new Date(clockMs);
    };

    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo, {
        recordAgendaHistory: true,
        timeZone: 'UTC',
        nowFn: () => new Date(clockMs),
      });

      // Parameterless mutations use engine nowFn (14:05 .. 14:xx UTC, never host wall-clock)
      const parentA = await engine.captureThought('Parent Alpha');
      const existingLater = await engine.captureThought('Later Candidate');
      const leafOne = await engine.captureThought('Leaf One');
      const leafTwo = await engine.captureThought('Leaf Two');
      await engine.finishDump();
      stepClock(); // 14:06
      await engine.triageNext('now'); // parentA -> agenda
      await engine.triageNext('later'); // existingLater -> later
      await engine.triageNext('now'); // leafOne -> agenda
      await engine.triageNext('now'); // leafTwo -> agenda

      // 1. Direct subtask creation inside Sub-Agenda logs "→ sub-agenda" (never "→ dump")
      stepClock(); // 14:07
      const sub1 = await engine.addSubtaskToParent(parentA.id, 'Subtask One');
      const sub2 = await engine.addSubtaskToParent(parentA.id, 'Subtask Two');

      // 2. Linking an existing Later task into Sub-Agenda logs "later → sub-agenda"
      stepClock(); // 14:08
      await engine.addExistingSubtaskToParent(parentA.id, existingLater.id);

      // 3. Reordering subtasks inside Sub-Agenda logs "moved" with "sub-agenda pos X → Y"
      stepClock(); // 14:09
      await engine.reorderSubtaskInParent(parentA.id, existingLater.id, -2);

      // 4. Grouping root Agenda tasks into a new 0m parent logs "agenda → sub-agenda"
      stepClock(); // 14:10
      const grouped = await engine.groupTasksIntoNewParent([leafOne.id, leafTwo.id], 'Leaf Bundle');

      // 5. Multi-parent shared DAG: linking sub1 into grouped.parentTaskId while still in parentA logs "→ sub-agenda",
      //    and unlinking it from grouped.parentTaskId logs "from sub-agenda"
      stepClock(); // 14:11
      await engine.addExistingSubtaskToParent(grouped.parentTaskId, sub1.id);
      stepClock(); // 14:12
      await engine.removeFromAgenda(sub1.id, grouped.parentTaskId);

      // 6. Elevating leafOne from Leaf Bundle into Parent Alpha logs "sub-agenda → sub-agenda",
      //    then elevating leafOne from Parent Alpha to root Agenda logs "sub-agenda → agenda"
      stepClock(); // 14:13
      await engine.elevateTasksFromSubAgenda([leafOne.id], grouped.parentTaskId, {
        target: 'parent',
        targetParentId: parentA.id,
      });
      await engine.elevateTasksFromSubAgenda([leafOne.id], parentA.id, {
        target: 'root',
      });

      // 7. Ungrouping Leaf Bundle elevates leafTwo ("sub-agenda → agenda") and deletes wrapper
      stepClock(); // 14:14
      await engine.ungroupParentTask(grouped.parentTaskId);

      // 8. Removing sub2 from parentA logs "from sub-agenda"
      stepClock(); // 14:15
      await engine.removeFromAgenda(sub2.id, parentA.id);

      // 9. digestSubAgenda materializes plain checkbox subtask into history; externalSyncOnly emits nothing
      const parentPath = join(dir, `${parentA.id}.md`);
      const parentRaw = readFileSync(parentPath, 'utf8');
      writeFileSync(parentPath, `${parentRaw.trimEnd()}\n- [ ] Digested Subtask\n`, 'utf8');
      stepClock(); // 14:16
      const dig1 = await engine.digestSubAgenda(parentA.id);
      expect(dig1.externalSyncOnly).toBe(false);
      await engine.flush();

      const historyBeforeExternalSyncDigest = readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8');
      const syncedParentRaw = readFileSync(parentPath, 'utf8').replace('duration: 30', 'duration: 45');
      writeFileSync(parentPath, syncedParentRaw, 'utf8');
      stepClock(); // 14:17
      const dig2 = await engine.digestSubAgenda(parentA.id);
      await engine.flush();
      expect(dig2.externalSyncOnly).toBe(true);
      expect(readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8')).toBe(
        historyBeforeExternalSyncDigest,
      );

      // 10. NaN nowFn fallback in PersistentEngine & ObsidianViewModel binding
      engine.setNowFn(() => new Date(NaN));
      await engine.stepTaskDuration(parentA.id, 'up'); // falls back safely without throwing Invalid time value
      const vmClock = new Date('2026-12-07T08:30:00.000Z');
      const vm = new ObsidianViewModel(engine, { nowFn: () => vmClock });
      await vm.deferToLater(leafOne.id);
      await engine.flush();

      const historyDoc = readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8');
      expect(historyDoc).toContain('## 2026-12-06');
      expect(historyDoc).toContain(
        `- \`14:07\` **added** [[${sub1.id}|Subtask One]] (30m) → sub-agenda`,
      );
      expect(historyDoc).not.toContain(`[[${sub1.id}|Subtask One]] (30m) → dump`);
      expect(historyDoc).toContain(
        `- \`14:08\` **added** [[${existingLater.id}|Later Candidate]] later → sub-agenda`,
      );
      expect(historyDoc).toContain(
        `- \`14:09\` **moved** [[${existingLater.id}|Later Candidate]] sub-agenda pos 3 → 1`,
      );
      expect(historyDoc).toContain(
        `- \`14:10\` **removed** [[${leafOne.id}|Leaf One]] agenda → sub-agenda`,
      );
      expect(historyDoc).toContain(`- \`14:11\` **added** [[${sub1.id}|Subtask One]] → sub-agenda`);
      expect(historyDoc).toContain(
        `- \`14:12\` **removed** [[${sub1.id}|Subtask One]] from sub-agenda`,
      );
      expect(historyDoc).toContain(
        `- \`14:13\` **added** [[${leafOne.id}|Leaf One]] sub-agenda → sub-agenda`,
      );
      expect(historyDoc).toContain(
        `- \`14:13\` **added** [[${leafOne.id}|Leaf One]] sub-agenda → agenda`,
      );
      expect(historyDoc).toContain(
        `- \`14:14\` **added** [[${leafTwo.id}|Leaf Two]] sub-agenda → agenda`,
      );
      expect(historyDoc).toContain(
        `- \`14:15\` **removed** [[${sub2.id}|Subtask Two]] from sub-agenda`,
      );
      expect(historyDoc).toContain('Digested Subtask]] (30m) → sub-agenda');
      // ObsidianViewModel injected clock (2026-12-07 08:30 UTC) was propagated to PersistentEngine
      expect(historyDoc).toContain('## 2026-12-07');
      expect(historyDoc).toContain(
        `- \`08:30\` **deferred** [[${leafOne.id}|Leaf One]] agenda → later`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('records Sub-Agenda links/unlinks for tasks also sitting in root nowOrder (163)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sns-agenda-history-now-sub-'));
    const now = new Date('2026-12-06T15:10:00.000Z');
    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo, {
        recordAgendaHistory: true,
        timeZone: 'UTC',
        nowFn: () => now,
      });

      const parentA = await engine.captureThought('Parent A', now);
      const parentB = await engine.captureThought('Parent B', now);
      const shared = await engine.captureThought('Shared Focus', now);
      await engine.finishDump();
      await engine.acceptAllTriage();
      expect(engine.state.nowOrder).toEqual([parentA.id, parentB.id, shared.id]);

      // Link shared into parentA & parentB while remaining in root nowOrder
      await engine.addExistingSubtaskToParent(parentA.id, shared.id);
      await engine.addExistingSubtaskToParent(parentB.id, shared.id);
      expect(engine.state.nowOrder).toContain(shared.id);

      // Unlink from parentB and parentA while remaining in root nowOrder
      await engine.removeFromAgenda(shared.id, parentB.id);
      await engine.removeFromAgenda(shared.id, parentA.id);
      expect(engine.state.nowOrder).toContain(shared.id);
      await engine.flush();

      const historyDoc = readFileSync(join(dir, AGENDA_HISTORY_FILENAME), 'utf8');
      const addedSubMatches = historyDoc.match(
        new RegExp(`\\*\\*added\\*\\* \\[\\[${shared.id}\\|Shared Focus\\]\\] → sub-agenda`, 'g'),
      );
      const removedSubMatches = historyDoc.match(
        new RegExp(
          `\\*\\*removed\\*\\* \\[\\[${shared.id}\\|Shared Focus\\]\\] from sub-agenda`,
          'g',
        ),
      );
      expect(addedSubMatches).toHaveLength(2);
      expect(removedSubMatches).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls back to opaque ext-* ID in agenda-history.md when externalPath contains wikilink-unsafe #, [, ], or | characters (164)', () => {
    const t0: TaskNode = {
      id: 'ext-deadbeef-issue-42',
      title: 'Issue #42',
      status: 'todo',
      anchored: false,
      duration: 30,
      links: [],
      externalPath: 'Projects/Issue #42 [Draft] | Plan.md',
      readOnly: true,
    };
    const prev: EngineState = {
      phase: 'agenda',
      tasks: {},
      triageQueue: [],
      nowOrder: [],
      laterOrder: [],
    };
    const next: EngineState = {
      phase: 'agenda',
      tasks: { [t0.id]: t0 },
      triageQueue: [],
      nowOrder: [t0.id],
      laterOrder: [],
    };
    const events = deriveAgendaHistoryEvents(prev, next, new Date('2026-12-06T12:00:00.000Z'));
    expect(events).toHaveLength(1);
    expect(events[0]?.linkTarget).toBeUndefined();
    const line = formatAgendaHistoryLine(events[0]!, { timeZone: 'UTC' });
    expect(line).toBe('- `12:00` **added** [[ext-deadbeef-issue-42|Issue #42]] (30m) → agenda');
  });
});
