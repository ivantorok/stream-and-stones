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
 * Obsidian Sync guard that pauses sync and excludes the temporary test folder from
 * the remote sync queue / history during live verification runs, then safely restores
 * sync on finish or crash signal.
 */
export function createE2eSyncGuard({ evalObs, tempFolder }) {
  let wasAlreadyPaused = false;
  let excluded = false;
  let active = false;

  return {
    get isActive() {
      return active;
    },
    get wasAlreadyPaused() {
      return wasAlreadyPaused;
    },
    get excluded() {
      return excluded;
    },
    begin() {
      if (!evalObs) {
        return { hasSync: false, paused: false, wasAlreadyPaused: false, excluded: false };
      }
      try {
        const res = evalObs(`
          const syncPlugin = app.internalPlugins?.plugins?.sync;
          if (!syncPlugin || !syncPlugin.enabled) return { hasSync: false };
          const sync = syncPlugin.instance;
          if (!sync) return { hasSync: false };
          const wasPaused = Boolean(sync.pause);
          if (!wasPaused) {
            sync.pause = true;
            sync.requestStatusBarUpdate?.();
          }
          let excludedFolder = false;
          if (sync.filter && ${JSON.stringify(tempFolder)}) {
            const target = ${JSON.stringify(tempFolder)}.replace(/^\\/+/, '');
            if (Array.isArray(sync.filter.ignoreFolders) && !sync.filter.ignoreFolders.includes(target)) {
              sync.filter.ignoreFolders.push(target);
              sync.filter.clearCache?.();
              excludedFolder = true;
            }
          }
          return { hasSync: true, wasPaused, excluded: excludedFolder };
        `);
        if (res && res.hasSync) {
          active = true;
          wasAlreadyPaused = Boolean(res.wasPaused);
          excluded = Boolean(res.excluded);
          return { hasSync: true, paused: true, wasAlreadyPaused, excluded };
        }
      } catch {}
      return { hasSync: false, paused: false, wasAlreadyPaused: false, excluded: false };
    },

    restore() {
      if (!active || !evalObs) {
        return false;
      }
      try {
        const res = evalObs(`
          const syncPlugin = app.internalPlugins?.plugins?.sync;
          if (!syncPlugin || !syncPlugin.enabled) return { hasSync: false };
          const sync = syncPlugin.instance;
          if (!sync) return { hasSync: false };
          if (${JSON.stringify(excluded)} && sync.filter && ${JSON.stringify(tempFolder)}) {
            const target = ${JSON.stringify(tempFolder)}.replace(/^\\/+/, '');
            if (Array.isArray(sync.filter.ignoreFolders)) {
              const idx = sync.filter.ignoreFolders.indexOf(target);
              if (idx !== -1) {
                sync.filter.ignoreFolders.splice(idx, 1);
                sync.filter.clearCache?.();
              }
            }
          }
          if (!${JSON.stringify(wasAlreadyPaused)}) {
            sync.pause = false;
            sync.requestStatusBarUpdate?.();
          }
          return { hasSync: true, paused: Boolean(sync.pause) };
        `);
        active = false;
        return Boolean(res && res.hasSync && !res.paused);
      } catch {}
      active = false;
      return false;
    },
  };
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
export function createE2eSettingsGuard({
  vaultPath,
  pluginId,
  defaultTasksFolder = 'StreamAndStones',
  evalObs = null,
  tempFolder = null,
}) {
  const pluginDir = resolve(vaultPath, '.obsidian', 'plugins', pluginId);
  const dataPath = resolve(pluginDir, 'data.json');
  const backupPath = resolve(pluginDir, E2E_SETTINGS_BACKUP_FILENAME);
  const syncGuard = evalObs && tempFolder ? createE2eSyncGuard({ evalObs, tempFolder }) : null;

  const guard = {
    dataPath,
    backupPath,
    syncGuard,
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
      const syncInfo = syncGuard?.begin() ?? { hasSync: false, paused: false, wasAlreadyPaused: false, excluded: false };
      return { original: clean, repairedLeftover, sync: syncInfo };
    },

    restoreLiveSync() {
      return syncGuard?.restore() ?? false;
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
      guard.restoreLiveSync();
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
          guard.restoreLiveSync();
        } catch {}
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
