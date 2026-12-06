import { PersistentEngine } from '../adapters/persistent-engine.js';
import { buildAgendaExportFilename, createTranslator, formatHHMM } from '../core/index.js';
import {
  ObsidianVaultRepository,
  ObsidianViewModel,
  sortMarkdownFilesForLoadPicker,
  StreamAndStonesViewRenderer,
  VaultSyncController,
  type DomDocument,
  type DomElement,
  type TaskMenuAction,
} from '../obsidian/index.js';
import { BrowserMemoryVault } from './browser-vault.js';
import {
  DEMO_SCENARIOS,
  DEMO_TASKS_FOLDER,
  getDemoScenario,
  seedBrowserVault,
  type DemoScenarioId,
} from './scenarios.js';

export interface DemoHandle {
  loadScenario(id: DemoScenarioId): Promise<void>;
  setClockIso(iso: string): void;
  advanceMinutes(delta: number): void;
  setTheme(theme: 'dark' | 'light'): void;
  selectFile(path: string): void;
  setBanner(text: string | null): void;
  getViewModel(): ObsidianViewModel;
  getVault(): BrowserMemoryVault;
  dispose(): void;
}

declare global {
  interface Window {
    __SNS_DEMO__?: DemoHandle;
  }
}

export function parseLocalIso(iso: string): Date {
  const fallback = (): Date => new Date(2026, 10, 21, 17, 23, 0, 0);
  if (typeof iso !== 'string') {
    return fallback();
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(iso.trim());
  if (!match) {
    return fallback();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return fallback();
  }
  const parsed = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return fallback();
  }
  return parsed;
}

