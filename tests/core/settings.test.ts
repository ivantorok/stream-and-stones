import { describe, expect, it } from 'vitest';
import * as barrelExports from '../../src/core/index.js';
import * as directExports from '../../src/core/settings.js';
import {
  ALL_CONTROL_ACTION_IDS,
  DEFAULT_CORE_SETTINGS,
  DEFAULT_KEYBINDINGS,
  DEFAULT_MOBILE_GESTURES,
  DEFAULT_MOUSE_CONTROLS,
  extractKeybindingOverrides,
  formatActionKeyLabel,
  formatKeybindingList,
  formatKeySpecCompact,
  matchesControlAction,
  matchesKeySpec,
  MAX_DRAG_START_SLOP_PX,
  MAX_SWIPE_THRESHOLD_PX_SETTING,
  MAX_TICK_INTERVAL_MS_SETTING,
  MAX_TOUCH_EDGE_GUARD_PX,
  mergeKeybindings,
  MIN_DRAG_START_SLOP_PX,
  MIN_SWIPE_THRESHOLD_PX_SETTING,
  MIN_TICK_INTERVAL_MS_SETTING,
  MIN_TOUCH_EDGE_GUARD_PX,
  normalizeKeySpec,
  parseKeybindingListInput,
  parseKeySpec,
  sanitizeCoreSettings,
  sanitizeMobileGestures,
  sanitizeMouseControls,
  type ControlActionId,
  type KeybindingMap,
  type NormalizedKeyInput,
} from '../../src/core/settings.js';

