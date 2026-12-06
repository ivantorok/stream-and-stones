import { describe, expect, it } from 'vitest';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import {
  buildExternalTaskId,
  buildVaultPathIndex,
  CoreStateMachine,
  digestMarkdownForTasks,
  exportAgendaMarkdown,
  fastSearchVaultIndex,
  getExternalNoteLinkTarget,
  getTaskLinkTarget,
  isAgendaExportMarkdown,
  isExternalTask,
  isPathInQuickAddScope,
  parseWorkspaceMetaMarkdown,
  reconcileEngineState,
  sanitizeCoreSettings,
  serializeWorkspaceMetaMarkdown,
  type LoadTasksResult,
  type TaskNode,
  type TaskRepository,
  type WorkspaceMeta,
} from '../../src/core/index.js';

function createSpyMemoryRepository(initialTasks: TaskNode[] = []): TaskRepository & {
  savedTasks: TaskNode[];
  deletedTaskIds: string[];
  savedMetas: WorkspaceMeta[];
  lastMeta: WorkspaceMeta | null;
} {
  const tasks = new Map<string, TaskNode>(initialTasks.map((t) => [t.id, { ...t, links: [...t.links] }]));
  const repo = {
    savedTasks: [] as TaskNode[],
    deletedTaskIds: [] as string[],
    savedMetas: [] as WorkspaceMeta[],
    lastMeta: null as WorkspaceMeta | null,
    async loadTasks(): Promise<LoadTasksResult> {
      return { tasks: [...tasks.values()], warnings: [] };
    },
    async saveTask(task: TaskNode): Promise<void> {
      repo.savedTasks.push(task);
      tasks.set(task.id, { ...task, links: [...task.links] });
    },
    async deleteTask(taskId: string): Promise<void> {
      repo.deletedTaskIds.push(taskId);
      tasks.delete(taskId);
    },
    async loadWorkspaceMeta(): Promise<WorkspaceMeta | null> {
      return repo.lastMeta;
    },
    async saveWorkspaceMeta(meta: WorkspaceMeta): Promise<void> {
      repo.lastMeta = meta;
      repo.savedMetas.push(meta);
    },
  };
  return repo;
}

