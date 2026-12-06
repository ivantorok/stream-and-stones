import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FsTaskRepository,
  LEGACY_WORKSPACE_META_FILENAME,
  PersistentEngine,
  WORKSPACE_META_FILENAME,
} from '../../src/adapters/index.js';
import {
  AGENDA_HISTORY_FILENAME,
  cloneTaskNode,
  diffModifiedTasks,
  diffRemovedTaskIds,
  extractWorkspaceMeta,
  formatLocalIsoDateTime,
  isAgendaHistoryMarkdown,
  isExternalTask,
  parseTaskMarkdown,
  reconcileEngineState,
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  toFilename,
  type EngineState,
  type LoadTasksResult,
  type TaskNode,
  type TaskRepository,
  type WorkspaceMeta,
} from '../../src/core/index.js';

/** Deterministic mulberry32 PRNG so failures are reproducible by seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

function randInt(r: () => number, min: number, maxInclusive: number): number {
  return min + Math.floor(r() * (maxInclusive - min + 1));
}

function assertStatesEqual(actual: EngineState, expected: EngineState, context: string): void {
  expect(actual.phase, `${context}: phase`).toBe(expected.phase);
  expect(actual.nowOrder, `${context}: nowOrder`).toEqual(expected.nowOrder);
  expect(actual.triageQueue, `${context}: triageQueue`).toEqual(expected.triageQueue);
  expect(actual.laterOrder, `${context}: laterOrder`).toEqual(expected.laterOrder);
  expect(Object.keys(actual.tasks).sort(), `${context}: task keys`).toEqual(
    Object.keys(expected.tasks).sort(),
  );
  expect(diffModifiedTasks(actual, expected), `${context}: modified tasks`).toEqual([]);
  expect(diffRemovedTaskIds(actual, expected), `${context}: removed tasks`).toEqual([]);
}

function cloneMeta(meta: WorkspaceMeta): WorkspaceMeta {
  return {
    version: 1,
    phase: meta.phase,
    triageQueue: [...meta.triageQueue],
    nowOrder: [...meta.nowOrder],
    laterOrder: [...meta.laterOrder],
    ...(meta.externalTasks
      ? { externalTasks: meta.externalTasks.map((ext) => ({ ...ext })) }
      : {}),
  };
}

/**
 * Instrumented in-memory TaskRepository with optional async jitter, raw Markdown file store
 * (for snapshots, semi-prepared adoption, and history), and call tracking.
 */
class FuzzMemoryRepository implements TaskRepository {
  readonly tasks = new Map<string, TaskNode>();
  readonly boundPaths = new Map<string, string>();
  readonly files = new Map<string, string>();
  meta: WorkspaceMeta | null = null;
  history: string | null = null;

  saveTaskCalls: TaskNode[] = [];
  deleteTaskCalls: string[] = [];
  saveMetaCalls: WorkspaceMeta[] = [];
  writeFileCalls: Array<{ path: string; content: string }> = [];

  private readonly jitterMs: () => number;

  constructor(jitterMs: () => number = () => 0) {
    this.jitterMs = jitterMs;
  }

  private async maybeDelay(): Promise<void> {
    const ms = this.jitterMs();
    if (ms > 0) {
      await new Promise((res) => setTimeout(res, ms));
    }
  }

  getTaskPath(id: string): string {
    return this.boundPaths.get(id) ?? toFilename(id);
  }

  isManagedMarkdownPath(path: string): boolean {
    const clean = path.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const lower = clean.toLowerCase();
    return (
      clean.length > 0 &&
      !clean.includes('/') &&
      !clean.startsWith('.') &&
      lower.endsWith('.md') &&
      lower !== WORKSPACE_META_FILENAME &&
      lower !== AGENDA_HISTORY_FILENAME
    );
  }

  bindTaskFilePath(id: string, filePath: string): void {
    if (this.isManagedMarkdownPath(filePath)) {
      this.boundPaths.set(id, filePath.replace(/^\.\//, ''));
    }
  }

  async loadTasks(): Promise<LoadTasksResult> {
    await this.maybeDelay();
    return {
      tasks: Array.from(this.tasks.values()).map((t) => cloneTaskNode(t)),
      warnings: [],
    };
  }

  async saveTask(task: TaskNode): Promise<void> {
    await this.maybeDelay();
    const copy = cloneTaskNode(task);
    this.saveTaskCalls.push(copy);
    this.tasks.set(task.id, copy);
    this.files.set(this.getTaskPath(task.id), serializeTaskMarkdown(copy));
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.maybeDelay();
    this.deleteTaskCalls.push(taskId);
    const path = this.getTaskPath(taskId);
    this.tasks.delete(taskId);
    this.files.delete(path);
  }

  async loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
    await this.maybeDelay();
    return this.meta ? cloneMeta(this.meta) : null;
  }

  async saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
    await this.maybeDelay();
    const copy = cloneMeta(meta);
    this.saveMetaCalls.push(copy);
    this.meta = copy;
  }

  async loadAgendaHistory(): Promise<string | null> {
    await this.maybeDelay();
    return this.history;
  }

  async saveAgendaHistory(markdown: string): Promise<void> {
    await this.maybeDelay();
    this.history = markdown;
  }

  async listMarkdownFileNames(): Promise<string[]> {
    return Array.from(this.files.keys()).filter((k) => k.toLowerCase().endsWith('.md'));
  }

