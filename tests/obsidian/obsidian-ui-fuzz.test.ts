import { describe, expect, it, vi } from 'vitest';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import {
  ALL_CONTROL_ACTION_IDS,
  createTranslator,
  DEFAULT_KEYBINDINGS,
  SUPPORTED_LOCALES,
  serializeTaskMarkdown,
  type TaskNode,
  type WorkflowPhase,
} from '../../src/core/index.js';
import { BrowserMemoryVault } from '../../src/demo/browser-vault.js';
import {
  ObsidianVaultRepository,
  ObsidianViewModel,
  STREAM_AND_STONES_VIEW_TYPE,
  StreamAndStonesViewRenderer,
  VaultSyncController,
  type DomClassList,
  type DomDocument,
  type DomElement,
  type DomStyle,
  type ObsidianViewSnapshot,
  type PendingTriagePrompt,
  type TaskMenuAction,
} from '../../src/obsidian/index.js';
import {
  arePendingTriagePromptsEqual,
  getAltPhaseShortcut,
  handleInlineInputEditShortcuts,
  isClientXAtScreenEdge,
  isEditableTarget,
  isPrintableDomKey,
  isTouchEdgeGesture,
  normalizeDomKeyEvent,
  safeReleasePointerCapture,
  safeSetPointerCapture,
  scrollElementIntoContainer,
  slotKey,
} from '../../src/obsidian/views/dom-utils.js';

// Hoisted mock state for `obsidian` module so `src/obsidian/main.ts` can be fuzzed in Node
const obsidianMockState = vi.hoisted(() => ({
  notices: [] as Array<{ message: string; timeout?: number }>,
  menus: [] as Array<{
    items: Array<{ title: string; icon: string; onClick: () => void }>;
    pos?: { x: number; y: number };
  }>,
  modals: [] as Array<{
    placeholder: string;
    opened: boolean;
    getItems: () => unknown[];
    getItemText: (item: unknown) => string;
    choose: (item: unknown) => void;
  }>,
  settingsControls: {
    texts: [] as Array<{
      name: string;
      placeholder: string;
      value: string;
      onChange: (v: string) => void | Promise<void>;
    }>,
    dropdowns: [] as Array<{
      name: string;
      options: Record<string, string>;
      value: string;
      onChange: (v: string) => void | Promise<void>;
    }>,
    toggles: [] as Array<{
      name: string;
      value: boolean;
      onChange: (v: boolean) => void | Promise<void>;
    }>,
    buttons: [] as Array<{
      name: string;
      label: string;
      onClick: () => void | Promise<void>;
    }>,
  },
}));

vi.mock('obsidian', () => {
  class TAbstractFile {
    path = '';
    name = '';
  }
  class TFile extends TAbstractFile {
    extension = 'md';
    basename = '';
    stat?: { readonly mtime: number; readonly size: number };
  }
  class Notice {
    constructor(message: string, timeout?: number) {
      obsidianMockState.notices.push({ message, timeout });
    }
  }
  class Menu {
    private readonly items: Array<{ title: string; icon: string; onClick: () => void }> = [];
    private pos?: { x: number; y: number };
    constructor() {
      obsidianMockState.menus.push({ items: this.items });
    }
    addItem(
      cb: (item: {
        setTitle: (t: string) => unknown;
        setIcon: (i: string) => unknown;
        onClick: (fn: () => void) => unknown;
      }) => void,
    ): this {
      const entry = { title: '', icon: '', onClick: () => {} };
      const api = {
        setTitle: (t: string) => {
          entry.title = t;
          return api;
        },
        setIcon: (i: string) => {
          entry.icon = i;
          return api;
        },
        onClick: (fn: () => void) => {
          entry.onClick = fn;
          return api;
        },
      };
      cb(api);
      this.items.push(entry);
      return this;
    }
    showAtPosition(pos: { x: number; y: number }): this {
      this.pos = pos;
      const last = obsidianMockState.menus[obsidianMockState.menus.length - 1];
      if (last) {
        last.pos = pos;
      }
      return this;
    }
  }
  abstract class FuzzySuggestModal<T> {
    app: unknown;
    private placeholderText = '';
    constructor(app: unknown) {
      this.app = app;
    }
    setPlaceholder(placeholder: string): void {
      this.placeholderText = placeholder;
    }
    open(): void {
      obsidianMockState.modals.push({
        placeholder: this.placeholderText,
        opened: true,
        getItems: () => this.getItems() as unknown[],
        getItemText: (item: unknown) => this.getItemText(item as T),
        choose: (item: unknown) => this.onChooseItem(item as T, {} as MouseEvent),
      });
    }
    close(): void {}
    abstract getItems(): T[];
    abstract getItemText(item: T): string;
    abstract onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;
  }
  abstract class ItemView {
    app: any;
    leaf: any;
    containerEl: any;
    contentEl: any;
    constructor(leaf: any) {
      this.leaf = leaf;
      this.app = leaf?.app;
      this.contentEl = leaf?.contentEl;
      this.containerEl = leaf?.containerEl ?? leaf?.contentEl;
    }
    abstract getViewType(): string;
    abstract getDisplayText(): string;
    getIcon(): string {
      return 'document';
    }
    async onOpen(): Promise<void> {}
    async onClose(): Promise<void> {}
  }
  class Setting {
    private settingName = '';
    constructor(_containerEl: unknown) {}
    setName(name: string): this {
      this.settingName = name;
      return this;
    }
    setDesc(_desc: string): this {
      return this;
    }
    addText(
      cb: (text: {
        setPlaceholder: (p: string) => unknown;
        setValue: (v: string) => unknown;
        onChange: (fn: (v: string) => void | Promise<void>) => unknown;
      }) => void,
    ): this {
      const rec = {
        name: this.settingName,
        placeholder: '',
        value: '',
        onChange: (_v: string) => {},
      };
      const api = {
        setPlaceholder: (p: string) => {
          rec.placeholder = p;
          return api;
        },
        setValue: (v: string) => {
          rec.value = v;
          return api;
        },
        onChange: (fn: (v: string) => void | Promise<void>) => {
          rec.onChange = fn;
          return api;
        },
      };
      cb(api);
      obsidianMockState.settingsControls.texts.push(rec);
      return this;
    }
    addDropdown(
      cb: (dd: {
        addOption: (val: string, label: string) => unknown;
        setValue: (v: string) => unknown;
        onChange: (fn: (v: string) => void | Promise<void>) => unknown;
      }) => void,
    ): this {
      const rec = {
        name: this.settingName,
        options: {} as Record<string, string>,
        value: '',
        onChange: (_v: string) => {},
      };
      const api = {
        addOption: (val: string, label: string) => {
          rec.options[val] = label;
          return api;
        },
        setValue: (v: string) => {
          rec.value = v;
          return api;
        },
        onChange: (fn: (v: string) => void | Promise<void>) => {
          rec.onChange = fn;
          return api;
        },
      };
      cb(api);
      obsidianMockState.settingsControls.dropdowns.push(rec);
      return this;
    }
    addToggle(
      cb: (tg: {
        setValue: (v: boolean) => unknown;
        onChange: (fn: (v: boolean) => void | Promise<void>) => unknown;
      }) => void,
    ): this {
      const rec = {
        name: this.settingName,
        value: false,
        onChange: (_v: boolean) => {},
      };
      const api = {
        setValue: (v: boolean) => {
          rec.value = v;
          return api;
        },
        onChange: (fn: (v: boolean) => void | Promise<void>) => {
          rec.onChange = fn;
          return api;
        },
      };
      cb(api);
      obsidianMockState.settingsControls.toggles.push(rec);
      return this;
    }
    addButton(
      cb: (btn: {
        setButtonText: (label: string) => unknown;
        onClick: (fn: () => void | Promise<void>) => unknown;
      }) => void,
    ): this {
      const rec = {
        name: this.settingName,
        label: '',
        onClick: () => {},
      };
      const api = {
        setButtonText: (label: string) => {
          rec.label = label;
          return api;
        },
        onClick: (fn: () => void | Promise<void>) => {
          rec.onClick = fn;
          return api;
        },
      };
      cb(api);
      obsidianMockState.settingsControls.buttons.push(rec);
      return this;
    }
  }
  abstract class PluginSettingTab {
    app: any;
    plugin: any;
    containerEl: any;
    constructor(app: any, plugin: any) {
      this.app = app;
      this.plugin = plugin;
      this.containerEl = app?.settingContainerEl;
    }
    abstract display(): void;
    hide(): void {}
  }
  abstract class Plugin {
    app: any;
    private persistedData: unknown = null;
    public registeredViews = new Map<string, (leaf: any) => any>();
    public commands = new Map<string, { id: string; name: string; callback?: () => void | Promise<void> }>();
    public ribbonCallbacks: Array<() => void | Promise<void>> = [];
    public settingTabs: any[] = [];
    public eventRefs: unknown[] = [];

    constructor(app: any) {
      this.app = app;
    }
    async loadData(): Promise<unknown> {
      return this.persistedData;
    }
    async saveData(data: unknown): Promise<void> {
      this.persistedData = data;
    }
    registerView(type: string, creator: (leaf: any) => any): void {
      this.registeredViews.set(type, creator);
    }
    registerEvent(ref: unknown): void {
      this.eventRefs.push(ref);
    }
    addRibbonIcon(_icon: string, _title: string, cb: () => void | Promise<void>): any {
      this.ribbonCallbacks.push(cb);
      return {};
    }
    addCommand(cmd: { id: string; name: string; callback?: () => void | Promise<void> }): any {
      this.commands.set(cmd.id, cmd);
      return cmd;
    }
    addSettingTab(tab: any): void {
      this.settingTabs.push(tab);
    }
  }

  return {
    TAbstractFile,
    TFile,
    Notice,
    Menu,
    FuzzySuggestModal,
    ItemView,
    Setting,
    PluginSettingTab,
    Plugin,
  };
});

