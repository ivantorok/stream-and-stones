import { describe, expect, it } from 'vitest';
import * as directModule from '../../src/core/body-sync.js';
import {
  buildTaskLinkIndex,
  filterBodyLinesOutsideCodeFences,
  insertWikilinkLineIntoBody,
  mergeParentBodyAndHeadLinks,
  stripPathAndMdSuffix,
  swapLinkedLinesInBody,
  syncReferencingBodyCheckboxes,
  syncReferencingBodyWikilinks,
  toTaskMap,
  type TaskNode,
} from '../../src/core/index.js';
import * as coreBarrel from '../../src/core/index.js';

function makeTask(overrides: Partial<TaskNode> & { id: string }): TaskNode {
  return {
    title: overrides.id,
    status: 'todo',
    anchored: false,
    duration: 30,
    links: [],
    ...overrides,
  };
}

describe('stripPathAndMdSuffix', () => {
  it('strips folders and .md (case-insensitive), trims', () => {
    expect(stripPathAndMdSuffix('  a/b/Note.MD ')).toBe('Note');
    expect(stripPathAndMdSuffix('Note')).toBe('Note');
  });
});

describe('filterBodyLinesOutsideCodeFences', () => {
  it('filters lines outside fences only and keeps trailing newline', () => {
    const body = ['drop me', 'keep', '```', 'drop me', '```', 'drop me'].join('\n') + '\n';
    const out = filterBodyLinesOutsideCodeFences(body, (l) => !l.startsWith('drop'));
    expect(out).toBe(['keep', '```', 'drop me', '```'].join('\n') + '\n');
  });

  it('honours tilde fences and longer closers; unterminated fences swallow the rest', () => {
    const closed = ['~~~', 'x', '~~~~', 'y'].join('\n');
    expect(filterBodyLinesOutsideCodeFences(closed, () => false)).toBe('~~~\nx\n~~~~');
    const open = ['```', 'x', '~~~', 'y'].join('\n');
    expect(filterBodyLinesOutsideCodeFences(open, () => false)).toBe(open);
  });

  it('does not treat inline-backtick info strings as a fence', () => {
    const body = '```a`b\nx';
    expect(filterBodyLinesOutsideCodeFences(body, (l) => l !== 'x')).toBe('```a`b');
  });
});

describe('mergeParentBodyAndHeadLinks', () => {
  const map = toTaskMap([makeTask({ id: 'a', title: 'A' }), makeTask({ id: 'b', title: 'B' })]);

  it('dedupes by resolved id, body links first, and keeps unresolved raw once', () => {
    expect(mergeParentBodyAndHeadLinks(['A', 'ghost'], ['a', 'B', 'ghost', 'ghost2'], map)).toEqual([
      'A',
      'ghost',
      'B',
      'ghost2',
    ]);
  });

  it('honours excludeIds', () => {
    expect(mergeParentBodyAndHeadLinks(['A', 'B'], [], map, new Set(['a']))).toEqual(['B']);
  });
});

describe('syncReferencingBodyCheckboxes', () => {
  it('mirrors done state of the target onto referencing checkbox lines, skipping code fences', () => {
    const tasks: Record<string, TaskNode> = {
      child: makeTask({ id: 'child', title: 'Child', status: 'done' }),
      parent: makeTask({
        id: 'parent',
        title: 'Parent',
        links: ['Child'],
        body: '- [ ] [[Child]]\n```\n- [ ] [[Child]]\n```\n- [ ] unrelated\n',
      }),
    };
    syncReferencingBodyCheckboxes(tasks, 'child');
    expect(tasks.parent!.body).toBe('- [x] [[Child]]\n```\n- [ ] [[Child]]\n```\n- [ ] unrelated\n');
  });

  it('unchecks when target is reopened and leaves other tasks untouched', () => {
    const tasks: Record<string, TaskNode> = {
      child: makeTask({ id: 'child', title: 'Child' }),
      parent: makeTask({ id: 'parent', links: ['Child'], body: '- [x] [[Child]]\n' }),
    };
    syncReferencingBodyCheckboxes(tasks, 'child');
    expect(tasks.parent!.body).toBe('- [ ] [[Child]]\n');
  });
});

