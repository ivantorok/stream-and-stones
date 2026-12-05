import { createTranslator, matchesControlAction } from '../../core/index.js';
import type { DomElement, DomKeyboardEvent } from '../types.js';
import type { ObsidianViewSnapshot } from '../view-model.js';
import {
  getAltPhaseShortcut,
  handleInlineInputEditShortcuts,
  isPrintableDomKey,
  normalizeDomKeyEvent,
  type RendererHost,
} from './dom-utils.js';
import { refreshKeyhintsInPlace, updateFooterStatusInPlace } from './overlays.js';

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

  const input = host.el('textarea', 'sns-dump-input', undefined, {
    'data-role': 'dump-input',
    'data-focus-key': 'dump',
    enterkeyhint: 'send',
    rows: '1',
  });
  input.placeholder = 'Write a thought…';
  input.value = host.dumpDraft;

  const autoResize = (): void => {
    if (typeof input.style === 'object' && input.style !== null) {
      input.style.height = 'auto';
      if (typeof input.scrollHeight === 'number' && input.scrollHeight > 0) {
        input.style.height = `${input.scrollHeight}px`;
      }
    }
  };
  autoResize();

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
    autoResize();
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
    autoResize();
  });
  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (!isPrintableDomKey(ev)) {
      const normalized = normalizeDomKeyEvent(ev);
      if (matchesControlAction(normalized, host.keybindings, 'phase.prev')) {
        ev.preventDefault();
        ev.stopPropagation();
        host.cyclePhase('dump', -1);
        return;
      }
      if (matchesControlAction(normalized, host.keybindings, 'phase.next')) {
        ev.preventDefault();
        ev.stopPropagation();
        host.cyclePhase('dump', 1);
        return;
      }
    }
    if (ev.key === 'Enter' && !ev.shiftKey) {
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
      autoResize();
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.finishDump());
    } else {
      const handled = handleInlineInputEditShortcuts(ev, input, (value) => {
        host.dumpDraft = value;
      });
      if (handled) {
        autoResize();
      }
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
  if (dom.dumpPromptEl) {
    const prevMode = dom.dumpPromptEl.getAttribute('data-dump-mode');
    const nextMode = host.dumpNormalMode ? 'normal' : 'insert';
    if (prevMode !== nextMode) {
      dom.dumpPromptEl.classList.toggle('is-normal', host.dumpNormalMode);
      dom.dumpPromptEl.setAttribute('data-dump-mode', nextMode);
      refreshKeyhintsInPlace(host, snapshot);
    }
  }
  if (dom.clockEl) {
    dom.clockEl.textContent = snapshot.nowFormatted;
  }
  if (dom.laterToggleBtnEl) {
    const laterLabel = createTranslator(undefined, host.viewModel.timeOptions.locale)('phase.later');
    dom.laterToggleBtnEl.textContent =
      snapshot.laterTasks.length > 0 ? `${laterLabel} ${snapshot.laterTasks.length}` : laterLabel;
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
  if (dom.dumpInputEl && dom.dumpInputEl.value !== host.dumpDraft) {
    dom.dumpInputEl.value = host.dumpDraft;
    if (typeof dom.dumpInputEl.style === 'object' && dom.dumpInputEl.style !== null) {
      dom.dumpInputEl.style.height = 'auto';
      if (typeof dom.dumpInputEl.scrollHeight === 'number' && dom.dumpInputEl.scrollHeight > 0) {
        dom.dumpInputEl.style.height = `${dom.dumpInputEl.scrollHeight}px`;
      }
    }
  }
  updateFooterStatusInPlace(host, snapshot);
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
