# Feature-Drift Prevention & Capability Contracts

As **Stream & Stones** evolves across dozens of incremental improvements, individual changes naturally focus on their immediate goal. Without explicit guardrails, older capabilities or founding design decisions can quietly drift—for example:
- a keyboard shortcut (`+` / `-` duration stepping) stops appearing in the Settings tab as newer shortcuts are added;
- a feature (`Load .md file…`) receives a mobile button and menu item while its older twin (`Export .md`) remains keyboard/command-only;
- two valid rules added at different times (`agenda-*.md` snapshots never fabricate deleted files + Vault notes outside `tasksFolder` work as read-only external pointers) fail to compose when loading an older exported Agenda from another folder; or
- a convenience helper (`wouldCreateTaskCycle`) accidentally narrows a founding domain rule (general directed task graphs with multi-task loops).

This document defines the **four industry-standard mechanisms** Stream & Stones uses to prevent feature drift and keep every capability accessible without editing source code.

---

## 1. Industry-Standard Anti-Drift Mechanisms Used in This Repository

1. **Architecture Decision Records (ADRs) & Contradiction Ledger**
   - Founding product and architecture invariants live in [`docs/checkpoint-v1-csomag.md`](checkpoint-v1-csomag.md) and [`USER_WANTS.md`](../USER_WANTS.md).
   - No implementation card may silently remove a user-visible capability or tighten a founding invariant. If two requirements genuinely conflict, the conflict is recorded and resolved explicitly under `kanban/backlog/contradictions/` before behavior changes.
2. **Cross-Surface Capability Matrix (Section 2 below)**
   - Every core capability must remain reachable across **all active client surfaces**:
     1. **TUI / CLI** (keyboard-first)
     2. **Obsidian Desktop** (keyboard-first + optional mouse/hover controls)
     3. **Obsidian Mobile — Touch** (buttons, configurable swipes, and `···` / long-press Local Menus—never stranded behind hidden `<520px` footer keyhints)
     4. **Obsidian Mobile — Hardware / Bluetooth Keyboard** (reliable pane focus + full shortcut customization in Settings)
3. **Additive Coexistence & Configurable Working Modes (`CoreSettings`)**
   - When workflows or preferences differ, features **coexist via configuration** (`src/core/settings.ts`, exposed in Obsidian's **Settings → Stream & Stones** tab and TUI's `~/.config/stream-and-stones/settings.json`) rather than replacing one another in code:
     - **Every keyboard shortcut** (`ALL_CONTROL_ACTION_IDS`) is user-rebindable and resettable to defaults in Settings without changing source code.
     - **Desktop mouse modes** (`titleClickAction`, `titleDoubleClickAction`, `middleClickAction`, `timeClickAction`, `enableHoverActions`) are independently configurable.
     - **Mobile touch & gesture modes** (`twoTapTitleOpen`, `tapTitleAction`, Triage/Agenda/Later swipe & long-press actions, `swipeThresholdPx`, `touchEdgeGuardPx`) are independently configurable.
     - **View & workspace modes** (`tasksFolder`, `exportFolder`, `quickAddScope`, `hideDone`, `arrangeMode`, `recordAgendaHistory`, `locale`, `timeZone`, `defaultDurationMinutes`) coexist non-destructively.
4. **Executable Contract & Non-Regression Tests (`tests/feature-drift-contracts.test.ts` & `tests/repo-consistency.test.ts`)**
   - Documentation alone can drift; **executable tests run on every `npm test` cannot be ignored**.
   - `tests/feature-drift-contracts.test.ts` automatically fails the test suite if:
     - any `ControlActionId` (except TUI-only `app.quit`) is missing from Obsidian's Settings UI (`EDITABLE_OBSIDIAN_SHORTCUTS`), TUI settings serialization, or the `?` Help overlay;
     - any core Agenda/Triage/Later action (`Export .md`, `Load .md`, `Duration −/+`, `Arrange`, `Hide Done`, `Task Inspector`, `Sub-Agenda`, `Group/Ungroup/Elevate`, `Stone`, `Rename`, `Defer/Promote`, `Remove`, `Undo/Redo`) becomes unreachable via Mobile touch UI;
     - tapping an already-selected card or passive pane surface fails to restore keyboard focus for Desktop / Mobile Bluetooth keyboards;
     - `Export Agenda → Load .md` fails across folders or after external notes are pruned from `stream-and-stones.md`; or
     - founding storage/graph invariants (flat `.md` files, zero subfolders, non-destructive curation, multi-task loops allowed while direct self-links `A → A` are forbidden) regress.

