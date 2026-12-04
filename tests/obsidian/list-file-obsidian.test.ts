import { describe, expect, it } from 'vitest';
import {
  isAgendaExportMarkdown,
  isLinkListMarkdown,
  parseTaskMarkdown,
  type TaskNode,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  sortMarkdownFilesForLoadPicker,
  StreamAndStonesPluginController,
} from '../../src/obsidian/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 22, hour, minute, 0, 0);
}

describe('Obsidian single-file Triage/Agenda input & standalone Agenda export', () => {
  it('exports Agenda to a standalone Vault .md file, skips it during reload, and reloads it into Triage or Agenda without moving files', async () => {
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

    const a = (await controller.quickCapture('Write Architecture Notes')) as TaskNode;
    const b = (await controller.quickCapture('Review Pull Request')) as TaskNode;
    const sub = (await controller.quickCapture('Check Edge Cases')) as TaskNode;
    await controller.viewModel.updateTaskBody(b.id, `# Review Pull Request\n\n- [[${sub.id}]]\n`);
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    const { path, count } = await controller.exportAgendaToFile();
    expect(path).toBe('StreamAndStones/agenda-2026-11-22.md');
    expect(count).toBe(3);

    const exportedFile = vault.getAbstractFileByPath(path);
    expect(exportedFile).not.toBeNull();
    const rawExport = await vault.read(exportedFile as any);
    expect(isAgendaExportMarkdown(rawExport)).toBe(true);

    // Exported Agenda file is cached in parsedCache so delayed VaultSync echoes skip redundant reloads
    expect(await controller.repository.hasUnchangedCachedFiles([path])).toBe(true);

    // Reloading vault skips the exported agenda cleanly with zero warnings and zero redundant reads
    const origRead = vault.read.bind(vault);
    let exportedReadCount = 0;
    vault.read = async (file) => {
      if (file.path === path) {
        exportedReadCount++;
      }
      return origRead(file);
    };
    await controller.reloadFromVault();
    expect(controller.viewModel.getSnapshot().warnings).toEqual([]);
    expect(exportedReadCount).toBe(0);
    vault.read = origRead;

    // Create a standalone note outside the tasks folder linking only b and a (single layer: sub is not listed)
    await vault.create('Sprint.md', `# Sprint Focus\n\n- [[${b.id}]]\n- [[${a.id}]]\n`);

    const loadedTriage = await controller.loadInputFile('Sprint.md', 'triage');
    expect(loadedTriage.taskIds).toEqual([b.id, a.id]);
    expect(controller.viewModel.getSnapshot().phase).toBe('triage');
    expect(controller.viewModel.getSnapshot().triageCount).toBe(2);

    // Load exported agenda back directly into Agenda
    const reloadedAgenda = await controller.loadInputFile(path, 'agenda');
    expect(reloadedAgenda.taskIds).toEqual([a.id, b.id, sub.id]);
    expect(controller.viewModel.getSnapshot().phase).toBe('agenda');
    expect(controller.engine.state.nowOrder).toEqual([a.id, b.id, sub.id]);

    // Verify all original task files remained flat in StreamAndStones/ (zero file movement)
    expect(vault.getAbstractFileByPath(`StreamAndStones/${a.id}.md`)).not.toBeNull();
    expect(vault.getAbstractFileByPath(`StreamAndStones/${b.id}.md`)).not.toBeNull();
    expect(vault.getAbstractFileByPath(`StreamAndStones/${sub.id}.md`)).not.toBeNull();

    controller.unload();
  });

  it('orders agenda-*.md files first in the Load .md file picker, reloads exported done tasks into Agenda, and digests semi-prepared Vault notes on load and Sub-Agenda open (076, 077)', async () => {
    const sorted = sortMarkdownFilesForLoadPicker([
      { path: 'StreamAndStones/stream-and-stones.md', name: 'stream-and-stones.md', basename: 'stream-and-stones', extension: 'md', stat: { mtime: 9999, size: 10 } },
      { path: 'Notes/alpha.md', name: 'alpha.md', basename: 'alpha', extension: 'md', stat: { mtime: 500, size: 10 } },
      { path: 'StreamAndStones/agenda-2026-11-22.md', name: 'agenda-2026-11-22.md', basename: 'agenda-2026-11-22', extension: 'md', stat: { mtime: 100, size: 10 } },
      { path: 'StreamAndStones/agenda-2026-11-24.md', name: 'agenda-2026-11-24.md', basename: 'agenda-2026-11-24', extension: 'md', stat: { mtime: 300, size: 10 } },
      { path: 'Notes/beta.md', name: 'beta.md', basename: 'beta', extension: 'md', stat: { mtime: 900, size: 10 } },
    ]);
    expect(sorted.map((f) => f.path)).toEqual([
      'StreamAndStones/agenda-2026-11-24.md',
      'StreamAndStones/agenda-2026-11-22.md',
      'Notes/beta.md',
      'Notes/alpha.md',
    ]);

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

    const t1 = (await controller.quickCapture('Done Task 1')) as TaskNode;
    const t2 = (await controller.quickCapture('Done Task 2')) as TaskNode;
    const t3 = (await controller.quickCapture('Active Task 3')) as TaskNode;
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    const { path: exportedPath } = await controller.exportAgendaToFile();
    await controller.viewModel.setTaskStatus(t1.id, 'done');
    await controller.viewModel.setTaskStatus(t2.id, 'done');
    await controller.viewModel.clearDoneFromAgenda();
    await controller.viewModel.deferToLater(t3.id);
    expect(controller.engine.state.nowOrder).toEqual([]);

    // Loading exported agenda into Agenda restores both done tasks (at 0m) and the active todo task
    const loadedExport = await controller.loadInputFile(exportedPath, 'agenda');
    expect(loadedExport.applied).toBe(true);
    expect(loadedExport.taskIds).toEqual([t1.id, t2.id, t3.id]);
    expect(controller.engine.state.nowOrder).toEqual([t1.id, t2.id, t3.id]);

    // Digesting a semi-prepared Vault note with plain todos, uncreated checkbox wikilink,
    // and shortest-path Obsidian wikilink pointing into another folder (`Projects/Project Brief.md`)
    await vault.create(
      'Projects/Project Brief.md',
      '# Project Brief\n\nBackground context in another folder.\n',
    );
    await vault.create(
      'SemiPlan.md',
      '# Semi Plan\n\n- [ ] Call supplier\n- [x] Send receipt\n- [ ] [[Draft contract]]\n- [ ] [[Project Brief]]\n',
    );
    const loadedSemi = await controller.loadInputFile('SemiPlan.md', 'agenda');
    expect(loadedSemi.applied).toBe(true);
    expect(loadedSemi.taskIds).toEqual(['call-supplier', 'draft-contract', 'project-brief']);
    expect(loadedSemi.skippedDoneIds).toEqual(['send-receipt']);

    // Projects/Project Brief.md outside StreamAndStones/ stays untouched while its flat task lives in StreamAndStones/
    const briefInProjects = vault.getAbstractFileByPath('Projects/Project Brief.md') as any;
    expect(await vault.read(briefInProjects)).toBe(
      '# Project Brief\n\nBackground context in another folder.\n',
    );
    expect(vault.getAbstractFileByPath('StreamAndStones/project-brief.md')).not.toBeNull();
    expect(controller.engine.state.tasks['project-brief']?.body).toContain(
      'Background context in another folder.',
    );

    const semiFile = vault.getAbstractFileByPath('SemiPlan.md') as any;
    const updatedSemiRaw = await vault.read(semiFile);
    expect(isLinkListMarkdown(updatedSemiRaw)).toBe(true);
    expect(updatedSemiRaw).toContain('- [ ] [[call-supplier|Call supplier]]');
    expect(updatedSemiRaw).toContain('- [x] [[send-receipt|Send receipt]]');
    expect(updatedSemiRaw).toContain('- [ ] [[draft-contract|Draft contract]]');
    expect(updatedSemiRaw).toContain('- [ ] [[project-brief|Project Brief]]');
    expect(updatedSemiRaw).toContain(
      'links: ["call-supplier", "send-receipt", "draft-contract", "project-brief"]',
    );

    // Editing a parent task note in the Vault and opening it as a Sub-Agenda digests its body & head
    const parentFile = vault.getAbstractFileByPath(`StreamAndStones/${t3.id}.md`) as any;
    await vault.modify(
      parentFile,
      [
        '---',
        `id: "${t3.id}"`,
        `title: "${t3.title}"`,
        'status: todo',
        'anchored: false',
        'duration: 30',
        'links: []',
        '---',
        '',
        `# ${t3.title}`,
        '',
        '- [ ] Subtask from Obsidian body',
        '- [[Another uncreated subtask]]',
        '',
      ].join('\n'),
    );

    await controller.viewModel.openSubAgenda(t3.id);
    const subTimeline = controller.viewModel.getSnapshot().timeline;
    expect(
      subTimeline
        .filter((s) => s.kind === 'task')
        .map((s) => (s as { kind: 'task'; task: TaskNode }).task.title),
    ).toEqual(['Subtask from Obsidian body', 'Another uncreated subtask']);

    const updatedParentRaw = await vault.read(parentFile);
    const parsedParent = parseTaskMarkdown(updatedParentRaw);
    expect(parsedParent.links).toEqual([
      'subtask-from-obsidian-body',
      'another-uncreated-subtask',
    ]);

    controller.unload();
  });

  it('prefers sibling semi-prepared notes on plain checkboxes and clears stale pendingTriagePrompt on loadInputFile (079)', async () => {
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

    // Seed baseline Agenda task + triage a new task to trigger pendingTriagePrompt
    await controller.quickCapture('Baseline Item');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    await controller.viewModel.setPhase('dump');
    await controller.quickCapture('Triaged Extra');
    await controller.viewModel.finishDump();
    await controller.viewModel.triageDecision('now');
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).not.toBeNull();

    // Two notes share the same basename: Archive/Design Doc.md vs Projects/Design Doc.md
    await vault.create('Archive/Design Doc.md', '# Design Doc\n\nStale archived version.\n');
    await vault.create('Projects/Design Doc.md', '# Design Doc\n\nActive project sibling version.\n');
    await vault.create('Projects/Plan.md', '# Project Plan\n\n- [ ] Design Doc\n');

    // Loading Projects/Plan.md prefers sibling Projects/Design Doc.md and replaces stale triage prompt with load-file prompt
    const loadRes = await controller.loadInputFile('Projects/Plan.md', 'agenda');
    expect(loadRes.applied).toBe(true);
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toEqual({
      baselineCount: 2,
      newCount: 1,
      baselineNowIds: ['baseline-item', 'triaged-extra'],
      newNowIds: ['design-doc'],
      sourceLabel: 'Project Plan',
    });
    await controller.viewModel.commitTriageChoice('append');
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(controller.engine.state.nowOrder).toEqual(['baseline-item', 'triaged-extra', 'design-doc']);
    expect(controller.engine.state.tasks['design-doc']?.body).toContain(
      'Active project sibling version.',
    );

    controller.unload();
  });

  it('does not overwrite unrelated vault-root notes on boundary snapshot / bare export and serializes concurrent reloads safely (088)', async () => {
    const vault = new BrowserMemoryVault();
    const vaultRootNote = '# Unrelated Vault Root Agenda\n\nMust NOT be overwritten!\n';
    await vault.create('agenda-2026-11-22.md', vaultRootNote);

    let savedSettings = { ...DEFAULT_OBSIDIAN_SETTINGS, tasksFolder: 'StreamAndStones', exportFolder: '' };
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => at(9, 0),
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });
    await controller.load();

    await controller.quickCapture('Focus Block');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();

    // Boundary snapshot writes into StreamAndStones/agenda-2026-11-22-09-00-00.md, NEVER clobbering vault-root agenda-2026-11-22.md
    const snapPath = await controller.engine.createAgendaSnapshot(new Date(2026, 10, 22, 9, 0, 0));
    expect(snapPath).toBe('StreamAndStones/agenda-2026-11-22-09-00-00.md');
    expect(await vault.read(vault.getAbstractFileByPath('agenda-2026-11-22.md') as any)).toBe(
      vaultRootNote,
    );
    expect(vault.getAbstractFileByPath('StreamAndStones/agenda-2026-11-22-09-00-00.md')).not.toBeNull();

    // Default exportAgendaToFile with exportFolder='' also writes into tasksFolder, keeping vault-root note untouched
    const exportResult = await controller.exportAgendaToFile();
    expect(exportResult.path.startsWith('StreamAndStones/')).toBe(true);
    expect(await vault.read(vault.getAbstractFileByPath('agenda-2026-11-22.md') as any)).toBe(
      vaultRootNote,
    );

    // Concurrent reloads serialize so an older reload cannot clobber a newer external edit
    const focusFile = vault.getAbstractFileByPath('StreamAndStones/focus-block.md') as any;
    const raw1 = (await vault.read(focusFile)).replace('duration: 30', 'duration: 45');
    await vault.modify(focusFile, raw1);
    const reloadA = controller.engine.reload();
    const raw2 = raw1.replace('duration: 45', 'duration: 60');
    await vault.modify(focusFile, raw2);
    const reloadB = controller.engine.reload();
    await Promise.all([reloadA, reloadB]);
    expect(controller.engine.state.tasks['focus-block']?.duration).toBe(60);

    controller.unload();
  });

  it('prompts Replace vs Append when loading an .md file into a non-empty Agenda and supports both choices', async () => {
    const vault = new BrowserMemoryVault();
    let savedSettings = { ...DEFAULT_OBSIDIAN_SETTINGS };
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => savedSettings,
      saveSettings: async (next) => {
        savedSettings = next;
      },
      nowFn: () => new Date(2026, 10, 22, 10, 0, 17, 0),
      idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });
    await controller.load();

    await controller.quickCapture('Baseline Task');
    await controller.viewModel.finishDump();
    await controller.viewModel.acceptAllTriage();
    expect(controller.engine.state.nowOrder).toEqual(['baseline-task']);

    await vault.create('Sprint.md', '# Sprint Plan\n\n- [ ] Imported One\n- [ ] Imported Two\n');
    await controller.loadInputFile('Sprint.md', 'agenda');

    const snap = controller.viewModel.getSnapshot();
    expect(snap.pendingTriagePrompt).toEqual({
      baselineCount: 1,
      newCount: 2,
      baselineNowIds: ['baseline-task'],
      newNowIds: ['imported-one', 'imported-two'],
      sourceLabel: 'Sprint Plan',
    });
    // Temporarily appended until user chooses Replace or Append
    expect(controller.engine.state.nowOrder).toEqual([
      'baseline-task',
      'imported-one',
      'imported-two',
    ]);

    // Choosing Replace saves timestamped snapshot (agenda-YYYY-MM-DD-HH-mm-ss.md) and replaces Agenda with imported items only
    await controller.viewModel.commitTriageChoice('replace');
    expect(controller.viewModel.getSnapshot().pendingTriagePrompt).toBeNull();
    expect(controller.engine.state.nowOrder).toEqual(['imported-one', 'imported-two']);
    expect(
      vault.getAbstractFileByPath('StreamAndStones/agenda-2026-11-22-10-00-17.md'),
    ).not.toBeNull();

    controller.unload();
  });
});
