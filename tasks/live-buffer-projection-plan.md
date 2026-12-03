# Implementation Plan: Desktop Live Editor-Buffer Projection & Stale Last-Valid Retention (M3 T06–T08)

Source spec: [SPEC-live-buffer-projection.md](../spec/SPEC-live-buffer-projection.md)  
Backend contract: Stage 14 `projectEphemeralSnapshot` (`CloudForge-Backend` PR #14, `f7db918`, commit `e9461cb`)

## Architecture Decisions
- **Defense-in-depth Electron-main validation:** `cloudForgeServiceChannel.ts` allowlists `projectEphemeralSnapshot` and enforces opaque IDs, 64-hex revisions, POSIX relative paths, mandatory `.tfvars` redaction, and the 1.9 MiB overlay byte cap before IPC reaches Rust.
- **Pure extension adapter (`extensions/cloudforge/src/canvas/liveProjection.ts`):** Builds bounded Stage 14 requests from `CoherentBufferSnapshot` (sending dirty buffers + redacted `.tfvars`/`.terraform.lock.hcl`, spilling excess into `omittedFiles` + `incomplete: true`) and parses sanitized responses with strict fail-closed handling on `status: 'invalid'`.
- **Canvas-open 250 ms coordinator in `extension.ts`:** Reuses M3 `BufferSnapshotCoordinator` (debounce + `AbortController` + stale/out-of-order rejection). Runs only while `canvasPanel.isOpen` is true; clears back to `'saved'` + disk refresh when dirty buffers return to 0.
- **Pure Studio state machine (`studio/src/liveProjectionState.ts`):** Tracks `'saved' | 'live' | 'partial' | 'invalid-stale' | 'stale' | 'unavailable'` with monotonic `generation` filtering and `lastValidSnapshotKey` retention so syntax errors NEVER clear the canvas.
- **Conflict-preserving single-model rebase (`App.tsx`):** Valid live projections rebase onto `Architecture` with `preserveConflicts: true` (zero per-keystroke Studio undo entries; same-field conflicts route to `SourceConflictDialog`).

## Tasks
- [x] Task 1: Allowlist & validate `projectEphemeralSnapshot` in Electron main (`cloudForgeService.ts`, `cloudForgeServiceChannel.ts`, `cloudForgeServiceChannel.test.ts`).
- [x] Task 2: Build pure `liveProjection.ts` + TDD tests, extend `protocol.ts` & `canvasPanel.ts`, and wire `BufferSnapshotCoordinator` in `extension.ts`.
- [x] Task 3: Build pure `liveProjectionState.ts` + TDD tests, add `'provisional-buffer'` freshness to `graphProvenance.ts`, and wire `webviewBridge.ts`, `VisualTopbar.tsx`, `TechnicalGraph.tsx`, `App.tsx`, `styles.css`, and `studio/package.json`.
- [x] Task 4: Run fresh verification across Electron-main typecheck, Extension (41 files + `tsc` + `esbuild`), and Studio (42 files + `check` + `build:webview`), update `HANDOFF.md` & `GATE-A-DECISIONS.md`, and commit cleanly.