describe('External Vault notes & Quick-Add scope (Card 117)', () => {
  it('generates deterministic wikilink-safe IDs even for paths with special characters', () => {
    const id1 = buildExternalTaskId('Projects/Q4 [Draft] #1 | Notes.md');
    const id2 = buildExternalTaskId('Projects/Q4 [Draft] #1 | Notes.md');
    const id3 = buildExternalTaskId('Personal/Q4 [Draft] #1 | Notes.md');
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
    expect(id1).toMatch(/^ext-[0-9a-f]{8}-[a-z0-9-]+$/);
    expect(id1).not.toMatch(/[#|\[\]]/);
  });

  it('filters Vault paths accurately by quickAddScope, quickAddFolders, and quickAddExcludeFolders', () => {
    const tasksFolder = 'StreamAndStones';
    // Default 'tasks-folder' excludes all external paths
    expect(
      isPathInQuickAddScope('Projects/Spec.md', { tasksFolder, scope: 'tasks-folder' }),
    ).toBe(false);

    // 'folders' includes matching folder + subfolders, excludes tasksFolder direct children, dotfiles, and excludeFolders
    const folderOpts = {
      tasksFolder,
      scope: 'folders' as const,
      includeFolders: ['Projects', 'Areas/Work'],
      excludeFolders: ['Projects/Archive'],
    };
    expect(isPathInQuickAddScope('Projects/Spec.md', folderOpts)).toBe(true);
    expect(isPathInQuickAddScope('Projects/2026/Roadmap.md', folderOpts)).toBe(true);
    expect(isPathInQuickAddScope('Areas/Work/Notes.md', folderOpts)).toBe(true);
    expect(isPathInQuickAddScope('Projects/Archive/Old.md', folderOpts)).toBe(false);
    expect(isPathInQuickAddScope('Personal/Diary.md', folderOpts)).toBe(false);

    // 'vault' includes everything except tasksFolder direct children, dotfiles, node_modules, stream-and-stones.md, and excludeFolders
    const vaultOpts = {
      tasksFolder,
      scope: 'vault' as const,
      excludeFolders: ['Templates'],
    };
    expect(isPathInQuickAddScope('Personal/Diary.md', vaultOpts)).toBe(true);
    expect(isPathInQuickAddScope('StreamAndStones/2026-12-01-task.md', vaultOpts)).toBe(false);
    expect(isPathInQuickAddScope('StreamAndStones/Subfolder/Note.md', vaultOpts)).toBe(true);
    expect(isPathInQuickAddScope('Templates/Daily.md', vaultOpts)).toBe(false);
    expect(isPathInQuickAddScope('.obsidian/plugins/foo.md', vaultOpts)).toBe(false);
    expect(isPathInQuickAddScope('node_modules/pkg/README.md', vaultOpts)).toBe(false);
    expect(isPathInQuickAddScope('Projects/stream-and-stones.md', vaultOpts)).toBe(false);
  });

  it('sanitizes quickAddScope settings cleanly with safe defaults', () => {
    const defaults = sanitizeCoreSettings({});
    expect(defaults.quickAddScope).toBe('tasks-folder');
    expect(defaults.quickAddFolders).toEqual([]);
    expect(defaults.quickAddExcludeFolders).toEqual([]);

    const custom = sanitizeCoreSettings({
      quickAddScope: 'folders',
      quickAddFolders: ['Projects/', '/Areas/Work/', 'Projects'],
      quickAddExcludeFolders: ['Templates\\', ''],
    });
    expect(custom.quickAddScope).toBe('folders');
    expect(custom.quickAddFolders).toEqual(['Projects', 'Areas/Work']);
    expect(custom.quickAddExcludeFolders).toEqual(['Templates']);
  });

  it('searches 5,000 indexed Vault paths well within mobile perf budgets', () => {
    const paths: string[] = [];
    for (let f = 0; f < 50; f++) {
      for (let n = 0; n < 100; n++) {
        paths.push(`Folder${f}/Sub${f % 5}/Architecture Note ${n}.md`);
      }
    }
    paths.push('Projects/Q4 Architecture Plan.md');

    const index = buildVaultPathIndex(paths);
    expect(index).toHaveLength(5001);

    const t0 = performance.now();
    for (const q of ['arch', 'q4 plan', 'proj/arch', 'note 99', 'zzzz']) {
      fastSearchVaultIndex(index, q, { limit: 5 });
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(1_000);

    const hits = fastSearchVaultIndex(index, 'q4 plan', { limit: 5 });
    expect(hits[0]?.path).toBe('Projects/Q4 Architecture Plan.md');
    expect(hits[0]?.folder).toBe('Projects');
    expect(hits[0]?.stem).toBe('Q4 Architecture Plan');
  });

  it('adds external notes in CoreStateMachine, deduplicates by path, guards sub-agenda mutation, and round-trips via WorkspaceMeta', () => {
    const machine = new CoreStateMachine();
    const ext = machine.addExternalNote('Projects/Q4 Plan.md', {
      placement: { target: 'now-after' },
      duration: 45,
    });
    expect(isExternalTask(ext)).toBe(true);
    expect(ext.readOnly).toBe(true);
    expect(ext.externalPath).toBe('Projects/Q4 Plan.md');
    expect(ext.title).toBe('Q4 Plan');
    expect(machine.state.nowOrder).toContain(ext.id);

    // Re-adding the same path reuses the existing TaskNode without creating a duplicate
    const extAgain = machine.addExternalNote('Projects/Q4 Plan.md', {
      placement: { target: 'triage-next' },
    });
    expect(extAgain.id).toBe(ext.id);
    expect(Object.keys(machine.state.tasks)).toHaveLength(1);
    expect(machine.state.triageQueue).toContain(ext.id);
    expect(machine.state.nowOrder).not.toContain(ext.id);

    // Mutating sub-agenda operations on a read-only external note are blocked
    expect(() => machine.addSubtaskToParent(ext.id, 'Child')).toThrow(/Read-only external note/i);
    expect(machine.digestSubAgenda(ext.id).changed).toBe(false);

    // WorkspaceMeta round-trip preserves external tasks in stream-and-stones.md
    const meta = machine.getWorkspaceMeta();
    expect(meta.externalTasks).toHaveLength(1);
    const md = serializeWorkspaceMetaMarkdown(meta);
    expect(md).toContain('## External');
    const parsed = parseWorkspaceMetaMarkdown(md);
    expect(parsed).not.toBeNull();
    expect(parsed!.externalTasks).toHaveLength(1);
    expect(parsed!.externalTasks![0]?.externalPath).toBe('Projects/Q4 Plan.md');

    const reconciled = reconcileEngineState([], parsed);
    expect(reconciled.tasks[ext.id]?.externalPath).toBe('Projects/Q4 Plan.md');
    expect(reconciled.tasks[ext.id]?.readOnly).toBe(true);
    expect(reconciled.triageQueue).toContain(ext.id);
  });

  it('never calls saveTask or deleteTask for external notes in PersistentEngine (including done, duration, rename, and undo)', async () => {
    const repo = createSpyMemoryRepository();
    const { engine } = await PersistentEngine.open(repo);

    const ext = await engine.addExternalNote('Notes/Meeting.md', {
      placement: { target: 'now-after' },
    });
    await engine.stepTaskDuration(ext.id, 'up');
    await engine.setAnchored(ext.id, true, '2026-12-01T10:00');
    await engine.updateTaskTitle(ext.id, 'Renamed Local Label');
    await engine.setStatus(ext.id, 'done');
    await engine.undo(); // back to todo
    await engine.removeFromAgenda(ext.id);
    await engine.undo(); // restore to agenda

    expect(repo.savedTasks).toHaveLength(0);
    expect(repo.deletedTaskIds).toHaveLength(0);
    expect(repo.lastMeta?.externalTasks?.length).toBe(1);

    // Reloading from repository restores the external note from WorkspaceMeta
    const reopened = await PersistentEngine.open(repo);
    expect(reopened.engine.state.tasks[ext.id]?.externalPath).toBe('Notes/Meeting.md');
    expect(reopened.engine.state.tasks[ext.id]?.title).toBe('Renamed Local Label');
    expect(reopened.engine.state.nowOrder).toContain(ext.id);
  });

  it('adds external notes directly to a parent sub-agenda atomically without polluting Later/Now/Triage', async () => {
    const repo = createSpyMemoryRepository();
    const { engine } = await PersistentEngine.open(repo);

    const parent = await engine.captureThought('Launch Prep');
    await engine.finishDump();
    await engine.acceptAllTriage();
    repo.savedTasks.length = 0;

    const extChild = await engine.addExternalSubtaskToParent(parent.id, 'Docs/Runbook.md', {
      title: 'Runbook',
      duration: 20,
    });

    expect(isExternalTask(extChild)).toBe(true);
    expect(extChild.externalPath).toBe('Docs/Runbook.md');
    expect(engine.state.tasks[parent.id]?.links).toContain('Docs/Runbook');
    expect(engine.state.tasks[parent.id]?.body).toContain('[[Docs/Runbook|Runbook]]');
    expect(engine.state.laterOrder).toEqual([]);
    expect(engine.state.triageQueue).toEqual([]);
    expect(engine.state.nowOrder).toEqual([parent.id]);
    // Only parent task file was saved; external note file was never written
    expect(repo.savedTasks.map((t) => t.id)).toEqual([parent.id]);

    // Single Undo atomically removes both the subtask link and the newly registered external node
    await engine.undo();
    expect(engine.state.tasks[parent.id]?.links).not.toContain('Docs/Runbook');
    expect(engine.state.tasks[extChild.id]).toBeUndefined();
    expect(engine.state.laterOrder).toEqual([]);
  });

  it('enforces read-only external note guards across updateTaskBody, sub-agenda ops, digestSubAgenda, workspace meta, and Quick-Add scope (141)', async () => {
    const repo = createSpyMemoryRepository();
    let readCalls = 0;
    const repoWithRead = Object.assign(repo, {
      async readMarkdownFile() {
        readCalls++;
        return { content: '# Should not be read' };
      },
    });
    const { engine } = await PersistentEngine.open(repoWithRead);
    const ext = await engine.addExternalNote('Docs/Architecture.md', {
      title: 'Architecture',
      placement: { target: 'now-after' },
    });

    // updateTaskBody rejects read-only external notes
    expect(() => engine.machine.updateTaskBody(ext.id, '# Hacked')).toThrow(/read-only/i);

    // Sub-agenda maintenance operations safely no-op on external parent IDs
    const before = engine.state;
    expect(engine.machine.clearDoneFromAgenda(ext.id)).toBe(before);
    expect(engine.machine.removeFromAgenda('other', ext.id)).toBe(before);
    expect(engine.machine.reorderSubtaskInParent(ext.id, 'other', -1)).toBe(before);

    // PersistentEngine.digestSubAgenda skips all disk/Vault reads for external notes
    const digestRes = await engine.digestSubAgenda(ext.id);
    expect(digestRes.changed).toBe(false);
    expect(readCalls).toBe(0);

    // workspace-meta-file strips stale completedAt when external task status is todo
    const serialized = serializeWorkspaceMetaMarkdown({
      version: 1,
      phase: 'agenda',
      triageQueue: [],
      nowOrder: [ext.id],
      laterOrder: [],
      externalTasks: [
        {
          id: ext.id,
          externalPath: 'Docs/Architecture.md',
          title: 'Architecture',
          status: 'todo',
          duration: 30,
          anchored: false,
          completedAt: '2026-12-05T10:00:00.000Z',
        },
      ],
    });
    expect(serialized).not.toContain('completedAt');
    const parsedStale = parseWorkspaceMetaMarkdown(
      [
        '---',
        'type: "stream-and-stones-workspace"',
        'version: 1',
        'phase: "agenda"',
        '---',
        '',
        '## Now',
        `- [[${ext.id}]]`,
        '',
        '## External',
        `- \`${ext.id}\`: {"externalPath":"Docs/Architecture.md","title":"Architecture","status":"todo","duration":30,"anchored":false,"completedAt":"2026-12-05T10:00:00.000Z"}`,
      ].join('\n'),
    );
    expect(parsedStale?.externalTasks?.[0]?.completedAt).toBeUndefined();

    // Quick-Add scope excludes agenda-history.md everywhere in the Vault
    expect(
      isPathInQuickAddScope('Archive/agenda-history.md', {
        tasksFolder: 'Tasks',
        scope: 'vault',
      }),
    ).toBe(false);
    expect(
      isPathInQuickAddScope('Archive/real-note.md', {
        tasksFolder: 'Tasks',
        scope: 'vault',
      }),
    ).toBe(true);
  });

  it('persists Sub-Agenda-only external notes across reloads (including re-linking/unlinking) and unanchors invalid persisted due timestamps (141)', async () => {
    const repo = createSpyMemoryRepository();
    const { engine } = await PersistentEngine.open(repo);

    // Add external note to root Agenda, then remove it so it remains in memory but leaves root buckets
    const ext = await engine.addExternalNote('Docs/Checklist.md', {
      title: 'Checklist',
      placement: { target: 'now-after' },
    });
    await engine.removeFromAgenda(ext.id);
    expect(repo.lastMeta?.externalTasks).toBeUndefined();

    // Create managed parent and link the already-in-memory external note ONLY inside parent's Sub-Agenda
    const parent = await engine.captureThought('Release Parent');
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.addExistingSubtaskToParent(parent.id, ext.id);

    // WorkspaceMeta must immediately record `ext` even though root buckets did not change
    expect(repo.lastMeta?.externalTasks?.map((e) => e.id)).toEqual([ext.id]);

    // Reopening from disk/Vault restores the Sub-Agenda-only external note
    const reopened = await PersistentEngine.open(repo);
    expect(reopened.engine.state.tasks[ext.id]?.externalPath).toBe('Docs/Checklist.md');
    expect(reopened.engine.state.nowOrder).toEqual([parent.id]);
    expect(
      reopened.engine.getSubAgendaTimeline(parent.id, new Date('2026-12-05T10:00:00Z')).some(
        (s) => s.kind === 'task' && s.task.id === ext.id,
      ),
    ).toBe(true);

    // Unlinking the external subtask from parent's Sub-Agenda prunes it from persisted WorkspaceMeta
    await reopened.engine.removeFromAgenda(ext.id, parent.id);
    expect(repo.lastMeta?.externalTasks).toBeUndefined();

    // Invalid calendar/non-ISO `due` on persisted external task is stripped and unanchored
    const parsedInvalidDue = parseWorkspaceMetaMarkdown(
      [
        '---',
        'type: "stream-and-stones-workspace"',
        'version: 1',
        'phase: "agenda"',
        '---',
        '',
        '## Now',
        `- [[${ext.id}]]`,
        '',
        '## External',
        `- \`${ext.id}\`: {"externalPath":"Docs/Checklist.md","title":"Checklist","status":"todo","duration":30,"anchored":true,"due":"2026-02-30T10:00:00"}`,
      ].join('\n'),
    );
    expect(parsedInvalidDue?.externalTasks?.[0]?.anchored).toBe(false);
    expect(parsedInvalidDue?.externalTasks?.[0]?.due).toBeUndefined();
  });

  it('exports external Vault notes with clickable vault-relative wikilinks and round-trips through loadFromLinkFile after local rename (163)', async () => {
    const repo = createSpyMemoryRepository();
    const { engine } = await PersistentEngine.open(repo);

    const ext = await engine.addExternalNote('Projects/Q4 Plan.md', {
      placement: { target: 'now-after' },
      duration: 45,
    });
    await engine.updateTaskTitle(ext.id, 'Sprint Label');
    const unsafeExt = await engine.addExternalNote('Projects/Q4 [Draft] | Notes.md', {
      placement: { target: 'now-after' },
    });

    expect(getExternalNoteLinkTarget(ext)).toBe('Projects/Q4 Plan');
    expect(getExternalNoteLinkTarget(unsafeExt)).toBeUndefined();

    const exportTime = new Date(2026, 11, 6, 10, 0, 0);
    const md = engine.exportAgendaMarkdown(exportTime, { title: 'Daily Focus' });
    expect(isAgendaExportMarkdown(md)).toBe(true);
    expect(md).toContain('[[Projects/Q4 Plan|Sprint Label]]');
    expect(md).not.toContain(`[[${ext.id}|`);
    // Unsafe characters fall back cleanly to wikilink-safe ext-* ID
    expect(md).toContain(`[[${unsafeExt.id}|`);

    // Round-trip re-import into Triage & Agenda resolves renamed external note back to its exact ext-* node without touching disk
    const res = await engine.loadFromLinkFile(md, 'triage');
    expect(res.applied).toBe(true);
    expect(res.taskIds).toEqual([ext.id, unsafeExt.id]);
    expect(engine.state.triageQueue).toEqual([ext.id, unsafeExt.id]);
    expect(engine.state.tasks[ext.id]?.readOnly).toBe(true);
    expect(engine.state.tasks[ext.id]?.externalPath).toBe('Projects/Q4 Plan.md');
    expect(repo.savedTasks).toHaveLength(0);
    expect(repo.deletedTaskIds).toHaveLength(0);
  });

  it('writes clickable external wikilinks into parent notes across Sub-Agenda mutations, preserves paths on rename & checkbox sync, and falls back on # paths (164)', async () => {
    const repo = createSpyMemoryRepository();
    const { engine } = await PersistentEngine.open(repo);
    const now = new Date('2026-12-06T09:00:00.000Z');

    const parent = await engine.captureThought('Release Parent', now);
    const sibling = await engine.captureThought('Sibling Step', now);
    await engine.finishDump();
    await engine.acceptAllTriage();

    // 1. Paths with '#' fall back safely to ext-* (since '#' is wikilink heading delimiter)
    const hashExt = await engine.addExternalNote('Projects/Issue #42.md', {
      placement: { target: 'now-after' },
    });
    expect(getExternalNoteLinkTarget(hashExt)).toBeUndefined();
    expect(getTaskLinkTarget(hashExt)).toBe(hashExt.id);

    // 2. addExternalSubtaskToParent writes clickable Vault-relative wikilink + links entry
    const extSub = await engine.addExternalSubtaskToParent(parent.id, 'Projects/Q4 Plan.md', {
      title: 'Q4 Plan',
      duration: 25,
    });
    expect(getTaskLinkTarget(extSub)).toBe('Projects/Q4 Plan');
    expect(engine.state.tasks[parent.id]?.body).toContain('- [[Projects/Q4 Plan|Q4 Plan]]');
    expect(engine.state.tasks[parent.id]?.body).not.toContain(`[[${extSub.id}|`);
    expect(engine.state.tasks[parent.id]?.links).toEqual(['Projects/Q4 Plan']);

    // 3. groupTasksIntoParent / groupTasksIntoNewParent / elevateTasksFromSubAgenda / reorderSubtaskInParent preserve clickable external targets
    const groupedRes = await engine.groupTasksIntoNewParent([sibling.id, hashExt.id], 'Wrapper', {
      timestamp: now,
    });
    expect(engine.state.tasks[groupedRes.parentTaskId]?.body).toContain(
      `[[${hashExt.id}|Issue #42]]`,
    );

    const extAgendaNote = await engine.addExternalNote('Notes/Meeting.md', {
      title: 'Meeting',
      placement: { target: 'now-after' },
    });
    await engine.groupTasksIntoParent([extAgendaNote.id], groupedRes.parentTaskId);
    expect(engine.state.tasks[groupedRes.parentTaskId]?.body).toContain(
      '[[Notes/Meeting|Meeting]]',
    );
    expect(engine.state.tasks[groupedRes.parentTaskId]?.body).not.toContain(
      `[[${extAgendaNote.id}|`,
    );

    // Elevate Meeting into Release Parent (destination target: 'parent')
    await engine.elevateTasksFromSubAgenda([extAgendaNote.id], groupedRes.parentTaskId, {
      target: 'parent',
      targetParentId: parent.id,
      afterTaskId: extSub.id,
    });
    expect(engine.state.tasks[parent.id]?.body).toContain('[[Notes/Meeting|Meeting]]');
    expect(engine.state.tasks[parent.id]?.links).toContain('Notes/Meeting');

    // 4. Local rename of external note preserves Vault path & updates only alias (both aliased & bare path links)
    await engine.updateTaskBody(
      parent.id,
      [
        `# Release Parent`,
        '',
        `- [ ] [[Projects/Q4 Plan|Q4 Plan]]`,
        `- [ ] [[Notes/Meeting]]`,
      ].join('\n') + '\n',
    );
    await engine.updateTaskTitle(extSub.id, 'Sprint Focus');
    await engine.updateTaskTitle(extAgendaNote.id, 'Sync Notes');
    expect(engine.state.tasks[parent.id]?.body).toContain(
      '- [ ] [[Projects/Q4 Plan|Sprint Focus]]',
    );
    expect(engine.state.tasks[parent.id]?.body).toContain(
      '- [ ] [[Notes/Meeting|Sync Notes]]',
    );
    expect(engine.state.tasks[parent.id]?.links).toEqual(['Projects/Q4 Plan', 'Notes/Meeting']);

    // 5. Status toggle syncs checkbox on clickable external wikilink without mutating external file
    await engine.setStatus(extSub.id, 'done', undefined, now);
    expect(engine.state.tasks[parent.id]?.body).toContain(
      '- [x] [[Projects/Q4 Plan|Sprint Focus]]',
    );

    // 6. Export frontmatter `links:` aligns with clickable external target (and #-fallback ext-*) and round-trips cleanly
    const exported = engine.exportAgendaMarkdown(now);
    expect(exported).toContain(`links: ["${parent.id}", "${groupedRes.parentTaskId}"]`);
    const wrapperExport = engine.machine.exportSubAgendaMarkdown(groupedRes.parentTaskId, now);
    expect(wrapperExport).toContain(`links: ["${sibling.id}", "${hashExt.id}"]`);
    const subExport = engine.machine.exportSubAgendaMarkdown(parent.id, now);
    expect(subExport).toContain('links: ["Projects/Q4 Plan", "Notes/Meeting"]');

    // 7. Plain-checkbox digestion resolves external note by title to clickable Vault path
    const digested = digestMarkdownForTasks('- [ ] Sprint Focus\n', {
      tasks: Object.values(engine.state.tasks),
      allocateId: () => 'unused',
    });
    expect(digested.updatedBody).toContain('[[Projects/Q4 Plan|Sprint Focus]]');
    expect(digested.headLinks).toEqual(['Projects/Q4 Plan']);

    // 8. Reopening PersistentEngine restores external tasks linked only via clickable Vault paths
    const reopened = await PersistentEngine.open(repo);
    expect(reopened.engine.state.tasks[extSub.id]?.externalPath).toBe('Projects/Q4 Plan.md');
    expect(reopened.engine.state.tasks[extSub.id]?.title).toBe('Sprint Focus');
    expect(reopened.engine.state.tasks[extSub.id]?.status).toBe('done');
    expect(
      reopened.engine.getSubAgendaTimeline(parent.id, now).map((s) =>
        s.kind === 'task' ? s.task.id : null,
      ),
    ).toEqual([extSub.id, extAgendaNote.id]);
    expect(repo.savedTasks.some((t) => isExternalTask(t))).toBe(false);
  });
});
