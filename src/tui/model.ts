import {
  buildVisibleFileTreeRows,
  collectCycleCreatingChildIds,
  fastSearchVaultIndex,
  findGroupParentCandidates,
  fuzzySearchDirectoryEntries,
  fuzzySearchMarkdownFiles,
  fuzzySearchTasks,
  splitPathPrefixQuery,
  type DirectoryEntry,
  type EngineState,
  type FileTreeRow,
  type FuzzyDirectoryEntryMatch,
  type FuzzyMarkdownFileMatch,
  type FuzzyTaskMatch,
  type GhostSlot,
  type GroupParentCandidate,
  type PathPrefixQuery,
  type QuickAddPlacement,
  type TimelineSlot,
  type VaultPathIndexEntry,
  type VaultPathSearchMatch,
} from '../core/index.js';

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function clampNonNegInt(value: number | undefined, maxInclusive: number): number {
  if (maxInclusive <= 0 || value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(Math.floor(value), maxInclusive));
}

export type LoadFilePickerMode = 'fuzzy' | 'tree';

export type LoadFileInputMode = {
  readonly kind: 'load-file';
  readonly targetPhase: 'triage' | 'agenda';
  readonly buffer: string;
  readonly cursor: number;
  readonly candidates?: readonly string[];
  readonly selectedMatchIndex?: number;
  readonly viewMode?: LoadFilePickerMode;
  readonly browseDir?: string;
  readonly browseDirLabel?: string;
  readonly hasParentDir?: boolean;
  readonly treeChildrenByDir?: Readonly<Record<string, readonly DirectoryEntry[]>>;
  readonly expandedDirs?: readonly string[];
  readonly pathPrefixDir?: string;
  readonly pathPrefixEntries?: readonly DirectoryEntry[];
};

export type LoadFilePickerView =
  | {
      readonly activeKind: 'fuzzy';
      readonly fuzzyMatches: readonly FuzzyMarkdownFileMatch[];
      readonly totalCount: number;
      readonly selectedIndex: number;
    }
  | {
      readonly activeKind: 'tree';
      readonly treeRows: readonly FileTreeRow[];
      readonly totalCount: number;
      readonly selectedIndex: number;
    }
  | {
      readonly activeKind: 'path';
      readonly pathQuery: PathPrefixQuery;
      readonly pathMatches: readonly FuzzyDirectoryEntryMatch[];
      readonly totalCount: number;
      readonly selectedIndex: number;
    };

/**
 * Single source of truth computing the active Load-File picker view (Fuzzy, Tree, or live Path-Prefix)
 * shared by both TuiController key handling and renderTui overlay rendering.
 */
