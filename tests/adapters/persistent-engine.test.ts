import { describe, expect, it } from 'vitest';
import * as adaptersBarrel from '../../src/adapters/index.js';
import {
  PersistentEngine,
  type OpenPersistentEngineResult,
  type ReloadPersistentEngineResult,
} from '../../src/adapters/persistent-engine.js';
import {
  CoreStateMachine,
  formatTimeline,
  type LoadTasksResult,
  type TaskNode,
  type TaskRepository,
  type WorkspaceMeta,
} from '../../src/core/index.js';

class InMemoryTaskRepository implements TaskRepository {
  readonly tasks = new Map<string, TaskNode>();
  meta: WorkspaceMeta | null = null;
  readonly saveTaskCalls: TaskNode[] = [];
  readonly deleteTaskCalls: string[] = [];
  readonly saveMetaCalls: WorkspaceMeta[] = [];
  warningsToReturn: string[] = [];
  hasDeleteTaskMethod = true;

  constructor(initialTasks: TaskNode[] = [], initialMeta: WorkspaceMeta | null = null) {
    for (const t of initialTasks) {
      this.tasks.set(t.id, { ...t, links: [...t.links] });
    }
    this.meta = initialMeta
      ? {
          ...initialMeta,
          nowOrder: [...initialMeta.nowOrder],
          triageQueue: [...initialMeta.triageQueue],
          laterOrder: [...initialMeta.laterOrder],
        }
      : null;
  }

  async loadTasks(): Promise<LoadTasksResult> {
    return {
      tasks: Array.from(this.tasks.values()).map((t) => ({ ...t, links: [...t.links] })),
      warnings: [...this.warningsToReturn],
    };
  }

  async saveTask(task: TaskNode): Promise<void> {
    const copy = { ...task, links: [...task.links] };
    this.saveTaskCalls.push(copy);
    this.tasks.set(task.id, copy);
  }

  async deleteTask(taskId: string): Promise<void> {
    if (!this.hasDeleteTaskMethod) {
      return;
    }
    this.deleteTaskCalls.push(taskId);
    this.tasks.delete(taskId);
  }

  async loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
    return this.meta
      ? {
          ...this.meta,
          nowOrder: [...this.meta.nowOrder],
          triageQueue: [...this.meta.triageQueue],
          laterOrder: [...this.meta.laterOrder],
        }
      : null;
  }

  async saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
    const copy = {
      ...meta,
      nowOrder: [...meta.nowOrder],
      triageQueue: [...meta.triageQueue],
      laterOrder: [...meta.laterOrder],
    };
    this.saveMetaCalls.push(copy);
    this.meta = copy;
  }
}

function sampleTask(
  id: string,
  title: string,
  overrides: Partial<TaskNode> = {},
): TaskNode {
  return {
    id,
    title,
    status: 'todo',
    anchored: false,
    duration: 30,
    links: [],
    body: '',
    ...overrides,
  };
}

function fixedNow(): Date {
  return new Date(2026, 10, 29, 9, 0, 0, 0);
}

