import {
  buildSubAgendaPreview,
  calculateRollupSummary,
  createTranslator,
  fastSearchVaultIndex,
  findGroupParentCandidates,
  formatActionKeyLabel,
  formatDuration,
  formatDurationBadge,
  fuzzySearchTasks,
  isExternalTask,
  normalizeDuration,
  stepDurationDown,
  stepDurationUp,
  type ControlActionId,
  type FuzzyTaskMatch,
  type GroupParentCandidate,
  type MobileLaterLongPressAction,
  type MobileLaterSwipeAction,
  type TaskNode,
  type TimelineSlot,
  type VaultPathIndexEntry,
  type VaultPathSearchMatch,
} from '../../core/index.js';
import type { DomElement, DomEvent, DomKeyboardEvent, DomPointerEvent } from '../types.js';
import type { ObsidianTaskSlotView, ObsidianViewSnapshot } from '../view-model.js';
import {
  clearElement,
  getAltPhaseShortcut,
  getSwipeToneForAction,
  ghostKey,
  handleInlineInputEditShortcuts,
  isClientXAtScreenEdge,
  isCoarseTouchDevice,
  isTouchEdgeGesture,
  safeReleasePointerCapture,
  safeSetPointerCapture,
  slotKey,
  type RendererHost,
  type ShortcutHint,
} from './dom-utils.js';
import { renderInlineRenameForm } from './phase-agenda.js';

function renderPhaseTab(
  host: RendererHost,
  shortcut: string,
  label: string,
  active: boolean,
  action: string,
  onClick: () => void,
  count?: number,
): { button: DomElement; countEl: DomElement | null } {
  const btn = host.el('button', `sns-tab${active ? ' is-active' : ''}`, undefined, {
    'data-action': action,
  });
  btn.type = 'button';
  btn.title = `${label} (${shortcut})`;
  btn.appendChild(host.el('span', 'sns-tab-key', shortcut));
  btn.appendChild(host.el('span', 'sns-tab-label', label));
  let countEl: DomElement | null = null;
  if (count !== undefined) {
    countEl = host.el('span', 'sns-tab-count', String(count));
    btn.appendChild(countEl);
  }
  btn.addEventListener('click', (ev: DomEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!host.disposed) {
      onClick();
    }
  });
  return { button: btn, countEl };
}

export function renderHeader(host: RendererHost, snapshot: ObsidianViewSnapshot): DomElement {
  const header = host.el('header', 'sns-header');
  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs);
  const tr = createTranslator(undefined, host.viewModel.timeOptions.locale);
  const dumpLabel = tr('phase.dumpShort');
  const triageLabel = tr('phase.triage');
  const agendaLabel = tr('phase.agenda');
  const laterLabel = tr('phase.later');

  const tabs = host.el('nav', 'sns-tabs', undefined, { 'aria-label': 'Workflow phases' });
  tabs.appendChild(
    renderPhaseTab(host, k('phase.dump'), dumpLabel, snapshot.phase === 'dump', 'phase-dump', () => {
      host.switchToPhase('dump');
    }).button,
  );
  const triageTab = renderPhaseTab(
    host,
    k('phase.triage'),
    triageLabel,
    snapshot.phase === 'triage',
    'phase-triage',
    () => {
      host.switchToPhase('triage');
    },
    snapshot.triageCount > 0 ? snapshot.triageCount : undefined,
  );
  host.dom.triageTabEl = triageTab.button;
  host.dom.triageCountBadgeEl = triageTab.countEl;
  tabs.appendChild(triageTab.button);
  tabs.appendChild(
    renderPhaseTab(host, k('phase.agenda'), agendaLabel, snapshot.phase === 'agenda', 'phase-agenda', () => {
      host.switchToPhase('agenda');
    }).button,
  );
  header.appendChild(tabs);

  const toolbar = host.el('div', 'sns-toolbar');

  const laterBtn = host.button(
    snapshot.laterTasks.length > 0 ? `${laterLabel} ${snapshot.laterTasks.length}` : laterLabel,
    `sns-ghost-btn${host.laterDrawerOpen ? ' is-active' : ''}`,
    'toggle-later',
    () => {
      host.toggleLaterDrawer(host.viewModel.getSnapshot());
    },
    { title: `Toggle ${laterLabel} drawer (${k('drawer.later')})` },
  );
  host.dom.laterToggleBtnEl = laterBtn;
  toolbar.appendChild(laterBtn);

  const undoBtn = host.button(
    '↶',
    'sns-ghost-icon',
    'undo',
    () => {
      if (!host.viewModel.getSnapshot().canUndo) {
        return;
      }
      host.clearInlineEditors();
      host.pendingFocusTarget =
        host.dom.lastRenderedPhase === 'dump' &&
        !host.dumpNormalMode &&
        !host.laterDrawerOpen &&
        !host.helpOpen
          ? 'dump'
          : 'root';
      host.runAsync(() => host.viewModel.undo());
    },
    { disabled: !snapshot.canUndo, title: `Undo (${k('history.undo')})` },
  );
  host.dom.undoBtnEl = undoBtn;
  toolbar.appendChild(undoBtn);

  const redoBtn = host.button(
    '↷',
    `sns-ghost-icon${snapshot.canRedo ? '' : ' sns-is-hidden'}`,
    'redo',
    () => {
      if (!host.viewModel.getSnapshot().canRedo) {
        return;
      }
      host.clearInlineEditors();
      host.pendingFocusTarget =
        host.dom.lastRenderedPhase === 'dump' &&
        !host.dumpNormalMode &&
        !host.laterDrawerOpen &&
        !host.helpOpen
          ? 'dump'
          : 'root';
      host.runAsync(() => host.viewModel.redo());
    },
    { disabled: !snapshot.canRedo, title: `Redo (${k('history.redo')})` },
  );
  host.dom.redoBtnEl = redoBtn;
  toolbar.appendChild(redoBtn);

  toolbar.appendChild(
    host.button(
      '↻',
      'sns-ghost-icon',
      'reload',
      () => {
        host.clearInlineEditors();
        host.pendingFocusTarget =
          host.dom.lastRenderedPhase === 'dump' &&
          !host.dumpNormalMode &&
          !host.laterDrawerOpen &&
          !host.helpOpen
            ? 'dump'
            : 'root';
        host.runAsync(() => host.viewModel.reloadFromVault());
      },
      { title: `Sync from Vault (${k('workspace.reload')})` },
    ),
  );

  toolbar.appendChild(
    host.button(
      '?',
      `sns-ghost-icon${host.helpOpen ? ' is-active' : ''}`,
      'toggle-help',
      () => {
        host.toggleHelpOverlay(host.viewModel.getSnapshot());
      },
      { title: `Keyboard shortcuts (${k('overlay.help')})` },
    ),
  );

  const clockEl = host.el('span', 'sns-clock', snapshot.nowFormatted, { 'data-role': 'clock' });
  host.dom.clockEl = clockEl;
  toolbar.appendChild(clockEl);

  header.appendChild(toolbar);
  return header;
}

export function updateHeaderChromeInPlace(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): void {
  const dom = host.dom;
  if (dom.clockEl && dom.clockEl.textContent !== snapshot.nowFormatted) {
    dom.clockEl.textContent = snapshot.nowFormatted;
  }
  if (dom.laterToggleBtnEl) {
    const laterLabel = createTranslator(undefined, host.viewModel.timeOptions.locale)(
      'phase.later',
    );
    const nextLaterText =
      snapshot.laterTasks.length > 0 ? `${laterLabel} ${snapshot.laterTasks.length}` : laterLabel;
    if (dom.laterToggleBtnEl.textContent !== nextLaterText) {
      dom.laterToggleBtnEl.textContent = nextLaterText;
    }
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
      const nextCount = String(snapshot.triageCount);
      if (!dom.triageCountBadgeEl) {
        dom.triageCountBadgeEl = host.el('span', 'sns-tab-count', nextCount);
        dom.triageTabEl.appendChild(dom.triageCountBadgeEl);
      } else if (dom.triageCountBadgeEl.textContent !== nextCount) {
        dom.triageCountBadgeEl.textContent = nextCount;
      }
    } else if (dom.triageCountBadgeEl) {
      dom.triageTabEl.removeChild(dom.triageCountBadgeEl);
      dom.triageCountBadgeEl = null;
    }
  }
}