describe('syncReferencingBodyWikilinks', () => {
  it('is a no-op when the title is unchanged', () => {
    const parent = makeTask({ id: 'p', links: ['Old'], body: '- [[Old]]\n' });
    const tasks: Record<string, TaskNode> = { p: parent };
    syncReferencingBodyWikilinks(tasks, 'x', 'Old', 'Old', toTaskMap([parent]));
    expect(tasks.p).toBe(parent);
  });

  it('rewrites wikilinks pointing at the renamed task', () => {
    const before = makeTask({ id: 'c', title: 'Old' });
    const parent = makeTask({ id: 'p', title: 'P', links: ['Old'], body: '- [ ] [[Old]]\n' });
    const pre = toTaskMap([before, parent]);
    const tasks: Record<string, TaskNode> = { c: { ...before, title: 'New' }, p: parent };
    syncReferencingBodyWikilinks(tasks, 'c', 'Old', 'New', pre);
    expect(tasks.p!.body).toContain('New');
    expect(tasks.p!.body).not.toContain('[[Old]]');
  });

  it('upgrades title-based wikilinks and head links to explicit taskId when the new title contains # or | (141)', () => {
    const before = makeTask({ id: 'task-delim-1', title: 'Release Plan' });
    const parent = makeTask({
      id: 'parent-1',
      title: 'Parent',
      links: ['Release Plan'],
      body: '- [ ] [[Release Plan]]\n- [ ] [[Release Plan#Milestones|Custom Alias]]\n',
    });
    const pre = toTaskMap([before, parent]);
    const newTitle = 'Release #2 | Final';
    const tasks: Record<string, TaskNode> = {
      'task-delim-1': { ...before, title: newTitle },
      'parent-1': parent,
    };
    syncReferencingBodyWikilinks(tasks, 'task-delim-1', 'Release Plan', newTitle, pre);

    expect(tasks['parent-1']!.body).toContain('[[task-delim-1|Release #2 | Final]]');
    expect(tasks['parent-1']!.body).toContain('[[task-delim-1#Milestones|Custom Alias]]');
    expect(tasks['parent-1']!.links).toEqual(['task-delim-1']);
    expect(coreBarrel.extractWikilinks(tasks['parent-1']!.body!)).toEqual(['task-delim-1']);
  });

  it('upgrades title-based wikilinks on bracketed/sanitized titles and title collisions, and keeps sanitized ID aliases synced on chained renames (149)', () => {
    const child = makeTask({ id: 'child-1', title: 'Alpha' });
    const other = makeTask({ id: 'other-1', title: 'Shared Name' });
    const parent = makeTask({
      id: 'parent-1',
      title: 'Parent',
      links: ['Alpha'],
      body: '- [ ] [[Alpha]]\n- [ ] [[Alpha#Notes|Keep Alias]]\n',
    });

    // 1. Rename to a title containing nested wikilink brackets: must upgrade to explicit ID, no dangling link.
    const pre1 = toTaskMap([child, other, parent]);
    const tasks: Record<string, TaskNode> = {
      'child-1': { ...child, title: 'Review [[PR]]' },
      'other-1': other,
      'parent-1': parent,
    };
    syncReferencingBodyWikilinks(tasks, 'child-1', 'Alpha', 'Review [[PR]]', pre1);
    expect(tasks['parent-1']!.body).toBe(
      '- [ ] [[child-1|Review [PR]]]\n- [ ] [[child-1#Notes|Keep Alias]]\n',
    );
    expect(tasks['parent-1']!.links).toEqual(['child-1']);

    // 2. Chained rename away from the sanitized title: [[child-1|Review [PR]]] must update instead of staying stale.
    const pre2 = toTaskMap(Object.values(tasks));
    tasks['child-1'] = { ...tasks['child-1']!, title: 'Ship Release' };
    syncReferencingBodyWikilinks(tasks, 'child-1', 'Review [[PR]]', 'Ship Release', pre2);
    expect(tasks['parent-1']!.body).toBe(
      '- [ ] [[child-1|Ship Release]]\n- [ ] [[child-1#Notes|Keep Alias]]\n',
    );

    // 3. Rename a bare title link to collide with another existing task's title: must upgrade to explicit ID, not hijack.
    const parent2 = makeTask({
      id: 'parent-2',
      title: 'Parent 2',
      links: ['Ship Release'],
      body: '- [ ] [[Ship Release]]\n',
    });
    tasks['parent-2'] = parent2;
    const pre3 = toTaskMap(Object.values(tasks));
    tasks['child-1'] = { ...tasks['child-1']!, title: 'Shared Name' };
    syncReferencingBodyWikilinks(tasks, 'child-1', 'Ship Release', 'Shared Name', pre3);
    expect(tasks['parent-2']!.body).toBe('- [ ] [[child-1|Shared Name]]\n');
    expect(tasks['parent-2']!.links).toEqual(['child-1']);
  });
});

