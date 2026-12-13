import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  buildSubAgendaPreview,
  CoreStateMachine,
  formatTimeline,
  parseTaskMarkdown,
  projectUnfoldedAgenda,
  serializeTaskMarkdown,
  type TaskNode,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  StreamAndStonesPluginController,
} from '../../src/obsidian/index.js';
import { renderTui, stripAnsi, TuiController } from '../../src/tui/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 22, hour, minute, 0, 0);
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('Opening tasks as Sub-Agendas (Core, TUI, and Obsidian)', () => {
  it('supports nested single-layer sub-agendas, subtask quick-add, reordering, stone anchoring, ghost materialization, and returning to parent in TUI', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-sub-agenda-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const project = await engine.captureThought('Launch v2', at(17, 23));
    const subA = await engine.captureThought('Write Docs', at(17, 23));
    const subB = await engine.captureThought('Record Video', at(17, 23));
    const grandChild = await engine.captureThought('Trim Audio', at(17, 23));
    await engine.updateTaskBody(subB.id, `# Record Video\n\n- [[${grandChild.id}|Trim Audio]]\n`);
    await engine.updateTaskBody(
      project.id,
      `# Launch v2\n\n- [[${subA.id}|Write Docs]]\n- [[${subB.id}|Record Video]]\n`,
    );
    await engine.finishDump();
    await engine.triageNext('now'); // Launch v2 -> Now
    await engine.triageNext('later'); // subA
    await engine.triageNext('later'); // subB
    await engine.triageNext('later'); // grandChild

    const openedFiles: string[] = [];
    const controller = new TuiController(engine, dir, () => at(17, 23), {
      onOpenTaskFile: (filePath) => {
        openedFiles.push(filePath);
      },
    });

    // 'o' still opens the task file for editing
    await controller.handleKey({ sequence: 'o' });
    expect(openedFiles.length).toBe(1);
    expect(openedFiles[0]).toContain(`${project.id}.md`);

    // '>' opens the task as a single-layer sub-agenda (shows subA and subB, NOT grandChild directly,
    // while subB's rollup duration still includes grandChild = 60m!)
    await controller.handleKey({ sequence: '>' });
    expect(controller.getActiveSubAgendaParentId()).toBe(project.id);
    const subSlots = controller.getTimeline();
    expect(formatTimeline(subSlots)).toBe(
      [
        '17:23 - 17:53 [TASK] Write Docs (30m)',
        '17:53 - 18:53 [TASK] Record Video (60m)',
      ].join('\n'),
    );

    // Breadcrumb renders in TUI
    const screen = stripAnsi(
      renderTui(engine.state, controller.ui, subSlots, at(17, 23), engine.canUndo, engine.canRedo),
    );
    expect(screen).toContain('Agenda › Launch v2');

    // Reorder subtask down ('J'): swaps Write Docs and Record Video in parent's body/links
    await controller.handleKey({ sequence: 'J' });
    expect(formatTimeline(controller.getTimeline())).toBe(
      [
        '17:23 - 18:23 [TASK] Record Video (60m)',
        '18:23 - 18:53 [TASK] Write Docs (30m)',
      ].join('\n'),
    );

    // Quick-add ('a') inside sub-agenda creates flat .md subtask AND links it into Launch v2
    await controller.handleKey({ sequence: 'a' });
    for (const ch of 'Publish Post') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'return' });
    expect(controller.getTimeline().map((s) => (s.kind === 'task' ? s.task.title : 'ghost'))).toEqual([
      'Record Video',
      'Write Docs',
      'Publish Post',
    ]);

    // Pressing 'd' on a subtask not in root nowOrder does not crash — shows helpful guidance
    await controller.handleKey({ sequence: 'd' });
    expect(controller.ui.statusMessage).toContain('Subtask is not in root Now agenda');

    // Exporting from a sub-agenda proposes a distinct slugged filename (never overwriting root agenda-YYYY-MM-DD.md)
    await controller.handleKey({ sequence: 'E' });
    expect(controller.ui.inputMode.kind).toBe('export-agenda');
    if (controller.ui.inputMode.kind === 'export-agenda') {
      expect(controller.ui.inputMode.buffer).toBe('agenda-launch-v2-2026-11-22.md');
    }
    await controller.handleKey({ name: 'escape' });

    // Drill one level deeper into Record Video ('g' -> index 0, 'O' -> open sub-agenda)
    await controller.handleKey({ sequence: 'g' });
    await controller.handleKey({ sequence: 'O' });
    expect(controller.getActiveSubAgendaParentId()).toBe(subB.id);
    expect(controller.getTimeline().map((s) => (s.kind === 'task' ? s.task.title : 'ghost'))).toEqual([
      'Trim Audio',
    ]);

    // '<' pops back one level to Launch v2; Backspace pops back to root Agenda
    await controller.handleKey({ sequence: '<' });
    expect(controller.getActiveSubAgendaParentId()).toBe(project.id);
    await controller.handleKey({ name: 'backspace' });
    expect(controller.getActiveSubAgendaParentId()).toBeNull();
    // Root agenda still intact!
    expect(engine.state.nowOrder).toEqual([project.id]);
  });

  it('supports opening tasks as sub-agendas in Obsidian ViewModel with stone anchoring, ghost materialization, and breadcrumb trail', async () => {
    const vault = new BrowserMemoryVault();
    let savedSettings = { ...DEFAULT_OBSIDIAN_SETTINGS };

    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => at(17, 23),
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    await controller.load();
    const vm = controller.viewModel;

    const parent = (await vm.submitDumpLine('Quarterly Review')) as TaskNode;
    const prep = (await vm.submitDumpLine('Gather Metrics')) as TaskNode;
    const sync = (await vm.submitDumpLine('Leadership Sync')) as TaskNode;
    const follow = (await vm.submitDumpLine('Send Summary')) as TaskNode;

    await vm.updateTaskBody(
      parent.id,
      `# Quarterly Review\n\n- [[${prep.id}]]\n- [[${sync.id}]]\n- [[${follow.id}]]\n`,
    );
    await vm.finishDump();
    await vm.triageDecision('now'); // parent
    await vm.triageDecision('later');
    await vm.triageDecision('later');
    await vm.triageDecision('later');

    // Open Quarterly Review as sub-agenda
    await vm.openSubAgenda(parent.id);
    expect(vm.getSnapshot().activeSubAgendaParentId).toBe(parent.id);
    expect(vm.getSnapshot().subAgendaTrail).toEqual([
      { id: parent.id, title: 'Quarterly Review' },
    ]);

    // Anchor Leadership Sync at 18:00 inside sub-agenda -> creates 7m Ghost before it!
    await vm.anchorStone(sync.id, '18:00');
    const subSnap = vm.getSnapshot();
    expect(subSnap.timeline.map((s) => s.kind)).toEqual(['task', 'ghost', 'task', 'task']);

    // Materialize the Ghost directly inside the sub-agenda -> creates flat task & links it into parent!
    const ghostSlot = subSnap.timeline[1]!;
    expect(ghostSlot.kind).toBe('ghost');
    if (ghostSlot.kind === 'ghost') {
      const filled = await vm.materializeGhost(ghostSlot.ghost, 'Check Slides');
      expect(filled.duration).toBe(7);
      expect(controller.engine.state.tasks[parent.id]?.links).toContain(filled.id);
    }

    // Deferring a subtask not in root nowOrder shows transient status instead of throwing
    await vm.deferToLater(prep.id);
    expect(vm.getSnapshot().statusMessage).toContain('Subtask is not in root Now agenda');

    // Export sub-agenda to standalone Markdown (in-memory & file with distinct slugged default filename)
    const subExport = vm.exportAgendaMarkdown();
    expect(subExport).toContain('# Quarterly Review');
    expect(subExport).toContain(`[[${prep.id}|Gather Metrics]]`);
    expect(subExport).toContain('[[check-slides|Check Slides]]');

    const exportedFile = await controller.exportAgendaToFile();
    expect(exportedFile.path).toBe('StreamAndStones/agenda-quarterly-review-2026-11-22.md');
    expect(vault.getAbstractFileByPath(exportedFile.path)).not.toBeNull();

    // Jump back to root Agenda
    vm.jumpToSubAgendaDepth(0);
    expect(vm.getSnapshot().activeSubAgendaParentId).toBeNull();
    expect(vm.getSnapshot().timeline.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
      parent.id,
    ]);

    controller.unload();
  });

  it('restores selection back to the parent task when closing a sub-agenda in TUI and Obsidian renderer', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-sub-restore-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const first = await engine.captureThought('First Task', at(17, 23));
    const second = await engine.captureThought('Second Project', at(17, 23));
    const child = await engine.captureThought('Child Step', at(17, 23));
    await engine.updateTaskBody(second.id, `# Second Project\n\n- [[${child.id}]]\n`);
    await engine.finishDump();
    await engine.triageNext('now'); // first -> index 0
    await engine.triageNext('now'); // second -> index 1
    await engine.triageNext('later'); // child

    const controller = new TuiController(engine, dir, () => at(17, 23));
    // Move to index 1 (Second Project), drill in, then close -> cursor restores to index 1!
    await controller.handleKey({ sequence: 'j' });
    expect(controller.ui.selectedIndex).toBe(1);
    await controller.handleKey({ sequence: '>' });
    expect(controller.getActiveSubAgendaParentId()).toBe(second.id);
    expect(controller.ui.selectedIndex).toBe(0);
    await controller.handleKey({ sequence: '<' });
    expect(controller.getActiveSubAgendaParentId()).toBeNull();
    expect(controller.ui.selectedIndex).toBe(1);
    expect(first.id).toBe('first-task');
  });

  it('opens sub-agenda from body with checkbox-prefixed wikilinks (- [ ] [[id]]) and title-based wikilinks', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-checkbox-links-'));
    tempDirs.push(dir);

    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const parent = await engine.captureThought('Sprint Plan', at(17, 23));
    const taskA = await engine.captureThought('Write Tests', at(17, 23));
    const taskB = await engine.captureThought('Fix Bug', at(17, 23));
    const taskC = await engine.captureThought('Ship Feature', at(17, 23));

    // User writes body with checkbox-prefixed wikilinks (the reported kanban scenario)
    await engine.updateTaskBody(
      parent.id,
      `# Sprint Plan\n\n- [ ] [[${taskA.id}|Write Tests]]\n- [x] [[${taskB.id}]]\n- [ ] [[Ship Feature]]\n`,
    );

    // Mark taskB as done to match the [x] checkbox
    await engine.setStatus(taskB.id, 'done');

    await engine.finishDump();
    await engine.triageNext('now'); // parent -> Now
    await engine.triageNext('later'); // taskA
    await engine.triageNext('later'); // taskB
    await engine.triageNext('later'); // taskC

    // Open as sub-agenda: all three linked tasks should appear
    // taskA via id, taskB via id, taskC via TITLE-based resolution
    const subSlots = engine.getSubAgendaTimeline(parent.id, at(17, 23));
    const subTaskTitles = subSlots
      .filter((s) => s.kind === 'task')
      .map((s) => (s as { kind: 'task'; task: TaskNode }).task.title);

    expect(subTaskTitles).toContain('Write Tests');
    expect(subTaskTitles).toContain('Fix Bug');
    expect(subTaskTitles).toContain('Ship Feature');

    // Also verify via TUI controller
    const controller = new TuiController(engine, dir, () => at(17, 23));
    await controller.handleKey({ sequence: '>' });
    expect(controller.getActiveSubAgendaParentId()).toBe(parent.id);
    const timeline = controller.getTimeline();
    expect(timeline.filter((s) => s.kind === 'task').length).toBe(3);

    // Completing taskC ('Ship Feature', linked by title) synchronizes its checkbox in parent.body (- [ ] -> - [x])
    await engine.setStatus(taskC.id, 'done');
    expect(engine.state.tasks[parent.id]?.body).toContain('- [x] [[Ship Feature]]');

    // Reopening taskB ('Fix Bug') unchecks its checkbox in parent.body (- [x] -> - [ ])
    await engine.setStatus(taskB.id, 'todo');
    expect(engine.state.tasks[parent.id]?.body).toContain(`- [ ] [[${taskB.id}]]`);

    // Quick-adding a subtask into a checkbox-styled parent body preserves checkbox formatting without blank-line gaps
    const taskD = await engine.addSubtaskToParent(
      parent.id,
      'Update Changelog',
      { afterTaskId: taskC.id },
      at(17, 23),
    );
    expect(engine.state.tasks[parent.id]?.body).toBe(
      [
        '# Sprint Plan',
        '',
        `- [ ] [[${taskA.id}|Write Tests]]`,
        `- [ ] [[${taskB.id}]]`,
        '- [x] [[Ship Feature]]',
        `- [ ] [[${taskD.id}|Update Changelog]]`,
        '',
      ].join('\n'),
    );
  });

  it('prevents self-links and duplicate wikilinks in addExistingSubtaskToParent while still reopening done subtasks cleanly', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-sub-agenda-'));
    tempDirs.push(dir);
    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo);

    const parent = await engine.captureThought('Project Alpha', at(17, 23));
    const child = await engine.captureThought('Alpha Subtask', at(17, 23));
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.triageNext('later');

    // Linking a task to itself must be rejected
    await expect(engine.addExistingSubtaskToParent(parent.id, parent.id)).rejects.toThrow(
      /subtask of itself/i,
    );

    // Link child once using checkbox formatting
    await engine.updateTaskBody(parent.id, `# Project Alpha\n\n- [ ] [[${child.id}|Alpha Subtask]]\n`);
    const undoBeforeNoop = engine.machine.undoDepth;

    // Re-adding an already linked active todo child is a clean no-op (no duplicate line, no extra undo frame)
    await engine.addExistingSubtaskToParent(parent.id, child.id);
    expect(engine.machine.undoDepth).toBe(undoBeforeNoop);
    expect(engine.state.tasks[parent.id]?.body?.match(new RegExp(child.id, 'g'))).toHaveLength(1);

    // Marking child done checks parent checkbox; re-adding with reopen=true reopens child and unchecks without duplicating link
    await engine.setStatus(child.id, 'done');
    expect(engine.state.tasks[parent.id]?.body).toContain(`- [x] [[${child.id}|Alpha Subtask]]`);

    await engine.addExistingSubtaskToParent(parent.id, child.id, { reopen: true });
    expect(engine.state.tasks[child.id]?.status).toBe('todo');
    expect(engine.state.tasks[parent.id]?.body).toContain(`- [ ] [[${child.id}|Alpha Subtask]]`);
    expect(engine.state.tasks[parent.id]?.body?.match(new RegExp(child.id, 'g'))).toHaveLength(1);
  });

  it('synchronizes referencing parent body wikilinks (both ID-aliases and title-based links) on updateTaskTitle with Undo/Redo support', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-sub-agenda-'));
    tempDirs.push(dir);
    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo);

    const parent = await engine.captureThought('Epic Roadmap', at(17, 23));
    const childA = await engine.captureThought('Design Mockup', at(17, 23));
    const childB = await engine.captureThought('Implement Prototype', at(17, 23));

    // Parent links childA with ID+alias and childB with title-based wikilink
    await engine.updateTaskBody(
      parent.id,
      `# Epic Roadmap\n\n- [ ] [[${childA.id}|Design Mockup]]\n- [ ] [[Implement Prototype]]\n`,
    );

    // Both appear in sub-agenda timeline
    let timeline = engine.getSubAgendaTimeline(parent.id, at(17, 23));
    expect(timeline.filter((s) => s.kind === 'task').map((s) => (s as { task: TaskNode }).task.title)).toEqual([
      'Design Mockup',
      'Implement Prototype',
    ]);

    // Rename childA: parent body alias must update from 'Design Mockup' to 'Figma Mockups v2'
    await engine.updateTaskTitle(childA.id, 'Figma Mockups v2');
    expect(engine.state.tasks[parent.id]?.body).toContain(`- [ ] [[${childA.id}|Figma Mockups v2]]`);

    // Rename childB: parent body title-based link must update to 'Build Working Prototype'
    // and parent.links must reflect 'Build Working Prototype' so sub-agenda resolution never breaks
    await engine.updateTaskTitle(childB.id, 'Build Working Prototype');
    expect(engine.state.tasks[parent.id]?.body).toContain('- [ ] [[Build Working Prototype]]');
    expect(engine.state.tasks[parent.id]?.links).toContain('Build Working Prototype');

    // Sub-agenda timeline continues to resolve both renamed tasks
    timeline = engine.getSubAgendaTimeline(parent.id, at(17, 23));
    expect(timeline.filter((s) => s.kind === 'task').map((s) => (s as { task: TaskNode }).task.title)).toEqual([
      'Figma Mockups v2',
      'Build Working Prototype',
    ]);

    // Undo restores the previous titles and parent body links
    await engine.undo();
    expect(engine.state.tasks[childB.id]?.title).toBe('Implement Prototype');
    expect(engine.state.tasks[parent.id]?.body).toContain('- [ ] [[Implement Prototype]]');

    // Redo restores the renamed titles and parent body links
    await engine.redo();
    expect(engine.state.tasks[childB.id]?.title).toBe('Build Working Prototype');
    expect(engine.state.tasks[parent.id]?.body).toContain('- [ ] [[Build Working Prototype]]');
  });

  it('digests externally edited parent Markdown files (plain todos, uncreated wikilinks, semi-prepared files) and updates frontmatter head links on Sub-Agenda open (077)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-sub-digest-'));
    tempDirs.push(dir);
    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const parent = await engine.captureThought('Master Project', at(14, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();

    // User creates a semi-prepared note on disk (without YAML frontmatter)
    const semiChildPath = join(dir, 'semi-prepared-subtask.md');
    await writeFile(
      semiChildPath,
      '# Semi Prepared Subtask\n\nDrafted in external editor without frontmatter.\n',
      'utf8',
    );

    // User edits Master Project.md directly on disk (e.g. in Obsidian or $EDITOR):
    // frontmatter still says `links: []`, while body has plain todos and wikilinks
    const parentPath = repo.getTaskFilePath(parent.id);
    await writeFile(
      parentPath,
      [
        '---',
        `id: "${parent.id}"`,
        'title: "Master Project"',
        'status: todo',
        'anchored: false',
        'duration: 30',
        'links: []',
        '---',
        '',
        '# Master Project',
        '',
        '- [ ] First plain todo',
        '- [x] Second completed todo',
        '- [ ] [[Third new wikilink subtask]]',
        '- [[semi-prepared-subtask]]',
        '',
      ].join('\n'),
      'utf8',
    );

    // User immediately opens Master Project as a Sub-Agenda ('>' in TUI) before any background reload
    const controller = new TuiController(engine, dir, () => at(14, 0));
    await controller.handleKey({ sequence: '>' });
    expect(controller.getActiveSubAgendaParentId()).toBe(parent.id);

    // All 4 items from the body were digested into real TaskNodes and appear in the Sub-Agenda timeline!
    const slots = controller.getTimeline();
    const titlesAndStatuses = slots
      .filter((s) => s.kind === 'task')
      .map((s) => {
        const t = (s as { kind: 'task'; task: TaskNode }).task;
        return `${t.title}:${t.status}:${s.durationMinutes}m`;
      });
    expect(titlesAndStatuses).toEqual([
      'First plain todo:todo:30m',
      'Second completed todo:done:0m',
      'Third new wikilink subtask:todo:30m',
      'Semi Prepared Subtask:todo:30m',
    ]);

    // The parent file on disk now has its frontmatter head `links: [...]` and body lines updated!
    const parentDiskRaw = await readFile(parentPath, 'utf8');
    const parsedParentDisk = parseTaskMarkdown(parentDiskRaw);
    expect(parsedParentDisk.links).toEqual([
      'first-plain-todo',
      'second-completed-todo',
      'third-new-wikilink-subtask',
      'semi-prepared-subtask',
    ]);
    expect(parentDiskRaw).toContain('- [ ] [[first-plain-todo|First plain todo]]');
    expect(parentDiskRaw).toContain('- [x] [[second-completed-todo|Second completed todo]]');
    expect(parentDiskRaw).toContain('- [ ] [[third-new-wikilink-subtask|Third new wikilink subtask]]');

    // The semi-prepared child file on disk was upgraded in-place with full YAML frontmatter
    const semiDiskRaw = await readFile(semiChildPath, 'utf8');
    const parsedSemiDisk = parseTaskMarkdown(semiDiskRaw);
    expect(parsedSemiDisk.id).toBe('semi-prepared-subtask');
    expect(parsedSemiDisk.title).toBe('Semi Prepared Subtask');

    // Reloading workspace emits zero warnings
    const reloadRes = await engine.reload();
    expect(reloadRes.warnings).toEqual([]);
  });

  it('preserves production timestamped IDs, rollup, checkbox sync, self-link exclusion, and external-edit Undo hygiene in digestSubAgenda (078)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sns-sub-prod-'));
    tempDirs.push(dir);
    const repo = new FsTaskRepository(dir);
    // Real production generateTaskId (timestamped IDs)
    const { engine } = await PersistentEngine.open(repo);

    const parent = await engine.captureThought('Production Epic', at(14, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();

    // Create an in-folder semi-prepared subtask without YAML frontmatter
    const semiChildPath = join(dir, 'semi-prod-child.md');
    await writeFile(semiChildPath, '# Semi Prod Child\n\nBody notes.\n', 'utf8');

    // Externally edit parent.md to add: semi-prepared link, aliased uncreated link, self-link, and prose link
    const parentPath = repo.getTaskFilePath(parent.id);
    await writeFile(
      parentPath,
      [
        '---',
        `id: "${parent.id}"`,
        'title: "Production Epic"',
        'status: todo',
        'anchored: false',
        'duration: 30',
        'links: []',
        '---',
        '',
        '# Production Epic',
        '',
        'See [[Unrelated Reference]] for background.',
        `- [[${parent.id}]]`,
        '- [[semi-prod-child]]',
        '- [ ] [[Missing Target|Aliased Subtask]]',
        '',
      ].join('\n'),
      'utf8',
    );

    const digestRes = await engine.digestSubAgenda(parent.id, at(14, 0));
    expect(digestRes.changed).toBe(true);
    expect(digestRes.externalSyncOnly).toBe(false);

    // Both subtasks MUST appear immediately in getSubAgendaTimeline() under production IDs!
    const subSlots = engine.getSubAgendaTimeline(parent.id, at(14, 0));
    const subTasks = subSlots
      .filter((s) => s.kind === 'task')
      .map((s) => (s as { kind: 'task'; task: TaskNode }).task);
    expect(subTasks.map((t) => t.title)).toEqual(['Semi Prod Child', 'Aliased Subtask']);

    // Parent rollup duration includes both subtasks: 30m own + 30m + 30m = 90m
    const rootTimeline = engine.getTimeline(at(14, 0));
    expect(rootTimeline[0]?.kind === 'task' ? rootTimeline[0].durationMinutes : -1).toBe(90);

    // Self-link and prose link were NOT written into parent.links
    const updatedParent = engine.state.tasks[parent.id]!;
    expect(updatedParent.links).not.toContain(parent.id);
    expect(updatedParent.links).not.toContain('Unrelated Reference');
    expect(updatedParent.links).toHaveLength(2);

    // Marking the aliased subtask done syncs its checkbox in parent.body
    const aliasedSubtask = subTasks[1]!;
    await engine.setStatus(aliasedSubtask.id, 'done');
    expect(engine.state.tasks[parent.id]?.body).toContain(
      `- [x] [[${aliasedSubtask.id}|Aliased Subtask]]`,
    );

    // Re-running digestSubAgenda produces zero duplicate tasks and zero changes
    const secondDigest = await engine.digestSubAgenda(parent.id, at(14, 5));
    expect(secondDigest.createdTaskIds).toEqual([]);
    expect(secondDigest.changed).toBe(false);

    // External-only edit on disk (duration 30 -> 45, no digestion changes) reconciles cleanly
    // without pushing a bogus Undo frame that would overwrite the external edit
    const undoDepthBefore = engine.machine.undoDepth;
    const diskRaw = await readFile(parentPath, 'utf8');
    await writeFile(parentPath, diskRaw.replace('duration: 30', 'duration: 45'), 'utf8');
    const externalDigest = await engine.digestSubAgenda(parent.id, at(14, 10));
    expect(externalDigest.changed).toBe(true);
    expect(externalDigest.externalSyncOnly).toBe(true);
    expect(engine.state.tasks[parent.id]?.duration).toBe(45);
    expect(engine.machine.undoDepth).toBe(undoDepthBefore);
  });

  it('preserves head-only links and fenced code blocks across sub-agenda add, reorder, remove, and clearDone (079)', () => {
    const machine = new CoreStateMachine({
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const parent = machine.captureThought('Parent Hub', at(15, 0));
    const bodyA = machine.captureThought('Body A', at(15, 0));
    const bodyB = machine.captureThought('Body B', at(15, 0));
    const headOnly = machine.captureThought('Head Only Sub', at(15, 0));
    const existingExtra = machine.captureThought('Existing Extra', at(15, 0));

    // Parent has body links (Body A, Body B), a fenced code block mentioning Body A, and a head-only link (Head Only Sub)
    const initialBody = [
      '# Parent Hub',
      '',
      `- [ ] [[${bodyA.id}|Body A]]`,
      `- [ ] [[${bodyB.id}|Body B]]`,
      '',
      '```md',
      `- [ ] [[${bodyA.id}|Example Inside Code Fence]]`,
      '```',
      '',
    ].join('\n');
    const seededParent = parseTaskMarkdown(
      [
        '---',
        `id: "${parent.id}"`,
        'title: "Parent Hub"',
        'status: todo',
        'anchored: false',
        'duration: 30',
        `links: ["${bodyA.id}", "${bodyB.id}", "${headOnly.id}"]`,
        '---',
        '',
        initialBody,
      ].join('\n'),
    );
    machine.syncExternalState({
      ...machine.state,
      tasks: {
        ...machine.state.tasks,
        [parent.id]: seededParent,
      },
    });

    // 1. Reorder Body B above Body A -> Head Only Sub stays in links
    machine.reorderSubtaskInParent(parent.id, bodyB.id, -1);
    expect(machine.state.tasks[parent.id]?.links).toContain(headOnly.id);

    // 2. Add new subtask -> Head Only Sub stays in links
    const added = machine.addSubtaskToParent(parent.id, 'Fresh Sub', {}, at(15, 5));
    expect(machine.state.tasks[parent.id]?.links).toContain(headOnly.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(added.id);

    // 3. Add existing subtask -> Head Only Sub stays in links
    machine.addExistingSubtaskToParent(parent.id, existingExtra.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(headOnly.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(existingExtra.id);

    // 4. Mark Body A done and clearDoneFromAgenda -> Head Only Sub stays, code fence example stays intact!
    machine.setStatus(bodyA.id, 'done');
    machine.clearDoneFromAgenda(parent.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(headOnly.id);
    expect(machine.state.tasks[parent.id]?.links).not.toContain(bodyA.id);
    expect(machine.state.tasks[parent.id]?.body).toContain(
      `- [ ] [[${bodyA.id}|Example Inside Code Fence]]`,
    );

    // 5. Remove Body B -> Head Only Sub still stays in links
    machine.removeFromAgenda(bodyB.id, parent.id);
    expect(machine.state.tasks[parent.id]?.links).toContain(headOnly.id);
    expect(machine.state.tasks[parent.id]?.links).not.toContain(bodyB.id);
  });

  it('skips fenced code blocks above real subtasks during addSubtaskToParent and reorderSubtaskInParent (087)', () => {
    const machine = new CoreStateMachine({
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });

    const parent = machine.captureThought('Docs Parent', at(16, 0));
    const childA = machine.captureThought('Child A', at(16, 0));
    const childB = machine.captureThought('Child B', at(16, 0));

    // Code block appears BEFORE the real task list and mentions both Child A and Child B
    const fencedExample = [
      '````markdown',
      '```',
      `- [[${childA.id}|Fence Example A]]`,
      `- [[${childB.id}|Fence Example B]]`,
      '```',
      '````',
    ].join('\n');

    const body = [
      '# Docs Parent',
      '',
      fencedExample,
      '',
      `- [ ] [[${childA.id}|Child A]]`,
      `- [ ] [[${childB.id}|Child B]]`,
      '',
    ].join('\n');
    machine.updateTaskBody(parent.id, body);

    // 1. Insert new subtask directly after Child A -> must go after real list item, NOT inside fence
    const inserted = machine.addSubtaskToParent(
      parent.id,
      'Inserted Mid',
      { afterTaskId: childA.id },
      at(16, 5),
    );
    const bodyAfterInsert = machine.state.tasks[parent.id]!.body!;
    expect(bodyAfterInsert).toContain(fencedExample);
    expect(bodyAfterInsert).toContain(
      `- [ ] [[${childA.id}|Child A]]\n- [ ] [[${inserted.id}|Inserted Mid]]\n- [ ] [[${childB.id}|Child B]]`,
    );

    // 2. Reorder Child B up above Inserted Mid -> swaps real lines, leaving code fence untouched
    machine.reorderSubtaskInParent(parent.id, childB.id, -1);
    const bodyAfterReorder = machine.state.tasks[parent.id]!.body!;
    expect(bodyAfterReorder).toContain(fencedExample);
    expect(bodyAfterReorder).toContain(
      `- [ ] [[${childA.id}|Child A]]\n- [ ] [[${childB.id}|Child B]]\n- [ ] [[${inserted.id}|Inserted Mid]]`,
    );

    // 3. Inline-wikilink fallback also skips fenced code blocks
    const inlineBody = [
      '# Docs Parent',
      '',
      fencedExample,
      '',
      `Run [[${childA.id}]] then [[${childB.id}]] today.`,
      '',
    ].join('\n');
    machine.updateTaskBody(parent.id, inlineBody);
    machine.reorderSubtaskInParent(parent.id, childB.id, -1);
    const bodyAfterInlineReorder = machine.state.tasks[parent.id]!.body!;
    expect(bodyAfterInlineReorder).toContain(fencedExample);
    expect(bodyAfterInlineReorder).toContain(`Run [[${childB.id}]] then [[${childA.id}]] today.`);
  });

  it('preserves head-only links on rename, keeps adopted-note IDs intact, prevents duplicate-title hijack, keeps reopened subtasks out of root nowOrder, blocks deferring done tasks, and reorders across body/head/checkbox lines (088)', () => {
    let seq = 0;
    const machine = new CoreStateMachine({
      idGenerator: (title) => `t${++seq}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    });

    // 1. updateTaskTitle preserves head-only links when default H1 heading matches
    const hub = machine.captureThought('Parent Hub', at(9, 0));
    const bodyChild = machine.captureThought('Body Child', at(9, 0));
    const headOnlyChild = machine.captureThought('Head Only Child', at(9, 0));
    machine.updateTaskBody(hub.id, `# Parent Hub\n\n- [[${bodyChild.id}|Body Child]]\n`);
    machine.syncExternalState({
      ...machine.state,
      tasks: {
        ...machine.state.tasks,
        [hub.id]: {
          ...machine.state.tasks[hub.id]!,
          links: [bodyChild.id, headOnlyChild.id],
        },
      },
    });
    machine.updateTaskTitle(hub.id, 'Parent Hub v2');
    expect(machine.state.tasks[hub.id]?.links).toContain(bodyChild.id);
    expect(machine.state.tasks[hub.id]?.links).toContain(headOnlyChild.id);

    // 2. Reordering across body vs head-only subtask actually changes getDirectLinkedTaskIds order
    machine.reorderSubtaskInParent(hub.id, headOnlyChild.id, -1);
    const directAfterCrossReorder = machine.getSubAgendaTimeline(hub.id, at(9, 5))
      .filter((s) => s.kind === 'task')
      .map((s) => (s as { kind: 'task'; task: { id: string } }).task.id);
    expect(directAfterCrossReorder).toEqual([headOnlyChild.id, bodyChild.id]);

    // 3. Reopening a completed subtask MUST NOT inject it into root nowOrder
    machine.finishDump();
    machine.acceptAllTriage();
    const rootParent = machine.captureThought('Root Parent', at(9, 10));
    machine.readdExistingTask(rootParent.id, { target: 'now-after', afterTaskId: null });
    expect(machine.state.nowOrder).toContain(rootParent.id);
    const pureSub = machine.addSubtaskToParent(rootParent.id, 'Pure Subtask', {}, at(9, 10));
    expect(machine.state.nowOrder).not.toContain(pureSub.id);
    machine.setStatus(pureSub.id, 'done');
    machine.setStatus(pureSub.id, 'todo');
    expect(machine.state.nowOrder).not.toContain(pureSub.id);

    // 4. deferNowToLater rejects completed Agenda tasks instead of pushing them into laterOrder
    machine.setStatus(rootParent.id, 'done');
    expect(() => machine.deferNowToLater(rootParent.id)).toThrow(/completed/i);
    expect(machine.state.laterOrder).not.toContain(rootParent.id);
    machine.setStatus(rootParent.id, 'todo');

    // 5. syncReferencingBodyWikilinks:
    //    (a) in-place adopted task where id === title keeps file target `[[Project Brief|Q4 Brief]]`
    //    (b) duplicate-title rename of a done task does NOT hijack link resolving to todo task
    //    (c) head-only title links update on rename
    const adoptedTask = {
      id: 'Project Brief',
      title: 'Project Brief',
      status: 'todo' as const,
      anchored: false,
      duration: 30,
      links: [] as string[],
      body: '# Project Brief\n',
    };
    const dupDone = {
      id: 'dup-done',
      title: 'Review',
      status: 'done' as const,
      anchored: false,
      duration: 15,
      links: [] as string[],
      body: '# Review\n',
    };
    const dupTodo = {
      id: 'dup-todo',
      title: 'Review',
      status: 'todo' as const,
      anchored: false,
      duration: 20,
      links: [] as string[],
      body: '# Review\n',
    };
    const headTitleRef = {
      id: 'head-ref-parent',
      title: 'Head Ref Parent',
      status: 'todo' as const,
      anchored: false,
      duration: 10,
      links: ['Project Brief', 'Review'],
      body: '# Head Ref Parent\n\n- [[Project Brief]]\n- [[Review]]\n',
    };
    const headOnlyTitleTarget = {
      id: 'head-title-target',
      title: 'Old Head Target',
      status: 'todo' as const,
      anchored: false,
      duration: 10,
      links: [] as string[],
      body: '# Old Head Target\n',
    };
    const headOnlyRefParent = {
      id: 'head-only-ref-parent',
      title: 'Head Only Ref Parent',
      status: 'todo' as const,
      anchored: false,
      duration: 10,
      links: ['Old Head Target'],
      body: '# Head Only Ref Parent\n',
    };
    machine.syncExternalState({
      ...machine.state,
      tasks: {
        ...machine.state.tasks,
        [adoptedTask.id]: adoptedTask,
        [dupDone.id]: dupDone,
        [dupTodo.id]: dupTodo,
        [headTitleRef.id]: headTitleRef,
        [headOnlyTitleTarget.id]: headOnlyTitleTarget,
        [headOnlyRefParent.id]: headOnlyRefParent,
      },
    });

    machine.updateTaskTitle('Project Brief', 'Q4 Brief');
    expect(machine.state.tasks[headTitleRef.id]?.body).toContain('[[Project Brief|Q4 Brief]]');
    expect(machine.state.tasks[headTitleRef.id]?.links).toContain('Project Brief');

    machine.updateTaskTitle('dup-done', 'Archived Review');
    // Link `- [[Review]]` resolved to `dup-todo`, so renaming `dup-done` must NOT hijack it!
    expect(machine.state.tasks[headTitleRef.id]?.body).toContain('- [[Review]]');
    expect(machine.state.tasks[headTitleRef.id]?.body).not.toContain('Archived Review');

    machine.updateTaskTitle('head-title-target', 'New Head Target');
    expect(machine.state.tasks[headOnlyRefParent.id]?.links).toEqual(['New Head Target']);

    // 6. Checkbox line with an extra prose wikilink swaps whole lines (preserving `[x]` / `[ ]`)
    const cbParent = machine.captureThought('CB Parent', at(9, 20));
    const subDone = machine.captureThought('Sub Done', at(9, 20));
    const subTodo = machine.captureThought('Sub Todo', at(9, 20));
    machine.setStatus(subDone.id, 'done');
    machine.updateTaskBody(
      cbParent.id,
      `# CB Parent\n\n- [x] [[${subDone.id}|Sub Done]] (see [[External Ref]])\n- [ ] [[${subTodo.id}|Sub Todo]]\n`,
    );
    machine.reorderSubtaskInParent(cbParent.id, subTodo.id, -1);
    const cbBody = machine.state.tasks[cbParent.id]?.body ?? '';
    expect(cbBody).toContain(`- [ ] [[${subTodo.id}|Sub Todo]]\n- [x] [[${subDone.id}|Sub Done]] (see [[External Ref]])`);

    // 7. digestSubAgenda with unresolved prose wikilinks neither re-injects them on serialize nor pushes spurious Undo
    const proseParent = machine.captureThought('Prose Parent', at(9, 30));
    machine.updateTaskBody(proseParent.id, '# Prose Parent\n\nSee [[Some Unresolved Note]] for context.\n');
    const undoBeforeDigest = machine.undoDepth;
    const digestRes = machine.digestSubAgenda(proseParent.id, { timestamp: at(9, 31) });
    expect(digestRes.externalSyncOnly).toBe(true);
    expect(machine.undoDepth).toBe(undoBeforeDigest);
    expect(machine.state.tasks[proseParent.id]?.links).toEqual([]);
    expect(serializeTaskMarkdown(machine.state.tasks[proseParent.id]!)).toContain('links: []');

    // 8. addExistingSubtaskToParent allows multi-task loops (A -> B -> A) while forbidding direct self-links (B -> B)
    //    and preserving cyclic Sub-Agenda & Task Inspector envelope conservation (185)
    const ancestor = machine.captureThought('Ancestor A', at(9, 40));
    machine.readdExistingTask(ancestor.id, { target: 'now-after' });
    const descendant = machine.addSubtaskToParent(ancestor.id, 'Descendant B', { duration: 20 }, at(9, 41));
    expect(() => machine.addExistingSubtaskToParent(descendant.id, descendant.id)).toThrow(
      /as a subtask of itself/i,
    );
    machine.addExistingSubtaskToParent(descendant.id, ancestor.id);
    expect(machine.state.tasks[descendant.id]?.links).toContain(ancestor.id);

    // Root timeline rollup for Ancestor A (30m own + 20m Descendant B) = 50m; cycle ignored cleanly
    const rootSlotA = machine
      .getTimeline(at(10, 0))
      .find((s): s is Extract<typeof s, { kind: 'task' }> => s.kind === 'task' && s.task.id === ancestor.id)!;
    expect(rootSlotA.durationMinutes).toBe(50);

    // Opening Ancestor A's Sub-Agenda does NOT double-count Ancestor A's 30m inside Descendant B (20m, not 50m)
    const subSlotsA = machine.getSubAgendaTimeline(ancestor.id, at(10, 0));
    const subSlotB = subSlotsA.find((s) => s.kind === 'task' && s.task.id === descendant.id);
    expect(subSlotB && subSlotB.kind === 'task' ? subSlotB.durationMinutes : -1).toBe(20);

    // Unfolded projection & Inspector preview also conserve envelope: 10:00..10:30 (own) + 10:30..10:50 (B = 20m) = 10:50 === rootSlotA.end
    const unfolded = projectUnfoldedAgenda([rootSlotA], Object.values(machine.state.tasks), new Set([ancestor.id]));
    const childRow = unfolded.find((r) => r.depth === 1);
    expect(childRow?.slot.durationMinutes).toBe(20);
    expect(childRow?.slot.end.getTime()).toBe(rootSlotA.end.getTime());
    const preview = buildSubAgendaPreview(rootSlotA, Object.values(machine.state.tasks));
    expect(preview?.items[0]?.durationFormatted).toBe('20m');
  });
});
