import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  isWorkspaceMetaMarkdown,
  parseLegacyWorkspaceMetaJson,
  parseWorkspaceMetaMarkdown,
  serializeWorkspaceMetaMarkdown,
  WORKSPACE_META_FILENAME,
  WORKSPACE_META_FRONTMATTER_TYPE,
  type TaskNode,
  type WorkspaceMeta,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import { ObsidianVaultRepository } from '../../src/obsidian/vault-repository.js';

describe('Card 062 — Syncable plain-Markdown workspace state & no auto-ingest', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'sns-meta-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('serializes and parses plain Markdown workspace state notes with wikilink sections and zero task warnings', () => {
    const meta: WorkspaceMeta = {
      version: 1,
      phase: 'agenda',
      nowOrder: ['2026-11-22-1200-task-one', '2026-11-22-1205-task-two'],
      triageQueue: ['2026-11-22-1210-task-three'],
      laterOrder: ['2026-11-22-1215-task-four'],
    };

    const markdown = serializeWorkspaceMetaMarkdown(meta);
    expect(markdown).toContain(`type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`);
    expect(markdown).toContain('phase: "agenda"');
    expect(markdown).toContain('## Now\n- [[2026-11-22-1200-task-one]]\n- [[2026-11-22-1205-task-two]]');
    expect(markdown).toContain('## Triage\n- [[2026-11-22-1210-task-three]]');
    expect(markdown).toContain('## Later\n- [[2026-11-22-1215-task-four]]');

    expect(isWorkspaceMetaMarkdown(markdown)).toBe(true);
    expect(isWorkspaceMetaMarkdown('# Random Note\nHello world')).toBe(false);

    const parsed = parseWorkspaceMetaMarkdown(markdown);
    expect(parsed).toEqual(meta);

    // Also tolerates wikilink aliases and plain IDs
    const aliasedMarkdown = [
      '---',
      `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
      'version: 1',
      'phase: "triage"',
      '---',
      '',
      '## Now',
      '- [[2026-11-22-1200-task-one|My First Task]]',
      '',
      '## Triage',
      '- 2026-11-22-1210-plain-id',
      '',
      '## Later',
      '',
    ].join('\n');

    const parsedAliased = parseWorkspaceMetaMarkdown(aliasedMarkdown);
    expect(parsedAliased).toEqual({
      version: 1,
      phase: 'triage',
      nowOrder: ['2026-11-22-1200-task-one'],
      triageQueue: ['2026-11-22-1210-plain-id'],
      laterOrder: [],
    });
  });

  it('migrates legacy .stream-and-stones.json to stream-and-stones.md on FsTaskRepository', async () => {
    const legacyPath = join(tempDir, '.stream-and-stones.json');
    const legacyMeta = {
      version: 1,
      phase: 'agenda',
      nowOrder: ['2026-11-22-1200-legacy-task'],
      triageQueue: [],
      laterOrder: [],
    };
    await writeFile(legacyPath, JSON.stringify(legacyMeta, null, 2), 'utf8');

    // Create the task note on disk so it exists
    const taskMd = [
      '---',
      'id: "2026-11-22-1200-legacy-task"',
      'title: "Legacy Task"',
      'status: todo',
      'anchored: false',
      'duration: 30',
      'links: []',
      '---',
      '',
      '# Legacy Task',
    ].join('\n');
    await writeFile(join(tempDir, '2026-11-22-1200-legacy-task.md'), taskMd, 'utf8');

    const repo = new FsTaskRepository(tempDir);
    const loadedMeta = await repo.loadWorkspaceMeta();
    expect(loadedMeta).toEqual(legacyMeta);

    // Opening PersistentEngine and mutating state writes stream-and-stones.md and unlinks .stream-and-stones.json
    const { engine, warnings } = await PersistentEngine.open(repo);
    expect(warnings).toEqual([]);
    expect(engine.state.nowOrder).toEqual(['2026-11-22-1200-legacy-task']);

    await engine.deferNowToLater('2026-11-22-1200-legacy-task');

    const newMetaRaw = await readFile(join(tempDir, WORKSPACE_META_FILENAME), 'utf8');
    expect(isWorkspaceMetaMarkdown(newMetaRaw)).toBe(true);
    expect(newMetaRaw).toContain('## Later\n- [[2026-11-22-1200-legacy-task]]');

    // Legacy JSON file must be deleted (clean migration)
    const { existsSync } = await import('node:fs');
    expect(existsSync(legacyPath)).toBe(false);

    // loadTasks ignores stream-and-stones.md with 0 warnings
    const reloaded = await repo.loadTasks();
    expect(reloaded.warnings).toEqual([]);
    expect(reloaded.tasks.map((t) => t.id)).toEqual(['2026-11-22-1200-legacy-task']);
  });

  it('migrates legacy .stream-and-stones.json to stream-and-stones.md on ObsidianVaultRepository', async () => {
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');

    await vault.createFolder('StreamAndStones');
    await vault.adapter.write(
      'StreamAndStones/.stream-and-stones.json',
      JSON.stringify({
        version: 1,
        phase: 'agenda',
        nowOrder: ['2026-11-22-1200-obs-task'],
        triageQueue: [],
        laterOrder: [],
      }),
    );
    await vault.create(
      'StreamAndStones/2026-11-22-1200-obs-task.md',
      [
        '---',
        'id: "2026-11-22-1200-obs-task"',
        'title: "Obsidian Task"',
        'status: todo',
        'anchored: false',
        'duration: 30',
        'links: []',
        '---',
        '',
        '# Obsidian Task',
      ].join('\n'),
    );

    const loadedMeta = await repo.loadWorkspaceMeta();
    expect(loadedMeta?.nowOrder).toEqual(['2026-11-22-1200-obs-task']);

    const { engine, warnings } = await PersistentEngine.open(repo);
    expect(warnings).toEqual([]);

    await engine.deferNowToLater('2026-11-22-1200-obs-task');

    // stream-and-stones.md exists in vault and legacy json is removed
    expect(await vault.adapter.exists('StreamAndStones/stream-and-stones.md')).toBe(true);
    expect(await vault.adapter.exists('StreamAndStones/.stream-and-stones.json')).toBe(false);

    const tasksResult = await repo.loadTasks();
    expect(tasksResult.warnings).toEqual([]);
    expect(tasksResult.tasks).toHaveLength(1);
    expect(tasksResult.tasks[0]?.id).toBe('2026-11-22-1200-obs-task');
  });

  it('coalesces rapid ordering-only bursts with metaDebounceMs and flushes on flush() / reload()', async () => {
    const repo = new FsTaskRepository(tempDir);
    let metaWrites = 0;
    const origSaveMeta = repo.saveWorkspaceMeta.bind(repo);
    repo.saveWorkspaceMeta = async (meta) => {
      metaWrites++;
      return origSaveMeta(meta);
    };

    const { engine } = await PersistentEngine.open(repo, {
      metaDebounceMs: 150,
      metaMaxWaitMs: 500,
    });

    // Capture 3 tasks (discrete actions: each creates a .md file and writes promptly)
    const t1 = await engine.captureThought('Task 1');
    const t2 = await engine.captureThought('Task 2');
    const t3 = await engine.captureThought('Task 3');
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.flush();

    const writesAfterSetup = metaWrites;

    // Perform 4 rapid reorder operations within 50ms (ordering-only, modified.length === 0)
    await engine.reorderNow(t3.id, 0);
    await engine.reorderNow(t2.id, 2);
    await engine.reorderNow(t1.id, 1);
    await engine.reorderNow(t3.id, 2);

    // Before debounce fires: no immediate extra writes!
    expect(metaWrites).toBe(writesAfterSetup);

    // flush() immediately forces the pending write
    await engine.flush();
    expect(metaWrites).toBe(writesAfterSetup + 1);

    // Verify ordering in persisted stream-and-stones.md matches engine state
    const rawMeta = await readFile(join(tempDir, WORKSPACE_META_FILENAME), 'utf8');
    const parsed = parseWorkspaceMetaMarkdown(rawMeta);
    expect(parsed?.nowOrder).toEqual(engine.state.nowOrder);
  });

  it('keeps unindexed todo Markdown notes in state.tasks without auto-ingesting them into triageQueue', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);

    const captured = await engine.captureThought('Captured Task');
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.flush();

    expect(engine.state.phase).toBe('agenda');
    expect(engine.state.nowOrder).toEqual([captured.id]);
    expect(engine.state.triageQueue).toEqual([]);

    // Simulate an external unindexed todo task appearing on disk (e.g. from a removed agenda item or vault note)
    const unindexedId = '2026-11-22-1200-unindexed-note';
    const unindexedMd = [
      '---',
      `id: "${unindexedId}"`,
      'title: "Unindexed Note"',
      'status: todo',
      'anchored: false',
      'duration: 25',
      'links: []',
      '---',
      '',
      '# Unindexed Note',
    ].join('\n');
    await writeFile(join(tempDir, `${unindexedId}.md`), unindexedMd, 'utf8');

    const { changed, warnings } = await engine.reload();
    expect(warnings).toEqual([]);
    expect(changed).toBe(true);

    // Unindexed task is in state.tasks (accessible for graph, sub-agendas, and search)
    expect(engine.state.tasks[unindexedId]?.title).toBe('Unindexed Note');
    expect(engine.state.tasks[unindexedId]?.duration).toBe(25);

    // BUT triageQueue is NOT polluted! Agenda remains undisturbed!
    expect(engine.state.triageQueue).toEqual([]);
    expect(engine.state.nowOrder).toEqual([captured.id]);
    expect(engine.state.phase).toBe('agenda');
  });

  it('avoids repeated legacy meta exists() syscalls and guards stream-and-stones.md self-write echoes accurately', async () => {
    const vault = new BrowserMemoryVault();
    let legacyExistsChecks = 0;
    const origExists = vault.adapter.exists.bind(vault.adapter);
    vault.adapter.exists = async (path: string) => {
      if (path.endsWith('.stream-and-stones.json')) {
        legacyExistsChecks++;
      }
      return origExists(path);
    };

    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo);
    // Initial open checks legacy path once and records that no legacy file exists
    expect(legacyExistsChecks).toBe(1);

    const t1 = await engine.captureThought('Alpha');
    const t2 = await engine.captureThought('Beta');
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.reorderNow(t2.id, 0);
    await engine.flush();

    // Subsequent saves must never re-check legacy .stream-and-stones.json
    expect(legacyExistsChecks).toBe(1);

    // Delayed self-write echo on stream-and-stones.md must hit cache and skip reload
    const metaPath = repo.getMetaPath();
    expect(await repo.hasUnchangedCachedFiles([metaPath])).toBe(true);

    // Genuine external edit to stream-and-stones.md must invalidate echo guard
    const currentMeta = await vault.adapter.read(metaPath);
    await vault.adapter.write(metaPath, `${currentMeta}\n`);
    expect(await repo.hasUnchangedCachedFiles([metaPath])).toBe(false);
  });

  it('forwards injected clock when creating boundary snapshots during loadFromLinkFile', async () => {
    const { ObsidianViewModel } = await import('../../src/obsidian/view-model.js');
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo);
    const simulatedDate = new Date(2028, 3, 15, 10, 30, 45, 0);
    const vm = new ObsidianViewModel(engine, { nowFn: () => simulatedDate });

    const existing = await vm.submitDumpLine('Existing agenda task');
    const fromFile = await vm.submitDumpLine('Imported task');
    await vm.finishDump();
    await vm.triageDecision('now');
    await vm.triageDecision('later');

    expect(existing).not.toBeNull();
    expect(fromFile).not.toBeNull();

    await vm.loadFromLinkFile(`# Plan\n- [[${fromFile!.id}]]\n`, 'agenda', 'plan.md');
    expect(vm.getSnapshot().pendingTriagePrompt?.sourceLabel).toBe('Plan');
    await vm.commitTriageChoice('replace');

    const snapshotPath = 'StreamAndStones/agenda-2028-04-15-10-30-45.md';
    expect(await vault.adapter.exists(snapshotPath)).toBe(true);
    expect(await vault.adapter.read(snapshotPath)).toContain(existing!.id);
  });

  it('persists pending debounced workspace meta when immediately followed by a task-only mutation (no silent data loss)', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      metaDebounceMs: 350,
      metaMaxWaitMs: 1_000,
    });

    const t1 = await engine.captureThought('First');
    const t2 = await engine.captureThought('Second');
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.flush();

    expect(engine.state.nowOrder).toEqual([t1.id, t2.id]);

    // 1. Ordering-only mutation queues debounced stream-and-stones.md write (350ms)
    await engine.reorderNow(t2.id, 0);
    expect(engine.state.nowOrder).toEqual([t2.id, t1.id]);

    // 2. Immediately follow with a task-only mutation (duration step / Agenda done) within the debounce window
    await engine.stepTaskDuration(t2.id, 'up');
    await engine.setStatus(t1.id, 'done');
    await engine.flush();

    // Persisted stream-and-stones.md MUST contain the reordered nowOrder ([t2, t1]), NOT the stale [t1, t2]!
    const rawMeta = await readFile(join(tempDir, WORKSPACE_META_FILENAME), 'utf8');
    const parsed = parseWorkspaceMetaMarkdown(rawMeta);
    expect(parsed?.nowOrder).toEqual([t2.id, t1.id]);
  });

  it('skips stream-and-stones.md in loadTasks() and preserves its echo cache entry even before Vault file indexing catches up', async () => {
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo);

    const t1 = await engine.captureThought('Indexed Task');
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.flush();

    const metaPath = repo.getMetaPath();
    let metaReadsViaVaultRead = 0;
    const origRead = vault.read.bind(vault);
    vault.read = async (file) => {
      if (file.path === metaPath) {
        metaReadsViaVaultRead++;
      }
      return origRead(file);
    };

    // Simulate Obsidian vault.getMarkdownFiles() temporarily lagging behind vault.adapter.write() for stream-and-stones.md
    const origGetMarkdownFiles = vault.getMarkdownFiles.bind(vault);
    vault.getMarkdownFiles = () => origGetMarkdownFiles().filter((f) => f.path !== metaPath);

    const { tasks, warnings } = await repo.loadTasks();
    expect(warnings).toEqual([]);
    expect(tasks.map((t) => t.id)).toEqual([t1.id]);
    expect(metaReadsViaVaultRead).toBe(0);

    // Echo cache entry for stream-and-stones.md MUST survive loadTasks() pruning!
    expect(await repo.hasUnchangedCachedFiles([metaPath])).toBe(true);

    // Even when stream-and-stones.md IS present in getMarkdownFiles(), loadTasks() must not redundantly read it
    vault.getMarkdownFiles = origGetMarkdownFiles;
    const secondLoad = await repo.loadTasks();
    expect(secondLoad.warnings).toEqual([]);
    expect(secondLoad.tasks.map((t) => t.id)).toEqual([t1.id]);
    expect(metaReadsViaVaultRead).toBe(0);
  });
});
