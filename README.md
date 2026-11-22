# Stream & Stones (`stream-and-stones`)

A calm, deterministic daily planner powered by plain flat Markdown (`.md`) files — available as an **Interactive Browser Playground**, a **Vim Terminal Client (TUI)**, and an **Obsidian Plugin**.

![Stream & Stones Obsidian & Playground Walkthrough](docs/media/demo-obsidian-walkthrough.gif)

---

## Try It & Verify It Works in 60 Seconds

| Goal | Command / Link |
|---|---|
| **Try visually in your browser (zero Obsidian setup)** | `npm install && npm run demo` → open `http://127.0.0.1:4173/` (or open [demo/index.html](demo/index.html)) |
| **Verify all 10 user stories automatically (10 sec)** | `npm run verify` |
| **Deploy & live-verify in real Obsidian Desktop via Obsidian CLI** | `npm run obsidian:deploy -- --open` and `npm run verify:obsidian` |
| **Live-verify Obsidian Mobile + CDP touch, viewports, 4x CPU & flash I/O** | `npm run verify:mobile` (see [docs/MOBILE-TESTING-EVALUATION.md](docs/MOBILE-TESTING-EVALUATION.md)) |
| **Publish new version to GitHub Releases for Obsidian BRAT (mobile phones)** | `npm run release:brat` |
| **Try the interactive Vim TUI with sample tasks** | `npm run seed-demo && npm run tui -- ./demo-tasks` |
| **Read the User Manual** | [docs/USER-MANUAL.md](docs/USER-MANUAL.md) |
| **Browse Simple User Stories (US-01 – US-10)** | [docs/USER-STORIES.md](docs/USER-STORIES.md) |
| **Follow the 5-Minute Verification Checklist** | [docs/VERIFY.md](docs/VERIFY.md) |
| **Read the Checkpoint v1 Architecture Spec (HU)** | [docs/checkpoint-v1-csomag.md](docs/checkpoint-v1-csomag.md) |

---

## Screenshots & Demos

### Obsidian Plugin & Browser Playground (3-Phase Flow)

| Phase 1: Brain Dump (Instant `.md` files) | Phase 2: Touch / Pointer Swipe Triage |
|---|---|
| ![Brain Dump](docs/media/obsidian-01-brain-dump.png) | ![Swipe Triage](docs/media/obsidian-02-swipe-triage.png) |

| Phase 3: Agenda (Ghost gap, `[STONE]` & Rollup) | 1-Click Ghost Materialization & Later Drawer |
|---|---|
| ![Agenda Stream and Stones](docs/media/obsidian-03-agenda-stream-and-stones.png) | ![Ghost Materialized and Later Drawer](docs/media/obsidian-04-ghost-materialized-and-later.png) |

### Interactive Vim Terminal Client (TUI)

![Vim TUI Walkthrough](docs/media/demo-tui-walkthrough.gif)

| Brain Dump (`1`) | Triage (`2`) | Agenda + Task Inspector (`3`, `i`) |
|---|---|---|
| ![TUI Brain Dump](docs/media/tui-01-brain-dump.png) | ![TUI Triage](docs/media/tui-02-triage.png) | ![TUI Agenda Inspector](docs/media/tui-03-agenda-inspector.png) |

---

## Architecture (Hexagonal / Checkpoint v1)

- **Zero-dependency core (`src/core/`)** — no Obsidian API, no Node `fs`, no browser/Node globals.
  - **Timeline Calculator (`calculateTimeline`)** — Stream & Stones engine with present-time primacy, stone-stone collision resolution, strict liquid task ordering (no Tetris jumping), full stone jumps, and ephemeral Ghost slots.
  - **Graph Walker (`calculateRollupDuration`, `getReachableTodoDescendants`)** — queue-based BFS rollup duration with cycle protection and `status: todo` filtering.
  - **Parser & Serializer (`parseTaskMarkdown`, `serializeTaskMarkdown`)** — strict YAML frontmatter schema and wikilink extraction.
  - **In-Memory State Machine (`CoreStateMachine`)** — 3-phase workflow (Brain Dump → Triage → Agenda) with Undo/Redo, reordering, Later ↔ Now transitions, title/body editing, and Ghost materialization.
  - **Storage Ports & Time Utilities (`TaskRepository`, `reconcileEngineState`, `parseDueInput`)** — clean hexagonal boundary for persistence adapters.
- **Direct File IO Adapter (`src/adapters/`)** — flat `.md` file persistence (`FsTaskRepository` + `PersistentEngine`) with atomic writes, immediate file creation on Brain Dump, `.stream-and-stones.json` ordering metadata, disk reload reconciliation (`reload()`), and zero `now/` or `later/` folder moves.
- **Interactive TUI Client (`src/tui/`)** — zero-dependency ANSI terminal UI with Vim keybindings across Brain Dump, Triage, and Agenda phases, live clock tick, viewport scrolling, task inspector (`i`), inline rename (`r`), disk reload (`R`), Stone anchoring (`HH:MM`), Ghost materialization, Later drawer, and scriptable CLI flags (`--dump-timeline`, `--json`, `--add`).
- **Obsidian Plugin (`src/obsidian/`, `obsidian/`)** — flat Vault persistence adapter (`ObsidianVaultRepository`), reactive ViewModel (`ObsidianViewModel`), debounced external Vault file-sync (`VaultSyncController`), interactive 3-phase DOM renderer (`StreamAndStonesViewRenderer`), plugin lifecycle/settings controller (`StreamAndStonesPluginController`), real Obsidian `Plugin`/`ItemView`/`PluginSettingTab` entry point (`src/obsidian/main.ts`), and bundle build script (`npm run build:obsidian` → `dist/obsidian-plugin/{main.js,manifest.json,styles.css}`).
- **Standalone Browser Playground (`src/demo/`, `demo/`)** — runs the exact `StreamAndStonesViewRenderer` + `ObsidianViewModel` + `ObsidianVaultRepository` in any browser with a simulated clock and a live Flat Markdown Vault Inspector.

