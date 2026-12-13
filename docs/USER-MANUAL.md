# Stream & Stones — User Manual

Stream & Stones is a calm, honest daily planner built around plain Markdown (`.md`) files. Instead of stretching boxes across a rigid calendar grid, it treats your day like a **stream flowing around stones**.

![Stream & Stones Interactive Walkthrough](media/demo-obsidian-walkthrough.gif)

---

## 1. The 30-Second Mental Model

You only need to know four simple concepts:

| Concept | What it is | How it behaves |
|---|---|---|
| **Liquid Task** (`[TASK]`) | Flexible work you want to do today | Flows in your chosen order from **right now** (`now()`). Never gets split in half, and smaller tasks never jump ahead of earlier ones (**no Tetris jumping**). |
| **Stone** (`[STONE]`) | A fixed-time commitment (e.g., `18:00` meeting) | Anchored at its `due` time. Liquid tasks flow around it. If two Stones overlap, the earlier Stone pushes the later Stone forward. |
| **Ghost** (`[GHOST]`) | An empty gap before a Stone that is too small for the next Liquid task | Appears automatically with a dashed yellow border. **Click it (or press `m`)** to turn it into a real task, or ignore it — if the gap disappears, the Ghost vanishes without leaving junk files behind. |
| **Present Time** (`⏱`) | The real current clock | Always pushes everything forward honestly. If a Stone's start time is in the past, Present Time pushes it to `now()`. |

All cards in the Agenda have the **same uniform height** so a 5-minute errand and a 2-hour deep work block are equally easy to read and reorder.

---

## 2. The 3-Phase Daily Workflow

```text
[ 1. Brain Dump ] ──( "done" / Button )──► [ 2. Swipe Triage ] ──► [ 3. Agenda (Stream & Stones) ]
  Empty your head                           Swipe Left = Later       Watch your day flow honestly
  1 line = 1 .md file                       Swipe Right = Now        Stones, Ghosts & Rollup sums
```

### Phase 1: Brain Dump (Zero Distractions)

Type whatever is on your mind — one thought per line — and press **Enter**.
- The input stays calmly centered with generous margins on all sides — captured thoughts are saved immediately without piling up a distracting list below.
- Every line immediately creates a real flat `.md` file (for example: `2026-11-21-1723-a1b2-review-release-notes.md`).
- When your head is clear, press **`Tab`** (or **`Alt+2` / `Alt+3`**, **`Esc`** → `2`/`3`, or type `done` + **Enter**) to move to Triage or Agenda.

![Phase 1: Brain Dump with live flat Markdown files](media/obsidian-01-brain-dump.png)

### Phase 2: Swipe Triage (Now vs. Later)

You see one card at a time so you never feel overwhelmed by a wall of tasks:
- **Swipe Right** (or click **Now →** / press `l` in TUI): put it in today's stream.
- **Swipe Left** (or click **← Later** / press `h` in TUI): park it in your Later list — **without moving files into subfolders**.
- Click **Accept All** (or press `A`) to send every remaining card straight to today's Agenda. When finishing Triage or loading a Markdown file while tasks already exist in Agenda, you can choose **Replace (save snapshot)** (automatically saving a second-precision timestamped `agenda-YYYY-MM-DD-HH-mm-ss.md` snapshot first), **Replace (no export)**, or **Append**.
- Remembered something new? Tap **`+ Add`** (or press `a`) to quick-add a thought or fuzzy-search and re-add any existing task directly as the **next** card in Triage (or directly **below your cursor** in Agenda / Later).
- Changed your mind? Click **Undo** (or press `u`).

![Phase 2: Touch and pointer Swipe Triage](media/obsidian-02-swipe-triage.png)

### Phase 3: Agenda (Stream & Stones)

