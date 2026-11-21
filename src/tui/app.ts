import readline from 'node:readline';
import { FsTaskRepository, PersistentEngine } from '../adapters/index.js';
import { TuiController, type KeyEvent } from './controller.js';
import { renderTui } from './render.js';

export interface RunTuiOptions {
  workspaceDir: string;
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  tickMs?: number;
}

const ENTER_ALT_SCREEN = '\x1b[?1049h\x1b[?25l';
const EXIT_ALT_SCREEN = '\x1b[?25h\x1b[?1049l';
const CLEAR_HOME = '\x1b[2J\x1b[H';

export async function runTuiApp(options: RunTuiOptions): Promise<void> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const tickMs = options.tickMs ?? 5_000;

  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(
      'Interactive TUI requires a TTY terminal. Use --dump-timeline for non-interactive output.',
    );
  }

  const repository = new FsTaskRepository(options.workspaceDir);
  const { engine, warnings } = await PersistentEngine.open(repository);
  const controller = new TuiController(engine, options.workspaceDir);

  if (warnings.length > 0) {
    controller.ui.statusMessage = `Loaded with ${warnings.length} skipped file(s).`;
    controller.ui.statusTone = 'error';
  }

  const draw = (): void => {
    const now = controller.getNow();
    const slots = controller.getTimeline();
    const cols = stdout.columns || 100;
    const rows = stdout.rows || 30;
    const frame = renderTui(
      engine.state,
      controller.ui,
      slots,
      now,
      engine.canUndo,
      engine.canRedo,
      { cols, rows },
    );
    stdout.write(CLEAR_HOME + frame);
  };

  let closed = false;
  let processing = Promise.resolve();

  await new Promise<void>((resolve) => {
    const cleanup = (): void => {
      if (closed) {
        return;
      }
      closed = true;
      clearInterval(timer);
      stdin.off('keypress', onKeypress);
      stdout.off('resize', draw);
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
      if (stdin.isTTY && typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(false);
      }
      stdin.pause();
      stdout.write(EXIT_ALT_SCREEN);
      resolve();
    };

    const onSignal = (): void => {
      cleanup();
    };

    const onKeypress = (_str: string, key: readline.Key): void => {
      if (closed) {
        return;
      }
      const event: KeyEvent = {
        name: key?.name,
        sequence: key?.sequence ?? _str,
        ctrl: key?.ctrl,
        shift: key?.shift,
        meta: key?.meta,
      };

      processing = processing
        .then(async () => {
          if (closed) {
            return;
          }
          const action = await controller.handleKey(event);
          if (action === 'quit') {
            cleanup();
          } else {
            draw();
          }
        })
        .catch((err) => {
          controller.ui.statusMessage = err instanceof Error ? err.message : String(err);
          controller.ui.statusTone = 'error';
          draw();
        });
    };

    const timer = setInterval(() => {
      if (!closed) {
        draw();
      }
    }, tickMs);

    readline.emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('keypress', onKeypress);
    stdout.on('resize', draw);
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);

    stdout.write(ENTER_ALT_SCREEN);
    draw();
  });
}
