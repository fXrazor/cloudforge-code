# CloudForge Terraform Workspace UI/UX and Architecture Audit

**Status:** Investigation and documentation only. No implementation was authorized or performed.

**Source snapshot reviewed:** `fXrazor/cloudforge-code`, revision `ac49a9d9748357bdad8669654b7a4ea1d653e42d`, branch `fxrazor-terraform-workspace-ui-audit`. The report is specific to that source snapshot and its handoff documents; it does not assert that a running product build was made from this revision.

**Artifact:** Durable copy in this repository's Terraform/OpenTofu workspace documentation bundle.

## Executive findings

CloudForge already has a substantive Terraform-oriented workflow rather than a blank canvas: a shared architecture model feeds the visual design and technical relationship projections; Studio provides a provider/resource catalogue, a focused resource workspace, generated Terraform editing, diagnostics, output declarations, module import and templates entry points; the built-in extension separately contributes native Terraform language support and VS Code resource/state views. The architecture model and its semantic undo history are already the right single source of design truth. The most important design constraint is to make the projections and editor surfaces clearer without creating competing architectures or a parallel replacement for VS Code Explorer/editor behavior (`extensions/cloudforge/studio/src/model.ts:1-170`; `extensions/cloudforge/studio/src/App.tsx:1287-1374`; `extensions/cloudforge/package.json:23-26,854-883,1551`).

The central UX risk is not a missing canvas feature; it is ambiguity across several nearby but distinct meanings: design links versus inferred Terraform dependencies, local/schema checks versus engine validation or plan, declared outputs versus computed attributes and state outputs, and local state versus remote state. Labels and entry points should keep those meanings explicit. The protocol and UI already set important boundaries: path/process operations are host-side, Webviews exchange sanitized data, and `runEnginePlan` is a read-only preview rather than an apply path (`extensions/cloudforge/src/canvas/protocol.ts:8`; `src/vs/code/electron-main/cloudForgeServiceChannel.ts:33-46,867-869`; `HANDOFF.md:138-146`).

A running CloudForge desktop window was already available and was observed without launching or changing services. It showed a dark Architecture canvas with a resource library on the left, canvas in the middle and inspector on the right. The inspected window's build identity was unavailable, so this is a single-session visual observation, not proof of the exact source revision or a usability/accessibility test. Source inspection found responsive breakpoints, keyboard focus styling, reduced-motion handling and forced-colors rules, but no end-to-end keyboard, screen-reader, zoom, narrow-window or occlusion assessment was performed (`extensions/cloudforge/studio/src/styles.css:28,250,599-633,673`; `extensions/cloudforge/studio/src/technical-graph.css:100,141-142,262,334`).

## Evidence and confidence

- **Source evidence** below means behavior or structure located in the reviewed source snapshot, with file and line anchors. It does not imply runtime execution.
- **Visual observation** means the one already-running UI state described above. No interactions were driven and the app build was not identified.
- **Handoff evidence** means claims recorded in `HANDOFF.md`; historical benchmark results are inherited, not rerun for this report.
- **Inference / risk** means a design or performance concern to validate, not an observed defect.
- The current `extensions/cloudforge/studio/investigation-2026-11-18/` directory contains prior feature, API, architecture/state, provider-contract, roadmap and evidence notes. Those are useful historical context, but their capability assumptions need to be checked against current code and later handoff entries before reuse.
- Impeccable guidance was available, but its local engine was not available without using a download fallback; it was not run. No dependency, service, build, test, Terraform/OpenTofu command or live infrastructure operation was started for this investigation.

## Product mental model and navigation

There are two principal Studio projections over one `Architecture`: a visual/design representation and a technical relationship graph. The graph derives relationships from architecture links, bindings and available source-file evidence; its edge evidence retains provenance. It is not a second editable infrastructure model, and a visual connector must not be presented as proof of a Terraform dependency (`extensions/cloudforge/studio/src/model.ts:1-170`; `extensions/cloudforge/studio/src/technicalGraph.ts:224-279`). Keep model changes and undo in the canonical architecture layer; renderer, viewport, selection, pins, filters and layout remain presentation concerns.

