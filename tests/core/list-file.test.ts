import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  AGENDA_EXPORT_FRONTMATTER_TYPE,
  buildAgendaSnapshotFilename,
  buildAgendaTimestampedSnapshotFilename,
  CoreStateMachine,
  digestMarkdownForTasks,
  exportAgendaMarkdown,
  extractSingleLayerLinkedTaskIds,
  formatLinkFileLoadStatus,
  formatTimeline,
  getDirectLinkedTaskIds,
  isAgendaExportMarkdown,
  isLinkListMarkdown,
  parseTaskMarkdown,
  type TaskNode,
} from '../../src/core/index.js';
import { TuiController } from '../../src/tui/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 22, hour, minute, 0, 0);
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('Single-file input for Triage & Agenda + standalone Agenda export', () => {
  it('extracts strictly single-layer wikilinks (no recursive traversal) in file order', () => {
    const childA: TaskNode = {
      id: 'child-a',
      title: 'Child A',
      status: 'todo',
      anchored: false,
      duration: 20,
      links: ['grandchild-1'],
    };
    const grandchild1: TaskNode = {
      id: 'grandchild-1',
      title: 'Grandchild 1',
      status: 'todo',
      anchored: false,
      duration: 15,
      links: [],
    };
    const childB: TaskNode = {
      id: 'child-b',
      title: 'Child B',
      status: 'todo',
      anchored: false,
      duration: 30,
      links: [],
    };
    const doneChild: TaskNode = {
      id: 'child-done',
      title: 'Done Child',
      status: 'done',
      anchored: false,
      duration: 10,
      links: [],
    };

    const listMd = [
      '# Sprint Focus',
      '',
      '- [[child-b|Second first]]',
      '- [[folder/child-a.md]]',
      '- [[child-done]]',
      '- [[missing-task]]',
      '- [[child-b]]',
    ].join('\n');

    const result = extractSingleLayerLinkedTaskIds(listMd, [
      childA,
      grandchild1,
      childB,
      doneChild,
    ]);

    expect(result.sourceTitle).toBe('Sprint Focus');
    // Strictly single-layer: grandchild-1 is NOT pulled into the list, child-done is skipped, order preserved & deduped
    expect(result.taskIds).toEqual(['child-b', 'child-a']);
    expect(result.unresolvedLinks).toEqual(['missing-task']);
  });

  it('loads single-file links into Triage or Agenda, preserves all tasks for rollup, and supports Undo', () => {
    const machine = new CoreStateMachine({
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const a = machine.captureThought('Task A', at(17, 23));
    const b = machine.captureThought('Task B', at(17, 23));
    const sub = machine.captureThought('Subtask B1', at(17, 23));
    machine.updateTaskBody(b.id, `# Task B\n\n- [[${sub.id}]]\n`);
    machine.finishDump();
    machine.acceptAllTriage();

    const listMd = `# Focus Plan\n\n- [[${b.id}]]\n- [[${a.id}]]\n`;

    // Load into Triage (single layer: only b and a, not sub)
    const triageLoaded = machine.loadFromLinkFile(listMd, 'triage');
    expect(triageLoaded.taskIds).toEqual([b.id, a.id]);
    expect(machine.state.phase).toBe('triage');
    expect(machine.state.triageQueue).toEqual([b.id, a.id]);
    expect(machine.state.nowOrder).toEqual([]);
    // All task files stay in state (no deletion/movement) so rollup still sees sub!
    expect(machine.state.tasks[sub.id]).toBeDefined();

    // Triage works normally after loading from file
    machine.triageNext('now'); // b -> Now
    machine.triageNext('later'); // a -> Later
    expect(machine.state.phase).toBe('agenda');
    expect(machine.state.nowOrder).toEqual([b.id]);
    expect(machine.state.laterOrder).toEqual([a.id]);

    // Rollup on b still includes sub (30m + 30m = 60m)
    const timeline = machine.getTimeline(at(17, 23));
    expect(timeline[0]?.durationMinutes).toBe(60);

    // Load directly into Agenda and export to standalone .md
    machine.loadFromLinkFile(listMd, 'agenda');
    expect(machine.state.phase).toBe('agenda');
    expect(machine.state.nowOrder).toEqual([b.id, a.id]);

    const exported = machine.exportAgendaMarkdown(at(17, 23), { title: 'Saved Focus' });
    expect(isAgendaExportMarkdown(exported)).toBe(true);
    expect(exported).toContain(`type: ${AGENDA_EXPORT_FRONTMATTER_TYPE}`);
    expect(exported).toContain(`[[${b.id}|Task B]]`);
    expect(exported).toContain(`[[${a.id}|Task A]]`);

    // Completed tasks in Agenda are included in export by default (matching C001 #3)
    // and can be excluded explicitly via includeDone: false
    machine.setStatus(a.id, 'done');
    const exportedTodoOnly = machine.exportAgendaMarkdown(at(17, 23), {
      title: 'Active Only',
      includeDone: false,
    });
    expect(exportedTodoOnly).toContain(`[[${b.id}|Task B]]`);
    expect(exportedTodoOnly).not.toContain(`[[${a.id}|Task A]]`);
    const exportedWithDone = machine.exportAgendaMarkdown(at(17, 23), {
      title: 'With Completed',
      includeDone: true,
    });
    expect(exportedWithDone).toContain(`[[${a.id}|Task A]]`);
    expect(exportedWithDone).toContain('[DONE]');

    // Undo restores previous state cleanly
    machine.undo(); // undo setStatus(a, 'done')
    machine.undo(); // undo loadFromLinkFile
    expect(machine.state.nowOrder).toEqual([b.id]);
    expect(machine.state.laterOrder).toEqual([a.id]);
  });

  it('exports Agenda to a standalone .md file and reloads it later via FsTaskRepository & TUI without warnings or file moves', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-list-file-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const a = await engine.captureThought('Draft Spec', at(17, 23));
    const meeting = await engine.captureThought('Design Sync', at(17, 23));
    const b = await engine.captureThought('Ship Patch', at(17, 23));
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.setAnchored(meeting.id, true, '2026-11-22T18:00:00');

    // Export Agenda via TUI 'E' prompt into the SAME flat workspace folder
    const controller = new TuiController(engine, dir, () => at(17, 23));
    await controller.handleKey({ sequence: 'E' });
    expect(controller.ui.inputMode.kind).toBe('export-agenda');
    await controller.handleKey({ name: 'return' });

    const exportPath = join(dir, 'agenda-2026-11-22.md');
    const exportedRaw = await readFile(exportPath, 'utf8');
    expect(isAgendaExportMarkdown(exportedRaw)).toBe(true);
    expect(exportedRaw).toContain(`[[${a.id}|Draft Spec]]`);
    expect(exportedRaw).toContain(`[[${meeting.id}|Design Sync]]`);
    expect(exportedRaw).toContain(`[[${b.id}|Ship Patch]]`);

    // Reloading workspace skips the exported agenda file cleanly with ZERO warnings!
    const reloadResult = await engine.reload();
    expect(reloadResult.warnings).toEqual([]);

    // Now clear agenda by deferring tasks, then load the exported file back into Triage via TUI 'F'
    await engine.deferNowToLater(a.id);
    await engine.deferNowToLater(meeting.id);
    await engine.deferNowToLater(b.id);
    expect(engine.state.nowOrder).toEqual([]);

    await controller.handleKey({ sequence: 'F' });
    expect(controller.ui.inputMode.kind).toBe('load-file');
    for (const ch of 'agenda-2026-11-22.md') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'return' });

    expect(engine.state.phase).toBe('triage');
    expect(engine.state.triageQueue).toEqual([a.id, meeting.id, b.id]);

    // Also test loading a plain custom Markdown note (no frontmatter) directly into Agenda via 'f'
    const customNotePath = join(dir, 'my-plan.md');
    await writeFile(customNotePath, `# Custom Plan\n\n- [[${b.id}]]\n- [[${a.id}]]\n`, 'utf8');

    await controller.handleKey({ sequence: 'f' });
    for (const ch of 'my-plan.md') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'return' });

    expect(engine.state.phase).toBe('agenda');
    expect(engine.state.nowOrder).toEqual([b.id, a.id]);
    expect(formatTimeline(engine.getTimeline(at(17, 23)))).toBe(
      [
        '17:23 - 17:53 [TASK] Ship Patch (30m)',
        '17:53 - 18:23 [TASK] Draft Spec (30m)',
      ].join('\n'),
    );

    // Export standalone helper also works directly with raw taskIds
    const rawExport = exportAgendaMarkdown({
      title: 'Raw List',
      taskIds: [a.id, b.id],
      tasks: Object.values(engine.state.tasks),
      exportedAt: at(17, 23),
      includeScheduleInfo: false,
    });
    expect(rawExport).toContain(`- [ ] [[${a.id}|Draft Spec]]`);
    expect(rawExport).toContain(`- [ ] [[${b.id}|Ship Patch]]`);
    expect(rawExport).toContain(`links: ["${a.id}", "${b.id}"]`);
  });

  it('reloads exported stream-and-stones-agenda files with done tasks into Agenda and guards non-destructively on 0 resolved tasks (076)', () => {
    const machine = new CoreStateMachine({
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const t1 = machine.captureThought('Morning Standup', at(9, 0));
    const t2 = machine.captureThought('Code Review', at(9, 0));
    const t3 = machine.captureThought('Deploy Release', at(9, 0));
    machine.finishDump();
    machine.acceptAllTriage();

    const exportedDaily = machine.exportAgendaMarkdown(at(9, 0), {
      title: 'Agenda 2026-11-24',
    });

    // Later, 2 of the 3 tasks are marked done on disk, and the active Agenda is cleared
    machine.setStatus(t1.id, 'done');
    machine.setStatus(t2.id, 'done');
    machine.clearDoneFromAgenda();
    machine.deferNowToLater(t3.id);
    expect(machine.state.nowOrder).toEqual([]);

    // Loading the past exported Agenda file into 'triage' only queues the 1 remaining 'todo' task
    // and reports the 2 done tasks in skippedDoneIds
    const triageResult = machine.loadFromLinkFile(exportedDaily, 'triage');
    expect(triageResult.applied).toBe(true);
    expect(triageResult.taskIds).toEqual([t3.id]);
    expect(triageResult.skippedDoneIds).toEqual([t1.id, t2.id]);
    expect(
      formatLinkFileLoadStatus(triageResult, {
        source: triageResult.sourceTitle ?? 'agenda-2026-11-24.md',
        phase: 'Triage',
      }),
    ).toEqual({
      level: 'info',
      message: 'Loaded 1 task(s) from "Agenda 2026-11-24" into Triage. (2 done task(s) skipped)',
    });

    // Loading the past exported Agenda file into 'agenda' includes BOTH done and todo tasks
    // so completed items remain visible at 0m duration
    const agendaResult = machine.loadFromLinkFile(exportedDaily, 'agenda');
    expect(agendaResult.applied).toBe(true);
    expect(agendaResult.taskIds).toEqual([t1.id, t2.id, t3.id]);
    expect(machine.state.nowOrder).toEqual([t1.id, t2.id, t3.id]);

    // Even when ALL tasks in an exported Agenda are 'done', loading into 'agenda' still shows them
    machine.setStatus(t3.id, 'done');
    const allDoneAgenda = machine.loadFromLinkFile(exportedDaily, 'agenda');
    expect(allDoneAgenda.applied).toBe(true);
    expect(allDoneAgenda.taskIds).toEqual([t1.id, t2.id, t3.id]);

    // Non-destructive guard: loading a file with 0 resolvable tasks into Agenda does NOT wipe nowOrder
    const brokenExport = [
      '---',
      `type: ${AGENDA_EXPORT_FRONTMATTER_TYPE}`,
      'title: "Wrong Folder Agenda"',
      '---',
      '',
      '- [ ] [[non-existent-id-1|Missing 1]]',
      '- [ ] [[non-existent-id-2|Missing 2]]',
    ].join('\n');
    const emptyResult = machine.loadFromLinkFile(brokenExport, 'agenda');
    expect(emptyResult.applied).toBe(false);
    expect(emptyResult.taskIds).toEqual([]);
    expect(emptyResult.unresolvedLinks).toEqual(['non-existent-id-1', 'non-existent-id-2']);
    expect(machine.state.nowOrder).toEqual([t1.id, t2.id, t3.id]);
    const emptyStatus = formatLinkFileLoadStatus(emptyResult, {
      source: emptyResult.sourceTitle ?? 'broken.md',
      phase: 'Agenda',
    });
    expect(emptyStatus.level).toBe('warning');
    expect(emptyStatus.message).toContain('No loadable tasks in "Wrong Folder Agenda" — Agenda left unchanged.');
    expect(emptyStatus.message).toContain('2 unresolved link(s) — check the Tasks folder setting');
  });

  it('digests random and semi-prepared Markdown files (plain todos, uncreated checkbox wikilinks, semi-prepared files, and frontmatter head links) on Agenda load (077)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-digest-file-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const existingTask = await engine.captureThought('Existing Task', at(10, 0));
    const headOnlyTask = await engine.captureThought('Head Only Task', at(10, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();

    // Create a semi-prepared .md file in the workspace directory (no YAML frontmatter head yet)
    const semiPreparedPath = join(dir, 'semi-prepared-note.md');
    await writeFile(
      semiPreparedPath,
      '# Semi Prepared Note\n\nNotes written in Obsidian before frontmatter existed.\n',
      'utf8',
    );

    // Create a semi-prepared plan file with head links, plain todos, checkbox wikilinks, and existing links
    const planPath = join(dir, 'sprint-notes.md');
    await writeFile(
      planPath,
      [
        '---',
        'type: stream-and-stones-list',
        'title: "Sprint Notes"',
        `links: ["${headOnlyTask.id}"]`,
        '---',
        '',
        '# Sprint Notes',
        '',
        '- [ ] Write migration script',
        '- [x] Already finished setup',
        '- [ ] [[Existing Task]]',
        '- [ ] [[New Wikilink Task|Custom Alias Title]]',
        '- [ ] [[semi-prepared-note]]',
        '',
      ].join('\n'),
      'utf8',
    );

    // Load sprint-notes.md into Agenda via TUI 'f', then choose Replace ('r')
    const controller = new TuiController(engine, dir, () => at(10, 0));
    await controller.handleKey({ sequence: 'f' });
    for (const ch of 'sprint-notes.md') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'return' });
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    await controller.handleKey({ sequence: 'r' });

    // 1. New tasks were materialized for plain todos and uncreated checkbox wikilink,
    //    and semi-prepared-note.md was adopted and upgraded in-place with full YAML frontmatter
    expect(engine.state.tasks['write-migration-script']?.title).toBe('Write migration script');
    expect(engine.state.tasks['write-migration-script']?.status).toBe('todo');
    expect(engine.state.tasks['already-finished-setup']?.title).toBe('Already finished setup');
    expect(engine.state.tasks['already-finished-setup']?.status).toBe('done');
    expect(engine.state.tasks['custom-alias-title']?.title).toBe('Custom Alias Title');
    expect(engine.state.tasks['semi-prepared-note']?.title).toBe('Semi Prepared Note');
    expect(engine.state.tasks['semi-prepared-note']?.body).toContain(
      'Notes written in Obsidian before frontmatter existed.',
    );

    // 2. Active todo tasks from body + head were loaded into Agenda in document order
    expect(engine.state.nowOrder).toEqual([
      'write-migration-script',
      existingTask.id,
      'custom-alias-title',
      'semi-prepared-note',
      headOnlyTask.id,
    ]);

    // 3. The source file sprint-notes.md has its head `links:` list, plain `- [ ]` lines,
    //    and newly materialized aliased wikilinks upgraded to canonical `[[id|title]]` on disk
    const updatedPlanRaw = await readFile(planPath, 'utf8');
    expect(isLinkListMarkdown(updatedPlanRaw)).toBe(true);
    expect(updatedPlanRaw).toContain(
      '- [ ] [[write-migration-script|Write migration script]]',
    );
    expect(updatedPlanRaw).toContain(
      '- [x] [[already-finished-setup|Already finished setup]]',
    );
    expect(updatedPlanRaw).toContain(
      '- [ ] [[custom-alias-title|Custom Alias Title]]',
    );
    expect(updatedPlanRaw).toContain(
      `links: ["write-migration-script", "already-finished-setup", "Existing Task", "custom-alias-title", "semi-prepared-note", "${headOnlyTask.id}"]`,
    );

    // 4. Reloading the digested sprint-notes.md a second time resolves every task cleanly
    //    with zero unresolved links and zero duplicate task creation
    const secondLoad = await engine.loadFromLinkFile(
      updatedPlanRaw,
      'agenda',
      { sourcePath: planPath },
      undefined,
      at(10, 5),
    );
    expect(secondLoad.applied).toBe(true);
    expect(secondLoad.unresolvedLinks).toEqual([]);
    expect(secondLoad.createdTaskIds).toEqual([]);
    expect(secondLoad.taskIds).toEqual([
      'write-migration-script',
      existingTask.id,
      'custom-alias-title',
      'semi-prepared-note',
      headOnlyTask.id,
    ]);

    // 5. The adopted semi-prepared file was upgraded in-place on disk with valid task YAML frontmatter
    const upgradedSemiRaw = await readFile(semiPreparedPath, 'utf8');
    const parsedSemi = parseTaskMarkdown(upgradedSemiRaw);
    expect(parsedSemi.id).toBe('semi-prepared-note');
    expect(parsedSemi.title).toBe('Semi Prepared Note');

    // 6. Reloading workspace from disk produces ZERO warnings
    const reloadRes = await engine.reload();
    expect(reloadRes.warnings).toEqual([]);
  });

  it('hardens production timestamped ID digestion, prose/empty/meta non-destructive guards, comma-quoted YAML links, and head deduplication (078)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-digest-prod-'));
    const notesDir = await mkdtemp(join(tmpdir(), 'sns-digest-notes-'));
    tempDirs.push(dir, notesDir);

    const repo = new FsTaskRepository(dir);
    // Deliberately use the real production generateTaskId (no custom idGenerator override!)
    const { engine } = await PersistentEngine.open(repo);

    const commaTask = await engine.captureThought('Plan, review, ship', at(10, 0));
    const existingTodo = await engine.captureThought('Existing Todo', at(10, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();
    const initialNowOrder = [...engine.state.nowOrder];

    // 1. Random prose note outside tasks folder with normal wikilinks and ZERO tasks must NOT be rewritten
    const dailyNotePath = join(notesDir, 'daily-2026-11-28.md');
    const originalDailyRaw = '# 2026-11-28\n\nMet with [[Alice]] about [[Architecture]].\n';
    await writeFile(dailyNotePath, originalDailyRaw, 'utf8');

    const dailyRes = await engine.loadFromLinkFile(
      originalDailyRaw,
      'agenda',
      { sourcePath: dailyNotePath },
      undefined,
      at(10, 0),
    );
    expect(dailyRes.applied).toBe(false);
    expect(dailyRes.taskIds).toEqual([]);
    expect(dailyRes.digestedContentChanged).toBe(false);
    expect(engine.state.nowOrder).toEqual(initialNowOrder);
    expect(await readFile(dailyNotePath, 'utf8')).toBe(originalDailyRaw);

    // 2. Internal stream-and-stones.md workspace metadata file is never digested or overwritten
    await engine.flush();
    const metaPath = repo.getMetaFilePath();
    const originalMetaRaw = await readFile(metaPath, 'utf8');
    const metaLoadRes = await engine.loadFromLinkFile(
      originalMetaRaw,
      'agenda',
      { sourcePath: metaPath },
      undefined,
      at(10, 0),
    );
    expect(metaLoadRes.applied).toBe(false);
    expect(metaLoadRes.taskIds).toEqual([]);
    expect(await readFile(metaPath, 'utf8')).toBe(originalMetaRaw);

    // 3. Semi-prepared file in workspace folder without YAML `id:` keeps its filename stem as ID
    //    under production generateTaskId so [[semi-prod]] continues to resolve cleanly
    const semiProdPath = join(dir, 'semi-prod.md');
    await writeFile(
      semiProdPath,
      '# Semi Prod Note\n\nWritten directly in Obsidian without frontmatter.\n',
      'utf8',
    );

    // 4. Plan note combining comma-quoted frontmatter link, duplicate body+frontmatter reference,
    //    prose wikilink (must not pollute `links:`), checked plain todo for existing todo task,
    //    aliased uncreated checkbox wikilink, and in-folder semi-prepared wikilink
    const prodPlanPath = join(dir, 'prod-plan.md');
    await writeFile(
      prodPlanPath,
      [
        '---',
        'type: stream-and-stones-list',
        'title: "Production Plan"',
        `links: ["Plan, review, ship", "${existingTodo.id}"]`,
        '---',
        '',
        '# Production Plan',
        '',
        'Discussed with [[Alice]] before planning.',
        '- [x] Existing Todo',
        '- [ ] [[Uncreated Alias Target|Aliased Production Task]]',
        '- [ ] [[semi-prod]]',
        '',
      ].join('\n'),
      'utf8',
    );

    const prodRaw = await readFile(prodPlanPath, 'utf8');
    const prodRes = await engine.loadFromLinkFile(
      prodRaw,
      'agenda',
      { sourcePath: prodPlanPath },
      undefined,
      at(10, 0),
    );
    expect(prodRes.applied).toBe(true);
    const aliasedTask = Object.values(engine.state.tasks).find(
      (t) => t.title === 'Aliased Production Task',
    );
    expect(aliasedTask).toBeDefined();
    expect(engine.state.tasks['semi-prod']?.title).toBe('Semi Prod Note');
    expect(prodRes.taskIds).toEqual([
      existingTodo.id,
      aliasedTask!.id,
      'semi-prod',
      commaTask.id,
    ]);

    const updatedProdRaw = await readFile(prodPlanPath, 'utf8');
    // Existing `todo` task written as `- [x] Existing Todo` is synced back to `- [ ] [[id|Existing Todo]]`
    expect(updatedProdRaw).toContain(`- [ ] [[${existingTodo.id}|Existing Todo]]`);
    // Newly materialized aliased wikilink is upgraded to canonical `[[id|Title]]`
    expect(updatedProdRaw).toContain(`- [ ] [[${aliasedTask!.id}|Aliased Production Task]]`);
    // In-folder semi-prepared link keeps `[[semi-prod]]` because id === 'semi-prod'
    expect(updatedProdRaw).toContain('- [ ] [[semi-prod]]');
    // Prose link `Alice` is NEVER copied into frontmatter `links:`, and `existingTodo.id` is not duplicated
    expect(updatedProdRaw).toContain(
      `links: ["${existingTodo.id}", "${aliasedTask!.id}", "semi-prod", "Plan, review, ship"]`,
    );
    expect(updatedProdRaw).not.toContain('"Alice"');

    // Second load resolves all 4 tasks with 0 newly created duplicates
    const secondProdRes = await engine.loadFromLinkFile(
      updatedProdRaw,
      'agenda',
      { sourcePath: prodPlanPath },
      undefined,
      at(10, 5),
    );
    expect(secondProdRes.createdTaskIds).toEqual([]);
    expect(secondProdRes.taskIds).toEqual([
      existingTodo.id,
      aliasedTask!.id,
      'semi-prod',
      commaTask.id,
    ]);

    // 5. Empty frontmatter (`---\n---`) outside tasks folder upserts cleanly without duplicate `---`
    const emptyFmPath = join(notesDir, 'empty-fm.md');
    await writeFile(emptyFmPath, '---\n---\n\n- [ ] Empty FM Todo\n', 'utf8');
    const emptyFmRes = await engine.loadFromLinkFile(
      await readFile(emptyFmPath, 'utf8'),
      'agenda',
      { sourcePath: emptyFmPath },
      undefined,
      at(10, 5),
    );
    expect(emptyFmRes.applied).toBe(true);
    const updatedEmptyFm = await readFile(emptyFmPath, 'utf8');
    expect(updatedEmptyFm.match(/^---$/gm)).toHaveLength(2);
    expect(updatedEmptyFm).toContain('links: [');

    // Workspace reloads cleanly with 0 warnings
    const reloadRes = await engine.reload();
    expect(reloadRes.warnings).toEqual([]);
  });

  it('adopts semi-prepared files from plain checkboxes & source-relative paths and preserves fresh managed-task frontmatter on load (079)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-079-tasks-'));
    const extDir = await mkdtemp(join(tmpdir(), 'sns-079-ext-'));
    tempDirs.push(dir, extDir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo);

    // 1. In-folder semi-prepared note referenced ONLY by a plain `- [ ] Project Brief` checkbox
    const inFolderSemiPath = join(dir, 'Project Brief.md');
    await writeFile(
      inFolderSemiPath,
      '# Project Brief\n\nExisting notes inside Project Brief.\n',
      'utf8',
    );
    // 2. External sibling semi-prepared note next to extDir/plan.md
    const siblingSemiPath = join(extDir, 'Sibling Spec.md');
    await writeFile(siblingSemiPath, '# Sibling Spec\n\nSibling specification details.\n', 'utf8');

    const planPath = join(extDir, 'plan.md');
    await writeFile(
      planPath,
      [
        '# Sprint Plan',
        '',
        '- [ ] Project Brief',
        '- [ ] [[Sibling Spec]]',
        '',
      ].join('\n'),
      'utf8',
    );

    const loadRes = await engine.loadFromLinkFile(
      await readFile(planPath, 'utf8'),
      'agenda',
      { sourcePath: planPath },
      undefined,
      at(11, 0),
    );
    expect(loadRes.applied).toBe(true);
    // Project Brief was adopted IN-PLACE (id === 'Project Brief', zero duplicate file)
    expect(engine.state.tasks['Project Brief']?.body).toContain(
      'Existing notes inside Project Brief.',
    );
    expect(loadRes.taskIds[0]).toBe('Project Brief');
    // Sibling Spec was adopted from extDir/Sibling Spec.md (body preserved, flat task saved in dir)
    const siblingTaskId = loadRes.taskIds[1]!;
    expect(engine.state.tasks[siblingTaskId]?.title).toBe('Sibling Spec');
    expect(engine.state.tasks[siblingTaskId]?.body).toContain('Sibling specification details.');
    // Original external sibling file stays untouched
    expect(await readFile(siblingSemiPath, 'utf8')).toBe(
      '# Sibling Spec\n\nSibling specification details.\n',
    );

    // 3. Managed task file externally edited (title, duration, extraFrontmatter + new plain todo)
    // and immediately loaded into Agenda BEFORE reload() preserves all fresh frontmatter!
    const parent = await engine.captureThought('Old Parent Title', at(11, 5));
    const parentPath = repo.getTaskFilePath(parent.id);
    const freshParentMd = [
      '---',
      `id: "${parent.id}"`,
      'title: "Fresh External Title"',
      'status: todo',
      'anchored: false',
      'duration: 45',
      'links: []',
      'priority: urgent',
      '---',
      '',
      '# Fresh External Title',
      '',
      '- [ ] Fresh Child Todo',
      '',
    ].join('\n');
    await writeFile(parentPath, freshParentMd, 'utf8');

    const parentLoad = await engine.loadFromLinkFile(
      freshParentMd,
      'agenda',
      { sourcePath: parentPath },
      undefined,
      at(11, 10),
    );
    expect(parentLoad.applied).toBe(true);
    expect(engine.state.tasks[parent.id]?.title).toBe('Fresh External Title');
    expect(engine.state.tasks[parent.id]?.duration).toBe(45);
    expect(engine.state.tasks[parent.id]?.extraFrontmatter).toEqual(['priority: urgent']);

    const parentOnDisk = parseTaskMarkdown(await readFile(parentPath, 'utf8'));
    expect(parentOnDisk.title).toBe('Fresh External Title');
    expect(parentOnDisk.duration).toBe(45);
    expect(parentOnDisk.extraFrontmatter).toEqual(['priority: urgent']);
    expect(parentOnDisk.links).toHaveLength(1);
  });

  it('respects nested CommonMark fenced code blocks and single-line inline backticks in digestion and link extraction (087)', () => {
    const existingFake: TaskNode = {
      id: 'fake-in-fence',
      title: 'Fake In Fence',
      status: 'todo',
      anchored: false,
      duration: 30,
      links: [],
    };
    const existingReal: TaskNode = {
      id: 'real-after',
      title: 'Real After',
      status: 'todo',
      anchored: false,
      duration: 30,
      links: [],
    };

    const md = [
      '# Docs With Nested Fences',
      '',
      '````markdown',
      '```',
      '- [ ] Should Not Materialize',
      '- [ ] [[fake-in-fence]]',
      '~~~',
      '- [ ] Still Inside Four Backticks',
      '```',
      '````',
      '',
      '```inline``` followed by real list:',
      '- [ ] [[real-after]]',
      '- [ ] Brand New Real Todo',
      '',
    ].join('\n');

    let seq = 0;
    const digested = digestMarkdownForTasks(md, {
      tasks: [existingFake, existingReal],
      allocateId: (title) => `new-${++seq}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      materializeCheckboxWikilinks: true,
    });

    // Only the real tasks outside the nested fence are resolved/created
    expect(digested.createdTasks.map((t) => t.title)).toEqual(['Brand New Real Todo']);
    expect(digested.taskIds).toEqual(['real-after', digested.createdTasks[0]!.id]);
    // Nested fence contents remain byte-for-byte untouched
    expect(digested.digestedMarkdown).toContain('- [ ] Should Not Materialize\n');
    expect(digested.digestedMarkdown).toContain('- [ ] Still Inside Four Backticks\n');
    expect(digested.digestedMarkdown).toContain('- [ ] [[fake-in-fence]]\n');

    // extractSingleLayerLinkedTaskIds & getDirectLinkedTaskIds ignore nested fence links too
    const extracted = extractSingleLayerLinkedTaskIds(md, [existingFake, existingReal]);
    expect(extracted.taskIds).toEqual(['real-after']);

    const parentNode: TaskNode = {
      id: 'parent-doc',
      title: 'Docs With Nested Fences',
      status: 'todo',
      anchored: false,
      duration: 30,
      links: [],
      body: md,
    };
    expect(getDirectLinkedTaskIds(parentNode, [existingFake, existingReal])).toEqual(['real-after']);
  });

  it('restores pre-existing in-place adopted notes on Undo instead of deleting them, and digests [WIP] bracketed titles idempotently (088)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-088-adopt-undo-'));
    tempDirs.push(dir);

    const originalBrief = '# Project Brief\n\nPre-existing user notes that must NEVER be deleted.\n';
    const briefPath = join(dir, 'Project Brief.md');
    await writeFile(briefPath, originalBrief, 'utf8');

    const planPath = join(dir, 'Sprint Plan.md');
    await writeFile(
      planPath,
      ['# Sprint Plan', '', '- [ ] Project Brief', '- [ ] [WIP] Refactor auth', '- [ ] Fix [Bug]', ''].join('\n'),
      'utf8',
    );

    let seq = 0;
    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => `2026-11-28-1000-x${++seq}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    });

    const planRaw = await readFile(planPath, 'utf8');
    const pass1 = await engine.loadFromLinkFile(planRaw, 'agenda', { sourcePath: planPath }, undefined, at(10, 0));
    expect(pass1.taskIds).toHaveLength(3);
    expect(pass1.taskIds[0]).toBe('Project Brief');
    expect(engine.state.tasks['Project Brief']?.body).toContain('Pre-existing user notes');

    // Pass 2 on the digested Sprint Plan MUST be completely idempotent — zero duplicate tasks for `[WIP]` or `Fix [Bug]`!
    const digestedPlanRaw = await readFile(planPath, 'utf8');
    expect(digestedPlanRaw).toContain('[WIP] Refactor auth]]');
    expect(digestedPlanRaw).toContain('Fix [Bug]]]');
    const taskCountAfterPass1 = Object.keys(engine.state.tasks).length;
    const pass2 = await engine.loadFromLinkFile(
      digestedPlanRaw,
      'agenda',
      { sourcePath: planPath },
      undefined,
      at(10, 5),
    );
    expect(pass2.createdTaskIds).toEqual([]);
    expect(pass2.taskIds).toEqual(pass1.taskIds);
    expect(Object.keys(engine.state.tasks).length).toBe(taskCountAfterPass1);

    // Undo back past both loads: newly created tasks are removed, while pre-existing `Project Brief.md`
    // is NEVER deleted — its original pre-adoption Markdown content is restored intact!
    await engine.undo(); // undo pass2
    await engine.undo(); // undo pass1
    const restoredBrief = await readFile(briefPath, 'utf8');
    expect(restoredBrief).toBe(originalBrief);

    // Redo re-adopts `Project Brief.md` in place cleanly
    await engine.redo();
    const readoptedBrief = await readFile(briefPath, 'utf8');
    expect(parseTaskMarkdown(readoptedBrief).id).toBe('Project Brief');
  });

  it('supports mode: "append" in loadFromLinkFile without dropping existing Agenda items', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-append-'));
    try {
      const repo = new FsTaskRepository(dir);
      const { engine } = await PersistentEngine.open(repo);

      const existing = await engine.captureThought('Existing Agenda Item', at(9, 0));
      const laterOnly = await engine.captureThought('Later Item', at(9, 0));
      await engine.finishDump();
      await engine.triageNext('now');
      await engine.triageNext('later');

      const res = await engine.loadFromLinkFile(
        `# Extra Plan\n- [ ] New Imported Task\n- [[${laterOnly!.id}]]\n`,
        'agenda',
        { mode: 'append' },
        undefined,
        at(9, 5),
      );
      expect(res.applied).toBe(true);
      expect(res.appliedTaskIds).toHaveLength(2);
      expect(engine.state.nowOrder).toEqual([existing!.id, ...res.appliedTaskIds!]);
      expect(engine.state.laterOrder).not.toContain(laterOnly!.id);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('builds timestamped agenda snapshot filenames with second precision (agenda-YYYY-MM-DD-HH-mm-ss.md) and same-second collision suffixes', () => {
    const d = new Date('2026-11-22T14:05:09.000Z');
    expect(buildAgendaSnapshotFilename(d, [], { timeZone: 'UTC' })).toBe(
      'agenda-2026-11-22-14-05-09.md',
    );
    expect(buildAgendaTimestampedSnapshotFilename(d, [], { timeZone: 'UTC' })).toBe(
      'agenda-2026-11-22-14-05-09.md',
    );
    expect(
      buildAgendaSnapshotFilename(
        d,
        ['agenda-2026-11-22-14-05-09.md', 'agenda-2026-11-22-14-05-09-1.md'],
        { timeZone: 'UTC' },
      ),
    ).toBe('agenda-2026-11-22-14-05-09-2.md');
    // Different seconds in the same minute produce distinct timestamped filenames without index suffixes
    const d2 = new Date('2026-11-22T14:05:42.000Z');
    expect(
      buildAgendaSnapshotFilename(d2, ['agenda-2026-11-22-14-05-09.md'], { timeZone: 'UTC' }),
    ).toBe('agenda-2026-11-22-14-05-42.md');
  });
});
