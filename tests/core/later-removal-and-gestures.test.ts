import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsTaskRepository } from '../../src/adapters/fs-repository.js';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import { deriveAgendaHistoryEvents } from '../../src/core/agenda-history.js';
import { ObsidianViewModel } from '../../src/obsidian/view-model.js';
import { DEFAULT_MOBILE_GESTURES, sanitizeMobileGestures } from '../../src/core/settings.js';

const at = (h: number, m: number): Date => new Date(2026, 11, 13, h, m, 0, 0);

describe('178: Later drawer removal & gesture settings (core + adapter)', () => {
  it('defaults Later swipes to left=promote, right=remove, long-press=menu', () => {
    expect(DEFAULT_MOBILE_GESTURES.laterSwipeLeftAction).toBe('promote');
    expect(DEFAULT_MOBILE_GESTURES.laterSwipeRightAction).toBe('remove');
    expect(DEFAULT_MOBILE_GESTURES.laterLongPressAction).toBe('menu');
  });

  it('sanitizes Later gesture settings independently and falls back on invalid values', () => {
    const ok = sanitizeMobileGestures({
      laterSwipeLeftAction: 'remove',
      laterSwipeRightAction: 'none',
      laterLongPressAction: 'rename',
      agendaSwipeLeftAction: 'done',
    });
    expect(ok.laterSwipeLeftAction).toBe('remove');
    expect(ok.laterSwipeRightAction).toBe('none');
    expect(ok.laterLongPressAction).toBe('rename');
    expect(ok.agendaSwipeLeftAction).toBe('done');

    const bad = sanitizeMobileGestures({
      laterSwipeLeftAction: 'defer',
      laterSwipeRightAction: 42,
      laterLongPressAction: 'toggle-stone',
    });
    expect(bad.laterSwipeLeftAction).toBe('promote');
    expect(bad.laterSwipeRightAction).toBe('remove');
    expect(bad.laterLongPressAction).toBe('menu');
  });

  it('removeFromLater drops the task from Later without touching its .md, supports Undo/Redo, and is a no-op when absent', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-later-remove-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const t1 = await engine.captureThought('Later One', at(8, 0));
      const t2 = await engine.captureThought('Later Two', at(8, 1));
      await engine.finishDump();
      await engine.triageNext('later');
      await engine.triageNext('later');
      expect(engine.state.laterOrder).toEqual([t1.id, t2.id]);

      const before = engine.state;
      await engine.removeFromLater('missing-id');
      expect(engine.state).toBe(before);

      await engine.removeFromLater(t1.id);
      expect(engine.state.laterOrder).toEqual([t2.id]);
      expect(engine.state.tasks[t1.id]).toBeDefined();
      expect(engine.state.tasks[t1.id]!.status).not.toBe('done');
      expect(engine.state.nowOrder).not.toContain(t1.id);
      expect(await repo.hasUnchangedCachedFiles([`${t1.id}.md`])).toBe(true);

      await engine.undo();
      expect(engine.state.laterOrder).toEqual([t1.id, t2.id]);
      await engine.redo();
      expect(engine.state.laterOrder).toEqual([t2.id]);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('derives a "removed … from later" history event, distinct from promote/defer', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-later-history-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const t1 = await engine.captureThought('Park Me', at(9, 0));
      await engine.finishDump();
      await engine.triageNext('later');
      const prev = engine.state;
      await engine.removeFromLater(t1.id);
      const events = deriveAgendaHistoryEvents(prev, engine.state, at(9, 5));
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        action: 'removed',
        taskId: t1.id,
        detail: 'from later',
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('ObsidianViewModel.removeFromLater updates the snapshot and reports a status with undo hint', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-later-vm-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => at(10, 0) });
      const t1 = await engine.captureThought('Vm Later', at(9, 0));
      await engine.finishDump();
      await engine.triageNext('later');
      expect(vm.getSnapshot().laterTasks.map((t) => t.id)).toEqual([t1.id]);

      await vm.removeFromLater(t1.id);
      expect(vm.getSnapshot().laterTasks).toHaveLength(0);
      expect(vm.getSnapshot().statusMessage).toContain('Removed "Vm Later" from Later');
      expect(engine.state.tasks[t1.id]).toBeDefined();
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
