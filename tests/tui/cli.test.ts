import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = resolve(__dirname, '../../dist/tui/cli.js');

interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runCli(
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<CliResult> {
  return new Promise((resolveResult) => {
    const child = spawn(process.execPath, [CLI_PATH, ...args], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('close', (code) => {
      resolveResult({ code, stdout, stderr });
    });
  });
}

describe('TUI CLI binary (dist/tui/cli.js) — End-to-End', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'sns-cli-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('Help and Usage', () => {
    it('outputs usage and options on --help', async () => {
      const res = await runCli(['--help']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Stream & Stones — Terminal Client');
      expect(res.stdout).toContain('Usage:');
      expect(res.stdout).toContain('--dump-timeline');
      expect(res.stdout).toContain('--add <thought>');
      expect(res.stdout).toContain('--init-settings');
      expect(res.stderr).toBe('');
    });

    it('outputs usage and options on -h', async () => {
      const res = await runCli(['-h']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Stream & Stones — Terminal Client');
      expect(res.stderr).toBe('');
    });
  });

  describe('Settings Management', () => {
    it('initializes default settings template via --init-settings with target path', async () => {
      const settingsPath = join(tempDir, 'custom-settings.json');
      const res = await runCli(['--init-settings', settingsPath]);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain(`Wrote default settings → ${settingsPath}`);

      const content = JSON.parse(await readFile(settingsPath, 'utf8'));
      expect(content.locale).toBe('en');
      expect(content.tickIntervalMs).toBe(5000);
      expect(content.defaultDurationMinutes).toBe(30);
      expect(content.recordAgendaHistory).toBe(false);
      expect(content.keybindings).toBeDefined();
      expect(content.keybindings['phase.dump']).toEqual(['1']);
    });

    it('initializes settings in default user config path when no file is specified', async () => {
      const fakeConfigHome = join(tempDir, 'config-home');
      const res = await runCli(['--init-settings'], {
        env: { XDG_CONFIG_HOME: fakeConfigHome },
      });
      expect(res.code).toBe(0);
      const expectedPath = join(fakeConfigHome, 'stream-and-stones', 'settings.json');
      expect(res.stdout).toContain(`Wrote default settings → ${expectedPath}`);

      const content = JSON.parse(await readFile(expectedPath, 'utf8'));
      expect(content.locale).toBe('en');
      expect(content.keybindings).toBeDefined();
    });

    it('outputs resolved settings JSON on --show-settings', async () => {
      const res = await runCli([tempDir, '--show-settings']);
      expect(res.code).toBe(0);
      const parsed = JSON.parse(res.stdout);
      expect(parsed.workspaceDir).toBe(resolve(tempDir));
      expect(parsed.settings).toBeDefined();
      expect(parsed.settings.locale).toBe('en');
      expect(parsed.settings.defaultDurationMinutes).toBe(30);
    });

    it('loads custom configuration overrides via --config', async () => {
      const customConfigPath = join(tempDir, 'override.json');
      await writeFile(
        customConfigPath,
        JSON.stringify({
          defaultDurationMinutes: 45,
          tickIntervalMs: 12000,
        }),
      );

      const res = await runCli([tempDir, '--config', customConfigPath, '--show-settings']);
      expect(res.code).toBe(0);
      const parsed = JSON.parse(res.stdout);
      expect(parsed.sourcePath).toBe(resolve(customConfigPath));
      expect(parsed.settings.defaultDurationMinutes).toBe(45);
      expect(parsed.settings.tickIntervalMs).toBe(12000);
    });

    it('exits with error when --config is missing a file path', async () => {
      const res = await runCli([tempDir, '--config']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Option --config requires a JSON settings file path.');
    });
  });

  describe('Capturing Thoughts (--add)', () => {
    it('creates flat .md file in workspace and reports confirmation', async () => {
      const res = await runCli([tempDir, '--add', 'Inspect release package']);
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/^Captured "Inspect release package" → .+\.md\n$/);

      const files = await readdir(tempDir);
      const taskFiles = files.filter((f) => f.endsWith('.md') && f !== 'stream-and-stones.md');
      expect(taskFiles).toHaveLength(1);

      const raw = await readFile(join(tempDir, taskFiles[0]!), 'utf8');
      expect(raw).toContain('title: "Inspect release package"');
      expect(raw).toContain('duration: 30');
      expect(raw).toContain('status: todo');
    });

    it('outputs task JSON when combined with --json', async () => {
      const res = await runCli([tempDir, '--add', 'JSON output task', '--json']);
      expect(res.code).toBe(0);
      const task = JSON.parse(res.stdout);
      expect(task.title).toBe('JSON output task');
      expect(task.status).toBe('todo');
      expect(task.duration).toBe(30);
      expect(task.id).toBeDefined();
    });

    it('respects custom duration configured via --config when adding thought', async () => {
      const customConfigPath = join(tempDir, 'config.json');
      await writeFile(
        customConfigPath,
        JSON.stringify({
          defaultDurationMinutes: 60,
        }),
      );

      const res = await runCli([
        tempDir,
        '--config',
        customConfigPath,
        '--add',
        'Hour long review',
        '--json',
      ]);
      expect(res.code).toBe(0);
      const task = JSON.parse(res.stdout);
      expect(task.duration).toBe(60);
    });

    it('fails with exit code 1 when --add title is missing', async () => {
      const res = await runCli([tempDir, '--add']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Option --add requires a thought title.');
    });

    it('fails with exit code 1 when --add is followed by another flag', async () => {
      const res = await runCli([tempDir, '--add', '--json']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Option --add requires a thought title.');
    });
  });

  describe('Timeline Dumping (--dump-timeline)', () => {
    it('prints "(Agenda is empty)" when workspace has no tasks in nowOrder', async () => {
      const res = await runCli([tempDir, '--dump-timeline']);
      expect(res.code).toBe(0);
      expect(res.stdout).toBe('(Agenda is empty)\n');
    });

    it('prints empty JSON array when empty workspace is dumped with --json', async () => {
      const res = await runCli([tempDir, '--dump-timeline', '--json']);
      expect(res.code).toBe(0);
      const slots = JSON.parse(res.stdout);
      expect(slots).toEqual([]);
    });

    it('prints calculated timeline and JSON slots after capturing thought and adding to agenda', async () => {
      // 1. Add thought
      const addRes = await runCli([tempDir, '--add', 'Prepare demo talk', '--json']);
      const task = JSON.parse(addRes.stdout);

      // 2. Put task into nowOrder via stream-and-stones.md
      const metaContent = [
        '---',
        'type: stream-and-stones-workspace',
        'version: 1',
        'phase: agenda',
        '---',
        '',
        '## Triage',
        '',
        '## Now',
        `- [[${task.id}|Prepare demo talk]]`,
        '',
        '## Later',
        '',
      ].join('\n');
      await writeFile(join(tempDir, 'stream-and-stones.md'), metaContent);

      // 3. Dump timeline formatted
      const dumpRes = await runCli([tempDir, '--dump-timeline']);
      expect(dumpRes.code).toBe(0);
      expect(dumpRes.stdout).toContain('[TASK] Prepare demo talk (30m)');

      // 4. Dump timeline JSON
      const jsonRes = await runCli([tempDir, '--dump-timeline', '--json']);
      expect(jsonRes.code).toBe(0);
      const slots = JSON.parse(jsonRes.stdout);
      expect(slots).toHaveLength(1);
      expect(slots[0].kind).toBe('task');
      expect(slots[0].task.id).toBe(task.id);
      expect(slots[0].task.title).toBe('Prepare demo talk');
    });
  });

  describe('Markdown Digestion (--input and --phase)', () => {
    it('digests markdown checkboxes into Agenda by default', async () => {
      const planFile = join(tempDir, 'plan.md');
      await writeFile(
        planFile,
        [
          '---',
          'type: stream-and-stones-link-list',
          'title: "Project Plan"',
          '---',
          '',
          '- [ ] Draft specification',
          '- [ ] Implement tests',
        ].join('\n'),
      );

      const res = await runCli([tempDir, '--input', planFile, '--dump-timeline']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Draft specification');
      expect(res.stdout).toContain('Implement tests');
    });

    it('digests markdown into Triage when --phase triage is specified', async () => {
      const planFile = join(tempDir, 'ideas.md');
      await writeFile(
        planFile,
        [
          '---',
          'type: stream-and-stones-link-list',
          'title: "Unsorted Ideas"',
          '---',
          '',
          '- [ ] Research mobile gestures',
          '- [ ] Evaluate benchmark latency',
        ].join('\n'),
      );

      const res = await runCli([
        tempDir,
        '--input',
        planFile,
        '--phase',
        'triage',
        '--dump-timeline',
      ]);
      expect(res.code).toBe(0);
      expect(res.stdout).toBe('(Agenda is empty)\n');

      // Verify tasks were added to triageQueue in stream-and-stones.md and task files created
      const metaRaw = await readFile(join(tempDir, 'stream-and-stones.md'), 'utf8');
      expect(metaRaw).toContain('## Triage');
      expect(metaRaw).toContain('research-mobile-gestures');
      expect(metaRaw).toContain('evaluate-benchmark-latency');

      const files = await readdir(tempDir);
      const triageTaskFile = files.find((f) => f.includes('research-mobile-gestures'));
      expect(triageTaskFile).toBeDefined();
      const content = await readFile(join(tempDir, triageTaskFile!), 'utf8');
      expect(content).toContain('title: "Research mobile gestures"');
      expect(content).toContain('status: todo');
    });

    it('resolves relative file path without .md extension', async () => {
      const planFile = join(tempDir, 'backlog.md');
      await writeFile(
        planFile,
        [
          '---',
          'type: stream-and-stones-link-list',
          'title: "Backlog"',
          '---',
          '',
          '- [ ] First backlog item',
        ].join('\n'),
      );

      const res = await runCli([tempDir, '--input', 'backlog', '--dump-timeline'], {
        cwd: tempDir,
      });
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('First backlog item');
    });

    it('exits with error when --input is missing a file path', async () => {
      const res = await runCli([tempDir, '--input']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Option --input requires a Markdown file path.');
    });

    it('exits with error when --phase is not "triage" or "agenda"', async () => {
      const res = await runCli([tempDir, '--input', 'notes.md', '--phase', 'dump']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Option --phase must be "triage" or "agenda".');
    });

    it('creates second-precision boundary snapshots on --input replace and records agenda-history.md when enabled via --config', async () => {
      const configPath = join(tempDir, 'history-config.json');
      await writeFile(configPath, JSON.stringify({ recordAgendaHistory: true }), 'utf8');

      // Ensure wall-clock seconds avoid the :59/:00 boundary so minute-flooring regressions fail reliably
      const sec = new Date().getSeconds();
      if (sec === 0 || sec === 59) {
        await new Promise((r) => setTimeout(r, 2050));
      }

      const addRes = await runCli([tempDir, '--config', configPath, '--add', 'Existing agenda item', '--json']);
      expect(addRes.code).toBe(0);
      const existing = JSON.parse(addRes.stdout);

      await writeFile(
        join(tempDir, 'stream-and-stones.md'),
        [
          '---',
          'type: stream-and-stones-workspace',
          'version: 1',
          'phase: agenda',
          '---',
          '',
          '## Triage',
          '',
          '## Now',
          `- [[${existing.id}|Existing agenda item]]`,
          '',
          '## Later',
          '',
        ].join('\n'),
      );

      const planFile = join(tempDir, 'incoming-plan.md');
      await writeFile(planFile, '# Plan\n\n- [ ] Incoming replacement task\n', 'utf8');

      const res = await runCli([tempDir, '--config', configPath, '--input', planFile, '--dump-timeline']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Incoming replacement task');

      const files = await readdir(tempDir);
      const snapshotFile = files.find((f) => /^agenda-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.md$/.test(f));
      expect(snapshotFile).toBeDefined();
      expect(snapshotFile).not.toMatch(/-00\.md$/);

      const historyRaw = await readFile(join(tempDir, 'agenda-history.md'), 'utf8');
      expect(historyRaw).toContain('stream-and-stones-history: true');
      expect(historyRaw).toContain('Existing agenda item');
      expect(historyRaw).toContain('Incoming replacement task');
    });

    it('localizes --dump-timeline output when locale is configured via --config', async () => {
      const configPath = join(tempDir, 'hu-config.json');
      await writeFile(configPath, JSON.stringify({ locale: 'hu' }), 'utf8');

      const planFile = join(tempDir, 'hu-plan.md');
      await writeFile(planFile, '# Terv\n\n- [ ] Magyar feladat\n', 'utf8');

      const res = await runCli([tempDir, '--config', configPath, '--input', planFile, '--dump-timeline']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('[FELADAT]');
      expect(res.stdout).toContain('Magyar feladat');
    });
  });

  describe('Exporting Agenda (--export-agenda)', () => {
    it('exports agenda timeline to standalone markdown file', async () => {
      // 1. Add a task and place it in Agenda
      const addRes = await runCli([tempDir, '--add', 'Exportable milestone', '--json']);
      const task = JSON.parse(addRes.stdout);

      const metaContent = [
        '---',
        'type: stream-and-stones-workspace',
        'version: 1',
        'phase: agenda',
        '---',
        '',
        '## Triage',
        '',
        '## Now',
        `- [[${task.id}|Exportable milestone]]`,
        '',
        '## Later',
        '',
      ].join('\n');
      await writeFile(join(tempDir, 'stream-and-stones.md'), metaContent);

      // 2. Export agenda
      const exportTarget = join(tempDir, 'exported-agenda.md');
      const exportRes = await runCli([tempDir, '--export-agenda', exportTarget]);
      expect(exportRes.code).toBe(0);
      expect(exportRes.stdout).toContain(`Exported Agenda → ${exportTarget}`);

      // 3. Verify exported content
      const exportedRaw = await readFile(exportTarget, 'utf8');
      expect(exportedRaw).toContain('type: stream-and-stones-agenda');
      expect(exportedRaw).toContain('Exportable milestone');
      expect(exportedRaw).toContain(`[[${task.id}|Exportable milestone]]`);
    });

    it('exits with error when --export-agenda is missing target file path', async () => {
      const res = await runCli([tempDir, '--export-agenda']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Option --export-agenda requires an output file path.');
    });

    it('normalizes missing .md extension and refuses reserved workspace/audit filenames on --export-agenda (160)', async () => {
      await runCli([tempDir, '--add', 'Keep Meta Safe']);
      const metaPath = join(tempDir, 'stream-and-stones.md');
      const metaBefore = await readFile(metaPath, 'utf8');

      // Auto-appends `.md` when omitted
      const bareOut = join(tempDir, 'daily-export');
      const okRes = await runCli([tempDir, '--export-agenda', bareOut]);
      expect(okRes.code).toBe(0);
      expect(okRes.stdout).toContain(`Exported Agenda → ${bareOut}.md`);
      expect(await readFile(`${bareOut}.md`, 'utf8')).toContain('type: stream-and-stones-agenda');

      // Refuses reserved workspace/audit files (both bare stems and explicit extensions) & unsafe trailing slash
      for (const badTarget of [
        join(tempDir, 'stream-and-stones.md'),
        join(tempDir, 'stream-and-stones'),
        join(tempDir, '.stream-and-stones.json'),
        join(tempDir, 'agenda-history.md'),
        join(tempDir, 'agenda-history'),
        'stream-and-stones',
        'agenda-history',
        `${tempDir}/`,
      ]) {
        const badRes = await runCli([tempDir, '--export-agenda', badTarget], { cwd: tempDir });
        expect(badRes.code, badTarget).toBe(1);
        expect(badRes.stderr, badTarget).toMatch(/Refusing (to overwrite reserved|unsafe)/);
      }

      // Metadata file was never overwritten
      expect(await readFile(metaPath, 'utf8')).toBe(metaBefore);
    });

    it('resolves vault-relative and shortest-path --input files inside a shared Obsidian vault (160)', async () => {
      const vaultRoot = join(tempDir, 'SharedVaultCli');
      const tasksDir = join(vaultRoot, 'StreamAndStones');
      await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
      await mkdir(tasksDir, { recursive: true });
      await mkdir(join(vaultRoot, 'Projects'), { recursive: true });

      await writeFile(
        join(vaultRoot, 'Projects', 'Sprint Plan.md'),
        '# Sprint Plan\n\n- [ ] Ship shared vault CLI parity\n- [ ] [[Spec Note]]\n',
        'utf8',
      );
      await writeFile(
        join(vaultRoot, 'Projects', 'Spec Note.md'),
        '---\ntitle: "Vault Spec Note"\nduration: 25\n---\n\n# Vault Spec Note\n',
        'utf8',
      );

      const res = await runCli([tasksDir, '--input', 'Projects/Sprint Plan', '--dump-timeline']);
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('Ship shared vault CLI parity');
      expect(res.stdout).toContain('Vault Spec Note (25m)');
    });
  });

  describe('Error Handling and Safety', () => {
    it('exits with error on unknown options', async () => {
      const res = await runCli([tempDir, '--nonexistent-flag']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Unknown option: --nonexistent-flag');
    });

    it('guards interactive TUI in non-TTY piped environments', async () => {
      // Running CLI without headless flags (--dump-timeline, --add, etc.) attempts interactive runTuiApp
      const res = await runCli([tempDir]);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain(
        'Interactive TUI requires a TTY terminal. Use --dump-timeline for non-interactive output.',
      );
    });

    it('uses STREAM_AND_STONES_DIR environment variable when directory argument is omitted', async () => {
      const envWorkspace = join(tempDir, 'env-tasks');
      const res = await runCli(['--show-settings'], {
        env: { STREAM_AND_STONES_DIR: envWorkspace },
      });
      expect(res.code).toBe(0);
      const parsed = JSON.parse(res.stdout);
      expect(parsed.workspaceDir).toBe(resolve(envWorkspace));
    });
  });
});
