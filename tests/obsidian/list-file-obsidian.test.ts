import { describe, expect, it } from 'vitest';
import {
  isAgendaExportMarkdown,
  type TaskNode,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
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
});
