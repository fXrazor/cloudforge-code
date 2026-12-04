# Proposed future engineering task breakdown: Terraform/OpenTofu workspace

> **Reconciled 4 December 2026 (Q19).** This is a historical pre-Stage-14 planning document. The milestones below are now substantially delivered and verified: the [M7 verification report](M7-VERIFICATION-REPORT.md) and [Gate A decisions](GATE-A-DECISIONS.md) record M2–M7 + opt-in linting complete on `main`, with live JSON-RPC, `tflint`/`trivy`, and headless-Chromium smokes. The authoritative open queue is [outstanding-work.md](../outstanding-work.md); the remaining items are manual/release verification (Q15–Q18), not the "Next: implement" steps this file still shows. Preserved for evidence.

**Planning with one approved implementation slice.** This list decomposes the former broad work packages into repository-scoped tasks. Backend PR #15 merged a private bounded snapshot/projection proof, and PR #16 updated the Backend handoff. The proof is not wired into public Stage 14 RPC and does not establish completion of T03 acceptance or the integrated feature. Some bounded Code desktop/Studio slices are already in mainline; see [GATE-A-DECISIONS.md](GATE-A-DECISIONS.md). Their presence does not complete cross-repository tasks or authorize broader work. Remaining tasks are proposed unless separately authorized; do not infer scope beyond the approved proposal. Owners are boundaries, not new assignments. File counts are rough planning ranges, not promises; refresh the current tree and handoffs before work begins.

## Current mainline overlap

At Code mainline evidence revision `4b3e056cc82`, merged work includes the buffer snapshot collector and dirty-buffer save guard (desktop capture/client coordination only), same-field source conflict handling in Studio, a bounded structured-expression editor, provider-registry discovery, and graph relationship provenance. The corresponding implementation and test records are indexed in `GATE-A-DECISIONS.md`. The complete Backend snapshot protocol/validation, settings-first Studio publication, strict unsupported-source stale-view behavior, and integrated end-to-end verification are not established by those commits. Do not repeat or mark a whole milestone complete based only on a partial implementation slice.

## Milestones and task map

| Milestone | Preserved work-package scope | Tasks | Gate |
| --- | --- | --- | --- |
| M1 - Source, ownership and safety decisions | Former T01 | T01 | A |
| M2 - Bounded backend source projection | Former T02 | T02-T04 | B |
| M3 - Live editor-buffer projection | Former T03-T04 | T05-T08 | C |
| M4 - Dual authoring and reconciliation | Former T05 | T09-T12 | D |
| M5 - Guided registry/package discovery | Former T06-T07 | T13-T16 | E |
| M6 - Model, guidance and state surfaces | Former T08-T10 | T17-T22 | F |
| M7 - Integrated readiness | Former T11 | T23-T27 | G |

## M1 - Source, ownership and safety decisions

### T01 - Approve the cross-repository authority and behavior matrix

**Objective:** resolve decisions that otherwise force Code and Backend to invent incompatible synchronization behavior.

**Current status:** Gate A decisions are recorded in the Code matrix and the Backend synchronization handoff, with the CloudForge Project coordinator named as integration owner. The user approved the Backend snapshot proposal at Gate B for incremental implementation. Backend PR #15 subsequently merged a private proof and PR #16 updated the Backend handoff; the proof is not wired into the public Stage 14 RPC. This does not close the remaining integration gates or broaden the approval.

**Approved defaults / not:** saved files authoritative; project top-level `.tf`/`.tf.json`; raw editing for both, but disable structured `.tf.json` edits until preservation is proven; complete buffer snapshots with per-file versions and reject incomplete/oversized snapshots without chunking; buffer contents transient, out of logs, and cleared on workspace close; detect conflicting disk/buffer changes, preserve both drafts, require explicit resolution, no automatic merge; invalid text leaves a clearly stale last-valid view; defer `.tofu`/`.tofu.json` and persistent profiles; identify both official registries without unverified download claims; performance targets provisional; coordinator is integration owner. Do not expand these into arbitrary syntax, state access, final performance targets, or API approval.

**Reuse:** approved workspace/guidance/relationships specs, backend source-safety and package-management specs, canonical service protocol, and `extension.ts:1889-1902` (save/on-disk refresh, not unsaved-buffer sync).

