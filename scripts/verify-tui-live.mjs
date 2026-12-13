#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENDA_HISTORY_FILENAME,
  parseTaskMarkdown,
  stringDisplayWidth,
  WORKSPACE_META_FILENAME,
} from '../dist/core/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const CLI_ENTRY = join(ROOT_DIR, 'dist', 'tui', 'cli.js');

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const CYAN = '\x1b[36m';
const DIM = '\x1b[90m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

const ANSI_STRIP_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const SYNC_START = '\x1b[?2026h';
const SYNC_END = '\x1b[?2026l';

const PY_PTY_BRIDGE = String.raw`
import base64, fcntl, json, os, pty, select, signal, struct, subprocess, sys, termios, time

cols = int(sys.argv[1])
rows = int(sys.argv[2])
cmd = sys.argv[3:]

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
env = os.environ.copy()
env.setdefault('TERM', 'xterm-256color')
proc = subprocess.Popen(cmd, stdin=slave, stdout=slave, stderr=slave, close_fds=True, env=env)
os.close(slave)

os.set_blocking(master, False)
stdin_fd = sys.stdin.fileno()
os.set_blocking(stdin_fd, False)
in_buf = b''
eof_master = False

def emit(obj):
    sys.stdout.write(json.dumps(obj) + '\n')
    sys.stdout.flush()

while True:
    rlist = []
    if not eof_master:
        rlist.append(master)
    if stdin_fd is not None:
        rlist.append(stdin_fd)
    if not rlist:
        break
    readable, _, _ = select.select(rlist, [], [], 0.05)
    if master in readable:
        try:
            chunk = os.read(master, 65536)
            if not chunk:
                eof_master = True
            else:
                emit({'event': 'data', 'b64': base64.b64encode(chunk).decode('ascii')})
        except OSError:
            eof_master = True
    if stdin_fd is not None and stdin_fd in readable:
        try:
            data = os.read(stdin_fd, 65536)
            if not data:
                stdin_fd = None
            else:
                in_buf += data
                while b'\n' in in_buf:
                    line, in_buf = in_buf.split(b'\n', 1)
                    if not line.strip():
                        continue
                    msg = json.loads(line.decode('utf-8'))
                    op = msg.get('op')
                    if op == 'write':
                        raw = base64.b64decode(msg['b64'])
                        os.write(master, raw)
                    elif op == 'resize':
                        c = int(msg['cols'])
                        r = int(msg['rows'])
                        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
                        try:
                            os.kill(proc.pid, signal.SIGWINCH)
                        except ProcessLookupError:
                            pass
                    elif op == 'kill':
                        try:
                            proc.kill()
                        except ProcessLookupError:
                            pass
        except OSError:
            stdin_fd = None
    rc = proc.poll()
    if rc is not None:
        # Drain any trailing PTY bytes
        end_drain = time.time() + 0.15
        while time.time() < end_drain:
            r2, _, _ = select.select([master], [], [], 0.02)
            if not r2:
                break
            try:
                chunk = os.read(master, 65536)
                if not chunk:
                    break
                emit({'event': 'data', 'b64': base64.b64encode(chunk).decode('ascii')})
            except OSError:
                break
        emit({'event': 'exit', 'code': rc})
        break

try:
    os.close(master)
except OSError:
    pass
`;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function stripAnsiAll(text) {
  return text.replace(ANSI_STRIP_RE, '');
}

function extractFrameLines(rawFrame) {
  const clean = stripAnsiAll(rawFrame).replace(/\r/g, '');
  return clean.split('\n');
}

class LivePtySession {
  constructor(cols, rows, args) {
    this.cols = cols;
    this.rows = rows;
    this.rawOutput = '';
    this.frames = [];
    this.pendingSyncBuf = '';
    this.exitCode = null;
    this.waiters = [];
    this.exitWaiters = [];
    this.stdoutLineBuf = '';

    this.proc = spawn(
      'python3',
      ['-u', '-c', PY_PTY_BRIDGE, String(cols), String(rows), 'node', CLI_ENTRY, ...args],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    this.stderr = '';
    this.proc.stderr.on('data', (chunk) => {
      this.stderr += chunk.toString('utf8');
    });

    this.proc.stdout.on('data', (chunk) => {
      this.stdoutLineBuf += chunk.toString('utf8');
      let nl;
      while ((nl = this.stdoutLineBuf.indexOf('\n')) !== -1) {
        const line = this.stdoutLineBuf.slice(0, nl).trim();
        this.stdoutLineBuf = this.stdoutLineBuf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.event === 'data') {
          const decoded = Buffer.from(msg.b64, 'base64').toString('utf8');
          this.rawOutput += decoded;
          this.pendingSyncBuf += decoded;
          let endIdx;
          while ((endIdx = this.pendingSyncBuf.indexOf(SYNC_END)) !== -1) {
            const startIdx = this.pendingSyncBuf.lastIndexOf(SYNC_START, endIdx);
            const rawFrame =
              startIdx !== -1
                ? this.pendingSyncBuf.slice(startIdx + SYNC_START.length, endIdx)
                : this.pendingSyncBuf.slice(0, endIdx);
            this.pendingSyncBuf = this.pendingSyncBuf.slice(endIdx + SYNC_END.length);
            const lines = extractFrameLines(rawFrame);
            const text = lines.join('\n');
            this.frames.push({ lines, text, raw: rawFrame });
          }
          this.notifyWaiters();
        } else if (msg.event === 'exit') {
          this.exitCode = msg.code;
          for (const resolve of this.exitWaiters.splice(0)) {
            resolve(msg.code);
          }
          this.notifyWaiters();
        }
      }
    });
  }