  async readMarkdownFile(
    path: string,
  ): Promise<{ readonly resolvedPath: string; readonly content: string }> {
    await this.maybeDelay();
    const clean = path.replace(/^\.\//, '');
    const candidates = clean.toLowerCase().endsWith('.md') ? [clean] : [clean, `${clean}.md`];
    for (const c of candidates) {
      const content = this.files.get(c);
      if (content !== undefined) {
        return { resolvedPath: c, content };
      }
    }
    const err = new Error(`ENOENT: ${path}`) as NodeJS.ErrnoException;
    err.code = 'ENOENT';
    throw err;
  }

  async writeMarkdownFile(path: string, content: string): Promise<string> {
    await this.maybeDelay();
    const clean = path.replace(/^\.\//, '');
    this.writeFileCalls.push({ path: clean, content });
    this.files.set(clean, content);
    // If a pre-existing adopted note was restored to non-task markdown, remove from tasks map
    for (const [id, bound] of this.boundPaths.entries()) {
      if (bound === clean) {
        try {
          this.tasks.set(id, parseTaskMarkdown(content));
        } catch {
          this.tasks.delete(id);
        }
      }
    }
    return clean;
  }
}

const HOSTILE_TITLES = [
  'Plain task',
  'Task [WIP] #tag',
  'Title with "quotes" & \\slash',
  'Unicode Árvíztűrő 日本語 🚀',
  'Meet @14:00 | pipe [[link]]',
  'Edge: colon & [bracket]',
];

const EXTERNAL_PATHS = [
  'Vault/Reference/Design Spec.md',
  'Notes/Weekly Review.md',
  'Projects/Q4 Plan.md',
  'Inbox/Reading List.md',
];

const PROTO_KEYS = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'] as const;

describe('Fuzz: PersistentEngine invariants (seeded, deterministic)', () => {
  it('maintains exact persistence parity, optimistic onMutated, external-note isolation, and history validity across randomized sessions', async () => {
    const r = rng(0x1520_0001);
    const baseMs = new Date(2026, 11, 6, 9, 0, 0, 0).getTime();

    for (let session = 0; session < 16; session++) {
      const useDebounce = session % 2 === 1;
      const recordHistory = session % 3 !== 0;
      const useJitter = session % 4 === 2;
      const repo = new FuzzMemoryRepository(useJitter ? () => (r() < 0.35 ? 1 : 0) : () => 0);

      let seq = 0;
      let clockMin = 0;
      const nextTime = (): Date => {
        clockMin += randInt(r, 0, 5);
        return new Date(baseMs + clockMin * 60_000);
      };

      const { engine } = await PersistentEngine.open(repo, {
        metaDebounceMs: useDebounce ? 8 : 0,
        metaMaxWaitMs: useDebounce ? 25 : 0,
        recordAgendaHistory: recordHistory,
        nowFn: nextTime,
        idGenerator: () => `s${session}-t${++seq}`,
      });

      const opsCount = 75;
      for (let step = 0; step < opsCount; step++) {
        const now = nextTime();
        const state = engine.state;
        const allIds = Object.keys(state.tasks);
        const managedIds = allIds.filter((id) => !isExternalTask(state.tasks[id]!));
        const nowIds = state.nowOrder;
        const laterIds = state.laterOrder;
        const op = randInt(r, 0, 29);

        // Verify optimistic onMutated executes synchronously before the async persist promise settles
        let mutatedSync = false;
        let settled = false;
        const onMutated = (): void => {
          expect(settled, `session=${session} step=${step}: onMutated fired after await`).toBe(
            false,
          );
          mutatedSync = true;
        };

        try {
          if (op <= 2 || allIds.length === 0) {
            const p = engine.captureThought(pick(r, HOSTILE_TITLES), now, onMutated);
            expect(mutatedSync).toBe(true);
            await p;
            settled = true;
          } else if (op === 3) {
            const target = pick(r, ['triage-next', 'now-after', 'later-after'] as const);
            const p = engine.insertThought(
              pick(r, HOSTILE_TITLES),
              target === 'now-after' && nowIds.length > 0
                ? { target, afterTaskId: pick(r, nowIds) }
                : target === 'later-after' && laterIds.length > 0
                  ? { target, afterTaskId: pick(r, laterIds) }
                  : { target },
              now,
              onMutated,
            );
            expect(mutatedSync).toBe(true);
            await p;
            settled = true;
          } else if (op === 4) {
            const p = engine.finishDump(onMutated);
            expect(mutatedSync).toBe(true);
            await p;
            settled = true;
          } else if (op === 5) {
            const p = engine.setPhase(pick(r, ['dump', 'triage', 'agenda'] as const), onMutated);
            expect(mutatedSync).toBe(true);
            await p;
            settled = true;
          } else if (op === 6 && state.triageQueue.length > 0) {
            const p = engine.triageNext(pick(r, ['now', 'later'] as const), onMutated);
            expect(mutatedSync).toBe(true);
            await p;
            settled = true;
          } else if (op === 7 && state.triageQueue.length > 0) {
            const p = engine.acceptAllTriage(onMutated);
            expect(mutatedSync).toBe(true);
            await p;
            settled = true;
          } else if (op === 8 && nowIds.length >= 2) {
            const id = pick(r, nowIds);
            const toIdx = randInt(r, 0, nowIds.length - 1);
            await engine.reorderNow(id, toIdx, onMutated);
            settled = true;
          } else if (op === 9 && nowIds.length > 0) {
            await engine.deferNowToLater(pick(r, nowIds), onMutated);
            settled = true;
          } else if (op === 10 && laterIds.length > 0) {
            await engine.promoteLaterToNow(pick(r, laterIds), onMutated);
            settled = true;
          } else if (op === 11 && allIds.length > 0) {
            const id = pick(r, allIds);
            await engine.stepTaskDuration(id, pick(r, ['up', 'down'] as const), onMutated);
            settled = true;
          } else if (op === 12 && allIds.length > 0) {
            const id = pick(r, allIds);
            if (r() < 0.5) {
              const dueDate = new Date(now.getTime() + randInt(r, 15, 180) * 60_000);
              await engine.setAnchored(id, true, formatLocalIsoDateTime(dueDate), onMutated);
            } else {
              await engine.setAnchored(id, false, undefined, onMutated);
            }
            settled = true;
          } else if (op === 13 && nowIds.length > 0) {
            await engine.anchorAtCurrentPosition(pick(r, nowIds), now, onMutated);
            settled = true;
          } else if (op === 14 && managedIds.length > 0) {
            const parentId = pick(r, managedIds);
            await engine.addSubtaskToParent(parentId, pick(r, HOSTILE_TITLES), {}, now, onMutated);
            settled = true;
          } else if (op === 15 && managedIds.length >= 2) {
            const parentId = pick(r, managedIds);
            const childId = pick(r, allIds);
            await engine.addExistingSubtaskToParent(parentId, childId, undefined, onMutated);
            settled = true;
          } else if (op === 16) {
            const extPath = pick(r, EXTERNAL_PATHS);
            const placement = pick(r, [
              { target: 'now-after' as const },
              { target: 'later-after' as const },
              { target: 'triage-next' as const },
            ]);
            await engine.addExternalNote(extPath, { placement }, onMutated);
            settled = true;
          } else if (op === 17 && managedIds.length > 0) {
            await engine.addExternalSubtaskToParent(
              pick(r, managedIds),
              pick(r, EXTERNAL_PATHS),
              {},
              onMutated,
            );
            settled = true;
          } else if (op === 18 && allIds.length > 0) {
            const id = pick(r, allIds);
            const nextStatus = state.tasks[id]!.status === 'done' ? 'todo' : 'done';
            await engine.setStatus(id, nextStatus, onMutated, now);
            settled = true;
          } else if (op === 19 && managedIds.length > 0) {
            const id = pick(r, managedIds);
            const metaCallsBefore = repo.saveMetaCalls.length;
            await engine.updateTaskTitle(id, pick(r, HOSTILE_TITLES), onMutated);
            settled = true;
            // Task-only title rename on a persisted workspace with no pending debounced meta must not force meta write
            if (!useDebounce && repo.meta !== null) {
              expect(repo.saveMetaCalls.length).toBe(metaCallsBefore);
            }
          } else if (op === 20 && managedIds.length > 0) {
            const id = pick(r, managedIds);
            await engine.updateTaskBody(id, `# Body\nStep ${step}\n`, onMutated);
            settled = true;
          } else if (op === 21) {
            await engine.clearDoneFromAgenda(null, onMutated);
            settled = true;
          } else if (op === 22 && nowIds.length > 0) {
            await engine.removeFromAgenda(pick(r, nowIds), null, onMutated);
            settled = true;
          } else if (op === 23 && nowIds.length >= 2 && managedIds.length >= 2) {
            const child = pick(r, nowIds);
            const target = pick(r, managedIds);
            if (child !== target) {
              await engine.groupTasksIntoParent([child], target, {}, onMutated);
            }
            settled = true;
          } else if (op === 24 && nowIds.length >= 1) {
            const child = pick(r, nowIds);
            await engine.groupTasksIntoNewParent(
              [child],
              `Group ${step}`,
              { timestamp: now },
              onMutated,
            );
            settled = true;
          } else if (op === 25 && managedIds.length > 0) {
            const parentId = pick(r, managedIds);
            const parent = state.tasks[parentId]!;
            if (parent.links.length > 0) {
              await engine.ungroupParentTask(parentId, null, onMutated);
            }
            settled = true;
          } else if (op === 26) {
            const slots = engine.getTimeline(now);
            const ghost = slots.find((s) => s.kind === 'ghost');
            if (ghost && ghost.kind === 'ghost') {
              await engine.materializeGhost(ghost, `Filled ${step}`, now, onMutated);
            }
            settled = true;
          } else if (op === 27 && engine.canUndo) {
            await engine.undo(onMutated);
            settled = true;
          } else if (op === 28 && engine.canRedo) {
            await engine.redo(onMutated);
            settled = true;
          } else if (op === 29) {
            if (r() < 0.5) {
              await engine.flush();
              await engine.reload();
              const reloadRes = await engine.reload();
              expect(
                reloadRes.changed,
                `session=${session} step=${step}: second reload after flush`,
              ).toBe(false);
            } else {
              // Toggle history off -> externally append -> toggle back on
              engine.setRecordAgendaHistory(false);
              if (repo.history !== null) {
                repo.history += `\n- 2026-12-06 09:59 — External note ${step}\n`;
              }
              engine.setRecordAgendaHistory(recordHistory);
            }
            settled = true;
          }
        } catch {
          // Domain errors (cycles, invalid anchors, missing targets) must leave engine & storage consistent
          settled = true;
        }
      }

      await engine.flush();

      // Invariant 1: External notes were NEVER saved or deleted as managed task files
      for (const saved of repo.saveTaskCalls) {
        expect(isExternalTask(saved), `session=${session}: external task saved`).toBe(false);
      }
      for (const deletedId of repo.deleteTaskCalls) {
        expect(deletedId.startsWith('ext:'), `session=${session}: external task deleted`).toBe(
          false,
        );
      }

      // Invariant 2: Cold reopen from storage reproduces the exact in-memory EngineState
      // (after expected reconciliation of unreferenced external tasks / empty triage phase)
      const { engine: reopened } = await PersistentEngine.open(repo, { nowFn: nextTime });
      const expectedReconciled = reconcileEngineState(
        Object.values(engine.state.tasks).filter((t) => !isExternalTask(t)),
        extractWorkspaceMeta(engine.state),
      );
      assertStatesEqual(reopened.state, expectedReconciled, `session=${session} cold reopen`);

      // Verify any difference between in-memory engine.state and expectedReconciled is strictly
      // unreferenced external tasks or empty-triage phase coercion (never a missed persistence write!)
      const modVsReconciled = diffModifiedTasks(engine.state, expectedReconciled);
      const remVsReconciled = diffRemovedTaskIds(engine.state, expectedReconciled);
      expect(modVsReconciled, `session=${session}: unexpected modified diff vs reconciled`).toEqual(
        [],
      );
      for (const removedId of remVsReconciled) {
        expect(
          isExternalTask(engine.state.tasks[removedId]!),
          `session=${session}: non-external task "${removedId}" dropped by reconcile`,
        ).toBe(true);
      }
      const phaseCoerced =
        engine.state.phase !== expectedReconciled.phase &&
        engine.state.phase === 'triage' &&
        engine.state.triageQueue.length === 0;
      if (engine.state.phase !== expectedReconciled.phase) {
        expect(phaseCoerced, `session=${session}: unexpected phase mismatch`).toBe(true);
      }

      // Invariant 3: Reloading the live engine after flush reports changed === (only expected reconciliation)
      // and a subsequent reload ALWAYS reports changed: false
      const expectedReloadChanged =
        remVsReconciled.length > 0 ||
        phaseCoerced ||
        engine.state.nowOrder.join('\0') !== expectedReconciled.nowOrder.join('\0') ||
        engine.state.laterOrder.join('\0') !== expectedReconciled.laterOrder.join('\0') ||
        engine.state.triageQueue.join('\0') !== expectedReconciled.triageQueue.join('\0');
      const liveReload = await engine.reload();
      expect(liveReload.changed, `session=${session}: live reload changed`).toBe(
        expectedReloadChanged,
      );
      const secondReload = await engine.reload();
      expect(secondReload.changed, `session=${session}: second reload must be clean`).toBe(false);

      // Invariant 4: Recorded agenda history is always valid agenda-history Markdown
      if (repo.history !== null) {
        expect(isAgendaHistoryMarkdown(repo.history), `session=${session}: valid history md`).toBe(
          true,
        );
      }
    }
  });

  it('survives prototype-key task IDs and hostile debounce options without crashes or prototype leaks', async () => {
    const hostileOptions = [
      { metaDebounceMs: Number.NaN, metaMaxWaitMs: Number.NaN },
      { metaDebounceMs: -50, metaMaxWaitMs: -10 },
      { metaDebounceMs: Number.POSITIVE_INFINITY, metaMaxWaitMs: Number.POSITIVE_INFINITY },
      { metaDebounceMs: 5, metaMaxWaitMs: Number.NaN },
    ];

    for (const opts of hostileOptions) {
      const repo = new FuzzMemoryRepository();
      let idx = 0;
      const { engine } = await PersistentEngine.open(repo, {
        ...opts,
        idGenerator: () => PROTO_KEYS[idx++ % PROTO_KEYS.length]!,
      });

      // Capture tasks whose IDs are Object.prototype property names
      const createdIds: string[] = [];
      for (let i = 0; i < PROTO_KEYS.length; i++) {
        const task = await engine.captureThought(`Proto ${i}`, new Date(2026, 11, 6, 10, i));
        createdIds.push(task.id);
      }
      await engine.finishDump();
      await engine.acceptAllTriage();

      // Add an external note and link a prototype-key task so externalSubAgendaLinksChanged runs
      await engine.addExternalNote('Notes/Proto.md', { placement: { target: 'now-after' } });
      await engine.addExistingSubtaskToParent(createdIds[0]!, createdIds[1]!);

      // digestSubAgenda with both missing and present prototype-key IDs must never crash
      for (const protoKey of [...PROTO_KEYS, 'toLocaleString', 'isPrototypeOf']) {
        const res = await engine.digestSubAgenda(protoKey, new Date(2026, 11, 6, 10, 30));
        expect(res.parentTaskId).toBe(protoKey);
      }

      await engine.undo();
      await engine.redo();
      await engine.flush();

      const reloaded = await engine.reload();
      expect(reloaded.changed).toBe(false);
    }
  });

  it('never clobbers concurrent local mutations or fresher digestSubAgenda syncs during slow reload()', async () => {
    const r = rng(0x1520_0002);

    for (let trial = 0; trial < 25; trial++) {
      const repo = new FuzzMemoryRepository();
      let seq = 0;
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () => `race-${trial}-${++seq}`,
      });

      const parent = await engine.captureThought('Parent', new Date(2026, 11, 6, 11, 0));
      const sibling = await engine.captureThought('Sibling', new Date(2026, 11, 6, 11, 0));
      await engine.finishDump();
      await engine.acceptAllTriage();

      // For Case B (odd trials), externally modify sibling BEFORE reload() starts so reload()
      // genuinely sees changed=true and WOULD clobber parent's fresher digestSubAgenda sync if
      // digestSubAgenda forgot to bump mutationGeneration!
      if (trial % 2 === 1) {
        const editedSibling: TaskNode = {
          ...cloneTaskNode(sibling),
          title: `Sibling External ${trial}`,
        };
        repo.tasks.set(sibling.id, editedSibling);
        repo.files.set(repo.getTaskPath(sibling.id), serializeTaskMarkdown(editedSibling));
      }

      // Pause the first reload()'s loadTasks() midway to simulate a slow disk/Vault scan
      const origLoadTasks = repo.loadTasks.bind(repo);
      let releaseSlowLoad: (() => void) | null = null;
      let loadCount = 0;
      repo.loadTasks = async () => {
        loadCount++;
        const snapshot = await origLoadTasks();
        if (loadCount === 1) {
          await new Promise<void>((res) => {
            releaseSlowLoad = res;
          });
        }
        return snapshot;
      };

      const reloadPromise = engine.reload();
      while (!releaseSlowLoad) {
        await new Promise((res) => setTimeout(res, 1));
      }

      if (trial % 2 === 0) {
        // Case A: concurrent local mutation burst while reload() holds stale snapshot
        const burstCount = randInt(r, 1, 4);
        const created: TaskNode[] = [];
        for (let i = 0; i < burstCount; i++) {
          created.push(
            await engine.captureThought(`Concurrent ${i}`, new Date(2026, 11, 6, 11, 1 + i)),
          );
        }
        releaseSlowLoad();
        await reloadPromise;
        for (const t of created) {
          expect(engine.state.tasks[t.id]?.title).toBe(t.title);
        }
        expect(loadCount).toBeGreaterThanOrEqual(2);
      } else {
        // Case B: external edit lands on disk + digestSubAgenda syncs it (externalSyncOnly)
        // while slow reload() is still holding the pre-edit snapshot!
        const editedParent: TaskNode = {
          ...cloneTaskNode(parent),
          title: `Externally Edited ${trial}`,
          duration: 45,
          body: `# Externally Edited ${trial}\n\nFresh notes\n`,
        };
        const editedMd = serializeTaskMarkdown(editedParent);
        repo.tasks.set(parent.id, editedParent);
        repo.files.set(repo.getTaskPath(parent.id), editedMd);

        const digestRes = await engine.digestSubAgenda(parent.id, new Date(2026, 11, 6, 11, 10));
        expect(digestRes.externalSyncOnly).toBe(true);
        expect(engine.state.tasks[parent.id]?.duration).toBe(45);

        releaseSlowLoad();
        await reloadPromise;

        // Reload MUST NOT clobber the fresher 45m external sync back to stale 30m,
        // AND must pick up the sibling external edit!
        expect(loadCount).toBeGreaterThanOrEqual(2);
        expect(engine.state.tasks[parent.id]?.duration).toBe(45);
        expect(engine.state.tasks[parent.id]?.title).toBe(`Externally Edited ${trial}`);
        expect(engine.state.tasks[sibling.id]?.title).toBe(`Sibling External ${trial}`);
      }
    }
  });

  it('prevents history cache staleness when disabling, externally editing, and re-enabling recordAgendaHistory', async () => {
    const repo = new FuzzMemoryRepository();
    let seq = 0;
    const { engine } = await PersistentEngine.open(repo, {
      recordAgendaHistory: true,
      idGenerator: () => `hist-${++seq}`,
    });

    const t1 = await engine.captureThought('First', new Date(2026, 11, 6, 8, 0));
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.flush();
    expect(repo.history).toContain('First');

    // Disable history, externally append a line to agenda-history.md, then re-enable
    engine.setRecordAgendaHistory(false);
    const externalMarker = '- 2026-12-06 08:30 — Synced From Other Device';
    repo.history = `${repo.history ?? ''}\n${externalMarker}\n`;
    engine.setRecordAgendaHistory(true);

    await engine.setStatus(t1.id, 'done', undefined, new Date(2026, 11, 6, 8, 45));
    await engine.flush();

    expect(repo.history).toContain(externalMarker);
    expect(repo.history).toContain('First');
  });

  it('prevents loadFromLinkFile from adopting doomed undone files or overwriting managed task files via relative sourcePath', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-fuzz-linkfile-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      let seq = 0;
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: () => `2026-12-06-1200-lf0${++seq}-task`,
      });

