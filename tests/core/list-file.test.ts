import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  AGENDA_EXPORT_FRONTMATTER_TYPE,
  CoreStateMachine,
  exportAgendaMarkdown,
  extractSingleLayerLinkedTaskIds,
  formatTimeline,
  isAgendaExportMarkdown,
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
  });
});
