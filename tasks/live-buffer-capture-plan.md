# Implementation Plan: Coherent Editor-Buffer Snapshot Collector & Dirty-Save Guard (M3 Desktop)

Source spec: [SPEC-live-buffer-capture.md](../spec/SPEC-live-buffer-capture.md)  
Decision record: [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)

## Overview

Implement the Desktop-only open-buffer snapshot foundation (`T05`), debounce/cancellation/stale-response coordinator (`T06` Desktop adapter), and fail-closed dirty-buffer guard on Studio saves in `extensions/cloudforge` without modifying Backend Rust code or the canonical service protocol.

## Architecture Decisions

- **Pure, zero-`vscode` core (`src/canvas/bufferSnapshot.ts`):** Path normalization, file kind classification (`hcl` | `tfvars` | `lockfile`), `.tfvars` metadata-only redaction, bounds/omission tracking (`256` files, `2 MiB`/file, `8 MiB` total), deterministic SHA-256 composite `snapshotKey`, dirty-target conflict matching, and `BufferSnapshotCoordinator` (debounce + `AbortController` + stale/out-of-order rejection) live in a pure TypeScript module tested directly with `node --test`.
- **Fail-closed dirty-buffer save guard (`DIRTY_EDITOR_BUFFER`):** Before `onPreviewDraftSave`, `onApplyDraftSave`, `onPreviewSaveAll`, `onApplySaveAll`, and `onPreviewBlockMoves` call the Rust service, check open VS Code documents under the active architecture root. If any target file (or any HCL file in the architecture for block moves) has unsaved edits in a native VS Code editor, return `{ ok: false, error: { code: 'DIRTY_EDITOR_BUFFER', message: ... } }` naming the relative file(s) without writing disk or auto-saving.
- **Preview-to-apply token tracking for batch saves:** Remember the target filenames of the latest `previewFocusedSaveBatch` / `previewBlockMoves` token in `extension.ts` so edits made in a native editor *between Preview and Apply* are still blocked cleanly at `onApplySaveAll`.
- **Conservative architecture root scoping:** Resolve local project architectures to `<workspaceFolder>/architectures/<displayName>`, standalone Terraform roots to `<workspaceFolder>`, and never guess outside `workspaceFolders` for linked repositories.
- **Sanitized status bar provenance:** Append only a count and sanitized relative filenames (never absolute host paths or file contents) to the CloudForge status bar tooltip when dirty Terraform/OpenTofu buffers exist for the active architecture.

## Task List

### Phase 1: Pure Snapshot Collector, Conflict Guard & Coordinator (TDD)
- [x] Task 1: Build `extensions/cloudforge/src/canvas/bufferSnapshot.ts` and `extensions/cloudforge/test/bufferSnapshot.test.ts` with RED → GREEN TDD.

### Checkpoint: Foundation
- [x] Focused `bufferSnapshot.test.ts` passes (RED → GREEN verified) and `tsc --noEmit` is clean.

### Phase 2: Extension Wiring, Dirty-Save Guard & Status Provenance
- [x] Task 2: Wire document change/open/close/save listeners, active architecture root resolution, fail-closed dirty-save guards on all 5 save/preview handlers, and sanitized status bar dirty-buffer provenance in `extensions/cloudforge/src/extension.ts`.

### Checkpoint: Complete
- [x] Full extension suite (`node --test`), `tsc --noEmit`, `esbuild.mts`, and `git diff --check` pass freshly.
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated with tested revisions, files changed, verified checks, and remaining live-Workbench / Gate B steps.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Raw `.tfvars` secrets leak into snapshot payload or error messages | High | Enforce `text: undefined, redacted: true` for all `.tfvars`/`.tfvars.json` entries inside `captureBufferSnapshot` and assert serialized JSON contains zero secret strings in unit tests. |
| Windows path case / separator differences miss a dirty target | High | Normalize drive letters/paths case-insensitively with POSIX `/` separators and strip leading `./` before matching target files. |
| User dirties a native editor between Save All preview and Apply | Medium | Track previewed batch filenames by `previewToken` and re-check dirty targets in `onApplySaveAll`. |
| Late/out-of-order transport response overwrites newer capture state | High | Track monotonic `generation` and `snapshotKey` in `BufferSnapshotCoordinator`; abort superseded calls via `AbortSignal` and discard mismatched replies. |