      // Part 1: Relative sourcePath matching a managed task must NOT double-write via writeMarkdownFile or wipe parsedCache
      const parent = await engine.captureThought('Parent Plan', new Date(2026, 12 - 1, 6, 12, 0));
      await engine.updateTaskBody(parent.id, '# Parent Plan\n\n- [ ] Plain child from load\n');
      await engine.finishDump();
      await engine.acceptAllTriage();
      const parentFile = `${parent.id}.md`;
      const parentRaw = await readFile(join(tempDir, parentFile), 'utf8');

      let writeMdCalls = 0;
      const origWriteMd = repo.writeMarkdownFile.bind(repo);
      repo.writeMarkdownFile = async (p: string, c: string) => {
        writeMdCalls++;
        return origWriteMd(p, c);
      };

      const loadRes = await engine.loadFromLinkFile(
        parentRaw,
        'agenda',
        { sourcePath: parentFile, mode: 'append' },
        undefined,
        new Date(2026, 11, 6, 12, 5),
      );
      expect(loadRes.createdTaskIds?.length).toBe(1);
      expect(writeMdCalls).toBe(0);
      expect(await repo.hasUnchangedCachedFiles([parentFile])).toBe(true);

      // Part 2: Concurrent undo() deleting a newly created file while loadFromLinkFile runs must wait for deleteTask
      const doomed = await engine.captureThought('Doomed Thought', new Date(2026, 11, 6, 12, 10));
      const doomedFile = `${doomed.id}.md`;
      expect(existsSync(join(tempDir, doomedFile))).toBe(true);

