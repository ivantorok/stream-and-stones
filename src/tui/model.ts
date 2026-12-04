import type { EngineState, GhostSlot, QuickAddPlacement, TimelineSlot } from '../core/index.js';

export type InputMode =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'append';
      readonly buffer: string;
      readonly cursor: number;
      readonly placement: QuickAddPlacement;
      readonly promptLabel: string;
      readonly selectedMatchIndex?: number;
    }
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
  | {
      readonly kind: 'load-file';
      readonly targetPhase: 'triage' | 'agenda';
      readonly buffer: string;
      readonly cursor: number;
      readonly candidates?: readonly string[];
      readonly selectedMatchIndex?: number;
    }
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
  laterSelectedIndex: number;
  showLater: boolean;
  showHelp: boolean;
  helpScrollOffset: number;
  showInspector: boolean;
  hideDone: boolean;
  arrangeMode: boolean;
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
    laterSelectedIndex: 0,
    showLater: false,
    showHelp: false,
    helpScrollOffset: 0,
    showInspector: false,
    hideDone: false,
    arrangeMode: false,
    inputMode: { kind: 'none' },
    searchQuery: '',
    statusMessage: null,
    statusTone: 'info',
    workspaceDir,
    subAgendaStack: [],
  };
}

export function clampUiSelection(
  ui: TuiUiState,
  state: EngineState,
  slots: readonly TimelineSlot[],
): void {
  if (slots.length === 0) {
    ui.selectedIndex = 0;
  } else {
    ui.selectedIndex = Math.max(0, Math.min(ui.selectedIndex, slots.length - 1));
  }

  const activeLaterCount = getActiveLaterTaskIds(state).length;
  if (activeLaterCount === 0) {
    ui.laterSelectedIndex = 0;
  } else {
    ui.laterSelectedIndex = Math.max(0, Math.min(ui.laterSelectedIndex, activeLaterCount - 1));
  }
}

export function getActiveLaterTaskIds(state: EngineState): string[] {
  return state.laterOrder.filter((id) => {
    const task = state.tasks[id];
    return task !== undefined && task.status === 'todo';
  });
}