export function resolveLoadFilePickerView(mode: LoadFileInputMode): LoadFilePickerView {
  const pathQuery = splitPathPrefixQuery(mode.buffer);
  const hasLivePathEntries =
    pathQuery !== null &&
    mode.pathPrefixDir === pathQuery.dirPrefix &&
    mode.pathPrefixEntries !== undefined;

  if (hasLivePathEntries && pathQuery !== null) {
    const fuzzyCheck =
      pathQuery.isExternalOrRoot || pathQuery.nameQuery.length === 0
        ? []
        : fuzzySearchMarkdownFiles(mode.candidates ?? [], mode.buffer, { limit: 1 });
    if (pathQuery.isExternalOrRoot || pathQuery.nameQuery.length === 0 || fuzzyCheck.length === 0) {
      const pathMatches = fuzzySearchDirectoryEntries(
        mode.pathPrefixEntries!,
        pathQuery.nameQuery,
        { limit: 200 },
      );
      const totalCount = pathMatches.length;
      const selectedIndex = clampNonNegInt(mode.selectedMatchIndex, totalCount - 1);
      return {
        activeKind: 'path',
        pathQuery,
        pathMatches,
        totalCount,
        selectedIndex,
      };
    }
  }

  if (mode.viewMode === 'tree' && mode.buffer.trim().length === 0) {
    const treeRows = buildVisibleFileTreeRows(
      mode.treeChildrenByDir ?? {},
      mode.expandedDirs ?? [],
      { includeParent: Boolean(mode.hasParentDir) },
    );
    const totalCount = treeRows.length;
    const selectedIndex = clampNonNegInt(mode.selectedMatchIndex, totalCount - 1);
    return {
      activeKind: 'tree',
      treeRows,
      totalCount,
      selectedIndex,
    };
  }

  // If the user explicitly typed an external/root path and live directory entries are unavailable,
  // do not spuriously fuzzy-match workspace-local files against it.
  if (pathQuery?.isExternalOrRoot) {
    return {
      activeKind: 'fuzzy',
      fuzzyMatches: [],
      totalCount: 0,
      selectedIndex: 0,
    };
  }

  const fuzzyMatches = fuzzySearchMarkdownFiles(mode.candidates ?? [], mode.buffer, { limit: 200 });
  const totalCount = fuzzyMatches.length;
  const selectedIndex = clampNonNegInt(mode.selectedMatchIndex, totalCount - 1);
  return {
    activeKind: 'fuzzy',
    fuzzyMatches,
    totalCount,
    selectedIndex,
  };
}

export type GroupTasksInputMode = {
  readonly kind: 'group-tasks';
  readonly childTaskIds: readonly string[];
  readonly sourceParentId: string | null;
  readonly buffer: string;
  readonly cursor: number;
  readonly selectedMatchIndex?: number;
};

export type GroupTasksPickerRow =
  | { readonly kind: 'create'; readonly title: string }
  | { readonly kind: 'existing'; readonly candidate: GroupParentCandidate };

export interface GroupTasksPickerView {
  readonly rows: readonly GroupTasksPickerRow[];
  readonly totalCount: number;
  readonly selectedIndex: number;
}

/**
 * Single source of truth computing the visible rows and clamped selection for the TUI
 * Group-Tasks overlay (shared by TuiController key handling and renderTui overlay rendering).
 */
export function resolveGroupTasksPickerView(
  state: EngineState,
  mode: GroupTasksInputMode,
): GroupTasksPickerView {
  const q = mode.buffer.trim();
  const candidates = findGroupParentCandidates(state, mode.childTaskIds, q, {
    sourceParentId: mode.sourceParentId,
    limit: 100,
  });
  const rows: GroupTasksPickerRow[] = [];
  if (q.length > 0) {
    rows.push({ kind: 'create', title: q });
  }
  for (const candidate of candidates) {
    rows.push({ kind: 'existing', candidate });
  }
  const totalCount = rows.length;
  const selectedIndex = clampNonNegInt(mode.selectedMatchIndex, totalCount - 1);
  return {
    rows,
    totalCount,
    selectedIndex,
  };
}

export type AppendCandidate =
  | { readonly kind: 'task'; readonly match: FuzzyTaskMatch; readonly score: number }
  | { readonly kind: 'external'; readonly match: VaultPathSearchMatch; readonly score: number };

export type AppendInputMode = {
  readonly kind: 'append';
  readonly buffer: string;
  readonly cursor: number;
  readonly placement: QuickAddPlacement;
  readonly promptLabel: string;
  readonly selectedMatchIndex?: number;
  readonly externalIndex?: readonly VaultPathIndexEntry[];
};

export interface AppendPickerView {
  readonly candidates: readonly AppendCandidate[];
  /** Total choices when query is non-empty: 1 ("Create new") + candidates.length (0 when empty). */
  readonly totalChoices: number;
  /** 0 = "Create new", 1..candidates.length = `candidates[selectedIndex - 1]`. */
  readonly selectedIndex: number;
}

/**
 * Single source of truth computing ranked Quick-Add fuzzy matches (workspace tasks + optional
 * scoped read-only external notes) and clamped selection shared by TuiController and renderTui.
 */
