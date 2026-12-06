# Terraform issue handoff — 6 December 2026

Start with TF-01 and TF-02 before extending Auto to more edit surfaces. Each numbered section can be assigned independently. Priorities are proposed. Recheck current main before implementation.

## Scope and evidence

Reviewed the Code remote-tracking revision `a6943d8008d`, Studio branch `codex/backlog-dec6` at `02e5f1796a8`, its uncommitted form-sync changes, the [outstanding queue](outstanding-work.md), [Terraform workspace roadmap](terraform-workspace/todo.md), source-conflict tasks, template batch specification and Studio Form Build Terraform report. Plane was unreachable during the original pass; on 6 December 2026 it was reachable again and all eight tasks below were filed in the **code** project (CF-055…CF-062) after comparing titles against both Plane projects (no duplicates found). This is a Studio authoring and file-save inventory, not a provider-by-provider certification or a full Backend audit. No product code changed in this audit.

## TF-01 · P1 · Bind pending automatic saves to their workspace and architecture

**Plane:** CF-055. **Owner:** Studio save coordinator, with extension host verification. **Status:** source-review risk; related to Q02/Q16, distinct from per-file coalescing. In App.tsx the queued request carries architecture data and filename but no workspace or architecture identity. Queue draining builds the payload against the then-current host snapshot. The queue transitions do not visibly reset on project replacement. Host protections may reject an obsolete request; verify before calling this a cross-project write.

**Reproduce and accept:** Delay a preview with another file queued in project A, switch to B (same filenames), then release the reply. Also exercise a change of architecture within one workspace. B must receive zero A preview/apply requests, preserve its bytes and show no A save success. An already-issued A write must be reconciled with A only.

## TF-02 · P1 · Restrict single-file save payloads to the chosen file

**Plane:** CF-056. **Owner:** Studio projection and guarded-save integration. **Status:** confirmed fallback in serviceAdapter.ts, buildDraftSavePayload; resulting disk effect requires host reproduction. When the target filename is absent from projectSourceFiles, the fallback calls terraformCode for the whole architecture. This differs from changedFilePayloads, which uses empty contents for a removed file.

**Reproduce and accept:** Move the last declaration out of a.tf while b.tf contains unrelated resources. Preview and save a.tf through the single-file entry point. Its diff should contain only intended changes to a.tf. Test an explicitly selected new filename separately so the intended new-file workflow remains usable.

## TF-03 · P1 · Account for every file in Save All

**Plane:** CF-057. **Owner:** Studio save review. **Status:** source-confirmed truncation. serviceAdapter.ts, changedFilePayloads, returns the first 16 payloads. App.tsx, requestSaveAll, slices again after optional project files are appended. The template import specification documents a 16-file limit; this task concerns ordinary Save All.

**Reproduce and accept:** Change 17 Terraform files, then repeat with 16 plus a generated project file. Every omitted file must be identified before confirmation and stay visibly pending afterward, or be handled by explicit follow-up batches with fresh revisions. The completion message must report the files actually saved.

## TF-04 · P1 · Recover when the host skips the revision awaited by Auto

**Plane:** CF-058. **Owner:** Studio queue. **Status:** reproduce first; extends Q03. autoSaveQueue.ts, noteAutoSaveRevisionObserved, waits for exact revision equality. If a watcher reports a later external edit before the acknowledged revision is observed, the queue can remain in refresh.

**Reproduce and accept:** Return a successful apply at revision B and deliver only a snapshot at C. Retain queued drafts, reconcile refreshed contents, surface any conflict and allow a subsequent explicit or automatic save. Never assume that two unequal opaque revisions have a chronological ordering.

## TF-05 · P1 · Recheck conflicts and dirty buffers immediately before automatic apply

**Plane:** CF-059. **Owner:** Studio and extension save coordinator. **Status:** overlaps the source-conflict roadmap and Q16. Main's draftSavePreview Auto branch checks success and supersession before apply. A partial guard exists in the uncommitted form-sync worktree. Verify the host's existing refusal paths too.

**Reproduce and accept:** Request an Auto preview, then type into the same native Terraform buffer or introduce a source conflict before the reply. Preserve the buffer, draft and disk contents; show a recoverable review state. Include an unrelated dirty file as a control and document whether it intentionally blocks other saves.