**Owner / dependencies / likely files:** CloudForge Project coordinator is the Code-Backend integration owner; prerequisite for every task. Decision record and handoff updates are cross-repository.

**UX states:** name saved, dirty, invalid, stale-last-valid, unsupported, conflict and unavailable states in the matrix.

**Security/performance:** classify transient source and secret data; approve retention, limits, cancellation and debounce before transport.

**Verify / accept (Gate A):** approved defaults, unresolved details, and explicit deferrals are separated in both handoffs, and the same integration owner is recorded. Gate A product decisions are approved; Backend PRs #15 and #16 merged the private proof and handoff update. The proof is not wired into public Stage 14 RPC, and T03 acceptance and later integration gates remain open.

## M2 - Bounded backend source projection

### T02 - Specify the ephemeral source-snapshot protocol

**Objective:** define the Backend request/response contract for a coherent unsaved buffer snapshot without treating it as saved files.

**Scope / not:** specify file-set identity, per-document versions, disk revision, bounds, response identity, cancellation/staleness and diagnostics shape. The Backend proposal is Gate B approved as the incremental implementation baseline; this approval does not mean the feature is implemented or settle proposal items explicitly left open.

**Current status:** Gate B approved the Backend proposal for incremental implementation; the proposal is now in Backend main via PR #15. T02 approval does not mean public Stage 14 RPC integration or the full feature is complete. Open choices explicitly retained in the proposal include exact supported constructs/unsupported-syntax detection, numeric error-code allocation, capability-discovery placement, and retained-graph memory bound. Do not silently decide them or widen the approval.

**Reuse:** canonical service protocol and backend source-safety specification; distinguish source revision from module revision and inputs not covered by the current token.

**Owner / dependencies / likely files:** Backend protocol owner with Code integration review; depends on T01. Likely documentation/contract changes only, count and exact files unknown pending current protocol review.

**UX states:** contract must represent valid, invalid/incomplete, unsupported, stale and unavailable distinctly.

**Security/performance:** project-scoped ephemeral content, explicit limits, no source/secret logging or persistence, cancellation semantics.

**Verify / accept (Gate B):** user approved the cited proposal for incremental implementation on 2026-12-02. Backend PR #15 merged the private proof and PR #16 updated the Backend handoff. This does not resolve the proposal's open choices, wire the proof into public Stage 14 RPC, or authorize T04 and later work outside their gates.

### T03 - Validate and identify ephemeral snapshots in the Backend

**Objective:** enforce the approved contract's input bounds and stable identity before parsing.

**Scope / not:** after Gate B and implementation authorization, validate project scope, paths, file count/size, document versions and snapshot identity; reject malformed/mixed or stale identity. No filesystem writes, save, Terraform execution or parser feature expansion.

**Current status:** Backend PR #15 merged a private bounded snapshot/projection proof against the Gate B-approved proposal identified under T02. It is not wired into the public Stage 14 RPC. This Code handoff does not mark T03 acceptance complete or claim the integrated feature is implemented or verified.

**Reuse:** existing guarded source-safety validators and protocol request handling; current backend files must be rechecked before choosing exact helpers.

**Owner / dependencies / likely files:** Backend only; depends on T02 and Gate B. Likely 1-5 implementation/test files, exact paths unknown until current Rust tree inspection.

**UX states:** callers receive typed invalid, stale, oversized and unavailable outcomes, not success-shaped fallbacks.

**Security/performance:** reject out-of-root paths, bound memory/CPU, avoid logging payloads, and keep snapshots transient.

**Verify / accept (Gate B):** focused Backend tests cover valid and malformed identities, bounds, cross-project paths and stale versions; prove no write or execution side effect.

### T04 - Return source diagnostics for the approved syntax subset

**Objective:** report parse status and provenance while preserving unknown source text.

**Scope / not:** implement diagnostics for the exact syntax subset approved in T01/T02; keep file and source range/revision where available. Do not claim arbitrary HCL support, provider validation, execution or round-trip serialization.

**Reuse:** Backend parser/source-safety path and the existing diagnostics provenance model documented in the audit.