export function resolveAppendPickerView(
  state: EngineState,
  mode: AppendInputMode,
  subAgendaStack: readonly string[] = [],
): AppendPickerView {
  const q = mode.buffer.trim();
  if (q.length === 0) {
    return { candidates: [], totalChoices: 0, selectedIndex: 0 };
  }

  const subParentId =
    mode.placement.target === 'now-after' && subAgendaStack.length > 0
      ? subAgendaStack[subAgendaStack.length - 1]!
      : null;
  const allTasks = Object.values(state.tasks);
  let excludeIds: Iterable<string> | undefined;
  if (subParentId) {
    const blocked = collectCycleCreatingChildIds(subParentId, allTasks);
    for (const id of subAgendaStack) {
      blocked.add(id);
    }
    excludeIds = blocked;
  }
  const taskMatches = fuzzySearchTasks(allTasks, q, state, {
    limit: 5,
    excludeIds,
  });

  const combined: AppendCandidate[] = taskMatches.map((m) => ({
    kind: 'task',
    match: m,
    score: m.score,
  }));

  if (mode.externalIndex && mode.externalIndex.length > 0) {
    const existingExtPaths = new Set<string>();
    for (const task of allTasks) {
      if (task.externalPath) {
        existingExtPaths.add(task.externalPath);
      }
    }
    const extMatches = fastSearchVaultIndex(mode.externalIndex, q, {
      limit: 5,
      excludePaths: existingExtPaths,
    });
    for (const em of extMatches) {
      combined.push({ kind: 'external', match: em, score: em.score });
    }
  }

  combined.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.kind !== b.kind) return a.kind === 'task' ? -1 : 1;
    return 0;
  });

  const candidates = combined.slice(0, 5);
  const selectedIndex = clampNonNegInt(mode.selectedMatchIndex, candidates.length);
  return {
    candidates,
    totalChoices: 1 + candidates.length,
    selectedIndex,
  };
}

export type InputMode =
  | { readonly kind: 'none' }
  | AppendInputMode
  | {
      readonly kind: 'materialize';
      readonly ghost: GhostSlot;
      readonly buffer: string;
      readonly cursor: number;
    }
  | {
      readonly kind: 'anchor';
      readonly taskId: string;
      readonly taskTitle: string;
      readonly buffer: string;
      readonly cursor: number;
      readonly referenceDate: Date;
    }
  | {
      readonly kind: 'rename';
      readonly taskId: string;
      readonly buffer: string;
      readonly cursor: number;
    }
  | { readonly kind: 'search'; readonly buffer: string; readonly cursor: number }
  | { readonly kind: 'export-agenda'; readonly buffer: string; readonly cursor: number }
  | LoadFileInputMode
  | GroupTasksInputMode
  | {
      readonly kind: 'triage-finish';
      readonly baselineNowIds: readonly string[];
      readonly newNowIds: readonly string[];
      /** When set, the prompt originated from loading a Markdown file into a non-empty Agenda. */
      readonly sourceLabel?: string;
    }
  | { readonly kind: 'confirm-quit' };

export interface TuiUiState {
  dumpBuffer: string;
  dumpCursor: number;
  dumpEditing: boolean;
  capturedThisSession: string[];
  selectedIndex: number;
  selectedSlotKey: string | null;
  /** Baseline index from the most recent selection sync so direct writes to `ui.selectedIndex` override stale `selectedSlotKey`. */
  selectedSlotAnchorIndex?: number;
  laterSelectedIndex: number;
  showLater: boolean;
  showHelp: boolean;
  helpScrollOffset: number;
  showInspector: boolean;
  hideDone: boolean;
  arrangeMode: boolean;
  /** Marked task IDs for batch grouping or elevating out of sub-agendas. */
  selectedTaskIds: string[];
  inputMode: InputMode;
  searchQuery: string;
  statusMessage: string | null;
  statusTone: 'info' | 'error';
  workspaceDir: string;
  /** Stack of parent task IDs when drilling into tasks as sub-agendas. */
  subAgendaStack: string[];
}