      const origDelete = repo.deleteTask.bind(repo);
      repo.deleteTask = async (id: string) => {
        await new Promise((res) => setTimeout(res, 15));
        return origDelete(id);
      };

      const undoP = engine.undo();
      const loadP = engine.loadFromLinkFile(
        `# List\n- [ ] [[${doomed.id}]]\n`,
        'agenda',
        { mode: 'append' },
        undefined,
        new Date(2026, 11, 6, 12, 12),
      );
      const [, linkRes] = await Promise.all([undoP, loadP]);

      // The undone task file must NOT have been resurrected as an adopted pre-existing file
      expect(Object.keys(linkRes.adoptedTaskPaths ?? {})).not.toContain(doomed.id);

      // Part 3: Pre-existing semi-prepared note adoption -> Undo restores exact bytes -> reload -> Redo re-adopts in-place
      const semiContent = '# User Draft Note\n\nKeep every word of this!\n';
      await writeFile(join(tempDir, 'user-draft.md'), semiContent, 'utf8');

      const adoptRes = await engine.loadFromLinkFile(
        '# Sprint\n- [ ] [[user-draft]]\n',
        'agenda',
        { mode: 'append' },
        undefined,
        new Date(2026, 11, 6, 12, 20),
      );
      const adoptedId = adoptRes.taskIds[0]!;
      expect(adoptRes.adoptedTaskPaths?.[adoptedId]).toBeDefined();
      expect(await readFile(join(tempDir, 'user-draft.md'), 'utf8')).toContain('status: todo');

