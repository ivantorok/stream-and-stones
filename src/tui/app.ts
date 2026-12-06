import { spawnSync } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import readline from 'node:readline';
import { FsTaskRepository, PersistentEngine } from '../adapters/index.js';
import { AGENDA_HISTORY_FILENAME, type CoreSettings } from '../core/index.js';
import { canonicalizeTuiKeyEvent, TuiController, type KeyEvent } from './controller.js';
import {
  getProcessShutdownSignals,
  normalizeWatchFilename,
  resolveExternalEditorInvocation,
  shouldIgnoreWatchFilename,
} from './platform.js';
import { renderTui } from './render.js';

export const TUI_ESCAPE_CODE_TIMEOUT_MS = 50;

export interface RunTuiOptions {
  workspaceDir: string;
  settings?: Partial<CoreSettings>;
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  tickMs?: number;
}

const ENTER_ALT_SCREEN = '\x1b[?1049h\x1b[?25l';
const EXIT_ALT_SCREEN = '\x1b[?25h\x1b[?1049l';
const SYNC_START = '\x1b[?2026h';
const SYNC_END = '\x1b[?2026l';
const CURSOR_HOME = '\x1b[H';
const CLEAR_EOL = '\x1b[K';
const CLEAR_BELOW = '\x1b[J';

function formatSynchronizedFrame(frame: string): string {
  const lines = frame.split('\n').join(`${CLEAR_EOL}\n`);
  return `${SYNC_START}${CURSOR_HOME}${lines}${CLEAR_EOL}${CLEAR_BELOW}${SYNC_END}`;
}

