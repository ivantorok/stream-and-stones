#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createE2eSettingsGuard,
  restoreLivePluginSettings,
  sanitizeE2eSettings,
  sleepSync,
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
          'Usage: node scripts/verify-obsidian-mobile.mjs [options]',
          '',
          'Runs a full end-to-end Obsidian Mobile verification & performance evaluation inside',
          'the real Obsidian runtime using native Mobile Emulation (obsidian dev:mobile on)',
          'combined with Chrome DevTools Protocol (obsidian dev:cdp) touch physics, phone',
          'viewports (390x844, 360x640, 390x440 IME), 4x CPU throttling, and simulated',
          'Capacitor flash-storage latency.',
          '',
          'Options:',
          '  --vault <name>         Target Obsidian vault name (default: active vault)',
          '  --screenshots <dir>    Capture real Obsidian Mobile PNG screenshots',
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

function cdp(method, params) {
  const args = ['dev:cdp', `method=${method}`];
  if (params !== undefined) {
    args.push(`params=${JSON.stringify(params)}`);
  }
  const raw = obs(args);
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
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

async function setPhoneViewport(width, height, deviceScaleFactor = 3, enableTouch = false) {
  cdp('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor,
    mobile: true,
  });
  if (enableTouch) {
    cdp('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 5,
      configuration: 'mobile',
    });
  }
  evalObs(`window.dispatchEvent(new Event('resize')); return true;`);
  await sleep(120);
}

async function dispatchTouchSwipe(startX, startY, endX, endY, steps = 2) {
  const inProcess = evalObs(`
    try {
      const wc = require('electron').remote?.getCurrentWebContents?.();
      if (!wc || !wc.debugger || !wc.debugger.isAttached()) return false;
      let zoom = 1;
      try {
        const rawZoom = require('electron').webFrame?.getZoomFactor?.();
        if (typeof rawZoom === 'number' && rawZoom > 0.2 && rawZoom < 5) zoom = rawZoom;
      } catch {}
      const toCdp = (v) => Math.round(v / zoom);
      await wc.debugger.sendCommand('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: toCdp(${startX}), y: toCdp(${startY}), id: 0 }],
      });
      const steps = ${steps};
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const x = toCdp(${startX} + (${endX} - ${startX}) * t);
        const y = toCdp(${startY} + (${endY} - ${startY}) * t);
        await wc.debugger.sendCommand('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y, id: 0 }],
        });
        await new Promise((r) => setTimeout(r, 16));
      }
      await wc.debugger.sendCommand('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
      return true;
    } catch {
      return false;
    }
  `);

  if (!inProcess) {
    let zoom = 1;
    try {
      const rawZoom = evalObs(
        `return (() => { try { return require('electron').webFrame.getZoomFactor(); } catch { return 1; } })()`,
      );
      if (typeof rawZoom === 'number' && rawZoom > 0.2 && rawZoom < 5) {
        zoom = rawZoom;
      }
    } catch {
      zoom = 1;
    }
    const toCdp = (v) => Math.round(v / zoom);
    cdp('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: toCdp(startX), y: toCdp(startY), id: 0 }],
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = toCdp(startX + (endX - startX) * t);
      const y = toCdp(startY + (endY - startY) * t);
      cdp('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y, id: 0 }],
      });
    }
    cdp('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  }
  await sleep(150);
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
const tempFolder = `_sns-mob-e2e-${Date.now()}`;
const tempFolderAbs = resolve(vaultPath, tempFolder);

process.stdout.write(
  `\nRunning Live Obsidian Mobile Emulation + CDP Verification on Obsidian ${obsidianVersion} (vault: "${vaultName}", isolated folder: "${tempFolder}")\n\n`,
);

let previousSettings = null;
let mobileEmulationEnabled = false;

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
  if (mobileEmulationEnabled) {
    try {
      obs(['dev:mobile', 'off']);
      sleepSync(2000);
    } catch {}
  }
  if (previousSettings) {
    restoreRealSettingsLive();
  }
});