**Owner / dependencies / likely files:** Backend only; depends on T03 plus Gate B. Likely 1-5 implementation/test files; exact parser and test paths require source inspection.

**UX states:** valid, syntax-invalid/incomplete, unsupported and parser-unavailable remain separate.

**Security/performance:** diagnostics omit source/secret values, cap count/message size and avoid reparsing unchanged identities.

**Verify / accept (Gate B):** fixtures for each approved construct and invalid/unsupported examples produce stable, source-linked diagnostics; unknown syntax is not discarded or rewritten.

## M3 - Live editor-buffer projection

### T05 - Capture a coherent set of open Terraform editor buffers

**Objective:** collect dirty and saved-open document text and versions without prompting to save.

**Scope / not:** implement a Code-side snapshot collector for the approved file set, add/remove/close events and deterministic document ordering. Do not call the service yet or write the documents.

**Reuse:** VS Code text-document APIs and existing save/file refresh path (`extensions\cloudforge\src\extension.ts:1889-1902`); verify APIs against the pinned SDK at execution time.

**Owner / dependencies / likely files:** Code extension only; depends on T02 and T01. Likely 1-5 files, exact locations unknown after current tree review.

**UX states:** dirty, clean, closed, added/removed and unsupported documents affect snapshot identity predictably.

**Security/performance:** workspace-scoped, memory-only, bounded file set, no content in telemetry/logs; collect without blocking typing.

**Verify / accept (Gate C):** unit tests prove dirty text is captured without save, document versions are stable, and add/remove/close changes identity. Gate C still needs explicit implementation approval.

### T06 - Send snapshots with debounce, cancellation and stale-response rejection

**Objective:** connect the Code collector to the approved Backend contract without letting older results replace newer edits.

**Scope / not:** implement the one request adapter, debounce/cancel policy and correlation identity. Do not save source, retry indefinitely, or hide errors behind defaults.

**Reuse:** T02 protocol and T05 collector; existing service client and cancellation patterns after current source review.

**Owner / dependencies / likely files:** genuine Code-Backend integration; depends on T03/T04/T05 and Gate B. File count is unknown across both repositories; keep the two adapters/tests separate and estimate each after contract freeze.

**UX states:** loading, current, superseded, cancelled, stale and service-unavailable status is returned to the caller.

**Security/performance:** no buffer payload in logs; debounce and cancellation obey approved budgets; never block editor input.

**Verify / accept (Gate C):** integration tests exercise rapid edits, out-of-order replies, cancellation and service failure; only the newest matching snapshot may update Studio.

### T07 - Label projection freshness and provenance in Studio

**Objective:** let users identify which source revision/buffer set the canvas is showing.

**Scope / not:** add a focused status treatment for disk revision, dirty-buffer identity, freshness and diagnostic origin. Do not merge architecture edits in this task or imply Terraform validation.

**Reuse:** existing status/diagnostic patterns in `IssuesPanel.tsx`, `diagnostics.ts:16-47` and `ResourceWorkspace.tsx:96-108`.

**Owner / dependencies / likely files:** Studio UI; depends on T06 and Gate C. Likely 1-5 UI/test/style files; exact count depends on existing status components.

**UX states:** current, stale, invalid, unsupported, loading and unavailable must have text equivalents and safe next actions.

**Security/performance:** no source values in status text; update only on identity changes; no whole-canvas rerender per keystroke.

**Verify / accept (Gate C):** focused component tests assert provenance and stale state; keyboard/screen-reader review identifies each status without color-only cues.

### T08 - Preserve the last valid projection when a buffer becomes invalid

**Objective:** keep users oriented while making clear that the visible model no longer matches current text.

**Scope / not:** retain one last-valid in-memory projection with its identity and stale marker; keep invalid/incomplete text untouched. No silent fallback presented as current and no source rewrite.

**Reuse:** approved workspace/guidance specs and existing diagnostic stale semantics (`diagnostics.ts:16-47`).

**Owner / dependencies / likely files:** Studio model/state; depends on T04/T07 and Gate C. Likely 1-5 model/test files; exact count requires owner inspection.

**UX states:** first-invalid-without-prior-valid, invalid-with-last-valid, recovered-current and superseded are distinct.

