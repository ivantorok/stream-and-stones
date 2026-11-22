#!/usr/bin/env node
import { resolve } from 'node:path';
import { FsTaskRepository, PersistentEngine } from '../adapters/index.js';
import { formatTimeline } from '../core/index.js';
import { runTuiApp } from './app.js';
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
      '  --input <file.md>       Load single-layer wikilinks from a .md file into Agenda or Triage',
      '  --phase <triage|agenda> Target phase for --input (defaults to agenda)',
      '  --export-agenda <file>  Export the current Agenda timeline to a standalone .md file and exit',
      '  -h, --help              Show this help message',
      '',
      'Environment:',
      '  STREAM_AND_STONES_DIR   Default task directory (defaults to ./tasks)',
      '',
    ].join('\n'),
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let dumpTimeline = false;
  let jsonOutput = false;
  let addThought: string | undefined;
  let inputFile: string | undefined;
  let inputPhase: 'triage' | 'agenda' = 'agenda';
  let exportAgendaPath: string | undefined;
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
    if (arg.startsWith('-')) {
      process.stderr.write(`Unknown option: ${arg}\n`);
      process.exitCode = 1;
      return;
    }
    dirArg = arg;
  }

  const workspaceDir = resolve(dirArg ?? process.env.STREAM_AND_STONES_DIR ?? './tasks');

  if (addThought !== undefined) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine } = await PersistentEngine.open(repo);
    const task = await engine.captureThought(addThought, new Date());
    if (jsonOutput) {
      process.stdout.write(JSON.stringify(task, null, 2) + '\n');
    } else {
      process.stdout.write(`Captured "${task.title}" → ${task.id}.md\n`);
    }
    return;
  }

  if (exportAgendaPath !== undefined) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine, warnings } = await PersistentEngine.open(repo);
    for (const warning of warnings) {
      process.stderr.write(`[warn] ${warning}\n`);
    }
    if (inputFile !== undefined) {
      const { content } = await repo.readMarkdownFile(inputFile);
      await engine.loadFromLinkFile(content, inputPhase);
    }
    const now = floorToMinute(new Date());
    const markdown = engine.exportAgendaMarkdown(now);
    const writtenPath = await repo.writeMarkdownFile(exportAgendaPath, markdown);
    process.stdout.write(`Exported Agenda → ${writtenPath}\n`);
    return;
  }

  if (dumpTimeline) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine, warnings } = await PersistentEngine.open(repo);
    for (const warning of warnings) {
      process.stderr.write(`[warn] ${warning}\n`);
    }
    if (inputFile !== undefined) {
      const { content } = await repo.readMarkdownFile(inputFile);
      await engine.loadFromLinkFile(content, inputPhase);
    }
    const slots = engine.getTimeline(floorToMinute(new Date()));
    if (jsonOutput) {
      process.stdout.write(JSON.stringify(slots, null, 2) + '\n');
    } else if (slots.length === 0) {
      process.stdout.write('(Agenda is empty)\n');
    } else {
      process.stdout.write(formatTimeline(slots) + '\n');
    }
    return;
  }

  if (inputFile !== undefined) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine } = await PersistentEngine.open(repo);
    const { content } = await repo.readMarkdownFile(inputFile);
    await engine.loadFromLinkFile(content, inputPhase);
  }

  await runTuiApp({ workspaceDir });
}

main().catch((err) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