export function renderQuickAppendBar(host: RendererHost): { bar: DomElement; input: DomElement } {
  const bar = host.el('div', 'sns-quick-append', undefined, { 'data-role': 'append-bar' });
  bar.appendChild(host.el('span', 'sns-prompt-glyph', '+'));

  const input = host.el('input', 'sns-inline-input sns-append-input', undefined, {
    'data-role': 'append-input',
    'data-focus-key': 'append',
  });
  input.type = 'text';
  input.placeholder = host.appendPlaceholder;
  input.setAttribute('placeholder', host.appendPlaceholder);
  input.value = host.appendDraft;

  const suggester = host.el('div', 'sns-fuzzy-suggester', undefined, {
    'data-role': 'fuzzy-suggester',
  });
  suggester.style.display = 'none';

  type QuickAddCandidate =
    | { readonly kind: 'task'; readonly match: FuzzyTaskMatch; readonly score: number }
    | { readonly kind: 'external'; readonly match: VaultPathSearchMatch; readonly score: number };

  let matches: QuickAddCandidate[] = [];
  let itemEls: DomElement[] = [];
  let selectedIdx = 0; // 0 = Create new, 1..k = matches
  let cachedVaultIndex: readonly VaultPathIndexEntry[] | undefined;
  let vaultIndexLoaded = false;

  const updateSelection = (newIdx: number): void => {
    const total = 1 + matches.length;
    selectedIdx = Math.max(0, Math.min(total - 1, newIdx));
    for (let i = 0; i < itemEls.length; i++) {
      const it = itemEls[i]!;
      if (i === selectedIdx) {
        it.classList?.add('is-selected');
      } else {
        it.classList?.remove('is-selected');
      }
    }
  };

  const renderSuggester = (): void => {
    clearElement(suggester);
    itemEls = [];
    const q = (input.value ?? '').trim();
    if (!q) {
      matches = [];
      suggester.style.display = 'none';
      return;
    }
    const subParentId =
      host.appendPlacement.target === 'now-after' ? host.viewModel.activeSubAgendaParentId : null;
    const allTasks = Object.values(host.viewModel.engine.state.tasks);
    const taskMatches = fuzzySearchTasks(allTasks, q, host.viewModel.engine.state, {
      limit: 5,
      excludeIds: subParentId ? [subParentId] : undefined,
    });
    const combined: QuickAddCandidate[] = taskMatches.map((m) => ({
      kind: 'task',
      match: m,
      score: m.score,
    }));

    if (!vaultIndexLoaded) {
      vaultIndexLoaded = true;
      cachedVaultIndex = host.getExternalVaultIndex?.();
    }
    const vaultIndex = cachedVaultIndex;
    if (vaultIndex && vaultIndex.length > 0) {
      const existingExtPaths = new Set<string>();
      for (const t of allTasks) {
        if (t.externalPath) {
          existingExtPaths.add(t.externalPath);
        }
      }
      const extMatches = fastSearchVaultIndex(vaultIndex, q, {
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
    matches = combined.slice(0, 5);

    suggester.style.display = 'flex';

    // Option 0: Create new
    const createItem = host.el(
      'div',
      `sns-fuzzy-item${selectedIdx === 0 ? ' is-selected' : ''}`,
      undefined,
      { 'data-index': '0', 'data-action': 'create-new' },
    );
    createItem.appendChild(host.el('span', 'sns-fuzzy-status', '+'));
    createItem.appendChild(host.el('span', 'sns-fuzzy-title', `Create new: "${q}"`));
    createItem.appendChild(host.el('span', 'sns-fuzzy-badge', 'New'));
    createItem.addEventListener('click', (ev: DomEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      selectedIdx = 0;
      commit();
    });
    itemEls.push(createItem);
    suggester.appendChild(createItem);

    // Option 1..k: Fuzzy matched tasks & external notes
    for (let i = 0; i < matches.length; i++) {
      const candidate = matches[i]!;
      const idx = i + 1;
      const isSelected = selectedIdx === idx;
      if (candidate.kind === 'external') {
        const em = candidate.match;
        const item = host.el(
          'div',
          `sns-fuzzy-item${isSelected ? ' is-selected' : ''}`,
          undefined,
          { 'data-index': String(idx), 'data-external-path': em.path },
        );
        item.appendChild(host.el('span', 'sns-fuzzy-status', '[Note]'));
        item.appendChild(host.el('span', 'sns-fuzzy-title', em.stem));
        item.appendChild(host.el('span', 'sns-fuzzy-badge', em.folder || 'Vault'));
        item.addEventListener('click', (ev: DomEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectedIdx = idx;
          commit();
        });
        itemEls.push(item);
        suggester.appendChild(item);
        continue;
      }

      const m = candidate.match;
      const item = host.el(
        'div',
        `sns-fuzzy-item${isSelected ? ' is-selected' : ''}`,
        undefined,
        { 'data-index': String(idx), 'data-task-id': m.task.id },
      );

      const statusIcon = m.task.status === 'done' ? '✓' : '○';
      const statusClass = `sns-fuzzy-status${m.task.status === 'done' ? ' is-done' : ''}`;
      item.appendChild(host.el('span', statusClass, `[${statusIcon}]`));

      const titleClass = `sns-fuzzy-title${m.task.status === 'done' ? ' is-done' : ''}`;
      item.appendChild(host.el('span', titleClass, m.task.title));

      let queueLabel = m.task.externalPath ? 'Note' : 'Vault';
      let badgeClass = 'sns-fuzzy-badge';
      if (m.inAgenda) {
        queueLabel = 'Agenda';
        badgeClass += ' is-agenda';
      } else if (m.inTriage) {
        queueLabel = 'Triage';
      } else if (m.inLater) {
        queueLabel = 'Later';
      }
      item.appendChild(host.el('span', badgeClass, queueLabel));

      item.addEventListener('click', (ev: DomEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        selectedIdx = idx;
        commit();
      });
      itemEls.push(item);
      suggester.appendChild(item);
    }
  };

  const commit = (): void => {
    const value = input.value ?? '';
    const placement = host.appendPlacement;
    const targetMatch = selectedIdx > 0 ? matches[selectedIdx - 1] : undefined;
    host.appendDraft = '';
    input.value = '';

    if (value.trim().length === 0 && !targetMatch) {
      host.appendOpen = false;
      host.pendingFocusTarget = 'root';
      host.renderSnapshot(host.viewModel.getSnapshot());
      return;
    }
    host.appendOpen = false;
    host.pendingFocusTarget = 'root';

    if (targetMatch) {
      host.runAsync(async () => {
        const readded =
          targetMatch.kind === 'external'
            ? await host.viewModel.addExternalNote(targetMatch.match.path, placement, {
                title: targetMatch.match.stem,
              })
            : await host.viewModel.readdExistingTask(targetMatch.match.task.id, placement);
        if (host.disposed) {
          return;
        }
        if (!readded) {
          host.renderSnapshot(host.viewModel.getSnapshot());
          return;
        }
        const fresh = host.viewModel.getSnapshot();
        if (
          placement.target === 'now-after' &&
          fresh.phase === 'agenda' &&
          !host.laterDrawerOpen &&
          !host.hasOpenInlineEditor()
        ) {
          const insertedIdx = fresh.timeline.findIndex(
            (slot) => slot.kind === 'task' && slot.task.id === readded.id,
          );
          if (insertedIdx !== -1) {
            host.selectSlotAt(insertedIdx, fresh);
          }
        } else if (
          placement.target === 'later-after' &&
          host.laterDrawerOpen &&
          !host.hasOpenInlineEditor()
        ) {
          const insertedIdx = fresh.laterTasks.findIndex((t) => t.id === readded.id);
          if (insertedIdx !== -1) {
            host.selectLaterAt(insertedIdx, fresh);
          }
        }
      });
    } else {
      host.runAsync(async () => {
        const created = await host.viewModel.appendThought(value, placement);
        if (host.disposed) {
          return;
        }
        if (!created) {
          host.renderSnapshot(host.viewModel.getSnapshot());
          return;
        }
        const fresh = host.viewModel.getSnapshot();
        if (
          placement.target === 'now-after' &&
          fresh.phase === 'agenda' &&
          !host.laterDrawerOpen &&
          !host.hasOpenInlineEditor()
        ) {
          const insertedIdx = fresh.timeline.findIndex(
            (slot) => slot.kind === 'task' && slot.task.id === created.id,
          );
          if (insertedIdx !== -1) {
            host.selectSlotAt(insertedIdx, fresh);
          }
        } else if (
          placement.target === 'later-after' &&
          host.laterDrawerOpen &&
          !host.hasOpenInlineEditor()
        ) {
          const insertedIdx = fresh.laterTasks.findIndex((t) => t.id === created.id);
          if (insertedIdx !== -1) {
            host.selectLaterAt(insertedIdx, fresh);
          }
        }
      });
    }
  };

  const cancel = (): void => {
    host.appendOpen = false;
    host.appendDraft = '';
    host.pendingFocusTarget = 'root';
    host.renderSnapshot(host.viewModel.getSnapshot());
  };

  input.addEventListener('input', () => {
    host.appendDraft = input.value ?? '';
    selectedIdx = 0;
    renderSuggester();
  });

  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (ev.key === 'ArrowDown' || (ev.ctrlKey && ev.key === 'n')) {
      ev.preventDefault();
      ev.stopPropagation();
      updateSelection(selectedIdx + 1);
      return;
    }
    if (ev.key === 'ArrowUp' || (ev.ctrlKey && ev.key === 'p')) {
      ev.preventDefault();
      ev.stopPropagation();
      updateSelection(selectedIdx - 1);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      commit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    } else {
      handleInlineInputEditShortcuts(ev, input, (value) => {
        host.appendDraft = value;
        selectedIdx = 0;
        renderSuggester();
      });
    }
  });

  bar.appendChild(input);
  bar.appendChild(
    host.button('Add', 'sns-btn-primary sns-btn-compact', 'triage-append', commit),
  );
  bar.appendChild(host.button('×', 'sns-ghost-icon', 'append-cancel', cancel));

  bar.appendChild(suggester);

  if (host.appendDraft) {
    renderSuggester();
  }

  return { bar, input };
}

export function renderGroupTasksBar(host: RendererHost): { bar: DomElement; input: DomElement } {
  const count = host.groupChildTaskIds.length;
  const bar = host.el('div', 'sns-quick-append sns-group-bar', undefined, {
    'data-role': 'group-bar',
  });
  bar.appendChild(host.el('span', 'sns-prompt-glyph', '↳'));

  const input = host.el('input', 'sns-inline-input sns-append-input', undefined, {
    'data-role': 'group-input',
    'data-focus-key': 'group',
  });
  input.type = 'text';
  const placeholder = `Group ${count} task${count === 1 ? '' : 's'} into existing or new sub-agenda…`;
  input.placeholder = placeholder;
  input.setAttribute('placeholder', placeholder);
  input.value = host.groupDraft;

  const suggester = host.el('div', 'sns-fuzzy-suggester', undefined, {
    'data-role': 'group-suggester',
  });

  type GroupOption =
    | { readonly kind: 'create'; readonly title: string }
    | { readonly kind: 'existing'; readonly candidate: GroupParentCandidate };

  let options: GroupOption[] = [];
  let itemEls: DomElement[] = [];
  let selectedIdx = 0;

  const updateSelection = (newIdx: number): void => {
    if (options.length === 0) {
      selectedIdx = 0;
      return;
    }
    selectedIdx = Math.max(0, Math.min(options.length - 1, newIdx));
    for (let i = 0; i < itemEls.length; i++) {
      const it = itemEls[i]!;
      if (i === selectedIdx) {
        it.classList?.add('is-selected');
      } else {
        it.classList?.remove('is-selected');
      }
    }
  };

  const renderSuggester = (): void => {
    clearElement(suggester);
    itemEls = [];
    const q = (input.value ?? '').trim();
    const { taskMap, linkIndex } = host.getStateLookup();
    const candidates = findGroupParentCandidates(
      host.viewModel.engine.state,
      host.groupChildTaskIds,
      q,
      {
        sourceParentId: host.viewModel.activeSubAgendaParentId,
        limit: 8,
        taskMap,
        linkIndex,
      },
    );
    options = [];
    if (q.length > 0) {
      options.push({ kind: 'create', title: q });
    }
    for (const candidate of candidates) {
      options.push({ kind: 'existing', candidate });
    }

    if (options.length === 0) {
      suggester.style.display = 'none';
      return;
    }

    selectedIdx = Math.max(0, Math.min(selectedIdx, options.length - 1));
    suggester.style.display = 'flex';

    for (let i = 0; i < options.length; i++) {
      const opt = options[i]!;
      const isSelected = i === selectedIdx;
      if (opt.kind === 'create') {
        const createItem = host.el(
          'div',
          `sns-fuzzy-item${isSelected ? ' is-selected' : ''}`,
          undefined,
          { 'data-index': String(i), 'data-action': 'group-create-new' },
        );
        createItem.appendChild(host.el('span', 'sns-fuzzy-status', '+'));
        createItem.appendChild(
          host.el('span', 'sns-fuzzy-title', `Create new sub-agenda: "${opt.title}"`),
        );
        createItem.appendChild(host.el('span', 'sns-fuzzy-badge', 'New'));
        createItem.addEventListener('click', (ev: DomEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectedIdx = i;
          commit();
        });
        itemEls.push(createItem);
        suggester.appendChild(createItem);
        continue;
      }

      const c = opt.candidate;
      const item = host.el(
        'div',
        `sns-fuzzy-item${isSelected ? ' is-selected' : ''}`,
        undefined,
        {
          'data-index': String(i),
          'data-action': 'group-into-existing',
          'data-task-id': c.task.id,
        },
      );
      const statusIcon = c.task.status === 'done' ? '✓' : '○';
      const statusClass = `sns-fuzzy-status${c.task.status === 'done' ? ' is-done' : ''}`;
      item.appendChild(host.el('span', statusClass, `[${statusIcon}]`));
      const titleClass = `sns-fuzzy-title${c.task.status === 'done' ? ' is-done' : ''}`;
      item.appendChild(host.el('span', titleClass, c.task.title));

      let badgeLabel = 'Vault';
      let badgeClass = 'sns-fuzzy-badge';
      if (c.inCurrentAgenda) {
        badgeLabel = 'Here';
        badgeClass += ' is-agenda';
      } else if (c.inAgenda) {
        badgeLabel = 'Agenda';
        badgeClass += ' is-agenda';
      } else if (c.inLater) {
        badgeLabel = 'Later';
      } else if (c.inTriage) {
        badgeLabel = 'Triage';
      }
      item.appendChild(host.el('span', badgeClass, badgeLabel));
      item.addEventListener('click', (ev: DomEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        selectedIdx = i;
        commit();
      });
      itemEls.push(item);
      suggester.appendChild(item);
    }
  };

  const commit = (): void => {
    const value = (input.value ?? '').trim();
    const childIds = [...host.groupChildTaskIds];
    const chosen = options[selectedIdx];
    host.groupDraft = '';
    input.value = '';
    host.groupOpen = false;
    host.groupChildTaskIds = [];
    host.pendingFocusTarget = 'root';

    if (!chosen && value.length === 0) {
      host.renderSnapshot(host.viewModel.getSnapshot());
      return;
    }

    host.runAsync(async () => {
      const res =
        chosen?.kind === 'existing'
          ? await host.viewModel.groupTasksIntoParent(childIds, chosen.candidate.task.id)
          : await host.viewModel.groupTasksIntoNewParent(
              childIds,
              chosen?.kind === 'create' ? chosen.title : value,
            );
      if (host.disposed) {
        return;
      }
      if (!res) {
        host.renderSnapshot(host.viewModel.getSnapshot());
        return;
      }
      const fresh = host.viewModel.getSnapshot();
      if (fresh.phase === 'agenda' && !host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
        const parentIdx = fresh.timeline.findIndex(
          (s) => s.kind === 'task' && s.task.id === res.parentTaskId,
        );
        if (parentIdx !== -1) {
          host.selectSlotAt(parentIdx, fresh);
        }
      }
    });
  };

  const cancel = (): void => {
    host.groupOpen = false;
    host.groupDraft = '';
    host.groupChildTaskIds = [];
    host.pendingFocusTarget = 'root';
    host.renderSnapshot(host.viewModel.getSnapshot());
  };

  input.addEventListener('input', () => {
    host.groupDraft = input.value ?? '';
    selectedIdx = 0;
    renderSuggester();
  });

  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (ev.key === 'ArrowDown' || (ev.ctrlKey && ev.key === 'n')) {
      ev.preventDefault();
      ev.stopPropagation();
      updateSelection(selectedIdx + 1);
      return;
    }
    if (ev.key === 'ArrowUp' || (ev.ctrlKey && ev.key === 'p')) {
      ev.preventDefault();
      ev.stopPropagation();
      updateSelection(selectedIdx - 1);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      commit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    } else {
      handleInlineInputEditShortcuts(ev, input, (value) => {
        host.groupDraft = value;
        selectedIdx = 0;
        renderSuggester();
      });
    }
  });

  bar.appendChild(input);
  bar.appendChild(
    host.button('Group', 'sns-btn-primary sns-btn-compact', 'group-confirm', commit),
  );
  bar.appendChild(host.button('×', 'sns-ghost-icon', 'group-cancel', cancel));
  bar.appendChild(suggester);

  renderSuggester();

  return { bar, input };
}

