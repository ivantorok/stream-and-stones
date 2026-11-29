import { describe, expect, it } from 'vitest';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  DEMO_SCENARIOS,
  DEMO_TASKS_FOLDER,
  getDemoScenario,
  seedBrowserVault,
} from '../../src/demo/scenarios.js';
import { ObsidianVaultRepository, ObsidianViewModel } from '../../src/obsidian/index.js';

describe('Standalone browser demo vault & scenarios', () => {
  it('seeds all demo scenarios cleanly with zero parse warnings', async () => {
    const vault = new BrowserMemoryVault();

    for (const scenario of DEMO_SCENARIOS) {
      await seedBrowserVault(vault, scenario, DEMO_TASKS_FOLDER);
      const repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
      const { engine, warnings } = await PersistentEngine.open(repo);

      expect(warnings).toEqual([]);
      expect(Object.keys(engine.state.tasks)).toHaveLength(scenario.tasks.length);
      expect(engine.state.phase).toBe(scenario.meta.phase);
    }
  });

  it('produces the expected Ghost gap, Stone, and BFS Rollup in the Showcase scenario', async () => {
    const vault = new BrowserMemoryVault();
    const showcase = getDemoScenario('showcase');
    await seedBrowserVault(vault, showcase, DEMO_TASKS_FOLDER);

    const repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
    const { engine } = await PersistentEngine.open(repo);
    const vm = new ObsidianViewModel(engine, {
      nowFn: () => new Date(2026, 10, 21, 17, 23, 0, 0),
    });

    const snapshot = vm.getSnapshot();
    expect(snapshot.phase).toBe('agenda');
    expect(snapshot.timeline).toHaveLength(4);
    expect(snapshot.timeline[0]?.kind).toBe('task');
    expect(snapshot.timeline[1]?.kind).toBe('ghost');
    if (snapshot.timeline[1]?.kind === 'ghost') {
      expect(snapshot.timeline[1].durationMinutes).toBe(7);
    }
    expect(snapshot.timeline[2]?.kind).toBe('task');
    if (snapshot.timeline[2]?.kind === 'task') {
      expect(snapshot.timeline[2].anchored).toBe(true);
      expect(snapshot.timeline[2].startFormatted).toBe('18:00');
    }
    if (snapshot.timeline[3]?.kind === 'task') {
      // 20m own + 15m + 15m linked todo subtasks = 50m
      expect(snapshot.timeline[3].rollupDurationMinutes).toBe(50);
      expect(snapshot.timeline[3].linkedTodoCount).toBe(2);
    }
  });

  it('emits Vault modify events on writeExternalFile so VaultSync can reload edits', async () => {
    const vault = new BrowserMemoryVault();
    const showcase = getDemoScenario('showcase');
    await seedBrowserVault(vault, showcase, DEMO_TASKS_FOLDER);

    const modifiedPaths: string[] = [];
    vault.on('modify', (file) => modifiedPaths.push(file.path));

    const targetPath = `${DEMO_TASKS_FOLDER}/${showcase.tasks[0]!.id}.md`;
    const original = vault.readRaw(targetPath)!;
    await vault.writeExternalFile(targetPath, original.replace('duration: 30', 'duration: 45'));

    expect(modifiedPaths).toEqual([targetPath]);
    expect(vault.readRaw(targetPath)).toContain('duration: 45');
  });

  it('classifies stream-and-stones.md as workspace metadata in BrowserMemoryVault.listAllFiles()', async () => {
    const vault = new BrowserMemoryVault();
    const showcase = getDemoScenario('showcase');
    await seedBrowserVault(vault, showcase, DEMO_TASKS_FOLDER);

    const entries = vault.listAllFiles();
    const metaEntries = entries.filter((e) => e.isMeta);
    const taskEntries = entries.filter((e) => !e.isMeta);

    expect(metaEntries.map((e) => e.name)).toContain('stream-and-stones.md');
    expect(taskEntries).toHaveLength(showcase.tasks.length);
  });

  it('contains the built bundle demo/demo.js with core/body-sync.ts bundled', async () => {
    const { existsSync, readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const demoBundlePath = resolve(process.cwd(), 'demo', 'demo.js');
    expect(existsSync(demoBundlePath)).toBe(true);
    const content = readFileSync(demoBundlePath, 'utf8');
    expect(content.length).toBeGreaterThan(10000);
    expect(content).toContain('src/core/body-sync.ts');
  });
});
