import {
  deleteToLineEnd,
  deleteToLineStart,
  deleteWordAfterCursor,
  deleteWordBeforeCursor,
  type EngineState,
  type GhostSlot,
  type KeybindingMap,
  type LocaleCode,
  type MobileAgendaSwipeAction,
  type MobileGestureSettings,
  type MobileLaterSwipeAction,
  type MouseControlSettings,
  type NormalizedKeyInput,
  type QuickAddPlacement,
  type TaskLinkIndex,
  type TaskNode,
  type VaultPathIndexEntry,
  type WorkflowPhase,
} from '../../core/index.js';
import type {
  DomDocument,
  DomElement,
  DomEvent,
  DomKeyboardEvent,
  DomPointerEvent,
} from '../types.js';
import type {
  ObsidianGhostSlotView,
  ObsidianTaskSlotView,
  ObsidianTimelineSlotView,
  ObsidianViewModel,
  ObsidianViewSnapshot,
  PendingTriagePrompt,
} from '../view-model.js';

export type PendingFocusTarget =
  | 'root'
  | 'dump'
  | 'append'
  | 'group'
  | 'anchor'
  | 'rename'
  | 'ghost'
  | 'search'
  | null;

export interface ShortcutHint {
  readonly key: string;
  readonly label: string;
}

export interface RendererDomRefs {
  rootEl: DomElement | null;
  bodyEl: DomElement | null;
  clockEl: DomElement | null;
  dumpPromptEl: DomElement | null;
  dumpInputEl: DomElement | null;
  dumpCountEl: DomElement | null;
  footerStatusEl: DomElement | null;
  triageTabEl: DomElement | null;
  triageCountBadgeEl: DomElement | null;
  laterToggleBtnEl: DomElement | null;
  undoBtnEl: DomElement | null;
  redoBtnEl: DomElement | null;
  activeInlineInputEl: DomElement | null;
  slotCardEls: DomElement[];
  slotTimeEls: DomElement[];
  slotDurationEls: DomElement[];
  slotGhostLabelEls: Array<DomElement | null>;
  renderedSlotKeys: string[];
  renderedSlotDurations: number[];
  subAgendaDropTargets: Array<{ readonly el: DomElement; readonly targetDepth: number }>;
  laterItemEls: DomElement[];
  laterDrawerEl: DomElement | null;
  inspectorEl: DomElement | null;
  triagePromptBannerEl: DomElement | null;
  helpDialogEl: DomElement | null;
  keyhintsEl: DomElement | null;
  lastRenderedPhase: WorkflowPhase | null;
  lastRenderedState: EngineState | null;
  lastRenderedSubAgendaParentId: string | null;
  lastRenderedLaterOpen: boolean;
  lastRenderedInspectorOpen: boolean;
  lastRenderedHelpOpen: boolean;
  lastRenderedArrangeMode: boolean;
  lastRenderedHideDone: boolean;
  lastRenderedSelectedTaskIdsKey: string;
  lastRenderedPendingTriagePrompt: PendingTriagePrompt | null;
  lastRenderedStatusMessage: string | null;
  lastRenderedStatusTone: 'info' | 'error';
  lastRenderedLocale: LocaleCode | undefined;
  lastRenderedTimeZone: string | undefined;
  cleanupCallbacks: Array<() => void>;
}