try {
  // 1. Attach debugger, verify commands including run-mobile-benchmark
  obs(['dev:debug', 'on']);
  obs(['dev:errors', 'clear']);

  const commands = obs(['commands', `filter=${PLUGIN_ID}`])
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const expectedCmd of [
    `${PLUGIN_ID}:open-stream-and-stones-view`,
    `${PLUGIN_ID}:open-brain-dump`,
    `${PLUGIN_ID}:open-triage`,
    `${PLUGIN_ID}:open-agenda`,
    `${PLUGIN_ID}:toggle-task-inspector`,
    `${PLUGIN_ID}:run-mobile-benchmark`,
  ]) {
    assert(commands.includes(expectedCmd), `Missing Obsidian command: ${expectedCmd}`);
  }
  pass('1. Plugin & Mobile Benchmark command registered', `${commands.length} commands`);

  // 2. Configure 390x844 phone metrics BEFORE enabling dev:mobile on so Obsidian boots into body.is-phone
  await setPhoneViewport(390, 844, 3, true);
  obs(['dev:mobile', 'on']);
  mobileEmulationEnabled = true;
  await sleep(2200);
  obs(['dev:errors', 'clear']);

  previousSettings = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    if (!plugin || !plugin.controller) throw new Error('Plugin controller missing after mobile reload');
    const prev = { ...plugin.controller.settings };
    for (const leaf of app.workspace.getLeavesOfType('stream-and-stones-view')) {
      leaf.detach();
    }
    await plugin.controller.updateSettings({
      tasksFolder: ${JSON.stringify(tempFolder)},
      exportFolder: ${JSON.stringify(tempFolder)},
    });
    return JSON.stringify(prev);
  `);

  obs(['command', `id=${PLUGIN_ID}:open-stream-and-stones-view`]);
  await sleep(350);

  const mobileEnv = evalObs(`
    const navbar = document.querySelector('.mobile-navbar');
    return JSON.stringify({
      isMobile: Boolean(app.isMobile),
      hasIsMobileClass: document.body.classList.contains('is-mobile'),
      hasIsPhoneClass: document.body.classList.contains('is-phone'),
      hoverNoneCoarse: window.matchMedia('(hover: none) and (pointer: coarse)').matches,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      hasMobileNavbar: Boolean(navbar && navbar.getBoundingClientRect().height > 0),
    });
  `);
  assert(
    mobileEnv.isMobile &&
      mobileEnv.hasIsMobileClass &&
      mobileEnv.hasIsPhoneClass &&
      mobileEnv.hoverNoneCoarse &&
      mobileEnv.hasMobileNavbar,
    `Obsidian mobile phone environment did not activate properly: ${JSON.stringify(mobileEnv)}`,
  );
  pass(
    '2. Real Obsidian Mobile Phone mode active',
    `app.isMobile=true, body.is-phone=true, 390x844 @ 3x DPR, coarse touch & .mobile-navbar active`,
  );

  // 3. Verify single-row compact header & zero .mobile-navbar occlusion across 390x844 and 360x640 compact phone
  const measurePhoneChrome = (label) =>
    evalObs(`
      const root = document.querySelector('.sns-root');
      const header = root?.querySelector('.sns-header');
      const body = root?.querySelector('.sns-body');
      const footer = root?.querySelector('.sns-footer');
      const navbar = document.querySelector('.mobile-navbar');
      const hRect = header?.getBoundingClientRect();
      const bRect = body?.getBoundingClientRect();
      const fRect = footer?.getBoundingClientRect();
      const nRect = navbar?.getBoundingClientRect();
      const overlaps =
        fRect && nRect && nRect.height > 0
          ? !(fRect.bottom <= nRect.top + 1.5 || fRect.top >= nRect.bottom - 1.5)
          : false;
      const centerEl = fRect
        ? document.elementFromPoint(fRect.left + fRect.width / 2, fRect.top + fRect.height / 2)
        : null;
      const footerHitOk = Boolean(footer && centerEl && (footer === centerEl || footer.contains(centerEl)));
      return JSON.stringify({
        label: ${JSON.stringify(label)},
        headerHeight: Math.round(hRect?.height ?? 0),
        bodyBottom: Math.round(bRect?.bottom ?? 0),
        footerTop: Math.round(fRect?.top ?? 0),
        footerBottom: Math.round(fRect?.bottom ?? 0),
        navbarTop: Math.round(nRect?.top ?? 0),
        navbarBottom: Math.round(nRect?.bottom ?? 0),
        overlaps,
        footerHitOk,
      });
    `);

  const chrome390 = measurePhoneChrome('390x844');
  assert(
    chrome390.headerHeight <= 48 && !chrome390.overlaps && chrome390.footerHitOk,
    `390x844 phone chrome layout failed: ${JSON.stringify(chrome390)}`,
  );

  await setPhoneViewport(360, 640, 3);
  const chrome360 = measurePhoneChrome('360x640');
  assert(
    chrome360.headerHeight <= 48 && !chrome360.overlaps && chrome360.footerHitOk,
    `360x640 compact phone chrome layout failed: ${JSON.stringify(chrome360)}`,
  );

  // Also verify Help overlay (?) at 360x800 @ 3x DPR (1080x2400 phone):
  // dialog bottom and last shortcut line must sit completely above .mobile-navbar with 0 occlusion
  await setPhoneViewport(360, 800, 3);
  const help360x800 = evalObs(`
    const helpBtn = document.querySelector('.sns-root [data-action="toggle-help"]');
    helpBtn?.click();
    const dialog = document.querySelector('.sns-root .sns-help-dialog');
    const navbar = document.querySelector('.mobile-navbar');
    if (!dialog || !navbar) throw new Error('Missing help dialog or mobile navbar');
    const rows = [...dialog.querySelectorAll('.sns-help-row')];
    const lastRow = rows[rows.length - 1];
    const dRect = dialog.getBoundingClientRect();
    const nRect = navbar.getBoundingClientRect();
    const lRect = lastRow.getBoundingClientRect();
    const hitEl = document.elementFromPoint(lRect.left + lRect.width / 2, lRect.top + lRect.height / 2);
    const lastLineHitOk = Boolean(lastRow && hitEl && (lastRow === hitEl || lastRow.contains(hitEl)));
    const metrics = {
      dialogBottom: Math.round(dRect.bottom),
      navbarTop: Math.round(nRect.top),
      lastRowBottom: Math.round(lRect.bottom),
      scrollHeight: dialog.scrollHeight,
      clientHeight: dialog.clientHeight,
      fitsWithoutScroll: dialog.scrollHeight <= dialog.clientHeight,
      dialogAboveNavbar: dRect.bottom <= nRect.top - 4,
      lastLineAboveNavbar: lRect.bottom <= nRect.top - 4,
      lastLineHitOk,
    };
    helpBtn?.click();
    return JSON.stringify(metrics);
  `);
  assert(
    help360x800.fitsWithoutScroll &&
      help360x800.dialogAboveNavbar &&
      help360x800.lastLineAboveNavbar &&
      help360x800.lastLineHitOk,
    `360x800 (1080x2400 @ 3x) Help overlay last-line visibility check failed: ${JSON.stringify(help360x800)}`,
  );

  pass(
    '3. Single-row header, Help dialog last-line clearance & zero .mobile-navbar occlusion (390x844, 360x800 & 360x640)',
    `390px: header=${chrome390.headerHeight}px | 360x800 Help: dialogBottom=${help360x800.dialogBottom}px <= navbarTop=${help360x800.navbarTop}px (fitsWithoutScroll=${help360x800.fitsWithoutScroll})`,
  );

  // 4. Virtual Keyboard (IME) viewport compression (390x440) during Phase 1 Brain Dump
  await setPhoneViewport(390, 440, 3);
  const imeDumpCheck = evalObs(`
    const root = document.querySelector('.sns-root');
    const initialInput = root?.querySelector('[data-role="dump-input"]');
    if (!initialInput) throw new Error('Missing dump-input');
    initialInput.focus();

    async function dumpLine(text) {
      const input = document.querySelector('.sns-root [data-role="dump-input"]');
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
    }

    await dumpLine('Review mobile layout metrics');
    await dumpLine('Team architecture sync');
    await dumpLine('Ship BRAT mobile release');
    await dumpLine('Audit touch swipe physics');
    await dumpLine('Profile flash storage I/O');

    const inputAfter = document.querySelector('.sns-root [data-role="dump-input"]');
    const iRect = inputAfter.getBoundingClientRect();
    const fRect = document.querySelector('.sns-root .sns-footer').getBoundingClientRect();
    const hRect = document.querySelector('.sns-root .sns-header').getBoundingClientRect();
    const queueText = document.querySelector('.sns-root [data-role="dump-queue-count"]')?.textContent ?? '';
    return JSON.stringify({
      sameNode: inputAfter === initialInput,
      queueText,
      inputTop: Math.round(iRect.top),
      inputBottom: Math.round(iRect.bottom),
      headerBottom: Math.round(hRect.bottom),
      footerTop: Math.round(fRect.top),
      visibleAboveKeyboard: iRect.top >= hRect.bottom - 2 && iRect.bottom <= fRect.top + 2,
    });
  `);
  assert(
    imeDumpCheck.sameNode &&
      imeDumpCheck.queueText.includes('5') &&
      imeDumpCheck.visibleAboveKeyboard,
    `Virtual keyboard (390x440) Brain Dump visibility check failed: ${JSON.stringify(imeDumpCheck)}`,
  );
  pass(
    '4. Virtual keyboard (390x440 IME) Brain Dump ergonomics',
    `input (${imeDumpCheck.inputTop}..${imeDumpCheck.inputBottom}px) stays visible between header (${imeDumpCheck.headerBottom}px) and footer (${imeDumpCheck.footerTop}px)`,
  );

  await setPhoneViewport(390, 844, 3);
  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'mobile-01-brain-dump.png')}`]);
  }

  // 5. Phase 2 Triage via real CDP Input.dispatchTouchEvent (Edge guard, Vertical scroll lock, Right/Left swipes)
  const triageCardCenter = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    await plugin.controller.viewModel.finishDump();
    await new Promise((r) => setTimeout(r, 120));
    const card = document.querySelector('.sns-root [data-role="triage-card"]');
    if (!card) throw new Error('Missing triage card');
    const r = card.getBoundingClientRect();
    return JSON.stringify({
      cx: Math.round(r.left + r.width / 2),
      cy: Math.round(r.top + r.height / 2),
      triageCount: plugin.controller.viewModel.getSnapshot().triageCount,
    });
  `);
  assert(triageCardCenter.triageCount === 5, `Expected 5 cards in Triage, got ${triageCardCenter.triageCount}`);

  // 5a. Edge-swipe starting at x=18 (inside card left=12px and within 24px touchEdgeGuardPx)
  //     must be blocked by touchEdgeGuardPx and NOT swipe the Triage card.
  await dispatchTouchSwipe(18, triageCardCenter.cy, 120, triageCardCenter.cy, 1);
  const countAfterEdgeSwipe = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    return plugin.controller.viewModel.getSnapshot().triageCount;
  `);
  assert(
    countAfterEdgeSwipe === 5,
    `Touch edge guard failed! Edge swipe at x=18 unexpectedly triaged card (remaining=${countAfterEdgeSwipe})`,
  );

  // 5b. Vertical touch drag (upward scroll gesture) must lock to vertical scroll and NOT swipe horizontally
  await dispatchTouchSwipe(
    triageCardCenter.cx,
    triageCardCenter.cy + 30,
    triageCardCenter.cx + 5,
    triageCardCenter.cy - 40,
    1,
  );
  const countAfterVerticalDrag = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    return plugin.controller.viewModel.getSnapshot().triageCount;
  `);
  assert(
    countAfterVerticalDrag === 5,
    `Vertical touch drag lock failed! Vertical drag triaged card (remaining=${countAfterVerticalDrag})`,
  );

  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'mobile-02-triage.png')}`]);
  }

  // 5b2. 068 Triage touch Quick-Add button (+ Add) -> creates thought as next card, then Undo cleanly
  const triageTouchAdd = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const addBtn = document.querySelector('.sns-root [data-action="triage-add"]');
    if (!addBtn) throw new Error('Missing 068 triage-add touch button');
    addBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    const appendInput = document.querySelector('.sns-root [data-role="append-input"]');
    if (!appendInput) throw new Error('triage-add did not open append-input');
    appendInput.value = 'Mobile triage touch add';
    appendInput.dispatchEvent(new Event('input', { bubbles: true }));
    appendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const countAfterAdd = plugin.controller.viewModel.getSnapshot().triageCount;
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 150));
    const countAfterUndo = plugin.controller.viewModel.getSnapshot().triageCount;
    return JSON.stringify({ countAfterAdd, countAfterUndo });
  `);
  assert(
    triageTouchAdd.countAfterAdd === 6 && triageTouchAdd.countAfterUndo === 5,
    `068 Triage touch Quick-Add failed: ${JSON.stringify(triageTouchAdd)}`,
  );

  // 5c. 3 real CDP touch swipes Right (Now) + 2 real CDP touch swipes Left (Later)
  for (let i = 0; i < 3; i++) {
    await dispatchTouchSwipe(110, triageCardCenter.cy, 290, triageCardCenter.cy, 2);
  }
  for (let i = 0; i < 2; i++) {
    await dispatchTouchSwipe(280, triageCardCenter.cy, 95, triageCardCenter.cy, 2);
  }

  const afterTouchTriage = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const state = plugin.controller.engine.state;
    return JSON.stringify({
      phase: state.phase,
      nowCount: state.nowOrder.length,
      laterCount: state.laterOrder.length,
      triageCount: state.triageQueue.length,
    });
  `);
  assert(
    afterTouchTriage.phase === 'agenda' &&
      afterTouchTriage.nowCount === 3 &&
      afterTouchTriage.laterCount === 2,
    `Real CDP touch swipe triage failed: ${JSON.stringify(afterTouchTriage)}`,
  );
  pass(
    '5. Real CDP Touch Triage (Edge-guard, Vertical lock, Right/Left swipes)',
    'Edge x=10 blocked, vertical drag ignored, 3 Right (Now) + 2 Left (Later) committed',
  );

  // 6. Phase 3 Agenda: Two-tap title open, single-row 9-button coarse-touch action strip dimensions (>=33x34px), and Sub-Agenda cursor restoration
  const agendaTouchAudit = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    await plugin.controller.updateSettings({
      mobile: {
        ...plugin.controller.settings.mobile,
        twoTapTitleOpen: true,
        tapTitleAction: 'open-sub-agenda',
      },
    });
    await new Promise((r) => setTimeout(r, 80));

    const root = document.querySelector('.sns-root');
    const cards = [...root.querySelectorAll('.sns-slot-card')];
    const secondCard = cards[1];
    const secondTaskId = secondCard.getAttribute('data-task-id');
    const secondTitleBtn = secondCard.querySelector('button.sns-slot-title');

    // Tap 1 on unselected card title -> selects card & reveals 2nd-row action strip without opening sub-agenda
    secondTitleBtn.click();
    await new Promise((r) => setTimeout(r, 60));

    const selectedCard = document.querySelector('.sns-root .sns-slot-card.is-selected');
    const selectedIdAfterTap1 = selectedCard?.getAttribute('data-task-id');
    const subParentAfterTap1 = plugin.controller.viewModel.activeSubAgendaParentId;

    const actionButtons = [...(selectedCard?.querySelectorAll('.sns-slot-actions button.sns-icon-btn') ?? [])];
    const actionButtonsCount = actionButtons.length;
    const taskMenuBtn = selectedCard?.querySelector('[data-action="task-menu"]');
    const hasTaskMenuBtn = Boolean(taskMenuBtn);
    const minBtnWidth = Math.min(...actionButtons.map((b) => Math.round(b.getBoundingClientRect().width)));
    const minBtnHeight = Math.min(...actionButtons.map((b) => Math.round(b.getBoundingClientRect().height)));
    const cardRect = selectedCard.getBoundingClientRect();
    const titleRect = selectedCard.querySelector('button.sns-slot-title').getBoundingClientRect();
    const actionsRect = selectedCard.querySelector('.sns-slot-actions').getBoundingClientRect();
    const actionsBelowTitle = actionsRect.top >= titleRect.bottom - 1;
    const actionsSingleRow = Math.round(actionsRect.height) <= 48;
    const overflows = actionButtons.filter((b) => {
      const r = b.getBoundingClientRect();
      return r.right > cardRect.right + 2 || r.left < cardRect.left - 2;
    }).length;

    // Tapping task-menu (···) opens Obsidian native Local Menu with clear actions (including 068 Add options)
    taskMenuBtn?.click();
    await new Promise((r) => setTimeout(r, 60));
    const menuEl = document.querySelector('.menu');
    const menuItems = [...(menuEl?.querySelectorAll('.menu-item') ?? [])];
    const renameItem = menuItems.find((el) => el.textContent?.includes('Rename'));
    const hasAddBelow = menuItems.some((el) => el.textContent?.includes('Add task below'));
    const hasAddSubtask = menuItems.some((el) => el.textContent?.includes('Add linked subtask'));
    const hasLocalMenu = Boolean(menuEl && renameItem && hasAddBelow && hasAddSubtask);

    // Clicking Rename… in Local Menu opens the full-width inline rename editor
    renameItem?.click();
    await new Promise((r) => setTimeout(r, 60));
    const renameInput = document.querySelector('.sns-root [data-role="rename-input"]');
    const renameInputWidth = Math.round(renameInput?.getBoundingClientRect().width ?? 0);
    document.querySelector('.sns-root [data-action="rename-cancel"]')?.click();
    await new Promise((r) => setTimeout(r, 60));

    // Re-query selectedCard after rename cancel re-render and tap title a 2nd time -> opens sub-agenda!
    const selectedAfterCancel = document.querySelector('.sns-root .sns-slot-card.is-selected');
    selectedAfterCancel.querySelector('button.sns-slot-title').click();
    await new Promise((r) => setTimeout(r, 80));
    const subParentAfterTap2 = plugin.controller.viewModel.activeSubAgendaParentId;
    const subBarHeight = Math.round(
      document.querySelector('.sns-root [data-role="sub-agenda-bar"]')?.getBoundingClientRect().height ?? 0,
    );

    // Tap "← Back" -> returns to root Agenda with cursor restored to secondTaskId!
    const backBtn = document.querySelector('.sns-root [data-action="sub-agenda-back"]');
    backBtn?.click();
    await new Promise((r) => setTimeout(r, 80));
    const restoredSelectedId = document.querySelector('.sns-root .sns-slot-card.is-selected')?.getAttribute('data-task-id');

    // Verify 068 Agenda bottom touch Quick-Add button (+ Quick-add task) and 069 checkbox/title sub-agenda resolution
    const agendaAddBtn = document.querySelector('.sns-root [data-action="agenda-quick-add"]');
    if (!agendaAddBtn) throw new Error('Missing 068 agenda-quick-add button');
    agendaAddBtn.click();
    await new Promise((r) => setTimeout(r, 60));
    const agendaAppendInput = document.querySelector('.sns-root [data-role="append-input"]');
    if (!agendaAppendInput) throw new Error('agenda-quick-add did not open append-input');
    agendaAppendInput.value = 'Mobile agenda touch add';
    agendaAppendInput.dispatchEvent(new Event('input', { bubbles: true }));
    agendaAppendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const agendaAddInserted = plugin.controller.engine.state.nowOrder.some(
      (id) => plugin.controller.engine.state.tasks[id]?.title === 'Mobile agenda touch add',
    );
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 150));

    const laterTitle =
      plugin.controller.engine.state.tasks[plugin.controller.engine.state.laterOrder[0]]?.title ?? '';
    await plugin.controller.viewModel.updateTaskBody(
      secondTaskId,
      '# ' + (plugin.controller.engine.state.tasks[secondTaskId]?.title ?? '') + '\\n\\n- [ ] [[' + laterTitle + ']]\\n',
    );
    await new Promise((r) => setTimeout(r, 80));
    const selForSub = document.querySelector('.sns-root .sns-slot-card[data-task-id="' + secondTaskId + '"]');
    if (!selForSub?.classList.contains('is-selected')) {
      selForSub?.querySelector('button.sns-slot-title')?.click();
      await new Promise((r) => setTimeout(r, 60));
    }
    const subMenuBtn = document.querySelector('.sns-root .sns-slot-card[data-task-id="' + secondTaskId + '"] [data-action="task-menu"]');
    subMenuBtn?.click();
    await new Promise((r) => setTimeout(r, 60));
    const openSubMenuItem = [...document.querySelectorAll('.menu .menu-item')].find((el) =>
      el.textContent?.includes('Open sub-agenda'),
    );
    openSubMenuItem?.click();
    for (let w = 0; w < 10 && document.querySelector('.suggestion-bg, .menu'); w++) {
      await new Promise((r) => setTimeout(r, 60));
    }
    const checkboxSubTitles = [...document.querySelectorAll('.sns-root .sns-slot-title')].map((el) => el.textContent);
    document.querySelector('.sns-root [data-action="sub-agenda-back"]')?.click();
    await new Promise((r) => setTimeout(r, 80));
    await plugin.controller.viewModel.undo(); // restore secondTaskId body
    await new Promise((r) => setTimeout(r, 80));

    const agendaSlotTimes = [...document.querySelectorAll('.sns-root [data-role="slot-time"]')].map(
      (el) => el.textContent ?? '',
    );

    // Verify selected long title wraps onto multiple lines on mobile without clipping or overlapping actions
    const longTask = await plugin.controller.viewModel.appendThought(
      'Jó lesz ma Ilkás meetingen részt venni és megbeszélni a heti terveket?',
      { target: 'now-after', afterTaskId: null },
    );
    await new Promise((r) => setTimeout(r, 80));
    // Unselect long card first by clicking first card
    document.querySelector('.sns-root .sns-slot-card')?.click();
    await new Promise((r) => setTimeout(r, 40));
    const longCardUnselected = document.querySelector(
      '.sns-root .sns-slot-card[data-task-id="' + longTask.id + '"] button.sns-slot-title',
    );
    const longUnselectedH = Math.round(longCardUnselected?.getBoundingClientRect().height ?? 0);
    const longUnselectedWs = longCardUnselected ? getComputedStyle(longCardUnselected).whiteSpace : '';
    // Tap once to select -> title wraps cleanly above action row
    longCardUnselected?.click();
    await new Promise((r) => setTimeout(r, 40));
    const longSelectedCard = document.querySelector(
      '.sns-root .sns-slot-card[data-task-id="' + longTask.id + '"]',
    );
    const longSelectedBtn = longSelectedCard?.querySelector('button.sns-slot-title');
    const longSelectedH = Math.round(longSelectedBtn?.getBoundingClientRect().height ?? 0);
    const longSelectedWs = longSelectedBtn ? getComputedStyle(longSelectedBtn).whiteSpace : '';
    const longActionsRect = longSelectedCard?.querySelector('.sns-slot-actions')?.getBoundingClientRect();
    const longTitleRect = longSelectedBtn?.getBoundingClientRect();
    const longActionsBelowTitle = Boolean(
      longActionsRect && longTitleRect && longActionsRect.top >= longTitleRect.bottom - 1,
    );

    // Defer to Later and verify mobile Later drawer selected title wrapping & bottom action row
    await plugin.controller.viewModel.deferToLater(longTask.id);
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('.sns-root [data-action="toggle-later"]')?.click();
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('.sns-root .sns-later-item')?.click();
    await new Promise((r) => setTimeout(r, 40));
    const laterLongRow = document.querySelector(
      '.sns-root .sns-later-item[data-task-id="' + longTask.id + '"]',
    );
    const laterLongUnselectedBtn = laterLongRow?.querySelector('button.sns-slot-title');
    const laterLongUnselectedWs = laterLongUnselectedBtn
      ? getComputedStyle(laterLongUnselectedBtn).whiteSpace
      : '';
    laterLongRow?.click();
    await new Promise((r) => setTimeout(r, 40));
    const laterLongSelectedRow = document.querySelector(
      '.sns-root .sns-later-item[data-task-id="' + longTask.id + '"]',
    );
    const laterLongSelectedBtn = laterLongSelectedRow?.querySelector('button.sns-slot-title');
    const laterLongSelectedWs = laterLongSelectedBtn
      ? getComputedStyle(laterLongSelectedBtn).whiteSpace
      : '';
    const laterLongSelectedH = Math.round(
      laterLongSelectedBtn?.getBoundingClientRect().height ?? 0,
    );
    const laterActionsRect = laterLongSelectedRow
      ?.querySelector('.sns-later-actions')
      ?.getBoundingClientRect();
    const laterTitleRect = laterLongSelectedBtn?.getBoundingClientRect();
    const laterActionsBelowTitle = Boolean(
      laterActionsRect && laterTitleRect && laterActionsRect.top >= laterTitleRect.bottom - 1,
    );
    document.querySelector('.sns-root [data-action="close-later"]')?.click();
    await new Promise((r) => setTimeout(r, 60));

    await plugin.controller.viewModel.undo(); // undo deferToLater
    await plugin.controller.viewModel.undo(); // undo appendThought
    await new Promise((r) => setTimeout(r, 100));

    const firstCard = document.querySelector('.sns-root .sns-slot-card');
    const firstRect = firstCard?.getBoundingClientRect();
    const firstTaskId = firstCard?.getAttribute('data-task-id');
    const firstCardCy = firstRect ? Math.round(firstRect.top + firstRect.height / 2) : 0;

    return JSON.stringify({
      secondTaskId,
      selectedIdAfterTap1,
      subParentAfterTap1,
      actionButtonsCount,
      hasTaskMenuBtn,
      hasLocalMenu,
      agendaAddInserted,
      checkboxSubMatched: checkboxSubTitles.includes(laterTitle),
      menuStillOpen: Boolean(document.querySelector('.suggestion-bg, .menu')),
      agendaSlotTimes,
      longUnselectedWs,
      longUnselectedH,
      longSelectedWs,
      longSelectedH,
      longActionsBelowTitle,
      laterLongUnselectedWs,
      laterLongSelectedWs,
      laterLongSelectedH,
      laterActionsBelowTitle,
      minBtnWidth,
      minBtnHeight,
      actionsBelowTitle,
      actionsSingleRow,
      overflows,
      renameInputWidth,
      subParentAfterTap2,
      subBarHeight,
      restoredSelectedId,
      firstTaskId,
      firstCardCy,
    });
  `);
  assert(
    agendaTouchAudit.selectedIdAfterTap1 === agendaTouchAudit.secondTaskId &&
      agendaTouchAudit.subParentAfterTap1 === null &&
      agendaTouchAudit.actionButtonsCount <= 5 &&
      agendaTouchAudit.hasTaskMenuBtn &&
      agendaTouchAudit.hasLocalMenu &&
      agendaTouchAudit.agendaAddInserted &&
      agendaTouchAudit.checkboxSubMatched &&
      !agendaTouchAudit.menuStillOpen &&
      agendaTouchAudit.agendaSlotTimes.length > 0 &&
      agendaTouchAudit.agendaSlotTimes.every((t) => /^\d{2}:\d{2}$/.test(t)) &&
      agendaTouchAudit.longUnselectedWs === 'nowrap' &&
      agendaTouchAudit.longSelectedWs === 'normal' &&
      agendaTouchAudit.longSelectedH > agendaTouchAudit.longUnselectedH + 10 &&
      agendaTouchAudit.longActionsBelowTitle &&
      agendaTouchAudit.laterLongUnselectedWs === 'nowrap' &&
      agendaTouchAudit.laterLongSelectedWs === 'normal' &&
      agendaTouchAudit.laterLongSelectedH > agendaTouchAudit.longUnselectedH + 10 &&
      agendaTouchAudit.laterActionsBelowTitle &&
      agendaTouchAudit.minBtnWidth >= 44 &&
      agendaTouchAudit.minBtnHeight >= 38 &&
      agendaTouchAudit.actionsBelowTitle &&
      agendaTouchAudit.actionsSingleRow &&
      agendaTouchAudit.overflows === 0 &&
      agendaTouchAudit.renameInputWidth >= 180 &&
      agendaTouchAudit.subParentAfterTap2 === agendaTouchAudit.secondTaskId &&
      agendaTouchAudit.subBarHeight > 0 &&
      agendaTouchAudit.subBarHeight <= 44 &&
      agendaTouchAudit.restoredSelectedId === agendaTouchAudit.secondTaskId,
    `Mobile Agenda two-tap & touch action strip audit failed: ${JSON.stringify(agendaTouchAudit)}`,
  );

  // Test Agenda Card Touch Swipe Right (default: 'done')
  // The CDP harness can take >400ms between touch events; disable long-press so the swipe is not pre-empted.
  const prevLongPress = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const prev = plugin.controller.settings.mobile.agendaLongPressAction;
    await plugin.controller.updateSettings({
      mobile: { ...plugin.controller.settings.mobile, agendaLongPressAction: 'none' },
    });
    await new Promise((r) => setTimeout(r, 80));
    return JSON.stringify(prev);
  `);
  await dispatchTouchSwipe(110, agendaTouchAudit.firstCardCy, 300, agendaTouchAudit.firstCardCy, 2);
  const cardSwipeAudit = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const task = plugin.controller.engine.state.tasks[${JSON.stringify(agendaTouchAudit.firstTaskId)}];
    const statusAfterSwipe = task?.status;
    const nowTasks = plugin.controller.engine.state.nowOrder.map((id) => {
      const t = plugin.controller.engine.state.tasks[id];
      return { id, title: t?.title, status: t?.status };
    });
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 60));
    const statusAfterUndo = plugin.controller.engine.state.tasks[${JSON.stringify(agendaTouchAudit.firstTaskId)}]?.status;
    return JSON.stringify({ statusAfterSwipe, statusAfterUndo, nowTasks });
  `);
  evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    await plugin.controller.updateSettings({
      mobile: { ...plugin.controller.settings.mobile, agendaLongPressAction: ${JSON.stringify(prevLongPress)} },
    });
    return 'ok';
  `);
  assert(
    cardSwipeAudit.statusAfterSwipe === 'done' && cardSwipeAudit.statusAfterUndo === 'todo',
    `Agenda card touch swipe right failed: ${JSON.stringify(cardSwipeAudit)}`,
  );

  // Test 178 Later Drawer Touch Swipe Left (default: 'promote' -> back to Agenda), Swipe Right (default: 'remove' -> non-destructive), and Local Menu (···)
  const laterSwipePrep = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const prevLaterLp = plugin.controller.settings.mobile.laterLongPressAction;
    await plugin.controller.updateSettings({
      mobile: { ...plugin.controller.settings.mobile, laterLongPressAction: 'none' },
    });
    document.querySelector('.sns-root [data-action="toggle-later"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    const laterRow = document.querySelector('.sns-root .sns-later-item');
    const laterTaskId = laterRow?.getAttribute('data-task-id') ?? null;
    const rect = laterRow?.getBoundingClientRect();
    const rowCy = rect ? Math.round(rect.top + rect.height / 2) : 0;
    const rowLeft = rect ? Math.round(rect.left) : 0;
    const rowRight = rect ? Math.round(rect.right) : 0;
    return JSON.stringify({ prevLaterLp, laterTaskId, rowCy, rowLeft, rowRight });
  `);
  assert(
    laterSwipePrep.laterTaskId && laterSwipePrep.rowCy > 0,
    `Later drawer did not render a swipeable row on mobile: ${JSON.stringify(laterSwipePrep)}`,
  );

  // Swipe LEFT on Later item -> promotes back to active Agenda (nowOrder)
  await dispatchTouchSwipe(
    Math.min(310, laterSwipePrep.rowRight - 30),
    laterSwipePrep.rowCy,
    Math.max(40, laterSwipePrep.rowLeft + 20),
    laterSwipePrep.rowCy,
    2,
  );
  const laterSwipeLeftAudit = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const id = ${JSON.stringify(laterSwipePrep.laterTaskId)};
    const inNowAfterLeft = plugin.controller.engine.state.nowOrder.includes(id);
    const inLaterAfterLeft = plugin.controller.engine.state.laterOrder.includes(id);
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 100));
    const inLaterAfterUndo = plugin.controller.engine.state.laterOrder.includes(id);
    const row = document.querySelector('.sns-root .sns-later-item[data-task-id="' + id + '"]');
    const titleEl = row?.querySelector('button.sns-slot-title');
    const rect = titleEl?.getBoundingClientRect() ?? row?.getBoundingClientRect();
    const rowCy = rect ? Math.round(rect.top + rect.height / 2) : 0;
    return JSON.stringify({ inNowAfterLeft, inLaterAfterLeft, inLaterAfterUndo, rowCy });
  `);
  assert(
    laterSwipeLeftAudit.inNowAfterLeft &&
      !laterSwipeLeftAudit.inLaterAfterLeft &&
      laterSwipeLeftAudit.inLaterAfterUndo &&
      laterSwipeLeftAudit.rowCy > 0,
    `Later drawer touch swipe left (promote) failed: ${JSON.stringify(laterSwipeLeftAudit)}`,
  );

  // Swipe RIGHT on Later item -> non-destructively removes from Later (.md intact, status !== done)
  await dispatchTouchSwipe(
    Math.max(60, laterSwipePrep.rowLeft + 30),
    laterSwipeLeftAudit.rowCy,
    Math.min(340, laterSwipePrep.rowRight - 20),
    laterSwipeLeftAudit.rowCy,
    2,
  );
  const laterSwipeRightAudit = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const id = ${JSON.stringify(laterSwipePrep.laterTaskId)};
    const inLaterAfterRight = plugin.controller.engine.state.laterOrder.includes(id);
    const inNowAfterRight = plugin.controller.engine.state.nowOrder.includes(id);
    const statusAfterRight = plugin.controller.engine.state.tasks[id]?.status ?? null;
    const fileStillExists = Boolean(app.vault.getAbstractFileByPath(plugin.controller.getTaskFilePath(id)));
    await plugin.controller.viewModel.undo();
    await new Promise((r) => setTimeout(r, 100));
    const inLaterAfterUndo = plugin.controller.engine.state.laterOrder.includes(id);

    // Tap Later row to select, open Local Menu (···), verify Later actions, then dismiss & close Later drawer
    const laterRow = document.querySelector('.sns-root .sns-later-item[data-task-id="' + id + '"]');
    laterRow?.click();
    await new Promise((r) => setTimeout(r, 60));
    const menuBtn = laterRow?.querySelector('[data-action="later-menu"]');
    menuBtn?.click();
    await new Promise((r) => setTimeout(r, 60));
    const menuItems = [...document.querySelectorAll('.menu .menu-item')].map((el) => el.textContent ?? '');
    const hasLaterMenuPromote = menuItems.some((t) => t.includes('Back to Agenda'));
    const hasLaterMenuRemove = menuItems.some((t) => t.includes('Remove from Later'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    document.querySelector('.sns-root [data-action="close-later"]')?.click();
    await new Promise((r) => setTimeout(r, 60));
    await plugin.controller.updateSettings({
      mobile: { ...plugin.controller.settings.mobile, laterLongPressAction: ${JSON.stringify(laterSwipePrep.prevLaterLp)} },
    });
    return JSON.stringify({
      inLaterAfterRight,
      inNowAfterRight,
      statusAfterRight,
      fileStillExists,
      inLaterAfterUndo,
      hasLaterMenuPromote,
      hasLaterMenuRemove,
    });
  `);
  assert(
    !laterSwipeRightAudit.inLaterAfterRight &&
      !laterSwipeRightAudit.inNowAfterRight &&
      laterSwipeRightAudit.statusAfterRight === 'todo' &&
      laterSwipeRightAudit.fileStillExists &&
      laterSwipeRightAudit.inLaterAfterUndo &&
      laterSwipeRightAudit.hasLaterMenuPromote &&
      laterSwipeRightAudit.hasLaterMenuRemove,
    `Later drawer touch swipe right (remove) / Local Menu failed: ${JSON.stringify(laterSwipeRightAudit)}`,
  );

  pass(
    '6. Mobile Two-Tap Title Open, Minimal 5-Button Action Strip (>=44x38px), Local Menu & Agenda/Later Swipe Gestures',
    `5 buttons (min ${agendaTouchAudit.minBtnWidth}x${agendaTouchAudit.minBtnHeight}px); Agenda swipe right (done) & Later swipe left (promote) / right (remove) + Local Menu + Undo OK`,
  );

  // 7. Overflowing 25-task Mobile Agenda scroll with pinned header/footer above .mobile-navbar
  const mobileScrollAudit = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const root = document.querySelector('.sns-root');
    const viewContent = root.closest('.view-content');
    const headerBefore = root.querySelector('.sns-header').getBoundingClientRect();
    const footerBefore = root.querySelector('.sns-footer').getBoundingClientRect();
    const navbarRect = document.querySelector('.mobile-navbar').getBoundingClientRect();

    const added = 22;
    for (let i = 1; i <= added; i++) {
      await vm.appendThought('Mobile overflow scroll item ' + i, { target: 'now-after', afterTaskId: null });
    }
    await new Promise((r) => setTimeout(r, 200));

    const rootAfterAdd = document.querySelector('.sns-root');
    rootAfterAdd.dispatchEvent(new KeyboardEvent('keydown', { key: 'G', bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));

    const rootAfterScroll = document.querySelector('.sns-root');
    const body = rootAfterScroll.querySelector('.sns-body');
    const headerAfter = rootAfterScroll.querySelector('.sns-header').getBoundingClientRect();
    const footerAfter = rootAfterScroll.querySelector('.sns-footer').getBoundingClientRect();
    const result = {
      bodyScrollHeight: body.scrollHeight,
      bodyClientHeight: body.clientHeight,
      bodyScrollTop: Math.round(body.scrollTop),
      rootScrollTop: rootAfterScroll.scrollTop,
      viewContentScrollTop: viewContent ? viewContent.scrollTop : 0,
      headerShiftPx: Math.abs(headerAfter.top - headerBefore.top),
      footerShiftPx: Math.abs(footerAfter.bottom - footerBefore.bottom),
      footerBottom: Math.round(footerAfter.bottom),
      navbarTop: Math.round(navbarRect.top),
    };

    for (let i = 0; i < added; i++) {
      await vm.undo();
    }
    await new Promise((r) => setTimeout(r, 100));
    return JSON.stringify(result);
  `);
  assert(
    mobileScrollAudit.bodyScrollHeight > mobileScrollAudit.bodyClientHeight &&
      mobileScrollAudit.bodyScrollTop > 0 &&
      mobileScrollAudit.rootScrollTop === 0 &&
      mobileScrollAudit.viewContentScrollTop === 0 &&
      mobileScrollAudit.headerShiftPx <= 1.5 &&
      mobileScrollAudit.footerShiftPx <= 1.5 &&
      mobileScrollAudit.footerBottom <= mobileScrollAudit.navbarTop + 1.5,
    `Mobile overflowing Agenda scroll check failed: ${JSON.stringify(mobileScrollAudit)}`,
  );
  pass(
    '7. Overflowing Mobile Agenda scroll & pinned chrome',
    `body.scrollTop=${mobileScrollAudit.bodyScrollTop}px, header/footer shift=0px, footerBottom (${mobileScrollAudit.footerBottom}px) <= navbarTop (${mobileScrollAudit.navbarTop}px)`,
  );

  // 8. Mobile 360x800 Arrange Mode selected-card alignment + live touch drag reorder & drop-to-group,
  //    Replace/Append banner wrap & destructive styling, Hide Done, and HU/DE single-row header fit (122–133)
  await setPhoneViewport(360, 800, 3, true);
  const arrangeSetup = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    // Ensure Arrange Mode is on and inspect selected card geometry
    if (!vm.getSnapshot().arrangeMode) {
      vm.toggleArrangeMode();
    }
    await new Promise((r) => setTimeout(r, 100));
    const cards = [...document.querySelectorAll('.sns-root .sns-slot-card')];
    const selCard = cards.find((c) => c.classList.contains('is-selected')) ?? cards[0];
    const rOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) };
    };
    const selHandle = selCard?.querySelector('.sns-drag-handle');
    const selMark = selCard?.querySelector('.sns-mark-btn');
    const selMain = selCard?.querySelector('.sns-slot-main');
    const selActions = selCard?.querySelector('.sns-slot-actions');
    const handles = [...document.querySelectorAll('.sns-root [data-role="drag-handle"]')];
    const liquidCards = cards.filter((c) => c.querySelector('[data-role="drag-handle"]'));
    const h0 = handles[0]?.getBoundingClientRect();
    const lastLiquidCard = liquidCards[liquidCards.length - 1]?.getBoundingClientRect();
    const orderBefore = vm.getSnapshot().timeline.filter((s) => s.kind === 'task').map((s) => s.task.id);
    return JSON.stringify({
      flexDir: selCard ? getComputedStyle(selCard).flexDirection : '',
      overflowX: selCard ? selCard.scrollWidth > selCard.clientWidth + 1 : true,
      handle: rOf(selHandle),
      mark: rOf(selMark),
      main: rOf(selMain),
      actions: rOf(selActions),
      orderBefore,
      dragReorder: h0 && lastLiquidCard ? {
        sx: Math.round(h0.left + h0.width / 2),
        sy: Math.round(h0.top + h0.height / 2),
        ex: Math.round(h0.left + h0.width / 2),
        ey: Math.round(lastLiquidCard.bottom - 3),
      } : null,
    });
  `);
  assert(
    arrangeSetup.flexDir === 'row' &&
      !arrangeSetup.overflowX &&
      arrangeSetup.handle &&
      arrangeSetup.mark &&
      arrangeSetup.main &&
      arrangeSetup.actions &&
      arrangeSetup.handle.w >= 44 &&
      arrangeSetup.handle.h >= 38 &&
      arrangeSetup.handle.x < arrangeSetup.mark.x &&
      arrangeSetup.mark.x < arrangeSetup.main.x &&
      arrangeSetup.actions.y >= arrangeSetup.main.b - 2 &&
      arrangeSetup.dragReorder !== null,
    `Mobile 360x800 Arrange selected-card row geometry failed: ${JSON.stringify(arrangeSetup)}`,
  );

  // 8a. Real CDP touch drag reorder via ≡ handle
  await dispatchTouchSwipe(
    arrangeSetup.dragReorder.sx,
    arrangeSetup.dragReorder.sy,
    arrangeSetup.dragReorder.ex,
    arrangeSetup.dragReorder.ey,
    3,
  );
  await sleep(160);
  const afterArrangeReorder = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const orderAfter = vm.getSnapshot().timeline.filter((s) => s.kind === 'task').map((s) => s.task.id);
    const handles = [...document.querySelectorAll('.sns-root [data-role="drag-handle"]')];
    const cards = [...document.querySelectorAll('.sns-root .sns-slot-card')];
    const h0 = handles[0]?.getBoundingClientRect();
    const targetCard = cards[1]?.getBoundingClientRect();
    return JSON.stringify({
      orderAfter,
      dragGroup: h0 && targetCard ? {
        sx: Math.round(h0.left + h0.width / 2),
        sy: Math.round(h0.top + h0.height / 2),
        ex: Math.round(targetCard.left + targetCard.width / 2),
        ey: Math.round(targetCard.top + targetCard.height / 2),
      } : null,
    });
  `);
  assert(
    afterArrangeReorder.orderAfter[0] !== arrangeSetup.orderBefore[0] &&
      afterArrangeReorder.orderAfter.length === arrangeSetup.orderBefore.length &&
      afterArrangeReorder.dragGroup !== null,
    `Mobile CDP touch drag reorder failed: before=${JSON.stringify(arrangeSetup.orderBefore)}, after=${JSON.stringify(afterArrangeReorder.orderAfter)}`,
  );

  // 8b. Real CDP touch drag onto card middle to group into Sub-Agenda
  await dispatchTouchSwipe(
    afterArrangeReorder.dragGroup.sx,
    afterArrangeReorder.dragGroup.sy,
    afterArrangeReorder.dragGroup.ex,
    afterArrangeReorder.dragGroup.ey,
    3,
  );
  await sleep(180);
  const afterTouchGroupAndPrompt = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const groupedCount = vm.getSnapshot().timeline.filter((s) => s.kind === 'task').length;
    const groupStatus = vm.getSnapshot().statusMessage;
    // Undo touch-group and touch-reorder, and exit Arrange mode
    await vm.undo();
    await new Promise((r) => setTimeout(r, 80));
    await vm.undo();
    await new Promise((r) => setTimeout(r, 80));
    if (vm.getSnapshot().arrangeMode) {
      vm.toggleArrangeMode();
      await new Promise((r) => setTimeout(r, 80));
    }

    // 8c. Hide Done (H) toggle on mobile
    const firstId = vm.engine.state.nowOrder[0];
    await vm.setTaskStatus(firstId, 'done');
    vm.toggleHideDone();
    await new Promise((r) => setTimeout(r, 80));
    const hiddenDoneCount = vm.getSnapshot().hiddenDoneCount;
    const visibleDoneCards = document.querySelectorAll('.sns-root .sns-slot-card[data-status="done"]').length;
    vm.toggleHideDone();
    await vm.undo();
    await new Promise((r) => setTimeout(r, 80));

    // 8d. Replace/Append prompt wrap & destructive button styling at 360px
    await vm.submitDumpLine('Mobile prompt wrap item');
    await vm.setPhase('triage');
    await vm.acceptAllTriage();
    await new Promise((r) => setTimeout(r, 100));
    const promptBtns = [...document.querySelectorAll('.sns-root .sns-triage-prompt-banner button')].map((b) => {
      const r = b.getBoundingClientRect();
      return {
        cls: b.className,
        right: Math.round(r.right),
        color: getComputedStyle(b).color,
      };
    });
    const neutralColor = getComputedStyle(document.querySelector('.sns-root [data-action="undo"]')).color;
    await vm.commitTriageChoice('append');
    await new Promise((r) => setTimeout(r, 160));
    await vm.undo();
    await new Promise((r) => setTimeout(r, 140));
    await vm.undo();
    await new Promise((r) => setTimeout(r, 140));

    // 8e. HU & DE single-row header fit at 360x800 (with Later count visible)
    const prevLocale = plugin.controller.settings.locale;
    const localeHeaders = {};
    try {
      for (const loc of ['hu', 'de']) {
        await plugin.controller.updateSettings({ locale: loc });
        await new Promise((r) => setTimeout(r, 90));
        const header = document.querySelector('.sns-root .sns-header');
        const tabs = document.querySelector('.sns-root .sns-tabs');
        const toolbar = document.querySelector('.sns-root .sns-toolbar');
        const hr = header.getBoundingClientRect();
        const tr = tabs.getBoundingClientRect();
        const tbr = toolbar.getBoundingClientRect();
        localeHeaders[loc] = {
          height: Math.round(hr.height),
          scrollWidth: header.scrollWidth,
          clientWidth: header.clientWidth,
          overflowX: header.scrollWidth > header.clientWidth + 1,
          overlap: tr.right > tbr.left + 1,
        };
      }
    } finally {
      await plugin.controller.updateSettings({ locale: prevLocale });
      await new Promise((r) => setTimeout(r, 80));
    }

    return JSON.stringify({
      groupedCount,
      groupStatus,
      hiddenDoneCount,
      visibleDoneCards,
      promptBtns,
      neutralColor,
      localeHeaders,
    });
  `);
  await setPhoneViewport(390, 844, 3, true);
  assert(
    afterTouchGroupAndPrompt.groupedCount === arrangeSetup.orderBefore.length - 1 &&
      afterTouchGroupAndPrompt.groupStatus.includes('Grouped') &&
      afterTouchGroupAndPrompt.hiddenDoneCount === 1 &&
      afterTouchGroupAndPrompt.visibleDoneCards === 0 &&
      afterTouchGroupAndPrompt.promptBtns.length === 3 &&
      afterTouchGroupAndPrompt.promptBtns.every((b) => b.right <= 360) &&
      afterTouchGroupAndPrompt.promptBtns
        .filter((b) => b.cls.includes('is-destructive'))
        .every((b) => b.color && b.color !== afterTouchGroupAndPrompt.neutralColor) &&
      !afterTouchGroupAndPrompt.localeHeaders.hu.overflowX &&
      !afterTouchGroupAndPrompt.localeHeaders.hu.overlap &&
      afterTouchGroupAndPrompt.localeHeaders.hu.height <= 48 &&
      !afterTouchGroupAndPrompt.localeHeaders.de.overflowX &&
      !afterTouchGroupAndPrompt.localeHeaders.de.overlap &&
      afterTouchGroupAndPrompt.localeHeaders.de.height <= 48,
    `Mobile 360x800 Arrange/Group/Prompt/HideDone/Locale audit failed: ${JSON.stringify(afterTouchGroupAndPrompt)}`,
  );
  pass(
    '8. Mobile 360x800 Arrange Touch Drag Reorder & Drop-to-Group, Prompt Wrap, Hide Done & HU/DE Headers',
    `handle=${arrangeSetup.handle.w}x${arrangeSetup.handle.h}px inline, touch reorder+group OK, prompt maxRight=${Math.max(...afterTouchGroupAndPrompt.promptBtns.map((b) => b.right))}px <= 360px, hu/de 0 overflow`,
  );

  // 9. Mobile 360x800 & 390x440 IME Read-Only Task Inspector & Sub-Agenda Preview Geometry (173/174)
  await setPhoneViewport(360, 800, 3, true);
  const mobileInspector360 = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    await vm.setPhase('agenda');
    await new Promise((r) => setTimeout(r, 80));
    const liquidIds = vm.engine.state.nowOrder.filter((id) => {
      const t = vm.engine.state.tasks[id];
      return t && !t.anchored && t.status === 'todo';
    });
    const childIds = liquidIds.slice(0, 2);
    const grouped = await vm.groupTasksIntoNewParent(childIds, 'Mobile Inspector Parent');
    await new Promise((r) => setTimeout(r, 100));
    const parentId = grouped?.parentTaskId;
    const parentCard = document.querySelector('.sns-root .sns-slot-card[data-task-id="' + parentId + '"]');
    parentCard?.click();
    await new Promise((r) => setTimeout(r, 60));

    // Verify 5-button minimal mobile action bar stayed <= 5 buttons (zero extra Inspector button added)
    const selectedActionCount = document.querySelectorAll(
      '.sns-root .sns-slot-card.is-selected .sns-slot-actions button',
    ).length;

    // Open Inspector via task.inspect (i)
    document.querySelector('.sns-root').dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));

    const inspector = document.querySelector('.sns-root [data-role="task-inspector"]');
    const body = document.querySelector('.sns-root .sns-body');
    const footer = document.querySelector('.sns-root .sns-footer');
    const navbar = document.querySelector('.mobile-navbar');
    const iRect = inspector?.getBoundingClientRect();
    const bRect = body?.getBoundingClientRect();
    const fRect = footer?.getBoundingClientRect();
    const nRect = navbar?.getBoundingClientRect();
    const previewText = inspector?.querySelector('[data-role="sub-agenda-preview"]')?.textContent ?? '';
    const footerClearsNavbar =
      fRect && nRect && nRect.height > 0 ? fRect.bottom <= nRect.top + 1.5 : Boolean(fRect && fRect.bottom <= 801);

    // Switch card in-place without tearing down .sns-body
    const cards = [...document.querySelectorAll('.sns-root .sns-slot-card')];
    const otherCard = cards.find((c) => c.getAttribute('data-task-id') !== parentId);
    otherCard?.click();
    await new Promise((r) => setTimeout(r, 60));
    const sameBodyOnSwitch = document.querySelector('.sns-root .sns-body') === body;
    const switchedTitle =
      document.querySelector('.sns-root [data-role="inspector-title"]')?.textContent ?? '';

    // Select parent back for IME viewport check
    document.querySelector('.sns-root .sns-slot-card[data-task-id="' + parentId + '"]')?.click();
    await new Promise((r) => setTimeout(r, 60));

    return JSON.stringify({
      parentId,
      selectedActionCount,
      hasInspector: Boolean(inspector),
      inspectorHeight: Math.round(iRect?.height ?? 0),
      inspectorRight: Math.round(iRect?.right ?? 0),
      inspectorOverflowX: Boolean(inspector && inspector.scrollWidth > inspector.clientWidth + 1),
      aboveFooter: Boolean(iRect && fRect && iRect.bottom <= fRect.top + 2),
      footerClearsNavbar,
      bodyHeight: Math.round(bRect?.height ?? 0),
      previewText,
      sameBodyOnSwitch,
      switchedTitle,
    });
  `);

  // Check compact 390x440 IME height breakpoint (`@media (max-height: 480px)`)
  await setPhoneViewport(390, 440, 3, true);
  const mobileInspectorIme = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const inspector = document.querySelector('.sns-root [data-role="task-inspector"]');
    const footer = document.querySelector('.sns-root .sns-footer');
    const iRect = inspector?.getBoundingClientRect();
    const fRect = footer?.getBoundingClientRect();
    const closeBtn = inspector?.querySelector('[data-action="close-inspector"]');
    closeBtn?.click();
    await new Promise((r) => setTimeout(r, 80));
    const closedCount = document.querySelectorAll('.sns-root [data-role="task-inspector"]').length;
    await vm.undo();
    await new Promise((r) => setTimeout(r, 140));
    return JSON.stringify({
      imeHeight: Math.round(iRect?.height ?? 0),
      imeOverflowX: Boolean(inspector && inspector.scrollWidth > inspector.clientWidth + 1),
      imeFooterBottom: Math.round(fRect?.bottom ?? 0),
      closedCount,
    });
  `);
  await setPhoneViewport(390, 844, 3, true);

  assert(
    mobileInspector360.selectedActionCount <= 5 &&
      mobileInspector360.hasInspector &&
      mobileInspector360.inspectorHeight > 40 &&
      mobileInspector360.inspectorRight <= 360 &&
      !mobileInspector360.inspectorOverflowX &&
      mobileInspector360.aboveFooter &&
      mobileInspector360.footerClearsNavbar &&
      mobileInspector360.bodyHeight >= 120 &&
      mobileInspector360.previewText.includes('Sub-Agenda preview:') &&
      mobileInspector360.sameBodyOnSwitch &&
      mobileInspector360.switchedTitle.startsWith('Inspector — ') &&
      !mobileInspector360.switchedTitle.includes('Mobile Inspector Parent') &&
      mobileInspectorIme.imeHeight > 30 &&
      mobileInspectorIme.imeHeight <= 165 &&
      !mobileInspectorIme.imeOverflowX &&
      mobileInspectorIme.imeFooterBottom <= 441 &&
      mobileInspectorIme.closedCount === 0,
    `Mobile Task Inspector geometry check failed: 360=${JSON.stringify(mobileInspector360)}, ime=${JSON.stringify(mobileInspectorIme)}`,
  );
  pass(
    '9. Mobile 360x800 & 390x440 IME Task Inspector & Sub-Agenda Preview',
    `360px h=${mobileInspector360.inspectorHeight}px clears .mobile-navbar (bar=${mobileInspector360.selectedActionCount}<=5, in-place switch OK), IME h=${mobileInspectorIme.imeHeight}px <= 165px`,
  );

  // 10. Mobile Performance Stress Test under 4x CPU Throttling + Simulated 15ms Capacitor Flash Storage Latency
  cdp('Emulation.setCPUThrottlingRate', { rate: 4 });
  cdp('Performance.enable');

  const perfStress = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const vm = plugin.controller.viewModel;
    const vault = app.vault;

    // Wrap vault.adapter.write (which backs vault.create, vault.modify, and saveWorkspaceMeta in real Obsidian)
    // with a simulated 15ms Android Capacitor flash-storage bridge delay
    const FLASH_LATENCY_MS = 15;
    const origAdapterWrite = vault.adapter.write.bind(vault.adapter);
    let bridgeWriteCalls = 0;

    vault.adapter.write = async (...args) => {
      bridgeWriteCalls++;
      await new Promise((r) => setTimeout(r, FLASH_LATENCY_MS));
      return origAdapterWrite(...args);
    };

    try {
      let uiUpdatedAt = 0;
      const unsub = vm.subscribe(() => {
        uiUpdatedAt = performance.now();
      });

      const taskId = vm.engine.state.nowOrder[0];

      // 10a. Optimistic UI update on duration step under 4x CPU + 15ms flash write
      const tDur0 = performance.now();
      const durPromise = vm.stepDuration(taskId, 'up');
      const durOptimisticUiMs = Math.round((uiUpdatedAt - tDur0) * 100) / 100;
      await durPromise;
      const durSettleMs = Math.round((performance.now() - tDur0) * 100) / 100;

      // 10b. Parallel task + workspace meta write on quick-add under 4x CPU + 15ms flash write
      const writesBeforeAdd = bridgeWriteCalls;
      const tAdd0 = performance.now();
      const addPromise = vm.appendThought('Throttled mobile thought', { target: 'now-after', afterTaskId: taskId });
      const addOptimisticUiMs = Math.round((uiUpdatedAt - tAdd0) * 100) / 100;
      const created = await addPromise;
      const addSettleMs = Math.round((performance.now() - tAdd0) * 100) / 100;
      const writesForAdd = bridgeWriteCalls - writesBeforeAdd;

      // 10c. Echo guard hit on newly created task (0 redundant reads)
      const echoHit = await plugin.controller.repository.hasUnchangedCachedFiles([
        plugin.controller.getTaskFilePath(created.id),
      ]);

      // Allow Obsidian's background MetadataCache indexer to finish indexing the newly created file before Undo deletes it
      await new Promise((r) => setTimeout(r, 150));

      // 10d. Undo the added task
      await vm.undo();
      unsub();

      return JSON.stringify({
        durOptimisticUiMs,
        durSettleMs,
        addOptimisticUiMs,
        addSettleMs,
        writesForAdd,
        echoHit,
      });
    } finally {
      vault.adapter.write = origAdapterWrite;
    }
  `);

  cdp('Emulation.setCPUThrottlingRate', { rate: 1 });

  assert(
    perfStress.durOptimisticUiMs < perfStress.durSettleMs &&
      perfStress.addOptimisticUiMs < perfStress.addSettleMs &&
      perfStress.writesForAdd === 2 &&
      perfStress.echoHit === true,
    `Mobile 4x CPU + 15ms Flash I/O performance stress check failed: ${JSON.stringify(perfStress)}`,
  );
  pass(
    '10. 4x CPU Throttling + 15ms Flash Storage Stress Test',
    `optimistic UI update=${perfStress.addOptimisticUiMs}ms while 2 parallel flash writes settled in ${perfStress.addSettleMs}ms; echoHit=true`,
  );

  if (opts.screenshotsDir) {
    obs(['dev:screenshot', `path=${resolve(opts.screenshotsDir, 'mobile-03-agenda.png')}`]);
  }

  // 11. Run built-in On-Device Mobile Benchmark & Diagnostics command (runMobileBenchmarkAndExport)
  const benchOut = evalObs(`
    const plugin = app.plugins.getPlugin(${JSON.stringify(PLUGIN_ID)});
    const { path, report } = await plugin.controller.runMobileBenchmarkAndExport();
    const echoCached = await plugin.controller.repository.hasUnchangedCachedFiles([path]);
    return JSON.stringify({
      path,
      passed: report.passed,
      optimisticDumpMs: report.uiEngine.optimisticDumpUiLatencyMs,
      warmLoadMs: report.storage.warmStatGatedLoadMs,
      headerSingleRowPass: report.domGeometry.headerSingleRowPass,
      footerClearsNavbarPass: report.domGeometry.footerClearsNavbarPass,
      echoCached,
    });
  `);
  assert(
    benchOut.passed &&
      benchOut.headerSingleRowPass &&
      benchOut.footerClearsNavbarPass &&
      benchOut.echoCached,
    `In-app mobile benchmark command failed: ${JSON.stringify(benchOut)}`,
  );
  pass(
    '11. In-App Mobile Benchmark Report exported to Vault',
    `${benchOut.path} (PASS, dumpUI=${benchOut.optimisticDumpMs}ms, warmLoad=${benchOut.warmLoadMs}ms, echoCached=true)`,
  );

  // 12. Zero runtime errors in Obsidian console
  const errorsOut = obs(['dev:errors']);
  const unexpectedErrors = errorsOut
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.includes('No errors captured') &&
        !(
          (l.includes(`Failed to index file: ${tempFolder}/`) ||
            l.includes('Failed to index file: _sns_mobile_bench_')) &&
          l.includes('Cannot index file, since it has no Obsidian file metadata.')
        ),
    );
  assert(
    unexpectedErrors.length === 0,
    `Obsidian Mobile runtime errors captured:\n${unexpectedErrors.join('\n')}`,
  );
  pass('12. Zero Obsidian Mobile runtime errors', 'dev:errors clean');

  process.stdout.write('\nALL 12/12 LIVE OBSIDIAN MOBILE + CDP VERIFICATION CHECKS PASSED!\n');
} finally {
  try {
    cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
  } catch {}
  try {
    cdp('Emulation.clearDeviceMetricsOverride');
  } catch {}
  try {
    cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  } catch {}
  if (mobileEmulationEnabled) {
    try {
      obs(['dev:mobile', 'off']);
      await sleep(2000);
    } catch {}
  }
  // Restore user settings with retries (Obsidian reloads after `dev:mobile off`)
  if (previousSettings) {
    restoreRealSettingsLive();
  }
  try {
    evalObs(`
      for (const leaf of app.workspace.getLeavesOfType('stream-and-stones-view')) {
        leaf.detach();
      }
      for (const f of app.vault.getFiles()) {
        if (f.path === ${JSON.stringify(tempFolder)} || f.path.startsWith(${JSON.stringify(`${tempFolder}/`)})) {
          await app.vault.delete(f).catch(() => {});
        }
      }
      await app.vault.adapter.rmdir?.(${JSON.stringify(tempFolder)}, true).catch(() => {});
    `);
  } catch {}
  await rm(tempFolderAbs, { recursive: true, force: true });
  // Final on-disk verification: never leave data.json pointing at a temporary _sns-* folder
  if (settingsGuard.finish()) {
    process.stdout.write('Restored data.json tasksFolder from on-disk settings snapshot.\n');
    try {
      obs(['plugin:reload', `id=${PLUGIN_ID}`]);
    } catch {}
  }
}