export async function runTuiApp(options: RunTuiOptions): Promise<void> {
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const rawTickMs = options.tickMs ?? options.settings?.tickIntervalMs ?? 5_000;
  const tickMs =
    Number.isFinite(rawTickMs) && rawTickMs > 0
      ? Math.max(100, Math.min(Math.floor(rawTickMs), 60_000))
      : 5_000;

  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(
      'Interactive TUI requires a TTY terminal. Use --dump-timeline for non-interactive output.',
    );
  }

  const repository = new FsTaskRepository(options.workspaceDir);
  const { engine, warnings } = await PersistentEngine.open(repository, {
    defaultDurationMinutes: options.settings?.defaultDurationMinutes,
    timeZone: options.settings?.timeZone,
    locale: options.settings?.locale,
    recordAgendaHistory: options.settings?.recordAgendaHistory,
    metaDebounceMs: 350,
    metaMaxWaitMs: 1_000,
  });

  let closed = false;
  let lastFrame = '';
  let lastDrawnMinuteMs: number | null = null;
  let lastDrawnState: typeof engine.state | null = null;
  let lastWarnings: readonly string[] = warnings;
  let watcher: FSWatcher | null = null;
  let watchDebounce: ReturnType<typeof setTimeout> | null = null;
  const pendingWatchFiles = new Set<string>();
  let requiresFullWatchReload = false;
  let externalEditActive = false;

  const openInExternalEditor = (filePath: string): void => {
    const invocation = resolveExternalEditorInvocation(filePath);

    externalEditActive = true;
    try {
      if (stdin.isTTY && typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(false);
      }
      stdin.pause();
      stdout.write(EXIT_ALT_SCREEN);

      let result = spawnSync(invocation.command, [...invocation.args], {
        stdio: 'inherit',
        ...(invocation.viaCmdShell ? { windowsVerbatimArguments: true } : {}),
      });

      if (result.error && invocation.windowsFallback) {
        const errCode = (result.error as NodeJS.ErrnoException).code;
        if (errCode === 'ENOENT' || errCode === 'EINVAL') {
          result = spawnSync(
            invocation.windowsFallback.command,
            [...invocation.windowsFallback.args],
            {
              stdio: 'inherit',
              windowsVerbatimArguments: true,
            },
          );
        }
      }

      if (result.error) {
        throw new Error(
          `Failed to launch editor "${invocation.displayCommand}": ${result.error.message}`,
        );
      }
    } finally {
      stdout.write(ENTER_ALT_SCREEN);
      if (stdin.isTTY && typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(true);
      }
      stdin.resume();
      lastFrame = '';
      externalEditActive = false;
    }
  };

  const controller = new TuiController(engine, options.workspaceDir, () => new Date(), {
    settings: options.settings,
    onOpenTaskFile: openInExternalEditor,
  });

  if (warnings.length > 0) {
    controller.ui.statusMessage = `Loaded with ${warnings.length} skipped file(s).`;
    controller.ui.statusTone = 'error';
  }

  const draw = (force = false): void => {
    if (closed || externalEditActive) {
      return;
    }
    try {
      const now = controller.getNow();
      const minuteMs = now.getTime();
      const state = engine.state;
      const slots = controller.getTimeline();
      const cols = stdout.columns || 100;
      const rows = stdout.rows || 30;
      const frame = renderTui(
        state,
        controller.ui,
        slots,
        now,
        engine.canUndo,
        engine.canRedo,
        { cols, rows },
        controller.settings.keybindings,
        controller.timeOptions,
      );
      lastDrawnMinuteMs = minuteMs;
      lastDrawnState = state;
      if (!force && frame === lastFrame) {
        return;
      }
      lastFrame = frame;
      stdout.write(formatSynchronizedFrame(frame));
    } catch (err) {
      // Never let a transient render error escape timer/resize and strand the terminal in raw mode
      controller.ui.statusMessage = err instanceof Error ? err.message : String(err);
      controller.ui.statusTone = 'error';
    }
  };

  let processing = Promise.resolve();
  const shutdownSignals = getProcessShutdownSignals();

  await new Promise<void>((resolve, reject) => {
    const cleanup = (waitForProcessing = false): void => {
      if (closed) {
        return;
      }
      closed = true;
      clearInterval(timer);
      if (watchDebounce !== null) {
        clearTimeout(watchDebounce);
        watchDebounce = null;
      }
      watcher?.close();
      watcher = null;
      stdin.off('keypress', onKeypress);
      stdout.off('resize', onResize);
      for (const sig of shutdownSignals) {
        process.off(sig, onSignal);
      }
      if (stdin.isTTY && typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(false);
      }
      stdin.pause();
      stdout.write(EXIT_ALT_SCREEN);

      const finish = (): void => {
        void engine
          .flush()
          .catch(() => {})
          .finally(() => {
            resolve();
          });
      };
      if (waitForProcessing) {
        void processing.catch(() => {}).finally(finish);
      } else {
        finish();
      }
    };

    const onSignal = (): void => {
      cleanup(true);
    };

    const onResize = (): void => {
      draw(true);
    };

    const onKeypress = (_str: string, key: readline.Key): void => {
      if (closed || externalEditActive) {
        return;
      }
      const event = canonicalizeTuiKeyEvent({
        name: key?.name,
        sequence: key?.sequence ?? _str,
        ctrl: key?.ctrl,
        shift: key?.shift,
        meta: key?.meta,
      });
      if (event.ctrl && event.name === 'l') {
        draw(true);
        return;
      }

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
      if (closed || externalEditActive) {
        return;
      }
      const minuteMs = controller.getNow().getTime();
      if (minuteMs === lastDrawnMinuteMs && engine.state === lastDrawnState) {
        return;
      }
      draw();
    }, tickMs);

    try {
      watcher = watch(options.workspaceDir, (_eventType, filename) => {
        if (closed || externalEditActive) {
          return;
        }
        const name = normalizeWatchFilename(filename);
        if (name !== null) {
          if (name.toLowerCase() === AGENDA_HISTORY_FILENAME) {
            if (!repository.isSelfWrite(name)) {
              engine.invalidateHistoryCache();
            }
            return;
          }
          if (shouldIgnoreWatchFilename(name)) {
            return;
          }
          if (repository.isSelfWrite(name) || repository.consumeRecentSelfDelete(name)) {
            return;
          }
          pendingWatchFiles.add(name);
        } else {
          requiresFullWatchReload = true;
        }
        if (watchDebounce !== null) {
          clearTimeout(watchDebounce);
        }
        watchDebounce = setTimeout(() => {
          watchDebounce = null;
          if (closed || externalEditActive) {
            return;
          }
          const dirtyFiles = Array.from(pendingWatchFiles);
          const forceFull = requiresFullWatchReload;
          pendingWatchFiles.clear();
          requiresFullWatchReload = false;
          processing = processing
            .then(async () => {
              if (closed || externalEditActive) {
                return;
              }
              if (!forceFull && dirtyFiles.length > 0) {
                const unchanged = await repository.hasUnchangedCachedFiles(dirtyFiles);
                if (unchanged || closed || externalEditActive) {
                  return;
                }
              }
              const { warnings: reloadWarnings, changed } = await engine.reload();
              const warningsChanged =
                reloadWarnings.length !== lastWarnings.length ||
                reloadWarnings.some((w, idx) => w !== lastWarnings[idx]);
              lastWarnings = reloadWarnings;
              if (warningsChanged && reloadWarnings.length > 0) {
                controller.ui.statusMessage = `Synced from disk (${reloadWarnings.length} skipped file(s)).`;
                controller.ui.statusTone = 'error';
              } else if ((changed || warningsChanged) && reloadWarnings.length === 0 && controller.ui.statusTone === 'error') {
                controller.ui.statusMessage = null;
                controller.ui.statusTone = 'info';
              }
              if (changed || warningsChanged) {
                controller.reconcileUiAfterReload(changed);
                draw();
              }
            })
            .catch(() => {
              // Silent background sync guard
            });
        }, 150);
      });
      watcher.on('error', () => {
        // Ignore transient watcher errors (e.g. replaced folder); manual R reload still works.
      });
    } catch {
      // fs.watch may be unavailable on some virtual filesystems; manual R reload still works.
    }

    try {
      // Use a snappy Vim-grade escape timeout (50 ms vs Node's 500 ms default) so fast
      // `Esc` + key sequences (e.g. Esc→q, Esc→2, Esc→j) are never swallowed into Alt+<key>,
      // while atomic terminal CSI sequences and Alt+1/2/3 still decode cleanly.
      readline.emitKeypressEvents(stdin, {
        escapeCodeTimeout: TUI_ESCAPE_CODE_TIMEOUT_MS,
      } as unknown as readline.Interface);
      if (stdin.isTTY && typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(true);
      }
      stdin.resume();
      stdin.on('keypress', onKeypress);
      stdout.on('resize', onResize);
      for (const sig of shutdownSignals) {
        process.on(sig, onSignal);
      }

      stdout.write(ENTER_ALT_SCREEN);
      draw(true);
    } catch (err) {
      cleanup(false);
      reject(err);
    }
  });
}
