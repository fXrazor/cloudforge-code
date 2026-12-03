# Implementation Plan: Guarded Change Review with Source Provenance & Preserved Unsupported HCL (M4 T12 + M6 T22)

**Approved Specification:** [SPEC-guarded-change-review.md](../spec/SPEC-guarded-change-review.md)  
**Branch:** `fXrazor/m4-t12-m6-change-review` (based on `origin/main` `220cf9578b02`)  
**Scope:** Desktop Studio only (`extensions/cloudforge/studio/`); zero Rust backend or canonical protocol edits.

---

## Architecture & Module Ownership

1. **Pure Change Review Provenance Model (`extensions/cloudforge/studio/src/changeReview.ts`):**
   - Zero React/DOM dependencies — testable directly with `node --test`.
   - Reuses existing pure primitives without duplicating logic:
     - `parseStructuredExpression` (`./structuredExpression.ts`) to classify changed/existing HCL expressions as `varRef`, `resourceAttrRef`, `stringTemplate` (`structured-expression`) vs. `unsupported` (preserved raw HCL).
     - `isSensitiveConflictField` (`./sourceConflicts.ts`) and `isSensitiveProperty` (`./variables.ts`) to redact sensitive values (`[Redacted sensitive value]`) and flag `hasSensitiveChanges`.
     - `resourceSourceFile` (`./terraformProjection.ts`), `resourceIdentity` (`./resourceIdentity.ts`), `outputSourceFile` (`./outputs.ts`), and `terraformValueText` (`./additionalTerraform.ts`).
     - `isStaleDiagnostic` (`./diagnostics.ts`) to tag `validation` / `cli` diagnostics as stale when their `sourceRevision` differs from `diskSourceRevision`.
   - Core pure exports:
     - `summarizeTargetFileChanges(architecture, baseline, targetFiles)`:
       - Inspects resources belonging to `targetFiles` (normalized lowercase `.tf` match; if `targetFiles` is empty, returns empty summary).
       - Diffs `settings`, `fieldBindings`, `resourceRefs`, `terraformExtras.attrs`, `terraformExtras.blocks`, and `outputs` against `baseline` (matching by `id` or `resourceIdentity`).
       - Classifies each field change as `'structured-expression'` (with `expressionKind`: `'varRef' | 'resourceAttrRef' | 'stringTemplate'`), `'guided-field'`, or `'raw-extra'`.
       - Collects **preserved unsupported HCL** items (`PreservedUnsupportedItem`) for every resource in `targetFiles` that has `terraformExtras` attributes whose expression is outside the `T11` subset (`parseStructuredExpression(...).kind === 'unsupported'`) or extra nested blocks without a matching form block, clearly marked as preserved untouched.
       - Computes `hasSensitiveChanges: boolean` and redacts all sensitive before/after values to `[Redacted sensitive value]`.
     - `summarizeReviewDiagnostics(input)`:
       - Groups diagnostics relevant to `targetFiles` / resources in `targetFiles` into strictly separate `ReviewDiagnosticGroup[]` buckets:
         1. `buffer-parse` — unsaved editor syntax diagnostics from `liveProjection.diagnostics` matching `targetFiles` (or architecture-level parse errors when `liveProjection.status === 'invalid-stale'`).
         2. `local` — Studio local catalogue/output diagnostics on resources in `targetFiles` (explicitly labeled *"Local Studio checks — not Terraform or cloud provider validation"*).
         3. `validation` — Rust service validation diagnostics + `validationRun` summary tagged with `sourceRevision` and `stale: boolean`.
         4. `cli` — OpenTofu/Terraform CLI `validate` diagnostics + `engineReport` summary tagged with engine/version, `sourceRevision`, and `stale: boolean`.
         5. `plan` — Existing read-only `enginePlanReport` summary (when present), explicitly tagged with engine/version, `sourceRevision`, `stale: boolean`, *"Read-only preview — not applied"*, and *"Input completeness unverified (.tfvars, lockfile, and local modules are outside disk sourceRevision)"*.
     - `evaluateSaveReadiness(input)`:
       - Deterministic fail-closed gate returning `{ canSave, blockCode, blockMessage, recoveryAction }`:
         - `UNRESOLVED_CONFLICTS` when `pendingConflicts.length > 0` → recovery `'review-conflicts'`
         - `DIRTY_EDITOR_BUFFER` when any `targetFile` is in `liveProjection.dirtyFiles` (including `'invalid-stale'`) → recovery `'save-editor'`
         - `STALE_PREVIEW` when `previewSourceRevision` is present and `diskSourceRevision` is present and `previewSourceRevision !== diskSourceRevision` → recovery `'refresh-preview'`
         - `FILE_MISMATCH` when single-file `previewFileName !== targetFileName` → recovery `'refresh-preview'`
         - `NO_PREVIEW` / `BUSY` when busy or preview not ready → no save.
     - `buildChangeReviewSummary(input)`: composes provenance metadata (disk revision, preview revision, live buffer status, dirty/omitted files, non-execution note), `changes`, `preservedUnsupported`, `diagnosticGroups`, `hasSensitiveChanges`, and `readiness`.

