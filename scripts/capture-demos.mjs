#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FsTaskRepository, PersistentEngine } from '../dist/adapters/index.js';
import { serializeTaskMarkdown } from '../dist/core/index.js';
import { DEMO_SCENARIOS } from '../dist/demo/scenarios.js';
import { renderTui, TuiController } from '../dist/tui/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const demoDir = resolve(rootDir, 'demo');
const mediaDir = resolve(rootDir, 'docs', 'media');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Converts ANSI SGR escape sequences produced by `renderTui()` into styled HTML spans
 * so screenshots reflect exact TUI output with authentic colors and styling.
 */
function ansiToHtml(ansiText) {
  const tokenRe = /\x1b\[([0-9;]*)m/g;
  const fgColors = {
    31: '#f87171', // red
    32: '#4ade80', // green
    33: '#facc15', // yellow
    34: '#60a5fa', // blue
    35: '#c084fc', // magenta
    36: '#38bdf8', // cyan
    37: '#e6e9f2', // white
    90: '#7f87a0', // gray
  };

  let state = { bold: false, dim: false, inverse: false, fg: null };
  let out = '';
  let lastIndex = 0;

  const wrap = (chunk) => {
    if (!chunk) return '';
    const styles = [];
    let fg = state.fg ?? '#e6e9f2';
    let bg = null;
    if (state.inverse) {
      bg = fg;
      fg = '#181825';
    }
    if (fg !== '#e6e9f2' || state.inverse) styles.push(`color:${fg}`);
    if (bg) styles.push(`background:${bg};border-radius:2px`);
    if (state.bold) styles.push('font-weight:700');
    if (state.dim) styles.push('opacity:0.75');
    const escaped = escapeHtml(chunk);
    return styles.length > 0 ? `<span style="${styles.join(';')}">${escaped}</span>` : escaped;
  };

  for (const match of ansiText.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out += wrap(ansiText.slice(lastIndex, idx));
    }
    const codes = (match[1] || '0').split(';').map(Number);
    for (const code of codes) {
      if (code === 0) {
        state = { bold: false, dim: false, inverse: false, fg: null };
      } else if (code === 1) {
        state.bold = true;
      } else if (code === 2) {
        state.dim = true;
      } else if (code === 7) {
        state.inverse = true;
      } else if (fgColors[code]) {
        state.fg = fgColors[code];
      }
    }
    lastIndex = idx + match[0].length;
  }

  if (lastIndex < ansiText.length) {
    out += wrap(ansiText.slice(lastIndex));
  }
  return out;
}

function buildTerminalHtml(ansiFrame, { title, caption, keyBadge }) {
  const rendered = ansiToHtml(ansiFrame);
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: #11111b;
    font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    color: #e6e9f2;
    display: flex; flex-direction: column; justify-content: center; align-items: center;
    padding: 18px;
  }
  .caption-bar {
    width: 100%; max-width: 940px;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    margin-bottom: 10px; padding: 8px 14px;
    background: linear-gradient(90deg, rgba(124, 109, 240, 0.25), rgba(56, 189, 248, 0.14));
    border: 1px solid #7c6df0; border-radius: 8px;
    font-size: 13px; font-weight: 600;
  }
  .key-badge {
    font-family: ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
    font-size: 12px; padding: 3px 9px; border-radius: 5px;
    background: #1e1e2e; border: 1px solid #45475a; color: #facc15;
    white-space: nowrap;
  }
  .term-window {
    width: 100%; max-width: 940px;
    background: #181825;
    border: 1px solid #3c3c54;
    border-radius: 12px;
    box-shadow: 0 22px 48px rgba(0, 0, 0, 0.55);
    overflow: hidden;
  }
  .term-chrome {
    display: flex; align-items: center; justify-content: space-between;
    padding: 9px 14px;
    background: #232334;
    border-bottom: 1px solid #333349;
  }
  .dots { display: flex; gap: 7px; }
  .dot { width: 11px; height: 11px; border-radius: 50%; }
  .dot.r { background: #f38ba8; }
  .dot.y { background: #f9e2af; }
  .dot.g { background: #a6e3a1; }
  .term-title {
    font-family: ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
    font-size: 12px; color: #a6adc8;
  }
  pre.term-screen {
    margin: 0;
    padding: 14px 16px 16px;
    font-family: 'JetBrains Mono', 'DejaVu Sans Mono', 'Liberation Mono', ui-monospace, monospace;
    font-size: 13.5px;
    line-height: 1.38;
    white-space: pre;
    color: #e6e9f2;
    overflow: hidden;
  }
</style>
</head>
<body>
  ${
    caption
      ? `<div class="caption-bar"><span>${escapeHtml(caption)}</span>${
          keyBadge ? `<span class="key-badge">${escapeHtml(keyBadge)}</span>` : ''
        }</div>`
      : ''
  }
  <div class="term-window">
    <div class="term-chrome">
      <div class="dots"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span></div>
      <div class="term-title">${escapeHtml(title)}</div>
      <div style="width:45px"></div>
    </div>
    <pre class="term-screen">${rendered}</pre>
  </div>
</body>
</html>`;
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `CDP eval failed: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }

  async screenshot(outPath) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(outPath, Buffer.from(data, 'base64'));
  }

  close() {
    this.ws.close();
  }
}

