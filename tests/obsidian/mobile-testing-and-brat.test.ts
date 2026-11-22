import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  formatMobileBenchmarkMarkdown,
  ObsidianVaultRepository,
  ObsidianViewModel,
  runMobileBenchmark,
  StreamAndStonesPluginController,
} from '../../src/obsidian/index.js';
import { renderSwipeCard } from '../../src/obsidian/views/phase-triage.js';
import { isCoarseTouchDevice, type RendererHost } from '../../src/obsidian/views/dom-utils.js';
import {
  bumpSemver,
  syncVersionManifests,
  validateBratReleaseAssets,
} from '../../scripts/release-brat.mjs';

describe('Mobile testing, optimistic UI persistence, in-app benchmark & BRAT release tooling', () => {
  it('bumps semver versions and synchronizes BRAT manifests across package.json, manifest.json, and versions.json', async () => {
    expect(bumpSemver('0.1.0', 'patch')).toBe('0.1.1');
    expect(bumpSemver('0.1.9', 'minor')).toBe('0.2.0');
    expect(bumpSemver('0.9.3', 'major')).toBe('1.0.0');
    expect(() => bumpSemver('invalid', 'patch')).toThrow(/Invalid semver/);

    const tempRoot = await mkdtemp(join(tmpdir(), 'sns-brat-test-'));
    try {
      await writeFile(
        join(tempRoot, 'package.json'),
        JSON.stringify({ name: 'stream-and-stones', version: '0.1.0' }, null, 2),
        'utf8',
      );
      const { mkdir } = await import('node:fs/promises');
      await mkdir(join(tempRoot, 'obsidian'), { recursive: true });
      const baseManifest = {
        id: 'stream-and-stones',
        name: 'Stream & Stones',
        version: '0.1.0',
        minAppVersion: '1.5.0',
        description: 'Test manifest',
        author: 'Stream & Stones Contributors',
        isDesktopOnly: false,
      };
      await writeFile(
        join(tempRoot, 'obsidian', 'manifest.json'),
        JSON.stringify(baseManifest, null, 2),
        'utf8',
      );
      await writeFile(join(tempRoot, 'versions.json'), JSON.stringify({ '0.1.0': '1.5.0' }), 'utf8');

      const synced = await syncVersionManifests(tempRoot, '0.1.1');
      expect(synced).toEqual({
        version: '0.1.1',
        minAppVersion: '1.5.0',
        id: 'stream-and-stones',
      });

      const pkg = JSON.parse(await readFile(join(tempRoot, 'package.json'), 'utf8'));
      const rootManifest = JSON.parse(await readFile(join(tempRoot, 'manifest.json'), 'utf8'));
      const obsManifest = JSON.parse(
        await readFile(join(tempRoot, 'obsidian', 'manifest.json'), 'utf8'),
      );
      const versions = JSON.parse(await readFile(join(tempRoot, 'versions.json'), 'utf8'));

      expect(pkg.version).toBe('0.1.1');
      expect(rootManifest.version).toBe('0.1.1');
      expect(obsManifest.version).toBe('0.1.1');
      expect(versions['0.1.0']).toBe('1.5.0');
      expect(versions['0.1.1']).toBe('1.5.0');

      const distDir = join(tempRoot, 'dist');
      await mkdir(distDir, { recursive: true });
      await writeFile(join(distDir, 'main.js'), 'module.exports = {};', 'utf8');
      await writeFile(join(distDir, 'manifest.json'), JSON.stringify(rootManifest, null, 2), 'utf8');
      await writeFile(join(distDir, 'styles.css'), '.sns-root {}', 'utf8');

      const validated = await validateBratReleaseAssets(distDir, '0.1.1');
      expect(validated.manifest.version).toBe('0.1.1');
      expect(validated.assetPaths).toHaveLength(3);

      // Desktop-only manifest must be rejected for mobile BRAT releases
      await writeFile(
        join(distDir, 'manifest.json'),
        JSON.stringify({ ...rootManifest, isDesktopOnly: true }, null, 2),
        'utf8',
      );
      await expect(validateBratReleaseAssets(distDir, '0.1.1')).rejects.toThrow(
        /isDesktopOnly === false/,
      );
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('emits optimistic UI snapshots synchronously before slow mobile flash storage I/O settles and persists task + meta in parallel', async () => {
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo);
    const vm = new ObsidianViewModel(engine, {
      nowFn: () => new Date(2026, 10, 22, 10, 0, 0, 0),
    });

    // Seed initial task so workspace folder & meta exist
    const first = await vm.submitDumpLine('Seed initial task');
    expect(first).not.toBeNull();

    // Inject a simulated 35ms Android Capacitor flash-storage latency on saveTask and saveWorkspaceMeta
    const FLASH_DELAY_MS = 35;
    const origSaveTask = repo.saveTask.bind(repo);
    const origSaveMeta = repo.saveWorkspaceMeta.bind(repo);
    let inFlightWrites = 0;
    let maxConcurrentWrites = 0;
    let completedWrites = 0;

    repo.saveTask = async (task) => {
      inFlightWrites++;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, inFlightWrites);
      try {
        await new Promise((r) => setTimeout(r, FLASH_DELAY_MS));
        await origSaveTask(task);
        completedWrites++;
      } finally {
        inFlightWrites--;
      }
    };
    repo.saveWorkspaceMeta = async (meta) => {
      inFlightWrites++;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, inFlightWrites);
      try {
        await new Promise((r) => setTimeout(r, FLASH_DELAY_MS));
        await origSaveMeta(meta);
        completedWrites++;
      } finally {
        inFlightWrites--;
      }
    };

    let snapshotEmittedSynchronously = false;
    let completedWritesAtUiEmit = -1;
    const unsub = vm.subscribe((snap) => {
      if (snap.triageCount === 2) {
        snapshotEmittedSynchronously = true;
        completedWritesAtUiEmit = completedWrites;
      }
    });

    const dumpPromise = vm.submitDumpLine('Second thought on slow mobile flash');
    // Before awaiting dumpPromise, UI snapshot must ALREADY be emitted while 0 flash writes have completed!
    expect(snapshotEmittedSynchronously).toBe(true);
    expect(completedWritesAtUiEmit).toBe(0);
    expect(vm.getSnapshot().triageCount).toBe(2);

    const created = await dumpPromise;
    expect(created?.title).toBe('Second thought on slow mobile flash');
    expect(completedWrites).toBe(2);
    // Task .md write and .stream-and-stones.json meta write ran concurrently in parallel
    expect(maxConcurrentWrites).toBeGreaterThanOrEqual(2);
    expect(await repo.hasUnchangedCachedFiles([repo.getTaskPath(created!.id)])).toBe(true);
    unsub();
  });

  it('detects coarse touch mode when Obsidian body.is-mobile class is active and ignores bubbled child lostpointercapture during Triage swipes', async () => {
    const g = globalThis as unknown as {
      document?: { body?: { classList?: { contains?: (cls: string) => boolean } } };
    };
    const prevDoc = g.document;
    try {
      g.document = {
        body: {
          classList: {
            contains: (cls: string) => cls === 'is-mobile',
          },
        },
      };
      expect(isCoarseTouchDevice()).toBe(true);
    } finally {
      g.document = prevDoc;
    }

    // Verify that a bubbled lostpointercapture from a child element (.sns-triage-title)
    // does NOT cancel an active Triage swipe when pointer capture transfers to the card
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo);
    const vm = new ObsidianViewModel(engine, {
      nowFn: () => new Date(2026, 10, 22, 10, 0, 0, 0),
    });
    const task = await vm.submitDumpLine('Touch title pointercapture handoff task');
    await vm.finishDump();

    const listeners = new Map<string, Array<(ev: any) => void>>();
    const makeEl = (tag: string, className = ''): any => ({
      tagName: tag.toUpperCase(),
      className,
      classList: {
        add: () => {},
        remove: () => {},
        toggle: () => false,
        contains: () => false,
      },
      style: { transform: '', opacity: '' },
      textContent: null,
      title: '',
      firstChild: null,
      appendChild: (c: any) => c,
      removeChild: (c: any) => c,
      setAttribute: () => {},
      getAttribute: () => null,
      addEventListener: (type: string, fn: (ev: any) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: () => {},
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
    });

    const host = {
      renamingTaskId: null,
      viewModel: vm,
      swipeThresholdPx: 72,
      mobile: {
        swipeThresholdPx: 72,
        swipeRightAction: 'now',
        swipeLeftAction: 'later',
        touchEdgeGuardPx: 24,
        dragStartSlopPx: 6,
        twoTapTitleOpen: true,
        tapTitleAction: 'open-edit',
      },
      swipeRafId: null,
      isDraggingCard: false,
      disposed: false,
      deferredSnapshot: null,
      pendingFocusTarget: null,
      el: (tag: string, cls?: string) => makeEl(tag, cls),
      clearInlineEditors: () => {},
      runAsync: (fn: () => Promise<unknown>) => {
        void fn();
      },
      renderSnapshot: () => {},
    } as unknown as RendererHost;

    const card = renderSwipeCard(host, task!, 1, new Map());
    const childTitleEl = makeEl('div', 'sns-triage-title');
    const fire = (type: string, ev: Record<string, unknown>) => {
      for (const fn of listeners.get(type) ?? []) {
        fn({
          preventDefault: () => {},
          stopPropagation: () => {},
          ...ev,
        });
      }
    };

    fire('pointerdown', { pointerId: 4, clientX: 110, clientY: 250, button: 0, pointerType: 'touch', target: childTitleEl });
    fire('pointermove', { pointerId: 4, clientX: 200, clientY: 250, pointerType: 'touch', target: childTitleEl });
    expect(host.isDraggingCard).toBe(true);

    // Child title loses implicit touch capture when card.setPointerCapture(4) takes over:
    // bubbled lostpointercapture with target === childTitleEl must NOT cancel the card drag!
    fire('lostpointercapture', { pointerId: 4, clientX: 290, clientY: 250, pointerType: 'touch', target: childTitleEl });
    expect(host.isDraggingCard).toBe(true);

    // Direct pointerup on card commits the swipe to Now!
    fire('pointerup', { pointerId: 4, clientX: 290, clientY: 250, button: 0, pointerType: 'touch', target: card });
    await engine.flush();
    expect(vm.engine.state.nowOrder).toContain(task!.id);
  });

  it('runs the non-destructive in-app mobile benchmark in an isolated folder and exports a cached Markdown report', async () => {
    const vault = new BrowserMemoryVault();
    const controller = new StreamAndStonesPluginController({
      vault,
      loadSettings: async () => ({ tasksFolder: 'StreamAndStones' }),
      saveSettings: async () => {},
      nowFn: () => new Date(2026, 10, 22, 10, 15, 0, 0),
    });
    await controller.load();

    // Capture a real user task in StreamAndStones to ensure the benchmark never touches user tasks
    const userTask = await controller.quickCapture('User real task untouched');
    expect(userTask).not.toBeNull();

    const { path, report, markdown } = await controller.runMobileBenchmarkAndExport();
    expect(report.passed).toBe(true);
    expect(report.storage.taskCount).toBe(15);
    expect(report.uiEngine.optimisticDumpUiLatencyMs).toBeGreaterThanOrEqual(0);
    expect(report.domGeometry.footerClearsNavbarPass).toBe(true);
    expect(path).toBe('StreamAndStones/StreamAndStones-Mobile-Report.md');
    expect(markdown).toContain('# Stream & Stones — Mobile UI & Performance Benchmark Report');
    expect(markdown).toContain('**PASS**');

    // Exported benchmark report inside tasksFolder is cached against VaultSync echo reloads
    expect(await controller.repository.hasUnchangedCachedFiles([path])).toBe(true);

    // User's real task remains completely intact and no temporary _sns_mobile_bench_* files remain
    const remainingFiles = vault.getMarkdownFiles().map((f) => f.path);
    expect(remainingFiles).toContain(controller.getTaskFilePath(userTask!.id));
    expect(remainingFiles).toContain(path);
    expect(remainingFiles.some((p) => p.includes('_sns_mobile_bench_'))).toBe(false);

    // Also test direct runMobileBenchmark + formatMobileBenchmarkMarkdown
    const directReport = await runMobileBenchmark({
      vault,
      taskCount: 6,
      nowFn: () => new Date(2026, 10, 22, 11, 0, 0, 0),
    });
    expect(directReport.passed).toBe(true);
    expect(formatMobileBenchmarkMarkdown(directReport)).toContain('Batch Capture (5 tasks)');

    controller.unload();
  });
});