export function renderSearchBar(host: RendererHost): { bar: DomElement; input: DomElement } {
  const bar = host.el('div', 'sns-search-bar', undefined, { 'data-role': 'search-bar' });
  bar.appendChild(host.el('span', 'sns-prompt-glyph', '/'));

  const input = host.el('input', 'sns-inline-input sns-append-input', undefined, {
    'data-role': 'search-input',
    'data-focus-key': 'search',
  });
  input.type = 'text';
  input.placeholder = 'Jump to task…';
  input.value = host.searchDraft;

  const commit = (): void => {
    const value = (input.value ?? '').trim();
    host.searchOpen = false;
    host.searchDraft = '';
    host.searchQuery = value;
    host.pendingFocusTarget = 'root';
    const fresh = host.viewModel.getSnapshot();
    host.renderSnapshot(fresh);
    if (value.length > 0) {
      host.jumpToSearchMatch(fresh, 1, true);
    }
  };

  const cancel = (): void => {
    host.searchOpen = false;
    host.searchDraft = '';
    host.pendingFocusTarget = 'root';
    host.renderSnapshot(host.viewModel.getSnapshot());
  };

  input.addEventListener('input', () => {
    host.searchDraft = input.value ?? '';
  });
  input.addEventListener('keydown', (ev: DomKeyboardEvent) => {
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase) {
      ev.preventDefault();
      ev.stopPropagation();
      host.switchToPhase(altPhase);
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      commit();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      cancel();
    } else {
      handleInlineInputEditShortcuts(ev, input, (value) => {
        host.searchDraft = value;
      });
    }
  });

  bar.appendChild(input);
  bar.appendChild(host.button('Jump', 'sns-btn-primary sns-btn-compact', 'search-confirm', commit));
  bar.appendChild(host.button('×', 'sns-ghost-icon', 'search-cancel', cancel));

  return { bar, input };
}

