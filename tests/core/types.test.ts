import { describe, expect, it } from 'vitest';
import * as coreIndex from '../../src/core/index.js';
import {
  buildExternalTaskId,
  cloneTaskNode,
  DEFAULT_DURATION_MINUTES,
  DURATION_STEPS_MINUTES,
  generateRandomSuffix,
  generateTaskId,
  isSafeManagedTaskId,
  normalizeDuration,
  sanitizeSlug,
  stepDurationDown,
  stepDurationUp,
  toFilename,
  type TaskNode,
} from '../../src/core/types.js';

describe('core/types.ts — Core Data Structures, Stepping, and Identifiers', () => {
  describe('Barrel Export Parity', () => {
    it('re-exports all types and utilities identically from src/core/index.ts', () => {
      expect(coreIndex.cloneTaskNode).toBe(cloneTaskNode);
      expect(coreIndex.DEFAULT_DURATION_MINUTES).toBe(DEFAULT_DURATION_MINUTES);
      expect(coreIndex.DURATION_STEPS_MINUTES).toBe(DURATION_STEPS_MINUTES);
      expect(coreIndex.stepDurationUp).toBe(stepDurationUp);
      expect(coreIndex.stepDurationDown).toBe(stepDurationDown);
      expect(coreIndex.sanitizeSlug).toBe(sanitizeSlug);
      expect(coreIndex.generateRandomSuffix).toBe(generateRandomSuffix);
      expect(coreIndex.generateTaskId).toBe(generateTaskId);
      expect(coreIndex.isSafeManagedTaskId).toBe(isSafeManagedTaskId);
      expect(coreIndex.toFilename).toBe(toFilename);
      expect(coreIndex.normalizeDuration).toBe(normalizeDuration);
    });
  });

  describe('cloneTaskNode', () => {
    it('deep clones the task and isolates links array from mutation', () => {
      const original: TaskNode = {
        id: 'task-1',
        title: 'Original Title',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: ['link-a', 'link-b'],
        due: '2026-11-30T10:00:00',
        body: 'Task body description',
      };

      const cloned = cloneTaskNode(original);

      expect(cloned).toEqual(original);
      expect(cloned).not.toBe(original);
      expect(cloned.links).not.toBe(original.links);

      cloned.links.push('link-c');
      expect(original.links).toEqual(['link-a', 'link-b']);
      expect(cloned.links).toEqual(['link-a', 'link-b', 'link-c']);
    });

    it('deep clones extraFrontmatter array when non-empty', () => {
      const original: TaskNode = {
        id: 'task-extra',
        title: 'Frontmatter Task',
        status: 'todo',
        anchored: true,
        duration: 45,
        links: [],
        extraFrontmatter: ['tags: [focus, urgent]', 'author: alice'],
      };

      const cloned = cloneTaskNode(original);

      expect(cloned.extraFrontmatter).toEqual(original.extraFrontmatter);
      expect(cloned.extraFrontmatter).not.toBe(original.extraFrontmatter);

      cloned.extraFrontmatter!.push('priority: high');
      expect(original.extraFrontmatter).toEqual(['tags: [focus, urgent]', 'author: alice']);
      expect(cloned.extraFrontmatter).toEqual([
        'tags: [focus, urgent]',
        'author: alice',
        'priority: high',
      ]);
    });

    it('deletes or omits extraFrontmatter property if undefined or empty array', () => {
      const emptyFrontmatter: TaskNode = {
        id: 'task-empty-fm',
        title: 'Empty FM',
        status: 'done',
        anchored: false,
        duration: 15,
        links: [],
        extraFrontmatter: [],
      };

      const clonedEmpty = cloneTaskNode(emptyFrontmatter);
      expect('extraFrontmatter' in clonedEmpty).toBe(false);
      expect(clonedEmpty.extraFrontmatter).toBeUndefined();

      const noFrontmatter: TaskNode = {
        id: 'task-no-fm',
        title: 'No FM',
        status: 'todo',
        anchored: false,
        duration: 20,
        links: [],
      };

      const clonedNoFm = cloneTaskNode(noFrontmatter);
      expect('extraFrontmatter' in clonedNoFm).toBe(false);
      expect(clonedNoFm.extraFrontmatter).toBeUndefined();
    });
  });

  describe('DEFAULT_DURATION_MINUTES & DURATION_STEPS_MINUTES scale', () => {
    it('defines 30 minutes as DEFAULT_DURATION_MINUTES', () => {
      expect(DEFAULT_DURATION_MINUTES).toBe(30);
    });

    it('defines exactly the 17 discrete stepping values in ascending order starting at 0m', () => {
      const expected = [
        0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50, 60, 90, 120, 180, 240, 300,
      ];
      expect([...DURATION_STEPS_MINUTES]).toEqual(expected);
      expect(DURATION_STEPS_MINUTES.length).toBe(17);
    });
  });

  describe('stepDurationUp', () => {
    it('steps up cleanly across all consecutive values in the stepping scale', () => {
      for (let i = 0; i < DURATION_STEPS_MINUTES.length - 1; i++) {
        const current = DURATION_STEPS_MINUTES[i]!;
        const expectedNext = DURATION_STEPS_MINUTES[i + 1]!;
        expect(stepDurationUp(current)).toBe(expectedNext);
      }
    });

    it('clamps at the maximum scale boundary (300m / 5 hours)', () => {
      expect(stepDurationUp(300)).toBe(360);
      expect(stepDurationUp(350)).toBe(410);
      expect(stepDurationUp(1000)).toBe(1060);
    });

    it('continues in 60-minute increments beyond the last discrete step', () => {
      expect(stepDurationUp(300)).toBe(360);
      expect(stepDurationUp(360)).toBe(420);
      expect(stepDurationUp(420)).toBe(480);
      expect(stepDurationUp(600)).toBe(660);
      expect(stepDurationUp(1380)).toBe(1440);
    });

    it('caps at 1440 minutes (24 hours)', () => {
      expect(stepDurationUp(1440)).toBe(1440);
      expect(stepDurationUp(1500)).toBe(1440);
      expect(stepDurationUp(Number.NaN)).toBe(0);
      expect(stepDurationUp(Number.POSITIVE_INFINITY)).toBe(1440);
    });

    it('steps up from 0m to 1m and returns the first step (0m) when duration is negative', () => {
      expect(stepDurationUp(0)).toBe(1);
      expect(stepDurationUp(-15)).toBe(0);
    });

    it('selects the next highest step for arbitrary non-standard durations', () => {
      expect(stepDurationUp(3)).toBe(5);
      expect(stepDurationUp(7)).toBe(10);
      expect(stepDurationUp(12)).toBe(15);
      expect(stepDurationUp(35)).toBe(45);
      expect(stepDurationUp(75)).toBe(90);
      expect(stepDurationUp(150)).toBe(180);
      expect(stepDurationUp(250)).toBe(300);
    });
  });

  describe('stepDurationDown', () => {
    it('steps down cleanly across all consecutive values in the stepping scale', () => {
      for (let i = DURATION_STEPS_MINUTES.length - 1; i > 0; i--) {
        const current = DURATION_STEPS_MINUTES[i]!;
        const expectedPrev = DURATION_STEPS_MINUTES[i - 1]!;
        expect(stepDurationDown(current)).toBe(expectedPrev);
      }
    });

    it('clamps at the minimum scale boundary (0m)', () => {
      expect(stepDurationDown(1)).toBe(0);
      expect(stepDurationDown(0)).toBe(0);
      expect(stepDurationDown(-20)).toBe(0);
    });

    it('steps down in 60-minute increments when above the last discrete step', () => {
      expect(stepDurationDown(500)).toBe(440);
      expect(stepDurationDown(1440)).toBe(1380);
      expect(stepDurationDown(660)).toBe(600);
      expect(stepDurationDown(2000)).toBe(1440);
      expect(stepDurationDown(Number.POSITIVE_INFINITY)).toBe(1440);
      expect(stepDurationDown(Number.NaN)).toBe(0);
    });

    it('transitions from overflow region back to discrete scale at boundary', () => {
      // 360 is exactly last_step (300) + OVERFLOW_STEP (60), so it's NOT > last + overflow
      // Falls through to the loop, finds 300 < 360, returns 300.
      expect(stepDurationDown(360)).toBe(300);
      expect(stepDurationDown(301)).toBe(300);
    });

    it('selects the next lowest step for arbitrary non-standard durations', () => {
      expect(stepDurationDown(3)).toBe(2);
      expect(stepDurationDown(7)).toBe(5);
      expect(stepDurationDown(12)).toBe(10);
      expect(stepDurationDown(35)).toBe(30);
      expect(stepDurationDown(75)).toBe(60);
      expect(stepDurationDown(150)).toBe(120);
      expect(stepDurationDown(250)).toBe(240);
    });
  });

  describe('sanitizeSlug', () => {
    it('converts uppercase to lowercase and replaces non-alphanumeric chars with hyphens', () => {
      expect(sanitizeSlug('Hello World! 2026')).toBe('hello-world-2026');
      expect(sanitizeSlug('Project / Module: Feature (Alpha)')).toBe('project-module-feature-alpha');
    });

    it('normalizes diacritics and accented characters to plain ASCII', () => {
      expect(sanitizeSlug('Árvíztűrő tükörfúrógép')).toBe('arvizturo-tukorfurogep');
      expect(sanitizeSlug('Café résumé naïve façade')).toBe('cafe-resume-naive-facade');
    });

    it('strips leading and trailing hyphens and collapses consecutive special characters', () => {
      expect(sanitizeSlug('---leading-trailing---')).toBe('leading-trailing');
      expect(sanitizeSlug('foo --- bar *** baz')).toBe('foo-bar-baz');
      expect(sanitizeSlug('   padded with spaces   ')).toBe('padded-with-spaces');
    });

    it('truncates to at most 60 characters and strips any resulting trailing hyphen', () => {
      const longInput = 'a'.repeat(59) + ' ' + 'b'.repeat(20);
      const slug = sanitizeSlug(longInput);
      expect(slug.length).toBeLessThanOrEqual(60);
      expect(slug).toBe('a'.repeat(59));
      expect(slug.endsWith('-')).toBe(false);

      const sixtyInput = 'word-'.repeat(20);
      const truncated = sanitizeSlug(sixtyInput);
      expect(truncated.length).toBeLessThanOrEqual(60);
      expect(truncated.endsWith('-')).toBe(false);
    });

    it('falls back to "untitled" when input is empty or has no alphanumeric characters', () => {
      expect(sanitizeSlug('')).toBe('untitled');
      expect(sanitizeSlug('   ')).toBe('untitled');
      expect(sanitizeSlug('!@#$%^&*()_+')).toBe('untitled');
      expect(sanitizeSlug('---')).toBe('untitled');
    });
  });

  describe('generateRandomSuffix', () => {
    it('generates a 4-character lowercase alphanumeric string by default', () => {
      const suffix = generateRandomSuffix();
      expect(suffix).toHaveLength(4);
      expect(suffix).toMatch(/^[a-z0-9]{4}$/);
    });

    it('supports custom suffix length', () => {
      expect(generateRandomSuffix(2)).toHaveLength(2);
      expect(generateRandomSuffix(6)).toHaveLength(6);
      expect(generateRandomSuffix(0)).toBe('');
    });

    it('uses the provided random function deterministically', () => {
      // Always returns 0 -> index 0 in RANDOM_ALPHABET is 'a'
      const zeros = generateRandomSuffix(4, () => 0);
      expect(zeros).toBe('aaaa');

      // Sequence: 0 ('a'), 1/36 ('b'), 2/36 ('c'), 3/36 ('d')
      let callCount = 0;
      const sequence = generateRandomSuffix(4, () => {
        const val = callCount / 36;
        callCount++;
        return val;
      });
      expect(sequence).toBe('abcd');
    });
  });

  describe('generateTaskId', () => {
    it('generates deterministic YYYY-MM-DD-HHmm-[suffix]-[slug] task IDs', () => {
      const date = new Date(2026, 10, 29, 14, 5, 0); // Nov 29, 2026 14:05 local
      const id = generateTaskId('Team Sync Meeting', date, 'sync');

      expect(id).toMatch(/^2026-11-29-1405-sync-team-sync-meeting$/);
    });

    it('generates a random 4-character suffix when suffix is omitted', () => {
      const date = new Date(2026, 0, 15, 9, 30, 0); // Jan 15, 2026 09:30
      const id = generateTaskId('Deploy Release', date);

      expect(id).toMatch(/^2026-01-15-0930-[a-z0-9]{4}-deploy-release$/);
    });

    it('supports TimeFormatOptions with specific timeZone', () => {
      // 2026-11-29 18:00 UTC -> in America/New_York (UTC-5) it is 13:00
      const date = new Date('2026-11-29T18:00:00.000Z');
      const idNy = generateTaskId('New York Event', date, 'ny01', {
        timeZone: 'America/New_York',
      });
      expect(idNy).toBe('2026-11-29-1300-ny01-new-york-event');

      // in UTC it is 18:00
      const idUtc = generateTaskId('UTC Event', date, 'utc1', {
        timeZone: 'UTC',
      });
      expect(idUtc).toBe('2026-11-29-1800-utc1-utc-event');
    });

    it('falls back to "untitled" in task ID when title contains no alphanumeric characters', () => {
      const date = new Date(2026, 5, 1, 8, 0, 0);
      const id = generateTaskId('   ***   ', date, 'zero');
      expect(id).toMatch(/^2026-06-01-0800-zero-untitled$/);
    });
  });

  describe('toFilename', () => {
    it('appends .md if not already present', () => {
      expect(toFilename('2026-11-29-1405-abcd-test-task')).toBe(
        '2026-11-29-1405-abcd-test-task.md',
      );
      expect(toFilename('simple')).toBe('simple.md');
    });

    it('leaves existing .md extension unchanged', () => {
      expect(toFilename('2026-11-29-1405-abcd-test-task.md')).toBe(
        '2026-11-29-1405-abcd-test-task.md',
      );
      expect(toFilename('already.md')).toBe('already.md');
    });
  });

  describe('normalizeDuration', () => {
    it('returns DEFAULT_DURATION_MINUTES (30) for undefined, non-finite, or negative numbers', () => {
      expect(normalizeDuration(undefined)).toBe(DEFAULT_DURATION_MINUTES);
      expect(normalizeDuration(NaN)).toBe(DEFAULT_DURATION_MINUTES);
      expect(normalizeDuration(Infinity)).toBe(DEFAULT_DURATION_MINUTES);
      expect(normalizeDuration(-Infinity)).toBe(DEFAULT_DURATION_MINUTES);
      expect(normalizeDuration(-10)).toBe(DEFAULT_DURATION_MINUTES);
    });

    it('returns the exact duration for valid non-negative finite numbers >= 0', () => {
      expect(normalizeDuration(0)).toBe(0);
      expect(normalizeDuration(0.5)).toBe(0.5);
      expect(normalizeDuration(1)).toBe(1);
      expect(normalizeDuration(5)).toBe(5);
      expect(normalizeDuration(15)).toBe(15);
      expect(normalizeDuration(30)).toBe(30);
      expect(normalizeDuration(45)).toBe(45);
      expect(normalizeDuration(90)).toBe(90);
      expect(normalizeDuration(120)).toBe(120);
      expect(normalizeDuration(300)).toBe(300);
    });
  });

  describe('buildExternalTaskId (151)', () => {
    it('normalizes leading slashes, backslashes, and surrounding whitespace idempotently', () => {
      const base = buildExternalTaskId('Projects/Q4 Plan.md');
      expect(buildExternalTaskId('/Projects/Q4 Plan.md')).toBe(base);
      expect(buildExternalTaskId('Projects\\Q4 Plan.md')).toBe(base);
      expect(buildExternalTaskId('/ Projects/Q4 Plan.md ')).toBe(base);
    });
  });
});
