# Specification: Guarded Change Review with Source Provenance & Preserved Unsupported HCL (M4 T12 + M6 T22)

**Status:** Approved by user on 3 December 2026 (both recommended decisions accepted: sensitive-field redaction in summary cards + collapsed raw HCL `<details>` warning when sensitive fields change; proceed next to M6 `T17` after merge)  
**Scope:** Desktop Studio only (`extensions/cloudforge/studio/`); zero Rust backend or canonical protocol changes.  
**Closes:** Milestone M4 **T12** (*Reconcile one structured Studio edit through guarded source review*) and Milestone M6 **T22** (*Preserve source provenance in guarded change review*).  
**Depends on:** Approved Gate A decisions ([GATE-A-DECISIONS.md](../docs/cloudforge/terraform-workspace/GATE-A-DECISIONS.md)), M3 Live Buffer Projection ([SPEC-live-buffer-projection.md](SPEC-live-buffer-projection.md)), M4 Same-Field Conflict Resolution ([SPEC-same-field-conflict-resolution.md](SPEC-same-field-conflict-resolution.md)), and M4 Structured Expression Control ([SPEC-structured-expression-builder.md](SPEC-structured-expression-builder.md)).

---

## 1. Problem Statement & Outcome

CloudForge's two-step guarded save dialogs (`DraftSaveDialog` and `SaveAllDialog`) already preview focused 3-way merges from the Rust service and fail closed on `DIRTY_EDITOR_BUFFER` or `STALE_SOURCE` at the host boundary. However, before a user confirms **Save**, the review surface still leaves four provenance and safety gaps:

1. **No attribution of structured edits vs. preserved unsupported HCL (`T12`):** Users cannot verify inside the review dialog which structured edits (including `T11` bounded expressions: `varRef`, `resourceAttrRef`, `stringTemplate` and guided form fields) are being reconciled vs. which unsupported raw HCL constructs (`terraformExtras` / raw expressions outside the `T11` subset) remain preserved untouched.
2. **No explicit disk vs. unsaved-buffer provenance (`T22`):** The dialogs show only `rev <8-hex>` without distinguishing persisted disk `sourceRevision` from active unsaved editor buffers (`liveProjection`), invalid-stale syntax errors, or unresolved same-field conflicts — and if disk `sourceRevision` advances while the dialog is open, **Save** is not immediately flagged as stale before clicking.
3. **No diagnostic-origin separation (`T22`):** Users cannot tell at save time which checks assessed the target file(s) (Local catalogue checks vs. Rust service validation vs. CLI `validate` vs. existing read-only plan preview vs. unsaved buffer parse diagnostics), whether those checks are stale relative to current edits, or that saving writes source files only (no engine validation, plan, or apply).
4. **No secret-safe field change summary (`T12` / `T22`):** Field-level edit summaries must never echo sensitive literals into review cards or status announcements.

**Desired outcome:** Enhance `DraftSaveDialog` and `SaveAllDialog` with a pure, deterministic, secret-safe **Change Review Provenance model** (`changeReview.ts`) that surfaces exact target file(s), disk vs. live-buffer identity, structured edit & preserved unsupported HCL summaries, origin-labeled diagnostics with staleness, and fail-closed save gating — with zero extra persistent chrome outside the review dialogs and zero Backend writes outside the existing Rust `previewToken` flow.

---

## 2. Scope & Non-Goals