function executeLaterGestureAction(
  host: RendererHost,
  task: TaskNode,
  action: MobileLaterSwipeAction | MobileLaterLongPressAction,
  pos?: { x: number; y: number },
): void {
  const resolveFreshTask = (): TaskNode | null => {
    const tasks = host.viewModel.engine.state.tasks;
    return Object.prototype.hasOwnProperty.call(tasks, task.id) ? tasks[task.id]! : null;
  };
  switch (action) {
    case 'promote': {
      if (!resolveFreshTask()) {
        return;
      }
      host.clearInlineEditors();
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.promoteToNow(task.id));
      break;
    }
    case 'remove': {
      if (!resolveFreshTask()) {
        return;
      }
      host.clearInlineEditors();
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.removeFromLater(task.id));
      break;
    }
    case 'done': {
      const liveTask = resolveFreshTask();
      if (!liveTask) {
        return;
      }
      const nextStatus = liveTask.status === 'done' ? 'todo' : 'done';
      host.clearInlineEditors();
      host.pendingFocusTarget = 'root';
      host.runAsync(() => host.viewModel.setTaskStatus(liveTask.id, nextStatus));
      break;
    }
    case 'rename': {
      const liveTask = resolveFreshTask();
      if (liveTask) {
        host.openRenameEditorForTask(liveTask, false);
      }
      break;
    }
    case 'open-sub-agenda': {
      if (resolveFreshTask()) {
        host.openSubAgenda(task.id);
      }
      break;
    }
    case 'quick-add': {
      const fresh = host.viewModel.getSnapshot();
      const idx = fresh.laterTasks.findIndex((t) => t.id === task.id);
      if (idx !== -1) {
        host.laterDrawerOpen = true;
        host.selectLaterAt(idx, fresh);
      }
      host.openAppendEditor(fresh);
      break;
    }
    case 'menu': {
      const liveTask = resolveFreshTask();
      if (liveTask) {
        host.openLaterTaskMenu(liveTask, pos);
      }
      break;
    }
    case 'none':
    default:
      break;
  }
}

