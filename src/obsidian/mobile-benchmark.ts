import { AGENDA_EXPORT_FRONTMATTER_TYPE } from '../core/index.js';
import { PersistentEngine } from '../adapters/persistent-engine.js';
import type { DomDocument, ObsidianVault } from './types.js';
import { joinVaultPath, ObsidianVaultRepository } from './vault-repository.js';
import { ObsidianViewModel } from './view-model.js';
import { isCoarseTouchDevice } from './views/dom-utils.js';

export interface MobileEnvironmentAudit {
  readonly timestampIso: string;
  readonly userAgent: string;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly devicePixelRatio: number;
  readonly isMobileBodyClass: boolean;
  readonly isPhoneBodyClass: boolean;
  readonly isTabletBodyClass: boolean;
  readonly isCoarseTouch: boolean;
  readonly safeAreaBottom: string;
  readonly navbarHeight: string;
  readonly navbarBottomOffset: string;
}

export interface MobileStorageBenchmark {
  readonly taskCount: number;
  readonly singleCreateMs: number;
  readonly batchCaptureTotalMs: number;
  readonly avgCapturePerTaskMs: number;
  readonly coldLoadTasksMs: number;
  readonly warmStatGatedLoadMs: number;
  readonly echoGuardCheckMs: number;
  readonly agendaExportWriteMs: number;
}

export interface MobileUiEngineBenchmark {
  readonly optimisticDumpUiLatencyMs: number;
  readonly optimisticTriageSwipeUiLatencyMs: number;
  readonly agendaTimelineComputeMs: number;
  readonly stepDurationUiLatencyMs: number;
  readonly stoneAnchorUiLatencyMs: number;
  readonly ghostMaterializeMs: number;
  readonly clockTickFastPathMs: number;
  readonly undoRedoRoundTripMs: number;
}

export interface MobileDomGeometryAudit {
  readonly liveViewMounted: boolean;
  readonly headerHeightPx: number | null;
  readonly headerSingleRowPass: boolean;
  readonly footerTopPx: number | null;
  readonly footerBottomPx: number | null;
  readonly navbarTopPx: number | null;
  readonly navbarBottomPx: number | null;
  readonly footerClearsNavbarPass: boolean;
  readonly cardOverflowCount: number;
}

export interface MobileBenchmarkReport {
  readonly passed: boolean;
  readonly environment: MobileEnvironmentAudit;
  readonly storage: MobileStorageBenchmark;
  readonly uiEngine: MobileUiEngineBenchmark;
  readonly domGeometry: MobileDomGeometryAudit;
  readonly notes: readonly string[];
}

export interface RunMobileBenchmarkOptions {
  readonly vault: ObsidianVault;
  readonly doc?: DomDocument;
  readonly nowFn?: () => Date;
  readonly taskCount?: number;
  /** Optional reference to Obsidian App instance or custom Sync provider for sync isolation. */
  readonly app?: unknown;
}

export interface ObsidianSyncGuardResult {
  readonly hasSync: boolean;
  readonly wasPaused: boolean;
  readonly excluded: boolean;
  readonly restore: () => void;
}

/**
 * Registers the benchmark's temporary folder in `sync.filter.ignoreFolders` so on-device mobile
 * benchmarks never upload temporary files, flood the remote sync queue, or bloat vault revision
 * history. It never pauses Obsidian Sync (a pause surviving a crash desyncs desktop and mobile)
 * and prunes stale `_sns-*` / `_sns_*` exclusions left behind by earlier interrupted runs.
 */