export function createEmptyDomRefs(): RendererDomRefs {
  return {
    rootEl: null,
    bodyEl: null,
    clockEl: null,
    dumpPromptEl: null,
    dumpInputEl: null,
    dumpCountEl: null,
    footerStatusEl: null,
    triageTabEl: null,
    triageCountBadgeEl: null,
    laterToggleBtnEl: null,
    undoBtnEl: null,
    redoBtnEl: null,
    activeInlineInputEl: null,
    slotCardEls: [],
    slotTimeEls: [],
    slotDurationEls: [],
    slotGhostLabelEls: [],
    renderedSlotKeys: [],
    renderedSlotDurations: [],
    subAgendaDropTargets: [],
    laterItemEls: [],
    laterDrawerEl: null,
    inspectorEl: null,
    triagePromptBannerEl: null,
    helpDialogEl: null,
    keyhintsEl: null,
    lastRenderedPhase: null,
    lastRenderedState: null,
    lastRenderedSubAgendaParentId: null,
    lastRenderedLaterOpen: false,
    lastRenderedInspectorOpen: false,
    lastRenderedHelpOpen: false,
    lastRenderedArrangeMode: false,
    lastRenderedHideDone: false,
    lastRenderedSelectedTaskIdsKey: '',
    lastRenderedPendingTriagePrompt: null,
    lastRenderedStatusMessage: null,
    lastRenderedStatusTone: 'info',
    lastRenderedLocale: undefined,
    lastRenderedTimeZone: undefined,
    cleanupCallbacks: [],
  };
}

export interface RendererHost {
  readonly doc: DomDocument;
  readonly viewModel: ObsidianViewModel;
  readonly disposed: boolean;
  readonly swipeThresholdPx: number;
  readonly keybindings: KeybindingMap;
  readonly mouse: MouseControlSettings;
  readonly mobile: MobileGestureSettings;
  readonly onOpenTask?: (taskId: string) => void | Promise<void>;
  /** Opens any Vault Markdown file path (e.g. snapshots, exports, or task notes). */
  readonly onOpenFile?: (vaultPath: string) => void | Promise<void>;
  readonly onExportAgenda?: () => void | Promise<unknown>;
  /** Opens a Vault Markdown file picker and loads the chosen file into Triage or Agenda. */
  readonly onLoadFile?: (targetPhase: 'triage' | 'agenda') => void | Promise<unknown>;
  /** Returns a pre-lowercased index of external Vault `.md` paths within Quick-Add scope. */
  readonly getExternalVaultIndex?: () => readonly VaultPathIndexEntry[];
  readonly dom: RendererDomRefs;

  selectedIndex: number;
  selectedSlotKey: string | null;
  laterDrawerOpen: boolean;
  laterSelectedIndex: number;
  inspectorOpen: boolean;
  helpOpen: boolean;
  appendOpen: boolean;
  groupOpen: boolean;
  searchOpen: boolean;
  dumpDraft: string;
  dumpNormalMode: boolean;
  appendDraft: string;
  appendPlacement: QuickAddPlacement;
  appendPlaceholder: string;
  groupDraft: string;
  groupChildTaskIds: readonly string[];
  searchDraft: string;
  searchQuery: string;
  anchoringTaskId: string | null;
  anchorDraft: string;
  anchoringReferenceDate: Date | null;
  renamingTaskId: string | null;
  renameDraft: string;
  materializingGhostKey: string | null;
  ghostDraft: string;
  pendingFocusTarget: PendingFocusTarget;
  isDraggingCard: boolean;
  swipeRafId: number | null;
  deferredSnapshot: ObsidianViewSnapshot | null;