Your day calculates itself automatically from the current clock:
- Each Agenda row keeps visual noise minimal by showing only its **start time** (`HH:MM`) alongside its human-friendly duration badge (`30m`, `1h 15m`, `2h`), keeping narrow screens clean. Selecting any task in Agenda or the Later drawer wraps its full title across lines so long task titles remain completely readable without ellipsis truncation.
- **Liquid tasks** queue up one after another starting from `now()`. Tasks placed after an active **`[STONE]`** in the Agenda sequence flow naturally after that Stone finishes, preventing post-event tasks from prematurely filling pre-event gaps.
- Click **◆** (or press `s`) to anchor a task as a **`[STONE]`** right at its current timeline position (`slot.start`), or press `s` again to turn it back to Liquid. Click the task's time badge (or press `S`) and enter any time format (`18:00`, military `1800` or `930`, dot/comma `14.30`, hour `14h`, or 12-hour `5pm` / `9:30am`) to set or reschedule a Stone's exact time.
- When the next liquid task doesn't fit before a Stone, it **jumps the entire Stone intact**, leaving a dashed **`Ghost`** gap you can fill with one click.
- Use **−** / **+** to adjust duration along the human-friendly scale (`0, 1, 2, 5, 10, 15, 20, 25, 30, 45, 50m`, then `1h, 1.5h, 2h, 3h, 4h, 5h`, and `+1h` increments beyond `5h` up to `24h`).
- Use **↑** / **↓** (or `K` / `J` in TUI) to reorder liquid tasks up or down — including across Stone boundaries so you can decide whether a task flows before or after a fixed commitment.
- Click **Arrange** (or press **`M`**; **`Esc`** to exit) to switch between calm **Scroll** mode and **Arrange & Group** mode:
  - Drag the left **`≡`** grip handle to the **top/bottom edge** of another card to reorder liquid tasks (including across Stone boundaries and inside Sub-Agendas, with smooth edge auto-scrolling at the top/bottom) while keeping the right side of the screen natively scrollable.
  - Drop a dragged card onto the **middle** of another task card to **group** it (or all marked tasks) directly into that task's Sub-Agenda; inside a Sub-Agenda, drop onto **`← Back`**, **`Agenda`**, or any ancestor breadcrumb to **elevate** out!
  - Tap **`○`** / **`●`** (or press **`v`** anywhere in Agenda) to mark multiple tasks, then click **`Group (N)…`** (or press **`p`**) to merge them into an existing task or a newly created `0m` wrapper Sub-Agenda (preserving exact total rollup duration), or click **`↑ Up`** (**`U`**) / **`⤒ Root`** (**`T`**) to elevate out of a Sub-Agenda. At root Agenda, press **`U`** (or use the Local Menu **`···`**) on any parent task to **ungroup** its direct subtasks back out.
  - In TUI, **`M`** toggles keyboard Arrange & Group mode: `j`/`k` (`↑`/`↓`) moves the selected liquid task (or picks a target parent when tasks are marked with `v`), `→`/`l` quick-nests into the task directly above (or drops marked tasks on `Enter`/`→`), and `←`/`h` elevates up one level out of a Sub-Agenda.
- Click **✓** (or press `x` / `Space`) to mark a task done — completed tasks stay visible in place in the Agenda pinned at their completion time (`completedAt`) with **dimmed / italic / strikethrough** styling and their effective timeline duration collapsed to **`0m`** (preserving their saved & rollup durations in the `.md` file, and automatically syncing any `- [ ] [[...]]` ↔ `- [x] [[...]]` checkboxes in referencing parent task notes). Press **`H`** (or toggle **Hide done tasks** in the Local Menu **`···`** / Command Palette) to hide or show completed tasks without removing them, click **✓** (or press `x`) again to reopen a completed task, or press **`X`** (or run **Clear completed (done) tasks from Agenda**) to clear completed tasks from the Agenda view.
- Enable **Record Agenda History (`agenda-history.md`)** in settings to automatically append timestamped actions (`added`, `moved`, `done`, `reopened`, `resized`, `renamed`, `deferred`, `removed`) into a local Markdown audit log (`agenda-history.md`).
- Click **↳** (or press `O` / `>`) on any task to open its direct `[[wikilinks]]` (including body checkbox links like `- [ ] [[Task Title]]`) as a nested single-layer **Sub-Agenda** with a breadcrumb trail (`Agenda › Parent › Child`), and click **← Back** (or press `<` / `Backspace` / `Esc`) to return with your cursor restored on the parent task.
- Press **`E`** (or run **Export Agenda to standalone Markdown file**) to save the current Agenda or Sub-Agenda to `agenda-YYYY-MM-DD.md`.
- Press **`f`** in Agenda or **`F`** in Triage (or click **`Load .md file…`** / run **Load Markdown file into Agenda / Triage…**) to open an interactive Markdown file picker (`agenda-*.md` snapshots listed first, newest-first, with live recursive fuzzy search, `Tab` completion, arrow/page navigation, live path-prefix completion such as `../` or `~/`, and in the TUI a **`Ctrl+t`** expandable folder tree browser) to load tasks and digest semi-prepared notes non-destructively.
- Tap **`+ Quick-add task`** (bottom of Agenda) or use the card's Local Menu (**`···`**) to rename, add a task below, add a linked subtask, defer to Later, remove from Agenda (with Undo), or open **Later N** in the header to pull deferred tasks back into today.

