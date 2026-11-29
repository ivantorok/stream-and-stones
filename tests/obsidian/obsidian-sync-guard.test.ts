import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cleanTempE2eFoldersOnDisk,
  createE2eSettingsGuard,
  createE2eSyncGuard,
} from '../../scripts/lib/e2e-settings-guard.mjs';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  isolateFromObsidianSync,
  runMobileBenchmark,
  StreamAndStonesPluginController,
} from '../../src/obsidian/index.js';

describe('Obsidian Sync test isolation & guard architecture', () => {
  describe('createE2eSyncGuard', () => {
    it('gracefully handles missing evalObs or disabled sync plugin', () => {
      const guardNoEval = createE2eSyncGuard({ evalObs: null, tempFolder: '_sns-test' });
      expect(guardNoEval.begin()).toEqual({
        hasSync: false,
        paused: false,
        wasAlreadyPaused: false,
        excluded: false,
        pruned: 0,
      });
      expect(guardNoEval.restore()).toBe(false);

      const mockEvalNoSync = () => ({ hasSync: false });
      const guardNoSync = createE2eSyncGuard({ evalObs: mockEvalNoSync, tempFolder: '_sns-test' });
      expect(guardNoSync.begin()).toEqual({
        hasSync: false,
        paused: false,
        wasAlreadyPaused: false,
        excluded: false,
        pruned: 0,
      });
      expect(guardNoSync.isActive).toBe(false);
    });

    /** Runs the guard's generated script against a fake Obsidian `app` so the real code is exercised. */
    const makeEvalObs = (app: unknown) => (code: string) => {
      const fn = new Function('app', `return (function(){ ${code} })();`);
      return fn(app);
    };

    const makeApp = (opts: { pause: boolean; ignoreFolders: string[] }) => {
      const state = { cacheClears: 0, pauseWrites: 0, pause: opts.pause };
      const app = {
        internalPlugins: {
          plugins: {
            sync: {
              enabled: true,
              instance: {
                get pause() {
                  return state.pause;
                },
                set pause(v: boolean) {
                  state.pauseWrites++;
                  state.pause = v;
                },
                requestStatusBarUpdate: () => {},
                filter: {
                  ignoreFolders: opts.ignoreFolders,
                  clearCache: () => {
                    state.cacheClears++;
                  },
                },
              },
            },
          },
        },
      };
      return { app, state };
    };

    it('excludes the temporary folder without ever pausing sync, then restores', () => {
      const ignoreFolders = ['ExistingFolder'];
      const { app, state } = makeApp({ pause: false, ignoreFolders });
      const syncGuard = createE2eSyncGuard({ evalObs: makeEvalObs(app), tempFolder: '_sns-live-e2e-12345' });
      const start = syncGuard.begin();

      expect(start).toEqual({ hasSync: true, paused: false, wasAlreadyPaused: false, excluded: true, pruned: 0 });
      expect(syncGuard.isActive).toBe(true);
      expect(state.pauseWrites).toBe(0);
      expect(state.pause).toBe(false);
      expect(ignoreFolders).toEqual(['ExistingFolder', '_sns-live-e2e-12345']);
      expect(state.cacheClears).toBe(1);

      expect(syncGuard.restore()).toBe(true);
      expect(syncGuard.isActive).toBe(false);
      expect(state.pauseWrites).toBe(0);
      expect(ignoreFolders).toEqual(['ExistingFolder']);
    });

    it('leaves a user-paused sync untouched and reports it read-only', () => {
      const ignoreFolders: string[] = [];
      const { app, state } = makeApp({ pause: true, ignoreFolders });
      const syncGuard = createE2eSyncGuard({ evalObs: makeEvalObs(app), tempFolder: '_sns-temp' });
      expect(syncGuard.begin().wasAlreadyPaused).toBe(true);
      syncGuard.restore();
      expect(state.pause).toBe(true);
      expect(state.pauseWrites).toBe(0);
      expect(ignoreFolders).toEqual([]);
    });

    it('prunes stale _sns exclusions left by crashed runs but keeps user folders', () => {
      const ignoreFolders = ['Private', '_sns-e2e-old', '/_sns_mobile_bench_999', 'Archive'];
      const { app } = makeApp({ pause: false, ignoreFolders });
      const syncGuard = createE2eSyncGuard({ evalObs: makeEvalObs(app), tempFolder: '_sns-e2e-new' });
      const start = syncGuard.begin();
      expect(start.pruned).toBe(2);
      expect(ignoreFolders).toEqual(['Private', 'Archive', '_sns-e2e-new']);
      syncGuard.restore();
      expect(ignoreFolders).toEqual(['Private', 'Archive']);
    });
  });

  describe('createE2eSettingsGuard integration with sync guard', () => {
    it('initializes and triggers syncGuard alongside settings snapshot and cleanup', async () => {
      const tempVault = await mkdtemp(join(tmpdir(), 'sns-sync-guard-test-'));
      try {
        const { mkdir } = await import('node:fs/promises');
        const pluginDir = join(tempVault, '.obsidian', 'plugins', 'stream-and-stones');
        await mkdir(pluginDir, { recursive: true });
        await writeFile(
          join(pluginDir, 'data.json'),
          JSON.stringify({ tasksFolder: 'MyRealNotes' }, null, 2),
          'utf8',
        );

        let syncExcluded = false;
        const evalObs = (code: string) => {
          if (code.includes('sync.filter.ignoreFolders.push') || code.includes('list.push(target)')) {
            syncExcluded = true;
            return { hasSync: true, userPaused: false, excluded: true, pruned: 0 };
          }
          if (code.includes('ignoreFolders.splice(idx, 1)')) {
            syncExcluded = false;
            return { hasSync: true, paused: false };
          }
          return null;
        };

        const guard = createE2eSettingsGuard({
          vaultPath: tempVault,
          pluginId: 'stream-and-stones',
          evalObs,
          tempFolder: '_sns-e2e-test',
        });

        const start = guard.begin();
        expect(start.original).toEqual({ tasksFolder: 'MyRealNotes' });
        expect(start.sync.hasSync).toBe(true);
        expect(start.sync.paused).toBe(false);
        expect(syncExcluded).toBe(true);

        // Simulate script modifying data.json to point to temp folder
        await writeFile(
          join(pluginDir, 'data.json'),
          JSON.stringify({ tasksFolder: '_sns-e2e-test' }, null, 2),
          'utf8',
        );

        // Finish must restore data.json and live sync
        const restored = guard.finish();
        expect(restored).toBe(true);
        expect(syncExcluded).toBe(false);

        const restoredData = JSON.parse(await readFile(join(pluginDir, 'data.json'), 'utf8'));
        expect(restoredData.tasksFolder).toBe('MyRealNotes');
      } finally {
        await rm(tempVault, { recursive: true, force: true });
      }
    });

    it('cleanTempE2eFoldersOnDisk removes orphaned _sns_mobile_bench and _sns-e2e folders', async () => {
      const tempVault = await mkdtemp(join(tmpdir(), 'sns-clean-test-'));
      try {
        const { mkdir } = await import('node:fs/promises');
        await mkdir(join(tempVault, '_sns_mobile_bench_12345'), { recursive: true });
        await mkdir(join(tempVault, '_sns-e2e-67890'), { recursive: true });
        await mkdir(join(tempVault, 'UserNotes'), { recursive: true });

        const removed = cleanTempE2eFoldersOnDisk(tempVault);
        expect(removed).toContain('_sns_mobile_bench_12345');
        expect(removed).toContain('_sns-e2e-67890');
        expect(removed).not.toContain('UserNotes');

        const { readdir } = await import('node:fs/promises');
        const remaining = await readdir(tempVault);
        expect(remaining).toEqual(['UserNotes']);
      } finally {
        await rm(tempVault, { recursive: true, force: true });
      }
    });
  });

  describe('isolateFromObsidianSync in-app benchmark', () => {
    it('isolates benchmark temporary folder from active Obsidian Sync instance', async () => {
      const ignoreFolders: string[] = ['ExistingSyncExclude'];
      let cacheCleared = false;
      let syncPause = false;
      let statusUpdated = false;

      const mockApp = {
        internalPlugins: {
          plugins: {
            sync: {
              enabled: true,
              instance: {
                get pause() {
                  return syncPause;
                },
                set pause(v: boolean) {
                  syncPause = v;
                },
                requestStatusBarUpdate: () => {
                  statusUpdated = true;
                },
                filter: {
                  ignoreFolders,
                  clearCache: () => {
                    cacheCleared = true;
                  },
                },
              },
            },
          },
        },
      };

      const syncResult = isolateFromObsidianSync('_sns_mobile_bench_test', mockApp);
      expect(syncResult.hasSync).toBe(true);
      expect(syncResult.wasPaused).toBe(false);
      expect(syncResult.excluded).toBe(true);
      expect(syncPause).toBe(false); // never paused
      expect(statusUpdated).toBe(false);
      expect(cacheCleared).toBe(true);
      expect(ignoreFolders).toContain('_sns_mobile_bench_test');

      syncResult.restore();
      expect(syncPause).toBe(false);
      expect(ignoreFolders).not.toContain('_sns_mobile_bench_test');
      expect(ignoreFolders).toEqual(['ExistingSyncExclude']);
    });

    it('injects diagnostic note into mobile benchmark report when Obsidian Sync is isolated', async () => {
      const vault = new BrowserMemoryVault();
      const ignoreFolders: string[] = [];
      const mockApp = {
        internalPlugins: {
          plugins: {
            sync: {
              enabled: true,
              instance: {
                pause: false,
                requestStatusBarUpdate: () => {},
                filter: {
                  ignoreFolders,
                  clearCache: () => {},
                },
              },
            },
          },
        },
      };

      const report = await runMobileBenchmark({
        vault,
        taskCount: 5,
        app: mockApp,
        nowFn: () => new Date(2026, 10, 22, 12, 0, 0, 0),
      });

      expect(report.passed).toBe(true);
      expect(report.notes.some((n) => n.includes('Obsidian Sync isolated: temporary benchmark folder'))).toBe(true);
      expect(ignoreFolders).toEqual([]); // Cleanly restored on completion
    });

    it('passes controller.options.app through to runMobileBenchmarkAndExport', async () => {
      const vault = new BrowserMemoryVault();
      const ignoreFolders: string[] = [];
      const mockApp = {
        internalPlugins: {
          plugins: {
            sync: {
              enabled: true,
              instance: {
                pause: false,
                requestStatusBarUpdate: () => {},
                filter: {
                  ignoreFolders,
                  clearCache: () => {},
                },
              },
            },
          },
        },
      };

      const controller = new StreamAndStonesPluginController({
        vault,
        app: mockApp,
        loadSettings: async () => ({ tasksFolder: 'StreamAndStones' }),
        saveSettings: async () => {},
        nowFn: () => new Date(2026, 10, 22, 12, 30, 0, 0),
      });
      await controller.load();

      const { report } = await controller.runMobileBenchmarkAndExport();
      expect(report.passed).toBe(true);
      expect(report.notes.some((n) => n.includes('Obsidian Sync isolated'))).toBe(true);
      expect(ignoreFolders).toEqual([]);

      controller.unload();
    });
  });
});
