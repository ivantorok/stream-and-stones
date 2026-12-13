import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  detectObsidianVaultRoot,
  FsTaskRepository,
  PersistentEngine,
  WORKSPACE_META_FILENAME,
} from '../../src/adapters/index.js';
import { formatTimeline, parseTaskMarkdown } from '../../src/core/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

describe('FsTaskRepository & PersistentEngine — flat Markdown IO', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'stream-and-stones-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('writes flat .md files immediately on Brain Dump without now/ or later/ subfolders and reloads cleanly', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => `2026-11-19-1723-a00${++seq}-${title.toLowerCase().replace(/\s+/g, '-')}`,
    });

    const a = await engine.captureThought('Task A', at(17, 23));
    const meeting = await engine.captureThought('Meeting', at(17, 23));
    const b = await engine.captureThought('Task B', at(17, 23));

    // Verify immediate flat .md file creation and zero subdirectories
    const entries = await readdir(tempDir, { withFileTypes: true });
    expect(entries.some((e) => e.isDirectory())).toBe(false);
    const mdFiles = entries
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => e.name)
      .sort();
    expect(mdFiles).toEqual(
      [WORKSPACE_META_FILENAME, `${a.id}.md`, `${b.id}.md`, `${meeting.id}.md`].sort(),
    );

    // Verify Checkpoint v1 frontmatter round-trip directly from disk
    const rawA = await readFile(join(tempDir, `${a.id}.md`), 'utf8');
    const parsedA = parseTaskMarkdown(rawA);
    expect(parsedA.id).toBe(a.id);
    expect(parsedA.title).toBe('Task A');
    expect(parsedA.status).toBe('todo');
    expect(parsedA.anchored).toBe(false);
    expect(parsedA.duration).toBe(30);

    // Complete triage & anchor meeting as Stone
    await engine.finishDump();
    await engine.triageNext('now'); // A
    await engine.triageNext('now'); // meeting
    await engine.triageNext('now'); // B
    await engine.setAnchored(meeting.id, true, '2026-11-19T18:00:00');

    // Reopen from scratch in a new FsTaskRepository instance
    const reopened = await PersistentEngine.open(new FsTaskRepository(tempDir));
    expect(reopened.warnings).toEqual([]);
    expect(reopened.engine.state.phase).toBe('agenda');
    expect(reopened.engine.state.nowOrder).toEqual([a.id, meeting.id, b.id]);

    const slots = reopened.engine.getTimeline(at(17, 23));
    expect(formatTimeline(slots)).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [GHOST] Ghost (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );
  });

  it('keeps Undo and Redo synchronized with .md files on disk', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-19-1723-u123-undo-test',
    });

    const created = await engine.captureThought('Undo Test', at(17, 23));
    const filePath = join(tempDir, `${created.id}.md`);

    // File exists right after capture
    expect(await readFile(filePath, 'utf8')).toContain('title: "Undo Test"');

    // Undo deletes the undone task file; Redo recreates it
    await engine.undo();
    const afterUndo = await readdir(tempDir);
    expect(afterUndo).not.toContain(`${created.id}.md`);
    expect(afterUndo).toContain(WORKSPACE_META_FILENAME);

    await engine.redo();
    expect(await readFile(filePath, 'utf8')).toContain('title: "Undo Test"');
  });

  it('gracefully warns and skips non-task markdown files in the workspace folder', async () => {
    await writeFile(join(tempDir, 'README.md'), '# Just a random note without frontmatter\n', 'utf8');
    const repo = new FsTaskRepository(tempDir);
    const { engine, warnings } = await PersistentEngine.open(repo);

    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('README.md');
    expect(Object.keys(engine.state.tasks)).toEqual([]);
  });

  it('reloads external disk edits and newly added/deleted .md files cleanly', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-19-1723-ext1-initial',
    });

    const initial = await engine.captureThought('Initial Task', at(17, 23));
    await engine.finishDump();
    await engine.acceptAllTriage();

    // Simulate external edit (e.g. from Obsidian): add a child task and link it from initial
    const childMd = [
      '---',
      'id: "2026-11-19-1725-sub1-child"',
      'title: "Subtask"',
      'status: todo',
      'anchored: false',
      'duration: 15',
      'links: []',
      '---',
      '',
      '# Subtask',
      '',
    ].join('\n');
    await writeFile(join(tempDir, '2026-11-19-1725-sub1-child.md'), childMd, 'utf8');

    const updatedInitialMd = [
      '---',
      `id: "${initial.id}"`,
      'title: "Initial Task (Edited)"',
      'status: todo',
      'anchored: false',
      'duration: 20',
      'links: ["2026-11-19-1725-sub1-child"]',
      '---',
      '',
      '# Initial Task (Edited)',
      '',
      'Includes [[2026-11-19-1725-sub1-child]]',
      '',
    ].join('\n');
    await writeFile(join(tempDir, `${initial.id}.md`), updatedInitialMd, 'utf8');

    const { warnings } = await engine.reload();
    expect(warnings).toEqual([]);
    expect(engine.state.tasks[initial.id]?.title).toBe('Initial Task (Edited)');
    expect(engine.state.tasks['2026-11-19-1725-sub1-child']).toBeDefined();
    expect(engine.state.triageQueue).toEqual([]);

    // Timeline reflects updated own duration (20m) + linked subtask (15m) = 35m rollup
    const slots = engine.getTimeline(at(17, 23));
    expect(slots).toHaveLength(1);
    expect(slots[0]?.durationMinutes).toBe(35);
  });

  it('preserves Undo/Redo history and extra YAML frontmatter across external disk reloads', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-22-0100-u999-local',
    });

    const localTask = await engine.captureThought('Local Task', at(17, 23));
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.stepTaskDuration(localTask.id, 'up'); // 30 -> 45
    expect(engine.canUndo).toBe(true);

    // Simulate external sync adding a new task AND adding Obsidian tags/project to localTask
    await writeFile(
      join(tempDir, '2026-11-22-0101-sync-external.md'),
      [
        '---',
        'id: "2026-11-22-0101-sync-external"',
        'title: "Synced From Phone"',
        'status: todo',
        'anchored: false',
        'duration: 15',
        'links: []',
        '---',
        '',
        '# Synced From Phone',
        '',
      ].join('\n'),
      'utf8',
    );
    await writeFile(
      join(tempDir, `${localTask.id}.md`),
      [
        '---',
        `id: "${localTask.id}"`,
        'title: "Local Task"',
        'status: todo',
        'anchored: false',
        'duration: 45',
        'links: []',
        'tags:',
        '  - deep-work',
        'project: "Core"',
        '---',
        '',
        '# Local Task',
        '',
      ].join('\n'),
      'utf8',
    );

    const { changed } = await engine.reload();
    expect(changed).toBe(true);
    expect(engine.canUndo).toBe(true);

    // Undo reverts duration (45 -> 30) on disk WITHOUT losing external tags/project or synced note!
    await engine.undo();
    expect(engine.state.tasks[localTask.id]?.duration).toBe(30);
    const diskLocal = await readFile(join(tempDir, `${localTask.id}.md`), 'utf8');
    expect(diskLocal).toContain('duration: 30');
    expect(diskLocal).toContain('tags:\n  - deep-work');
    expect(diskLocal).toContain('project: "Core"');
    expect(await readdir(tempDir)).toContain('2026-11-22-0101-sync-external.md');
  });

  it('handles batched concurrent reloads with cached unchanged files, edits, invalid files, and deletions', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => `2026-11-22-0400-cc01-${title.toLowerCase().replace(/\s+/g, '-')}`,
    });

    // Create 20 tasks (> READ_CONCURRENCY=16) so batching runs across multiple chunks
    for (let i = 1; i <= 20; i++) {
      await engine.captureThought(`Task ${String(i).padStart(2, '0')}`, at(17, 23));
    }

    // Unchanged reload hits parsed cache cleanly
    const firstReload = await engine.reload();
    expect(firstReload.changed).toBe(false);
    expect(firstReload.warnings).toEqual([]);
    expect(Object.keys(engine.state.tasks)).toHaveLength(20);

    // Externally edit one file, corrupt another, and delete a third
    const targetId = '2026-11-22-0400-cc01-task-05';
    const rawTarget = await readFile(join(tempDir, `${targetId}.md`), 'utf8');
    await writeFile(join(tempDir, `${targetId}.md`), rawTarget.replace('duration: 30', 'duration: 45'), 'utf8');
    await writeFile(join(tempDir, 'broken.md'), '# Missing frontmatter\n', 'utf8');
    await rm(join(tempDir, '2026-11-22-0400-cc01-task-20.md'));

    const secondReload = await engine.reload();
    expect(secondReload.changed).toBe(true);
    expect(secondReload.warnings).toHaveLength(1);
    expect(engine.state.tasks[targetId]?.duration).toBe(45);
    expect(engine.state.tasks['2026-11-22-0400-cc01-task-20']).toBeUndefined();
    expect(Object.keys(engine.state.tasks)).toHaveLength(19);
  });

  it('never clobbers an in-flight local mutation when reload() overlaps with slow storage reads', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => `2026-11-22-0500-race-${title.toLowerCase().replace(/\s+/g, '-')}`,
    });

    await engine.captureThought('Existing', at(17, 23));

    // Delay the first loadTasks() call so a local captureThought() runs while reload() is mid-read
    const origLoadTasks = repo.loadTasks.bind(repo);
    let releaseFirstLoad!: () => void;
    let loadCalls = 0;
    repo.loadTasks = async () => {
      loadCalls++;
      const res = await origLoadTasks();
      if (loadCalls === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve;
        });
      }
      return res;
    };

    const reloadPromise = engine.reload();
    // Wait until reload() has started its first read
    while (!releaseFirstLoad) {
      await new Promise((r) => setTimeout(r, 1));
    }

    // Perform a local mutation while the stale read is still in flight
    const createdPromise = engine.captureThought('Concurrent Local Thought', at(17, 24));
    releaseFirstLoad();

    const [created] = await Promise.all([createdPromise, reloadPromise]);
    expect(loadCalls).toBe(2);
    expect(engine.state.tasks[created.id]?.title).toBe('Concurrent Local Thought');
    expect(engine.state.triageQueue).toContain(created.id);
  });

  it('skips redundant workspace metadata writes on task-only edits (duration, rename, anchor)', async () => {
    const repo = new FsTaskRepository(tempDir);
    let metaWrites = 0;
    const origSaveMeta = repo.saveWorkspaceMeta.bind(repo);
    repo.saveWorkspaceMeta = async (meta) => {
      metaWrites++;
      return origSaveMeta(meta);
    };

    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-22-0510-meta-task',
    });

    const task = await engine.captureThought('Meta Test', at(17, 23));
    await engine.finishDump();
    await engine.acceptAllTriage();
    const writesAfterSetup = metaWrites;
    expect(writesAfterSetup).toBeGreaterThan(0);

    // Task-only edits do not change phase or ordering buckets -> 0 extra metadata writes
    await engine.stepTaskDuration(task.id, 'up');
    await engine.updateTaskTitle(task.id, 'Meta Test Renamed');
    await engine.setAnchored(task.id, true, '2026-11-19T18:00:00');
    expect(metaWrites).toBe(writesAfterSetup);

    // Deferring changes nowOrder & laterOrder -> writes metadata once
    await engine.deferNowToLater(task.id);
    expect(metaWrites).toBe(writesAfterSetup + 1);
  });

  it('tracks self-writes, recent self-deletes, and unchanged cached files for zero-echo fs.watch reloads', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-22-0635-echo-task',
    });

    const task = await engine.captureThought('Echo Guard', at(17, 23));
    const filename = `${task.id}.md`;

    // After saveTask + saveWorkspaceMeta, both files match cache -> unchanged = true
    expect(repo.isSelfWrite(filename)).toBe(false);
    expect(await repo.hasUnchangedCachedFiles([filename, WORKSPACE_META_FILENAME])).toBe(true);

    // External modification invalidates the unchanged check
    const raw = await readFile(join(tempDir, filename), 'utf8');
    await writeFile(join(tempDir, filename), raw.replace('duration: 30', 'duration: 45'), 'utf8');
    expect(await repo.hasUnchangedCachedFiles([filename])).toBe(false);

    // Reload refreshes cache; Undo deletes the file and marks a one-shot recent self-delete
    await engine.reload();
    expect(await repo.hasUnchangedCachedFiles([filename])).toBe(true);

    // Exported Agenda files written inside rootDir are also cached for zero-echo fs.watch reloads
    const exportFilename = 'agenda-2026-11-22.md';
    await repo.writeMarkdownFile(exportFilename, engine.exportAgendaMarkdown(at(17, 23)));
    expect(await repo.hasUnchangedCachedFiles([exportFilename])).toBe(true);
    const exportReload = await engine.reload();
    expect(exportReload.warnings).toEqual([]);

    await engine.undo();
    expect(repo.consumeRecentSelfDelete(filename)).toBe(true);
    expect(repo.consumeRecentSelfDelete(filename)).toBe(false);
  });

  it('warns and skips duplicate task IDs across conflict-copy Markdown files without duplicating triage entries', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-22-0730-dup1-task',
    });

    const created = await engine.captureThought('Original Task', at(17, 23));
    const originalRaw = await readFile(join(tempDir, `${created.id}.md`), 'utf8');
    // Simulate a cloud sync conflict copy with the same YAML id
    await writeFile(
      join(tempDir, `${created.id} (conflict).md`),
      originalRaw.replace('Original Task', 'Conflict Copy'),
      'utf8',
    );

    const reopened = await PersistentEngine.open(new FsTaskRepository(tempDir));
    expect(reopened.warnings).toHaveLength(1);
    expect(reopened.warnings[0]).toContain('duplicate task id');
    expect(reopened.warnings[0]).toContain('(conflict).md');
    expect(reopened.engine.state.triageQueue).toEqual([created.id]);
    expect(reopened.engine.state.tasks[created.id]?.title).toBe('Original Task');
  });

  it('normalizes relative rootDir paths in hasUnchangedCachedFiles and ref-counts concurrent activeWrites (088)', async () => {
    const { relative } = await import('node:path');
    const relRoot = relative(process.cwd(), tempDir);
    const repo = new FsTaskRepository(relRoot);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => '2026-11-28-1000-rel1-cache-test',
    });
    const created = await engine.captureThought('Relative Cache Task', at(10, 0));
    const taskFilePath = repo.getTaskFilePath(created.id);
    // Passing getTaskFilePath(id) with a relative rootDir must match parsedCache (no rootDir/rootDir double-join)
    expect(await repo.hasUnchangedCachedFiles([taskFilePath])).toBe(true);
  });

  it('recursively discovers nested .md files and lists directory entries while skipping hidden/ignored folders (132)', async () => {
    const repo = new FsTaskRepository(tempDir);
    await mkdir(join(tempDir, 'exports'), { recursive: true });
    await mkdir(join(tempDir, 'notes', 'deep'), { recursive: true });
    await mkdir(join(tempDir, '.hidden'), { recursive: true });
    await mkdir(join(tempDir, 'node_modules', 'pkg'), { recursive: true });

    await writeFile(join(tempDir, 'root-note.md'), '# Root\n', 'utf8');
    await writeFile(join(tempDir, 'stream-and-stones.md'), '# Meta\n', 'utf8');
    await writeFile(join(tempDir, 'agenda-history.md'), '# History\n', 'utf8');
    await writeFile(join(tempDir, 'exports', 'agenda-2026-12-04.md'), '# Agenda\n', 'utf8');
    await writeFile(join(tempDir, 'notes', 'sprint.md'), '# Sprint\n', 'utf8');
    await writeFile(join(tempDir, 'notes', 'deep', 'nested-plan.md'), '# Deep\n', 'utf8');
    await writeFile(join(tempDir, '.hidden', 'secret.md'), '# Secret\n', 'utf8');
    await writeFile(join(tempDir, 'node_modules', 'pkg', 'readme.md'), '# Pkg\n', 'utf8');

    const recursive = await repo.listMarkdownFilesWithMeta();
    const names = recursive.map((c) => c.name).sort();
    expect(names).toEqual([
      'exports/agenda-2026-12-04.md',
      'notes/deep/nested-plan.md',
      'notes/sprint.md',
      'root-note.md',
    ]);

    const shallowOnly = await repo.listMarkdownFilesWithMeta({ recursive: false });
    expect(shallowOnly.map((c) => c.name)).toEqual(['root-note.md']);

    const depth1 = await repo.listMarkdownFilesWithMeta({ maxDepth: 1 });
    expect(depth1.map((c) => c.name).sort()).toEqual([
      'exports/agenda-2026-12-04.md',
      'notes/sprint.md',
      'root-note.md',
    ]);

    const rootEntries = await repo.listDirectoryEntries(tempDir);
    expect(rootEntries.map((e) => `${e.kind}:${e.path}`)).toEqual([
      'dir:exports',
      'dir:notes',
      'file:root-note.md',
    ]);

    const nestedEntries = await repo.listDirectoryEntries(join(tempDir, 'notes'), 'notes');
    expect(nestedEntries.map((e) => `${e.kind}:${e.path}`)).toEqual([
      'dir:notes/deep',
      'file:notes/sprint.md',
    ]);

    // Non-existent directory returns empty array gracefully
    expect(await repo.listDirectoryEntries(join(tempDir, 'does-not-exist'))).toEqual([]);
  });

  it('rejects path traversal & reserved IDs, recovers from EISDIR in readMarkdownFile, clones parsedCache, and sanitizes scanner limits (152)', async () => {
    const repo = new FsTaskRepository(tempDir);

    // Reject path traversal and reserved internal filenames in saveTask / deleteTask
    for (const badId of ['../escape', 'sub/nested', '.hidden', 'stream-and-stones', 'agenda-history']) {
      await expect(
        repo.saveTask({
          id: badId,
          title: 'Bad',
          status: 'todo',
          anchored: false,
          duration: 30,
          links: [],
          body: '',
        }),
      ).rejects.toThrow();
      await expect(repo.deleteTask(badId)).rejects.toThrow();
    }

    // Directory + .md file stem collision in readMarkdownFile falls through EISDIR to notes.md
    await mkdir(join(tempDir, 'notes'), { recursive: true });
    await writeFile(join(tempDir, 'notes.md'), '# Notes File\n', 'utf8');
    const readRes = await repo.readMarkdownFile('notes');
    expect(readRes.content).toBe('# Notes File\n');

    // loadTasks returns isolated clones so mutating results never poisons parsedCache
    await repo.saveTask({
      id: '2026-12-06-1500-iso1-task',
      title: 'Isolated',
      status: 'todo',
      anchored: false,
      duration: 20,
      links: [],
      body: '# Isolated\n',
    });
    const firstLoad = await repo.loadTasks();
    firstLoad.tasks[0]!.title = 'Mutated';
    const secondLoad = await repo.loadTasks();
    expect(secondLoad.tasks[0]?.title).toBe('Isolated');

    // Hostile scanner bounds (0 / negative / NaN / Infinity) behave deterministically
    expect(await repo.listMarkdownFilesWithMeta({ maxEntries: 0 })).toEqual([]);
    expect(await repo.listMarkdownFilesWithMeta({ maxEntries: -5 })).toEqual([]);
    expect(await repo.listMarkdownFilesWithMeta({ maxDirs: 0 })).toEqual([]);
    const nanFallback = await repo.listMarkdownFilesWithMeta({
      maxDepth: Number.NaN,
      maxEntries: Number.NaN,
      maxDirs: Number.NaN,
    });
    expect(nanFallback.some((f) => f.name === 'notes.md')).toBe(true);

    // writeMarkdownFile keeps lastMetaRaw coherent for stream-and-stones.md
    const metaContent = '---\ntype: "stream-and-stones-workspace"\nversion: 1\nphase: "agenda"\n---\n';
    await repo.writeMarkdownFile(WORKSPACE_META_FILENAME, metaContent);
    expect(await repo.hasUnchangedCachedFiles([WORKSPACE_META_FILENAME])).toBe(true);
  });

  it('detects Obsidian vault roots and lists scoped external Quick-Add paths safely (159)', async () => {
    const vaultRoot = join(tempDir, 'MyVault');
    const tasksDir = join(vaultRoot, 'StreamAndStones');
    await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
    await mkdir(join(tasksDir, 'SubNotes'), { recursive: true });
    await mkdir(join(vaultRoot, 'Projects', '2026'), { recursive: true });
    await mkdir(join(vaultRoot, 'Projects', 'Archive'), { recursive: true });
    await mkdir(join(vaultRoot, 'Personal'), { recursive: true });
    await mkdir(join(vaultRoot, 'node_modules', 'pkg'), { recursive: true });

    await writeFile(join(tasksDir, '2026-12-06-managed.md'), '# Managed\n', 'utf8');
    await writeFile(join(tasksDir, 'stream-and-stones.md'), '# Meta\n', 'utf8');
    await writeFile(join(tasksDir, 'SubNotes', 'Nested.md'), '# Nested\n', 'utf8');
    await writeFile(join(vaultRoot, 'Projects', 'Roadmap.md'), '# Roadmap\n', 'utf8');
    await writeFile(join(vaultRoot, 'Projects', '2026', 'Spec.md'), '# Spec\n', 'utf8');
    await writeFile(join(vaultRoot, 'Projects', 'Archive', 'Old.md'), '# Old\n', 'utf8');
    await writeFile(join(vaultRoot, 'Personal', 'Journal.md'), '# Journal\n', 'utf8');
    await writeFile(join(vaultRoot, '.obsidian', 'secret.md'), '# Secret\n', 'utf8');
    await writeFile(join(vaultRoot, 'node_modules', 'pkg', 'README.md'), '# Readme\n', 'utf8');

    // Vault root detection walks up to `.obsidian/` and returns null outside any vault
    expect(detectObsidianVaultRoot(tasksDir)).toBe(vaultRoot);
    expect(detectObsidianVaultRoot(join(tasksDir, 'SubNotes'))).toBe(vaultRoot);
    expect(detectObsidianVaultRoot(vaultRoot)).toBe(vaultRoot);
    expect(detectObsidianVaultRoot(tempDir)).toBeNull();

    const repo = new FsTaskRepository(tasksDir);

    // Default 'tasks-folder' returns [] immediately
    expect(await repo.listExternalQuickAddPaths({ scope: 'tasks-folder' })).toEqual([]);

    // 'folders' scope scans only included folders, respects excludeFolders, and rejects traversal
    const folderPaths = await repo.listExternalQuickAddPaths({
      scope: 'folders',
      includeFolders: ['Projects/', '../escape', '.obsidian', 'DoesNotExist'],
      excludeFolders: ['Projects/Archive'],
    });
    expect(folderPaths).toEqual(['Projects/Roadmap.md', 'Projects/2026/Spec.md']);

    // 'vault' scope includes vault-wide notes and tasksFolder subfolders, excludes direct managed children, dotfiles, node_modules, and excludeFolders
    const vaultPaths = await repo.listExternalQuickAddPaths({
      scope: 'vault',
      excludeFolders: ['Projects/Archive'],
    });
    expect(vaultPaths).toContain('Projects/Roadmap.md');
    expect(vaultPaths).toContain('Projects/2026/Spec.md');
    expect(vaultPaths).toContain('Personal/Journal.md');
    expect(vaultPaths).toContain('StreamAndStones/SubNotes/Nested.md');
    expect(vaultPaths).not.toContain('StreamAndStones/2026-12-06-managed.md');
    expect(vaultPaths).not.toContain('StreamAndStones/stream-and-stones.md');
    expect(vaultPaths).not.toContain('Projects/Archive/Old.md');
    expect(vaultPaths).not.toContain('.obsidian/secret.md');
    expect(vaultPaths).not.toContain('node_modules/pkg/README.md');

    // Standalone (non-vault) workspace scans subfolders while excluding direct managed tasks
    const standaloneDir = join(tempDir, 'Standalone');
    await mkdir(join(standaloneDir, 'docs'), { recursive: true });
    await writeFile(join(standaloneDir, '2026-12-06-task.md'), '# Managed\n', 'utf8');
    await writeFile(join(standaloneDir, 'docs', 'Guide.md'), '# Guide\n', 'utf8');
    const standaloneRepo = new FsTaskRepository(standaloneDir);
    expect(await standaloneRepo.listExternalQuickAddPaths({ scope: 'vault' })).toEqual([
      'docs/Guide.md',
    ]);
  });

  it('resolves shared-vault relative paths and shortest-path wikilinks in readMarkdownFile while rejecting traversal (160)', async () => {
    const vaultRoot = join(tempDir, 'SharedVault160');
    const tasksDir = join(vaultRoot, 'StreamAndStones');
    await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
    await mkdir(tasksDir, { recursive: true });
    await mkdir(join(vaultRoot, 'Projects'), { recursive: true });
    await mkdir(join(vaultRoot, 'Archive'), { recursive: true });

    const outsideSecret = join(tempDir, 'outside-secret.md');
    await writeFile(outsideSecret, '# Outside Secret\n', 'utf8');
    await writeFile(join(tasksDir, 'stream-and-stones.md'), '# Meta\n', 'utf8');
    await writeFile(join(tasksDir, 'agenda-history.md'), '# History\n', 'utf8');
    await writeFile(join(tasksDir, 'local-note.md'), '# Managed Local Note\n', 'utf8');
    await writeFile(join(vaultRoot, 'Projects', 'Local-Note.md'), '# External Shadow\n', 'utf8');
    await writeFile(join(vaultRoot, 'Projects', 'Sprint Plan.md'), '# Sprint Plan\n- [ ] Ship\n', 'utf8');
    await writeFile(join(vaultRoot, 'Projects', 'Spec Note.md'), '# Exact Spec\n', 'utf8');
    await writeFile(join(vaultRoot, 'Archive', 'spec note.md'), '# Lowercase Spec\n', 'utf8');

    const repo = new FsTaskRepository(tasksDir);

    // 1. Vault-relative path resolution (with and without .md extension)
    const sprintRead = await repo.readMarkdownFile('Projects/Sprint Plan');
    expect(sprintRead.resolvedPath).toBe(join(vaultRoot, 'Projects', 'Sprint Plan.md'));
    expect(sprintRead.content).toContain('# Sprint Plan');

    // 2. Vault-relative `fromPath` sibling resolution
    const siblingRead = await repo.readMarkdownFile('Spec Note', 'Projects/Sprint Plan.md');
    expect(siblingRead.resolvedPath).toBe(join(vaultRoot, 'Projects', 'Spec Note.md'));
    expect(siblingRead.content).toBe('# Exact Spec\n');

    // 3. Bare stem shortest-path wikilink fallback across shared vault (exact beats case-insensitive)
    const bareVaultRead = await repo.readMarkdownFile('Spec Note');
    expect(bareVaultRead.resolvedPath).toBe(join(vaultRoot, 'Projects', 'Spec Note.md'));
    expect(bareVaultRead.content).toBe('# Exact Spec\n');

    // 4. Managed rootDir (+2 inFolder bonus) wins over external vault file even on case-insensitive stem match
    const inFolderWins = await repo.readMarkdownFile('Local-Note');
    expect(inFolderWins.resolvedPath).toBe(join(tasksDir, 'local-note.md'));
    expect(inFolderWins.content).toBe('# Managed Local Note\n');

    // 5. `..` traversal from vaultRoot (`../outside-secret` misses tasksDir and must not escape vaultRoot)
    await expect(repo.readMarkdownFile('../outside-secret')).rejects.toThrow();
  });

  it('caches post-serialization normalized TaskNode in saveTask so loadTasks matches cold restart (181)', async () => {
    const repo = new FsTaskRepository(tempDir);
    await repo.saveTask({
      id: 'norm-1',
      title: 'Normalized Task',
      status: 'todo',
      anchored: false,
      duration: 20,
      links: ['dup-link', 'dup-link'],
      body: undefined,
    });

    const warmLoaded = await repo.loadTasks();
    const coldLoaded = await new FsTaskRepository(tempDir).loadTasks();
    expect(warmLoaded.tasks).toEqual(coldLoaded.tasks);
    expect(warmLoaded.tasks[0]?.body).toBe('# Normalized Task\n');
    expect(warmLoaded.tasks[0]?.links).toEqual(['dup-link']);
  });
});