---

## Commands

```bash
npm install
npm test                   # Run unit & integration test suite
npm run typecheck          # Strict TypeScript check
npm run verify             # End-to-end verification of all 10 User Stories on real .md files
npm run build              # Compile TypeScript to dist/
npm run build:obsidian     # Build installable Obsidian plugin to dist/obsidian-plugin/
npm run obsidian:deploy    # Build, install, enable & hot-reload in active Obsidian vault via Obsidian CLI
npm run verify:obsidian    # End-to-end live verification inside real Obsidian Desktop via Obsidian CLI
npm run verify:mobile      # End-to-end live Obsidian Mobile + CDP Touch/Viewport/CPU/Flash-I/O verification
npm run release:brat       # Bump version, build, validate & publish GitHub Release for Obsidian BRAT
npm run build:demo         # Build standalone browser playground to demo/
npm run demo               # Launch interactive browser playground at http://127.0.0.1:4173/
npm run seed-demo          # Seed sample flat .md tasks into ./demo-tasks
npm run tui -- ./tasks     # Open interactive Vim TUI on any flat folder
node dist/tui/cli.js ./tasks --add "Quick thought"
node dist/tui/cli.js ./tasks --dump-timeline
node dist/tui/cli.js ./tasks --dump-timeline --json
```

### Installing the Obsidian Plugin

**With Obsidian CLI (automatic build, install, enable & hot-reload):**

```bash
npm run obsidian:deploy -- --open
```

Pass `--vault "<VaultName>"` to target a specific vault. Run `npm run verify:obsidian` to execute a full 9-check live end-to-end verification (DOM, flat `.md` creation, pointer swipe triage, Ghost/Stone/Rollup, `obsidian property:set` external Vault sync, Ghost materialization + Undo, CSS/layout checks, and zero `dev:errors`) inside your running Obsidian instance using an isolated temporary folder that is cleaned up automatically.

**Manual installation:** Run `npm run build:obsidian` and copy `dist/obsidian-plugin/` into `<your-vault>/.obsidian/plugins/stream-and-stones/`. Enable **Stream & Stones** in Obsidian Settings → Community Plugins.

---

## TUI Keybindings (Vim)

| Phase | Key | Action |
|---|---|---|
| Global | `1` / `2` / `3` & `Alt+1/2/3` | Switch phase (Brain Dump / Triage / Agenda); `Alt+1/2/3` works even while typing |
| Global | `Tab` / `Shift+Tab` | Cycle phase forward / backward from anywhere |
| Global | `u` / `Ctrl+r` | Undo / Redo (synced to `.md` files) |
| Global | `L` / `R` | Toggle Later drawer / Reload Markdown tasks from disk |
| Global | `?` / `q` / `Ctrl+c` | Toggle Help / Quit (with `[y/N]` confirmation) / Immediate quit |
| Brain Dump | `Enter` / `Ctrl+w` / `Ctrl+u` | Capture thought as `.md` / Delete word / Clear line |
| Brain Dump | `Esc` → `2`/`3` (`i` to resume) | Exit typing into Normal mode (preserve draft, switch phase, `L`, `?`, `q`) |
| Brain Dump | `done` + `Enter`, `Esc Esc`, `Ctrl+d` | Finish Brain Dump → Triage / Agenda |
| Triage | `l` / `→` | Swipe Right → Now (Agenda) |
| Triage | `h` / `←` | Swipe Left → Later |
| Triage | `+` / `-` / `x` | Step duration / Mark card done |
| Triage | `A` / `a` / `r` / `o` | Accept All / Add next in queue / Rename card / Open note |
| Agenda | `j` / `k` / `g` / `G` / `^d` / `^u` | Navigate timeline slots (line / ends / half-page) |
| Agenda | `a` | Quick-add directly below cursor |
| Agenda | `/` / `n` / `N` | Search & jump to task / Next & previous match |
| Agenda | `J` / `K` | Reorder selected liquid task down / up |
| Agenda | `+` / `-` (`]` / `[`) | Step duration along discrete UX scale |
| Agenda | `s` / `S` | Toggle Stone at current position / Reschedule Stone (`HH:MM`) |
| Agenda | `o` / `r` / `i` | Open `.md` in `$EDITOR` / Rename / Toggle inspector |
| Agenda | `m` / `Enter` | Materialize Ghost gap (or open/inspect task) |
| Agenda | `x` / `Space` / `d` | Mark task done / Defer to Later |
