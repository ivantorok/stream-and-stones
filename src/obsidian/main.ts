import {
  FuzzySuggestModal,
  ItemView,
  Menu,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  type App,
  type TFile,
  type WorkspaceLeaf,
} from 'obsidian';
import {
  buildVaultPathIndex,
  collectCycleCreatingChildIds,
  createTranslator,
  DEFAULT_KEYBINDINGS,
  formatKeybindingList,
  formatLinkFileLoadStatus,
  isPathInQuickAddScope,
  isValidTimeZone,
  LOCALE_LABELS,
  parseKeybindingListInput,
  SUPPORTED_LOCALES,
  type ControlActionId,
  type MobileAgendaLongPressAction,
  type MobileAgendaSwipeAction,
  type MobileLaterLongPressAction,
  type MobileLaterSwipeAction,
  type MobileSwipeAction,
  type MobileTapTitleAction,
  type MouseMiddleClickAction,
  type MouseTimeClickAction,
  type MouseTitleClickAction,
  type MouseTitleDoubleClickAction,
  type QuickAddScope,
  type TaskNode,
  type VaultPathIndexEntry,
} from '../core/index.js';
import { sortMarkdownFilesForLoadPicker } from './load-file-picker.js';
import { StreamAndStonesPluginController } from './plugin-controller.js';
import type { StreamAndStonesViewRenderer } from './renderer.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  STREAM_AND_STONES_VIEW_TYPE,
  type DomDocument,
  type DomElement,
} from './types.js';

type TaskReaddModalItem =
  | { readonly kind: 'task'; readonly task: TaskNode }
  | { readonly kind: 'external'; readonly entry: VaultPathIndexEntry };

class TaskReaddSuggestModal extends FuzzySuggestModal<TaskReaddModalItem> {
  constructor(
    app: App,
    private readonly items: TaskReaddModalItem[],
    private readonly onChoose: (item: TaskReaddModalItem) => void,
    placeholder = 'Select task to re-add…',
  ) {
    super(app);
    this.setPlaceholder?.(placeholder);
  }

  getItems(): TaskReaddModalItem[] {
    return this.items;
  }

  getItemText(item: TaskReaddModalItem): string {
    if (item.kind === 'external') {
      const folder = item.entry.folder ? ` (${item.entry.folder})` : '';
      return `[Note] ${item.entry.stem}${folder}`;
    }
    const statusMark = item.task.status === 'done' ? '[✓] ' : '[○] ';
    return `${statusMark}${item.task.title}`;
  }

  onChooseItem(item: TaskReaddModalItem, _evt: MouseEvent | KeyboardEvent): void {
    this.onChoose(item);
  }
}

class MarkdownFileSuggestModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly files: TFile[],
    private readonly onChoose: (file: TFile) => void,
    placeholder: string,
  ) {
    super(app);
    this.setPlaceholder?.(placeholder);
  }

  getItems(): TFile[] {
    return this.files;
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile, _evt: MouseEvent | KeyboardEvent): void {
    this.onChoose(file);
  }
}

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
    if (this.renderer) {
      this.controller.unmountView(this.renderer);
      this.renderer = null;
    }
    this.contentEl.classList?.add('sns-view-content');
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
    await this.controller.flush();
    this.contentEl.classList?.remove('sns-view-content');
  }
}

