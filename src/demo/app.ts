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

interface DemoHandle {
  loadScenario(id: DemoScenarioId): Promise<void>;
  setClockIso(iso: string): void;
  advanceMinutes(delta: number): void;
  setTheme(theme: 'dark' | 'light'): void;
  selectFile(path: string): void;
  setBanner(text: string | null): void;
  getViewModel(): ObsidianViewModel;
  getVault(): BrowserMemoryVault;
}

declare global {
  interface Window {
    __SNS_DEMO__?: DemoHandle;
  }
}

function parseLocalIso(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(iso.trim());
  if (!match) {
    return new Date(2026, 10, 21, 17, 23, 0, 0);
  }
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? '0'),
    0,
  );
}

async function bootstrap(): Promise<void> {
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
    if (!actions || actions.length === 0) {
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
    const x = Math.min(Math.max(8, pos?.x ?? window.innerWidth / 2), Math.max(8, window.innerWidth - 210));
    const y = Math.min(Math.max(8, pos?.y ?? window.innerHeight / 2), Math.max(8, window.innerHeight - 280));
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

  vault.onChange(() => {
    renderVaultInspector(false);
  });

  const loadScenario = async (id: DemoScenarioId): Promise<void> => {
    dismissDemoMenu();
    const scenario = getDemoScenario(id);
    currentScenarioId = scenario.id;
    simulatedNow = parseLocalIso(scenario.initialClockIso);
    if (liveClockTimer !== null) {
      window.clearInterval(liveClockTimer);
      liveClockTimer = null;
    }

    syncController?.dispose();
    await seedBrowserVault(vault, scenario, DEMO_TASKS_FOLDER);

    repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
    const { engine, warnings } = await PersistentEngine.open(repo);
    viewModel = new ObsidianViewModel(engine, {
      nowFn: () => simulatedNow,
      initialWarnings: warnings,
    });

    const demoRendererOptions = {
      onOpenTask: (taskId: string) => {
        selectedFilePath = engine.state.tasks[taskId]?.externalPath ?? repo.getTaskPath(taskId);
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

  if (scenarioSelect) {
    scenarioSelect.innerHTML = '';
    for (const sc of DEMO_SCENARIOS) {
      const opt = document.createElement('option');
      opt.value = sc.id;
      opt.textContent = sc.label;
      scenarioSelect.appendChild(opt);
    }
    scenarioSelect.addEventListener('change', () => {
      void loadScenario(scenarioSelect.value as DemoScenarioId);
    });
  }

  const advanceMinutes = (delta: number): void => {
    if (liveClockTimer !== null) {
      window.clearInterval(liveClockTimer);
      liveClockTimer = null;
    }
    simulatedNow = new Date(simulatedNow.getTime() + delta * 60_000);
    updateClockReadout();
    viewModel.tick();
  };

  document.getElementById('clock-minus-5')?.addEventListener('click', () => advanceMinutes(-5));
  document.getElementById('clock-plus-1')?.addEventListener('click', () => advanceMinutes(1));
  document.getElementById('clock-plus-5')?.addEventListener('click', () => advanceMinutes(5));
  document.getElementById('clock-plus-15')?.addEventListener('click', () => advanceMinutes(15));
  document.getElementById('clock-live')?.addEventListener('click', () => {
    if (liveClockTimer !== null) {
      window.clearInterval(liveClockTimer);
      liveClockTimer = null;
    } else {
      simulatedNow = new Date();
      liveClockTimer = window.setInterval(() => {
        simulatedNow = new Date();
        updateClockReadout();
        viewModel.tick();
      }, 5000);
    }
    updateClockReadout();
    viewModel.tick();
  });

  document.getElementById('demo-reset-btn')?.addEventListener('click', () => {
    void loadScenario(currentScenarioId);
  });

  themeBtn?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    themeBtn.textContent = next === 'light' ? 'Dark' : 'Light';
  });

  vaultToggleBtn?.addEventListener('click', () => {
    if (!vaultPaneEl || !demoGridEl) {
      return;
    }
    const nextHidden = !vaultPaneEl.hidden;
    vaultPaneEl.hidden = nextHidden;
    demoGridEl.classList.toggle('is-solo', nextHidden);
    vaultToggleBtn.classList.toggle('is-active', !nextHidden);
  });

  saveExternalBtn?.addEventListener('click', async () => {
    if (!selectedFilePath || !fileEditorEl) {
      return;
    }
    const nextValue = fileEditorEl.value;
    lastLoadedEditorContent = nextValue;
    await vault.writeExternalFile(selectedFilePath, nextValue);
    renderVaultInspector(true);
    if (externalStatusEl) {
      externalStatusEl.textContent = `Saved external edit to ${selectedFilePath} — VaultSync auto-reloaded!`;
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

  window.__SNS_DEMO__ = {
    loadScenario,
    setClockIso: (iso: string) => {
      simulatedNow = parseLocalIso(iso);
      updateClockReadout();
      viewModel.tick();
    },
    advanceMinutes,
    setTheme: (theme: 'dark' | 'light') => {
      document.documentElement.dataset.theme = theme;
    },
    selectFile: (path: string) => {
      selectedFilePath = path;
      renderVaultInspector(true);
    },
    setBanner,
    getViewModel: () => viewModel,
    getVault: () => vault,
  };
}

void bootstrap();
