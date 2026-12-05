import { describe, expect, it, vi } from 'vitest';
import {
  AGENDA_HISTORY_FILENAME,
  parseTaskMarkdown,
  parseWorkspaceMetaMarkdown,
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  WORKSPACE_META_FILENAME,
} from '../../src/core/index.js';
import { BrowserMemoryVault as DirectBrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  BrowserMemoryVault,
  DEMO_SCENARIOS,
  DEMO_TASKS_FOLDER,
  getDemoScenario,
  seedBrowserVault,
  type DemoScenarioId,
} from '../../src/demo/index.js';
import {
  DEMO_SCENARIOS as DIRECT_DEMO_SCENARIOS,
  DEMO_TASKS_FOLDER as DIRECT_DEMO_TASKS_FOLDER,
  getDemoScenario as directGetDemoScenario,
  seedBrowserVault as directSeedBrowserVault,
} from '../../src/demo/scenarios.js';

describe('Demo Module — Barrel Export Reference Parity', () => {
  it('exports exact reference identities matching underlying modules', () => {
    expect(BrowserMemoryVault).toBe(DirectBrowserMemoryVault);
    expect(DEMO_SCENARIOS).toBe(DIRECT_DEMO_SCENARIOS);
    expect(DEMO_TASKS_FOLDER).toBe(DIRECT_DEMO_TASKS_FOLDER);
    expect(getDemoScenario).toBe(directGetDemoScenario);
    expect(seedBrowserVault).toBe(directSeedBrowserVault);
  });
});

describe('BrowserMemoryVault — Data Adapter Interface', () => {
  it('handles exists, read, write, and remove with path normalization', async () => {
    const vault = new BrowserMemoryVault();
    const adapter = vault.adapter;

    expect(await adapter.exists('notes/todo.md')).toBe(false);
    expect(await adapter.exists('///notes/todo.md///')).toBe(false);

    await adapter.write('///notes/todo.md///', '# My Todo');
    expect(await adapter.exists('notes/todo.md')).toBe(true);
    expect(await adapter.exists('/notes/todo.md')).toBe(true);
    expect(await adapter.read('notes/todo.md')).toBe('# My Todo');

    await adapter.remove('/notes/todo.md/');
    expect(await adapter.exists('notes/todo.md')).toBe(false);

    await expect(adapter.read('notes/todo.md')).rejects.toThrow('File not found: notes/todo.md');
  });

  it('handles rmdir with recursive and non-recursive modes', async () => {
    const vault = new BrowserMemoryVault();
    const adapter = vault.adapter;

    await adapter.write('folder/sub/a.md', 'A');
    await adapter.write('folder/sub/b.md', 'B');
    await adapter.write('folder/c.md', 'C');
    await adapter.write('other/d.md', 'D');

    // Non-recursive rmdir removes folder entry but leaves files in place
    await adapter.rmdir('folder/sub', false);
    expect(await adapter.exists('folder/sub/a.md')).toBe(true);

    // Recursive rmdir cleans up files and subfolders starting with the folder prefix
    await adapter.rmdir('folder', true);
    expect(await adapter.exists('folder/sub/a.md')).toBe(false);
    expect(await adapter.exists('folder/sub/b.md')).toBe(false);
    expect(await adapter.exists('folder/c.md')).toBe(false);
    expect(await adapter.exists('other/d.md')).toBe(true);
  });

  it('triggers change notification on adapter write, remove, and rmdir', async () => {
    const vault = new BrowserMemoryVault();
    let changeCount = 0;
    const unsub = vault.onChange(() => {
      changeCount++;
    });

    await vault.adapter.write('task.md', 'Task');
    expect(changeCount).toBe(1);

    await vault.adapter.remove('task.md');
    expect(changeCount).toBe(2);

    await vault.adapter.rmdir('folder', true);
    expect(changeCount).toBe(3);

    unsub();
    await vault.adapter.write('task2.md', 'Task 2');
    expect(changeCount).toBe(3);
  });
});