export function renderLaterDrawer(
  host: RendererHost,
  laterTasks: readonly TaskNode[],
  focusTargets: Map<string, DomElement>,
): DomElement {
  const drawer = host.el('section', 'sns-later-drawer', undefined, {
    'data-role': 'later-drawer',
  });
  host.dom.laterDrawerEl = drawer;

  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs, ' / ');
  const tr = createTranslator(undefined, host.viewModel.timeOptions.locale);
  const laterLabel = tr('phase.later');
  const head = host.el('div', 'sns-later-header');
  head.appendChild(host.el('span', 'sns-section-label', `${laterLabel} · ${laterTasks.length}`));
  head.appendChild(
    host.button(
      '×',
      'sns-ghost-icon',
      'close-later',
      () => {
        host.toggleLaterDrawer(host.viewModel.getSnapshot());
      },
      { title: `Close ${laterLabel} (${k('drawer.later')} / Esc)` },
    ),
  );
  drawer.appendChild(head);

  if (laterTasks.length === 0) {
    drawer.appendChild(host.el('div', 'sns-empty', 'Nothing deferred.'));
    return drawer;
  }

  const list = host.el('div', 'sns-later-list');
  const needle = host.searchQuery.toLowerCase();
  const needsLinkLookup = laterTasks.some((t) => t.links.length > 0);
  const lookup = needsLinkLookup ? host.getStateLookup() : null;
  const taskMap = lookup?.taskMap ?? null;
  const linkIndex = lookup?.linkIndex;
  for (let i = 0; i < laterTasks.length; i++) {
    const task = laterTasks[i]!;
    const isSelected = i === host.laterSelectedIndex;
    const isRenaming = host.renamingTaskId === task.id;
    const isMatch = needle.length > 0 && task.title.toLowerCase().includes(needle);
    const rowClass = [
      'sns-later-item',
      isSelected ? 'is-selected' : '',
      isRenaming ? 'is-editing' : '',
      isMatch ? 'is-search-match' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const row = host.el('div', rowClass, undefined, {
      'data-task-id': task.id,
      'data-selected': String(isSelected),
      'data-ignore-swipe': 'true',
    });
    host.dom.laterItemEls.push(row);

    let activePointerId: number | null = null;
    let longPressPointerId: number | null = null;
    let activeTouchAllowed = false;
    let startX = 0;
    let startY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let pendingDeltaX = 0;
    let dragLock: 'pending' | 'horizontal' | 'vertical' = 'pending';
    let longPressTriggered = false;
    let horizontalDragCommitted = false;
    let rowConsumed = false;
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let gestureResetTimer: ReturnType<typeof setTimeout> | null = null;

    const clearLongPress = (): void => {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    const clearGestureResetTimer = (): void => {
      if (gestureResetTimer !== null) {
        clearTimeout(gestureResetTimer);
        gestureResetTimer = null;
      }
    };

    const scheduleGestureFlagReset = (): void => {
      clearGestureResetTimer();
      gestureResetTimer = setTimeout(() => {
        gestureResetTimer = null;
        longPressTriggered = false;
        horizontalDragCommitted = false;
      }, 60);
    };

    const cancelSwipeRaf = (): void => {
      if (host.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(host.swipeRafId);
        host.swipeRafId = null;
      }
    };

    host.dom?.cleanupCallbacks?.push(() => {
      clearLongPress();
      clearGestureResetTimer();
      cancelSwipeRaf();
      if (activePointerId !== null) {
        if (dragLock === 'horizontal') {
          safeReleasePointerCapture(row, activePointerId);
        }
        activePointerId = null;
      }
      longPressPointerId = null;
      dragLock = 'pending';
      longPressTriggered = false;
      horizontalDragCommitted = false;
    });

    const applyLaterDragFrame = (dx: number): void => {
      const rightAction = host.mobile.laterSwipeRightAction;
      const leftAction = host.mobile.laterSwipeLeftAction;
      const rightEnabled = rightAction !== 'none';
      const leftEnabled = leftAction !== 'none';
      const visualDx = (dx > 0 && !rightEnabled) || (dx < 0 && !leftEnabled) ? 0 : dx;
      const rightActive = rightEnabled && dx >= host.swipeThresholdPx;
      const leftActive = leftEnabled && dx <= -host.swipeThresholdPx;
      const activeTone = rightActive
        ? getSwipeToneForAction(rightAction)
        : leftActive
          ? getSwipeToneForAction(leftAction)
          : null;
      row.style.transform = visualDx === 0 ? '' : `translate3d(${visualDx}px, 0, 0)`;
      row.classList.toggle('swipe-right-active', rightActive);
      row.classList.toggle('swipe-left-active', leftActive);
      row.classList.toggle('swipe-tone-positive', activeTone === 'positive');
      row.classList.toggle('swipe-tone-destructive', activeTone === 'destructive');
      row.classList.toggle('swipe-tone-accent', activeTone === 'accent');
    };

    row.addEventListener('click', (ev: DomEvent) => {
      if (longPressTriggered || horizontalDragCommitted) {
        ev.stopPropagation?.();
        ev.preventDefault?.();
        return;
      }
      if (!host.disposed && !isRenaming) {
        host.selectLaterAt(i, host.viewModel.getSnapshot());
      }
    });

    if (task.anchored) {
      row.appendChild(host.el('span', 'sns-badge-stone', '◆', { title: tr('badge.stoneTitle') }));
    }

    if (isRenaming) {
      const { form, input } = renderInlineRenameForm(host, task);
      host.dom.activeInlineInputEl = input;
      focusTargets.set('rename', input);
      row.appendChild(form);
    } else {
      const titleBtn = host.el('button', 'sns-slot-title', task.title, {
        'data-action': 'open-task',
        'data-task-id': task.id,
        'data-ignore-swipe': 'true',
      });
      titleBtn.type = 'button';
      const fileDisplay = task.externalPath ?? `${task.id}.md`;
      titleBtn.title = `Open ${fileDisplay} (${k('task.openEdit', 2)})`;
      titleBtn.addEventListener('click', (ev: DomEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (longPressTriggered || horizontalDragCommitted) {
          return;
        }
        const wasSelected = host.laterSelectedIndex === i;
        host.selectLaterAt(i, host.viewModel.getSnapshot());
        if (isCoarseTouchDevice()) {
          if (host.mobile.twoTapTitleOpen && !wasSelected) {
            return;
          }
          if (host.mobile.tapTitleAction === 'open-sub-agenda') {
            host.openSubAgenda(task.id);
          } else if (host.onOpenTask) {
            host.runAsync(async () => host.onOpenTask!(task.id));
          }
          return;
        }
        if (host.mouse.titleClickAction === 'open-sub-agenda') {
          host.openSubAgenda(task.id);
        } else if (host.mouse.titleClickAction === 'open-edit' && host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask!(task.id));
        }
      });
      titleBtn.addEventListener('dblclick', (ev: DomEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (host.disposed || isCoarseTouchDevice() || longPressTriggered || horizontalDragCommitted) {
          return;
        }
        const action = host.mouse.titleDoubleClickAction;
        if (action === 'open-sub-agenda') {
          host.openSubAgenda(task.id);
        } else if (action === 'open-edit' && host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask!(task.id));
        } else if (action === 'rename') {
          host.openRenameEditorForTask(task, false);
        }
      });
      titleBtn.addEventListener('auxclick', (ev: { button?: number } & DomEvent) => {
        if (ev.button !== 1 || host.disposed) {
          return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        const action = host.mouse.middleClickAction;
        if (action === 'open-sub-agenda') {
          host.openSubAgenda(task.id);
        } else if (action === 'open-edit' && host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask!(task.id));
        } else if (action === 'done') {
          host.clearInlineEditors();
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.setTaskStatus(task.id, 'done'));
        }
      });
      row.appendChild(titleBtn);
    }
    let durLabel = formatDurationBadge(task.duration, task.duration, 0);
    if (taskMap && task.links.length > 0) {
      const summary = calculateRollupSummary(task.id, taskMap, linkIndex);
      durLabel = formatDurationBadge(task.duration, summary.rollupMinutes, summary.linkedTodoCount);
    }
    row.appendChild(host.el('span', 'sns-slot-duration', durLabel, { 'data-role': 'later-duration' }));

    const actions = host.el('div', 'sns-later-actions');
    actions.appendChild(
      host.button(
        '−',
        'sns-icon-btn',
        'dur-down',
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationDown(task.duration) !== task.duration) {
            host.pendingFocusTarget = 'root';
          }
          host.runAsync(() => host.viewModel.stepDuration(task.id, 'down'));
        },
        {
          title: `Shorter (${k('task.durationDown')})`,
          extraAttrs: { 'data-task-id': task.id },
        },
      ),
    );
    actions.appendChild(
      host.button(
        '+',
        'sns-icon-btn',
        'dur-up',
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationUp(task.duration) !== task.duration) {
            host.pendingFocusTarget = 'root';
          }
          host.runAsync(() => host.viewModel.stepDuration(task.id, 'up'));
        },
        {
          title: `Longer (${k('task.durationUp')})`,
          extraAttrs: { 'data-task-id': task.id },
        },
      ),
    );
    if (!isExternalTask(task)) {
      actions.appendChild(
        host.button(
          '↳',
          'sns-icon-btn',
          'open-sub-agenda',
          () => host.openSubAgenda(task.id),
          {
            title: `Open as sub-agenda (${k('task.openSubAgenda', 2)})`,
            extraAttrs: { 'data-task-id': task.id },
          },
        ),
      );
    }
    actions.appendChild(
      host.button(
        '→ Now',
        'sns-ghost-btn',
        'promote',
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.promoteToNow(task.id));
        },
        {
          title: `Promote to Now (${k('task.promote', 2)})`,
          extraAttrs: { 'data-task-id': task.id },
        },
      ),
    );
    actions.appendChild(
      host.button(
        '✓',
        'sns-icon-btn',
        'done',
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.setTaskStatus(task.id, 'done'));
        },
        { title: `Done (${k('task.done')})`, extraAttrs: { 'data-task-id': task.id } },
      ),
    );
    actions.appendChild(
      host.button(
        '×',
        'sns-icon-btn',
        'remove-from-later',
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = 'root';
          host.runAsync(() => host.viewModel.removeFromLater(task.id));
        },
        {
          title: `Remove from Later (${k('agenda.remove')})`,
          extraAttrs: { 'data-task-id': task.id },
        },
      ),
    );
    actions.appendChild(
      host.button(
        '···',
        'sns-icon-btn',
        'later-menu',
        (ev) => {
          const mouseEv = ev as { clientX?: number; clientY?: number };
          const pos =
            typeof mouseEv?.clientX === 'number' && typeof mouseEv?.clientY === 'number'
              ? { x: mouseEv.clientX, y: mouseEv.clientY }
              : undefined;
          host.openLaterTaskMenu(task, pos);
        },
        {
          title: 'Task actions menu (…)',
          extraAttrs: { 'data-task-id': task.id },
        },
      ),
    );
    row.appendChild(actions);

    // Touch and pointer gestures on Later rows: long-press + horizontal swipe with scroll & edge protection
    row.addEventListener(
      'touchstart',
      (ev: {
        touches?: ArrayLike<{ clientX: number }>;
        stopPropagation?: () => void;
      }) => {
        if (isRenaming || rowConsumed) {
          activeTouchAllowed = false;
          return;
        }
        const firstTouch = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
        if (firstTouch && isClientXAtScreenEdge(firstTouch.clientX, host.mobile.touchEdgeGuardPx)) {
          activeTouchAllowed = false;
          return;
        }
        activeTouchAllowed = true;
        ev.stopPropagation?.();
      },
    );

    row.addEventListener(
      'touchmove',
      (ev: { stopPropagation?: () => void; preventDefault?: () => void }) => {
        if (!activeTouchAllowed) {
          return;
        }
        ev.stopPropagation?.();
        if (dragLock === 'horizontal') {
          ev.preventDefault?.();
        }
      },
    );

    row.addEventListener('touchend', (ev: { stopPropagation?: () => void }) => {
      if (!activeTouchAllowed) {
        return;
      }
      activeTouchAllowed = false;
      ev.stopPropagation?.();
    });

    row.addEventListener('touchcancel', (ev: { stopPropagation?: () => void }) => {
      if (!activeTouchAllowed) {
        return;
      }
      activeTouchAllowed = false;
      clearLongPress();
      ev.stopPropagation?.();
    });

    row.addEventListener('pointerdown', (ev: DomPointerEvent) => {
      if (isRenaming || rowConsumed || activePointerId !== null || !Number.isFinite(ev.clientX)) {
        return;
      }
      if (ev.button !== undefined && ev.button !== 0) {
        return;
      }
      const target = ev.target as { closest?: (s: string) => unknown } | undefined;
      if (
        target &&
        typeof target.closest === 'function' &&
        (target.closest('.sns-later-actions button') ||
          target.closest('input') ||
          target.closest('form'))
      ) {
        return;
      }
      if (isTouchEdgeGesture(ev, host.mobile.touchEdgeGuardPx)) {
        return;
      }

      ev.stopPropagation?.();
      clearGestureResetTimer();
      activePointerId = ev.pointerId;
      longPressPointerId = null;
      startX = ev.clientX;
      startY = typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : 0;
      lastClientX = startX;
      lastClientY = startY;
      pendingDeltaX = 0;
      dragLock = 'pending';
      longPressTriggered = false;
      horizontalDragCommitted = false;

      clearLongPress();
      if (host.mobile.laterLongPressAction !== 'none') {
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          if (
            activePointerId !== null &&
            dragLock === 'pending' &&
            !host.disposed &&
            !rowConsumed &&
            row.parentElement !== null &&
            row.isConnected !== false &&
            host.mobile.laterLongPressAction !== 'none'
          ) {
            const action = host.mobile.laterLongPressAction;
            longPressTriggered = true;
            longPressPointerId = activePointerId;
            activePointerId = null;
            if (action === 'promote' || action === 'remove' || action === 'done') {
              rowConsumed = true;
            }
            executeLaterGestureAction(host, task, action, { x: lastClientX, y: lastClientY });
          }
        }, 400);
      }
    });

    row.addEventListener('pointermove', (ev: DomPointerEvent) => {
      if (
        activePointerId === null ||
        ev.pointerId !== activePointerId ||
        !Number.isFinite(ev.clientX)
      ) {
        return;
      }
      ev.stopPropagation?.();
      lastClientX = ev.clientX;
      lastClientY =
        typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : lastClientY;
      const dx = ev.clientX - startX;
      const dy =
        (typeof ev.clientY === 'number' && Number.isFinite(ev.clientY) ? ev.clientY : startY) -
        startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (absX > host.mobile.dragStartSlopPx || absY > host.mobile.dragStartSlopPx) {
        clearLongPress();
      }

      if (dragLock === 'pending') {
        const slop = host.mobile.dragStartSlopPx;
        if (absX < slop && absY < slop) {
          return;
        }
        const hasAnySwipeAction =
          host.mobile.laterSwipeRightAction !== 'none' ||
          host.mobile.laterSwipeLeftAction !== 'none';
        if (absY >= absX || !hasAnySwipeAction) {
          dragLock = 'vertical';
          activePointerId = null;
          return;
        }
        dragLock = 'horizontal';
        host.isDraggingCard = true;
        row.classList.add('is-dragging');
        safeSetPointerCapture(row, ev.pointerId);
      }

      if (dragLock === 'horizontal') {
        pendingDeltaX = dx;
        if (typeof globalThis.requestAnimationFrame === 'function') {
          if (host.swipeRafId === null) {
            host.swipeRafId = globalThis.requestAnimationFrame(() => {
              host.swipeRafId = null;
              if (!host.disposed && activePointerId !== null && dragLock === 'horizontal') {
                applyLaterDragFrame(pendingDeltaX);
              }
            });
          }
        } else {
          applyLaterDragFrame(pendingDeltaX);
        }
      }
    });

    const finishLaterDrag = (ev: DomPointerEvent, cancelled: boolean): void => {
      clearLongPress();
      if (longPressPointerId !== null && ev.pointerId === longPressPointerId) {
        longPressPointerId = null;
        scheduleGestureFlagReset();
        return;
      }
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      const wasHorizontal = dragLock === 'horizontal';
      const deltaX =
        cancelled || !wasHorizontal || !Number.isFinite(ev.clientX) ? 0 : ev.clientX - startX;
      const pointerId = activePointerId;
      activePointerId = null;
      dragLock = 'pending';

      if (wasHorizontal) {
        cancelSwipeRaf();
        host.isDraggingCard = false;
        safeReleasePointerCapture(row, pointerId);
        row.classList.remove(
          'is-dragging',
          'swipe-right-active',
          'swipe-left-active',
          'swipe-tone-positive',
          'swipe-tone-destructive',
          'swipe-tone-accent',
        );
        row.style.transform = '';
        horizontalDragCommitted = true;
        scheduleGestureFlagReset();

        const pending = host.deferredSnapshot;
        host.deferredSnapshot = null;

        let committed = false;
        const gesturePos =
          Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)
            ? { x: ev.clientX, y: ev.clientY }
            : undefined;
        if (!cancelled && !rowConsumed) {
          if (deltaX >= host.swipeThresholdPx && host.mobile.laterSwipeRightAction !== 'none') {
            const action = host.mobile.laterSwipeRightAction;
            committed = true;
            if (action === 'promote' || action === 'remove' || action === 'done') {
              rowConsumed = true;
            }
            executeLaterGestureAction(host, task, action, gesturePos);
          } else if (
            deltaX <= -host.swipeThresholdPx &&
            host.mobile.laterSwipeLeftAction !== 'none'
          ) {
            const action = host.mobile.laterSwipeLeftAction;
            committed = true;
            if (action === 'promote' || action === 'remove' || action === 'done') {
              rowConsumed = true;
            }
            executeLaterGestureAction(host, task, action, gesturePos);
          }
        }
        if (!committed && pending && !host.disposed) {
          host.renderSnapshot(pending);
        }
      }
    };

    row.addEventListener('pointerup', (ev: DomPointerEvent) => finishLaterDrag(ev, false));
    row.addEventListener('pointercancel', (ev: DomPointerEvent) => finishLaterDrag(ev, true));
    row.addEventListener('lostpointercapture', (ev: { target?: unknown } & DomPointerEvent) => {
      if (ev.target && ev.target !== row) {
        return;
      }
      finishLaterDrag(ev, true);
    });

    list.appendChild(row);
  }

  drawer.appendChild(list);
  return drawer;
}

