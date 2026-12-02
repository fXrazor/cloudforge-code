# Spec: Coherent Editor-Buffer Snapshot Collector & Dirty-Save Guard (M3 Desktop) — V1

**Status:** Approved — user authorized fail-closed dirty-buffer save guard and V1 implementation on 2 December 2026.  
**Module ID:** `live-buffer-capture` (Desktop portion of Milestone M3: `T05`, Desktop coordinator half of `T06`, plus immediate Gate A #1/#4/#6/#7 dirty-buffer save protection)  
**Parent Decision Record:** [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)  
**Repository Scope:** CloudForge Code OSS desktop extension only (`E:\Orca\CloudForge-Code\swordtail`, no Backend Rust or canonical protocol changes).

---

## Objective

Build the Desktop-side foundation for live unsaved-buffer projection and protect users from silently overwriting unsaved native Terraform/OpenTofu editor buffers during Studio guarded saves:

1. **Coherent Open-Buffer Snapshot Collector (`T05`):**
   - Collect a deterministic, memory-only snapshot of open VS Code text documents scoped strictly to the active architecture root (supports `.tf`, `.tf.json`, `.tofu`, `.tofu.json`, `.tfvars`, `.tfvars.json`, and `.terraform.lock.hcl`, plus local subdirectory files under the architecture root).
   - Compute a deterministic **composite snapshot identity** (`snapshotKey`) combining:
     - `workspaceId`, `architectureId`, and `diskSourceRevision`
     - Sorted list of `(relativePath, documentVersion, dirty, contentKind)` entries
     - Monotonic `generation` counter incremented on every capture
   - Strictly separate **disk `sourceRevision`** from **buffer snapshot identity** (Gate A #5).
   - **Secret-safe by construction (Gate A #7):** For `.tfvars` and `.tfvars.json` buffers, capture **metadata only** (`relativePath`, `documentVersion`, `dirty`, `byteLength`, `redacted: true`) — **never** include raw `.tfvars` text in the snapshot payload, diagnostics, logs, or Webview messages.
   - **Bounded & fail-closed (Gate A #10):** Enforce explicit safety limits matching Backend bounds (`MAX_BUFFER_FILES = 256`, `MAX_BUFFER_FILE_BYTES = 2 * 1024 * 1024`, `MAX_BUFFER_TOTAL_BYTES = 8 * 1024 * 1024`). Any file outside the active architecture root, non-file URI, oversized file, or count/total-byte overflow is classified explicitly (`omittedFiles` with typed reason `oversized` | `fileLimit` | `totalByteLimit`, plus `incomplete: true`) — never silently dropped.
   - Zero disk writes, zero saves, zero Terraform/OpenTofu process execution.

2. **Debounce, Cancellation & Stale-Response Coordinator (`T06` Desktop Adapter):**
   - Provide a pure, testable `BufferSnapshotCoordinator` that coalesces rapid edit bursts (configurable debounce, default `250 ms`), cancels superseded in-flight work via `AbortController`, and rejects late/out-of-order responses whose `snapshotKey` or `generation` no longer matches the latest captured snapshot.
   - Expose explicit typed states: `idle`, `pending`, `current`, `superseded`, `cancelled`, `stale`, `unavailable`.
   - Accept an injectable `BufferSnapshotTransport` so Backend Gate B (`ephemeral-buffer-snapshot` RPC) can plug in later without rewriting Desktop capture or ordering logic.

3. **Immediate Dirty-Buffer Save Guard & Status Provenance in `extension.ts`:**
   - Observe `workspace.onDidChangeTextDocument`, `workspace.onDidOpenTextDocument`, `workspace.onDidCloseTextDocument`, and `workspace.onDidSaveTextDocument` for supported Terraform/OpenTofu files in the active architecture, updating the in-memory `BufferSnapshotCollector` (without saving or mutating disk).
   - Before `onPreviewDraftSave`, `onApplyDraftSave`, `onPreviewSaveAll`, `onApplySaveAll`, and `onPreviewBlockMoves` run in `extension.ts`, check whether any target file (or active architecture `.tf`/`.tf.json`/`.tofu`/`.tofu.json` buffer for block moves) currently has **unsaved edits in a native VS Code editor**.
   - If a target file has an unsaved native buffer, fail closed with a clear, actionable `DraftSaveError` naming the dirty file(s) (`Save or discard unsaved editor changes in <file> before saving from Studio`) so Studio never silently overwrites or diverges from an open dirty editor buffer (Gate A #1 & #4).
   - Surface sanitized dirty-buffer provenance (count + relative filenames only — zero file contents, zero absolute host paths) in the extension status bar tooltip when dirty Terraform buffers exist for the open architecture.

---

## Tech Stack

- **Platform:** VS Code / Code OSS Extension API (`vscode` ^1.74.0, pinned `src/vscode-dts/vscode.d.ts`)
- **Language:** TypeScript (strict, `extensions/cloudforge/tsconfig.json`)
- **Runtime / Test Runner:** Node.js `v24.22.1` built-in `node:test` and `node:assert/strict`
- **Dependencies:** Zero new dependencies (uses `node:crypto` SHA-256 for deterministic composite snapshot keys and built-in `AbortController`).

---

## Commands

All commands run from the worktree root (`E:\Orca\CloudForge-Code\swordtail`):

```powershell
# Typecheck the CloudForge extension
.\node_modules\.bin\tsc.cmd -p extensions\cloudforge\tsconfig.json --noEmit

# Run focused buffer snapshot & coordinator unit tests
node --test extensions\cloudforge\test\bufferSnapshot.test.ts

# Run full CloudForge extension unit test suite
$env:CLOUDFORGE_REPO = 'Z:\CloudForge-Backend'; $files = (Get-ChildItem extensions\cloudforge\test\*.test.ts).FullName; node --test $files

# Bundle the extension with esbuild
node extensions\cloudforge\esbuild.mts

# Check diff hygiene
git diff --check
```

---

## Project Structure

```text
extensions/cloudforge/
├── src/
│   ├── extension.ts                   → Wire open-document listeners, dirty-buffer save guard on draft/save-all/block-move handlers, and status bar dirty-buffer provenance
│   └── canvas/
│       └── bufferSnapshot.ts          → Pure zero-vscode module: path/kind classifier, coherent snapshot builder, .tfvars redaction, size/count bounds, deterministic composite snapshotKey, dirty-target conflict detector, and BufferSnapshotCoordinator (debounce + AbortController + stale-response rejection)
└── test/
    └── bufferSnapshot.test.ts         → Unit tests covering capture, ordering, path scoping, .tfvars redaction, bounds/omissions, dirty-save target guard, debounce/cancel/out-of-order rejection
```

---

## Code Style

Follow existing CloudForge extension conventions:
- Pure domain/state logic lives in `extensions/cloudforge/src/canvas/bufferSnapshot.ts` with **zero `vscode` imports** so every rule is fast and deterministic under `node --test`.
- Explicit `readonly` interfaces, discriminated unions for outcomes/omissions, strict path normalization (`/` separators, rejecting `..` traversal or outside-root paths), Microsoft license header, tabs for indentation.
- All user-facing messages in `extension.ts` use `l10n.t(...)`.

Representative example:

```ts
export type SourceBufferKind = 'hcl' | 'tfvars' | 'lockfile';

export interface CapturedBufferEntry {
	readonly relativePath: string;
	readonly kind: SourceBufferKind;
	readonly documentVersion: number;
	readonly dirty: boolean;
	readonly byteLength: number;
	/** Undefined for redacted `.tfvars`/`.tfvars.json` entries (Gate A #7). */
	readonly text?: string;
	readonly redacted: boolean;
}
```

---

## Testing Strategy

- **Unit tests (`node --test extensions/cloudforge/test/bufferSnapshot.test.ts`):**
  - **File classification & root scoping:** Accepts `.tf`, `.tf.json`, `.tofu`, `.tofu.json`, `.tfvars`, `.tfvars.json`, and `.terraform.lock.hcl` inside the active architecture root (case-insensitive Windows drive/path normalization, POSIX relative paths); rejects files outside the root, `..` traversal, non-`file` schemes, and unrelated extensions.
  - **Deterministic identity:** Identical sorted buffer sets produce identical `snapshotKey` hashes; changing any document's `version`, `dirty` flag, `diskSourceRevision`, or adding/closing a file changes `snapshotKey` deterministically; file input order does not affect `snapshotKey`.
  - **`.tfvars` redaction (Gate A #7):** `.tfvars` and `.tfvars.json` buffers always have `redacted: true` and `text === undefined`, preserving only metadata (`relativePath`, `documentVersion`, `dirty`, `byteLength`) — verified that secret strings never appear in serialized snapshot JSON.
  - **Bounds & incompleteness (Gate A #10):** Files > 2 MiB, > 256 files, or total bytes > 8 MiB set `incomplete: true` and record typed `omittedFiles` entries instead of silently dropping them.
  - **Dirty-save target conflict guard:** `findDirtyTargetConflicts` detects overlapping dirty buffers (case-insensitive on Windows, normalizing leading `./` or backslashes) for single-file save, Save All batch targets, and whole-architecture block moves; clean open buffers or dirty buffers in unrelated files do not block saves.
  - **Coordinator debounce, cancellation & stale rejection (`T06`):**
    - Coalesces rapid sequential captures into one transport invocation after debounce.
    - Aborts an in-flight request via `AbortSignal` when a newer capture arrives.
    - Discards an out-of-order late resolution from an older generation/snapshotKey so older state never overwrites newer state.
    - Returns explicit `unavailable` / `cancelled` / `superseded` outcomes without throwing or faking success.
- **Full regression suite:** `tsc --noEmit`, `esbuild.mts`, and all 40 extension test files (`node --test`) pass with 0 failures.

---

## Boundaries

### Always Do
- Keep `bufferSnapshot.ts` 100% pure (zero `vscode`, `fs`, or child-process imports).
- Redact `.tfvars` and `.tfvars.json` text completely (metadata only) and never log raw source contents or absolute host paths.
- Fail closed when a Studio save targets a file with unsaved native editor edits; preserve both the editor buffer and the Studio draft intact.
- Distinguish `diskSourceRevision` from composite buffer `snapshotKey` everywhere.

### Ask First
- Adding any Backend JSON-RPC method or modifying `docs/protocol/cloudforge-service-v1.md` / `Z:\CloudForge-Backend`.
- Changing Studio webview UI or installing `extensions/cloudforge/studio/node_modules`.
- Automatically saving dirty VS Code editor buffers on the user's behalf.

### Never Do
- Never write, format, or auto-save a VS Code editor document during capture or conflict checking.
- Never include raw `.tfvars`/`.tfvars.json` values in snapshots, errors, status bar tooltips, logs, or Webview messages.
- Never invoke Terraform/OpenTofu or network calls from buffer capture.
- Never treat an incomplete/truncated snapshot as a complete architecture or infer resource deletions from omitted files.

---

## Success Criteria

1. `captureBufferSnapshot(...)` produces a deterministic, root-scoped, sorted, memory-only snapshot with composite `snapshotKey` separate from `diskSourceRevision`, zero disk I/O, explicit `.tfvars` metadata-only redaction, and explicit `incomplete` / `omittedFiles` reporting at the 256-file / 2 MiB / 8 MiB bounds.
2. `BufferSnapshotCoordinator` coalesces rapid edits, cancels superseded requests via `AbortSignal`, rejects stale/out-of-order replies, and distinguishes `current`, `superseded`, `cancelled`, `stale`, and `unavailable` states.
3. In `extension.ts`, attempting `onPreviewDraftSave`, `onApplyDraftSave`, `onPreviewSaveAll`, `onApplySaveAll`, or `onPreviewBlockMoves` while a target file has an unsaved native VS Code buffer returns a clear fail-closed `DraftSaveError` without writing disk or discarding either draft; clean buffers and unrelated dirty files continue saving normally.
4. When dirty Terraform/OpenTofu buffers exist for the active architecture, the status bar tooltip reports sanitized relative filenames only (no raw paths or values).
5. All unit tests (`bufferSnapshot.test.ts` + full extension test suite), `tsc --noEmit`, `esbuild.mts`, and `git diff --check` pass cleanly.

---

## Out of Scope (Deferred)

- **Backend ephemeral-snapshot RPC (`T02`–`T04`) & live Studio graph re-projection (`T07`–`T09`):** Deferred until Backend Gate B is opened in a separate `CloudForge-Backend` worktree and Studio dependencies are installed.
- **Same-field Studio conflict resolution UI (`T10` in `studio/src/historyRebase.ts`):** Separate next Desktop module (Studio-scoped).
- **Linked-repository architecture buffer resolution when repository root lives outside VS Code `workspaceFolders`:** If an architecture root path cannot be resolved safely inside `workspaceFolders`, collector reports `rootResolved: false` / empty scoped capture rather than guessing paths outside the workspace.

---

## Open Questions

1. **Dirty-buffer save guard behavior:** When Studio tries to preview/save a file that has unsaved edits in a native VS Code editor, should V1 **fail closed with an actionable error message** telling the user to save or discard the native editor buffer first (recommended — matches Gate A #1/#4 and avoids auto-saving), or show a VS Code modal prompt offering "Save editor file first"?
2. **Default debounce interval for `BufferSnapshotCoordinator`:** Should V1 start with `250 ms` (matching the existing `extension.ts` save/watcher debounce) as an explicitly configurable parameter until real measurements refine it under Gate A #10?