describe('BrowserMemoryVault — Core File & Folder Operations', () => {
  it('creates, reads, modifies, and deletes files via vault API', async () => {
    const vault = new BrowserMemoryVault();

    const created = await vault.create('tasks/t1.md', '# Task 1');
    expect(created.path).toBe('tasks/t1.md');
    expect(created.name).toBe('t1.md');
    expect(created.basename).toBe('t1');
    expect(created.extension).toBe('md');
    expect(created.stat?.size).toBe('# Task 1'.length);

    const content = await vault.read(created);
    expect(content).toBe('# Task 1');

    await vault.modify(created, '# Task 1 Updated');
    const updatedContent = await vault.read(created);
    expect(updatedContent).toBe('# Task 1 Updated');

    await vault.delete(created);
    await expect(vault.read(created)).rejects.toThrow('File not found: tasks/t1.md');
  });

  it('manages folders and abstract files lookup', async () => {
    const vault = new BrowserMemoryVault();

    await vault.createFolder('projects/work');
    await vault.createFolder(''); // empty path ignored safely

    const folderAbstract = vault.getAbstractFileByPath('projects/work');
    expect(folderAbstract).not.toBeNull();
    expect(folderAbstract?.path).toBe('projects/work');
    expect(folderAbstract?.name).toBe('work');

    const missingAbstract = vault.getAbstractFileByPath('nonexistent');
    expect(missingAbstract).toBeNull();

    await vault.create('projects/work/report.md', '# Report');
    const fileAbstract = vault.getAbstractFileByPath('projects/work/report.md');
    expect(fileAbstract).not.toBeNull();
    expect(fileAbstract?.path).toBe('projects/work/report.md');
    expect(fileAbstract?.name).toBe('report.md');
  });

  it('clears all state cleanly via clear()', async () => {
    const vault = new BrowserMemoryVault();
    let changeCount = 0;
    vault.onChange(() => {
      changeCount++;
    });

    await vault.create('a.md', 'A');
    await vault.createFolder('docs');

    vault.clear();
    expect(changeCount).toBe(2); // 1 create + 1 clear
    expect(vault.listAllFiles()).toEqual([]);
    expect(vault.getMarkdownFiles()).toEqual([]);
    expect(vault.getAbstractFileByPath('docs')).toBeNull();
  });
});

describe('BrowserMemoryVault — Listing, Classification & External Writes', () => {
  it('lists all files sorted alphabetically and classifies metadata', async () => {
    const vault = new BrowserMemoryVault();

    await vault.create('z-note.md', 'Z');
    await vault.create('a-task.md', 'A');
    await vault.create(`tasks/${WORKSPACE_META_FILENAME}`, 'meta');
    await vault.create(`tasks/${AGENDA_HISTORY_FILENAME}`, 'history');
    await vault.create('.hidden', 'secret');

    const files = vault.listAllFiles();
    expect(files.map((f) => f.path)).toEqual([
      '.hidden',
      'a-task.md',
      `tasks/${AGENDA_HISTORY_FILENAME}`,
      `tasks/${WORKSPACE_META_FILENAME}`,
      'z-note.md',
    ]);

    const hiddenEntry = files.find((f) => f.name === '.hidden');
    expect(hiddenEntry?.isMeta).toBe(true);

    const metaEntry = files.find((f) => f.name === WORKSPACE_META_FILENAME);
    expect(metaEntry?.isMeta).toBe(true);

    const historyEntry = files.find((f) => f.name === AGENDA_HISTORY_FILENAME);
    expect(historyEntry?.isMeta).toBe(true);

    const taskEntry = files.find((f) => f.name === 'a-task.md');
    expect(taskEntry?.isMeta).toBe(false);
  });

  it('filters only markdown files in getMarkdownFiles()', async () => {
    const vault = new BrowserMemoryVault();

    await vault.create('note.md', '# Note');
    await vault.create('config.json', '{}');
    await vault.create('image.png', 'binary');
    await vault.create('deep/nested.md', '# Nested');

    const mdFiles = vault.getMarkdownFiles();
    expect(mdFiles.map((f) => f.path).sort()).toEqual(['deep/nested.md', 'note.md']);
    expect(mdFiles[0]?.extension).toBe('md');
  });

  it('reads raw file content directly via readRaw() with path normalization', async () => {
    const vault = new BrowserMemoryVault();

    await vault.create('folder/doc.md', 'Doc content');
    expect(vault.readRaw('folder/doc.md')).toBe('Doc content');
    expect(vault.readRaw('///folder/doc.md///')).toBe('Doc content');
    expect(vault.readRaw('missing.md')).toBeUndefined();
  });

  it('differentiates create vs modify events in writeExternalFile', async () => {
    const vault = new BrowserMemoryVault();
    const events: string[] = [];

    vault.on('create', (file) => events.push(`create:${file.path}`));
    vault.on('modify', (file) => events.push(`modify:${file.path}`));

    // First write triggers 'create'
    const created = await vault.writeExternalFile('tasks/ext.md', '# Initial');
    expect(events).toEqual(['create:tasks/ext.md']);
    expect(created.stat?.size).toBe('# Initial'.length);

    // Second write triggers 'modify'
    const modified = await vault.writeExternalFile('tasks/ext.md', '# Updated content');
    expect(events).toEqual(['create:tasks/ext.md', 'modify:tasks/ext.md']);
    expect(modified.stat?.size).toBe('# Updated content'.length);
  });
});

