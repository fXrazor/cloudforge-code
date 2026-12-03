# Spec: Desktop Live Editor-Buffer Projection & Stale Last-Valid Retention (M3 T06–T08, Gate C)

**Status:** Approved — user authorized Gate C (250 ms debounce while Canvas is open + conflict-preserving `rebase` with `preserveConflicts: true`) on 2 December 2026.  
**Module ID:** `live-buffer-projection` (Milestone M3: `T06`–`T08`)  
**Parent Decision Record:** [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)  
**Paired Backend Contract:** Stage 14 `projectEphemeralSnapshot` merged in `CloudForge-Backend` PR #14 (`f7db918`, commit `e9461cb`, Protocol v1).  
**Repository Scope:** CloudForge Code OSS only (`E:\Orca\CloudForge-Code\swordtail`, branch `fXrazor/m3-live-buffer-projection`, base `a1786f58210`).

---

## Objective

Connect Desktop's existing coherent buffer collector (`bufferSnapshot.ts`, M3 `T05`) to Backend Stage 14's stateless `projectEphemeralSnapshot` RPC (`e9461cb`) so unsaved `.tf`/`.tf.json`/`.tofu`/`.tofu.json` editor edits project live into Studio with explicit provenance, zero auto-saves, conflict preservation, and fail-closed last-valid retention on invalid syntax:

1. **Electron Main Broker Validation (`src/vs/code/electron-main/cloudForgeService.ts`, `cloudForgeServiceChannel.ts`):**
   - Allowlist `projectEphemeralSnapshot` in `CloudForgeServiceMethod` and `cloudForgeMethods`.
   - Validate all parameters strictly at the Electron-main boundary: opaque `workspaceId`/`architectureId`, 64-hex `expectedDiskSourceRevision` and optional `clientSnapshotKey`, positive integer `generation`, bounded `buffers` (<= 256) and `omittedFiles` (<= 256), POSIX relative paths (no traversal, drive/UNC, or backslash), `.tfvars` MUST have `redacted: true` and no `text`, and total serialized overlay payload <= `maxBatchBytes` (1.9 MiB).
   - Never log buffer contents or write to disk.

2. **Extension Host Transport Adapter & Live Sync (`T06`):**
   - Add pure `extensions/cloudforge/src/canvas/liveProjection.ts` (+ TDD unit tests in `test/liveProjection.test.ts`):
     - `buildEphemeralSnapshotRequest(snapshot)`: projects a `CoherentBufferSnapshot` into Stage 14 `projectEphemeralSnapshot` params, sending dirty buffers + redacted `.tfvars`/`.terraform.lock.hcl` entries and safely capping total payload under 1.9 MiB (recording any overflow in `omittedFiles` + `incomplete: true`).
     - `parseEphemeralSnapshotResponse(raw, architectureName)`: validates and normalizes the Stage 14 reply into a typed `CanvasLiveProjectionPayload` (`status: 'live' | 'partial' | 'invalid' | 'stale' | 'unavailable'`, `diskSourceRevision`, `ephemeralSnapshotKey`, `generation`, `dirtyFiles`, `fileStates`, `diagnostics`, optional `graph`, optional `resourceValues`).
   - Wire `BufferSnapshotCoordinator` (250 ms debounce, `AbortController` cancellation, stale/out-of-order rejection) in `extensions/cloudforge/src/extension.ts` on `onDidChangeTextDocument` / `onDidOpenTextDocument` / `onDidCloseTextDocument` when the active architecture has dirty supported buffers and the canvas is open:
     - Calls `_cloudforge.callService('projectEphemeralSnapshot', params)`.
     - On `STALE_SOURCE`: posts `{ status: 'stale' }` and schedules a disk refresh.
     - On `status: 'invalid'`: posts `{ status: 'invalid', diagnostics, fileStates, ... }` with **`graph: undefined` and `resourceValues: undefined`**.
     - On `status: 'complete' | 'partial'`: posts `{ status: 'live' | 'partial', ..., graph, resourceValues }` to `CanvasPanel`.
     - When dirty count returns to 0 (editor edits discarded/undone back to clean): posts `{ status: 'saved' }` and triggers a clean disk refresh so the canvas re-syncs with saved files.