function toCoreTaskSlot(slot: ObsidianTaskSlotView): Extract<TimelineSlot, { kind: 'task' }> {
  return {
    kind: 'task',
    task: slot.task,
    start: slot.start,
    end: slot.end,
    durationMinutes: slot.rollupDurationMinutes,
    linkedTodoCount: slot.linkedTodoCount,
    anchored: slot.anchored,
  };
}

function populateTaskInspectorPanel(
  container: DomElement,
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): void {
  clearElement(container);
  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs, ' / ');

  const head = host.el('div', 'sns-inspector-header');
  const closeBtn = host.button(
    '×',
    'sns-ghost-icon',
    'close-inspector',
    () => {
      host.toggleInspector(host.viewModel.getSnapshot());
    },
    { title: `Close inspector (Esc / ${k('task.inspect')})` },
  );

  let titleText = 'Inspector — No task selected';
  const metaLines: Array<{ text: string; role?: string }> = [];

  const appendTaskDetails = (task: TaskNode, agendaSlot?: ObsidianTaskSlotView): void => {
    titleText = `Inspector — ${task.title}`;
    const needsLookup =
      task.links.length > 0 || (agendaSlot !== undefined && Boolean(task.body && task.body.length > 0));
    const lookup = needsLookup ? host.getStateLookup() : null;
    const taskMap = lookup?.taskMap ?? null;
    const linkIndex = lookup?.linkIndex;
    const activeSubParentId =
      agendaSlot !== undefined ? snapshot.activeSubAgendaParentId : null;
    const inspectorExcludeIds = activeSubParentId ? [activeSubParentId] : undefined;
    const summary =
      taskMap && task.links.length > 0
        ? calculateRollupSummary(task.id, taskMap, linkIndex, inspectorExcludeIds)
        : null;
    const ownMinutes = normalizeDuration(task.duration);
    const savedRollup = summary ? summary.rollupMinutes : ownMinutes;
    const childSum = Math.max(0, savedRollup - ownMinutes);
    const stoneInfo = task.anchored && task.due ? ` · Stone due: ${task.due}` : ' · Liquid';
    const doneInfo =
      task.status === 'done'
        ? ` · Done (0m in Agenda; saved ${formatDuration(savedRollup)})`
        : '';
    const fileLabel = task.externalPath
      ? `${task.externalPath} (read-only)`
      : `${task.id}.md`;

    metaLines.push({ text: `File: ${fileLabel}`, role: 'inspector-file' });
    metaLines.push({
      text: `Duration: own ${formatDuration(ownMinutes)} + ${formatDuration(childSum)} children = ${formatDuration(savedRollup)} rollup${stoneInfo}${doneInfo}`,
      role: 'inspector-duration',
    });

    const descendants = summary ? summary.descendants : [];
    if (descendants.length > 0 && taskMap) {
      const childTitles = descendants
        .slice(0, 4)
        .map((id) => {
          const child = taskMap.get(id);
          return child ? `${child.title} (${formatDuration(normalizeDuration(child.duration))})` : id;
        })
        .join(', ');
      const more = descendants.length > 4 ? ` +${descendants.length - 4} more` : '';
      metaLines.push({
        text: `Linked todo subtasks (${descendants.length}): ${childTitles}${more}`,
        role: 'inspector-links',
      });
    } else {
      metaLines.push({ text: 'Linked todo subtasks: none', role: 'inspector-links' });
    }

    if (agendaSlot && taskMap) {
      const preview = buildSubAgendaPreview(toCoreTaskSlot(agendaSlot), taskMap, {
        timeOptions: host.viewModel.timeOptions,
        hideDone: snapshot.hideDone,
        linkIndex,
        excludeIds: inspectorExcludeIds,
      });
      if (preview) {
        const shown = preview.items
          .map((item) => {
            const doneMark = item.isDone ? '✓ ' : '';
            return `${item.startFormatted} ${doneMark}${item.title} (${item.durationFormatted})`;
          })
          .join(' · ');
        const more = preview.hiddenMoreCount > 0 ? ` +${preview.hiddenMoreCount} more` : '';
        metaLines.push({
          text: `Sub-Agenda preview: ${shown}${more}`,
          role: 'sub-agenda-preview',
        });
      }
    }
  };

  if (host.laterDrawerOpen) {
    const rawLaterIdx = Number.isFinite(host.laterSelectedIndex)
      ? Math.trunc(host.laterSelectedIndex)
      : 0;
    const clampedLaterIdx =
      snapshot.laterTasks.length > 0
        ? Math.max(0, Math.min(snapshot.laterTasks.length - 1, rawLaterIdx))
        : -1;
    const task = clampedLaterIdx >= 0 ? snapshot.laterTasks[clampedLaterIdx] : undefined;
    if (task) {
      appendTaskDetails(task);
    } else {
      metaLines.push({ text: 'No deferred task selected.' });
    }
  } else if (snapshot.phase === 'triage') {
    if (snapshot.triageCard) {
      appendTaskDetails(snapshot.triageCard);
    } else {
      metaLines.push({ text: 'Triage queue is clear.' });
    }
  } else if (snapshot.phase === 'agenda') {
    let slot =
      host.materializingGhostKey !== null
        ? snapshot.timeline.find(
            (s) => s.kind === 'ghost' && ghostKey(s.ghost) === host.materializingGhostKey,
          )
        : host.selectedSlotKey
          ? snapshot.timeline.find((s) => slotKey(s) === host.selectedSlotKey)
          : undefined;
    if (!slot && host.materializingGhostKey !== null) {
      titleText = 'Inspector — Ephemeral Ghost Slot (closed)';
      metaLines.push({
        text: 'Window: closed · Gap absorbed by advancing time.',
        role: 'inspector-ghost-window',
      });
      metaLines.push({
        text: 'Press Enter to add task or Escape to cancel.',
      });
    } else {
      if (!slot && snapshot.timeline.length > 0) {
        const rawIdx = Number.isFinite(host.selectedIndex) ? Math.trunc(host.selectedIndex) : 0;
        const clampedIdx = Math.max(0, Math.min(snapshot.timeline.length - 1, rawIdx));
        slot = snapshot.timeline[clampedIdx];
      }
      if (!slot) {
        metaLines.push({ text: 'No Agenda slot selected.' });
      } else if (slot.kind === 'ghost') {
        titleText = `Inspector — Ephemeral Ghost Slot (${formatDuration(slot.durationMinutes)})`;
        metaLines.push({
          text: `Window: ${slot.startFormatted} – ${slot.endFormatted} · Precedes stone: ${slot.ghost.beforeStoneTaskId}`,
          role: 'inspector-ghost-window',
        });
        metaLines.push({
          text: `Press ${k('ghost.materialize', 2)} to materialize into a flat .md task file.`,
        });
      } else {
        appendTaskDetails(slot.task, slot);
      }
    }
  }

  head.appendChild(
    host.el('span', 'sns-inspector-title', titleText, { 'data-role': 'inspector-title' }),
  );
  head.appendChild(closeBtn);
  container.appendChild(head);

  const meta = host.el('div', 'sns-inspector-meta');
  for (const line of metaLines) {
    meta.appendChild(
      host.el(
        'div',
        line.role === 'sub-agenda-preview'
          ? 'sns-inspector-line sns-inspector-preview'
          : 'sns-inspector-line',
        line.text,
        line.role ? { 'data-role': line.role } : undefined,
      ),
    );
  }
  container.appendChild(meta);
}

