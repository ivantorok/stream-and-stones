# Stream & Stones — Simple User Stories

Each story below describes a real everyday goal in plain English, along with exact steps any user can follow to verify it works in the **Browser Playground**, **Terminal TUI**, or **Obsidian Plugin**.

> **Tip:** You can also run all 10 stories automatically in 2 seconds with `npm run verify`!

---

### US-01: Empty My Head Without Organizing (Brain Dump)
**As a** user with lots of tasks swirling in my head,  
**I want to** type one thought per line and have each one saved immediately as a plain Markdown file,  
**So that** nothing gets lost and I don't have to pick folders, tags, or dates yet.

- **Try it:**
  - *Browser Playground (`npm run demo`)*: Choose scenario **Fresh Brain Dump**, type `Buy coffee beans`, press **Enter**, type `Team sync meeting`, press **Enter**.
  - *TUI (`npm run tui -- ./demo-tasks`)*: Press `1`, type a thought, press `Enter`.
- **How you know it worked:**
  - Each line immediately appears as a flat `YYYY-MM-DD-HHmm-xxxx-slug.md` file in the Vault Inspector / folder.
  - Inside the `.md` file, valid YAML frontmatter (`id`, `title`, `status: todo`, `anchored: false`, `duration: 30` — or your configured `defaultDurationMinutes`, `links: []`) is already written.
  - Zero subfolders (`now/` or `later/`) are created.

---

### US-02: Quickly Decide "Now" vs. "Later" (Swipe Triage)
**As a** user looking at a fresh list of captured thoughts,  
**I want to** sort one card at a time by swiping right for **Now** or left for **Later**,  
**So that** today's list stays focused without deleting or moving files around.

- **Try it:**
  - *Browser Playground*: Pick scenario **Swipe Triage Queue**. Drag the top card right (green glow → **Now**) and the next card left (purple glow → **Later**), or click **Now →** / **← Later** / **Accept All**.
  - *TUI*: In Phase 2 (`2`), press `l` / `→` for Now, `h` / `←` for Later, or `A` for Accept All.
- **How you know it worked:**
  - Cards routed to **Now** appear in Phase 3 Agenda; cards routed to **Later** appear in the **Later (N)** drawer.
  - Every `.md` file stays in the exact same flat folder.

---

### US-03: Lock a Fixed Meeting as a Stone (`[STONE]`) & Flow Around It
**As a** user with a fixed meeting at `18:00`,  
**I want to** anchor that meeting so flexible tasks flow around it without ever being split in half,  
**So that** I see an honest schedule including any small gap before the meeting.

- **Try it:**
  - *Browser Playground*: Load **Stream & Stones Showcase** (clock at `17:23`). Observe `Review release notes` (`30m`) starting at `17:23`, a yellow dashed **Ghost (7m)** gap starting at `17:53`, **`[STONE] Team sync meeting`** (`30m`) starting at `18:00`, and `Ship v1 announcement` starting intact at `18:30`.
  - *TUI / Desktop*: Select a task with `j`/`k`, press `s` to anchor it right at its current timeline position, or press `S` (or click its time badge), type `18:00`, and press `Enter`.
- **How you know it worked:**
  - The anchored task displays `[STONE]` and `anchored: true` + `due: "...T18:00:00"` in its `.md` file.
  - The next task that doesn't fit in the 7-minute gap jumps the entire Stone instead of splitting.
  - A dashed **Ghost (7m)** card appears automatically without creating any `.md` file.

---

### US-04: Turn a Ghost Gap Into a Real Task With One Click
**As a** user who notices a 7-minute Ghost gap before my meeting,  
**I want to** click the Ghost gap and give it a title,  
**So that** I can intentionally use that small window (e.g., "Quick inbox check") without manual time math.

- **Try it:**
  - *Browser Playground*: Click the yellow dashed **Ghost (7m)** card, type `Quick inbox check`, and click **Create** (or press **Enter**).
  - *TUI*: Highlight the `[GHOST]` row with `j`/`k`, press `m` (or `Enter`), type `Quick inbox check`, press `Enter`.
- **How you know it worked:**
  - The Ghost disappears and is replaced by `17:53 Quick inbox check (7m)`.
  - A brand-new flat `.md` file with `duration: 7` appears in the folder.

---

### US-05: Undo & Redo Safely (Even Across Files)
**As a** user who swiped the wrong way or materialized a Ghost by mistake,  
**I want to** press **Undo** and have both the UI and my `.md` files revert cleanly,  
**So that** experimenting with my schedule feels completely stress-free.