  el(
    tag: string,
    className?: string,
    text?: string,
    attrs?: Record<string, string>,
  ): DomElement;
  button(
    label: string,
    className: string,
    action: string,
    onClick: (ev: DomEvent) => void,
    options?: { disabled?: boolean; title?: string; extraAttrs?: Record<string, string> },
  ): DomElement;
  renderKeyedAction(
    shortcut: string,
    label: string,
    className: string,
    action: string,
    onClick: () => void,
  ): DomElement;
  runAsync(operation: () => Promise<unknown>): void;
  renderSnapshot(snapshot: ObsidianViewSnapshot): void;
  switchToPhase(phase: WorkflowPhase): void;
  cyclePhase(currentPhase: WorkflowPhase, direction: 1 | -1): void;
  setDumpNormalMode(normal: boolean, snapshot: ObsidianViewSnapshot): void;
  selectSlotAt(index: number, snapshot: ObsidianViewSnapshot): void;
  selectLaterAt(index: number, snapshot: ObsidianViewSnapshot): void;
  jumpToSearchMatch(
    snapshot: ObsidianViewSnapshot,
    direction: 1 | -1,
    includeCurrent?: boolean,
  ): void;
  openAnchorEditor(slot: ObsidianTaskSlotView): void;
  openRenameEditor(slot: ObsidianTaskSlotView): void;
  openRenameEditorForTask(task: TaskNode, selectAgendaSlot?: boolean): void;
  openTaskMenu(slot: ObsidianTaskSlotView, pos?: { x: number; y: number }): void;
  openLaterTaskMenu(task: TaskNode, pos?: { x: number; y: number }): void;
  openGhostEditor(slot: ObsidianGhostSlotView): void;
  openSearchEditor(): void;
  openAppendEditor(snapshot?: ObsidianViewSnapshot): void;
  openGroupEditor(childTaskIds: readonly string[], snapshot?: ObsidianViewSnapshot): void;
  openSubAgenda(taskId: string): void;
  closeSubAgenda(): void;
  jumpToSubAgendaDepth(depth: number): void;
  toggleLaterDrawer(snapshot?: ObsidianViewSnapshot): void;
  toggleInspector(snapshot?: ObsidianViewSnapshot): void;
  toggleHelpOverlay(snapshot?: ObsidianViewSnapshot): void;
  getStateLookup(): {
    readonly taskMap: ReadonlyMap<string, TaskNode>;
    readonly linkIndex: TaskLinkIndex;
  };
  clearInlineEditors(): void;
  hasOpenInlineEditor(): boolean;
}

export type SwipeTone = 'positive' | 'destructive' | 'accent';

/**
 * Maps an Agenda or Later horizontal swipe action to a semantic visual border tone
 * so green always signals a positive action (`done`/`promote`), red signals removal (`remove`),
 * and accent signals navigation/utility actions (`defer`, `menu`, `open-sub-agenda`, etc.).
 */
export function getSwipeToneForAction(
  action: MobileAgendaSwipeAction | MobileLaterSwipeAction,
): SwipeTone {
  switch (action) {
    case 'done':
    case 'promote':
      return 'positive';
    case 'remove':
      return 'destructive';
    default:
      return 'accent';
  }
}