The observed three-column canvas arrangement follows a recognizable workflow: choose resources, place/connect them, inspect the selection. It is an effective default for a desktop authoring surface. Its main discoverability risk is that the screen can appear to be one continuous Terraform IDE even though the canvas, generated code pane, native editor and service-backed checks have different authority and persistence behavior. The app wiring exposes the resource catalogue, graph, inspector, issues, code and save dialogs in a compact workspace (`extensions/cloudforge/studio/src/App.tsx:1287-1374`). Prefer contextual, clearly named transitions between them over adding permanently visible toolbars or another navigation rail.

The technical graph has useful facets (resource/source scope, layout and relationship controls) but can get dense. Toolbar labels are reduced or hidden at smaller widths, so icon meaning, focus access and discoverable tooltips matter (`extensions/cloudforge/studio/src/TechnicalGraph.tsx:206,238,240,734-782`; `extensions/cloudforge/studio/src/technical-graph.css:141-142,270-272,343-361,383`). The graph's projection and layout are derived views; do not make renderer mode alter the architecture or its undo history.

## Capability disposition

| Area | Disposition | Evidence-based assessment and direction |
| --- | --- | --- |
| Canonical architecture model and undo | **Retain** | One model supports the visual and technical views. Preserve it as the sole architecture/design source of truth; do not copy resources, values, links or validation into a second mode (`model.ts:1-170`). |
| Visual canvas and inspector | **Improve** | Retain the current task-oriented composition and make contextual actions, source linkage and mode changes legible. The single visual observation is not enough to justify a structural redesign (`App.tsx:1287-1374`). |
| Technical relationship graph | **Retain / Investigate** | Retain as a derived projection with explicit edge provenance. Validate filters, dense-graph navigation, and the difference between design links and source-inferred/service relationships (`technicalGraph.ts:224-279`). |
| Resource library | **Retain / Improve** | Provider selection, search, favourites/recent entries, provider catalogue/schema status and module import are present. Improve the explanation of catalogue snapshot versus live workspace schema and Terraform provider version (`ResourceCatalogue.tsx:34-64,89-107`). |
| Resource-specific workspace | **Retain / Extend** | The focused workspace separates Terraform, Parameters and Context (connections, variables and checks), with dialog focus restoration and local-check wording. Extend schema coverage only through the canonical schema/source boundary (`ResourceWorkspace.tsx:46-108`). |
| Terraform code within Studio | **Retain / Consolidate** | The panel projects a draft from the architecture, applies reviewed edits to that same draft, and invokes guarded save. Keep it a contextual architecture editor, not a rival full IDE (`CodePanel.tsx:14-66`; `terraformProjection.ts`). |
| Native Terraform editor and Explorer | **Retain** | The extension contributes Terraform language activation and native project/resource/state views. Use standard VS Code navigation/editor behavior for file-level work; Studio's generated preview is not the authoritative substitute (`package.json:23-26,854-883,1551`). |
| Variables and provider schemas | **Extend** | The UI already distinguishes catalogue snapshots from workspace schemas. Make schema provenance/version and incomplete coverage visible; do not suggest changing a catalogue selector changes a project's provider constraint (`ResourceCatalogue.tsx:54-62,96`). |
| Modules | **Retain / Improve** | Import entry and module references exist. Clarify module source, version and inspection lifecycle, then connect it to source files and diagnostics without treating a registry reference as resolved/validated content (`ResourceCatalogue.tsx:89,107`; protocol module inspection in the [Backend protocol at the evidence revision](https://github.com/fXrazor/cloudforge-backend/blob/9bf399fca636034ac3c8f8a70bc1009ef6f538ed/docs/protocol/cloudforge-service-v1.md#L240-L455)). |
| Templates | **Investigate / Improve** | Templates are hosted through an entry point rather than represented as ordinary local catalogue content. The handoff flags a path/storage clarity gap: “Open templates folder” targets extension `globalStorageUri` while the canonical package store is service-owned. Clarify which surface is authoritative before promising browse/edit semantics (`ResourceCatalogue.tsx:18-28,94`; `HANDOFF.md:1-146`). |
| Diagnostics and validation | **Consolidate** | Local deterministic checks, graph checks, host validation and CLI/plan diagnostics have distinct origins and stale semantics. Keep the origin, source revision, target location and action available wherever a result is surfaced (`diagnostics.ts:16-47`; `IssuesPanel.tsx`; `ResourceWorkspace.tsx:96-108`). |
| Outputs | **Improve** | Declared HCL outputs, resource attributes, plan output changes and state outputs are different data. Preserve sensitivity metadata; explicitly label whether a value is a declaration, computed schema attribute, sanitized plan change or local state summary (`outputs.ts:25-54,79-109,135-190,248-285`; `sidePanel/model.ts:20-34,94-140`). |
| State | **Retain / Extend cautiously** | Native State view summarizes local on-disk state and says remote state is not read. Avoid implying it is a live backend view or deployment inventory. The protocol has `readRemoteState`, but it is not included in the inspected Electron broker allowlist (`sidePanel.ts:362-385,1130`; `sidePanel/model.ts:350-386`; `cloudForgeServiceChannel.ts:33-46`). |
| Export | **Improve** | The canvas host exposes an export intent and the protocol defines export artifact handling. Make format, output location, included files and generated-versus-source status explicit; don't imply an export is a guarded project save (`canvasPanel.ts:147,923-927`; `protocol.ts:8`). |
| Persistence | **Consolidate** | Architecture state and presentation state have different owners. Canvas view state is persisted in extension `workspaceState` and bounded to 32 retained architecture entries; this is presentation restoration, not a second copy of architecture content (`canvasPanel.ts:46,599,1048-1061,1156`). |
| Responsive behavior and accessibility | **Improve / Investigate** | CSS implements breakpoints, focus states, reduced-motion and forced-colors treatments; source presence does not establish conformance. Validate keyboard path, dialog focus return, graph item access, screen-reader names/status, zoom and small-window behavior (`styles.css:28,250,599-633,673`; `ResourceWorkspace.tsx:46-47,88-96`). |
| Large-graph performance | **Investigate** | Handoff records previous large-diagram work and measurements. Current graph projection, layout and impact logic are visible but were not benchmarked in this investigation. Re-run the established fixture-based measurements before expanding graph scope (`HANDOFF.md:226-263`; `TechnicalGraph.tsx:206,238,240,734-782`). |

## Reusable UI components and conventions

Studio already uses a small set of recognizable implementation patterns: Radix tabs for grouped navigation, Lucide icons, semantic buttons/selects/details, the native `<dialog>` element for the focused resource workspace, and shared CSS custom properties with visible focus treatment. Continue with these patterns rather than introducing a second tab system, ad hoc modal, bespoke icon set or pixel-only palette. The resource workspace demonstrates focus return on dialog close; the resource library exposes pressed state and labels on favourites and provider/search controls (`ResourceCatalogue.tsx:5-14,80,94-97`; `ResourceWorkspace.tsx:46-47,88-96`; `styles.css:28,323`).

Prefer existing controls and component conventions where they keep keyboard behavior, focus, labeling and visual states consistent. The audit did not inventory every design token or shared component package, so a later design-system pass should confirm the canonical token/component API before prescribing new primitives. This report recommends reuse, not component extraction or implementation.

## Detailed UX and architecture findings

### Terraform editing and file navigation

The product has three relevant editing contexts and should name each in its UI and docs:

1. Native VS Code Explorer/editor is where users browse and edit actual `.tf` files, with the built-in extension providing Terraform language support.
2. Studio's resource workspace is a focused per-resource form/context surface.
3. Studio's code panel is a generated Terraform draft for the selected resource or architecture; applying edits updates the architecture draft, and saving uses a separate guarded file-review flow.

The code panel's review explicitly states that additional Terraform is not provider-validated and no engine/cloud operation ran. This is a strong trust cue; keep it adjacent to both apply and save transitions, not only inside one review state (`CodePanel.tsx:24,45-66`). The key risk to investigate is whether users can reliably tell which source file a generated block maps to, what unmodeled content is preserved, and whether a local source change made the draft stale. The handoff records source revision checks and guarded saves; the UI should retain those as first-class state, not generic “Save” success (`HANDOFF.md:2100-2115,2171-2178`; `canvasPanel.ts:1048-1063`).

Keep standard file operations in Explorer and the native editor. Duplicate file trees inside Studio would create competing selection, rename, dirty-state and navigation semantics. Instead, use explicit “Open source”/source-location affordances from the selected resource, diagnostic and plan-review items, and return focus to the originating canvas selection.

### Providers, variables, modules and templates

Provider selection controls which catalogue is displayed; it is not the same thing as the project's Terraform provider version. Catalogue snapshots, imported provider schema and active workspace schema are already disclosed separately. Preserve that explanatory distinction and make schema age/source easy to discover (`ResourceCatalogue.tsx:34-62,96-98`). The module picker is an entry point; module references in the architecture do not, on their own, prove that a source was fetched, pinned, schema-resolved or validated. Model those states separately and show provenance.

Variables appear in resource context and code projection, but the current user-visible flow should be checked for project-level declaration, required/default/value state, interpolation/reference clarity and secret treatment before declaring a variable-management capability complete. Do not equate editor text with resolved runtime values. Similarly, template package storage and the extension's “Open templates folder” path have different owners; decide whether this is an intentional cache/package boundary or a UX mismatch before changing the entry point (`HANDOFF.md:1-146`; protocol `cloudforge-service-v1.md:240-455`).

### Diagnostics, plans, outputs and state

Diagnostics have an explicit `source` discriminator and a host source revision; local findings are deterministic and are explicitly not a Terraform/provider validation run. Stale host diagnostics can be identified. Surface this source and staleness in all duplicated summaries, preserve file/line/path navigation where known, and avoid a single undifferentiated “Checks passed” label (`diagnostics.ts:16-47`; `ResourceWorkspace.tsx:96-108`).

Outputs are defined as HCL declarations with values/expressions and sensitivity; output findings can warn when a sensitive attribute is exposed without `sensitive = true`. The State tree's outputs are instead names and sensitivity flags derived from local state. Engine plan output changes are sanitized and retain change/sensitivity metadata, not literal secret values. These are complementary views, not one “Outputs” dataset (`outputs.ts:25-54,79-109,248-285`; `sidePanel/model.ts:20-34,112-140`).

The State view explicitly reports local state and explains that remote state is not read. The Backend contract includes a remote-state capability, but the desktop broker allowlist found in this revision does not expose it. Therefore, present remote state as unsupported/unavailable in this desktop path, not “empty,” “not deployed,” or “in sync.” Expanding this capability would cross UI, broker, protocol, permission and service boundaries and needs a separate approved scope (`sidePanel.ts:362-385`; `cloudForgeServiceChannel.ts:33-46`; `cloudforge-service-v1.md:240-455`).

`runEnginePlan` is a read-only preview and must not be confused with a retained/locked deployment plan or apply. The latest handoff states that the packaged integration baseline predates Stage 13 deployment implementation; protocol approval is not proof of runtime support in the app being inspected (`HANDOFF.md:129-153`; `cloudForgeServiceChannel.ts:58,867-869`). Keep plan results sanitized, revision-bound and clearly scoped to local preview. The UI shouldn't imply deployment success from a plan or state summary.

### Service boundary, trust and storage

The architecture follows a useful layered contract: Webviews do not receive filesystem paths or process commands; the extension sends typed intents and sanitized projections; Electron main brokers allowlisted, validated requests; Rust owns guarded filesystem/process operations. Keep workspace grants and sensitive work in the service, and do not move them into a webview convenience layer (`protocol.ts:8`; `cloudForgeServiceChannel.ts:33-46,316,741-782,867-869`; `cloudforge-service-v1.md:1-60,240-455`).

Treat architecture data, view preferences and template package content as distinct storage classes. The canvas stores view state in extension `workspaceState`; saved Terraform goes through guarded file review; service-managed templates have a canonical package store. UX should say which owner is being opened/saved and whether an operation changes presentation state, a draft, a project file or service-managed content (`canvasPanel.ts:599,1048-1061`; `CodePanel.tsx:58-66`; `HANDOFF.md:1-146`).

### Responsive design, accessibility and performance

The main Studio stylesheet adapts the app at tablet/phone widths and makes the resource sidebar and inspector overlays on narrow windows. The graph selectively hides labels and controls and reduces motion; focus-visible treatment and forced-colors styling are present. These are positive implementation hooks, not verified usability outcomes. In particular, test that overlays don't obscure the selection or lose focus, that graph actions remain keyboard discoverable when labels disappear, and that keyboard users can reach and identify graph nodes/edges and their relationship evidence (`styles.css:599-633,673`; `technical-graph.css:141-142,262,334,383`; `ResourceWorkspace.tsx:46-47,88-96`).

The handoff has historical large-diagram measurements/optimizations, including work around 1,008-2,000 resources. Treat those as inherited and revision-specific. In this task, no performance command was run. Current graph path includes projection, layout, and impact calculations; at larger sizes, CPU time, memory, interaction latency and recomputation frequency remain measurement questions, not established regressions (`HANDOFF.md:226-263`; `TechnicalGraph.tsx:206,238,240,734-782`).

## Design alternatives and recommended direction

**Recommended: contextual Studio plus native file-workbench integration.** Keep the canvas as the architecture task surface, retain the resource inspector and its focused workspace, and use native Explorer/editor for file-level work. Expose concise, provenance-aware source, check and plan actions from the selected resource. Collapse or contextualize controls that do not support the current task; preserve canvas space and selection/focus on transitions.

**Alternative: a dedicated full-width Terraform workspace with canvas, source and checks as peers.** This may improve source-centric workflows, but it increases navigation/state coordination and risks creating a second editor/file model. Consider only if user research demonstrates frequent cross-resource/source tasks that the contextual surface cannot support. Keep the same architecture model and guarded file boundary if pursued.

**Not recommended: replace VS Code Explorer/editor or create a separate “Terraform architecture” data model.** It duplicates native affordances, persistence and source-of-truth semantics, and conflicts with the existing architecture/projection design.

No option has been user-tested in this investigation. The recommended direction is a design constraint for later planning, not implementation authorization.

## Specification improvements before any module design

Do not author module specifications until the capability map is reviewed and approved. Prepare a capability map first with one row per user-visible capability and these fields: capability and surface; user task; source of truth; owning repository/layer; entry point; protocol/service method; read/write/side-effect class; permissions and trust boundary; persistence owner; source/projection provenance; revision/staleness behavior; sensitivity handling; output shape; failure/empty/loading states; current implementation evidence; limitations; disposition; readiness and unresolved decision.

Then define shared vocabulary and truth contracts before proposing UI changes:

- **Architecture / source:** canonical model versus existing Terraform source file versus generated draft.
- **Relationship:** editable design link versus source-inferred or service-derived dependency; show provenance and never silently merge semantics.
- **Check:** local deterministic check versus provider/schema validation versus engine plan versus deployment/apply; state the tool, target revision, scope and outcome.
- **Output:** declared expression versus computed resource attribute versus plan delta versus local-state output; preserve sensitivity and distinguish absent, unknown, redacted and empty.
- **State:** local state file versus remote backend state versus planned change versus deployed resource; document which are read, when, and by which service method.
- **Save/export:** draft apply, guarded file write and artifact export are separate actions with separate success and recovery states.

Each claim of support should have source evidence, a revision, and a confidence level. Mark proposal, implemented source, packaged baseline, and observed UI as separate maturity states. Add explicit “not supported/not read” states rather than a success-shaped empty result. Record open decisions and approval owners rather than turning a protocol method or historical roadmap item into a promised feature.

## Documentation reconciliation and follow-up

Use `HANDOFF.md` as the chronological integration record, the repository map and service artifact guide for build/source ownership, and the canonical Backend protocol for service semantics. The older `docs/cloudforge/infrastructure-studio-implementation-plan.md` and `docs/cloudforge/runner-view-design.md` are proposals, not authoritative descriptions of the current UI; annotate stale or superseded claims in a future documentation pass rather than copying them forward. The dated Studio investigation bundle is evidence to reconcile, not a specification. This audit is intentionally outside repository source and does not update those documents.

Suggested next sequence after the capability map is accepted: (1) resolve the state/template/source-truth questions with the product and service owners; (2) approve the capability map and terms; (3) select user tasks and design alternatives; (4) write scoped module specifications; (5) obtain implementation authorization; (6) implement and verify against the exact affected service/client boundaries. This sequence is advisory and does not grant authorization.

## Scope and validation limits

This work changed no repository source, configuration, state, schema, component or documentation. It did not start or modify services, run builds/tests, invoke Terraform/OpenTofu, install dependencies, or operate live infrastructure. There was no end-to-end accessibility, usability, responsive, performance or backend-ingestion test. The report's source-level conclusions and one visual observation should be treated accordingly.
