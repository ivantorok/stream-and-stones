import { describe, expect, it, vi } from 'vitest';
import {
  AGENDA_HISTORY_FILENAME,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LOCALE,
  DEFAULT_MOBILE_GESTURES,
  DEFAULT_MOUSE_CONTROLS,
  DEFAULT_TIME_ZONE,
  WORKSPACE_META_FILENAME,
  type GhostSlot,
  type TaskNode,
} from '../../src/core/index.js';
import * as obsidianBarrel from '../../src/obsidian/index.js';
import { sortMarkdownFilesForLoadPicker } from '../../src/obsidian/load-file-picker.js';
import {
  formatMobileBenchmarkMarkdown,
  isolateFromObsidianSync,
  runMobileBenchmark,
} from '../../src/obsidian/mobile-benchmark.js';
import {
  computeNextTickDelayMs,
  StreamAndStonesPluginController,
} from '../../src/obsidian/plugin-controller.js';
import { StreamAndStonesViewRenderer } from '../../src/obsidian/renderer.js';
import {
  DEFAULT_OBSIDIAN_SETTINGS,
  MAX_SWIPE_THRESHOLD_PX,
  MAX_TICK_INTERVAL_MS,
  MIN_SWIPE_THRESHOLD_PX,
  MIN_TICK_INTERVAL_MS,
  OBSIDIAN_META_FILENAME,
  STREAM_AND_STONES_VIEW_TYPE,
  sanitizeObsidianSettings,
  type DomElement,
  type DomKeyboardEvent,
  type DomPointerEvent,
  type ObsidianTFile,
} from '../../src/obsidian/types.js';
import {
  isDirectChildInFolder,
  joinVaultPath,
  normalizeVaultFolder,
  ObsidianVaultRepository,
} from '../../src/obsidian/vault-repository.js';
import { VaultSyncController } from '../../src/obsidian/vault-sync.js';
import {
  ObsidianViewModel,
  resolveSwipeDecision,
  type ObsidianGhostSlotView,
  type ObsidianTaskSlotView,
  type PendingTriagePrompt,
} from '../../src/obsidian/view-model.js';
import {
  arePendingTriagePromptsEqual,
  createEmptyDomRefs,
  getAltPhaseShortcut,
  ghostKey,
  handleInlineInputEditShortcuts,
  isClientXAtScreenEdge,
  isCoarseTouchDevice,
  isEditableTarget,
  isPrintableDomKey,
  isTouchEdgeGesture,
  normalizeDomKeyEvent,
  safeReleasePointerCapture,
  safeSetPointerCapture,
  slotKey,
} from '../../src/obsidian/views/dom-utils.js';

