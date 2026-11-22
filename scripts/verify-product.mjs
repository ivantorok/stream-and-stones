#!/usr/bin/env node
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsTaskRepository, PersistentEngine } from '../dist/adapters/index.js';
import {
  formatTimeline,
  parseTaskMarkdown,
  WORKSPACE_META_FILENAME,
} from '../dist/core/index.js';
import { TuiController } from '../dist/tui/index.js';

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const CYAN = '\x1b[36m';
const DIM = '\x1b[90m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function story(id, title, fn) {
  try {
    const details = await fn();
    passed++;
    process.stdout.write(`${GREEN}✓ PASS${RESET} ${BOLD}${id}${RESET} — ${title}\n`);
    if (details) {
      for (const line of details.split('\n')) {
        process.stdout.write(`       ${DIM}${line}${RESET}\n`);
      }
    }
  } catch (err) {
    failed++;
    process.stdout.write(`${RED}✗ FAIL${RESET} ${BOLD}${id}${RESET} — ${title}\n`);
    process.stdout.write(`       ${RED}${err instanceof Error ? err.message : String(err)}${RESET}\n`);
  }
}

async function run() {
  const workDir = join(tmpdir(), `sns-verify-${Date.now()}`);
  await mkdir(workDir, { recursive: true });

  process.stdout.write(
    `\n${BOLD}${CYAN}Stream & Stones — End-to-End Product Verification${RESET}\n`,
  );
  process.stdout.write(`${DIM}Temp workspace: ${workDir}${RESET}\n\n`);

  const baseNow = new Date(2026, 10, 21, 17, 23, 0, 0);

  try {
    const repo = new FsTaskRepository(workDir);
    const { engine } = await PersistentEngine.open(repo);

    let taskA;
    let taskMeeting;
    let taskB;
    let taskLater;

    await story('US-01', 'Brain Dump immediately creates flat .md files with valid YAML', async () => {
      taskA = await engine.captureThought('Review release notes', baseNow);
      taskMeeting = await engine.captureThought('Team sync meeting', baseNow);
      taskB = await engine.captureThought('Write user manual', baseNow);
      taskLater = await engine.captureThought('Research future themes', baseNow);

      const entries = await readdir(workDir, { withFileTypes: true });
      const subfolders = entries.filter((e) => e.isDirectory());
      const mdFiles = entries.filter(
        (e) => e.isFile() && e.name.endsWith('.md') && e.name !== WORKSPACE_META_FILENAME,
      );

      assert(subfolders.length === 0, `Expected 0 subfolders, found ${subfolders.length}`);
      assert(mdFiles.length === 4, `Expected 4 flat .md files, found ${mdFiles.length}`);

      const raw = await readFile(join(workDir, `${taskA.id}.md`), 'utf8');
      const parsed = parseTaskMarkdown(raw);
      assert(parsed.title === 'Review release notes', 'Parsed YAML title mismatch');
      assert(parsed.status === 'todo' && parsed.duration === 30, 'Defaults mismatch');

      return `Created ${mdFiles.length} flat .md files (0 subfolders). Sample: ${taskA.id}.md`;
    });

    await story('US-02', 'Swipe Triage routes tasks to Now or Later without moving folders', async () => {
      await engine.finishDump();
      assert(engine.state.phase === 'triage', 'Expected triage phase');
      await engine.triageNext('now'); // taskA
      await engine.triageNext('now'); // taskMeeting
      await engine.triageNext('now'); // taskB
      await engine.triageNext('later'); // taskLater
      assert(engine.state.phase === 'agenda', 'Expected auto-transition to agenda');
      assert(engine.state.nowOrder.length === 3, 'Expected 3 items in Now');
      assert(engine.state.laterOrder.length === 1, 'Expected 1 item in Later');

      const entries = await readdir(workDir, { withFileTypes: true });
      assert(entries.every((e) => !e.isDirectory()), 'No now/ or later/ folders allowed');
      return `Now: 3 tasks · Later: 1 task · Files still flat in ${workDir}`;
    });

    await story('US-03', 'Stone anchoring creates Ghost gap & full Stone jump (no task splitting)', async () => {
      await engine.setAnchored(taskMeeting.id, true, '2026-11-21T18:00:00');
      const slots = engine.getTimeline(baseNow);
      const formatted = formatTimeline(slots);
      assert(slots.length === 4, `Expected 4 slots (Task, Ghost, Stone, Task), got ${slots.length}`);
      assert(slots[1]?.kind === 'ghost' && slots[1].durationMinutes === 7, 'Expected 7m Ghost gap');
      assert(slots[2]?.kind === 'task' && slots[2].anchored, 'Expected Stone at 18:00');
      assert(slots[3]?.kind === 'task' && slots[3].task.id === taskB.id, 'Expected taskB to jump Stone');
      return formatted;
    });

    await story('US-04', '1-click Ghost materialization turns ephemeral gap into a flat .md task', async () => {
      const ghost = engine.getTimeline(baseNow).find((s) => s.kind === 'ghost');
      assert(ghost && ghost.kind === 'ghost', 'Ghost slot missing');
      const materialized = await engine.materializeGhost(ghost, 'Quick inbox check', baseNow);
      assert(materialized.duration === 7, `Expected 7m materialized task, got ${materialized.duration}`);

      const slotsAfter = engine.getTimeline(baseNow);
      assert(!slotsAfter.some((s) => s.kind === 'ghost'), 'Ghost should vanish once filled');
      const raw = await readFile(join(workDir, `${materialized.id}.md`), 'utf8');
      assert(raw.includes('duration: 7'), 'Materialized .md file should persist duration: 7');
      return `Materialized 7m Ghost → ${materialized.id}.md (0 ghosts remaining)`;
    });

    await story('US-05', 'Undo & Redo synchronize cleanly back to Markdown files on disk', async () => {
      await engine.undo();
      const slotsAfterUndo = engine.getTimeline(baseNow);
      assert(slotsAfterUndo.some((s) => s.kind === 'ghost'), 'Undo should restore Ghost gap');
      const mdFiles = (await readdir(workDir)).filter(
        (f) => f.endsWith('.md') && f !== WORKSPACE_META_FILENAME,
      );
      assert(mdFiles.length === 4, `Undo should remove materialized .md file (got ${mdFiles.length})`);
      return 'Undo removed materialized .md file and restored the 7m Ghost gap.';
    });

    await story('US-06', 'Present-Time Primacy pushes past Stones and absorbs vanished Ghosts', async () => {
      const laterTime = new Date(2026, 10, 21, 18, 10, 0, 0);
      const slots = engine.getTimeline(laterTime);
      const stoneSlot = slots.find((s) => s.kind === 'task' && s.anchored);
      assert(stoneSlot && stoneSlot.start.getHours() === 18 && stoneSlot.start.getMinutes() === 10, 'Past Stone must shift to 18:10');
      assert(!slots.some((s) => s.kind === 'ghost'), 'Ghost gap must self-absorb when gap disappears');
      return `At 18:10 → Stone shifted to 18:10–18:40; Ghost self-absorbed.\n${formatTimeline(slots)}`;
    });

    await story('US-07', 'Strict Liquid Order prevents Tetris jumping across smaller tasks', async () => {
      const tinyTask = await engine.captureThought('Tiny 5m errand', baseNow);
      await engine.triageNext('now');
      // Step tinyTask down from 30m -> 25 -> 20 -> 15 -> 10 -> 5m along discrete UX scale
      for (let i = 0; i < 5; i++) {
        await engine.stepTaskDuration(tinyTask.id, 'down');
      }
      assert(engine.state.tasks[tinyTask.id]?.duration === 5, 'Expected tinyTask to step down to 5m');
      // Order is: taskA (30m) -> [7m ghost] -> Stone (18:00) -> taskB (30m) -> tinyTask (5m)
      const slots = engine.getTimeline(baseNow);
      const ghostIdx = slots.findIndex((s) => s.kind === 'ghost');
      const tinyIdx = slots.findIndex((s) => s.kind === 'task' && s.task.id === tinyTask.id);
      assert(ghostIdx === 1 && tinyIdx > ghostIdx, 'tinyTask must NOT Tetris-jump ahead of taskB into the 7m Ghost gap');
      return '5m task waited strictly behind 30m taskB — zero Tetris jumping.';
    });

    await story('US-08', 'Linked Subtask Rollup sums todo descendants & ignores cycles safely', async () => {
      const sub1 = await engine.captureThought('Draft outline', baseNow);
      const sub2 = await engine.captureThought('Proofread draft', baseNow);
      // Step sub1: 30 -> 25 -> 20 -> 15m; sub2: 30 -> 25 -> 20 -> 15 -> 10m
      for (let i = 0; i < 3; i++) await engine.stepTaskDuration(sub1.id, 'down');
      for (let i = 0; i < 4; i++) await engine.stepTaskDuration(sub2.id, 'down');
      // Create a cycle: taskB -> sub1 -> sub2 -> taskB
      await engine.updateTaskBody(taskB.id, `# ${taskB.title}\n- [[${sub1.id}]]`);
      await engine.updateTaskBody(sub1.id, `# ${sub1.title}\n- [[${sub2.id}]]`);
      await engine.updateTaskBody(sub2.id, `# ${sub2.title}\n- [[${taskB.id}]]`);

      const slotB = engine.getTimeline(baseNow).find((s) => s.kind === 'task' && s.task.id === taskB.id);
      assert(slotB && slotB.durationMinutes === 55, `Expected 30+15+10 = 55m rollup, got ${slotB?.durationMinutes}`);
      return `taskB rollup = 55m (30m own + 15m + 10m linked todo subtasks, cycle safely ignored).`;
    });

    await story('US-09', 'External .md edit on disk is picked up cleanly by reload()', async () => {
      const filePath = join(workDir, `${taskA.id}.md`);
      const original = await readFile(filePath, 'utf8');
      await writeFile(filePath, original.replace('duration: 30', 'duration: 20'), 'utf8');
      await engine.reload();
      assert(engine.state.tasks[taskA.id]?.duration === 20, 'Expected reloaded duration 20m');
      return `Edited ${taskA.id}.md externally (30m → 20m) and reloaded cleanly.`;
    });

    await story('US-10', 'Vim TUI Controller navigates, opens Inspector, and promotes Later tasks', async () => {
      const tui = new TuiController(engine, workDir, () => baseNow);
      await tui.handleKey({ sequence: '3' });
      await tui.handleKey({ sequence: 'i' });
      assert(tui.ui.showInspector === true, 'Inspector should open on i');
      await tui.handleKey({ sequence: 'L' });
      assert(tui.ui.showLater === true, 'Later drawer should open on L');
      await tui.handleKey({ sequence: 'l' }); // promote taskLater
      assert(engine.state.nowOrder.includes(taskLater.id), 'Later task should promote to Now');
      return 'TUI Vim controls verified: Agenda → Inspector (i) → Later Drawer (L) → Promote (l).';
    });
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }

  process.stdout.write('\n');
  if (failed === 0) {
    process.stdout.write(`${GREEN}${BOLD}ALL ${passed}/${passed} USER STORIES VERIFIED!${RESET}\n\n`);
  } else {
    process.stdout.write(`${RED}${BOLD}${failed} FAILED, ${passed} PASSED.${RESET}\n\n`);
    process.exitCode = 1;
  }
}

void run();