async function launchChrome(userDataDir) {
  const chrome = spawn(
    '/usr/bin/google-chrome',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const wsBrowserUrl = await new Promise((resolveUrl, rejectUrl) => {
    let stderr = '';
    const timer = setTimeout(() => rejectUrl(new Error(`Chrome startup timeout: ${stderr}`)), 15000);
    chrome.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);
      if (match) {
        clearTimeout(timer);
        resolveUrl(match[1]);
      }
    });
    chrome.once('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Chrome exited prematurely (${code}): ${stderr}`));
    });
  });

  const port = new URL(wsBrowserUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  const cdp = new CdpClient(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return { chrome, cdp };
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function setViewport(cdp, width, height, deviceScaleFactor = 2) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor,
    mobile: false,
  });
}

async function navigateAndWait(cdp, url) {
  await cdp.send('Page.navigate', { url });
  await sleep(350);
}

async function buildGif(frameEntries, outPath) {
  const manifest = JSON.stringify({ frames: frameEntries, outPath });
  const pyCode = `
import json, sys
from PIL import Image

cfg = json.loads(sys.argv[1])
imgs = []
durations = []
for entry in cfg["frames"]:
    im = Image.open(entry["path"]).convert("RGB")
    imgs.append(im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG))
    durations.append(entry["durationMs"])

imgs[0].save(
    cfg["outPath"],
    save_all=True,
    append_images=imgs[1:],
    duration=durations,
    loop=0,
    optimize=True,
)
print(f"Wrote GIF: {cfg['outPath']} ({len(imgs)} frames)")
`;

  await new Promise((res, rej) => {
    const proc = spawn('python3', ['-c', pyCode, manifest], { stdio: 'inherit' });
    proc.once('exit', (code) => (code === 0 ? res() : rej(new Error(`PIL failed (${code})`))));
  });
}

