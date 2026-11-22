import {
  ItemView,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  type App,
  type WorkspaceLeaf,
} from 'obsidian';
import { StreamAndStonesPluginController } from './plugin-controller.js';
import type { StreamAndStonesViewRenderer } from './renderer.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  STREAM_AND_STONES_VIEW_TYPE,
  type DomDocument,
  type DomElement,
} from './types.js';

class StreamAndStonesItemView extends ItemView {
  private renderer: StreamAndStonesViewRenderer | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly controller: StreamAndStonesPluginController,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return STREAM_AND_STONES_VIEW_TYPE;
  }

  getDisplayText(): string {
    return 'Stream & Stones';
  }

  getIcon(): string {
    return 'waves';
  }

  scheduleFocusPrimary(): void {
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
    }
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null;
      if (!this.renderer) {
        return;
      }
      const activeLeaf = this.app?.workspace?.activeLeaf;
      if (activeLeaf && activeLeaf !== this.leaf) {
        return;
      }
      this.renderer.focusPrimary();
    }, 0);
  }

  async onOpen(): Promise<void> {
    const container = this.contentEl as unknown as DomElement;
    const doc = this.contentEl.ownerDocument as unknown as DomDocument;
    this.renderer = this.controller.mountView(container, doc);
    this.scheduleFocusPrimary();
  }

  async onClose(): Promise<void> {
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.renderer) {
      this.controller.unmountView(this.renderer);
      this.renderer = null;
    }
  }
}

class StreamAndStonesSettingTab extends PluginSettingTab {
  private folderDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTasksFolder: string | null = null;

  constructor(
    app: App,
    plugin: StreamAndStonesPlugin,
    private readonly controller: StreamAndStonesPluginController,
  ) {
    super(app, plugin);
  }

  hide(): void {
    if (this.folderDebounceTimer !== null) {
      clearTimeout(this.folderDebounceTimer);
      this.folderDebounceTimer = null;
    }
    if (this.pendingTasksFolder !== null) {
      const folder = this.pendingTasksFolder;
      this.pendingTasksFolder = null;
      void this.controller.updateSettings({ tasksFolder: folder });
    }
  }

  display(): void {
    this.hide();
    const { containerEl } = this;
    containerEl.innerHTML = '';

    const heading = containerEl.ownerDocument.createElement('h2');
    heading.textContent = 'Stream & Stones';
    containerEl.appendChild(heading);

    new Setting(containerEl)
      .setName('Tasks folder')
      .setDesc(
        'Flat Vault folder where task Markdown files are stored (leave empty for Vault root). No now/ or later/ subfolders are ever created.',
      )
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_OBSIDIAN_SETTINGS.tasksFolder)
          .setValue(this.controller.settings.tasksFolder)
          .onChange((value) => {
            this.pendingTasksFolder = value;
            if (this.folderDebounceTimer !== null) {
              clearTimeout(this.folderDebounceTimer);
            }
            this.folderDebounceTimer = setTimeout(() => {
              this.folderDebounceTimer = null;
              const folder = this.pendingTasksFolder;
              this.pendingTasksFolder = null;
              if (folder !== null) {
                void this.controller.updateSettings({ tasksFolder: folder });
              }
            }, 350);
          }),
      );

    new Setting(containerEl)
      .setName('Clock tick interval (ms)')
      .setDesc(
        'How frequently present-time primacy recalculates the Agenda timeline (1000–300000 ms).',
      )
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs))
          .setValue(String(this.controller.settings.tickIntervalMs))
          .onChange(async (value) => {
            if (value.trim().length === 0) {
              return;
            }
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              await this.controller.updateSettings({ tickIntervalMs: parsed });
            }
          }),
      );

    new Setting(containerEl)
      .setName('Triage swipe threshold (px)')
      .setDesc('Horizontal pointer/touch drag distance required to commit a Left/Right triage swipe.')
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx))
          .setValue(String(this.controller.settings.swipeThresholdPx))
          .onChange(async (value) => {
            if (value.trim().length === 0) {
              return;
            }
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              await this.controller.updateSettings({ swipeThresholdPx: parsed });
            }
          }),
      );
  }
}

