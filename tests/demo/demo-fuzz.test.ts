import { describe, expect, it, vi } from 'vitest';
import { PersistentEngine } from '../../src/adapters/persistent-engine.js';
import {
  AGENDA_HISTORY_FILENAME,
  WORKSPACE_META_FILENAME,
} from '../../src/core/index.js';
import {
  BrowserMemoryVault,
  DEMO_SCENARIOS,
  DEMO_TASKS_FOLDER,
  bootstrapDemoApp,
  getDemoScenario,
  parseLocalIso,
  seedBrowserVault,
  type DemoScenarioId,
} from '../../src/demo/index.js';
import { ObsidianVaultRepository } from '../../src/obsidian/index.js';

// Deterministic Mulberry32 PRNG
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve();
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function normRefPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
}

class MiniDemoElement {
  public readonly tagName: string;
  public id = '';
  public className = '';
  public textContent: string | null = '';
  public value = '';
  public placeholder = '';
  public type = '';
  public title = '';
  public disabled = false;
  public hidden = false;
  public tabIndex = 0;
  public selectionStart: number | null = null;
  public selectionEnd: number | null = null;
  public scrollTop = 0;
  public scrollHeight = 320;
  public clientHeight = 200;
  public parent: MiniDemoElement | null = null;
  public isRoot = false;
  public readonly children: MiniDemoElement[] = [];
  public readonly attrs = new Map<string, string>();
  public readonly listeners = new Map<string, Array<(ev: any) => void>>();
  public readonly dataset: Record<string, string> = {};
  public readonly style: Record<string, string> = {
    transform: '',
    opacity: '',
    display: '',
    height: '',
    left: '',
    top: '',
  };
  private readonly classes = new Set<string>();
  public readonly classList = {
    add: (...t: string[]) => {
      for (const s of t) if (s.trim()) this.classes.add(s.trim());
    },
    remove: (...t: string[]) => {
      for (const s of t) this.classes.delete(s);
    },
    toggle: (t: string, force?: boolean) => {
      const next = force ?? !this.classes.has(t);
      if (next) this.classes.add(t);
      else this.classes.delete(t);
      return next;
    },
    contains: (t: string) => this.classes.has(t),
  };

  constructor(
    tagName: string,
    private readonly ownerDoc: MiniDemoDocument,
  ) {
    this.tagName = tagName.toUpperCase();
  }

  get firstChild(): MiniDemoElement | null {
    return this.children[0] ?? null;
  }

  get parentElement(): MiniDemoElement | null {
    return this.parent;
  }

  get isConnected(): boolean {
    let cur: MiniDemoElement | null = this;
    while (cur) {
      if (cur.isRoot) return true;
      cur = cur.parent;
    }
    return false;
  }

  set innerHTML(_v: string) {
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
  }

  appendChild<T extends MiniDemoElement>(child: T): T {
    if (child.parent) child.parent.removeChild(child);
    child.parent = this;
    this.children.push(child);
    return child;
  }