  get latestFrame() {
    return this.frames[this.frames.length - 1] ?? null;
  }

  notifyWaiters() {
    const latest = this.latestFrame;
    if (!latest) return;
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const waiter = this.waiters[i];
      if (this.frames.length > waiter.minFrameCount && waiter.pred(latest)) {
        clearTimeout(waiter.timer);
        this.waiters.splice(i, 1);
        waiter.resolve(latest);
      }
    }
  }

  send(data) {
    const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    this.proc.stdin.write(`${JSON.stringify({ op: 'write', b64: buf.toString('base64') })}\n`);
  }

  waitForFrame(pred, { timeoutMs = 4000, requireNewFrame = false, label = 'condition' } = {}) {
    const minFrameCount = requireNewFrame ? this.frames.length : 0;
    const latest = this.latestFrame;
    if (!requireNewFrame && latest && pred(latest)) {
      return Promise.resolve(latest);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.timer === timer);
        if (idx !== -1) this.waiters.splice(idx, 1);
        const snap = this.latestFrame ? this.latestFrame.text : '(no frames received)';
        reject(
          new Error(
            `Timed out (${timeoutMs}ms) waiting for TUI frame [${label}]. Last frame:\n${snap}\nstderr: ${this.stderr}`,
          ),
        );
      }, timeoutMs);
      this.waiters.push({ pred, resolve, timer, minFrameCount });
    });
  }

  waitForExit(timeoutMs = 4000) {
    if (this.exitCode !== null) {
      return Promise.resolve(this.exitCode);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const snap = this.latestFrame ? this.latestFrame.text : '(no frames)';
        reject(new Error(`Timed out (${timeoutMs}ms) waiting for TUI exit. Last frame:\n${snap}`));
      }, timeoutMs);
      this.exitWaiters.push((code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });
  }

  async kill() {
    if (this.exitCode === null) {
      try {
        this.proc.stdin.write(`${JSON.stringify({ op: 'kill' })}\n`);
      } catch {
        // ignore
      }
      await Promise.race([this.waitForExit(1500).catch(() => {}), sleep(500)]);
    }
    try {
      this.proc.stdin.end();
    } catch {
      // ignore
    }
  }
}

function formatFutureDue(minutesAhead) {
  const now = new Date();
  const target = new Date(now.getTime() + minutesAhead * 60_000);
  const hh = String(target.getHours()).padStart(2, '0');
  const mm = String(target.getMinutes()).padStart(2, '0');
  if (
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate()
  ) {
    return `${hh}:${mm}`;
  }
  const yyyy = String(target.getFullYear()).padStart(4, '0');
  const mo = String(target.getMonth() + 1).padStart(2, '0');
  const dd = String(target.getDate()).padStart(2, '0');
  return `${yyyy}-${mo}-${dd}T${hh}:${mm}:00`;
}

async function listTaskMdFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter(
      (e) =>
        e.isFile() &&
        e.name.endsWith('.md') &&
        e.name !== WORKSPACE_META_FILENAME &&
        e.name !== AGENDA_HISTORY_FILENAME &&
        !e.name.startsWith('agenda-'),
    )
    .map((e) => e.name)
    .sort();
}

let passed = 0;
let failed = 0;

async function check(num, title, fn) {
  try {
    const details = await fn();
    passed++;
    process.stdout.write(`${GREEN}✓ PASS${RESET} ${BOLD}Check ${num}${RESET} — ${title}\n`);
    if (details) {
      for (const line of details.split('\n')) {
        process.stdout.write(`       ${DIM}${line}${RESET}\n`);
      }
    }
  } catch (err) {
    failed++;
    process.stdout.write(`${RED}✗ FAIL${RESET} ${BOLD}Check ${num}${RESET} — ${title}\n`);
    process.stdout.write(`       ${RED}${err instanceof Error ? err.message : String(err)}${RESET}\n`);
  }
}