**Security/performance:** never persist buffer text or retain beyond approved lifetime; bound snapshot memory and discard superseded data.

**Verify / accept (Gate C):** tests prove invalid text stays editable, last-valid identity is marked stale, recovery replaces only the matching snapshot and no previous state is labelled current.

## M4 - Dual authoring and reconciliation

### T09 - Project supported source into the existing Architecture draft

**Objective:** reflect the approved live snapshot in Studio without creating another architecture.

**Scope / not:** map only approved constructs into the current in-memory `Architecture`; attach source/file identity and retain view/selection state. No serializer, save or unsupported-HCL inference.

**Reuse:** Studio projection/model and semantic undo patterns; `canvasPanel.ts:1048-1063` shows guarded revision checks.

**Owner / dependencies / likely files:** Studio model; depends on T06/T08 and Gate D. Likely 1-5 model/test files; exact set unknown until current Studio model is inspected.

**UX states:** unchanged, projected, partial/unsupported and stale model states retain provenance.

**Security/performance:** no persisted duplicate architecture or secret values; update only affected nodes where practical.

**Verify / accept (Gate D):** model tests prove one architecture identity and supported mappings; unsupported constructs remain untouched and visibly unsupported.

### T10 - Define and handle conflicts between raw buffers and Studio drafts

**Objective:** prevent either editing surface from silently overwriting the other's changes.

**Scope / not:** implement the Gate A-approved conflict state and explicit user resolution for one changed source/model item at a time; preserve both versions until choice. No automatic last-write-wins or cross-file merge assumptions.

**Reuse:** existing revision-guarded save/review (`canvasPanel.ts:1048-1063`) and architecture semantic undo.

**Owner / dependencies / likely files:** Studio model/UI; depends on T09 and Gate D conflict/undo approval. Likely 1-5 files; exact count unknown because conflict UI/state pattern needs inspection.

**UX states:** raw-only change, Studio-only change, simultaneous conflict, resolved, cancelled and stale.

**Security/performance:** show only necessary values, redact sensitive fields, keep resolution local and avoid locking editor input.

**Verify / accept (Gate D):** tests show both intents survive conflict, cancel changes nothing, chosen resolution updates one undoable architecture operation, and newer versions cannot be overwritten.

### T11 - Add one approved structured expression control to ResourceWorkspace

**Objective:** let users build a bounded Terraform expression through the existing guided configuration dialog.

**Scope / not:** after T01 names one construct family and supported schema, add its form control and validation/help; do not generalize to all HCL or replace raw editing.

**Reuse:** `ResourceWorkspace.tsx:46-108`, existing schema-backed controls and dialog focus behavior from the UI audit.

**Owner / dependencies / likely files:** Studio UI; depends on T09/T10 and Gate D. Likely 1-5 component/test/localization files; exact count depends on existing expression component reuse.

**UX states:** empty, valid, incomplete, invalid, source-backed and unsupported/raw-only; preserve keyboard focus and dialog close behavior.

**Security/performance:** expression text is source content; avoid logging it and keep validation deterministic/local unless separately approved.

**Verify / accept (Gate D):** tests round-trip only the named supported form value to the same in-memory construct; unknown expressions remain raw and are not rewritten.

### T12 - Reconcile one structured Studio edit through guarded source review

**Objective:** make one supported form edit reviewable against source without promising arbitrary HCL serialization.

**Scope / not:** connect the T11 construct to the existing guarded preview/save path; show target file/revision and preserved unsupported content. No direct file write from the webview or silent formatter.

**Reuse:** CodePanel generated projection and guarded save review (`CodePanel.tsx:14-66`; `canvasPanel.ts:1048-1063`).

**Owner / dependencies / likely files:** Studio-to-Code extension boundary; genuine cross-component integration. Depends on T11 and Gate D. Count is unknown across view, command adapter and tests; keep owner-specific slices bounded.

**UX states:** review, stale target, conflict, cancel, save success/failure and unsupported content retained.

**Security/performance:** Backend remains the guarded writer; validate target and revision, redact secrets and never interpret save as execution.

**Verify / accept (Gate D):** tests prove cancel performs no write, stale revision blocks write, approved edit changes only supported target content and unknown source is preserved.

## M5 - Guided registry and package discovery