### In Scope
- Pure deterministic model `extensions/cloudforge/studio/src/changeReview.ts` + unit tests `changeReview.test.ts`:
  - **Target & snapshot provenance (`ChangeReviewProvenance`):**
    - Persisted disk `sourceRevision` (short 8-hex + full comparison) vs. `previewSourceRevision`.
    - Live buffer status (`saved`, `live`, `partial`, `invalid-stale`, `stale`, `unavailable`), affected dirty target files, and `omittedFiles` incomplete-scope warning.
    - Explicit non-execution boundary copy: saving writes `.tf` files through Rust guarded save and does not run Terraform/OpenTofu validate, plan, or apply.
  - **Structured edit & preserved unsupported HCL summary (`summarizeTargetFileChanges`):**
    - Diffs `architecture` against `hostBaseline` for the target file(s), classifying changed fields per resource as:
      - `structured-expression` (`T11` `varRef`, `resourceAttrRef`, or `stringTemplate` parsed via `parseStructuredExpression`),
      - `guided-field` (schema/form setting, binding, meta-argument, or output declaration),
      - `raw-extra` (applied via `CodePanel` additional Terraform).
    - Lists preserved unsupported HCL constructs on resources in the target file(s) (opaque `terraformExtras` attributes/blocks and raw expressions where `parseStructuredExpression` returns `unsupported`) as explicitly **preserved untouched** (never rewritten or normalized).
    - Redacts all values on sensitive field names (`isSensitiveConflictField` / `isSensitiveProperty`) to `[Redacted sensitive value]` in every review summary row.
  - **Origin-grouped diagnostic summary (`summarizeReviewDiagnostics`):**
    - Collects diagnostics relevant to the target file(s)/resources and groups them strictly by origin:
      - `buffer-parse` (unsaved editor syntax diagnostics from `liveProjection.diagnostics`),
      - `local` (Studio catalogue/output checks — explicitly *not* Terraform or cloud provider validation),
      - `validation` (Rust service validation, tagged with its `sourceRevision` and stale status),
      - `cli` (OpenTofu/Terraform CLI `validate`, tagged with engine, version, `sourceRevision`, and stale status),
      - `plan` (existing read-only plan preview metadata if present, tagged with engine, `sourceRevision`, stale status, "not applied", and "input completeness unverified" because `.tfvars`/lockfile/local modules are outside disk `sourceRevision`).
  - **Fail-closed save readiness gate (`evaluateSaveReadiness`):**
    - Explicitly blocks **Save** (disabling the primary button with an accessible explanation and recovery action) whenever any of the following hold:
      1. Unresolved same-field conflicts exist (`pendingConflicts.length > 0`) → action: **Review conflicts** (opens `SourceConflictDialog`).
      2. Preview is stale (`preview.sourceRevision !== diskSourceRevision`) → action: **Preview diff** / **Preview again**.
      3. Any target file has unsaved native editor edits (`liveProjection.dirtyFiles` intersects target files) or invalid unsaved syntax (`liveProjection.status === 'invalid-stale'` on a target file) → guidance: save or revert the open editor buffer first.
      4. Preview is missing, busy, or file name changed since preview.
- UI integration in existing contextual dialogs only (canvas-first rule — zero new always-visible chrome):
  - `extensions/cloudforge/studio/src/DraftSaveDialog.tsx`
  - `extensions/cloudforge/studio/src/SaveAllDialog.tsx`
  - `extensions/cloudforge/studio/src/App.tsx` (pass provenance, baseline, architecture, `liveProjection`, `pendingConflicts`, diagnostics, validation/engine/plan summaries, and `onReviewConflicts` callback)
  - `extensions/cloudforge/studio/src/styles.css` (compact, high-contrast, light/dark-compatible provenance strips & collapsible disclosure sections)

### Out of Scope (Non-Goals)
- No Rust backend or canonical protocol changes (`previewFocusedSave`, `applyFocusedSave`, `previewFocusedSaveBatch`, `applyFocusedSaveBatch` remain unchanged).
- No direct file writes from the webview, no automatic conflict resolution, no silent formatting, no automatic retry after `STALE_SOURCE`.
- No triggering of Terraform/OpenTofu validate, plan, init, or apply from Change Review.
- No `.tf.json` or `.tofu` structured saves (structured save targets remain `.tf` per Gate A).
- No saved variable profiles or remote state reads (covered separately in M6 `T19`–`T21`).

---

## 3. UX States & Accessibility Contract

