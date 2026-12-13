# 5-Minute Verification Guide ("Does It Work?")

You don't need to read source code or install Obsidian to verify that **Stream & Stones** works end-to-end. Pick any level below depending on how much time you have.

---

## 1. Fastest Check — One-Command Automated Verification (10 seconds)

Run this single command from the repository folder:

```bash
npm install
npm run verify
```

**What it does:** Creates a real temporary folder on your disk, writes real flat `.md` task files, runs all **10 User Stories** (`US-01` through `US-10`) through the real Core Engine, Filesystem Adapter, and Vim TUI Controller, prints the actual calculated timelines, cleans up the temporary folder, and finishes with:

```text
ALL 10/10 USER STORIES VERIFIED!
```

---

## 2. Visual Click-Through Check — Browser Playground (2 minutes)

Zero Obsidian setup needed. Launch the local interactive playground:

```bash
npm run demo
```

Open **`http://127.0.0.1:4173/`** (or open [`demo/index.html`](../demo/index.html) directly) and check off these 6 quick actions:

- [ ] **1. Brain Dump creates instant `.md` files:** Switch Scenario to **Fresh Brain Dump**, type `Buy milk`, press **Enter**. Verify a new `.md` file appears immediately in the right-hand **Flat Markdown Vault** panel with `0 subfolders`.
- [ ] **2. Swipe Triage sorts without moving files:** Switch Scenario to **Swipe Triage Queue**. Drag the top card right (green glow → **Now**) and the next card left (purple glow → **Later**). Verify the file count stays flat in `StreamAndStones/`.
- [ ] **3. Ghost gap & `[STONE]` Stone work:** Switch Scenario to **Stream & Stones Showcase**. Verify you see:
  - `17:23` `Review release notes` (`30m`)
  - `17:53` dashed yellow **Ghost (7m)**
  - `18:00` purple **`[STONE] Team sync meeting`** (`30m`)
  - `18:30` `Ship v1 announcement` **`50m (20m + 2)`** (automatic subtask rollup! Press **`i`** on it to toggle the read-only **Task Inspector** with timed `Sub-Agenda preview:`.)
- [ ] **4. 1-Click Ghost Materialization + Undo:** Click the yellow **Ghost (7m)** card, type `Quick inbox check`, press **Enter**. Watch the Ghost become a real `.md` file in the right panel. Click **Undo** — watch the `.md` file vanish and the 7m Ghost return!
- [ ] **5. Present-Time Primacy:** Click **`+15m`** three times in the top clock bar (advancing past `18:00`). Watch the Ghost shrink and absorb, and watch the `[STONE]` Stone shift forward to start at the current simulated clock!
- [ ] **6. External Markdown Sync:** Click `Review release notes`, edit `duration: 30` → `duration: 15` in the right-hand YAML editor, and click **Save External Edit**. Watch the Agenda immediately update to `15m`!

---

## 3. Terminal Client (TUI) Check (1 minute)

Seed a sample workspace of flat `.md` files and inspect it from your terminal:

```bash
npm run seed-demo
node dist/tui/cli.js ./demo-tasks --dump-timeline
```

You should see the calculated timeline printed immediately. Then launch the interactive Vim TUI:

```bash
npm run tui -- ./demo-tasks
```

Quick checks inside the TUI:
- [ ] Press `j` / `k` to move through slots and `i` to open the **Task Inspector** (shows linked subtasks, rollup math, and a read-only `Sub-Agenda preview:` line with child start times).
- [ ] Press `+` / `-` to step a task's duration and watch timestamps recalculate live.
- [ ] Highlight a `[GHOST]` slot and press `m` to materialize it; press `u` to undo.
- [ ] Press `L` to open the **Later** drawer, `l` to promote a task to Now, or `D` / `Delete` to remove a deferred task non-destructively (`u` to undo).
- [ ] Press `?` to view the full keybinding help screen, then `q` to quit.

Or run the automated **9-check live PTY E2E suite** against the compiled TUI binary (`dist/tui/cli.js`):

```bash
npm run verify:tui
```

Verifies Brain Dump, fast `Esc` Vim chords, Triage, Stone/Ghost + disk-synced Undo/Redo, `completedAt` pinning, Hide Done, Arrange Mode (`M`), Mark/Group/Sub-Agenda/Elevate (`v`/`p`/`U`), Load File fuzzy/`^t` folder tree + Replace snapshot, unclipped `80×24` footers, `fs.watch` live reload, `hu`/`de` locales at `80×24` and `40×14`, and shared-vault `quickAddScope` read-only external Quick-Add + Undo.

---

## 4. Real Obsidian Plugin Check (via Obsidian CLI — 10 seconds)

If you have Obsidian running with the **Obsidian CLI** (`obsidian`) enabled:

```bash
# Build, install, enable, and live-reload into your active vault
npm run obsidian:deploy -- --open

# Run automated 11-check E2E verification inside the real Obsidian app
# (uses an isolated temporary folder and cleans up automatically)
npm run verify:obsidian
```

To also capture real Obsidian screenshots of all 3 phases during verification:

```bash
npm run verify:obsidian -- --screenshots ./obsidian-screenshots
```

Or install manually without Obsidian CLI:

```bash
npm run build:obsidian
```

1. Copy `dist/obsidian-plugin/` (`main.js`, `manifest.json`, `styles.css`) into `<your-vault>/.obsidian/plugins/stream-and-stones/`.
2. Enable **Stream & Stones** in **Settings → Community Plugins**.
3. Click the **waves icon** in the ribbon to open the 3-phase view.
4. Capture a thought in Phase 1 and confirm the flat `.md` file appears immediately inside `<your-vault>/StreamAndStones/`.
5. Edit that `.md` file directly in Obsidian (change `duration: 30` to `duration: 45`) and confirm the Stream & Stones view updates automatically.

---

## 5. Full Engineering Test Suite

```bash
npm run typecheck && npm test && npm run build && npm run build:obsidian && npm run build:demo && npm run verify && npm run verify:tui
```

All TypeScript checks, unit/integration tests (Core purity, Timeline, Graph BFS, Parser, State Machine, FS Adapter, Vim TUI, Obsidian Adapter/UI/Plugin, Browser Demo), bundles, and end-to-end User Story checks should pass with exit code `0`.