---

## 2. Canonical Cross-Surface Capability Matrix

| Capability | TUI / CLI | Obsidian Desktop | Obsidian Mobile (Touch) | Obsidian Mobile (Bluetooth Keyboard) |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1 Brain Dump** (`1 line = 1 .md`) | `1`, `Enter`, `Esc` | `1` tab / key, `Enter`, `Esc` | `Dump` tab, `Enter` | `1`, `Enter`, `Esc`, `Alt+1..3` |
| **Phase 2 Triage** (`Now` / `Later` / `Done`) | `l`/`→`, `h`/`←`, `x`, `A` | Keys + buttons + drag | Swipe L/R + `← Later` / `Now →` / `Accept all` | `l`/`→`, `h`/`←`, `x`, `A` + Settings rebind |
| **Step Duration (`−` / `+`)** | `+`/`=`/`]` & `-`/`[` (all phases) | Keys + `−`/`+` buttons + Local Menu + Commands | `−`/`+` buttons in **Triage, Agenda & Later** + `···` Menu + Commands | Keys (`+`/`-`, `[`/`]`, or custom e.g. `d`/`f` in Settings) |
| **Stone Anchor & Due Time** | `s` (at slot), `S` (time) | `s`/`S`, time click, `◆`/`◇`, Local Menu | Tap time badge, `···` Local Menu, configurable swipe | `s`, `S` + Settings rebind |
| **Ghost Materialization** | `m` / `Enter` on `[GHOST]` | Click Ghost card or `m` / `Enter` | Tap Ghost card | `m` / `Enter` + Settings rebind |
| **Export Agenda / Sub-Agenda to `.md`** | `E` / `--export-agenda` | `E` + **`Export .md` button** + `···` Local Menu + Command | **`Export .md` button** in Agenda & Sub-Agenda + `···` Local Menu + Command | `E` + Settings rebind |
| **Load `.md` / Old `agenda-*.md` (same or cross-folder)** | `f` / `F` / `--input` | `f` / `F` + `Load .md file…` button + `···` Menu + Commands | `Load .md file…` button + `···` Local Menu + Commands | `f` / `F` + Settings rebind |
| **Sub-Agendas & Loops (`A ↔ B` valid, `A → A` blocked)** | `O`/`>`, `<`/`Backspace` | `O`/`>`, dblclick, `↳`, breadcrumbs, Local Menu | Two-tap title (configurable), `···` Local Menu, `← Back` / breadcrumbs | `O`/`>`, `<`/`Backspace` + Settings rebind |
| **Read-Only Task Inspector (`Sub-Agenda preview:`)** | `i` | `i` + `···` Local Menu + Command | `···` Local Menu (`Inspect task`) + Command | `i` + Settings rebind |
| **Arrange, Mark & Group / Elevate** | `M`, `v`, `p`, `U`, `T` | `M` / `Arrange` button, drag `≡`, `v`/`●`, `p`, `U`, `T` | `Arrange` button, left `≡` drag handle (right scroll zone), `○`/`●` mark, `Group…`/`↑ Up`/`⤒ Root` | `M`, `v`, `p`, `U`, `T` + Settings rebind |
| **Later Drawer & Non-Destructive Removal** | `L`, `l`, `D`/`Delete` | `L` / `Later` button, `→ Now`, `×`, `D`, Local Menu | `Later` toolbar button, swipe L/R, `−`/`+`/`→ Now`/`✓`/`×`/`···` | `L`, `l`, `D`/`Delete` + Settings rebind |
| **Hide Done & Clear Done (non-destructive)** | `H`, `X` | `H`, `X`, Local Menu, Commands | `···` Local Menu (`Hide/Show done`), `Show done (N)` button, Commands | `H`, `X` + Settings rebind |
| **Undo / Redo & External Vault Sync** | `u`, `Ctrl+r`, `R`, `fs.watch` | `u`/`Mod+Z`, `Ctrl+r`/`Mod+Shift+Z`, `↶`/`↷`/`↻`, `VaultSync` | Header `↶` / `↷` / `↻` buttons + live `VaultSync` | `u`/`Mod+Z`, `Ctrl+r`, `R` + Settings rebind |
