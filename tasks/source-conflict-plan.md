# Implementation Plan: Same-Field Source Conflict Detection & Resolution (M4 Studio)

Source spec: [SPEC-same-field-conflict-resolution.md](../spec/SPEC-same-field-conflict-resolution.md)  
Decision record: [GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)

## Overview

Eliminate silent file-wins overwrites when an external Terraform refresh modifies the same resource field, setting, or variable binding as an unsaved Studio draft. Keep one canonical `Architecture` model and one semantic undo history, detect and preserve Studio's draft value on conflicted fields, redact sensitive values, and surface a contextual, canvas-first conflict review dialog with undoable **Use Source** / **Keep Studio** resolution and save-gate protection.

## Architecture Decisions

- **Pure conflict detection & reconciliation module (`studio/src/sourceConflicts.ts`):** Keep all conflict detection, opaque-ID alignment, sensitive-key redaction, value formatting, newer-refresh reconciliation, and resolution patch application zero-DOM / zero-React so every invariant is unit-tested under `node --test`.
- **Opt-in conflict-preserving rebase (`historyRebase.ts`):** Export `buildIdentityIdRemap`, `same`, and `remapArchitectureIds` for shared alignment, and add an optional `{ preserveConflicts?: boolean }` option on `rebaseSnapshot` / `rebaseHistory`. When enabled, non-overlapping source changes still merge cleanly while same-field conflicts retain the Studio draft's value pending explicit user resolution.
- **One undoable semantic resolution action (`model.ts`):** Add `preserveConflicts?: boolean` to the `rebase` action and a `resolveSourceConflicts` action applying one or more chosen `Use Source` field resolutions in a single semantic history step (`historyReducer` pushes one `past` entry so Ctrl+Z reverts cleanly).
- **Canvas-first contextual banner + native `<dialog>` (`SourceConflictDialog.tsx` + `App.tsx`):** Show zero UI when `pendingConflicts.length === 0`. When conflicts exist, render a compact contextual banner (`N source conflict(s) to review` + **Review conflicts**) and gate `openDraftSave` / `openSaveAll` so clicking Save with unresolved conflicts opens the conflict review dialog first.

## Task List

### Phase 1: Pure Conflict Detection, Secret Redaction & Rebase Preservation (TDD)
- [x] Task 1: Build `studio/src/sourceConflicts.ts`, `studio/src/sourceConflicts.test.ts`, and opt-in `preserveConflicts` support in `studio/src/historyRebase.ts` + `studio/src/historyRebase.test.ts` using RED → GREEN TDD.

### Checkpoint: Foundation
- [x] Focused `sourceConflicts.test.ts` and `historyRebase.test.ts` pass (RED → GREEN verified) and Studio `check` is clean.

### Phase 2: Reducer Action, Conflict Review Dialog & `App.tsx` Wiring
- [x] Task 2: Add `resolveSourceConflicts` and `preserveConflicts` to `studio/src/model.ts`, create accessible `studio/src/SourceConflictDialog.tsx` + CSS in `studio/src/styles.css`, and wire conflict detection, contextual banner, save gate, and dialog into `studio/src/App.tsx` and `studio/package.json`.

### Checkpoint: Complete
- [x] Full Studio `check`, `test` (all 39 test files including `sourceConflicts.test.ts`), and `build:webview` pass freshly.
- [x] `HANDOFF.md` and `GATE-A-DECISIONS.md` updated with tested revisions, files changed, and verification evidence.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Existing `rebaseHistory` callers/tests expect file-wins when `preserveConflicts` is omitted | Medium | Default `preserveConflicts` to `false` in `rebaseSnapshot`/`rebaseHistory` and pass `preserveConflicts: true` on hosted Studio refreshes in `App.tsx`. |
| Sensitive setting values leak in conflict dialog | High | Classify sensitive keys (`password`, `secret`, `token`, `api_key`, `private_key`, `connection_string`, `credential`, `sas_token`, etc.) in `sourceConflicts.ts` and replace formatted preview with `[Redacted sensitive value]`. |
| Stale conflict overwrites a newer source refresh | High | Reconcile `pendingConflicts` on every incoming refresh: update `sourceValue`/`sourceRevision` when still conflicting, auto-clear when incoming source now matches Studio, and clear on architecture switch. |
| Persistent UI chrome violates canvas-first rule | Medium | Render the conflict banner strictly when `pendingConflicts.length > 0`. |