export function clearElement(el: DomElement): void {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

/**
 * Scrolls `target` into view strictly inside `container` by updating only `container.scrollTop`.
 * Unlike `Element.scrollIntoView()`, this never walks up the ancestor chain to scroll `.sns-root`,
 * Obsidian's `.view-content`, or the workspace viewport — keeping the header and footer solidly pinned.
 * Falls back to `scrollIntoView({ block: 'nearest' })` in headless mock DOMs without layout geometry.
 */
export function scrollElementIntoContainer(
  container: DomElement | null,
  target: DomElement | null | undefined,
  options: { alignTopIfTaller?: boolean } = {},
): void {
  if (!target) {
    return;
  }
  if (
    container &&
    typeof container.getBoundingClientRect === 'function' &&
    typeof target.getBoundingClientRect === 'function' &&
    typeof container.scrollTop === 'number' &&
    Number.isFinite(container.scrollTop) &&
    typeof container.clientHeight === 'number' &&
    Number.isFinite(container.clientHeight) &&
    container.clientHeight > 0
  ) {
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (
      containerRect &&
      targetRect &&
      Number.isFinite(containerRect.top) &&
      Number.isFinite(containerRect.bottom) &&
      Number.isFinite(containerRect.height) &&
      Number.isFinite(targetRect.top) &&
      Number.isFinite(targetRect.bottom) &&
      Number.isFinite(targetRect.height) &&
      containerRect.height > 0 &&
      targetRect.height > 0
    ) {
      if (targetRect.top < containerRect.top) {
        container.scrollTop = Math.max(0, container.scrollTop + (targetRect.top - containerRect.top));
      } else if (targetRect.bottom > containerRect.bottom) {
        const delta =
          options.alignTopIfTaller && targetRect.height > containerRect.height
            ? targetRect.top - containerRect.top
            : targetRect.bottom - containerRect.bottom;
        container.scrollTop = Math.max(0, container.scrollTop + delta);
      }
      return;
    }
  }
  target.scrollIntoView?.({ block: 'nearest' });
}

export function ghostKey(ghost: GhostSlot): string {
  return `${ghost.beforeStoneTaskId}:${ghost.beforeLiquidTaskId ?? ''}`;
}

export function slotKey(slot: ObsidianTimelineSlotView): string {
  return slot.kind === 'task' ? `task:${slot.task.id}` : `ghost:${ghostKey(slot.ghost)}`;
}

export function isEditableTarget(target: DomElement | null | undefined): boolean {
  if (!target || typeof target.tagName !== 'string') {
    return false;
  }
  const tag = target.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Returns true on touch-only mobile devices (`hover: none` and `pointer: coarse`)
 * or when Obsidian is running in mobile mode (`body.is-mobile`),
 * used for touch-safe two-tap title opening (tap 1 selects & reveals actions, tap 2 opens note).
 */
export function isCoarseTouchDevice(): boolean {
  if (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(hover: none) and (pointer: coarse)').matches
  ) {
    return true;
  }
  const doc = (
    globalThis as unknown as {
      document?: { body?: { classList?: { contains?: (cls: string) => boolean } } };
    }
  ).document;
  return Boolean(doc?.body?.classList?.contains?.('is-mobile'));
}

export function isClientXAtScreenEdge(clientX: number, edgeGuardPx: number): boolean {
  if (!Number.isFinite(clientX) || !Number.isFinite(edgeGuardPx) || edgeGuardPx <= 0) {
    return false;
  }
  if (clientX <= edgeGuardPx) {
    return true;
  }
  const viewportWidth =
    typeof globalThis.innerWidth === 'number' &&
    Number.isFinite(globalThis.innerWidth) &&
    globalThis.innerWidth > 0
      ? globalThis.innerWidth
      : null;
  if (viewportWidth !== null && clientX >= viewportWidth - edgeGuardPx) {
    return true;
  }
  return false;
}

export function isTouchEdgeGesture(ev: DomPointerEvent, edgeGuardPx: number): boolean {
  if (ev.pointerType !== 'touch') {
    return false;
  }
  return isClientXAtScreenEdge(ev.clientX, edgeGuardPx);
}

/**
 * Cursor-aware readline editing shortcuts (`Ctrl+u`, `Ctrl+k`, `Ctrl+w`, `Alt+d`) shared across
 * all Obsidian text inputs (Brain Dump, Quick Append, Search, Rename, Stone Time, Ghost Fill).
 */
export function handleInlineInputEditShortcuts(
  ev: DomKeyboardEvent,
  input: DomElement,
  setDraft: (nextValue: string) => void,
): boolean {
  const rawKey = typeof ev.key === 'string' ? ev.key : '';
  const lower = rawKey.toLowerCase();
  const isCtrlEdit = Boolean(
    ev.ctrlKey && !ev.metaKey && !ev.altKey && (lower === 'u' || lower === 'w' || lower === 'k'),
  );
  const isAltForwardDelete = Boolean(
    ev.altKey && !ev.ctrlKey && !ev.metaKey && (lower === 'd' || ev.code === 'KeyD'),
  );
  if (!isCtrlEdit && !isAltForwardDelete) {
    return false;
  }
  ev.preventDefault?.();
  ev.stopPropagation?.();

  const text = input.value ?? '';
  const cursor =
    typeof input.selectionStart === 'number' && Number.isFinite(input.selectionStart)
      ? Math.max(0, Math.min(text.length, Math.trunc(input.selectionStart)))
      : text.length;
  const next = isAltForwardDelete
    ? deleteWordAfterCursor(text, cursor)
    : lower === 'u'
      ? deleteToLineStart(text, cursor)
      : lower === 'k'
        ? deleteToLineEnd(text, cursor)
        : deleteWordBeforeCursor(text, cursor);

  setDraft(next.text);
  input.value = next.text;
  if (typeof input.setSelectionRange === 'function') {
    try {
      input.setSelectionRange(next.cursor, next.cursor);
    } catch {
      // Ignore inputs that disallow selection ranges
    }
  }
  return true;
}

export function normalizeDomKeyEvent(ev: DomKeyboardEvent): NormalizedKeyInput {
  const rawKey = typeof ev.key === 'string' ? ev.key : '';
  return {
    key: rawKey === ' ' ? 'Space' : rawKey,
    ctrl: Boolean(ev.ctrlKey),
    alt: Boolean(ev.altKey),
    meta: Boolean(ev.metaKey),
    shift: Boolean(ev.shiftKey),
  };
}

export function isPrintableDomKey(ev: DomKeyboardEvent): boolean {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) {
    return false;
  }
  return typeof ev.key === 'string' && ev.key.length === 1;
}

export function getAltPhaseShortcut(ev: DomKeyboardEvent): WorkflowPhase | null {
  if (!ev.altKey || ev.ctrlKey || ev.metaKey) {
    return null;
  }
  if (ev.key === '1' || ev.code === 'Digit1') {
    return 'dump';
  }
  if (ev.key === '2' || ev.code === 'Digit2') {
    return 'triage';
  }
  if (ev.key === '3' || ev.code === 'Digit3') {
    return 'agenda';
  }
  return null;
}

export function createDomElement(
  doc: DomDocument,
  tag: string,
  className?: string,
  text?: string,
  attrs?: Record<string, string>,
): DomElement {
  const node = doc.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, value);
    }
  }
  return node;
}