/**
 * Renders the read-only Task Inspector panel (mirroring TUI `i` Inspector + `Sub-Agenda preview:`).
 * Zero disk writes, zero timeline mutation, and zero cost when closed.
 */
export function renderTaskInspectorPanel(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): DomElement {
  const panel = host.el('section', 'sns-inspector', undefined, {
    'data-role': 'task-inspector',
    'data-ignore-swipe': 'true',
  });
  host.dom.inspectorEl = panel;
  populateTaskInspectorPanel(panel, host, snapshot);
  return panel;
}

/**
 * Updates the mounted Task Inspector panel in place (used by selection and minute-tick fast paths
 * so `.sns-body` DOM and scroll position stay completely untouched).
 */
export function updateTaskInspectorInPlace(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): void {
  if (!host.inspectorOpen || !host.dom.inspectorEl) {
    return;
  }
  populateTaskInspectorPanel(host.dom.inspectorEl, host, snapshot);
}

export function getContextualHints(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): readonly ShortcutHint[] {
  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs);
  const navPair = `${k('nav.down')}/${k('nav.up')}`;
  const movePair = `${k('task.reorderDown')}/${k('task.reorderUp')}`;
  const durPair = `${k('task.durationUp')}/${k('task.durationDown')}`;
  const subOpenKey = k('task.openSubAgenda', 2).split('/').pop() ?? k('task.openSubAgenda');
  const subBackKey = k('subAgenda.back');

  if (host.laterDrawerOpen) {
    return [
      { key: navPair, label: 'nav' },
      { key: k('task.promote'), label: 'now' },
      { key: durPair, label: 'dur' },
      { key: k('task.rename'), label: 'rename' },
      { key: k('task.done'), label: 'done' },
      { key: k('agenda.remove'), label: 'remove' },
      { key: 'Esc', label: 'close' },
    ];
  }
  if (snapshot.phase === 'dump') {
    if (host.dumpNormalMode) {
      return [
        { key: 'i', label: 'type' },
        { key: k('phase.triage'), label: 'triage' },
        { key: k('phase.agenda'), label: 'agenda' },
        { key: k('phase.next'), label: 'next' },
        { key: k('overlay.help'), label: 'keys' },
      ];
    }
    return [
      { key: 'Enter', label: 'capture' },
      { key: 'Esc', label: `normal (${k('phase.triage')}/${k('phase.agenda')})` },
      { key: k('phase.next'), label: 'phase' },
      { key: 'Alt+1-3', label: 'jump' },
    ];
  }
  if (snapshot.phase === 'triage') {
    return [
      { key: k('triage.later'), label: 'later' },
      { key: k('triage.now'), label: 'now' },
      { key: durPair, label: 'dur' },
      { key: k('task.done'), label: 'done' },
      { key: k('triage.acceptAll'), label: 'all' },
      { key: k('task.rename'), label: 'rename' },
      { key: k('history.undo'), label: 'undo' },
    ];
  }
  if (snapshot.pendingTriagePrompt && !snapshot.activeSubAgendaParentId) {
    return [
      { key: 'r', label: 'replace' },
      { key: 'n', label: 'no export' },
      { key: 'a/Enter', label: 'append' },
      { key: k('history.undo'), label: 'undo' },
    ];
  }
  if (snapshot.selectedTaskIds.length > 0) {
    return snapshot.activeSubAgendaParentId
      ? [
          { key: k('task.group'), label: 'group' },
          { key: k('task.elevate'), label: 'elevate' },
          { key: k('task.elevateToRoot'), label: 'root top' },
          { key: k('agenda.toggleSelect'), label: 'mark' },
          { key: 'Esc', label: 'clear' },
        ]
      : [
          { key: k('task.group'), label: 'group' },
          { key: k('agenda.toggleSelect'), label: 'mark' },
          { key: 'Esc', label: 'clear' },
        ];
  }
  if (snapshot.arrangeMode) {
    return snapshot.activeSubAgendaParentId
      ? [
          { key: navPair, label: 'nav' },
          { key: '→', label: 'nest above' },
          { key: '←', label: 'elevate' },
          { key: k('agenda.toggleSelect'), label: 'mark' },
          { key: k('task.group'), label: 'group' },
          { key: 'Esc', label: 'done' },
        ]
      : [
          { key: navPair, label: 'nav' },
          { key: '→', label: 'nest above' },
          { key: k('agenda.toggleSelect'), label: 'mark' },
          { key: k('task.group'), label: 'group' },
          { key: k('task.elevate'), label: 'ungroup' },
          { key: 'Esc', label: 'done' },
        ];
  }
  const selected = snapshot.timeline[host.selectedIndex];
  if (host.searchQuery) {
    return [
      { key: `${k('view.searchNext')}/${k('view.searchPrev')}`, label: 'match' },
      { key: 'Esc', label: 'clear' },
      {
        key: selected?.kind === 'ghost' ? k('ghost.materialize') : k('task.openEdit'),
        label: selected?.kind === 'ghost' ? 'fill' : 'open',
      },
    ];
  }
  if (selected?.kind === 'ghost') {
    return [
      { key: k('ghost.materialize', 2).split('/').pop() ?? 'Enter', label: 'fill gap' },
      { key: navPair, label: 'nav' },
      { key: k('view.search'), label: 'find' },
      { key: k('overlay.help'), label: 'keys' },
    ];
  }
  const doneHintLabel =
    selected?.kind === 'task' && selected.task.status === 'done' ? 'todo' : 'done';
  if (selected?.kind === 'task' && selected.anchored) {
    return snapshot.activeSubAgendaParentId
      ? [
          { key: navPair, label: 'nav' },
          { key: durPair, label: 'dur' },
          { key: k('task.setStoneTime'), label: 'time' },
          { key: subBackKey, label: 'back' },
          { key: k('task.done'), label: doneHintLabel },
          { key: k('overlay.help'), label: 'keys' },
        ]
      : [
          { key: navPair, label: 'nav' },
          { key: durPair, label: 'dur' },
          { key: k('task.setStoneTime'), label: 'time' },
          { key: k('task.toggleStone'), label: 'liquid' },
          { key: k('task.done'), label: doneHintLabel },
          { key: k('overlay.help'), label: 'keys' },
        ];
  }
  return snapshot.activeSubAgendaParentId
    ? [
        { key: navPair, label: 'nav' },
        { key: movePair, label: 'move' },
        { key: k('task.quickAdd'), label: 'sub' },
        { key: subOpenKey, label: 'open sub' },
        { key: subBackKey, label: 'back' },
        { key: k('task.done'), label: doneHintLabel },
        { key: k('overlay.help'), label: 'keys' },
      ]
    : [
        { key: navPair, label: 'nav' },
        { key: movePair, label: 'move' },
        { key: k('task.quickAdd'), label: 'add' },
        { key: durPair, label: 'dur' },
        { key: k('task.toggleStone'), label: 'stone' },
        { key: k('task.done'), label: doneHintLabel },
        { key: k('overlay.help'), label: 'keys' },
      ];
}

export function refreshKeyhintsInPlace(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): void {
  if (!host.dom.keyhintsEl) {
    return;
  }
  clearElement(host.dom.keyhintsEl);
  for (const item of getContextualHints(host, snapshot)) {
    const pair = host.el('span', 'sns-keyhint');
    pair.appendChild(host.el('kbd', 'sns-kbd', item.key));
    pair.appendChild(host.el('span', undefined, item.label));
    host.dom.keyhintsEl.appendChild(pair);
  }
}

