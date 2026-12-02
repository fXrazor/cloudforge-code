# Gate A Decisions: CloudForge Terraform/OpenTofu Workspace

**Status:** Approved by user on 2 December 2026 (requirements and authority contract only).  
**Scope:** Desktop (Code OSS) first; no Backend protocol changes or runtime implementation are authorized by this document alone. Each downstream module requires its own Spec → Plan → Tasks → Implement approval cycle.  
**Refreshed Evidence Baseline:**
- CloudForge Code decision-input snapshot: `a5ea542e501293db0e500e70b7dd43ddf26a4c54`; current integrated Code mainline evidence: `4b3e056cc821081143097286dbb0ee78fa1cbaaa`
- CloudForge Backend: the proposal approved at Gate B is in unmerged review branch `fxrazor-backend-synchronization-decisions`; no committed revision or GitHub link is available here
- Prior research bundle: [README.md](README.md), [plan.md](plan.md), [todo.md](todo.md)

## Subsequent user-approved boundaries

The later approval record in [gate-a-decision-matrix.md](gate-a-decision-matrix.md) is authoritative where it narrows or adds to the original Gate A rows below. In particular:

- The initial input set is project top-level `.tf` and `.tf.json`; `.tf.json` remains raw-editable, but structured edits stay disabled until preservation is proven. `.tofu`/`.tofu.json` and persistent variable profiles are deferred.
- If a new snapshot contains any construct the first projection cannot represent, withhold the new graph, preserve the raw text, and retain the last valid view clearly marked stale. Distinguish `parser-unavailable` from invalid syntax and unsupported constructs. This supersedes any reading of the original row 2 that would allow a partial graph to appear current merely because unsupported text was preserved. The exact supported construct set and detection coverage remain open.
- Show no live Studio source update until the supported settings projection is ready; topology-only updates remain private. The requirement does not select an RPC/event shape or complete settings schema.
- Gate B approval is for incremental implementation of the cited Backend proposal only. T03 Backend validation/identity is beginning; the proposal is unmerged and this record does not claim it or live Studio projection is complete.

Code mainline at the refreshed evidence revision contains bounded desktop buffer capture/save-guard, Studio same-field conflict handling, structured-expression editing, provider-registry discovery, and Technical Graph provenance. The corresponding implementation rows below do not complete the cross-repository snapshot protocol, settings-first Studio publication, or strict unsupported-source stale-view behavior. No Terraform/OpenTofu execution or infrastructure operation is authorized.

## Resolved Gate A Decisions (1–10)

| # | Decision Area | Approved Decision | Authority / Scope Notes |
|---|---|---|---|
| **1** | **Saved HCL vs. unsaved buffer vs. Studio `Architecture` draft** | Saved `.tf`/`.tf.json` files remain the authority for persisted configuration. Dirty VS Code editor buffers are transient, user-owned source drafts (never auto-saved). The single Studio `Architecture` plus its semantic undo history is the sole in-memory UI draft shared across visual and technical views (never duplicated per renderer/mode). | Desktop owns Studio draft and editor capture; Backend owns guarded reads/writes. |
| **2** | **Supported HCL/JSON subset & preservation** | Model only explicitly supported constructs; preserve raw text and never silently normalize, rewrite, or drop unsupported syntax. The subsequent strict projection policy above controls graph publication: if a new snapshot contains an unrepresentable construct, withhold its graph and retain the last valid view marked stale. | No arbitrary HCL lossless round-tripping or HCL evaluation; exact supported constructs and detection coverage remain open. |
| **3** | **Invalid-buffer behavior & stale labeling** | Keep invalid or incomplete editor text untouched. Show diagnostics tied to the exact buffer snapshot/version, and retain the last-valid projection separately with an explicit **stale** label and prior identity. Never infer resource deletions from a parse failure. | Fail-closed; no success-shaped empty fallback. |
| **4** | **Conflict resolution & undo/history semantics** | **Non-overlapping** source and Studio edits rebase into the single `Architecture` draft. **Same-field conflicts** pause reconciliation, preserve both values with provenance, and require an explicit user choice before either side overwrites the other. **Undo remains separate per surface** (VS Code document undo vs. Studio semantic undo); live buffer projections do not emit per-keystroke Studio undo entries. | Reconciles `historyRebase.ts` gap where file values previously won silently on same-field edits. |
| **5** | **Coherent multi-file snapshot identity & protocol compatibility** | Distinguish disk `sourceRevision` from ephemeral buffer snapshots. A live buffer snapshot uses a composite identity (`diskSourceRevision` + sorted `(projectRelativePath, documentVersion)` map + monotonic generation). Cancel superseded work and drop late/out-of-order responses. | Backend Gate B protocol contract required before live buffer RPCs are built. |
| **6** | **Workspace trust & authorization boundaries** | Only the trusted extension host captures open workspace-scoped buffers in memory; Backend parses read-only without writes, formatting, or execution; Webviews receive sanitized projections only (no raw host paths, raw secrets, or process commands). | Preserves `AGENTS.md` and canonical protocol trust boundaries. |
| **7** | **Variable profiles & `.tfvars` secrecy** | **Metadata-only in V1:** redact `.tfvars` values, sensitive variables, and unknown/unclassifiable values by default across projections, diagnostics, logs, and Webviews. **Saved variable profiles are deferred to V2.** | No secret persistence or implicit profile precedence in V1. |
| **8** | **State & output exposure** | Keep declared HCL outputs, computed resource attributes, plan output deltas, and local state summaries strictly separate and metadata-only with explicit provenance labels. Keep remote state explicitly labeled unsupported/unavailable in this Desktop path until separately approved. | Never present local/unavailable state as live deployed cloud state. |
| **9** | **Registry navigation, host capability & branding** | Keep **one `Providers` Activity Bar container** (preserving rail space per the canvas-first rule) with **separate collapsible sidebar views** (`In This Architecture`, `Downloaded`, `Terraform Registry`, `OpenTofu Registry`) and matching tabs in the Provider Library. Use **neutral icons and explicit visible text labels** for both registries until HashiCorp and OpenTofu/Linux Foundation trademark rights are confirmed. | Users who prefer a dedicated rail icon can natively drag any view onto the Activity Bar in VS Code. |
| **10** | **Performance budgets, cancellation & workspace limits** | Retain existing safety bounds (256 files, 2 MiB/file, 8 MiB total; 2,000 graph nodes / 10,000 edges), cancel superseded reads, and measure real baselines before locking final debounce or latency budgets. | No unmeasured performance claims. |

