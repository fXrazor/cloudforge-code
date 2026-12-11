# Proposed Module Specification: Terraform Relationships

**Status:** Proposed specification only. The user has selected visual/forms/structured-expression authoring, optional raw Terraform source editing, and live projection of unsaved raw-editor buffers into Studio. This is desired behavior, not existing support; implementation is not authorized.

**Evidence baseline:** CloudForge Code `ac49a9d9748357bdad8669654b7a4ea1d653e42d`; Backend architecture audit revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`; Terraform/OpenTofu research dated 2026-12-02. No engine execution or end-to-end graph usability/performance testing was performed.

## 1. Purpose and user outcome

Explain how a displayed relationship was derived, what it means, what it does not mean, and which source/configuration evidence supports it. Keep graph navigation useful for understanding the architecture without pretending a visual connection is Terraform ordering, network traffic, runtime health, ownership, or a prediction of infrastructure impact.

**Primary user task:** “For the selected resource, show the configured and source-derived relationships I can substantiate, with direction, provenance, uncertainty and scope.”

## 2. Scope and boundaries

**In scope:** the existing Technical Graph as the primary relationship projection; relationship categories and evidence; source revision, stale/partial/unknown status; links between selected resources, configured values, graph diagnostics and source locations where available; navigation from relationship evidence to the corresponding form, structured expression builder or optional raw source editor; narrow explanation of configured transitive dependents where the current model supports it.

**Out of scope for this module:** a duplicate graph or architecture model; editing raw HCL or owning the structured expression builder; manual creation of Terraform dependencies from graph gestures; inferred network flows or runtime ownership not established by evidence; remote topology discovery; apply/deployment or outage/blast-radius prediction; committing layout/pins as Terraform configuration; resolving which service/repository owns durable layout or relationship identity without approval. These boundaries do not prohibit the product's separately intended form, structured-expression and raw-source authoring capabilities.

## 3. Truth and semantic contract

- **One architecture draft:** both visual and technical renderers project the same in-memory `Architecture` and semantic undo history. The technical graph is read-only for topology/configuration semantics; graph layout, lens, pins, selection, zoom, route and animation are presentation state, not Terraform and not project undo.
- **Persisted source authority:** saved Terraform/OpenTofu files remain the configuration authority. A dirty editor buffer is a separate user-owned draft; graph edges projected from it are provisional, transient evidence, not saved configuration. The graph remains a bounded, potentially incomplete projection. Terraform addresses can change when resources are renamed/moved and are not assumed to be permanent UI identities.
- **Design links versus configured dependency:** user-drawn canvas connectors are diagram intent only. Configured references, variable/resource bindings, inherited fields and source/service edges have separate origins and must remain distinguishable. Never silently reinterpret a design connector as `depends_on` or remove an actual source edge because a user rearranged the diagram.
- **Evidence-based inference only:** use only explicit configured values, reviewed field rules, and identified service/source edges. Do not create relationships from name similarity, resource type alone, proximity, layout, or a generic “common pattern.” When rules or paths are unavailable, preserve the edge as unclassified/unknown rather than upgrading it to a semantic claim.
- **Direction is not traffic:** relationship arrows indicate the specific dependency/evidence direction shown by the selected category and legend. They do not imply packets, ownership, causality beyond the identified configuration, or runtime status.
- **Expression/source editing belongs to its owning surface:** relation evidence may show a safely bounded field path or reference label and navigate to the corresponding form or structured expression builder. Optional raw editing remains available through the source/code editor. This graph module itself does not directly rewrite expressions or add dependency semantics from edge gestures.
- **Unparsed expression is not an absent relationship:** unsupported or unparsed expressions remain in source, are labeled unknown/not represented, and may be opened in the raw editor. Do not silently drop them or claim arbitrary Terraform can be parsed and round-tripped.
- **Live buffer evidence is version-bound:** supported unsaved `.tf`/`.tf.json` edits should update source-derived edges in the existing Technical Graph from a coherent in-memory snapshot. Identify the saved-disk base and every participating dirty document version separately; a disk `sourceRevision` is not a buffer identity. Provisional edges never imply a save, validation, execution, or complete input set.
- **Reconciliation preserves both drafts:** source-buffer changes and Studio form changes must not silently overwrite each other. Keep same-field conflicts visible, including the source buffer version and Studio draft revision. Source writes remain guarded and revision-bound; live projection is read/projection behavior, not a file write.

## 4. Proposed information architecture and interaction

Prefer improving the existing Technical Graph rather than adding a second relationship page. Provide:

1. A persistent legend that distinguishes Design link, configured value/reference, explicit ordering, reviewed attachment/ownership/observability rule, and unclassified source/service edge. Keep category name and direction visible at the selected edge.
2. An evidence detail for the selected edge: source class (`inherited`, `binding`, or service/source graph), field path when known, source revision/location when available, rule provenance and a plain-language meaning. Include a short boundary statement such as “configured reference only; not observed traffic.” Do not expose secret values or raw expression text.
3. Category lenses and node search that filter presentation only. Selection, focus, layout, route and pin changes must not rewrite Terraform or semantic architecture history.
4. A resource context with upstream/downstream paths and configured dependents when available. Label this “configured dependency path/impact,” not production blast radius, outage likelihood or replacement prediction.
5. Unknowns near the graph: unreviewed provider profile, unsupported field, source edge with unknown kind, cycle, truncated graph, stale source, or a reference without a resolved node. Do not hide them in a tooltip-only detail.

**User flow:** select a node or edge; inspect category and direction; expand “Evidence” to see the matching field/path and origin; follow a related resource, open its structured field/expression builder, or navigate to the source location if available; return to the same selection/lens. Selecting an edge does not create or edit it. Any user-created diagram line remains visually identified as a design link and is managed only by the existing design surface—not by this relationships module.

## 5. Required states and failure semantics

| State | Required presentation and behavior |
| --- | --- |
| Complete source-backed evidence | Show category, direction, field/path and source provenance; state the narrow conclusion supported. |
| Inherited or bound value reference | Show that a configured field references another resource/value and whether the relationship category is a reviewed rule or generic reference. |
| Explicit `depends_on` | Label as explicit ordering only; do not imply network connectivity or attachment. |
| Service/source edge without known semantics | Retain as unclassified source link; expose original bounded edge-kind evidence; do not omit it or make a stronger claim. |
| Unreviewed provider profile/field rule | Mark semantic interpretation unreviewed; preserve the generic configured reference and explain missing rule coverage. |
| Unresolved/unsupported expression | Keep the source content unmodified, mark the relationship as not represented or unresolved, identify the coverage boundary and offer source navigation; do not synthesize a target or imply the product has no raw editor. |
| Partial/truncated graph | Show that unseen nodes/edges may change the apparent path; do not describe the visible graph as complete. |
| Unsaved valid editor buffer | Update supported source-derived edges live and label them as provisional evidence from the exact dirty-buffer set and disk base. Keep configured design links and Studio presentation state separate. |
| Invalid/incomplete editor buffer | Show diagnostics for the current buffer version and retain any last-valid relationship projection with its previous identity and stale label. Do not infer edge deletion from declarations omitted by a parse failure. |
| Buffer set incoherent or stale result | Show updating/inconsistent state; discard late results and do not combine graph edges from different buffer versions as one current graph. |
| Stale saved source | Mark disk-derived edges/diagnostics stale by `sourceRevision`; do not present them as current buffer evidence. |
| Raw source or Studio field changed | Show saved revision, buffer snapshot identity and Studio draft revision as applicable; route to the owning reconciliation surface. Do not let a graph action overwrite either draft or imply source was saved. |
| Cycle | Identify the configured reference cycle and involved nodes; do not claim a runtime failure or propose automatically editing the expression. |
| No known relationship | Say no relationship was identified in the available evidence; never translate this to “no dependency” or “no network path.” |

## 6. Accessibility and responsive expectations

All graph actions require keyboard access and descriptive accessible names; node/edge selection and evidence detail need a non-spatial reading path. Category, direction, evidence origin, cycle, stale and unclassified states must be conveyed in text and not color alone. Keep focus stable when changing lenses, opening/closing evidence, following a path, or returning from a source location. Screen-reader output should summarize the selected node/edge and evidence without announcing every force-layout tick. Honor reduced motion, zoom, forced-colors and narrow-window constraints. Where the graph canvas cannot provide a reliable keyboard traversal, expose an equivalent ordered relationship list/table with the same evidence and navigation actions. Existing React Flow labels, ARIA labels and control patterns are source hooks, not verified conformance.

## 7. Performance evidence and hypotheses

**Evidence:** the reviewed Backend graph is bounded at 2,000 nodes and 10,000 edges, with separate bounds on source files and diagnostics. Studio derives a relationship snapshot, supports multiple graph layouts and includes force-layout, neighborhood, path and impact computations. Handoff records historical large-diagram work; the UI audit did not rerun those measurements. The limits are safety bounds, not performance guarantees.

**Unmeasured hypotheses:** capturing and parsing dirty multi-file buffer sets, recomputing relation evidence after each edit, force layout on dense graphs, or rendering many edge evidence controls may affect responsiveness or memory. Debouncing and keeping the last valid graph visible may help, but are not proven by this inspection. Specify and measure latency, memory, selection and keyboard traversal at approved representative sizes before implementation; do not assert a capacity or performance improvement here.

## 8. Acceptance criteria for later product review

- A user can distinguish a user-drawn design connector from a source-derived Terraform dependency without relying on color or position.
- Every shown edge has an explicit provenance class, category, direction and evidence detail; unknown semantics remain unclassified.
- Explicit `depends_on`, expression references, field bindings, inherited values and reviewed semantic rules are not conflated.
- No edge is inferred solely from proximity, labels, resource-type pairs, pattern recognition, or diagram layout.
- The graph never claims network traffic, actual ownership, runtime health, plan outcome, deployed existence, outage probability, or replacement impact from static configuration alone.
- Relationship view operations do not change resource/configuration semantics or enter project undo; any true structured edit remains outside this module and requires separate approval.
- Users can follow relationship evidence to the corresponding structured form/expression builder or optional raw editor without confusing navigation with an edit.
- The product does not impose a graph-level prohibition on editing HCL/JSON or expressions; this module does not own those editor interactions or create an independent source/draft model.
- Supported unsaved raw-source edits are reflected live in the existing graph from a coherent, versioned buffer snapshot; saving is not required for projection and is never implied by it.
- The graph remains a projection of the one Studio architecture model and existing Technical Graph, not a second persistent architecture. Non-overlapping changes may be reconciled; same-field conflicts preserve both sides until explicit resolution.
- Invalid/incomplete buffers preserve current text and diagnostics and retain only a visibly stale last-valid projection; races, mixed file versions and out-of-order responses never appear as a current graph.
- Buffer-derived relationship evidence is not Terraform validation, execution, runtime topology or a complete project-input snapshot.
- No generated relationship code, auto-added `depends_on`, or silent source normalization is introduced.
- Unsupported/unparsed source is preserved; stale/partial/unknown data is visibly qualified and cannot be mistaken for a complete negative result.
- Keyboard and screen-reader users can inspect and traverse relationships without relying on graph coordinates; focus and selection survive contextual navigation.
- Performance claims are supported by measurements on representative graph fixtures, with thresholds agreed before implementation.

## 9. Alternatives, risks, and approval checkpoints

**Preferred direction:** improve provenance, legend, evidence details and accessible list navigation inside the existing Technical Graph. It already projects the canonical model and supports lenses, path traces, diagnostics and source locations. Reflect supported unsaved source-buffer edits live as provisional, versioned relationship evidence; link fields to the shared form/expression-authoring surface and source editor, while keeping file writes in the guarded workspace/source workflow.

**Alternative A:** show only relationship summaries in the selected-resource inspector. This is simpler and compact but poor for multi-hop understanding; retain as a compact entry point, not a replacement for graph exploration.

**Alternative B:** introduce a standalone dependency graph. This risks duplicate navigation/model semantics and competes with the current technical graph. Do not pursue absent evidence that the existing renderer cannot support the distinct user task.

**Risks:** field rules can be wrong or stale; `depends_on` may be mistaken for a network link; missing edges can look like proof of absence; graph IDs may not survive rename/move; paths can be incomplete because the disk source revision omits inputs; live parsing may yield invalid or mixed snapshots; buffer races and Studio conflicts can make relationship evidence misleading; force layout can obscure deterministic direction; a “blast radius” label can overstate a reachability calculation; regex-based expression inspection can misclassify nested/unsupported syntax; and graph navigation can make source/draft changes appear saved when they are not.

**Approval gates:** (1) approve relationship vocabulary and category meanings; (2) approve evidence sources and rule-maintenance ownership; (3) decide whether the current technical graph is the only supported relationship surface; (4) decide persistence/identity for layout separately from Terraform source; (5) align relationship field navigation with the approved structured-expression and raw-source reconciliation contract; (6) authorize implementation only after this spec is accepted. No task breakdown is included.

## 10. Open decisions

- Are the existing categories (ownership, attachment, execution, reference, runtime, observability, unclassified) approved user vocabulary? What evidence standard does each category require?
- Which provider profiles/field rules are trusted, reviewed and versioned, and who maintains them?
- Should inferred and service-source edges be shown by default or behind a lens? How should unclassified links be visually prioritized?
- What stable identity, if any, is approved for persisted layout and graph presentation across Terraform address changes?
- How should unsupported `.tf` constructs, local-module edges, data sources, variables, and truncated coverage be represented when no safe target can be resolved?
- Which field/expression editing surface owns relationship changes, and what subset of expressions can it safely construct?
- How should opening a source location behave when the native editor has unsaved changes or the saved-source base is stale?
- Which identity and evidence label should the graph use for each dirty-buffer snapshot, and how should invalid text, a multi-file capture race, or an out-of-order response preserve last-valid edges?
- When raw source and Studio structured edits change the same dependency field, who owns the conflict UX, which resolution choices preserve both drafts, and how do accepted changes enter the single Studio undo history?
- What measurable graph sizes and performance/accessibility thresholds are product requirements?

## 11. Evidence and citations

- UI audit: “Product mental model and navigation,” “Technical Graph,” “Responsive design, accessibility and performance,” and “Design alternatives”: `files/terraform-workspace-ui-audit.md`.
- Backend audit: graph projection/limits and preservation: [Backend architecture audit](../research/backend-architecture-audit.md); source anchors `service/src/core/terraform_graph.rs:24-30,323-920`, `service/src/workspace.rs:1354-1420,1626-1629`.
- Configuration research: “References and dependency behavior,” “Module and file boundaries,” “Product safety constraints”: [Terraform/OpenTofu configuration research](../research/configuration-workspace-research.md).
- Canonical model distinctions: `extensions/cloudforge/studio/src/model.ts:97-129,164-211`; relationship derivation and evidence categories: `studio/src/infrastructureRelationships.ts:11-68`; reviewed rules: `studio/src/providerKnowledge.ts:7-20,37-175`.
- Graph projection and evidence: `studio/src/technicalGraph.ts:27-120,174-293,322-383,426-475`; renderer contract/accessible controls: `studio/src/TechnicalGraph.tsx:8-42,63-104,575-652`.
- Resource context distinction: `studio/src/ResourceWorkspace.tsx:24-108`; local diagnostic source/staleness: `studio/src/diagnostics.ts:16-28,46-98`; graph presentation separation: `studio/src/graphPresentation.ts` and `studio/src/App.tsx:1303-1310`.
- Dual-authoring boundaries: `studio/src/ResourceFields.tsx:201-208`; `studio/src/SchemaField.tsx:13-91`; `studio/src/ConfiguredValue.tsx:13-76`; `studio/src/terraformExpression.ts:1-105`; `studio/src/CodePanel.tsx:14-87`; `studio/src/terraformProjection.ts:190-234`. Backend refresh and guarded save: `extensions/cloudforge/src/extension.ts:1421-1461,1866-1902`; `extensions/cloudforge/src/canvas/canvasPanel.ts:650-715,984-1022`; history conflict behavior: `studio/src/historyRebase.ts:75-99,179-260`.
