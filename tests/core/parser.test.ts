import { describe, expect, it } from 'vitest';
import {
  DURATION_STEPS_MINUTES,
  extractWikilinks,
  generateTaskId,
  parseDueInput,
  parseTaskMarkdown,
  reconcileEngineState,
  sanitizeSlug,
  serializeTaskMarkdown,
  stepDurationDown,
  stepDurationUp,
  toFilename,
  type TaskNode,
} from '../../src/core/index.js';

describe('Parser, serializer, IDs & duration stepping', () => {
  it('parses strict Checkpoint v1 YAML frontmatter and extracts deduplicated wikilinks', () => {
    const md = [
      '---',
      'id: "2026-11-19-1723-a1b2-task-slug"',
      'title: "The raw text exactly as you typed it"',
      'status: todo                      # Strictly: todo | done',
      'anchored: true                    # Stone',
      'due: "2026-11-19T18:00:00"',
      'duration: 45',
      'links: []',
      '---',
      '',
      '# The raw text exactly as you typed it',
      '',
      'Related: [[subtask-1]], [[subtask-2|Second]], [[subtask-1#Details]]',
    ].join('\n');

    const task = parseTaskMarkdown(md);
    expect(task.id).toBe('2026-11-19-1723-a1b2-task-slug');
    expect(task.title).toBe('The raw text exactly as you typed it');
    expect(task.status).toBe('todo');
    expect(task.anchored).toBe(true);
    expect(task.due).toBe('2026-11-19T18:00:00');
    expect(task.duration).toBe(45);
    expect(task.links).toEqual(['subtask-1', 'subtask-2']);
  });

  it('round-trips a TaskNode through serializeTaskMarkdown and parseTaskMarkdown', () => {
    const original: TaskNode = {
      id: '2026-11-19-1723-a1b2-meeting',
      title: 'Meeting about "important" topic',
      status: 'todo',
      anchored: true,
      due: '2026-11-19T18:00:00',
      duration: 30,
      links: ['prep-1', 'prep-2'],
      body: '# Meeting about "important" topic\n\n- [[prep-1]]\n- [[prep-2|Preparation]]\n',
    };

    const serialized = serializeTaskMarkdown(original);
    const parsed = parseTaskMarkdown(serialized);

    expect(parsed).toEqual(original);
  });

  it('rejects invalid status or anchored tasks missing due', () => {
    const badStatus = [
      '---',
      'id: "x"',
      'title: "Bad"',
      'status: in-progress',
      'anchored: false',
      'duration: 30',
      'links: []',
      '---',
      '# Bad',
    ].join('\n');
    expect(() => parseTaskMarkdown(badStatus)).toThrow(/status/i);

    const missingDue = [
      '---',
      'id: "x"',
      'title: "Stone"',
      'status: todo',
      'anchored: true',
      'duration: 30',
      'links: []',
      '---',
      '# Stone',
    ].join('\n');
    expect(() => parseTaskMarkdown(missingDue)).toThrow(/due/i);
  });

  it('extracts wikilinks cleanly with alias and heading stripping', () => {
    expect(
      extractWikilinks('See [[alpha]], [[beta#heading]], [[alpha|dup]], and [[gamma#sec|Alias]].'),
    ).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('generates deterministic filenames and diacritic-safe ASCII slugs', () => {
    expect(sanitizeSlug('Café résumé naïve! 2026')).toBe('cafe-resume-naive-2026');
    expect(sanitizeSlug('   !!!   ')).toBe('untitled');

    const id = generateTaskId('Task slug', new Date(2026, 10, 19, 17, 23), 'a1b2');
    expect(id).toBe('2026-11-19-1723-a1b2-task-slug');
    expect(toFilename(id)).toBe('2026-11-19-1723-a1b2-task-slug.md');
  });

  it('preserves extra Obsidian YAML frontmatter properties (tags, aliases, scalars, nested blocks) on round-trip', () => {
    const md = [
      '---',
      'id: "2026-11-22-0100-x1y2-obsidian-props"',
      'title: "Deep work session"',
      'status: todo',
      'anchored: false',
      'duration: 45',
      'links: []',
      'tags:',
      '  - work',
      '  - deep-focus',
      'aliases: ["Deep Work", "Focus Block"]',
      'project: "Stream & Stones"',
      'priority: 1',
      'meta:',
      '  owner: ivan',
      '  energy: high',
      '---',
      '',
      '# Deep work session',
      '',
      'Notes here.',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(md);
    expect(parsed.extraFrontmatter).toEqual([
      'tags:',
      '  - work',
      '  - deep-focus',
      'aliases: ["Deep Work", "Focus Block"]',
      'project: "Stream & Stones"',
      'priority: 1',
      'meta:',
      '  owner: ivan',
      '  energy: high',
    ]);

    // Modify a Stream & Stones core field (duration + status) and re-serialize
    const updated: TaskNode = { ...parsed, duration: 60, status: 'done' };
    const serialized = serializeTaskMarkdown(updated);

    expect(serialized).toContain('duration: 60');
    expect(serialized).toContain('status: done');
    expect(serialized).toContain('tags:\n  - work\n  - deep-focus');
    expect(serialized).toContain('aliases: ["Deep Work", "Focus Block"]');
    expect(serialized).toContain('project: "Stream & Stones"');
    expect(serialized).toContain('meta:\n  owner: ivan\n  energy: high');

    // Second round-trip produces the exact updated TaskNode
    expect(parseTaskMarkdown(serialized)).toEqual(updated);
  });

  it('preserves 0-indented YAML block sequences for extra properties and parses quoted duration/anchored scalars', () => {
    const md = [
      '---',
      'id: "2026-11-22-0300-y001-zero-indent"',
      'title: "Zero-indent tags task"',
      'status: todo',
      'anchored: "false"',
      'duration: "45"',
      'links: []',
      'tags:',
      '- work',
      '- urgent',
      '---',
      '',
      '# Zero-indent tags task',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(md);
    expect(parsed.anchored).toBe(false);
    expect(parsed.duration).toBe(45);
    expect(parsed.extraFrontmatter).toEqual(['tags:', '- work', '- urgent']);

    const roundTrip = parseTaskMarkdown(serializeTaskMarkdown(parsed));
    expect(roundTrip).toEqual(parsed);
  });

  it('round-trips literal backslashes (\\n, \\", trailing \\) and tolerates empty/tilde YAML due values', () => {
    const backslashTask: TaskNode = {
      id: '2026-11-22-0400-esc1-windows-path',
      title: 'Fix C:\\new-folder\\"notes"\\',
      status: 'todo',
      anchored: false,
      duration: 15,
      links: [],
      body: '# Fix C:\\new-folder\\"notes"\\\n',
    };

    const serialized = serializeTaskMarkdown(backslashTask);
    expect(parseTaskMarkdown(serialized)).toEqual(backslashTask);

    const withInlineCommentAndEmptyDue = [
      '---',
      'id: "2026-11-22-0400-esc2-trailing"',
      'title: "Path C:\\\\" # trailing comment',
      'status: todo',
      'anchored: false',
      'due: ""',
      'duration: 20',
      'links: ["a\\\\", "b"]',
      '---',
      '',
      '# Path C:\\',
      '',
    ].join('\n');
    const parsedA = parseTaskMarkdown(withInlineCommentAndEmptyDue);
    expect(parsedA.title).toBe('Path C:\\');
    expect(parsedA.due).toBeUndefined();
    expect(parsedA.links).toEqual(['a\\', 'b']);

    const withTildeDue = withInlineCommentAndEmptyDue.replace('due: ""', 'due: ~');
    expect(parseTaskMarkdown(withTildeDue).due).toBeUndefined();

    // Round-trip \r / \t escapes and UTF-8 BOM prefix cleanly
    const controlCharTask: TaskNode = {
      id: '2026-11-22-0500-esc3-crlf-tab',
      title: 'Column A\tColumn B\rLine 2',
      status: 'todo',
      anchored: false,
      duration: 10,
      links: [],
      body: '# Column A\n',
    };
    const serializedControl = serializeTaskMarkdown(controlCharTask);
    expect(serializedControl).toContain('title: "Column A\\tColumn B\\rLine 2"');
    expect(parseTaskMarkdown(`\uFEFF${serializedControl}`)).toEqual(controlCharTask);
  });

  it('tolerates trailing spaces on frontmatter delimiters and cleared Obsidian Properties (null/~/empty)', () => {
    const md = [
      '---   ',
      'id: "2026-11-22-0600-obs1-cleared-props"',
      'title: "Cleared Properties Task"',
      'status: todo',
      'anchored: null',
      'due: ~',
      'duration: null',
      'links: []',
      '---  ',
      '',
      '# Cleared Properties Task',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(md);
    expect(parsed.anchored).toBe(false);
    expect(parsed.due).toBeUndefined();
    expect(parsed.duration).toBe(30);

    const emptyScalars = md
      .replace('anchored: null', 'anchored:')
      .replace('duration: null', 'duration: ~');
    const parsedEmpty = parseTaskMarkdown(emptyScalars);
    expect(parsedEmpty.anchored).toBe(false);
    expect(parsedEmpty.duration).toBe(30);

    // Invalid non-null values (including 0 or negative duration) are strictly rejected
    expect(() =>
      parseTaskMarkdown(md.replace('duration: null', 'duration: 0')),
    ).toThrow(/duration/i);
    expect(() =>
      parseTaskMarkdown(md.replace('duration: null', 'duration: -5')),
    ).toThrow(/duration/i);
    expect(() =>
      parseTaskMarkdown(md.replace('anchored: null', 'anchored: maybe')),
    ).toThrow(/anchored/i);
  });

  it('unwraps Obsidian Properties wikilink entries in YAML links and tolerates case-insensitive Null/True/False', () => {
    const md = [
      '---',
      'id: "2026-11-22-0630-obs2-wikilink-props"',
      'title: "Properties Links Task"',
      'status: todo',
      'anchored: TRUE',
      'due: "2026-11-22T18:00:00"',
      'duration: Null',
      'links:',
      '  - "[[2026-11-22-0630-sub1-alpha]]"',
      '  - "[[2026-11-22-0630-sub2-beta|Beta Alias]]"',
      '  - "[[2026-11-22-0630-sub1-alpha#Heading]]"',
      '  - "plain-id"',
      '---',
      '',
      '# Properties Links Task',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(md);
    expect(parsed.anchored).toBe(true);
    expect(parsed.duration).toBe(30);
    expect(parsed.links).toEqual([
      '2026-11-22-0630-sub1-alpha',
      '2026-11-22-0630-sub2-beta',
      'plain-id',
    ]);

    const unanchoredCase = md
      .replace('anchored: TRUE', 'anchored: FALSE')
      .replace('due: "2026-11-22T18:00:00"', 'due: NULL');
    const parsedUnanchored = parseTaskMarkdown(unanchoredCase);
    expect(parsedUnanchored.anchored).toBe(false);
    expect(parsedUnanchored.due).toBeUndefined();
  });

  it('tolerates empty YAML list items in links/extra properties and case-insensitive status scalars', () => {
    const md = [
      '---',
      'id: "2026-11-22-0700-obs3-empty-dash"',
      'title: "Empty Dash Task"',
      'status: TODO',
      'anchored: false',
      'duration: 20',
      'links:',
      '  -',
      '  -   ',
      '  - "[[sub-1]]"',
      'tags:',
      '- work',
      '-',
      '---',
      '',
      '# Empty Dash Task',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(md);
    expect(parsed.status).toBe('todo');
    expect(parsed.links).toEqual(['sub-1']);
    expect(parsed.extraFrontmatter).toEqual(['tags:', '- work', '-']);

    const doneParsed = parseTaskMarkdown(md.replace('status: TODO', 'status: Done'));
    expect(doneParsed.status).toBe('done');
  });

  it('keeps unquoted bracketed scalar titles as strings, enforces strict parseDueInput, and deduplicates tasks in reconcileEngineState', () => {
    const bracketTitleMd = [
      '---',
      'id: "2026-11-22-0730-br01-wip"',
      'title: [WIP]',
      'status: todo',
      'anchored:',
      'due:',
      'duration:',
      'links: []',
      '---',
      '',
      '# [WIP]',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(bracketTitleMd);
    expect(parsed.title).toBe('[WIP]');
    expect(parsed.anchored).toBe(false);
    expect(parsed.due).toBeUndefined();
    expect(parsed.duration).toBe(30);

    // parseDueInput rejects V8 Date.parse quirks like bare numbers ("9", "12") or date-only strings
    const ref = new Date(2026, 10, 22, 17, 23, 0, 0);
    expect(parseDueInput('9:05', ref)).toBe('2026-11-22T09:05:00');
    expect(parseDueInput('2026-11-22T18:30:00', ref)).toBe('2026-11-22T18:30:00');
    expect(parseDueInput('2026-11-22 18:30', ref)).toBe('2026-11-22 18:30');
    expect(() => parseDueInput('9', ref)).toThrow(/invalid due/i);
    expect(() => parseDueInput('12', ref)).toThrow(/invalid due/i);
    expect(() => parseDueInput('2026-11-22', ref)).toThrow(/invalid due/i);

    // reconcileEngineState never enqueues duplicate task IDs twice and leaves unindexed tasks in state.tasks
    const dupA: TaskNode = { ...parsed, title: 'Canonical Copy' };
    const dupB: TaskNode = { ...parsed, title: 'Conflict Copy' };
    const reconciled = reconcileEngineState([dupA, dupB], {
      version: 1,
      phase: 'triage',
      triageQueue: [dupA.id, dupB.id],
      nowOrder: [],
      laterOrder: [],
    });
    expect(reconciled.triageQueue).toEqual([parsed.id]);
    expect(reconciled.tasks[parsed.id]?.title).toBe('Canonical Copy');

    const unindexed = reconcileEngineState([dupA, dupB], null);
    expect(unindexed.triageQueue).toEqual([]);
    expect(unindexed.tasks[parsed.id]?.title).toBe('Canonical Copy');
  });

  it('follows the exact Checkpoint v1 UX duration stepping scale', () => {
    expect([...DURATION_STEPS_MINUTES]).toEqual([
      1, 2, 5, 10, 15, 20, 25, 30, 45, 50, 60, 90, 120, 180, 240, 300,
    ]);
    expect(stepDurationUp(30)).toBe(45);
    expect(stepDurationUp(300)).toBe(300);
    expect(stepDurationDown(30)).toBe(25);
    expect(stepDurationDown(1)).toBe(1);
  });

  it('ignores wikilinks inside fenced code blocks (``` and ~~~) in extractWikilinks and parseTaskMarkdown (079)', () => {
    const body = [
      '# Task with docs',
      '',
      '- [ ] [[real-before]]',
      '```markdown',
      '- [ ] [[fake-in-backticks]]',
      '~~~',
      '[[still-inside-backticks]]',
      '```',
      '~~~text',
      '- [[fake-in-tildes]]',
      '~~~',
      'And [[real-after|Alias]].',
    ].join('\n');

    expect(extractWikilinks(body)).toEqual(['real-before', 'real-after']);

    const md = [
      '---',
      'id: "task-code-fence"',
      'title: "Task with docs"',
      'status: todo',
      'anchored: false',
      'duration: 30',
      'links: []',
      '---',
      '',
      body,
      '',
    ].join('\n');
    const parsed = parseTaskMarkdown(md);
    expect(parsed.links).toEqual(['real-before', 'real-after']);
  });

  it('handles mid-word apostrophes in unquoted YAML scalars/arrays and rejects impossible calendar due dates (088)', () => {
    const md = [
      '---',
      'id: "yaml-apostrophe-test"',
      "title: Don't forget # trailing comment",
      'status: todo',
      'anchored: false',
      'duration: 30',
      "links: [Alice's Note, Bob's Note] # inline comment",
      '---',
      '',
      "# Don't forget",
      '',
    ].join('\n');
    const parsed = parseTaskMarkdown(md);
    expect(parsed.title).toBe("Don't forget");
    expect(parsed.links).toEqual(["Alice's Note", "Bob's Note"]);

    // Impossible calendar dates (e.g. Feb 30, Apr 31) must be rejected by both parseTaskMarkdown and parseDueInput
    const badDueMd = [
      '---',
      'id: "bad-feb-30"',
      'title: "Impossible Stone"',
      'status: todo',
      'anchored: true',
      'due: "2026-02-30T10:00:00"',
      'duration: 30',
      'links: []',
      '---',
      '# Impossible Stone',
    ].join('\n');
    expect(() => parseTaskMarkdown(badDueMd)).toThrow(/due/i);
    expect(() => parseDueInput('2026-02-30T10:00:00', new Date(2026, 1, 20, 9, 0))).toThrow();
    expect(() => parseDueInput('2026-04-31T10:00:00', new Date(2026, 3, 20, 9, 0))).toThrow();

    // Bracketed titles inside wikilink aliases extract cleanly without regex failure
    expect(
      extractWikilinks('- [ ] [[t1|[WIP] Refactor auth]]\n- [ ] [[t2|Fix [Bug]]]\n[see [[t3]]]\n'),
    ).toEqual(['t1', 't2', 't3']);
  });
});
