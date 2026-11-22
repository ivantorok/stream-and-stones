import { describe, expect, it, vi } from 'vitest';
import { PersistentEngine } from '../../src/adapters/index.js';
import { formatTimeline, parseTaskMarkdown } from '../../src/core/index.js';
import {
  OBSIDIAN_META_FILENAME,
  ObsidianVaultRepository,
  ObsidianViewModel,
  VaultSyncController,
  resolveSwipeDecision,
  type ObsidianDataAdapter,
  type ObsidianEventRef,
  type ObsidianTAbstractFile,
  type ObsidianTFile,
  type ObsidianVault,
} from '../../src/obsidian/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

interface EventListenerEntry {
  readonly id: number;
  readonly name: 'create' | 'modify' | 'delete' | 'rename';
  readonly callback: (...args: any[]) => void;
}

class MockObsidianVault implements ObsidianVault {
  public readonly files = new Map<string, string>();
  public readonly folders = new Set<string>();
  public readonly rawAdapterFiles = new Map<string, string>();
  private listeners: EventListenerEntry[] = [];
  private nextRefId = 1;

  public readonly adapter: ObsidianDataAdapter = {
    exists: async (normalizedPath: string): Promise<boolean> => {
      return this.rawAdapterFiles.has(normalizedPath) || this.files.has(normalizedPath);
    },
    read: async (normalizedPath: string): Promise<string> => {
      const val = this.rawAdapterFiles.get(normalizedPath) ?? this.files.get(normalizedPath);
      if (val === undefined) {
        throw new Error(`ENOENT: ${normalizedPath}`);
      }
      return val;
    },
    write: async (normalizedPath: string, data: string): Promise<void> => {
      this.rawAdapterFiles.set(normalizedPath, data);
    },
  };

  private makeTFile(path: string): ObsidianTFile {
    const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path;
    const dotIdx = name.lastIndexOf('.');
    const extension = dotIdx === -1 ? '' : name.slice(dotIdx + 1);
    const basename = dotIdx === -1 ? name : name.slice(0, dotIdx);
    return { path, name, extension, basename };
  }

  private emit(name: 'create' | 'modify' | 'delete', file: ObsidianTAbstractFile): void {
    for (const entry of [...this.listeners]) {
      if (entry.name === name) {
        entry.callback(file);
      }
    }
  }

  private emitRename(file: ObsidianTAbstractFile, oldPath: string): void {
    for (const entry of [...this.listeners]) {
      if (entry.name === 'rename') {
        entry.callback(file, oldPath);
      }
    }
  }

  getMarkdownFiles(): ObsidianTFile[] {
    const result: ObsidianTFile[] = [];
    for (const path of this.files.keys()) {
      if (path.endsWith('.md')) {
        result.push(this.makeTFile(path));
      }
    }
    return result;
  }

  getAbstractFileByPath(path: string): ObsidianTAbstractFile | null {
    if (this.files.has(path)) {
      return this.makeTFile(path);
    }
    if (this.folders.has(path)) {
      const name = path.includes('/') ? path.slice(path.lastIndexOf('/') + 1) : path;
      return { path, name };
    }
    return null;
  }

  async read(file: ObsidianTFile): Promise<string> {
    const content = this.files.get(file.path);
    if (content === undefined) {
      throw new Error(`File not found: ${file.path}`);
    }
    return content;
  }

  async create(path: string, data: string): Promise<ObsidianTFile> {
    this.files.set(path, data);
    const tfile = this.makeTFile(path);
    this.emit('create', tfile);
    return tfile;
  }

  async modify(file: ObsidianTFile, data: string): Promise<void> {
    this.files.set(file.path, data);
    this.emit('modify', file);
  }

  async delete(file: ObsidianTAbstractFile): Promise<void> {
    this.files.delete(file.path);
    this.emit('delete', file);
  }

  async createFolder(path: string): Promise<void> {
    this.folders.add(path);
  }

  async renameExternal(oldPath: string, newPath: string): Promise<void> {
    const content = this.files.get(oldPath);
    if (content === undefined) {
      return;
    }
    this.files.delete(oldPath);
    this.files.set(newPath, content);
    this.emitRename(this.makeTFile(newPath), oldPath);
  }

