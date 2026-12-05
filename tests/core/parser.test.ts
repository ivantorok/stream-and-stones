import { describe, expect, it } from 'vitest';
import * as parserDirect from '../../src/core/parser.js';
import * as coreBarrel from '../../src/core/index.js';
import {
  DURATION_STEPS_MINUTES,
  extractWikilinks,
  findWikilinks,
  generateTaskId,
  hasWikilink,
  parseDueInput,
  parseSemiPreparedTaskMarkdown,
  parseTaskMarkdown,
  reconcileEngineState,
  replaceWikilinks,
  sanitizeSlug,
  sanitizeWikilinkAlias,
  serializeTaskMarkdown,
  stepDurationDown,
  stepDurationUp,
  toFilename,
  type ParseSemiPreparedTaskOptions,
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

    // 0m duration is accepted as a valid non-negative duration
    const parsedZero = parseTaskMarkdown(md.replace('duration: null', 'duration: 0'));
    expect(parsedZero.duration).toBe(0);

    // Invalid non-null values (negative duration or invalid boolean) are strictly rejected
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
      0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50, 60, 90, 120, 180, 240, 300,
    ]);
    expect(stepDurationUp(0)).toBe(1);
    expect(stepDurationUp(30)).toBe(45);
    expect(stepDurationUp(300)).toBe(360);
    expect(stepDurationDown(30)).toBe(25);
    expect(stepDurationDown(1)).toBe(0);
    expect(stepDurationDown(0)).toBe(0);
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