describe('PersistentEngine — in-memory repository lifecycle & mutations', () => {
  it('re-exports PersistentEngine and adapters from src/adapters/index.js with barrel parity', () => {
    expect(adaptersBarrel.PersistentEngine).toBe(PersistentEngine);
    expect(typeof adaptersBarrel.FsTaskRepository).toBe('function');
    expect(typeof adaptersBarrel.detectObsidianVaultRoot).toBe('function');
    expect(adaptersBarrel.WORKSPACE_META_FILENAME).toBe('stream-and-stones.md');
    expect(adaptersBarrel.LEGACY_WORKSPACE_META_FILENAME).toBe('.stream-and-stones.json');
  });

  it('opens cleanly on an empty repository with default dump phase and zero warnings', async () => {
    const repo = new InMemoryTaskRepository();
    const result: OpenPersistentEngineResult = await PersistentEngine.open(repo);

    expect(result.engine).toBeInstanceOf(PersistentEngine);
    expect(result.warnings).toEqual([]);
    expect(result.engine.state.phase).toBe('dump');
    expect(result.engine.state.triageQueue).toEqual([]);
    expect(result.engine.state.nowOrder).toEqual([]);
    expect(result.engine.state.laterOrder).toEqual([]);
    expect(result.engine.canUndo).toBe(false);
    expect(result.engine.canRedo).toBe(false);
  });

  it('opens on an existing populated repository and reconciles tasks and workspace meta', async () => {
    const t1 = sampleTask('t1', 'Task 1');
    const t2 = sampleTask('t2', 'Task 2');
    const meta: WorkspaceMeta = {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: ['t2'],
    };
    const repo = new InMemoryTaskRepository([t1, t2], meta);
    repo.warningsToReturn = ['Notice: 1 file had trailing whitespace'];

    const result = await PersistentEngine.open(repo);
    expect(result.warnings).toEqual(['Notice: 1 file had trailing whitespace']);
    expect(result.engine.state.phase).toBe('agenda');
    expect(result.engine.state.nowOrder).toEqual(['t1']);
    expect(result.engine.state.laterOrder).toEqual(['t2']);
    expect(result.engine.state.tasks['t1'].title).toBe('Task 1');
    expect(result.engine.state.tasks['t2'].title).toBe('Task 2');
  });

  it('propagates options (nowFn, timeZone, defaultDurationMinutes) and supports setters', async () => {
    const repo = new InMemoryTaskRepository();
    let idCounter = 0;
    const { engine } = await PersistentEngine.open(repo, {
      nowFn: fixedNow,
      idGenerator: (title) => `custom-${++idCounter}-${title.toLowerCase()}`,
      timeZone: 'Europe/Budapest',
      defaultDurationMinutes: 45,
    });

    expect(engine.timeZone).toBe('Europe/Budapest');
    expect(engine.timeOptions.timeZone).toBe('Europe/Budapest');
    expect(engine.defaultDurationMinutes).toBe(45);

    engine.setTimeZone('UTC');
    expect(engine.timeZone).toBe('UTC');

    engine.setDefaultDurationMinutes(60);
    expect(engine.defaultDurationMinutes).toBe(60);

    const task = await engine.captureThought('Hello World');
    expect(task.id).toBe('custom-1-hello world');
    expect(task.duration).toBe(60);
  });

  it('exposes underlying machine and calculates timeline slots', async () => {
    const t1 = sampleTask('t1', 'Stone meeting', {
      anchored: true,
      due: '2026-11-29T10:00:00',
      duration: 30,
    });
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    expect(engine.machine).toBeInstanceOf(CoreStateMachine);
    const slots = engine.getTimeline(fixedNow());
    expect(slots.length).toBeGreaterThan(0);
    const formatted = formatTimeline(slots);
    expect(formatted).toContain('Stone meeting');
  });

  it('persists metadata immediately when metaDebounceMs is 0', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { metaDebounceMs: 0 });

    await engine.setPhase('triage');
    expect(repo.saveMetaCalls.length).toBeGreaterThan(0);
    expect(repo.meta?.phase).toBe('triage');
  });

  it('coalesces rapid meta writes when metaDebounceMs > 0 and flushes on demand', async () => {
    const t1 = sampleTask('t1', 'Task 1');
    const t2 = sampleTask('t2', 'Task 2');
    const repo = new InMemoryTaskRepository([t1, t2], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1', 't2'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { metaDebounceMs: 50 });

    const initialCalls = repo.saveMetaCalls.length;
    // Rapid reorders
    await engine.reorderNow('t2', 0);
    await engine.reorderNow('t1', 0);

    // Should not have executed two immediate writes yet
    await engine.flush();
    expect(repo.meta?.nowOrder).toEqual(['t1', 't2']);
    expect(repo.saveMetaCalls.length).toBeGreaterThan(initialCalls);
  });

  it('captures thoughts, notifies onMutated, and writes task and meta to repository', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    let notifiedTitle = '';
    const task = await engine.captureThought('Write specs', fixedNow(), (t) => {
      notifiedTitle = t.title;
    });

    expect(task.title).toBe('Write specs');
    expect(engine.state.triageQueue).toContain(task.id);
    expect(repo.tasks.has(task.id)).toBe(true);
    expect(repo.meta?.triageQueue).toContain(task.id);
    expect(notifiedTitle).toBe('Write specs');
  });

  it('finishes dump phase and transitions to triage or agenda', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const t = await engine.captureThought('Test task');
    expect(engine.state.phase).toBe('dump');

    await engine.finishDump();
    expect(engine.state.phase).toBe('triage');
    expect(repo.meta?.phase).toBe('triage');
  });

  it('supports triageNext for now and later, popping triageQueue', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const t1 = await engine.captureThought('Task 1');
    const t2 = await engine.captureThought('Task 2');
    await engine.setPhase('triage');

    await engine.triageNext('now');
    expect(engine.state.nowOrder).toEqual([t1.id]);
    expect(engine.state.triageQueue).toEqual([t2.id]);

    await engine.triageNext('later');
    expect(engine.state.laterOrder).toEqual([t2.id]);
    expect(engine.state.triageQueue).toEqual([]);
    expect(engine.state.phase).toBe('agenda');
    expect(repo.meta?.phase).toBe('agenda');
  });

  it('accepts all remaining triage cards into nowOrder', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const t1 = await engine.captureThought('Task 1');
    const t2 = await engine.captureThought('Task 2');
    await engine.setPhase('triage');

    await engine.acceptAllTriage();
    expect(engine.state.triageQueue).toEqual([]);
    expect(engine.state.nowOrder).toEqual([t1.id, t2.id]);
    expect(engine.state.phase).toBe('agenda');
  });

  it('handles insertThought and appendThought with placement options', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const first = await engine.captureThought('First', fixedNow());
    await engine.setPhase('agenda');
    await engine.acceptAllTriage();

    const topTask = await engine.insertThought(
      'Top task',
      { target: 'now-after', beforeTaskId: first.id },
      fixedNow(),
    );
    const bottomTask = await engine.insertThought(
      'Bottom task',
      { target: 'now-after', afterTaskId: first.id },
      fixedNow(),
    );
    const afterTask = await engine.insertThought(
      'After task',
      { target: 'now-after', afterTaskId: topTask.id },
      fixedNow(),
    );
    const appendedTask = await engine.appendThought(
      'Appended task',
      fixedNow(),
      { target: 'now-after', afterTaskId: bottomTask.id },
    );

    expect(engine.state.nowOrder).toEqual([
      topTask.id,
      afterTask.id,
      first.id,
      bottomTask.id,
      appendedTask.id,
    ]);
  });

  it('readds existing tasks and moves between now and later buckets', async () => {
    const t1 = sampleTask('t1', 'Existing task');
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: [],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo);

    await engine.readdExistingTask('t1', { target: 'now-after' });
    expect(engine.state.nowOrder).toEqual(['t1']);

    await engine.deferNowToLater('t1');
    expect(engine.state.nowOrder).toEqual([]);
    expect(engine.state.laterOrder).toEqual(['t1']);

    await engine.promoteLaterToNow('t1');
    expect(engine.state.nowOrder).toEqual(['t1']);
    expect(engine.state.laterOrder).toEqual([]);
  });

  it('steps task duration and updates repository', async () => {
    const t1 = sampleTask('t1', 'Task 1', { duration: 30 });
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo);

    await engine.stepTaskDuration('t1', 'up');
    expect(engine.state.tasks['t1'].duration).toBe(45);
    expect(repo.tasks.get('t1')?.duration).toBe(45);

    await engine.stepTaskDuration('t1', 'down');
    expect(engine.state.tasks['t1'].duration).toBe(30);
    expect(repo.tasks.get('t1')?.duration).toBe(30);
  });

  it('sets anchored and anchors task at current position', async () => {
    const t1 = sampleTask('t1', 'Meeting');
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    await engine.setAnchored('t1', true, '2026-11-29T14:00:00');
    expect(engine.state.tasks['t1'].anchored).toBe(true);
    expect(engine.state.tasks['t1'].due).toBe('2026-11-29T14:00:00');
    expect(repo.tasks.get('t1')?.anchored).toBe(true);

    await engine.setAnchored('t1', false);
    expect(engine.state.tasks['t1'].anchored).toBe(false);

    await engine.anchorAtCurrentPosition('t1', fixedNow());
    expect(engine.state.tasks['t1'].anchored).toBe(true);
    expect(engine.state.tasks['t1'].due).toBe('2026-11-29T09:00:00');
  });

  it('materializes ghost gap into a new task', async () => {
    const t1 = sampleTask('t1', 'After meeting', {
      anchored: true,
      due: '2026-11-29T10:00:00',
      duration: 30,
    });
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const timeline = engine.getTimeline(fixedNow());
    const ghost = timeline.find((s) => s.kind === 'ghost');
    expect(ghost).toBeDefined();

    const materialized = await engine.materializeGhost(
      ghost as any,
      'Gap filler',
      fixedNow(),
    );
    expect(materialized.title).toBe('Gap filler');
    expect(engine.state.nowOrder).toContain(materialized.id);
    expect(repo.tasks.has(materialized.id)).toBe(true);
  });

  it('manages subtasks on parent: addSubtaskToParent, addExistingSubtaskToParent, reorderSubtaskInParent', async () => {
    const parent = sampleTask('p1', 'Parent project');
    const childExisting = sampleTask('c1', 'Existing child');
    const repo = new InMemoryTaskRepository([parent, childExisting], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['p1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    // Add new child
    const newChild = await engine.addSubtaskToParent('p1', 'New child task', fixedNow());
    expect(engine.state.tasks['p1'].links).toContain(newChild.id);
    expect(repo.tasks.get('p1')?.links).toContain(newChild.id);
    expect(repo.tasks.has(newChild.id)).toBe(true);

    // Link existing child
    await engine.addExistingSubtaskToParent('p1', 'c1');
    expect(engine.state.tasks['p1'].links).toEqual([newChild.id, 'c1']);
    expect(repo.tasks.get('p1')?.links).toEqual([newChild.id, 'c1']);

    // Reorder children
    await engine.reorderSubtaskInParent('p1', 'c1', -1);
    expect(engine.state.tasks['p1'].links).toEqual(['c1', newChild.id]);
    expect(repo.tasks.get('p1')?.links).toEqual(['c1', newChild.id]);
  });

  it('digests sub-agenda items into child tasks', async () => {
    const parent = sampleTask('p1', 'Project', {
      body: 'Introduction\n- [ ] First item\n- [ ] Second item\nNotes',
    });
    const repo = new InMemoryTaskRepository([parent], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['p1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const result = await engine.digestSubAgenda('p1', fixedNow());
    expect(result.createdTaskIds.length).toBe(2);
    expect(engine.state.tasks['p1'].links.length).toBe(2);
    expect(repo.tasks.has(result.createdTaskIds[0])).toBe(true);
    expect(repo.tasks.has(result.createdTaskIds[1])).toBe(true);
  });

  it('updates task title and task body in repository', async () => {
    const t1 = sampleTask('t1', 'Old title', { body: 'Old body' });
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo);

    await engine.updateTaskTitle('t1', 'New title');
    expect(engine.state.tasks['t1'].title).toBe('New title');
    expect(repo.tasks.get('t1')?.title).toBe('New title');

    await engine.updateTaskBody('t1', 'New markdown body');
    expect(engine.state.tasks['t1'].body).toBe('New markdown body');
    expect(repo.tasks.get('t1')?.body).toBe('New markdown body');
  });

  it('marks task done, keeps in nowOrder (C001) but prunes from laterOrder', async () => {
    const t1 = sampleTask('t1', 'Agenda task');
    const t2 = sampleTask('t2', 'Later task');
    const repo = new InMemoryTaskRepository([t1, t2], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: ['t2'],
    });
    const { engine } = await PersistentEngine.open(repo);

    await engine.setStatus('t1', 'done');
    expect(engine.state.tasks['t1'].status).toBe('done');
    expect(engine.state.nowOrder).toEqual(['t1']);
    expect(repo.tasks.get('t1')?.status).toBe('done');

    await engine.setStatus('t2', 'done');
    expect(engine.state.tasks['t2'].status).toBe('done');
    expect(engine.state.laterOrder).toEqual([]);
    expect(repo.tasks.get('t2')?.status).toBe('done');
  });

  it('clears completed tasks from agenda and removes tasks without deleting files', async () => {
    const t1 = sampleTask('t1', 'Done task', { status: 'done' });
    const t2 = sampleTask('t2', 'Active task', { status: 'todo' });
    const repo = new InMemoryTaskRepository([t1, t2], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1', 't2'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo);

    await engine.clearDoneFromAgenda();
    expect(engine.state.nowOrder).toEqual(['t2']);
    expect(repo.tasks.has('t1')).toBe(true);

    await engine.removeFromAgenda('t2');
    expect(engine.state.nowOrder).toEqual([]);
    expect(repo.tasks.has('t2')).toBe(true);
  });

  it('creates agenda snapshot and replaces agenda', async () => {
    const t1 = sampleTask('t1', 'Task 1');
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const snapshot = await engine.createAgendaSnapshot(fixedNow());
    expect(snapshot).toContain('agenda-2026-11-29');

    await engine.replaceAgenda([]);
    expect(engine.state.nowOrder).toEqual([]);
  });

  it('loads task IDs and link list files into phase', async () => {
    const t1 = sampleTask('t1', 'Task 1');
    const t2 = sampleTask('t2', 'Task 2');
    const repo = new InMemoryTaskRepository([t1, t2], {
      version: 1,
      phase: 'agenda',
      nowOrder: [],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo);

    await engine.loadTaskIdsIntoPhase(['t1', 't2'], 'now');
    expect(engine.state.nowOrder).toEqual(['t1', 't2']);

    const markdownInput = '# Tasks\n- [[t1]]\n- [[t2]]';
    await engine.loadFromLinkFile(markdownInput, 'triage', { mode: 'replace' });
    expect(engine.state.triageQueue).toEqual(['t1', 't2']);
  });

  it('synchronizes Undo and Redo back to the repository', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    const task = await engine.captureThought('Undoable task');
    expect(repo.tasks.has(task.id)).toBe(true);
    expect(engine.canUndo).toBe(true);

    // Undo should delete the added task from storage
    await engine.undo();
    expect(repo.tasks.has(task.id)).toBe(false);
    expect(repo.deleteTaskCalls).toContain(task.id);
    expect(engine.state.triageQueue).toEqual([]);
    expect(engine.canRedo).toBe(true);

    // Redo should restore the task
    await engine.redo();
    expect(repo.tasks.has(task.id)).toBe(true);
    expect(engine.state.triageQueue).toEqual([task.id]);
  });

  it('handles undo safely when repository lacks deleteTask method', async () => {
    const repo = new InMemoryTaskRepository();
    repo.hasDeleteTaskMethod = false;
    delete (repo as any).deleteTask;

    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });
    const task = await engine.captureThought('No delete method');
    expect(engine.canUndo).toBe(true);

    await expect(engine.undo()).resolves.toBeDefined();
    expect(engine.state.triageQueue).toEqual([]);
  });

  it('reloads external changes and reports whether state changed', async () => {
    const t1 = sampleTask('t1', 'Original title');
    const repo = new InMemoryTaskRepository([t1], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo);

    // Reload with no changes
    let reloadResult: ReloadPersistentEngineResult = await engine.reload();
    expect(reloadResult.changed).toBe(false);

    // Externally modify a task in the repo
    repo.tasks.set('t1', sampleTask('t1', 'Modified externally'));
    reloadResult = await engine.reload();
    expect(reloadResult.changed).toBe(true);
    expect(engine.state.tasks['t1'].title).toBe('Modified externally');

    // Externally modify workspace meta
    repo.meta = {
      version: 1,
      phase: 'dump',
      nowOrder: [],
      triageQueue: ['t1'],
      laterOrder: [],
    };
    reloadResult = await engine.reload();
    expect(reloadResult.changed).toBe(true);
    expect(engine.state.phase).toBe('dump');
    expect(engine.state.triageQueue).toEqual(['t1']);
  });

  it('guards prototype-key IDs in digestSubAgenda and hostile debounce timeouts (152)', async () => {
    const repo = new InMemoryTaskRepository();
    const { engine } = await PersistentEngine.open(repo, {
      metaDebounceMs: Number.NaN,
      metaMaxWaitMs: Number.POSITIVE_INFINITY,
    });

    for (const protoId of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
      const res = await engine.digestSubAgenda(protoId, fixedNow());
      expect(res.changed).toBe(false);
      expect(res.taskIds).toEqual([]);
    }
  });

  it('invalidates historyCache when toggling recordAgendaHistory off and back on (152)', async () => {
    let historyStore: string | null = null;
    const repo = new InMemoryTaskRepository();
    (repo as TaskRepository).loadAgendaHistory = async () => historyStore;
    (repo as TaskRepository).saveAgendaHistory = async (md: string) => {
      historyStore = md;
    };

    const { engine } = await PersistentEngine.open(repo, {
      recordAgendaHistory: true,
      nowFn: fixedNow,
    });

    const t1 = await engine.captureThought('Alpha', fixedNow());
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.flush();
    expect(historyStore).toContain('Alpha');

    engine.setRecordAgendaHistory(false);
    historyStore = `${historyStore ?? ''}\n- 2026-11-29 09:15 — External Entry\n`;
    engine.setRecordAgendaHistory(true);

    await engine.setStatus(t1.id, 'done', undefined, fixedNow());
    await engine.flush();
    expect(historyStore).toContain('External Entry');
  });

  it('bumps mutationGeneration on externalSyncOnly digestSubAgenda so concurrent slow reload retries (152)', async () => {
    const p1 = sampleTask('p1', 'Parent', { duration: 30, body: '# Parent\n' });
    const sibling = sampleTask('s1', 'Sibling', { duration: 15, body: '# Sibling\n' });
    const repo = new InMemoryTaskRepository([p1, sibling], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['p1', 's1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    // External edit on sibling before reload() starts so reload() sees changed=true
    repo.tasks.set('s1', sampleTask('s1', 'Sibling Updated', { duration: 15, body: '# Sibling Updated\n' }));

    const origLoadTasks = repo.loadTasks.bind(repo);
    let releaseFirstLoad: (() => void) | null = null;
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

    const updatedParentMd = [
      '---',
      'id: "p1"',
      'title: "Parent Fresh"',
      'status: todo',
      'anchored: false',
      'duration: 45',
      'links: []',
      '---',
      '',
      '# Parent Fresh',
      '',
    ].join('\n');
    (repo as unknown as { readMarkdownFile: () => Promise<{ content: string }> }).readMarkdownFile =
      async () => ({ content: updatedParentMd });

    const reloadPromise = engine.reload();
    while (!releaseFirstLoad) {
      await new Promise((r) => setTimeout(r, 1));
    }

    // Update parent in storage and sync via digestSubAgenda while slow reload holds stale 30m snapshot
    repo.tasks.set('p1', sampleTask('p1', 'Parent Fresh', { duration: 45, body: '# Parent Fresh\n' }));
    const digestRes = await engine.digestSubAgenda('p1', fixedNow());
    expect(digestRes.externalSyncOnly).toBe(true);
    expect(engine.state.tasks['p1']?.duration).toBe(45);

    releaseFirstLoad();
    await reloadPromise;
    expect(loadCalls).toBe(2);
    expect(engine.state.tasks['p1']?.duration).toBe(45);
    expect(engine.state.tasks['s1']?.title).toBe('Sibling Updated');
  });

  it('blocks traversal, tilde, and absolute wikilink targets in collectSemiPreparedFiles before probing repository (160)', async () => {
    const repo = new InMemoryTaskRepository();
    const probedTargets: string[] = [];
    (repo as unknown as {
      readMarkdownFile: (target: string) => Promise<{ resolvedPath: string; content: string }>;
    }).readMarkdownFile = async (target: string) => {
      probedTargets.push(target);
      if (target === 'Projects/Valid Spec') {
        return {
          resolvedPath: 'Projects/Valid Spec.md',
          content: '---\ntitle: "Valid Spec"\nduration: 20\n---\n# Valid Spec\n',
        };
      }
      throw new Error('ENOENT');
    };

    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });
    const md = [
      '# Unsafe Plan',
      '- [ ] [[../secret]]',
      '- [ ] [[../../etc/passwd]]',
      '- [ ] [[~/private-note]]',
      '- [ ] [[/tmp/abs-note]]',
      '- [ ] [[C:\\Windows\\win.ini]]',
      '- [ ] [[Projects/Valid Spec]]',
    ].join('\n');

    const res = await engine.loadFromLinkFile(md, 'agenda', { sourcePath: 'plan.md' }, undefined, fixedNow());
    expect(res.applied).toBe(true);
    expect(probedTargets).toEqual(['Projects/Valid Spec']);
    const validTask = Object.values(engine.state.tasks).find((t) => t.title === 'Valid Spec');
    expect(validTask?.duration).toBe(20);
  });

  it('propagates debounced meta write failures in flush() and preserves pendingMetaToWrite for retry (181)', async () => {
    const t1 = sampleTask('t1', 'First');
    const t2 = sampleTask('t2', 'Second');
    const repo = new InMemoryTaskRepository([t1, t2], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['t1', 't2'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, {
      metaDebounceMs: 5_000,
      metaMaxWaitMs: 10_000,
      nowFn: fixedNow,
    });

    const origSaveMeta = repo.saveWorkspaceMeta.bind(repo);
    let failNext = true;
    repo.saveWorkspaceMeta = async (meta) => {
      if (failNext) {
        failNext = false;
        throw new Error('disk full');
      }
      await origSaveMeta(meta);
    };

    await engine.reorderNow('t2', 0);
    await expect(engine.flush()).rejects.toThrow('disk full');
    // Retry succeeds and persists the reordered nowOrder instead of dropping it
    await expect(engine.flush()).resolves.toBeUndefined();
    expect(repo.meta?.nowOrder).toEqual(['t2', 't1']);
  });

  it('bumps mutationGeneration on reload() changes so concurrent digestSubAgenda retries instead of committing stale reads (181)', async () => {
    const parent = sampleTask('p1', 'Parent Old', { duration: 30, body: '# Parent Old\n' });
    const repo = new InMemoryTaskRepository([parent], {
      version: 1,
      phase: 'agenda',
      nowOrder: ['p1'],
      triageQueue: [],
      laterOrder: [],
    });
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });

    let releaseFirstDigestRead: (() => void) | null = null;
    let parentReads = 0;
    (repo as unknown as {
      readMarkdownFile: (path: string) => Promise<{ resolvedPath: string; content: string }>;
    }).readMarkdownFile = async (path: string) => {
      if (path !== 'p1.md') {
        throw new Error('ENOENT');
      }
      parentReads++;
      if (parentReads === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstDigestRead = resolve;
        });
        return {
          resolvedPath: 'p1.md',
          content: [
            '---',
            'id: "p1"',
            'title: "Parent Old"',
            'status: todo',
            'anchored: false',
            'duration: 30',
            'links: []',
            '---',
            '',
            '# Parent Old',
            '- [ ] Stale Todo',
            '',
          ].join('\n'),
        };
      }
      return {
        resolvedPath: 'p1.md',
        content: [
          '---',
          'id: "p1"',
          'title: "Parent Reloaded"',
          'status: todo',
          'anchored: false',
          'duration: 45',
          'links: []',
          '---',
          '',
          '# Parent Reloaded',
          '',
        ].join('\n'),
      };
    };

    const digestPromise = engine.digestSubAgenda('p1', fixedNow());
    while (!releaseFirstDigestRead) {
      await new Promise((r) => setTimeout(r, 1));
    }

    // External reload arrives while digestSubAgenda is awaiting disk read
    repo.tasks.set('p1', sampleTask('p1', 'Parent Reloaded', { duration: 45, body: '# Parent Reloaded\n' }));
    const reloadRes = await engine.reload();
    expect(reloadRes.changed).toBe(true);
    expect(engine.state.tasks['p1']?.title).toBe('Parent Reloaded');

    releaseFirstDigestRead();
    const digestRes = await digestPromise;
    expect(parentReads).toBe(2);
    expect(digestRes.changed).toBe(false);
    expect(digestRes.createdTaskIds).toEqual([]);
    expect(engine.state.tasks['p1']?.title).toBe('Parent Reloaded');
    expect(engine.state.tasks['p1']?.duration).toBe(45);
  });
});