### T13 - Confirm and document Terraform/OpenTofu registry host capabilities

**Objective:** establish which catalogue, version, download and public-page endpoints are actually supported before adding parallel navigation.

**Scope / not:** inspect current Backend implementation and official registry documentation; record host-to-purpose mapping, compatibility limits and errors. Do not infer package-download support from `registryPageUrl` or execute downloads.

**Reuse:** `providersView.ts:293-305`, `model.ts:64-70,290-318`, first-party brand research naming `search.opentofu.org` as the official OpenTofu registry website.

**Owner / dependencies / likely files:** Backend only, with Code review; depends on T01 and Gate E. Likely a bounded documentation/test update, exact files unknown pending current service inspection.

**UX states:** supported, unsupported, offline and stale registry listings are explicit.

**Security/performance:** preserve host allowlists, TLS/integrity and response bounds; do not expand accepted hosts implicitly.

**Verify / accept (Gate E):** source-backed capability matrix distinguishes public page URLs from API/download hosts; Backend owner signs off before T14/T15.

### T14 - Add labeled registry-source navigation to the existing Providers view

**Objective:** make Terraform Registry and OpenTofu Registry separately discoverable in the sidebar.

**Scope / not:** use source labels and accessible text in the existing Providers container; decide sections/filter placement from a small usability review. Use neutral icons unless trademark use is confirmed. Do not add a second Activity Bar container by assumption.

**Reuse:** `providersView.ts:89-160`, package contributions at `package.json:862-868`, localized view labels in `package.nls.json:98-99`.

**Owner / dependencies / likely files:** Code extension UI; depends on T13 and Gate E. Likely 1-5 contribution/view/localization/test files; exact count after current manifest review.

**UX states:** source selected, no source results, offline/stale, and unsupported registry host are distinct.

**Security/performance:** registry name is text, never logo-only; keyboard/tree navigation, screen-reader name, visible focus, high contrast and compact sidebar target need verification. Do not use either brand until rights are cleared.

**Verify / accept (Gate E):** focused tests assert source selection maps to correct host; manual accessibility review confirms both entries are distinguishable with neutral marks and localized names.

### T15 - Show provider release compatibility and package lifecycle in the Library

**Objective:** help users understand a provider version before choosing any package action.

**Scope / not:** add a focused details/summary state for registry, version constraint, platform, downloaded, schema-ready, verification, offline/stale and removal status; keep each action explicit. Do not fetch or install implicitly.

**Reuse:** `providersView.ts:191-240` already differentiates project use, download and schema state; mirror backend confirmed results.

**Owner / dependencies / likely files:** Code view with Backend state contract; depends on T13/T14 and Gate E. Likely 1-5 UI/test files; exact count depends on reusing existing tree vs details surface.

**UX states:** browse, selected, incompatible, download-confirmed, downloaded, schema missing/ready, failed, cancelled and removable.

**Security/performance:** explicit action and backend integrity verification; bound version lists and preserve offline cache provenance.

**Verify / accept (Gate E):** view/model tests ensure labels match backend state and no browse/selection state claims a download; keyboard and narrow-sidebar review passes.

### T16 - Separate module references from provider and template packages

**Objective:** prevent package discovery from suggesting that modules, providers and templates are interchangeable.

**Scope / not:** expose the already approved package taxonomy and module-reference source/version state in the existing discovery surface. No implicit download, module execution or invented registry compatibility.

**Reuse:** package-selection investigation and approved modules/providers spec; provider model separates project requirements and downloaded releases (`providersView.ts:170-240`).

**Owner / dependencies / likely files:** Code catalogue UX; Backend contract changes are separate and only if T13 establishes a missing capability. Depends on T01/T15 and Gate E. Likely 1-5 Code files; Backend count unknown if a new field is required.

**UX states:** reference known/unresolved, incompatible, unavailable, cached and explicitly acquired.

**Security/performance:** show trust/source and version; no package code execution; cap catalogue expansion.

**Verify / accept (Gate E):** component tests and content review prove module/provider/template labels and lifecycle states cannot be confused; no acquisition is automatic.

## M6 - Model, guidance and state surfaces

### T17 - Surface source-backed next-step guidance