export function createDomButton(
  doc: DomDocument,
  isDisposed: () => boolean,
  label: string,
  className: string,
  action: string,
  onClick: (ev: DomEvent) => void,
  options: { disabled?: boolean; title?: string; extraAttrs?: Record<string, string> } = {},
): DomElement {
  const btn = createDomElement(doc, 'button', className, label, {
    'data-action': action,
    ...options.extraAttrs,
  });
  btn.type = 'button';
  btn.disabled = Boolean(options.disabled);
  if (options.title) {
    btn.title = options.title;
  }
  btn.addEventListener('click', (ev: DomEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!btn.disabled && !isDisposed()) {
      onClick(ev);
    }
  });
  return btn;
}

export function createDomKeyedAction(
  doc: DomDocument,
  isDisposed: () => boolean,
  shortcut: string,
  label: string,
  className: string,
  action: string,
  onClick: () => void,
): DomElement {
  const btn = createDomElement(doc, 'button', className, undefined, { 'data-action': action });
  btn.type = 'button';
  btn.appendChild(createDomElement(doc, 'kbd', 'sns-kbd', shortcut));
  btn.appendChild(createDomElement(doc, 'span', undefined, label));
  btn.addEventListener('click', (ev: DomEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!isDisposed()) {
      onClick();
    }
  });
  return btn;
}

/**
 * Safely calls `setPointerCapture` on `el`, ignoring InvalidStateError when
 * synthetic DOM PointerEvents are dispatched without an active browser pointer.
 */
export function safeSetPointerCapture(el: DomElement, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // Ignore InvalidStateError from synthetic PointerEvents in tests/automation
  }
}

/**
 * Safely releases pointer capture on `el`, ignoring NotFoundError/InvalidStateError.
 */
export function safeReleasePointerCapture(el: DomElement, pointerId: number): void {
  try {
    el.releasePointerCapture?.(pointerId);
  } catch {
    // Ignore when pointer capture was not active
  }
}

/**
 * Structural equality check for PendingTriagePrompt snapshots.
 */
export function arePendingTriagePromptsEqual(
  a: PendingTriagePrompt | null,
  b: PendingTriagePrompt | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }
  if (
    a.baselineCount !== b.baselineCount ||
    a.newCount !== b.newCount ||
    a.baselineNowIds.length !== b.baselineNowIds.length ||
    a.newNowIds.length !== b.newNowIds.length
  ) {
    return false;
  }
  for (let i = 0; i < a.baselineNowIds.length; i++) {
    if (a.baselineNowIds[i] !== b.baselineNowIds[i]) {
      return false;
    }
  }
  for (let i = 0; i < a.newNowIds.length; i++) {
    if (a.newNowIds[i] !== b.newNowIds[i]) {
      return false;
    }
  }
  return true;
}
