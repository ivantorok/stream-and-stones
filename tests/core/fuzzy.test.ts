import { describe, expect, it } from 'vitest';
import {
  CoreStateMachine,
  fuzzyScore,
  fuzzySearchMarkdownFiles,
  fuzzySearchTasks,
  sortMarkdownFileCandidates,
  type EngineState,
  type TaskNode,
} from '../../src/core/index.js';

function createMockTask(id: string, title: string, status: 'todo' | 'done' = 'todo'): TaskNode {
  return {
    id,
    title,
    status,
    anchored: false,
    duration: 30,
    links: [],
    body: `# ${title}\n`,
  };
}

describe('Fuzzy search (src/core/fuzzy.ts)', () => {
  it('handles empty needles and exact matches deterministically', () => {
    expect(fuzzyScore('Write spec', '').matches).toBe(true);
    expect(fuzzyScore('Write spec', '').score).toBe(0);

    const exact = fuzzyScore('Write spec', 'Write spec');
    expect(exact.matches).toBe(true);
    expect(exact.score).toBe(1000);
  });

  it('rewards prefix matches and word boundary substrings', () => {
    const prefix = fuzzyScore('Write documentation', 'write');
    const inside = fuzzyScore('Rewrite documentation', 'write');
    expect(prefix.matches).toBe(true);
    expect(inside.matches).toBe(true);
    expect(prefix.score).toBeGreaterThan(inside.score);

    const wordBoundary = fuzzyScore('Project alpha-review', 'alpha');
    const midWord = fuzzyScore('Project balphak', 'alpha');
    expect(wordBoundary.score).toBeGreaterThan(midWord.score);
  });

  it('supports subsequence fuzzy matching and rejects non-matches', () => {
    const subseq = fuzzyScore('deploy production service', 'dps');
    expect(subseq.matches).toBe(true);
    expect(subseq.score).toBeGreaterThan(0);

    const noMatch = fuzzyScore('hello world', 'xyz');
    expect(noMatch.matches).toBe(false);
    expect(noMatch.score).toBe(0);
  });

  it('ranks search results and tags queue membership accurately', () => {
    const t1 = createMockTask('t1', 'Fix authentication crash', 'todo');
    const t2 = createMockTask('t2', 'Write authentication guide', 'done');
    const t3 = createMockTask('t3', 'Refactor database client', 'todo');

    const state: EngineState = {
      phase: 'agenda',
      tasks: { t1, t2, t3 },
      triageQueue: ['t2'],
      nowOrder: ['t1'],
      laterOrder: ['t3'],
      history: [],
      future: [],
    };

    const matches = fuzzySearchTasks([t1, t2, t3], 'auth', state);
    expect(matches.length).toBe(2);
    expect(matches[0]!.task.id).toBe('t1');
    expect(matches[0]!.inAgenda).toBe(true);
    expect(matches[0]!.inTriage).toBe(false);

    expect(matches[1]!.task.id).toBe('t2');
    expect(matches[1]!.inTriage).toBe(true);
    expect(matches[1]!.task.status).toBe('done');

    // Prefer todo over done when score ties
    const tied1 = createMockTask('done-task', 'Code review', 'done');
    const tied2 = createMockTask('todo-task', 'Code review', 'todo');
    const ranked = fuzzySearchTasks([tied1, tied2], 'code');
    expect(ranked[0]!.task.id).toBe('todo-task');
  });

  it('excludes specified task IDs from search results', () => {
    const t1 = createMockTask('t1', 'Buy coffee', 'todo');
    const t2 = createMockTask('t2', 'Drink coffee', 'todo');
    const matches = fuzzySearchTasks([t1, t2], 'coffee', undefined, { excludeIds: ['t1'] });
    expect(matches.map((m) => m.task.id)).toEqual(['t2']);
  });
});