const STATUS_MD_LINK_RE =
  /"([^"\n]+\.md)"|(→\s+)([^\n"'<>]+?\.md)|(\(\s*snapshot saved to\s+)([^\n"'<>()]+?\.md)(?=\))|([^\s"'()<>]+\.md)/gi;

export function renderStatusElement(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): DomElement | null {
  if (!snapshot.statusMessage) {
    return null;
  }
  const toneClass = snapshot.statusTone === 'error' ? 'is-error' : 'is-info';
  const message = snapshot.statusMessage;
  if (!host.onOpenFile) {
    return host.el('span', `sns-status ${toneClass}`, message, {
      'data-role': 'status',
    });
  }

  const matches: Array<{ start: number; end: number; path: string; quoted: boolean }> = [];
  STATUS_MD_LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STATUS_MD_LINK_RE.exec(message)) !== null) {
    const quotedPath = match[1];
    if (quotedPath !== undefined) {
      if (quotedPath) {
        matches.push({
          start: match.index,
          end: match.index + match[0].length,
          path: quotedPath,
          quoted: true,
        });
      }
      continue;
    }
    const arrowPrefix = match[2];
    const arrowPath = match[3];
    if (arrowPrefix !== undefined && arrowPath !== undefined) {
      matches.push({
        start: match.index + arrowPrefix.length,
        end: match.index + match[0].length,
        path: arrowPath,
        quoted: false,
      });
      continue;
    }
    const snapshotPrefix = match[4];
    const snapshotPath = match[5];
    if (snapshotPrefix !== undefined && snapshotPath !== undefined) {
      matches.push({
        start: match.index + snapshotPrefix.length,
        end: match.index + match[0].length,
        path: snapshotPath,
        quoted: false,
      });
      continue;
    }
    const barePath = match[6];
    if (barePath) {
      matches.push({
        start: match.index,
        end: match.index + match[0].length,
        path: barePath,
        quoted: false,
      });
    }
  }

  if (matches.length === 0) {
    return host.el('span', `sns-status ${toneClass}`, message, {
      'data-role': 'status',
    });
  }

  const statusEl = host.el('span', `sns-status ${toneClass}`, undefined, {
    'data-role': 'status',
  });
  let cursor = 0;
  for (const item of matches) {
    if (item.start > cursor) {
      statusEl.appendChild(host.el('span', '', message.slice(cursor, item.start)));
    }
    if (item.quoted) {
      statusEl.appendChild(host.el('span', '', '"'));
    }
    const linkBtn = host.el('button', 'sns-status-link', item.path, {
      type: 'button',
      'data-role': 'status-link',
      'data-path': item.path,
      title: `Open ${item.path}`,
    });
    linkBtn.addEventListener('click', (ev) => {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      if (!host.disposed && host.onOpenFile) {
        host.runAsync(async () => host.onOpenFile!(item.path));
      }
    });
    statusEl.appendChild(linkBtn);
    if (item.quoted) {
      statusEl.appendChild(host.el('span', '', '"'));
    }
    cursor = item.end;
  }
  if (cursor < message.length) {
    statusEl.appendChild(host.el('span', '', message.slice(cursor)));
  }
  return statusEl;
}

export function updateFooterStatusInPlace(
  host: RendererHost,
  snapshot: ObsidianViewSnapshot,
): void {
  const dom = host.dom;
  if (!dom.footerStatusEl) {
    return;
  }
  if (
    dom.lastRenderedStatusMessage === snapshot.statusMessage &&
    dom.lastRenderedStatusTone === snapshot.statusTone
  ) {
    return;
  }
  clearElement(dom.footerStatusEl);
  const statusEl = renderStatusElement(host, snapshot);
  if (statusEl) {
    dom.footerStatusEl.appendChild(statusEl);
  }
  dom.lastRenderedStatusMessage = snapshot.statusMessage;
  dom.lastRenderedStatusTone = snapshot.statusTone;
}

export function renderFooter(host: RendererHost, snapshot: ObsidianViewSnapshot): DomElement {
  const footer = host.el('footer', 'sns-footer');

  const statusWrap = host.el('div', 'sns-footer-status');
  host.dom.footerStatusEl = statusWrap;
  const statusEl = renderStatusElement(host, snapshot);
  if (statusEl) {
    statusWrap.appendChild(statusEl);
  }
  footer.appendChild(statusWrap);

  const hints = host.el('div', 'sns-keyhints', undefined, { 'data-role': 'keyhints' });
  host.dom.keyhintsEl = hints;
  refreshKeyhintsInPlace(host, snapshot);
  footer.appendChild(hints);

  return footer;
}

export function renderHelpOverlay(host: RendererHost): DomElement {
  const backdrop = host.el('div', 'sns-help-backdrop', undefined, {
    'data-role': 'help-overlay',
    'data-ignore-swipe': 'true',
  });
  backdrop.addEventListener('click', () => {
    if (!host.disposed) {
      host.toggleHelpOverlay(host.viewModel.getSnapshot());
    }
  });

  const dialog = host.el('div', 'sns-help-dialog', undefined, {
    'data-role': 'help-dialog',
    'data-ignore-swipe': 'true',
  });
  host.dom.helpDialogEl = dialog;
  dialog.addEventListener('click', (ev: DomEvent) => {
    ev.stopPropagation();
  });

  const k = (action: ControlActionId, maxSpecs = 1): string =>
    formatActionKeyLabel(host.keybindings, action, maxSpecs, ' / ');

  const head = host.el('div', 'sns-help-header');
  head.appendChild(host.el('span', 'sns-help-title', 'Keyboard shortcuts'));
  head.appendChild(
    host.button(
      '×',
      'sns-ghost-icon',
      'close-help',
      () => {
        host.toggleHelpOverlay(host.viewModel.getSnapshot());
      },
      { title: `Close (Esc / ${k('overlay.help')})` },
    ),
  );
  dialog.appendChild(head);

  const groups: Array<{ title: string; rows: Array<[string, string]> }> = [
    {
      title: 'Global',
      rows: [
        [`${k('phase.dump')} / ${k('phase.triage')} / ${k('phase.agenda')}`, 'Switch Dump / Triage / Agenda'],
        ['Alt+1/2/3', 'Jump directly (even while typing)'],
        [`${k('phase.next')} / ${k('phase.prev')}`, 'Cycle phase forward / backward'],
        [k('task.quickAdd'), 'Quick-add here (below cursor / next in Triage)'],
        [k('drawer.later'), 'Toggle Later drawer'],
        [`${k('history.undo')} / ${k('history.redo')}`, 'Undo / Redo'],
        [k('workspace.reload'), 'Sync from Vault'],
        [k('overlay.help'), 'Toggle this guide'],
      ],
    },
    {
      title: 'Brain Dump & Triage',
      rows: [
        ['Enter', 'Capture thought (type "done" to finish)'],
        ['Esc', `Exit input → Normal mode (then ${k('phase.triage')}/${k('phase.agenda')}, i to type)`],
        ['Esc Esc', 'Finish Dump → Triage / Agenda'],
        [k('triage.later', 2), 'Triage → Later'],
        [k('triage.now', 2), 'Triage → Now'],
        [`${k('task.durationUp')} / ${k('task.durationDown')} / ${k('task.done')}`, 'Step duration / Mark done'],
        [`${k('triage.acceptAll')} / ${k('task.rename')} / ${k('task.openEdit')}`, 'Accept all / Rename / Open note'],
      ],
    },
    {
      title: 'Agenda',
      rows: [
        [
          `${k('nav.down')}/${k('nav.up')}  ${k('nav.top')}/${k('nav.bottom')} ${k('nav.halfPageDown')}/${k('nav.halfPageUp')}`,
          'Move selection',
        ],
        [`${k('view.search')}  ${k('view.searchNext')} / ${k('view.searchPrev')}`, 'Find task / Next & prev'],
        [`${k('task.reorderDown')} / ${k('task.reorderUp')}`, 'Reorder liquid task'],
        [`${k('task.durationUp')} / ${k('task.durationDown')}`, 'Step duration'],
        [`${k('task.toggleStone')} / ${k('task.setStoneTime')}`, 'Toggle Stone at position / Set time'],
        [`${k('task.rename')} / ${k('task.inspect')} / ${k('task.defer')}`, 'Rename / Inspect / Defer to Later'],
        [`${k('task.done', 2)} / ${k('agenda.clearDone')} / ${k('agenda.remove')}`, 'Toggle done / Clear done / Remove'],
        [`${k('agenda.toggleHideDone')} / ${k('agenda.toggleArrangeMode')}`, 'Hide done / Arrange mode'],
        [
          k('task.openEdit', 2) === k('ghost.materialize', 2)
            ? k('task.openEdit', 2)
            : `${k('task.openEdit')} / ${k('ghost.materialize', 2)}`,
          'Open note / Materialize ghost',
        ],
        [`${k('task.openSubAgenda', 2)}  ${k('subAgenda.back', 2)}`, 'Open task as sub-agenda / Back'],
        [`${k('agenda.toggleSelect')} / ${k('task.group')}`, 'Mark tasks / Group into sub-agenda'],
        [`${k('task.elevate')} / ${k('task.elevateToRoot')}`, 'Elevate up (or ungroup) / Elevate to top of root'],
        [`${k('agenda.export')} / ${k('agenda.loadFile')} / ${k('triage.loadFile')}`, 'Export .md / Load → Agenda / Triage'],
      ],
    },
  ];

  const grid = host.el('div', 'sns-help-grid');
  for (const group of groups) {
    const col = host.el('div', 'sns-help-group');
    col.appendChild(host.el('div', 'sns-section-label', group.title));
    for (const [k, desc] of group.rows) {
      const row = host.el('div', 'sns-help-row');
      row.appendChild(host.el('kbd', 'sns-kbd', k));
      row.appendChild(host.el('span', 'sns-help-desc', desc));
      col.appendChild(row);
    }
    grid.appendChild(col);
  }

  dialog.appendChild(grid);
  backdrop.appendChild(dialog);
  return backdrop;
}