      await engine.undo();
      // Original user file MUST still exist with its exact pre-adoption content
      expect(existsSync(join(tempDir, 'user-draft.md'))).toBe(true);
      expect(await readFile(join(tempDir, 'user-draft.md'), 'utf8')).toBe(semiContent);

      await engine.reload();
      await engine.redo();
      expect(await readFile(join(tempDir, 'user-draft.md'), 'utf8')).toContain('status: todo');
      // No duplicate file created for the adopted note
      const mdFiles = (await readdir(tempDir)).filter((f) => f.includes('user-draft'));
      expect(mdFiles).toEqual(['user-draft.md']);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Fuzz: FsTaskRepository real-disk persistence, path-safety, scanner, and cache invariants (seeded)', () => {
  it('enforces flat-folder storage, exact disk round-trip, zero temp leftovers, cache isolation, and zero-echo caches across randomized disk sessions', async () => {
    const r = rng(0x1520_0003);
    const baseMs = new Date(2026, 11, 6, 13, 0, 0, 0).getTime();

    for (let session = 0; session < 6; session++) {
      const tempDir = await mkdtemp(join(tmpdir(), `sns-fuzz-fs-${session}-`));
      try {
        // Seed half the sessions with a legacy .stream-and-stones.json to fuzz migration
        if (session % 2 === 1) {
          await writeFile(
            join(tempDir, LEGACY_WORKSPACE_META_FILENAME),
            JSON.stringify({
              version: 1,
              phase: 'dump',
              nowOrder: [],
              triageQueue: [],
              laterOrder: [],
            }),
            'utf8',
          );
        }

        const repo = new FsTaskRepository(tempDir);
        let seq = 0;
        let minOffset = 0;
        const nextTime = (): Date => new Date(baseMs + ++minOffset * 60_000);

        const { engine } = await PersistentEngine.open(repo, {
          metaDebounceMs: session % 2 === 0 ? 0 : 10,
          metaMaxWaitMs: 30,
          recordAgendaHistory: session % 3 !== 0,
          idGenerator: () => `2026-12-06-1300-f${session}${String(++seq).padStart(2, '0')}-task`,
          nowFn: nextTime,
        });

        for (let step = 0; step < 30; step++) {
          const now = nextTime();
          const ids = Object.keys(engine.state.tasks);
          const managedIds = ids.filter((id) => !isExternalTask(engine.state.tasks[id]!));
          const op = randInt(r, 0, 14);

          if (op <= 2 || managedIds.length === 0) {
            await engine.captureThought(pick(r, HOSTILE_TITLES), now);
          } else if (op === 3 && engine.state.triageQueue.length > 0) {
            await engine.triageNext(pick(r, ['now', 'later'] as const));
          } else if (op === 4 && engine.state.triageQueue.length > 0) {
            await engine.acceptAllTriage();
          } else if (op === 5 && engine.state.nowOrder.length >= 2) {
            await engine.reorderNow(
              pick(r, engine.state.nowOrder),
              randInt(r, 0, engine.state.nowOrder.length - 1),
            );
          } else if (op === 6 && engine.state.nowOrder.length > 0) {
            await engine.deferNowToLater(pick(r, engine.state.nowOrder));
          } else if (op === 7 && engine.state.laterOrder.length > 0) {
            await engine.promoteLaterToNow(pick(r, engine.state.laterOrder));
          } else if (op === 8 && managedIds.length > 0) {
            await engine.stepTaskDuration(pick(r, managedIds), pick(r, ['up', 'down'] as const));
          } else if (op === 9 && managedIds.length > 0) {
            await engine.updateTaskTitle(pick(r, managedIds), pick(r, HOSTILE_TITLES));
          } else if (op === 10 && ids.length > 0) {
            const id = pick(r, ids);
            await engine.setStatus(
              id,
              engine.state.tasks[id]!.status === 'done' ? 'todo' : 'done',
              undefined,
              now,
            );
          } else if (op === 11) {
            await engine.addExternalNote(pick(r, EXTERNAL_PATHS), {
              placement: { target: 'now-after' },
            });
          } else if (op === 12 && managedIds.length > 0) {
            await engine.addSubtaskToParent(
              pick(r, managedIds),
              pick(r, HOSTILE_TITLES),
              {},
              now,
            );
          } else if (op === 13 && engine.canUndo) {
            await engine.undo();
          } else if (op === 14 && engine.canRedo) {
            await engine.redo();
          }
        }

        await engine.flush();

        // Invariant 1: Flat-folder rule — zero subdirectories, zero leftover .tmp-* files
        const dirEntries = await readdir(tempDir, { withFileTypes: true });
        expect(dirEntries.some((e) => e.isDirectory())).toBe(false);
        expect(dirEntries.some((e) => e.name.startsWith('.tmp-'))).toBe(false);
        // Legacy JSON migrated away once meta was saved
        if (existsSync(join(tempDir, WORKSPACE_META_FILENAME))) {
          expect(existsSync(join(tempDir, LEGACY_WORKSPACE_META_FILENAME))).toBe(false);
        }

        // Invariant 2: hasUnchangedCachedFiles reports true for all freshly persisted managed files + meta + history
        const managedFiles = Object.keys(engine.state.tasks)
          .filter((id) => !isExternalTask(engine.state.tasks[id]!))
          .map((id) => `${id}.md`);
        if (managedFiles.length > 0) {
          expect(await repo.hasUnchangedCachedFiles(managedFiles)).toBe(true);
        }
        if (existsSync(join(tempDir, WORKSPACE_META_FILENAME))) {
          expect(await repo.hasUnchangedCachedFiles([WORKSPACE_META_FILENAME])).toBe(true);
        }
        if (existsSync(join(tempDir, AGENDA_HISTORY_FILENAME))) {
          expect(await repo.hasUnchangedCachedFiles([AGENDA_HISTORY_FILENAME])).toBe(true);
        }

        // Invariant 3: loadTasks() returns isolated clones — mutating returned tasks must NOT poison parsedCache
        const loaded1 = await repo.loadTasks();
        expect(loaded1.warnings).toEqual([]);
        for (const t of loaded1.tasks) {
          t.title = 'MUTATED_IN_CALLER';
          t.links.push('poison-link');
        }
        const loaded2 = await repo.loadTasks();
        for (const t of loaded2.tasks) {
          expect(t.title).not.toBe('MUTATED_IN_CALLER');
          expect(t.links).not.toContain('poison-link');
        }

        // Invariant 4: Cold reopen with a brand-new FsTaskRepository produces exact state equality & 0 warnings
        const reopened = await PersistentEngine.open(new FsTaskRepository(tempDir));
        expect(reopened.warnings).toEqual([]);
        const expectedReconciled = reconcileEngineState(
          Object.values(engine.state.tasks).filter((t) => !isExternalTask(t)),
          extractWorkspaceMeta(engine.state),
        );
        assertStatesEqual(reopened.engine.state, expectedReconciled, `disk session=${session}`);
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    }
  });

  it('blocks path traversal and reserved-filename clobbering for hostile task IDs while honoring safely bound filenames', async () => {
    const outerDir = await mkdtemp(join(tmpdir(), 'sns-fuzz-safety-'));
    const rootDir = join(outerDir, 'workspace');
    await mkdir(rootDir, { recursive: true });
    try {
      const sentinelOutside = join(outerDir, 'outside-secret.md');
      const sentinelMeta = join(rootDir, WORKSPACE_META_FILENAME);
      const sentinelHistory = join(rootDir, AGENDA_HISTORY_FILENAME);
      const outsideBytes = '# DO NOT TOUCH OUTSIDE\n';
      const metaBytes = serializeWorkspaceMetaMarkdown({
        version: 1,
        phase: 'agenda',
        nowOrder: [],
        triageQueue: [],
        laterOrder: [],
      });
      const historyBytes = '---\ntype: "stream-and-stones-history"\nversion: 1\n---\n\n# History\n';

      await writeFile(sentinelOutside, outsideBytes, 'utf8');
      await writeFile(sentinelMeta, metaBytes, 'utf8');
      await writeFile(sentinelHistory, historyBytes, 'utf8');

      const repo = new FsTaskRepository(rootDir);
      const hostileIds = [
        '../outside-secret',
        '../../etc/passwd',
        'sub/nested-task',
        'sub\\nested-task',
        '.hidden-task',
        '..',
        '.',
        '',
        '   ',
        'stream-and-stones',
        'STREAM-AND-STONES',
        'agenda-history',
        'AGENDA-HISTORY',
        '.stream-and-stones',
        'bad\0null-id',
        '/abs-escape',
      ];

      for (const badId of hostileIds) {
        const fakeTask: TaskNode = {
          id: badId,
          title: 'Hostile',
          status: 'todo',
          anchored: false,
          duration: 30,
          links: [],
          body: '# Hostile\n',
        };
        await expect(repo.saveTask(fakeTask), `saveTask(${JSON.stringify(badId)})`).rejects.toThrow();
        await expect(repo.deleteTask(badId), `deleteTask(${JSON.stringify(badId)})`).rejects.toThrow();
      }

      // Verify zero collateral damage outside or to reserved files
      expect(await readFile(sentinelOutside, 'utf8')).toBe(outsideBytes);
      expect(await readFile(sentinelMeta, 'utf8')).toBe(metaBytes);
      expect(await readFile(sentinelHistory, 'utf8')).toBe(historyBytes);

      // Legitimate pre-existing safe filename containing an unusual frontmatter ID must still load, save, and delete safely inside rootDir
      const safeFile = join(rootDir, 'custom-wrapper.md');
      const wrappedTask: TaskNode = {
        id: 'stream-and-stones',
        title: 'Wrapped note',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: [],
        body: '# Wrapped note\n',
      };
      await writeFile(safeFile, serializeTaskMarkdown(wrappedTask), 'utf8');

      const loaded = await repo.loadTasks();
      expect(loaded.tasks.map((t) => t.id)).toContain('stream-and-stones');
      await repo.saveTask({ ...wrappedTask, duration: 20 });
      expect(await readFile(sentinelMeta, 'utf8')).toBe(metaBytes);
      expect(await readFile(safeFile, 'utf8')).toContain('duration: 20');
      await repo.deleteTask('stream-and-stones');
      expect(existsSync(safeFile)).toBe(false);
      expect(await readFile(sentinelMeta, 'utf8')).toBe(metaBytes);
    } finally {
      await rm(outerDir, { recursive: true, force: true });
    }
  });

  it('recovers from directory/file collisions in readMarkdownFile and keeps writeMarkdownFile caches coherent', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-fuzz-readwrite-'));
    try {
      const repo = new FsTaskRepository(tempDir);

      // Create colliding directories + .md files of the same stem (e.g., notes/ + notes.md)
      const stems = ['notes', 'projects', 'alpha', 'café'];
      for (const stem of stems) {
        await mkdir(join(tempDir, stem), { recursive: true });
        await writeFile(join(tempDir, `${stem}.md`), `# ${stem}\n`, 'utf8');
        // Also nested collision inside stem/
        await mkdir(join(tempDir, stem, 'sub'), { recursive: true });
        await writeFile(join(tempDir, stem, 'sub.md'), `# ${stem}/sub\n`, 'utf8');
      }

      // Also create a regular file named `blocker` so `blocker/note` triggers ENOTDIR on fromPath candidate
      await writeFile(join(tempDir, 'blocker'), 'not a dir', 'utf8');
      await mkdir(join(tempDir, 'subA'), { recursive: true });
      await writeFile(join(tempDir, 'subA', 'target.md'), '# Found in subA\n', 'utf8');
      await writeFile(join(tempDir, 'target.md'), '# Found in root\n', 'utf8');

      // readMarkdownFile('notes') must fall through EISDIR on `notes/` and read `notes.md`
      for (const stem of stems) {
        const res = await repo.readMarkdownFile(stem);
        expect(res.content).toBe(`# ${stem}\n`);
        const nested = await repo.readMarkdownFile('sub', join(tempDir, `${stem}/dummy.md`));
        expect(nested.content).toBe(`# ${stem}/sub\n`);
      }

      // ENOTDIR from a file-as-dir prefix must fall through cleanly
      await expect(repo.readMarkdownFile('blocker/nope')).rejects.toThrow();

      // writeMarkdownFile cache coherence across workspace meta, history, exports, and meta-typed files
      const metaMd = serializeWorkspaceMetaMarkdown({
        version: 1,
        phase: 'agenda',
        nowOrder: [],
        triageQueue: [],
        laterOrder: [],
      });
      await repo.writeMarkdownFile(WORKSPACE_META_FILENAME, metaMd);
      expect(await repo.hasUnchangedCachedFiles([WORKSPACE_META_FILENAME])).toBe(true);

      const historyMd = '---\ntype: "stream-and-stones-history"\nversion: 1\n---\n\n# History\n';
      await repo.writeMarkdownFile(AGENDA_HISTORY_FILENAME, historyMd);
      expect(await repo.hasUnchangedCachedFiles([AGENDA_HISTORY_FILENAME])).toBe(true);

      await repo.writeMarkdownFile('backup-meta.md', metaMd);
      expect(await repo.hasUnchangedCachedFiles(['backup-meta.md'])).toBe(true);
      const afterMetaBackup = await repo.loadTasks();
      expect(afterMetaBackup.warnings.some((w) => w.includes('backup-meta.md'))).toBe(false);

      // NFC/NFD Unicode watch-key normalization for absolute & relative paths
      const nfcName = 'caf\u00e9-task.md';
      const nfdName = 'cafe\u0301-task.md';
      const task: TaskNode = {
        id: 'caf\u00e9-task',
        title: 'Café Task',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: [],
        body: '# Café Task\n',
      };
      await repo.saveTask(task);
      expect(await repo.hasUnchangedCachedFiles([nfcName])).toBe(true);
      expect(await repo.hasUnchangedCachedFiles([nfdName])).toBe(true);
      expect(await repo.hasUnchangedCachedFiles([join(tempDir, nfdName)])).toBe(true);

      // bindTaskFilePath must expand ~ consistently with isManagedMarkdownPath
      const home = homedir();
      if (tempDir.startsWith(home)) {
        const tildePath = `~${tempDir.slice(home.length)}/custom-tilde.md`;
        expect(repo.isManagedMarkdownPath(tildePath)).toBe(true);
        repo.bindTaskFilePath('tilde-id', tildePath);
        expect(repo.getTaskFilePath('tilde-id')).toBe(join(tempDir, 'custom-tilde.md'));
      }
      // Always test relative vs absolute bindTaskFilePath parity
      repo.bindTaskFilePath('rel-id', './rel-bound.md');
      expect(repo.getTaskFilePath('rel-id')).toBe(join(tempDir, 'rel-bound.md'));
      repo.bindTaskFilePath('abs-id', join(tempDir, 'abs-bound.md'));
      expect(repo.getTaskFilePath('abs-id')).toBe(join(tempDir, 'abs-bound.md'));
      // Out-of-root bind must be ignored
      repo.bindTaskFilePath('escape-id', '../outside.md');
      expect(repo.getTaskFilePath('escape-id')).toBe(join(tempDir, 'escape-id.md'));
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('sanitizes hostile scanner options and enforces exclusion/duplicate/atomicity invariants across randomized directory trees', async () => {
    const r = rng(0x1520_0004);
    const tempDir = await mkdtemp(join(tmpdir(), 'sns-fuzz-scan-'));
    try {
      const repo = new FsTaskRepository(tempDir);

      // Build a randomized nested directory tree with skipped folders, dotfiles, and valid .md files
      const dirs = [
        '',
        'notes',
        'notes/sub',
        'notes/sub/deep',
        'exports',
        '.hidden',
        'node_modules/pkg',
        'dist',
        'build',
        'coverage',
      ];
      for (const d of dirs) {
        if (d) await mkdir(join(tempDir, d), { recursive: true });
      }

      const expectedDiscoverable = new Set<string>();
      for (let i = 0; i < 24; i++) {
        const d = pick(r, dirs);
        const name = i % 7 === 0 ? `.dot-${i}.md` : `doc-${i}.md`;
        const full = d ? join(tempDir, d, name) : join(tempDir, name);
        await writeFile(full, `# Doc ${i}\n`, 'utf8');
        const isSkippedDir =
          d.startsWith('.') ||
          d.startsWith('node_modules') ||
          d === 'dist' ||
          d === 'build' ||
          d === 'coverage';
        if (!isSkippedDir && !name.startsWith('.')) {
          expectedDiscoverable.add(d ? `${d}/${name}` : name);
        }
      }
      // Reserved internal files at root must never appear in scanner output
      await writeFile(join(tempDir, WORKSPACE_META_FILENAME), '# Meta\n', 'utf8');
      await writeFile(join(tempDir, AGENDA_HISTORY_FILENAME), '# History\n', 'utf8');

      // Normal full scan matches exact oracle
      const fullScan = await repo.listMarkdownFilesWithMeta({ maxDepth: 5, maxEntries: 500, maxDirs: 100 });
      expect(new Set(fullScan.map((c) => c.name))).toEqual(expectedDiscoverable);

      // Hostile options (NaN, negative, 0, Infinity, fractional) must never crash, hang, or violate bounds
      const hostileScanOptions = [
        { maxDepth: Number.NaN, maxEntries: Number.NaN, maxDirs: Number.NaN },
        { maxDepth: -3, maxEntries: 0, maxDirs: 10 },
        { maxDepth: 2, maxEntries: -5, maxDirs: 10 },
        { maxDepth: 2, maxEntries: 10, maxDirs: 0 },
        { maxDepth: Number.POSITIVE_INFINITY, maxEntries: Number.POSITIVE_INFINITY, maxDirs: Number.POSITIVE_INFINITY },
        { maxDepth: 1.7, maxEntries: 3.9, maxDirs: 2.2 },
      ];

      for (const opts of hostileScanOptions) {
        const res = await repo.listMarkdownFilesWithMeta(opts);
        // Never leak hidden/skipped/reserved files
        for (const item of res) {
          expect(item.name.toLowerCase()).not.toBe(WORKSPACE_META_FILENAME);
          expect(item.name.toLowerCase()).not.toBe(AGENDA_HISTORY_FILENAME);
          expect(item.name.split('/').some((seg) => seg.startsWith('.'))).toBe(false);
          expect(item.name.startsWith('node_modules/')).toBe(false);
          expect(item.name.startsWith('dist/')).toBe(false);
          expect(item.name.startsWith('build/')).toBe(false);
          expect(item.name.startsWith('coverage/')).toBe(false);
          expect(Number.isFinite(item.mtimeMs)).toBe(true);
        }
        if (Number.isFinite(opts.maxEntries) && opts.maxEntries <= 0) {
          expect(res).toEqual([]);
        }
        if (Number.isFinite(opts.maxDirs) && opts.maxDirs <= 0) {
          expect(res).toEqual([]);
        }
        if (Number.isFinite(opts.maxEntries) && opts.maxEntries > 0) {
          expect(res.length).toBeLessThanOrEqual(Math.floor(opts.maxEntries));
        }
      }

      // NaN limits must fall back to safe defaults (discovering the files, not silently returning [])
      const nanScan = await repo.listMarkdownFilesWithMeta({
        maxDepth: Number.NaN,
        maxEntries: Number.NaN,
        maxDirs: Number.NaN,
      });
      expect(new Set(nanScan.map((c) => c.name))).toEqual(expectedDiscoverable);

      // Duplicate task IDs: canonical filename MUST always win regardless of alphabetical sort order
      const dupDir = await mkdtemp(join(tmpdir(), 'sns-fuzz-dup-'));
      try {
        const dupRepo = new FsTaskRepository(dupDir);
        const id = 'm-canonical-id';
        const mkTask = (title: string): string =>
          serializeTaskMarkdown({
            id,
            title,
            status: 'todo',
            anchored: false,
            duration: 15,
            links: [],
            body: `# ${title}\n`,
          });
        await writeFile(join(dupDir, 'a-before.md'), mkTask('Alpha Copy'), 'utf8');
        await writeFile(join(dupDir, 'b-before.md'), mkTask('Beta Copy'), 'utf8');
        await writeFile(join(dupDir, `${id}.md`), mkTask('Canonical Winner'), 'utf8');
        await writeFile(join(dupDir, 'z-after.md'), mkTask('Zeta Copy'), 'utf8');

        const dupLoaded = await dupRepo.loadTasks();
        expect(dupLoaded.tasks).toHaveLength(1);
        expect(dupLoaded.tasks[0]?.title).toBe('Canonical Winner');
        expect(dupLoaded.warnings).toHaveLength(3);
        expect(dupRepo.getTaskFilePath(id)).toBe(join(dupDir, `${id}.md`));

        // IO-error atomicity: if unlink fails (target is a directory), deleteTask must reject
        // WITHOUT corrupting recentSelfDeletes or idToFilename/parsedCache
        const dirAsTaskId = 'dir-collision-task';
        await mkdir(join(dupDir, `${dirAsTaskId}.md`));
        await expect(dupRepo.deleteTask(dirAsTaskId)).rejects.toThrow();
        expect(dupRepo.consumeRecentSelfDelete(`${dirAsTaskId}.md`)).toBe(false);
      } finally {
        await rm(dupDir, { recursive: true, force: true });
      }

      // Relative rootDir path normalization consistency
      const relRoot = relative(process.cwd(), tempDir);
      const relRepo = new FsTaskRepository(relRoot);
      const tRel: TaskNode = {
        id: 'rel-norm-task',
        title: 'Relative Norm',
        status: 'todo',
        anchored: false,
        duration: 20,
        links: [],
        body: '# Relative Norm\n',
      };
      await relRepo.saveTask(tRel);
      expect(
        await relRepo.hasUnchangedCachedFiles([
          'rel-norm-task.md',
          './rel-norm-task.md',
          relRepo.getTaskFilePath('rel-norm-task'),
          resolve(tempDir, 'rel-norm-task.md'),
        ]),
      ).toBe(true);

      // listDirectoryEntries strips trailing slashes from relativePrefix and handles null bytes safely
      const prefixed = await repo.listDirectoryEntries(join(tempDir, 'notes'), 'notes///');
      for (const entry of prefixed) {
        expect(entry.path.includes('//')).toBe(false);
        expect(entry.path.startsWith('notes/')).toBe(true);
      }
      expect(await repo.listDirectoryEntries('bad\0dir')).toEqual([]);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('keeps writeQueue healthy under unawaited rapid UI bursts and transient IO failures', async () => {
    const r = rng(0x1520_0005);
    const repo = new FuzzMemoryRepository(() => (r() < 0.4 ? 1 : 0));
    let failRemaining = 3;
    const origSaveTask = repo.saveTask.bind(repo);
    repo.saveTask = async (task) => {
      if (failRemaining > 0) {
        failRemaining--;
        throw new Error('Simulated transient disk failure');
      }
      return origSaveTask(task);
    };

    let seq = 0;
    const { engine } = await PersistentEngine.open(repo, {
      metaDebounceMs: 10,
      metaMaxWaitMs: 30,
      idGenerator: () => `burst-${++seq}`,
    });

    // Fire unawaited burst including transient failures (must never poison writeQueue)
    const burstPromises: Array<Promise<unknown>> = [];
    for (let i = 0; i < 6; i++) {
      burstPromises.push(engine.captureThought(`Burst ${i}`, new Date(2026, 11, 6, 14, i)));
    }
    const settled = await Promise.allSettled(burstPromises);
    expect(settled.filter((s) => s.status === 'rejected').length).toBe(3);

    // Subsequent unawaited ordering/task burst after IO recovers must settle and persist cleanly
    const recoveryPromises = [
      engine.finishDump(),
      engine.acceptAllTriage(),
      engine.captureThought('Recovered Task', new Date(2026, 11, 6, 14, 20)),
      engine.setPhase('agenda'),
    ];
    await Promise.all(recoveryPromises);
    await engine.flush();

    expect(repo.tasks.has('burst-7')).toBe(true);
    expect(repo.meta?.phase).toBe('agenda');
  });
});