async function run() {
  const rootTmp = await mkdtemp(join(tmpdir(), 'sns-tui-live-'));
  const wsMain = join(rootTmp, 'workspace');
  await mkdir(wsMain, { recursive: true });

  process.stdout.write(
    `\n${BOLD}${CYAN}Stream & Stones — Live Interactive TUI (PTY) E2E Verification${RESET}\n`,
  );
  process.stdout.write(`${DIM}Temp workspace: ${rootTmp}${RESET}\n\n`);

  const cfgMain = join(rootTmp, 'settings-main.json');
  await writeFile(cfgMain, JSON.stringify({ recordAgendaHistory: true }, null, 2), 'utf8');

  let session = null;
  const footerSnapshots = [];

  try {
    session = new LivePtySession(80, 24, [wsMain, '--config', cfgMain]);

    await check(1, 'Brain Dump + fast Esc (<150ms) Vim chord + flat .md files (0 subfolders)', async () => {
      await session.waitForFrame((f) => f.text.includes('Write a thought'), {
        label: 'initial Brain Dump',
      });
      for (const title of ['Alpha task', 'Team sync meeting', 'Beta writeup']) {
        session.send(`${title}\r`);
        await session.waitForFrame((f) => f.text.includes(title), {
          label: `capture "${title}"`,
        });
      }
      // Press standalone Esc then after 120ms (< Node's 500ms default, > 50ms TUI timeout) press '2' for Triage
      session.send('\x1b');
      await session.waitForFrame((f) => f.text.includes('[NORMAL]'), {
        label: 'Esc into Dump Normal mode',
        timeoutMs: 1500,
      });
      await sleep(70);
      session.send('2');
      const triageFrame = await session.waitForFrame(
        (f) => f.text.includes('1 / 3') && f.text.includes('Alpha task'),
        { label: 'fast Esc -> 2 switches to Triage' },
      );

      const entries = await readdir(wsMain, { withFileTypes: true });
      const subfolders = entries.filter((e) => e.isDirectory());
      const mdFiles = await listTaskMdFiles(wsMain);
      assert(subfolders.length === 0, `Expected 0 subfolders, got ${subfolders.length}`);
      assert(mdFiles.length === 3, `Expected 3 flat .md files, got ${mdFiles.length}`);
      const parsed = parseTaskMarkdown(await readFile(join(wsMain, mdFiles[0]), 'utf8'));
      assert(parsed.status === 'todo' && parsed.duration === 30, 'Invalid YAML defaults');
      assert(triageFrame.lines.length === 24, `Expected 24 rows, got ${triageFrame.lines.length}`);
      return `3 flat .md files (0 subfolders); fast Esc -> Normal -> 2 switched to Triage cleanly`;
    });

    await check(2, 'Triage Accept All + Stone anchor + Ghost materialization + disk-synced Undo/Redo', async () => {
      session.send('A');
      const agendaFrame = await session.waitForFrame(
        (f) => f.text.includes('[TASK]') && f.text.includes('Beta writeup'),
        { label: 'Accept All into Agenda' },
      );
      footerSnapshots.push(['agenda-default', agendaFrame.lines[agendaFrame.lines.length - 1], '?: keys']);

      // Move to Team sync meeting (index 1) and schedule Stone 45m from now -> creates ~15m Ghost after 30m Alpha task
      session.send('j');
      await session.waitForFrame((f) => f.text.includes('▸ ') && f.lines.some((l) => l.includes('▸') && l.includes('Team sync meeting')), {
        label: 'select Team sync meeting',
      });
      const dueHHMM = formatFutureDue(45);
      session.send(`S\x15${dueHHMM}\r`);
      await session.waitForFrame(
        (f) => f.text.includes('[STONE]') && f.text.includes('[GHOST] Ghost gap'),
        { label: `Stone at ${dueHHMM} with Ghost gap` },
      );

      // Select Ghost (index 1) and materialize it
      session.send('g');
      await sleep(40);
      session.send('j');
      await session.waitForFrame((f) => f.lines.some((l) => l.includes('▸') && l.includes('[GHOST]')), {
        label: 'select Ghost slot',
      });
      session.send('mQuick gap fill\r');
      await session.waitForFrame(
        (f) => f.text.includes('Quick gap fill') && !f.text.includes('[GHOST]'),
        { label: 'Ghost materialized' },
      );
      const mdAfterMat = await listTaskMdFiles(wsMain);
      assert(mdAfterMat.length === 4, `Expected 4 .md files after Ghost materialize, got ${mdAfterMat.length}`);

      // Undo removes the materialized .md file and restores Ghost
      session.send('u');
      await session.waitForFrame((f) => f.text.includes('[GHOST] Ghost gap'), {
        label: 'Undo restores Ghost',
      });
      const mdAfterUndo = await listTaskMdFiles(wsMain);
      assert(mdAfterUndo.length === 3, `Expected 3 .md files after Undo, got ${mdAfterUndo.length}`);

      // Redo then Undo back to clean state
      session.send('\x12'); // Ctrl+r
      await session.waitForFrame((f) => f.text.includes('Quick gap fill'), {
        label: 'Redo re-materializes Ghost',
      });
      session.send('u');
      await session.waitForFrame((f) => f.text.includes('[GHOST] Ghost gap'), {
        label: 'Undo back to 3 tasks + Ghost',
      });
      return `Stone @ ${dueHHMM} created Ghost -> materialized 4th .md -> Undo/Redo synced disk`;
    });

    await check(3, 'completedAt pinning (123) + persistent Hide Done badge (129) + agenda-history.md', async () => {
      session.send('g'); // slot 0 = Alpha task
      await session.waitForFrame((f) => f.lines.some((l) => l.includes('▸') && l.includes('Alpha task')), {
        label: 'select Alpha task',
      });
      session.send('x');
      await session.waitForFrame((f) => f.text.includes('[DONE]') && f.text.includes('Alpha task (0m)'), {
        label: 'Alpha task marked done',
      });

      // Verify completedAt persisted in Alpha task .md file and agenda-history.md recorded
      const mdFiles = await listTaskMdFiles(wsMain);
      const alphaFile = mdFiles.find((f) => f.includes('alpha-task'));
      assert(alphaFile, 'Alpha task file missing');
      const alphaRaw = await readFile(join(wsMain, alphaFile), 'utf8');
      assert(alphaRaw.includes('completedAt:'), 'Expected completedAt persisted in YAML frontmatter');
      const historyRaw = await readFile(join(wsMain, AGENDA_HISTORY_FILENAME), 'utf8');
      assert(historyRaw.includes('Alpha task'), 'Expected Alpha task logged in agenda-history.md');

      // Press H to hide completed tasks, then press j so selection moves & status changes -> top-line badge stays visible
      session.send('H');
      await session.waitForFrame(
        (f) => f.text.includes('1 done hidden · H: show') && !f.text.includes('[DONE]'),
        { label: 'Hide Done badge shown' },
      );
      const countBeforeNav = session.frames.length;
      session.send('j');
      const afterNav = await session.waitForFrame(
        (f) =>
          session.frames.length > countBeforeNav &&
          f.text.includes('1 done hidden · H: show') &&
          !f.text.includes('[DONE]'),
        { label: 'Hide Done badge persists after navigation' },
      );
      assert(afterNav.text.includes('1 done hidden · H: show'), 'Hide Done indicator vanished');

      // Defer Beta writeup -> open Later (L) -> verify 80x24 footer (`D: remove`), remove non-destructively (D), Undo (u), Promote (P) (178, 179)
      session.send('G');
      await session.waitForFrame((f) => f.lines.some((l) => l.includes('▸') && l.includes('Beta writeup')), {
        label: 'select Beta writeup before defer',
      });
      session.send('d');
      await session.waitForFrame((f) => f.text.includes('Later 1'), {
        label: 'defer Beta writeup to Later',
      });
      session.send('L');
      const laterFrame = await session.waitForFrame(
        (f) => f.text.includes('Later (1)') && f.text.includes('Beta writeup') && f.text.includes('D: remove'),
        { label: 'Later drawer open with D: remove footer' },
      );
      footerSnapshots.push(['later-drawer', laterFrame.lines[laterFrame.lines.length - 1], 'D: remove']);

      session.send('D');
      await session.waitForFrame(
        (f) => f.text.includes('Removed "Beta writeup" from Later') && f.text.includes('Nothing deferred.'),
        { label: 'D removes Beta writeup from Later non-destructively' },
      );
      const mdAfterLaterRemove = await listTaskMdFiles(wsMain);
      assert(
        mdAfterLaterRemove.some((f) => f.includes('beta-writeup')),
        'Beta writeup .md file must remain intact on disk after D removal from Later',
      );
      // Wait for trailing meta debounce to flush agenda-history.md on disk
      let historyAfterLaterRemove = '';
      const historyDeadline = Date.now() + 2500;
      while (Date.now() < historyDeadline) {
        historyAfterLaterRemove = await readFile(join(wsMain, AGENDA_HISTORY_FILENAME), 'utf8').catch(() => '');
        if (historyAfterLaterRemove.includes('from later')) {
          break;
        }
        await sleep(80);
      }
      assert(
        historyAfterLaterRemove.includes('from later'),
        `Expected non-destructive Later removal logged in agenda-history.md, got:\n${historyAfterLaterRemove}`,
      );

      session.send('u');
      await session.waitForFrame((f) => f.text.includes('Later (1)') && f.text.includes('Beta writeup'), {
        label: 'Undo restores Beta writeup into Later',
      });
      session.send('l');
      await session.waitForFrame((f) => f.text.includes('Nothing deferred.'), {
        label: 'Promote Beta writeup back to Now',
      });
      session.send('L');
      await session.waitForFrame((f) => f.text.includes('Beta writeup') && f.text.includes('1 done hidden · H: show'), {
        label: 'Close Later drawer back to Agenda',
      });

      return `completedAt written, agenda-history.md logged, Hide Done persisted, Later D-remove + Undo + Promote verified`;
    });

    await check(4, 'Arrange Mode (130), locked-slot skip, Mark/Group 0m rollup & Sub-Agenda Elevate/Ungroup (133)', async () => {
      session.send('H'); // show done again
      await session.waitForFrame((f) => f.text.includes('[DONE]'), { label: 'Show done again' });
      // Navigate cursor onto the [STONE] slot before entering Arrange Mode
      session.send('g');
      await sleep(40);
      for (let step = 0; step < 5; step++) {
        const cur = session.latestFrame;
        if (cur && cur.lines.some((l) => l.includes('▸') && l.includes('[STONE]'))) {
          break;
        }
        session.send('j');
        await sleep(50);
      }
      await session.waitForFrame(
        (f) => f.lines.some((l) => l.includes('▸') && l.includes('[STONE]')),
        { label: 'select Stone slot before Arrange Mode' },
      );
      session.send('M'); // Enter Arrange Mode while on anchored Stone
      const arrFrame = await session.waitForFrame(
        (f) => f.text.includes('[ARRANGE] j/k: move') && f.text.includes('· ') && f.text.includes('≡ '),
        { label: 'Arrange Mode banner + handles' },
      );
      footerSnapshots.push(['agenda-arrange', arrFrame.lines[arrFrame.lines.length - 1], 'M/Esc: done']);

      // Pressing j on anchored Stone skips cursor forward (never trapped!)
      session.send('j');
      await session.waitForFrame((f) => f.text.includes('Skipped anchored Stone (unanchor to move).'), {
        label: 'Arrange skips locked Stone',
      });

      // Jump to Beta writeup (bottom liquid task), mark it (v), open Group overlay (p)
      session.send('G');
      await session.waitForFrame((f) => f.lines.some((l) => l.includes('▸') && l.includes('Beta writeup')), {
        label: 'select Beta writeup',
      });
      session.send('v');
      const markedFrame = await session.waitForFrame(
        (f) => f.text.includes('[●]') && f.text.includes('1 marked'),
        { label: 'mark Beta writeup' },
      );
      footerSnapshots.push(['agenda-arrange-marked', markedFrame.lines[markedFrame.lines.length - 1], 'Esc: clear']);

      session.send('p');
      const groupOpen = await session.waitForFrame((f) => f.text.includes('Group into:'), {
        label: 'Group overlay open',
      });
      footerSnapshots.push(['group-tasks', groupOpen.lines[groupOpen.lines.length - 1], 'Esc: cancel']);

      session.send('Sprint Group\r');
      const groupedFrame = await session.waitForFrame(
        (f) => f.text.includes('Sprint Group (30m · 1 link)'),
        { label: '0m Group created with clean (30m · 1 link) badge' },
      );
      assert(!groupedFrame.text.includes('+30m'), 'Misleading +30m rollup still shown');
      assert(!groupedFrame.text.includes('1 links'), 'Plural typo "1 links" still shown');

      // Exit Arrange Mode, open Inspector (i) to verify read-only timed Sub-Agenda preview (170/172),
      // close Inspector (i), open Sub-Agenda (>), elevate Beta writeup (U), exit Sub-Agenda (<)
      session.send('\x1b');
      await session.waitForFrame((f) => f.text.includes('Scroll mode restored.'), {
        label: 'exit Arrange mode',
      });
      session.send('i');
      const previewFrame = await session.waitForFrame(
        (f) =>
          f.text.includes('Inspector — Sprint Group') &&
          f.text.includes('Sub-Agenda preview:') &&
          f.text.includes('Beta writeup (30m)'),
        { label: 'Inspector read-only Sub-Agenda preview on Sprint Group' },
      );
      assert(
        previewFrame.lines.length === 24,
        `Expected 24 rows with Inspector Sub-Agenda preview, got ${previewFrame.lines.length}`,
      );
      session.send('i');
      await session.waitForFrame((f) => !f.text.includes('Inspector — Sprint Group'), {
        label: 'close Inspector before opening Sub-Agenda',
      });
      session.send('>');
      await session.waitForFrame(
        (f) => f.text.includes('Agenda › Sprint Group') && f.text.includes('Beta writeup'),
        { label: 'open Sprint Group Sub-Agenda' },
      );
      session.send('U');
      await session.waitForFrame((f) => f.text.includes('Elevated 1 task(s) to root Agenda.'), {
        label: 'elevate Beta writeup to root',
      });
      session.send('<');
      await session.waitForFrame(
        (f) => f.text.includes('Returned to Agenda.') && f.text.includes('Beta writeup'),
        { label: 'return to root Agenda' },
      );
      return `Arrange banner+≡/· handles, locked-slot skip, "(30m · 1 link)", Inspector Sub-Agenda preview, Sub-Agenda & Elevate verified`;
    });

    await check(5, 'Load File fuzzy + ^t folder tree (132) + Replace prompt (122) + timestamped snapshot (131)', async () => {
      const plansDir = join(wsMain, 'plans');
      await mkdir(plansDir, { recursive: true });
      await writeFile(
        join(plansDir, 'daily.md'),
        '# Daily Plan\n- [ ] Ship release checklist\n',
        'utf8',
      );

      session.send('f');
      await session.waitForFrame(
        (f) => f.text.includes('Load .md → Agenda') && f.text.includes('plans/daily.md'),
        { label: 'Load File fuzzy overlay' },
      );
      session.send('\x14'); // Ctrl+t -> Folder Tree
      const treeFrame = await session.waitForFrame(
        (f) => f.text.includes('[Tree]') && f.text.includes('plans/'),
        { label: 'Load File ^t folder tree' },
      );
      footerSnapshots.push(['load-file-tree', treeFrame.lines[treeFrame.lines.length - 1], 'Esc: cancel']);

      session.send('\x14'); // Ctrl+t -> Fuzzy
      await session.waitForFrame((f) => f.text.includes('[Fuzzy]'), { label: 'back to Fuzzy' });
      session.send('daily\r');
      const promptFrame = await session.waitForFrame(
        (f) => f.text.includes('[R]eplace') && f.text.includes('[A]ppend'),
        { label: 'Replace/Append prompt on non-empty Agenda' },
      );
      footerSnapshots.push(['triage-finish', promptFrame.lines[promptFrame.lines.length - 1], 'u: undo load']);

      session.send('r');
      await session.waitForFrame(
        (f) => f.text.includes('Ship release checklist') && f.text.includes('snapshot saved'),
        { label: 'Replace executed with snapshot' },
      );
      const allFiles = await readdir(wsMain);
      const snapFile = allFiles.find((name) => /^agenda-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.md$/.test(name));
      assert(snapFile, `Expected second-precision agenda snapshot file in ${allFiles.join(', ')}`);
      return `^t tree + fuzzy loaded plans/daily.md -> Replace wrote ${snapFile}`;
    });

    await check(6, 'Standard 80x24 zero footer-hint clipping across all core modes', async () => {
      assert(footerSnapshots.length === 7, `Expected 7 captured 80x24 footers, got ${footerSnapshots.length}`);
      for (const [label, line, required] of footerSnapshots) {
        assert(!line.endsWith('…'), `80x24 footer clipped in ${label}: "${line}"`);
        assert(line.includes(required), `80x24 footer in ${label} missing "${required}": "${line}"`);
        assert(stringDisplayWidth(line) <= 80, `80x24 footer in ${label} exceeded 80 cols`);
      }
      return `All ${footerSnapshots.length}/7 core 80x24 footers unclipped with exit/help keys visible`;
    });

    await check(7, 'External fs.watch live reload + fast Esc->q->y clean terminal teardown', async () => {
      const mdFiles = await listTaskMdFiles(wsMain);
      const shipFile = mdFiles.find((f) => f.includes('ship-release-checklist'));
      assert(shipFile, 'Ship release checklist task file missing');
      const fullPath = join(wsMain, shipFile);
      const raw = await readFile(fullPath, 'utf8');
      await writeFile(
        fullPath,
        raw
          .replace('title: "Ship release checklist"', 'title: "Shipped via disk watch"')
          .replace('duration: 30', 'duration: 15'),
        'utf8',
      );
      await session.waitForFrame(
        (f) => f.text.includes('Shipped via disk watch') && f.text.includes('(15m)'),
        { label: 'fs.watch live external disk sync', timeoutMs: 4000 },
      );

      // Open Help (?), close with standalone Esc + fast 120ms -> q -> y
      session.send('?');
      await session.waitForFrame((f) => f.text.includes('Stream & Stones — Vim Keybindings'), {
        label: 'Help overlay open',
      });
      session.send('\x1b');
      await sleep(120);
      session.send('q');
      await session.waitForFrame((f) => f.text.includes('Quit Stream & Stones?'), {
        label: 'fast Esc -> q opens Quit confirmation',
      });
      session.send('y');
      const rc = await session.waitForExit(4000);
      assert(rc === 0, `Expected clean exit code 0, got ${rc}`);
      assert(session.rawOutput.includes('\x1b[?1049h'), 'Missing alt-screen enter sequence');
      assert(session.rawOutput.includes('\x1b[?1049l'), 'Missing alt-screen exit sequence');
      assert(session.rawOutput.includes('\x1b[?25h'), 'Missing cursor-restore sequence');
      const metaRaw = await readFile(join(wsMain, WORKSPACE_META_FILENAME), 'utf8');
      const shipId = shipFile.replace(/\.md$/, '');
      assert(metaRaw.includes(shipId), `Expected ${shipId} persisted in stream-and-stones.md`);
      session = null;
      return `fs.watch updated title+15m live; fast Esc->q->y exited 0 with alt-screen & cursor restored`;
    });

    await check(8, 'Live hu (80x24) & de (40x14) localized PTY rendering with bounded line widths (127)', async () => {
      const summaries = [];
      for (const spec of [
        {
          locale: 'hu',
          cols: 80,
          rows: 24,
          headerTokens: ['Gyűjtés', 'Szűrés', 'Napirend'],
          bodyTokens: ['[KÉSZ]', '[SZELLEM]', 'Szellemrés', '[KŐ]', '[FELADAT]'],
        },
        {
          locale: 'de',
          cols: 40,
          rows: 14,
          headerTokens: ['Sammeln', 'Tri', 'Ag'],
          bodyTokens: ['[ERLEDIGT]', '[GEIST]', '[STEIN]', '[AUFGABE]'],
        },
      ]) {
        const wsLoc = join(rootTmp, `ws-${spec.locale}`);
        await mkdir(wsLoc, { recursive: true });
        const cfgLoc = join(rootTmp, `cfg-${spec.locale}.json`);
        await writeFile(cfgLoc, JSON.stringify({ locale: spec.locale }, null, 2), 'utf8');

        const locSession = new LivePtySession(spec.cols, spec.rows, [wsLoc, '--config', cfgLoc]);
        try {
          await locSession.waitForFrame((f) => f.text.includes(spec.headerTokens[0]), {
            label: `${spec.locale} initial header`,
          });
          locSession.send('Done task\r');
          await locSession.waitForFrame((f) => f.text.includes('Done task'), { label: `${spec.locale} dump 1` });
          locSession.send('Stone meeting\r');
          await locSession.waitForFrame((f) => f.text.includes('Stone meeting'), { label: `${spec.locale} dump 2` });
          locSession.send('Liquid task\r');
          await locSession.waitForFrame((f) => f.text.includes('Liquid task'), { label: `${spec.locale} dump 3` });
          locSession.send('\t');
          await locSession.waitForFrame((f) => f.text.includes('1 / 3'), { label: `${spec.locale} triage` });
          locSession.send('A');
          await locSession.waitForFrame((f) => f.text.includes('Liquid task'), { label: `${spec.locale} agenda` });
          locSession.send('x'); // mark Done task done
          await locSession.waitForFrame((f) => f.text.includes(spec.bodyTokens[0]), { label: `${spec.locale} done tag` });
          // Select Stone meeting specifically (pinned done may sort after current-minute tasks)
          locSession.send('g');
          await sleep(40);
          for (let step = 0; step < 3; step++) {
            const cur = locSession.latestFrame;
            if (cur && cur.lines.some((l) => l.includes('▸') && l.includes('Stone meeting'))) {
              break;
            }
            locSession.send('j');
            await sleep(50);
          }
          await locSession.waitForFrame(
            (f) => f.lines.some((l) => l.includes('▸') && l.includes('Stone meeting')),
            { label: `${spec.locale} select Stone meeting` },
          );
          const due = formatFutureDue(45);
          locSession.send(`S\x15${due}\r`);
          const frame = await locSession.waitForFrame(
            (f) => spec.bodyTokens.every((tok) => f.text.includes(tok)),
            { label: `${spec.locale} localized tags (${spec.bodyTokens.join(', ')})` },
          );
          assert(frame.lines.length === spec.rows, `${spec.locale}: expected ${spec.rows} rows, got ${frame.lines.length}`);
          for (const tok of spec.headerTokens) {
            assert(frame.lines[0].includes(tok), `${spec.locale}: header missing "${tok}": ${frame.lines[0]}`);
          }
          for (const [idx, line] of frame.lines.entries()) {
            const w = stringDisplayWidth(line);
            assert(w <= spec.cols, `${spec.locale} ${spec.cols}x${spec.rows} line ${idx + 1} width ${w} > ${spec.cols}: "${line}"`);
          }
          locSession.send('q');
          await locSession.waitForFrame((f) => f.text.includes('[y/N]'), { label: `${spec.locale} quit prompt` });
          locSession.send('y');
          const rc = await locSession.waitForExit(3000);
          assert(rc === 0, `${spec.locale} expected exit code 0, got ${rc}`);
          summaries.push(`${spec.locale} ${spec.cols}x${spec.rows}: OK`);
        } finally {
          await locSession.kill();
        }
      }
      return summaries.join(' · ');
    });

    // ── Check 9: Vault/folder-scoped read-only Quick-Add external notes (126, 159) ──
    await check(9, 'Shared-vault quickAddScope read-only external Quick-Add + Undo (126, 159)', async () => {
      const vaultRoot = join(rootTmp, 'SharedVault');
      const tasksDir = join(vaultRoot, 'StreamAndStones');
      const projectsDir = join(vaultRoot, 'Projects');
      const archiveDir = join(vaultRoot, 'Archive');
      await mkdir(join(vaultRoot, '.obsidian'), { recursive: true });
      await mkdir(tasksDir, { recursive: true });
      await mkdir(projectsDir, { recursive: true });
      await mkdir(archiveDir, { recursive: true });

      const roadmapFile = join(projectsDir, 'Q4-Roadmap.md');
      const roadmapOriginal = '# Q4 Roadmap\n\nExternal read-only note body.\n';
      await writeFile(roadmapFile, roadmapOriginal, 'utf8');
      await writeFile(join(archiveDir, 'Q4-Archive.md'), '# Archived\n', 'utf8');

      const cfgVault = join(rootTmp, 'cfg-quickadd-scope.json');
      await writeFile(
        cfgVault,
        JSON.stringify(
          {
            quickAddScope: 'folders',
            quickAddFolders: ['Projects'],
            quickAddExcludeFolders: ['Archive'],
          },
          null,
          2,
        ),
        'utf8',
      );

      const extSession = new LivePtySession(80, 24, [tasksDir, '--config', cfgVault]);
      try {
        await extSession.waitForFrame((f) => f.text.includes('Write a thought'), {
          label: 'Check 9 initial dump',
        });
        extSession.send('Seed task\r');
        await extSession.waitForFrame((f) => f.text.includes('Seed task'), {
          label: 'Check 9 dump capture',
        });
        extSession.send('\t');
        await extSession.waitForFrame((f) => f.text.includes('1 / 1'), {
          label: 'Check 9 triage',
        });
        extSession.send('l');
        await extSession.waitForFrame((f) => f.text.includes('Seed task') && f.text.includes('[TASK]'), {
          label: 'Check 9 agenda',
        });

        // Quick-add `a`, type `Q4`, select external `[Note]` match with Down arrow
        extSession.send('a');
        await extSession.waitForFrame((f) => f.text.includes('Add below cursor'), {
          label: 'Check 9 quick-add prompt',
        });
        extSession.send('Q4');
        await extSession.waitForFrame((f) => f.text.includes('[1/2] Create new: "Q4"'), {
          label: 'Check 9 single scoped match (Archive excluded)',
        });
        extSession.send('\x1b[B'); // ArrowDown -> select external note
        const pickFrame = await extSession.waitForFrame(
          (f) => f.text.includes('Add [Note]: "Q4-Roadmap" <Projects>'),
          { label: 'Check 9 external [Note] suggestion' },
        );
        assert(!pickFrame.text.includes('Q4-Archive'), 'Excluded Archive note must not appear in Quick-Add');
        const pickFooter = pickFrame.lines[pickFrame.lines.length - 1];
        assert(
          !pickFooter.endsWith('…') && pickFooter.includes('Esc: cancel'),
          `External Quick-Add 80x24 footer clipped: "${pickFooter}"`,
        );

        // Press Enter -> adds external note to Agenda without modifying Projects/Q4-Roadmap.md
        extSession.send('\r');
        await extSession.waitForFrame(
          (f) => f.text.includes('Added external note "Q4-Roadmap"') && f.text.includes('Q4-Roadmap'),
          { label: 'Check 9 external note added to Agenda' },
        );

        // Press `u` -> Undo removes external note cleanly, then quit cleanly
        extSession.send('u');
        await extSession.waitForFrame((f) => f.text.includes('Undid last action.'), {
          label: 'Check 9 undo external add',
        });
        // Re-do (`Ctrl+r`) so we verify persisted `## External` in stream-and-stones.md after flush/exit
        extSession.send('\x12');
        await extSession.waitForFrame((f) => f.text.includes('Q4-Roadmap'), {
          label: 'Check 9 redo external add',
        });

        // Press `E`, enter bare `stream-and-stones` -> reserved-file export guard refuses overwrite (160)
        extSession.send('E\x15stream-and-stones\r');
        await extSession.waitForFrame(
          (f) => f.text.includes('Refusing to overwrite reserved workspace file'),
          { label: 'Check 9 reserved export guard' },
        );

        // Press `E`, enter `Exports/agenda-live` -> shared-vault export writes `<vault>/Exports/agenda-live.md` (161)
        extSession.send('E\x15Exports/agenda-live\r');
        await extSession.waitForFrame(
          (f) => f.text.includes('Exported Agenda') && f.text.includes('agenda-live.md'),
          { label: 'Check 9 shared-vault folder export' },
        );

        // Press `f` -> shared-vault Load .md lists both `Exports/agenda-live.md` and `Projects/Q4-Roadmap.md` (161)
        extSession.send('f');
        const sharedLoadFrame = await extSession.waitForFrame(
          (f) =>
            f.text.includes('Exports/agenda-live.md') &&
            f.text.includes('Projects/Q4-Roadmap.md'),
          { label: 'Check 9 shared-vault Load .md candidates' },
        );
        assert(
          !sharedLoadFrame.text.includes('StreamAndStones/'),
          'Shared-vault Load .md must not duplicate StreamAndStones/ entries',
        );
        extSession.send('\x1b');
        await sleep(100);

        extSession.send('q');
        await extSession.waitForFrame((f) => f.text.includes('[y/N]'), { label: 'Check 9 quit confirm' });
        extSession.send('y');
        const rc = await extSession.waitForExit(3000);
        assert(rc === 0, `Check 9 expected exit code 0, got ${rc}`);

        // External file must remain 100% untouched on disk; workspace meta must persist `Projects/Q4-Roadmap.md`
        assert(
          (await readFile(roadmapFile, 'utf8')) === roadmapOriginal,
          'External read-only note must never be modified on disk',
        );
        const exportedVaultRaw = await readFile(
          join(vaultRoot, 'Exports', 'agenda-live.md'),
          'utf8',
        );
        assert(
          exportedVaultRaw.includes('Seed task'),
          'Expected shared-vault export written under <vault>/Exports/agenda-live.md',
        );
        const metaRaw = await readFile(join(tasksDir, WORKSPACE_META_FILENAME), 'utf8');
        assert(
          metaRaw.includes('Projects/Q4-Roadmap.md'),
          `Expected Projects/Q4-Roadmap.md in ${WORKSPACE_META_FILENAME}`,
        );
        const tasksDirFiles = await readdir(tasksDir);
        assert(
          !tasksDirFiles.some((f) => f.toLowerCase().includes('q4-roadmap')) &&
            !tasksDirFiles.includes('Exports'),
          `Must not create proxy .md or Exports subfolder in tasks folder: ${tasksDirFiles.join(', ')}`,
        );
        return 'Projects/Q4-Roadmap.md added via [Note], shared-vault Exports/agenda-live.md exported & listed in Load .md, 0 tasksFolder leaks';
      } finally {
        await extSession.kill();
      }
    });
  } finally {
    if (session) {
      await session.kill();
    }
    await rm(rootTmp, { recursive: true, force: true });
  }

  process.stdout.write('\n');
  if (failed === 0) {
    process.stdout.write(`${GREEN}${BOLD}ALL ${passed}/${passed} LIVE TUI (PTY) CHECKS VERIFIED!${RESET}\n\n`);
  } else {
    process.stdout.write(`${RED}${BOLD}${failed} FAILED, ${passed} PASSED.${RESET}\n\n`);
    process.exitCode = 1;
  }
}

void run();