![Phase 3: Agenda showing Ghost gap, Stone meeting, and linked subtask Rollup](media/obsidian-03-agenda-stream-and-stones.png)

Click any Ghost card to materialize it into a real `.md` task sized exactly to the gap, or open the **Later** drawer to promote parked items back into your stream:

![Ghost materialized and Later drawer open](media/obsidian-04-ghost-materialized-and-later.png)

---

## 3. Three Ways to Run Stream & Stones

### Option A: Interactive Browser Playground (Zero Setup)

No Obsidian or terminal setup required — runs the exact Obsidian plugin UI side-by-side with a live Flat Markdown Vault Inspector and a simulated clock!

```bash
npm install
npm run demo
# Open http://127.0.0.1:4173/ in your browser
```

Or open [`demo/index.html`](../demo/index.html) directly after `npm run build:demo`.

Inside the playground you can:
1. Switch between 4 built-in **Scenarios** (*Stream & Stones Showcase*, *Swipe Triage Queue*, *Present-Time & Stone Collision*, *Fresh Brain Dump*).
2. Click **`+1m` / `+5m` / `+15m`** in the clock bar to watch Present-Time Primacy push past Stones and absorb shrinking Ghost gaps in real time.
3. Click any task title to inspect its `.md` YAML on the right, edit the raw Markdown directly, and click **Save External Edit** to watch `VaultSync` automatically reload your change.

---

### Option B: Terminal Client (Vim TUI)

![Stream & Stones Vim TUI Walkthrough](media/demo-tui-walkthrough.gif)

#### Quickstart with Sample Tasks

```bash
npm install
npm run seed-demo                      # Creates ./demo-tasks with sample flat .md files
node dist/tui/cli.js ./demo-tasks --dump-timeline
npm run tui -- ./demo-tasks            # Opens the interactive Vim TUI
```

#### TUI Screenshots

| Phase 1: Brain Dump | Phase 2: Triage |
|---|---|
| ![TUI Brain Dump](media/tui-01-brain-dump.png) | ![TUI Triage](media/tui-02-triage.png) |

**Phase 3: Agenda with Task Inspector (`i`) showing BFS Rollup and linked subtasks:**

![TUI Agenda and Task Inspector](media/tui-03-agenda-inspector.png)

For a task with linked subtasks (frontmatter `links` or Markdown body links), the **Task Inspector** (`i` in TUI, Obsidian Desktop, and Browser Playground, **··· → Inspect task** on Obsidian Mobile, or Command Palette **Toggle Task Inspector** across Agenda, Triage, and Later) also shows a read-only, timed one-line preview, e.g. `Sub-Agenda preview: 14:20 Draft notes (15m) · 14:35 Send mail (15m) · … +2 more` (completed subtasks are marked with `✓` and hidden when Hide Done `H` is active). Children start after the parent's own duration; the root timeline is unchanged, and nothing is written to disk. Press `O` / `>` to open the full Sub-Agenda.

#### Printable TUI Keybinding Cheat Sheet