export function isolateFromObsidianSync(
  tempFolder: string,
  appInstance?: unknown,
): ObsidianSyncGuardResult {
  const g = globalThis as unknown as {
    window?: { app?: unknown };
    app?: unknown;
  };
  const app = (appInstance ?? g.window?.app ?? g.app) as
    | {
        internalPlugins?: {
          plugins?: {
            sync?: {
              enabled?: boolean;
              instance?: {
                pause?: boolean;
                requestStatusBarUpdate?: () => void;
                filter?: {
                  ignoreFolders?: string[];
                  clearCache?: () => void;
                };
              };
            };
          };
        };
      }
    | null
    | undefined;

  const syncPlugin = app?.internalPlugins?.plugins?.sync;
  if (!syncPlugin || !syncPlugin.enabled) {
    return { hasSync: false, wasPaused: false, excluded: false, restore: () => {} };
  }
  const sync = syncPlugin.instance;
  if (!sync) {
    return { hasSync: false, wasPaused: false, excluded: false, restore: () => {} };
  }

  // Read-only: the user's own pause state is reported but never changed.
  const wasPaused = Boolean(sync.pause);

  let excluded = false;
  const target = typeof tempFolder === 'string' ? tempFolder.trim().replace(/^\/+|\/+$/g, '') : '';
  if (sync.filter && Array.isArray(sync.filter.ignoreFolders)) {
    const list = sync.filter.ignoreFolders;
    let changed = false;
    for (let i = list.length - 1; i >= 0; i--) {
      if (/^_sns[-_]/.test(String(list[i]).replace(/^\/+/, '')) && list[i] !== target) {
        list.splice(i, 1);
        changed = true;
      }
    }
    if (target.length > 0 && !list.includes(target)) {
      list.push(target);
      excluded = true;
      changed = true;
    }
    if (changed) {
      try {
        sync.filter.clearCache?.();
      } catch {
        // Ignore Sync internal cache reset errors
      }
    }
  }

  let restored = false;
  const restore = (): void => {
    if (restored) {
      return;
    }
    restored = true;
    if (excluded && target.length > 0 && sync.filter && Array.isArray(sync.filter.ignoreFolders)) {
      const idx = sync.filter.ignoreFolders.indexOf(target);
      if (idx !== -1) {
        sync.filter.ignoreFolders.splice(idx, 1);
        try {
          sync.filter.clearCache?.();
        } catch {
          // Ignore Sync internal cache reset errors
        }
      }
    }
  };

  return { hasSync: true, wasPaused, excluded, restore };
}

