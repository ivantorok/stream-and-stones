import { describe, expect, it } from 'vitest';
import * as barrelExports from '../../src/core/index.js';
import * as directExports from '../../src/core/workspace-meta-file.js';
import {
  isReservedWorkspaceFilename,
  isWorkspaceMetaMarkdown,
  LEGACY_WORKSPACE_META_FILENAME,
  parseLegacyWorkspaceMetaJson,
  parseWorkspaceMetaMarkdown,
  serializeWorkspaceMetaMarkdown,
  WORKSPACE_META_FILENAME,
  WORKSPACE_META_FRONTMATTER_TYPE,
  type WorkspaceMeta,
} from '../../src/core/index.js';

describe('core/workspace-meta-file.ts', () => {
  it('re-exports all workspace-meta-file identifiers from core/index.ts with exact parity', () => {
    expect(barrelExports.WORKSPACE_META_FILENAME).toBe(directExports.WORKSPACE_META_FILENAME);
    expect(barrelExports.LEGACY_WORKSPACE_META_FILENAME).toBe(
      directExports.LEGACY_WORKSPACE_META_FILENAME,
    );
    expect(barrelExports.WORKSPACE_META_FRONTMATTER_TYPE).toBe(
      directExports.WORKSPACE_META_FRONTMATTER_TYPE,
    );
    expect(barrelExports.isReservedWorkspaceFilename).toBe(
      directExports.isReservedWorkspaceFilename,
    );
    expect(barrelExports.serializeWorkspaceMetaMarkdown).toBe(
      directExports.serializeWorkspaceMetaMarkdown,
    );
    expect(barrelExports.parseWorkspaceMetaMarkdown).toBe(directExports.parseWorkspaceMetaMarkdown);
    expect(barrelExports.isWorkspaceMetaMarkdown).toBe(directExports.isWorkspaceMetaMarkdown);
    expect(barrelExports.parseLegacyWorkspaceMetaJson).toBe(
      directExports.parseLegacyWorkspaceMetaJson,
    );
  });

  describe('serializeWorkspaceMetaMarkdown', () => {
    it('serializes workspace metadata with frontmatter and H2 sections', () => {
      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: ['task-a', 'task-b'],
        triageQueue: ['task-c'],
        laterOrder: ['task-d'],
      };

      const serialized = serializeWorkspaceMetaMarkdown(meta);

      expect(serialized).toContain(`type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`);
      expect(serialized).toContain('version: 1');
      expect(serialized).toContain('phase: "agenda"');
      expect(serialized).toContain('## Now\n- [[task-a]]\n- [[task-b]]');
      expect(serialized).toContain('## Triage\n- [[task-c]]');
      expect(serialized).toContain('## Later\n- [[task-d]]');
    });

    it('renders empty sections when orders are empty', () => {
      const meta: WorkspaceMeta = {
        version: 1,
        phase: 'dump',
        nowOrder: [],
        triageQueue: [],
        laterOrder: [],
      };

      const serialized = serializeWorkspaceMetaMarkdown(meta);

      expect(serialized).toContain('## Now\n\n## Triage\n\n## Later');
      expect(serialized.endsWith('\n')).toBe(true);
    });
  });

  describe('parseWorkspaceMetaMarkdown', () => {
    it('round-trips faithfully with serializeWorkspaceMetaMarkdown', () => {
      const original: WorkspaceMeta = {
        version: 1,
        phase: 'triage',
        nowOrder: ['2026-11-29-1000-task-1', '2026-11-29-1005-task-2'],
        triageQueue: ['2026-11-29-1010-task-3'],
        laterOrder: ['2026-11-29-1015-task-4', '2026-11-29-1020-task-5'],
      };

      const markdown = serializeWorkspaceMetaMarkdown(original);
      const parsed = parseWorkspaceMetaMarkdown(markdown);

      expect(parsed).toEqual(original);
    });

    it('strips UTF-8 BOM cleanly', () => {
      const original: WorkspaceMeta = {
        version: 1,
        phase: 'agenda',
        nowOrder: ['bom-task-1'],
        triageQueue: [],
        laterOrder: [],
      };

      const markdownWithBom = '\uFEFF' + serializeWorkspaceMetaMarkdown(original);
      expect(isWorkspaceMetaMarkdown(markdownWithBom)).toBe(true);

      const parsed = parseWorkspaceMetaMarkdown(markdownWithBom);
      expect(parsed).toEqual(original);
    });

    it('handles case-insensitive section headers (## NOW, ## triage, ## Later)', () => {
      const customMarkdown = [
        '---',
        `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
        'version: 1',
        'phase: "agenda"',
        '---',
        '',
        '## NOW',
        '- [[task-now]]',
        '',
        '## triage',
        '- [[task-triage]]',
        '',
        '## Later',
        '- [[task-later]]',
      ].join('\n');

      const parsed = parseWorkspaceMetaMarkdown(customMarkdown);
      expect(parsed).toEqual({
        version: 1,
        phase: 'agenda',
        nowOrder: ['task-now'],
        triageQueue: ['task-triage'],
        laterOrder: ['task-later'],
      });
    });

    it('parses wikilinks with display aliases, anchors, plain text IDs, and quotes', () => {
      const customMarkdown = [
        '---',
        `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
        'version: 1',
        'phase: "agenda"',
        '---',
        '',
        '## Now',
        '- [[task-alias|Clean Title Display]]',
        '- [[task-anchor#subheading]]',
        '- task-plain-id',
        '- "task-double-quoted"',
        "- 'task-single-quoted'",
        '',
        '## Triage',
        '',
        '## Later',
        '',
      ].join('\n');

      const parsed = parseWorkspaceMetaMarkdown(customMarkdown);
      expect(parsed?.nowOrder).toEqual([
        'task-alias',
        'task-anchor',
        'task-plain-id',
        'task-double-quoted',
        'task-single-quoted',
      ]);
    });

    it('deduplicates duplicate task IDs within the same section', () => {
      const customMarkdown = [
        '---',
        `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
        'version: 1',
        'phase: "agenda"',
        '---',
        '',
        '## Now',
        '- [[task-dup]]',
        '- [[task-dup]]',
        '- [[task-dup|Different Alias]]',
        '- [[task-unique]]',
        '',
        '## Triage',
        '',
        '## Later',
        '',
      ].join('\n');

      const parsed = parseWorkspaceMetaMarkdown(customMarkdown);
      expect(parsed?.nowOrder).toEqual(['task-dup', 'task-unique']);
    });

    it('falls back to inline YAML frontmatter lists when Markdown body sections are absent', () => {
      const frontmatterOnly = [
        '---',
        `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
        'version: 1',
        'phase: "triage"',
        'nowOrder: [task-now-1, [[task-now-2]], "task-now-3"]',
        'triageQueue: [[[task-triage-1|Alias]]]',
        'laterOrder: [task-later-1]',
        '---',
        '',
        '# Notes without sections',
      ].join('\n');

      const parsed = parseWorkspaceMetaMarkdown(frontmatterOnly);
      expect(parsed).toEqual({
        version: 1,
        phase: 'triage',
        nowOrder: ['task-now-1', 'task-now-2', 'task-now-3'],
        triageQueue: ['task-triage-1'],
        laterOrder: ['task-later-1'],
      });
    });

    it('falls back to multi-line YAML frontmatter lists when body sections are absent', () => {
      const frontmatterMultiLine = [
        '---',
        `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
        'version: 1',
        'phase: "agenda"',
        'nowOrder:',
        '  - task-fm-1',
        '  - [[task-fm-2]]',
        'triageQueue:',
        '  - task-fm-3',
        'laterOrder:',
        '---',
      ].join('\n');

      const parsed = parseWorkspaceMetaMarkdown(frontmatterMultiLine);
      expect(parsed).toEqual({
        version: 1,
        phase: 'agenda',
        nowOrder: ['task-fm-1', 'task-fm-2'],
        triageQueue: ['task-fm-3'],
        laterOrder: [],
      });
    });

    it('defaults phase to "dump" when phase is missing or invalid', () => {
      const invalidPhaseMd = [
        '---',
        `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
        'version: 1',
        'phase: "unknown-phase"',
        '---',
        '',
        '## Now',
        '- [[task-1]]',
      ].join('\n');

      const parsed = parseWorkspaceMetaMarkdown(invalidPhaseMd);
      expect(parsed?.phase).toBe('dump');
      expect(parsed?.nowOrder).toEqual(['task-1']);
    });

    it('returns null when type is missing or does not match WORKSPACE_META_FRONTMATTER_TYPE', () => {
      const regularTaskMd = [
        '---',
        'id: "2026-11-29-task"',
        'title: "A Normal Task"',
        'status: todo',
        'duration: 30',
        '---',
        '',
        '# A Normal Task',
      ].join('\n');

      expect(parseWorkspaceMetaMarkdown(regularTaskMd)).toBeNull();
    });

    it('returns null when YAML frontmatter is absent or unclosed', () => {
      expect(parseWorkspaceMetaMarkdown('# No Frontmatter\n## Now\n- [[t1]]')).toBeNull();
      expect(
        parseWorkspaceMetaMarkdown(
          `---\ntype: "${WORKSPACE_META_FRONTMATTER_TYPE}"\nphase: "dump"\n## Now`,
        ),
      ).toBeNull();
    });
  });

  describe('isWorkspaceMetaMarkdown', () => {
    it('returns true for workspace meta note with or without BOM', () => {
      const valid = serializeWorkspaceMetaMarkdown({
        version: 1,
        phase: 'dump',
        nowOrder: [],
        triageQueue: [],
        laterOrder: [],
      });

      expect(isWorkspaceMetaMarkdown(valid)).toBe(true);
      expect(isWorkspaceMetaMarkdown('\uFEFF' + valid)).toBe(true);
    });

    it('returns false for non-workspace notes or invalid types', () => {
      expect(isWorkspaceMetaMarkdown('')).toBe(false);
      expect(isWorkspaceMetaMarkdown('# Hello World')).toBe(false);
      expect(isWorkspaceMetaMarkdown('---\ntitle: "Task"\n---\nBody')).toBe(false);
      expect(
        isWorkspaceMetaMarkdown(
          '---\ntype: "other-type"\n---\n# Note',
        ),
      ).toBe(false);
    });
  });

  describe('parseLegacyWorkspaceMetaJson', () => {
    it('parses valid legacy JSON format correctly', () => {
      const validJson = JSON.stringify({
        version: 1,
        phase: 'agenda',
        nowOrder: ['legacy-1', 'legacy-2'],
        triageQueue: ['legacy-3'],
        laterOrder: ['legacy-4'],
      });

      const parsed = parseLegacyWorkspaceMetaJson(validJson);
      expect(parsed).toEqual({
        version: 1,
        phase: 'agenda',
        nowOrder: ['legacy-1', 'legacy-2'],
        triageQueue: ['legacy-3'],
        laterOrder: ['legacy-4'],
      });
    });

    it('returns null for malformed JSON or non-object types', () => {
      expect(parseLegacyWorkspaceMetaJson('not-valid-json')).toBeNull();
      expect(parseLegacyWorkspaceMetaJson('123')).toBeNull();
      expect(parseLegacyWorkspaceMetaJson('"string"')).toBeNull();
      expect(parseLegacyWorkspaceMetaJson('null')).toBeNull();
      expect(parseLegacyWorkspaceMetaJson('[]')).toBeNull();
    });

    it('returns null when phase is invalid or missing', () => {
      const invalidPhase = JSON.stringify({
        version: 1,
        phase: 'invalid',
        nowOrder: [],
        triageQueue: [],
        laterOrder: [],
      });
      expect(parseLegacyWorkspaceMetaJson(invalidPhase)).toBeNull();
    });

    it('returns null when any order array is missing or contains non-strings', () => {
      expect(
        parseLegacyWorkspaceMetaJson(
          JSON.stringify({
            phase: 'agenda',
            nowOrder: 'not-an-array',
            triageQueue: [],
            laterOrder: [],
          }),
        ),
      ).toBeNull();

      expect(
        parseLegacyWorkspaceMetaJson(
          JSON.stringify({
            phase: 'agenda',
            nowOrder: [123],
            triageQueue: [],
            laterOrder: [],
          }),
        ),
      ).toBeNull();
    });
  });

  it('rejects empty-frontmatter spoofing and drops invalid external completedAt timestamps (150)', () => {
    const spoofed = [
      '---',
      '---',
      'type: "stream-and-stones-workspace"',
      'phase: "agenda"',
      '---',
      '',
      '## Now',
      '- [[t1]]',
    ].join('\n');
    expect(isWorkspaceMetaMarkdown(spoofed)).toBe(false);
    expect(parseWorkspaceMetaMarkdown(spoofed)).toBeNull();

    const withBadCompletedAt = [
      '---',
      'type: "stream-and-stones-workspace"',
      'version: 1',
      'phase: "agenda"',
      '---',
      '',
      '## Now',
      '- [[ext-1]]',
      '',
      '## External',
      '- `ext-1`: {"externalPath":"Notes/A.md","title":"A","status":"done","duration":15,"anchored":false,"completedAt":"not-a-date"}',
    ].join('\n');
    const parsed = parseWorkspaceMetaMarkdown(withBadCompletedAt);
    expect(parsed).not.toBeNull();
    expect(parsed!.externalTasks).toHaveLength(1);
    expect(parsed!.externalTasks![0]!.completedAt).toBeUndefined();
  });

  it('identifies reserved workspace and audit filenames across stems, extensions, and paths (160)', () => {
    for (const reserved of [
      'stream-and-stones.md',
      'STREAM-AND-STONES.MD',
      'stream-and-stones',
      'sub/stream-and-stones',
      'C:\\Vault\\StreamAndStones\\stream-and-stones.md',
      'agenda-history.md',
      'AGENDA-HISTORY',
      'nested/agenda-history',
      '.stream-and-stones.json',
      'tasks/.stream-and-stones.json',
    ]) {
      expect(isReservedWorkspaceFilename(reserved), reserved).toBe(true);
    }

    for (const allowed of [
      '',
      '   ',
      '/',
      'agenda-2026-12-06-08-55.md',
      'my-agenda-history.md',
      'stream-and-stones-backup.md',
      'stream-and-stones.json',
      '__proto__',
      'constructor',
    ]) {
      expect(isReservedWorkspaceFilename(allowed), allowed).toBe(false);
    }
    expect(isReservedWorkspaceFilename(null as unknown as string)).toBe(false);
  });
});