describe('core/settings.ts — direct pure unit tests', () => {
  describe('Barrel Export Parity (src/core/index.ts -> src/core/settings.ts)', () => {
    it('re-exports all constants and utilities with reference identity', () => {
      expect(barrelExports.ALL_CONTROL_ACTION_IDS).toBe(directExports.ALL_CONTROL_ACTION_IDS);
      expect(barrelExports.DEFAULT_KEYBINDINGS).toBe(directExports.DEFAULT_KEYBINDINGS);
      expect(barrelExports.DEFAULT_MOUSE_CONTROLS).toBe(directExports.DEFAULT_MOUSE_CONTROLS);
      expect(barrelExports.DEFAULT_MOBILE_GESTURES).toBe(directExports.DEFAULT_MOBILE_GESTURES);
      expect(barrelExports.DEFAULT_CORE_SETTINGS).toBe(directExports.DEFAULT_CORE_SETTINGS);

      expect(barrelExports.MIN_SWIPE_THRESHOLD_PX_SETTING).toBe(
        directExports.MIN_SWIPE_THRESHOLD_PX_SETTING,
      );
      expect(barrelExports.MAX_SWIPE_THRESHOLD_PX_SETTING).toBe(
        directExports.MAX_SWIPE_THRESHOLD_PX_SETTING,
      );
      expect(barrelExports.MIN_TOUCH_EDGE_GUARD_PX).toBe(directExports.MIN_TOUCH_EDGE_GUARD_PX);
      expect(barrelExports.MAX_TOUCH_EDGE_GUARD_PX).toBe(directExports.MAX_TOUCH_EDGE_GUARD_PX);
      expect(barrelExports.MIN_DRAG_START_SLOP_PX).toBe(directExports.MIN_DRAG_START_SLOP_PX);
      expect(barrelExports.MAX_DRAG_START_SLOP_PX).toBe(directExports.MAX_DRAG_START_SLOP_PX);
      expect(barrelExports.MIN_TICK_INTERVAL_MS_SETTING).toBe(
        directExports.MIN_TICK_INTERVAL_MS_SETTING,
      );
      expect(barrelExports.MAX_TICK_INTERVAL_MS_SETTING).toBe(
        directExports.MAX_TICK_INTERVAL_MS_SETTING,
      );

      expect(barrelExports.parseKeySpec).toBe(directExports.parseKeySpec);
      expect(barrelExports.normalizeKeySpec).toBe(directExports.normalizeKeySpec);
      expect(barrelExports.matchesKeySpec).toBe(directExports.matchesKeySpec);
      expect(barrelExports.matchesControlAction).toBe(directExports.matchesControlAction);
      expect(barrelExports.formatKeySpecCompact).toBe(directExports.formatKeySpecCompact);
      expect(barrelExports.formatActionKeyLabel).toBe(directExports.formatActionKeyLabel);
      expect(barrelExports.formatKeybindingList).toBe(directExports.formatKeybindingList);
      expect(barrelExports.parseKeybindingListInput).toBe(directExports.parseKeybindingListInput);
      expect(barrelExports.mergeKeybindings).toBe(directExports.mergeKeybindings);
      expect(barrelExports.extractKeybindingOverrides).toBe(
        directExports.extractKeybindingOverrides,
      );
      expect(barrelExports.sanitizeMouseControls).toBe(directExports.sanitizeMouseControls);
      expect(barrelExports.sanitizeMobileGestures).toBe(directExports.sanitizeMobileGestures);
      expect(barrelExports.sanitizeCoreSettings).toBe(directExports.sanitizeCoreSettings);
    });
  });

  describe('Control Actions & Defaults Catalog', () => {
    it('defines exactly 50 unique control actions in ALL_CONTROL_ACTION_IDS', () => {
      expect(ALL_CONTROL_ACTION_IDS).toHaveLength(50);
      const unique = new Set(ALL_CONTROL_ACTION_IDS);
      expect(unique.size).toBe(50);
    });

    it('provides default keybindings for every control action', () => {
      for (const actionId of ALL_CONTROL_ACTION_IDS) {
        const specs = DEFAULT_KEYBINDINGS[actionId];
        expect(Array.isArray(specs)).toBe(true);
        expect(specs.length).toBeGreaterThan(0);
        for (const spec of specs) {
          expect(typeof spec).toBe('string');
          expect(normalizeKeySpec(spec)).not.toBeNull();
        }
      }
    });

    it('provides sensible boundary constants', () => {
      expect(MIN_SWIPE_THRESHOLD_PX_SETTING).toBe(24);
      expect(MAX_SWIPE_THRESHOLD_PX_SETTING).toBe(300);
      expect(MIN_TOUCH_EDGE_GUARD_PX).toBe(0);
      expect(MAX_TOUCH_EDGE_GUARD_PX).toBe(100);
      expect(MIN_DRAG_START_SLOP_PX).toBe(2);
      expect(MAX_DRAG_START_SLOP_PX).toBe(32);
      expect(MIN_TICK_INTERVAL_MS_SETTING).toBe(1_000);
      expect(MAX_TICK_INTERVAL_MS_SETTING).toBe(300_000);
    });
  });

  describe('parseKeySpec', () => {
    it('returns null for empty strings or whitespace', () => {
      expect(parseKeySpec('')).toBeNull();
      expect(parseKeySpec('   ')).toBeNull();
      expect(parseKeySpec('\t\n')).toBeNull();
    });

    it('parses single Space character and "Space" token', () => {
      expect(parseKeySpec(' ')).toEqual({
        key: 'Space',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });
      expect(parseKeySpec('Space')).toEqual({
        key: 'Space',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });
      expect(parseKeySpec('space')).toEqual({
        key: 'Space',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });
    });

    it('parses literal "+" key without modifiers', () => {
      expect(parseKeySpec('+')).toEqual({
        key: '+',
        ctrl: false,
        alt: false,
        meta: false,
        shift: false,
      });
    });

    it('parses trailing double plus for chords with literal "+"', () => {
      expect(parseKeySpec('Ctrl++')).toEqual({
        key: '+',
        ctrl: true,
        alt: false,
        meta: false,
        shift: false,
      });
      expect(parseKeySpec('Shift++')).toEqual({
        key: '+',
        ctrl: false,
        alt: false,
        meta: false,
        shift: true,
      });
    });

    it('parses modifier aliases cleanly', () => {
      // ctrl aliases: ctrl, control, ^
      expect(parseKeySpec('Ctrl+r')?.ctrl).toBe(true);
      expect(parseKeySpec('control+r')?.ctrl).toBe(true);
      expect(parseKeySpec('^+r')?.ctrl).toBe(true);

      // alt aliases: alt, opt, option
      expect(parseKeySpec('Alt+1')?.alt).toBe(true);
      expect(parseKeySpec('opt+1')?.alt).toBe(true);
      expect(parseKeySpec('option+1')?.alt).toBe(true);

      // meta aliases: meta, cmd, command, super
      expect(parseKeySpec('Meta+z')?.meta).toBe(true);
      expect(parseKeySpec('cmd+z')?.meta).toBe(true);
      expect(parseKeySpec('command+z')?.meta).toBe(true);
      expect(parseKeySpec('super+z')?.meta).toBe(true);

      // shift aliases: shift, s
      expect(parseKeySpec('Shift+Tab')?.shift).toBe(true);
      expect(parseKeySpec('s+Tab')?.shift).toBe(true);
    });

    it('canonicalizes key aliases', () => {
      expect(parseKeySpec('esc')?.key).toBe('Escape');
      expect(parseKeySpec('return')?.key).toBe('Enter');
      expect(parseKeySpec('up')?.key).toBe('ArrowUp');
      expect(parseKeySpec('down')?.key).toBe('ArrowDown');
      expect(parseKeySpec('left')?.key).toBe('ArrowLeft');
      expect(parseKeySpec('right')?.key).toBe('ArrowRight');
      expect(parseKeySpec('pgup')?.key).toBe('PageUp');
      expect(parseKeySpec('pgdn')?.key).toBe('PageDown');
      expect(parseKeySpec('del')?.key).toBe('Delete');
      expect(parseKeySpec('bs')?.key).toBe('Backspace');
      expect(parseKeySpec('home')?.key).toBe('Home');
      expect(parseKeySpec('end')?.key).toBe('End');
    });

    it('returns null if key part is missing or ends with a trailing plus not double plus', () => {
      expect(parseKeySpec('Ctrl+')).toBeNull();
      expect(parseKeySpec('Alt+Meta+')).toBeNull();
    });

    it('parses multiple combined modifiers', () => {
      const parsed = parseKeySpec('Ctrl+Alt+Shift+ArrowDown');
      expect(parsed).toEqual({
        key: 'ArrowDown',
        ctrl: true,
        alt: true,
        meta: false,
        shift: true,
      });
    });
  });

  describe('normalizeKeySpec', () => {
    it('normalizes key specs into canonical modifier ordering', () => {
      expect(normalizeKeySpec('Shift+Ctrl+r')).toBe('Ctrl+Shift+r');
      expect(normalizeKeySpec('alt+control+x')).toBe('Ctrl+Alt+x');
      expect(normalizeKeySpec('cmd+opt+ctrl+shift+p')).toBe('Ctrl+Alt+Meta+Shift+p');
      expect(normalizeKeySpec('return')).toBe('Enter');
      expect(normalizeKeySpec('up')).toBe('ArrowUp');
      expect(normalizeKeySpec('Ctrl++')).toBe('Ctrl++');
    });

    it('returns null for unparseable specs', () => {
      expect(normalizeKeySpec('')).toBeNull();
      expect(normalizeKeySpec('Ctrl+')).toBeNull();
    });
  });

  describe('matchesKeySpec', () => {
    it('returns false for invalid specs', () => {
      const input: NormalizedKeyInput = { key: 'r', ctrl: true };
      expect(matchesKeySpec(input, '')).toBe(false);
      expect(matchesKeySpec(input, 'Ctrl+')).toBe(false);
    });

    it('matches named non-printable keys with exact key and shift state', () => {
      expect(matchesKeySpec({ key: 'ArrowUp' }, 'ArrowUp')).toBe(true);
      expect(matchesKeySpec({ key: 'ArrowUp' }, 'ArrowDown')).toBe(false);
      expect(matchesKeySpec({ key: 'Tab', shift: true }, 'Shift+Tab')).toBe(true);
      expect(matchesKeySpec({ key: 'Tab', shift: false }, 'Shift+Tab')).toBe(false);
      expect(matchesKeySpec({ key: 'Tab', shift: true }, 'Tab')).toBe(false);
      expect(matchesKeySpec({ key: 'Escape' }, 'Escape')).toBe(true);
      expect(matchesKeySpec({ key: 'Escape' }, 'esc')).toBe(true);
    });

    it('matches printable character chords with Ctrl/Alt/Meta case-insensitively', () => {
      expect(matchesKeySpec({ key: 'r', ctrl: true }, 'Ctrl+r')).toBe(true);
      expect(matchesKeySpec({ key: 'R', ctrl: true }, 'Ctrl+r')).toBe(true);
      expect(matchesKeySpec({ key: 'r', ctrl: true }, 'Ctrl+R')).toBe(true);
      expect(matchesKeySpec({ key: 'r', ctrl: true, shift: true }, 'Ctrl+Shift+r')).toBe(true);
      expect(matchesKeySpec({ key: 'r', ctrl: true, shift: false }, 'Ctrl+Shift+r')).toBe(false);
      expect(matchesKeySpec({ key: 'r', ctrl: true, alt: true }, 'Ctrl+r')).toBe(false);
      expect(matchesKeySpec({ key: 'r', ctrl: false }, 'Ctrl+r')).toBe(false);
    });

    it('matches single printable characters with Shift', () => {
      expect(matchesKeySpec({ key: 'X', shift: true }, 'Shift+x')).toBe(true);
      expect(matchesKeySpec({ key: 'x', shift: false }, 'Shift+x')).toBe(false);
      expect(matchesKeySpec({ key: 'x', shift: true }, 'Shift+x')).toBe(true);
    });

    it('matches plain unmodified printable characters case-sensitively', () => {
      expect(matchesKeySpec({ key: 'j' }, 'j')).toBe(true);
      expect(matchesKeySpec({ key: 'J' }, 'j')).toBe(false);
      expect(matchesKeySpec({ key: 'J' }, 'J')).toBe(true);
      expect(matchesKeySpec({ key: '?' }, '?')).toBe(true);
      expect(matchesKeySpec({ key: '+' }, '+')).toBe(true);
      expect(matchesKeySpec({ key: ' ' }, 'Space')).toBe(true);
      expect(matchesKeySpec({ key: 'Space' }, 'Space')).toBe(true);
    });

    it('handles Object.prototype property names safely without crashing or returning functions', () => {
      for (const protoKey of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
        expect(parseKeySpec(protoKey)?.key).toBe(protoKey);
        expect(matchesKeySpec({ key: protoKey }, 'Ctrl+r')).toBe(false);
        expect(matchesKeySpec({ key: protoKey, ctrl: true }, 'Ctrl+r')).toBe(false);
        expect(matchesKeySpec({ key: protoKey }, protoKey)).toBe(true);
      }
    });
  });

  describe('matchesControlAction', () => {
    it('returns true if any spec in the action array matches the input', () => {
      const keybindings: KeybindingMap = {
        ...DEFAULT_KEYBINDINGS,
        'phase.dump': ['1', 'Alt+1', 'd'],
      };
      expect(matchesControlAction({ key: '1' }, keybindings, 'phase.dump')).toBe(true);
      expect(matchesControlAction({ key: '1', alt: true }, keybindings, 'phase.dump')).toBe(true);
      expect(matchesControlAction({ key: 'd' }, keybindings, 'phase.dump')).toBe(true);
      expect(matchesControlAction({ key: '2' }, keybindings, 'phase.dump')).toBe(false);
    });

    it('returns false when action has empty specs or unknown action', () => {
      const keybindings: KeybindingMap = {
        ...DEFAULT_KEYBINDINGS,
        'phase.dump': [],
      };
      expect(matchesControlAction({ key: '1' }, keybindings, 'phase.dump')).toBe(false);
      expect(
        matchesControlAction({ key: '1' }, keybindings, 'unknown.action' as ControlActionId),
      ).toBe(false);
    });
  });

  describe('formatKeySpecCompact', () => {
    it('converts common key spec strings to compact display glyphs', () => {
      expect(formatKeySpecCompact('Ctrl+r')).toBe('^r');
      expect(formatKeySpecCompact('ctrl+z')).toBe('^z');
      expect(formatKeySpecCompact('Shift+Tab')).toBe('S-Tab');
      expect(formatKeySpecCompact('ArrowRight')).toBe('→');
      expect(formatKeySpecCompact('ArrowLeft')).toBe('←');
      expect(formatKeySpecCompact('ArrowUp')).toBe('↑');
      expect(formatKeySpecCompact('ArrowDown')).toBe('↓');
      expect(formatKeySpecCompact('Backspace')).toBe('BS');
      expect(formatKeySpecCompact('Shift+ArrowDown')).toBe('Shift+↓');
      expect(formatKeySpecCompact('Enter')).toBe('Enter');
    });
  });

  describe('formatActionKeyLabel', () => {
    it('formats primary keybinding with default separator', () => {
      const keybindings: KeybindingMap = {
        ...DEFAULT_KEYBINDINGS,
        'task.quickAdd': ['a', 'Ctrl+n'],
      };
      expect(formatActionKeyLabel(keybindings, 'task.quickAdd')).toBe('a');
      expect(formatActionKeyLabel(keybindings, 'task.quickAdd', 2)).toBe('a/^n');
      expect(formatActionKeyLabel(keybindings, 'task.quickAdd', 2, ' or ')).toBe('a or ^n');
    });

    it('falls back to DEFAULT_KEYBINDINGS if action key is missing in custom map', () => {
      const partialMap = {} as KeybindingMap;
      expect(formatActionKeyLabel(partialMap, 'drawer.later')).toBe('L');
    });
  });

  describe('formatKeybindingList & parseKeybindingListInput', () => {
    it('formats string array to comma-separated list', () => {
      expect(formatKeybindingList(['Ctrl+r', 'F5'])).toBe('Ctrl+r, F5');
      expect(formatKeybindingList([])).toBe('');
    });

    it('parses comma-separated list input, trims, normalizes, deduplicates, and drops invalid specs', () => {
      const raw = '  Ctrl+r, return , ^+r , invalid+, F5, ctrl+r ';
      const parsed = parseKeybindingListInput(raw);
      expect(parsed).toEqual(['Ctrl+r', 'Enter', 'F5']);
    });

    it('returns empty array on empty or completely invalid input', () => {
      expect(parseKeybindingListInput('')).toEqual([]);
      expect(parseKeybindingListInput('   ,  ,,  ')).toEqual([]);
      expect(parseKeybindingListInput('invalid+, bad+')).toEqual([]);
    });
  });

  describe('mergeKeybindings & extractKeybindingOverrides', () => {
    it('returns exact DEFAULT_KEYBINDINGS when overrides are undefined, null, or not an object', () => {
      expect(mergeKeybindings(undefined)).toEqual(DEFAULT_KEYBINDINGS);
      expect(mergeKeybindings(null)).toEqual(DEFAULT_KEYBINDINGS);
      expect(mergeKeybindings('not-an-object')).toEqual(DEFAULT_KEYBINDINGS);
      expect(mergeKeybindings(123)).toEqual(DEFAULT_KEYBINDINGS);
    });

    it('merges array and comma-separated string overrides cleanly', () => {
      const overrides = {
        'phase.dump': ['d', 'Ctrl+1'],
        'task.done': 'x, Space',
        'task.quickAdd': 'invalid+, bad+', // will be ignored as empty valid list
      };
      const merged = mergeKeybindings(overrides);
      expect(merged['phase.dump']).toEqual(['d', 'Ctrl+1']);
      expect(merged['task.done']).toEqual(['x', 'Space']);
      expect(merged['task.quickAdd']).toEqual(DEFAULT_KEYBINDINGS['task.quickAdd']);
    });

    it('extracts minimal diff of keybinding overrides against DEFAULT_KEYBINDINGS', () => {
      const custom: KeybindingMap = {
        ...DEFAULT_KEYBINDINGS,
        'app.quit': ['Ctrl+q'],
      };
      const diff = extractKeybindingOverrides(custom);
      expect(diff).toEqual({
        'app.quit': ['Ctrl+q'],
      });

      // No diff when identical
      expect(extractKeybindingOverrides(DEFAULT_KEYBINDINGS)).toEqual({});
    });
  });

  describe('sanitizeMouseControls', () => {
    it('returns fallback defaults for invalid, null, or missing inputs', () => {
      expect(sanitizeMouseControls(null)).toEqual(DEFAULT_MOUSE_CONTROLS);
      expect(sanitizeMouseControls(undefined)).toEqual(DEFAULT_MOUSE_CONTROLS);
      expect(sanitizeMouseControls('invalid')).toEqual(DEFAULT_MOUSE_CONTROLS);
      expect(sanitizeMouseControls({})).toEqual(DEFAULT_MOUSE_CONTROLS);
    });

    it('accepts valid enum values and preserves boolean enableHoverActions', () => {
      const valid = {
        titleClickAction: 'open-sub-agenda' as const,
        titleDoubleClickAction: 'rename' as const,
        middleClickAction: 'done' as const,
        timeClickAction: 'set-stone-time' as const,
        enableHoverActions: false,
      };
      expect(sanitizeMouseControls(valid)).toEqual(valid);
    });

    it('falls back to individual defaults for unrecognized enum strings', () => {
      const mixed = {
        titleClickAction: 'unrecognized-action',
        titleDoubleClickAction: 'rename',
        middleClickAction: 'invalid-click',
        timeClickAction: 'invalid-time',
        enableHoverActions: 'not-a-boolean',
      };
      const sanitized = sanitizeMouseControls(mixed);
      expect(sanitized.titleClickAction).toBe(DEFAULT_MOUSE_CONTROLS.titleClickAction);
      expect(sanitized.titleDoubleClickAction).toBe('rename');
      expect(sanitized.middleClickAction).toBe(DEFAULT_MOUSE_CONTROLS.middleClickAction);
      expect(sanitized.timeClickAction).toBe(DEFAULT_MOUSE_CONTROLS.timeClickAction);
      expect(sanitized.enableHoverActions).toBe(DEFAULT_MOUSE_CONTROLS.enableHoverActions);
    });
  });

  describe('sanitizeMobileGestures', () => {
    it('returns fallback defaults for null or non-object inputs', () => {
      expect(sanitizeMobileGestures(null)).toEqual(DEFAULT_MOBILE_GESTURES);
      expect(sanitizeMobileGestures(undefined)).toEqual(DEFAULT_MOBILE_GESTURES);
      expect(sanitizeMobileGestures('invalid')).toEqual(DEFAULT_MOBILE_GESTURES);
    });

    it('clamps numeric thresholds, edge guards, and drag start slop', () => {
      const extreme = {
        swipeThresholdPx: 10, // below 24
        touchEdgeGuardPx: 200, // above 100
        dragStartSlopPx: 50, // above 32
      };
      const sanitized = sanitizeMobileGestures(extreme);
      expect(sanitized.swipeThresholdPx).toBe(MIN_SWIPE_THRESHOLD_PX_SETTING);
      expect(sanitized.touchEdgeGuardPx).toBe(MAX_TOUCH_EDGE_GUARD_PX);
      expect(sanitized.dragStartSlopPx).toBe(MAX_DRAG_START_SLOP_PX);

      const extremeLow = {
        swipeThresholdPx: 500, // above 300
        touchEdgeGuardPx: -10, // below 0
        dragStartSlopPx: 1, // below 2
      };
      const sanitizedLow = sanitizeMobileGestures(extremeLow);
      expect(sanitizedLow.swipeThresholdPx).toBe(MAX_SWIPE_THRESHOLD_PX_SETTING);
      expect(sanitizedLow.touchEdgeGuardPx).toBe(MIN_TOUCH_EDGE_GUARD_PX);
      expect(sanitizedLow.dragStartSlopPx).toBe(MIN_DRAG_START_SLOP_PX);
    });

    it('supports legacy swipeThresholdPx parameter when omitted in object', () => {
      const sanitized = sanitizeMobileGestures({}, DEFAULT_MOBILE_GESTURES, 88);
      expect(sanitized.swipeThresholdPx).toBe(88);
    });

    it('validates mobile action enums cleanly and falls back for invalid strings', () => {
      const input = {
        swipeRightAction: 'done',
        swipeLeftAction: 'invalid-action',
        tapTitleAction: 'open-sub-agenda',
        agendaSwipeRightAction: 'defer',
        agendaSwipeLeftAction: 'invalid-left',
        agendaLongPressAction: 'toggle-stone',
        twoTapTitleOpen: false,
      };
      const sanitized = sanitizeMobileGestures(input);
      expect(sanitized.swipeRightAction).toBe('done');
      expect(sanitized.swipeLeftAction).toBe(DEFAULT_MOBILE_GESTURES.swipeLeftAction);
      expect(sanitized.tapTitleAction).toBe('open-sub-agenda');
      expect(sanitized.agendaSwipeRightAction).toBe('defer');
      expect(sanitized.agendaSwipeLeftAction).toBe(
        DEFAULT_MOBILE_GESTURES.agendaSwipeLeftAction,
      );
      expect(sanitized.agendaLongPressAction).toBe('toggle-stone');
      expect(sanitized.twoTapTitleOpen).toBe(false);
    });
  });

  describe('sanitizeCoreSettings', () => {
    it('returns clean defaults when raw input is null, undefined, or non-object', () => {
      const def = sanitizeCoreSettings(null);
      expect(def.homeFolder).toBe(DEFAULT_CORE_SETTINGS.homeFolder);
      expect(def.exportFolder).toBe(DEFAULT_CORE_SETTINGS.exportFolder);
      expect(def.locale).toBe(DEFAULT_CORE_SETTINGS.locale);
      expect(def.timeZone).toBe(DEFAULT_CORE_SETTINGS.timeZone);
      expect(def.tickIntervalMs).toBe(DEFAULT_CORE_SETTINGS.tickIntervalMs);
      expect(def.defaultDurationMinutes).toBe(DEFAULT_CORE_SETTINGS.defaultDurationMinutes);
      expect(def.keybindings).toEqual(DEFAULT_KEYBINDINGS);
      expect(def.mouse).toEqual(DEFAULT_MOUSE_CONTROLS);
      expect(def.mobile).toEqual(DEFAULT_MOBILE_GESTURES);
    });

    it('maps legacy tasksFolder property to homeFolder and trims whitespace', () => {
      const settings = sanitizeCoreSettings({
        tasksFolder: '  my-tasks  ',
      });
      expect(settings.homeFolder).toBe('my-tasks');

      const explicitHome = sanitizeCoreSettings({
        homeFolder: '  explicit-home  ',
        tasksFolder: 'ignore-me',
      });
      expect(explicitHome.homeFolder).toBe('explicit-home');
    });

    it('validates timeZone and falls back to default if invalid', () => {
      const valid = sanitizeCoreSettings({ timeZone: 'America/New_York' });
      expect(valid.timeZone).toBe('America/New_York');

      const invalid = sanitizeCoreSettings({ timeZone: 'Invalid/City' });
      expect(invalid.timeZone).toBe(DEFAULT_CORE_SETTINGS.timeZone);
    });

    it('clamps tickIntervalMs and defaultDurationMinutes within bounds', () => {
      const clamped = sanitizeCoreSettings({
        tickIntervalMs: 500, // below 1000
        defaultDurationMinutes: 0, // below 1
      });
      expect(clamped.tickIntervalMs).toBe(MIN_TICK_INTERVAL_MS_SETTING);
      expect(clamped.defaultDurationMinutes).toBe(1);

      const high = sanitizeCoreSettings({
        tickIntervalMs: 1_000_000, // above 300_000
        defaultDurationMinutes: 3_000, // above 1440
      });
      expect(high.tickIntervalMs).toBe(MAX_TICK_INTERVAL_MS_SETTING);
      expect(high.defaultDurationMinutes).toBe(1_440);
    });

    it('recursively sanitizes child keybindings, mouse, and mobile settings', () => {
      const full = sanitizeCoreSettings({
        keybindings: { 'phase.dump': ['d'] },
        mouse: { enableHoverActions: false },
        mobile: { swipeThresholdPx: 120 },
      });
      expect(full.keybindings['phase.dump']).toEqual(['d']);
      expect(full.mouse.enableHoverActions).toBe(false);
      expect(full.mobile.swipeThresholdPx).toBe(120);
    });
  });
});