**Objective:** explain one useful next step and why it applies, grounded in the current source/model evidence.

**Scope / not:** after Gate A defines safe guidance provenance, add one deterministic guidance state to an existing Studio surface. Show source identity and confidence; do not generate or execute Terraform or add a new AI call.

**Reuse:** approved guidance spec, existing `ResourceWorkspace`/diagnostic patterns, and the projection freshness model from T07/T08.

**Owner / dependencies / likely files:** Studio UI/model only; depends on T07/T09 and Gate F. Likely 1-5 component/model/test files; exact surface and reuse point need current source inspection.

**UX states:** source-backed, inferred, stale, unsupported and unavailable guidance remain distinct; safe next action is explicit.

**Security/performance:** no secret values in explanations; no network/model call; update only when supporting evidence changes.

**Verify / accept (Gate F):** deterministic fixtures show each message's evidence and staleness; unavailable/unsupported evidence never produces a success-shaped recommendation.

### T18 - Add relationship provenance to the Technical Graph

**Objective:** distinguish source-backed, model-authored and inferred edges without creating a graph-owned architecture.

**Scope / not:** annotate each supported edge with origin and source/buffer revision; provide a keyboard-accessible way to inspect its evidence. No inference from unsupported HCL as fact and no graph-only source edits.

**Reuse:** approved relationships spec and existing Technical Graph (`technical-graph.css:141-142,262,334,383`; UI audit notes responsive/focus hooks, not conformance).

**Owner / dependencies / likely files:** Studio graph only; depends on T09 and Gate F. Likely 1-5 graph/model/test files; exact list after current graph component inspection.

**UX states:** confirmed, inferred, stale, unsupported, selected and hidden-on-narrow-layout.

**Security/performance:** never expose secret values in labels; profile large graphs before setting limits; avoid full-graph recomputation for one change.

**Verify / accept (Gate F):** model tests assert provenance/stale transitions; manual keyboard, screen-reader, narrow-window and reduced-motion review identifies evidence for each reachable edge.

### T19 - Return variable source metadata with secret-safe classifications

**Objective:** let the desktop explain where effective inputs came from without leaking secret values.

**Scope / not:** after T01 approves the input set, add Backend metadata for declaration/source/runtime provenance and sensitivity; omit or redact secret payloads. No profile storage or remote secret retrieval.

**Reuse:** Backend guarded source boundary and approved Variables spec; current source-revision evidence excludes `.tfvars`.

**Owner / dependencies / likely files:** Backend only; depends on T02/T03/T04 and Gate F. Likely 1-5 contract/implementation/test files; exact paths and whether service support exists are unknown until audit.

**UX states:** declared, defaulted, supplied, precedence-unknown, redacted, unsupported and stale.

**Security/performance:** schema-level redaction before serialization/logging, bounded metadata, no secret values in telemetry or AI context.

**Verify / accept (Gate F):** Backend tests prove sensitive values are omitted from responses and logs; source provenance is runtime-specific and includes snapshot identity.

### T20 - Display variable provenance and runtime-specific effective values

**Objective:** explain declaration versus effective input in Studio without persisting profiles prematurely.

**Scope / not:** display T19 metadata with separate Terraform/OpenTofu precedence labels and explicit unknown state. No secret reveal, profile editor or implicit value application.

**Reuse:** approved Variables spec and `ResourceWorkspace` parameters/context surfaces.

**Owner / dependencies / likely files:** Studio UI; depends on T19 and Gate F. Likely 1-5 UI/test/localization files; exact component reuse to confirm.

**UX states:** declared, unset, defaulted, supplied, sensitive/redacted, precedence conflict, stale and unsupported.

**Security/performance:** honor Backend redaction; never write values to settings/logging/AI; update only on snapshot identity changes.

**Verify / accept (Gate F):** tests cover distinct runtime origins and redacted rendering; UI does not claim effective value where source coverage is incomplete.

### T21 - Show source-declared outputs as metadata, not runtime state

**Objective:** help users inspect output declarations while making clear that no plan/apply or state read occurred.

**Scope / not:** expose only supported source-declared output name/description/sensitivity metadata and its file/revision. Explicitly label runtime value/state as unavailable unless a separate capability is approved. No remote-state API or secret output display.