describe('Re-add existing tasks (src/core/state.ts)', () => {
  it('re-adds a completed task into Agenda and reopens it to todo by default', () => {
    const t1 = createMockTask('t1', 'Prepare presentation', 'done');
    const t2 = createMockTask('t2', 'Existing agenda task', 'todo');

    const machine = new CoreStateMachine({
      initialState: {
        phase: 'agenda',
        tasks: { t1, t2 },
        triageQueue: [],
        nowOrder: ['t2'],
        laterOrder: [],
        history: [],
        future: [],
      },
      defaultDurationMinutes: 30,
    });

    machine.readdExistingTask('t1', { target: 'now-after', afterTaskId: 't2' });
    expect(machine.state.nowOrder).toEqual(['t2', 't1']);
    expect(machine.state.tasks['t1']?.status).toBe('todo');

    // Undo restores done status and previous nowOrder
    machine.undo();
    expect(machine.state.nowOrder).toEqual(['t2']);
    expect(machine.state.tasks['t1']?.status).toBe('done');

    // Redo re-applies reopening and placement
    machine.redo();
    expect(machine.state.nowOrder).toEqual(['t2', 't1']);
    expect(machine.state.tasks['t1']?.status).toBe('todo');
  });

  it('re-adds into Triage next and Triage end without duplication', () => {
    const t1 = createMockTask('t1', 'Review PR', 'todo');
    const t2 = createMockTask('t2', 'Triage item 1', 'todo');
    const t3 = createMockTask('t3', 'Triage item 2', 'todo');

    const machine = new CoreStateMachine({
      initialState: {
        phase: 'triage',
        tasks: { t1, t2, t3 },
        triageQueue: ['t2', 't3'],
        nowOrder: [],
        laterOrder: ['t1'],
        history: [],
        future: [],
      },
      defaultDurationMinutes: 30,
    });

    // Re-add t1 to triage-next (inserts at index 1 behind current cursor item)
    machine.readdExistingTask('t1', { target: 'triage-next' });
    expect(machine.state.triageQueue).toEqual(['t2', 't1', 't3']);
    expect(machine.state.laterOrder).toEqual([]); // Removed from Later

    // Re-add t1 to triage-end
    machine.readdExistingTask('t1', { target: 'triage-end' });
    expect(machine.state.triageQueue).toEqual(['t2', 't3', 't1']);
  });

  it('links an existing task into a parent sub-agenda without duplicate files', () => {
    const parent = createMockTask('parent', 'Parent milestone', 'todo');
    const child = createMockTask('child', 'Child task', 'done');

    const machine = new CoreStateMachine({
      initialState: {
        phase: 'agenda',
        tasks: { parent, child },
        triageQueue: [],
        nowOrder: ['parent'],
        laterOrder: [],
        history: [],
        future: [],
      },
      defaultDurationMinutes: 30,
    });

    machine.addExistingSubtaskToParent('parent', 'child');
    const updatedParent = machine.state.tasks['parent']!;
    expect(updatedParent.links).toContain('child');
    expect(updatedParent.body).toContain('[[child|Child task]]');
    expect(machine.state.tasks['child']?.status).toBe('todo');

    machine.undo();
    expect(machine.state.tasks['parent']?.links).toEqual([]);
    expect(machine.state.tasks['child']?.status).toBe('done');
  });

  it('sorts and fuzzy-searches Markdown file candidates (excluding stream-and-stones.md and dotfiles, agenda-*.md newest-first) (079)', () => {
    const sorted = sortMarkdownFileCandidates([
      { name: 'stream-and-stones.md', mtimeMs: 9999 },
      { name: '.hidden.md', mtimeMs: 9999 },
      { name: 'notes.md', mtimeMs: 500 },
      { name: 'agenda-2026-11-20.md', mtimeMs: 100 },
      { name: 'agenda-2026-11-28.md', mtimeMs: 300 },
      { name: 'sprint-plan.md', mtimeMs: 900 },
    ]);
    const names = sorted.map((c) => c.name);
    expect(names).toEqual([
      'agenda-2026-11-28.md',
      'agenda-2026-11-20.md',
      'sprint-plan.md',
      'notes.md',
    ]);

    expect(fuzzySearchMarkdownFiles(names, '').map((m) => m.name)).toEqual(names);
    expect(fuzzySearchMarkdownFiles(names, '28')[0]?.name).toBe('agenda-2026-11-28.md');
    expect(fuzzySearchMarkdownFiles(names, 'spr')[0]?.name).toBe('sprint-plan.md');
    expect(fuzzySearchMarkdownFiles(names, 'zzz')).toEqual([]);
  });
});
