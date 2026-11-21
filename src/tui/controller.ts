import { join } from 'node:path';
import type {
  EngineState,
  QuickAddPlacement,
  TaskSlot,
  TimelineSlot,
  WorkflowPhase,
} from '../core/index.js';
import type { PersistentEngine } from '../adapters/index.js';
import {
  clampUiSelection,
  createInitialUiState,
  getActiveLaterTaskIds,
  type TuiUiState,
} from './model.js';
import { floorToMinute, formatHHMM, parseDueInput } from './time.js';

export interface KeyEvent {
  name?: string;
  sequence?: string;
  ctrl?: boolean;
  shift?: boolean;
  meta?: boolean;
}

export interface TuiControllerOptions {
  readonly onOpenTaskFile?: (filePath: string) => void | Promise<void>;
}

const HALF_PAGE_STEP = 10;

function isPrintableChar(key: KeyEvent): boolean {
  if (key.ctrl || key.meta) {
    return false;
  }
  const seq = key.sequence;
  if (!seq || seq.length === 0) {
    return false;
  }
  // Ignore control characters (0x00 - 0x1F) and DEL (0x7F)
  const code = seq.charCodeAt(0);
  return code >= 0x20 && code !== 0x7f;
}

function deleteLastWord(text: string): string {
  return text.replace(/\s*\S+\s*$/, '');
}

const PHASE_ORDER: readonly WorkflowPhase[] = ['dump', 'triage', 'agenda'];

function getAltPhaseShortcut(key: KeyEvent): WorkflowPhase | null {
  if (key.ctrl) {
    return null;
  }
  const seq = key.sequence ?? '';
  if (seq === '\x1b1' || (key.meta && (key.name === '1' || seq === '1'))) {
    return 'dump';
  }
  if (seq === '\x1b2' || (key.meta && (key.name === '2' || seq === '2'))) {
    return 'triage';
  }
  if (seq === '\x1b3' || (key.meta && (key.name === '3' || seq === '3'))) {
    return 'agenda';
  }
  return null;
}

function isShiftTab(key: KeyEvent): boolean {
  return (key.name === 'tab' && Boolean(key.shift)) || key.sequence === '\x1b[Z';
}

export class TuiController {
  public readonly ui: TuiUiState;
  private readonly nowFn: () => Date;
  private readonly onOpenTaskFile?: (filePath: string) => void | Promise<void>;

  constructor(
    public readonly engine: PersistentEngine,
    workspaceDir: string,
    nowFn: () => Date = () => new Date(),
    options: TuiControllerOptions = {},
  ) {
    this.ui = createInitialUiState(workspaceDir);
    this.nowFn = nowFn;
    this.onOpenTaskFile = options.onOpenTaskFile;
  }

  getNow(): Date {
    return floorToMinute(this.nowFn());
  }

  getTimeline(): TimelineSlot[] {
    const slots = this.engine.getTimeline(this.getNow());
    clampUiSelection(this.ui, this.engine.state, slots);
    return slots;
  }

  private setStatus(message: string, tone: 'info' | 'error' = 'info'): void {
    this.ui.statusMessage = message;
    this.ui.statusTone = tone;
  }

  private resolveTaskFilePath(taskId: string): string {
    const repo = this.engine.repository as { getTaskFilePath?: (id: string) => string };
    if (typeof repo.getTaskFilePath === 'function') {
      return repo.getTaskFilePath(taskId);
    }
    return join(this.ui.workspaceDir, `${taskId}.md`);
  }

  private async openTaskInEditor(taskId: string): Promise<void> {
    if (!this.onOpenTaskFile) {
      this.ui.showInspector = !this.ui.showInspector;
      this.setStatus(this.ui.showInspector ? 'Opened task inspector.' : 'Closed task inspector.');
      return;
    }
    const filePath = this.resolveTaskFilePath(taskId);
    await this.onOpenTaskFile(filePath);
    await this.reloadWorkspace();
  }