**Reuse:** approved State/Outputs spec, parser diagnostics/provenance from T04 and existing diagnostic surfaces.

**Owner / dependencies / likely files:** Studio display over approved source metadata; depends on T04 and Gate F. Likely 1-5 UI/model/test files; Backend changes are a separate contract if metadata is absent.

**UX states:** declared, sensitive/redacted, unsupported, stale and runtime-value-unavailable.

**Security/performance:** metadata-only by default; redact output values; bound output count and text.

**Verify / accept (Gate F):** tests prove source declarations are never presented as executed outputs and sensitive fields render redacted; labels state the provenance.

### T22 - Preserve source provenance in guarded change review

**Objective:** ensure a proposed Studio edit is reviewed against the correct saved/buffer revision before write.

**Scope / not:** show target file, source identity, diagnostic origin and stale/conflict status in the existing guarded preview/save flow. No direct webview writes, plan/apply or automatic retry after conflict.

**Reuse:** `CodePanel.tsx:14-66`, `canvasPanel.ts:1048-1063` and diagnostics `diagnostics.ts:16-47`.

**Owner / dependencies / likely files:** Studio/Code save boundary; depends on T09-T12 and Gate F. Likely 1-5 UI/adapter/test files; confirm exact save owner and existing review API.

**UX states:** review, stale target, conflict, cancel, save success/failure and unsupported source retained.

**Security/performance:** preserve Backend as guarded writer; validate revisions, redact secrets, never equate save with runtime execution.

**Verify / accept (Gate F):** tests prove cancel performs no write, stale identity blocks write, and approved changes touch only the supported target while preserving unsupported content.

## M7 - Integrated verification and handoff

### T23 - Verify valid, invalid and stale live-buffer projection

**Objective:** verify the Code-to-Backend-to-Studio projection path for matching snapshot identity and freshness.

**Scope / not:** use focused contract/integration tests for dirty text, coherent file-set identity, cancellation, invalid input and stale-result rejection. Do not test Studio conflict resolution here and do not run Terraform/OpenTofu.

**Reuse:** T03-T08 tests, protocol fixtures and existing repository harnesses.

**Owner / dependencies / likely files:** genuine Code-Backend-Studio integration; depends on T03-T08 and explicit Gate G test authorization. Test locations/count are unknown until current suites are inspected; keep tests in their owning repositories.

**UX states:** current, invalid, stale, cancelled, unavailable and recovered.

**Security/performance:** assert source is not persisted/logged and measure against T01 budgets; verify cancellation responsiveness.

**Verify / accept (Gate G):** focused evidence shows only the newest matching snapshot updates the one Studio model, invalid text is preserved, and no infrastructure operation is invoked.

### T24 - Verify conflict resolution, undo and unsupported-source preservation

**Objective:** prove source and Studio edit intents survive reconciliation without loss.

**Scope / not:** test raw-only, Studio-only and simultaneous edits, cancel/resolve outcomes, one semantic undo operation and preservation of unsupported text. No generalized HCL round-trip claim.

**Reuse:** T09-T12 tests, source revision guards and existing semantic undo tests.

**Owner / dependencies / likely files:** Studio with the Code guarded-save boundary; genuine cross-component integration. Depends on T09-T12 and T23. Exact test count/files unknown until both current harnesses are reviewed.

**UX states:** conflict, cancel, resolved, stale and unsupported content retained.

**Security/performance:** test that redacted values stay redacted and conflicts do not block typing or trigger writes before confirmation.

**Verify / accept (Gate G):** integration evidence proves no edit is discarded, no cancel writes, stale revisions block save, and undo returns the same single model to its prior state.

### T25 - Verify registry identity and package lifecycle with fixtures

**Objective:** prove registry-source selection reaches the approved host and package states reflect backend responses.

**Scope / not:** use deterministic fixtures for host mapping, supported/unsupported registry, version compatibility and downloaded/schema states. No live downloads or external infrastructure.

**Reuse:** T13/T15/T16 service and Library tests plus T14 source selection.

**Owner / dependencies / likely files:** genuine Code-Backend integration; depends on T13-T16 and Gate G. Cross-repo test count unknown; keep backend host-mapping and Code UI tests in the respective suites.

