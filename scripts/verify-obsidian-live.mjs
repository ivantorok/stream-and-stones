import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createE2eSettingsGuard,
  restoreLivePluginSettings,
  sanitizeE2eSettings,
} from './lib/e2e-settings-guard.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const PLUGIN_ID = 'stream-and-stones';

function parseArgs(argv) {
  const opts = {
    vault: process.env.OBSIDIAN_VAULT || null,
    screenshotsDir: null,
    skipDeploy: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--vault' && argv[i + 1]) {
      opts.vault = argv[++i];
    } else if (arg === '--screenshots' && argv[i + 1]) {
      opts.screenshotsDir = resolve(argv[++i]);
    } else if (arg === '--no-deploy') {
      opts.skipDeploy = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        [
          'Usage: node scripts/verify-obsidian-live.mjs [options]',
          '',
          'Runs a full end-to-end verification of the Stream & Stones plugin inside',
          'the real running Obsidian desktop app via Obsidian CLI.',
          'Uses a temporary isolated folder inside the vault and cleans it up completely.',
          '',
          'Options:',
          '  --vault <name>         Target Obsidian vault name (default: active vault)',
          '  --screenshots <dir>    Capture real Obsidian PNG screenshots of all 3 phases',
          '  --no-deploy            Verify currently installed plugin without rebuilding/deploying',
          '',
        ].join('\n'),
      );
      process.exit(0);
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

function obs(args) {
  const fullArgs = opts.vault ? [`vault=${opts.vault}`, ...args] : args;
  return execFileSync('obsidian', fullArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function evalObs(jsBody) {
  const wrapped = `(async () => {\n${jsBody}\n})()`;
  const raw = obs(['eval', `code=${wrapped}`]);
  const lines = raw.split(/\r?\n/);
  let cleaned = raw;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('=> ')) {
      cleaned = lines[i].slice(3);
      break;
    }
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    return cleaned;
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function pass(step, detail) {
  process.stdout.write(`  [PASS] ${step}${detail ? ` — ${detail}` : ''}\n`);
}

if (!opts.skipDeploy) {
  const deployArgs = [resolve(rootDir, 'scripts', 'obsidian-deploy.mjs')];
  if (opts.vault) {
    deployArgs.push('--vault', opts.vault);
  }
  execFileSync(process.execPath, deployArgs, { stdio: 'inherit' });
}

if (opts.screenshotsDir) {
  await mkdir(opts.screenshotsDir, { recursive: true });
}

const vaultName = obs(['vault', 'info=name']);
const vaultPath = obs(['vault', 'info=path']);
const obsidianVersion = obs(['version']);
const tempFolder = `_sns-e2e-${Date.now()}`;
const tempFolderAbs = resolve(vaultPath, tempFolder);

process.stdout.write(
  `\nRunning Live Obsidian CLI Verification on Obsidian ${obsidianVersion} (vault: "${vaultName}", isolated folder: "${tempFolder}")\n\n`,
);

// Snapshot previous settings & leaves so we leave the vault clean
let previousSettings = null;
let openedTestLeaf = false;

// Crash-safe settings & Sync guard: repair leftovers, isolate Obsidian Sync, and snapshot real settings
const settingsGuard = createE2eSettingsGuard({
  vaultPath,
  pluginId: PLUGIN_ID,
  evalObs,
  tempFolder,
});
const guardStart = settingsGuard.begin();
if (guardStart.repairedLeftover) {
  process.stdout.write('Repaired leaked temporary tasksFolder in data.json from a previous run.\n');
  try {
    obs(['plugin:reload', `id=${PLUGIN_ID}`]);
  } catch {}
}
if (guardStart.sync?.hasSync) {
  process.stdout.write(
    `Obsidian Sync active (left running): excluded "${tempFolder}" from sync queue for test duration (stale exclusions pruned: ${guardStart.sync.pruned ?? 0}).\n`,
  );
}
const restoreRealSettingsLive = () =>
  restoreLivePluginSettings(evalObs, PLUGIN_ID, {
    ...sanitizeE2eSettings(previousSettings ?? {}).settings,
    ...(settingsGuard.original ?? {}),
  });
settingsGuard.installSignalHandlers(() => {
  clearDesktopViewport();
  if (previousSettings) {
    restoreRealSettingsLive();
  }
});

// Desktop E2E baseline viewport. High Obsidian zoom factors or small displays can shrink the CSS viewport
// below the `@media (max-height: 480px)` compact/IME breakpoint, which intentionally re-flows the Brain Dump
// footer (`156`). Pin a deterministic 1280x800 desktop viewport via CDP for the run and always clear it.
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
let desktopViewportOverridden = false;
function cdp(method, params) {
  const args = ['dev:cdp', `method=${method}`];
  if (params !== undefined) {
    args.push(`params=${JSON.stringify(params)}`);
  }
  return obs(args);
}
function clearDesktopViewport() {
  if (!desktopViewportOverridden) return;
  desktopViewportOverridden = false;
  try {
    cdp('Emulation.clearDeviceMetricsOverride');
  } catch {}
}

try {
  // 1. Attach debugger, clear errors, verify plugin & commands
  obs(['dev:debug', 'on']);
  obs(['dev:errors', 'clear']);

  const nativeViewport = evalObs(`return JSON.stringify({ w: innerWidth, h: innerHeight, zoom: devicePixelRatio });`);
  if (nativeViewport.w < DESKTOP_VIEWPORT.width || nativeViewport.h < DESKTOP_VIEWPORT.height) {
    const zoomFactor =
      typeof nativeViewport.zoom === 'number' &&
      Number.isFinite(nativeViewport.zoom) &&
      nativeViewport.zoom > 1
        ? nativeViewport.zoom
        : 1;
    cdp('Emulation.setDeviceMetricsOverride', {
      width: Math.ceil(DESKTOP_VIEWPORT.width * zoomFactor),
      height: Math.ceil(DESKTOP_VIEWPORT.height * zoomFactor),
      deviceScaleFactor: 1,
      mobile: false,
    });
    desktopViewportOverridden = true;
    process.stdout.write(
      `Native CSS viewport ${nativeViewport.w}x${nativeViewport.h} (zoom ${Number(nativeViewport.zoom).toFixed(2)}) is below the desktop baseline; pinned ${DESKTOP_VIEWPORT.width}x${DESKTOP_VIEWPORT.height} CSS via CDP for this run.\n\n`,
    );
  }

  const commands = obs(['commands', `filter=${PLUGIN_ID}`])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const expectedCmd of [
    `${PLUGIN_ID}:open-stream-and-stones-view`,
    `${PLUGIN_ID}:open-brain-dump`,
    `${PLUGIN_ID}:open-triage`,
    `${PLUGIN_ID}:open-agenda`,
    `${PLUGIN_ID}:reload-from-vault`,
    `${PLUGIN_ID}:toggle-task-inspector`,
  ]) {
    assert(commands.includes(expectedCmd), `Missing Obsidian command: ${expectedCmd}`);
  }
  pass('1. Plugin loaded & commands registered', `${commands.length} commands`);

  // Save previous plugin settings and point to isolated temp folder
  previousSettings = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    if (!plugin || !plugin.controller) throw new Error('Plugin controller missing');
    const prev = { ...plugin.controller.settings };
    // Close any pre-existing stream-and-stones leaves so we test fresh activation
    for (const leaf of app.workspace.getLeavesOfType('stream-and-stones-view')) {
      leaf.detach();
    }
    await plugin.controller.updateSettings({ tasksFolder: ${JSON.stringify(tempFolder)} });
    return JSON.stringify(prev);
  `);

  // 2. Open view via real Obsidian command & verify DOM mount + immediate Brain Dump input focus
  obs(['command', `id=${PLUGIN_ID}:open-stream-and-stones-view`]);
  openedTestLeaf = true;
  await sleep(300);

  const rootCount = Number(obs(['dev:dom', 'selector=.sns-root', 'total']));
  assert(rootCount >= 1, `Expected .sns-root in Obsidian DOM, got ${rootCount}`);

  const initialFocus = evalObs(`
    const root = document.querySelector('.sns-root');
    const input = root?.querySelector('[data-role="dump-input"]');
    return JSON.stringify({
      hasInput: !!input,
      isFocused: !!input && document.activeElement === input,
      activeTag: document.activeElement?.tagName ?? null,
      activeRole: document.activeElement?.getAttribute?.('data-role') ?? null,
    });
  `);
  assert(
    initialFocus.isFocused,
    `Expected dump-input to be focused immediately after opening view, got ${JSON.stringify(initialFocus)}`,
  );
  pass('2. View activated via Obsidian command', `.sns-root mounted (${rootCount}), dump-input immediately focused`);

  // 3. Phase 1: Ultra-minimal centered Brain Dump via live DOM input + Enter -> verify ZERO accumulating list,
  //    pixel-stable centering, and in-place input reuse across submits
  const dumpResult = evalObs(`
    const root = document.querySelector('.sns-root');
    if (!root) throw new Error('Missing .sns-root');
    const initialInput = root.querySelector('[data-role="dump-input"]');
    if (!initialInput) throw new Error('Missing dump-input');
    const initialRect = initialInput.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const layoutOf = () => {
      const out = {};
      for (const sel of ['.sns-header', '.sns-body', '.sns-footer', '.sns-dump-section', '[data-role="dump-view"]', '[data-role="dump-queue-count"]']) {
        const el = root.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        out[sel] = { top: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10, pos: getComputedStyle(el).position };
      }
      return out;
    };
    const layoutBefore = layoutOf();

    async function dumpThought(text) {
      const input = document.querySelector('.sns-root [data-role="dump-input"]');
      if (!input) throw new Error('Missing dump-input');
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
    }

    await dumpThought('Review release notes');
    await dumpThought('Team sync meeting');
    await dumpThought('Ship v1 announcement');
    await dumpThought('Write migration checklist');
    await dumpThought('Read architecture essay');

    const afterSubmitInput = document.querySelector('.sns-root [data-role="dump-input"]');
    const afterSubmitRect = afterSubmitInput.getBoundingClientRect();
    const quietListsInDump = document.querySelectorAll('.sns-root [data-role="dump-view"] .sns-quiet-list').length;
    const inputTextAlign = getComputedStyle(initialInput).textAlign;
    const queueText = document.querySelector('.sns-root [data-role="dump-queue-count"]')?.textContent ?? '';

    const layoutAfter = layoutOf();
    const layoutDelta = {};
    for (const key of Object.keys(layoutAfter)) {
      const b = layoutBefore[key];
      const a = layoutAfter[key];
      if (!b || b.top !== a.top || b.h !== a.h) layoutDelta[key] = { before: b ?? null, after: a };
    }

    return JSON.stringify({
      queueText,
      layoutDelta,
      sameNode: afterSubmitInput === initialInput,
      quietListsInDump,
      inputTextAlign,
      verticalShiftPx: Math.abs(afterSubmitRect.top - initialRect.top),
      topMarginPx: Math.round(afterSubmitRect.top - rootRect.top),
      leftMarginPx: Math.round(afterSubmitRect.left - rootRect.left),
      rightMarginPx: Math.round(rootRect.right - afterSubmitRect.right),
    });
  `);

  assert(
    dumpResult.sameNode,
    `dump-input was unexpectedly unmounted during submits: ${JSON.stringify(dumpResult)}`,
  );
  assert(
    dumpResult.quietListsInDump === 0 &&
      dumpResult.inputTextAlign === 'center' &&
      dumpResult.verticalShiftPx <= 2 &&
      dumpResult.topMarginPx >= 40 &&
      dumpResult.leftMarginPx >= 30 &&
      dumpResult.rightMarginPx >= 30,
    `Brain Dump minimalism/centering invariant violated: ${JSON.stringify(dumpResult)}`,
  );

  assert(
    dumpResult.queueText.includes('5'),
    `Expected 5 queued items in Brain Dump, got "${dumpResult.queueText}"`,
  );

  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'live-01-brain-dump.png')}`]);
  }

  const createdFiles = obs(['files', `folder=${tempFolder}`, 'ext=md'])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((f) => Boolean(f) && !f.endsWith('stream-and-stones.md'));
  assert(createdFiles.length === 5, `Expected 5 flat .md files, got ${createdFiles.length}`);

  const sampleContent = obs(['read', `path=${createdFiles[0]}`]);
  assert(
    sampleContent.includes('status: todo') && sampleContent.includes('anchored: false'),
    `Unexpected task YAML frontmatter:\n${sampleContent}`,
  );
  pass('3. Phase 1 Brain Dump → flat .md files', `${createdFiles.length} real Vault notes verified`);

  // 4. Phase 2: Keyboard-first Dump phase switching (Esc Normal -> 3 Agenda -> Tab Dump -> Alt+2 Triage) + Pointer Swipe Triage
  const dumpSwitchResult = evalObs(`
    const root = document.querySelector('.sns-root');
    const input = root.querySelector('[data-role="dump-input"]');
    input.focus();
    input.value = 'Draft preserved';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // Esc -> Normal mode (preserves draft)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const modeAfterEsc = root.querySelector('[data-role="dump-prompt"]')?.getAttribute('data-dump-mode');
    // '3' -> Agenda
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const phaseAfter3 = document.querySelector('.sns-root')?.getAttribute('data-phase');
    // Tab -> back to Dump (restoring draft)
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const draftAfterTab = document.querySelector('.sns-root [data-role="dump-input"]')?.value ?? '';
    // Clear draft, then Alt+2 -> direct jump to Triage while typing
    const dumpBack = document.querySelector('.sns-root [data-role="dump-input"]');
    dumpBack.value = '';
    dumpBack.dispatchEvent(new Event('input', { bubbles: true }));
    dumpBack.dispatchEvent(new KeyboardEvent('keydown', { key: '2', code: 'Digit2', altKey: true, bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const phaseAfterAlt2 = document.querySelector('.sns-root')?.getAttribute('data-phase');
    return JSON.stringify({ modeAfterEsc, phaseAfter3, draftAfterTab, phaseAfterAlt2 });
  `);
  assert(
    dumpSwitchResult.modeAfterEsc === 'normal' &&
      dumpSwitchResult.phaseAfter3 === 'agenda' &&
      dumpSwitchResult.draftAfterTab === 'Draft preserved' &&
      dumpSwitchResult.phaseAfterAlt2 === 'triage',
    `Keyboard-first Brain Dump phase switching failed: ${JSON.stringify(dumpSwitchResult)}`,
  );

  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'live-02-swipe-triage.png')}`]);
  }

  // Verify contextual quick-add ('a') in Triage inserts as NEXT card, then undo it so 5-card count stays clean
  const triageQuickAdd = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    const appendInput = document.querySelector('.sns-root [data-role="append-input"]');
    if (!appendInput) throw new Error('Quick-add input did not open in Triage');
    appendInput.value = 'Next up triage check';
    appendInput.dispatchEvent(new Event('input', { bubbles: true }));
    appendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const state = plugin.controller.engine.state;
    const secondTitle = state.tasks[state.triageQueue[1]]?.title ?? null;
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 160));
    return JSON.stringify({ secondTitle, queueLenAfterUndo: plugin.controller.engine.state.triageQueue.length });
  `);
  assert(
    triageQuickAdd.secondTitle === 'Next up triage check' && triageQuickAdd.queueLenAfterUndo === 5,
    `Contextual quick-add in Triage failed: ${JSON.stringify(triageQuickAdd)}`,
  );

  const triageResult = evalObs(`
    async function swipeCard(deltaX) {
      const card = document.querySelector('.sns-root [data-role="triage-card"]');
      if (!card) throw new Error('Missing triage card');
      const taskId = card.getAttribute('data-task-id');
      card.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 300, clientY: 200, button: 0, bubbles: true }));
      card.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 300 + deltaX, clientY: 200, bubbles: true }));
      card.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 300 + deltaX, clientY: 200, bubbles: true }));
      for (let w = 0; w < 30; w++) {
        await new Promise((r) => setTimeout(r, 25));
        const nextCard = document.querySelector('.sns-root [data-role="triage-card"]');
        if (!nextCard || nextCard.getAttribute('data-task-id') !== taskId) {
          break;
        }
      }
    }

    // 1. Review release notes -> Swipe Right (Now)
    await swipeCard(120);
    // 2. Team sync meeting -> Swipe Right (Now)
    await swipeCard(120);
    // 3. Ship v1 announcement -> Swipe Right (Now)
    await swipeCard(120);
    // 4. Write migration checklist -> Swipe Left (Later)
    await swipeCard(-120);
    // 5. Read architecture essay -> Swipe Left (Later)
    await swipeCard(-120);

    return JSON.stringify({ phase: document.querySelector('.sns-root')?.getAttribute('data-phase') });
  `);

  assert(
    triageResult.phase === 'agenda',
    `Expected Agenda phase after triaging all 5 cards, got ${JSON.stringify(triageResult)}`,
  );

  const subfolders = obs(['folders', `folder=${tempFolder}`])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((f) => f && f !== tempFolder);
  assert(
    subfolders.length === 0,
    `Flat Markdown violation! Unexpected subfolders: ${subfolders.join(', ')}`,
  );
  pass('4. Phase 2 Pointer Swipe Triage', '3 Now + 2 Later, 0 subfolders created');

  // 5. Phase 3: Anchor Stone (+37m -> 7m Ghost), link subtask [[wikilink]] rollup, verify DOM & CSS
  const agendaInfo = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const now = vm.getNow();
    const pad = (n) => String(n).padStart(2, '0');
    const stoneDate = new Date(now.getTime() + 37 * 60_000);
    const stoneDueInput =
      stoneDate.getDate() === now.getDate()
        ? pad(stoneDate.getHours()) + ':' + pad(stoneDate.getMinutes())
        : stoneDate.getFullYear() +
          '-' +
          pad(stoneDate.getMonth() + 1) +
          '-' +
          pad(stoneDate.getDate()) +
          'T' +
          pad(stoneDate.getHours()) +
          ':' +
          pad(stoneDate.getMinutes()) +
          ':00';

    const nowIds = [...vm.engine.state.nowOrder];
    const laterIds = [...vm.engine.state.laterOrder];
    const stoneId = nowIds[1];
    const shipId = nowIds[2];
    const subId = laterIds[0];

    // First verify 1-click toggle-anchor binds Stone to task's current timeline position (slot.start, NOT now())!
    const preAnchorSlot = vm.getSnapshot().timeline.find((s) => s.kind === 'task' && s.task.id === stoneId);
    const expectedPosDue =
      preAnchorSlot.start.getFullYear() +
      '-' +
      pad(preAnchorSlot.start.getMonth() + 1) +
      '-' +
      pad(preAnchorSlot.start.getDate()) +
      'T' +
      pad(preAnchorSlot.start.getHours()) +
      ':' +
      pad(preAnchorSlot.start.getMinutes()) +
      ':00';
    const toggleBtn = document.querySelector('.sns-root [data-action="toggle-anchor"][data-task-id="' + stoneId + '"]');
    if (!toggleBtn) throw new Error('Missing toggle-anchor button for stoneId');
    toggleBtn.click();
    await new Promise((r) => setTimeout(r, 120));
    const anchoredAtPosDue = vm.engine.state.tasks[stoneId]?.due ?? null;

    await vm.anchorStone(stoneId, stoneDueInput);
    await vm.stepDuration(shipId, 'down'); // 30 -> 25
    await vm.stepDuration(shipId, 'down'); // 25 -> 20
    await vm.stepDuration(subId, 'down'); // 30 -> 25
    await vm.stepDuration(subId, 'down'); // 25 -> 20
    await vm.stepDuration(subId, 'down'); // 20 -> 15
    await vm.updateTaskBody(shipId, '# Ship v1 announcement\\n\\nSubtask: [[' + subId + ']]\\n');
    await new Promise((r) => setTimeout(r, 100));

    const root = document.querySelector('.sns-root');
    const cards = [...root.querySelectorAll('.sns-slot-card')];
    const slots = cards.map((c) => ({
      kind: c.getAttribute('data-slot-kind'),
      anchored: c.getAttribute('data-anchored'),
      time: c.querySelector('[data-role="slot-time"]')?.textContent ?? '',
      duration: c.querySelector('[data-role="slot-duration"]')?.textContent ?? '',
      title: c.querySelector('.sns-slot-title')?.textContent ?? c.querySelector('.sns-ghost-label')?.textContent ?? '',
    }));

    // Visual layout & CSS specificity assertions on real Electron rendering!
    const titleBtn = root.querySelector('button.sns-slot-title');
    const titleStyle = titleBtn ? getComputedStyle(titleBtn) : null;
    const overflowViolations = [];
    for (const card of cards) {
      const cardRect = card.getBoundingClientRect();
      for (const btn of card.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.right > cardRect.right + 2 || r.left < cardRect.left - 2) {
          overflowViolations.push({ text: btn.textContent, btnRight: r.right, cardRight: cardRect.right });
        }
      }
    }

    return JSON.stringify({
      stonePath: plugin.controller.getTaskFilePath(stoneId),
      expectedPosDue,
      anchoredAtPosDue,
      slots,
      titleBg: titleStyle?.backgroundColor ?? '',
      titleShadow: titleStyle?.boxShadow ?? '',
      overflowViolations,
    });
  `);

  assert(
    agendaInfo.anchoredAtPosDue === agendaInfo.expectedPosDue,
    `Expected toggle-anchor to bind Stone to task position (${agendaInfo.expectedPosDue}), got ${agendaInfo.anchoredAtPosDue}`,
  );

  assert(agendaInfo.slots.length === 4, `Expected 4 timeline slots, got ${agendaInfo.slots.length}`);
  assert(
    agendaInfo.slots.every((s) => /^\d{2}:\d{2}$/.test(s.time)),
    `Expected start-time-only (HH:MM) in Agenda view without redundant end time, got ${JSON.stringify(agendaInfo.slots.map((s) => s.time))}`,
  );
  assert(
    agendaInfo.slots[1].kind === 'ghost' && agendaInfo.slots[1].duration === '7m',
    `Expected 7m Ghost slot at index 1, got ${JSON.stringify(agendaInfo.slots[1])}`,
  );
  assert(
    agendaInfo.slots[2].anchored === 'true',
    `Expected anchored Stone at index 2, got ${JSON.stringify(agendaInfo.slots[2])}`,
  );
  assert(
    agendaInfo.slots[3].duration === '35m (20m + 1)',
    `Expected rollup duration "35m (20m + 1)", got "${agendaInfo.slots[3].duration}"`,
  );
  pass(
    '5. Phase 3 Agenda (Stream, Ghost, Stone & Rollup)',
    agendaInfo.slots.map((s) => `${s.time} ${s.kind === 'ghost' ? 'GHOST' : s.title} [${s.duration}]`).join(' | '),
  );

  // Verify selected Agenda task wraps full title instead of ellipsis truncation
  const desktopWrapCheck = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const longTitle = 'Jó lesz ma Ilkás meetingen részt venni és végigbeszélni a teljes projekt minden apró technikai részletét és ütemezését?';
    const created = await vm.appendThought(longTitle, { target: 'now-after', afterTaskId: null });
    await new Promise((r) => setTimeout(r, 80));

    // Select first card so long card is unselected first
    const firstCard = document.querySelector('.sns-root .sns-slot-card');
    firstCard?.click();
    await new Promise((r) => setTimeout(r, 40));

    const longCard = document.querySelector('.sns-root .sns-slot-card[data-task-id="' + created.id + '"]');
    const longBtnUnselected = longCard?.querySelector('button.sns-slot-title');
    const unselectedWs = longBtnUnselected ? getComputedStyle(longBtnUnselected).whiteSpace : '';
    const unselectedHeight = Math.round(longBtnUnselected?.getBoundingClientRect().height ?? 0);

    // Select long card -> title unwraps across lines cleanly
    longCard?.click();
    await new Promise((r) => setTimeout(r, 40));
    const longBtnSelected = document.querySelector('.sns-root .sns-slot-card[data-task-id="' + created.id + '"] button.sns-slot-title');
    const selectedWs = longBtnSelected ? getComputedStyle(longBtnSelected).whiteSpace : '';
    const selectedHeight = Math.round(longBtnSelected?.getBoundingClientRect().height ?? 0);

    // Defer to Later and verify Later drawer selected title wrapping
    await vm.deferToLater(created.id);
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('.sns-root [data-action="toggle-later"]')?.click();
    await new Promise((r) => setTimeout(r, 60));
    const firstLaterRow = document.querySelector('.sns-root .sns-later-item');
    firstLaterRow?.click();
    await new Promise((r) => setTimeout(r, 40));
    const laterLongRow = document.querySelector('.sns-root .sns-later-item[data-task-id="' + created.id + '"]');
    const laterLongBtnUnselected = laterLongRow?.querySelector('button.sns-slot-title');
    const laterUnselectedWs = laterLongBtnUnselected ? getComputedStyle(laterLongBtnUnselected).whiteSpace : '';
    laterLongRow?.click();
    await new Promise((r) => setTimeout(r, 40));
    const laterLongBtnSelected = document.querySelector('.sns-root .sns-later-item[data-task-id="' + created.id + '"] button.sns-slot-title');
    const laterSelectedWs = laterLongBtnSelected ? getComputedStyle(laterLongBtnSelected).whiteSpace : '';
    // Verify 178 Later drawer Local Menu (···) and non-destructive × removal + Undo
    const laterMenuBtn = document.querySelector('.sns-root .sns-later-item[data-task-id="' + created.id + '"] [data-action="later-menu"]');
    laterMenuBtn?.click();
    await new Promise((r) => setTimeout(r, 60));
    const laterMenuTexts = [...document.querySelectorAll('.menu .menu-item')].map((el) => el.textContent ?? '');
    const laterMenuHasRemove = laterMenuTexts.some((t) => t.includes('Remove from Later'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    const laterRemoveBtn = document.querySelector('.sns-root .sns-later-item[data-task-id="' + created.id + '"] [data-action="remove-from-later"]');
    laterRemoveBtn?.click();
    await new Promise((r) => setTimeout(r, 80));
    const laterRemovedNonDestructive =
      !vm.engine.state.laterOrder.includes(created.id) &&
      vm.engine.state.tasks[created.id]?.status === 'todo' &&
      Boolean(app.vault.getAbstractFileByPath(plugin.controller.getTaskFilePath(created.id)));
    await vm.undo(); // undo removeFromLater
    await new Promise((r) => setTimeout(r, 60));
    const laterRestoredByUndo = vm.engine.state.laterOrder.includes(created.id);
    document.querySelector('.sns-root [data-action="close-later"]')?.click();
    await new Promise((r) => setTimeout(r, 60));

    await vm.undo(); // undo deferToLater
    await vm.undo(); // undo appendThought
    await new Promise((r) => setTimeout(r, 80));
    return JSON.stringify({
      unselectedWs,
      unselectedHeight,
      selectedWs,
      selectedHeight,
      laterUnselectedWs,
      laterSelectedWs,
      laterMenuHasRemove,
      laterRemovedNonDestructive,
      laterRestoredByUndo,
    });
  `);
  assert(
    desktopWrapCheck.unselectedWs === 'nowrap' &&
      desktopWrapCheck.selectedWs === 'normal' &&
      desktopWrapCheck.selectedHeight > desktopWrapCheck.unselectedHeight + 10 &&
      desktopWrapCheck.laterUnselectedWs === 'nowrap' &&
      desktopWrapCheck.laterSelectedWs === 'normal' &&
      desktopWrapCheck.laterMenuHasRemove &&
      desktopWrapCheck.laterRemovedNonDestructive &&
      desktopWrapCheck.laterRestoredByUndo,
    `Desktop selected title wrapping / Later curation check failed: ${JSON.stringify(desktopWrapCheck)}`,
  );

  assert(
    agendaInfo.titleBg === 'rgba(0, 0, 0, 0)' && agendaInfo.titleShadow === 'none',
    `Obsidian global button style leaked onto .sns-slot-title! bg="${agendaInfo.titleBg}", shadow="${agendaInfo.titleShadow}"`,
  );
  assert(
    agendaInfo.overflowViolations.length === 0,
    `Card layout overflow detected: ${JSON.stringify(agendaInfo.overflowViolations)}`,
  );

  // Verify pinned header/footer layout when Agenda overflows the viewport (scrolls strictly inside .sns-body)
  const scrollPinCheck = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const root = document.querySelector('.sns-root');
    const viewContent = root.closest('.view-content');
    const body = root.querySelector('.sns-body');
    const header = root.querySelector('.sns-header');
    const footer = root.querySelector('.sns-footer');
    const headerBefore = header.getBoundingClientRect();
    const footerBefore = footer.getBoundingClientRect();
    const contentBefore = viewContent ? viewContent.getBoundingClientRect() : null;

    // Temporarily add 25 tasks so Agenda definitely overflows the desktop pane, then Undo all 25
    const addedCount = 25;
    for (let i = 1; i <= addedCount; i++) {
      await vm.appendThought('Scroll pin check ' + i, { target: 'now-after', afterTaskId: null });
    }
    await new Promise((r) => setTimeout(r, 80));

    const rootAfterAdd = document.querySelector('.sns-root');
    const bodyAfterAdd = rootAfterAdd.querySelector('.sns-body');
    const headerMid = rootAfterAdd.querySelector('.sns-header').getBoundingClientRect();
    const footerMid = rootAfterAdd.querySelector('.sns-footer').getBoundingClientRect();
    const contentMid = rootAfterAdd.closest('.view-content')?.getBoundingClientRect() ?? null;

    // Jump selection to the bottom item ('G') and move up/down
    rootAfterAdd.dispatchEvent(new KeyboardEvent('keydown', { key: 'G', bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));

    const headerAfterScroll = rootAfterAdd.querySelector('.sns-header').getBoundingClientRect();
    const footerAfterScroll = rootAfterAdd.querySelector('.sns-footer').getBoundingClientRect();
    const metrics = {
      bodyScrollHeight: bodyAfterAdd.scrollHeight,
      bodyClientHeight: bodyAfterAdd.clientHeight,
      bodyScrollTop: bodyAfterAdd.scrollTop,
      rootScrollTop: rootAfterAdd.scrollTop,
      viewContentScrollTop: viewContent ? viewContent.scrollTop : 0,
      headerTopShiftPx: Math.abs(headerAfterScroll.top - headerBefore.top),
      footerScrollTopShiftPx: Math.abs(footerAfterScroll.top - footerMid.top),
      footerBottomShiftPx: Math.abs(footerAfterScroll.bottom - footerBefore.bottom),
      footerMidBottomShiftPx: Math.abs(footerMid.bottom - footerBefore.bottom),
      headerMidTopShiftPx: Math.abs(headerMid.top - headerBefore.top),
      contentBeforeBottom: contentBefore?.bottom ?? null,
      contentMidBottom: contentMid?.bottom ?? null,
      footerBefore: { top: footerBefore.top, bottom: footerBefore.bottom, height: footerBefore.height },
      footerMid: { top: footerMid.top, bottom: footerMid.bottom, height: footerMid.height },
      footerAfterScroll: { top: footerAfterScroll.top, bottom: footerAfterScroll.bottom, height: footerAfterScroll.height },
    };

    for (let i = 0; i < addedCount; i++) {
      await vm.undo();
    }
    await new Promise((r) => setTimeout(r, 80));
    return JSON.stringify(metrics);
  `);
  assert(
    scrollPinCheck.bodyScrollHeight > scrollPinCheck.bodyClientHeight &&
      scrollPinCheck.bodyScrollTop > 0 &&
      scrollPinCheck.rootScrollTop === 0 &&
      scrollPinCheck.viewContentScrollTop === 0 &&
      scrollPinCheck.headerTopShiftPx <= 1.5 &&
      scrollPinCheck.footerScrollTopShiftPx <= 1.5 &&
      scrollPinCheck.footerMidBottomShiftPx <= 1.5 &&
      scrollPinCheck.footerBottomShiftPx <= 1.5,
    `Pinned header/footer degraded when scrolling overflowing Agenda: ${JSON.stringify(scrollPinCheck)}`,
  );
  pass(
    '6. Live Electron CSS & layout invariants',
    `transparent title button, 0 card overflows, pinned header/footer on overflow scroll (body.scrollTop=${Math.round(scrollPinCheck.bodyScrollTop)}px)`,
  );

  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'live-03-agenda.png')}`]);
  }

  // 7. External edit via Obsidian CLI `property:set` -> VaultSyncController live reload
  obs(['property:set', `path=${agendaInfo.stonePath}`, 'name=duration', 'value=45', 'type=number']);
  await sleep(500);

  const afterExternalSync = evalObs(`
    const root = document.querySelector('.sns-root');
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const cards = [...root.querySelectorAll('.sns-slot-card')];
    return JSON.stringify({
      warnings: plugin.controller.viewModel.getSnapshot().warnings,
      stoneDuration: cards[2]?.querySelector('[data-role="slot-duration"]')?.textContent ?? '',
    });
  `);

  assert(
    afterExternalSync.warnings.length === 0,
    `Unexpected parse warnings after property:set: ${JSON.stringify(afterExternalSync.warnings)}`,
  );
  assert(
    afterExternalSync.stoneDuration === '45m',
    `Expected Stone duration to live-update to "45m" via VaultSyncController, got "${afterExternalSync.stoneDuration}"`,
  );
  pass('7. External Obsidian CLI property:set → live VaultSync', 'Stone updated 30m → 45m with 0 warnings');

  // Verify contextual quick-add ('a') in Agenda inserts directly below selected task, then undo cleanly
  const agendaQuickAdd = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }));
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    const appendInput = document.querySelector('.sns-root [data-role="append-input"]');
    if (!appendInput) throw new Error('Quick-add input did not open in Agenda');
    const primaryBtn = document.querySelector('.sns-root [data-action="triage-append"]');
    const primaryBg = primaryBtn ? getComputedStyle(primaryBtn).backgroundColor : '';
    appendInput.value = 'Below first task check';
    appendInput.dispatchEvent(new Event('input', { bubbles: true }));
    appendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const titles = plugin.controller.engine.state.nowOrder.map((id) => plugin.controller.engine.state.tasks[id]?.title);
    // Wait a moment for Obsidian's background MetadataCache file-indexing queue to settle before Undo deletes the newly created .md file
    await new Promise((r) => setTimeout(r, 120));
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 160));
    return JSON.stringify({ titles, primaryBg });
  `);
  assert(
    agendaQuickAdd.titles[1] === 'Below first task check' &&
      agendaQuickAdd.primaryBg &&
      agendaQuickAdd.primaryBg !== 'rgba(0, 0, 0, 0)',
    `Contextual quick-add in Agenda or primary button styling failed: ${JSON.stringify(agendaQuickAdd)}`,
  );

  // Verify 069 checkbox-wikilink + title matching in Sub-Agenda & 070 live IANA timezone switching
  const subAgendaAndTzCheck = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const firstId = vm.engine.state.nowOrder[0];
    const laterTitle = vm.engine.state.tasks[vm.engine.state.laterOrder[1]]?.title ?? 'Read architecture essay';
    await vm.updateTaskBody(firstId, '# Review release notes\\n\\n- [ ] [[' + laterTitle + ']]\\n');
    await new Promise((r) => setTimeout(r, 80));

    const openSubBtn = document.querySelector('.sns-root [data-action="open-sub-agenda"][data-task-id="' + firstId + '"]');
    if (!openSubBtn) throw new Error('Missing open-sub-agenda button');
    openSubBtn.click();
    await new Promise((r) => setTimeout(r, 80));

    const subTitles = [...document.querySelectorAll('.sns-root .sns-slot-title')].map((el) => el.textContent);
    const laterChildId = vm.engine.state.laterOrder[1];
    await vm.setTaskStatus(laterChildId, 'done');
    await new Promise((r) => setTimeout(r, 60));
    const syncedParentBody = vm.engine.state.tasks[firstId]?.body ?? '';
    await vm.undo(); // undo setTaskStatus
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('.sns-root [data-action="sub-agenda-back"]')?.click();
    await new Promise((r) => setTimeout(r, 80));
    await vm.undo(); // restore firstId body
    await new Promise((r) => setTimeout(r, 80));

    const prevTz = plugin.controller.settings.timeZone;
    await plugin.controller.updateSettings({ timeZone: 'Asia/Tokyo' });
    await new Promise((r) => setTimeout(r, 80));
    const tokyoClock = document.querySelector('.sns-root [data-role="clock"]')?.textContent ?? '';
    const expectedTokyo = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tokyo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(vm.getNow());
    await plugin.controller.updateSettings({ timeZone: prevTz });
    await new Promise((r) => setTimeout(r, 80));

    return JSON.stringify({ laterTitle, subTitles, syncedParentBody, tokyoClock, expectedTokyo });
  `);
  assert(
    subAgendaAndTzCheck.subTitles.includes(subAgendaAndTzCheck.laterTitle) &&
      subAgendaAndTzCheck.syncedParentBody.includes('- [x] [[' + subAgendaAndTzCheck.laterTitle + ']]') &&
      subAgendaAndTzCheck.tokyoClock === subAgendaAndTzCheck.expectedTokyo,
    `069/073 Sub-Agenda checkbox/title match or 070 IANA timezone check failed: ${JSON.stringify(subAgendaAndTzCheck)}`,
  );

  // 8. 1-Click Ghost Materialization in real DOM + Undo deletes .md file and restores Ghost
  const ghostFlow = evalObs(`
    const ghostCard = document.querySelector('.sns-root [data-slot-kind="ghost"]');
    if (!ghostCard) throw new Error('Ghost card missing');
    ghostCard.click();
    await new Promise((r) => setTimeout(r, 80));

    const ghostInput = document.querySelector('.sns-root [data-role="ghost-input"]');
    if (!ghostInput) throw new Error('Ghost inline input did not open');
    ghostInput.value = 'Quick inbox sweep';
    ghostInput.dispatchEvent(new Event('input', { bubbles: true }));
    ghostInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));

    const root = document.querySelector('.sns-root');
    const ghostsAfterMaterialize = root.querySelectorAll('[data-slot-kind="ghost"]').length;
    const titlesAfterMaterialize = [...root.querySelectorAll('.sns-slot-title')].map((el) => el.textContent);
    return JSON.stringify({ ghostsAfterMaterialize, titlesAfterMaterialize });
  `);

  assert(ghostFlow.ghostsAfterMaterialize === 0, 'Expected Ghost to disappear after materialization');
  assert(
    ghostFlow.titlesAfterMaterialize.includes('Quick inbox sweep'),
    `Expected materialized task in Agenda DOM, got ${JSON.stringify(ghostFlow.titlesAfterMaterialize)}`,
  );

  const filesAfterMaterialize = obs(['files', `folder=${tempFolder}`, 'ext=md'])
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((f) => Boolean(f) && !f.endsWith('stream-and-stones.md'));
  assert(filesAfterMaterialize.length === 6, `Expected 6 .md files after Ghost materialization, got ${filesAfterMaterialize.length}`);

  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'live-04-ghost-materialized.png')}`]);
  }

  // Click Undo -> removes materialized .md file & restores Ghost!
  const afterUndo = evalObs(`
    document.querySelector('.sns-root [data-action="undo"]').click();
    await new Promise((r) => setTimeout(r, 150));
    return JSON.stringify({
      ghostsAfterUndo: document.querySelectorAll('.sns-root [data-slot-kind="ghost"]').length,
    });
  `);
  assert(afterUndo.ghostsAfterUndo === 1, `Expected Ghost to return after Undo, got ${afterUndo.ghostsAfterUndo}`);

  const filesAfterUndo = obs(['files', `folder=${tempFolder}`, 'ext=md'])
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((f) => Boolean(f) && !f.endsWith('stream-and-stones.md'));
  assert(filesAfterUndo.length === 5, `Expected 5 .md files after Undo, got ${filesAfterUndo.length}`);
  pass('8. 1-Click Ghost materialization + Undo sync', '5 → 6 → 5 flat .md files, Ghost restored');

  // 9. Verify 122–133 features live: completedAt pinning, Hide Done (H), agenda-history.md,
  //    Arrange Mode (M), Grouping/Elevation/Ungrouping, Replace/Append destructive styling +
  //    timestamped snapshot (agenda-YYYY-MM-DD-HH-mm-ss.md), Vault-scoped external Quick-Add, and HU/DE locales
  const decFeaturesCheck = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const prevRecordHistory = plugin.controller.settings.recordAgendaHistory;
    const prevLocale = plugin.controller.settings.locale;
    const prevQuickAddScope = plugin.controller.settings.quickAddScope;
    const prevQuickAddFolders = [...(plugin.controller.settings.quickAddFolders ?? [])];

    try {
      // 9a. completedAt pinning (123), Hide Done (H, 129), and agenda-history.md audit log (129)
      await plugin.controller.updateSettings({ recordAgendaHistory: true });
      await new Promise((r) => setTimeout(r, 80));
      const firstId = vm.engine.state.nowOrder[0];
      await vm.setTaskStatus(firstId, 'done');
      await new Promise((r) => setTimeout(r, 120));
      const doneTask = vm.engine.state.tasks[firstId];
      const hasCompletedAt = typeof doneTask?.completedAt === 'string' && doneTask.completedAt.length >= 16;

      document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'H', bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      const hiddenDoneCount = vm.getSnapshot().hiddenDoneCount;
      const doneCardsWhenHidden = document.querySelectorAll('.sns-root .sns-slot-card[data-status="done"]').length;
      document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'H', bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      const doneCardsWhenShown = document.querySelectorAll('.sns-root .sns-slot-card[data-status="done"]').length;

      const historyPath = ${JSON.stringify(`${tempFolder}/agenda-history.md`)};
      const historyFile = app.vault.getAbstractFileByPath(historyPath);
      const historyContent = historyFile ? await app.vault.read(historyFile) : '';
      await vm.undo();
      await new Promise((r) => setTimeout(r, 80));

      // 9b. Arrange Mode (M, 130) + Multi-select, Group into new 0m Sub-Agenda, Elevate, Ungroup (133)
      document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'M', bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      const arrangeHandleCount = document.querySelectorAll('.sns-root [data-role="drag-handle"]').length;
      const markBtnCount = document.querySelectorAll('.sns-root [data-role="mark-toggle"]').length;
      const liquidIds = vm.engine.state.nowOrder.filter((id) => {
        const t = vm.engine.state.tasks[id];
        return t && !t.anchored && t.status === 'todo';
      });
      const groupTargetIds = liquidIds.slice(0, 2);
      const groupRes = await vm.groupTasksIntoNewParent(groupTargetIds, 'Live Grouped Wrapper');
      await new Promise((r) => setTimeout(r, 100));
      const wrapperId = groupRes?.parentTaskId;
      const wrapperNode = wrapperId ? vm.engine.state.tasks[wrapperId] : null;
      const wrapperBadge = wrapperId
        ? document.querySelector('.sns-root .sns-slot-card[data-task-id="' + wrapperId + '"] [data-role="slot-duration"]')?.textContent ?? ''
        : '';
      await vm.openSubAgenda(wrapperId);
      await new Promise((r) => setTimeout(r, 80));
      const subChildCountBeforeElevate = vm.getSnapshot().timeline.filter((s) => s.kind === 'task').length;
      await vm.elevateTasksUpOneLevel([groupTargetIds[0]]);
      await new Promise((r) => setTimeout(r, 100));
      const subChildCountAfterElevate = vm.getSnapshot().timeline.filter((s) => s.kind === 'task').length;
      vm.closeSubAgenda();
      await new Promise((r) => setTimeout(r, 80));
      await vm.ungroupParentTask(wrapperId);
      await new Promise((r) => setTimeout(r, 140));
      // Undo ungroup, elevate, and groupTasksIntoNewParent so workspace returns to baseline
      await vm.undo();
      await vm.undo();
      await new Promise((r) => setTimeout(r, 140));
      await vm.undo();
      await new Promise((r) => setTimeout(r, 140));
      if (vm.getSnapshot().arrangeMode) {
        vm.toggleArrangeMode();
        await new Promise((r) => setTimeout(r, 60));
      }

      // 9c. Replace/Append prompt destructive styling (122) + second-precision snapshot (131)
      await vm.submitDumpLine('Temporary triage replace check');
      await vm.setPhase('triage');
      await vm.acceptAllTriage();
      await new Promise((r) => setTimeout(r, 100));
      const destructiveBtn = document.querySelector('.sns-root [data-action="triage-prompt-replace"]');
      const destructiveColor = destructiveBtn ? getComputedStyle(destructiveBtn).color : '';
      const neutralBtn = document.querySelector('.sns-root [data-action="undo"]');
      const neutralColor = neutralBtn ? getComputedStyle(neutralBtn).color : '';
      await vm.commitTriageChoice('replace');
      await new Promise((r) => setTimeout(r, 180));
      const snapshotFiles = app.vault
        .getFiles()
        .map((f) => f.path)
        .filter((p) => p.startsWith(${JSON.stringify(`${tempFolder}/agenda-`)}) && /agenda-\\d{4}-\\d{2}-\\d{2}-\\d{2}-\\d{2}-\\d{2}\\.md$/.test(p));
      // Restore previous agenda via Undo (replace + submitDumpLine)
      await vm.undo();
      await new Promise((r) => setTimeout(r, 140));
      await vm.undo();
      await new Promise((r) => setTimeout(r, 140));

      // 9d. Vault-scoped read-only external Quick-Add (126)
      const extFolder = ${JSON.stringify(`${tempFolder}/_ext`)};
      const extPath = extFolder + '/Readonly Reference.md';
      const extRaw = '# Readonly Reference\\n\\nUntouched body text.\\n';
      await app.vault.adapter.mkdir(extFolder).catch(() => {});
      await app.vault.create(extPath, extRaw);
      await new Promise((r) => setTimeout(r, 80));
      await plugin.controller.updateSettings({
        quickAddScope: 'folders',
        quickAddFolders: [extFolder],
      });
      const extAdded = await vm.addExternalNote(extPath, 'Readonly Reference', { target: 'now-after', afterTaskId: null });
      await new Promise((r) => setTimeout(r, 100));
      const extFileAfter = await app.vault.adapter.read(extPath);
      const metaPath = ${JSON.stringify(`${tempFolder}/stream-and-stones.md`)};
      await vm.flush();
      const metaText = await app.vault.adapter.read(metaPath);
      await vm.undo();
      await new Promise((r) => setTimeout(r, 80));

      // 9e. Live HU & DE locale switching (127)
      await plugin.controller.updateSettings({ locale: 'hu' });
      await new Promise((r) => setTimeout(r, 80));
      const huTabs = [...document.querySelectorAll('.sns-root .sns-tab')].map((el) => el.textContent);
      await plugin.controller.updateSettings({ locale: 'de' });
      await new Promise((r) => setTimeout(r, 80));
      const deTabs = [...document.querySelectorAll('.sns-root .sns-tab')].map((el) => el.textContent);

      return JSON.stringify({
        hasCompletedAt,
        hiddenDoneCount,
        doneCardsWhenHidden,
        doneCardsWhenShown,
        historyLogged: historyContent.includes('done'),
        arrangeHandleCount,
        markBtnCount,
        wrapperOwnDuration: wrapperNode?.duration ?? -1,
        wrapperBadge,
        subChildCountBeforeElevate,
        subChildCountAfterElevate,
        destructiveColor,
        neutralColor,
        snapshotCount: snapshotFiles.length,
        extAddedReadOnly: Boolean(extAdded?.readOnly),
        extFileUntouched: extFileAfter === extRaw,
        metaHasExternalSection: metaText.includes('## External'),
        huTabs,
        deTabs,
      });
    } finally {
      await plugin.controller.updateSettings({
        recordAgendaHistory: prevRecordHistory,
        locale: prevLocale,
        quickAddScope: prevQuickAddScope,
        quickAddFolders: prevQuickAddFolders,
      });
      await new Promise((r) => setTimeout(r, 80));
    }
  `);
  assert(
    decFeaturesCheck.hasCompletedAt &&
      decFeaturesCheck.hiddenDoneCount === 1 &&
      decFeaturesCheck.doneCardsWhenHidden === 0 &&
      decFeaturesCheck.doneCardsWhenShown === 1 &&
      decFeaturesCheck.historyLogged &&
      decFeaturesCheck.arrangeHandleCount >= 2 &&
      decFeaturesCheck.markBtnCount >= 2 &&
      decFeaturesCheck.wrapperOwnDuration === 0 &&
      /\(\d+ links?\)$/.test(decFeaturesCheck.wrapperBadge) &&
      !decFeaturesCheck.wrapperBadge.includes('0m +') &&
      decFeaturesCheck.subChildCountBeforeElevate === 2 &&
      decFeaturesCheck.subChildCountAfterElevate === 1 &&
      decFeaturesCheck.destructiveColor &&
      decFeaturesCheck.destructiveColor !== decFeaturesCheck.neutralColor &&
      decFeaturesCheck.snapshotCount >= 1 &&
      decFeaturesCheck.extAddedReadOnly &&
      decFeaturesCheck.extFileUntouched &&
      decFeaturesCheck.metaHasExternalSection &&
      decFeaturesCheck.huTabs.some((t) => t.includes('Napirend')) &&
      decFeaturesCheck.deTabs.some((t) => t.includes('Sammeln')),
    `122–133 live Desktop feature check failed: ${JSON.stringify(decFeaturesCheck)}`,
  );
  pass(
    '9. Arrange, Grouping/Elevate, Hide Done/History, Replace Snapshot, External Quick-Add & HU/DE Locales',
    `handles=${decFeaturesCheck.arrangeHandleCount}, 0m-group+elevate OK, snapshots=${decFeaturesCheck.snapshotCount}, extReadOnly=true, hu/de OK`,
  );

  // 10. Read-Only Task Inspector (`i`) + Timed `Sub-Agenda preview:` + In-Place Selection (173/174)
  const inspectorCheck = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    await vm.setPhase('agenda');
    await new Promise((r) => setTimeout(r, 80));
    const closedByDefault = document.querySelectorAll('.sns-root [data-role="task-inspector"]').length;

    const liquidIds = vm.engine.state.nowOrder.filter((id) => {
      const t = vm.engine.state.tasks[id];
      return t && !t.anchored && t.status === 'todo';
    });
    const childIds = liquidIds.slice(0, 2);
    const grouped = await vm.groupTasksIntoNewParent(childIds, 'Live Inspector Parent');
    await new Promise((r) => setTimeout(r, 100));
    const parentId = grouped?.parentTaskId;
    await vm.setTaskStatus(childIds[0], 'done');
    await new Promise((r) => setTimeout(r, 100));
    await vm.flush();
    await new Promise((r) => setTimeout(r, 80));

    // Select the parent card and record pre-inspect vault files & nowOrder
    const parentCard = document.querySelector('.sns-root .sns-slot-card[data-task-id="' + parentId + '"]');
    parentCard?.click();
    await new Promise((r) => setTimeout(r, 60));
    const filesBefore = app.vault.getFiles().filter((f) => f.path.startsWith(${JSON.stringify(`${tempFolder}/`)})).length;
    const nowOrderBefore = [...vm.engine.state.nowOrder];

    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));

    const inspector = document.querySelector('.sns-root [data-role="task-inspector"]');
    const footer = document.querySelector('.sns-root .sns-footer');
    const iRect = inspector?.getBoundingClientRect();
    const fRect = footer?.getBoundingClientRect();
    const titleText = inspector?.querySelector('[data-role="inspector-title"]')?.textContent ?? '';
    const previewText = inspector?.querySelector('[data-role="sub-agenda-preview"]')?.textContent ?? '';
    const filesAfter = app.vault.getFiles().filter((f) => f.path.startsWith(${JSON.stringify(`${tempFolder}/`)})).length;
    const nowOrderAfter = [...vm.engine.state.nowOrder];

    // Hide Done (H) hides the done subtask inside Sub-Agenda preview too
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'H', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const previewHideDone =
      document.querySelector('.sns-root [data-role="sub-agenda-preview"]')?.textContent ?? '';
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'H', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));

    // Selection (j) updates Inspector strictly in-place without tearing down .sns-body
    const bodyBeforeMove = document.querySelector('.sns-root .sns-body');
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const sameBodyAfterMove = document.querySelector('.sns-root .sns-body') === bodyBeforeMove;
    const titleAfterMove =
      document.querySelector('.sns-root [data-role="inspector-title"]')?.textContent ?? '';

    // Escape closes Inspector without leaving Agenda
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const closedAfterEsc = document.querySelectorAll('.sns-root [data-role="task-inspector"]').length;
    const phaseAfterEsc = vm.getSnapshot().phase;

    // Undo setTaskStatus + groupTasksIntoNewParent to restore clean baseline
    await vm.undo();
    await new Promise((r) => setTimeout(r, 120));
    await vm.undo();
    await new Promise((r) => setTimeout(r, 140));

    return JSON.stringify({
      closedByDefault,
      hasInspector: Boolean(inspector),
      aboveFooter: Boolean(iRect && fRect && iRect.bottom <= fRect.top + 2),
      footerInViewport: Boolean(fRect && fRect.bottom <= window.innerHeight + 1),
      noHorizontalOverflow: Boolean(inspector && inspector.scrollWidth <= inspector.clientWidth + 1),
      titleText,
      previewText,
      previewHideDone,
      zeroDiskWrites: filesAfter === filesBefore && JSON.stringify(nowOrderAfter) === JSON.stringify(nowOrderBefore),
      sameBodyAfterMove,
      titleChangedOnMove: titleAfterMove !== titleText && titleAfterMove.startsWith('Inspector — '),
      closedAfterEsc,
      phaseAfterEsc,
    });
  `);
  assert(
    inspectorCheck.closedByDefault === 0 &&
      inspectorCheck.hasInspector &&
      inspectorCheck.aboveFooter &&
      inspectorCheck.footerInViewport &&
      inspectorCheck.noHorizontalOverflow &&
      inspectorCheck.titleText.includes('Live Inspector Parent') &&
      inspectorCheck.previewText.includes('Sub-Agenda preview:') &&
      inspectorCheck.previewText.includes('✓') &&
      inspectorCheck.previewHideDone.includes('Sub-Agenda preview:') &&
      !inspectorCheck.previewHideDone.includes('✓') &&
      inspectorCheck.zeroDiskWrites &&
      inspectorCheck.sameBodyAfterMove &&
      inspectorCheck.titleChangedOnMove &&
      inspectorCheck.closedAfterEsc === 0 &&
      inspectorCheck.phaseAfterEsc === 'agenda',
    `Live Desktop Task Inspector check failed: ${JSON.stringify(inspectorCheck)}`,
  );
  pass(
    '10. Read-Only Task Inspector (i) & Timed Sub-Agenda Preview',
    'in-place j/k update (same .sns-body), Hide Done sync, zero disk writes, Esc dismissal OK',
  );

  // 11. Verify zero runtime errors in Obsidian console
  const errorsOut = obs(['dev:errors']);
  const unexpectedErrors = errorsOut
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.includes('No errors captured') &&
        !(
          l.includes(`Failed to index file: ${tempFolder}/`) &&
          l.includes('Cannot index file, since it has no Obsidian file metadata.')
        ),
    );
  assert(
    unexpectedErrors.length === 0,
    `Obsidian runtime errors captured:\n${unexpectedErrors.join('\n')}`,
  );
  pass('11. Zero Obsidian runtime errors', 'dev:errors clean');

  process.stdout.write('\nALL 11/11 LIVE OBSIDIAN CLI VERIFICATION CHECKS PASSED!\n');
} finally {
  clearDesktopViewport();
  // Always restore user settings (with retries), detach temporary test tab, and delete isolated temp folder
  if (previousSettings) {
    restoreRealSettingsLive();
  }
  try {
    evalObs(`
      if (${JSON.stringify(openedTestLeaf)}) {
        for (const leaf of app.workspace.getLeavesOfType('stream-and-stones-view')) {
          leaf.detach();
        }
      }
      for (const f of app.vault.getFiles()) {
        if (f.path === ${JSON.stringify(tempFolder)} || f.path.startsWith(${JSON.stringify(`${tempFolder}/`)})) {
          await app.vault.delete(f).catch(() => {});
        }
      }
      await app.vault.adapter.rmdir?.(${JSON.stringify(tempFolder)}, true).catch(() => {});
    `);
  } catch {
    // Best-effort cleanup
  }
  await rm(tempFolderAbs, { recursive: true, force: true });
  // Final on-disk verification: never leave data.json pointing at a temporary _sns-* folder
  if (settingsGuard.finish()) {
    process.stdout.write('Restored data.json tasksFolder from on-disk settings snapshot.\n');
    try {
      obs(['plugin:reload', `id=${PLUGIN_ID}`]);
    } catch {}
  }
}