3. **Studio Freshness Provenance & Stale Last-Valid Retention (`T07`–`T08`):**
   - Add pure `extensions/cloudforge/studio/src/liveProjectionState.ts` (+ TDD unit tests in `studio/src/liveProjectionState.test.ts`):
     - Tracks `LiveProjectionState` (`status: 'saved' | 'live' | 'partial' | 'invalid-stale' | 'stale' | 'unavailable'`, `diskSourceRevision`, `ephemeralSnapshotKey`, `lastValidSnapshotKey`, `generation`, `dirtyFiles`, `invalidFiles`, `diagnostics`, `incomplete`).
     - Enforces Gate A #3: transitioning to `'invalid-stale'` preserves `lastValidSnapshotKey` and never emits an empty architecture; a subsequent valid buffer with higher `generation` cleanly recovers to `'live'`.
     - Produces accessible plain-text badge and contextual banner copy (zero raw source values, never color alone).
   - Wire into `webviewBridge.ts`, `App.tsx`, `VisualTopbar.tsx`, `TechnicalGraph.tsx` (`graphProvenance.ts` adding `'provisional-buffer'` freshness!), and `styles.css`:
     - **`VisualTopbar.tsx`:** Extends the existing compact revision pill (`rev a1b2c3d4 · Live unsaved` / `rev a1b2c3d4 · Stale (syntax error)` / `rev a1b2c3d4 · Partial live`) — zero persistent toolbar chrome when saved.
     - **Contextual stale/invalid banner (`App.tsx`):** Shown ONLY when `status` is `'invalid-stale'`, `'stale'`, or `'partial'` with omitted files; names the offending file(s) and editor `documentVersion`, keeps the last-valid `Architecture` visible on canvas, and offers **Refresh** without auto-saving or mutating the buffer.
     - **Single-model conflict-safe rebase (`App.tsx`):** Valid live projections rebase into the single `Architecture` draft using the existing `preserveConflicts: true` path (zero per-keystroke Studio undo entries; same-field conflicts with unsaved Studio edits surface in `SourceConflictDialog` rather than clobbering!).
     - **Technical Graph (`graphProvenance.ts`):** When `liveBufferActive` is true, edge provenance displays `'provisional-buffer'` freshness (`Provisional live buffer (key <short> over rev <short>)`) or stale warning when `'invalid-stale'`.

---

## Tech Stack

- **Electron Main Broker:** TypeScript (`src/vs/code/electron-main/cloudForgeService.ts`, `cloudForgeServiceChannel.ts`), tested via `src/vs/code/test/electron-main/cloudForgeServiceChannel.test.ts`.
- **Extension Host:** TypeScript (`extensions/cloudforge/src/`), `node:test`, `esbuild.mts`.
- **Studio Webview:** React 19.3, TypeScript 7.0 (`extensions/cloudforge/studio/`), `node:test`, `build:webview`.
- **Dependencies:** Zero new dependencies.

---

## Commands

All commands run from `E:\Orca\CloudForge-Code\swordtail`:

```powershell
# Extension typecheck, bundle & unit tests
.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit
node extensions\cloudforge\esbuild.mts
# Focused + full 41-file extension test suite (CLOUDFORGE_REPO=Z:\CloudForge-Backend)

# Studio typecheck, build & unit tests
corepack pnpm --dir extensions/cloudforge/studio check
corepack pnpm --dir extensions/cloudforge/studio build:webview
# Focused + full 42-file Studio test suite

# Diff hygiene
git diff --check
```

---

## Project Structure

