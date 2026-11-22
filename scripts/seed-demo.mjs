#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  floorToMinute,
  formatHHMM,
  formatLocalIsoDate,
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  WORKSPACE_META_FILENAME,
} from '../dist/core/index.js';
import { DEMO_SCENARIOS } from '../dist/demo/scenarios.js';

const targetArg = process.argv[2] ?? './demo-tasks';
const scenarioArg = process.argv[3] ?? 'showcase';
const targetDir = resolve(targetArg);

const scenario = DEMO_SCENARIOS.find((s) => s.id === scenarioArg) ?? DEMO_SCENARIOS[0];
if (!scenario) {
  throw new Error('No demo scenarios defined.');
}

await mkdir(targetDir, { recursive: true });

// For the default showcase, anchor the Stone 37 minutes from right now so any user
// running `--dump-timeline` or the TUI at any hour immediately sees a live 7m Ghost gap!
const now = floorToMinute(new Date());
const dueDate = new Date(now.getTime() + 37 * 60_000);
const dynamicStoneDue = `${formatLocalIsoDate(dueDate)}T${formatHHMM(dueDate)}:00`;

for (const rawTask of scenario.tasks) {
  const task =
    scenario.id === 'showcase' && rawTask.anchored
      ? { ...rawTask, due: dynamicStoneDue }
      : rawTask;
  await writeFile(resolve(targetDir, `${task.id}.md`), serializeTaskMarkdown(task), 'utf8');
}

await writeFile(
  resolve(targetDir, WORKSPACE_META_FILENAME),
  serializeWorkspaceMetaMarkdown(scenario.meta),
  'utf8',
);

process.stdout.write(
  [
    `Seeded "${scenario.label}" (${scenario.tasks.length} flat .md files) into:`,
    `  ${targetDir}`,
    '',
    'Try it right now:',
    `  node dist/tui/cli.js "${targetArg}" --dump-timeline`,
    `  npm run tui -- "${targetArg}"`,
    '',
  ].join('\n'),
);
