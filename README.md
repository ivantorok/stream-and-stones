# Stream & Stones (`stream-and-stones`)

Pure TypeScript core engine implementing the **Checkpoint v1** specification ([docs/checkpoint-v1-csomag.md](docs/checkpoint-v1-csomag.md)):

- **Zero-dependency core (`src/core/`)** — no Obsidian API, no Node `fs`, no browser/Node globals.
- **Timeline Calculator (`calculateTimeline`)** — "Patak és Kövek" engine with present-time primacy, stone-stone collision resolution, strict liquid task ordering (no Tetris jumping), full stone jumps, and ephemeral Ghost slots.
- **Graph Walker (`calculateRollupDuration`)** — queue-based BFS rollup duration with cycle protection and `status: todo` filtering.
- **Parser & Serializer (`parseTaskMarkdown`, `serializeTaskMarkdown`)** — strict YAML frontmatter schema and wikilink extraction.
- **In-Memory State Machine (`CoreStateMachine`)** — 3-phase workflow (Brain Dump -> Triage -> Agenda) with Undo/Redo, reordering, and Ghost materialization.

## Commands

```bash
npm install
npm test
npm run typecheck
npm run build
```