describe('BrowserMemoryVault — Event System & Subscriptions', () => {
  it('registers and unregisters event listeners cleanly with offref', async () => {
    const vault = new BrowserMemoryVault();
    let createEvents = 0;
    let deleteEvents = 0;

    const createRef = vault.on('create', () => {
      createEvents++;
    });
    const deleteRef = vault.on('delete', () => {
      deleteEvents++;
    });

    const file = await vault.create('item.md', 'Content');
    expect(createEvents).toBe(1);

    vault.offref(createRef);
    await vault.create('item2.md', 'Content 2');
    expect(createEvents).toBe(1); // not incremented after offref

    await vault.delete(file);
    expect(deleteEvents).toBe(1);

    vault.offref(deleteRef);
    const file2 = vault.getAbstractFileByPath('item2.md')!;
    await vault.delete(file2);
    expect(deleteEvents).toBe(1); // not incremented after offref
  });

  it('tolerates offref with invalid or unknown refs safely', () => {
    const vault = new BrowserMemoryVault();
    expect(() => vault.offref({} as any)).not.toThrow();
    expect(() => vault.offref({ id: 999999 as any })).not.toThrow();
  });
});

describe('Demo Scenarios & Seeding — Contract & Fidelity', () => {
  it('defines valid DEMO_TASKS_FOLDER constant', () => {
    expect(DEMO_TASKS_FOLDER).toBe('StreamAndStones');
  });

  it('contains exactly 4 well-formed scenarios with valid tasks and meta', () => {
    expect(DEMO_SCENARIOS).toHaveLength(4);
    const scenarioIds = DEMO_SCENARIOS.map((s) => s.id);
    expect(scenarioIds).toEqual(['showcase', 'triage', 'collision', 'fresh']);

    for (const scenario of DEMO_SCENARIOS) {
      expect(scenario.label).toBeTruthy();
      expect(scenario.description).toBeTruthy();
      expect(scenario.initialClockIso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);

      // Verify all tasks serialize and parse cleanly
      for (const task of scenario.tasks) {
        expect(task.id).toBeTruthy();
        expect(task.title).toBeTruthy();
        expect(task.duration).toBeGreaterThanOrEqual(1);
        const md = serializeTaskMarkdown(task);
        const parsed = parseTaskMarkdown(md);
        expect(parsed.id).toBe(task.id);
        expect(parsed.title).toBe(task.title);
        expect(parsed.status).toBe(task.status);
        expect(parsed.duration).toBe(task.duration);
        expect(parsed.anchored).toBe(task.anchored);
      }

      // Verify meta invariants
      expect(['dump', 'triage', 'agenda']).toContain(scenario.meta.phase);
      const metaMd = serializeWorkspaceMetaMarkdown(scenario.meta);
      const parsedMeta = parseWorkspaceMetaMarkdown(metaMd);
      expect(parsedMeta.phase).toBe(scenario.meta.phase);
      expect(parsedMeta.nowOrder).toEqual(scenario.meta.nowOrder);
      expect(parsedMeta.laterOrder).toEqual(scenario.meta.laterOrder);
      expect(parsedMeta.triageQueue).toEqual(scenario.meta.triageQueue);
    }
  });

  it('resolves scenarios by ID and falls back safely to showcase', () => {
    expect(getDemoScenario('showcase').id).toBe('showcase');
    expect(getDemoScenario('triage').id).toBe('triage');
    expect(getDemoScenario('fresh').id).toBe('fresh');
    expect(getDemoScenario('collision').id).toBe('collision');

    // Unknown or invalid scenario IDs fall back to showcase
    expect(getDemoScenario('unknown').id).toBe('showcase');
    expect(getDemoScenario('').id).toBe('showcase');
  });

  it('seeds browser vault into arbitrary custom folder with task and meta files', async () => {
    const vault = new BrowserMemoryVault();
    const showcase = getDemoScenario('showcase');
    const customFolder = 'CustomVaultFolder';

    await seedBrowserVault(vault, showcase, customFolder);

    const mdFiles = vault.getMarkdownFiles();
    // 5 tasks + 1 workspace meta file = 6 files
    expect(mdFiles).toHaveLength(showcase.tasks.length + 1);

    for (const file of mdFiles) {
      expect(file.path.startsWith(`${customFolder}/`)).toBe(true);
    }

    const metaFile = vault.getAbstractFileByPath(`${customFolder}/${WORKSPACE_META_FILENAME}`);
    expect(metaFile).not.toBeNull();
  });
});