| Scope | Key | Action |
|---|---|---|
| **Global** | `1` / `2` / `3` & `Alt+1/2/3` | Switch to Brain Dump / Triage / Agenda (`Alt+1/2/3` works even while typing) |
| **Global** | `Tab` / `Shift+Tab` | Cycle phase forward / backward from anywhere |
| **Global** | `u` / `Ctrl+r` | Undo / Redo (synced immediately to `.md` files) |
| **Global** | `R` | Reload `.md` files from disk after external edits |
| **Global** | `?` / `q` / `Ctrl+c` | Toggle help screen / Quit (`[y/N]` confirmation) / Immediate quit |
| **Brain Dump** | `Enter` / `Ctrl+w` / `Ctrl+u` | Capture thought to `.md` / Delete word / Clear input line |
| **Brain Dump** | `Esc` → `2` / `3` (`i` to type) | Exit typing into Normal mode without losing draft (then `2`/`3`/`L`/`q`/`?`) |
| **Brain Dump** | `done` + `Enter`, `Esc Esc`, `Ctrl+d` | Finish Brain Dump → Triage / Agenda |
| **Triage** | `l` or `→` | Swipe Right → **Now** (Agenda) |
| **Triage** | `h` or `←` | Swipe Left → **Later** |
| **Triage** | `A` / `a` / `r` / `o` / `O` (`>`) | Accept All / Add next in queue / Rename card / Open `.md` / Open as sub-agenda |
| **Agenda** | `j` / `k` / `g` / `G` / `^d` / `^u` | Move selection down / up / top / bottom / half-page |
| **Agenda** | `a` | Quick-add directly below cursor (or add subtask inside a sub-agenda) |
| **Agenda** | `J` / `K` (`Shift+↓` / `↑`) | Reorder selected liquid task down / up (across Stones) |
| **Agenda** | `+` / `-` (or `]` / `[`) | Step duration up / down |
| **Agenda** | `s` / `S` | Toggle `[STONE]` at current position / Set Stone time (`18:00`, `1800`, `6pm`, `14.30`) |
| **Agenda** | `r` / `i` / `o` | Rename task / Toggle Task Inspector / Open `.md` in `$EDITOR` |
| **Agenda** | `O` / `>` and `<` / `Backspace` | Open task as nested Sub-Agenda / Return to parent agenda |
| **Agenda** | `v` / `p` / `U` / `T` | Mark tasks / Group into existing or new Sub-Agenda / Elevate up one level (or ungroup at root) / Elevate to top of root |
| **Agenda** | `M` | Toggle Arrange & Group mode (drag to reorder/group/elevate; TUI `→`/`←` quick-nest & elevate) |
| **Agenda** | `m` or `Enter` | Materialize selected Ghost gap into a task |
| **Agenda** | `x` or `Space` / `X` / `H` | Toggle task done (0m in Agenda) / Clear completed tasks from Agenda / Toggle Hide Done |
| **Agenda** | `d` / `L` | Defer to Later / Open Later drawer (`l` / `→` / `Enter` promote, `D` / `Delete` remove non-destructively) |
| **Global / Agenda** | `E` | Export Agenda or Sub-Agenda to standalone Markdown file (`agenda-*.md`) |
| **Global / Agenda** | `f` / `F` | Open fuzzy Markdown file picker (TUI: scrollable overlay, live path completion & `Ctrl+t` folder tree) to load into Agenda (`f`) or Triage (`F`) |
| **Picker Modal** | `↑` / `↓`, `Tab`, `Enter`, `Esc` | Navigate candidate `.md` files, autocomplete filename query, select, or cancel |

#### Scriptable CLI Commands