  removeChild<T extends MiniDemoElement>(child: T): T {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parent = null;
      if (this.ownerDoc.activeElement && child.contains(this.ownerDoc.activeElement)) {
        this.ownerDoc.activeElement = null;
      }
    }
    return child;
  }

  remove(): void {
    this.parent?.removeChild(this);
  }

  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
    if (k === 'id') this.id = v;
  }

  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }

  addEventListener(type: string, fn: (ev: any) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  removeEventListener(type: string, fn: (ev: any) => void): void {
    const arr = this.listeners.get(type);
    if (!arr) return;
    this.listeners.set(
      type,
      arr.filter((f) => f !== fn),
    );
  }

  focus(): void {
    if (!this.isConnected) return;
    this.ownerDoc.activeElement = this;
    this.dispatch('focus', {}, false);
  }

  blur(): void {
    if (this.ownerDoc.activeElement === this) this.ownerDoc.activeElement = null;
    this.dispatch('blur', {}, false);
  }

  setSelectionRange(s: number, e: number): void {
    this.selectionStart = s;
    this.selectionEnd = e;
  }

  contains(other: MiniDemoElement | null): boolean {
    if (!other) return false;
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }

  dispatch(type: string, extra: Record<string, unknown> = {}, bubble = true): void {
    let stopped = false;
    const ev = {
      type,
      target: this,
      preventDefault: () => {},
      stopPropagation: () => {
        stopped = true;
      },
      ...extra,
    };
    let cur: MiniDemoElement | null = this;
    while (cur) {
      for (const fn of [...(cur.listeners.get(type) ?? [])]) {
        fn(ev);
      }
      if (!bubble || stopped) break;
      cur = cur.parent;
    }
  }

  queryAll(pred: (el: MiniDemoElement) => boolean): MiniDemoElement[] {
    const out: MiniDemoElement[] = [];
    const walk = (n: MiniDemoElement): void => {
      if (pred(n)) out.push(n);
      for (const c of n.children) walk(c);
    };
    walk(this);
    return out;
  }
}

class MiniDemoDocument {
  public activeElement: MiniDemoElement | null = null;
  public readonly documentElement: MiniDemoElement;
  public readonly body: MiniDemoElement;
  private readonly docListeners = new Map<string, Array<(ev: any) => void>>();

