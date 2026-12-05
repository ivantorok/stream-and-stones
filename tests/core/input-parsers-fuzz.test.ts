import { describe, expect, it } from 'vitest';
import {
  ALL_CONTROL_ACTION_IDS,
  isValidIsoTimestamp,
  mergeKeybindings,
  normalizeKeySpec,
  parseDueInput,
  parseWorkspaceMetaMarkdown,
  sanitizeCoreSettings,
  serializeWorkspaceMetaMarkdown,
  type WorkspaceMeta,
} from '../../src/core/index.js';

/** Deterministic mulberry32 PRNG so failures are reproducible by seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, items: readonly T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

const REFERENCE = new Date(2026, 11, 5, 12, 0, 0);

const DUE_ATOMS = [
  '0', '1', '9', '12', '17', '23', '24', '59', '60', '99', '00', '30', '930', '1700', '2460',
  ':', '.', ',', 'h', 'H', 'am', 'pm', 'AM', 'PM', ' ', '-', 'T', '2026-12-05', '2026-02-30',
  '+', '\t', '日', '\u0000', '99999999999',
];

function randomDueInput(r: () => number): string {
  const n = 1 + Math.floor(r() * 5);
  let s = '';
  for (let i = 0; i < n; i++) s += pick(r, DUE_ATOMS);
  return s;
}

const KEY_ATOMS = [
  'Ctrl', 'Alt', 'Meta', 'Shift', 'cmd', 'Option', 'super', 's', 'a', 'Enter', 'Esc', 'ArrowUp',
  'Space', '+', '++', '', ' ', 'F5', '[', ']', '日', 'ctrl+', '+x', 'Ctrl+Ctrl+a',
];

function randomKeySpec(r: () => number): string {
  const n = 1 + Math.floor(r() * 4);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(pick(r, KEY_ATOMS));
  return parts.join(r() < 0.8 ? '+' : '');
}

function randomJson(r: () => number, depth = 0): unknown {
  const kind = Math.floor(r() * (depth > 2 ? 6 : 8));
  switch (kind) {
    case 0: return null;
    case 1: return Math.floor(r() * 2000 - 500);
    case 2: return pick(r, [Number.NaN, Infinity, -Infinity, 1e300, -0, 0.5]);
    case 3: return pick(r, ['', ' ', 'x', 'Europe/Berlin', 'Mars/Phobos', 'en-US', 'xx', '../etc', 'vault', 'a/b/']);
    case 4: return r() < 0.5;
    case 5: return undefined;
    case 6: {
      const arr: unknown[] = [];
      const len = Math.floor(r() * 4);
      for (let i = 0; i < len; i++) arr.push(randomJson(r, depth + 1));
      return arr;
    }
    default: {
      const obj: Record<string, unknown> = {};
      const keys = [
        'homeFolder', 'tasksFolder', 'exportFolder', 'quickAddScope', 'quickAddFolders',
        'quickAddExcludeFolders', 'locale', 'timeZone', 'tickIntervalMs', 'keybindings', 'mouse',
        'mobile', 'swipeThresholdPx', '__proto__', 'constructor', 'unknown',
        ...ALL_CONTROL_ACTION_IDS.slice(0, 4),
      ];
      const len = Math.floor(r() * 8);
      for (let i = 0; i < len; i++) {
        const key = pick(r, keys);
        if (key === '__proto__') {
          Object.defineProperty(obj, key, { value: randomJson(r, depth + 1), enumerable: true, configurable: true, writable: true });
        } else {
          obj[key] = randomJson(r, depth + 1);
        }
      }
      return obj;
    }
  }
}

describe('Fuzz: untrusted input parsers (seeded, deterministic)', () => {
  it('parseDueInput either throws a clean Error or returns a valid same-day local ISO timestamp', () => {
    const r = rng(0xd0e);
    let accepted = 0;
    for (let i = 0; i < 4000; i++) {
      const input = randomDueInput(r);
      let result: string | null = null;
      try {
        result = parseDueInput(input, REFERENCE);
      } catch (error) {
        expect(error, `input ${JSON.stringify(input)}`).toBeInstanceOf(Error);
        continue;
      }
      accepted++;
      expect(isValidIsoTimestamp(result), `input ${JSON.stringify(input)} -> ${result}`).toBe(true);
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
      // Deterministic and a fixed point: feeding the canonical output back is accepted unchanged.
      expect(parseDueInput(input, REFERENCE)).toBe(result);
      expect(parseDueInput(result, REFERENCE)).toBe(result);
    }
    expect(accepted).toBeGreaterThan(100);
  });

  it('normalizeKeySpec never throws, is idempotent, and mergeKeybindings always yields non-empty normalized lists', () => {
    const r = rng(0x4e1);
    for (let i = 0; i < 3000; i++) {
      const spec = randomKeySpec(r);
      const once = normalizeKeySpec(spec);
      if (once !== null) {
        expect(normalizeKeySpec(once), `spec ${JSON.stringify(spec)} -> ${once}`).toBe(once);
      }
    }
    for (let i = 0; i < 500; i++) {
      const overrides: Record<string, unknown> = {};
      for (const action of ALL_CONTROL_ACTION_IDS) {
        if (r() < 0.4) {
          overrides[action] = r() < 0.5
            ? Array.from({ length: Math.floor(r() * 4) }, () => (r() < 0.9 ? randomKeySpec(r) : randomJson(r)))
            : [randomKeySpec(r), randomKeySpec(r)].join(',');
        }
      }
      const merged = mergeKeybindings(overrides);
      for (const action of ALL_CONTROL_ACTION_IDS) {
        const list = merged[action];
        expect(list.length, `action ${action}`).toBeGreaterThan(0);
        expect(new Set(list).size).toBe(list.length);
        for (const spec of list) expect(normalizeKeySpec(spec)).toBe(spec);
      }
    }
  });

  it('sanitizeCoreSettings never throws on hostile JSON and is idempotent', () => {
    const r = rng(0x5e7);
    for (let i = 0; i < 2000; i++) {
      const raw = randomJson(r);
      const once = sanitizeCoreSettings(raw);
      const twice = sanitizeCoreSettings(once);
      expect(twice, `raw ${JSON.stringify(raw)}`).toEqual(once);
      expect(Number.isFinite(once.tickIntervalMs)).toBe(true);
      expect(once.tickIntervalMs).toBeGreaterThan(0);
      expect(Object.prototype.hasOwnProperty.call(once, '__proto__')).toBe(false);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    }
  });

  it('workspace meta Markdown round-trips and arbitrary text never throws', () => {
    const r = rng(0x3e7a);
    const ids = ['a', 'task-1', 'with space', 'émoji ✓', '日本語', 'a|b', 'x#y', 'q"uote', "it's"];
    const list = (): string[] => Array.from({ length: Math.floor(r() * 5) }, () => pick(r, ids));
    for (let i = 0; i < 1000; i++) {
      const meta: WorkspaceMeta = {
        version: 1,
        phase: pick(r, ['dump', 'triage', 'agenda'] as const),
        triageQueue: list(),
        nowOrder: list(),
        laterOrder: list(),
      };
      const markdown = serializeWorkspaceMetaMarkdown(meta);
      const parsed = parseWorkspaceMetaMarkdown(markdown);
      expect(parsed, markdown).not.toBeNull();
      expect(parsed!.phase).toBe(meta.phase);
      // Serialization is a fixed point after one parse.
      expect(serializeWorkspaceMetaMarkdown(parsed!)).toBe(serializeWorkspaceMetaMarkdown(parseWorkspaceMetaMarkdown(serializeWorkspaceMetaMarkdown(parsed!))!));
    }
    const fragments = [
      '---', 'type: "stream-and-stones-workspace"', 'version: 1', 'phase: "agenda"', '## Now',
      '## Triage', '## Later', '## External', '- [[a]]', '- `x`: {"externalPath":"p"}', '- `y`: {',
      '{"a":1}', '\ufeff', '\r\n', '[[', ']]', '- [[a|b#c]]', '- `z`: null', '- `w`: []', '',
    ];
    for (let i = 0; i < 3000; i++) {
      const n = Math.floor(r() * 12);
      const text = Array.from({ length: n }, () => pick(r, fragments)).join(r() < 0.5 ? '\n' : '\r\n');
      const parsed = parseWorkspaceMetaMarkdown(text);
      if (parsed !== null) {
        expect(['dump', 'triage', 'agenda']).toContain(parsed.phase);
        expect(Array.isArray(parsed.nowOrder)).toBe(true);
        expect(Array.isArray(parsed.triageQueue)).toBe(true);
        expect(Array.isArray(parsed.laterOrder)).toBe(true);
      }
    }
  });
});