- **Try it:**
  - *Browser Playground*: Right after US-04, click **Undo** in the header, then click **Redo**.
  - *TUI*: Press `u` to undo, `Ctrl+r` to redo.
- **How you know it worked:**
  - Clicking **Undo** removes the materialized `.md` file and brings back the 7m Ghost gap.
  - Clicking **Redo** restores the task and its `.md` file.

---

### US-06: Watch Present Time Push the Schedule Honestly
**As a** user whose afternoon ran late,  
**I want** the current clock to push overdue Stones and shrink or absorb obsolete Ghost gaps automatically,  
**So that** my Agenda is always an honest mirror of right now.

- **Try it:**
  - *Browser Playground*: In **Stream & Stones Showcase** (at `17:23`), click **`+15m`** three times until the clock passes `18:00` (e.g. `18:08`), or load **Present-Time & Stone Collision**.
- **How you know it worked:**
  - As time advances past `17:53`, the 7m Ghost shrinks and then vanishes cleanly once the gap closes.
  - Once `now()` passes `18:00`, the `[STONE]` Stone shifts immediately to start at `now()` (e.g. `18:08–18:38`), pushing any overlapping Stone behind it too.

---

### US-07: Keep My Task Priority Order Intact (No Tetris Jumping)
**As a** user who put a 30-minute priority task ahead of a 5-minute errand,  
**I want** the engine to respect my exact order instead of secretly moving small errands ahead of big tasks,  
**So that** my plan stays predictable and calm.

- **Try it:**
  - *Browser Playground / TUI*: With a 7m Ghost gap before an `18:00` Stone, place a 30m task followed by a 5m task.
- **How you know it worked:**
  - The 5m task waits politely behind the 30m task after the Stone.
  - If *you* decide to do it earlier, click **↑** (or press `K` in TUI) to move it up explicitly — then it slides right before the Stone.

---

### US-08: Automatic Rollup Duration for Linked Subtasks
**As a** user breaking a big task into linked Markdown subtasks (`[[subtask]]`),  
**I want** the parent task's timeline block to automatically include all unfinished (`todo`) subtask durations — even if notes link in a circle,  
**So that** my schedule reflects the true total effort without manually re-summing numbers.

- **Try it:**
  - *Browser Playground / Obsidian*: Load **Stream & Stones Showcase**. Look at `Ship v1 announcement` — its badge reads **`50m (20m + 2)`**. Press **`i`** (or open **··· → Inspect task** on mobile) to view its read-only Task Inspector & timed `Sub-Agenda preview:`, or click its title to inspect its two `[[wikilinks]]`.
  - *TUI*: Highlight `Ship v1 announcement` and press `i` to open the Task Inspector; its last line shows a read-only `Sub-Agenda preview:` with each linked subtask's start time and duration.
- **How you know it worked:**
  - The parent shows `50m` (`20m` own + `15m` + `15m` linked todo subtasks), while its YAML still cleanly preserves `duration: 20`.
  - Open the **Later** drawer and mark one linked subtask done (`✓`) — the parent immediately drops to `35m (20m + 1)`.

---

### US-09: Edit Any `.md` File Externally and Sync Cleanly
**As a** Markdown / Obsidian user who edits notes in my favorite editor,  
**I want** external edits to duration, title, or status in `.md` files to sync straight back into Stream & Stones,  
**So that** plain text files remain the true source of truth.

- **Try it:**
  - *Browser Playground*: Click `Review release notes`, change `duration: 30` to `duration: 15` in the right-hand Vault Inspector editor, and click **Save External Edit**.
  - *TUI*: Edit any `.md` file in another terminal or editor — the TUI's live `fs.watch` watcher automatically reloads it (or press **`R`** to reload manually).
- **How you know it worked:**
  - The timeline recalculates immediately (`17:23 – 17:38`), and the Ghost gap before `18:00` widens from `7m` to `22m`!

---

### US-10: Park Tasks in "Later" Without Guilt and Pull Them Back Anytime
**As a** user whose day got busy,  
**I want to** defer a task from today's Agenda to Later and pull it back whenever I have room,  
**So that** today's stream stays realistic without losing good ideas.

- **Try it:**
  - *Browser Playground*: Click **Later** on any Agenda card, then click **Later (N)** in the top bar and click **→ Now** on any parked item.
  - *TUI*: Press `d` on an Agenda task to defer it; press `L` to open the Later drawer; press `l` or `Enter` to promote a task back to Now.
- **How you know it worked:**
  - Deferred tasks disappear from the timeline immediately and wait safely in Later.
  - Promoting a task puts it right back into the live Agenda stream.
