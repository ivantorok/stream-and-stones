#!/usr/bin/env node
import { resolve } from 'node:path';
import { FsTaskRepository, PersistentEngine } from '../adapters/index.js';
import { formatTimeline } from '../core/index.js';
import { runTuiApp } from './app.js';
import { floorToMinute } from './time.js';

function printHelp(): void {
  process.stdout.write(
    [
      'Stream & Stones ("Patak és Kövek") — Terminal Client',
      '',
      'Usage:',
      '  stream-and-stones [directory] [options]',
      '',
      'Options:',
      '  --dump-timeline   Print the current calculated Agenda timeline and exit',
      '  --json            Emit JSON output (with --dump-timeline)',
      '  --add <thought>   Capture a thought immediately into a flat .md file and exit',
      '  -h, --help        Show this help message',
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
  let dirArg: string | undefined;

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
      const isKnownFlag =
        value === '-h' ||
        value === '--help' ||
        value === '--dump-timeline' ||
        value === '--json' ||
        value === '--add';
      if (value === undefined || value.trim().length === 0 || isKnownFlag) {
        process.stderr.write('Option --add requires a thought title.\n');
        process.exitCode = 1;
        return;
      }
      addThought = value;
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

  if (dumpTimeline) {
    const repo = new FsTaskRepository(workspaceDir);
    const { engine, warnings } = await PersistentEngine.open(repo);
    for (const warning of warnings) {
      process.stderr.write(`[warn] ${warning}\n`);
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

  await runTuiApp({ workspaceDir });
}

main().catch((err) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