## Approved Desktop-First Build Order (Phase 0 Capability Map)

Because the current workstream is **Desktop (Code OSS) only**, work begins with **M5 (Guided Provider & Registry Discovery)**, which requires zero Backend protocol changes (Backend `registry_service.rs` and `mirror_service.rs` already support both `registry.terraform.io` and `registry.opentofu.org`). Cross-repository live-buffer modules (`M2`–`M4`, `M6`) remain queued behind Gate B.

| Module id | Milestone | Scope / Responsibility | Depends on | Status |
|---|---|---|---|---|
| `provider-package-discovery` | **M5 (`T13`–`T16`)** | Verified registry host matrix, split collapsible sidebar views + Provider Library tabs for Terraform & OpenTofu registries, release compatibility/lifecycle details, Entra/AzureRM/AzAPI/AzureAD clarity, strict provider/schema/module/template taxonomy, neutral-icon brand fallback | Gate A | **Implemented (Desktop V1)** ([SPEC-provider-package-discovery.md](../../../spec/SPEC-provider-package-discovery.md)) |
| `live-buffer-capture` | **M3 Desktop (`T05`, `T06` client + dirty-save guard)** | Coherent open-buffer snapshot collector, composite identity, `.tfvars` metadata-only redaction, bounds/omissions, debounce/cancel/stale-response coordinator, and fail-closed dirty-buffer guard on Studio saves | Gate A | **Implemented (Desktop V1)** ([SPEC-live-buffer-capture.md](../../../spec/SPEC-live-buffer-capture.md)) |
| `ephemeral-buffer-snapshot` | M2 (`T02`–`T04`) | Cross-repo Backend ephemeral snapshot protocol & validation | Gate A, Gate B (Backend) | Deferred (cross-repo) |
| `live-buffer-projection` | M3 Studio (`T07`–`T08`) | Studio freshness/provenance status UI & stale last-valid projection retention | `live-buffer-capture`, `ephemeral-buffer-snapshot` | Deferred |
| `dual-authoring-reconciliation` | **M4 Studio (`T10` same-field conflicts)** | Same-field conflict detection during rebase, Studio value preservation, secret-safe conflict review dialog, and undoable resolution | Gate A | **Implemented (Desktop V1)** ([SPEC-same-field-conflict-resolution.md](../../../spec/SPEC-same-field-conflict-resolution.md)) |
| `structured-expression-builder` | **M4 Studio (`T11` expression control)** | Bounded structured builder for `varRef`, `resourceAttrRef`, and `stringTemplate` inside `ResourceWorkspace` / `ConfiguredValue`, preserving unknown HCL verbatim | `dual-authoring-reconciliation` | **Implemented (Desktop V1)** ([SPEC-structured-expression-builder.md](../../../spec/SPEC-structured-expression-builder.md)) |
| `graph-relationship-provenance` | **M6 Studio (`T18` graph provenance)** | Explicit edge provenance classes, revision/freshness qualification, sensitive expression redaction, narrow boundary notes, and keyboard-accessible node relationship evidence list in `TechnicalGraph` | `dual-authoring-reconciliation` | **Implemented (Desktop V1)** ([SPEC-graph-relationship-provenance.md](../../../spec/SPEC-graph-relationship-provenance.md)) |
| `model-guidance-surfaces` | M6 (`T17`, `T19`–`T22`) | Source-backed guidance, metadata-only variable/output/change-review surfaces | `live-buffer-projection`, `dual-authoring-reconciliation` | Deferred |

## Gate Boundary Reminder

- Gate A records **requirements and authority contracts** only.
- Implementation of `provider-package-discovery` requires human approval of [SPEC-provider-package-discovery.md](../../../spec/SPEC-provider-package-discovery.md), followed by an approved Phase 2 Plan (`tasks/plan.md`) and Phase 3 Tasks (`tasks/todo.md`).