class StreamAndStonesSettingTab extends PluginSettingTab {
  private folderDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTasksFolder: string | null = null;
  private disposed = false;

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
      if (!this.disposed) {
        void this.controller.updateSettings({ tasksFolder: folder });
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.folderDebounceTimer !== null) {
      clearTimeout(this.folderDebounceTimer);
      this.folderDebounceTimer = null;
    }
    this.pendingTasksFolder = null;
  }

  display(): void {
    if (this.disposed) {
      return;
    }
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
            if (this.disposed) {
              return;
            }
            this.pendingTasksFolder = value;
            if (this.folderDebounceTimer !== null) {
              clearTimeout(this.folderDebounceTimer);
            }
            this.folderDebounceTimer = setTimeout(() => {
              this.folderDebounceTimer = null;
              const folder = this.pendingTasksFolder;
              this.pendingTasksFolder = null;
              if (!this.disposed && folder !== null) {
                void this.controller.updateSettings({ tasksFolder: folder });
              }
            }, 350);
          }),
      );

    new Setting(containerEl)
      .setName('Export folder')
      .setDesc(
        'Default Vault folder for standalone exported Agenda .md files (leave empty to use the Tasks folder).',
      )
      .addText((text) =>
        text
          .setPlaceholder(this.controller.settings.tasksFolder || 'Vault root')
          .setValue(this.controller.settings.exportFolder)
          .onChange(async (value) => {
            await this.controller.updateSettings({ exportFolder: value });
          }),
      );

    new Setting(containerEl)
      .setName('Quick-Add search scope')
      .setDesc(
        'Which Vault Markdown notes appear in Quick-Add / Re-Add fuzzy search (external notes are read-only pointers in stream-and-stones.md and are never modified).',
      )
      .addDropdown?.((dd) =>
        dd
          .addOption('tasks-folder', 'Tasks folder only (default)')
          .addOption('folders', 'Selected folders & subfolders')
          .addOption('vault', 'Entire Vault')
          .setValue(this.controller.settings.quickAddScope)
          .onChange(async (value) => {
            await this.controller.updateSettings({ quickAddScope: value as QuickAddScope });
            if (!this.disposed) {
              this.display();
            }
          }),
      );

    if (this.controller.settings.quickAddScope === 'folders') {
      new Setting(containerEl)
        .setName('Quick-Add included folders')
        .setDesc('Comma-separated Vault folders (scanned recursively) for Quick-Add fuzzy search.')
        .addText((text) =>
          text
            .setPlaceholder('Projects, Areas/Work')
            .setValue(this.controller.settings.quickAddFolders.join(', '))
            .onChange(async (value) => {
              const folders = value
                .split(',')
                .map((s) => s.trim())
                .filter((s) => s.length > 0);
              await this.controller.updateSettings({ quickAddFolders: folders });
            }),
        );
    }

    if (this.controller.settings.quickAddScope !== 'tasks-folder') {
      new Setting(containerEl)
        .setName('Quick-Add excluded folders')
        .setDesc('Comma-separated Vault folders excluded from Quick-Add fuzzy search.')
        .addText((text) =>
          text
            .setPlaceholder('Templates, Archive')
            .setValue(this.controller.settings.quickAddExcludeFolders.join(', '))
            .onChange(async (value) => {
              const folders = value
                .split(',')
                .map((s) => s.trim())
                .filter((s) => s.length > 0);
              await this.controller.updateSettings({ quickAddExcludeFolders: folders });
            }),
        );
    }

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
      .setName('Default task duration (minutes)')
      .setDesc('Initial duration assigned to newly created tasks and subtasks (1–1440 min).')
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_OBSIDIAN_SETTINGS.defaultDurationMinutes))
          .setValue(String(this.controller.settings.defaultDurationMinutes))
          .onChange(async (value) => {
            if (value.trim().length === 0) {
              return;
            }
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              await this.controller.updateSettings({ defaultDurationMinutes: parsed });
            }
          }),
      );

    new Setting(containerEl)
      .setName('Timezone')
      .setDesc(
        'Use "local" for host system time, or any IANA timezone (e.g. America/New_York, Europe/Berlin, Asia/Tokyo).',
      )
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_OBSIDIAN_SETTINGS.timeZone)
          .setValue(this.controller.settings.timeZone)
          .onChange(async (value) => {
            const trimmed = value.trim();
            if (trimmed.length === 0) {
              await this.controller.updateSettings({
                timeZone: DEFAULT_OBSIDIAN_SETTINGS.timeZone,
              });
            } else if (isValidTimeZone(trimmed)) {
              await this.controller.updateSettings({ timeZone: trimmed });
            }
          }),
      );

    new Setting(containerEl)
      .setName('Language')
      .setDesc('Select the UI/core message catalog language.')
      .addDropdown?.((dropdown) => {
        for (const code of SUPPORTED_LOCALES) {
          dropdown.addOption(code, `${LOCALE_LABELS[code]} (${code})`);
        }
        dropdown
          .setValue(this.controller.settings.locale)
          .onChange(async (value) => {
            await this.controller.updateSettings({ locale: value });
          });
      });

    const mouseHeading = containerEl.ownerDocument.createElement('h3');
    mouseHeading.textContent = 'Desktop Mouse Controls';
    containerEl.appendChild(mouseHeading);

    new Setting(containerEl)
      .setName('Task title click action')
      .setDesc('Action when clicking a task title on desktop.')
      .addDropdown?.((dd) =>
        dd
          .addOption('open-edit', 'Open note for editing')
          .addOption('open-sub-agenda', 'Open as sub-agenda')
          .addOption('select-only', 'Select card only')
          .setValue(this.controller.settings.mouse.titleClickAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mouse: {
                ...this.controller.settings.mouse,
                titleClickAction: value as MouseTitleClickAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Task title double-click action')
      .setDesc('Action when double-clicking a task title on desktop.')
      .addDropdown?.((dd) =>
        dd
          .addOption('open-sub-agenda', 'Open as sub-agenda')
          .addOption('open-edit', 'Open note for editing')
          .addOption('rename', 'Inline rename')
          .addOption('none', 'None')
          .setValue(this.controller.settings.mouse.titleDoubleClickAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mouse: {
                ...this.controller.settings.mouse,
                titleDoubleClickAction: value as MouseTitleDoubleClickAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Task title middle-click action')
      .setDesc('Action when middle-clicking a task title on desktop.')
      .addDropdown?.((dd) =>
        dd
          .addOption('open-sub-agenda', 'Open as sub-agenda')
          .addOption('open-edit', 'Open note for editing')
          .addOption('done', 'Mark task done')
          .addOption('none', 'None')
          .setValue(this.controller.settings.mouse.middleClickAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mouse: {
                ...this.controller.settings.mouse,
                middleClickAction: value as MouseMiddleClickAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Time badge click action')
      .setDesc('Action when clicking a task time range in Agenda.')
      .addDropdown?.((dd) =>
        dd
          .addOption('set-stone-time', 'Set / reschedule Stone time')
          .addOption('toggle-stone', 'Toggle Stone at current position')
          .addOption('none', 'None')
          .setValue(this.controller.settings.mouse.timeClickAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mouse: {
                ...this.controller.settings.mouse,
                timeClickAction: value as MouseTimeClickAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Show hover action buttons on desktop')
      .setDesc('Reveal inline action buttons when hovering Agenda rows (disable for pure keyboard minimalism).')
      .addToggle?.((toggle) =>
        toggle
          .setValue(this.controller.settings.mouse.enableHoverActions)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mouse: { ...this.controller.settings.mouse, enableHoverActions: value },
            });
          }),
      );

    const mobileHeading = containerEl.ownerDocument.createElement('h3');
    mobileHeading.textContent = 'Mobile Gestures';
    containerEl.appendChild(mobileHeading);

    new Setting(containerEl)
      .setName('Triage swipe threshold (px)')
      .setDesc('Horizontal pointer/touch drag distance required to commit a Left/Right triage swipe.')
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx))
          .setValue(String(this.controller.settings.mobile.swipeThresholdPx))
          .onChange(async (value) => {
            if (value.trim().length === 0) {
              return;
            }
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              await this.controller.updateSettings({
                mobile: { ...this.controller.settings.mobile, swipeThresholdPx: parsed },
              });
            }
          }),
      );

    new Setting(containerEl)
      .setName('Swipe right action')
      .setDesc('Action triggered when swiping a Triage card to the right.')
      .addDropdown?.((dd) =>
        dd
          .addOption('now', 'Send to Now (Agenda)')
          .addOption('later', 'Defer to Later')
          .addOption('done', 'Mark done')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.swipeRightAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                swipeRightAction: value as MobileSwipeAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Swipe left action')
      .setDesc('Action triggered when swiping a Triage card to the left.')
      .addDropdown?.((dd) =>
        dd
          .addOption('later', 'Defer to Later')
          .addOption('now', 'Send to Now (Agenda)')
          .addOption('done', 'Mark done')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.swipeLeftAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                swipeLeftAction: value as MobileSwipeAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Touch edge guard (px)')
      .setDesc('Horizontal screen-edge deadzone so Obsidian Mobile sidebar swipes stay unobstructed.')
      .addText((text) =>
        text
          .setPlaceholder(String(DEFAULT_OBSIDIAN_SETTINGS.mobile.touchEdgeGuardPx))
          .setValue(String(this.controller.settings.mobile.touchEdgeGuardPx))
          .onChange(async (value) => {
            if (value.trim().length === 0) {
              return;
            }
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
              await this.controller.updateSettings({
                mobile: { ...this.controller.settings.mobile, touchEdgeGuardPx: parsed },
              });
            }
          }),
      );

    new Setting(containerEl)
      .setName('Two-tap title open on mobile')
      .setDesc('First tap selects a task card and reveals actions; second tap runs the tap action.')
      .addToggle?.((toggle) =>
        toggle
          .setValue(this.controller.settings.mobile.twoTapTitleOpen)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: { ...this.controller.settings.mobile, twoTapTitleOpen: value },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Mobile task title tap action')
      .setDesc('Action when tapping a selected task title on touch devices.')
      .addDropdown?.((dd) =>
        dd
          .addOption('open-edit', 'Open note for editing')
          .addOption('open-sub-agenda', 'Open as sub-agenda')
          .setValue(this.controller.settings.mobile.tapTitleAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                tapTitleAction: value as MobileTapTitleAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Agenda swipe right action')
      .setDesc('Action triggered when swiping an Agenda task card to the right.')
      .addDropdown?.((dd) =>
        dd
          .addOption('done', 'Mark done / Reopen')
          .addOption('remove', 'Remove from Agenda')
          .addOption('defer', 'Defer to Later')
          .addOption('toggle-stone', 'Anchor / Unanchor Stone')
          .addOption('open-sub-agenda', 'Open sub-agenda')
          .addOption('group', 'Group into sub-agenda…')
          .addOption('elevate', 'Elevate up / Ungroup subtasks')
          .addOption('quick-add', 'Quick-add task below')
          .addOption('menu', 'Open Local Menu')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.agendaSwipeRightAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                agendaSwipeRightAction: value as MobileAgendaSwipeAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Agenda swipe left action')
      .setDesc('Action triggered when swiping an Agenda task card to the left.')
      .addDropdown?.((dd) =>
        dd
          .addOption('remove', 'Remove from Agenda')
          .addOption('done', 'Mark done / Reopen')
          .addOption('defer', 'Defer to Later')
          .addOption('toggle-stone', 'Anchor / Unanchor Stone')
          .addOption('open-sub-agenda', 'Open sub-agenda')
          .addOption('group', 'Group into sub-agenda…')
          .addOption('elevate', 'Elevate up / Ungroup subtasks')
          .addOption('quick-add', 'Quick-add task below')
          .addOption('menu', 'Open Local Menu')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.agendaSwipeLeftAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                agendaSwipeLeftAction: value as MobileAgendaSwipeAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Agenda long-press action')
      .setDesc('Action triggered when holding down an Agenda task card on mobile touchscreens.')
      .addDropdown?.((dd) =>
        dd
          .addOption('menu', 'Open Local Menu')
          .addOption('done', 'Mark done / Reopen')
          .addOption('toggle-stone', 'Anchor / Unanchor Stone')
          .addOption('rename', 'Rename task')
          .addOption('open-sub-agenda', 'Open sub-agenda')
          .addOption('group', 'Group into sub-agenda…')
          .addOption('elevate', 'Elevate up / Ungroup subtasks')
          .addOption('quick-add', 'Quick-add task below')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.agendaLongPressAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                agendaLongPressAction: value as MobileAgendaLongPressAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Later swipe left action')
      .setDesc('Action triggered when swiping a Later drawer task to the left.')
      .addDropdown?.((dd) =>
        dd
          .addOption('promote', 'Back to Agenda (Now)')
          .addOption('remove', 'Remove from Later')
          .addOption('done', 'Mark done')
          .addOption('open-sub-agenda', 'Open sub-agenda')
          .addOption('quick-add', 'Quick-add deferred task below')
          .addOption('menu', 'Open Local Menu')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.laterSwipeLeftAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                laterSwipeLeftAction: value as MobileLaterSwipeAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Later swipe right action')
      .setDesc('Action triggered when swiping a Later drawer task to the right.')
      .addDropdown?.((dd) =>
        dd
          .addOption('remove', 'Remove from Later')
          .addOption('promote', 'Back to Agenda (Now)')
          .addOption('done', 'Mark done')
          .addOption('open-sub-agenda', 'Open sub-agenda')
          .addOption('quick-add', 'Quick-add deferred task below')
          .addOption('menu', 'Open Local Menu')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.laterSwipeRightAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                laterSwipeRightAction: value as MobileLaterSwipeAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Later long-press action')
      .setDesc('Action triggered when holding down a Later drawer task on mobile touchscreens.')
      .addDropdown?.((dd) =>
        dd
          .addOption('menu', 'Open Local Menu')
          .addOption('promote', 'Back to Agenda (Now)')
          .addOption('remove', 'Remove from Later')
          .addOption('done', 'Mark done')
          .addOption('rename', 'Rename task')
          .addOption('open-sub-agenda', 'Open sub-agenda')
          .addOption('quick-add', 'Quick-add deferred task below')
          .addOption('none', 'Disabled')
          .setValue(this.controller.settings.mobile.laterLongPressAction)
          .onChange(async (value) => {
            await this.controller.updateSettings({
              mobile: {
                ...this.controller.settings.mobile,
                laterLongPressAction: value as MobileLaterLongPressAction,
              },
            });
          }),
      );

    new Setting(containerEl)
      .setName('Record Agenda History (agenda-history.md)')
      .setDesc('Append timestamped actions (add, move, done, remove) to agenda-history.md in your tasks folder.')
      .addToggle?.((toggle) =>
        toggle
          .setValue(this.controller.settings.recordAgendaHistory)
          .onChange(async (value) => {
            await this.controller.updateSettings({ recordAgendaHistory: value });
          }),
      );

    const keysHeading = containerEl.ownerDocument.createElement('h3');
    keysHeading.textContent = 'Keyboard Shortcuts (Desktop)';
    containerEl.appendChild(keysHeading);

    const editableShortcuts: Array<[ControlActionId, string]> = [
      ['task.openEdit', 'Open task for editing'],
      ['task.openSubAgenda', 'Open task as sub-agenda'],
      ['subAgenda.back', 'Return from sub-agenda'],
      ['task.inspect', 'Toggle read-only Task Inspector'],
      ['task.done', 'Mark task done / Reopen'],
      ['agenda.clearDone', 'Clear completed tasks from Agenda'],
      ['agenda.toggleHideDone', 'Hide / show completed tasks in Agenda'],
      ['agenda.toggleArrangeMode', 'Toggle Arrange (drag-and-drop & grouping) mode in Agenda'],
      ['agenda.toggleSelect', 'Mark / unmark task for batch grouping or elevating'],
      ['task.group', 'Group selected task(s) into sub-agenda'],
      ['task.elevate', 'Elevate selected task(s) up one level (or ungroup subtasks at root)'],
      ['task.elevateToRoot', 'Elevate selected task(s) to top of root Agenda'],
      ['agenda.remove', 'Remove task from Agenda / Later'],
      ['task.toggleStone', 'Toggle Stone at current position'],
      ['task.setStoneTime', 'Set / reschedule Stone time'],
      ['task.quickAdd', 'Quick-add task'],
      ['agenda.export', 'Export Agenda to Markdown'],
      ['agenda.loadFile', 'Load Markdown file into Agenda'],
      ['triage.loadFile', 'Load Markdown file into Triage'],
      ['triage.now', 'Triage → Now'],
      ['triage.later', 'Triage → Later'],
    ];

    for (const [actionId, label] of editableShortcuts) {
      new Setting(containerEl)
        .setName(label)
        .setDesc(`Comma-separated keys (default: ${formatKeybindingList(DEFAULT_KEYBINDINGS[actionId])}).`)
        .addText((text) =>
          text
            .setPlaceholder(formatKeybindingList(DEFAULT_KEYBINDINGS[actionId]))
            .setValue(formatKeybindingList(this.controller.settings.keybindings[actionId]))
            .onChange(async (value) => {
              const parsed = parseKeybindingListInput(value);
              if (parsed.length > 0) {
                await this.controller.updateSettings({
                  keybindings: {
                    ...this.controller.settings.keybindings,
                    [actionId]: parsed,
                  },
                });
              }
            }),
        );
    }

    new Setting(containerEl)
      .setName('Reset keyboard shortcuts')
      .setDesc('Restore all keyboard shortcuts to their default bindings.')
      .addButton?.((btn) =>
        btn.setButtonText('Reset defaults').onClick(async () => {
          await this.controller.updateSettings({ keybindings: { ...DEFAULT_KEYBINDINGS } });
          if (!this.disposed) {
            this.display();
          }
        }),
      );

    const diagHeading = containerEl.ownerDocument.createElement('h3');
    diagHeading.textContent = 'Mobile Diagnostics & Benchmark';
    containerEl.appendChild(diagHeading);

    new Setting(containerEl)
      .setName('Run mobile UI & performance benchmark')
      .setDesc(
        'Executes a non-destructive storage, timeline, and DOM layout benchmark in a temporary folder and writes StreamAndStones-Mobile-Report.md to your Vault.',
      )
      .addButton?.((btn) =>
        btn.setButtonText('Run benchmark').onClick(async () => {
          try {
            const { path, report } = await this.controller.runMobileBenchmarkAndExport();
            new Notice(
              `Stream & Stones benchmark (${report.passed ? 'PASS' : 'WARN'}): saved to ${path}`,
            );
          } catch (err) {
            new Notice(
              `Stream & Stones benchmark failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }),
      );
  }
}

export default class StreamAndStonesPlugin extends Plugin {
  public controller!: StreamAndStonesPluginController;
  private settingTab: StreamAndStonesSettingTab | null = null;
  private visibilityListener: (() => void) | null = null;
  private pageHideListener: (() => void) | null = null;
  private blurListener: (() => void) | null = null;
  private unloaded = false;

  async onload(): Promise<void> {
    this.unloaded = false;
    this.controller = new StreamAndStonesPluginController({
      app: this.app,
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
      onShowTaskMenu: (_task, pos, actions) => {
        const menu = new Menu();
        for (const act of actions ?? []) {
          menu.addItem((item) =>
            item
              .setTitle(act.label)
              .setIcon(act.icon)
              .onClick(() => act.action()),
          );
        }
        if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
          menu.showAtPosition(pos);
        } else if (
          typeof window !== 'undefined' &&
          Number.isFinite(window.innerWidth) &&
          Number.isFinite(window.innerHeight)
        ) {
          menu.showAtPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
        }
      },
      onLoadFile: (targetPhase) => this.openLoadFilePicker(targetPhase),
      getExternalVaultIndex: () => this.getExternalVaultIndex(),
    });

    await this.controller.load();
    if (this.unloaded) {
      return;
    }

    if (typeof document !== 'undefined') {
      this.visibilityListener = () => {
        const visible = !document.hidden;
        this.controller?.setVisible(visible);
        if (!visible) {
          void this.controller?.flush();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }

    if (typeof window !== 'undefined') {
      this.pageHideListener = () => {
        void this.controller?.flush();
      };
      this.blurListener = () => {
        void this.controller?.flush();
      };
      window.addEventListener('pagehide', this.pageHideListener);
      window.addEventListener('blur', this.blurListener);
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
        try {
          const { path, count } = await this.controller.exportAgendaToFile();
          const tr = createTranslator(undefined, this.controller.settings.locale);
          new Notice(tr('status.exportedAgenda', { count, path }));
        } catch (err) {
          new Notice(
            `Could not export Agenda: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    });

    this.addCommand({
      id: 'toggle-hide-done-in-agenda',
      name: 'Toggle hide completed tasks in Agenda',
      callback: () => {
        const hidden = this.controller.viewModel.toggleHideDone();
        new Notice(
          hidden
            ? 'Completed tasks hidden in Agenda.'
            : 'Showing completed tasks in Agenda.',
        );
      },
    });

    this.addCommand({
      id: 'toggle-arrange-mode-in-agenda',
      name: 'Toggle Arrange (drag-and-drop) mode in Agenda',
      callback: () => {
        const arranging = this.controller.viewModel.toggleArrangeMode();
        new Notice(
          arranging
            ? 'Arrange mode enabled: drag ≡ on left, scroll on right.'
            : 'Scroll mode restored.',
        );
      },
    });

    this.addCommand({
      id: 'toggle-task-inspector',
      name: 'Toggle Task Inspector',
      callback: async () => {
        await this.activateView();
        const result = this.controller.toggleInspector();
        if (result === 'unavailable') {
          new Notice('Switch to Triage, Agenda, or Later to inspect a task.');
        }
      },
    });

    this.addCommand({
      id: 'clear-completed-from-agenda',
      name: 'Clear completed (done) tasks from Agenda',
      callback: async () => {
        const cleared = await this.controller.viewModel.clearDoneFromAgenda();
        new Notice(
          cleared > 0
            ? `Cleared ${cleared} completed task(s) from Agenda.`
            : 'No completed tasks in Agenda to clear.',
        );
      },
    });

    this.addCommand({
      id: 'group-selected-into-sub-agenda',
      name: 'Group selected task(s) into sub-agenda…',
      callback: async () => {
        await this.activateView();
        if (!this.controller.openGroupEditorForSelection()) {
          new Notice('Select or mark a task in Agenda first to group it.');
        }
      },
    });

    this.addCommand({
      id: 'elevate-selected-up',
      name: 'Elevate selected task(s) up one level from sub-agenda (or ungroup at root)',
      callback: async () => {
        const snap = this.controller.viewModel.getSnapshot();
        const selectedId = this.controller.getSelectedTaskId();
        if (snap.activeSubAgendaParentId) {
          const batch =
            snap.selectedTaskIds.length > 0
              ? snap.selectedTaskIds
              : selectedId
                ? [selectedId]
                : [];
          if (batch.length === 0) {
            new Notice('Select or mark a subtask first.');
            return;
          }
          await this.controller.viewModel.elevateTasksUpOneLevel(batch);
          return;
        }
        if (!selectedId) {
          new Notice('Select a parent task in Agenda to ungroup its subtasks.');
          return;
        }
        await this.controller.viewModel.ungroupParentTask(selectedId);
      },
    });

    this.addCommand({
      id: 'elevate-selected-to-root-top',
      name: 'Elevate selected task(s) to top of root Agenda',
      callback: async () => {
        const snap = this.controller.viewModel.getSnapshot();
        if (!snap.activeSubAgendaParentId) {
          new Notice('Already at root Agenda.');
          return;
        }
        const selectedId = this.controller.getSelectedTaskId();
        const batch =
          snap.selectedTaskIds.length > 0
            ? snap.selectedTaskIds
            : selectedId
              ? [selectedId]
              : [];
        if (batch.length === 0) {
          new Notice('Select or mark a subtask first.');
          return;
        }
        await this.controller.viewModel.elevateTasksToRootTop(batch);
      },
    });

    this.addCommand({
      id: 'remove-selected-from-agenda',
      name: 'Remove selected task from Agenda',
      callback: async () => {
        const laterId = this.controller.getSelectedLaterTaskId();
        if (laterId) {
          await this.controller.viewModel.removeFromLater(laterId);
          new Notice('Removed task from Later (undo with Mod+Z).');
          return;
        }
        const selectedId = this.controller.getSelectedTaskId();
        if (!selectedId) {
          new Notice('Select a task in Agenda or Later first to remove it.');
          return;
        }
        await this.controller.viewModel.removeFromAgenda(selectedId);
        new Notice('Removed task from Agenda (undo with Mod+Z).');
      },
    });

    this.addCommand({
      id: 'load-active-file-triage',
      name: 'Load active Markdown file into Triage',
      callback: async () => {
        await this.loadActiveFileOrPick('triage');
      },
    });

    this.addCommand({
      id: 'load-active-file-agenda',
      name: 'Load active Markdown file into Agenda',
      callback: async () => {
        await this.loadActiveFileOrPick('agenda');
      },
    });

    this.addCommand({
      id: 'load-file-agenda',
      name: 'Load Markdown file into Agenda…',
      callback: () => {
        this.openLoadFilePicker('agenda');
      },
    });

    this.addCommand({
      id: 'load-file-triage',
      name: 'Load Markdown file into Triage…',
      callback: () => {
        this.openLoadFilePicker('triage');
      },
    });

    this.addCommand({
      id: 're-add-task-agenda',
      name: 'Re-add existing task into Agenda',
      callback: () => {
        const snap = this.controller.viewModel.getSnapshot();
        const activeParentId = snap.activeSubAgendaParentId;
        const allTasks = Object.values(this.controller.viewModel.engine.state.tasks);
        const excludedAncestors = activeParentId
          ? collectCycleCreatingChildIds(activeParentId, allTasks)
          : new Set<string>();
        for (const crumb of snap.subAgendaTrail) {
          excludedAncestors.add(crumb.id);
        }
        const tasks = allTasks.filter((task) => !excludedAncestors.has(task.id));
        const modalItems = this.buildTaskReaddModalItems(tasks);
        if (modalItems.length === 0) {
          new Notice('No tasks found in vault.');
          return;
        }
        new TaskReaddSuggestModal(
          this.app,
          modalItems,
          async (item) => {
            try {
              const liveParentId = this.controller.viewModel.activeSubAgendaParentId;
              if (item.kind === 'external') {
                const added = await this.controller.viewModel.addExternalNote(
                  item.entry.path,
                  { target: 'now-after' },
                  { title: item.entry.stem },
                );
                await this.activateView();
                new Notice(
                  liveParentId
                    ? `Added "${added.title}" to sub-agenda.`
                    : `Added "${added.title}" to Agenda.`,
                );
                return;
              }
              const task = item.task;
              const readded = await this.controller.viewModel.readdExistingTask(task.id, {
                target: 'now-after',
              });
              await this.activateView();
              if (!readded) {
                new Notice(
                  this.controller.viewModel.getSnapshot().statusMessage ??
                    `Could not re-add "${task.title}".`,
                );
                return;
              }
              new Notice(
                liveParentId
                  ? `Re-added "${task.title}" to sub-agenda.`
                  : `Re-added "${task.title}" to Agenda.`,
              );
            } catch (err) {
              new Notice(
                `Could not re-add task: ${err instanceof Error ? err.message : String(err)}`,
              );
            }
          },
          activeParentId
            ? 'Select task to re-add to sub-agenda…'
            : 'Select task to re-add to Agenda…',
        ).open();
      },
    });

    this.addCommand({
      id: 're-add-task-triage',
      name: 'Re-add existing task into Triage',
      callback: () => {
        const tasks = Object.values(this.controller.viewModel.engine.state.tasks);
        const modalItems = this.buildTaskReaddModalItems(tasks);
        if (modalItems.length === 0) {
          new Notice('No tasks found in vault.');
          return;
        }
        new TaskReaddSuggestModal(
          this.app,
          modalItems,
          async (item) => {
            try {
              if (item.kind === 'external') {
                const added = await this.controller.viewModel.addExternalNote(
                  item.entry.path,
                  { target: 'triage-next' },
                  { title: item.entry.stem },
                );
                await this.activateView();
                new Notice(`Added "${added.title}" to Triage.`);
                return;
              }
              const task = item.task;
              const readded = await this.controller.viewModel.readdExistingTask(task.id, {
                target: 'triage-next',
              });
              await this.activateView();
              if (!readded) {
                new Notice(
                  this.controller.viewModel.getSnapshot().statusMessage ??
                    `Could not re-add "${task.title}".`,
                );
                return;
              }
              new Notice(`Re-added "${task.title}" to Triage.`);
            } catch (err) {
              new Notice(
                `Could not re-add task: ${err instanceof Error ? err.message : String(err)}`,
              );
            }
          },
          'Select task to re-add to Triage…',
        ).open();
      },
    });

    this.addCommand({
      id: 'run-mobile-benchmark',
      name: 'Run mobile UI & performance benchmark (export report to Vault)',
      callback: async () => {
        try {
          await this.activateView();
          const { path, report } = await this.controller.runMobileBenchmarkAndExport();
          new Notice(
            `Stream & Stones mobile benchmark (${report.passed ? 'PASS' : 'WARN'}): saved to ${path}`,
          );
        } catch (err) {
          new Notice(
            `Stream & Stones mobile benchmark failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    });

    this.settingTab = new StreamAndStonesSettingTab(this.app, this, this.controller);
    this.addSettingTab(this.settingTab);
  }

  onunload(): void {
    this.unloaded = true;
    this.settingTab?.dispose();
    this.settingTab = null;
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    if (typeof window !== 'undefined') {
      if (this.pageHideListener) {
        window.removeEventListener('pagehide', this.pageHideListener);
        this.pageHideListener = null;
      }
      if (this.blurListener) {
        window.removeEventListener('blur', this.blurListener);
        this.blurListener = null;
      }
    }
    void this.controller?.flush();
    this.controller?.unload();
  }

  getExternalVaultIndex(): readonly VaultPathIndexEntry[] {
    const settings = this.controller?.settings;
    if (!settings || settings.quickAddScope === 'tasks-folder') {
      return [];
    }
    const paths: string[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (
        isPathInQuickAddScope(file.path, {
          tasksFolder: settings.tasksFolder,
          scope: settings.quickAddScope,
          includeFolders: settings.quickAddFolders,
          excludeFolders: settings.quickAddExcludeFolders,
        })
      ) {
        paths.push(file.path);
      }
    }
    return buildVaultPathIndex(paths);
  }

  private buildTaskReaddModalItems(tasks: TaskNode[]): TaskReaddModalItem[] {
    const items: TaskReaddModalItem[] = tasks.map((task) => ({ kind: 'task', task }));
    const existingExtPaths = new Set<string>();
    for (const task of tasks) {
      if (task.externalPath) {
        existingExtPaths.add(task.externalPath);
      }
    }
    for (const entry of this.getExternalVaultIndex()) {
      if (!existingExtPaths.has(entry.path)) {
        items.push({ kind: 'external', entry });
      }
    }
    return items;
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

  /**
   * Loads the active `.md` file into Triage/Agenda, or falls back to the Vault Markdown
   * picker when no Markdown file is active (e.g. while the Stream & Stones tab is focused).
   */
  async loadActiveFileOrPick(targetPhase: 'triage' | 'agenda'): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile?.();
    if (!activeFile || activeFile.extension?.toLowerCase() !== 'md') {
      this.openLoadFilePicker(targetPhase);
      return;
    }
    await this.loadFileAndNotify(activeFile, targetPhase);
  }

  /**
   * Opens a fuzzy Vault Markdown file picker (exported `agenda-*.md` first) and loads the
   * chosen file into Triage or Agenda.
   */
  openLoadFilePicker(targetPhase: 'triage' | 'agenda'): void {
    const files = sortMarkdownFilesForLoadPicker(this.app.vault.getMarkdownFiles());
    if (files.length === 0) {
      new Notice('No Markdown (.md) files found in Vault.');
      return;
    }
    const phaseLabel = targetPhase === 'triage' ? 'Triage' : 'Agenda';
    new MarkdownFileSuggestModal(
      this.app,
      files,
      (file) => {
        void this.loadFileAndNotify(file, targetPhase);
      },
      `Select Markdown file to load into ${phaseLabel}…`,
    ).open();
  }

  private async loadFileAndNotify(file: TFile, targetPhase: 'triage' | 'agenda'): Promise<void> {
    const tr = createTranslator(undefined, this.controller.settings.locale);
    const phaseLabel = targetPhase === 'triage' ? tr('phase.triage') : tr('phase.agenda');
    try {
      const result = await this.controller.loadInputFile(file.path, targetPhase);
      await this.activateView();
      const status = formatLinkFileLoadStatus(result, {
        source: result.sourceTitle ?? file.name,
        phase: phaseLabel,
        translate: tr,
      });
      new Notice(status.message, status.level === 'warning' ? 8000 : undefined);
    } catch (err) {
      new Notice(
        `Could not load ${file.name} into ${phaseLabel}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