import StreamAndStonesPlugin from '../../src/obsidian/main.js';

// Deterministic Mulberry32 PRNG
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

async function flushMicrotasks(turns = 3): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

const HOSTILE_STRINGS = [
  'Ship release notes',
  'Task [[with|alias]] & brackets ]]]',
  '日本語タスク 🚀 Café naïve',
  '--- frontmatter-like',
  'toString',
  'constructor',
  'valueOf',
  'hasOwnProperty',
  '__proto__',
  'See "agenda-2026-12-06.md" and NOTES.MD',
  '[WIP] Draft roadmap',
  'Long ' + 'w'.repeat(95),
] as const;

class FuzzDomElement implements DomElement {
  public readonly tagName: string;
  public textContent: string | null = '';
  public value?: string;
  public placeholder?: string;
  public type?: string;
  public disabled?: boolean;
  public tabIndex?: number;
  public title = '';
  public hidden = false;
  public readonly children: FuzzDomElement[] = [];
  public readonly attrs = new Map<string, string>();
  public readonly listeners = new Map<string, Array<(event: any) => void>>();
  public focused = false;
  public selectionStart: number | null = null;
  public selectionEnd: number | null = null;
  public scrollTop = 0;
  public scrollHeight = 480;
  public clientHeight = 240;
  public rect: {
    top: number;
    bottom: number;
    height: number;
    left?: number;
    right?: number;
    width?: number;
  } | null = null;
  public parent: FuzzDomElement | null = null;
  public isRootContainer = false;
  public omitIsConnected = false;
  public readonly capturedPointers = new Set<number>();
  public readonly style: DomStyle & Record<string, string> = {
    transform: '',
    opacity: '',
    display: '',
    height: '',
  };
  private readonly classes = new Set<string>();
  public readonly ownerDocument: FuzzDomDocument;

  public readonly classList: DomClassList = {
    add: (...tokens: string[]) => {
      for (const token of tokens) {
        if (token && token.trim().length > 0) {
          this.classes.add(token.trim());
        }
      }
    },
    remove: (...tokens: string[]) => {
      for (const token of tokens) {
        this.classes.delete(token);
      }
    },
    toggle: (token: string, force?: boolean) => {
      if (force === undefined) {
        if (this.classes.has(token)) {
          this.classes.delete(token);
          return false;
        }
        this.classes.add(token);
        return true;
      }
      if (force) {
        this.classes.add(token);
        return true;
      }
      this.classes.delete(token);
      return false;
    },
    contains: (token: string) => this.classes.has(token),
  };

  constructor(tagName: string, ownerDoc: FuzzDomDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDoc;
  }

  get innerHTML(): string {
    return '';
  }

  set innerHTML(_v: string) {
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
  }

  get className(): string {
    return Array.from(this.classes).join(' ');
  }

  set className(value: string) {
    this.classes.clear();
    for (const part of String(value).split(/\s+/)) {
      if (part.length > 0) {
        this.classes.add(part);
      }
    }
  }

  get firstChild(): DomElement | null {
    return this.children[0] ?? null;
  }

  get parentElement(): DomElement | null {
    return this.parent;
  }

  get isConnected(): boolean | undefined {
    if (this.omitIsConnected) {
      return undefined;
    }
    let cur: FuzzDomElement | null = this;
    while (cur) {
      if (cur.isRootContainer) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  remove(): void {
    if (this.parent) {
      this.parent.removeChild(this);
    }
  }

  appendChild<T extends DomElement>(node: T): T {
    const child = node as unknown as FuzzDomElement;
    if (child.parent) {
      child.parent.removeChild(child);
    }
    child.parent = this;
    this.children.push(child);
    return node;
  }

  removeChild<T extends DomElement>(child: T): T {
    const target = child as unknown as FuzzDomElement;
    const idx = this.children.indexOf(target);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      target.parent = null;
      if (this.ownerDocument.activeElement && target.contains(this.ownerDocument.activeElement)) {
        this.ownerDocument.activeElement = null;
      }
    }
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  addEventListener(type: string, listener: (event: any) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: any) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((fn) => fn !== listener),
    );
  }

  focus(): void {
    if (this.isConnected === false) {
      return;
    }
    this.focused = true;
    this.ownerDocument.activeElement = this;
    this.dispatch('focus', {}, false);
  }

