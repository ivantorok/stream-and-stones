# Mobile & Desktop Testing, Evaluation, and BRAT Delivery Architecture

This document records the engineering investigation, empirical evaluation, iterations, and tooling built for testing **Stream & Stones** across **TUI**, **Obsidian Desktop**, and **Obsidian Mobile (Android / iOS)** on a local Linux Mint machine (`Intel Core i5-5257U 2C/4T @ 2.70 GHz, 8 GiB RAM, X11 session`) alongside physical Android phones updated via **BRAT**.

---

## 1. Why Plain Chrome Testing Failed for Obsidian Mobile

In earlier iterations, testing the plugin inside standalone Google Chrome (`demo/index.html` or headless browser component tests) left huge blind spots compared to the real Android Obsidian app:

1. **Missing Obsidian Mobile Chrome & CSS Variables (`app.css` + `body.is-mobile.is-phone`)**:
   - Real Obsidian Mobile adds `body.is-mobile`, `body.is-phone`, and `body.is-floating-nav`, and renders a fixed floating bottom navigation bar (`.mobile-navbar`, `height: var(--navbar-height, 52px)`, offset by `var(--navbar-bottom-offset, 34px)`) plus a top `.view-header` (`45px`).
   - Plain Chrome has no `.mobile-navbar` and no `body.is-phone`. When we first booted Stream & Stones inside **real Obsidian Mobile mode (`obsidian dev:mobile on` at `390x844`)**, we immediately caught `.mobile-navbar` (`y: 760..812`) completely occluding `.sns-footer` (`y: 768..800`)!
2. **Self-Targeting `@container` Rules & Phone Viewport Wrapping**:
   - Plain Chrome desktop screenshots at `1320x780` never exercised `360px–390px` phone widths inside Obsidian's mobile leaf container, hiding the fact that `@container sns-root (max-width: 520px)` cannot style `.sns-root` itself and that `.sns-header` was wrapping onto 2 lines (`73px` tall instead of `38px`).
3. **Synthetic JS PointerEvents vs. Real Compositor Touch Physics**:
   - Dispatching `new PointerEvent()` in JS bypasses the browser compositor's hit-testing (`document.elementFromPoint`), `touch-action: pan-y` gesture arbitration, element occlusion checks, and screen-edge deadzones.
4. **Desktop NVMe RAM-Cache I/O vs. Android Capacitor Flash-Storage Bridge**:
   - On Linux Desktop or in-memory browser mocks, reading or writing a file takes `< 0.05 ms`. On Android Obsidian, every `vault.create`, `vault.modify`, or `vault.adapter.write` crosses the Capacitor WebView-to-Native bridge to mobile flash storage (`5–15 ms` per operation). If the UI waits for sequential file writes before updating the DOM, touch interactions feel sluggish.

---

## 2. Feasibility Matrix of Mobile Testing Solutions on This 8 GB Linux Mint Machine

We evaluated four candidate approaches against the hardware and OS constraints of this machine (`7.7 GiB` usable RAM with `~3.9 GiB` used by Linux Mint + Obsidian Desktop, 2 physical CPU cores / 4 threads, `XDG_SESSION_TYPE=x11`, no passwordless root daemon installation):

