import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '../src/core/i18n.js';
import { ALL_CONTROL_ACTION_IDS } from '../src/core/settings.js';
import { DURATION_STEPS_MINUTES } from '../src/core/types.js';

const ROOT = process.cwd();
const KANBAN_DIR = join(ROOT, 'kanban');
const DOCS_DIR = join(ROOT, 'docs');

function listMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
}

function extractRelativeMarkdownLinks(markdown: string): string[] {
  const links: string[] = [];
  // Strip fenced code blocks so example syntax is not treated as a file link.
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, '');
  const re = /!?\[[^\]]*\]\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(withoutFences)) !== null) {
    const rawTarget = match[1]?.trim() ?? '';
    if (
      !rawTarget ||
      rawTarget.startsWith('http://') ||
      rawTarget.startsWith('https://') ||
      rawTarget.startsWith('mailto:') ||
      rawTarget.startsWith('#')
    ) {
      continue;
    }
    const cleanTarget = rawTarget.split('#')[0]?.trim() ?? '';
    if (cleanTarget) links.push(cleanTarget);
  }
  return links;
}

describe('Repository consistency across source code, documentation, and kanban', () => {
  it('keeps version metadata synchronized across package.json, manifests, versions.json, and canonical spec', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      version: string;
      scripts: Record<string, string>;
    };
    const rootManifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')) as {
      version: string;
      minAppVersion: string;
    };
    const obsidianManifest = JSON.parse(readFileSync(join(ROOT, 'obsidian', 'manifest.json'), 'utf8')) as {
      version: string;
      minAppVersion: string;
    };
    const versions = JSON.parse(readFileSync(join(ROOT, 'versions.json'), 'utf8')) as Record<string, string>;
    const spec = readFileSync(join(DOCS_DIR, 'checkpoint-v1-csomag.md'), 'utf8');

    expect(rootManifest.version).toBe(pkg.version);
    expect(obsidianManifest.version).toBe(pkg.version);
    expect(obsidianManifest.minAppVersion).toBe(rootManifest.minAppVersion);
    expect(versions[pkg.version]).toBe(rootManifest.minAppVersion);
    expect(spec).toContain(`v${pkg.version}`);
  });

  it('keeps kanban/board.md bi-directionally consistent with kanban/done/*.md and linked cards', () => {
    const boardPath = join(KANBAN_DIR, 'board.md');
    const board = readFileSync(boardPath, 'utf8');
    const doneFiles = listMarkdownFiles(join(KANBAN_DIR, 'done'));
    expect(doneFiles.length).toBeGreaterThan(0);

    for (const file of doneFiles) {
      expect(board, `Missing done card link in kanban/board.md: done/${file}`).toContain(`(done/${file})`);
    }

    const boardLinks = extractRelativeMarkdownLinks(board);
    expect(boardLinks.length).toBeGreaterThan(0);
    for (const target of boardLinks) {
      const resolved = resolve(dirname(boardPath), target);
      expect(existsSync(resolved), `Broken kanban/board.md link: ${target}`).toBe(true);
    }
  });

  it('keeps resolved contradictions archived under kanban/backlog/contradictions/resolved/', () => {
    const activeContradictionsDir = join(KANBAN_DIR, 'backlog', 'contradictions');
    const activeFiles = listMarkdownFiles(activeContradictionsDir);
    for (const file of activeFiles) {
      const content = readFileSync(join(activeContradictionsDir, file), 'utf8');
      expect(
        content,
        `Resolved contradiction ${file} should be archived under kanban/backlog/contradictions/resolved/`,
      ).not.toMatch(/^status:\s*resolved\s*$/m);
    }
  });

  it('resolves all relative file and media links in README.md and docs/*.md', () => {
    const docPaths = [
      join(ROOT, 'README.md'),
      ...listMarkdownFiles(DOCS_DIR).map((name) => join(DOCS_DIR, name)),
    ];

    for (const docPath of docPaths) {
      const content = readFileSync(docPath, 'utf8');
      for (const target of extractRelativeMarkdownLinks(content)) {
        const resolved = resolve(dirname(docPath), target);
        expect(existsSync(resolved), `Broken link "${target}" in ${docPath}`).toBe(true);
      }
    }
  });

  it('keeps documented npm scripts, keybinding count, duration scale, and CLI flags aligned with source code', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const manual = readFileSync(join(DOCS_DIR, 'USER-MANUAL.md'), 'utf8');
    const verifyDoc = readFileSync(join(DOCS_DIR, 'VERIFY.md'), 'utf8');
    const specDoc = readFileSync(join(DOCS_DIR, 'checkpoint-v1-csomag.md'), 'utf8');
    const cliSource = readFileSync(join(ROOT, 'src', 'tui', 'cli.ts'), 'utf8');

    // Every `npm run <script>` mentioned in README.md or VERIFY.md must exist in package.json.
    const scriptRefRe = /\bnpm run ([a-zA-Z0-9:_-]+)/g;
    for (const doc of [readme, verifyDoc, manual]) {
      let match: RegExpExecArray | null;
      while ((match = scriptRefRe.exec(doc)) !== null) {
        const scriptName = match[1]!;
        expect(pkg.scripts[scriptName], `Documented script "npm run ${scriptName}" missing from package.json`).toBeDefined();
      }
    }

    // Keybinding action count in README.md and canonical spec must match ALL_CONTROL_ACTION_IDS.
    expect(readme).toContain(`${ALL_CONTROL_ACTION_IDS.length} customizable \`keybindings\``);
    expect(specDoc).toContain(`${ALL_CONTROL_ACTION_IDS.length} \`ControlActionId\``);

    // Supported i18n locales must stay aligned across README.md, USER-MANUAL.md, and canonical spec.
    for (const locale of SUPPORTED_LOCALES) {
      expect(readme).toContain(`\`'${locale}'\``);
      expect(specDoc).toContain(`\`'${locale}'\``);
      expect(manual).toContain(`(${locale})`);
    }

    // Major Agenda curation & history features must remain documented in README.md and USER-MANUAL.md.
    expect(readme).toContain('`H`');
    expect(readme).toContain('`agenda-history.md`');
    expect(manual).toContain('Hide Done');
    expect(manual).toContain('`agenda-history.md`');

    // Duration scale bounds in USER-MANUAL.md must match DURATION_STEPS_MINUTES (0m .. 24h).
    expect(DURATION_STEPS_MINUTES[0]).toBe(0);
    expect(DURATION_STEPS_MINUTES[DURATION_STEPS_MINUTES.length - 1]).toBe(300);
    expect(manual).toContain('`0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50m`');
    expect(manual).toContain('up to `24h`');

    // Feature-drift capability contract ledger must exist and stay non-empty.
    const contractsPath = join(DOCS_DIR, 'FEATURE-CONTRACTS.md');
    expect(existsSync(contractsPath)).toBe(true);
    expect(readFileSync(contractsPath, 'utf8')).toContain('Canonical Cross-Surface Capability Matrix');

    // Documented CLI flags in USER-MANUAL.md must be handled in src/tui/cli.ts.
    const documentedFlags = [
      '--dump-timeline',
      '--json',
      '--add',
      '--input',
      '--phase',
      '--export-agenda',
      '--config',
      '--init-settings',
      '--show-settings',
    ];
    for (const flag of documentedFlags) {
      expect(manual).toContain(flag);
      expect(cliSource, `Documented CLI flag ${flag} missing from src/tui/cli.ts`).toContain(flag);
    }
  });
});