```bash
# Quickly capture a thought from any terminal or hotkey without opening the TUI:
node dist/tui/cli.js ./tasks --add "Call dentist tomorrow"

# Print today's calculated stream (plain text or JSON for scripts/status bars):
node dist/tui/cli.js ./tasks --dump-timeline
node dist/tui/cli.js ./tasks --dump-timeline --json

# Load a Markdown file's single-layer wikilinks into Agenda or Triage, or export Agenda to .md:
node dist/tui/cli.js ./tasks --input ./sprint-plan.md --phase agenda
node dist/tui/cli.js ./tasks --export-agenda ./agenda-today.md

# Initialize, load, or inspect custom TUI JSON settings (keybindings, default duration, folders):
node dist/tui/cli.js --init-settings
node dist/tui/cli.js ./tasks --config ./stream-and-stones.settings.json
node dist/tui/cli.js ./tasks --show-settings
```

#### Supported Platforms & OS Notes (Linux, macOS, Windows)

The interactive TUI and scriptable CLI run natively on **Linux**, **macOS**, and **Windows** (Windows Terminal, PowerShell, `cmd.exe`, and WSL) with Node.js:

- **Raw-Mode Keyboard Sequences**:
  - Recognizes standard xterm/VT/rxvt/ConPTY escape sequences plus modern **CSI u** (Kitty, Ghostty, WezTerm, iTerm2, Windows Terminal) and **double-ESC** (macOS Terminal.app / tmux) sequences for `Shift+Tab` (`\x1b[Z`, `\x1b[9;2u`), `Alt+1/2/3`, `Ctrl+Backspace` / `Alt+Backspace` / `Ctrl+w`, `Home` / `End` / `Delete`, and `F1`–`F12`.
  - **macOS `Option` key**: By default macOS Terminal.app sends composed symbols (`¡`, `™`, `£`) for `Option+1/2/3`. To use `Option` as `Alt` for `Alt+1/2/3` and word-jump shortcuts (`Option+←/→`), enable **Terminal → Settings → Profiles → Keyboard → Use Option as Meta key** (or set Left Option to **Esc+** in iTerm2). `Tab` / `Shift+Tab`, `1` / `2` / `3`, and `Ctrl+w` always work without changing terminal settings.
  - **Windows terminals**: **Windows Terminal** (with PowerShell, `cmd.exe`, or WSL) is recommended for crisp UTF-8 box-drawing glyphs and full modifier sequences. In legacy `cmd.exe` (ConHost), plain `Backspace` (`\x08`) deletes a single character safely; use `Ctrl+w` or `Alt+Backspace` for word deletion.
- **External Editor Launching (`o` / `Enter`)**:
  - Checks `$VISUAL`, then `$EDITOR`, falling back to **`vi`** on Linux/macOS and **`notepad`** on Windows.
  - Supports quoted executable paths with spaces and flags across all OSes (for example, `VISUAL='"C:\Program Files\Microsoft VS Code\bin\code.cmd" --wait'` on Windows or `VISUAL='"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --wait'` on macOS).
  - Windows `.cmd` / `.bat` editor wrappers (such as `code.cmd`) are routed safely through `%ComSpec%` (`cmd.exe /d /s /c`), while `.exe` binaries spawn directly without a shell.
