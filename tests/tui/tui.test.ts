import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  calculateTimeline,
  DEFAULT_CORE_SETTINGS,
  formatTimeline,
  parseWorkspaceMetaMarkdown,
  stringDisplayWidth,
  WORKSPACE_META_FILENAME,
  type EngineState,
  type TaskNode,
} from '../../src/core/index.js';
import {
  createInitialUiState,
  parseDueInput,
  renderTui,
  runTuiApp,
  stripAnsi,
  TUI_ESCAPE_CODE_TIMEOUT_MS,
  TuiController,
  type KeyEvent,
} from '../../src/tui/index.js';

function at(hour: number, minute: number): Date {
  return new Date(2026, 10, 19, hour, minute, 0, 0);
}

async function typeText(controller: TuiController, text: string): Promise<void> {
  for (const ch of text) {
    await controller.handleKey({ sequence: ch });
  }
}

async function press(controller: TuiController, key: KeyEvent): Promise<'continue' | 'quit'> {
  return controller.handleKey(key);
}

describe('TUI Controller & Renderer — 3-phase Vim workflow', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'stream-and-stones-tui-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('parses HH:MM, military, European and full ISO due timestamps', () => {
    const ref = at(17, 23);
    expect(parseDueInput('18:00', ref)).toBe('2026-11-19T18:00:00');
    expect(parseDueInput('1700', ref)).toBe('2026-11-19T17:00:00');
    expect(parseDueInput('930', ref)).toBe('2026-11-19T09:30:00');
    expect(parseDueInput('18.30', ref)).toBe('2026-11-19T18:30:00');
    expect(parseDueInput('9:05', ref)).toBe('2026-11-19T09:05:00');
    expect(parseDueInput('2026-11-20T10:30:00', ref)).toBe('2026-11-20T10:30:00');
    expect(() => parseDueInput('25:00', ref)).toThrow(/invalid time/i);
    expect(() => parseDueInput('2500', ref)).toThrow(/invalid time/i);
    expect(() => parseDueInput('nonsense', ref)).toThrow(/invalid due/i);
  });

  it('drives Brain Dump -> Triage -> Agenda (Stone anchor, Ghost materialize, reorder, Later drawer)', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-t00${++seq}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Phase 1: Brain Dump
    expect(engine.state.phase).toBe('dump');
    await typeText(controller, 'Task A');
    await press(controller, { name: 'return' });
    await typeText(controller, 'Meeting');
    await press(controller, { name: 'return' });
    await typeText(controller, 'Task B');
    await press(controller, { name: 'return' });
    await typeText(controller, 'Later Idea');
    await press(controller, { name: 'return' });

    // Typing 'done' transitions to Triage
    await typeText(controller, 'done');
    await press(controller, { name: 'return' });
    expect(engine.state.phase).toBe('triage');
    expect(engine.state.triageQueue.length).toBe(4);

    // Phase 2: Triage with Vim keys (l = Now, h = Later, A = Accept All)
    await press(controller, { sequence: 'l' }); // Task A -> Now
    await press(controller, { sequence: 'l' }); // Meeting -> Now
    await press(controller, { sequence: 'l' }); // Task B -> Now
    await press(controller, { sequence: 'h' }); // Later Idea -> Later
    expect(engine.state.phase).toBe('agenda');
    expect(engine.state.nowOrder.length).toBe(3);
    expect(engine.state.laterOrder.length).toBe(1);

    // Phase 3: Press 's' on Meeting (index 1) -> immediately anchors at its current timeline position (17:53, NOT now 17:23!)
    await press(controller, { sequence: 'j' }); // select Meeting (17:53 - 18:23)
    await press(controller, { sequence: 's' });
    expect(controller.ui.inputMode.kind).toBe('none');
    expect(engine.state.tasks['2026-11-19-1723-t002-item']?.anchored).toBe(true);
    expect(engine.state.tasks['2026-11-19-1723-t002-item']?.due).toBe('2026-11-19T17:53:00');

    // Now reschedule Meeting to 18:00 using 'S'
    await press(controller, { sequence: 'S' }); // open anchor prompt (prefilled with 17:53)
    expect(controller.ui.inputMode.kind).toBe('anchor');
    // Clear prefilled "17:53" and type "18:00"
    for (let i = 0; i < 5; i++) {
      await press(controller, { name: 'backspace' });
    }
    await typeText(controller, '18:00');
    await press(controller, { name: 'return' });

    expect(formatTimeline(controller.getTimeline())).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [GHOST] Ghost (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );

    // Verify rendered ANSI frame contains uniform agenda cards and Ghost indicator
    const renderedAgenda = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
      ),
    );
    expect(renderedAgenda).toContain('Stream & Stones');
    expect(renderedAgenda).toContain('17:53 [GHOST] Ghost gap (7m)');
    expect(renderedAgenda).toContain('18:00 [STONE] Meeting (30m)');

    // Cursor followed Meeting to index 2 after Stone reschedule; move up ('k') to Ghost (index 1) and press 'm'
    expect(controller.ui.selectedIndex).toBe(2);
    await press(controller, { sequence: 'k' });
    expect(controller.ui.selectedIndex).toBe(1);
    await press(controller, { sequence: 'm' });
    expect(controller.ui.inputMode.kind).toBe('materialize');
    await typeText(controller, 'Gyors email');
    await press(controller, { name: 'return' });
    expect(controller.ui.selectedIndex).toBe(1);

    expect(formatTimeline(controller.getTimeline())).toBe(
      [
        '17:23 - 17:53 [TASK] Task A (30m)',
        '17:53 - 18:00 [TASK] Gyors email (7m)',
        '18:00 - 18:30 [TASK] [STONE] Meeting (30m)',
        '18:30 - 19:00 [TASK] Task B (30m)',
      ].join('\n'),
    );

    // Open Later drawer with 'L', promote 'Later Idea' to Now with 'l', close drawer with 'L'
    await press(controller, { sequence: 'L' });
    expect(controller.ui.showLater).toBe(true);
    await press(controller, { sequence: 'l' });
    expect(engine.state.laterOrder.length).toBe(0);
    expect(engine.state.nowOrder.length).toBe(5);
    await press(controller, { sequence: 'L' });
    expect(controller.ui.showLater).toBe(false);

    // Help overlay toggle and quit confirmation ('q' asks y/N; 'n' cancels; 'y' quits)
    await press(controller, { sequence: '?' });
    expect(controller.ui.showHelp).toBe(true);
    await press(controller, { name: 'escape' });
    expect(controller.ui.showHelp).toBe(false);

    expect(await press(controller, { sequence: 'q' })).toBe('continue');
    expect(controller.ui.inputMode.kind).toBe('confirm-quit');
    const confirmFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(confirmFrame).toContain('Quit Stream & Stones? [y/N]');

    // Cancelling with 'n' or Escape keeps the app running
    expect(await press(controller, { sequence: 'n' })).toBe('continue');
    expect(controller.ui.inputMode.kind).toBe('none');

    expect(await press(controller, { sequence: 'q' })).toBe('continue');
    expect(await press(controller, { name: 'escape' })).toBe('continue');
    expect(controller.ui.inputMode.kind).toBe('none');

    // Pressing 'q' again cancels (safe default) rather than double-tap quitting
    expect(await press(controller, { sequence: 'q' })).toBe('continue');
    expect(await press(controller, { sequence: 'q' })).toBe('continue');
    expect(controller.ui.inputMode.kind).toBe('none');

    // Confirming with 'y' exits cleanly
    expect(await press(controller, { sequence: 'q' })).toBe('continue');
    expect(await press(controller, { sequence: 'y' })).toBe('quit');
  });

  it('supports rename (r), inspector (i), disk reload (R), Ctrl+u clear, and viewport scroll windowing', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-s${String(++seq).padStart(3, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Ctrl+u clears dump buffer cleanly
    await typeText(controller, 'Mistyped');
    await press(controller, { name: 'u', ctrl: true });
    expect(controller.ui.dumpBuffer).toBe('');

    // Capture 12 tasks to verify scroll windowing on a compact terminal viewport
    for (let i = 1; i <= 12; i++) {
      await typeText(controller, `Task ${i}`);
      await press(controller, { name: 'return' });
    }
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'A' }); // Accept All -> Agenda

    expect(engine.state.phase).toBe('agenda');
    expect(controller.getTimeline()).toHaveLength(12);

    // Move selection to bottom (G) and render in a tight 14-row viewport
    await press(controller, { sequence: 'G' });
    expect(controller.ui.selectedIndex).toBe(11);

    const compactFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 90, rows: 14 },
      ),
    );
    expect(compactFrame).toContain('Task 12');
    expect(compactFrame).toContain('more above');

    // Rename Task 12 via 'r' + Ctrl+u
    await press(controller, { sequence: 'r' });
    expect(controller.ui.inputMode.kind).toBe('rename');
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, 'Final Milestone');
    await press(controller, { name: 'return' });
    expect(engine.state.tasks[engine.state.nowOrder[11]!]?.title).toBe('Final Milestone');

    // Toggle inspector panel ('i') and verify task details render
    await press(controller, { sequence: 'i' });
    expect(controller.ui.showInspector).toBe(true);
    const inspectorFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 90, rows: 24 },
      ),
    );
    expect(inspectorFrame).toContain('Inspector — Final Milestone');
    expect(inspectorFrame).toContain('Duration: own 30m + 0m children = 30m rollup');

    // Reload from disk ('R') preserves persisted rename
    await press(controller, { sequence: 'R' });
    expect(controller.ui.statusMessage).toContain('Reloaded 12 task(s)');
    expect(engine.state.tasks[engine.state.nowOrder[11]!]?.title).toBe('Final Milestone');
  });

  it('supports keyboard-first search (/, n/N), Stone reschedule (S), Ctrl+w word delete, $EDITOR open (o), and wrap-proof 80-col minimalism', async () => {
    let seq = 0;
    const openedFiles: string[] = [];
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-k${String(++seq).padStart(3, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23), {
      onOpenTaskFile: (filePath) => {
        openedFiles.push(filePath);
      },
    });

    // Ctrl+w deletes only the last word in Brain Dump
    await typeText(controller, 'Draft release typo');
    await press(controller, { name: 'w', ctrl: true });
    expect(controller.ui.dumpBuffer).toBe('Draft release');
    await press(controller, { name: 'return' });

    await typeText(controller, 'Design sync');
    await press(controller, { name: 'return' });
    await typeText(controller, 'Ship release');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'tab' });

    // Triage rename ('r'), open in $EDITOR ('o'), and Accept All ('A')
    await press(controller, { sequence: 'r' });
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, 'Review release');
    await press(controller, { name: 'return' });
    await press(controller, { sequence: 'o' });
    expect(openedFiles).toHaveLength(1);
    expect(openedFiles[0]).toMatch(/\.md$/);
    await press(controller, { sequence: 'A' });
    expect(engine.state.phase).toBe('agenda');

    // Empty Triage queue + Enter jumps straight to Agenda
    await press(controller, { sequence: '2' });
    expect(engine.state.phase).toBe('triage');
    await press(controller, { name: 'return' });
    expect(engine.state.phase).toBe('agenda');

    // Vim search '/' + 'n' / 'N' cycles matching tasks
    await press(controller, { sequence: '/' });
    await typeText(controller, 'release');
    await press(controller, { name: 'return' });
    expect(controller.ui.selectedIndex).toBe(0); // Review release
    await press(controller, { sequence: 'n' });
    expect(controller.ui.selectedIndex).toBe(2); // Ship release
    await press(controller, { sequence: 'N' });
    expect(controller.ui.selectedIndex).toBe(0); // back to Review release
    await press(controller, { name: 'escape' });
    expect(controller.ui.searchQuery).toBe('');

    // Anchor 'Design sync' (index 1) at its current position via 's' (17:53), then reschedule with 'S' to 18:15
    await press(controller, { sequence: 'j' });
    await press(controller, { sequence: 's' });
    const anchoredAtPos = controller.getTimeline().find((s) => s.kind === 'task' && s.anchored);
    expect(anchoredAtPos?.kind).toBe('task');
    if (anchoredAtPos?.kind === 'task') {
      expect(anchoredAtPos.task.due).toBe('2026-11-19T17:53:00');
    }

    const stoneIdx = controller.getTimeline().findIndex((s) => s.kind === 'task' && s.anchored);
    controller.ui.selectedIndex = stoneIdx;
    await press(controller, { sequence: 'S' });
    expect(controller.ui.inputMode.kind).toBe('anchor');
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, '18:15');
    await press(controller, { name: 'return' });

    const rescheduledStone = controller.getTimeline().find((s) => s.kind === 'task' && s.anchored);
    expect(rescheduledStone?.kind).toBe('task');
    if (rescheduledStone?.kind === 'task') {
      expect(rescheduledStone.task.due).toBe('2026-11-19T18:15:00');
    }

    // Pressing 'o' opens the task's flat .md file in external editor
    const targetIdx = controller.getTimeline().findIndex((s) => s.kind === 'task' && s.anchored);
    controller.ui.selectedIndex = targetIdx;
    await press(controller, { sequence: 'o' });
    expect(openedFiles).toHaveLength(2);
    expect(openedFiles[1]).toMatch(/\.md$/);

    // Header and footer never exceed an 80-column terminal width
    const frame80 = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    const lines = frame80.split('\n');
    expect(lines).toHaveLength(24);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(80);
    }
  });

  it('switches out of Brain Dump without typing "done" via Esc Normal mode (2/3/q), Tab/Shift+Tab cycle, and Alt+1/2/3 direct jump', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-d00${++seq}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Typing '2' or '3' in Dump Insert mode types into the draft (does NOT switch phases)
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpEditing).toBe(true);
    await typeText(controller, 'Buy 2 apples at 3pm');
    expect(controller.ui.dumpBuffer).toBe('Buy 2 apples at 3pm');
    expect(engine.state.phase).toBe('dump');

    // Esc exits typing into Dump Normal mode WITHOUT losing draft
    await press(controller, { name: 'escape' });
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpEditing).toBe(false);
    expect(controller.ui.dumpBuffer).toBe('Buy 2 apples at 3pm');

    const normalFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(normalFrame).toContain('[NORMAL]');

    // From Dump Normal mode, '3' jumps directly to Agenda, '1' returns to Dump Insert mode
    await press(controller, { sequence: '3' });
    expect(engine.state.phase).toBe('agenda');
    await press(controller, { sequence: '1' });
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpEditing).toBe(true);
    expect(controller.ui.dumpBuffer).toBe('Buy 2 apples at 3pm');

    // Capture the draft, then test direct Alt+3 / Alt+2 / Alt+1 jumps while actively typing
    await press(controller, { name: 'return' });
    expect(engine.state.triageQueue).toHaveLength(1);

    await press(controller, { name: '3', meta: true, sequence: '\x1b3' });
    expect(engine.state.phase).toBe('agenda');

    await press(controller, { name: '2', meta: true, sequence: '\x1b2' });
    expect(engine.state.phase).toBe('triage');

    await press(controller, { name: '1', meta: true, sequence: '\x1b1' });
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpEditing).toBe(true);

    // Tab cycles Dump -> Triage -> Agenda -> Dump; Shift+Tab cycles Dump -> Agenda -> Triage -> Dump
    await press(controller, { name: 'tab' });
    expect(engine.state.phase).toBe('triage');
    await press(controller, { name: 'tab' });
    expect(engine.state.phase).toBe('agenda');
    await press(controller, { name: 'tab' });
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpEditing).toBe(true);

    await press(controller, { name: 'tab', shift: true, sequence: '\x1b[Z' });
    expect(engine.state.phase).toBe('agenda');
    await press(controller, { name: 'tab', shift: true, sequence: '\x1b[Z' });
    expect(engine.state.phase).toBe('triage');
    await press(controller, { name: 'tab', shift: true, sequence: '\x1b[Z' });
    expect(engine.state.phase).toBe('dump');

    // Esc -> q prompts quit confirmation even from Dump; Ctrl+c still exits immediately
    await press(controller, { name: 'escape' });
    expect(await press(controller, { sequence: 'q' })).toBe('continue');
    expect(controller.ui.inputMode.kind).toBe('confirm-quit');
    expect(await press(controller, { sequence: 'n' })).toBe('continue');

    // Fresh TUI session opened on existing workspace renders ultra-minimal centered Brain Dump
    // WITHOUT accumulating captured/queued task titles underneath the input!
    const reopened = await PersistentEngine.open(repo);
    const reopenedController = new TuiController(reopened.engine, tempDir, () => at(17, 23));
    const reopenedDump = stripAnsi(
      renderTui(
        reopened.engine.state,
        reopenedController.ui,
        reopenedController.getTimeline(),
        reopenedController.getNow(),
        reopened.engine.canUndo,
        reopened.engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(reopenedDump).toContain('1 queued');
    expect(reopenedDump).not.toContain('Buy 2 apples at 3pm');

    // Prompt must be vertically centered (generous top margin) and horizontally centered with thick margins
    const dumpLines = reopenedDump.split('\n');
    const promptRowIdx = dumpLines.findIndex((line) => line.includes('Write a thought…'));
    expect(promptRowIdx).toBeGreaterThanOrEqual(8);
    expect(promptRowIdx).toBeLessThanOrEqual(14);
    const leadingSpaces = dumpLines[promptRowIdx]!.match(/^ */)?.[0].length ?? 0;
    expect(leadingSpaces).toBeGreaterThanOrEqual(10);

    expect(await press(controller, { name: 'c', ctrl: true })).toBe('quit');
  });

  it('inserts quick-added thoughts contextually in Triage (next in queue), Agenda (below cursor / Stone), and Later', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-qa${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    for (const title of ['Alpha', 'Beta', 'Gamma']) {
      await typeText(controller, title);
      await press(controller, { name: 'return' });
    }
    await press(controller, { name: 'tab' }); // -> Triage (showing Alpha; Beta, Gamma queued)
    expect(engine.state.phase).toBe('triage');

    // Quick-add in Triage -> inserts as the NEXT item right after Alpha (index 1, before Beta!)
    await press(controller, { sequence: 'a' });
    expect(controller.ui.inputMode.kind).toBe('append');
    await typeText(controller, 'Urgent Triage Idea');
    await press(controller, { name: 'return' });
    expect(engine.state.triageQueue.map((id) => engine.state.tasks[id]?.title)).toEqual([
      'Alpha',
      'Urgent Triage Idea',
      'Beta',
      'Gamma',
    ]);

    // Move all into Agenda
    await press(controller, { sequence: 'A' });
    expect(engine.state.phase).toBe('agenda');

    // Cursor is on Alpha (index 0) -> quick-add inserts directly below Alpha (index 1) and selects it
    await press(controller, { sequence: 'a' });
    await typeText(controller, 'Right Below Alpha');
    await press(controller, { name: 'return' });
    expect(engine.state.nowOrder.map((id) => engine.state.tasks[id]?.title)).toEqual([
      'Alpha',
      'Right Below Alpha',
      'Urgent Triage Idea',
      'Beta',
      'Gamma',
    ]);
    expect(controller.ui.selectedIndex).toBe(1);

    // Anchor Gamma (last in nowOrder) as a Stone at 17:53 (visually between Alpha and Right Below Alpha)
    // Wait: set Beta (index 3) as a Stone at 18:23 (right after Right Below Alpha) and add below that Stone!
    controller.ui.selectedIndex = 2; // Urgent Triage Idea (18:23 - 18:53)
    await press(controller, { sequence: 's' }); // anchor at 18:23
    const stoneIdx = controller
      .getTimeline()
      .findIndex((s) => s.kind === 'task' && s.task.title === 'Urgent Triage Idea');
    controller.ui.selectedIndex = stoneIdx;
    await press(controller, { sequence: 'a' });
    await typeText(controller, 'Right Below Stone');
    await press(controller, { name: 'return' });

    const titlesAfterStoneAdd = controller
      .getTimeline()
      .filter((s) => s.kind === 'task')
      .map((s) => s.task.title);
    const stonePosAfter = titlesAfterStoneAdd.indexOf('Urgent Triage Idea');
    expect(titlesAfterStoneAdd[stonePosAfter + 1]).toBe('Right Below Stone');

    // Defer Gamma to Later, open Later drawer, quick-add directly below Gamma
    const gammaIdx = controller
      .getTimeline()
      .findIndex((s) => s.kind === 'task' && s.task.title === 'Gamma');
    controller.ui.selectedIndex = gammaIdx;
    await press(controller, { sequence: 'd' });
    await press(controller, { sequence: 'L' });
    await press(controller, { sequence: 'a' });
    await typeText(controller, 'Later Addition');
    await press(controller, { name: 'return' });
    expect(engine.state.laterOrder.map((id) => engine.state.tasks[id]?.title)).toEqual([
      'Gamma',
      'Later Addition',
    ]);
  });

  it('removes the selected task from the Later drawer with D, keeps its note, and Undo restores it', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-12-13-0900-lr${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(9, 0));

    for (const title of ['Park One', 'Park Two']) {
      await typeText(controller, title);
      await press(controller, { name: 'return' });
    }
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'h' });
    await press(controller, { sequence: 'h' });
    await press(controller, { sequence: '1' });
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: 'L' });
    expect(engine.state.laterOrder).toHaveLength(2);
    const [firstId, secondId] = engine.state.laterOrder;

    await press(controller, { sequence: 'D' });
    expect(engine.state.laterOrder).toEqual([secondId]);
    expect(engine.state.tasks[firstId!]).toBeDefined();
    expect(engine.state.tasks[firstId!]!.status).not.toBe('done');
    expect(controller.ui.laterSelectedIndex).toBe(0);
    expect(controller.ui.showLater).toBe(true);

    await press(controller, { sequence: 'u' });
    expect(engine.state.laterOrder).toEqual([firstId, secondId]);
  });

  it('renders Later drawer from Brain Dump, fits help & long prompts in 80x24, and follows stepped tasks across Stones', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-ui${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    for (const title of ['Quick Task', 'Fixed Meeting', 'Deferred Item']) {
      await typeText(controller, title);
      await press(controller, { name: 'return' });
    }
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'l' }); // Quick Task -> Now
    await press(controller, { sequence: 'l' }); // Fixed Meeting -> Now
    await press(controller, { sequence: 'h' }); // Deferred Item -> Later

    // Switch back to Brain Dump, enter Normal mode, and open Later drawer ('L')
    await press(controller, { sequence: '1' });
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: 'L' });
    expect(controller.ui.showLater).toBe(true);

    const laterFromDumpFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(laterFromDumpFrame).toContain('Later (1)');
    expect(laterFromDumpFrame).toContain('Deferred Item');
    expect(laterFromDumpFrame).toContain('L/Esc: back');

    // Close Later drawer and jump to Agenda
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: '3' });

    // Anchor Fixed Meeting at 18:00, then step Quick Task (30m -> 45m) so it jumps past the Stone
    await press(controller, { sequence: 'j' }); // Fixed Meeting
    await press(controller, { sequence: 'S' });
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, '18:00');
    await press(controller, { name: 'return' });

    await press(controller, { sequence: 'g' }); // Quick Task (index 0, 30m fits in 37m before 18:00)
    await press(controller, { sequence: '+' }); // 30m -> 45m -> jumps past Stone to index 2!
    const selectedAfterStep = controller.getTimeline()[controller.ui.selectedIndex];
    expect(selectedAfterStep?.kind).toBe('task');
    if (selectedAfterStep?.kind === 'task') {
      expect(selectedAfterStep.task.title).toBe('Quick Task');
    }

    // Long prompt text never exceeds 80 columns
    await press(controller, { sequence: 'a' });
    await typeText(controller, 'A very long quick-add thought title that would otherwise wrap an 80-column terminal screen');
    const promptFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    const promptLines = promptFrame.split('\n');
    expect(promptLines).toHaveLength(24);
    for (const line of promptLines) {
      expect(line.length).toBeLessThanOrEqual(80);
    }
    await press(controller, { name: 'escape' });

    // Help overlay fits completely inside standard 80x24 viewport (including Agenda & close hint)
    await press(controller, { sequence: '?' });
    const helpFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    const helpLines = helpFrame.split('\n');
    expect(helpLines).toHaveLength(24);
    expect(helpFrame).toContain('Agenda & Later');
    expect(helpFrame).toContain('Press Esc, ?, or q to close help.');
    for (const line of helpLines) {
      expect(line.length).toBeLessThanOrEqual(80);
    }
  });

  it('supports Triage duration stepping (+/-) and mark-done (x) with Undo, plus cursor-follow on S reschedule', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-tr${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    for (const title of ['Quick Errand', 'Already Done', 'Big Task']) {
      await typeText(controller, title);
      await press(controller, { name: 'return' });
    }
    await press(controller, { name: 'tab' });
    expect(engine.state.phase).toBe('triage');

    // Step duration of Quick Errand down twice (30 -> 25 -> 20) and up once (20 -> 25)
    await press(controller, { sequence: '-' });
    await press(controller, { sequence: '-' });
    await press(controller, { sequence: '+' });
    expect(engine.state.tasks['2026-11-19-1723-tr01-item']?.duration).toBe(25);
    await press(controller, { sequence: 'l' }); // -> Now

    // Mark 'Already Done' done right from Triage with 'x', then Undo and mark done again
    await press(controller, { sequence: 'x' });
    expect(engine.state.tasks['2026-11-19-1723-tr02-item']?.status).toBe('done');
    expect(engine.state.triageQueue).toEqual(['2026-11-19-1723-tr03-item']);
    await press(controller, { sequence: 'u' });
    expect(engine.state.tasks['2026-11-19-1723-tr02-item']?.status).toBe('todo');
    expect(engine.state.triageQueue[0]).toBe('2026-11-19-1723-tr02-item');
    await press(controller, { sequence: 'x' });

    // Mark last triage card ('Big Task') done -> auto-transitions to Agenda
    await press(controller, { sequence: 'x' });
    expect(engine.state.phase).toBe('agenda');
    expect(engine.state.nowOrder).toEqual(['2026-11-19-1723-tr01-item']);
  });

  it('supports mid-line cursor editing (Left/Right/Home/End/Ctrl+a/e/k/Delete) and Later duration stepping (+/-)', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-cur${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Mid-line editing in Brain Dump: type "Ship v2 now", move left 6 -> "Ship |v2 now", delete 'v', insert 'v1 ' -> "Ship v1 2 now", then Delete '2 ' -> "Ship v1 now"
    await typeText(controller, 'Ship v2 now');
    await press(controller, { name: 'a', ctrl: true }); // cursor = 0
    expect(controller.ui.dumpCursor).toBe(0);
    await press(controller, { name: 'e', ctrl: true }); // cursor = 11
    expect(controller.ui.dumpCursor).toBe(11);
    for (let i = 0; i < 4; i++) {
      await press(controller, { name: 'left' });
    }
    // Cursor is right after "Ship v2" (index 7); Backspace '2', type '1'
    await press(controller, { name: 'backspace' });
    await typeText(controller, '1');
    // Move to end, add junk, then Ctrl+k from middle trims tail
    await press(controller, { name: 'end' });
    await typeText(controller, ' trailing');
    for (let i = 0; i < 9; i++) {
      await press(controller, { name: 'left' });
    }
    await press(controller, { name: 'k', ctrl: true });
    expect(controller.ui.dumpBuffer).toBe('Ship v1 now');

    // Render Brain Dump with cursor in the middle and verify 80x24 bounds
    await press(controller, { name: 'home' });
    await press(controller, { name: 'right' });
    const dumpFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(dumpFrame).toContain('Ship v1 now');
    for (const line of dumpFrame.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(80);
    }

    await press(controller, { name: 'return' }); // captures "Ship v1 now"
    await press(controller, { name: 'tab' }); // -> Triage
    await press(controller, { sequence: 'h' }); // -> Later (and Agenda)
    expect(engine.state.laterOrder).toHaveLength(1);

    // Open Later drawer and step duration +/- directly inside Later
    await press(controller, { sequence: 'L' });
    await press(controller, { sequence: '+' });
    expect(engine.state.tasks['2026-11-19-1723-cur01-item']?.duration).toBe(45);
    await press(controller, { sequence: '-' });
    await press(controller, { sequence: '-' });
    expect(engine.state.tasks['2026-11-19-1723-cur01-item']?.duration).toBe(25);

    // Mid-line rename in Later: Home -> Delete 'S' -> insert 'P' ("Phip v1 now" -> undo to verify)
    await press(controller, { sequence: 'r' });
    await press(controller, { name: 'home' });
    await press(controller, { name: 'delete' });
    await typeText(controller, 'C');
    await press(controller, { name: 'return' });
    expect(engine.state.tasks['2026-11-19-1723-cur01-item']?.title).toBe('Chip v1 now');
  });

  it('supports word-jump (Ctrl+Left/Right, Alt+b/f), Home/End/PageUp/PageDown nav, truthful Undo/Redo feedback, and wrap-proof 40-col narrow layout', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-nav${String(++seq).padStart(2, '0')}-very-long-stone-slug`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Empty Undo/Redo stack reports truthful status in Dump Normal mode
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: 'u' });
    expect(controller.ui.statusMessage).toBe('Nothing to undo.');
    await press(controller, { name: 'r', ctrl: true });
    expect(controller.ui.statusMessage).toBe('Nothing to redo.');
    await press(controller, { sequence: 'i' });

    // Word-jump editing in Brain Dump: "alpha beta gamma" -> Ctrl+Left -> Alt+b -> insert "top " -> Ctrl+Right -> insert "!"
    await typeText(controller, 'alpha beta gamma');
    await press(controller, { name: 'left', ctrl: true }); // before "gamma" (11)
    await press(controller, { name: 'b', meta: true, sequence: '\x1bb' }); // before "beta" (6)
    await typeText(controller, 'top ');
    await press(controller, { name: 'right', ctrl: true }); // after "beta" (14)
    await typeText(controller, '!');
    expect(controller.ui.dumpBuffer).toBe('alpha top beta! gamma');

    // Narrow 40-col Dump Normal mode with long draft never wraps
    await press(controller, { name: 'escape' });
    const narrowDump = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 40, rows: 20 },
      ),
    );
    expect(narrowDump.split('\n')).toHaveLength(20);
    for (const line of narrowDump.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(40);
    }

    await press(controller, { sequence: 'i' });
    await press(controller, { name: 'return' });
    for (let i = 2; i <= 14; i++) {
      await typeText(controller, `Item ${i}`);
      await press(controller, { name: 'return' });
    }
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'A' }); // -> Agenda with 14 items

    // PageDown / PageUp / End / Home navigation in Agenda
    await press(controller, { name: 'pagedown' });
    expect(controller.ui.selectedIndex).toBe(10);
    await press(controller, { name: 'end' });
    expect(controller.ui.selectedIndex).toBe(13);
    await press(controller, { name: 'pageup' });
    expect(controller.ui.selectedIndex).toBe(3);
    await press(controller, { name: 'home' });
    expect(controller.ui.selectedIndex).toBe(0);

    // Anchor Item 2 as Stone at 18:00 (creating Ghost gap), open Inspector, verify 40-col narrow render never exceeds 40 cols
    await press(controller, { sequence: 'j' });
    await press(controller, { sequence: 'S' });
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, '18:00');
    await press(controller, { name: 'return' });
    await press(controller, { sequence: 'i' });

    // Check both Stone inspector and Ghost inspector at 40 cols
    for (const targetIdx of [controller.ui.selectedIndex, controller.ui.selectedIndex - 1]) {
      controller.ui.selectedIndex = targetIdx;
      const narrowFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 40, rows: 24 },
        ),
      );
      expect(narrowFrame.split('\n')).toHaveLength(24);
      for (const line of narrowFrame.split('\n')) {
        expect(line.length).toBeLessThanOrEqual(40);
      }
    }
  });

  it('supports Alt+Backspace / Alt+d word deletion, live shrinking Ghost duration, truthful bounds, and 40-col empty views', async () => {
    let seq = 0;
    let currentTime = at(17, 23);
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-wd${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => currentTime);

    // 40-col empty Agenda and empty Triage never wrap past 40 columns
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: '3' });
    const emptyAgenda40 = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 40, rows: 20 },
      ),
    );
    expect(emptyAgenda40.split('\n')).toHaveLength(20);
    for (const line of emptyAgenda40.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(40);
    }

    // Alt+Backspace deletes word before cursor; Alt+d deletes word after cursor
    await press(controller, { sequence: '1' });
    await typeText(controller, 'keep drop mid tail');
    await press(controller, { name: 'backspace', meta: true, sequence: '\x1b\x7f' }); // deletes "tail"
    expect(controller.ui.dumpBuffer).toBe('keep drop mid');
    await press(controller, { name: 'home' });
    await press(controller, { name: 'right', ctrl: true }); // after "keep" (4)
    await press(controller, { name: 'd', meta: true, sequence: '\x1bd' }); // deletes " drop"
    expect(controller.ui.dumpBuffer).toBe('keep mid');
    await press(controller, { name: 'return' });

    await typeText(controller, 'Fixed Stone');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'A' });

    // Unchanged rename reports truthful feedback; min duration bound reports truthful feedback
    await press(controller, { sequence: 'r' });
    await press(controller, { name: 'return' });
    expect(controller.ui.statusMessage).toBe('Title unchanged.');

    // Anchor Fixed Stone at 18:00 -> creates 7m Ghost gap at 17:53 - 18:00
    await press(controller, { sequence: 'j' });
    await press(controller, { sequence: 'S' });
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, '18:00');
    await press(controller, { name: 'return' });

    // Open Ghost materialize prompt at 17:23 (7m gap), advance clock 2m to 17:25 (5m gap) while typing!
    await press(controller, { sequence: 'k' }); // select Ghost slot
    await press(controller, { sequence: 'm' });
    await typeText(controller, 'Quick Ping');
    currentTime = at(17, 25);

    // Live materialize prompt label dynamically reflects the shrunk 5m gap BEFORE pressing Enter!
    const livePromptFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(livePromptFrame).toContain('Fill 5m gap:');

    await press(controller, { name: 'return' });

    // Materialized task must use live 5m gap (not stale 7m) so it fills the gap without jumping the Stone!
    const timeline = controller.getTimeline();
    expect(timeline.some((s) => s.kind === 'ghost')).toBe(false);
    const materialized = timeline.find((s) => s.kind === 'task' && s.task.title === 'Quick Ping');
    expect(materialized?.kind).toBe('task');
    if (materialized?.kind === 'task') {
      expect(materialized.durationMinutes).toBe(5);
    }

    // Shift+Up / Shift+Down reorders liquid tasks (parity with Obsidian Desktop) and reports boundary status
    await press(controller, { name: 'up', shift: true }); // moves Quick Ping above keep mid
    expect(engine.state.nowOrder[0]).toBe(materialized?.kind === 'task' ? materialized.task.id : '');
    await press(controller, { name: 'up', shift: true }); // boundary at top
    expect(controller.ui.statusMessage).toBe('Already at top of liquid stream.');
    await press(controller, { name: 'down', shift: true }); // moves Quick Ping back below keep mid
    expect(engine.state.nowOrder[1]).toBe(materialized?.kind === 'task' ? materialized.task.id : '');

    // Alt+Backspace via \x1b\x08 also deletes previous word cleanly
    await press(controller, { sequence: 'r' });
    await press(controller, { sequence: '\x1b\x08' });
    expect(controller.ui.inputMode.kind === 'rename' ? controller.ui.inputMode.buffer : '').toBe('Quick');
    await press(controller, { name: 'escape' });

    // Stepping down to minimum (0m) and pressing '-' again reports truthful bound message
    for (let i = 0; i < 4; i++) {
      await press(controller, { sequence: '-' });
    }
    expect(controller.ui.statusMessage).toBe('Already at minimum duration (0m).');

    // Stepping up past 60m into 90m (1h 30m) and beyond 5h (Card 109, Card 118)
    for (let i = 0; i < 12; i++) {
      await press(controller, { sequence: '+' });
    }
    expect(controller.ui.statusMessage).toBe('Duration of "Quick Ping" → 1h 30m.');
    for (let i = 0; i < 5; i++) {
      await press(controller, { sequence: '+' });
    }
    // With uncapped stepping, 5 more presses past 90m reach 360m (6h), not max
    expect(controller.ui.statusMessage).toBe('Duration of "Quick Ping" → 6h.');
    // Continue stepping to 24h (1440m) to hit the cap
    // From 360: 18 presses of +60 → 1440m (24h), then one more press to trigger the bounds message
    for (let i = 0; i < 18; i++) {
      await press(controller, { sequence: '+' });
    }
    expect(controller.ui.statusMessage).toBe('Duration of "Quick Ping" → 24h.');
    await press(controller, { sequence: '+' });
    expect(controller.ui.statusMessage).toBe('Already at maximum duration (24h).');
  });

  it('supports Alt+1/2/3 from inline prompts, Undo-to-Dump Insert restore, scrollable narrow Help, Ghost hints, and Triage rollup badges', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-p33${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Create child subtask and parent referencing [[child]] in Brain Dump
    await typeText(controller, 'Subtask');
    await press(controller, { name: 'return' });
    const childId = engine.state.triageQueue[0]!;
    await typeText(controller, `Parent [[${childId}]]`);
    await press(controller, { name: 'return' });

    // Switch Dump -> Triage via Esc then '2' (leaving dumpEditing=false), then Undo ('u') back to Dump:
    // Undo transitioning back to Dump restores Insert mode (dumpEditing=true) ready to type!
    await press(controller, { name: 'escape' });
    expect(controller.ui.dumpEditing).toBe(false);
    await press(controller, { sequence: '2' });
    expect(engine.state.phase).toBe('triage');
    await press(controller, { sequence: 'u' });
    expect(engine.state.phase).toBe('dump');
    expect(controller.ui.dumpEditing).toBe(true);

    // Go to Triage, accept Subtask -> Now so Parent (with [[childId]]) is the top Triage card
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'l' });
    const triageFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    // Parent (30m own + 30m child = 60m rollup) displays rollup badge directly in Triage!
    expect(triageFrame).toContain('60m (30m + 1)');

    // Open Quick-Add prompt ('a') in Triage, then press Alt+3 -> cancels prompt and jumps to Agenda!
    await press(controller, { sequence: 'a' });
    expect(controller.ui.inputMode.kind).toBe('append');
    await press(controller, { name: '3', meta: true, sequence: '\x1b3' });
    expect(controller.ui.inputMode.kind).toBe('none');
    expect(engine.state.phase).toBe('agenda');

    // Anchor Subtask at 18:00 to create a Ghost slot, then verify expanded Ghost hint on 'd' and 'r'
    await press(controller, { sequence: 'S' });
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, '18:00');
    await press(controller, { name: 'return' });
    await press(controller, { sequence: 'g' }); // Ghost slot at index 0
    await press(controller, { sequence: 'd' });
    expect(controller.ui.statusMessage).toContain('Ghost slot is ephemeral');
    controller.ui.statusMessage = null;
    await press(controller, { sequence: 'r' });
    expect(controller.ui.statusMessage).toContain('Ghost slot is ephemeral');

    // Scrollable Help overlay on short narrow terminal (60x16): starts at top, scrolls down to Agenda section with j / G!
    await press(controller, { sequence: '?' });
    const topHelp = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 60, rows: 16 },
      ),
    );
    expect(topHelp.split('\n')).toHaveLength(16);
    expect(topHelp).toContain('j/k: scroll');
    expect(topHelp).not.toContain('Phase 3 — Agenda');

    await press(controller, { sequence: 'G' });
    const bottomHelp = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 60, rows: 16 },
      ),
    );
    expect(bottomHelp.split('\n')).toHaveLength(16);
    expect(bottomHelp).toContain('Materialize Ghost');
    expect(bottomHelp).toContain('Press Esc, ?, or q to close help.');
    expect(bottomHelp).toContain('▲ j/k: scroll');
    for (const line of bottomHelp.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(60);
    }
    await press(controller, { name: 'escape' });
    expect(controller.ui.showHelp).toBe(false);
    expect(controller.ui.helpScrollOffset).toBe(0);
  });

  it('shows a read-only timed Sub-Agenda preview in the Agenda inspector (I003 foundation)', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-p37${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    await typeText(controller, 'Subtask');
    await press(controller, { name: 'return' });
    const subId = engine.state.triageQueue[0]!;
    await typeText(controller, `Parent [[${subId}]]`);
    await press(controller, { name: 'return' });
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'h' }); // Subtask -> Later (not a root row)
    await press(controller, { sequence: 'l' }); // Parent -> Now
    await press(controller, { sequence: 'i' });

    const frame = (): string =>
      stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 24 },
        ),
      );
    const before = JSON.stringify(engine.state.nowOrder);
    const out = frame();
    expect(out).toContain('Inspector — Parent');
    expect(out).toMatch(/Sub-Agenda preview: \d{2}:\d{2} Subtask \(30m\)/);
    expect(JSON.stringify(engine.state.nowOrder)).toBe(before);
  });

  it('shows body-only linked subtasks, marks completed subtasks with ✓, respects Hide Done, and guards corrupt child Stones in Sub-Agenda preview (172)', async () => {
    const subTodo: TaskNode = {
      id: '2026-11-19-1723-p721-todo',
      title: 'Draft notes',
      status: 'todo',
      anchored: false,
      duration: 15,
      links: [],
    };
    const subDone: TaskNode = {
      id: '2026-11-19-1723-p722-done',
      title: 'Done prep',
      status: 'done',
      completedAt: '2026-11-19T17:10:00',
      anchored: false,
      duration: 10,
      links: [],
    };
    const parentBodyOnly: TaskNode = {
      id: '2026-11-19-1723-p723-parent',
      title: 'Body Linked Parent',
      status: 'todo',
      anchored: false,
      duration: 20,
      links: [], // Intentionally empty frontmatter links; subtasks only in Markdown body
      body: `- [ ] [[${subTodo.id}]]\n- [x] [[${subDone.id}]]`,
    };
    const state: EngineState = {
      phase: 'agenda',
      tasks: {
        [subTodo.id]: subTodo,
        [subDone.id]: subDone,
        [parentBodyOnly.id]: parentBodyOnly,
      },
      triageQueue: [],
      nowOrder: [parentBodyOnly.id],
      laterOrder: [],
    };
    const timeline = calculateTimeline([parentBodyOnly], at(17, 23), Object.values(state.tasks));
    const uiBase = { ...createInitialUiState(), showInspector: true, selectedIndex: 0 };

    const shownAll = stripAnsi(
      renderTui(state, uiBase, timeline, at(17, 23), false, false, { cols: 100, rows: 24 }),
    );
    expect(shownAll).toContain('Inspector — Body Linked Parent');
    expect(shownAll).toContain('Sub-Agenda preview:');
    expect(shownAll).toContain('✓ Done prep (0m)');
    expect(shownAll).toContain('Draft notes (15m)');

    const hiddenDone = stripAnsi(
      renderTui(
        state,
        { ...uiBase, hideDone: true },
        timeline,
        at(17, 23),
        false,
        false,
        { cols: 100, rows: 24 },
      ),
    );
    expect(hiddenDone).toContain('Sub-Agenda preview:');
    expect(hiddenDone).toContain('Draft notes (15m)');
    expect(hiddenDone).not.toContain('Done prep');

    // Corrupt unscheduled Stone child (missing due) must never crash Inspector render
    const badStoneChild: TaskNode = {
      id: '2026-11-19-1723-p724-bad',
      title: 'Corrupt Stone',
      status: 'todo',
      anchored: true,
      duration: 10,
      links: [],
    };
    const corruptState: EngineState = {
      ...state,
      tasks: {
        ...state.tasks,
        [badStoneChild.id]: badStoneChild,
        [parentBodyOnly.id]: { ...parentBodyOnly, links: [badStoneChild.id], body: undefined },
      },
    };
    const corruptTimeline = calculateTimeline(
      [corruptState.tasks[parentBodyOnly.id]!],
      at(17, 23),
      Object.values(corruptState.tasks),
    );
    const safeOut = stripAnsi(
      renderTui(corruptState, uiBase, corruptTimeline, at(17, 23), false, false, {
        cols: 100,
        rows: 24,
      }),
    );
    expect(safeOut).toContain('Inspector — Body Linked Parent');
    expect(safeOut).not.toContain('Sub-Agenda preview:');
  });

  it('supports Later rollup badges, ArrowRight promote, Later Inspector, closed-Ghost prompt label, and short-terminal height bounds', async () => {
    let seq = 0;
    let currentTime = at(17, 23);
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-p36${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => currentTime);

    await typeText(controller, 'Subtask');
    await press(controller, { name: 'return' });
    const subId = engine.state.triageQueue[0]!;
    await typeText(controller, `Parent [[${subId}]]`);
    await press(controller, { name: 'return' });
    await typeText(controller, 'Stone Meeting');
    await press(controller, { name: 'return' });

    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'l' }); // Subtask -> Now
    await press(controller, { sequence: 'h' }); // Parent -> Later
    await press(controller, { sequence: 'l' }); // Stone Meeting -> Now

    // Open Later drawer -> shows rollup badge (60m (30m + 1)) and toggles Task Inspector ('i')
    await press(controller, { sequence: 'L' });
    await press(controller, { sequence: 'i' });
    const laterFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 84, rows: 22 },
      ),
    );
    expect(laterFrame).toContain('60m (30m + 1)');
    expect(laterFrame).toContain('Inspector — Parent');
    expect(laterFrame).toContain('Linked todo subtasks (1): Subtask (30m)');

    // ArrowRight promotes from Later -> Now cleanly
    await press(controller, { name: 'right' });
    expect(engine.state.laterOrder).toHaveLength(0);
    expect(engine.state.nowOrder).toHaveLength(3);
    await press(controller, { sequence: 'i' }); // close inspector
    await press(controller, { sequence: 'L' }); // close Later

    // Anchor Stone Meeting at 18:00 -> creates 7m Ghost gap at index 1
    await press(controller, { sequence: 'j' }); // Stone Meeting
    await press(controller, { sequence: 'S' });
    await press(controller, { name: 'u', ctrl: true });
    await typeText(controller, '18:00');
    await press(controller, { name: 'return' });

    // Open Ghost prompt, then advance clock to 17:30 so 30m Subtask reaches 18:00 and Ghost gap closes to 0m!
    await press(controller, { sequence: 'k' }); // Ghost slot
    await press(controller, { sequence: 'm' });
    currentTime = at(17, 30);
    const closedGhostFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 20 },
      ),
    );
    expect(closedGhostFrame).toContain('Gap closed — add task:');
    await press(controller, { name: 'escape' });

    // Ultra-short 7-row tmux split never overflows viewport.rows
    const shortFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 60, rows: 7 },
      ),
    );
    expect(shortFrame.split('\n')).toHaveLength(7);
  });

  it('converges scroll window without clipping indicators, supports Triage Inspector (i), Later Stone unanchor (s), Ctrl+h/I/A editing, and clears stale prompts on external deletion', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-p39${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    // Ctrl+h backspaces in Insert mode; Esc -> I jumps to start, Esc -> A jumps to end
    await typeText(controller, 'TaskX');
    await press(controller, { name: 'h', ctrl: true });
    expect(controller.ui.dumpBuffer).toBe('Task');
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: 'I' });
    expect(controller.ui.dumpEditing).toBe(true);
    expect(controller.ui.dumpCursor).toBe(0);
    await typeText(controller, 'Sub ');
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: 'A' });
    expect(controller.ui.dumpCursor).toBe('Sub Task'.length);
    await typeText(controller, ' 1');
    await press(controller, { name: 'return' });
    const subId = engine.state.triageQueue[0]!;
    expect(engine.state.tasks[subId]?.title).toBe('Sub Task 1');

    // Add Parent linking [[subId]] and 18 more tasks to test Triage Inspector and scroll window convergence
    await typeText(controller, `Parent [[${subId}]]`);
    await press(controller, { name: 'return' });
    for (let i = 1; i <= 18; i++) {
      await typeText(controller, `Item ${i}`);
      await press(controller, { name: 'return' });
    }

    // Enter Triage, move Sub Task 1 -> Now so Parent is top Triage card, toggle Inspector ('i')
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'l' });
    await press(controller, { sequence: 'i' });
    expect(controller.ui.showInspector).toBe(true);
    const triageInspectorFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 84, rows: 22 },
      ),
    );
    expect(triageInspectorFrame).toContain('Inspector — Parent');
    expect(triageInspectorFrame).toContain('Linked todo subtasks (1): Sub Task 1 (30m)');
    await press(controller, { sequence: 'i' }); // close inspector
    await press(controller, { sequence: 'A' }); // Accept all 19 remaining -> 20 tasks in Agenda

    // Scroll window convergence: 20 tasks, rows=16 (bodyBudget=11, listBudget=10), selectedIndex=5
    // Previously this overflowed to 11 lines and clipped '▼ ... more below'!
    controller.ui.selectedIndex = 5;
    const midScrollFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 84, rows: 16 },
      ),
    );
    expect(midScrollFrame.split('\n')).toHaveLength(16);
    expect(midScrollFrame).toContain('▲');
    expect(midScrollFrame).toContain('▼');
    expect(midScrollFrame).toContain('▸');

    // Anchor selected task as Stone, defer to Later, open Later, unanchor via 's'
    const targetSlot = controller.getTimeline()[controller.ui.selectedIndex]!;
    expect(targetSlot.kind).toBe('task');
    const stoneTaskId = targetSlot.kind === 'task' ? targetSlot.task.id : '';
    await press(controller, { sequence: 's' });
    expect(engine.state.tasks[stoneTaskId]?.anchored).toBe(true);
    await press(controller, { sequence: 'd' });
    await press(controller, { sequence: 'L' });
    await press(controller, { sequence: 's' });
    expect(engine.state.tasks[stoneTaskId]?.anchored).toBe(false);
    expect(controller.ui.statusMessage).toContain('Unanchored');
    // Pressing 's' again on now-liquid Later task reports truthful hint
    await press(controller, { sequence: 's' });
    expect(controller.ui.statusMessage).toContain('Promote to Now');
    await press(controller, { sequence: 'L' });

    // Stale rename prompt is cleared when target task is deleted externally and reloaded
    const firstSlot = controller.getTimeline()[0]!;
    const firstId = firstSlot.kind === 'task' ? firstSlot.task.id : '';
    controller.ui.selectedIndex = 0;
    await press(controller, { sequence: 'r' });
    expect(controller.ui.inputMode.kind).toBe('rename');
    await repo.deleteTask(firstId);
    await engine.reload();
    controller.reconcileUiAfterReload();
    expect(controller.ui.inputMode.kind).toBe('none');
  });

  it('memoizes getTimeline() per state/minute, supports Dump Normal Ctrl+d, Triage Stone unanchor (s), Later S hint, 7-row Dump prompt, and compact colored 40-col header', async () => {
    let seq = 0;
    let currentTime = at(17, 23);
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-1723-p42${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => currentTime);

    // 1. Ultra-short 7-row Brain Dump pane still displays the input prompt (topPad=0, never clipped off!)
    await typeText(controller, 'Short pane thought');
    const shortDump = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 60, rows: 7 },
      ),
    );
    expect(shortDump.split('\n')).toHaveLength(7);
    expect(shortDump).toContain('Short pane thought');

    // 2. Capture, enter Normal mode, and finish Dump via Ctrl+d (parity with Insert mode)
    await press(controller, { name: 'return' });
    await press(controller, { name: 'escape' });
    expect(controller.ui.dumpEditing).toBe(false);
    await press(controller, { name: 'd', ctrl: true });
    expect(engine.state.phase).toBe('triage');
    expect(controller.ui.dumpEditing).toBe(true);

    // 3. Triage 's' unanchors an anchored Stone card back to Liquid (and shows hint on Liquid)
    const triageId = engine.state.triageQueue[0]!;
    await engine.setAnchored(triageId, true, '2026-11-19T18:00:00');
    await press(controller, { sequence: 's' });
    expect(engine.state.tasks[triageId]?.anchored).toBe(false);
    expect(controller.ui.statusMessage).toContain('Unanchored');
    await press(controller, { sequence: 's' });
    expect(controller.ui.statusMessage).toContain('Send to Now');

    // 4. Move to Agenda and verify getTimeline() returns the exact memoized array reference within the same state+minute
    await press(controller, { sequence: 'l' });
    expect(engine.state.phase).toBe('agenda');
    const t1 = controller.getTimeline();
    const t2 = controller.getTimeline();
    expect(t2).toBe(t1);
    currentTime = at(17, 24);
    const t3 = controller.getTimeline();
    expect(t3).not.toBe(t1);

    // 5. Compact 40-col header preserves ANSI active-tab highlighting & all 3 tabs without stripping colors
    const raw40 = renderTui(
      engine.state,
      controller.ui,
      controller.getTimeline(),
      controller.getNow(),
      engine.canUndo,
      engine.canRedo,
      { cols: 40, rows: 20 },
    );
    const headerLineRaw = raw40.split('\n')[0]!;
    const headerLinePlain = stripAnsi(headerLineRaw);
    expect(headerLinePlain.length).toBeLessThanOrEqual(40);
    expect(headerLinePlain).toContain('[1]');
    expect(headerLinePlain).toContain('[2]');
    expect(headerLinePlain).toContain('[3]');
    expect(headerLineRaw).toContain('\x1b[36m'); // cyan active tab highlight preserved!

    // 6. Later 'S' shows helpful Stone hint
    await press(controller, { sequence: 'd' });
    await press(controller, { sequence: 'L' });
    await press(controller, { sequence: 'S' });
    expect(controller.ui.statusMessage).toContain('Promote to Now');

    // 7. Marking a task done ('x') in Agenda keeps it visible in Agenda with [DONE], 0m timeline duration,
    //    dimmed/italic/strikethrough ANSI styling, and intact saved duration; pressing 'x' again reopens it!
    await press(controller, { sequence: 'l' }); // promote back to Now
    await press(controller, { sequence: 'L' }); // close Later
    await press(controller, { sequence: 'x' }); // mark done
    expect(engine.state.tasks[triageId]?.status).toBe('done');
    expect(engine.state.tasks[triageId]?.duration).toBe(30); // saved duration intact!
    const doneSlots = controller.getTimeline();
    expect(doneSlots).toHaveLength(1);
    expect(doneSlots[0]?.durationMinutes).toBe(0);
    const doneRaw = renderTui(
      engine.state,
      controller.ui,
      doneSlots,
      controller.getNow(),
      engine.canUndo,
      engine.canRedo,
      { cols: 80, rows: 20 },
    );
    expect(stripAnsi(doneRaw)).toContain('[DONE]  Short pane thought (0m)');
    expect(doneRaw).toContain('\x1b[9m'); // ANSI strikethrough
    expect(doneRaw).toContain('\x1b[3m'); // ANSI italic
    await press(controller, { sequence: 'x' }); // toggle back to todo
    expect(engine.state.tasks[triageId]?.status).toBe('todo');
    expect(controller.getTimeline()[0]?.durationMinutes).toBe(30);
  });

  it('shows start-time-only in TUI Agenda view and wraps selected long task titles without truncating or overflowing viewport', async () => {
    let seq = 0;
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: () => `2026-11-19-0926-wrap${String(++seq).padStart(2, '0')}-item`,
    });
    const controller = new TuiController(engine, tempDir, () => at(9, 26));

    const longTitle = 'Jó lesz ma Ilkás meetingen részt venni és megbeszélni a heti terveket?';
    await typeText(controller, 'Short first task');
    await press(controller, { name: 'return' });
    await typeText(controller, longTitle);
    await press(controller, { name: 'return' });
    await typeText(controller, 'Evening wrapup');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'tab' });
    await press(controller, { sequence: 'A' });

    // Unselected task 2 at 48 cols is truncated with ellipsis, while start times omit redundant end times
    controller.ui.selectedIndex = 0;
    const unselectedFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 48, rows: 16 },
      ),
    );
    expect(unselectedFrame).toContain('09:26 [TASK]  Short first task (30m)');
    expect(unselectedFrame).toContain('09:56 [TASK]  Jó lesz ma Ilkás');
    expect(unselectedFrame).not.toContain('09:26 - 09:56');
    expect(unselectedFrame).not.toContain('részt venni és megbeszélni');

    // Selecting task 2 wraps its full title cleanly across lines within 48 cols and exact 16 rows
    await press(controller, { sequence: 'j' });
    expect(controller.ui.selectedIndex).toBe(1);
    const selectedFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 48, rows: 16 },
      ),
    );
    const lines = selectedFrame.split('\n');
    expect(lines).toHaveLength(16);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(48);
    }
    expect(selectedFrame).toContain('Jó lesz ma Ilkás');
    expect(selectedFrame).toContain('részt venni');
    expect(selectedFrame).toContain('heti terveket? (30m)');
    expect(selectedFrame).toContain('10:26 [TASK]  Evening wrapup (30m)');

    // Deferring tasks to Later and opening the Later drawer ('L') also wraps the selected Later task title
    await press(controller, { sequence: 'd' }); // defer longTitle task
    await press(controller, { sequence: 'g' });
    await press(controller, { sequence: 'd' }); // defer Short first task
    await press(controller, { sequence: 'L' });
    controller.ui.laterSelectedIndex = 1; // select Short first task so longTitle at index 0 is unselected
    const laterUnselectedFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 48, rows: 16 },
      ),
    );
    expect(laterUnselectedFrame).not.toContain('heti terveket? (30m)');

    await press(controller, { sequence: 'k' }); // select longTitle at index 0 in Later drawer
    expect(controller.ui.laterSelectedIndex).toBe(0);
    const laterSelectedFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 48, rows: 16 },
      ),
    );
    const laterLines = laterSelectedFrame.split('\n');
    expect(laterLines).toHaveLength(16);
    for (const line of laterLines) {
      expect(line.length).toBeLessThanOrEqual(48);
    }
    expect(laterSelectedFrame).toContain('Jó lesz ma Ilkás');
    expect(laterSelectedFrame).toContain('heti terveket? (30m)');
    expect(laterSelectedFrame).toContain('Short first task (30m)');

    // Also verify Triage focus card wraps long titles across lines inside the box at 48 cols
    await press(controller, { sequence: 'L' }); // close Later
    await press(controller, { sequence: '1' });
    await typeText(controller, longTitle);
    await press(controller, { name: 'return' });
    await press(controller, { name: 'tab' }); // switch to Phase 2 Triage
    const triageWrappedFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 48, rows: 16 },
      ),
    );
    const triageLines = triageWrappedFrame.split('\n');
    expect(triageLines).toHaveLength(16);
    for (const line of triageLines) {
      expect(line.length).toBeLessThanOrEqual(48);
    }
    expect(triageWrappedFrame).toContain('Jó lesz ma Ilkás');
    expect(triageWrappedFrame).toContain('megbeszélni a heti');
    expect(triageWrappedFrame).toContain('terveket?');
  });

  it('excludes active parent task from TUI sub-agenda fuzzy picker and uses injected clock for load-file boundary snapshots', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const fixedDate = new Date(2028, 6, 4, 14, 15, 33, 0);
    const controller = new TuiController(engine, tempDir, () => fixedDate);

    const parent = await engine.captureThought('Alpha Parent', fixedDate);
    const other = await engine.captureThought('Alpha Child', fixedDate);
    await engine.finishDump();
    await engine.acceptAllTriage();

    // Open sub-agenda on parent and open quick-add prompt ('a')
    await controller.openTaskAsSubAgenda(parent.id);
    await press(controller, { sequence: 'a' });
    await typeText(controller, 'Alpha');

    // Only 'Alpha Child' should match (parent itself is excluded)
    const frame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 120, rows: 24 },
      ),
    );
    expect(frame).toContain('1 match(es)');

    await press(controller, { name: 'down' });
    await press(controller, { name: 'return' });
    expect(engine.state.tasks[parent.id]?.links).toContain(other.id);
    expect(engine.state.tasks[parent.id]?.links).not.toContain(parent.id);

    // Loading a link file into Agenda creates a second-precision timestamped boundary snapshot
    controller.closeSubAgenda();
    const planPath = join(tempDir, 'plan.md');
    await writeFile(planPath, `# Plan\n\n- [[${other.id}]]\n`, 'utf8');
    await press(controller, { sequence: 'f' });
    await typeText(controller, 'plan.md');
    await press(controller, { name: 'return' });
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    await press(controller, { sequence: 'r' });

    const snapshotRaw = await readFile(join(tempDir, 'agenda-2028-07-04-14-15-33.md'), 'utf8');
    expect(snapshotRaw).toContain(parent.id);
  });

  it('awaits flushing pending debounced workspace ordering to stream-and-stones.md before runTuiApp resolves on quit', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const first = await engine.captureThought('First Task', at(10, 0));
    const second = await engine.captureThought('Second Task', at(10, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.flush();

    const stdin = new PassThrough() as unknown as NodeJS.ReadStream;
    Object.assign(stdin, { isTTY: true, setRawMode: () => stdin });
    const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
    Object.assign(stdout, { isTTY: true, columns: 80, rows: 24 });

    const runPromise = runTuiApp({
      workspaceDir: tempDir,
      stdin,
      stdout,
      tickMs: 60_000,
    });

    // Wait briefly for initial render, then reorder ('J' moves First below Second -> debounced meta write)
    // and immediately quit ('q' then 'y') well within the 350ms metaDebounceMs window
    await new Promise((r) => setTimeout(r, 30));
    stdin.emit('keypress', 'J', { name: 'j', sequence: 'J', shift: true });
    stdin.emit('keypress', 'q', { name: 'q', sequence: 'q' });
    stdin.emit('keypress', 'y', { name: 'y', sequence: 'y' });

    await runPromise;

    const metaRaw = await readFile(join(tempDir, WORKSPACE_META_FILENAME), 'utf8');
    const parsed = parseWorkspaceMetaMarkdown(metaRaw);
    expect(parsed?.nowOrder).toEqual([second.id, first.id]);
  });

  it('handles Undo and mark-done during Triage Replace-vs-Append cleanly and reports total exported tasks including done items', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(engine, tempDir, () => at(10, 0));

    // Seed baseline Agenda with 1 task
    await engine.captureThought('Baseline Task', at(9, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();
    expect(engine.state.nowOrder).toHaveLength(1);

    // Dump 1 new task, swipe Now, Undo, then swipe Later -> no stale Replace prompt
    await press(controller, { sequence: '1' });
    await typeText(controller, 'Changed Mind');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'd', ctrl: true }); // finishDump -> triage
    await press(controller, { sequence: 'l' }); // Now -> triggers triage-finish
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    await press(controller, { sequence: 'u' }); // Undo triage-finish -> back to triage
    expect(engine.state.phase).toBe('triage');
    await press(controller, { sequence: 'h' }); // Later -> queue empty, no newly triaged Now items!
    expect(engine.state.phase).toBe('agenda');
    expect(controller.ui.inputMode.kind).toBe('none');

    // Dump 2 tasks: send first -> Now, mark second (last) done -> triggers triage-finish with newNowIds.length === 1
    await press(controller, { sequence: '1' });
    await typeText(controller, 'New Today');
    await press(controller, { name: 'return' });
    await typeText(controller, 'Finish In Triage');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'd', ctrl: true });
    await press(controller, { sequence: 'l' }); // New Today -> Now
    await press(controller, { sequence: 'x' }); // Finish In Triage -> done (empties triage queue)
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    if (controller.ui.inputMode.kind === 'triage-finish') {
      expect(controller.ui.inputMode.newNowIds).toHaveLength(1);
    }
    await press(controller, { sequence: 'a' }); // Append -> nowOrder has 2 tasks

    // Mark 1 task done in Agenda and export ('E') -> status must report 2 task(s), matching file's `count: 2`
    await press(controller, { sequence: 'x' });
    await press(controller, { sequence: 'E' });
    await press(controller, { name: 'return' });
    expect(controller.ui.statusMessage).toContain('2 task(s)');

    // Dump 1 task -> Now -> triage-finish: 't' exports timestamped snapshot and replaces Agenda
    await press(controller, { sequence: '1' });
    await typeText(controller, 'Timestamped Replacement');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'd', ctrl: true });
    await press(controller, { sequence: 'l' });
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    await press(controller, { sequence: 't' });
    expect(controller.ui.inputMode.kind).toBe('none');
    expect(engine.state.nowOrder).toHaveLength(1);
    const filesAfterT = await repo.listMarkdownFileNames();
    expect(
      filesAfterT.some((f) => /^agenda-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.md$/.test(f)),
    ).toBe(true);

    // Dump 1 task -> Now -> triage-finish: 'n' replaces Agenda without creating another snapshot
    const snapshotCountBeforeN = filesAfterT.filter((f) => f.startsWith('agenda-')).length;
    await press(controller, { sequence: '1' });
    await typeText(controller, 'No Export Replacement');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'd', ctrl: true });
    await press(controller, { sequence: 'l' });
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    await press(controller, { sequence: 'n' });
    expect(controller.ui.inputMode.kind).toBe('none');
    expect(engine.state.nowOrder).toHaveLength(1);
    const filesAfterN = await repo.listMarkdownFileNames();
    expect(filesAfterN.filter((f) => f.startsWith('agenda-')).length).toBe(snapshotCountBeforeN);
  });

  it('formats stone anchor status in configured IANA timezone and reports contextual sub-agenda removal', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    // In UTC, fixed date is 17:23; in America/New_York (UTC-5), local time is 12:23
    const utcDate = new Date('2026-11-22T17:23:00.000Z');
    engine.setTimeZone('America/New_York');

    const parent = await engine.captureThought('Parent Goal', utcDate);
    const subtask = await engine.captureThought('Subtask Step', utcDate);
    await engine.finishDump();
    await engine.acceptAllTriage();

    const controller = new TuiController(engine, tempDir, () => utcDate, {
      settings: { ...DEFAULT_CORE_SETTINGS, homeFolder: tempDir, timeZone: 'America/New_York' },
    });

    // Anchor first task at current position with 's' -> status message must show 12:23 (NOT raw UTC 17:23)
    await press(controller, { sequence: 's' });
    expect(controller.ui.statusMessage).toContain('at 12:23');

    // Open sub-agenda on parent, add subtask into parent, and remove via 'x' (agenda.remove)
    await controller.openTaskAsSubAgenda(parent.id);
    await engine.addExistingSubtaskToParent(parent.id, subtask.id);
    expect(controller.getTimeline().length).toBeGreaterThan(0);

    // Remove subtask from sub-agenda via 'D' (agenda.remove)
    await press(controller, { sequence: 'D', shift: true });
    expect(controller.ui.statusMessage).toBe(`Removed "Subtask Step" from sub-agenda (u to undo).`);
  });

  it('provides a keyboard-first fuzzy Markdown file picker on f/F (agenda-*.md first, arrow/Tab nav, explicit path fallback, and empty-view hints) (079)', async () => {
    const extDir = await mkdtemp(join(tmpdir(), 'sns-tui-ext-'));
    try {
      const repo = new FsTaskRepository(tempDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      const controller = new TuiController(engine, tempDir, () => at(12, 0));

      const t1 = await engine.captureThought('Morning Focus', at(11, 0));
      const t2 = await engine.captureThought('Afternoon Review', at(11, 0));
      await engine.finishDump();
      await engine.acceptAllTriage();

      // Export Agenda (creates agenda-2026-11-19.md) and create a custom plan file in workspace
      await press(controller, { sequence: 'E' });
      await press(controller, { name: 'return' });
      await writeFile(
        join(tempDir, 'sprint-notes.md'),
        `# Sprint Notes\n\n- [[${t2.id}]]\n`,
        'utf8',
      );
      // Create an external file outside workspaceDir
      const externalPlanPath = join(extDir, 'outside-plan.md');
      await writeFile(externalPlanPath, `# Outside Plan\n\n- [[${t1.id}]]\n`, 'utf8');

      // Defer both tasks so Agenda is empty -> verify empty Agenda & empty Triage show Load .md hints
      await engine.deferNowToLater(t1.id);
      await engine.deferNowToLater(t2.id);
      const emptyAgendaFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 100, rows: 20 },
        ),
      );
      expect(emptyAgendaFrame).toContain('[f] Load .md');

      await engine.setPhase('triage');
      const emptyTriageFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 100, rows: 20 },
        ),
      );
      expect(emptyTriageFrame).toContain('[F] Load .md');

      // Press 'f' -> picker populates sorted candidates (agenda-*.md first, stream-and-stones.md excluded)
      await press(controller, { sequence: 'f' });
      expect(controller.ui.inputMode.kind).toBe('load-file');
      if (controller.ui.inputMode.kind === 'load-file') {
        expect(controller.ui.inputMode.candidates?.[0]).toBe('agenda-2026-11-19.md');
        expect(controller.ui.inputMode.candidates).not.toContain(WORKSPACE_META_FILENAME);
      }
      const pickerFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 100, rows: 20 },
        ),
      );
      expect(pickerFrame).toContain('agenda-2026-11-19.md');
      expect(pickerFrame).toContain('Tab: fill');

      // 2-keystroke load: Enter with empty buffer loads top candidate (agenda-2026-11-19.md)
      await press(controller, { name: 'return' });
      expect(engine.state.phase).toBe('agenda');
      expect(engine.state.nowOrder).toEqual([t1.id, t2.id]);

      // Fuzzy query + Tab autocomplete + Enter loads sprint-notes.md into Triage via 'F'
      await press(controller, { sequence: 'F' });
      await typeText(controller, 'spr');
      await press(controller, { name: 'tab' });
      if (controller.ui.inputMode.kind === 'load-file') {
        expect(controller.ui.inputMode.buffer).toBe('sprint-notes.md');
      }
      await press(controller, { name: 'return' });
      expect(engine.state.phase).toBe('triage');
      expect(engine.state.triageQueue).toEqual([t2.id]);

      // Explicit absolute path outside workspace still loads verbatim via 'f'
      await press(controller, { sequence: 'f' });
      await typeText(controller, externalPlanPath);
      await press(controller, { name: 'return' });
      expect(engine.state.phase).toBe('agenda');
      expect(engine.state.nowOrder).toEqual([t1.id]);
    } finally {
      await rm(extDir, { recursive: true, force: true });
    }
  });

  it('bounds triage-finish prompt width on 80-col/40-col terminals, dismisses stale prompt on Alt+phase or disk reload, and gives Ghost/Triage keybinding feedback (086)', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(engine, tempDir, () => at(10, 0), {
      settings: {
        ...DEFAULT_CORE_SETTINGS,
        homeFolder: tempDir,
        keybindings: {
          ...DEFAULT_CORE_SETTINGS.keybindings,
          'task.openSubAgenda': ['Enter', '>'],
          'triage.now': ['y'],
        },
      },
    });

    // 1. Empty Triage queue still switches to Agenda on Enter even when task.openSubAgenda includes Enter
    await engine.setPhase('triage');
    await press(controller, { name: 'return' });
    expect(engine.state.phase).toBe('agenda');

    // 2. Seed baseline Agenda + Stone so a Ghost slot exists
    const base = await engine.captureThought('Baseline Task', at(10, 0));
    const stone = await engine.captureThought('Noon Standup', at(10, 0));
    await engine.finishDump();
    // Test task.setStoneTime ('S') in Triage uses configured triage.now key ('y')
    await press(controller, { sequence: 'S', shift: true });
    expect(controller.ui.statusMessage).toBe('Send to Now (y) to schedule as a Stone on the timeline.');
    await engine.acceptAllTriage();
    await engine.setAnchored(stone.id, true, '2026-11-19T11:00:00');
    await engine.flush();

    // Select the Ghost slot (between 10:30 and 11:00) and press 'D' (agenda.remove) -> ephemeral hint
    const slots = controller.getTimeline();
    const ghostIdx = slots.findIndex((s) => s.kind === 'ghost');
    expect(ghostIdx).toBeGreaterThanOrEqual(0);
    controller.ui.selectedIndex = ghostIdx;
    await press(controller, { sequence: 'D', shift: true });
    expect(controller.ui.statusMessage).toContain('Ghost slot is ephemeral');
    expect(engine.state.nowOrder).toEqual([base.id, stone.id]);

    // 3. Trigger triage-finish prompt and verify 80-col & 40-col render width stays strictly <= cols
    await press(controller, { sequence: '1' });
    await typeText(controller, 'Fresh Item');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'd', ctrl: true });
    await press(controller, { sequence: 'y' }); // custom triage.now -> triggers triage-finish
    expect(controller.ui.inputMode.kind).toBe('triage-finish');

    for (const cols of [80, 40]) {
      const frame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols, rows: 24 },
          controller.settings.keybindings,
        ),
      );
      const lines = frame.split('\n');
      expect(lines).toHaveLength(24);
      for (const line of lines) {
        expect(line.length).toBeLessThanOrEqual(cols);
      }
      expect(frame).toContain('[R]eplace');
    }

    // 4. Alt+1 dismisses triage-finish and jumps directly to Dump
    await press(controller, { sequence: '\x1b1', meta: true, name: '1' });
    expect(controller.ui.inputMode.kind).toBe('none');
    expect(engine.state.phase).toBe('dump');

    // 5. Re-trigger triage-finish, then simulate an external disk edit & reload -> stale prompt dismissed
    await typeText(controller, 'Another Item');
    await press(controller, { name: 'return' });
    await press(controller, { name: 'd', ctrl: true });
    await press(controller, { sequence: 'y' });
    expect(controller.ui.inputMode.kind).toBe('triage-finish');

    // Unchanged reload preserves the open prompt
    const unchangedReload = await engine.reload();
    expect(unchangedReload.changed).toBe(false);
    controller.reconcileUiAfterReload(unchangedReload.changed);
    expect(controller.ui.inputMode.kind).toBe('triage-finish');

    // External change on disk + reload clears the stale triage-finish prompt
    const metaPath = join(tempDir, WORKSPACE_META_FILENAME);
    const metaRaw = await readFile(metaPath, 'utf8');
    await writeFile(metaPath, metaRaw.replace(`- [[${base.id}]]\n`, ''), 'utf8');
    const changedReload = await engine.reload();
    expect(changedReload.changed).toBe(true);
    controller.reconcileUiAfterReload(changedReload.changed);
    expect(controller.ui.inputMode.kind).toBe('none');
  });

  it('uses configured keybindings across TUI status/inspector/help/hints and clears triage baseline on Sub-Agenda open (087)', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(engine, tempDir, () => at(10, 0), {
      settings: {
        ...DEFAULT_CORE_SETTINGS,
        homeFolder: tempDir,
        keybindings: {
          ...DEFAULT_CORE_SETTINGS.keybindings,
          'phase.triage': ['F2'],
          'phase.agenda': ['F3'],
          'ghost.materialize': ['g', 'Space'],
          'subAgenda.back': ['B'],
          'history.undo': ['z'],
          'task.setStoneTime': ['T'],
          'task.toggleStone': ['p'],
          'task.openEdit': ['e'],
          'drawer.later': ['W'],
          'app.quit': ['Q'],
          'overlay.help': ['H'],
        },
      },
    });

    // 1. Brain Dump Normal mode status uses configured phase.triage / phase.agenda
    await press(controller, { name: 'escape' });
    expect(controller.ui.statusMessage).toBe(
      'Normal mode — press F2 (Triage), F3 (Agenda), or i to write.',
    );
    // Help overlay Normal-mode line uses configured keys too
    controller.ui.showHelp = true;
    const helpFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 45 },
        controller.settings.keybindings,
      ),
    );
    expect(helpFrame).toContain('Normal mode (then F2/F3/W/Q/H, i to type)');
    controller.ui.showHelp = false;

    // 2. Seed baseline + Stone (creating a Ghost) + parent/subtask
    const parent = await engine.captureThought('Parent Hub', at(10, 0));
    const stone = await engine.captureThought('Noon Stone', at(10, 0));
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.setAnchored(stone.id, true, '2026-11-19T11:30:00');
    const child = await engine.addSubtaskToParent(parent.id, 'Child Step', {}, at(10, 0));

    // Ghost ephemeral status & Ghost Inspector use configured ghost.materialize ('g or Space')
    const slots = controller.getTimeline();
    const ghostIdx = slots.findIndex((s) => s.kind === 'ghost');
    expect(ghostIdx).toBeGreaterThanOrEqual(0);
    controller.ui.selectedIndex = ghostIdx;
    controller.ui.showInspector = true;
    await press(controller, { sequence: 'D', shift: true });
    expect(controller.ui.statusMessage).toBe(
      'Ghost slot is ephemeral — press g or Space to materialize it.',
    );
    const ghostFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 30 },
        controller.settings.keybindings,
      ),
    );
    expect(ghostFrame).toContain('Press g or Space to materialize into a flat .md task file.');
    controller.ui.showInspector = false;

    // Search hint uses configured ghost.materialize ('g') on Ghost and task.openEdit ('e') on task
    controller.ui.searchQuery = 'ghost';
    const searchGhostFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 30 },
        controller.settings.keybindings,
      ),
    );
    expect(searchGhostFrame).toContain('g: fill');
    controller.ui.selectedIndex = 0;
    const searchTaskFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 30 },
        controller.settings.keybindings,
      ),
    );
    expect(searchTaskFrame).toContain('e: open');
    controller.ui.searchQuery = '';

    // Reordering a Stone references configured task.setStoneTime ('T') & task.toggleStone ('p')
    const stoneIdx = controller.getTimeline().findIndex(
      (s) => s.kind === 'task' && s.task.id === stone.id,
    );
    controller.ui.selectedIndex = stoneIdx;
    await press(controller, { sequence: 'J', shift: true });
    expect(controller.ui.statusMessage).toBe(
      'Stones are ordered chronologically by due time (press T to reschedule or p to unanchor).',
    );

    // Sub-agenda defer & remove reference configured subAgenda.back ('B') and history.undo ('z')
    await controller.openTaskAsSubAgenda(parent.id);
    expect(controller.getActiveSubAgendaParentId()).toBe(parent.id);
    await press(controller, { sequence: 'd' });
    expect(controller.ui.statusMessage).toBe('Subtask is not in root Now agenda (B to return).');
    await press(controller, { sequence: 'D', shift: true });
    expect(controller.ui.statusMessage).toBe(
      `Removed "${child.title}" from sub-agenda (z to undo).`,
    );
    controller.closeSubAgenda();

    // Opening Sub-Agenda from Triage clears triageBaselineNowIds; triage-finish hint uses custom undo ('z')
    await engine.setPhase('dump');
    const triA = await engine.captureThought('Triage One', at(10, 5));
    await engine.captureThought('Triage Two', at(10, 6));
    await press(controller, { name: 'd', ctrl: true }); // enters Triage with baseline
    await press(controller, { sequence: 'l' }); // triage One -> Now
    await controller.openTaskAsSubAgenda(triA.id); // leaves Triage -> clears baseline
    await press(controller, { sequence: 'F2' }); // re-enter Triage with fresh baseline (including triA)
    await press(controller, { sequence: 'l' }); // triage Two -> Now -> triggers triage-finish
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    if (controller.ui.inputMode.kind === 'triage-finish') {
      expect(controller.ui.inputMode.baselineNowIds).toContain(triA.id);
      expect(controller.ui.inputMode.newNowIds).toHaveLength(1);
    }
    const promptFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 30 },
        controller.settings.keybindings,
      ),
    );
    expect(promptFrame).toContain('z: undo triage');
  });

  it('prevents Quick-Add reload crash, bounds narrow Stone prompts & short/narrow panes, handles CJK/emoji safely, clears stale sub-agenda/triage baseline, supports F1/Alt+punct/custom bindings, and flushes before editor (089)', async () => {
    const dir = tempDir;

    const repo = new FsTaskRepository(dir);
    let seq = 0;
    const { engine } = await PersistentEngine.open(repo, {
      idGenerator: (title) => `t${++seq}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'}`,
      metaDebounceMs: 500,
    });
    const a1 = await engine.captureThought('Alpha One', at(10, 0));
    const a2 = await engine.captureThought('Alpha Two', at(10, 1));
    const a3 = await engine.captureThought('Alpha Three', at(10, 2));
    await engine.finishDump();
    await engine.acceptAllTriage();
    await engine.flush();

    let metaBeforeEditor = '';
    const controller = new TuiController(engine, dir, () => at(10, 5), {
      onOpenTaskFile: async () => {
        metaBeforeEditor = await readFile(join(dir, 'stream-and-stones.md'), 'utf8');
      },
    });

    // 1. Quick-Add fuzzy match index out-of-bounds after external file deletion MUST NOT crash renderTui or create duplicate
    await press(controller, { sequence: 'a' });
    for (const ch of 'Alpha') {
      await press(controller, { sequence: ch });
    }
    await press(controller, { name: 'down' });
    await press(controller, { name: 'down' });
    await press(controller, { name: 'down' }); // selectedMatchIndex = 3
    // Cursor-only ArrowLeft keeps selectedMatchIndex = 3
    await press(controller, { name: 'left' });
    expect(controller.ui.inputMode.kind === 'append' && controller.ui.inputMode.selectedMatchIndex).toBe(3);

    // Externally delete a2 and a3 so only 1 match remains
    await rm(repo.getTaskFilePath(a2.id));
    await rm(repo.getTaskFilePath(a3.id));
    const reloadRes = await engine.reload();
    controller.reconcileUiAfterReload(reloadRes.changed);
    const safeFrame = renderTui(
      engine.state,
      controller.ui,
      controller.getTimeline(),
      controller.getNow(),
      engine.canUndo,
      engine.canRedo,
      { cols: 80, rows: 24 },
    );
    expect(stripAnsi(safeFrame)).toContain('Re-add: "Alpha One"');
    // Pressing Enter re-adds clamped Alpha One instead of creating a brand-new "Alpha" task
    const countBeforeEnter = Object.keys(engine.state.tasks).length;
    await press(controller, { name: 'return' });
    expect(Object.keys(engine.state.tasks).length).toBe(countBeforeEnter);

    // 2. Stone time prompt at 40, 44, and 46 cols keeps both "10:05" input AND inverse cursor visible
    await engine.updateTaskTitle(a1.id, 'Quarterly planning meeting');
    await press(controller, { sequence: 'S', shift: true });
    for (const narrowCols of [40, 44, 46]) {
      const frame = renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: narrowCols, rows: 20 },
      );
      expect(frame).toContain('\x1b[7m'); // inverse cursor preserved!
      expect(stripAnsi(frame)).toContain('10:05');
      for (const line of frame.split('\n')) {
        expect(stringDisplayWidth(stripAnsi(line))).toBeLessThanOrEqual(narrowCols);
      }
    }
    await press(controller, { name: 'escape' });

    // 3. Short & narrow panes: Agenda rows=6 shows task; Later rows=7 shows task; cols=32 stays <= 32 cols; rows=5 emits 5 lines
    const shortAgenda = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 6 },
      ),
    );
    expect(shortAgenda).toContain('Quarterly planning meeting');

    const ultraShort = renderTui(
      engine.state,
      controller.ui,
      controller.getTimeline(),
      controller.getNow(),
      engine.canUndo,
      engine.canRedo,
      { cols: 32, rows: 5 },
    );
    expect(ultraShort.split('\n')).toHaveLength(5);
    for (const line of ultraShort.split('\n')) {
      expect(stringDisplayWidth(stripAnsi(line))).toBeLessThanOrEqual(32);
    }

    // 4. Emoji surrogate pair safety in Brain Dump & CJK Triage box width + Triage rows=12 action row visibility
    await press(controller, { sequence: '1' });
    await press(controller, { sequence: '🚀' });
    expect(controller.ui.dumpBuffer).toBe('🚀');
    await press(controller, { name: 'backspace' });
    expect(controller.ui.dumpBuffer).toBe(''); // NOT lone high surrogate "\uD83D"!

    const cjkTask = await engine.captureThought('日本語の長いタスクタイトルを確認するためのテストケースです', at(10, 6));
    await press(controller, { name: 'escape' });
    await press(controller, { sequence: '2' }); // Triage
    const cjkTriageFrame = renderTui(
      engine.state,
      controller.ui,
      controller.getTimeline(),
      controller.getNow(),
      engine.canUndo,
      engine.canRedo,
      { cols: 40, rows: 12 },
    );
    const plainTriageLines = stripAnsi(cjkTriageFrame).split('\n');
    for (const line of plainTriageLines) {
      expect(stringDisplayWidth(line)).toBeLessThanOrEqual(40);
    }
    // Action row must NOT be clipped off at rows=12!
    expect(plainTriageLines.join('\n')).toContain('Later');
    expect(plainTriageLines.join('\n')).toContain('Now');

    // 5. Undo out of Sub-Agenda opened from Triage clears ui.subAgendaStack cleanly
    await press(controller, { sequence: 'O', shift: true });
    expect(controller.getActiveSubAgendaParentId()).toBe(cjkTask.id);
    await press(controller, { sequence: 'u' });
    expect(engine.state.phase).toBe('triage');
    expect(controller.getActiveSubAgendaParentId()).toBeNull();

    // 6. finishDump() & triage.acceptAll with empty triage queue do NOT leak stale triageBaselineNowIds
    await press(controller, { sequence: 'h' }); // defer cjkTask to Later -> Triage is empty, lands in Agenda
    await press(controller, { sequence: '1' }); // Dump
    await press(controller, { name: 'd', ctrl: true }); // finishDump with empty Triage -> Agenda
    const directAgenda = await engine.insertThought('Direct Agenda Task', { target: 'now-after' }, at(10, 7));
    await press(controller, { sequence: '2' }); // Triage (empty)
    await press(controller, { sequence: 'A', shift: true }); // acceptAll on empty Triage -> Agenda
    await press(controller, { sequence: '2' }); // Triage again
    await engine.insertThought('Triaged To Later', { target: 'triage-next' }, at(10, 8));
    await press(controller, { sequence: 'h' }); // send to Later (0 new Now tasks!)
    expect(controller.ui.inputMode.kind).toBe('none'); // NO false Replace-vs-Append prompt!
    expect(engine.state.nowOrder).toContain(directAgenda.id);

    // 7. Pre-editor flush: debounced ordering edit is flushed to stream-and-stones.md BEFORE $EDITOR launches
    await press(controller, { sequence: 'K', shift: true }); // triggers debounced meta write
    await press(controller, { sequence: 'o' }); // opens editor -> flushes first!
    expect(metaBeforeEditor).toContain(directAgenda.id);

    // 8. Custom keybindings: F1 (help), Alt+/ (search), Alt+1 rebound to Later, Dump Normal 'a' -> Agenda, '/' -> openSubAgenda
    const customSettings = {
      ...DEFAULT_CORE_SETTINGS,
      keybindings: {
        ...DEFAULT_CORE_SETTINGS.keybindings,
        'overlay.help': ['F1'],
        'view.search': ['Alt+/'],
        'drawer.later': ['Alt+1'],
        'phase.agenda': ['a'],
        'task.openSubAgenda': ['/'],
      },
    };
    const customCtrl = new TuiController(engine, dir, () => at(10, 9), { settings: customSettings });
    await press(customCtrl, { name: 'f1', sequence: '\x1bOP' });
    expect(customCtrl.ui.showHelp).toBe(true);
    await press(customCtrl, { name: 'escape' });

    await press(customCtrl, { sequence: '\x1b/', meta: true });
    expect(customCtrl.ui.inputMode.kind).toBe('search');
    await press(customCtrl, { name: 'escape' });

    // Rebound Alt+1 opens Later instead of jumping to Brain Dump
    await press(customCtrl, { name: '1', sequence: '\x1b1', meta: true });
    expect(customCtrl.ui.showLater).toBe(true);
    await press(customCtrl, { name: 'escape' });

    // Brain Dump Normal mode respects custom phase.agenda='a' (not shadowed by Vim 'a' insert entry)
    await engine.setPhase('dump');
    customCtrl.ui.dumpEditing = false;
    await press(customCtrl, { sequence: 'a' });
    expect(engine.state.phase).toBe('agenda');

    // Footer sub-agenda keyhint displays '/' instead of empty string when bound to '/'
    const slashFooter = stripAnsi(
      renderTui(
        engine.state,
        customCtrl.ui,
        customCtrl.getTimeline(),
        customCtrl.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 120, rows: 24 },
        customCtrl.settings.keybindings,
      ),
    );
    expect(slashFooter).toContain('/: sub');
    expect(slashFooter).toContain('F1: keys');
  });

  it('card 120: Brain Dump word-wraps long thoughts across multiple centered lines instead of horizontal clipping', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    controller.ui.dumpEditing = true;
    const longThought =
      'This is an extensive long thought typed during brain dump that must wrap across multiple lines cleanly on narrow or standard screens';
    controller.ui.dumpBuffer = longThought;
    controller.ui.dumpCursor = longThought.length;

    const rendered = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        false,
        false,
        { cols: 60, rows: 24 },
      ),
    );

    // The text wraps into multiple lines in the 60-col terminal
    const lines = rendered.split('\n');
    const thoughtLines = lines.filter(
      (l) => l.includes('extensive') || l.includes('brain dump') || l.includes('standard screens'),
    );
    expect(thoughtLines.length).toBeGreaterThan(1);

    // All wrapped lines stay centered within 60 columns
    for (const tl of thoughtLines) {
      expect(tl.length).toBeLessThanOrEqual(60);
      expect(tl.startsWith(' ')).toBe(true);
    }
  });

  it('card 121: TUI wraps long status messages across multiple footer lines instead of truncating', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const controller = new TuiController(engine, tempDir, () => at(17, 23));

    controller.ui.statusMessage =
      'Replaced Agenda with 10 item(s) (snapshot saved to StreamAgenda-2026-11-30-1659.md).';

    const rendered = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        false,
        false,
        { cols: 50, rows: 24 },
      ),
    );

    expect(rendered).toContain('Replaced Agenda with 10 item(s)');
    expect(rendered).toContain('StreamAgenda-2026-11-30-1659.md).');
    expect(rendered).not.toContain('StreamA…');
  });

  it('card 132: TUI load-file overlay supports recursive fuzzy search, expandable folder tree (^t), parent/sibling navigation, and live path-prefix completion', async () => {
    // Create a parent vault containing the workspace folder ("tasks") and a sibling folder ("projects")
    const vaultDir = await mkdtemp(join(tmpdir(), 'sns-tui-tree-'));
    const tasksDir = join(vaultDir, 'tasks');
    const exportsDir = join(tasksDir, 'exports');
    const notesSubDir = join(tasksDir, 'notes', 'nested');
    const siblingDir = join(vaultDir, 'projects');

    try {
      await mkdir(exportsDir, { recursive: true });
      await mkdir(notesSubDir, { recursive: true });
      await mkdir(siblingDir, { recursive: true });

      const repo = new FsTaskRepository(tasksDir);
      const { engine } = await PersistentEngine.open(repo, {
        idGenerator: (title) => `id-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      });
      const t1 = await engine.captureThought('Alpha Task', at(10, 0));
      const t2 = await engine.captureThought('Beta Task', at(10, 0));
      const t3 = await engine.captureThought('Gamma Task', at(10, 0));
      await engine.finishDump();
      await engine.triageNext('later');
      await engine.triageNext('later');
      await engine.triageNext('later');
      await engine.flush();

      // Nested exported agenda inside tasks/exports/
      await writeFile(
        join(exportsDir, 'agenda-2026-12-04-09-00-00.md'),
        `---\ntype: stream-and-stones-agenda\n---\n\n- [ ] [[${t1.id}|Alpha Task]]\n`,
        'utf8',
      );
      // Nested note inside tasks/notes/nested/
      await writeFile(
        join(notesSubDir, 'weekly-roadmap.md'),
        `# Weekly Roadmap\n\n- [ ] [[${t2.id}|Beta Task]]\n`,
        'utf8',
      );
      // Sibling file outside workspaceDir inside vault/projects/
      await writeFile(
        join(siblingDir, 'launch-plan.md'),
        `# Launch Plan\n\n- [ ] [[${t3.id}|Gamma Task]]\n`,
        'utf8',
      );

      const controller = new TuiController(engine, tasksDir, () => at(10, 0));

      // 1. Open load-file ('f') -> body overlay displays recursive workspace .md files with [Fuzzy] header
      await press(controller, { sequence: 'f' });
      expect(controller.ui.inputMode.kind).toBe('load-file');
      const fuzzyFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(fuzzyFrame).toContain('Load .md → Agenda');
      expect(fuzzyFrame).toContain('[Fuzzy]');
      expect(fuzzyFrame).toContain('exports/agenda-2026-12-04-09-00-00.md');
      expect(fuzzyFrame).toContain('notes/nested/weekly-roadmap.md');

      // 2. Fuzzy filter on nested path containing '/' still selects and loads the matched nested file
      await typeText(controller, 'notes/road');
      await press(controller, { name: 'return' });
      expect(engine.state.phase).toBe('agenda');
      expect(engine.state.nowOrder).toEqual([t2.id]);

      // 3. Toggle Tree mode (Ctrl+t) on 'F' (Load → Triage), expand 'exports/' with Right/Enter, collapse with Left
      await press(controller, { sequence: 'F', shift: true });
      await press(controller, { name: 't', ctrl: true });
      const treeFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(treeFrame).toContain('Load .md → Triage');
      expect(treeFrame).toContain('[Tree]');
      expect(treeFrame).toContain('../');
      expect(treeFrame).toContain('▸ exports/');
      expect(treeFrame).toContain('▸ notes/');

      // Row 0 is '../', Row 1 is 'exports/' -> select 'exports/' and expand with ArrowRight
      await press(controller, { name: 'down' });
      await press(controller, { name: 'right' });
      const expandedFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(expandedFrame).toContain('▾ exports/');
      expect(expandedFrame).toContain('agenda-2026-12-04-09-00-00.md');

      // Collapse back with ArrowLeft
      await press(controller, { name: 'left' });
      const collapsedFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(collapsedFrame).toContain('▸ exports/');
      expect(collapsedFrame).not.toContain('agenda-2026-12-04-09-00-00.md');

      // 4. Step up to parent vault via '../' (Enter on row 0), expand sibling 'projects/', and load 'launch-plan.md' into Triage
      await press(controller, { name: 'up' }); // back to '../'
      await press(controller, { name: 'return' });
      const parentTreeFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(parentTreeFrame).toContain('▸ projects/');
      expect(parentTreeFrame).toContain('▸ tasks/');

      // Typing a filter while in Tree mode searches recursively under parent vault!
      await typeText(controller, 'launch');
      const liveFilterFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(liveFilterFrame).toContain('[Fuzzy]');
      expect(liveFilterFrame).toContain('projects/launch-plan.md');
      await press(controller, { name: 'return' });
      expect(engine.state.phase).toBe('triage');
      expect(engine.state.triageQueue).toEqual([t3.id]);

      // 5. Live path-prefix completion from workspace ('../' -> 'proj' + Tab -> '../projects/' -> Enter loads launch-plan.md)
      await press(controller, { sequence: 'F', shift: true });
      await typeText(controller, '../proj');
      const pathFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(pathFrame).toContain('[Path]');
      expect(pathFrame).toContain('▸ projects/');

      await press(controller, { name: 'tab' });
      if (controller.ui.inputMode.kind === 'load-file') {
        expect(controller.ui.inputMode.buffer).toBe('../projects/');
      }
      const drilledPathFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          controller.getNow(),
          engine.canUndo,
          engine.canRedo,
          { cols: 90, rows: 22 },
        ),
      );
      expect(drilledPathFrame).toContain('launch-plan.md');

      // 6. Narrow 40x12 terminal stays strictly bounded across all picker modes
      for (const rows of [12, 8]) {
        const narrowFrame = stripAnsi(
          renderTui(
            engine.state,
            controller.ui,
            controller.getTimeline(),
            controller.getNow(),
            engine.canUndo,
            engine.canRedo,
            { cols: 40, rows },
          ),
        );
        const lines = narrowFrame.split('\n');
        expect(lines).toHaveLength(rows);
        for (const line of lines) {
          expect(line.length).toBeLessThanOrEqual(40);
        }
      }

      // Press Enter to load '../projects/launch-plan.md'
      await press(controller, { name: 'return' });
      expect(engine.state.phase).toBe('triage');
      expect(engine.state.triageQueue).toContain(t3.id);
    } finally {
      await rm(vaultDir, { recursive: true, force: true });
    }
  });

  it('propagates locale into TuiController timeOptions/Quick-Add/status and forwards recordAgendaHistory in runTuiApp', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, { locale: 'hu' });
    const controller = new TuiController(engine, tempDir, () => at(9, 0), {
      settings: { locale: 'hu', timeZone: 'UTC' },
    });

    expect(controller.timeOptions).toEqual({ timeZone: 'UTC', locale: 'hu' });
    await controller.handleKey({ sequence: '3', meta: true });
    expect(controller.ui.statusMessage).toContain('Napirend');
    const huFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        at(9, 0),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        controller.settings.keybindings,
        controller.timeOptions,
      ),
    );
    expect(huFrame).toContain('Agyszüret');
    expect(huFrame).toContain('Szűrés');
    expect(huFrame).toContain('Napirend');

    await controller.handleKey({ sequence: 'a' });
    expect(controller.ui.inputMode.kind).toBe('append');
    if (controller.ui.inputMode.kind === 'append') {
      expect(controller.ui.inputMode.promptLabel).toContain('Napirend');
    }
    await controller.handleKey({ name: 'escape' });
    await controller.handleKey({ sequence: 'u' });
    expect(controller.ui.statusMessage).toBe('Utolsó művelet visszavonva.');
    await controller.handleKey({ name: 'escape' });
    await controller.handleKey({ sequence: 'u' });
    expect(controller.ui.statusMessage).toBe('Nincs visszavonható művelet.');

    // Verify runTuiApp wires recordAgendaHistory from settings into PersistentEngine -> agenda-history.md
    const historyDir = await mkdtemp(join(tmpdir(), 'stream-and-stones-tui-hist-'));
    try {
      const stdin = new PassThrough() as unknown as NodeJS.ReadStream & {
        isTTY?: boolean;
        setRawMode?: (mode: boolean) => void;
      };
      const stdout = new PassThrough() as unknown as NodeJS.WriteStream & {
        isTTY?: boolean;
        columns?: number;
        rows?: number;
      };
      stdin.isTTY = true;
      stdin.setRawMode = () => {};
      stdout.isTTY = true;
      stdout.columns = 80;
      stdout.rows = 24;

      const appPromise = runTuiApp({
        workspaceDir: historyDir,
        settings: { recordAgendaHistory: true, locale: 'de' },
        stdin,
        stdout,
        tickMs: 60_000,
      });

      await new Promise((r) => setTimeout(r, 30));
      for (const ch of 'History wired thought') {
        stdin.emit('keypress', ch, { sequence: ch });
      }
      stdin.emit('keypress', '\r', { name: 'return', sequence: '\r' });
      await new Promise((r) => setTimeout(r, 40));
      stdin.emit('keypress', '', { name: 'escape' });
      stdin.emit('keypress', 'q', { name: 'q', sequence: 'q' });
      stdin.emit('keypress', 'y', { name: 'y', sequence: 'y' });
      await appPromise;

      const historyRaw = await readFile(join(historyDir, 'agenda-history.md'), 'utf8');
      expect(historyRaw).toContain('stream-and-stones-history: true');
      expect(historyRaw).toContain('History wired thought');
    } finally {
      await rm(historyDir, { recursive: true, force: true });
    }
  });

  it('stamps completedAt from the injected nowFn clock when marking tasks done across Agenda, Triage, and Later', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const fixedClock = new Date(2026, 10, 19, 14, 42, 0, 0);
    const controller = new TuiController(engine, tempDir, () => fixedClock);

    const tAgenda = await engine.captureThought('Agenda task', at(9, 0));
    const tLater = await engine.captureThought('Later task', at(9, 1));
    const tTriage = await engine.captureThought('Triage task', at(9, 2));
    await engine.finishDump();
    await engine.triageNext('now'); // tAgenda -> Now
    await engine.triageNext('later'); // tLater -> Later

    // 1. Mark done in Triage (x)
    await press(controller, { sequence: 'x' });
    expect(engine.state.tasks[tTriage.id]?.completedAt).toBe(fixedClock.toISOString());

    // 2. Mark done in Agenda (x)
    expect(engine.state.phase).toBe('agenda');
    await press(controller, { sequence: 'x' });
    expect(engine.state.tasks[tAgenda.id]?.completedAt).toBe(fixedClock.toISOString());

    // 3. Mark done in Later drawer (L then x)
    await press(controller, { sequence: 'L' });
    await press(controller, { sequence: 'x' });
    expect(engine.state.tasks[tLater.id]?.completedAt).toBe(fixedClock.toISOString());
  });

  it('inherits and syncs locale, counts hidden done tasks on export, handles hideDone sub-agendas, skips pinned done on J/K, and shows externalPath in inspector', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, { locale: 'hu' });
    const now = at(10, 0);

    // 1. TuiController inherits engine.locale when settings.locale is omitted, and pushes explicit locale to engine
    const inherited = new TuiController(engine, tempDir, () => now);
    expect(inherited.settings.locale).toBe('hu');
    const explicitDe = new TuiController(engine, tempDir, () => now, { settings: { locale: 'de' } });
    expect(explicitDe.settings.locale).toBe('de');
    expect(engine.locale).toBe('de');
    engine.setLocale('hu');

    const controller = new TuiController(engine, tempDir, () => now, { settings: { locale: 'hu' } });
    const t1 = await engine.captureThought('First Active', at(9, 0));
    const tDone = await engine.captureThought('Completed Mid', at(9, 1));
    const t2 = await engine.captureThought('Second Active', at(9, 2));
    const tLater = await engine.captureThought('Deferred Item', at(9, 3));
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.triageNext('now');
    await engine.triageNext('now');
    await engine.triageNext('later');
    await engine.setStatus(tDone.id, 'done', undefined, at(9, 15));

    // 2. Localized Later drawer heading in Hungarian
    await press(controller, { sequence: 'L' });
    const laterFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        controller.settings.keybindings,
        controller.timeOptions,
      ),
    );
    expect(laterFrame).toContain('Később (1)');
    await press(controller, { name: 'escape' });

    // 3. Pressing J on pinned completed task reports pinned status without mutating nowOrder
    controller.ui.selectedIndex = 0; // tDone is pinned at 09:15 (slot 0)
    const orderBeforePinned = [...engine.state.nowOrder];
    await press(controller, { sequence: 'J' });
    expect(controller.ui.statusMessage).toBe('Completed task is pinned at completion time.');
    expect(engine.state.nowOrder).toEqual(orderBeforePinned);

    // 4. Pressing J on First Active skips intervening pinned tDone in 1 step -> Second Active moves ahead of First Active
    controller.ui.selectedIndex = 1; // t1
    await press(controller, { sequence: 'J' });
    const todoIdsAfterMove = controller
      .getTimeline()
      .filter((s) => s.kind === 'task' && s.task.status === 'todo')
      .map((s) => (s.kind === 'task' ? s.task.id : ''));
    expect(todoIdsAfterMove).toEqual([t2.id, t1.id]);

    // 5. Export Agenda while hideDone (H) is active still reports all 3 exported tasks (2 todo + 1 done)
    await press(controller, { sequence: 'H' });
    expect(controller.ui.hideDone).toBe(true);
    await press(controller, { sequence: 'E' });
    await press(controller, { name: 'return' });
    expect(controller.ui.statusMessage).toContain('3 feladat');

    // 6. Sub-agenda with only completed subtasks + hideDone shows hidden-subtasks message & localized breadcrumb
    const subDone = await engine.addSubtaskToParent(t1.id, 'Finished Subtask', {}, at(9, 5));
    await engine.setStatus(subDone.id, 'done', undefined, at(9, 20));
    await controller.openTaskAsSubAgenda(t1.id);
    const subHiddenFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        controller.settings.keybindings,
        controller.timeOptions,
      ),
    );
    expect(subHiddenFrame).toContain('Napirend › First Active');
    expect(subHiddenFrame).toContain('No active subtasks (completed subtasks hidden)');
    controller.closeSubAgenda();

    // 7. External note inspector displays externalPath (read-only) instead of synthetic ext-...md
    const ext = await engine.addExternalNote('Projects/Spec.md', {
      placement: { target: 'now-after' },
    });
    const slots = controller.getTimeline();
    controller.ui.selectedIndex = slots.findIndex((s) => s.kind === 'task' && s.task.id === ext.id);
    controller.ui.showInspector = true;
    const extFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        slots,
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        controller.settings.keybindings,
        controller.timeOptions,
      ),
    );
    expect(extFrame).toContain('File: Projects/Spec.md (read-only)');
    expect(extFrame).not.toContain(`${ext.id}.md`);
    expect(tLater.id).toBeTruthy();

    // 8. Pressing task.defer ('d') on a completed task sets an error status gracefully instead of rejecting
    await controller.handleKey({ sequence: 'H' }); // show done tasks again
    const visibleSlots = controller.getTimeline();
    const doneIdx = visibleSlots.findIndex((s) => s.kind === 'task' && s.task.id === tDone.id);
    expect(doneIdx).toBeGreaterThanOrEqual(0);
    controller.ui.selectedIndex = doneIdx;
    await controller.handleKey({ sequence: 'd' });
    expect(controller.ui.statusTone).toBe('error');
    expect(controller.ui.statusMessage).toContain('Cannot defer completed task');
    expect(engine.state.laterOrder).not.toContain(tDone.id);

    // 9. Nested Sub-Agenda Quick-Add excludes immediate parent while allowing ancestors (185), and live locale switch invalidates cachedTimeline (141)
    const grandParent = await engine.captureThought('Grandparent Root', at(9, 10));
    await engine.readdExistingTask(grandParent.id, { target: 'now-after' });
    const midParent = await engine.addSubtaskToParent(grandParent.id, 'Mid Sub', {}, at(9, 11));
    await controller.openTaskAsSubAgenda(grandParent.id);
    await controller.openTaskAsSubAgenda(midParent.id);

    await press(controller, { sequence: 'a' });
    for (const ch of 'Grandparent') {
      await press(controller, { sequence: ch });
    }
    await press(controller, { name: 'down' });
    const appendFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        controller.getNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
        controller.settings.keybindings,
        controller.timeOptions,
      ),
    );
    expect(appendFrame).toContain('Re-add: "Grandparent Root" (todo)');
    await press(controller, { name: 'escape' });

    // Live locale switch on engine invalidates TuiController's cachedTimeline
    controller.closeSubAgenda();
    controller.closeSubAgenda();
    engine.setLocale('en');
    const enSlots = controller.getTimeline();
    expect(controller.getTimeline()).toBe(enSlots); // cached hit while locale unchanged

    engine.setLocale('de');
    const deSlots = controller.getTimeline();
    expect(deSlots).not.toBe(enSlots); // invalidated on locale change
    expect(controller.timeOptions.locale).toBe('de');
  });

  it('fixes 0m rollup labels, localizes hu/de timeline tags, shows Arrange/Hide-Done indicators, skips locked slots in Arrange, fits 80x24 footers, and handles fast Esc chords in runTuiApp (158)', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo);
    const now = at(9, 0);

    const tDone = await engine.captureThought('Finished early', now);
    const tStone = await engine.captureThought('Standup Stone', now);
    const tLiquid1 = await engine.captureThought('Alpha work', now);
    const tLiquid2 = await engine.captureThought('Beta work', now);
    const tLater = await engine.captureThought('Deferred Stone', now);
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.triageNext('now');
    await engine.triageNext('now');
    await engine.triageNext('now');
    await engine.triageNext('later');
    await engine.setAnchored(tStone.id, true, '2026-11-19T09:45:00');
    await engine.setAnchored(tLater.id, true, '2026-11-19T12:00:00');
    await engine.setStatus(tDone.id, 'done', undefined, now);

    const controller = new TuiController(engine, tempDir, () => now);

    // 1. 0m grouped parent renders "(30m · 1 link)" (no misleading "+30m (1 links)"), positive-own renders "(50m · 20m + 2 links)"
    const grouped = await engine.groupTasksIntoNewParent([tLiquid1.id], 'Sprint Group', {
      timestamp: now,
    });
    const frameGroup1 = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        now,
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
      ),
    );
    expect(frameGroup1).toContain('Sprint Group (30m · 1 link)');
    expect(frameGroup1).not.toContain('+30m');
    expect(frameGroup1).not.toContain('1 links');

    await engine.groupTasksIntoParent([tLiquid2.id], grouped.parentTaskId, {});
    for (let i = 0; i < 5; i++) {
      await engine.stepTaskDuration(grouped.parentTaskId, 'up'); // 0 -> 1 -> 2 -> 5 -> 10 -> 15m
    }
    const frameGroup2 = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        now,
        engine.canUndo,
        engine.canRedo,
        { cols: 100, rows: 24 },
      ),
    );
    expect(frameGroup2).toContain('Sprint Group (1h 15m · 15m + 2 links)');
    for (let i = 0; i < 7; i++) {
      await engine.undo();
    }

    // 2. Hungarian and German timeline tags localize across Agenda, Ghost, and Later with aligned tags
    for (const [locale, expected, stoneTag] of [
      ['hu', ['[KÉSZ]', '[SZELLEM]', 'Szellemrés', '[KŐ]', '[FELADAT]'], '[KŐ]'],
      ['de', ['[ERLEDIGT]', '[GEIST]', 'Geisterlücke', '[STEIN]', '[AUFGABE]'], '[STEIN]'],
    ] as const) {
      engine.setLocale(locale);
      const locFrame = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          now,
          engine.canUndo,
          engine.canRedo,
          { cols: 100, rows: 24 },
          controller.settings.keybindings,
          controller.timeOptions,
        ),
      );
      for (const token of expected) {
        expect(locFrame).toContain(token);
      }
      controller.ui.showLater = true;
      const locLater = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          now,
          engine.canUndo,
          engine.canRedo,
          { cols: 100, rows: 24 },
          controller.settings.keybindings,
          controller.timeOptions,
        ),
      );
      expect(locLater).toContain(stoneTag);
      controller.ui.showLater = false;
    }
    engine.setLocale('en');

    // 3. Hide Done (H) shows persistent top-line indicator when completed tasks are hidden alongside active tasks
    await press(controller, { sequence: 'H' });
    expect(controller.ui.hideDone).toBe(true);
    controller.ui.statusMessage = null;
    const hideDoneFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        now,
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(hideDoneFrame).toContain('1 done hidden · H: show');

    // 4. Arrange Mode (M) shows [ARRANGE] body banner + ≡/· handles and skips locked Stones/Pinned Done on j/k
    await press(controller, { sequence: 'H' }); // show done again so slot 0 is pinned done, slot 2 is Stone
    await press(controller, { sequence: 'M' });
    expect(controller.ui.arrangeMode).toBe(true);
    controller.ui.selectedIndex = 0; // pinned done task
    const arrangeFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        now,
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(arrangeFrame).toContain('[ARRANGE] j/k: move');
    expect(arrangeFrame).toContain('· 09:00 [DONE]');
    expect(arrangeFrame).toContain('· 09:45 [STONE]');
    expect(arrangeFrame).toContain('≡ 10:15 [TASK]');

    // Pressing j on pinned done task skips cursor forward instead of trapping user
    await press(controller, { sequence: 'j' });
    expect(controller.ui.selectedIndex).toBe(1);
    expect(controller.ui.statusMessage).toBe('Skipped pinned completed task.');
    // Move to Stone (slot 2) and press j -> skips cursor to slot 3 (first liquid task)
    controller.ui.selectedIndex = 2;
    await press(controller, { sequence: 'j' });
    expect(controller.ui.selectedIndex).toBe(3);
    expect(controller.ui.statusMessage).toBe('Skipped anchored Stone (unanchor to move).');

    // 5. Standard 80x24 footers never clip exit/help keys across all core modes
    const footerChecks: Array<[string, () => void, string]> = [
      [
        'agenda-default',
        () => {
          controller.ui.arrangeMode = false;
          controller.ui.selectedTaskIds = [];
          controller.ui.inputMode = { kind: 'none' };
          controller.ui.selectedIndex = 3;
        },
        '?: keys',
      ],
      [
        'agenda-arrange',
        () => {
          controller.ui.arrangeMode = true;
          controller.ui.selectedTaskIds = [];
          controller.ui.inputMode = { kind: 'none' };
        },
        'M/Esc: done',
      ],
      [
        'agenda-arrange-marked',
        () => {
          controller.ui.arrangeMode = true;
          controller.ui.selectedTaskIds = [tLiquid2.id];
          controller.ui.inputMode = { kind: 'none' };
        },
        'Esc: clear',
      ],
      [
        'group-tasks',
        () => {
          controller.ui.inputMode = {
            kind: 'group-tasks',
            childTaskIds: [tLiquid2.id],
            sourceParentId: null,
            buffer: '',
            cursor: 0,
            selectedMatchIndex: 0,
          };
        },
        'Esc: cancel',
      ],
      [
        'load-file-tree',
        () => {
          controller.ui.inputMode = {
            kind: 'load-file',
            targetPhase: 'agenda',
            buffer: '',
            cursor: 0,
            candidates: ['agenda-2026-11-19.md'],
            selectedMatchIndex: 0,
            viewMode: 'tree',
            browseDir: tempDir,
            browseDirLabel: '.',
            hasParentDir: true,
            treeChildrenByDir: {
              '': [{ kind: 'file', name: 'agenda-2026-11-19.md', path: 'agenda-2026-11-19.md' }],
            },
            expandedDirs: [],
          };
        },
        'Esc: cancel',
      ],
      [
        'triage-finish',
        () => {
          controller.ui.inputMode = {
            kind: 'triage-finish',
            baselineNowIds: [tLiquid2.id],
            newNowIds: [grouped.parentTaskId],
            sourceLabel: 'plan.md',
          };
        },
        'u: undo load',
      ],
      [
        'append-matches',
        () => {
          controller.ui.inputMode = {
            kind: 'append',
            placement: { target: 'now-after' },
            promptLabel: 'Add below cursor',
            buffer: 'Beta work long query',
            cursor: 20,
            selectedMatchIndex: 0,
          };
        },
        'Esc: cancel',
      ],
    ];
    for (const [label, setup, requiredHint] of footerChecks) {
      setup();
      const lines = stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          now,
          engine.canUndo,
          engine.canRedo,
          { cols: 80, rows: 24 },
        ),
      ).split('\n');
      const footerLine = lines[lines.length - 1]!;
      expect(footerLine.endsWith('…'), `${label} footer clipped at 80 cols: ${footerLine}`).toBe(false);
      expect(footerLine, `${label} missing ${requiredHint}`).toContain(requiredHint);
    }

    // 6. runTuiApp uses 50ms Escape timeout so fast Esc -> q -> y (< 200ms) exits cleanly instead of swallowing Esc as Alt+q
    expect(TUI_ESCAPE_CODE_TIMEOUT_MS).toBe(50);
    const stdin = new PassThrough() as unknown as NodeJS.ReadStream & PassThrough & {
      rawModeStates: boolean[];
    };
    const stdout = new PassThrough() as unknown as NodeJS.WriteStream & PassThrough;
    Object.assign(stdin, {
      isTTY: true,
      rawModeStates: [] as boolean[],
      setRawMode(flag: boolean) {
        this.rawModeStates.push(flag);
        return this;
      },
    });
    Object.assign(stdout, { isTTY: true, columns: 80, rows: 24 });

    let renderedOut = '';
    stdout.on('data', (chunk) => {
      renderedOut += chunk.toString('utf8');
    });

    const appPromise = runTuiApp({ workspaceDir: tempDir, stdin, stdout, tickMs: 10_000 });
    await new Promise((r) => setTimeout(r, 80));
    stdin.write('?'); // open Help
    await new Promise((r) => setTimeout(r, 40));
    stdin.write('\x1b'); // standalone Esc to close Help
    await new Promise((r) => setTimeout(r, 120)); // < 500ms Node default, > 50ms TUI timeout
    stdin.write('q'); // open quit prompt
    await new Promise((r) => setTimeout(r, 40));
    stdin.write('y'); // confirm quit

    await appPromise;
    expect(renderedOut).toContain('\x1b[?1049h');
    expect(renderedOut).toContain('\x1b[?1049l');
    expect(stdin.rawModeStates[stdin.rawModeStates.length - 1]).toBe(false);
  });

  it('wires quickAddScope (folders/vault) read-only external notes in TUI Quick-Add across Agenda, Sub-Agenda & Later and resolves shared-vault paths (159)', async () => {
    const vaultRoot = join(tempDir, 'SharedVault');
    const tasksDir = join(vaultRoot, 'StreamAndStones');
    const projectsDir = join(vaultRoot, 'Projects');
    const archiveDir = join(vaultRoot, 'Archive');
    await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
    await mkdir(tasksDir, { recursive: true });
    await mkdir(projectsDir, { recursive: true });
    await mkdir(archiveDir, { recursive: true });

    const roadmapPath = join(projectsDir, 'Q4-Roadmap.md');
    const roadmapOriginal = '# Q4 Roadmap\n\nRead-only external note content.\n';
    await writeFile(roadmapPath, roadmapOriginal, 'utf8');
    await writeFile(join(projectsDir, 'Design-Spec.md'), '# Design Spec\n', 'utf8');
    await writeFile(join(archiveDir, 'Q4-Archive.md'), '# Archived\n', 'utf8');

    const repo = new FsTaskRepository(tasksDir);
    const { engine } = await PersistentEngine.open(repo, {
      nowFn: () => new Date(2026, 11, 6, 9, 0, 0, 0),
    });
    const baseTask = await engine.captureThought('Parent Plan', new Date(2026, 11, 6, 9, 0, 0, 0));
    await engine.acceptAllTriage();

    const openedPaths: string[] = [];
    const now = new Date(2026, 11, 6, 9, 0, 0, 0);
    const controller = new TuiController(engine, tasksDir, () => now, {
      settings: {
        quickAddScope: 'folders',
        quickAddFolders: ['Projects'],
        quickAddExcludeFolders: ['Archive'],
      },
      onOpenTaskFile: (p) => {
        openedPaths.push(p);
      },
    });

    // 1. Agenda Quick-Add surfaces [Note] from Projects/ (and excludes Archive/), renders cleanly at 80x24
    await controller.handleKey({ sequence: 'a' });
    for (const ch of 'Q4') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'down' });

    const frame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        now,
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(frame).toContain('Add [Note]: "Q4-Roadmap" <Projects>');
    expect(frame).not.toContain('Q4-Archive');
    const footerLine = frame.split('\n')[23]!;
    expect(footerLine.endsWith('…')).toBe(false);
    expect(footerLine).toContain('Esc: cancel');

    // Commit adds read-only external note to Agenda without touching Projects/Q4-Roadmap.md
    await controller.handleKey({ name: 'return' });
    await engine.flush();
    const extTask = Object.values(engine.state.tasks).find(
      (t) => t.externalPath === 'Projects/Q4-Roadmap.md',
    );
    expect(extTask).toBeDefined();
    expect(extTask?.readOnly).toBe(true);
    expect(engine.state.nowOrder).toContain(extTask!.id);
    expect(await readFile(roadmapPath, 'utf8')).toBe(roadmapOriginal);
    const metaRaw = await readFile(join(tasksDir, 'stream-and-stones.md'), 'utf8');
    expect(metaRaw).toContain('Projects/Q4-Roadmap.md');

    // 2. Opening external note with `o` resolves against detected Obsidian vault root (not tasksDir)
    await controller.handleKey({ sequence: 'o' });
    expect(openedPaths).toEqual([roadmapPath]);

    // 3. Adding an external note inside a Sub-Agenda links it without modifying the external note
    controller.ui.selectedIndex = 0; // Parent Plan
    await controller.handleKey({ sequence: '>' });
    expect(controller.ui.subAgendaStack).toEqual([baseTask.id]);
    await controller.handleKey({ sequence: 'a' });
    for (const ch of 'Design-Spec') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'down' });
    await controller.handleKey({ name: 'return' });
    const subExt = Object.values(engine.state.tasks).find(
      (t) => t.externalPath === 'Projects/Design-Spec.md',
    );
    expect(subExt).toBeDefined();
    expect(engine.state.tasks[baseTask.id]?.links).toContain('Projects/Design-Spec');
    expect(engine.state.tasks[baseTask.id]?.body).toContain('[[Projects/Design-Spec|Design-Spec]]');
    expect(await readFile(join(projectsDir, 'Design-Spec.md'), 'utf8')).toBe('# Design Spec\n');

    // Return to root and verify Undo removes external subtask cleanly
    await controller.handleKey({ sequence: '<' });
    await controller.handleKey({ sequence: 'u' });
    expect(engine.state.tasks[baseTask.id]?.links).not.toContain('Projects/Design-Spec');
  });

  it('renders clean 0m rollup & all-done subtask badges in Triage/Later and guards E against reserved/unsafe export paths (160)', async () => {
    const fixedNow = () => new Date('2026-12-06T09:00:00.000Z');
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, { nowFn: fixedNow });
    const writtenExports: string[] = [];
    const controller = new TuiController(engine, tempDir, fixedNow, {
      onWriteMarkdownFile: async (targetPath) => {
        writtenExports.push(targetPath);
        return targetPath;
      },
    });

    // 1. Create a 0m Sub-Agenda wrapper with 2 subtasks (30m + 15m = 45m)
    const c1 = await engine.captureThought('Subtask One', fixedNow());
    const c2 = await engine.captureThought('Subtask Two', fixedNow());
    for (let i = 0; i < 3; i++) {
      await engine.stepTaskDuration(c2.id, 'down');
    }
    await engine.finishDump();
    await engine.acceptAllTriage();
    const grouped = await engine.groupTasksIntoNewParent([c1.id, c2.id], 'Sprint Group', {
      timestamp: fixedNow(),
    });

    // Defer 0m wrapper to Later -> Later Drawer shows "Sprint Group (45m (2 links))", never "(0m + 2)"
    await engine.deferNowToLater(grouped.parentTaskId);
    controller.ui.showLater = true;
    controller.ui.laterSelectedIndex = 0;
    const laterActiveFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        fixedNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(laterActiveFrame).toContain('Sprint Group (45m (2 links))');
    expect(laterActiveFrame).not.toContain('(0m +');

    // Mark both linked subtasks done -> 0m wrapper has rollup=0, linkedTodoCount=0 -> Later shows "(0m)", never "()"
    await engine.setStatus(c1.id, 'done', undefined, fixedNow());
    await engine.setStatus(c2.id, 'done', undefined, fixedNow());
    const laterAllDoneFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        fixedNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(laterAllDoneFrame).toContain('Sprint Group (0m)');
    expect(laterAllDoneFrame).not.toContain('Sprint Group ()');
    controller.ui.showLater = false;

    // Put the 0m wrapper with all-done subtasks into Triage -> Triage shows "1 / 1  ·  0m", never dangling "·  "
    await engine.loadFromLinkFile(`- [[${grouped.parentTaskId}]]`, 'triage', undefined, undefined, fixedNow());
    const triageAllDoneFrame = stripAnsi(
      renderTui(
        engine.state,
        controller.ui,
        controller.getTimeline(),
        fixedNow(),
        engine.canUndo,
        engine.canRedo,
        { cols: 80, rows: 24 },
      ),
    );
    expect(triageAllDoneFrame).toContain('1 / 1  ·  0m');

    // Move back to Agenda and verify `E` export refuses reserved workspace/audit filenames & unsafe paths
    await engine.acceptAllTriage();
    for (const forbidden of [
      'stream-and-stones.md',
      'stream-and-stones',
      '.stream-and-stones.json',
      'agenda-history.md',
      'agenda-history',
      'sub/stream-and-stones',
      'exports/',
      '..',
    ]) {
      await controller.handleKey({ sequence: 'E' });
      expect(controller.ui.inputMode?.kind).toBe('export-agenda');
      if (controller.ui.inputMode?.kind === 'export-agenda') {
        controller.ui.inputMode = {
          ...controller.ui.inputMode,
          buffer: forbidden,
          cursor: forbidden.length,
        };
      }
      await controller.handleKey({ name: 'return' });
      expect(controller.ui.statusTone, forbidden).toBe('error');
      expect(controller.ui.statusMessage, forbidden).toMatch(/Refusing (to overwrite reserved|unsafe)/);
    }
    expect(writtenExports).toEqual([]);
  });

  it('supports shared-vault Load/Export parity, clamps Quick-Add Up/PageUp/PageDown navigation, and guards NaN clocks while syncing history timestamps (161)', async () => {
    const vaultRoot = join(tempDir, 'SharedVault161');
    const tasksDir = join(vaultRoot, 'StreamAndStones');
    const exportsDir = join(vaultRoot, 'Exports');
    const projectsDir = join(vaultRoot, 'Projects');
    const localSubDir = join(tasksDir, 'local-notes');
    await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
    await mkdir(tasksDir, { recursive: true });
    await mkdir(exportsDir, { recursive: true });
    await mkdir(projectsDir, { recursive: true });
    await mkdir(localSubDir, { recursive: true });

    await writeFile(
      join(projectsDir, 'Sprint Plan.md'),
      '# Sprint Plan\n- [ ] Ship shared vault task\n',
      'utf8',
    );
    await writeFile(join(localSubDir, 'existing.md'), '# Local Sub\n', 'utf8');

    let simTime = new Date('2026-12-06T16:40:00.000Z');
    let returnNanClock = false;
    const nowFn = () => (returnNanClock ? new Date(NaN) : simTime);

    const repo = new FsTaskRepository(tasksDir);
    const { engine } = await PersistentEngine.open(repo, {
      recordAgendaHistory: true,
      timeZone: 'UTC',
    });
    const controller = new TuiController(engine, tasksDir, nowFn, {
      settings: {
        exportFolder: '/Exports/',
        recordAgendaHistory: true,
        timeZone: 'UTC',
      },
    });

    // 1. Parameterless TuiController actions & NaN nowFn fallback never throw and stamp simulated clock into agenda-history.md
    returnNanClock = true;
    for (const ch of 'NaN Safe Task') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'return' });
    expect(Object.values(engine.state.tasks).some((t) => t.title === 'NaN Safe Task')).toBe(true);

    returnNanClock = false;
    simTime = new Date('2026-12-06T16:45:00.000Z');
    await controller.handleKey({ name: 'tab' }); // finishDump -> triage
    await controller.handleKey({ sequence: 'l' }); // triageNext('now') — parameterless engine method!
    await engine.flush();
    const historyAfterTriage = await readFile(join(tasksDir, 'agenda-history.md'), 'utf8');
    expect(historyAfterTriage).toContain('- `16:45` **added**');
    expect(historyAfterTriage).toContain('triage → agenda');

    // 2. Shared-vault Export (`E`) normalizes `/Exports/` -> `Exports/agenda-2026-12-06.md` and writes to `<vault>/Exports/`
    await controller.handleKey({ sequence: 'E' });
    expect(controller.ui.inputMode.kind).toBe('export-agenda');
    if (controller.ui.inputMode.kind === 'export-agenda') {
      expect(controller.ui.inputMode.buffer.replace(/\\/g, '/')).toBe(
        'Exports/agenda-2026-12-06.md',
      );
    }
    await controller.handleKey({ name: 'return' });
    expect(await readFile(join(exportsDir, 'agenda-2026-12-06.md'), 'utf8')).toContain(
      'NaN Safe Task',
    );
    // Must NOT create `<vault>/StreamAndStones/Exports/`
    const tasksDirEntries = await readdir(tasksDir);
    expect(tasksDirEntries).not.toContain('Exports');

    // Existing workspace subfolder (`local-notes/...`) continues writing inside `tasksDir/local-notes/`
    await controller.handleKey({ sequence: 'E' });
    if (controller.ui.inputMode.kind === 'export-agenda') {
      controller.ui.inputMode = {
        ...controller.ui.inputMode,
        buffer: 'local-notes/local-export.md',
        cursor: 'local-notes/local-export.md'.length,
      };
    }
    await controller.handleKey({ name: 'return' });
    expect(await readFile(join(localSubDir, 'local-export.md'), 'utf8')).toContain(
      'NaN Safe Task',
    );

    // 3. Shared-vault Load .md (`f`) discovers `<vault>/Exports/agenda-2026-12-06.md` & `<vault>/Projects/Sprint Plan.md`
    //    in fuzzy mode AND resolves `Projects/` in live `[Path]` completion without duplicating `StreamAndStones/*`
    await controller.handleKey({ sequence: 'f' });
    expect(controller.ui.inputMode.kind).toBe('load-file');
    if (controller.ui.inputMode.kind === 'load-file') {
      expect(controller.ui.inputMode.candidates).toContain('Exports/agenda-2026-12-06.md');
      expect(controller.ui.inputMode.candidates).toContain('Projects/Sprint Plan.md');
      expect(
        controller.ui.inputMode.candidates.some((c) => c.startsWith('StreamAndStones/')),
      ).toBe(false);
    }
    for (const ch of 'Projects/') {
      await controller.handleKey({ sequence: ch });
    }
    if (controller.ui.inputMode.kind === 'load-file') {
      expect(controller.ui.inputMode.pathPrefixEntries?.map((e) => e.name)).toContain(
        'Sprint Plan.md',
      );
    }
    await controller.handleKey({ name: 'return' }); // loads Sprint Plan.md -> prompts Replace/Append
    expect(controller.ui.inputMode.kind).toBe('triage-finish');
    await controller.handleKey({ sequence: 'a' }); // Append into Agenda
    expect(
      Object.values(engine.state.tasks).some((t) => t.title === 'Ship shared vault task'),
    ).toBe(true);

    // 4. Quick-Add (`a`) clamps `Up` from `view.selectedIndex` after candidate shrinkage and supports `PageDown`/`PageUp`
    for (let i = 1; i <= 8; i++) {
      await engine.captureThought(`Candidate Item ${i}`, simTime);
    }
    await controller.handleKey({ sequence: 'a' });
    for (const ch of 'Candidate Item') {
      await controller.handleKey({ sequence: ch });
    }
    await controller.handleKey({ name: 'pagedown' });
    expect(
      controller.ui.inputMode.kind === 'append' && controller.ui.inputMode.selectedMatchIndex,
    ).toBeGreaterThan(1);
    await controller.handleKey({ name: 'pageup' });
    expect(
      controller.ui.inputMode.kind === 'append' && controller.ui.inputMode.selectedMatchIndex,
    ).toBe(0);

    // Jump to bottom via PageDown + PageDown, then narrow buffer so only 1 candidate remains -> single Up steps immediately to 0!
    await controller.handleKey({ name: 'pagedown' });
    await controller.handleKey({ name: 'pagedown' });
    for (const ch of ' 8') {
      await controller.handleKey({ sequence: ch });
    }
    // Before pressing Up, raw selectedMatchIndex was high, while clamped view.selectedIndex === 1 (the sole match)
    await controller.handleKey({ name: 'up' });
    expect(
      controller.ui.inputMode.kind === 'append' ? controller.ui.inputMode.selectedMatchIndex : -1,
    ).toBe(0);
    await controller.handleKey({ name: 'escape' });
  });

  it('prevents sub-minute completedAt slot ping-pong and keeps TUI selection locked to slot identity across minute rollovers (162)', async () => {
    let clock = new Date(2026, 11, 6, 14, 33, 59, 400);
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, { nowFn: () => new Date(clock.getTime()) });
    const tDone = await engine.captureThought('Done task', clock);
    const tStone = await engine.captureThought('Stone meeting', clock);
    const tActive = await engine.captureThought('Active task', clock);
    await engine.finishDump();
    await engine.triageNext('now');
    await engine.triageNext('now');
    await engine.triageNext('now');

    const controller = new TuiController(engine, tempDir, () => new Date(clock.getTime()));

    // 1. Marking top task done at :59 keeps Done task at slot 0 both at 14:33 and after rolling over to 14:34
    await press(controller, { sequence: 'x' });
    expect(
      controller.getTimeline().map((s) => (s.kind === 'task' ? s.task.id : 'ghost')),
    ).toEqual([tDone.id, tStone.id, tActive.id]);

    // Select Stone meeting at index 1, then roll over to 14:34:30 -> stays at index 1
    await press(controller, { sequence: 'j' });
    expect(controller.ui.selectedIndex).toBe(1);
    expect(controller.ui.selectedSlotKey).toBe(`task:${tStone.id}`);

    clock = new Date(2026, 11, 6, 14, 34, 30, 0);
    expect(
      controller.getTimeline().map((s) => (s.kind === 'task' ? s.task.id : 'ghost')),
    ).toEqual([tDone.id, tStone.id, tActive.id]);
    expect(controller.ui.selectedIndex).toBe(1);
    expect(controller.ui.selectedSlotKey).toBe(`task:${tStone.id}`);

    // 2. When a done task (tActive@14:34) sits AFTER tDone@14:34 and minute rolls to 14:35,
    //    tActive moves ahead to slot 0 and selection MUST follow tDone from index 0 -> index 1!
    await engine.setStatus(tDone.id, 'todo');
    await engine.setStatus(tActive.id, 'done', undefined, new Date(2026, 11, 6, 14, 34, 20, 0));
    expect(
      controller.getTimeline().map((s) => (s.kind === 'task' ? s.task.id : 'ghost')),
    ).toEqual([tDone.id, tActive.id, tStone.id]);
    await press(controller, { sequence: 'g' });
    expect(controller.ui.selectedIndex).toBe(0);
    expect(controller.ui.selectedSlotKey).toBe(`task:${tDone.id}`);

    clock = new Date(2026, 11, 6, 14, 35, 0, 0);
    const slotsAt35 = controller.getTimeline();
    expect(slotsAt35.map((s) => (s.kind === 'task' ? s.task.id : 'ghost'))).toEqual([
      tActive.id,
      tDone.id,
      tStone.id,
    ]);
    expect(controller.ui.selectedIndex).toBe(1);
    expect(controller.ui.selectedSlotKey).toBe(`task:${tDone.id}`);

    // Pressing s anchors Done task (selected before rollover), NOT tActive which shifted into index 0!
    await press(controller, { sequence: 's' });
    expect(engine.state.tasks[tDone.id]?.anchored).toBe(true);
    expect(engine.state.tasks[tActive.id]?.anchored).toBe(false);
    expect(controller.ui.statusMessage).toContain('Done task');
  });

  it('guards Enter/Right on marked or ghost slots in Arrange mode and round-trips external notes on export/load (163)', async () => {
    const vaultRoot = join(tempDir, 'Vault163');
    const tasksDir = join(vaultRoot, 'Tasks');
    const projectsDir = join(vaultRoot, 'Projects');
    await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
    await mkdir(tasksDir, { recursive: true });
    await mkdir(projectsDir, { recursive: true });
    await writeFile(join(projectsDir, 'Q4 Plan.md'), '# Q4 Plan\n', 'utf8');

    const now = new Date(2026, 11, 6, 9, 0, 0, 0);
    const repo = new FsTaskRepository(tasksDir);
    const { engine } = await PersistentEngine.open(repo, { nowFn: () => now });
    const tA = await engine.captureThought('Alpha ~15m', now);
    const tStone = await engine.captureThought('Fixed Sync ~15m', now);
    await engine.setAnchored(tStone.id, true, '2026-12-06T09:45:00');
    const tTarget = await engine.captureThought('Beta Target ~30m', now);
    await engine.finishDump();
    await engine.acceptAllTriage();
    const ext = await engine.addExternalNote('Projects/Q4 Plan.md', {
      placement: { target: 'now-after' },
    });
    await engine.updateTaskTitle(ext.id, 'Roadmap Alias');

    const openedEditorPaths: string[] = [];
    const controller = new TuiController(engine, tasksDir, () => now, {
      onOpenTaskFile: (p) => {
        openedEditorPaths.push(p);
      },
    });

    // Cursor sits on tA (index 0); enter Arrange mode (`M`) and mark tA (`v`, which advances to the ghost gap at slot 1)
    await press(controller, { sequence: 'M' });
    await press(controller, { sequence: 'v' });
    expect(controller.ui.arrangeMode).toBe(true);
    expect(controller.ui.selectedTaskIds).toEqual([tA.id]);

    // 1. On ghost gap (slot 1 after auto-advance), Enter / Right MUST NOT materialize ghost
    expect(controller.getTimeline()[controller.ui.selectedIndex]?.kind).toBe('ghost');
    const taskCountBeforeGhost = Object.keys(engine.state.tasks).length;
    await press(controller, { name: 'return' });
    expect(Object.keys(engine.state.tasks)).toHaveLength(taskCountBeforeGhost);
    expect(openedEditorPaths).toEqual([]);
    expect(controller.ui.statusMessage).toBe(
      'Move cursor to an unmarked task to group, or press p.',
    );
    expect(controller.ui.statusTone).toBe('error');
    await press(controller, { name: 'right' });
    expect(controller.ui.statusMessage).toBe(
      'Move cursor to an unmarked task to group, or press p.',
    );

    // 2. Move back up onto the marked task tA -> Enter / Right / l MUST NOT open $EDITOR or indent
    await press(controller, { name: 'up' });
    expect(controller.getTimeline()[controller.ui.selectedIndex]?.kind).toBe('task');
    await press(controller, { name: 'return' });
    expect(openedEditorPaths).toEqual([]);
    expect(controller.ui.statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press p.',
    );
    expect(controller.ui.statusTone).toBe('error');
    expect(controller.ui.selectedTaskIds).toEqual([tA.id]);

    await press(controller, { name: 'right' });
    expect(controller.ui.statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press p.',
    );
    await press(controller, { sequence: 'l' });
    expect(controller.ui.statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press p.',
    );

    // 3. Move down past ghost & Stone to unmarked Beta Target (slot 3) and press Enter -> groups tA into Beta Target!
    await press(controller, { name: 'down' }); // ghost (slot 1)
    await press(controller, { name: 'down' }); // Stone (slot 2)
    await press(controller, { name: 'down' }); // Beta Target (slot 3)
    await press(controller, { name: 'return' });
    expect(openedEditorPaths).toEqual([]);
    expect(controller.ui.selectedTaskIds).toEqual([]);
    expect(engine.state.tasks[tTarget.id]?.links).toContain(tA.id);
    expect(controller.ui.statusMessage).toContain('Grouped 1 task(s) into "Beta Target');

    // 4. Custom keybinding for `task.group` (`b`) reflects dynamically in the error hint
    const customCtrl = new TuiController(engine, tasksDir, () => now, {
      settings: {
        ...DEFAULT_CORE_SETTINGS,
        homeFolder: tasksDir,
        keybindings: { 'task.group': ['b'] },
      },
      onOpenTaskFile: (p) => {
        openedEditorPaths.push(p);
      },
    });
    // Move to a real task slot (beyond slot-0 ghost gap before Stone) before marking
    await press(customCtrl, { sequence: 'M' });
    while (customCtrl.getTimeline()[customCtrl.ui.selectedIndex]?.kind !== 'task') {
      await press(customCtrl, { name: 'down' });
    }
    await press(customCtrl, { sequence: 'v' }); // marks Stone (or task), advances to next
    await press(customCtrl, { name: 'up' }); // back onto marked task
    await press(customCtrl, { name: 'return' });
    expect(openedEditorPaths).toEqual([]);
    expect(customCtrl.ui.statusMessage).toBe(
      'Cannot group into a marked task — move to another task or press b.',
    );

    // 5. Agenda export writes `[[Projects/Q4 Plan|Roadmap Alias]]` and round-trips via loadFromLinkFile
    const exportedMd = engine.exportAgendaMarkdown(now);
    expect(exportedMd).toContain('[[Projects/Q4 Plan|Roadmap Alias]]');
    const roundTrip = await engine.loadFromLinkFile(exportedMd, 'agenda', undefined, undefined, now);
    expect(roundTrip.applied).toBe(true);
    expect(engine.state.nowOrder).toContain(ext.id);
    expect(await readFile(join(projectsDir, 'Q4 Plan.md'), 'utf8')).toBe('# Q4 Plan\n');
  });

  it('guards Arrange Enter/Right on external targets, interpolates task.group on empty-above hint, and respects custom Alt bindings inside prompts (164)', async () => {
    const dir = tempDir;
    const now = new Date('2026-12-06T09:00:00.000Z');
    const repo = new FsTaskRepository(dir);
    const { engine } = await PersistentEngine.open(repo, { nowFn: () => now });

    const ext = await engine.addExternalNote('Projects/Readonly Target.md', {
      title: 'Readonly Target',
      placement: { target: 'now-after' },
    });
    const tEditable = await engine.captureThought('Editable Child', now);
    await engine.finishDump();
    await engine.acceptAllTriage();

    const controller = new TuiController(engine, dir, () => now, {
      settings: {
        ...DEFAULT_CORE_SETTINGS,
        homeFolder: dir,
        keybindings: {
          'task.group': ['g'],
          'drawer.later': ['Alt+2'],
        },
      },
    });

    // 1. Enter Arrange mode (`M`): on first slot (Readonly Target), Right interpolates custom `g` keybinding
    await press(controller, { sequence: 'M' });
    expect(controller.getTimeline()[controller.ui.selectedIndex]?.kind).toBe('task');
    await press(controller, { name: 'right' });
    expect(controller.ui.statusMessage).toBe(
      'No task above to nest into (press g to choose or create a group).',
    );

    // 2. Exit Arrange briefly to move cursor onto Editable Child (index 1), re-enter Arrange, and press Right -> errors cleanly on Readonly Target above
    await press(controller, { sequence: 'M' });
    await press(controller, { name: 'down' });
    expect(controller.ui.selectedSlotKey).toBe(`task:${tEditable.id}`);
    await press(controller, { sequence: 'M' });
    await press(controller, { name: 'right' });
    expect(controller.ui.statusTone).toBe('error');
    expect(controller.ui.statusMessage).toContain('Read-only external note "Readonly Target"');
    expect(controller.ui.statusMessage).toContain('press g to choose or create a group');
    expect(controller.ui.selectedSlotKey).toBe(`task:${tEditable.id}`);

    // 3. Mark Editable Child (index 1), exit Arrange to step cursor up onto Readonly Target, re-enter Arrange, and press Enter -> guarded with custom `g`
    await press(controller, { sequence: 'v' });
    await press(controller, { sequence: 'M' });
    await press(controller, { name: 'up' });
    expect(controller.ui.selectedSlotKey).toBe(`task:${ext.id}`);
    await press(controller, { sequence: 'M' });
    await press(controller, { name: 'return' });
    expect(controller.ui.statusTone).toBe('error');
    expect(controller.ui.statusMessage).toContain('Read-only external note "Readonly Target"');
    expect(controller.ui.statusMessage).toContain('press g.');
    expect(controller.ui.selectedTaskIds).toEqual([tEditable.id]);

    // 4. Inside Rename prompt, custom `Alt+2` binding (`drawer.later`) is NOT hijacked by default Alt+2 Triage jump
    await press(controller, { name: 'escape' }); // clear marked
    await press(controller, { name: 'escape' }); // exit arrange
    await press(controller, { sequence: 'r' });
    expect(controller.ui.inputMode.kind).toBe('rename');
    await press(controller, { name: '2', meta: true, sequence: '\x1b2' });
    expect(engine.state.phase).toBe('agenda');
    expect(controller.ui.inputMode.kind).toBe('rename');
  });

  it('surfaces D: remove cleanly in 80x24 Later footer, search footer, and Help overlay without clipping (179)', async () => {
    const repo = new FsTaskRepository(tempDir);
    const { engine } = await PersistentEngine.open(repo, { nowFn: () => at(10, 0) });
    const controller = new TuiController(engine, tempDir, () => at(10, 0));

    await engine.captureThought('Deferred Review', at(10, 0));
    await engine.finishDump();
    await engine.triageNext('later');

    await press(controller, { sequence: 'L', shift: true });
    expect(controller.ui.showLater).toBe(true);

    const render = (cols: number, rows: number) =>
      stripAnsi(
        renderTui(
          engine.state,
          controller.ui,
          controller.getTimeline(),
          at(10, 0),
          engine.canUndo,
          engine.canRedo,
          { cols, rows },
        ),
      );

    // 80x24 Later drawer footer displays `D: remove` & `L/Esc: back` without truncation
    const frame80 = render(80, 24);
    const footer80 = frame80.split('\n').at(-1) ?? '';
    expect(footer80).toContain('D: remove');
    expect(footer80).toContain('L/Esc: back');
    expect(footer80.endsWith('…')).toBe(false);
    expect(footer80.length).toBeLessThanOrEqual(80);

    // Wide 100x30 Later drawer footer preserves `/: find` alongside `D: remove`
    const frame100 = render(100, 30);
    const footer100 = frame100.split('\n').at(-1) ?? '';
    expect(footer100).toContain('D: remove');
    expect(footer100).toContain('/: find');
    expect(footer100).toContain('L/Esc: back');

    // Search active in Later drawer includes `D: remove`
    await press(controller, { sequence: '/' });
    await typeText(controller, 'Def');
    await press(controller, { name: 'return' });
    const searchFooter = render(80, 24).split('\n').at(-1) ?? '';
    expect(searchFooter).toContain('/Def');
    expect(searchFooter).toContain('D: remove');

    // Single-column Help overlay documents `Remove from Agenda/Later`
    await press(controller, { sequence: '?' });
    const helpFrame = render(100, 45);
    expect(helpFrame).toContain('Remove from Agenda/Later');
  });
});
