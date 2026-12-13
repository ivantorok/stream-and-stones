# Stream & Stones (`stream-and-stones`)

A calm, deterministic daily planner powered by plain flat Markdown (`.md`) files — available as an **Interactive Browser Playground**, a **Vim Terminal Client (TUI)**, and an **Obsidian Plugin**.

![Stream & Stones Obsidian & Playground Walkthrough](docs/media/demo-obsidian-walkthrough.gif)

---

## Try It & Verify It Works in 60 Seconds

| Goal | Command / Link |
|---|---|
| **Try visually in your browser (zero Obsidian setup)** | `npm install && npm run demo` → open `http://127.0.0.1:4173/` (or open [demo/index.html](demo/index.html)) |
| **Verify all 10 user stories automatically (10 sec)** | `npm run verify` |
| **Live-verify the compiled interactive TUI in a real PTY (`80×24` & `40×14`)** | `npm run verify:tui` |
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
  - **Timeline Calculator (`calculateTimeline`)** — Stream & Stones engine with present-time primacy, stone-stone collision resolution, strict liquid task ordering (no Tetris jumping), full stone jumps, ephemeral Ghost slots, chronological `completedAt` pinning, and 0-minute effective timeline collapse for completed (`status: done`) Agenda tasks.
  - **Graph Walker (`calculateRollupSummary`, `calculateRollupDuration`, `getReachableTodoDescendants`, `resolveLinkedTask`)** — single-pass queue-based BFS rollup duration with `visited`-set cycle safety (allowing general multi-task link loops while conserving enclosing Sub-Agenda/Inspector envelopes), `status: todo` filtering, and deterministic wikilink/title resolution (`- [ ] [[Title]]`).
  - **Parser & Serializer (`parseTaskMarkdown`, `serializeTaskMarkdown`)** — strict YAML frontmatter schema, `extraFrontmatter` round-trip preservation, H1 title sync, and wikilink extraction.
  - **Unified Markdown Digestion & Agenda Export (`digestMarkdownContent`, `extractSingleLayerLinkedTaskIds`, `exportAgendaMarkdown`)** — non-destructive parser for arbitrary Markdown notes, plain `- [ ]` checkboxes, sibling in-folder notes, and wikilinks on Agenda/Triage load and Sub-Agenda open, plus standalone Markdown Agenda export (`type: stream-and-stones-agenda`) and second-precision boundary snapshots (`agenda-YYYY-MM-DD-HH-mm-ss.md`).
  - **In-Memory State Machine (`CoreStateMachine`)** — 3-phase workflow (Brain Dump → Triage → Agenda) with user-controlled Agenda curation (remove any item, Replace-vs-Append prompt with boundary `.md` snapshots), fuzzy-search quick-add & Vault-scoped read-only re-add (`quickAddScope`), task grouping & elevation (`groupTasksIntoParent`, `groupTasksIntoNewParent`, `elevateTasksFromSubAgenda`, `ungroupParentTask`), nested single-layer Sub-Agendas (`getSubAgendaTimeline`), bounded Undo/Redo (`maxHistorySize = 100`), external-sync Undo rebasing, reordering, Later ↔ Now transitions, title/body editing, Ghost materialization, and completed Agenda task clearing (`clearDoneFromAgenda`).
  - **Unified Settings & Controls (`CoreSettings`, `sanitizeCoreSettings`)** — configurable `homeFolder`/`tasksFolder`, `exportFolder`, `quickAddScope` (`'tasks-folder'`, `'folders'`, `'vault'`), `defaultDurationMinutes` (`1–1440`), `tickIntervalMs`, `timeZone` (`'local'` or any IANA timezone via `Intl.DateTimeFormat`), `locale` (`'en'`, `'hu'`, `'de'`), `recordAgendaHistory` (`agenda-history.md`), 50 customizable `keybindings`, desktop `mouse` controls, and `mobile` gesture controls.
  - **Storage Ports & Time Utilities (`TaskRepository`, `reconcileEngineState`, `parseDueInput`, `parseTimestampInTimeZone`)** — clean hexagonal boundary for persistence adapters.