## TF-06 · P2 · Integrate the explicit dependency copy fix

**Plane:** CF-060. **Owner:** Canvas model. **Status:** existing local fix `1e1e415cdea`; prior focused regression passed. Duplicate two selected resources joined by depends_on with a third dependency outside the selection. Verify the exported HCL points to the copied internal target and original external target. Run the native Studio test suite on the integration base before merging.

## TF-07 · P2 · Integrate the nested Terraform block copy fix

**Plane:** CF-061. **Owner:** Canvas model and Terraform projection. **Status:** existing local fix `02e5f1796a8`; prior focused regression passed. canvasOperations.ts clones block IDs; terraformExtras links must follow them at all depths. Duplicate a resource with extra Terraform inside a nested block, edit only the copy, and verify both generated resource bodies and the original field associations.

## TF-08 · P1 · Finish live Terraform saving from resource forms

**Plane:** CF-062. **Owner:** Coordinate with the live-sync implementer before editing. **Status:** uncommitted prototype in App.tsx, ResourceFields.tsx and ResourceWorkspace.tsx. The recent Form Build Terraform work validates generated configurations; it is not proof of hosted autosave behavior.

**Reproduce and accept:** Exercise the inspector and resource workspace in Auto and Restricted with a valid edit, an incomplete value, rapid edits in two files, an external edit, an intervening graph refresh, Undo, and switching modes during the debounce. Check exact file bytes and revision acknowledgements. A visual-only edit must produce zero Terraform writes. The current timer compares its initial model to the entire current model; explicitly check an unrelated intervening edit cannot be swept into a save. Confirm whether direct canvas reparenting is covered separately from the form dispatcher.

## Reuse existing work items

- **Q01/Q02/Q03/Q04/Q16:** Use the existing autosave queue and review tasks. Per-file coalescing and revision waiting already exist in the inspected source. Local `b666a32932b` covers a Restricted switch with a preview outstanding. The installed-host check still matters.
- **GitHub Code #40:** Canvas reparenting, Terraform inheritance and invalid nested Azure resource groups already have a ticket and a local integration commit `f1c3181fa84`. Verify generated HCL and the inspector after a drag. [Existing issue](https://github.com/fXrazor/cloudforge-code/issues/40)
- **Q11–Q15:** Existing field-help, disclosure, nested impact, fallback coverage and editor caret tasks. Reconcile with current source before filing a duplicate. Q14 records a no-change decision.
- **Q17/Q18:** Existing accessibility and installer checks apply to the Terraform workflow. Track them as verification.
- **Form Build Terraform:** Run 7 reported zero form-structure problems in that run. Keep provider validation findings tied to the pinned provider version and a reproducible input. [Existing audit](../../extensions/cloudforge/studio/FORM-BUILD-TERRAFORM.md)

## Plane ticket map (filed 6 December 2026)

All eight tasks were filed in the Plane **code** project (workspace `cloudforge`) after Plane became reachable. Titles were compared against both the `code` (CF-001…CF-054 range) and `backend` projects first; no duplicates existed. Each ticket carries the owner, source evidence, reproduction steps, acceptance criteria and reuse notes from the sections above, and is labelled `repo:code` (P1 items also carry `high`).

| Task | Plane | Priority | Title |
| --- | --- | --- | --- |
| TF-01 | CF-055 | P1 (high) | Bind pending automatic saves to their workspace and architecture |
| TF-02 | CF-056 | P1 (high) | Restrict single-file save payloads to the chosen file |
| TF-03 | CF-057 | P1 (high) | Account for every file in Save All |
| TF-04 | CF-058 | P1 (high) | Recover when the host skips the revision awaited by Auto |
| TF-05 | CF-059 | P1 (high) | Recheck conflicts and dirty buffers immediately before automatic apply |
| TF-06 | CF-060 | P2 (medium) | Integrate the explicit dependency copy fix |
| TF-07 | CF-061 | P2 (medium) | Integrate the nested Terraform block copy fix |
| TF-08 | CF-062 | P1 (high) | Finish live Terraform saving from resource forms |