  private findSearchMatches(query: string): number[] {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return [];
    }
    const matches: number[] = [];
    if (this.ui.showLater) {
      const laterIds = getActiveLaterTaskIds(this.engine.state);
      for (let i = 0; i < laterIds.length; i++) {
        const task = this.engine.state.tasks[laterIds[i]!];
        if (task && task.title.toLowerCase().includes(needle)) {
          matches.push(i);
        }
      }
      return matches;
    }
    const slots = this.getTimeline();
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!;
      if (slot.kind === 'task' && slot.task.title.toLowerCase().includes(needle)) {
        matches.push(i);
      } else if (slot.kind === 'ghost' && 'ghost gap'.includes(needle)) {
        matches.push(i);
      }
    }
    return matches;
  }

  private jumpToSearchMatch(direction: 1 | -1, includeCurrent = false): void {
    const matches = this.findSearchMatches(this.ui.searchQuery);
    if (matches.length === 0) {
      this.setStatus(`No match for "/${this.ui.searchQuery}".`, 'error');
      return;
    }

    const current = this.ui.showLater ? this.ui.laterSelectedIndex : this.ui.selectedIndex;
    let target: number;

    if (direction === 1) {
      const next = matches.find((idx) => (includeCurrent ? idx >= current : idx > current));
      target = next ?? matches[0]!;
    } else {
      let prev: number | undefined;
      for (let i = matches.length - 1; i >= 0; i--) {
        if (includeCurrent ? matches[i]! <= current : matches[i]! < current) {
          prev = matches[i]!;
          break;
        }
      }
      target = prev ?? matches[matches.length - 1]!;
    }

    if (this.ui.showLater) {
      this.ui.laterSelectedIndex = target;
    } else {
      this.ui.selectedIndex = target;
    }
    const pos = matches.indexOf(target) + 1;
    this.setStatus(`/${this.ui.searchQuery} (${pos}/${matches.length})`);
  }

  private requestQuit(): 'continue' {
    this.ui.inputMode = { kind: 'confirm-quit' };
    return 'continue';
  }

  private openAppendPrompt(): void {
    if (this.ui.showLater) {
      const laterIds = getActiveLaterTaskIds(this.engine.state);
      const selectedLaterId = laterIds[this.ui.laterSelectedIndex] ?? null;
      this.ui.inputMode = {
        kind: 'append',
        buffer: '',
        placement: { target: 'later-after', afterTaskId: selectedLaterId },
        promptLabel: selectedLaterId ? 'Add below (Later)' : 'Add to Later',
      };
      return;
    }

    if (this.engine.state.phase === 'triage') {
      this.ui.inputMode = {
        kind: 'append',
        buffer: '',
        placement: { target: 'triage-next' },
        promptLabel: 'Add next (Triage)',
      };
      return;
    }

    const slots = this.getTimeline();
    const selected = slots[this.ui.selectedIndex];
    let placement: QuickAddPlacement;
    if (selected?.kind === 'task' && !selected.anchored) {
      placement = { target: 'now-after', afterTaskId: selected.task.id };
    } else if (selected) {
      const nextLiquid = slots
        .slice(this.ui.selectedIndex + 1)
        .find((s): s is TaskSlot => s.kind === 'task' && !s.anchored);
      placement = nextLiquid
        ? { target: 'now-after', beforeTaskId: nextLiquid.task.id }
        : { target: 'now-after' };
    } else {
      placement = { target: 'now-after' };
    }

    this.ui.inputMode = {
      kind: 'append',
      buffer: '',
      placement,
      promptLabel: selected ? 'Add below cursor' : 'Add to Agenda',
    };
  }

  private async switchToPhase(phase: WorkflowPhase): Promise<void> {
    this.ui.showLater = false;
    this.ui.searchQuery = '';
    if (phase === 'dump') {
      this.ui.dumpEditing = true;
    }
    await this.engine.setPhase(phase);
    const label = phase === 'dump' ? 'Brain Dump' : phase === 'triage' ? 'Triage' : 'Agenda';
    this.setStatus(`Switched to ${label}.`);
  }

  private async cyclePhase(direction: 1 | -1): Promise<void> {
    const current = this.engine.state.phase;
    const idx = PHASE_ORDER.indexOf(current);
    const next = PHASE_ORDER[(idx + direction + PHASE_ORDER.length) % PHASE_ORDER.length]!;
    await this.switchToPhase(next);
  }

  async handleKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    if (key.ctrl && key.name === 'c') {
      return 'quit';
    }

    // Help overlay closes on Escape, ?, or q
    if (this.ui.showHelp) {
      if (key.name === 'escape' || key.sequence === '?' || key.sequence === 'q') {
        this.ui.showHelp = false;
      }
      return 'continue';
    }

    // Modal inline prompt (including quit confirmation) takes precedence
    if (this.ui.inputMode.kind !== 'none') {
      return this.handlePromptKey(key);
    }

    // Global Alt+1/2/3 direct phase jump (works everywhere, including while typing in Brain Dump)
    const altPhase = getAltPhaseShortcut(key);
    if (altPhase) {
      await this.switchToPhase(altPhase);
      return 'continue';
    }

    // Global Tab / Shift+Tab phase cycle (works everywhere, including while typing in Brain Dump)
    if (isShiftTab(key)) {
      await this.cyclePhase(-1);
      return 'continue';
    }
    if (key.name === 'tab' && !key.ctrl && !key.meta) {
      await this.cyclePhase(1);
      return 'continue';
    }

    const phase = this.engine.state.phase;
    if (phase === 'dump') {
      if (this.ui.showLater) {
        return this.handleGlobalOrLaterKey(key);
      }
      return this.ui.dumpEditing ? this.handleDumpInsertKey(key) : this.handleDumpNormalKey(key);
    }

    if (this.ui.showLater) {
      return this.handleGlobalOrLaterKey(key);
    }

    if (phase === 'triage') {
      return this.handleTriageKey(key);
    }

    return this.handleAgendaKey(key);
  }

  private async handleDumpInsertKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    if (key.name === 'escape') {
      this.ui.dumpEditing = false;
      this.setStatus('Normal mode — press 2 (Triage), 3 (Agenda), or i to write.');
      return 'continue';
    }

    if (key.ctrl && key.name === 'd') {
      this.ui.dumpBuffer = '';
      await this.engine.finishDump();
      this.setStatus(
        this.engine.state.phase === 'triage'
          ? `Entered Triage (${this.engine.state.triageQueue.length} items).`
          : 'Entered Agenda.',
      );
      return 'continue';
    }

    if (key.ctrl && key.name === 'u') {
      this.ui.dumpBuffer = '';
      return 'continue';
    }

    if (key.ctrl && key.name === 'w') {
      this.ui.dumpBuffer = deleteLastWord(this.ui.dumpBuffer);
      return 'continue';
    }

    if (key.name === 'backspace') {
      this.ui.dumpBuffer = this.ui.dumpBuffer.slice(0, -1);
      return 'continue';
    }

    if (key.name === 'return' || key.name === 'enter') {
      const trimmed = this.ui.dumpBuffer.trim();
      this.ui.dumpBuffer = '';

      if (trimmed.length === 0) {
        return 'continue';
      }

      if (trimmed.toLowerCase() === 'done') {
        await this.engine.finishDump();
        this.setStatus(
          this.engine.state.phase === 'triage'
            ? `Dump complete — ${this.engine.state.triageQueue.length} item(s) ready for Triage.`
            : 'Dump complete — switched to Agenda.',
        );
        return 'continue';
      }

      const task = await this.engine.captureThought(trimmed, this.nowFn());
      this.ui.capturedThisSession.push(task.id);
      this.setStatus(`Captured "${task.title}" → ${task.id}.md`);
      return 'continue';
    }

    if (isPrintableChar(key)) {
      this.ui.dumpBuffer += key.sequence!;
    }

    return 'continue';
  }

  private async handleDumpNormalKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';

    if (seq === 'q') {
      return this.requestQuit();
    }
    if (seq === '?') {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (seq === '1' || seq === 'i' || seq === 'a' || key.name === 'return' || key.name === 'enter') {
      this.ui.dumpEditing = true;
      this.setStatus('Insert mode — write a thought and press Enter.');
      return 'continue';
    }
    if (seq === '2') {
      await this.switchToPhase('triage');
      return 'continue';
    }
    if (seq === '3') {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (key.name === 'escape') {
      this.ui.dumpEditing = true;
      await this.engine.finishDump();
      this.setStatus(
        this.engine.state.phase === 'triage'
          ? `Entered Triage (${this.engine.state.triageQueue.length} items).`
          : 'Entered Agenda.',
      );
      return 'continue';
    }
    if (seq === 'L') {
      this.ui.showLater = true;
      this.setStatus('Opened Later list.');
      return 'continue';
    }
    if (seq === 'u' && !key.ctrl) {
      await this.engine.undo();
      this.setStatus('Undid last action.');
      return 'continue';
    }
    if (key.ctrl && key.name === 'r') {
      await this.engine.redo();
      this.setStatus('Redid action.');
      return 'continue';
    }
    if (seq === 'R') {
      await this.reloadWorkspace();
      return 'continue';
    }

    return 'continue';
  }

  private async handlePromptKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const mode = this.ui.inputMode;
    if (mode.kind === 'none') {
      return 'continue';
    }

    if (mode.kind === 'confirm-quit') {
      const seq = key.sequence ?? '';
      this.ui.inputMode = { kind: 'none' };
      if (seq === 'y' || seq === 'Y') {
        return 'quit';
      }
      this.setStatus('Quit cancelled.');
      return 'continue';
    }

    if (key.name === 'escape') {
      this.ui.inputMode = { kind: 'none' };
      this.setStatus('Cancelled.');
      return 'continue';
    }

    if (key.ctrl && key.name === 'u') {
      this.ui.inputMode = { ...mode, buffer: '' };
      return 'continue';
    }

    if (key.ctrl && key.name === 'w') {
      this.ui.inputMode = { ...mode, buffer: deleteLastWord(mode.buffer) };
      return 'continue';
    }

    if (key.name === 'backspace') {
      this.ui.inputMode = { ...mode, buffer: mode.buffer.slice(0, -1) };
      return 'continue';
    }

    if (key.name === 'return' || key.name === 'enter') {
      const value = mode.buffer.trim();
      this.ui.inputMode = { kind: 'none' };

      try {
        if (mode.kind === 'search') {
          this.ui.searchQuery = value;
          if (value.length === 0) {
            this.setStatus('Search cleared.');
          } else {
            this.jumpToSearchMatch(1, true);
          }
        } else if (mode.kind === 'append') {
          if (value.length === 0) {
            this.setStatus('Empty thought ignored.');
            return 'continue';
          }
          const task = await this.engine.insertThought(value, mode.placement, this.nowFn());
          if (mode.placement.target === 'now-after') {
            const nextSlots = this.getTimeline();
            const insertedIdx = nextSlots.findIndex(
              (s) => s.kind === 'task' && s.task.id === task.id,
            );
            if (insertedIdx !== -1) {
              this.ui.selectedIndex = insertedIdx;
            }
            this.setStatus(`Added "${task.title}" to Agenda.`);
          } else if (mode.placement.target === 'later-after') {
            const laterIds = getActiveLaterTaskIds(this.engine.state);
            const insertedIdx = laterIds.indexOf(task.id);
            if (insertedIdx !== -1) {
              this.ui.laterSelectedIndex = insertedIdx;
            }
            this.setStatus(`Added "${task.title}" to Later.`);
          } else {
            this.setStatus(`Added "${task.title}" next in Triage.`);
          }
        } else if (mode.kind === 'materialize') {
          if (value.length === 0) {
            this.setStatus('Empty title ignored.');
            return 'continue';
          }
          const task = await this.engine.materializeGhost(mode.ghost, value, this.nowFn());
          this.setStatus(`Materialized Ghost (${task.duration}m) → "${task.title}".`);
        } else if (mode.kind === 'anchor') {
          const dueIso = parseDueInput(value, mode.referenceDate);
          await this.engine.setAnchored(mode.taskId, true, dueIso);
          this.setStatus(`Anchored "${mode.taskTitle}" as Stone at ${dueIso.slice(11, 16)}.`);
        } else if (mode.kind === 'rename') {
          if (value.length === 0) {
            this.setStatus('Empty title ignored.');
            return 'continue';
          }
          await this.engine.updateTaskTitle(mode.taskId, value);
          this.setStatus(`Renamed task → "${value}".`);
        }
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      }
      return 'continue';
    }

    if (isPrintableChar(key)) {
      this.ui.inputMode = { ...mode, buffer: mode.buffer + key.sequence! };
    }
    return 'continue';
  }

  private async handleTriageKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';

    if (seq === 'q') {
      return this.requestQuit();
    }
    if (seq === '?') {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (seq === '1') {
      await this.switchToPhase('dump');
      return 'continue';
    }
    if (seq === '3') {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (seq === 'L') {
      this.ui.showLater = true;
      this.setStatus('Opened Later list.');
      return 'continue';
    }
    if (seq === 'a') {
      this.openAppendPrompt();
      return 'continue';
    }
    if (seq === 'r') {
      const topId = this.engine.state.triageQueue[0];
      const topTask = topId ? this.engine.state.tasks[topId] : undefined;
      if (topTask) {
        this.ui.inputMode = { kind: 'rename', taskId: topTask.id, buffer: topTask.title };
      }
      return 'continue';
    }
    if (seq === 'o') {
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        await this.openTaskInEditor(topId);
      }
      return 'continue';
    }
    if ((key.name === 'return' || key.name === 'enter') && this.engine.state.triageQueue.length === 0) {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (seq === 'R') {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (seq === 'u') {
      await this.engine.undo();
      this.setStatus('Undid last action.');
      return 'continue';
    }
    if (key.ctrl && key.name === 'r') {
      await this.engine.redo();
      this.setStatus('Redid action.');
      return 'continue';
    }
    if (seq === 'A') {
      const count = this.engine.state.triageQueue.length;
      if (count > 0) {
        await this.engine.acceptAllTriage();
        this.setStatus(`Accepted all ${count} item(s) into Now.`);
      } else {
        await this.engine.setPhase('agenda');
      }
      return 'continue';
    }
    if (seq === 'l' || key.name === 'right') {
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        const title = this.engine.state.tasks[topId]?.title ?? topId;
        await this.engine.triageNext('now');
        this.setStatus(`→ Now: "${title}"`);
      }
      return 'continue';
    }
    if (seq === 'h' || key.name === 'left') {
      const topId = this.engine.state.triageQueue[0];
      if (topId) {
        const title = this.engine.state.tasks[topId]?.title ?? topId;
        await this.engine.triageNext('later');
        this.setStatus(`← Later: "${title}"`);
      }
      return 'continue';
    }

    return 'continue';
  }

  private async handleGlobalOrLaterKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';

    if (seq === 'q') {
      return this.requestQuit();
    }
    if (seq === '?') {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (seq === '1') {
      await this.switchToPhase('dump');
      return 'continue';
    }
    if (seq === '2') {
      await this.switchToPhase('triage');
      return 'continue';
    }
    if (seq === '3') {
      await this.switchToPhase('agenda');
      return 'continue';
    }
    if (seq === 'u') {
      await this.engine.undo();
      this.setStatus('Undid last action.');
      return 'continue';
    }
    if (key.ctrl && key.name === 'r') {
      await this.engine.redo();
      this.setStatus('Redid action.');
      return 'continue';
    }
    if (seq === 'a') {
      this.openAppendPrompt();
      return 'continue';
    }
    if (seq === 'R') {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (seq === 'L') {
      this.ui.showLater = false;
      this.ui.searchQuery = '';
      this.setStatus('Closed Later list.');
      return 'continue';
    }

    return this.handleLaterDrawerKey(key);
  }

  private async handleAgendaKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';

    if (seq === 'q') {
      return this.requestQuit();
    }
    if (seq === '?') {
      this.ui.showHelp = true;
      return 'continue';
    }
    if (seq === '1') {
      await this.switchToPhase('dump');
      return 'continue';
    }
    if (seq === '2') {
      await this.switchToPhase('triage');
      return 'continue';
    }
    if (key.name === 'escape' && this.ui.searchQuery.length > 0) {
      this.ui.searchQuery = '';
      this.setStatus('Search cleared.');
      return 'continue';
    }
    if (seq === 'u' && !key.ctrl) {
      await this.engine.undo();
      this.setStatus('Undid last action.');
      return 'continue';
    }
    if (key.ctrl && key.name === 'r') {
      await this.engine.redo();
      this.setStatus('Redid action.');
      return 'continue';
    }
    if (seq === 'a') {
      this.openAppendPrompt();
      return 'continue';
    }
    if (seq === '/') {
      this.ui.inputMode = { kind: 'search', buffer: '' };
      return 'continue';
    }
    if (seq === 'n' && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(1, false);
      return 'continue';
    }
    if (seq === 'N' && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(-1, false);
      return 'continue';
    }
    if (seq === 'R') {
      await this.reloadWorkspace();
      return 'continue';
    }
    if (seq === 'L') {
      this.ui.showLater = true;
      this.ui.searchQuery = '';
      this.setStatus('Opened Later list.');
      return 'continue';
    }
    if (seq === 'i') {
      this.ui.showInspector = !this.ui.showInspector;
      this.setStatus(this.ui.showInspector ? 'Opened task inspector.' : 'Closed task inspector.');
      return 'continue';
    }

    const slots = this.getTimeline();
    const selected = slots[this.ui.selectedIndex];

    if (seq === 'j' || key.name === 'down') {
      if (slots.length > 0) {
        this.ui.selectedIndex = Math.min(slots.length - 1, this.ui.selectedIndex + 1);
      }
      return 'continue';
    }
    if (seq === 'k' || key.name === 'up') {
      if (slots.length > 0) {
        this.ui.selectedIndex = Math.max(0, this.ui.selectedIndex - 1);
      }
      return 'continue';
    }
    if (key.ctrl && key.name === 'd') {
      if (slots.length > 0) {
        this.ui.selectedIndex = Math.min(slots.length - 1, this.ui.selectedIndex + HALF_PAGE_STEP);
      }
      return 'continue';
    }
    if (key.ctrl && key.name === 'u') {
      if (slots.length > 0) {
        this.ui.selectedIndex = Math.max(0, this.ui.selectedIndex - HALF_PAGE_STEP);
      }
      return 'continue';
    }
    if (seq === 'g') {
      this.ui.selectedIndex = 0;
      return 'continue';
    }
    if (seq === 'G') {
      this.ui.selectedIndex = Math.max(0, slots.length - 1);
      return 'continue';
    }

    if (!selected) {
      return 'continue';
    }

    // Ghost slot actions
    if (selected.kind === 'ghost') {
      if (seq === 'm' || key.name === 'return' || key.name === 'enter') {
        this.ui.inputMode = { kind: 'materialize', ghost: selected, buffer: '' };
      } else if (seq === 'J' || seq === 'K' || seq === '+' || seq === '-' || seq === 's' || seq === 'x') {
        this.setStatus('Ghost slot is ephemeral — press m or Enter to materialize it.');
      }
      return 'continue';
    }

    // Concrete TaskSlot actions
    return this.handleTaskSlotKey(key, selected);
  }

  private async handleTaskSlotKey(
    key: KeyEvent,
    selected: TaskSlot,
  ): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';
    const task = selected.task;

    if (seq === '+' || seq === '=' || seq === ']') {
      await this.engine.stepTaskDuration(task.id, 'up');
      const updated = this.engine.state.tasks[task.id]!;
      this.setStatus(`Duration of "${updated.title}" → ${updated.duration}m.`);
      return 'continue';
    }

    if (seq === '-' || seq === '[') {
      await this.engine.stepTaskDuration(task.id, 'down');
      const updated = this.engine.state.tasks[task.id]!;
      this.setStatus(`Duration of "${updated.title}" → ${updated.duration}m.`);
      return 'continue';
    }

    if (seq === 'x' || seq === ' ') {
      await this.engine.setStatus(task.id, 'done');
      this.setStatus(`Marked "${task.title}" done.`);
      return 'continue';
    }

    if (seq === 'd' && !key.ctrl) {
      await this.engine.deferNowToLater(task.id);
      this.setStatus(`Deferred "${task.title}" to Later.`);
      return 'continue';
    }

    if (seq === 'S') {
      this.ui.inputMode = {
        kind: 'anchor',
        taskId: task.id,
        taskTitle: task.title,
        buffer: formatHHMM(selected.start),
        referenceDate: selected.start,
      };
      return 'continue';
    }

    if (seq === 's') {
      if (task.anchored) {
        await this.engine.setAnchored(task.id, false);
        this.setStatus(`Unanchored "${task.title}" back to Liquid.`);
      } else {
        await this.engine.anchorAtCurrentPosition(task.id, this.getNow());
        this.setStatus(`Anchored "${task.title}" as Stone at ${formatHHMM(selected.start)}.`);
      }
      return 'continue';
    }

    if (seq === 'r') {
      this.ui.inputMode = {
        kind: 'rename',
        taskId: task.id,
        buffer: task.title,
      };
      return 'continue';
    }

    if (seq === 'o' || key.name === 'return' || key.name === 'enter') {
      await this.openTaskInEditor(task.id);
      return 'continue';
    }

    if (seq === 'J' || seq === 'K') {
      if (task.anchored) {
        this.setStatus('Stones are ordered chronologically by due time (press S to reschedule or s to unanchor).');
        return 'continue';
      }
      await this.reorderLiquidRelative(task.id, seq === 'J' ? 1 : -1);
      return 'continue';
    }

    return 'continue';
  }

  private async reloadWorkspace(): Promise<void> {
    const { warnings } = await this.engine.reload();
    this.getTimeline();
    if (warnings.length > 0) {
      this.setStatus(`Reloaded from disk (${warnings.length} skipped file(s)).`, 'error');
    } else {
      const count = Object.keys(this.engine.state.tasks).length;
      this.setStatus(`Reloaded ${count} task(s) from disk.`);
    }
  }

  private async reorderLiquidRelative(taskId: string, delta: -1 | 1): Promise<void> {
    const state: EngineState = this.engine.state;
    const liquidOrderIndices: number[] = [];
    for (let i = 0; i < state.nowOrder.length; i++) {
      const id = state.nowOrder[i]!;
      const t = state.tasks[id];
      if (t && t.status === 'todo' && !t.anchored) {
        liquidOrderIndices.push(i);
      }
    }

    const currentPosInLiquids = liquidOrderIndices.findIndex(
      (idx) => state.nowOrder[idx] === taskId,
    );
    if (currentPosInLiquids === -1) {
      return;
    }

    const targetPosInLiquids = currentPosInLiquids + delta;
    if (targetPosInLiquids < 0 || targetPosInLiquids >= liquidOrderIndices.length) {
      return;
    }

    const targetNowIndex = liquidOrderIndices[targetPosInLiquids]!;
    await this.engine.reorderNow(taskId, targetNowIndex);

    // Follow the moved task in the recomputed timeline
    const nextSlots = this.getTimeline();
    const newSlotIdx = nextSlots.findIndex((s) => s.kind === 'task' && s.task.id === taskId);
    if (newSlotIdx !== -1) {
      this.ui.selectedIndex = newSlotIdx;
    }
    this.setStatus(`Moved "${state.tasks[taskId]?.title ?? taskId}" ${delta > 0 ? 'down' : 'up'}.`);
  }

  private async handleLaterDrawerKey(key: KeyEvent): Promise<'continue' | 'quit'> {
    const seq = key.sequence ?? '';
    const laterIds = getActiveLaterTaskIds(this.engine.state);
    clampUiSelection(this.ui, this.engine.state, this.getTimeline());

    if (key.name === 'escape') {
      if (this.ui.searchQuery.length > 0) {
        this.ui.searchQuery = '';
        this.setStatus('Search cleared.');
        return 'continue';
      }
      this.ui.showLater = false;
      this.setStatus('Closed Later list.');
      return 'continue';
    }

    if (seq === '/') {
      this.ui.inputMode = { kind: 'search', buffer: '' };
      return 'continue';
    }
    if (seq === 'n' && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(1, false);
      return 'continue';
    }
    if (seq === 'N' && this.ui.searchQuery.length > 0) {
      this.jumpToSearchMatch(-1, false);
      return 'continue';
    }

    if (seq === 'j' || key.name === 'down') {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.min(laterIds.length - 1, this.ui.laterSelectedIndex + 1);
      }
      return 'continue';
    }

    if (seq === 'k' || key.name === 'up') {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.max(0, this.ui.laterSelectedIndex - 1);
      }
      return 'continue';
    }

    if (key.ctrl && key.name === 'd') {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.min(
          laterIds.length - 1,
          this.ui.laterSelectedIndex + HALF_PAGE_STEP,
        );
      }
      return 'continue';
    }

    if (key.ctrl && key.name === 'u') {
      if (laterIds.length > 0) {
        this.ui.laterSelectedIndex = Math.max(0, this.ui.laterSelectedIndex - HALF_PAGE_STEP);
      }
      return 'continue';
    }

    if (seq === 'g') {
      this.ui.laterSelectedIndex = 0;
      return 'continue';
    }

    if (seq === 'G') {
      this.ui.laterSelectedIndex = Math.max(0, laterIds.length - 1);
      return 'continue';
    }

    const selectedId = laterIds[this.ui.laterSelectedIndex];
    if (!selectedId) {
      return 'continue';
    }

    if (seq === 'l' || key.name === 'return' || key.name === 'enter') {
      const title = this.engine.state.tasks[selectedId]?.title ?? selectedId;
      await this.engine.promoteLaterToNow(selectedId);
      this.setStatus(`Promoted "${title}" to Now.`);
      return 'continue';
    }

    if (seq === 'x' || seq === ' ') {
      const title = this.engine.state.tasks[selectedId]?.title ?? selectedId;
      await this.engine.setStatus(selectedId, 'done');
      this.setStatus(`Marked "${title}" done.`);
      return 'continue';
    }

    if (seq === 'r') {
      const title = this.engine.state.tasks[selectedId]?.title ?? '';
      this.ui.inputMode = { kind: 'rename', taskId: selectedId, buffer: title };
      return 'continue';
    }

    if (seq === 'o') {
      await this.openTaskInEditor(selectedId);
      return 'continue';
    }

    return 'continue';
  }
}