async function captureTuiDemos(cdp, tempDir) {
  const tuiWorkDir = join(tempDir, 'tui-workspace');
  await mkdir(tuiWorkDir, { recursive: true });

  const baseNow = new Date(2026, 10, 21, 17, 23, 0, 0);
  const repo = new FsTaskRepository(tuiWorkDir);
  const { engine } = await PersistentEngine.open(repo);
  const controller = new TuiController(engine, './demo-tasks', () => baseNow);

  const viewport = { cols: 94, rows: 25 };
  const renderFrame = () =>
    renderTui(
      engine.state,
      controller.ui,
      controller.getTimeline(),
      controller.getNow(),
      engine.canUndo,
      engine.canRedo,
      viewport,
    );

  const typeString = async (text) => {
    for (const ch of text) {
      await controller.handleKey({ sequence: ch });
    }
  };

  const renderAndShoot = async (htmlPath, outPng, ansi, meta, scale = 2) => {
    await setViewport(cdp, 980, 620, scale);
    const html = buildTerminalHtml(ansi, meta);
    await writeFile(htmlPath, html, 'utf8');
    await navigateAndWait(cdp, `file://${htmlPath}`);
    await cdp.screenshot(outPng);
  };

  const gifFrames = [];
  let frameIdx = 0;
  const recordGifFrame = async (ansi, caption, keyBadge, durationMs = 1500) => {
    frameIdx++;
    const htmlPath = join(tempDir, `tui-frame-${frameIdx}.html`);
    const pngPath = join(tempDir, `tui-frame-${frameIdx}.png`);
    await renderAndShoot(
      htmlPath,
      pngPath,
      ansi,
      { title: 'stream-and-stones ./demo-tasks — Vim TUI', caption, keyBadge },
      1,
    );
    gifFrames.push({ path: pngPath, durationMs });
  };

  // Step 1: Brain Dump capturing 4 thoughts
  await typeString('Review release notes');
  await controller.handleKey({ name: 'enter' });
  await typeString('Team sync meeting');
  await controller.handleKey({ name: 'enter' });
  await typeString('Ship v1 announcement');
  await controller.handleKey({ name: 'enter' });
  await typeString('Clean up backlog ideas');

  const dumpAnsi = renderFrame();
  await renderAndShoot(
    join(tempDir, 'tui-static-dump.html'),
    join(mediaDir, 'tui-01-brain-dump.png'),
    dumpAnsi,
    {
      title: 'stream-and-stones ./demo-tasks — Phase 1: Brain Dump',
      caption: null,
      keyBadge: null,
    },
    2,
  );
  await recordGifFrame(
    dumpAnsi,
    '1. Phase 1: Brain Dump — 1 line = 1 thought, saved immediately as flat .md files',
    'Enter',
    1800,
  );

  // Capture 4th thought and move to Triage
  await controller.handleKey({ name: 'enter' });
  await typeString('done');
  await recordGifFrame(
    renderFrame(),
    '2. Type "done" (or press Esc / Tab) to enter Phase 2: Triage',
    'done + Enter',
    1400,
  );
  await controller.handleKey({ name: 'enter' });

  // Phase 2: Triage
  const triageAnsi = renderFrame();
  await renderAndShoot(
    join(tempDir, 'tui-static-triage.html'),
    join(mediaDir, 'tui-02-triage.png'),
    triageAnsi,
    {
      title: 'stream-and-stones ./demo-tasks — Phase 2: Triage',
      caption: null,
      keyBadge: null,
    },
    2,
  );
  await recordGifFrame(
    triageAnsi,
    '3. Phase 2: Triage — Sort thoughts rapidly: [l/→] Now or [h/←] Later',
    'l → Now',
    1800,
  );

  await controller.handleKey({ sequence: 'l' }); // Review release notes -> Now
  await controller.handleKey({ sequence: 'l' }); // Team sync meeting -> Now
  await controller.handleKey({ sequence: 'l' }); // Ship v1 announcement -> Now
  await recordGifFrame(
    renderFrame(),
    '4. Defer "Clean up backlog ideas" to Later with [h] (no folder moves!)',
    'h ← Later',
    1600,
  );
  await controller.handleKey({ sequence: 'h' }); // Clean up backlog ideas -> Later

  // Phase 3: Agenda — Anchor Team sync meeting at 18:00
  await recordGifFrame(
    renderFrame(),
    '5. Phase 3: Agenda ("Patak és Kövek") — Liquid tasks flow from present time (17:23)',
    'j / k',
    1700,
  );

  await controller.handleKey({ sequence: 'j' }); // select Team sync meeting
  await controller.handleKey({ sequence: 'S' }); // open Stone reschedule prompt
  await controller.handleKey({ ctrl: true, name: 'u' });
  await typeString('18:00');
  await recordGifFrame(
    renderFrame(),
    '6. Press [s] to anchor "Team sync meeting" as a [KŐ] Stone at 18:00',
    's → 18:00',
    1700,
  );
  await controller.handleKey({ name: 'enter' });

  await recordGifFrame(
    renderFrame(),
    '7. A 7m [GHOST] gap appears automatically — "Ship v1 announcement" jumps the Stone intact!',
    'Ghost Gap',
    2100,
  );

  // Add linked subtasks to Ship v1 announcement to showcase BFS Rollup + Inspector
  const showcase = DEMO_SCENARIOS[0];
  const shipTask = Object.values(engine.state.tasks).find((t) => t.title === 'Ship v1 announcement');
  const sub1 = await engine.captureThought('Record demo GIF', baseNow);
  const sub2 = await engine.captureThought('Verify install steps', baseNow);
  await engine.triageNext('later');
  await engine.triageNext('later');
  await engine.stepTaskDuration(sub1.id, 'down');
  await engine.stepTaskDuration(sub1.id, 'down');
  await engine.stepTaskDuration(sub1.id, 'down'); // 15m
  await engine.stepTaskDuration(sub2.id, 'down');
  await engine.stepTaskDuration(sub2.id, 'down');
  await engine.stepTaskDuration(sub2.id, 'down'); // 15m
  await engine.stepTaskDuration(shipTask.id, 'down');
  await engine.stepTaskDuration(shipTask.id, 'down'); // 20m
  await engine.updateTaskBody(
    shipTask.id,
    `# ${shipTask.title}\n- [[${sub1.id}]]\n- [[${sub2.id}]]`,
  );

  // Select Ship v1 announcement & open Inspector (i)
  await controller.handleKey({ sequence: 'G' });
  await controller.handleKey({ sequence: 'i' });
  const inspectorAnsi = renderFrame();
  await renderAndShoot(
    join(tempDir, 'tui-static-agenda.html'),
    join(mediaDir, 'tui-03-agenda-inspector.png'),
    inspectorAnsi,
    {
      title: 'stream-and-stones ./demo-tasks — Phase 3: Agenda & Task Inspector',
      caption: null,
      keyBadge: null,
    },
    2,
  );
  await recordGifFrame(
    inspectorAnsi,
    '8. Press [i] for Task Inspector — BFS Rollup sums linked subtasks (20m + 30m = 50m)',
    'i Inspector',
    2200,
  );

  // Close inspector, move to Ghost slot, materialize it
  await controller.handleKey({ sequence: 'i' });
  await controller.handleKey({ sequence: 'g' });
  await controller.handleKey({ sequence: 'j' }); // Ghost slot
  await controller.handleKey({ sequence: 'm' });
  await typeString('Quick inbox check');
  await recordGifFrame(
    renderFrame(),
    '9. Press [m] on a Ghost gap to materialize it into a real 7m Markdown task',
    'm Materialize',
    1800,
  );
  await controller.handleKey({ name: 'enter' });
  await recordGifFrame(
    renderFrame(),
    '10. Ghost filled! All tasks remain flat .md files with full Undo [u] / Redo [Ctrl+r]',
    'Done ✓',
    2200,
  );

  // Suppress unused variable lint if any
  void showcase;

  await buildGif(gifFrames, join(mediaDir, 'demo-tui-walkthrough.gif'));
}