| State | Required Behavior |
|---|---|
| **Ready to save (clean disk, no conflicts)** | Shows target file(s), disk `rev <8-hex>` matched to preview, categorized Studio edits (structured expressions vs. guided fields), preserved unsupported HCL disclosure (when present), origin-tagged diagnostics summary, and non-execution note. **Save** enabled. |
| **Structured expression + preserved unsupported HCL** | Explicitly lists changed `varRef`/`resourceAttrRef`/`stringTemplate` expression(s) alongside a separate "Preserved unsupported HCL (untouched)" notice naming the affected resource(s)/attribute(s) without altering them. |
| **Stale preview (`preview.sourceRevision !== diskSourceRevision`)** | Shows an explicit `role="alert"` stale-revision notice naming preview vs. current disk revision, disables **Save**, and offers **Preview diff** / **Preview again**. |
| **Dirty native editor buffer on target file** | Shows an explicit `role="alert"` notice naming the dirty target file(s) (and invalid syntax diagnostics if `invalid-stale`), disables **Save** proactively (mirroring the host `DIRTY_EDITOR_BUFFER` guard), and instructs the user to save/revert the editor file first. |
| **Unresolved same-field conflicts** | Blocks **Save**, shows count of unresolved conflicts, and provides a **Review conflicts** button that routes directly to `SourceConflictDialog`. |
| **Sensitive field changed** | Redacts before/after values to `[Redacted sensitive value]` in field change summaries; never logs or copies sensitive literals into status messages. |
| **Cancel / Escape / backdrop close** | Performs zero writes, preserves the in-memory Studio draft untouched, and restores focus to the triggering control. |
| **Accessibility** | Native `<dialog>`, semantic headings, text badges (never color-only), keyboard-operable `<details>` disclosures for detailed change/diagnostic lists, visible focus rings, `role="alert"` for blocking errors, and reduced-motion/forced-colors compatibility. |

---

## 4. Acceptance Criteria (Testable)

1. **Structured edit attribution (`T12`):** Given a resource with a `T11` structured expression edit (`varRef`, `resourceAttrRef`, or `stringTemplate`) and an unrelated unsupported HCL expression/block in `terraformExtras`, `summarizeTargetFileChanges` reports the structured edit separately and lists the unsupported construct under preserved unsupported HCL without rewriting it.
2. **Secret-safe redaction (`T12`/`T22`):** A changed sensitive field (`password`, `client_secret`, `connection_string`, etc.) appears in the change summary with `[Redacted sensitive value]` and zero raw secret text.
3. **Stale revision blocks save (`T22`):** When `preview.sourceRevision !== diskSourceRevision`, `evaluateSaveReadiness` returns `{ canSave: false, blockCode: 'STALE_PREVIEW' }` and the dialog disables **Save**.
4. **Dirty target buffer blocks save (`T22`):** When a target file appears in `liveProjection.dirtyFiles` (valid or `invalid-stale`), `evaluateSaveReadiness` returns `{ canSave: false, blockCode: 'DIRTY_EDITOR_BUFFER' }` and disables **Save** without issuing `applyDraftSave` / `applySaveAll`.
5. **Unresolved conflicts block save (`T22`):** When `pendingConflicts.length > 0`, `evaluateSaveReadiness` returns `{ canSave: false, blockCode: 'UNRESOLVED_CONFLICTS' }` and routes to conflict review.
6. **Diagnostic origin separation (`T22`):** `summarizeReviewDiagnostics` keeps `buffer-parse`, `local`, `validation`, `cli`, and `plan` separate with explicit origin labels, revision/staleness tags, and never marks a plan preview as applied or input-complete.
7. **Cancel safety (`T12`/`T22`):** Closing/cancelling either dialog sends zero apply messages and leaves the Studio architecture and undo history unchanged.

---

## 5. Open Decisions for User Approval

1. **Raw HCL disclosure in `DraftSaveDialog` when sensitive fields are modified:** Keep the existing collapsible `<details>` raw HCL preview as-is (since the user is already authoring local Terraform source) while strictly redacting sensitive values in the structured change-summary cards, OR also add an explicit "Contains sensitive fields — review before expanding" warning on the raw HCL `<details>` summary when any sensitive field changed? *(Recommended: redact in summary cards + add the sensitive-field heads-up label on the collapsed `<details>` summary.)*
2. **Scope after this slice (`T12` + `T22`):** After completing and merging `T12` + `T22`, would you like to proceed next with **M6 `T17` (Source-Backed Next-Step Guidance)** (Desktop-only, builds directly on `liveProjection` + `changeReview` provenance) or **M6 `T19`–`T21` (Variable Provenance & Source-Declared Outputs Metadata)** (starts with Backend `T19` metadata audit/extension + Studio `T20`/`T21`)? *(Recommended: `T17` next to finish Desktop-only M6 guidance, then `T19`–`T21` together.)*