```text
src/vs/code/electron-main/
├── cloudForgeService.ts                      → Add `'projectEphemeralSnapshot'` to `CloudForgeServiceMethod`
└── cloudForgeServiceChannel.ts               → Allowlist + strictly validate `projectEphemeralSnapshot` params
src/vs/code/test/electron-main/
└── cloudForgeServiceChannel.test.ts          → Add broker validation tests (valid overlay, `.tfvars` redaction, path escape, size cap)

extensions/cloudforge/
├── src/canvas/
│   ├── protocol.ts                           → Add `liveProjection` host→webview message & types
│   ├── liveProjection.ts                     → Pure request builder & response parser (zero `vscode` imports)
│   └── canvasPanel.ts                        → Add `postLiveProjection` delivery method
├── src/extension.ts                          → Wire `BufferSnapshotCoordinator` → `projectEphemeralSnapshot` → `canvasPanel`
└── test/liveProjection.test.ts               → TDD unit tests for request builder, 1.9 MiB overflow omission, response parsing, invalid fail-closed

extensions/cloudforge/studio/
├── package.json                              → Register `src/liveProjectionState.test.ts`
└── src/
    ├── liveProjectionState.ts                → Pure live projection state machine & accessible copy helpers (zero React/DOM)
    ├── liveProjectionState.test.ts           → TDD unit tests for saved/live/partial/invalid-stale/stale recovery & generation ordering
    ├── webviewBridge.ts                      → Add `liveProjection` host message types
    ├── graphProvenance.ts                    → Add `'provisional-buffer'` freshness state for live unsaved buffers
    ├── graphProvenance.test.ts               → Add test coverage for `'provisional-buffer'` freshness
    ├── VisualTopbar.tsx                      → Extend existing revision pill with live/stale text provenance
    ├── TechnicalGraph.tsx                    → Forward optional `liveProjectionStatus` / `ephemeralSnapshotKey` into provenance summary
    ├── App.tsx                               → Handle `liveProjection` messages (conflict-safe rebase on valid, retain last-valid on invalid, contextual banner)
    └── styles.css                            → Compact accessible styles for live/stale pill and contextual invalid-buffer banner
```

---

## Boundaries

### Always Do
- Keep one `Architecture` draft and one semantic undo history; live buffer projections MUST NOT push per-keystroke undo entries.
- Preserve existing `DIRTY_EDITOR_BUFFER` save guard: live projection is strictly read-only visibility and NEVER allows Studio Save to silently overwrite unsaved editor buffers.
- Keep `invalid-stale` fail-closed: NEVER clear or empty the canvas when an unsaved buffer has a syntax error.
- Keep zero persistent extra chrome when the workspace is clean/saved.

### Ask First
- Changing Backend Rust code or `cloudforge-service-v1.md` (already merged in Backend PR #14, `f7db918`).
- Auto-saving or modifying native VS Code editor buffers from Studio.
- Adding any new dependency.

### Never Do
- Never send unredacted `.tfvars`/`.tfvars.json` contents across Electron IPC or to the webview.
- Never log buffer text or raw source snippets in telemetry, diagnostics, or error strings.
- Never let an older out-of-order `generation` overwrite a newer projection.

---

## Open Questions for Gate C Approval

1. **Live projection debounce & trigger scope:** Run `projectEphemeralSnapshot` on a **250 ms debounce** only while the **Architecture Canvas webview is open** (recommended — matches existing save watcher debounce and avoids background parsing when the user isn't looking at Studio), or run continuously even when Studio is closed?
2. **Simultaneous Studio draft + live editor edit behavior:** Rebase valid live buffer updates into Studio using the existing **conflict-preserving `rebase` (`preserveConflicts: true`)** so non-overlapping edits appear live while same-field conflicts open the contextual **Review conflicts** banner without losing Studio edits (recommended — reuses M4 `T10` cleanly), or pause live canvas updates whenever Studio has any unsaved canvas edit?
