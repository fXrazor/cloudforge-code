# Proposed Module Specification: Terraform Workspace

**Status:** Proposed specification only. The user has selected both visual/forms/structured-expression authoring and optional raw Terraform source editing, with live projection of unsaved raw-editor buffers into Studio. This is desired behavior, not existing support; specification work is authorized, implementation is not.

**Evidence baseline:** CloudForge Code `ac49a9d9748357bdad8669654b7a4ea1d653e42d` (`fxrazor-terraform-workspace-ui-audit`); CloudForge Backend audit revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`; Terraform/OpenTofu research dated 2026-12-02. Evidence is source/document inspection, not a claim that those revisions were built or run together.

## 1. Purpose and user outcome

Give a user one dependable place to understand which project and architecture CloudForge is viewing, which saved source and unsaved editor-buffer snapshot produced the current projection, whether each projection is fresh and complete enough for the current task, and where the remaining uncertainty lies. Let users choose visual/forms, structured expression building, or optional raw Terraform editing, with the latest valid raw-buffer edits reflected live in Studio while protecting saved files and Studio drafts. The workspace is not an execution console, file-manager replacement, or second architecture store.

**Primary user task:** “Let me understand whether CloudForge is showing saved source, my latest unsaved editor buffer, or a Studio draft, then choose how to edit without losing either side.”

## 2. Scope and boundaries

**In scope:** active project/architecture identity; root-module/source-scope summary; discovered Terraform files and source locations; source revision/freshness; parse/graph coverage and truncation/unsupported indicators; current in-memory architecture draft status; source-backed raw editing through the existing editor surfaces; visual/form edits; a structured expression builder grounded in the existing detailed resource dialog; and clear reconciliation between source files, service projections and Studio drafts.

**Out of scope:** Terraform/OpenTofu execution, plan/apply/deployment actions, file CRUD or a duplicate Explorer, package lifecycle, variable-value management, module source editing/resolution, state/output value management, and a second architecture store. Exact ownership of raw editor buffers, durable draft persistence, expression grammar, and conflict resolution remains open and is not authorized by this specification alone.

The existing `ResourceWorkspace` is the detailed configuration dialog identified in this review: it hosts Code, Parameters and Context panes. Its `CodePanel` is a generated resource/architecture projection with a local text draft; Apply maps supported edits into the Studio model, while Save uses a separate guarded file-review path. Opening a source location uses the native VS Code editor. These are distinct workflows, not one shared raw-source buffer. The user has expressly changed the product direction: optional raw editing and structured visual authoring are both intended, not alternatives where one must be removed.

## 3. Shared truth and authority contract

1. **Persisted configuration authority:** saved Terraform/OpenTofu source files remain the authority for persisted configuration. A dirty editor buffer is a separate, user-owned in-memory source draft; its live projection is not a disk write, durable source revision, Terraform evaluation, or execution result. A service-read graph, file values, diagnostics, module metadata, and UI projections are derived evidence.
2. **UI draft authority:** the current Studio `Architecture` plus its semantic undo history is the single in-memory structured draft model shared by visual and technical renderers and forms. It owns unsaved Studio intent, not persisted configuration and not the engine's evaluated model. A renderer switch is presentation state and must not create another architecture or another undo history.
3. **Disk revision and buffer snapshot are different identities:** the reviewed backend source hashes a bounded sorted set of top-level `.tf`/`.tf.json` files. It excludes `.tfvars`, `.terraform.lock.hcl`, recursively referenced local-module files, and other plan-affecting inputs. A live projection must additionally identify the exact dirty document versions and coherent set of buffers it consumed; `sourceRevision` alone cannot identify unsaved content. Neither identity is a complete or reproducible execution-input snapshot.
4. **Raw source and structured projections are not interchangeable:** a live buffer projection is a derived, transient view of unsaved editor text; it must never be represented as saved source. The current CodePanel's generated projection is not a lossless editable copy of an arbitrary Terraform file. Apply to Studio, update a live buffer projection, preview a provider schema, and save to source are distinct states; no projection implies a disk write or Terraform execution.
5. **Live reconciliation is versioned and fail-closed:** edits in supported native `.tf`/`.tf.json` buffers should update Studio from the latest coherent, valid buffer snapshot without requiring save. Keep saved-disk revision, each buffer's document version, Studio's draft/history revision, and the complete buffer-set identity distinct. The current three-way rebase preserves non-overlapping edits but incoming file content wins on same-field changes; the desired behavior must preserve both drafts and expose conflicts instead. A stale, out-of-order, mixed-version, or invalid projection must not replace the latest valid snapshot or be presented as current. Source writes remain revision-bound and require preview/apply confirmation.
6. **Unsupported content is protected:** preserve unmodeled source without rewriting it. If a structured operation cannot demonstrate preservation for the touched source and syntax, it must be unavailable or fail visibly before write; it must not regenerate an entire file from the lossy graph. This is a required invariant, not a claim that arbitrary HCL is losslessly round-tripped.
7. **Undo scopes stay honest:** Studio form edits and accepted CodePanel-to-model edits use the shared semantic history. Native source-editor edits use the editor's document history; live projection must not create one Studio undo entry per keystroke or silently discard Studio form edits. External source changes must remain applied through Studio undo/redo; cross-surface undo is not promised without an approved shared transaction contract.

## 3a. Live unsaved-buffer projection contract

This is the selected product behavior, not a description of current implementation or a backend API contract.

- A change to a supported native Terraform document should become visible in the existing Studio projection while the document remains unsaved. The projection is ephemeral, derived, and clearly labeled **unsaved editor buffer**; it must not write, normalize, or save the file.
- Each accepted result must be attributable to the selected workspace/architecture, saved-source base revision, normalized project-relative path, editor document version, and the exact set of other dirty source-document versions used in the read. A separate snapshot/request identity may be needed; do not reuse `sourceRevision` as an unsaved-buffer revision.
- Capture and parse dirty files as a coherent snapshot. Never combine versions from before and after an edit into a success-shaped graph. If the editor changes during capture, a document closes, a file is externally replaced, or the source base changes, cancel/retry or show **updating / inconsistent** until a coherent snapshot is available. Drop late results that do not match the current workspace, draft, and buffer identities.
- Debounce rapid keystrokes to avoid unbounded parse work, but show an immediate pending/dirty state and do not imply that a projection is current while waiting. The debounce interval and responsiveness budget require measurement and approval; the existing 400 ms provider-schema preview debounce is not evidence that it is suitable for live source synchronization.
- Invalid or incomplete current text remains untouched in the editor. Show diagnostics for that exact buffer snapshot and retain the last valid projection separately, labeled with its older buffer-set identity and **stale** status. Do not treat missing declarations from a failed parse as deletions or use the old projection as if it represented the current text.
- Preserve the current Studio draft alongside the incoming buffer projection. Non-overlapping changes may reconcile into the existing single `Architecture` model. When the source buffer and Studio draft change the same field, expose both values, source/buffer versions, and the conflict; require an explicit resolution before either side can overwrite the other. Do not create a second persistent architecture to represent the buffer.
- Do not create a Studio undo entry for every incoming keystroke. Native editor undo remains authoritative for the text buffer; Studio semantic undo remains authoritative for Studio form edits. The policy for reconciling accepted source changes into Studio history and for undoing conflict resolution remains an approval decision.
- A dirty buffer is based on a particular saved-disk revision. If an external file change advances the disk revision while the editor is dirty, mark the buffer base stale and require a visible rebase/compare/resolution path; never silently apply the old buffer over newer disk content.
- Raw source text can contain secrets. Pass it only through the approved trusted editor/extension/backend boundary needed to parse and project it. Do not persist it in graph state, telemetry, diagnostics, or unrelated Webview messages; redact paths and sensitive literals from errors. Live projection is not HCL execution, validation, planning, or a cloud request.
- The current source coverage remains bounded. A `.tf`/`.tf.json` buffer projection does not establish freshness or completeness for `.tfvars`, lockfiles, nested local modules, or other omitted inputs. Preserve unsupported syntax and report unknown/partial coverage; never claim arbitrary HCL round-trips safely.

The source-safety proposal's explicit-refresh-after-save recommendation is superseded as product direction by this user-selected live-buffer behavior. Its implementation evidence and preservation constraints remain relevant; the proposal is not evidence that a buffer bridge, coherent snapshot protocol, or live backend support exists.

The current desktop extension does subscribe to `onDidSaveTextDocument` and a Terraform filesystem watcher, scheduling a refresh for saves and on-disk create/change/delete events (`extensions/cloudforge/src/extension.ts:1889-1902`). This is disk-change observation, not unsaved document-text projection. The backend source-safety proposal's statement that its cited canvas/backend path does not establish a watcher is compatible with that narrower evidence; neither establishes the requested live buffer bridge.

## 4. Proposed information hierarchy and interaction

**Workspace header:** project/architecture display name; selected root/scope identity; source-read status; revision/freshness; and separate source, Studio-draft and raw-editor-buffer states. Avoid using a marker file as evidence of complete configuration or execution identity.

**Source coverage:** show discovered top-level files and, when known, module/file boundaries. Distinguish included, unsupported, unreadable, omitted, and not inspected inputs. Show the runtime and version only when actually established; otherwise say “not established.” The Terraform/OpenTofu distinction matters: the research records OpenTofu `.tofu`/`.tofu.json` loading rules that cannot be presumed for Terraform.

**Dual authoring:** retain the existing `ResourceWorkspace` detailed dialog as the primary resource-scoped form experience rather than adding a parallel configuration page. Its Parameters pane should support ordinary typed values and a structured expression builder; its Terraform pane and native source-file editor remain optional raw authoring paths. `ConfiguredValue` already explains a limited set of references, previews simple variable-only expressions, opens referenced resources, swaps same-type references and permits scalar variable edits. It is an expression inspector, not a general AST editor. The builder must compose only an explicitly supported Terraform expression subset, use schema/type context where available, and leave unsupported constructs in raw source without pretending to parse them.

**Reconciliation flow:** (1) a form or structured-expression edit updates the single Studio draft and shared undo history; (2) a CodePanel generated-text draft remains local until Apply, which must parse and map supported edits without unsupported loss; (3) a native `.tf`/`.tf.json` edit is projected into Studio from a coherent, versioned in-memory buffer snapshot before save; (4) Studio shows the buffer-derived projection as unsaved and distinct from the last saved-disk projection, keeps both current buffer diagnostics and last-valid projection when parsing fails, and surfaces same-field conflicts without choosing a winner; (5) saving Studio changes opens the existing guarded preview bound to the current disk source revision and preview token, and cannot overwrite a dirty/conflicted editor buffer without explicit resolution; (6) saving raw source advances disk revision and re-establishes the buffer's base. This desired live flow is not currently established by the reviewed backend evidence.

**Draft state:** show whether the in-memory architecture differs from the last source-derived baseline, and independently whether a code draft is unapplied or a native file buffer is dirty. Any “modified” indicator must name which draft is unsaved. View/layout/selection changes remain presentation-only. Do not imply that closing or restarting preserves an unsaved architecture draft unless persistence is separately approved and verified.

**User flow:** (1) no workspace: explain how to open/select a project through existing host commands; (2) connecting: identify the pending source read; (3) loaded: show scope, revision and coverage; (4) source changed: mark the projection stale, preserve the current draft, and offer refresh/review choices; (5) partial or unsupported parse: retain known source facts, identify the gap and disable claims/actions requiring complete evidence; (6) architecture switch with an unsaved draft: ask the user to keep reviewing, discard the in-memory draft, or cancel the switch; never silently drop it; (7) service/path denial or parse failure: explain the failed boundary and offer retry/reopen, not a success-shaped empty workspace.

**Navigation:** links may route to existing architecture, provider, variable, module, diagnostic, relationship, or state/output surfaces. The workspace must not duplicate those domain managers or imply they share the same source, persistence, execution, or trust model. Source locations may open the native editor with the expected source revision; stale/dirty source must produce an explicit recovery state.

## 5. Required states and failure semantics

| State | Required presentation and behavior |
| --- | --- |
| No project/architecture selected | Empty state names what is missing and offers existing open/select navigation; do not show an empty graph as proof of no infrastructure. |
| Loading/refreshing | Keep the prior snapshot labeled as prior/stale while the new read runs; expose a non-blocking status where possible. Do not replace known data with a blank state. |
| Ready, source-current | Show revision and exactly which source scope it represents; separate draft-dirty from source-current. |
| Draft differs from source baseline | Persistent, perceivable “unsaved Studio draft” state; offer form, structured builder and optional code editing without implying auto-save. |
| Source changed / revision mismatch | Mark source-dependent evidence stale; keep the draft intact and require refresh/reconciliation before any future source-bound operation. |
| Same field changed in Studio and source | Present both values, source revisions and the affected field; require an explicit resolution or keep both drafts pending. Do not silently overwrite either side. |
| Unapplied CodePanel text | Preserve the text and base snapshot; distinguish local editor text from the architecture draft. Disable Apply when the form/source base is stale and offer reload, compare or discard without dropping the draft. |
| Invalid/incomplete raw source | Keep the user's saved source text intact. Show parser/coverage failure and retain last-known graph data marked stale/partial; do not replace it with an empty architecture or regenerate source from the partial graph. |
| Invalid/incomplete CodePanel draft | Keep the local text; show parser or representability diagnostics. Do not mutate the Studio architecture until the edit parses and passes the preservation boundary. |
| Unsupported Terraform construct | Preserve original source; identify that the construct is not represented in the structured model. Do not claim arbitrary source round-trip or silently omit it from a save. |
| Provider schema unavailable or mismatched | Keep form editing only where type evidence is known; label schema/version provenance. Do not present local literal checks as provider validation or mark unsupported expression constructs as valid. |
| Dirty native editor buffer | Project the latest coherent supported buffer snapshot live into Studio and label it unsaved with its document-version identity and disk base revision. Preserve it across refresh and Studio actions; do not imply it is saved or overwrite it through a Studio save. |
| Buffer projection pending or incoherent | Show updating/inconsistent status; do not display a mixed-version snapshot as current. Ignore out-of-order results and preserve the last valid projection with its exact older identity. |
| Invalid/incomplete dirty buffer | Keep current editor text and diagnostics; retain the last valid projection clearly labeled stale and tied to its prior buffer snapshot. Do not infer deletions or enable actions that rely on the current text being parsed. |
| External disk change while editor is dirty | Mark the buffer's base revision stale and show compare/rebase/resolution options. Preserve both the disk version and unsaved buffer; do not silently rebase or write either over the other. |
| Partial/truncated/unsupported | State the affected coverage and why it matters; do not label “complete,” “all files,” or “ready.” Unsupported source remains untouched. |
| Input coverage incomplete | Explicitly list relevant untracked classes such as tfvars, lockfile, nested local modules or runtime context when not captured; distinguish “not inspected” from “absent.” |
| Access denied, disconnected, invalid source, or service failure | Preserve last-known data with its age/status; expose retry/reopen or help; never silently fall back to a sample architecture in a hosted project. |

## 6. Accessibility and responsive expectations

Use the existing Studio semantic controls, tabs, dialogs, focus-visible styling and localized labels. The active project, revision, source/draft/dirty status, stale state, merge conflicts, validation and coverage warnings must be reachable and understandable without color, hover, or canvas position. The expression builder must have a keyboard-operable path for selecting operands, operators and functions, and must announce resulting diagnostics without stealing focus. The raw editor must retain a screen-reader label, keyboard shortcuts and fallback editor. At narrow widths, preserve access to Parameters, Terraform and Context tabs and show conflict details in a non-obscuring surface. These are acceptance expectations; existing ARIA/CSS/focus hooks are not evidence of conformance.

## 7. Performance evidence and hypotheses

**Evidence:** backend audit documents bounded source processing (256 files, 2 MiB per file, 8 MiB total) and graph caps (2,000 nodes, 10,000 edges); it also notes serial service dispatch. Studio has bounded input projections and revision-matched refresh handling. The existing provider-schema preview is debounced by 400 ms in `CodePanel`; this is an implementation delay, not a measured performance result. The prior UI audit records historical large-graph work but did not rerun it.

**Unmeasured hypotheses:** continuously parsing dirty files, capturing coherent multi-file buffer sets, repeated refresh, and coverage explanation may add latency or memory pressure on large workspaces; expression-tree construction, schema checks, and merging editor/form drafts may add further work. Debouncing and keeping the prior snapshot visible may reduce redundant work and perceived blanking but are not measured guarantees. No latency, memory, or responsiveness threshold is established here. Product approval must define measurable thresholds before implementation; do not claim performance gains from these proposals.

## 8. Acceptance criteria for later product review

- A reviewer can identify the selected project/architecture, source revision, last-read state, Studio draft state, raw editor dirty/unapplied state, and exact limits of the source snapshot.
- The UI labels source authority and draft authority distinctly; switching between visual and technical views never forks architecture data or undo history.
- Users can author ordinary values in forms, compose supported expressions in a structured builder, and optionally edit raw Terraform without losing access to any of those modes.
- The detailed `ResourceWorkspace` dialog and native VS Code editor are identified as separate surfaces; opening or closing one does not imply the other's buffer was saved or synchronized.
- A successful source refresh flows through the backend into Studio; source writes from Studio use the revision-bound guarded preview/apply path and refresh the projection afterward.
- Supported unsaved native `.tf`/`.tf.json` edits are reflected live in Studio without saving, and every displayed projection identifies the exact buffer versions and saved-disk base it represents.
- Rapid edits, multi-file changes, external disk changes, stale replies and buffer closure never yield a mixed or out-of-order projection presented as current; latest valid state and current invalid text remain distinguishable.
- Invalid/incomplete unsaved text retains editor contents and current diagnostics while preserving a clearly stale last-valid projection; it never becomes a success-shaped deletion or an unmarked fallback.
- Studio drafts and dirty source buffers survive refresh and never silently overwrite one another; same-field conflicts expose both sides and require explicit resolution.
- Buffer-derived projections do not write files, add per-keystroke Studio undo entries, execute Terraform, or claim validation/plan/deployment results.
- Conflicting changes to the same field are made visible and resolved deliberately; non-overlapping source and Studio changes can be reconciled without discarding either side.
- Invalid/incomplete source and unapplied code remain recoverable; unsupported HCL is not silently discarded, normalized, or claimed to round-trip.
- Structured expression construction is limited to a documented supported subset and preserves original raw expressions outside that subset; schema checks are tied to the exact provider/schema version.
- Undo behavior is explicit per surface; Studio undo does not erase external source changes, and no cross-editor undo is claimed without a shared transaction design.
- The workspace never claims full deployment-input completeness from a top-level `.tf`/`.tf.json` revision when tfvars, lockfile, nested modules, runtime, or other relevant inputs are outside that revision.
- External source change, overlapping edits, partial parsing, unsupported syntax, unavailable service, and denied scope produce explicit states and preserve recoverable user drafts.
- Unsupported/unrecognized source is never silently discarded or normalized; any future write touching it is blocked unless preservation is proven for that operation.
- Existing provider/variable/module/check/state surfaces remain distinct and all navigation preserves clear task and provenance context.
- Keyboard, screen-reader, zoom, forced-colors, narrow-window and status-announcement behavior is reviewed before any implementation is considered complete.

## 9. Alternatives, risks, and approval checkpoints

**Preferred direction:** retain the existing `ResourceWorkspace` as the detailed authoring surface and improve it into a coherent dual-mode experience: concise source/coverage context; schema-driven forms; an explicitly bounded structured expression builder; the existing code editor improved to distinguish generated projection from source-backed content; and native source-file editing through VS Code. Add a backend-mediated, versioned live projection of unsaved native source buffers into the existing Studio view, while keeping disk source, editor buffers, and Studio drafts separately identified and preserving one semantic Studio architecture/history.

**Alternative A:** source-first editing in the native VS Code editor, with Studio only refreshing a backend projection. This honors Terraform source authority and minimizes duplicate buffers, but leaves structured configuration harder for users who need visual guidance.

**Alternative B:** generated-projection-only CodePanel plus separate native source editor. This resembles current architecture and is simpler, but users may confuse the generated snippet with exact source. Improve labeling and reconciliation before treating it as sufficient.

**Alternative C:** form-only authoring with no raw editing. This conflicts with the user's clarified product direction and is not recommended.

**Risks:** current input digest is incomplete; CodePanel text is not the complete source file; a “workspace” label can imply evaluated runtime context; same-field refresh currently gives precedence to file values without a conflict choice; current native dirty buffers are not projected into Studio; multi-file buffer coherence, version identity, invalid-text recovery, race handling and source-text security are unimplemented/unevidenced; expression regex inspection is not full Terraform parsing; partial parsing can appear complete if surfaced only as a count.

**Approval gates:** (1) approve live unsaved-buffer projection, including the boundary between native document buffers, generated CodePanel drafts, and Studio forms; (2) decide buffer-set capture, revision identities, event ownership, debounce and out-of-order rejection; (3) decide invalid-buffer last-valid behavior, same-field conflict resolution, and how accepted source changes interact with Studio undo; (4) define supported syntax, expression subset and provider-schema compatibility; (5) resolve runtime matrix and omitted-input coverage without equating discovery to captured inputs; (6) assign product, desktop and backend ownership for security, source revisions and merge behavior; (7) separately authorize implementation. No implementation breakdown or task plan is included.

## 10. Open decisions

- Is a workspace rooted at a project directory, an architecture folder, or both, and what is the user-facing distinction?
- Which runtime/version matrix is supported, including OpenTofu `.tofu` file discovery?
- Which input classes are inventoried versus captured into a complete future execution context? Who owns the authoritative digest?
- Should an unsaved architecture draft persist beyond the running Studio session? If yes, where and under what recovery/merge rules?
- Which native VS Code documents participate in live projection, and how are their dirty buffer versions captured as one coherent set while keeping CodePanel's generated draft distinct?
- What separate identity will represent the disk base, each document version, the dirty-buffer set, and the Studio draft/history revision? Which layer rejects stale and out-of-order projections?
- Which layer reconciles each live buffer projection into the single Studio Architecture model, and how are conflicts represented without introducing a second persistent architecture or requiring a save before Studio updates?
- How should invalid/incomplete text retain the last valid projection, and how should a dirty buffer whose disk base changes be rebased or resolved?
- How should live source projections enter Studio undo/history without generating per-keystroke entries or discarding native editor undo?
- When raw source and Studio forms change the same field, should users choose a side, merge a supported expression, or retain both drafts until a resolution is made?
- What source changes should participate in Studio undo, and what is the expected history behavior after saving/reloading?
- What exact expression constructs/functions/operators should the structured builder support, and how are unsupported or partially parsed expressions shown?
- Which source revisions or input files invalidate schema checks, diagnostics and draft-save previews?
- Which persistence and revision responsibilities belong to desktop, Rust service and any repository layer?

## 11. Evidence and citations

- Desktop UI audit, especially “Product mental model and navigation,” “Terraform editing and file navigation,” “Service boundary, trust and storage,” and “Specification improvements”: `files/terraform-workspace-ui-audit.md` (session report).
- Backend audit, “Executive assessment,” “Source capture and revisions,” “Data ownership and flow,” “Preservation and lossless boundaries,” and “Decisions needed”: [Backend architecture audit](../research/backend-architecture-audit.md), reviewed at revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`.
- Configuration research, “Module and file boundaries,” “Inputs, variable files, and execution context,” “Product safety constraints,” and “Unresolved research questions”: [Terraform/OpenTofu configuration research](../research/configuration-workspace-research.md).
- Current authoring UI: `extensions/cloudforge/studio/src/ResourceWorkspace.tsx:24-113` (native dialog with Code, Parameters and Context); `ResourceFields.tsx:56-76,201-208,217-266` (typed fields and “Configure in Terraform” route); `SchemaField.tsx:13-91`; `ConfiguredValue.tsx:13-76`; `terraformExpression.ts:1-105`.
- Current generated editor: `studio/src/CodePanel.tsx:14-87` (generated resource/architecture HCL, local text draft, stale-form check, Apply/Discard, schema preview and guarded Save separation); `CodeEditor.tsx:96-159` (Monaco, textarea fallback, keyboard Apply/Discard); `model.ts:164-211,424-430` (semantic history and `applyResourceCode`).
- Source reconciliation: `App.tsx:302-353,433-448,527-538,1054,1370-1371`; `studio/src/historyRebase.ts:1-17,75-99,179-260` (three-way history rebase; same-field source wins); `src/extension.ts:1866-1902` (file save/filesystem watcher refresh); `src/canvas/canvasPanel.ts:650-715,984-1022` (revision-bound preview/apply and stale source navigation); `src/extension.ts:1421-1461` (focused-save backend bridge).
- Preservation/security boundaries: `studio/src/terraformProjection.ts:190-234`; `studio/src/additionalTerraform.ts:1-98,138-190`; `studio/src/resourceDraft.ts:1-119`; `studio/src/DraftSaveDialog.tsx:12-19,74-187`; backend audit references `service/src/workspace.rs:1354-1420,1626-1629` and `service/src/focused_save.rs:1-360`.