describe('Obsidian Units & Modular Primitives', () => {
  describe('Barrel Export Parity (src/obsidian/index.ts)', () => {
    it('re-exports types and settings constants with exact reference identity', () => {
      expect(obsidianBarrel.DEFAULT_OBSIDIAN_SETTINGS).toBe(DEFAULT_OBSIDIAN_SETTINGS);
      expect(obsidianBarrel.MAX_SWIPE_THRESHOLD_PX).toBe(MAX_SWIPE_THRESHOLD_PX);
      expect(obsidianBarrel.MIN_SWIPE_THRESHOLD_PX).toBe(MIN_SWIPE_THRESHOLD_PX);
      expect(obsidianBarrel.MAX_TICK_INTERVAL_MS).toBe(MAX_TICK_INTERVAL_MS);
      expect(obsidianBarrel.MIN_TICK_INTERVAL_MS).toBe(MIN_TICK_INTERVAL_MS);
      expect(obsidianBarrel.OBSIDIAN_META_FILENAME).toBe(OBSIDIAN_META_FILENAME);
      expect(obsidianBarrel.STREAM_AND_STONES_VIEW_TYPE).toBe(STREAM_AND_STONES_VIEW_TYPE);
      expect(obsidianBarrel.sanitizeObsidianSettings).toBe(sanitizeObsidianSettings);
    });

    it('re-exports vault repository and path utilities with exact reference identity', () => {
      expect(obsidianBarrel.isDirectChildInFolder).toBe(isDirectChildInFolder);
      expect(obsidianBarrel.joinVaultPath).toBe(joinVaultPath);
      expect(obsidianBarrel.normalizeVaultFolder).toBe(normalizeVaultFolder);
      expect(obsidianBarrel.ObsidianVaultRepository).toBe(ObsidianVaultRepository);
    });

    it('re-exports view model, swipe decision, and controllers with exact reference identity', () => {
      expect(obsidianBarrel.ObsidianViewModel).toBe(ObsidianViewModel);
      expect(obsidianBarrel.resolveSwipeDecision).toBe(resolveSwipeDecision);
      expect(obsidianBarrel.VaultSyncController).toBe(VaultSyncController);
      expect(obsidianBarrel.StreamAndStonesViewRenderer).toBe(StreamAndStonesViewRenderer);
      expect(obsidianBarrel.StreamAndStonesPluginController).toBe(StreamAndStonesPluginController);
      expect(obsidianBarrel.formatMobileBenchmarkMarkdown).toBe(formatMobileBenchmarkMarkdown);
      expect(obsidianBarrel.runMobileBenchmark).toBe(runMobileBenchmark);
      expect(obsidianBarrel.sortMarkdownFilesForLoadPicker).toBe(sortMarkdownFilesForLoadPicker);
    });
  });

  describe('Settings & Bounds (src/obsidian/types.ts)', () => {
    it('provides valid DEFAULT_OBSIDIAN_SETTINGS matching core defaults', () => {
      expect(DEFAULT_OBSIDIAN_SETTINGS.tasksFolder).toBe('StreamAndStones');
      expect(DEFAULT_OBSIDIAN_SETTINGS.exportFolder).toBe('');
      expect(DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs).toBe(5_000);
      expect(DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx).toBe(DEFAULT_MOBILE_GESTURES.swipeThresholdPx);
      expect(DEFAULT_OBSIDIAN_SETTINGS.defaultDurationMinutes).toBe(DEFAULT_DURATION_MINUTES);
      expect(DEFAULT_OBSIDIAN_SETTINGS.locale).toBe(DEFAULT_LOCALE);
      expect(DEFAULT_OBSIDIAN_SETTINGS.timeZone).toBe(DEFAULT_TIME_ZONE);
      expect(DEFAULT_OBSIDIAN_SETTINGS.keybindings).toEqual(DEFAULT_KEYBINDINGS);
      expect(DEFAULT_OBSIDIAN_SETTINGS.mouse).toEqual(DEFAULT_MOUSE_CONTROLS);
      expect(DEFAULT_OBSIDIAN_SETTINGS.mobile).toEqual(DEFAULT_MOBILE_GESTURES);
    });

    it('sanitizes null, undefined, and non-object inputs to safe defaults', () => {
      const fromNull = sanitizeObsidianSettings(null);
      expect(fromNull.tasksFolder).toBe('StreamAndStones');
      expect(fromNull.exportFolder).toBe('');
      expect(fromNull.tickIntervalMs).toBe(5_000);
      expect(fromNull.swipeThresholdPx).toBe(DEFAULT_MOBILE_GESTURES.swipeThresholdPx);

      const fromString = sanitizeObsidianSettings('invalid string');
      expect(fromString.tasksFolder).toBe('StreamAndStones');
      expect(fromString.locale).toBe('en');
    });

    it('normalizes folder paths and clamps tick intervals & swipe thresholds', () => {
      const sanitized = sanitizeObsidianSettings({
        tasksFolder: '///MyTasks/Subfolder///',
        exportFolder: '  /Exports//  ',
        tickIntervalMs: 50, // below MIN (100)
        swipeThresholdPx: 500, // above MAX (200)
        defaultDurationMinutes: -10, // invalid -> clamped to minimum 1
      });

      expect(sanitized.tasksFolder).toBe('MyTasks/Subfolder');
      expect(sanitized.exportFolder).toBe('Exports');
      expect(sanitized.tickIntervalMs).toBe(MIN_TICK_INTERVAL_MS);
      expect(sanitized.swipeThresholdPx).toBe(MAX_SWIPE_THRESHOLD_PX);
      expect(sanitized.defaultDurationMinutes).toBe(1);

      const dotSanitized = sanitizeObsidianSettings({
        tasksFolder: './StreamAndStones/',
        exportFolder: '.',
      });
      expect(dotSanitized.tasksFolder).toBe('StreamAndStones');
      expect(dotSanitized.exportFolder).toBe('');
    });

    it('merges keybinding overrides cleanly without losing default bindings', () => {
      const sanitized = sanitizeObsidianSettings({
        keybindings: {
          'nav.down': ['j', 'Ctrl+n'],
        },
      });

      expect(sanitized.keybindings['nav.down']).toEqual(['j', 'Ctrl+n']);
      expect(sanitized.keybindings['nav.up']).toEqual(DEFAULT_KEYBINDINGS['nav.up']);
    });
  });

  describe('Vault Path Helpers (src/obsidian/vault-repository.ts)', () => {
    describe('normalizeVaultFolder', () => {
      it('strips leading/trailing slashes, ./, ., backslashes, and trims whitespace', () => {
        expect(normalizeVaultFolder('')).toBe('');
        expect(normalizeVaultFolder('   ')).toBe('');
        expect(normalizeVaultFolder('.')).toBe('');
        expect(normalizeVaultFolder('./')).toBe('');
        expect(normalizeVaultFolder('./StreamAndStones/')).toBe('StreamAndStones');
        expect(normalizeVaultFolder('.\\deep\\nested\\')).toBe('deep/nested');
        expect(normalizeVaultFolder('StreamAndStones')).toBe('StreamAndStones');
        expect(normalizeVaultFolder('/StreamAndStones/')).toBe('StreamAndStones');
        expect(normalizeVaultFolder('///deep/nested/folder///')).toBe('deep/nested/folder');
        expect(normalizeVaultFolder('  /spaced/folder/  ')).toBe('spaced/folder');
      });
    });

    describe('joinVaultPath', () => {
      it('joins folder and filename cleanly, handling empty folders', () => {
        expect(joinVaultPath('', 'task.md')).toBe('task.md');
        expect(joinVaultPath('   ', 'task.md')).toBe('task.md');
        expect(joinVaultPath('StreamAndStones', 'task.md')).toBe('StreamAndStones/task.md');
        expect(joinVaultPath('/StreamAndStones/', 'task.md')).toBe('StreamAndStones/task.md');
        expect(joinVaultPath('deep/sub', 'task.md')).toBe('deep/sub/task.md');
      });
    });

    describe('isDirectChildInFolder', () => {
      it('detects direct root children when folder is empty', () => {
        expect(isDirectChildInFolder('task.md', '')).toBe(true);
        expect(isDirectChildInFolder('/task.md', '')).toBe(true);
        expect(isDirectChildInFolder('subfolder/task.md', '')).toBe(false);
        expect(isDirectChildInFolder('a/b/c.md', '')).toBe(false);
      });

      it('detects direct children in named folders while excluding nested subfolders and prefix overlaps', () => {
        expect(isDirectChildInFolder('Tasks/task.md', 'Tasks')).toBe(true);
        expect(isDirectChildInFolder('/Tasks/task.md', '/Tasks/')).toBe(true);
        expect(isDirectChildInFolder('Tasks/nested/task.md', 'Tasks')).toBe(false);
        expect(isDirectChildInFolder('OtherTasks/task.md', 'Tasks')).toBe(false);
        expect(isDirectChildInFolder('TasksExtra/task.md', 'Tasks')).toBe(false);
        expect(isDirectChildInFolder('Tasks', 'Tasks')).toBe(false);
      });
    });
  });

  describe('Markdown File Picker Sorting (src/obsidian/load-file-picker.ts)', () => {
    function makeFile(
      path: string,
      mtime: number,
      basename?: string,
    ): ObsidianTFile {
      const parts = path.split('/');
      const name = parts[parts.length - 1];
      const base = basename ?? name.replace(/\.md$/, '');
      return {
        path,
        name,
        basename: base,
        extension: 'md',
        stat: { ctime: mtime, mtime, size: 100 },
        vault: {} as any,
        parent: null,
      };
    }

    it('filters out workspace meta and agenda-history files and places agenda-* exports before other notes', () => {
      const files: ObsidianTFile[] = [
        makeFile('regular-task.md', 1000),
        makeFile(WORKSPACE_META_FILENAME, 9999),
        makeFile(AGENDA_HISTORY_FILENAME, 10000),
        makeFile('agenda-2026-11-20.md', 2000),
        makeFile('older-note.md', 500),
        makeFile('Agenda-2026-11-21.md', 3000), // Case-insensitive agenda prefix
      ];

      const sorted = sortMarkdownFilesForLoadPicker(files);
      const paths = sorted.map((f) => f.path);

      expect(paths).not.toContain(WORKSPACE_META_FILENAME);
      expect(paths).not.toContain(AGENDA_HISTORY_FILENAME);
      // Agenda files first, newest mtime first
      expect(paths[0]).toBe('Agenda-2026-11-21.md');
      expect(paths[1]).toBe('agenda-2026-11-20.md');
      // Then non-agenda files, newest mtime first
      expect(paths[2]).toBe('regular-task.md');
      expect(paths[3]).toBe('older-note.md');
    });

    it('breaks ties deterministically using path alphabetical comparison', () => {
      const files: ObsidianTFile[] = [
        makeFile('z-task.md', 1000),
        makeFile('a-task.md', 1000),
        makeFile('m-task.md', 1000),
      ];

      const sorted = sortMarkdownFilesForLoadPicker(files);
      expect(sorted.map((f) => f.path)).toEqual(['a-task.md', 'm-task.md', 'z-task.md']);
    });

    it('tolerates missing stat or mtime gracefully', () => {
      const fileNoStat: ObsidianTFile = {
        path: 'no-stat.md',
        name: 'no-stat.md',
        basename: 'no-stat',
        extension: 'md',
        stat: undefined as any,
        vault: {} as any,
        parent: null,
      };
      const regular = makeFile('regular.md', 100);

      const sorted = sortMarkdownFilesForLoadPicker([fileNoStat, regular]);
      expect(sorted.map((f) => f.path)).toEqual(['regular.md', 'no-stat.md']);
    });
  });

  describe('Swipe Decision Resolver (src/obsidian/view-model.ts)', () => {
    it('returns "now" when deltaX >= thresholdPx', () => {
      expect(resolveSwipeDecision(64, 64)).toBe('now');
      expect(resolveSwipeDecision(100, 64)).toBe('now');
    });

    it('returns "later" when deltaX <= -thresholdPx', () => {
      expect(resolveSwipeDecision(-64, 64)).toBe('later');
      expect(resolveSwipeDecision(-120, 64)).toBe('later');
    });

    it('returns null when deltaX is strictly between -thresholdPx and thresholdPx', () => {
      expect(resolveSwipeDecision(0, 64)).toBeNull();
      expect(resolveSwipeDecision(63.9, 64)).toBeNull();
      expect(resolveSwipeDecision(-63.9, 64)).toBeNull();
    });

    it('defaults thresholdPx to DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx', () => {
      const defaultThreshold = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
      expect(resolveSwipeDecision(defaultThreshold)).toBe('now');
      expect(resolveSwipeDecision(-defaultThreshold)).toBe('later');
      expect(resolveSwipeDecision(defaultThreshold - 1)).toBeNull();
    });
  });

  describe('DOM & Keyboard Primitives (src/obsidian/views/dom-utils.ts)', () => {
    describe('createEmptyDomRefs', () => {
      it('initializes clean default DOM references', () => {
        const refs = createEmptyDomRefs();
        expect(refs.rootEl).toBeNull();
        expect(refs.bodyEl).toBeNull();
        expect(refs.slotCardEls).toEqual([]);
        expect(refs.renderedSlotKeys).toEqual([]);
        expect(refs.renderedSlotDurations).toEqual([]);
        expect(refs.lastRenderedPhase).toBeNull();
        expect(refs.lastRenderedLaterOpen).toBe(false);
        expect(refs.lastRenderedHelpOpen).toBe(false);
      });
    });

    describe('ghostKey and slotKey', () => {
      it('generates consistent keys for ghost slots', () => {
        const ghost1: GhostSlot = {
          start: new Date(2026, 10, 29, 9, 0),
          end: new Date(2026, 10, 29, 9, 15),
          durationMinutes: 15,
          beforeStoneTaskId: 'stone-1',
          beforeLiquidTaskId: 'liquid-1',
        };
        expect(ghostKey(ghost1)).toBe('stone-1:liquid-1');

        const ghostNoLiquid: GhostSlot = {
          start: new Date(2026, 10, 29, 9, 0),
          end: new Date(2026, 10, 29, 9, 15),
          durationMinutes: 15,
          beforeStoneTaskId: 'stone-2',
        };
        expect(ghostKey(ghostNoLiquid)).toBe('stone-2:');
      });

      it('generates distinct slotKey for task and ghost slot views', () => {
        const taskSlot: ObsidianTaskSlotView = {
          kind: 'task',
          task: {
            id: 'task-123',
            title: 'Sample Task',
            status: 'todo',
            anchored: false,
            duration: 30,
            links: [],
          },
          start: new Date(),
          end: new Date(),
          startFormatted: '09:00',
          endFormatted: '09:30',
          ownDurationMinutes: 30,
          rollupDurationMinutes: 30,
          linkedTodoCount: 0,
          anchored: false,
        };
        expect(slotKey(taskSlot)).toBe('task:task-123');

        const ghostSlot: ObsidianGhostSlotView = {
          kind: 'ghost',
          ghost: {
            start: new Date(),
            end: new Date(),
            durationMinutes: 20,
            beforeStoneTaskId: 'stone-x',
            beforeLiquidTaskId: 'liquid-y',
          },
          start: new Date(),
          end: new Date(),
          startFormatted: '09:30',
          endFormatted: '09:50',
          durationMinutes: 20,
        };
        expect(slotKey(ghostSlot)).toBe('ghost:stone-x:liquid-y');
      });
    });

    describe('isEditableTarget', () => {
      it('returns true for INPUT, TEXTAREA, and SELECT elements', () => {
        expect(isEditableTarget({ tagName: 'input' } as DomElement)).toBe(true);
        expect(isEditableTarget({ tagName: 'INPUT' } as DomElement)).toBe(true);
        expect(isEditableTarget({ tagName: 'TEXTAREA' } as DomElement)).toBe(true);
        expect(isEditableTarget({ tagName: 'SELECT' } as DomElement)).toBe(true);
      });

      it('returns false for non-editable tags, null, or undefined', () => {
        expect(isEditableTarget(null)).toBe(false);
        expect(isEditableTarget(undefined)).toBe(false);
        expect(isEditableTarget({ tagName: 'DIV' } as DomElement)).toBe(false);
        expect(isEditableTarget({ tagName: 'BUTTON' } as DomElement)).toBe(false);
        expect(isEditableTarget({ tagName: 'A' } as DomElement)).toBe(false);
      });
    });

    describe('isCoarseTouchDevice', () => {
      it('returns true when media query matches coarse touch', () => {
        const originalMatchMedia = globalThis.matchMedia;
        try {
          globalThis.matchMedia = vi.fn().mockImplementation((query: string) => ({
            matches: query.includes('pointer: coarse'),
            media: query,
          }));
          expect(isCoarseTouchDevice()).toBe(true);
        } finally {
          globalThis.matchMedia = originalMatchMedia;
        }
      });

      it('falls back to body.is-mobile class when matchMedia is unavailable or does not match', () => {
        const originalMatchMedia = globalThis.matchMedia;
        const originalDoc = (globalThis as any).document;
        try {
          globalThis.matchMedia = vi.fn().mockReturnValue({ matches: false });
          (globalThis as any).document = {
            body: {
              classList: {
                contains: (cls: string) => cls === 'is-mobile',
              },
            },
          };
          expect(isCoarseTouchDevice()).toBe(true);

          (globalThis as any).document.body.classList.contains = () => false;
          expect(isCoarseTouchDevice()).toBe(false);
        } finally {
          globalThis.matchMedia = originalMatchMedia;
          (globalThis as any).document = originalDoc;
        }
      });
    });

    describe('isClientXAtScreenEdge and isTouchEdgeGesture', () => {
      it('returns false when edgeGuardPx <= 0', () => {
        expect(isClientXAtScreenEdge(0, 0)).toBe(false);
        expect(isClientXAtScreenEdge(5, -1)).toBe(false);
      });

      it('detects left edge touch gestures', () => {
        expect(isClientXAtScreenEdge(15, 20)).toBe(true);
        expect(isClientXAtScreenEdge(20, 20)).toBe(true);
        expect(isClientXAtScreenEdge(25, 20)).toBe(false);
      });

      it('detects right edge touch gestures based on innerWidth', () => {
        const originalWidth = globalThis.innerWidth;
        try {
          (globalThis as any).innerWidth = 400;
          expect(isClientXAtScreenEdge(385, 20)).toBe(true); // >= 400 - 20 = 380
          expect(isClientXAtScreenEdge(375, 20)).toBe(false);
        } finally {
          (globalThis as any).innerWidth = originalWidth;
        }
      });

      it('isTouchEdgeGesture only triggers for touch pointers', () => {
        const touchEv = { pointerType: 'touch', clientX: 10 } as DomPointerEvent;
        const mouseEv = { pointerType: 'mouse', clientX: 10 } as DomPointerEvent;
        expect(isTouchEdgeGesture(touchEv, 20)).toBe(true);
        expect(isTouchEdgeGesture(mouseEv, 20)).toBe(false);
      });
    });

    describe('getAltPhaseShortcut', () => {
      it('maps Alt+1, Alt+2, Alt+3 to workflow phases', () => {
        const alt1 = { altKey: true, key: '1' } as DomKeyboardEvent;
        const alt2 = { altKey: true, code: 'Digit2', key: '2' } as DomKeyboardEvent;
        const alt3 = { altKey: true, key: '3' } as DomKeyboardEvent;

        expect(getAltPhaseShortcut(alt1)).toBe('dump');
        expect(getAltPhaseShortcut(alt2)).toBe('triage');
        expect(getAltPhaseShortcut(alt3)).toBe('agenda');
      });

      it('returns null when Alt is missing or Ctrl/Meta is pressed', () => {
        expect(getAltPhaseShortcut({ altKey: false, key: '1' } as DomKeyboardEvent)).toBeNull();
        expect(getAltPhaseShortcut({ altKey: true, ctrlKey: true, key: '1' } as DomKeyboardEvent)).toBeNull();
        expect(getAltPhaseShortcut({ altKey: true, metaKey: true, key: '2' } as DomKeyboardEvent)).toBeNull();
        expect(getAltPhaseShortcut({ altKey: true, key: '4' } as DomKeyboardEvent)).toBeNull();
      });
    });

    describe('normalizeDomKeyEvent', () => {
      it('normalizes space key and captures modifiers', () => {
        const spaceEv = {
          key: ' ',
          ctrlKey: true,
          altKey: false,
          metaKey: false,
          shiftKey: true,
        } as DomKeyboardEvent;

        const normalized = normalizeDomKeyEvent(spaceEv);
        expect(normalized).toEqual({
          key: 'Space',
          ctrl: true,
          alt: false,
          meta: false,
          shift: true,
        });
      });

      it('preserves regular key names', () => {
        const arrowDown = {
          key: 'ArrowDown',
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          shiftKey: false,
        } as DomKeyboardEvent;

        expect(normalizeDomKeyEvent(arrowDown)).toEqual({
          key: 'ArrowDown',
          ctrl: false,
          alt: false,
          meta: false,
          shift: false,
        });
      });
    });

    describe('isPrintableDomKey', () => {
      it('returns true for unmodified single-character keys', () => {
        expect(isPrintableDomKey({ key: 'a' } as DomKeyboardEvent)).toBe(true);
        expect(isPrintableDomKey({ key: 'Z' } as DomKeyboardEvent)).toBe(true);
        expect(isPrintableDomKey({ key: '1' } as DomKeyboardEvent)).toBe(true);
        expect(isPrintableDomKey({ key: '?' } as DomKeyboardEvent)).toBe(true);
      });

      it('returns false for multi-character keys or modifier chords', () => {
        expect(isPrintableDomKey({ key: 'Enter' } as DomKeyboardEvent)).toBe(false);
        expect(isPrintableDomKey({ key: 'Backspace' } as DomKeyboardEvent)).toBe(false);
        expect(isPrintableDomKey({ key: 'a', ctrlKey: true } as DomKeyboardEvent)).toBe(false);
        expect(isPrintableDomKey({ key: 'a', altKey: true } as DomKeyboardEvent)).toBe(false);
        expect(isPrintableDomKey({ key: 'a', metaKey: true } as DomKeyboardEvent)).toBe(false);
      });
    });

    describe('handleInlineInputEditShortcuts', () => {
      function makeFakeInput(initialValue: string, initialCursor?: number) {
        let val = initialValue;
        let cursor = initialCursor ?? initialValue.length;
        return {
          get value() {
            return val;
          },
          set value(v: string) {
            val = v;
          },
          selectionStart: cursor,
          selectionEnd: cursor,
          setSelectionRange: vi.fn((start: number, end: number) => {
            cursor = start;
          }),
        } as unknown as DomElement & { value: string; setSelectionRange: any };
      }

      function makeKeyEvent(key: string, modifiers: { ctrl?: boolean; alt?: boolean; meta?: boolean } = {}) {
        return {
          key,
          code: `Key${key.toUpperCase()}`,
          ctrlKey: Boolean(modifiers.ctrl),
          altKey: Boolean(modifiers.alt),
          metaKey: Boolean(modifiers.meta),
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        } as unknown as DomKeyboardEvent;
      }

      it('deletes to line start on Ctrl+u', () => {
        const input = makeFakeInput('hello world', 5);
        let draft = '';
        const ev = makeKeyEvent('u', { ctrl: true });

        const handled = handleInlineInputEditShortcuts(ev, input, (d) => {
          draft = d;
        });

        expect(handled).toBe(true);
        expect(ev.preventDefault).toHaveBeenCalled();
        expect(input.value).toBe(' world');
        expect(draft).toBe(' world');
        expect(input.setSelectionRange).toHaveBeenCalledWith(0, 0);
      });

      it('deletes to line end on Ctrl+k', () => {
        const input = makeFakeInput('hello world', 5);
        let draft = '';
        const ev = makeKeyEvent('k', { ctrl: true });

        const handled = handleInlineInputEditShortcuts(ev, input, (d) => {
          draft = d;
        });

        expect(handled).toBe(true);
        expect(input.value).toBe('hello');
        expect(draft).toBe('hello');
        expect(input.setSelectionRange).toHaveBeenCalledWith(5, 5);
      });

      it('deletes word before cursor on Ctrl+w', () => {
        const input = makeFakeInput('alpha beta gamma', 10);
        let draft = '';
        const ev = makeKeyEvent('w', { ctrl: true });

        const handled = handleInlineInputEditShortcuts(ev, input, (d) => {
          draft = d;
        });

        expect(handled).toBe(true);
        expect(input.value).toBe('alpha gamma');
        expect(draft).toBe('alpha gamma');
        expect(input.setSelectionRange).toHaveBeenCalledWith(5, 5);
      });

      it('deletes word after cursor on Alt+d', () => {
        const input = makeFakeInput('alpha beta gamma', 5);
        let draft = '';
        const ev = makeKeyEvent('d', { alt: true });

        const handled = handleInlineInputEditShortcuts(ev, input, (d) => {
          draft = d;
        });

        expect(handled).toBe(true);
        expect(input.value).toBe('alpha gamma');
        expect(draft).toBe('alpha gamma');
        expect(input.setSelectionRange).toHaveBeenCalledWith(5, 5);
      });

      it('returns false and does not intercept non-editing shortcuts', () => {
        const input = makeFakeInput('test', 2);
        const setDraft = vi.fn();
        const ev = makeKeyEvent('a', { ctrl: true });

        expect(handleInlineInputEditShortcuts(ev, input, setDraft)).toBe(false);
        expect(ev.preventDefault).not.toHaveBeenCalled();
        expect(setDraft).not.toHaveBeenCalled();
      });
    });

    describe('safeSetPointerCapture and safeReleasePointerCapture', () => {
      it('safely invokes setPointerCapture and swallows errors', () => {
        const captureMock = vi.fn();
        const el = { setPointerCapture: captureMock } as unknown as DomElement;

        safeSetPointerCapture(el, 1);
        expect(captureMock).toHaveBeenCalledWith(1);

        const throwingEl = {
          setPointerCapture: vi.fn().mockImplementation(() => {
            throw new Error('InvalidStateError');
          }),
        } as unknown as DomElement;
        expect(() => safeSetPointerCapture(throwingEl, 2)).not.toThrow();

        const noMethodEl = {} as DomElement;
        expect(() => safeSetPointerCapture(noMethodEl, 3)).not.toThrow();
      });

      it('safely invokes releasePointerCapture and swallows errors', () => {
        const releaseMock = vi.fn();
        const el = { releasePointerCapture: releaseMock } as unknown as DomElement;

        safeReleasePointerCapture(el, 1);
        expect(releaseMock).toHaveBeenCalledWith(1);

        const throwingEl = {
          releasePointerCapture: vi.fn().mockImplementation(() => {
            throw new Error('NotFoundError');
          }),
        } as unknown as DomElement;
        expect(() => safeReleasePointerCapture(throwingEl, 2)).not.toThrow();

        const noMethodEl = {} as DomElement;
        expect(() => safeReleasePointerCapture(noMethodEl, 3)).not.toThrow();
      });
    });

    describe('arePendingTriagePromptsEqual', () => {
      const basePrompt: PendingTriagePrompt = {
        baselineCount: 2,
        baselineNowIds: ['task-1', 'task-2'],
        newCount: 1,
        newNowIds: ['task-3'],
      };

      it('returns true for reference identical or structurally identical objects', () => {
        expect(arePendingTriagePromptsEqual(basePrompt, basePrompt)).toBe(true);
        expect(arePendingTriagePromptsEqual(null, null)).toBe(true);
        expect(
          arePendingTriagePromptsEqual(basePrompt, {
            baselineCount: 2,
            baselineNowIds: ['task-1', 'task-2'],
            newCount: 1,
            newNowIds: ['task-3'],
          }),
        ).toBe(true);
      });

      it('returns false when either object is null', () => {
        expect(arePendingTriagePromptsEqual(basePrompt, null)).toBe(false);
        expect(arePendingTriagePromptsEqual(null, basePrompt)).toBe(false);
      });

      it('returns false when counts or array elements differ', () => {
        expect(
          arePendingTriagePromptsEqual(basePrompt, {
            ...basePrompt,
            baselineCount: 3,
          }),
        ).toBe(false);

        expect(
          arePendingTriagePromptsEqual(basePrompt, {
            ...basePrompt,
            newCount: 2,
          }),
        ).toBe(false);

        expect(
          arePendingTriagePromptsEqual(basePrompt, {
            ...basePrompt,
            baselineNowIds: ['task-1', 'task-different'],
          }),
        ).toBe(false);

        expect(
          arePendingTriagePromptsEqual(basePrompt, {
            ...basePrompt,
            newNowIds: ['task-999'],
          }),
        ).toBe(false);
      });
    });

    describe('computeNextTickDelayMs', () => {
      it('targets 50ms past the next minute boundary when alignToMinute is true and interval <= 60s', () => {
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 0, 50), 5_000, true)).toBe(
          60_000,
        );
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 30, 0), 5_000, true)).toBe(
          30_050,
        );
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 59, 900), 5_000, true)).toBe(
          250,
        );
      });

      it('respects configuredIntervalMs when alignToMinute is false or interval > 60s', () => {
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 30, 0), 5_000, false)).toBe(
          5_000,
        );
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 30, 0), 120_000, true)).toBe(
          120_000,
        );
      });

      it('clamps hostile intervals and handles Invalid Date safely without returning NaN or non-positive delays', () => {
        expect(computeNextTickDelayMs(new Date(NaN), 5_000, true)).toBe(5_000);
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 30, 0), NaN, false)).toBe(
          DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs,
        );
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 30, 0), -50, false)).toBe(
          MIN_TICK_INTERVAL_MS,
        );
        expect(computeNextTickDelayMs(new Date(2026, 10, 19, 17, 23, 30, 0), Infinity, false)).toBe(
          DEFAULT_OBSIDIAN_SETTINGS.tickIntervalMs,
        );
      });
    });

    describe('Hardening regressions (154)', () => {
      it('rejects empty root paths in isDirectChildInFolder and strips leading slashes in joinVaultPath', () => {
        expect(isDirectChildInFolder('', '')).toBe(false);
        expect(isDirectChildInFolder('/', '')).toBe(false);
        expect(isDirectChildInFolder('///', '')).toBe(false);
        expect(joinVaultPath('Tasks', '/note.md')).toBe('Tasks/note.md');
        expect(joinVaultPath('', '/note.md')).toBe('note.md');
      });

      it('guards resolveSwipeDecision against non-positive or non-finite thresholds and NaN deltas', () => {
        expect(resolveSwipeDecision(0, 0)).toBeNull();
        expect(resolveSwipeDecision(0, -50)).toBeNull();
        expect(resolveSwipeDecision(NaN, 72)).toBeNull();
        expect(resolveSwipeDecision(Infinity, 72)).toBeNull();
        expect(resolveSwipeDecision(DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx, NaN)).toBe('now');
        expect(resolveSwipeDecision(-DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx, -10)).toBe('later');
      });

      it('sorts load-picker files deterministically even when mtime is NaN or Infinity', () => {
        const makeF = (path: string, mtime: number): ObsidianTFile => ({
          path,
          name: path,
          basename: path.replace(/\.md$/i, ''),
          extension: 'md',
          stat: { mtime, size: 10 },
        });
        const list = [
          makeF('b-note.md', NaN),
          makeF('a-note.md', Infinity),
          makeF('c-note.md', 500),
          makeF('agenda-1.md', NaN),
        ];
        const sortedA = sortMarkdownFilesForLoadPicker(list).map((f) => f.path);
        const sortedB = sortMarkdownFilesForLoadPicker([...list].reverse()).map((f) => f.path);
        expect(sortedA).toEqual(sortedB);
        expect(sortedA[0]).toBe('agenda-1.md');
        expect(sortedA[1]).toBe('c-note.md');
      });

      it('guards isolateFromObsidianSync against empty tempFolder and throwing clearCache', () => {
        const ignoreFolders = ['UserKeep', '_sns_stale'];
        const app = {
          internalPlugins: {
            plugins: {
              sync: {
                enabled: true,
                instance: {
                  pause: false,
                  filter: {
                    ignoreFolders,
                    clearCache: () => {
                      throw new Error('sync cache err');
                    },
                  },
                },
              },
            },
          },
        };
        const guard = isolateFromObsidianSync('///', app);
        expect(guard.excluded).toBe(false);
        expect(ignoreFolders).toEqual(['UserKeep']);
        expect(() => guard.restore()).not.toThrow();
      });

      it('sanitizes hostile timestampIso in formatMobileBenchmarkMarkdown YAML frontmatter', () => {
        const md = formatMobileBenchmarkMarkdown({
          passed: true,
          environment: {
            timestampIso: '2026-12-06"\nevil: true\n---',
            userAgent: 'Bad\nUA',
            viewportWidth: 360,
            viewportHeight: 800,
            devicePixelRatio: 3,
            isMobileBodyClass: true,
            isPhoneBodyClass: true,
            isTabletBodyClass: false,
            isCoarseTouch: true,
            safeAreaBottom: '0px',
            navbarHeight: '48px',
            navbarBottomOffset: '0px',
          },
          storage: {
            taskCount: 10,
            singleCreateMs: 1,
            batchCaptureTotalMs: 5,
            avgCapturePerTaskMs: 0.5,
            coldLoadTasksMs: 2,
            warmStatGatedLoadMs: 0.1,
            echoGuardCheckMs: 0.1,
            agendaExportWriteMs: 1,
          },
          uiEngine: {
            optimisticDumpUiLatencyMs: 0.5,
            optimisticTriageSwipeUiLatencyMs: 0.5,
            agendaTimelineComputeMs: 0.5,
            stepDurationUiLatencyMs: 0.5,
            stoneAnchorUiLatencyMs: 0.5,
            ghostMaterializeMs: 1,
            clockTickFastPathMs: 0.1,
            undoRedoRoundTripMs: 1,
          },
          domGeometry: {
            liveViewMounted: false,
            headerHeightPx: null,
            headerSingleRowPass: true,
            footerTopPx: null,
            footerBottomPx: null,
            navbarTopPx: null,
            navbarBottomPx: null,
            footerClearsNavbarPass: true,
            cardOverflowCount: 0,
          },
          notes: ['OK'],
        });
        const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
        expect(fm).not.toContain('\nevil: true');
      });
    });
  });
});
