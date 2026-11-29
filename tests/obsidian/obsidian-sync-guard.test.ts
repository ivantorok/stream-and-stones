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
      });
      expect(guardNoEval.restore()).toBe(false);

      const mockEvalNoSync = () => ({ hasSync: false });
      const guardNoSync = createE2eSyncGuard({ evalObs: mockEvalNoSync, tempFolder: '_sns-test' });
      expect(guardNoSync.begin()).toEqual({
        hasSync: false,
        paused: false,
        wasAlreadyPaused: false,
        excluded: false,
      });
      expect(guardNoSync.isActive).toBe(false);
    });

    it('pauses active sync and excludes temporary folder from sync queue', () => {
      let syncPause = false;
      const ignoreFolders: string[] = ['ExistingFolder'];
      let cacheCleared = false;

      const evalObs = (code: string) => {
        if (code.includes('const syncPlugin = app.internalPlugins?.plugins?.sync;')) {
          if (code.includes('if (!wasPaused) {')) {
            // begin branch
            const wasPaused = syncPause;
            syncPause = true;
            let excludedFolder = false;
            const target = '_sns-live-e2e-12345';
            if (!ignoreFolders.includes(target)) {
              ignoreFolders.push(target);
              cacheCleared = true;
              excludedFolder = true;
            }
            return { hasSync: true, wasPaused, excluded: excludedFolder };
          }
          if (code.includes('if (!false) {\n            sync.pause = false;')) {
            // restore branch
            const target = '_sns-live-e2e-12345';
            const idx = ignoreFolders.indexOf(target);
            if (idx !== -1) {
              ignoreFolders.splice(idx, 1);
            }
            syncPause = false;
            return { hasSync: true, paused: false };
          }
        }
        return null;
      };

      const syncGuard = createE2eSyncGuard({ evalObs, tempFolder: '_sns-live-e2e-12345' });
      const startResult = syncGuard.begin();

      expect(startResult.hasSync).toBe(true);
      expect(startResult.paused).toBe(true);
      expect(startResult.wasAlreadyPaused).toBe(false);
      expect(startResult.excluded).toBe(true);
      expect(syncGuard.isActive).toBe(true);
      expect(syncPause).toBe(true);
      expect(ignoreFolders).toContain('_sns-live-e2e-12345');
      expect(cacheCleared).toBe(true);

      const restoreResult = syncGuard.restore();
      expect(restoreResult).toBe(true);
      expect(syncGuard.isActive).toBe(false);
      expect(syncPause).toBe(false);
      expect(ignoreFolders).not.toContain('_sns-live-e2e-12345');
      expect(ignoreFolders).toEqual(['ExistingFolder']);
    });

    it('respects pre-existing paused sync state and avoids unpausing on restore', () => {
      let syncPause = true; // User had sync paused already
      const ignoreFolders: string[] = [];

      const evalObs = (code: string) => {
        if (code.includes('if (!wasPaused) {')) {
          // begin branch
          const wasPaused = syncPause;
          ignoreFolders.push('_sns-temp');
          return { hasSync: true, wasPaused, excluded: true };
        }
        if (code.includes('if (!true) {\n            sync.pause = false;')) {
          // restore branch with wasAlreadyPaused = true: syncPause stays true!
          const idx = ignoreFolders.indexOf('_sns-temp');
          if (idx !== -1) ignoreFolders.splice(idx, 1);
          return { hasSync: true, paused: syncPause };
        }
        return null;
      };

      const syncGuard = createE2eSyncGuard({ evalObs, tempFolder: '_sns-temp' });
      const start = syncGuard.begin();
      expect(start.wasAlreadyPaused).toBe(true);

      syncGuard.restore();
      expect(syncPause).toBe(true); // Remained paused because user already had it paused
      expect(ignoreFolders).toEqual([]);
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

        let syncPaused = false;
        const evalObs = (code: string) => {
          if (code.includes('if (!wasPaused) {')) {
            syncPaused = true;
            return { hasSync: true, wasPaused: false, excluded: true };
          }
          if (code.includes('sync.pause = false;')) {
            syncPaused = false;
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
        expect(start.sync.paused).toBe(true);
        expect(syncPaused).toBe(true);

        // Simulate script modifying data.json to point to temp folder
        await writeFile(
          join(pluginDir, 'data.json'),
          JSON.stringify({ tasksFolder: '_sns-e2e-test' }, null, 2),
          'utf8',
        );

        // Finish must restore data.json and live sync
        const restored = guard.finish();
        expect(restored).toBe(true);
        expect(syncPaused).toBe(false);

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
      expect(syncPause).toBe(true);
      expect(statusUpdated).toBe(true);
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