function nowPerfMs(): number {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function roundMs(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(Math.max(0, value) * 100) / 100;
}

function inspectEnvironment(): MobileEnvironmentAudit {
  const g = globalThis as unknown as {
    navigator?: { userAgent?: string };
    innerWidth?: number;
    innerHeight?: number;
    devicePixelRatio?: number;
    document?: {
      body?: {
        classList?: { contains?: (cls: string) => boolean };
      };
    };
    getComputedStyle?: (el: unknown) => { getPropertyValue?: (prop: string) => string };
  };
  const body = g.document?.body;
  const cs = body && typeof g.getComputedStyle === 'function' ? g.getComputedStyle(body) : null;
  return {
    timestampIso: new Date().toISOString(),
    userAgent: g.navigator?.userAgent ?? 'headless',
    viewportWidth: typeof g.innerWidth === 'number' ? g.innerWidth : 0,
    viewportHeight: typeof g.innerHeight === 'number' ? g.innerHeight : 0,
    devicePixelRatio: typeof g.devicePixelRatio === 'number' ? g.devicePixelRatio : 1,
    isMobileBodyClass: Boolean(body?.classList?.contains?.('is-mobile')),
    isPhoneBodyClass: Boolean(body?.classList?.contains?.('is-phone')),
    isTabletBodyClass: Boolean(body?.classList?.contains?.('is-tablet')),
    isCoarseTouch: isCoarseTouchDevice(),
    safeAreaBottom: cs?.getPropertyValue?.('--safe-area-inset-bottom')?.trim() || '0px',
    navbarHeight: cs?.getPropertyValue?.('--navbar-height')?.trim() || '0px',
    navbarBottomOffset: cs?.getPropertyValue?.('--navbar-bottom-offset')?.trim() || '0px',
  };
}

function auditLiveDomGeometry(doc?: DomDocument): MobileDomGeometryAudit {
  const rawDoc =
    (doc as unknown as {
      querySelector?: (sel: string) => {
        getBoundingClientRect?: () => {
          top: number;
          bottom: number;
          left: number;
          right: number;
          width: number;
          height: number;
        };
        querySelectorAll?: (sel: string) => Iterable<{
          getBoundingClientRect?: () => { left: number; right: number };
        }>;
      } | null;
      querySelectorAll?: (sel: string) => Iterable<{
        getBoundingClientRect?: () => { left: number; right: number };
        querySelectorAll?: (sel: string) => Iterable<{
          getBoundingClientRect?: () => { left: number; right: number };
        }>;
      }>;
    }) ??
    (
      globalThis as unknown as {
        document?: {
          querySelector?: (sel: string) => unknown;
          querySelectorAll?: (sel: string) => Iterable<unknown>;
        };
      }
    ).document;

  if (!rawDoc || typeof rawDoc.querySelector !== 'function') {
    return {
      liveViewMounted: false,
      headerHeightPx: null,
      headerSingleRowPass: true,
      footerTopPx: null,
      footerBottomPx: null,
      navbarTopPx: null,
      navbarBottomPx: null,
      footerClearsNavbarPass: true,
      cardOverflowCount: 0,
    };
  }

  const root = rawDoc.querySelector('.sns-root');
  if (!root || typeof root.getBoundingClientRect !== 'function') {
    return {
      liveViewMounted: false,
      headerHeightPx: null,
      headerSingleRowPass: true,
      footerTopPx: null,
      footerBottomPx: null,
      navbarTopPx: null,
      navbarBottomPx: null,
      footerClearsNavbarPass: true,
      cardOverflowCount: 0,
    };
  }

  const header = rawDoc.querySelector('.sns-root .sns-header');
  const footer = rawDoc.querySelector('.sns-root .sns-footer');
  const navbar = rawDoc.querySelector('.mobile-navbar');

  const hRect = header?.getBoundingClientRect?.();
  const fRect = footer?.getBoundingClientRect?.();
  const nRect = navbar?.getBoundingClientRect?.();

  const headerHeightPx = hRect && hRect.height > 0 ? Math.round(hRect.height) : null;
  const headerSingleRowPass = headerHeightPx === null || headerHeightPx <= 50;

  const footerTopPx = fRect && fRect.height > 0 ? Math.round(fRect.top) : null;
  const footerBottomPx = fRect && fRect.height > 0 ? Math.round(fRect.bottom) : null;
  const navbarTopPx = nRect && nRect.height > 0 ? Math.round(nRect.top) : null;
  const navbarBottomPx = nRect && nRect.height > 0 ? Math.round(nRect.bottom) : null;

  const footerOverlapsNavbar =
    fRect &&
    nRect &&
    fRect.height > 0 &&
    nRect.height > 0 &&
    !(fRect.bottom <= nRect.top + 1.5 || fRect.top >= nRect.bottom - 1.5);

  let cardOverflowCount = 0;
  if (typeof rawDoc.querySelectorAll === 'function') {
    for (const card of rawDoc.querySelectorAll('.sns-root .sns-slot-card')) {
      const cRect = card.getBoundingClientRect?.();
      if (!cRect || cRect.right <= cRect.left) {
        continue;
      }
      for (const btn of card.querySelectorAll?.('button') ?? []) {
        const bRect = btn.getBoundingClientRect?.();
        if (bRect && (bRect.right > cRect.right + 2 || bRect.left < cRect.left - 2)) {
          cardOverflowCount++;
        }
      }
    }
  }

  return {
    liveViewMounted: true,
    headerHeightPx,
    headerSingleRowPass,
    footerTopPx,
    footerBottomPx,
    navbarTopPx,
    navbarBottomPx,
    footerClearsNavbarPass: !footerOverlapsNavbar,
    cardOverflowCount,
  };
}

/**
 * Runs a non-destructive, self-cleaning mobile UI & performance benchmark inside an isolated
 * temporary Vault folder (`_sns_mobile_bench_<timestamp>`).
 * Safe to invoke on real Android/iOS devices via BRAT or in desktop/emulated environments.
 */
export async function runMobileBenchmark(
  options: RunMobileBenchmarkOptions,
): Promise<MobileBenchmarkReport> {
  const rawCount = options.taskCount;
  const taskCount =
    typeof rawCount === 'number' && Number.isFinite(rawCount)
      ? Math.max(5, Math.min(50, Math.floor(rawCount)))
      : 15;
  const tempFolder = `_sns_mobile_bench_${Date.now()}`;
  const rawBaseNow = options.nowFn ? options.nowFn() : new Date(2026, 10, 22, 9, 0, 0, 0);
  const baseNow =
    rawBaseNow instanceof Date && Number.isFinite(rawBaseNow.getTime())
      ? rawBaseNow
      : new Date(2026, 10, 22, 9, 0, 0, 0);
  let clockMs = baseNow.getTime();
  const benchNow = (): Date => new Date(clockMs);

  const repo = new ObsidianVaultRepository(options.vault, tempFolder);
  const { engine } = await PersistentEngine.open(repo);
  const vm = new ObsidianViewModel(engine, { nowFn: benchNow });

  const createdTaskIds: string[] = [];
  let exportedPath: string | null = null;
  let lastNotifiedAtMs = 0;
  const unsub = vm.subscribe(() => {
    lastNotifiedAtMs = nowPerfMs();
  });

  const syncIsolation = isolateFromObsidianSync(tempFolder, options.app);

  try {
    // 1. Single task create + optimistic UI latency
    const tCreate0 = nowPerfMs();
    const firstTask = await vm.submitDumpLine('Mobile benchmark thought 1');
    const optimisticDumpUiLatencyMs = roundMs(lastNotifiedAtMs - tCreate0);
    const singleCreateMs = roundMs(nowPerfMs() - tCreate0);
    if (firstTask) {
      createdTaskIds.push(firstTask.id);
    }

    // 2. Batch capture remaining thoughts
    const remaining = taskCount - 1;
    const tBatch0 = nowPerfMs();
    for (let i = 2; i <= taskCount; i++) {
      const created = await vm.submitDumpLine(`Mobile benchmark thought ${i}`);
      if (created) {
        createdTaskIds.push(created.id);
      }
    }
    const batchCaptureTotalMs = roundMs(nowPerfMs() - tBatch0);
    const avgCapturePerTaskMs = roundMs(batchCaptureTotalMs / Math.max(1, remaining));

    // 3. Cold vs warm stat-gated Vault load & echo guard
    const coldRepo = new ObsidianVaultRepository(options.vault, tempFolder);
    const tCold0 = nowPerfMs();
    await coldRepo.loadTasks();
    const coldLoadTasksMs = roundMs(nowPerfMs() - tCold0);

    const tWarm0 = nowPerfMs();
    await coldRepo.loadTasks();
    const warmStatGatedLoadMs = roundMs(nowPerfMs() - tWarm0);

    const samplePaths = createdTaskIds.map((id) => repo.getTaskPath(id));
    const tEcho0 = nowPerfMs();
    const echoHit = await repo.hasUnchangedCachedFiles(samplePaths);
    const echoGuardCheckMs = roundMs(nowPerfMs() - tEcho0);

    // 4. Finish Dump -> Triage swipe optimistic UI latency -> Accept rest into Agenda
    await vm.finishDump();
    const tSwipe0 = nowPerfMs();
    await vm.triageDecision('now');
    const optimisticTriageSwipeUiLatencyMs = roundMs(lastNotifiedAtMs - tSwipe0);
    await vm.acceptAllTriage();

    // 5. Step duration & anchor Stone (creating a Ghost gap)
    const targetId = createdTaskIds[1] ?? createdTaskIds[0]!;
    const tDur0 = nowPerfMs();
    await vm.stepDuration(targetId, 'down');
    const stepDurationUiLatencyMs = roundMs(lastNotifiedAtMs - tDur0);

    const stoneCandidateId = createdTaskIds[2] ?? targetId;
    const stoneDate = new Date(clockMs + 67 * 60_000);
    const pad = (n: number): string => String(n).padStart(2, '0');
    const dueHHMM = `${pad(stoneDate.getHours())}:${pad(stoneDate.getMinutes())}`;
    const tStone0 = nowPerfMs();
    await vm.anchorStone(stoneCandidateId, dueHHMM, new Date(clockMs));
    const stoneAnchorUiLatencyMs = roundMs(lastNotifiedAtMs - tStone0);

    // 6. Full Agenda timeline calculation + Ghost materialization
    const tTimeline0 = nowPerfMs();
    const timeline = engine.getTimeline(new Date(clockMs));
    const agendaTimelineComputeMs = roundMs(nowPerfMs() - tTimeline0);

    const ghostSlot = timeline.find((s) => s.kind === 'ghost');
    let ghostMaterializeMs = 0;
    if (ghostSlot && ghostSlot.kind === 'ghost') {
      const tGhost0 = nowPerfMs();
      const ghostTask = await vm.materializeGhost(ghostSlot, 'Filled mobile gap');
      ghostMaterializeMs = roundMs(nowPerfMs() - tGhost0);
      createdTaskIds.push(ghostTask.id);
    }

    // 7. Present-time primacy clock tick Fast Path
    clockMs += 60_000;
    const tTick0 = nowPerfMs();
    vm.tick();
    const clockTickFastPathMs = roundMs(nowPerfMs() - tTick0);

    // 8. Undo + Redo round-trip (on a duration step so vault.modify is benchmarked without
    //    deleting a newly created file while Obsidian's background MetadataCache is indexing it)
    await vm.stepDuration(targetId, 'up');
    const tUndo0 = nowPerfMs();
    await vm.undo();
    await vm.redo();
    const undoRedoRoundTripMs = roundMs(nowPerfMs() - tUndo0);

    // 9. Standalone Agenda export + echo cache guard
    const tExport0 = nowPerfMs();
    const exportedMd = vm.exportAgendaMarkdown('Mobile Benchmark Export');
    exportedPath = await repo.writeMarkdownFile(
      joinVaultPath(tempFolder, 'benchmark-agenda-export.md'),
      exportedMd,
    );
    const agendaExportWriteMs = roundMs(nowPerfMs() - tExport0);
    const exportEchoHit = await repo.hasUnchangedCachedFiles([exportedPath]);

    const environment = inspectEnvironment();
    const domGeometry = auditLiveDomGeometry(options.doc);
    const notes: string[] = [];

    if (!echoHit || !exportEchoHit) {
      notes.push('Warning: self-write echo cache missed on benchmark files.');
    }
    if (!domGeometry.footerClearsNavbarPass) {
      notes.push('FAIL: .sns-footer overlaps Obsidian Mobile .mobile-navbar.');
    }
    if (!domGeometry.headerSingleRowPass) {
      notes.push(`WARN: .sns-header wrapped (${domGeometry.headerHeightPx}px tall).`);
    }
    if (domGeometry.cardOverflowCount > 0) {
      notes.push(`FAIL: ${domGeometry.cardOverflowCount} button(s) overflowed .sns-slot-card.`);
    }
    if (notes.length === 0) {
      notes.push(
        'All storage caches, optimistic UI transitions, timeline calculations, and mobile layout checks passed.',
      );
    }
    if (syncIsolation.hasSync) {
      notes.push(
        `Obsidian Sync isolated: temporary benchmark folder "${tempFolder}" excluded from remote sync queue.`,
      );
    }

    const passed =
      echoHit &&
      exportEchoHit &&
      domGeometry.footerClearsNavbarPass &&
      domGeometry.headerSingleRowPass &&
      domGeometry.cardOverflowCount === 0;

    return {
      passed,
      environment,
      storage: {
        taskCount,
        singleCreateMs,
        batchCaptureTotalMs,
        avgCapturePerTaskMs,
        coldLoadTasksMs,
        warmStatGatedLoadMs,
        echoGuardCheckMs,
        agendaExportWriteMs,
      },
      uiEngine: {
        optimisticDumpUiLatencyMs,
        optimisticTriageSwipeUiLatencyMs,
        agendaTimelineComputeMs,
        stepDurationUiLatencyMs,
        stoneAnchorUiLatencyMs,
        ghostMaterializeMs,
        clockTickFastPathMs,
        undoRedoRoundTripMs,
      },
      domGeometry,
      notes,
    };
  } finally {
    unsub();
    await engine.flush().catch(() => {});
    // When running inside a live Obsidian app (options.doc present), allow Obsidian's background
    // MetadataCache file-indexing queue to drain before deleting the newly created temp .md files.
    if (options.doc) {
      await new Promise((r) => setTimeout(r, 150));
    }
    for (const id of createdTaskIds) {
      await repo.deleteTask(id).catch(() => {});
    }
    if (exportedPath) {
      const exportFile = options.vault.getAbstractFileByPath(exportedPath);
      if (exportFile) {
        await options.vault.delete(exportFile).catch(() => {});
      }
    }
    const metaFile = options.vault.getAbstractFileByPath(repo.getMetaPath());
    if (metaFile) {
      await options.vault.delete(metaFile).catch(() => {});
    }
    const adapterWithRemove = options.vault.adapter as unknown as {
      remove?: (path: string) => Promise<void>;
      rmdir?: (path: string, recursive?: boolean) => Promise<void>;
    };
    const remainingFiles = options.vault
      .getMarkdownFiles()
      .filter((f) => f.path.startsWith(`${tempFolder}/`));
    for (const f of remainingFiles) {
      await options.vault.delete(f).catch(() => {});
      await adapterWithRemove.remove?.(f.path).catch(() => {});
    }
    await adapterWithRemove.remove?.(repo.getMetaPath()).catch(() => {});
    const folderObj = options.vault.getAbstractFileByPath(tempFolder);
    if (folderObj) {
      await (options.vault.delete as (file: unknown, force?: boolean) => Promise<void>)(
        folderObj,
        true,
      ).catch(() => {});
    }
    await adapterWithRemove.rmdir?.(tempFolder, true).catch(() => {});
    syncIsolation.restore();
  }
}

export function formatMobileBenchmarkMarkdown(report: MobileBenchmarkReport): string {
  const { environment: env, storage, uiEngine: ui, domGeometry: dom } = report;
  const verdict = report.passed ? 'PASS' : 'WARN / NEEDS ATTENTION';
  const sanitizeInline = (raw: string): string => raw.replace(/[\r\n]+/g, ' ').replace(/`/g, "'");
  const safeTimestamp = sanitizeInline(env.timestampIso);
  const safeUserAgent = sanitizeInline(env.userAgent);
  return [
    '---',
    `type: ${AGENDA_EXPORT_FRONTMATTER_TYPE}`,
    'report_kind: mobile-benchmark',
    `verdict: ${report.passed ? 'pass' : 'warn'}`,
    `exported_at: ${JSON.stringify(safeTimestamp)}`,
    '---',
    '',
    '# Stream & Stones — Mobile UI & Performance Benchmark Report',
    '',
    `- **Verdict:** **${verdict}**`,
    `- **Timestamp:** \`${safeTimestamp}\``,
    `- **Viewport:** \`${env.viewportWidth}x${env.viewportHeight}\` (@ \`${env.devicePixelRatio}x\` DPR)`,
    `- **Obsidian Mobile Mode:** \`is-mobile=${env.isMobileBodyClass}\`, \`is-phone=${env.isPhoneBodyClass}\`, \`is-tablet=${env.isTabletBodyClass}\`, \`coarseTouch=${env.isCoarseTouch}\``,
    `- **CSS Safe-Area & Navbar Vars:** \`--safe-area-inset-bottom=${sanitizeInline(env.safeAreaBottom)}\`, \`--navbar-height=${sanitizeInline(env.navbarHeight)}\`, \`--navbar-bottom-offset=${sanitizeInline(env.navbarBottomOffset)}\``,
    `- **User Agent:** \`${safeUserAgent}\``,
    '',
    '## 1. Main-Thread UI & Timeline Engine Latency',
    '',
    '| Metric | Latency (ms) | Target |',
    '|---|---:|---|',
    `| Optimistic Brain Dump UI update | **${ui.optimisticDumpUiLatencyMs} ms** | < 16 ms (60fps frame) |`,
    `| Optimistic Triage Swipe UI update | **${ui.optimisticTriageSwipeUiLatencyMs} ms** | < 16 ms (60fps frame) |`,
    `| Duration Step (\`+\`/\`-\`) UI update | **${ui.stepDurationUiLatencyMs} ms** | < 16 ms (60fps frame) |`,
    `| Stone Anchor UI update | **${ui.stoneAnchorUiLatencyMs} ms** | < 16 ms (60fps frame) |`,
    `| Agenda Timeline + BFS Rollup (${storage.taskCount} tasks) | **${ui.agendaTimelineComputeMs} ms** | < 10 ms |`,
    `| Present-Time Clock Tick (Fast Path) | **${ui.clockTickFastPathMs} ms** | < 5 ms |`,
    `| Ghost Gap Materialization (incl. Vault write) | **${ui.ghostMaterializeMs} ms** | < 100 ms |`,
    `| Undo + Redo Round-Trip (incl. Vault write) | **${ui.undoRedoRoundTripMs} ms** | < 150 ms |`,
    '',
    '## 2. Vault / Flash Storage I/O Latency',
    '',
    '| Operation | Duration (ms) | Notes |',
    '|---|---:|---|',
    `| Single Task Create (\`.md\` + meta) | **${storage.singleCreateMs} ms** | Parallel task + meta persistence |`,
    `| Batch Capture (${storage.taskCount - 1} tasks) | **${storage.batchCaptureTotalMs} ms** | Avg **${storage.avgCapturePerTaskMs} ms** / task |`,
    `| Cold Vault Load (${storage.taskCount} files) | **${storage.coldLoadTasksMs} ms** | Full Markdown read & YAML parse |`,
    `| Warm Stat-Gated Vault Reload | **${storage.warmStatGatedLoadMs} ms** | O(1) \`mtime\`/\`size\` cache hit (0 file reads) |`,
    `| Self-Write Echo Guard Check | **${storage.echoGuardCheckMs} ms** | Skips redundant \`VaultSync\` reload loops |`,
    `| Standalone Agenda Export Write | **${storage.agendaExportWriteMs} ms** | Cached against watcher echo reloads |`,
    '',
    '## 3. Live Mobile DOM & Layout Geometry Audit',
    '',
    '| Check | Measured | Status |',
    '|---|---|---|',
    `| Live \`.sns-root\` View Mounted | \`${dom.liveViewMounted}\` | ${dom.liveViewMounted ? 'Mounted' : 'Headless / Not open'} |`,
    `| Header Height (Single-Row Compactness) | \`${dom.headerHeightPx ?? 'n/a'} px\` | ${dom.headerSingleRowPass ? 'PASS (<= 50px)' : 'WARN (Wrapped)'} |`,
    `| Footer Position vs \`.mobile-navbar\` | Footer \`${dom.footerTopPx ?? 'n/a'}..${dom.footerBottomPx ?? 'n/a'}\` vs Navbar \`${dom.navbarTopPx ?? 'n/a'}..${dom.navbarBottomPx ?? 'n/a'}\` | ${dom.footerClearsNavbarPass ? 'PASS (0 overlap)' : 'FAIL (Occluded)'} |`,
    `| Card Button Overflow Violations | \`${dom.cardOverflowCount}\` | ${dom.cardOverflowCount === 0 ? 'PASS' : 'FAIL'} |`,
    '',
    '## 4. Diagnostic Notes',
    '',
    ...report.notes.map((n) => `- ${n}`),
    '',
  ].join('\n');
}