- **Configuration & Home-Folder Paths**:
  - **Linux**: `$XDG_CONFIG_HOME/stream-and-stones/settings.json` (defaults to `~/.config/stream-and-stones/settings.json`).
  - **macOS**: `$XDG_CONFIG_HOME/stream-and-stones/settings.json` or `~/.config/stream-and-stones/settings.json` (falls back to reading `~/Library/Application Support/stream-and-stones/settings.json`).
  - **Windows**: `%APPDATA%\stream-and-stones\settings.json` (or `%USERPROFILE%\AppData\Roaming\stream-and-stones\settings.json`; honors `$XDG_CONFIG_HOME` when explicitly set in Git Bash/MSYS2, and falls back to reading `~/.config/stream-and-stones/settings.json`).
  - Both `~/` and `~\` paths are expanded consistently by the CLI and Load-File/Export prompts (even in PowerShell and `cmd.exe`), while literal filenames starting with `~` (such as `~backup.md`) are preserved verbatim.
- **Paths, Drive Roots & Live Disk Watching (`fs.watch`)**:
  - Load-File (`f` / `F`) path completion and folder tree browsing accept both `/` and `\`, Windows drive roots (`C:\`, `D:\`), cross-drive paths, and UNC network paths (`\\server\share\`).
  - `fs.watch` normalizes Windows backslash/prefix paths and macOS HFS+/APFS NFD Unicode filenames, treats `.MD` case variants consistently, triggers full reloads if macOS `FSEvents` omits a filename, and retries atomic file renames on transient Windows file locks (`EPERM`/`EACCES`/`EBUSY`). Press **`R`** at any time for an immediate manual reload on network/virtual filesystems where OS file watchers are unavailable.

---

### Option C: Obsidian Plugin (Desktop & Mobile via BRAT)

1. Build the installable plugin bundle (or install on mobile/desktop via **Obsidian BRAT** from GitHub Releases):
   ```bash
   npm install
   npm run build:obsidian
   ```
2. Copy the generated folder `dist/obsidian-plugin/` (containing `main.js`, `manifest.json`, and `styles.css`) into your vault at:
   ```text
   <your-vault>/.obsidian/plugins/stream-and-stones/
   ```
3. In Obsidian, go to **Settings → Community Plugins**, enable **Stream & Stones**.
4. Click the **waves icon** in the left ribbon (or open the Command Palette and run **Open Stream & Stones view**).
5. Configurable settings (**Settings → Stream & Stones**):
   - **Workspace & Core**: **Tasks folder** (default `StreamAndStones`, or empty for vault root), **Export folder** (default folder for standalone exported Agenda `.md` files), **Quick-Add search scope** (`Tasks folder only`, `Selected folders & subfolders`, or `Entire Vault` for read-only external note pointers in `stream-and-stones.md`, with included/excluded folder lists), **Clock tick interval (ms)** (`1000–300000`, default `5000`), **Default task duration (minutes)** (`1–1440`, default `30`), **Timezone** (`local` for host system time, or any IANA timezone such as `America/New_York` or `Europe/Berlin`), **Language** (`English (en)`, `Magyar (hu)`, `Deutsch (de)`), and **Record Agenda History (`agenda-history.md`)**.
   - **Desktop Mouse Controls**: Customizable single-click, double-click, middle-click, time-badge click actions, and toggleable hover action buttons (`enableHoverActions`).
   - **Mobile Gestures**: Customizable **Triage swipe threshold (px)** (`24–300`, default `72`), **Swipe right / left actions** (`now` | `later` | `done` | `none`), **Touch edge guard (px)** (`0–100`, default `24`), **Two-tap title open on mobile**, **Mobile task title tap action** (`open-edit` | `open-sub-agenda`), **Agenda swipe right action** (`done` | `remove` | `defer` | `toggle-stone` | `open-sub-agenda` | `group` | `elevate` | `quick-add` | `menu` | `none`, default `done`), **Agenda swipe left action** (default `remove`), **Agenda long-press action** (`menu` | `done` | `toggle-stone` | `rename` | `open-sub-agenda` | `group` | `elevate` | `quick-add` | `none`, default `menu`), separately configurable **Later swipe left action** (`promote` | `remove` | `done` | `open-sub-agenda` | `menu` | `quick-add` | `none`, default `promote` back to Agenda), **Later swipe right action** (default `remove` non-destructively from Later), **Later long-press action** (`menu` | `promote` | `remove` | `done` | `rename` | `open-sub-agenda` | `quick-add` | `none`, default `menu`) with semantic border tones (green for `done`/`promote`, red for `remove`, accent for navigation/menu), and **Minimal 5-Button Action Bar** (`>= 44×38px` generous buttons with Obsidian native Local Menu `···` on both Agenda and Later items).
   - **Keyboard Shortcuts**: Full keybinding customization for all 49 Obsidian-applicable actions (including duration stepping `+, =, ]` / `-, [`, navigation `j` / `k`, reordering `J` / `K`, export `E`, load `f` / `F`) for Desktop and Mobile Bluetooth keyboards, with 1-click **Reset defaults**.
   - **Mobile Diagnostics & Benchmark**: Run the self-cleaning on-device UI & flash-storage benchmark (`stream-and-stones:run-mobile-benchmark`) and export `StreamAndStones-Mobile-Report.md` directly to your Vault.

---

## 4. How Your Markdown Files Work (Zero Lock-In)

Every task is a standard plain-text `.md` file stored in **one flat folder** (never moved into `now/` or `later/` subfolders):

```markdown
---
id: "2026-11-21-1703-e5f6-ship-v1-announcement"
title: "Ship v1 announcement"
status: todo
anchored: false
duration: 20
links:
  - "2026-11-21-1704-g7h8-record-demo-gif"
  - "2026-11-21-1705-i9j0-verify-install-steps"
---

# Ship v1 announcement

- [[2026-11-21-1704-g7h8-record-demo-gif|Record demo GIF]]
- [[2026-11-21-1705-i9j0-verify-install-steps|Verify install steps]]
```

### Automatic Subtask Rollup & Unified Markdown Digestion
- Add any `[[subtask-id]]`, `- [ ] [[Task Title]]`, or plain `- [ ] Subtask title` / `- [x] Completed subtask` checkbox in a task's body (or in any semi-prepared `.md` note).
- **On-Demand Boundary Digestion**: Whenever you load an `.md` file into Agenda/Triage (via the Agenda **`Load .md file…`** button, **`f`** / **`F`** shortcuts, or Command Palette **`Load Markdown file into Agenda…`**) or open a task as a **Sub-Agenda** (**`O`** / **`>`** / **`↳`**):
  - Plain `- [ ] Title` / `- [x] Title` checkboxes and uncreated or semi-prepared `[[Subtask]]` links in the body are automatically resolved or materialized into flat `.md` task files in your tasks folder.
  - Sibling semi-prepared notes without YAML `id:` preserve their clean filename stem as their task `id`, keeping existing shortest-path wikilinks intact.
  - Plain `- [ ] Title` lines are upgraded in-place to `- [ ] [[task-id|Title]]`, and the YAML frontmatter **`links: [...]`** list in the head of the file is automatically updated to stay in sync with the body while preserving head-only links.
  - Code-fence safety: wikilinks, links, and checkboxes inside CommonMark fenced code blocks (`` ``` `` / `~~~`) are strictly ignored and never modified or turned into phantom tasks.
  - Non-destructive safety: notes with 0 resolvable tasks do not clobber your active Agenda or write unnecessary frontmatter to disk.