describe('insertWikilinkLineIntoBody', () => {
  const a = makeTask({ id: 'a', title: 'A' });
  const n = makeTask({ id: 'n', title: 'N' });
  const map = toTaskMap([a, n]);

  it('creates a default heading body when none exists', () => {
    const out = insertWikilinkLineIntoBody(undefined, 'Parent', 'n', 'N', map, {});
    expect(out).toBe('# Parent\n\n- [[n|N]]\n');
  });

  it('inserts after a referenced sibling and marks done items', () => {
    const body = '# P\n- [ ] [[A]]\n- [ ] tail\n';
    const out = insertWikilinkLineIntoBody(body, 'P', 'n', 'N', map, { afterTaskId: 'a' }, 'done');
    const lines = out.trimEnd().split('\n');
    expect(lines[1]).toBe('- [ ] [[A]]');
    expect(lines[2]).toBe('- [x] [[n|N]]');
    expect(lines[3]).toBe('- [ ] tail');
  });
});

describe('swapLinkedLinesInBody', () => {
  const a = makeTask({ id: 'a', title: 'A' });
  const b = makeTask({ id: 'b', title: 'B' });
  const map = toTaskMap([a, b]);

  it('returns falsy bodies untouched', () => {
    expect(swapLinkedLinesInBody(undefined, 'a', 'b', map)).toBeUndefined();
    expect(swapLinkedLinesInBody('', 'a', 'b', map)).toBe('');
  });

  it('swaps the two lines that reference the tasks and preserves the rest', () => {
    const body = '# P\n- [ ] [[A]]\nmid\n- [ ] [[B]]\n';
    expect(swapLinkedLinesInBody(body, 'a', 'b', map)).toBe('# P\n- [ ] [[B]]\nmid\n- [ ] [[A]]\n');
  });

  it('ignores references inside code fences', () => {
    const body = '```\n- [ ] [[A]]\n- [ ] [[B]]\n```\n';
    expect(swapLinkedLinesInBody(body, 'a', 'b', map)).toBe(body);
  });

  it('produces identical insert, swap, and merge results with or without a pre-built TaskLinkIndex (177)', () => {
    const a = makeTask({ id: 'a-id', title: 'Alpha Title' });
    const b = makeTask({ id: 'b-id', title: 'Beta Title' });
    const c = makeTask({ id: 'c-id', title: 'Gamma Title' });
    const map = toTaskMap([a, b, c]);
    const index = buildTaskLinkIndex(map);

    const body = '# Parent\n- [ ] [[Alpha Title]]\n- [ ] [[Beta Title]]\n';
    expect(
      insertWikilinkLineIntoBody(body, 'Parent', c.id, c.title, map, { afterTaskId: a.id }, 'todo', index),
    ).toBe(
      insertWikilinkLineIntoBody(body, 'Parent', c.id, c.title, map, { afterTaskId: a.id }, 'todo'),
    );
    expect(swapLinkedLinesInBody(body, a.id, b.id, map, index)).toBe(
      swapLinkedLinesInBody(body, a.id, b.id, map),
    );
    expect(
      mergeParentBodyAndHeadLinks(['Alpha Title', 'Unresolved Note'], ['a-id', 'Beta Title'], map, undefined, index),
    ).toEqual(
      mergeParentBodyAndHeadLinks(['Alpha Title', 'Unresolved Note'], ['a-id', 'Beta Title'], map),
    );
  });
});

describe('core barrel export parity (index.ts -> body-sync.ts)', () => {
  it('re-exports all body-sync functions from the public core barrel', () => {
    const expectedExportNames = [
      'filterBodyLinesOutsideCodeFences',
      'insertWikilinkLineIntoBody',
      'mergeParentBodyAndHeadLinks',
      'stripPathAndMdSuffix',
      'swapLinkedLinesInBody',
      'syncReferencingBodyCheckboxes',
      'syncReferencingBodyWikilinks',
      'unlinkTasksFromParentBody',
    ] as const;

    for (const name of expectedExportNames) {
      expect(coreBarrel[name], `Expected ${name} to be exported from src/core/index.ts`).toBe(
        directModule[name],
      );
    }
  });
});
