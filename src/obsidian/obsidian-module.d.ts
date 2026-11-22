declare module 'obsidian' {
  export class TAbstractFile {
    path: string;
    name: string;
  }

  export class TFile extends TAbstractFile {
    extension: string;
    basename: string;
    stat?: { readonly mtime: number; readonly size: number };
  }

  export interface EventRef {
    readonly id?: string | number;
  }

  export interface DataAdapter {
    exists(normalizedPath: string): Promise<boolean>;
    read(normalizedPath: string): Promise<string>;
    write(normalizedPath: string, data: string): Promise<void>;
  }

  export interface Vault {
    readonly adapter: DataAdapter;
    getMarkdownFiles(): TFile[];
    getAbstractFileByPath(path: string): TAbstractFile | null;
    read(file: TFile): Promise<string>;
    create(path: string, data: string): Promise<TFile>;
    modify(file: TFile, data: string): Promise<void>;
    delete(file: TAbstractFile): Promise<void>;
    createFolder(path: string): Promise<void>;
    on(
      name: 'create' | 'modify' | 'delete',
      callback: (file: TAbstractFile) => void,
    ): EventRef;
    on(
      name: 'rename',
      callback: (file: TAbstractFile, oldPath: string) => void,
    ): EventRef;
    offref(ref: EventRef): void;
  }

  export interface WorkspaceLeaf {
    setViewState(viewState: { type: string; active?: boolean }): Promise<void>;
    openFile(file: TFile): Promise<void>;
    view: ItemView;
  }

  export interface Workspace {
    readonly activeLeaf?: WorkspaceLeaf | null;
    getActiveFile?(): TFile | null;
    getLeavesOfType(viewType: string): WorkspaceLeaf[];
    getLeaf(newLeaf?: boolean | 'tab' | 'split' | 'window'): WorkspaceLeaf;
    getRightLeaf(split: boolean): WorkspaceLeaf | null;
    revealLeaf(leaf: WorkspaceLeaf): void;
    openLinkText(
      linktext: string,
      sourcePath: string,
      newLeaf?: boolean | 'tab' | 'split' | 'window',
    ): Promise<void>;
    onLayoutReady(callback: () => void): void;
    on(name: 'active-leaf-change', callback: (leaf: WorkspaceLeaf | null) => void): EventRef;
  }

  export interface App {
    vault: Vault;
    workspace: Workspace;
  }

  export class Notice {
    constructor(message: string, timeout?: number);
  }

  export interface MenuItem {
    setTitle(title: string): this;
    setIcon(icon: string): this;
    onClick(callback: (evt: MouseEvent | KeyboardEvent) => void): this;
    setDisabled?(disabled: boolean): this;
  }

  export class Menu {
    constructor();
    addItem(cb: (item: MenuItem) => void): this;
    showAtMouseEvent(evt: MouseEvent): this;
    showAtPosition(pos: { x: number; y: number }): this;
  }

  export abstract class FuzzySuggestModal<T> {
    app: App;
    inputEl: HTMLInputElement;
    resultContainerEl: HTMLElement;
    constructor(app: App);
    open(): void;
    close(): void;
    setPlaceholder?(placeholder: string): void;
    abstract getItems(): T[];
    abstract getItemText(item: T): string;
    abstract onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;
  }

  export interface Command {
    id: string;
    name: string;
    callback?: () => void | Promise<void>;
  }

  export abstract class ItemView {
    app: App;
    leaf: WorkspaceLeaf;
    containerEl: HTMLElement;
    contentEl: HTMLElement;
    constructor(leaf: WorkspaceLeaf);
    abstract getViewType(): string;
    abstract getDisplayText(): string;
    getIcon(): string;
    onOpen(): Promise<void>;
    onClose(): Promise<void>;
  }

  export interface TextComponent {
    setPlaceholder(placeholder: string): this;
    setValue(value: string): this;
    onChange(callback: (value: string) => void | Promise<void>): this;
  }

  export interface DropdownComponent {
    addOption(value: string, display: string): this;
    setValue(value: string): this;
    onChange(callback: (value: string) => void | Promise<void>): this;
  }

  export interface ToggleComponent {
    setValue(value: boolean): this;
    onChange(callback: (value: boolean) => void | Promise<void>): this;
  }

  export interface ButtonComponent {
    setButtonText(name: string): this;
    onClick(callback: () => void | Promise<void>): this;
  }

  export class Setting {
    constructor(containerEl: HTMLElement);
    setName(name: string): this;
    setDesc(desc: string): this;
    setHeading?(): this;
    addText(cb: (text: TextComponent) => void): this;
    addDropdown?(cb: (dropdown: DropdownComponent) => void): this;
    addToggle?(cb: (toggle: ToggleComponent) => void): this;
    addButton?(cb: (button: ButtonComponent) => void): this;
  }

  export abstract class PluginSettingTab {
    app: App;
    plugin: Plugin;
    containerEl: HTMLElement;
    constructor(app: App, plugin: Plugin);
    abstract display(): void;
    hide?(): void;
  }

  export abstract class Plugin {
    app: App;
    onload(): void | Promise<void>;
    onunload(): void;
    loadData(): Promise<unknown>;
    saveData(data: unknown): Promise<void>;
    registerView(type: string, viewCreator: (leaf: WorkspaceLeaf) => ItemView): void;
    registerEvent(eventRef: EventRef): void;
    addRibbonIcon(icon: string, title: string, callback: () => void | Promise<void>): HTMLElement;
    addCommand(command: Command): Command;
    addSettingTab(settingTab: PluginSettingTab): void;
  }
}
