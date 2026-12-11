# Task List: Coherent Editor-Buffer Snapshot Collector & Dirty-Save Guard (M3 Desktop)

Plan: [live-buffer-capture-plan.md](live-buffer-capture-plan.md)  
Spec: [SPEC-live-buffer-capture.md](../spec/SPEC-live-buffer-capture.md)

## Task 1: Build pure `bufferSnapshot.ts` collector, conflict detector, and coordinator (TDD)

**Description:** Implement `extensions/cloudforge/src/canvas/bufferSnapshot.ts` with zero `vscode` imports: supported file classification (`.tf`, `.tf.json`, `.tofu`, `.tofu.json`, `.tfvars`, `.tfvars.json`, `.terraform.lock.hcl`), strict root-scoped relative path normalization, `.tfvars` metadata-only redaction, 256-file / 2 MiB / 8 MiB safety bounds with typed `omittedFiles` and `incomplete` flag, deterministic SHA-256 `snapshotKey` separate from `diskSourceRevision`, `findDirtyTargetConflicts` (single file, batch files, and architecture-wide HCL check), and `BufferSnapshotCoordinator` (configurable debounce, `AbortController` cancellation, stale/out-of-order rejection). Write failing tests first in `extensions/cloudforge/test/bufferSnapshot.test.ts`, confirm RED, then implement to GREEN.

**Acceptance criteria:**
- [x] Scoping accepts supported files under the active architecture root and rejects outside-root paths, `..` traversal, non-file schemes, and unsupported extensions.
- [x] `snapshotKey` is order-independent and changes whenever any document version, dirty flag, file set, or `diskSourceRevision` changes.
- [x] `.tfvars` and `.tfvars.json` buffers always emit `redacted: true` and `text: undefined` (verified zero secret leakage in JSON).
- [x] Bounds (`256` files, `2 MiB`/file, `8 MiB` total) mark `incomplete: true` and populate typed `omittedFiles`.
- [x] `findDirtyTargetConflicts` detects overlapping dirty targets case-insensitively on Windows while ignoring clean buffers and unrelated files.
- [x] `BufferSnapshotCoordinator` coalesces rapid edits, aborts superseded runs, rejects out-of-order replies, and returns typed outcomes.

**Verification:**
- [x] Tests pass: `node --test extensions\cloudforge\test\bufferSnapshot.test.ts`
- [x] Typecheck succeeds: `.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit`

**Dependencies:** None

**Files likely touched:**
- `extensions/cloudforge/src/canvas/bufferSnapshot.ts`
- `extensions/cloudforge/test/bufferSnapshot.test.ts`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Task 1
- [x] Focused `bufferSnapshot.test.ts` passes (RED → GREEN verified)
- [x] Extension TypeScript check passes

---

## Task 2: Wire open-buffer observer, fail-closed dirty-save guard, and status bar provenance in `extension.ts`

**Description:** Integrate `captureBufferSnapshot` and `findDirtyTargetConflicts` into `extensions/cloudforge/src/extension.ts`. Resolve the active architecture root conservatively, observe `onDidChangeTextDocument`, `onDidOpenTextDocument`, `onDidCloseTextDocument`, and `onDidSaveTextDocument` to refresh dirty-buffer state, fail closed with `DIRTY_EDITOR_BUFFER` on `onPreviewDraftSave`, `onApplyDraftSave`, `onPreviewSaveAll`, `onApplySaveAll` (tracking batch targets per previewToken), and `onPreviewBlockMoves`, and surface sanitized dirty relative filenames in the status bar tooltip.

**Acceptance criteria:**
- [x] `onPreviewDraftSave`, `onApplyDraftSave`, `onPreviewSaveAll`, `onApplySaveAll`, and `onPreviewBlockMoves` fail closed with an actionable `DIRTY_EDITOR_BUFFER` error naming the dirty file(s) whenever a target has unsaved native editor edits.
- [x] Clean open buffers and dirty buffers in unrelated files do not block Studio saves.
- [x] Status bar tooltip reflects sanitized dirty-buffer count and relative filenames without exposing absolute paths or file contents.
- [x] No disk writes, auto-saves, or Backend protocol changes occur during buffer observation.

**Verification:**
- [x] Typecheck succeeds: `.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit`
- [x] Bundle succeeds: `node extensions\cloudforge\esbuild.mts`
- [x] Full extension suite passes: `$env:CLOUDFORGE_REPO = 'Z:\CloudForge-Backend'; $files = (Get-ChildItem extensions\cloudforge\test\*.test.ts).FullName; node --test $files`
- [x] Diff hygiene passes: `git diff --check`

**Dependencies:** Task 1

**Files likely touched:**
- `extensions/cloudforge/src/extension.ts`

**Estimated scope:** Small (1 file)

---

## Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-live-buffer-capture.md` met
- [x] Full extension test suite, `tsc --noEmit`, `esbuild.mts`, and `git diff --check` pass freshly
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated
