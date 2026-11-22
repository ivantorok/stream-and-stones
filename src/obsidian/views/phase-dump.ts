import { deleteLastWord } from '../../core/index.js';
import type { DomElement, DomKeyboardEvent } from '../types.js';
import type { ObsidianViewSnapshot } from '../view-model.js';
import {
  clearElement,
  getAltPhaseShortcut,
  type RendererHost,
} from './dom-utils.js';

export function renderDumpPhase(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): { section: DomElement; input: DomElement } {
  const section = host.el('div', 'sns-dump-section', undefined, { 'data-role': 'dump-view' });
  const stage = host.el('div', 'sns-dump-stage', undefined, { 'data-role': 'dump-stage' });

  const promptRow = host.el(
    'div',
    `sns-dump-prompt${host.dumpNormalMode ? ' is-normal' : ''}`,
    undefined,
    {
      'data-role': 'dump-prompt',
      'data-dump-mode': host.dumpNormalMode ? 'normal' : 'insert',
    },
  );
  host.dom.dumpPromptEl = promptRow;

  const input = host.el('input', 'sns-dump-input', undefined, {
    'data-role': 'dump-input',
    'data-focus-key': 'dump',
    enterkeyhint: 'send',
  });
  input.type = 'text';
  input.placeholder = 'Write a thought…';
  input.value = host.dumpDraft;

  const submit = (): void => {
    const value = input.value ?? '';
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return;
    }
    const isDone = trimmed.toLowerCase() === 'done';
    host.dumpDraft = '';
    host.dumpNormalMode = false;
    input.value = '';
    host.pendingFocusTarget = isDone ? 'root' : 'dump';
    host.runAsync(() => host.viewModel.submitDumpLine(value));
  };

  input.addEventListener('focus', () => {
    host.pendingFocusTarget = null;
    if (host.dumpNormalMode && !host.disposed) {
      host.setDumpNormalMode(false, host.viewModel.getSnapshot());
    }
  });
  input.addEventListener('input', () => {
    host.pendingFocusTarget = null;
    host.dumpDraft = input.value ?? '';
  });
  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (ev.key === 'Tab' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      ev.stopPropagation();
      host.cyclePhase('dump', ev.shiftKey ? -1 : 1);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      submit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      host.setDumpNormalMode(true, host.viewModel.getSnapshot());
      input.blur?.();
      host.dom.rootEl?.focus?.();
    } else if (ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      ev.stopPropagation();
      host.dumpDraft = '';
      host.dumpNormalMode = false;
      input.value = '';
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.finishDump());
    } else if (ev.ctrlKey && ev.key.toLowerCase() === 'u') {
      ev.preventDefault();
      ev.stopPropagation();
      host.dumpDraft = '';
      input.value = '';
    } else if (ev.ctrlKey && ev.key.toLowerCase() === 'w') {
      ev.preventDefault();
      ev.stopPropagation();
      host.dumpDraft = deleteLastWord(input.value ?? '');
      input.value = host.dumpDraft;
    }
  });

  promptRow.appendChild(input);
  stage.appendChild(promptRow);

  const metaRow = host.el('div', 'sns-dump-meta');
  const countEl = host.el(
    'span',
    'sns-dump-count',
    snapshot.triageCount === 0 ? '' : `${snapshot.triageCount} queued`,
    { 'data-role': 'dump-queue-count' },
  );
  host.dom.dumpCountEl = countEl;
  metaRow.appendChild(countEl);
  stage.appendChild(metaRow);

  section.addEventListener('click', () => {
    if (!host.disposed && !host.dumpNormalMode && host.doc.activeElement !== input) {
      input.focus?.();
    }
  });

  section.appendChild(stage);
  return { section, input };
}

export function updateDumpPhaseInPlace(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): void {
  const dom = host.dom;
  dom.lastRenderedState = host.viewModel.engine.state;
  if (dom.clockEl) {
    dom.clockEl.textContent = snapshot.nowFormatted;
  }
  if (dom.laterToggleBtnEl) {
    dom.laterToggleBtnEl.textContent =
      snapshot.laterTasks.length > 0 ? `Later ${snapshot.laterTasks.length}` : 'Later';
  }
  if (dom.undoBtnEl) {
    dom.undoBtnEl.disabled = !snapshot.canUndo;
  }
  if (dom.redoBtnEl) {
    dom.redoBtnEl.disabled = !snapshot.canRedo;
    dom.redoBtnEl.classList.toggle('sns-is-hidden', !snapshot.canRedo);
  }
  if (dom.triageTabEl) {
    if (snapshot.triageCount > 0) {
      if (!dom.triageCountBadgeEl) {
        dom.triageCountBadgeEl = host.el('span', 'sns-tab-count', String(snapshot.triageCount));
        dom.triageTabEl.appendChild(dom.triageCountBadgeEl);
      } else {
        dom.triageCountBadgeEl.textContent = String(snapshot.triageCount);
      }
    } else if (dom.triageCountBadgeEl) {
      dom.triageTabEl.removeChild(dom.triageCountBadgeEl);
      dom.triageCountBadgeEl = null;
    }
  }
  if (dom.dumpCountEl) {
    dom.dumpCountEl.textContent =
      snapshot.triageCount === 0 ? '' : `${snapshot.triageCount} queued`;
  }
  if (dom.footerStatusEl) {
    clearElement(dom.footerStatusEl);
    if (snapshot.statusMessage) {
      const toneClass = snapshot.statusTone === 'error' ? 'is-error' : 'is-info';
      dom.footerStatusEl.appendChild(
        host.el('span', `sns-status ${toneClass}`, snapshot.statusMessage, {
          'data-role': 'status',
        }),
      );
    }
  }
  const target = host.pendingFocusTarget;
  host.pendingFocusTarget = null;
  const dumpIsActivelyFocused =
    dom.dumpInputEl !== null &&
    host.doc.activeElement === dom.dumpInputEl &&
    !host.dumpNormalMode;
  if (target === 'dump' && dom.dumpInputEl) {
    dom.dumpInputEl.focus?.();
  } else if (target === 'root' && dom.rootEl && !dumpIsActivelyFocused) {
    dom.rootEl.focus?.();
  }
}
