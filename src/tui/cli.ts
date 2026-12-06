#!/usr/bin/env node
import { stat } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { FsTaskRepository, PersistentEngine } from '../adapters/index.js';
import {
  createTranslator,
  DEFAULT_CORE_SETTINGS,
  formatLinkFileLoadStatus,
  formatTimeline,
  isReservedWorkspaceFilename,
} from '../core/index.js';
import { runTuiApp } from './app.js';
import { expandHomePath } from './platform.js';
import {
  getDefaultUserSettingsPath,
  loadTuiSettings,
  saveTuiSettings,
} from './settings.js';
import { floorToMinute } from './time.js';

function printHelp(): void {
  process.stdout.write(
    [
      'Stream & Stones — Terminal Client',
      '',
      'Usage:',
      '  stream-and-stones [directory] [options]',
      '',
      'Options:',
      '  --dump-timeline         Print the current calculated Agenda timeline and exit',
      '  --json                  Emit JSON output (with --dump-timeline or --add)',
      '  --add <thought>         Capture a thought immediately into a flat .md file and exit',
      '  --input <file.md>       Digest Markdown file (wikilinks, checkboxes, agenda snapshots) into Agenda or Triage',
      '  --phase <triage|agenda> Target phase for --input (defaults to agenda)',
      '  --export-agenda <file>  Export the current Agenda timeline to a standalone .md file and exit',
      '  --config <file.json>    Load custom TUI settings (shortcuts, folders, tick interval)',
      '  --init-settings [file]  Write a default JSON settings template and exit',
      '  --show-settings         Print resolved TUI settings as JSON and exit',
      '  -h, --help              Show this help message',
      '',
      'Environment:',
      '  STREAM_AND_STONES_DIR   Default task directory (defaults to ./tasks)',
      '',
    ].join('\n'),
  );
}

async function isExistingFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function resolveCliInputPath(inputFile: string): Promise<string> {
  const expanded = expandHomePath(inputFile);
  if (isAbsolute(expanded)) {
    return expanded;
  }
  const cwdCandidate = resolve(process.cwd(), expanded);
  if (await isExistingFile(cwdCandidate)) {
    return cwdCandidate;
  }
  if (!expanded.toLowerCase().endsWith('.md')) {
    const cwdWithExt = `${cwdCandidate}.md`;
    if (await isExistingFile(cwdWithExt)) {
      return cwdWithExt;
    }
  }
  return expanded;
}

