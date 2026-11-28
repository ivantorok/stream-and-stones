import { existsSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Temporary E2E/benchmark folders created by live verification scripts. */
export const E2E_TEMP_FOLDER_PATTERN = /^_sns[-_]/;
export const E2E_SETTINGS_BACKUP_FILENAME = '.e2e-settings-backup.json';

export function isTempE2eFolder(folder) {
  return typeof folder === 'string' && E2E_TEMP_FOLDER_PATTERN.test(folder.replace(/^\/+/, ''));
}

export function cleanTempE2eFoldersOnDisk(vaultPath) {
  if (!vaultPath || !existsSync(vaultPath)) {
    return [];
  }
  const removed = [];
  try {
    for (const entry of readdirSync(vaultPath, { withFileTypes: true })) {
      if (entry.isDirectory() && isTempE2eFolder(entry.name)) {
        try {
          rmSync(resolve(vaultPath, entry.name), { recursive: true, force: true });
          removed.push(entry.name);
        } catch {}
      }
    }
  } catch {}
  return removed;
}

/**
 * Returns a copy of plugin settings with any leaked temporary `_sns-*` folders replaced
 * by safe defaults, plus whether anything changed.
 */
export function sanitizeE2eSettings(settings, defaultTasksFolder = 'StreamAndStones') {
  if (!settings || typeof settings !== 'object') {
    return { settings, changed: false };
  }
  const next = { ...settings };
  let changed = false;
  if (isTempE2eFolder(next.tasksFolder)) {
    next.tasksFolder = defaultTasksFolder;
    changed = true;
  }
  if (isTempE2eFolder(next.exportFolder)) {
    next.exportFolder = '';
    changed = true;
  }
  return { settings: next, changed };
}

function readJson(path) {
  if (!existsSync(path)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonAtomic(path, value) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  renameSync(tmp, path);
}

export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Synchronously re-applies the user's real settings to the live plugin via `evalObs`, retrying
 * while Obsidian reloads (e.g. right after `dev:mobile off`). Returns true once the live
 * controller reports the expected `tasksFolder`.
 */
export function restoreLivePluginSettings(evalObs, pluginId, settings, { attempts = 10, delayMs = 600 } = {}) {
  if (!settings) {
    return false;
  }
  for (let i = 0; i < attempts; i++) {
    try {
      const out = evalObs(`
        const plugin = app.plugins.getPlugin(${JSON.stringify(pluginId)});
        if (!plugin || !plugin.controller) return JSON.stringify({ ok: false });
        await plugin.controller.updateSettings(${JSON.stringify(settings)});
        return JSON.stringify({ ok: plugin.controller.settings.tasksFolder === ${JSON.stringify(settings.tasksFolder)} });
      `);
      if (out && out.ok) {
        return true;
      }
    } catch {}
    sleepSync(delayMs);
  }
  return false;
}

/**
 * Crash-safe guard for live Obsidian verification scripts that temporarily point the plugin's
 * `tasksFolder` at an isolated `_sns-*` folder:
 * - `begin()` repairs leftovers from previously crashed runs (startup guard) and persists an
 *   on-disk snapshot of the user's real settings before the test mutates anything.
 * - `restoreOnDisk()` rewrites `data.json` from the snapshot if it still points at a temp folder
 *   (synchronous, safe inside signal handlers).
 * - `finish()` verifies/repairs `data.json` and removes the snapshot.
 */
export function createE2eSettingsGuard({ vaultPath, pluginId, defaultTasksFolder = 'StreamAndStones' }) {
  const pluginDir = resolve(vaultPath, '.obsidian', 'plugins', pluginId);
  const dataPath = resolve(pluginDir, 'data.json');
  const backupPath = resolve(pluginDir, E2E_SETTINGS_BACKUP_FILENAME);

  const guard = {
    dataPath,
    backupPath,
    /** The user's real (sanitized) settings captured before the run. */
    original: null,

    begin() {
      const leftoverBackup = readJson(backupPath);
      let repairedLeftover = false;
      if (leftoverBackup) {
        // A previous run crashed before cleanup: restore its pre-run snapshot first.
        const { settings } = sanitizeE2eSettings(leftoverBackup, defaultTasksFolder);
        writeJsonAtomic(dataPath, settings);
        repairedLeftover = true;
      }
      const current = readJson(dataPath);
      const { settings: clean, changed } = sanitizeE2eSettings(current, defaultTasksFolder);
      if (changed) {
        writeJsonAtomic(dataPath, clean);
        repairedLeftover = true;
      }
      guard.original = clean;
      if (clean) {
        writeJsonAtomic(backupPath, clean);
      }
      return { original: clean, repairedLeftover };
    },

    /** Returns true when `data.json` had to be rewritten from the snapshot. */
    restoreOnDisk() {
      const snapshot = guard.original ?? readJson(backupPath);
      const current = readJson(dataPath);
      if (!snapshot) {
        const { settings, changed } = sanitizeE2eSettings(current, defaultTasksFolder);
        if (changed) {
          writeJsonAtomic(dataPath, settings);
        }
        return changed;
      }
      const leaked =
        !current ||
        isTempE2eFolder(current.tasksFolder) ||
        isTempE2eFolder(current.exportFolder) ||
        current.tasksFolder !== snapshot.tasksFolder;
      if (leaked) {
        writeJsonAtomic(dataPath, { ...(current ?? {}), ...snapshot });
      }
      return leaked;
    },

    finish() {
      const repaired = guard.restoreOnDisk();
      if (existsSync(backupPath)) {
        try {
          unlinkSync(backupPath);
        } catch {}
      }
      cleanTempE2eFoldersOnDisk(vaultPath);
      return repaired;
    },

    /**
     * Installs SIGINT/SIGTERM/SIGHUP handlers that run `liveRestore` (best effort, sync)
     * and then repair `data.json` on disk before exiting.
     */
    installSignalHandlers(liveRestore) {
      let handled = false;
      const onSignal = (signal) => {
        if (handled) {
          return;
        }
        handled = true;
        process.stderr.write(`\nReceived ${signal}: restoring Stream & Stones settings before exit…\n`);
        try {
          liveRestore?.();
        } catch {}
        try {
          guard.finish();
        } catch {}
        process.exit(signal === 'SIGINT' ? 130 : 143);
      };
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.once(signal, () => onSignal(signal));
      }
    },
  };

  return guard;
}