export async function bootstrapDemoApp(): Promise<DemoHandle> {
  const params = new URLSearchParams(window.location.search);
  const initialScenarioParam = (params.get('scenario') ?? 'showcase') as DemoScenarioId;
  const initialTheme = params.get('theme') === 'light' ? 'light' : 'dark';
  const initialBanner = params.get('banner');

  document.documentElement.dataset.theme = initialTheme;

  const pluginMount = document.getElementById('sns-plugin-mount');
  const scenarioSelect = document.getElementById('demo-scenario-select') as HTMLSelectElement | null;
  const scenarioDesc = document.getElementById('demo-scenario-desc');
  const clockReadout = document.getElementById('demo-clock-readout');
  const fileListEl = document.getElementById('vault-file-list');
  const fileCountEl = document.getElementById('vault-file-count');
  const fileEditorEl = document.getElementById('vault-file-editor') as HTMLTextAreaElement | null;
  const fileSelectedPathEl = document.getElementById('vault-selected-path');
  const saveExternalBtn = document.getElementById('vault-save-external') as HTMLButtonElement | null;
  const externalStatusEl = document.getElementById('vault-external-status');
  const bannerEl = document.getElementById('demo-caption-banner');
  const themeBtn = document.getElementById('demo-theme-btn');
  const vaultToggleBtn = document.getElementById('demo-vault-toggle');
  const demoGridEl = document.getElementById('demo-grid');
  const vaultPaneEl = document.getElementById('demo-pane-vault');

  if (!pluginMount) {
    throw new Error('Missing #sns-plugin-mount element');
  }

  const vault = new BrowserMemoryVault();
  let simulatedNow = parseLocalIso(getDemoScenario(initialScenarioParam).initialClockIso);
  let liveClockTimer: number | null = null;
  let currentScenarioId: DemoScenarioId = getDemoScenario(initialScenarioParam).id;
  let selectedFilePath: string | null = null;

  let repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
  let viewModel!: ObsidianViewModel;
  let syncController: VaultSyncController | null = null;
  let renderer: StreamAndStonesViewRenderer | null = null;

  const setBanner = (text: string | null): void => {
    if (!bannerEl) {
      return;
    }
    if (!text) {
      bannerEl.hidden = true;
      bannerEl.textContent = '';
    } else {
      bannerEl.hidden = false;
      bannerEl.textContent = text;
    }
  };
  setBanner(initialBanner);

  const updateClockReadout = (): void => {
    if (clockReadout) {
      clockReadout.textContent = `${formatHHMM(simulatedNow)}${liveClockTimer !== null ? ' (live)' : ' (sim)'}`;
    }
  };

  let lastLoadedEditorPath: string | null = null;
  let lastLoadedEditorContent = '';
  let activeDemoMenuEl: HTMLDivElement | null = null;
  let activeDemoMenuCleanup: (() => void) | null = null;

  const dismissDemoMenu = (): void => {
    if (activeDemoMenuCleanup) {
      activeDemoMenuCleanup();
      activeDemoMenuCleanup = null;
    }
    if (activeDemoMenuEl) {
      activeDemoMenuEl.remove();
      activeDemoMenuEl = null;
    }
  };

  const showDemoTaskMenu = (
    pos?: { x: number; y: number },
    actions?: readonly TaskMenuAction[],
  ): void => {
    dismissDemoMenu();
    if (disposed || !actions || actions.length === 0) {
      return;
    }
    const menu = document.createElement('div');
    menu.className = 'sns-demo-task-menu';
    menu.style.position = 'fixed';
    menu.style.zIndex = '9999';
    menu.style.minWidth = '190px';
    menu.style.padding = '6px';
    menu.style.borderRadius = '8px';
    menu.style.border = '1px solid var(--background-modifier-border, #444)';
    menu.style.background = 'var(--background-secondary, #222)';
    menu.style.boxShadow = '0 8px 24px rgba(0,0,0,0.35)';
    menu.style.display = 'flex';
    menu.style.flexDirection = 'column';
    menu.style.gap = '2px';
    const viewportW = Number.isFinite(window.innerWidth) ? window.innerWidth : 800;
    const viewportH = Number.isFinite(window.innerHeight) ? window.innerHeight : 600;
    const rawX = pos && Number.isFinite(pos.x) ? pos.x : viewportW / 2;
    const rawY = pos && Number.isFinite(pos.y) ? pos.y : viewportH / 2;
    const x = Math.min(Math.max(8, rawX), Math.max(8, viewportW - 210));
    const y = Math.min(Math.max(8, rawY), Math.max(8, viewportH - 280));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = act.label;
      btn.style.textAlign = 'left';
      btn.style.padding = '6px 10px';
      btn.style.border = 'none';
      btn.style.borderRadius = '5px';
      btn.style.background = 'transparent';
      btn.style.color = 'inherit';
      btn.style.cursor = 'pointer';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        dismissDemoMenu();
        act.action();
      });
      menu.appendChild(btn);
    }

    document.body.appendChild(menu);
    activeDemoMenuEl = menu;

    const onOutsideClick = (ev: Event): void => {
      if (activeDemoMenuEl && !activeDemoMenuEl.contains(ev.target as Node | null)) {
        dismissDemoMenu();
      }
    };
    const onEscape = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        dismissDemoMenu();
      }
    };
    activeDemoMenuCleanup = (): void => {
      document.removeEventListener('pointerdown', onOutsideClick, true);
      document.removeEventListener('keydown', onEscape, true);
    };
    document.addEventListener('pointerdown', onOutsideClick, true);
    document.addEventListener('keydown', onEscape, true);
  };

  const renderVaultInspector = (forceSyncEditor = false): void => {
    const entries = vault.listAllFiles();
    const mdEntries = entries.filter((e) => !e.isMeta);

    if (fileCountEl) {
      fileCountEl.textContent = `${mdEntries.length} flat .md file${mdEntries.length === 1 ? '' : 's'} · 0 subfolders`;
    }

    const selectedEntry = selectedFilePath
      ? entries.find((e) => e.path === selectedFilePath)
      : undefined;
    if (!selectedEntry) {
      selectedFilePath = mdEntries[mdEntries.length - 1]?.path ?? entries[0]?.path ?? null;
    }

    if (fileListEl) {
      fileListEl.innerHTML = '';
      if (entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'vault-empty';
        empty.textContent = 'No files yet. Capture a thought in Phase 1 Brain Dump!';
        fileListEl.appendChild(empty);
      } else {
        for (const entry of entries) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `vault-file-item${entry.path === selectedFilePath ? ' is-selected' : ''}${
            entry.isMeta ? ' is-meta' : ''
          }`;
          btn.textContent = entry.name;
          btn.title = entry.path;
          btn.addEventListener('click', () => {
            selectedFilePath = entry.path;
            renderVaultInspector(true);
          });
          fileListEl.appendChild(btn);
        }
      }
    }

    if (fileSelectedPathEl) {
      fileSelectedPathEl.textContent = selectedFilePath ?? 'No file selected';
    }
    if (fileEditorEl) {
      const content = selectedFilePath ? (vault.readRaw(selectedFilePath) ?? '') : '';
      const isDifferentFile = selectedFilePath !== lastLoadedEditorPath;
      const isDirty = !isDifferentFile && fileEditorEl.value !== lastLoadedEditorContent;
      if (forceSyncEditor || isDifferentFile || !isDirty) {
        fileEditorEl.value = content;
        lastLoadedEditorPath = selectedFilePath;
        lastLoadedEditorContent = content;
      }
      fileEditorEl.disabled = !selectedFilePath;
    }
    if (saveExternalBtn) {
      saveExternalBtn.disabled = !selectedFilePath;
    }
  };

  let disposed = false;
  let loadSeq = 0;
  let scenarioQueue: Promise<void> = Promise.resolve();
  const domCleanups: Array<() => void> = [];

  const listen = (
    target: EventTarget | null | undefined,
    type: string,
    handler: EventListenerOrEventListenerObject,
  ): void => {
    if (!target) {
      return;
    }
    target.addEventListener(type, handler);
    domCleanups.push(() => {
      target.removeEventListener(type, handler);
    });
  };

  const stopLiveClock = (): void => {
    if (liveClockTimer !== null) {
      window.clearInterval(liveClockTimer);
      liveClockTimer = null;
    }
  };

  const unsubVault = vault.onChange(() => {
    if (!disposed) {
      renderVaultInspector(false);
    }
  });

  const runLoadScenario = async (id: DemoScenarioId, seq: number): Promise<void> => {
    if (disposed || seq !== loadSeq) {
      return;
    }
    dismissDemoMenu();
    const scenario = getDemoScenario(id);
    currentScenarioId = scenario.id;
    simulatedNow = parseLocalIso(scenario.initialClockIso);
    stopLiveClock();

    syncController?.dispose();
    syncController = null;
    await seedBrowserVault(vault, scenario, DEMO_TASKS_FOLDER);
    if (disposed || seq !== loadSeq) {
      return;
    }

    const nextRepo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
    const { engine, warnings } = await PersistentEngine.open(nextRepo);
    if (disposed || seq !== loadSeq) {
      await engine.flush().catch(() => {});
      return;
    }
    repo = nextRepo;
    viewModel = new ObsidianViewModel(engine, {
      nowFn: () => simulatedNow,
      initialWarnings: warnings,
    });

    const demoRendererOptions = {
      onOpenTask: (taskId: string) => {
        const ownTask = Object.prototype.hasOwnProperty.call(engine.state.tasks, taskId)
          ? engine.state.tasks[taskId]
          : undefined;
        selectedFilePath = ownTask?.externalPath ?? repo.getTaskPath(taskId);
        renderVaultInspector(true);
      },
      onOpenFile: (vaultPath: string) => {
        const files = vault.getMarkdownFiles();
        const exact = files.find((f) => f.path === vaultPath);
        const bySuffix =
          exact ?? files.find((f) => f.path.endsWith(`/${vaultPath}`) || f.name === vaultPath);
        selectedFilePath = bySuffix?.path ?? vaultPath;
        renderVaultInspector(true);
      },
      onShowTaskMenu: (_task: unknown, pos?: { x: number; y: number }, actions?: readonly TaskMenuAction[]) => {
        showDemoTaskMenu(pos, actions);
      },
      onExportAgenda: async () => {
        const snapshot = viewModel.getSnapshot();
        const subTitle =
          snapshot.subAgendaTrail.length > 0
            ? snapshot.subAgendaTrail[snapshot.subAgendaTrail.length - 1]!.title
            : null;
        const filename = buildAgendaExportFilename(viewModel.getNow(), subTitle, viewModel.timeOptions);
        const count =
          snapshot.timeline.filter((s) => s.kind === 'task').length + snapshot.hiddenDoneCount;
        const writtenPath = await repo.writeMarkdownFile(filename, viewModel.exportAgendaMarkdown());
        selectedFilePath = writtenPath;
        const tr = createTranslator(undefined, viewModel.timeOptions.locale);
        viewModel.setTransientStatus(tr('status.exportedAgenda', { count, path: writtenPath }));
        renderVaultInspector(true);
      },
      onLoadFile: async (targetPhase: 'triage' | 'agenda') => {
        const candidates = sortMarkdownFilesForLoadPicker(vault.getMarkdownFiles());
        const chosenPath =
          selectedFilePath && candidates.some((f) => f.path === selectedFilePath)
            ? selectedFilePath
            : candidates[0]?.path;
        if (!chosenPath) {
          viewModel.setTransientStatus('No Markdown (.md) files in demo vault to load.', 'error');
          return;
        }
        const { vaultPath, content } = await repo.readMarkdownFile(chosenPath);
        await viewModel.loadFromLinkFile(content, targetPhase, vaultPath);
        selectedFilePath = vaultPath;
        renderVaultInspector(true);
      },
    };

    if (!renderer) {
      renderer = new StreamAndStonesViewRenderer(
        pluginMount as unknown as DomElement,
        document as unknown as DomDocument,
        viewModel,
        demoRendererOptions,
      );
    } else {
      renderer.rebindViewModel(viewModel);
      renderer.updateOptions(demoRendererOptions);
    }

    syncController = new VaultSyncController(vault, repo, viewModel, { debounceMs: 80 });
    syncController.start();

    if (scenarioSelect) {
      scenarioSelect.value = scenario.id;
    }
    if (scenarioDesc) {
      scenarioDesc.textContent = scenario.description;
    }
    selectedFilePath = null;
    lastLoadedEditorPath = null;
    lastLoadedEditorContent = '';
    updateClockReadout();
    renderVaultInspector(true);
  };

  const loadScenario = (id: DemoScenarioId): Promise<void> => {
    if (disposed) {
      return Promise.resolve();
    }
    const seq = ++loadSeq;
    const run = scenarioQueue.then(
      () => runLoadScenario(id, seq),
      () => runLoadScenario(id, seq),
    );
    scenarioQueue = run.catch(() => {});
    return run;
  };

  if (scenarioSelect) {
    scenarioSelect.innerHTML = '';
    for (const sc of DEMO_SCENARIOS) {
      const opt = document.createElement('option');
      opt.value = sc.id;
      opt.textContent = sc.label;
      scenarioSelect.appendChild(opt);
    }
    listen(scenarioSelect, 'change', () => {
      void loadScenario(scenarioSelect.value as DemoScenarioId);
    });
  }

  const advanceMinutes = (delta: number): void => {
    if (disposed || !Number.isFinite(delta)) {
      return;
    }
    stopLiveClock();
    const nextMs = simulatedNow.getTime() + delta * 60_000;
    if (!Number.isFinite(nextMs)) {
      return;
    }
    const nextDate = new Date(nextMs);
    if (Number.isNaN(nextDate.getTime())) {
      return;
    }
    simulatedNow = nextDate;
    updateClockReadout();
    viewModel.tick();
  };

  listen(document.getElementById('clock-minus-5'), 'click', () => advanceMinutes(-5));
  listen(document.getElementById('clock-plus-1'), 'click', () => advanceMinutes(1));
  listen(document.getElementById('clock-plus-5'), 'click', () => advanceMinutes(5));
  listen(document.getElementById('clock-plus-15'), 'click', () => advanceMinutes(15));
  listen(document.getElementById('clock-live'), 'click', () => {
    if (disposed) {
      return;
    }
    if (liveClockTimer !== null) {
      stopLiveClock();
    } else {
      simulatedNow = new Date();
      liveClockTimer = window.setInterval(() => {
        if (disposed) {
          stopLiveClock();
          return;
        }
        simulatedNow = new Date();
        updateClockReadout();
        viewModel.tick();
      }, 5000);
    }
    updateClockReadout();
    viewModel.tick();
  });

  listen(document.getElementById('demo-reset-btn'), 'click', () => {
    void loadScenario(currentScenarioId);
  });

  listen(themeBtn, 'click', () => {
    if (disposed || !themeBtn) {
      return;
    }
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    themeBtn.textContent = next === 'light' ? 'Dark' : 'Light';
  });

  listen(vaultToggleBtn, 'click', () => {
    if (disposed || !vaultToggleBtn || !vaultPaneEl || !demoGridEl) {
      return;
    }
    const nextHidden = !vaultPaneEl.hidden;
    vaultPaneEl.hidden = nextHidden;
    demoGridEl.classList.toggle('is-solo', nextHidden);
    vaultToggleBtn.classList.toggle('is-active', !nextHidden);
  });

  listen(saveExternalBtn, 'click', async () => {
    if (disposed || !selectedFilePath || !fileEditorEl) {
      return;
    }
    const targetPath = selectedFilePath;
    const nextValue = fileEditorEl.value;
    lastLoadedEditorContent = nextValue;
    try {
      await vault.writeExternalFile(targetPath, nextValue);
      if (disposed) {
        return;
      }
      renderVaultInspector(true);
      if (externalStatusEl) {
        externalStatusEl.textContent = `Saved external edit to ${targetPath} — VaultSync auto-reloaded!`;
      }
    } catch (err) {
      if (!disposed && externalStatusEl) {
        externalStatusEl.textContent = `Could not save ${targetPath}: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
  });

  await loadScenario(currentScenarioId);

  // Optional URL overrides for reproducible screenshots and tutorials
  const clockParam = params.get('clock');
  if (clockParam) {
    simulatedNow = parseLocalIso(clockParam);
    updateClockReadout();
    viewModel.tick();
  }
  const selectParam = params.get('selectFile');
  if (selectParam) {
    selectedFilePath = selectParam;
    renderVaultInspector(true);
  }

  const handle: DemoHandle = {
    loadScenario,
    setClockIso: (iso: string) => {
      if (disposed) {
        return;
      }
      stopLiveClock();
      simulatedNow = parseLocalIso(iso);
      updateClockReadout();
      viewModel.tick();
    },
    advanceMinutes,
    setTheme: (theme: 'dark' | 'light') => {
      if (disposed) {
        return;
      }
      document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
    },
    selectFile: (path: string) => {
      if (disposed) {
        return;
      }
      selectedFilePath = path;
      renderVaultInspector(true);
    },
    setBanner: (text: string | null) => {
      if (disposed) {
        return;
      }
      setBanner(text);
    },
    getViewModel: () => viewModel,
    getVault: () => vault,
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      loadSeq++;
      stopLiveClock();
      dismissDemoMenu();
      for (const cleanup of domCleanups.splice(0)) {
        cleanup();
      }
      unsubVault();
      syncController?.dispose();
      syncController = null;
      renderer?.dispose();
      renderer = null;
      if (window.__SNS_DEMO__ === handle) {
        delete window.__SNS_DEMO__;
      }
    },
  };
  window.__SNS_DEMO__ = handle;
  return handle;
}

if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof document.getElementById === 'function' &&
  document.getElementById('sns-plugin-mount') !== null
) {
  void bootstrapDemoApp();
}