- When a subtask is marked `status: done`, its minutes immediately drop out of the parent's rollup and referencing parent body checkboxes (`- [ ] [[...]]` ↔ `- [x] [[...]]`) sync automatically!
- Workspace ordering and active phase are persisted cleanly in a syncable plain-Markdown `stream-and-stones.md` file inside your tasks folder (zero hidden JSON sync conflicts).
- Stream & Stones walks all reachable linked tasks with `status: todo` and dynamically sums their durations (`20m own + 15m + 15m = 50m`).
- The calculated rollup is **never written back into the YAML** (your own `duration: 20` stays clean).
- Circular links (`A → B → A`) are automatically detected and ignored without infinite loops.

---

## 5. Frequently Asked Questions

**Q: Why didn't my 5-minute task jump into the 7-minute Ghost gap before my meeting?**
By design! Stream & Stones enforces **Strict Liquid Order** — tasks never reorder themselves behind your back. Tasks placed after a Stone also wait for that Stone to complete. If you want that 5-minute task before your meeting, move it up explicitly across the Stone (`↑` / `K`) or click the Ghost gap to materialize a quick task there.

**Q: Will Ghost gaps clutter my folder with empty files?**
No. Ghosts exist purely in memory while the gap exists. A `.md` file is only created if you explicitly click/materialize the Ghost.

**Q: What if I edit a `.md` file in another text editor or directly in Obsidian?**
Both Obsidian (`VaultSync`, debounced with self-write echo filtering) and the interactive TUI (`fs.watch`, with self-write/self-delete echo guards) automatically detect external disk edits and reconcile the timeline while preserving your local Undo/Redo history. You can also press **`R`** at any time to trigger an immediate manual reload.
