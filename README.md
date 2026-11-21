# Stream & Stones (`stream-and-stones`)

Hexagonal TypeScript implementation of the **Checkpoint v1** specification ([docs/checkpoint-v1-csomag.md](docs/checkpoint-v1-csomag.md)):

- **Zero-dependency core (`src/core/`)** — no Obsidian API, no Node `fs`, no browser/Node globals.
  - **Timeline Calculator (`calculateTimeline`)** — "Patak és Kövek" engine with present-time primacy, stone-stone collision resolution, strict liquid task ordering (no Tetris jumping), full stone jumps, and ephemeral Ghost slots.
  - **Graph Walker (`calculateRollupDuration`, `getReachableTodoDescendants`)** — queue-based BFS rollup duration with cycle protection and `status: todo` filtering.
  - **Parser & Serializer (`parseTaskMarkdown`, `serializeTaskMarkdown`)** — strict YAML frontmatter schema and wikilink extraction.
  - **In-Memory State Machine (`CoreStateMachine`)** — 3-phase workflow (Brain Dump → Triage → Agenda) with Undo/Redo, reordering, Later ↔ Now transitions, title/body editing, and Ghost materialization.
  - **Storage Ports & Time Utilities (`TaskRepository`, `reconcileEngineState`, `parseDueInput`)** — clean hexagonal boundary for persistence adapters.
- **Direct File IO Adapter (`src/adapters/`)** — flat `.md` file persistence (`FsTaskRepository` + `PersistentEngine`) with atomic writes, immediate file creation on Brain Dump, `.stream-and-stones.json` ordering metadata, disk reload reconciliation (`reload()`), and zero `now/` or `later/` folder moves.
- **Interactive TUI Client (`src/tui/`)** — zero-dependency ANSI terminal UI with Vim keybindings across Brain Dump, Triage, and Agenda phases, live clock tick, viewport scrolling, task inspector (`i`), inline rename (`r`), disk reload (`R`), Stone anchoring (`HH:MM`), Ghost materialization, Later drawer, and scriptable CLI flags (`--dump-timeline`, `--json`, `--add`).
- **Obsidian Plugin (`src/obsidian/`, `obsidian/`)** — flat Vault persistence adapter (`ObsidianVaultRepository`), reactive ViewModel (`ObsidianViewModel`), debounced external Vault file-sync (`VaultSyncController`), interactive 3-phase DOM renderer (`StreamAndStonesViewRenderer`) with pointer/touch swipe triage, uniform-height Agenda cards, 1-click Ghost materialization, inline Stone anchoring & rename, Later drawer, plugin lifecycle/settings controller (`StreamAndStonesPluginController`), real Obsidian `Plugin`/`ItemView`/`PluginSettingTab` entry point (`src/obsidian/main.ts`), and bundle build script (`npm run build:obsidian` → `dist/obsidian-plugin/{main.js,manifest.json,styles.css}`).

## Commands

```bash
npm install
npm test
npm run typecheck
npm run build
npm run build:obsidian   # Outputs installable Obsidian plugin to dist/obsidian-plugin/
npm run tui -- ./tasks
node dist/tui/cli.js ./tasks --add "Quick thought"
node dist/tui/cli.js ./tasks --dump-timeline
node dist/tui/cli.js ./tasks --dump-timeline --json
```

### Installing the Obsidian Plugin

Run `npm run build:obsidian` and copy `dist/obsidian-plugin/` into `<your-vault>/.obsidian/plugins/stream-and-stones/`. Enable **Stream & Stones (Patak és Kövek)** in Obsidian Settings → Community Plugins.

## TUI Keybindings (Vim)

| Phase | Key | Action |
|---|---|---|
| Global | `1` / `2` / `3` | Switch to Brain Dump / Triage / Agenda |
| Global | `u` / `Ctrl+r` | Undo / Redo (synced to `.md` files) |
| Global | `R` | Reload Markdown tasks from disk |
| Global | `?` / `q` | Toggle Help / Quit |
| Brain Dump | `Enter` / `Ctrl+u` | Capture thought immediately as `.md` file / Clear line |
| Brain Dump | `done` + `Enter`, `Esc`, `Tab` | Finish Brain Dump → Triage / Agenda |
| Triage | `l` / `→` | Swipe Right → Now (Agenda) |
| Triage | `h` / `←` | Swipe Left → Later |
| Triage | `A` / `a` | Accept All into Now / Append thought |
| Agenda | `j` / `k` / `g` / `G` | Navigate timeline slots (with scroll windowing) |
| Agenda | `J` / `K` | Reorder selected liquid task down / up |
| Agenda | `+` / `-` (`]` / `[`) | Step duration along discrete UX scale |
| Agenda | `s` | Anchor as Stone (`HH:MM`) or unanchor to Liquid |
| Agenda | `r` / `i` | Rename selected task / Toggle task inspector |
| Agenda | `m` / `Enter` | Materialize selected Ghost gap into a task |
| Agenda | `x` / `Space` | Mark task done |
| Agenda | `d` / `L` | Defer to Later / Toggle Later drawer |