  constructor() {
    this.documentElement = new MiniDemoElement('html', this);
    this.documentElement.isRoot = true;
    this.body = new MiniDemoElement('body', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): MiniDemoElement {
    return new MiniDemoElement(tag, this);
  }

  getElementById(id: string): MiniDemoElement | null {
    return this.documentElement.queryAll((el) => el.id === id)[0] ?? null;
  }

  addEventListener(type: string, fn: (ev: any) => void): void {
    const arr = this.docListeners.get(type) ?? [];
    arr.push(fn);
    this.docListeners.set(type, arr);
  }

  removeEventListener(type: string, fn: (ev: any) => void): void {
    const arr = this.docListeners.get(type);
    if (!arr) return;
    this.docListeners.set(
      type,
      arr.filter((f) => f !== fn),
    );
  }

  dispatchDocument(type: string, extra: Record<string, unknown> = {}): void {
    const ev = {
      type,
      target: this.body,
      preventDefault: () => {},
      stopPropagation: () => {},
      ...extra,
    };
    for (const fn of [...(this.docListeners.get(type) ?? [])]) {
      fn(ev);
    }
  }

  listenerCount(): number {
    let total = 0;
    for (const arr of this.docListeners.values()) total += arr.length;
    return total;
  }
}

describe('Fuzz: src/demo/ (BrowserMemoryVault, scenarios, parseLocalIso & bootstrapDemoApp)', () => {
  it('1. fuzzes BrowserMemoryVault file, folder, adapter, dotfile, .MD, and self-unsubscribing event invariants against a reference Map', async () => {
    const rng = createRng(0xde40_0001);
    const vault = new BrowserMemoryVault();
    const refFiles = new Map<string, string>();

    const candidatePaths = [
      'StreamAndStones/task-1.md',
      '///StreamAndStones//task-2.md///',
      'StreamAndStones\\win-task.MD',
      'Notes/Sub/deep.md',
      'Notes/Sub/.hidden',
      'Notes/.md',
      `StreamAndStones/${WORKSPACE_META_FILENAME}`,
      `StreamAndStones/${AGENDA_HISTORY_FILENAME}`,
      'StreamAndStones/.stream-and-stones.json',
      'assets/diagram.png',
      'toString.md',
      'constructor/valueOf.md',
    ];

    // Empty paths must always reject cleanly without mutating state
    for (const emptyPath of ['', '/', '///', '\\\\']) {
      await expect(vault.create(emptyPath, 'x')).rejects.toThrow();
      await expect(vault.adapter.write(emptyPath, 'x')).rejects.toThrow();
      await expect(vault.writeExternalFile(emptyPath, 'x')).rejects.toThrow();
    }
    expect(vault.listAllFiles()).toEqual([]);

    // Nested createFolder ensures parent folder entries exist; empty rmdir is a safe no-op
    await vault.createFolder('Deep/Nested/Folder');
    expect(vault.getAbstractFileByPath('Deep')).not.toBeNull();
    expect(vault.getAbstractFileByPath('Deep/Nested')).not.toBeNull();
    expect(vault.getAbstractFileByPath('Deep/Nested/Folder')).not.toBeNull();
    await vault.adapter.rmdir!('', true);
    expect(vault.getAbstractFileByPath('Deep/Nested/Folder')).not.toBeNull();
    vault.clear();

    // Modifying a non-existent file must throw cleanly
    await expect(
      vault.modify(
        { path: 'missing.md', name: 'missing.md', basename: 'missing', extension: 'md' },
        'nope',
      ),
    ).rejects.toThrow('File not found');

    for (let step = 0; step < 320; step++) {
      // Attach a one-shot listener that unsubscribes itself mid-emit to verify safe iteration
      const onceRef = vault.on('create', () => {
        vault.offref(onceRef);
      });
      const unsubChange = vault.onChange(() => {
        unsubChange();
      });

      const rawPath = pick(rng, candidatePaths);
      const clean = normRefPath(rawPath);
      const content = `content-${step}-${randInt(rng, 0, 999)}`;
      const op = randInt(rng, 0, 7);

      if (op === 0) {
        const created = await vault.create(rawPath, content);
        refFiles.set(clean, content);
        expect(created.path).toBe(clean);
      } else if (op === 1) {
        await vault.adapter.write(rawPath, content);
        refFiles.set(clean, content);
      } else if (op === 2) {
        const ext = await vault.writeExternalFile(rawPath, content);
        refFiles.set(clean, content);
        expect(ext.path).toBe(clean);
      } else if (op === 3) {
        const abs = vault.getAbstractFileByPath(rawPath);
        if (refFiles.has(clean) && abs && 'extension' in abs) {
          await vault.modify(abs, content);
          refFiles.set(clean, content);
        }
      } else if (op === 4) {
        await vault.adapter.remove!(rawPath);
        refFiles.delete(clean);
      } else if (op === 5) {
        // Delete file or folder via vault.delete
        if (rng() < 0.25) {
          const folder = pick(rng, ['Notes/Sub', 'Notes', 'StreamAndStones']);
          await vault.createFolder(folder);
          const folderAbs = vault.getAbstractFileByPath(folder);
          if (folderAbs && !('extension' in folderAbs)) {
            await vault.delete(folderAbs);
            for (const k of [...refFiles.keys()]) {
              if (k.startsWith(`${folder}/`)) refFiles.delete(k);
            }
          }
        } else {
          await vault.delete({ path: rawPath, name: 'x' });
          refFiles.delete(clean);
        }
      } else if (op === 6) {
        const folder = pick(rng, ['Notes/Sub', 'constructor']);
        const recursive = rng() < 0.7;
        await vault.adapter.rmdir!(folder, recursive);
        if (recursive) {
          for (const k of [...refFiles.keys()]) {
            if (k === folder || k.startsWith(`${folder}/`)) refFiles.delete(k);
          }
        }
      } else if (rng() < 0.05) {
        vault.clear();
        refFiles.clear();
      }

      vault.offref(onceRef);
      unsubChange();

      // Invariant 1: listAllFiles matches reference Map sorted lexicographically
      const listed = vault.listAllFiles();
      const expectedPaths = [...refFiles.keys()].sort((a, b) => a.localeCompare(b));
      expect(listed.map((e) => e.path)).toEqual(expectedPaths);
      for (const entry of listed) {
        expect(entry.content).toBe(refFiles.get(entry.path));
        expect(vault.readRaw(entry.path)).toBe(entry.content);
        expect(await vault.adapter.exists(entry.path)).toBe(true);
      }

      // Invariant 2: getMarkdownFiles includes .md / .MD files with non-empty basename (excludes bare `.md` & `.hidden`)
      const mdFiles = vault.getMarkdownFiles();
      for (const mf of mdFiles) {
        expect(mf.extension).toBe('md');
        expect(mf.basename.length).toBeGreaterThan(0);
        expect(refFiles.has(mf.path)).toBe(true);
      }
      expect(mdFiles.some((f) => f.name === '.md' || f.name === '.hidden')).toBe(false);
    }
  });

  it('2. fuzzes parseLocalIso calendar/clock bounds & seedBrowserVault across custom/root folders', async () => {
    const rng = createRng(0xde40_0002);
    const hostileIsos = [
      '',
      '   ',
      'not-a-date',
      '2026-00-10T10:00:00',
      '2026-13-10T10:00:00',
      '2026-02-29T12:00:00', // 2026 is not a leap year!
      '2024-02-29T12:00:00', // 2024 IS a leap year!
      '2026-04-31T12:00:00', // April has 30 days!
      '2026-11-21T24:00:00',
      '2026-11-21T17:60:00',
      '2026-11-21T17:23:60',
      '2026-99-99T99:99:99',
      '2026-11-21T08:05',
      '  2026-12-06T02:40:27  ',
    ];

    for (const raw of hostileIsos) {
      const d = parseLocalIso(raw);
      expect(Number.isNaN(d.getTime()), `parseLocalIso(${JSON.stringify(raw)}) finite`).toBe(false);
    }
    // Non-leap 2026-02-29 must fall back to 2026-11-21 17:23 rather than silently rolling to March 1!
    const nonLeap = parseLocalIso('2026-02-29T12:00:00');
    expect(nonLeap.getMonth()).toBe(10);
    expect(nonLeap.getDate()).toBe(21);
    const validLeap = parseLocalIso('2024-02-29T12:00:00');
    expect(validLeap.getFullYear()).toBe(2024);
    expect(validLeap.getMonth()).toBe(1);
    expect(validLeap.getDate()).toBe(29);

    for (let i = 0; i < 300; i++) {
      const y = randInt(rng, 1990, 2040);
      const m = randInt(rng, 0, 15);
      const day = randInt(rng, 0, 35);
      const h = randInt(rng, 0, 28);
      const min = randInt(rng, 0, 70);
      const sec = randInt(rng, 0, 70);
      const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      const d = parseLocalIso(iso);
      expect(Number.isNaN(d.getTime())).toBe(false);
    }

    // Non-string inputs handled gracefully
    for (const bad of [null, undefined, 123, {}, []] as unknown as string[]) {
      expect(Number.isNaN(parseLocalIso(bad).getTime())).toBe(false);
    }

    // Fuzz getDemoScenario & seedBrowserVault across custom/root/slashed folders
    const vault = new BrowserMemoryVault();
    for (const folder of ['', '/', 'Custom', 'Deep/Nested/Vault', DEMO_TASKS_FOLDER]) {
      for (const sc of DEMO_SCENARIOS) {
        await seedBrowserVault(vault, sc, folder);
        const repo = new ObsidianVaultRepository(vault, folder);
        const { engine, warnings } = await PersistentEngine.open(repo);
        expect(warnings).toEqual([]);
        expect(Object.keys(engine.state.tasks)).toHaveLength(sc.tasks.length);
        expect(engine.state.phase).toBe(sc.meta.phase);
      }
    }
    expect(getDemoScenario('toString' as DemoScenarioId).id).toBe('showcase');
  });

  it('3. fuzzes full headless bootstrapDemoApp interactive sessions, scenario switch races, live clock, external edits & dispose', async () => {
    const rng = createRng(0xde40_0003);
    const doc = new MiniDemoDocument();

    const makeEl = (tag: string, id: string): MiniDemoElement => {
      const el = doc.createElement(tag);
      el.id = id;
      doc.body.appendChild(el);
      return el;
    };

    const scenarioSelect = makeEl('select', 'demo-scenario-select');
    makeEl('div', 'demo-scenario-desc');
    const clockReadout = makeEl('span', 'demo-clock-readout');
    const minus5 = makeEl('button', 'clock-minus-5');
    const plus1 = makeEl('button', 'clock-plus-1');
    const plus5 = makeEl('button', 'clock-plus-5');
    const plus15 = makeEl('button', 'clock-plus-15');
    const liveBtn = makeEl('button', 'clock-live');
    const vaultToggle = makeEl('button', 'demo-vault-toggle');
    const resetBtn = makeEl('button', 'demo-reset-btn');
    const themeBtn = makeEl('button', 'demo-theme-btn');
    const bannerEl = makeEl('div', 'demo-caption-banner');
    const demoGrid = makeEl('main', 'demo-grid');
    const pluginMount = doc.createElement('div');
    pluginMount.id = 'sns-plugin-mount';
    demoGrid.appendChild(pluginMount);
    const vaultPane = doc.createElement('aside');
    vaultPane.id = 'demo-pane-vault';
    demoGrid.appendChild(vaultPane);
    makeEl('span', 'vault-file-count');
    const fileListEl = makeEl('div', 'vault-file-list');
    makeEl('code', 'vault-selected-path');
    const saveExternalBtn = makeEl('button', 'vault-save-external');
    const fileEditorEl = makeEl('textarea', 'vault-file-editor');
    makeEl('div', 'vault-external-status');

    const activeIntervals = new Set<ReturnType<typeof setInterval>>();
    const prevWindow = (globalThis as any).window;
    const prevDoc = (globalThis as any).document;

    (globalThis as any).document = doc;
    (globalThis as any).window = {
      location: { search: '?scenario=showcase&theme=light&clock=2026-02-29T99:99&banner=Hello' },
      innerWidth: 1024,
      innerHeight: 768,
      setInterval: (fn: () => void, ms: number) => {
        const id = setInterval(fn, ms);
        activeIntervals.add(id);
        return id;
      },
      clearInterval: (id: ReturnType<typeof setInterval>) => {
        activeIntervals.delete(id);
        clearInterval(id);
      },
    };

    try {
      const handle = await bootstrapDemoApp();
      expect((globalThis as any).window.__SNS_DEMO__).toBe(handle);
      expect(doc.documentElement.dataset.theme).toBe('light');
      expect(bannerEl.textContent).toBe('Hello');
      expect(clockReadout.textContent).toContain('17:23');

      // 1. Concurrent loadScenario race: fire 4 overlapping scenario loads at once!
      // Serialized queue + sequence guard must guarantee zero ghost files from superseded scenarios.
      await Promise.all([
        handle.loadScenario('triage'),
        handle.loadScenario('collision'),
        handle.loadScenario('fresh'),
        handle.loadScenario('showcase'),
      ]);
      await flushAsync();
      const showcaseScenario = getDemoScenario('showcase');
      expect(handle.getViewModel().getSnapshot().phase).toBe('agenda');
      expect(Object.keys(handle.getViewModel().engine.state.tasks)).toHaveLength(
        showcaseScenario.tasks.length,
      );
      expect(
        handle
          .getVault()
          .listAllFiles()
          .filter((e) => !e.isMeta),
      ).toHaveLength(showcaseScenario.tasks.length);

      // 2. Toggle Live clock ON, then call setClockIso -> must stop live timer cleanly!
      liveBtn.dispatch('click');
      expect(activeIntervals.size).toBe(1);
      expect(clockReadout.textContent).toContain('(live)');
      handle.setClockIso('2026-11-21T17:30:00');
      expect(activeIntervals.size).toBe(0);
      expect(clockReadout.textContent).toBe('17:30 (sim)');

      // 3. Hostile advanceMinutes(NaN / Infinity) must never corrupt clockReadout into NaN:NaN
      for (const badDelta of [NaN, Infinity, -Infinity]) {
        handle.advanceMinutes(badDelta);
        expect(clockReadout.textContent).not.toContain('NaN');
      }

      // 3b. Interactive Load .md picker (`f` / button): opens modal, ranks link-bearing/snapshot files first,
      // supports fuzzy filtering + keyboard nav + Enter load (never silently failing on leaf `clean-up-backlog.md`), and Escape dismiss
      pluginMount.dispatch('keydown', { key: 'f', target: pluginMount });
      await flushAsync();
      let picker = doc.body.queryAll((el) => el.getAttribute('data-role') === 'demo-load-picker')[0];
      expect(picker).toBeDefined();
      const pickerItems = picker!.queryAll(
        (el) => el.getAttribute('data-role') === 'demo-load-picker-item',
      );
      expect(pickerItems.length).toBe(showcaseScenario.tasks.length);
      // Top item in Showcase before any snapshot export is `Ship v1 announcement` (which has 2 wikilinks)
      expect(pickerItems[0]!.getAttribute('data-path')).toContain('ship-v1-announcement.md');

      // Escape dismisses cleanly
      const pickerInput = picker!.queryAll(
        (el) => el.getAttribute('data-role') === 'demo-load-picker-input',
      )[0]!;
      pickerInput.dispatch('keydown', { key: 'Escape' });
      expect(
        doc.body.queryAll((el) => el.getAttribute('data-role') === 'demo-load-picker'),
      ).toHaveLength(0);

      // Reopen, filter by "Ship v1", and press Enter -> loads linked subtasks and opens Replace/Append banner!
      pluginMount.dispatch('keydown', { key: 'f', target: pluginMount });
      picker = doc.body.queryAll((el) => el.getAttribute('data-role') === 'demo-load-picker')[0]!;
      const pickerInput2 = picker.queryAll(
        (el) => el.getAttribute('data-role') === 'demo-load-picker-input',
      )[0]!;
      pickerInput2.value = 'Ship v1';
      pickerInput2.dispatch('input');
      pickerInput2.dispatch('keydown', { key: 'Enter' });
      await flushAsync();
      expect(
        doc.body.queryAll((el) => el.getAttribute('data-role') === 'demo-load-picker'),
      ).toHaveLength(0);
      expect(handle.getViewModel().getSnapshot().pendingTriagePrompt).not.toBeNull();
      await handle.loadScenario('showcase');
      await flushAsync();

      // 3c. Simulated Demo clock propagates into PersistentEngine & agenda-history.md (161)
      handle.setClockIso('2026-11-21T17:42:00');
      const demoEngine = handle.getViewModel().engine;
      demoEngine.setRecordAgendaHistory(true);
      await handle.getViewModel().appendThought('Simulated History Check', { target: 'now-after' });
      await demoEngine.flush();
      const demoHistory = handle.getVault().readRaw(`StreamAndStones/${AGENDA_HISTORY_FILENAME}`) ?? '';
      expect(demoHistory).toContain('## 2026-11-21');
      expect(demoHistory).toContain('`17:42`');
      expect(demoHistory).toContain('Simulated History Check');
      await handle.loadScenario('showcase');
      await flushAsync();

      // 4. Randomized interactive fuzz loop across Demo controls, Vault Inspector, Task Menu & Renderer
      for (let step = 0; step < 60; step++) {
        const act = randInt(rng, 0, 10);
        if (act === 0) {
          pick(rng, [minus5, plus1, plus5, plus15]).dispatch('click');
        } else if (act === 1) {
          themeBtn.dispatch('click');
          expect(['light', 'dark']).toContain(doc.documentElement.dataset.theme);
        } else if (act === 2) {
          vaultToggle.dispatch('click');
          expect(demoGrid.classList.contains('is-solo')).toBe(vaultPane.hidden);
        } else if (act === 3) {
          const fileBtns = fileListEl.queryAll((el) => el.tagName === 'BUTTON');
          if (fileBtns.length > 0) {
            pick(rng, fileBtns).dispatch('click');
          }
        } else if (act === 4) {
          if (!saveExternalBtn.disabled && fileEditorEl.value) {
            fileEditorEl.value = fileEditorEl.value.replace('duration: 30', 'duration: 25');
            saveExternalBtn.dispatch('click');
            await new Promise<void>((r) => setTimeout(r, 100));
          }
        } else if (act === 5) {
          // Open Task Menu with NaN coordinates -> menu left/top must still be finite px!
          const menuBtns = pluginMount.queryAll(
            (el) => el.getAttribute('data-action') === 'task-menu',
          );
          if (menuBtns.length > 0) {
            menuBtns[0]!.dispatch('click', { clientX: NaN, clientY: Infinity });
            const demoMenu = doc.body.queryAll((el) =>
              el.className.includes('sns-demo-task-menu'),
            )[0];
            if (demoMenu) {
              expect(demoMenu.style.left).not.toContain('NaN');
              expect(demoMenu.style.top).not.toContain('NaN');
              if (rng() < 0.5 && demoMenu.children.length > 0) {
                pick(rng, demoMenu.children).dispatch('click');
              } else {
                doc.dispatchDocument('keydown', { key: 'Escape' });
              }
            }
          }
        } else if (act === 6) {
          // Export or Load file via keyboard shortcut on mounted renderer
          pluginMount.dispatch('keydown', {
            key: rng() < 0.5 ? 'E' : 'f',
            shiftKey: rng() < 0.5,
            target: pluginMount,
          });
        } else if (act === 7) {
          scenarioSelect.value = pick(rng, ['showcase', 'triage', 'collision', 'fresh']);
          scenarioSelect.dispatch('change');
        } else if (act === 8) {
          resetBtn.dispatch('click');
        } else if (act === 9) {
          handle.setBanner(rng() < 0.5 ? null : `Step ${step}`);
          handle.selectFile('toString');
        } else {
          handle.setTheme(rng() < 0.5 ? 'light' : 'dark');
        }
        await flushAsync();
        expect(clockReadout.textContent).not.toContain('NaN');
      }

      // Arm live clock & task menu right before dispose() -> dispose must clean up everything!
      liveBtn.dispatch('click');
      const menuBtns = pluginMount.queryAll((el) => el.getAttribute('data-action') === 'task-menu');
      menuBtns[0]?.dispatch('click', { clientX: 50, clientY: 60 });

      handle.dispose();
      handle.dispose(); // idempotent
      expect(activeIntervals.size).toBe(0);
      expect(doc.listenerCount()).toBe(0);
      expect(pluginMount.children.length).toBe(0);
      expect((globalThis as any).window.__SNS_DEMO__).toBeUndefined();

      // Post-dispose control clicks & handle calls must be complete no-ops (no leaked timers/DOM)
      const themeAfterDispose = doc.documentElement.dataset.theme;
      liveBtn.dispatch('click');
      plus5.dispatch('click');
      themeBtn.dispatch('click');
      saveExternalBtn.dispatch('click');
      scenarioSelect.value = 'triage';
      scenarioSelect.dispatch('change');
      handle.setTheme(themeAfterDispose === 'light' ? 'dark' : 'light');
      handle.setBanner('Should not render');
      await flushAsync();
      expect(activeIntervals.size).toBe(0);
      expect(doc.documentElement.dataset.theme).toBe(themeAfterDispose);
      expect(pluginMount.children.length).toBe(0);
    } finally {
      for (const id of activeIntervals) clearInterval(id);
      if (prevWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWindow;
      if (prevDoc === undefined) delete (globalThis as any).document;
      else (globalThis as any).document = prevDoc;
    }
  });
});