- **Direct File IO Adapter (`src/adapters/`)** — flat `.md` file persistence (`FsTaskRepository` + `PersistentEngine`) with atomic writes, parallel task + metadata persistence, stat-gated `O(changed)` caching, self-write/self-delete echo filtering, immediate file creation on Brain Dump, syncable plain-Markdown `stream-and-stones.md` ordering metadata (with one-time migration from legacy `.stream-and-stones.json`), debounced mobile-safe ordering writes, disk reload reconciliation (`reload()`), and zero `now/` or `later/` folder moves.
- **Interactive TUI Client (`src/tui/`)** — zero-dependency ANSI terminal UI with customizable Vim keybindings across Brain Dump, Triage, Agenda, Later drawer, and nested Sub-Agendas (`O` / `>` / `<`), fuzzy-search quick-add & re-add, live clock tick & automatic `fs.watch` background disk sync, viewport scrolling, task inspector (`i`), inline rename (`r`), Stone anchoring (`s` / `S`), Ghost materialization (`m`), single-file load with scrollable fuzzy finder, live path completion & `Ctrl+t` folder tree (`f` / `F`), Agenda export (`E`), clear done (`X`), JSON config (`--config`, `--init-settings`, `--show-settings`), and scriptable CLI flags (`--dump-timeline`, `--json`, `--add`, `--input`, `--phase`, `--export-agenda`).
- **Obsidian Plugin (`src/obsidian/`, `obsidian/`)** — flat Vault persistence adapter (`ObsidianVaultRepository`), reactive optimistic-UI ViewModel (`ObsidianViewModel`), serialized debounced external Vault file-sync (`VaultSyncController`), phase-scoped 3-phase DOM renderer (`StreamAndStonesViewRenderer`), minimal 5-button mobile action bar with native Local Menu (`···`), touch quick-add (`+ Add` / `+ Quick-add task`), configurable Agenda card swipe/long-press gestures, nested Sub-Agendas, on-device Mobile UI & Performance Benchmark (`runMobileBenchmark`), plugin lifecycle/settings controller (`StreamAndStonesPluginController`), real Obsidian `Plugin`/`ItemView`/`PluginSettingTab` entry point (`src/obsidian/main.ts`), and bundle build script (`npm run build:obsidian` → `dist/obsidian-plugin/{main.js,manifest.json,styles.css}`).
- **Standalone Browser Playground (`src/demo/`, `demo/`)** — runs the exact `StreamAndStonesViewRenderer` + `ObsidianViewModel` + `ObsidianVaultRepository` in any browser with a simulated clock and a live Flat Markdown Vault Inspector.

---

## Commands

```bash
npm install
npm test                   # Run unit & integration test suite
npm run typecheck          # Strict TypeScript check
npm run verify             # End-to-end verification of all 10 User Stories on real .md files
npm run verify:tui         # End-to-end live PTY verification of the compiled Vim TUI (9 checks, 80x24 & 40x14)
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
node dist/tui/cli.js ./tasks --input ./plan.md --phase agenda
node dist/tui/cli.js ./tasks --export-agenda ./agenda-today.md
node dist/tui/cli.js --init-settings
node dist/tui/cli.js ./tasks --show-settings
```

### Installing the Obsidian Plugin

**With Obsidian CLI (automatic build, install, enable & hot-reload):**

```bash
npm run obsidian:deploy -- --open
```

Pass `--vault "<VaultName>"` to target a specific vault. Run `npm run verify:obsidian` to execute a full 11-check live end-to-end verification (DOM, flat `.md` creation, pointer swipe triage, Ghost/Stone/Rollup, `obsidian property:set` external Vault sync, Ghost materialization + Undo, Arrange/Grouping/Elevation, Hide Done + `agenda-history.md`, Replace snapshot, Vault-scoped external Quick-Add, `hu`/`de` locales, read-only Task Inspector & timed `Sub-Agenda preview:`, CSS/layout checks, and zero `dev:errors`) inside your running Obsidian instance using an isolated temporary folder that is cleaned up automatically.

**Manual installation:** Run `npm run build:obsidian` and copy `dist/obsidian-plugin/` into `<your-vault>/.obsidian/plugins/stream-and-stones/`. Enable **Stream & Stones** in Obsidian Settings → Community Plugins.

---

## TUI Keybindings (Vim)