async function loadInputFileForCli(
  engine: PersistentEngine,
  repo: FsTaskRepository,
  inputFile: string,
  inputPhase: 'triage' | 'agenda',
): Promise<void> {
  const effectiveInputPath = await resolveCliInputPath(inputFile);
  const { resolvedPath, content } = await repo.readMarkdownFile(effectiveInputPath);
  const result = await engine.loadFromLinkFile(
    content,
    inputPhase,
    { sourcePath: resolvedPath },
    undefined,
    new Date(),
  );
  if (result.applied === false) {
    const tr = createTranslator(undefined, engine.timeOptions.locale);
    const status = formatLinkFileLoadStatus(result, {
      source: result.sourceTitle ?? inputFile,
      phase: inputPhase === 'triage' ? tr('phase.triage') : tr('phase.agenda'),
      translate: tr,
    });
    process.stderr.write(`[warn] ${status.message}\n`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let dumpTimeline = false;
  let jsonOutput = false;
  let addThought: string | undefined;
  let inputFile: string | undefined;
  let inputPhase: 'triage' | 'agenda' = 'agenda';
  let exportAgendaPath: string | undefined;
  let configPath: string | undefined;
  let initSettingsTarget: string | null = null;
  let showSettings = false;
  let dirArg: string | undefined;

  const knownFlags = new Set([
    '-h',
    '--help',
    '--dump-timeline',
    '--json',
    '--add',
    '--input',
    '--phase',
    '--export-agenda',
    '--config',
    '--init-settings',
    '--show-settings',
  ]);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '-h' || arg === '--help') {
      printHelp();
      return;
    }
    if (arg === '--dump-timeline') {
      dumpTimeline = true;
      continue;
    }
    if (arg === '--json') {
      jsonOutput = true;
      continue;
    }
    if (arg === '--add') {
      const value = args[i + 1];
      if (value === undefined || value.trim().length === 0 || knownFlags.has(value)) {
        process.stderr.write('Option --add requires a thought title.\n');
        process.exitCode = 1;
        return;
      }
      addThought = value;
      i++;
      continue;
    }
    if (arg === '--input') {
      const value = args[i + 1];
      if (value === undefined || value.trim().length === 0 || knownFlags.has(value)) {
        process.stderr.write('Option --input requires a Markdown file path.\n');
        process.exitCode = 1;
        return;
      }
      inputFile = value;
      i++;
      continue;
    }
    if (arg === '--phase') {
      const value = args[i + 1];
      if (value !== 'triage' && value !== 'agenda') {
        process.stderr.write('Option --phase must be "triage" or "agenda".\n');
        process.exitCode = 1;
        return;
      }
      inputPhase = value;
      i++;
      continue;
    }
    if (arg === '--export-agenda') {
      const value = args[i + 1];
      if (value === undefined || value.trim().length === 0 || knownFlags.has(value)) {
        process.stderr.write('Option --export-agenda requires an output file path.\n');
        process.exitCode = 1;
        return;
      }
      exportAgendaPath = value;
      i++;
      continue;
    }
    if (arg === '--config') {
      const value = args[i + 1];
      if (value === undefined || value.trim().length === 0 || knownFlags.has(value)) {
        process.stderr.write('Option --config requires a JSON settings file path.\n');
        process.exitCode = 1;
        return;
      }
      configPath = value;
      i++;
      continue;
    }
    if (arg === '--init-settings') {
      const next = args[i + 1];
      if (
        next !== undefined &&
        next.trim().length > 0 &&
        !next.startsWith('-') &&
        !knownFlags.has(next)
      ) {
        initSettingsTarget = next;
        i++;
      } else {
        initSettingsTarget = getDefaultUserSettingsPath();
      }
      continue;
    }
    if (arg === '--show-settings') {
      showSettings = true;
      continue;
    }
    if (arg.startsWith('-')) {
      process.stderr.write(`Unknown option: ${arg}\n`);
      process.exitCode = 1;
      return;
    }
    dirArg = arg;
  }

  if (initSettingsTarget !== null) {
    const written = await saveTuiSettings(initSettingsTarget, DEFAULT_CORE_SETTINGS, {
      includeAllKeybindings: true,
    });
    process.stdout.write(`Wrote default settings → ${written}\n`);
    return;
  }

  const envDir = process.env.STREAM_AND_STONES_DIR?.trim();
  const rawExplicitWorkspace = dirArg ?? (envDir && envDir.length > 0 ? envDir : undefined);
  const explicitWorkspace = rawExplicitWorkspace ? expandHomePath(rawExplicitWorkspace) : undefined;
  let loadedConfig = await loadTuiSettings({
    configPath,
    workspaceDir: explicitWorkspace,
  });
  const configuredHome = loadedConfig.settings.homeFolder.trim();
  const workspaceDir = resolve(
    explicitWorkspace ?? (configuredHome.length > 0 ? expandHomePath(configuredHome) : './tasks'),
  );
  if (!configPath && !explicitWorkspace) {
    const workspaceConfig = await loadTuiSettings({ workspaceDir });
    if (workspaceConfig.sourcePath !== null) {
      loadedConfig = workspaceConfig;
    }
  }
  const settings = loadedConfig.settings;
  const engineOptions = {
    defaultDurationMinutes: settings.defaultDurationMinutes,
    timeZone: settings.timeZone,
    locale: settings.locale,
    recordAgendaHistory: settings.recordAgendaHistory,
  };

  if (showSettings) {
    process.stdout.write(
      JSON.stringify({ sourcePath: loadedConfig.sourcePath, workspaceDir, settings }, null, 2) + '\n',
    );
    return;
  }

  if (addThought !== undefined) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine } = await PersistentEngine.open(repo, engineOptions);
    const task = await engine.captureThought(addThought, new Date());
    if (jsonOutput) {
      process.stdout.write(JSON.stringify(task, null, 2) + '\n');
    } else {
      process.stdout.write(`Captured "${task.title}" → ${task.id}.md\n`);
    }
    return;
  }

  if (exportAgendaPath !== undefined) {
    const expandedExportPath = expandHomePath(exportAgendaPath.trim());
    const rawBasename = expandedExportPath.replace(/\\/g, '/').split('/').pop() ?? '';
    if (
      expandedExportPath.includes('\0') ||
      expandedExportPath.endsWith('/') ||
      expandedExportPath.endsWith('\\') ||
      rawBasename === '.' ||
      rawBasename === '..'
    ) {
      throw new Error(`Refusing unsafe export path "${exportAgendaPath}".`);
    }
    if (isReservedWorkspaceFilename(expandedExportPath)) {
      throw new Error(
        `Refusing to overwrite reserved workspace file "${exportAgendaPath}" with an export.`,
      );
    }
    const withMdExt = expandedExportPath.toLowerCase().endsWith('.md')
      ? expandedExportPath
      : `${expandedExportPath}.md`;
    const resolvedExportPath = isAbsolute(withMdExt)
      ? withMdExt
      : resolve(process.cwd(), withMdExt);
    if (isReservedWorkspaceFilename(resolvedExportPath)) {
      throw new Error(
        `Refusing to overwrite reserved workspace file "${resolvedExportPath}" with an export.`,
      );
    }
    const repo = new FsTaskRepository(workspaceDir);
    const { engine, warnings } = await PersistentEngine.open(repo, engineOptions);
    for (const warning of warnings) {
      process.stderr.write(`[warn] ${warning}\n`);
    }
    if (inputFile !== undefined) {
      await loadInputFileForCli(engine, repo, inputFile, inputPhase);
    }
    const now = floorToMinute(new Date(), engine.timeOptions);
    const markdown = engine.exportAgendaMarkdown(now);
    const writtenPath = await repo.writeMarkdownFile(resolvedExportPath, markdown);
    process.stdout.write(`Exported Agenda → ${writtenPath}\n`);
    return;
  }

  if (dumpTimeline) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine, warnings } = await PersistentEngine.open(repo, engineOptions);
    for (const warning of warnings) {
      process.stderr.write(`[warn] ${warning}\n`);
    }
    if (inputFile !== undefined) {
      await loadInputFileForCli(engine, repo, inputFile, inputPhase);
    }
    const slots = engine.getTimeline(floorToMinute(new Date(), engine.timeOptions));
    if (jsonOutput) {
      process.stdout.write(JSON.stringify(slots, null, 2) + '\n');
    } else if (slots.length === 0) {
      process.stdout.write('(Agenda is empty)\n');
    } else {
      process.stdout.write(formatTimeline(slots, engine.timeOptions) + '\n');
    }
    return;
  }

  if (inputFile !== undefined) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine } = await PersistentEngine.open(repo, engineOptions);
    await loadInputFileForCli(engine, repo, inputFile, inputPhase);
  }

  await runTuiApp({ workspaceDir, settings });
}

main().catch((err) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