async function captureObsidianDemos(cdp, baseUrl, tempDir) {
  // High-DPI static screenshots (1320x780 @ 2x)
  await setViewport(cdp, 1320, 780, 2);

  // 1. Static Screenshot: Phase 1 Brain Dump with 3 captured thoughts + live flat .md files
  await navigateAndWait(cdp, `${baseUrl}/?scenario=fresh`);
  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    await vm.submitDumpLine('Review release notes');
    await vm.submitDumpLine('Team sync meeting');
    await vm.submitDumpLine('Ship v1 announcement');
    const input = document.querySelector('[data-role="dump-input"]');
    if (input) {
      input.value = 'Clean up backlog ideas';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await sleep(150);
  await cdp.screenshot(join(mediaDir, 'obsidian-01-brain-dump.png'));

  // 2. Static Screenshot: Phase 2 Swipe Triage (mid-swipe right with green glow)
  await navigateAndWait(cdp, `${baseUrl}/?scenario=triage`);
  await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-role="triage-card"]');
    if (card) {
      card.classList.add('is-dragging', 'swipe-now');
      card.style.transform = 'translateX(84px) rotate(4.7deg)';
    }
  })()`);
  await sleep(120);
  await cdp.screenshot(join(mediaDir, 'obsidian-02-swipe-triage.png'));

  // 3. Static Screenshot: Phase 3 Agenda Showcase (Ghost + Stone + Linked Subtask Rollup + YAML)
  await navigateAndWait(cdp, `${baseUrl}/?scenario=showcase`);
  await cdp.evaluate(`(() => {
    window.__SNS_DEMO__.selectFile('StreamAndStones/2026-11-21-1703-e5f6-ship-v1-announcement.md');
  })()`);
  await sleep(150);
  await cdp.screenshot(join(mediaDir, 'obsidian-03-agenda-stream-and-stones.png'));

  // 4. Static Screenshot: Ghost Materialized + Later Drawer open
  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    const ghostSlot = vm.getSnapshot().timeline.find((s) => s.kind === 'ghost');
    if (ghostSlot) {
      const task = await vm.materializeGhost(ghostSlot.ghost, 'Quick inbox check');
      window.__SNS_DEMO__.selectFile('StreamAndStones/' + task.id + '.md');
    }
    const laterBtn = document.querySelector('[data-action="toggle-later"]');
    if (laterBtn) laterBtn.click();
  })()`);
  await sleep(150);
  await cdp.screenshot(join(mediaDir, 'obsidian-04-ghost-materialized-and-later.png'));

  // Animated Walkthrough GIF (1140x680 @ 1x for crisp, compact GitHub playback)
  await setViewport(cdp, 1140, 680, 1);
  const gifFrames = [];
  let frameNum = 0;

  const snapFrame = async (bannerText, durationMs = 1700) => {
    frameNum++;
    await cdp.evaluate(`window.__SNS_DEMO__.setBanner(${JSON.stringify(bannerText)})`);
    await sleep(100);
    const pngPath = join(tempDir, `obs-frame-${frameNum}.png`);
    await cdp.screenshot(pngPath);
    gifFrames.push({ path: pngPath, durationMs });
  };

  // Start Fresh Brain Dump
  await navigateAndWait(cdp, `${baseUrl}/?scenario=fresh`);
  await snapFrame('Step 1/9 — Phase 1: Brain Dump (zero distractions, 1 line = 1 flat .md file)', 1500);

  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    await vm.submitDumpLine('Review release notes');
  })()`);
  await snapFrame('Step 2/9 — Captured "Review release notes" → flat .md file created immediately!', 1600);

  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    await vm.submitDumpLine('Team sync meeting');
    await vm.submitDumpLine('Ship v1 announcement');
    await vm.submitDumpLine('Clean up backlog ideas');
  })()`);
  await snapFrame('Step 3/9 — 4 thoughts captured as 4 flat .md files (0 subfolders)', 1600);

  // Move to Triage
  await cdp.evaluate(`(async () => { await window.__SNS_DEMO__.getViewModel().finishDump(); })()`);
  await snapFrame('Step 4/9 — Phase 2: Touch / Pointer Swipe Triage (← Later | Now →)', 1500);

  // Mid-swipe right visual
  await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-role="triage-card"]');
    if (card) {
      card.classList.add('is-dragging', 'swipe-now');
      card.style.transform = 'translateX(86px) rotate(4.8deg)';
    }
  })()`);
  await snapFrame('Step 5/9 — Swipe Right → Now (green glow) to schedule for today', 1300);

  // Decide Now x3, then mid-swipe left on 4th
  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    await vm.triageDecision('now');
    await vm.triageDecision('now');
    await vm.triageDecision('now');
  })()`);
  await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-role="triage-card"]');
    if (card) {
      card.classList.add('is-dragging', 'swipe-later');
      card.style.transform = 'translateX(-86px) rotate(-4.8deg)';
    }
  })()`);
  await snapFrame('Step 6/9 — Swipe Left → Later (purple glow) — file stays in the same flat folder!', 1400);

  // Finish triage → Agenda
  await cdp.evaluate(`(async () => { await window.__SNS_DEMO__.getViewModel().triageDecision('later'); })()`);
  await snapFrame('Step 7/9 — Phase 3: Agenda ("Patak és Kövek") — Liquid tasks flow from 17:23', 1600);

  // Anchor Team sync meeting at 18:00 → Ghost appears!
  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    const meeting = vm.getSnapshot().timeline.find(
      (s) => s.kind === 'task' && s.task.title === 'Team sync meeting'
    );
    if (meeting) {
      await vm.anchorStone(meeting.task.id, '18:00');
      window.__SNS_DEMO__.selectFile('StreamAndStones/' + meeting.task.id + '.md');
    }
  })()`);
  await snapFrame('Step 8/9 — Anchored 18:00 [KŐ] Stone → 7m Ghost gap & full Stone jump (no splitting!)', 2200);

  // Click Ghost card to show inline materialization
  await cdp.evaluate(`(() => {
    const ghost = document.querySelector('[data-slot-kind="ghost"]');
    if (ghost) ghost.click();
    const input = document.querySelector('[data-role="ghost-input"]');
    if (input) {
      input.value = 'Quick inbox check';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  })()`);
  await snapFrame('Step 8b/9 — 1-click Ghost Materialization: turn a 7m gap into a concrete task', 1500);

  await cdp.evaluate(`(async () => {
    const vm = window.__SNS_DEMO__.getViewModel();
    const ghostSlot = vm.getSnapshot().timeline.find((s) => s.kind === 'ghost');
    if (ghostSlot) {
      const created = await vm.materializeGhost(ghostSlot.ghost, 'Quick inbox check');
      window.__SNS_DEMO__.selectFile('StreamAndStones/' + created.id + '.md');
    }
  })()`);
  await snapFrame('Step 9a/9 — Materialized! New 7m .md file created in the flat Vault', 1800);

  // Step clock forward to 18:10 to show Present-Time Primacy
  await cdp.evaluate(`(() => {
    window.__SNS_DEMO__.setClockIso('2026-11-21T18:10:00');
  })()`);
  await snapFrame('Step 9b/9 — Present-Time Primacy: clock jumps to 18:10 → past Stone shifts to 18:10–18:40!', 2400);

  await buildGif(gifFrames, join(mediaDir, 'demo-obsidian-walkthrough.gif'));
}

async function main() {
  await mkdir(mediaDir, { recursive: true });
  const tempDir = await mkdtemp(join(tmpdir(), 'sns-media-'));
  const chromeProfile = join(tempDir, 'chrome-profile');
  await mkdir(chromeProfile, { recursive: true });

  const server = createServer(async (req, res) => {
    try {
      const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const filePath = resolve(demoDir, rel);
      const data = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  let chrome;
  let cdp;
  try {
    ({ chrome, cdp } = await launchChrome(chromeProfile));
    await captureObsidianDemos(cdp, baseUrl, tempDir);
    await captureTuiDemos(cdp, tempDir);
    process.stdout.write(`All screenshots & animated GIFs written to ${mediaDir}\n`);
  } finally {
    cdp?.close();
    if (chrome && chrome.exitCode === null) {
      const exited = new Promise((r) => chrome.once('exit', r));
      chrome.kill('SIGTERM');
      await Promise.race([exited, sleep(2000)]);
    }
    server.close();
    await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

void main();