describe('src/core/parser.ts direct pure unit tests', () => {
  describe('Barrel Export Parity (src/core/index.ts -> src/core/parser.ts)', () => {
    it('re-exports all parser runtime functions with exact reference identity', () => {
      expect(coreBarrel.findWikilinks).toBe(parserDirect.findWikilinks);
      expect(coreBarrel.hasWikilink).toBe(parserDirect.hasWikilink);
      expect(coreBarrel.replaceWikilinks).toBe(parserDirect.replaceWikilinks);
      expect(coreBarrel.sanitizeWikilinkAlias).toBe(parserDirect.sanitizeWikilinkAlias);
      expect(coreBarrel.extractWikilinks).toBe(parserDirect.extractWikilinks);
      expect(coreBarrel.parseTaskMarkdown).toBe(parserDirect.parseTaskMarkdown);
      expect(coreBarrel.parseSemiPreparedTaskMarkdown).toBe(
        parserDirect.parseSemiPreparedTaskMarkdown,
      );
      expect(coreBarrel.serializeTaskMarkdown).toBe(parserDirect.serializeTaskMarkdown);
    });
  });

  describe('findWikilinks', () => {
    it('extracts start/end offsets, full match, and inner content for standard wikilinks', () => {
      const text = 'Read [[docs]] and [[tasks/spec#section|Full Spec]] today';
      const matches = findWikilinks(text);
      expect(matches).toEqual([
        {
          start: 5,
          end: 13,
          full: '[[docs]]',
          inner: 'docs',
        },
        {
          start: 18,
          end: 50,
          full: '[[tasks/spec#section|Full Spec]]',
          inner: 'tasks/spec#section|Full Spec',
        },
      ]);
    });

    it('supports bracketed titles and aliases without backtracking failure', () => {
      const text = 'Task [[t1|[WIP] Core refactor]] alongside [[t2|Fix [Issue] in auth]]';
      const matches = findWikilinks(text);
      expect(matches).toHaveLength(2);
      expect(matches[0]).toEqual({
        start: 5,
        end: 31,
        full: '[[t1|[WIP] Core refactor]]',
        inner: 't1|[WIP] Core refactor',
      });
      expect(matches[1]).toEqual({
        start: 42,
        end: 68,
        full: '[[t2|Fix [Issue] in auth]]',
        inner: 't2|Fix [Issue] in auth',
      });
    });

    it('supports single bracket prefixes in target', () => {
      const text = 'See [[[prefix]-task|Title]] now';
      const matches = findWikilinks(text);
      expect(matches).toEqual([
        {
          start: 4,
          end: 27,
          full: '[[[prefix]-task|Title]]',
          inner: '[prefix]-task|Title',
        },
      ]);
    });

    it('recovers from unclosed [[ and matches subsequent valid wikilinks', () => {
      const text = 'Notice [[broken link text then [[valid-task]] done';
      const matches = findWikilinks(text);
      expect(matches).toEqual([
        {
          start: 31,
          end: 45,
          full: '[[valid-task]]',
          inner: 'valid-task',
        },
      ]);
    });

    it('rejects multiline wikilinks (breaks on newline)', () => {
      const text = '[[line1\nline2]]';
      expect(findWikilinks(text)).toEqual([]);
    });

    it('rejects unclosed wikilinks and empty inner brackets', () => {
      expect(findWikilinks('[[unclosed link at end')).toEqual([]);
      expect(findWikilinks('Empty [[]] link')).toEqual([]);
      expect(findWikilinks('No brackets here')).toEqual([]);
    });

    it('handles immediately adjacent wikilinks', () => {
      const text = '[[link1]][[link2]]';
      const matches = findWikilinks(text);
      expect(matches).toHaveLength(2);
      expect(matches[0]?.inner).toBe('link1');
      expect(matches[1]?.inner).toBe('link2');
    });
  });

  describe('hasWikilink', () => {
    it('returns true when valid wikilinks exist and false otherwise', () => {
      expect(hasWikilink('Check [[target]]')).toBe(true);
      expect(hasWikilink('Plain text without links')).toBe(false);
      expect(hasWikilink('Broken [[link without closing')).toBe(false);
      expect(hasWikilink('Empty [[]]')).toBe(false);
    });
  });

  describe('replaceWikilinks', () => {
    it('returns unchanged text when no wikilinks exist', () => {
      expect(replaceWikilinks('Just text', () => 'replaced')).toBe('Just text');
      expect(replaceWikilinks('Broken [[link only', () => 'replaced')).toBe('Broken [[link only');
    });

    it('replaces single and multiple wikilinks preserving surrounding content', () => {
      const input = 'Open [[file1|One]] and [[file2|Two]] please';
      const result = replaceWikilinks(input, (_full, inner) => {
        const [target, alias] = inner.split('|');
        return `[${alias ?? target}](/${target}.md)`;
      });
      expect(result).toBe('Open [One](/file1.md) and [Two](/file2.md) please');
    });
  });

  describe('sanitizeWikilinkAlias', () => {
    it('normalizes whitespace and collapses newlines to single spaces', () => {
      expect(sanitizeWikilinkAlias('line 1\r\nline 2')).toBe('line 1 line 2');
    });

    it('converts double brackets [[ and ]] into single brackets to prevent nested wikilink corruption', () => {
      expect(sanitizeWikilinkAlias('Task [[Important]] Note')).toBe('Task [Important] Note');
      expect(sanitizeWikilinkAlias('[[[A]]] and [[B]]')).toBe('[A] and [B]');
    });

    it('preserves valid single bracket annotations', () => {
      expect(sanitizeWikilinkAlias('[WIP] Refactor')).toBe('[WIP] Refactor');
      expect(sanitizeWikilinkAlias('Fix [BUG-101] in parser')).toBe('Fix [BUG-101] in parser');
      expect(sanitizeWikilinkAlias('Fix [WIP]')).toBe('Fix [WIP]');
    });

    it('neutralizes unbalanced trailing ] so [[id|alias]] never closes early or leaks a stray ] (149)', () => {
      expect(sanitizeWikilinkAlias('Beta ]]')).toBe('Beta )');
      expect(sanitizeWikilinkAlias('End]')).toBe('End)');
      expect(sanitizeWikilinkAlias('[WIP] ]')).toBe('[WIP] )');
      expect(sanitizeWikilinkAlias(']')).toBe(')');
      const link = `[[task-1|${sanitizeWikilinkAlias('Beta ]]')}]]`;
      expect(findWikilinks(link)).toEqual([
        { start: 0, end: link.length, full: link, inner: 'task-1|Beta )' },
      ]);
    });
  });

  describe('parseSemiPreparedTaskMarkdown', () => {
    const dummyAlloc = (title: string) => `alloc-${title.toLowerCase().replace(/\s+/g, '-')}`;

    it('returns upgraded: false when markdown already has valid Checkpoint v1 frontmatter', () => {
      const validMd = [
        '---',
        'id: "task-001"',
        'title: "Existing Valid Task"',
        'status: todo',
        'anchored: false',
        'duration: 25',
        'links: []',
        '---',
        '# Existing Valid Task',
        '',
        'Existing body.',
      ].join('\n');

      const result = parseSemiPreparedTaskMarkdown(validMd, {
        fallbackTitle: 'Fallback',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(false);
      expect(result.task.id).toBe('task-001');
      expect(result.task.title).toBe('Existing Valid Task');
      expect(result.task.duration).toBe(25);
    });

    it('adopts raw markdown without frontmatter, extracting heading title, allocating ID, and extracting wikilinks', () => {
      const rawMd = [
        '# Write architectural overview',
        '',
        'Initial thoughts here.',
        '- [ ] [[subtask-a|Sub A]]',
        '- [ ] [[subtask-b#details]]',
      ].join('\n');

      const result = parseSemiPreparedTaskMarkdown(rawMd, {
        fallbackTitle: 'Fallback Title',
        allocateId: dummyAlloc,
        defaultDurationMinutes: 45,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.id).toBe('alloc-write-architectural-overview');
      expect(result.task.title).toBe('Write architectural overview');
      expect(result.task.status).toBe('todo');
      expect(result.task.anchored).toBe(false);
      expect(result.task.due).toBeUndefined();
      expect(result.task.duration).toBe(45);
      expect(result.task.links).toEqual(['subtask-a', 'subtask-b']);
      expect(result.task.body).toContain('# Write architectural overview');
    });

    it('uses preferredId when provided instead of allocateId', () => {
      const rawMd = '# Note from meeting';
      const result = parseSemiPreparedTaskMarkdown(rawMd, {
        fallbackTitle: 'Untitled',
        allocateId: dummyAlloc,
        preferredId: '2026-11-29-meeting-note',
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.id).toBe('2026-11-29-meeting-note');
      expect(result.task.title).toBe('Note from meeting');
    });

    it('uses fallbackTitle when raw markdown has no heading', () => {
      const noHeadingMd = 'Just some body text without an H1 heading.\nWith [[link-x]].';
      const result = parseSemiPreparedTaskMarkdown(noHeadingMd, {
        fallbackTitle: 'Imported Note',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.id).toBe('alloc-imported-note');
      expect(result.task.title).toBe('Imported Note');
      expect(result.task.links).toEqual(['link-x']);
    });

    it('falls back to "Untitled" when both heading and fallbackTitle are empty', () => {
      const result = parseSemiPreparedTaskMarkdown('', {
        fallbackTitle: '   ',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.title).toBe('Untitled');
      expect(result.task.id).toBe('alloc-untitled');
      expect(result.task.body).toBe('# Untitled\n');
    });

    it('upgrades partial frontmatter preserving custom YAML properties and parsing partial duration/status', () => {
      const partialMd = [
        '---',
        'duration: 60',
        'status: done',
        'tags:',
        '  - design',
        '  - review',
        'project: Stream',
        '---',
        '# Design Sprint Review',
        'Body content.',
      ].join('\n');

      const result = parseSemiPreparedTaskMarkdown(partialMd, {
        fallbackTitle: 'Fallback',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.title).toBe('Design Sprint Review');
      expect(result.task.duration).toBe(60);
      expect(result.task.status).toBe('done');
      expect(result.task.extraFrontmatter).toEqual([
        'tags:',
        '  - design',
        '  - review',
        'project: Stream',
      ]);
    });

    it('parses valid anchored and due from semi-prepared frontmatter', () => {
      const stoneMd = [
        '---',
        'anchored: true',
        'due: "2026-11-29T16:00:00"',
        '---',
        '# Fixed Deadline Task',
      ].join('\n');

      const result = parseSemiPreparedTaskMarkdown(stoneMd, {
        fallbackTitle: 'Deadline',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.anchored).toBe(true);
      expect(result.task.due).toBe('2026-11-29T16:00:00');
    });

    it('resets anchored to false when due is invalid or missing in semi-prepared frontmatter', () => {
      const badDueMd = [
        '---',
        'anchored: true',
        'due: "invalid-timestamp"',
        '---',
        '# Should Not Fail Task',
      ].join('\n');

      const result = parseSemiPreparedTaskMarkdown(badDueMd, {
        fallbackTitle: 'Task',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.anchored).toBe(false);
      expect(result.task.due).toBeUndefined();
    });

    it('handles UTF-8 BOM in semi-prepared markdown', () => {
      const bomMd = '\ufeff# BOM Document\nContent';
      const result = parseSemiPreparedTaskMarkdown(bomMd, {
        fallbackTitle: 'Fallback',
        allocateId: dummyAlloc,
      });

      expect(result.upgraded).toBe(true);
      expect(result.task.title).toBe('BOM Document');
    });
  });

  describe('parseTaskMarkdown & serializeTaskMarkdown validation errors & edge cases', () => {
    it('throws when markdown is missing YAML frontmatter delimited by "---"', () => {
      expect(() => parseTaskMarkdown('No frontmatter at all')).toThrow(/missing valid YAML frontmatter/i);
      expect(() => parseTaskMarkdown('---\nid: "1"\n')).toThrow(/missing valid YAML frontmatter/i);
    });

    it('throws when id or title are missing or empty', () => {
      const missingId = [
        '---',
        'title: "No ID"',
        'status: todo',
        '---',
        '# No ID',
      ].join('\n');
      expect(() => parseTaskMarkdown(missingId)).toThrow(/field "id" is required/i);

      const emptyTitle = [
        '---',
        'id: "valid-id"',
        'title: ""',
        'status: todo',
        '---',
      ].join('\n');
      expect(() => parseTaskMarkdown(emptyTitle)).toThrow(/field "title" is required/i);
    });

    it('throws when status is not "todo" or "done"', () => {
      const invalidStatus = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: "in_progress"',
        '---',
        '# T1',
      ].join('\n');
      expect(() => parseTaskMarkdown(invalidStatus)).toThrow(/status.*must be "todo" or "done"/i);
    });

    it('throws when anchored is true but due is missing or invalid ISO timestamp', () => {
      const missingDue = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: todo',
        'anchored: true',
        '---',
        '# T1',
      ].join('\n');
      expect(() => parseTaskMarkdown(missingDue)).toThrow(/due.*is required when "anchored" is true/i);

      const invalidIso = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: todo',
        'anchored: true',
        'due: "not-a-timestamp"',
        '---',
        '# T1',
      ].join('\n');
      expect(() => parseTaskMarkdown(invalidIso)).toThrow(/valid ISO timestamp/i);
    });

    it('accepts duration: 0 and throws when duration is negative or non-finite', () => {
      const zeroDuration = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: todo',
        'duration: 0',
        '---',
        '# T1',
      ].join('\n');
      expect(parseTaskMarkdown(zeroDuration).duration).toBe(0);

      const negativeDuration = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: todo',
        'duration: -1',
        '---',
        '# T1',
      ].join('\n');
      expect(() => parseTaskMarkdown(negativeDuration)).toThrow(/duration.*must be a non-negative number/i);

      const nonFiniteDuration = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: todo',
        'duration: "abc"',
        '---',
        '# T1',
      ].join('\n');
      expect(() => parseTaskMarkdown(nonFiniteDuration)).toThrow(/duration.*must be a non-negative number/i);
    });

    it('throws when anchored is not a valid boolean', () => {
      const badAnchored = [
        '---',
        'id: "t1"',
        'title: "T1"',
        'status: todo',
        'anchored: "maybe"',
        '---',
        '# T1',
      ].join('\n');
      expect(() => parseTaskMarkdown(badAnchored)).toThrow(/field "anchored" must be "true" or "false"/i);
    });

    it('handles UTF-8 BOM in parseTaskMarkdown cleanly', () => {
      const bomMd = [
        '\ufeff---',
        'id: "bom-task"',
        'title: "BOM Task"',
        'status: todo',
        '---',
        '# BOM Task',
      ].join('\n');
      const task = parseTaskMarkdown(bomMd);
      expect(task.id).toBe('bom-task');
      expect(task.title).toBe('BOM Task');
    });

    it('serializeTaskMarkdown throws if anchored task has no due date', () => {
      const badTask: TaskNode = {
        id: 't-bad',
        title: 'Bad Task',
        status: 'todo',
        anchored: true,
        duration: 30,
        links: [],
      };
      expect(() => serializeTaskMarkdown(badTask)).toThrow(/without a "due" timestamp/i);
    });

    it('serializeTaskMarkdown throws if status is invalid', () => {
      const badTask: any = {
        id: 't-bad',
        title: 'Bad Task',
        status: 'invalid-status',
        anchored: false,
        duration: 30,
        links: [],
      };
      expect(() => serializeTaskMarkdown(badTask)).toThrow(/invalid status/i);
    });

    it('serializeTaskMarkdown filters self-referential links from frontmatter links', () => {
      const selfRefTask: TaskNode = {
        id: 'self-task',
        title: 'Self Ref Task',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: ['other-task', 'self-task'],
        body: '# Self Ref Task\n\n- [[other-task]]\n- [[self-task]]',
      };
      const serialized = serializeTaskMarkdown(selfRefTask);
      const linksLine = serialized
        .split('\n')
        .find((l) => l.startsWith('links:'))!;
      expect(linksLine).toBe('links: ["other-task"]');
    });

    it('serializeTaskMarkdown escapes quotes, tabs, newlines, and backslashes', () => {
      const specialTask: TaskNode = {
        id: 'special-id',
        title: 'Quote "Test" & Tab\tSpecial',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: ['link "with quotes"'],
        body: '# Quote "Test" & Tab\tSpecial\n',
      };
      const serialized = serializeTaskMarkdown(specialTask);
      expect(serialized).toContain('title: "Quote \\"Test\\" & Tab\\tSpecial"');
      expect(serialized).toContain('links: ["link \\"with quotes\\""]');
      const parsed = parseTaskMarkdown(serialized);
      expect(parsed.title).toBe(specialTask.title);
      expect(parsed.links).toEqual(specialTask.links);
    });

    it('round-trips completedAt frontmatter and rejects invalid completedAt timestamps', () => {
      const doneTask: TaskNode = {
        id: 'done-ts',
        title: 'Done With Timestamp',
        status: 'done',
        anchored: false,
        completedAt: '2026-12-01T09:15:00.000Z',
        duration: 25,
        links: [],
        body: '# Done With Timestamp\n',
      };
      const serialized = serializeTaskMarkdown(doneTask);
      expect(serialized).toContain('completedAt: "2026-12-01T09:15:00.000Z"');
      const parsed = parseTaskMarkdown(serialized);
      expect(parsed.completedAt).toBe('2026-12-01T09:15:00.000Z');
      expect(parsed.extraFrontmatter).toBeUndefined();

      const badMd = serialized.replace('2026-12-01T09:15:00.000Z', 'not-a-date');
      expect(() => parseTaskMarkdown(badMd)).toThrow(
        'Frontmatter field "completedAt" is not a valid ISO timestamp: "not-a-date".',
      );
    });

    it('does not treat body lines after an empty frontmatter block as YAML frontmatter (150)', () => {
      const spoofed = '---\n---\nid: "spoof"\ntitle: "Spoof"\n---\n';
      expect(() => parseTaskMarkdown(spoofed)).toThrow('Frontmatter field "id" is required.');
    });
  });
});