  on(
    name: 'create' | 'modify' | 'delete',
    callback: (file: ObsidianTAbstractFile) => void,
  ): ObsidianEventRef;
  on(
    name: 'rename',
    callback: (file: ObsidianTAbstractFile, oldPath: string) => void,
  ): ObsidianEventRef;
  on(
    name: 'create' | 'modify' | 'delete' | 'rename',
    callback: (...args: any[]) => void,
  ): ObsidianEventRef {
    const id = this.nextRefId++;
    this.listeners.push({ id, name, callback });
    return { id };
  }

  offref(ref: ObsidianEventRef): void {
    this.listeners = this.listeners.filter((entry) => entry.id !== ref.id);
  }

  get activeListenerCount(): number {
    return this.listeners.length;
  }
}

describe('ObsidianVaultRepository — flat Vault persistence', () => {
  it('stores flat .md files in tasksFolder, ignores nested subfolders, and syncs Undo/Redo', async () => {
    const vault = new MockObsidianVault();
    // Plant a forbidden subfolder file & an unrelated note to verify strict flat-folder scoping
    await vault.create('StreamAndStones/now/nested-ignored.md', '# ignored');
    await vault.create('StreamAndStones/random-note.md', '# No frontmatter');
    await vault.create('OtherFolder/outside.md', '# Outside');

    let seq = 0;
    const repo = new ObsidianVaultRepository(vault, '/StreamAndStones/');
    const { engine, warnings } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-o00${++seq}-thought`,
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('StreamAndStones/random-note.md');
    expect(Object.keys(engine.state.tasks)).toEqual([]);

    const created = await engine.captureThought('Obsidian Thought', at(17, 23));
    const expectedPath = `StreamAndStones/${created.id}.md`;
    expect(vault.files.has(expectedPath)).toBe(true);
    expect(vault.folders.has('StreamAndStones')).toBe(true);
    expect(vault.rawAdapterFiles.has(`StreamAndStones/${OBSIDIAN_META_FILENAME}`)).toBe(true);

    const parsed = parseTaskMarkdown(vault.files.get(expectedPath)!);
    expect(parsed.title).toBe('Obsidian Thought');
    expect(parsed.status).toBe('todo');
    expect(parsed.duration).toBe(30);

    // Undo deletes the file from Vault; Redo restores it
    await engine.undo();
    expect(vault.files.has(expectedPath)).toBe(false);

    await engine.redo();
    expect(vault.files.has(expectedPath)).toBe(true);

    // Duplicate task ID (e.g. Obsidian "Make a copy" / Sync conflict) warns and skips duplicate cleanly
    const origContent = vault.files.get(expectedPath)!;
    await vault.create(
      `StreamAndStones/${created.id} 1.md`,
      origContent.replace('Obsidian Thought', 'Duplicate Copy'),
    );
    const dupOpen = await PersistentEngine.open(new ObsidianVaultRepository(vault, 'StreamAndStones'));
    expect(dupOpen.warnings.some((w) => w.includes('duplicate task id'))).toBe(true);
    expect(dupOpen.engine.state.triageQueue).toEqual([created.id]);
    expect(dupOpen.engine.state.tasks[created.id]?.title).toBe('Obsidian Thought');
  });
});

describe('ObsidianViewModel & VaultSyncController — 3-phase flow, swipe triage & live sync', () => {
  it('resolves horizontal touch swipe thresholds accurately', () => {
    expect(resolveSwipeDecision(80, 72)).toBe('now');
    expect(resolveSwipeDecision(-72, 72)).toBe('later');
    expect(resolveSwipeDecision(40, 72)).toBeNull();
    expect(resolveSwipeDecision(-30, 72)).toBeNull();
  });

  it('runs Brain Dump -> Touch Swipe Triage -> Agenda (Stone, Ghost, Rollup, Present-time tick)', async () => {
    const vault = new MockObsidianVault();
    let seq = 0;
    let currentTime = at(17, 23);

    const repo = new ObsidianVaultRepository(vault, 'Tasks');
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-v00${++seq}-card`,
    });
    const vm = new ObsidianViewModel(engine, { nowFn: () => currentTime });

    const snapshots: number[] = [];
    const unsubscribe = vm.subscribe((snap) => snapshots.push(snap.timeline.length));

    // Phase 1: Brain Dump
    const a = await vm.submitDumpLine('Feladat A');
    const meeting = await vm.submitDumpLine('Megbeszélés');
    const b = await vm.submitDumpLine('Feladat B');
    const later = await vm.submitDumpLine('Későbbi ötlet');
    expect(a && meeting && b && later).toBeTruthy();

    // Typing 'done' switches to Triage
    await vm.submitDumpLine('done');
    expect(vm.getSnapshot().phase).toBe('triage');
    expect(vm.getSnapshot().triageCount).toBe(4);
    expect(vm.getSnapshot().triageCard?.id).toBe(a!.id);

    // Phase 2: Touch/Swipe Triage
    expect(await vm.handleSwipeEnd(20)).toBeNull(); // below threshold -> ignored
    expect(await vm.handleSwipeEnd(100)).toBe('now'); // Feladat A -> Now
    expect(await vm.handleSwipeEnd(120)).toBe('now'); // Megbeszélés -> Now
    expect(await vm.handleSwipeEnd(90)).toBe('now'); // Feladat B -> Now
    expect(await vm.handleSwipeEnd(-95)).toBe('later'); // Későbbi ötlet -> Later

    expect(vm.getSnapshot().phase).toBe('agenda');
    expect(vm.getSnapshot().laterTasks.map((t) => t.id)).toEqual([later!.id]);

    // Phase 3: Anchor Megbeszélés at 18:00 -> creates 7m Ghost slot
    await vm.anchorStone(meeting!.id, '18:00');
    expect(formatTimeline(engine.getTimeline(currentTime))).toBe(
      [
        '17:23 - 17:53 [TASK] Feladat A (30m)',
        '17:53 - 18:00 [GHOST] Ghost (7m)',
        '18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)',
        '18:30 - 19:00 [TASK] Feladat B (30m)',
      ].join('\n'),
    );

    // 1-click Ghost materialization
    const ghostSlotView = vm.getSnapshot().timeline.find((s) => s.kind === 'ghost');
    expect(ghostSlotView?.kind).toBe('ghost');
    if (ghostSlotView?.kind === 'ghost') {
      await vm.materializeGhost(ghostSlotView.ghost, 'Gyors email');
    }

    expect(formatTimeline(engine.getTimeline(currentTime))).toBe(
      [
        '17:23 - 17:53 [TASK] Feladat A (30m)',
        '17:53 - 18:00 [TASK] Gyors email (7m)',
        '18:00 - 18:30 [TASK] [KŐ] Megbeszélés (30m)',
        '18:30 - 19:00 [TASK] Feladat B (30m)',
      ].join('\n'),
    );

    // Present-time primacy: clock advances past 18:00 -> overdue Stone is pushed to 18:10
    currentTime = at(18, 10);
    vm.tick();
    const afterTick = vm.getSnapshot();
    expect(afterTick.nowFormatted).toBe('18:10');
    expect(afterTick.timeline[0]?.kind).toBe('task');
    if (afterTick.timeline[0]?.kind === 'task') {
      expect(afterTick.timeline[0].anchored).toBe(true);
      expect(afterTick.timeline[0].startFormatted).toBe('18:10');
      expect(afterTick.timeline[0].endFormatted).toBe('18:40');
    }

    // Strict liquid reorder & Later -> Now promotion
    await vm.promoteToNow(later!.id);
    expect(vm.getSnapshot().laterTasks).toEqual([]);
    await vm.reorderLiquid(later!.id, -1);

    unsubscribe();
    expect(snapshots.length).toBeGreaterThan(5);
  });

  it('reloads debounced external Vault edits without triggering reload loops on self-writes', async () => {
    vi.useFakeTimers();
    try {
      const vault = new MockObsidianVault();
      const repo = new ObsidianVaultRepository(vault, 'Tasks');
      let syncSeq = 0;
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () =>
          syncSeq++ === 0 ? '2026-11-19-1723-sync-parent' : `2026-11-19-1723-sync-item-${syncSeq}`,
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => at(17, 23) });
      const reloadSpy = vi.spyOn(vm, 'reloadFromVault');

      const sync = new VaultSyncController(vault, repo, vm, { debounceMs: 50 });
      sync.start();
      expect(vault.activeListenerCount).toBe(4);

      // Self-write via ViewModel must NOT schedule an external reload
      const parent = await vm.submitDumpLine('Parent Task');
      await vm.finishDump();
      await vm.acceptAllTriage();
      await vi.advanceTimersByTimeAsync(200);
      expect(reloadSpy).not.toHaveBeenCalled();

      // External edit in Obsidian (adding a child subtask + linking it from parent)
      await vault.create(
        'Tasks/2026-11-19-1725-sub1-child.md',
        [
          '---',
          'id: "2026-11-19-1725-sub1-child"',
          'title: "Child Subtask"',
          'status: todo',
          'anchored: false',
          'duration: 15',
          'links: []',
          '---',
          '',
          '# Child Subtask',
          '',
        ].join('\n'),
      );
      const parentFile = vault.getAbstractFileByPath(`Tasks/${parent!.id}.md`) as ObsidianTFile;
      await vault.modify(
        parentFile,
        [
          '---',
          `id: "${parent!.id}"`,
          'title: "Parent Task"',
          'status: todo',
          'anchored: false',
          'duration: 30',
          'links: ["2026-11-19-1725-sub1-child"]',
          '---',
          '',
          '# Parent Task',
          '',
          'See [[2026-11-19-1725-sub1-child]]',
          '',
        ].join('\n'),
      );

      // Coalesced into a single debounced reload
      await vi.advanceTimersByTimeAsync(100);
      expect(reloadSpy).toHaveBeenCalledTimes(1);

      const snapshot = vm.getSnapshot();
      const parentSlot = snapshot.timeline.find(
        (s) => s.kind === 'task' && s.task.id === parent!.id,
      );
      expect(parentSlot?.kind).toBe('task');
      if (parentSlot?.kind === 'task') {
        expect(parentSlot.ownDurationMinutes).toBe(30);
        expect(parentSlot.rollupDurationMinutes).toBe(45);
        expect(parentSlot.linkedTodoCount).toBe(1);
      }

      // Undo history remains intact after external VaultSync reload
      expect(snapshot.canUndo).toBe(true);

      // Delayed self-write echo (vault emits modify after saveTask finished, with unchanged cached content)
      // must NOT trigger a redundant full-vault reload!
      reloadSpy.mockClear();
      const unchangedParent = vault.getAbstractFileByPath(`Tasks/${parent!.id}.md`) as ObsidianTFile;
      const unchangedContent = vault.files.get(unchangedParent.path)!;
      await vault.modify(unchangedParent, unchangedContent);
      await vi.advanceTimersByTimeAsync(100);
      expect(reloadSpy).not.toHaveBeenCalled();

      // Delayed self-delete echo (e.g. Obsidian firing delete after Undo's deleteTask resolves)
      // must NOT trigger a redundant full-vault reload, while genuine external deletions DO reload!
      const tempTask = await vm.appendThought('Ephemeral Task', { target: 'now-after' });
      const tempPath = `Tasks/${tempTask!.id}.md`;
      await vm.undo();
      reloadSpy.mockClear();
      // Simulate delayed delete event firing after deleteTask() already completed
      for (const listener of (vault as unknown as { listeners: Array<{ name: string; callback: (f: ObsidianTAbstractFile) => void }> }).listeners) {
        if (listener.name === 'delete') {
          listener.callback({ path: tempPath, name: `${tempTask!.id}.md` });
        }
      }
      await vi.advanceTimersByTimeAsync(100);
      expect(reloadSpy).not.toHaveBeenCalled();

      // Genuine external deletion of child note MUST still trigger a reload
      const childFile = vault.getAbstractFileByPath('Tasks/2026-11-19-1725-sub1-child.md');
      expect(childFile).toBeTruthy();
      await vault.delete(childFile!);
      await vi.advanceTimersByTimeAsync(100);
      expect(reloadSpy).toHaveBeenCalledTimes(1);

      sync.dispose();
      expect(vault.activeListenerCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips cachedRead for unchanged files on reload when TFile.stat (mtime + size) matches', async () => {
    const vault = new MockObsidianVault();
    const stats = new Map<string, { mtime: number; size: number }>();
    let clock = 1_000;

    const origCreate = vault.create.bind(vault);
    const origModify = vault.modify.bind(vault);
    vault.create = async (path, data) => {
      stats.set(path, { mtime: ++clock, size: data.length });
      const f = await origCreate(path, data);
      return { ...f, stat: stats.get(path) };
    };
    vault.modify = async (file, data) => {
      stats.set(file.path, { mtime: ++clock, size: data.length });
      await origModify(file, data);
    };
    const origGetMd = vault.getMarkdownFiles.bind(vault);
    vault.getMarkdownFiles = () =>
      origGetMd().map((f) => ({ ...f, stat: stats.get(f.path) }));
    const origGetAbstract = vault.getAbstractFileByPath.bind(vault);
    vault.getAbstractFileByPath = (p) => {
      const f = origGetAbstract(p);
      return f && 'extension' in f ? { ...f, stat: stats.get(f.path) } : f;
    };

    const readPaths: string[] = [];
    vault.cachedRead = async (file) => {
      readPaths.push(file.path);
      return vault.read(file);
    };

    let seq = 0;
    const repo = new ObsidianVaultRepository(vault, 'Tasks');
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-st0${++seq}-item`,
    });

    const t1 = await engine.captureThought('One', at(17, 23));
    await engine.captureThought('Two', at(17, 23));
    await engine.captureThought('Three', at(17, 23));

    // Reload with unchanged mtime+size -> 0 cachedRead calls across all 3 files!
    readPaths.length = 0;
    await engine.reload();
    expect(readPaths).toEqual([]);

    // Externally edit only One -> ONLY One is read on reload!
    const t1Path = `Tasks/${t1.id}.md`;
    const t1File = vault.getAbstractFileByPath(t1Path) as ObsidianTFile;
    const updatedMd = vault.files.get(t1Path)!.replace('duration: 30', 'duration: 45');
    await vault.modify(t1File, updatedMd);

    readPaths.length = 0;
    await engine.reload();
    expect(readPaths).toEqual([t1Path]);
    expect(engine.state.tasks[t1.id]?.duration).toBe(45);

    // Delayed self-write echo check uses TFile.stat fast-path -> 0 cachedRead calls!
    readPaths.length = 0;
    expect(await repo.hasUnchangedCachedFiles([t1Path])).toBe(true);
    expect(readPaths).toEqual([]);
  });

  it('serializes overlapping VaultSyncController reloads so sync bursts never run concurrently', async () => {
    vi.useFakeTimers();
    try {
      const vault = new MockObsidianVault();
      const repo = new ObsidianVaultRepository(vault, 'Tasks');
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () => '2026-11-19-1723-ser1-item',
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => at(17, 23) });

      let inFlight = 0;
      let maxConcurrent = 0;
      let releaseFirstReload: (() => void) | null = null;
      const origReload = vm.reloadFromVault.bind(vm);
      const reloadSpy = vi.spyOn(vm, 'reloadFromVault').mockImplementation(async (opts) => {
        inFlight++;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        try {
          const result = await origReload(opts);
          if (reloadSpy.mock.calls.length === 1) {
            await new Promise<void>((resolve) => {
              releaseFirstReload = resolve;
            });
          }
          return result;
        } finally {
          inFlight--;
        }
      });

      const sync = new VaultSyncController(vault, repo, vm, { debounceMs: 50 });
      sync.start();

      // Trigger first external file -> starts reload #1 and holds it in flight
      await vault.create(
        'Tasks/2026-11-19-1724-ext1-first.md',
        '---\nid: "2026-11-19-1724-ext1-first"\ntitle: "First"\nstatus: todo\nanchored: false\nduration: 15\nlinks: []\n---\n\n# First\n',
      );
      await vi.advanceTimersByTimeAsync(60);
      expect(reloadSpy).toHaveBeenCalledTimes(1);
      expect(inFlight).toBe(1);

      // While reload #1 is still running, a second external file arrives and its debounce fires
      await vault.create(
        'Tasks/2026-11-19-1725-ext2-second.md',
        '---\nid: "2026-11-19-1725-ext2-second"\ntitle: "Second"\nstatus: todo\nanchored: false\nduration: 20\nlinks: []\n---\n\n# Second\n',
      );
      await vi.advanceTimersByTimeAsync(60);
      // Must NOT launch a concurrent reload #2 while #1 is in flight!
      expect(reloadSpy).toHaveBeenCalledTimes(1);
      expect(maxConcurrent).toBe(1);

      // Release reload #1 -> serialized queue automatically drains reload #2
      releaseFirstReload!();
      await vi.advanceTimersByTimeAsync(10);
      expect(reloadSpy).toHaveBeenCalledTimes(2);
      expect(maxConcurrent).toBe(1);
      expect(Object.keys(engine.state.tasks)).toHaveLength(2);

      sync.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