export default class StreamAndStonesPlugin extends Plugin {
  public controller!: StreamAndStonesPluginController;
  private visibilityListener: (() => void) | null = null;

  async onload(): Promise<void> {
    this.controller = new StreamAndStonesPluginController({
      vault: this.app.vault,
      loadSettings: () => this.loadData(),
      saveSettings: (settings) => this.saveData(settings),
      openTaskFile: async (vaultPath) => {
        await this.app.workspace.openLinkText(vaultPath, '', 'tab');
      },
      onLayoutReady: (callback) => {
        this.app.workspace.onLayoutReady(callback);
      },
      isVisible: () => typeof document === 'undefined' || !document.hidden,
    });

    await this.controller.load();

    if (typeof document !== 'undefined') {
      this.visibilityListener = () => {
        if (!document.hidden) {
          this.controller?.tickNow();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }

    this.registerView(
      STREAM_AND_STONES_VIEW_TYPE,
      (leaf) => new StreamAndStonesItemView(leaf, this.controller),
    );

    if (typeof this.registerEvent === 'function' && typeof this.app.workspace.on === 'function') {
      this.registerEvent(
        this.app.workspace.on('active-leaf-change', (leaf) => {
          if (leaf?.view instanceof StreamAndStonesItemView) {
            leaf.view.scheduleFocusPrimary();
          }
        }),
      );
    }

    this.addRibbonIcon('waves', 'Open Stream & Stones', () => {
      void this.activateView();
    });

    this.addCommand({
      id: 'open-stream-and-stones-view',
      name: 'Open Stream & Stones view',
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: 'open-brain-dump',
      name: 'Open Phase 1: Brain Dump',
      callback: async () => {
        await this.controller.openPhase('dump');
        await this.activateView();
      },
    });

    this.addCommand({
      id: 'open-triage',
      name: 'Open Phase 2: Triage',
      callback: async () => {
        await this.controller.openPhase('triage');
        await this.activateView();
      },
    });

    this.addCommand({
      id: 'open-agenda',
      name: 'Open Phase 3: Agenda',
      callback: async () => {
        await this.controller.openPhase('agenda');
        await this.activateView();
      },
    });

    this.addCommand({
      id: 'reload-from-vault',
      name: 'Reload tasks from Vault',
      callback: async () => {
        await this.controller.reloadFromVault();
        new Notice('Stream & Stones synced with Vault.');
      },
    });

    this.addCommand({
      id: 'export-agenda-markdown',
      name: 'Export Agenda to standalone Markdown file',
      callback: async () => {
        const { path, count } = await this.controller.exportAgendaToFile();
        new Notice(`Exported Agenda (${count} task(s)) to ${path}`);
      },
    });

    this.addCommand({
      id: 'load-active-file-triage',
      name: 'Load active Markdown file into Triage',
      callback: async () => {
        const activeFile = this.app.workspace.getActiveFile?.();
        if (!activeFile || activeFile.extension !== 'md') {
          new Notice('Open a Markdown (.md) file first to load it into Triage.');
          return;
        }
        const result = await this.controller.loadInputFile(activeFile.path, 'triage');
        await this.activateView();
        new Notice(`Loaded ${result.taskIds.length} task(s) from ${activeFile.name} into Triage.`);
      },
    });

    this.addCommand({
      id: 'load-active-file-agenda',
      name: 'Load active Markdown file into Agenda',
      callback: async () => {
        const activeFile = this.app.workspace.getActiveFile?.();
        if (!activeFile || activeFile.extension !== 'md') {
          new Notice('Open a Markdown (.md) file first to load it into Agenda.');
          return;
        }
        const result = await this.controller.loadInputFile(activeFile.path, 'agenda');
        await this.activateView();
        new Notice(`Loaded ${result.taskIds.length} task(s) from ${activeFile.name} into Agenda.`);
      },
    });

    this.addSettingTab(new StreamAndStonesSettingTab(this.app, this, this.controller));
  }

  onunload(): void {
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    this.controller?.unload();
  }

  async activateView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(STREAM_AND_STONES_VIEW_TYPE);
    const leaf = existing[0] ?? this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: STREAM_AND_STONES_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof StreamAndStonesItemView) {
      leaf.view.scheduleFocusPrimary();
    }
  }
}