export function createInitialUiState(workspaceDir: string): TuiUiState {
  return {
    dumpBuffer: '',
    dumpCursor: 0,
    dumpEditing: true,
    capturedThisSession: [],
    selectedIndex: 0,
    selectedSlotKey: null,
    selectedSlotAnchorIndex: 0,
    laterSelectedIndex: 0,
    showLater: false,
    showHelp: false,
    helpScrollOffset: 0,
    showInspector: false,
    hideDone: false,
    arrangeMode: false,
    selectedTaskIds: [],
    inputMode: { kind: 'none' },
    searchQuery: '',
    statusMessage: null,
    statusTone: 'info',
    workspaceDir,
    subAgendaStack: [],
  };
}

export function getTimelineSlotKey(slot: TimelineSlot): string {
  return slot.kind === 'task'
    ? `task:${slot.task.id}`
    : `ghost:${slot.beforeStoneTaskId}:${slot.beforeLiquidTaskId ?? ''}`;
}

export function selectTimelineSlot(
  ui: TuiUiState,
  slots: readonly TimelineSlot[],
  index: number,
): void {
  if (slots.length === 0) {
    ui.selectedIndex = 0;
    ui.selectedSlotKey = null;
    ui.selectedSlotAnchorIndex = 0;
    return;
  }
  const clamped = clampNonNegInt(index, slots.length - 1);
  ui.selectedIndex = clamped;
  ui.selectedSlotKey = getTimelineSlotKey(slots[clamped]!);
  ui.selectedSlotAnchorIndex = clamped;
}

export function resetTimelineSelection(ui: TuiUiState): void {
  ui.selectedIndex = 0;
  ui.selectedSlotKey = null;
  ui.selectedSlotAnchorIndex = 0;
}

export function clampUiSelection(
  ui: TuiUiState,
  state: EngineState,
  slots: readonly TimelineSlot[],
): void {
  if (slots.length === 0) {
    resetTimelineSelection(ui);
  } else {
    const anchorIdx = ui.selectedSlotAnchorIndex;
    const directIndexOverride = anchorIdx !== undefined && ui.selectedIndex !== anchorIdx;
    if (!directIndexOverride && ui.selectedSlotKey) {
      const matchIdx = slots.findIndex((slot) => getTimelineSlotKey(slot) === ui.selectedSlotKey);
      if (matchIdx >= 0) {
        ui.selectedIndex = matchIdx;
      }
    }
    selectTimelineSlot(ui, slots, ui.selectedIndex);
  }

  if (ui.selectedTaskIds.length > 0) {
    const visibleTaskIds = new Set<string>();
    for (const slot of slots) {
      if (slot.kind === 'task') {
        visibleTaskIds.add(slot.task.id);
      }
    }
    const seen = new Set<string>();
    const filtered: string[] = [];
    for (const id of ui.selectedTaskIds) {
      if (visibleTaskIds.has(id) && !seen.has(id)) {
        seen.add(id);
        filtered.push(id);
      }
    }
    if (
      filtered.length !== ui.selectedTaskIds.length ||
      filtered.some((id, idx) => id !== ui.selectedTaskIds[idx])
    ) {
      ui.selectedTaskIds = filtered;
    }
  }

  const activeLaterCount = getActiveLaterTaskIds(state).length;
  ui.laterSelectedIndex = clampNonNegInt(ui.laterSelectedIndex, activeLaterCount - 1);
}

export function getActiveLaterTaskIds(state: EngineState): string[] {
  return state.laterOrder.filter((id) => {
    if (!hasOwn(state.tasks, id)) {
      return false;
    }
    const task = state.tasks[id];
    return task !== undefined && task.status === 'todo';
  });
}