2. **Shared Provenance UI & Guarded Save Dialog Integration:**
   - `extensions/cloudforge/studio/src/ChangeReviewProvenance.tsx` (compact, reusable subcomponent used by both `DraftSaveDialog.tsx` and `SaveAllDialog.tsx` to avoid duplicating provenance rendering):
     - Renders compact provenance strip: Disk `rev <8-hex>` · Preview `rev <8-hex>` (with `Stale` text badge if mismatched) · Buffer state (`Saved on disk` / `Live unsaved buffers` / `Invalid unsaved syntax` / `Stale vs disk`) · Omitted files warning when `incomplete`.
     - Renders blocking alert (`role="alert"`) when `readiness.blockCode` is `UNRESOLVED_CONFLICTS`, `DIRTY_EDITOR_BUFFER`, or `STALE_PREVIEW`, with inline recovery button (**Review conflicts** or **Refresh preview**).
     - Renders collapsible `<details>` sections (keeping dialog compact):
       - **Studio edits to reconcile (N)** — lists structured expression edits (`T11` kind badge), guided field edits, and raw extras with sensitive values redacted.
       - **Preserved unsupported HCL (N)** — explicitly confirms unsupported raw attributes/blocks in target files are kept untouched.
       - **Checks & evidence by origin** — separate labeled rows for `buffer-parse`, `local`, `validation`, `cli`, and `plan`, with explicit stale badges and non-execution notice (*"Saving writes Terraform files only; it does not run validate, plan, or apply."*).
   - `extensions/cloudforge/studio/src/DraftSaveDialog.tsx`:
     - Accepts optional `review?: ChangeReviewSummary`, `onReviewConflicts?: () => void`.
     - Disables **Save file** whenever `review && !review.readiness.canSave`.
     - When `review?.hasSensitiveChanges` is true, defaults the raw HCL `<details>` to **collapsed** and appends `" · Contains sensitive fields — review before expanding"` to its `<summary>`.
   - `extensions/cloudforge/studio/src/SaveAllDialog.tsx`:
     - Accepts optional `review?: ChangeReviewSummary`, `onReviewConflicts?: () => void`.
     - Disables **Save N files** whenever `review && !review.readiness.canSave`.
   - `extensions/cloudforge/studio/src/App.tsx`:
     - Memoizes `draftChangeReview` (for `saveFileName`) and `saveAllChangeReview` (for `saveAllFiles`) only while each respective dialog is open (zero work during normal canvas editing!).
     - Passes `review` and `onReviewConflicts={() => { setSaveDialogOpen(false); setSaveAllOpen(false); setConflictDialogOpen(true); }}` into `DraftSaveDialog` and `SaveAllDialog`.
   - `extensions/cloudforge/studio/src/editor-refinement.css`:
     - Adds clean, light/dark-compatible, forced-colors-safe styling for `.change-review-provenance`, `.change-review-meta`, `.change-review-badge`, `.change-review-details`, `.change-review-list`, and `.change-review-sensitive-note`.
   - `extensions/cloudforge/studio/package.json`:
     - Adds `src/changeReview.test.ts` to the `test` script.

---

## TDD & Verification Plan

1. **RED Phase:** Write `extensions/cloudforge/studio/src/changeReview.test.ts` covering all 7 acceptance criteria before writing `changeReview.ts`:
   - Structured `T11` expression edit (`varRef`, `resourceAttrRef`, `stringTemplate`) attribution + simultaneous preserved unsupported HCL (`cidrsubnet(...)` / custom extra block) untouched.
   - Sensitive field redaction (`password`, `client_secret`, `connection_string`) → `[Redacted sensitive value]` + `hasSensitiveChanges: true`.
   - Stale preview revision (`previewSourceRevision !== diskSourceRevision`) → `canSave: false`, `blockCode: 'STALE_PREVIEW'`.
   - Dirty native editor buffer on target file (both `'live'` and `'invalid-stale'`) → `canSave: false`, `blockCode: 'DIRTY_EDITOR_BUFFER'`, while dirty file on an *unrelated* file does not falsely block a clean target file.
   - Unresolved same-field conflicts → `canSave: false`, `blockCode: 'UNRESOLVED_CONFLICTS'`.
   - Diagnostic origin separation (`buffer-parse`, `local`, `validation`, `cli`, `plan`) with staleness flags, non-applied plan copy, and unverified input completeness copy.
   - Clean save readiness when preview matches disk revision, target file is clean, and zero conflicts exist.
2. **GREEN Phase:** Implement `changeReview.ts` and confirm all new tests pass.
3. **UI Integration:** Create `ChangeReviewProvenance.tsx`, wire `DraftSaveDialog.tsx`, `SaveAllDialog.tsx`, `App.tsx`, `editor-refinement.css`, and `studio/package.json`.
4. **Fresh Full Verification:**
   - Full Studio unit test suite (all 44 files sequentially on Windows Node 24)
   - Studio `check` (`tsc --noEmit`) & `build:webview` (`node build.ts --stage-media`)
   - Extension `tsc -p extensions/cloudforge/tsconfig.json --noEmit` & `esbuild.mts`
   - Full Extension unit test suite (`CLOUDFORGE_REPO=Z:\CloudForge-Backend`, 41 files)
   - `git diff --check`
5. **Handoff & Merge:** Update `docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md` and `HANDOFF.md`, commit, push, open PR, and merge into `fXrazor/cloudforge-code:main`.