**UX states:** supported, unsupported, offline/stale, incompatible, downloaded, schema-ready, failed and cancelled.

**Security/performance:** assert no network/download on browse, host allowlisting and bounded fixtures/results.

**Verify / accept (Gate G):** fixtures prove the labeled source, public page URL and package/download endpoint are not conflated; no unsupported host is accepted or displayed as installed.

### T26 - Review sidebar accessibility and brand fallback

**Objective:** ensure registry navigation remains identifiable without relying on unapproved trademarks or color.

**Scope / not:** manually review localized labels, accessible names/roles, keyboard and screen-reader navigation, focus, 24x24 CSS-pixel target or applicable WCAG spacing exception, 3:1 non-text contrast, and light/dark/high-contrast themes. Do not download, alter or ship marks as part of this verification task.

**Reuse:** T14 UI, first-party brand research and W3C references in the plan.

**Owner / dependencies / likely files:** Code UI review; depends on T14 and Gate E rights decision. Usually no new source file; fixes should be a separate bounded follow-up with file scope estimated then.

**UX states:** source selected/current, focus-visible and unavailable/unsupported are identifiable to assistive technology.

**Security/performance:** if logo rights are unresolved, verify neutral icon + text fallback; do not imply endorsement.

**Verify / accept (Gate G):** recorded manual review confirms both destinations are distinguishable with the neutral fallback, or approved asset evidence is attached; unresolved brand rights block branded marks.

### T27 - Reconcile handoffs and record explicit implementation/release decision

**Objective:** leave a trustworthy cross-repository handoff with no inferred approvals.

**Scope / not:** update Code and Backend handoffs with exact revisions, files, checks, unresolved risks and protocol version; request separate maintainer decision for next implementation/release phase. No code change or release action.

**Reuse:** both `HANDOFF.md` files, canonical protocol, this plan and current verification evidence.

**Owner / dependencies / likely files:** named cross-repo integration owner; depends on T23-T26 and Gate G. Handoff locations are known, but exact number of changed files is unknown until owners agree and should remain limited to the agreed docs.

**UX states:** not applicable; record user-visible gaps (invalid/stale/conflict, registry rights, runtime non-execution) plainly.

**Security/performance:** no internal data or secrets in public docs; report performance only when safely verified.

**Verify / accept (Gate G):** both handoffs agree on revisions/protocol and unresolved issues; explicit implementation/release authorization is recorded separately or remains not granted.

## Dependency index

- T01 precedes T02 and every implementation task; it is a decision/approval prerequisite, not code authorization.
- T02 -> T03 -> T04 define and validate the Backend source contract; T05 -> T06 -> T07 -> T08 capture, transport and surface live projection.
- T09 -> T10 -> T11 -> T12 cover one-model projection, conflict behavior, one expression slice and guarded reconciliation.
- T13 -> T14 -> T15 -> T16 cover registry capability, sidebar navigation, provider lifecycle and package taxonomy. This stream may be researched after T01 but must not assume download support or logo rights.
- T17-T22 depend on the relevant approved source/model contracts; T23/T24 verify live sync and reconciliation separately; T25/T26 verify package mapping and accessible navigation separately; T27 records cross-repo handoff.

## Approval checkpoints

- **A after T01:** authority, syntax subset, trust, conflicts/undo, secret policy, package taxonomy and integration owner agreed. Requirements approval only.
- **B after T02:** The editor-buffer snapshot proposal is approved for incremental implementation; a private proof is merged but not wired into public Stage 14 RPC. T04 and later work remain subject to their own scope and review.
- **C after T03-T08:** live projection is coherent, stale-safe, non-destructive and accessible. Does not authorize authoring changes.
- **D before T09-T12:** supported model reconciliation, conflict/undo, expression subset and guarded save behavior approved. Implementation permission remains separate.
- **E after T13-T16:** registry host support, sidebar placement, package states and OpenTofu/Terraform logo rights or neutral fallback approved.
- **F after T17-T22:** guidance, relationship, variable, output and change-review semantics approved; state/runtime access remains outside scope.
- **G after T23-T27:** evidence and handoffs reviewed; explicit next-phase implementation/release authorization recorded separately.