| Approach | UI Fidelity | Perf Fidelity | Host RAM / CPU Cost | Verdict on 8 GB Linux Mint |
|---|---|---|---|---|
| **1. Standalone Headless Chrome (`demo/index.html`)** | Low (no Obsidian `app.css`, no `.mobile-navbar`, no `body.is-phone`) | Low (0 ms memory I/O, desktop CPU) | ~120 MiB | **Keep for README GIFs & quick visual playground only.** Insufficient for mobile QA. |
| **2. Local Android OS Emulator (QEMU/KVM AVD or Waydroid)** | Exact Android APK | Medium (x86_64 translating ARM or heavy QEMU overhead) | **3.2 – 4.5 GiB RAM**, 2 full cores (causes swap thrashing on 8 GiB host); Waydroid requires root `binderfs` + Wayland (`x11` active) | **Impractical on this 8 GB X11 machine.** Running Android System WebView + QEMU alongside Linux Mint + Obsidian Desktop exhausts physical RAM. |
| **3. Real Obsidian `dev:mobile on` + CDP Hardware/Touch/CPU/Flash-Latency Harness (`npm run verify:mobile`)** | **High** (real Obsidian `1.15.1` `app.css`, real `app.isMobile`, real `body.is-phone`, real `.mobile-navbar`, real `390x844` / `360x800` / `360x640` / `390x440` IME viewports, real CDP compositor touch swipes & Arrange drags) | **High** (`4x` CDP CPU throttling + injected `15 ms` Capacitor flash bridge latency + CDP `Performance.getMetrics`) | **0 MiB extra RAM** (reuses running Obsidian process) | **Primary Automated Local Mobile Gate (`npm run verify:mobile`).** Runs 11 end-to-end checks. |
| **4. BRAT Release Pipeline + In-App On-Device Mobile Benchmark (`npm run release:brat` + `run-mobile-benchmark`)** | **100% Real Android Phone Hardware** | **100% Real Android CPU, WebView, Gboard IME & Flash Storage** | **0 MiB on laptop** (runs directly on user's phones) | **Primary Physical Device Verification Loop.** 1 command publishes to BRAT; 1 tap on phone exports `StreamAndStones-Mobile-Report.md` to the Vault. |

---

## 3. Spike-First TDD Principle

Before writing or locking in an automated mobile test, **always run a small, fast empirical spike first** (inspecting live DOM geometry, CSS custom properties, event listeners via `getEventListeners()`, and visual screenshots via `Page.captureScreenshot` in `obsidian dev:mobile on`). The wrong test assumption can set up long spirals of dead ends, whereas 2–3 small spikes expose the real browser/Obsidian behavior in seconds.

## 4. What We Built & Fixed Through Iteration

### Iteration 1: Discovering Real Mobile Bugs via `obsidian dev:mobile on` + `dev:cdp`
When we switched the live Obsidian instance into phone emulation (`390x844` @ `3x` DPR, `touch: mobile`, `dev:mobile on`), our diagnostic probes immediately exposed five concrete mobile issues:
1. **`.mobile-navbar` Occluded `.sns-footer` on `body.is-phone`**: Fixed in `obsidian/styles.css` by reserving `calc(10px + var(--navbar-height, 52px) + max(0px, var(--navbar-bottom-offset, var(--safe-area-inset-bottom, 0px)) - var(--keyboard-height, 0px)))` on `body.is-phone:not(.is-hidden-nav) .sns-root` (and `.sns-help-backdrop`).
2. **Self-Targeting `@container sns-root` No-Op & 2-Line Header Wrapping**: Moved `.sns-root` narrow horizontal padding (`12px`) to `@media (max-width: 560px)` and `body.is-phone .sns-root`, and compacted `.sns-header` / `.sns-tabs` / `.sns-toolbar` spacing inside `@container sns-root (max-width: 520px)` so the header stays on a single `38px` row on both `390px` and compact `360px` phones.
3. **`isCoarseTouchDevice()` & Touch Action Strip Parity on `body.is-mobile`**: Updated `isCoarseTouchDevice()` in `src/obsidian/views/dom-utils.ts` and `obsidian/styles.css` to honor `body.is-mobile` in addition to `@media (hover: none) and (pointer: coarse)`.
4. **Virtual Keyboard (`max-height: 480px`) Viewport Compression**: Compacted `.sns-shell`, `.sns-body`, `.sns-dump-section`, and `.sns-triage-card` under `@media (max-height: 480px)` so focused inputs stay completely visible between `.sns-header` and `.sns-footer` when the Android virtual keyboard occupies the bottom half of the screen (`390x440`).
5. **Triage Card Touch Swipes Triggered Obsidian Mobile's Sliding Sidebar Drawer (`data-ignore-swipe`) AND Child `.sns-triage-title` Implicit Touch Capture Cancelled Swipes**:
   - By inspecting `getEventListeners(app.workspace.containerEl)` via `obsidian dev:cdp`, we found that Obsidian Mobile's workspace touch handler explicitly checks `r.dataset.ignoreSwipe` (`data-ignore-swipe="true"`). Adding `data-ignore-swipe="true"` and touch propagation guards on `.sns-triage-card` prevents Triage swipes from pulling open Obsidian Mobile's sidebar drawers.
   - When dispatching real CDP `Input.dispatchTouchEvent` swipes across `.sns-triage-card` with a multi-word title, the touch landed on the child `<div class="sns-triage-title">`, giving it implicit touch pointer capture. When `card.setPointerCapture(id)` was called after 6px of horizontal movement, `.sns-triage-title` fired a `lostpointercapture` event that bubbled to `card` and prematurely cancelled the drag! Fixed by setting `pointer-events: none` on `.sns-triage-card:not(.is-editing) .sns-triage-title` / `.sns-triage-meta` and ignoring bubbled `lostpointercapture` events where `ev.target !== card`.
6. **Optimistic Synchronous UI Updates + Parallel Flash-Storage Persistence**:
   - Updated `PersistentEngine` (`src/adapters/persistent-engine.ts`) to run independent task `.md` writes and syncable plain-Markdown `stream-and-stones.md` metadata writes in parallel (`Promise.all`) after folder verification (with debounced ordering-only metadata writes on rapid mutations), and exposed an `onMutated` synchronous post-mutation callback.
   - Updated `ObsidianViewModel` (`src/obsidian/view-model.ts`) to emit the updated UI snapshot immediately when `CoreStateMachine` transitions in memory (`< 1 ms`), while still awaiting full disk persistence before resolving action Promises. Under `4x` CPU throttling and `10 ms` simulated flash latency per file write, UI update latency stays `< 2 ms` (well inside a `16.6 ms` 60fps frame).

### Iteration 2: Automated Local Obsidian Mobile + CDP Verification (`npm run verify:mobile`)
`scripts/verify-obsidian-mobile.mjs` automates 10 end-to-end checks inside the real Obsidian app and always restores desktop mode in `finally`:
1. Plugin & `stream-and-stones:run-mobile-benchmark` command registration.
2. Native Obsidian Mobile Phone activation (`app.isMobile === true`, `body.is-phone`, `390x844 @ 3x DPR`, coarse touch media query, `.mobile-navbar` present).
3. Single-row header (`<= 48px`) and zero `.mobile-navbar` footer occlusion (verified via bounding boxes and `document.elementFromPoint()`) at both `390x844` and `360x640`.
4. Virtual keyboard (`390x440` IME) Brain Dump ergonomics and in-place input reuse across 5 thoughts.
5. Real Chromium compositor touch physics (`Input.dispatchTouchEvent`): screen-edge deadzone guard (`x = 18` blocked), vertical scroll drag lock, `+ Add` touch quick-add in Triage, and 3 swipe-right (`Now`) + 2 swipe-left (`Later`).
6. Touch-safe two-tap title open (`twoTapTitleOpen`), minimal 5-button touch action strip (`>= 44x38px`, single row on phone viewports with zero horizontal overflow), Obsidian native Local Menu (`···` including `Add task below…` and `Add linked subtask…`), `+ Quick-add task` bottom Agenda button, checkbox/title sub-agenda wikilink resolution (`- [ ] [[Title]]`), horizontal Agenda card swipe gestures (`agendaSwipeRightAction` / `agendaSwipeLeftAction`) and separately configurable Later drawer swipe gestures (`laterSwipeLeftAction` default `promote` → back to Agenda, `laterSwipeRightAction` default `remove` → non-destructive removal with `.md` intact, plus Later `···` Local Menu), full-width inline rename (`>= 180px`), compact sub-agenda navigation (`<= 44px`), and parent cursor restoration.
7. Overflowing 25-task mobile Agenda scroll inside `.sns-body` with pinned `.sns-header` and `.sns-footer` above `.mobile-navbar`.
8. `4x` CPU throttling + `10 ms` simulated Capacitor flash storage latency stress test (`< 16 ms` optimistic UI update + parallel task/meta writes + echo cache hit).
9. Live execution of the built-in On-Device Mobile Benchmark command (`runMobileBenchmarkAndExport`) exporting `StreamAndStones-Mobile-Report.md`.
10. Zero Obsidian runtime errors (`obsidian dev:errors`).

### Iteration 3: On-Device In-App Benchmark & Automated BRAT Delivery (`npm run release:brat`)
- **Automated BRAT Release (`npm run release:brat` / `scripts/release-brat.mjs` + `.github/workflows/release.yml`)**:
  - Keeps `package.json`, `obsidian/manifest.json`, root `manifest.json`, and `versions.json` synchronized.
  - Builds and validates `dist/obsidian-plugin/{main.js,manifest.json,styles.css}`, tags, pushes to GitHub, and publishes the GitHub Release with all 3 BRAT assets attached.
- **In-App Mobile Benchmark (`src/obsidian/mobile-benchmark.ts`)**:
  - On any mobile phone where Stream & Stones is installed via BRAT, running **`Stream & Stones: Run mobile UI & performance benchmark (export report to Vault)`** (or tapping **Run benchmark** in Settings → Stream & Stones) executes an isolated benchmark in `_sns_mobile_bench_<timestamp>`, cleans up all temporary files, and writes `StreamAndStones-Mobile-Report.md` directly into the Vault.

---

## 4. Quick Commands Reference

```bash
npm test                     # Unit & integration test suite (Vitest)
npm run verify               # End-to-end verification of US-01..US-10 on real flat .md files
npm run verify:obsidian      # Live Obsidian Desktop E2E verification (11 checks via Obsidian CLI)
npm run verify:mobile        # Live Obsidian Mobile + CDP Touch/Viewport/CPU/Flash-I/O verification (12 checks)
npm run release:brat         # Bump patch version, build, validate & publish GitHub Release for BRAT
npm run release:brat:dry     # Build & validate BRAT release assets without pushing
```