| Phase | Key | Action |
|---|---|---|
| Global | `1` / `2` / `3` & `Alt+1/2/3` | Switch phase (Brain Dump / Triage / Agenda); `Alt+1/2/3` works even while typing |
| Global | `Tab` / `Shift+Tab` | Cycle phase forward / backward from anywhere |
| Global | `u` / `Ctrl+r` | Undo / Redo (synced to `.md` files) |
| Global | `L` / `R` | Toggle Later drawer (`l`/`→`/`Enter` promote, `D`/`Delete` remove non-destructively) / Reload Markdown tasks from disk |
| Global | `?` / `q` / `Ctrl+c` | Toggle Help / Quit (with `[y/N]` confirmation) / Immediate quit |
| Brain Dump | `Enter` / `Ctrl+w` / `Ctrl+u` | Capture thought as `.md` / Delete word / Clear line |
| Brain Dump | `Esc` → `2`/`3` (`i` to resume) | Exit typing into Normal mode (preserve draft, switch phase, `L`, `?`, `q`) |
| Brain Dump | `done` + `Enter`, `Esc Esc`, `Ctrl+d` | Finish Brain Dump → Triage / Agenda |
| Triage | `l` / `→` | Swipe Right → Now (Agenda) |
| Triage | `h` / `←` | Swipe Left → Later |
| Triage | `+` / `-` / `x` | Step duration / Mark card done |
| Triage | `A` / `a` / `r` / `o` / `O` (`>`) | Accept All / Add next in queue / Rename card / Open note / Open as sub-agenda |
| Agenda | `j` / `k` / `g` / `G` / `^d` / `^u` | Navigate timeline slots (line / ends / half-page) |
| Agenda | `a` | Quick-add directly below cursor (or add linked subtask in a sub-agenda) |
| Agenda | `/` / `n` / `N` | Search & jump to task / Next & previous match |
| Agenda | `J` / `K` (`Shift+↓` / `↑`) | Reorder selected liquid task down / up |
| Agenda | `+` / `-` (`]` / `[`) | Step duration along discrete UX scale |
| Agenda | `s` / `S` | Toggle Stone at current position / Reschedule Stone (`HH:MM`) |
| Agenda | `o` / `r` / `i` | Open `.md` in `$EDITOR` / Rename / Toggle inspector |
| Agenda | `O` / `>` and `<` / `Backspace` | Open task as nested single-layer Sub-Agenda / Return to parent agenda |
| Agenda | `v` / `p` / `U` / `T` | Mark tasks / Group into existing or new sub-agenda / Elevate up (or ungroup at root) / Elevate to top of root |
| Agenda | `M` | Toggle Arrange & Group mode (drag `≡` to reorder, drop onto card to group, drop onto breadcrumb to elevate; TUI `→`/`←` quick-nest & elevate) |
| Agenda | `m` / `Enter` | Materialize Ghost gap (or open/inspect task) |
| Agenda | `x` / `Space` / `X` / `H` / `d` / `D` | Toggle task done (0m in Agenda) / Clear completed tasks / Toggle Hide Done / Defer to Later / Remove from Agenda or Later |
| Global / Agenda | `E` / `f` / `F` | Export Agenda to standalone `.md` / Load `.md` link file into Agenda (`f`) or Triage (`F`) |

### TUI Platform Support (Linux, macOS, Windows)

| Platform | Tested / Supported Terminals | User Settings Location | Default External Editor | Notes & Caveats |
|---|---|---|---|---|
| **Linux** | xterm, GNOME Terminal, Alacritty, Kitty, WezTerm, tmux | `$XDG_CONFIG_HOME/stream-and-stones/settings.json` or `~/.config/stream-and-stones/settings.json` | `$VISUAL` → `$EDITOR` → `vi` | Full `Shift+Tab`, `Alt+1–3`, `Ctrl+Backspace`, `F1`–`F12`, `Home`/`End`/`Delete`, CSI u & `inotify` `fs.watch` support. |
| **macOS** | Terminal.app, iTerm2, Ghostty, WezTerm, Alacritty | `~/.config/stream-and-stones/settings.json` (with `~/Library/Application Support/stream-and-stones/settings.json` fallback) | `$VISUAL` → `$EDITOR` → `vi` (or `open -W -t`) | Enable **Use Option as Meta key** (Terminal.app) or **Esc+** (iTerm2) to use `Option+1/2/3` and `Option+←/→`; `Tab`/`Shift+Tab` and `1`/`2`/`3` work without it. NFD filenames and `FSEvents` null-name reloads handled automatically. |
| **Windows** | Windows Terminal (recommended), PowerShell, `cmd.exe`, WSL | `%APPDATA%\stream-and-stones\settings.json` (honors `$XDG_CONFIG_HOME` when set; `~/.config/...` fallback) | `$VISUAL` → `$EDITOR` → `notepad` | Supports quoted editor paths with spaces, `.cmd`/`.bat` wrappers (e.g. VS Code `code.cmd`), `\` & `/` separators, drive roots (`C:\`), UNC paths (`\\server\share`), `~/` expansion in PowerShell/`cmd.exe`, `SIGBREAK`, and transient-lock atomic-rename retries. Legacy `cmd.exe` may lack some Unicode glyphs or `Ctrl+Backspace` (use `Ctrl+w` or Windows Terminal). |

See [docs/USER-MANUAL.md](docs/USER-MANUAL.md) for detailed OS setup tips and troubleshooting, and [docs/FEATURE-CONTRACTS.md](docs/FEATURE-CONTRACTS.md) for the cross-surface capability matrix and anti-drift engineering contracts.