  blur(): void {
    this.focused = false;
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
    this.dispatch('blur', {}, false);
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  setPointerCapture(pointerId: number): void {
    this.capturedPointers.add(pointerId);
  }

  releasePointerCapture(pointerId: number): void {
    this.capturedPointers.delete(pointerId);
  }

  getBoundingClientRect(): {
    top: number;
    bottom: number;
    height: number;
    left?: number;
    right?: number;
    width?: number;
  } {
    return this.rect ?? { top: 0, bottom: 48, height: 48, left: 0, right: 320, width: 320 };
  }

  closest(selector: string): FuzzDomElement | null {
    let cur: FuzzDomElement | null = this;
    while (cur) {
      if (matchesSimpleSelector(cur, selector)) {
        return cur;
      }
      cur = cur.parent;
    }
    return null;
  }

  contains(other: DomElement | null): boolean {
    if (!other) return false;
    if (other === this) return true;
    for (const child of this.children) {
      if (child.contains(other)) return true;
    }
    return false;
  }

  dispatch(type: string, event: Record<string, unknown> = {}, bubble = true): boolean {
    let defaultPrevented = false;
    let propagationStopped = false;
    const ev = {
      type,
      target: this,
      preventDefault: () => {
        defaultPrevented = true;
      },
      stopPropagation: () => {
        propagationStopped = true;
      },
      ...event,
    };
    let cur: FuzzDomElement | null = this;
    while (cur) {
      const handlers = [...(cur.listeners.get(type) ?? [])];
      for (const handler of handlers) {
        handler(ev);
      }
      if (!bubble || propagationStopped) {
        break;
      }
      cur = cur.parent;
    }
    return !defaultPrevented;
  }

  queryAll(predicate: (el: FuzzDomElement) => boolean): FuzzDomElement[] {
    const out: FuzzDomElement[] = [];
    const walk = (node: FuzzDomElement): void => {
      if (predicate(node)) {
        out.push(node);
      }
      for (const child of node.children) {
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  byRole(role: string): FuzzDomElement | null {
    return this.queryAll((el) => el.getAttribute('data-role') === role)[0] ?? null;
  }

  byAction(action: string, taskId?: string): FuzzDomElement | null {
    return (
      this.queryAll(
        (el) =>
          el.getAttribute('data-action') === action &&
          (taskId === undefined || el.getAttribute('data-task-id') === taskId),
      )[0] ?? null
    );
  }
}

function matchesSimpleSelector(el: FuzzDomElement, selector: string): boolean {
  if (selector === '.sns-drag-handle:not(.is-locked)') {
    return el.classList.contains('sns-drag-handle') && !el.classList.contains('is-locked');
  }
  if (selector.startsWith('.')) {
    return el.classList.contains(selector.slice(1));
  }
  return el.tagName === selector.toUpperCase();
}

class FuzzDomDocument implements DomDocument {
  public activeElement: DomElement | null = null;

  createElement(tagName: string): FuzzDomElement {
    return new FuzzDomElement(tagName, this);
  }

  createRootContainer(omitIsConnected = false): FuzzDomElement {
    const root = new FuzzDomElement('div', this);
    root.isRootContainer = true;
    root.omitIsConnected = omitIsConnected;
    return root;
  }
}

/**
 * Asserts deep structural and state-coherence invariants on a mounted `StreamAndStonesViewRenderer`.
 */
function assertRendererInvariants(
  container: FuzzDomElement,
  renderer: StreamAndStonesViewRenderer,
  viewModel: ObsidianViewModel,
  context: string,
): void {
  const r = renderer as any;
  if (r.disposed) {
    expect(container.children.length, `${context}: disposed container must be empty`).toBe(0);
    expect(r.dom.cleanupCallbacks.length, `${context}: disposed cleanups empty`).toBe(0);
    return;
  }

  if (r.isDraggingCard) {
    return;
  }

  const snap: ObsidianViewSnapshot = viewModel.getSnapshot();
  expect(container.children.length, `${context}: single root element`).toBe(1);
  const root = container.children[0]!;
  expect(root.classList.contains('sns-root'), `${context}: .sns-root class`).toBe(true);
  expect(root.getAttribute('data-phase'), `${context}: data-phase matches snapshot`).toBe(
    snap.phase,
  );

  // Header chrome coherence (including across all Fast Paths!)
  const clockEl = container.byRole('clock');
  expect(clockEl?.textContent, `${context}: clock text`).toBe(snap.nowFormatted);

  const undoBtn = container.byAction('undo');
  const redoBtn = container.byAction('redo');
  expect(Boolean(undoBtn?.disabled), `${context}: undo disabled state`).toBe(!snap.canUndo);
  expect(Boolean(redoBtn?.disabled), `${context}: redo disabled state`).toBe(!snap.canRedo);
  expect(Boolean(redoBtn?.classList.contains('sns-is-hidden')), `${context}: redo hidden`).toBe(
    !snap.canRedo,
  );

  const laterLabel = createTranslator(undefined, viewModel.timeOptions.locale)('phase.later');
  const expectedLaterBtnText =
    snap.laterTasks.length > 0 ? `${laterLabel} ${snap.laterTasks.length}` : laterLabel;
  const laterBtn = container.byAction('toggle-later');
  expect(laterBtn?.textContent, `${context}: Later button count`).toBe(expectedLaterBtnText);

  const triageTab = container.byAction('phase-triage');
  const badgeEls = triageTab?.queryAll((el) => el.classList.contains('sns-tab-count')) ?? [];
  if (snap.triageCount > 0) {
    expect(badgeEls.length, `${context}: triage count badge present`).toBe(1);
    expect(badgeEls[0]?.textContent, `${context}: triage count text`).toBe(
      String(snap.triageCount),
    );
  } else {
    expect(badgeEls.length, `${context}: triage count badge absent when 0`).toBe(0);
  }

  // Bi-conditional inline editor invariant: ZERO orphaned inline editor flags!
  const hasOpenEditor: boolean = r.hasOpenInlineEditor();
  const activeInlineEl: FuzzDomElement | null = r.dom.activeInlineInputEl;
  expect(
    activeInlineEl !== null && activeInlineEl.isConnected !== false,
    `${context}: hasOpenInlineEditor=${hasOpenEditor} must match live activeInlineInputEl`,
  ).toBe(hasOpenEditor);

  // Selection indices must always be finite non-negative integers
  expect(Number.isInteger(r.selectedIndex) && r.selectedIndex >= 0, `${context}: selectedIndex int`).toBe(
    true,
  );
  expect(
    Number.isInteger(r.laterSelectedIndex) && r.laterSelectedIndex >= 0,
    `${context}: laterSelectedIndex int`,
  ).toBe(true);

  // Help overlay parity
  expect(Boolean(container.byRole('help-overlay')), `${context}: help overlay parity`).toBe(
    Boolean(r.helpOpen),
  );

  // Later drawer parity
  const laterDrawer = container.byRole('later-drawer');
  expect(Boolean(laterDrawer), `${context}: later drawer parity`).toBe(Boolean(r.laterDrawerOpen));
  if (r.laterDrawerOpen && laterDrawer) {
    const rows = laterDrawer.queryAll((el) => el.classList.contains('sns-later-item'));
    expect(rows.length, `${context}: later row count`).toBe(snap.laterTasks.length);
    if (snap.laterTasks.length > 0) {
      const selectedRows = rows.filter((el) => el.getAttribute('data-selected') === 'true');
      expect(selectedRows.length, `${context}: exactly 1 selected Later row`).toBe(1);
    }
  }

  // Phase-specific DOM parity (when Fast Path 0 isn't intentionally holding a pre-tick DOM while typing)
  if (!hasOpenEditor) {
    if (snap.phase === 'dump' && !r.laterDrawerOpen) {
      const dumpInput = container.byRole('dump-input');
      expect(dumpInput !== null, `${context}: dump input mounted`).toBe(true);
      const countEl = container.byRole('dump-queue-count');
      expect(countEl?.textContent, `${context}: dump queue count`).toBe(
        snap.triageCount === 0 ? '' : `${snap.triageCount} queued`,
      );
    } else if (snap.phase === 'triage') {
      const triageCardEl = container.byRole('triage-card');
      expect(Boolean(triageCardEl), `${context}: triage card presence`).toBe(
        Boolean(snap.triageCard),
      );
      if (snap.triageCard && triageCardEl) {
        expect(triageCardEl.getAttribute('data-task-id')).toBe(snap.triageCard.id);
      }
    } else if (snap.phase === 'agenda') {
      const cards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
      expect(cards.length, `${context}: agenda card count`).toBe(snap.timeline.length);
      for (let i = 0; i < snap.timeline.length; i++) {
        const slot = snap.timeline[i]!;
        const card = cards[i]!;
        expect(card.getAttribute('data-slot-kind'), `${context}: slot[${i}] kind`).toBe(slot.kind);
        if (slot.kind === 'task') {
          expect(card.getAttribute('data-task-id'), `${context}: slot[${i}] id`).toBe(slot.task.id);
        }
        const timeEl = card.byRole('slot-time');
        expect(timeEl?.textContent, `${context}: slot[${i}] startFormatted`).toBe(
          slot.startFormatted,
        );
      }
      if (!r.laterDrawerOpen && snap.timeline.length > 0) {
        const selectedCards = cards.filter((el) => el.getAttribute('data-selected') === 'true');
        expect(selectedCards.length, `${context}: exactly 1 selected Agenda card`).toBe(1);
      }
    }
  }
}

describe('Fuzz: src/obsidian/ UI, DOM views, gestures, fast paths & plugin shell', () => {
  it('1. fuzzes dom-utils helpers across hostile coordinates, non-string keys, NaN/Infinity rects, and prompt equality', () => {
    const rng = createRng(0x155_0001);
    const doc = new FuzzDomDocument();
    const weirdNums = [0, -0, 1, -1, 12, 24, 359.5, 500, -999, NaN, Infinity, -Infinity];

    for (let trial = 0; trial < 300; trial++) {
      const clientX = pick(rng, weirdNums);
      const guardPx = pick(rng, weirdNums);
      const atEdge = isClientXAtScreenEdge(clientX, guardPx);
      expect(typeof atEdge).toBe('boolean');
      if (!Number.isFinite(clientX) || !Number.isFinite(guardPx) || guardPx <= 0) {
        expect(atEdge).toBe(false);
      }

      const pointerEv = {
        clientX,
        clientY: pick(rng, weirdNums),
        pointerId: 1,
        pointerType: pick(rng, ['touch', 'mouse', 'pen', undefined]),
        preventDefault: () => {},
        stopPropagation: () => {},
      };
      const edgeGesture = isTouchEdgeGesture(pointerEv, guardPx);
      if (pointerEv.pointerType !== 'touch') {
        expect(edgeGesture).toBe(false);
      }

      // scrollElementIntoContainer with hostile rects and scrollTop values
      const container = doc.createElement('div');
      const target = doc.createElement('div');
      container.scrollTop = pick(rng, [0, 50, 120, NaN, Infinity, -10]);
      container.clientHeight = pick(rng, [0, 200, -50, NaN, Infinity]);
      container.rect = {
        top: pick(rng, weirdNums),
        bottom: pick(rng, weirdNums),
        height: pick(rng, weirdNums),
      };
      target.rect = {
        top: pick(rng, weirdNums),
        bottom: pick(rng, weirdNums),
        height: pick(rng, weirdNums),
      };
      expect(() =>
        scrollElementIntoContainer(container, target, { alignTopIfTaller: rng() < 0.5 }),
      ).not.toThrow();
      if (Number.isFinite(container.scrollTop)) {
        expect(container.scrollTop).toBeGreaterThanOrEqual(-10);
      }

      // handleInlineInputEditShortcuts & key helpers with undefined/malformed keys (Chromium autofill)
      const input = doc.createElement('input');
      input.value = pick(rng, HOSTILE_STRINGS);
      input.selectionStart = pick(rng, [null, 0, 4, 999, -5, NaN, Infinity]);
      let selectionThrows = false;
      if (rng() < 0.2) {
        selectionThrows = true;
        input.setSelectionRange = () => {
          throw new Error('InvalidStateError');
        };
      }
      const rawKey = pick(rng, [
        undefined,
        null,
        123,
        '',
        ' ',
        'u',
        'U',
        'w',
        'k',
        'd',
        '1',
        '2',
        '3',
        'Enter',
        'toString',
      ]) as unknown as string;
      const keyEv = {
        key: rawKey,
        code: pick(rng, [undefined, 'KeyD', 'Digit1', 'Digit2', 'Digit3']),
        ctrlKey: rng() < 0.4,
        altKey: rng() < 0.3,
        metaKey: rng() < 0.2,
        shiftKey: rng() < 0.3,
        preventDefault: () => {},
        stopPropagation: () => {},
      };
      let draftOut = input.value ?? '';
      let handledEdit = false;
      expect(() => {
        handledEdit = handleInlineInputEditShortcuts(keyEv, input, (next) => {
          draftOut = next;
        });
        const norm = normalizeDomKeyEvent(keyEv);
        expect(typeof norm.key).toBe('string');
        expect(typeof isPrintableDomKey(keyEv)).toBe('boolean');
        const alt = getAltPhaseShortcut(keyEv);
        expect(alt === null || alt === 'dump' || alt === 'triage' || alt === 'agenda').toBe(true);
      }).not.toThrow();
      expect(input.value).toBe(draftOut);
      if (handledEdit && !selectionThrows) {
        expect(typeof input.selectionStart === 'number' && Number.isFinite(input.selectionStart)).toBe(true);
        expect(input.selectionStart!).toBeGreaterThanOrEqual(0);
        expect(input.selectionStart!).toBeLessThanOrEqual((input.value ?? '').length);
      }

      // Malformed target in isEditableTarget & throwing pointer capture
      expect(isEditableTarget({ tagName: undefined } as unknown as DomElement)).toBe(false);
      expect(isEditableTarget(doc.createElement('textarea'))).toBe(true);
      const throwingEl = doc.createElement('div');
      throwingEl.setPointerCapture = () => {
        throw new Error('InvalidStateError');
      };
      throwingEl.releasePointerCapture = () => {
        throw new Error('NotFoundError');
      };
      expect(() => safeSetPointerCapture(throwingEl, 99)).not.toThrow();
      expect(() => safeReleasePointerCapture(throwingEl, 99)).not.toThrow();
    }

    // Reflexive / symmetric / transitive equality on PendingTriagePrompt
    const prompts: Array<PendingTriagePrompt | null> = [
      null,
      { baselineCount: 1, newCount: 1, baselineNowIds: ['a'], newNowIds: ['b'] },
      { baselineCount: 1, newCount: 1, baselineNowIds: ['a'], newNowIds: ['b'] },
      { baselineCount: 1, newCount: 1, baselineNowIds: ['a'], newNowIds: ['c'] },
      { baselineCount: 2, newCount: 1, baselineNowIds: ['a', 'x'], newNowIds: ['b'] },
    ];
    for (const a of prompts) {
      expect(arePendingTriagePromptsEqual(a, a)).toBe(true);
      for (const b of prompts) {
        const ab = arePendingTriagePromptsEqual(a, b);
        expect(arePendingTriagePromptsEqual(b, a)).toBe(ab);
        for (const c of prompts) {
          if (ab && arePendingTriagePromptsEqual(b, c)) {
            expect(arePendingTriagePromptsEqual(a, c)).toBe(true);
          }
        }
      }
    }
  });

  it('2. fuzzes StreamAndStonesViewRenderer full interactive sessions (14 sessions × 85 actions) checking DOM & Fast-Path invariants', async () => {
    const rng = createRng(0x155_0002);

    for (let session = 0; session < 14; session++) {
      const vault = new BrowserMemoryVault();
      await vault.create('Notes/External Ref.md', '# External Ref\n\nRead-only vault note.\n');
      await vault.create('Notes/Roadmap.MD', '# Roadmap\n- [ ] First item\n- [ ] Second item\n');

      let nowMs = Date.UTC(2026, 11, 6, 9, 15, 0, 0);
      const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
      const { engine } = await PersistentEngine.open(repo, {
        locale: pick(rng, SUPPORTED_LOCALES),
        timeZone: pick(rng, ['local', 'UTC', 'America/New_York', 'Asia/Tokyo']),
        recordAgendaHistory: rng() < 0.5,
      });
      const vm = new ObsidianViewModel(engine, { nowFn: () => new Date(nowMs) });
      const sync = new VaultSyncController(vault, repo, vm, { debounceMs: 0 });
      sync.start();

      const doc = new FuzzDomDocument();
      const container = doc.createRootContainer(session % 3 === 0);
      const openedTasks: string[] = [];
      const openedFiles: string[] = [];
      let lastMenuActions: readonly TaskMenuAction[] = [];

      const renderer = new StreamAndStonesViewRenderer(container, doc, vm, {
        onOpenTask: (id) => {
          openedTasks.push(id);
        },
        onOpenFile: (p) => {
          openedFiles.push(p);
        },
        onExportAgenda: async () => {
          await repo.writeMarkdownFile('agenda-export.md', vm.exportAgendaMarkdown());
          vm.setTransientStatus('Exported to "agenda-export.md".');
        },
        onLoadFile: async (targetPhase) => {
          const { vaultPath, content } = await repo.readMarkdownFile('Notes/Roadmap.MD');
          await vm.loadFromLinkFile(content, targetPhase, vaultPath);
        },
        getExternalVaultIndex: () => [
          {
            path: 'Notes/External Ref.md',
            pathLower: 'notes/external ref.md',
            stem: 'External Ref',
            stemLower: 'external ref',
            folder: 'Notes',
          },
        ],
        onShowTaskMenu: (_task, _pos, actions) => {
          lastMenuActions = actions ?? [];
        },
      });

      assertRendererInvariants(container, renderer, vm, `s${session}:init`);

      for (let step = 0; step < 85; step++) {
        const snap = vm.getSnapshot();
        const r = renderer as any;
        const activeInline: FuzzDomElement | null = r.dom.activeInlineInputEl;
        const roll = randInt(rng, 0, 29);

        if (activeInline && rng() < 0.72) {
          // Exercise open inline editor (typing, fuzzy suggester, Ctrl+u/w/k, Enter, Escape, Alt+1/2/3, background tick)
          const sub = randInt(rng, 0, 7);
          if (sub <= 1) {
            activeInline.value = pick(rng, [
              ...HOSTILE_STRINGS,
              '18:30',
              '1745',
              'invalid-time',
              'External',
              '',
            ]);
            activeInline.selectionStart = randInt(rng, 0, activeInline.value.length);
            activeInline.dispatch('input', {}, false);
          } else if (sub === 2) {
            activeInline.dispatch('keydown', {
              key: pick(rng, ['ArrowDown', 'ArrowUp']),
            });
          } else if (sub === 3) {
            activeInline.dispatch('keydown', {
              key: pick(rng, ['u', 'w', 'k', 'd']),
              ctrlKey: rng() < 0.75,
              altKey: rng() >= 0.75,
            });
          } else if (sub === 4) {
            // Clock tick while inline editor is open -> exercises Fast Path 0!
            nowMs += randInt(rng, 1, 12) * 60_000;
            vm.tick();
          } else if (sub === 5) {
            activeInline.dispatch('keydown', { key: 'Enter' });
          } else if (sub === 6) {
            activeInline.dispatch('keydown', { key: 'Escape' });
          } else {
            activeInline.dispatch('keydown', {
              key: pick(rng, ['1', '2', '3']),
              altKey: true,
            });
          }
        } else if (roll === 0) {
          // Phase 1 Dump input capture or "done"
          if (snap.phase === 'dump' && !r.laterDrawerOpen && !r.helpOpen) {
            const dumpInput = container.byRole('dump-input');
            if (dumpInput) {
              dumpInput.value = rng() < 0.15 ? 'done' : pick(rng, HOSTILE_STRINGS);
              dumpInput.dispatch('input', {}, false);
              dumpInput.dispatch('keydown', {
                key: pick(rng, ['Enter', 'Escape', 'd']),
                ctrlKey: rng() < 0.15,
              });
            }
          } else {
            container.dispatch('keydown', { key: '1', target: container });
          }
        } else if (roll <= 6) {
          // Dispatch random keyboard shortcut to root container
          const keyChoice = pick(rng, [
            '1',
            '2',
            '3',
            'Tab',
            'j',
            'k',
            'g',
            'G',
            'J',
            'K',
            '+',
            '-',
            's',
            'd',
            'r',
            'x',
            'X',
            'H',
            'M',
            'v',
            'U',
            'T',
            'a',
            'A',
            'h',
            'i',
            'l',
            'L',
            '?',
            '/',
            'n',
            'N',
            'u',
            'Enter',
            'Escape',
            'Backspace',
            'ArrowRight',
            'ArrowLeft',
            'E',
            'f',
            'F',
          ]);
          container.dispatch('keydown', {
            key: keyChoice,
            ctrlKey: rng() < 0.08,
            shiftKey: rng() < 0.12,
            altKey: false,
            target: container,
          });
        } else if (roll === 7) {
          // Undo / Redo chords
          container.dispatch('keydown', {
            key: 'z',
            ctrlKey: true,
            shiftKey: rng() < 0.45,
            target: container,
          });
        } else if (roll === 8) {
          // Clock tick (Fast Path 1 / 1b / 2)
          nowMs += randInt(rng, 1, 20) * 60_000;
          vm.tick();
        } else if (roll === 9) {
          // Click random button in current DOM
          const buttons = container.queryAll((el) => el.tagName === 'BUTTON' && !el.disabled);
          if (buttons.length > 0) {
            pick(rng, buttons).dispatch('click');
          }
        } else if (roll === 10) {
          // Task Menu invocation & random menu action click
          const menuBtn = container.byAction('task-menu');
          if (menuBtn) {
            menuBtn.dispatch('click', { clientX: 120, clientY: 160 });
            if (lastMenuActions.length > 0) {
              const act = pick(rng, lastMenuActions);
              lastMenuActions = [];
              act.action();
            }
          }
        } else if (roll === 11) {
          // Live locale or timezone switch
          if (rng() < 0.5) {
            engine.setLocale(pick(rng, SUPPORTED_LOCALES));
          } else {
            engine.setTimeZone(pick(rng, ['local', 'UTC', 'Europe/Berlin', 'Asia/Tokyo']));
          }
          vm.refresh();
        } else if (roll === 12) {
          // updateOptions live toggle
          renderer.updateOptions({
            mouse: {
              enableHoverActions: rng() < 0.5,
              titleClickAction: pick(rng, ['open-edit', 'open-sub-agenda', 'select-only']),
              titleDoubleClickAction: pick(rng, ['open-sub-agenda', 'open-edit', 'rename', 'none']),
              middleClickAction: pick(rng, ['open-sub-agenda', 'open-edit', 'done', 'none']),
              timeClickAction: pick(rng, ['set-stone-time', 'toggle-stone', 'none']),
            },
            onOpenFile: rng() < 0.2 ? undefined : (p) => openedFiles.push(p),
          });
        } else if (roll === 13) {
          // External Vault write or delete to exercise VaultSync + Fast Path reconciliation
          const taskIds = Object.keys(engine.state.tasks).filter(
            (id) => !engine.state.tasks[id]?.externalPath,
          );
          if (taskIds.length > 0 && rng() < 0.65) {
            const targetId = pick(rng, taskIds);
            const targetTask = engine.state.tasks[targetId]!;
            const path = repo.getTaskPath(targetId);
            if (rng() < 0.25) {
              const f = vault.getAbstractFileByPath(path);
              if (f) {
                await vault.delete(f);
              }
            } else {
              await vault.writeExternalFile(
                path,
                serializeTaskMarkdown({
                  ...targetTask,
                  title: pick(rng, HOSTILE_STRINGS),
                  duration: pick(rng, [0, 5, 15, 30, 60]),
                }),
              );
            }
          } else {
            await vm.submitDumpLine(pick(rng, HOSTILE_STRINGS));
          }
        } else if (roll === 14) {
          // Double-click or middle-click task title
          const titles = container.queryAll((el) => el.classList.contains('sns-slot-title'));
          if (titles.length > 0) {
            const t = pick(rng, titles);
            if (rng() < 0.5) {
              t.dispatch('dblclick');
            } else {
              t.dispatch('auxclick', { button: 1 });
            }
          }
        } else if (roll === 15) {
          renderer.dismissOverlaysForNavigation(true);
          renderer.focusPrimary();
        } else {
          // Contextual navigation / half-page / phase cycle
          container.dispatch('keydown', {
            key: pick(rng, ['d', 'u', '1', '2', '3']),
            ctrlKey: rng() < 0.5,
            altKey: rng() >= 0.5,
            target: container,
          });
        }

        await flushMicrotasks(2);
        assertRendererInvariants(container, renderer, vm, `s${session}:step${step}:roll${roll}`);
      }

      sync.dispose();
      renderer.dispose();
      assertRendererInvariants(container, renderer, vm, `s${session}:disposed`);
    }
  });

  it('3. fuzzes inline editor orphan defenses, shrinking/closing Ghost ticks, prototype-key group IDs & async race safety', async () => {
    const vault = new BrowserMemoryVault();
    let nowMs = Date.UTC(2026, 11, 6, 10, 0, 0, 0);
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo, { timeZone: 'UTC' });
    const vm = new ObsidianViewModel(engine, { nowFn: () => new Date(nowMs) });
    const doc = new FuzzDomDocument();
    const container = doc.createRootContainer();
    const renderer = new StreamAndStonesViewRenderer(container, doc, vm);

    // Seed a liquid task + future Stone at 10:40 so there is a 10m Ghost gap (10:30..10:40)
    const t1 = await vm.appendThought('Liquid Work', { target: 'now-after' });
    const stone = await vm.appendThought('10:40 Standup', { target: 'now-after' });
    await vm.anchorStone(stone!.id, '10:40');
    await vm.setPhase('agenda');
    await flushMicrotasks();
    assertRendererInvariants(container, renderer, vm, 'ghost-setup');

    // 1. Prototype-key IDs in openGroupEditor must be ignored without crashing or opening on empty valid set
    const r = renderer as any;
    r.openGroupEditor(['toString', 'constructor', 'valueOf', 'hasOwnProperty']);
    expect(r.hasOpenInlineEditor()).toBe(false);
    assertRendererInvariants(container, renderer, vm, 'proto-group-empty');

    // Duplicate + prototype-key IDs with a real task ID deduplicates cleanly
    r.openGroupEditor(['toString', t1!.id, t1!.id, 'constructor']);
    expect(r.groupChildTaskIds).toEqual([t1!.id]);
    assertRendererInvariants(container, renderer, vm, 'proto-group-dedup');
    container.byRole('group-input')!.dispatch('keydown', { key: 'Escape' });
    await flushMicrotasks();

    // 2. Open Ghost inline editor, shrink gap via clock tick, close gap completely, then switch phase externally!
    const ghostCard = container.queryAll((el) => el.getAttribute('data-slot-kind') === 'ghost')[0]!;
    ghostCard.dispatch('click');
    expect(r.hasOpenInlineEditor()).toBe(true);
    const ghostInput = container.byRole('ghost-input')!;
    ghostInput.value = 'Draft gap filler';
    ghostInput.dispatch('input', {}, false);

    // Advance 5m -> gap shrinks from 10m to 5m in-place without unmounting ghostInput!
    nowMs += 5 * 60_000;
    vm.tick();
    expect(container.byRole('ghost-input')).toBe(ghostInput);
    expect(ghostInput.placeholder).toContain('5m');

    // Advance 10m -> gap closes completely in-place while typing!
    nowMs += 10 * 60_000;
    vm.tick();
    expect(container.byRole('ghost-input')).toBe(ghostInput);
    expect(ghostInput.placeholder).toContain('Gap closed');

    // Rewind 10m so Ghost exists in timeline again, THEN externally reload phase -> 'triage':
    // materializingGhostKey MUST be cleared so hasOpenInlineEditor() is false in Triage!
    nowMs -= 10 * 60_000;
    vm.tick();
    await vm.setPhase('triage');
    await flushMicrotasks();
    expect(vm.getSnapshot().phase).toBe('triage');
    expect(r.hasOpenInlineEditor()).toBe(false);
    assertRendererInvariants(container, renderer, vm, 'ghost-cleared-on-phase-change');

    // 3. Open Search editor in Agenda, then externally switch phase -> 'dump': searchOpen MUST clear!
    await vm.setPhase('agenda');
    await flushMicrotasks();
    container.dispatch('keydown', { key: '/', target: container });
    expect(r.searchOpen).toBe(true);
    assertRendererInvariants(container, renderer, vm, 'search-open-agenda');

    await vm.setPhase('dump');
    await flushMicrotasks();
    expect(r.searchOpen).toBe(false);
    expect(r.hasOpenInlineEditor()).toBe(false);
    assertRendererInvariants(container, renderer, vm, 'search-cleared-in-dump');

    renderer.dispose();
  });

  it('4. fuzzes Triage & Agenda pointer/touch swipes, NaN coords, Arrange drag-and-drop, mid-drag navigation & zero-timer teardown', async () => {
    vi.useFakeTimers();
    try {
      const rng = createRng(0x155_0004);
      const vault = new BrowserMemoryVault();
      const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
      const { engine } = await PersistentEngine.open(repo, { timeZone: 'UTC' });
      const vm = new ObsidianViewModel(engine, {
        nowFn: () => new Date(Date.UTC(2026, 11, 6, 11, 0, 0, 0)),
      });

      await vm.submitDumpLine('Triage Card Alpha');
      await vm.submitDumpLine('Triage Card Beta');
      await vm.submitDumpLine('Triage Card Gamma');
      await vm.finishDump();

      const doc = new FuzzDomDocument();
      // omitIsConnected=true verifies detached card timers cannot fire even without .isConnected!
      const container = doc.createRootContainer(true);
      let menuCount = 0;
      const renderer = new StreamAndStonesViewRenderer(container, doc, vm, {
        mobile: {
          swipeThresholdPx: 60,
          agendaSwipeRightAction: 'done',
          agendaSwipeLeftAction: 'defer',
          agendaLongPressAction: 'menu',
        },
        onShowTaskMenu: () => {
          menuCount++;
        },
      });

      // A. Fuzz Triage card pointer events with NaN/Infinity, vertical cancel, horizontal drag + mid-drag phase switch!
      for (let i = 0; i < 20; i++) {
        const card = container.byRole('triage-card');
        if (!card) break;
        card.dispatch('pointerdown', { pointerId: 1, clientX: NaN, clientY: 50, button: 0 });
        expect((renderer as any).isDraggingCard).toBe(false);

        card.dispatch('pointerdown', { pointerId: 2, clientX: 120, clientY: 100, button: 0 });
        card.dispatch('pointermove', { pointerId: 2, clientX: Infinity, clientY: 100 });
        card.dispatch('pointermove', { pointerId: 2, clientX: 165, clientY: 102 });
        expect((renderer as any).isDraggingCard).toBe(true);

        if (i === 0) {
          // Trigger explicit keyboard phase jump WITHOUT pointerup -> must abort drag & never freeze UI!
          container.dispatch('keydown', { key: '3', target: container });
          await vi.advanceTimersByTimeAsync(10);
          expect((renderer as any).isDraggingCard).toBe(false);
          expect(vm.getSnapshot().phase).toBe('agenda');
          container.dispatch('keydown', { key: '2', target: container });
          await vi.advanceTimersByTimeAsync(10);
        } else {
          const endX = pick(rng, [40, 125, 210]);
          card.dispatch(pick(rng, ['pointerup', 'pointercancel']), {
            pointerId: 2,
            clientX: endX,
            clientY: 102,
          });
          await vi.advanceTimersByTimeAsync(10);
        }
        assertRendererInvariants(container, renderer, vm, `triage-gesture-${i}`);
      }

      await vm.acceptAllTriage();
      await vm.appendThought('Extra Agenda Item 1', { target: 'now-after' });
      await vm.appendThought('Extra Agenda Item 2', { target: 'now-after' });
      await vi.advanceTimersByTimeAsync(10);

      // B. Start long-press on Agenda card, then immediately rebuild / switch phase BEFORE 400ms:
      //    old card's longPressTimer MUST be cancelled so menuCount stays 0!
      const agendaCards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
      expect(agendaCards.length).toBeGreaterThanOrEqual(2);
      agendaCards[0]!.dispatch('pointerdown', { pointerId: 5, clientX: 140, clientY: 80, button: 0 });
      renderer.updateOptions({ keybindings: { ...DEFAULT_KEYBINDINGS } });
      // Force rebuild via Later drawer toggle before 400ms
      container.dispatch('keydown', { key: 'L', target: container });
      await vi.advanceTimersByTimeAsync(500);
      expect(menuCount).toBe(0);
      container.dispatch('keydown', { key: 'L', target: container });
      await vi.advanceTimersByTimeAsync(10);

      // C. Arrange mode drag-and-drop fuzz (reorder & drop-into-card group)
      vm.setArrangeMode(true);
      await vi.advanceTimersByTimeAsync(10);
      const arrangeCards = container.queryAll((el) => el.classList.contains('sns-slot-card'));
      for (let idx = 0; idx < arrangeCards.length; idx++) {
        arrangeCards[idx]!.rect = {
          top: idx * 60,
          bottom: idx * 60 + 50,
          height: 50,
          left: 0,
          right: 320,
          width: 320,
        };
      }
      const handle = arrangeCards[0]!.byRole('drag-handle');
      if (handle) {
        handle.dispatch('pointerdown', { pointerId: 9, clientX: 20, clientY: 20, button: 0 });
        expect((renderer as any).isDraggingCard).toBe(true);
        arrangeCards[0]!.dispatch('pointermove', { pointerId: 9, clientX: 20, clientY: 125 });
        arrangeCards[0]!.dispatch('pointerup', { pointerId: 9, clientX: 20, clientY: 125 });
        await vi.advanceTimersByTimeAsync(80);
      }
      assertRendererInvariants(container, renderer, vm, 'after-arrange-drag');

      // D. Dispose while another long-press timer is armed -> zero timer leaks
      const freshCard = container.queryAll((el) => el.classList.contains('sns-slot-card'))[0];
      freshCard?.dispatch('pointerdown', { pointerId: 11, clientX: 150, clientY: 40, button: 0 });
      renderer.dispose();
      await vi.advanceTimersByTimeAsync(600);
      expect(menuCount).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('5. fuzzes malformed KeyboardEvents, non-finite selection/depth indices, stale TaskMenu items, and IO error surfacing', async () => {
    const vault = new BrowserMemoryVault();
    const repo = new ObsidianVaultRepository(vault, 'StreamAndStones');
    const { engine } = await PersistentEngine.open(repo, { timeZone: 'UTC' });
    const vm = new ObsidianViewModel(engine, {
      nowFn: () => new Date(Date.UTC(2026, 11, 6, 12, 0, 0, 0)),
    });
    const tA = await vm.appendThought('Alpha', { target: 'now-after' });
    const tB = await vm.appendThought('Beta', { target: 'now-after' });
    await vm.setPhase('agenda');

    let capturedMenu: readonly TaskMenuAction[] = [];
    const doc = new FuzzDomDocument();
    const container = doc.createRootContainer();
    const renderer = new StreamAndStonesViewRenderer(container, doc, vm, {
      onShowTaskMenu: (_task, _pos, actions) => {
        capturedMenu = actions ?? [];
      },
      onExportAgenda: async () => {
        throw new Error('Simulated disk full on export');
      },
    });

    // 1. Malformed KeyboardEvents (undefined / numeric / null key, missing target tagName)
    for (const badKey of [undefined, null, 42, {}, []]) {
      expect(() =>
        container.dispatch('keydown', {
          key: badKey,
          ctrlKey: true,
          target: { tagName: undefined },
        }),
      ).not.toThrow();
    }

    // 2. Hostile non-finite / float indices in selectSlotAt, selectLaterAt, jumpToSubAgendaDepth, getSelectedTaskId
    const r = renderer as any;
    for (const weird of [NaN, Infinity, -Infinity, -5, 1.8, 999]) {
      expect(() => r.selectSlotAt(weird, vm.getSnapshot())).not.toThrow();
      expect(() => r.selectLaterAt(weird, vm.getSnapshot())).not.toThrow();
      expect(() => r.jumpToSubAgendaDepth(weird)).not.toThrow();
      r.selectedIndex = weird;
      expect(() => renderer.getSelectedTaskId()).not.toThrow();
    }
    vm.refresh();
    assertRendererInvariants(container, renderer, vm, 'after-weird-indices');

    // 3. Open TaskMenu on Alpha, then delete Alpha externally BEFORE clicking menu items
    const menuBtn = container.byAction('task-menu', tA!.id)!;
    menuBtn.dispatch('click', { clientX: 80, clientY: 90 });
    expect(capturedMenu.length).toBeGreaterThan(0);

    const alphaFile = vault.getAbstractFileByPath(repo.getTaskPath(tA!.id))!;
    await vault.delete(alphaFile);
    await vm.reloadFromVault();
    expect(engine.state.tasks[tA!.id]).toBeUndefined();

    for (const act of ['set-stone-time', 'rename', 'toggle-stone', 'toggle-done']) {
      const item = capturedMenu.find((m) => m.id === act);
      expect(() => item?.action()).not.toThrow();
      await flushMicrotasks();
      expect(r.hasOpenInlineEditor()).toBe(false);
    }
    assertRendererInvariants(container, renderer, vm, 'after-deleted-task-menu');

    // 4. Uncaught async error in callback surfaces cleanly in footer with error tone
    expect(engine.state.tasks[tB!.id]).toBeDefined();
    container.dispatch('keydown', { key: 'E', shiftKey: true, target: container });
    await flushMicrotasks();
    expect(vm.getSnapshot().statusTone).toBe('error');
    expect(vm.getSnapshot().statusMessage).toContain('Simulated disk full on export');
    assertRendererInvariants(container, renderer, vm, 'after-export-error');

    renderer.dispose();
  });

  it('6. fuzzes StreamAndStonesPlugin, StreamAndStonesItemView, StreamAndStonesSettingTab & modals (src/obsidian/main.ts)', async () => {
    obsidianMockState.notices.length = 0;
    obsidianMockState.menus.length = 0;
    obsidianMockState.modals.length = 0;
    obsidianMockState.settingsControls.texts.length = 0;
    obsidianMockState.settingsControls.dropdowns.length = 0;
    obsidianMockState.settingsControls.toggles.length = 0;
    obsidianMockState.settingsControls.buttons.length = 0;

    const rng = createRng(0x155_0006);
    const vault = new BrowserMemoryVault();
    await vault.create('Notes/Project Plan.md', '# Project Plan\n- [ ] Milestone A\n- [ ] Milestone B\n');
    await vault.create('Archive/Skip.md', '# Skip\n');

    const doc = new FuzzDomDocument();
    const viewContentEl = doc.createRootContainer();
    const settingContainerEl = doc.createRootContainer();

    const leaves: any[] = [];
    let activeLeafChangeCb: ((leaf: any) => void) | null = null;
    let activeFile: any = null;
    let layoutReadyCb: (() => void) | null = null;
    const openedLinks: string[] = [];

    const app: any = {
      vault,
      settingContainerEl,
      workspace: {
        activeLeaf: null,
        getActiveFile: () => activeFile,
        getLeavesOfType: (type: string) => leaves.filter((l) => l.viewType === type),
        getLeaf: () => {
          const leaf: any = {
            app,
            contentEl: viewContentEl,
            containerEl: viewContentEl,
            viewType: '',
            view: null,
            setViewState: async (st: { type: string }) => {
              leaf.viewType = st.type;
              const creator = plugin.registeredViews.get(st.type);
              if (creator && !leaf.view) {
                leaf.view = creator(leaf);
                await leaf.view.onOpen();
              }
            },
          };
          leaves.push(leaf);
          app.workspace.activeLeaf = leaf;
          return leaf;
        },
        revealLeaf: (leaf: any) => {
          app.workspace.activeLeaf = leaf;
        },
        openLinkText: async (linktext: string) => {
          openedLinks.push(linktext);
        },
        onLayoutReady: (cb: () => void) => {
          layoutReadyCb = cb;
        },
        on: (name: string, cb: (leaf: any) => void) => {
          if (name === 'active-leaf-change') {
            activeLeafChangeCb = cb;
          }
          return { id: 1 };
        },
      },
    };

    const plugin = new (StreamAndStonesPlugin as any)(app) as StreamAndStonesPlugin & {
      registeredViews: Map<string, (leaf: any) => any>;
      commands: Map<string, { id: string; name: string; callback?: () => void | Promise<void> }>;
      ribbonCallbacks: Array<() => void | Promise<void>>;
      settingTabs: any[];
    };

    await plugin.onload();
    layoutReadyCb?.();
    await flushMicrotasks();

    expect(plugin.registeredViews.has(STREAM_AND_STONES_VIEW_TYPE)).toBe(true);
    expect(plugin.commands.size).toBe(23);
    expect(plugin.settingTabs.length).toBe(1);

    // Open view via ribbon + test double onOpen() idempotency on ItemView
    await plugin.ribbonCallbacks[0]!();
    await flushMicrotasks();
    const mountedLeaf = leaves[0]!;
    expect(mountedLeaf.view.getViewType()).toBe(STREAM_AND_STONES_VIEW_TYPE);
    expect(mountedLeaf.view.getDisplayText()).toBe('Stream & Stones');
    expect(mountedLeaf.view.getIcon()).toBe('waves');
    await mountedLeaf.view.onOpen(); // Double-open must cleanly unmount previous renderer!
    activeLeafChangeCb?.(mountedLeaf);
    await flushMicrotasks();

    // Render and fuzz SettingTab controls
    const settingTab = plugin.settingTabs[0]!;
    settingTab.display();
    expect(obsidianMockState.settingsControls.texts.length).toBeGreaterThan(5);
    expect(obsidianMockState.settingsControls.dropdowns.length).toBeGreaterThan(5);
    expect(obsidianMockState.settingsControls.toggles.length).toBeGreaterThanOrEqual(3);

    // Switch quickAddScope -> 'folders' to exercise conditional settings inputs & getExternalVaultIndex
    const scopeDd = obsidianMockState.settingsControls.dropdowns.find(
      (d) => d.name === 'Quick-Add search scope',
    )!;
    await scopeDd.onChange('folders');
    const inclText = obsidianMockState.settingsControls.texts.find(
      (t) => t.name === 'Quick-Add included folders',
    )!;
    await inclText.onChange('Notes');
    expect(plugin.getExternalVaultIndex().map((e) => e.path)).toEqual(['Notes/Project Plan.md']);

    // Verify 178 Later drawer gesture dropdowns exist with expected defaults and update independently
    const laterLeftDd = obsidianMockState.settingsControls.dropdowns.find(
      (d) => d.name === 'Later swipe left action',
    )!;
    const laterRightDd = obsidianMockState.settingsControls.dropdowns.find(
      (d) => d.name === 'Later swipe right action',
    )!;
    const laterLpDd = obsidianMockState.settingsControls.dropdowns.find(
      (d) => d.name === 'Later long-press action',
    )!;
    expect(laterLeftDd).toBeTruthy();
    expect(laterRightDd).toBeTruthy();
    expect(laterLpDd).toBeTruthy();
    await laterLeftDd.onChange('remove');
    await laterRightDd.onChange('promote');
    await laterLpDd.onChange('rename');
    expect(plugin.controller.settings.mobile.laterSwipeLeftAction).toBe('remove');
    expect(plugin.controller.settings.mobile.laterSwipeRightAction).toBe('promote');
    expect(plugin.controller.settings.mobile.laterLongPressAction).toBe('rename');
    expect(plugin.controller.settings.mobile.agendaSwipeRightAction).toBe('done');
    await laterLeftDd.onChange('promote');
    await laterRightDd.onChange('remove');
    await laterLpDd.onChange('menu');

    // Fuzz random SettingTab inputs (hostile numbers, timezones, locales, keybindings)
    for (const ctrl of obsidianMockState.settingsControls.texts) {
      if (ctrl.name === 'Tasks folder') continue;
      await ctrl.onChange(pick(rng, ['', 'NaN', '45', 'UTC', 'Invalid/Zone', 'Enter, o']));
    }
    for (const tg of obsidianMockState.settingsControls.toggles) {
      await tg.onChange(rng() < 0.5);
    }
    // Restore Quick-Add included folders so external vault notes are discoverable for modal fuzzing below
    await inclText.onChange('Notes');

    // Seed tasks & exercise all 18 registered commands + modals (including cycle rejection Notice!)
    const parent = await plugin.controller.viewModel.appendThought('Parent Project', {
      target: 'now-after',
    });
    const child = await plugin.controller.viewModel.appendThought('Child Step', {
      target: 'now-after',
    });
    await plugin.controller.viewModel.groupTasksIntoParent([child!.id], parent!.id);
    await plugin.controller.viewModel.openSubAgenda(child!.id);
    await flushMicrotasks();

    // Attempt to re-add ancestor `parent` into `child`'s sub-agenda via `re-add-task-agenda`:
    // First test when excludedAncestors filters it, and when a task was deleted mid-modal!
    await plugin.controller.viewModel.closeSubAgenda();
    const ephemeral = await plugin.controller.viewModel.appendThought('Ephemeral Task', {
      target: 'later-after',
    });
    await plugin.commands.get('re-add-task-agenda')!.callback!();
    const readdModal = obsidianMockState.modals.pop()!;
    const items = readdModal.getItems() as Array<any>;
    expect(items.some((it) => it.kind === 'external')).toBe(true);
    for (const it of items) {
      expect(typeof readdModal.getItemText(it)).toBe('string');
    }
    // Delete ephemeral task while modal is open -> choosing it must NOT show fake "Re-added" Notice!
    const ephFile = vault.getAbstractFileByPath(plugin.controller.getTaskFilePath(ephemeral!.id))!;
    await vault.delete(ephFile);
    await plugin.controller.reloadFromVault();
    obsidianMockState.notices.length = 0;
    const staleItem = items.find((it) => it.kind === 'task' && it.task.id === ephemeral!.id)!;
    await readdModal.choose(staleItem);
    await flushMicrotasks();
    expect(
      obsidianMockState.notices.some((n) => n.message.startsWith('Re-added "Ephemeral Task"')),
    ).toBe(false);

    // Choose external note in re-add-task-triage
    await plugin.commands.get('re-add-task-triage')!.callback!();
    const triageModal = obsidianMockState.modals.pop()!;
    const extChoice = (triageModal.getItems() as Array<any>).find((it) => it.kind === 'external')!;
    await triageModal.choose(extChoice);
    await flushMicrotasks();

    // Load file picker & active file commands (including uppercase .MD extension!)
    activeFile = {
      path: 'Notes/Project Plan.md',
      name: 'Project Plan.md',
      basename: 'Project Plan',
      extension: 'MD',
    };
    await plugin.commands.get('load-active-file-triage')!.callback!();
    activeFile = null;
    await plugin.commands.get('load-active-file-agenda')!.callback!();
    const fileModal = obsidianMockState.modals.pop()!;
    const firstFile = fileModal.getItems()[0]!;
    fileModal.choose(firstFile);
    await flushMicrotasks();

    await plugin.commands.get('load-file-triage')!.callback!();
    const triageFileModal = obsidianMockState.modals.pop()!;
    triageFileModal.choose(triageFileModal.getItems()[0]!);
    await flushMicrotasks();

    await plugin.commands.get('load-file-agenda')!.callback!();
    const agendaFileModal = obsidianMockState.modals.pop()!;
    agendaFileModal.choose(agendaFileModal.getItems()[0]!);
    await flushMicrotasks();

    // Run remaining commands in randomized order
    const safeCmdIds = [
      'open-stream-and-stones-view',
      'open-brain-dump',
      'open-triage',
      'open-agenda',
      'reload-from-vault',
      'export-agenda-markdown',
      'toggle-hide-done-in-agenda',
      'toggle-arrange-mode-in-agenda',
      'toggle-task-inspector',
      'clear-completed-from-agenda',
      'group-selected-into-sub-agenda',
      'elevate-selected-up',
      'elevate-selected-to-root-top',
      'remove-selected-from-agenda',
      'run-mobile-benchmark',
    ];
    for (let step = 0; step < 25; step++) {
      const id = pick(rng, safeCmdIds);
      await plugin.commands.get(id)!.callback!();
      await flushMicrotasks();
    }

    // Close view & unload plugin cleanly; verify post-dispose display() and debounced folder onChange are safe no-ops
    const tasksFolderCtrl = obsidianMockState.settingsControls.texts.find(
      (t) => t.name === 'Tasks folder',
    )!;
    await mountedLeaf.view.onClose();
    plugin.onunload();
    settingTab.display();
    tasksFolderCtrl.onChange('PostDisposeFolder');

    // Race unload during async onload(): must not throw or leak global listeners
    let resolveLoadData!: (val: unknown) => void;
    const racingPlugin = new (StreamAndStonesPlugin as any)(app) as StreamAndStonesPlugin & {
      loadData: () => Promise<unknown>;
    };
    racingPlugin.loadData = () =>
      new Promise((resolve) => {
        resolveLoadData = resolve;
      });
    const onloadPromise = racingPlugin.onload();
    racingPlugin.onunload();
    resolveLoadData(null);
    await onloadPromise;

    expect(ALL_CONTROL_ACTION_IDS.length).toBeGreaterThanOrEqual(40);
  });
});
