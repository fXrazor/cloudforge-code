# Proposed Module Specification: Terraform Guidance

**Status:** Proposed specification only. The user has selected visual/forms/structured-expression authoring, optional raw Terraform source editing, and live projection of unsaved raw-editor buffers into Studio. This is desired behavior, not existing support; implementation is not authorized.

**Evidence baseline:** CloudForge Code `ac49a9d9748357bdad8669654b7a4ea1d653e42d`; Backend architecture audit revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`; Terraform/OpenTofu research dated 2026-12-02. Runtime, usability, performance and accessibility conformance were not tested.

## 1. Purpose and user outcome

Help users understand provider/resource choices, project readiness, diagnostics, variable and module concepts, relationship evidence, authoring options, and which version of source Studio is showing—without requiring Terraform language expertise or implying that CloudForge validated a remote API or changed saved source. Guidance is explanatory and evidence-led; users remain in control of visual/form edits, structured expression building, optional raw source editing, and any later save.

**Primary user task:** “Explain what this choice/result means in this architecture, what evidence supports it, what is unknown, and which safe next step is available.”

## 2. Scope and boundaries

**In scope:** contextual explanations for the approved capability-map areas; provider/resource purpose and schema provenance where known; clear explanations of source-vs-draft, constraint/lock/schema/package states, local-vs-engine validation, relationship categories, authoring modes, unsupported coverage and stale evidence; optional short, explicit next-step navigation to existing form, expression-builder, code-editor and source-file surfaces.

**Out of scope for this module:** owning the source editor, expression builder, code generation, auto-repair, auto-selection, automatic dependency insertion, package download/install/extraction, variable value or secret entry, module source mutation, engine execution, cloud calls, plan/apply, and any claim of an approved AI/network guidance service. Those are separate capabilities; raw editing and visual/structured authoring are an expressly intended product direction, not prohibited features. Guidance must not become a permanent surface that displaces the task canvas.

Current source contains `explainResource` and recipe-step evaluators, including declared data scope and schema provenance; an extension call site exists. This is evidence of reusable guidance logic, not proof that all proposed guidance is shipped, integrated into Studio, or product-approved. Existing provider cards, parameter tips and check text are also evidence only. The existing `ResourceWorkspace` offers Parameters and Terraform panes, and `ConfiguredValue` explains a limited set of resource/variable references. Guidance should explain when to use the form, a future structured expression builder, or the optional raw source/code editor, while accurately describing the current distinction between generated CodePanel drafts and saved Terraform files.

## 3. Evidence and language contract

Every surfaced recommendation or explanation must be traceable to a visible evidence class:

- **Source fact:** file/resource/provider metadata from either the saved-disk snapshot or an identified unsaved editor-buffer snapshot. Label which one, its revision/document versions, and coverage; do not call a buffer projection saved source.
- **Schema fact:** schema provider source/version and the applicable field/path; distinguish imported/bundled/live schema and its freshness.
- **Static/local check:** deterministic check result from the local model/catalogue. It is not Terraform validation, provider API validation, or a cloud observation.
- **Engine result:** label runtime, operation, source/input scope, and revision if actually returned; keep validation, speculative plan, state summary and deployment distinct. Never imply apply or runtime verification from a static check.
- **Curated guidance:** identify maintained source/provenance and version; do not disguise a product rule as upstream vendor advice.
- **Unknown/unsupported:** say what is unknown and why; do not convert absence of metadata into “safe,” “not used,” or “not supported by the provider.”

**Authoring choice, not a code-only requirement:** guidance may direct users to ordinary schema-backed forms, a structured expression builder for its supported grammar, or an optional raw Terraform editor. It must not force code entry as the only way to configure a supported value, nor imply that every raw expression can be represented in forms. Explain saved-disk authority, unsaved-buffer projection status, Studio draft state, editor scope and preservation limits before a source-writing action. A live Studio projection is not a saved source mutation. Guidance itself does not mutate code or generate an expression.

**No claim without evidence:** provider-purpose copy must be curated or sourced, not inferred from a Registry address; provider/schema/cache/lock/runtime identities stay distinct. “Latest” is not “compatible” or “safe.” “Sensitive” is not equivalent to absent from state or plans. A visual link is not proof of Terraform ordering or network traffic.

## 4. Proposed interaction model

Guidance appears on demand beside the object or status it explains: an information disclosure, contextual help card, or focused “Why am I seeing this?” details section within the existing resource/provider/check/relationship context. It opens with a concise answer, then “Evidence,” “What this does not establish,” and one or more user-chosen next actions. Keep the primary task surface visible; avoid an always-open assistant rail.

**Example guidance topics:** why AzureRM, AzAPI and Entra are separate provider identities; why a provider archive and schema are separate; what a provider constraint or lock result means; what a local check did not validate; why a source-derived edge is classified as a reference or unclassified; what an incomplete workspace input set means; why sensitive output data is not displayed; why a requested construct is outside coverage.

**Interaction:** (1) user opens a help affordance or selects a relevant status; (2) guidance loads from available local/verified evidence; (3) evidence, unknowns and applicable authoring choices are readable before any action; (4) an explicit navigation action moves to the relevant provider, variable, module, diagnostics, relationship, state, form, expression-builder or raw-editor surface; (5) returning restores the user's prior selection and focus where feasible. Guidance itself does not mutate architecture or source. Any later state-changing action requires its own module's approval, validation and guarded-save contract.

## 5. States and failures

| State | Required behavior |
| --- | --- |
| Available with complete evidence | Give a concise explanation, identify the evidence type/version, and show scope and limitations. |
| Partial evidence | State which metadata is absent or stale; qualify the explanation and disable conclusions that depend on it. |
| Unsupported construct or provider path | Explain the missing capability and preserve current source/draft; offer optional source navigation where appropriate, but do not imply that raw editing can make an unsupported provider/path supported or silently substitute another provider/resource. |
| Expression not understood by the structured builder | Preserve and identify the original source expression; explain that the structured view cannot edit this construct and offer optional source navigation, without claiming it is absent or invalid. |
| Code draft differs from Studio form | Explain whether the text is generated projection, unapplied local draft or saved source; link to compare/reload/resolve controls rather than implying edits are synchronized. |
| Unsaved raw buffer projected | Identify the exact editor-buffer version(s) and saved-disk base used by the explanation; label the result as an unsaved projection, not saved source, validation or execution. |
| Raw source changed or stale | Distinguish an unsaved document-version change from a changed saved-disk revision. Identify the exact source identity used by the current explanation and direct the user to compare/reconcile the relevant state; never suggest a destructive overwrite. |
| Invalid/incomplete editor text | Keep current editor text intact, show diagnostics for its exact version and explain which checks are unavailable. Retain the last valid projection only with its older version and an explicit stale label; do not interpret parse omissions as deletions or an empty configuration. |
| Buffer set incoherent or projection pending | State that multiple dirty files do not yet form a consistent snapshot, or that a newer edit is being processed. Do not present an older/out-of-order explanation as current. |
| Studio/source conflict | Identify whether the competing value came from Studio's unsaved draft, a dirty editor buffer, or saved disk. Preserve both values and route to explicit resolution; guidance must not choose a winner. |
| Stale evidence | Show the revision/version used and that the current workspace differs; offer refresh/review navigation, not a confident conclusion. |
| No guidance authored | Say “No verified guidance for this item yet” and show factual source/schema data that is available. Do not fabricate explanatory copy. |
| Loading | Retain context and expose a non-blocking progress/status cue; avoid duplicate announcements on repeated updates. |
| Retrieval/service error | Keep the error distinct from “no issues” and from a successful empty result; offer retry only where the underlying operation is read-only and supported. |
| User dismisses or navigates away | Restore focus to the originating control when possible; do not mark a workflow complete or mutate persisted state. |

## 6. Accessibility and responsive expectations

Use semantic headings, descriptive action names, keyboard-operable disclosures, visible focus, and status announcements only for meaningful completion/error/staleness transitions. Do not encode confidence, severity, compatibility, or freshness by color alone. On narrow layouts, guidance is a dismissible contextual disclosure or dialog with a labeled close action; it must not cover the resource being explained without a way to restore it. Maintain originating selection, return focus and screen-reader context after navigation. Respect zoom, forced-colors and reduced-motion preferences. These are requirements for future verification, not claims about current conformance.

## 7. Performance evidence and hypotheses

**Evidence:** `advisorRecipes.ts` declares its intended analysis scope as local/offline and names sanitized graph/schema/draft inputs; recipe steps explicitly represent passed, warning, failed, pending and blocked. `explainResource` includes schema provenance or a no-schema status. This source is not proof of latency or end-to-end UI availability.

**Unmeasured hypotheses:** static, precomputed contextual help should be cheaper and more reliable than network-backed narrative generation, but this has not been measured. Recomputing recommendations after every architecture change could add UI work; caching without source/schema revision keys could display stale advice. No latency or memory budget is established. Any future implementation must measure the exact supported scenario and bound any asynchronous work; do not claim instant/offline behavior beyond the cited source.

## 8. Acceptance criteria for later product review

- A user can tell whether guidance is a source fact, schema fact, local check, engine result, curated advice, or unknown.
- Every conclusion shows enough provenance to identify its source/version/revision and the exact boundary of what was checked; stale or incomplete evidence is visibly qualified.
- Local checks are never described as Terraform validation, cloud/provider validation, deployed state, cost certainty, or execution success.
- Guidance uses the provider/package distinctions in the approved capability map and never conflates an archive, schema, resource type, module, template, policy recipe, or AI provider.
- Guidance makes visual forms, the structured expression builder and optional raw Terraform editing discoverable as complementary choices; it does not prescribe raw code as a requirement for supported configuration.
- Explanations distinguish generated CodePanel text, unapplied code draft, each native editor-buffer version, on-disk source revision, last-valid buffer projection and Studio draft state.
- Guidance about live projection identifies its exact buffer set and saved-disk base; stale, invalid or incoherent snapshots cannot be presented as current evidence.
- The proposed live buffer bridge does not change disk, execute HCL, validate a plan, or imply that unsupported syntax round-trips through Studio.
- Unsupported constructs remain untouched and produce a clear explanation; this module does not generate code, auto-fix, or automatically mutate source.
- Guidance about expressions does not claim that regex-based reference inspection is a complete Terraform parser or that arbitrary HCL round-trips through Studio.
- No recommendation automatically downloads, installs, selects a provider, changes a variable, inserts a dependency, starts an engine, or contacts a cloud service.
- Navigation is optional and returns users to their prior context; dismissing guidance does not lose an unsaved in-memory draft.
- Keyboard, screen-reader, focus-return, zoom, narrow-window, forced-colors and live-announcement behavior is validated before implementation approval.

## 9. Alternatives, risks, and approval checkpoints

**Preferred direction:** on-demand evidence cards integrated into current resource/provider/diagnostic/relationship contexts and the existing `ResourceWorkspace`. Explain forms, structured expressions and optional raw editing as parallel authoring modes; identify whether advice is based on saved source or a live unsaved-buffer projection, using exact version provenance rather than a generic “current” label.

**Alternative A:** a step-by-step guided wizard. It can reduce first-run ambiguity but prescribes a linear process across distinct capabilities and can imply that all steps are available or required. Consider only for a user task with a validated sequence and clear exit/skip behavior.

**Alternative B:** a dedicated documentation/help page. It is easier to curate but separates explanations from the source/schema/version context that makes them accurate. A small reference index can complement contextual guidance, not replace it.

**Alternative C:** conversational generation. It may handle open-ended questions but introduces model provenance, data handling, availability, consistency and permission decisions not established by this task. Not selected or specified.

**Risks:** generic copy can sound authoritative while schema or runtime evidence is missing; stale guidance can cause unsafe choices; “passed” can be misread as deployed/safe; generated code may be mistaken for exact source; users may confuse unsaved buffer projection with saved disk or Terraform validation; multi-file buffer races and partial parses may make advice inconsistent; expression explanations may overstate what regex inspection understands; excessive hints can compete with canvas work.

**Approval gates:** (1) approve evidence hierarchy and allowed data sources; (2) approve curated-content ownership, versioning and provider-purpose wording; (3) align guidance with the proposed live-buffer contract, including exact version provenance, invalid-buffer fallback and conflict ownership; (4) decide whether any generated/conversational guidance is in scope and its data boundary; (5) approve this module separately; (6) provide explicit implementation authorization. No implementation tasks are proposed here.

## 10. Open decisions

- Which existing guidance source is product-supported and maintained: local recipes, provider knowledge, inline copy, documentation, or a bounded combination?
- Who owns provider-purpose descriptions and how are conflicts with Registry/vendor metadata shown?
- Is guidance strictly offline/local, or may any future option access network/AI services? What consent, data boundary and freshness contract applies?
- Which recommendation actions are navigation-only, and which would need a separate explicit confirmation because they change state?
- What saved-source revision and editor-buffer snapshot identity cause an explanation to be considered stale, and how should uncertainty be worded?
- When a dirty buffer is invalid or a set of dirty files is incoherent, which last-valid evidence may guidance retain, and how is its age/version exposed?
- How should guidance explain the difference between CodePanel's generated projection and the exact native Terraform source document?
- Which expression constructs are supported by the structured builder, and when should guidance offer source editing versus explicitly report that a construct is not represented?
- Which surface owns dirty-buffer status, same-field conflict resolution and stale-source recovery, and how does guidance route without implying resolution?

## 11. Evidence and citations

- UI audit: “Reusable UI components and conventions,” “Providers, variables, modules and templates,” “Diagnostics, plans, outputs and state,” “Responsive design, accessibility and performance”: `files/terraform-workspace-ui-audit.md`.
- Package-selection investigation: provider/package taxonomy, Entra ID distinction and UX findings: `files/terraform-provider-package-selection-investigation.md`.
- Backend audit: “Capability map and disposition,” “Data ownership and flow,” “Preservation and lossless boundaries”: [Backend architecture audit](../research/backend-architecture-audit.md).
- Configuration research: “Provider schemas and dependency selection,” “References and dependency behavior,” “State, plans, outputs, and trust,” “Product safety constraints”: [Terraform/OpenTofu configuration research](../research/configuration-workspace-research.md).
- Current guidance source: `extensions/cloudforge/src/canvas/advisorRecipes.ts:21-69,71-87,114-208,219-364`; call site `extensions/cloudforge/src/extension.ts:71,2256`; current local-check boundary `extensions/cloudforge/studio/src/ResourceWorkspace.tsx:79,105-109`; diagnostic source/staleness `studio/src/diagnostics.ts:16-28,46-47`.
- Dual-authoring evidence: `extensions/cloudforge/studio/src/ResourceWorkspace.tsx:24-113`; `ResourceFields.tsx:201-208`; `SchemaField.tsx:13-91`; `ConfiguredValue.tsx:13-76`; `CodePanel.tsx:14-87`; `terraformProjection.ts:190-234`; source refresh `extensions/cloudforge/src/extension.ts:1866-1902`; history rebase `studio/src/historyRebase.ts:75-99,179-260`.
- Provider selection and source facts: `extensions/cloudforge/src/providers/model.ts:152-205,291-318`; `extensions/cloudforge/studio/src/ResourceCatalogue.tsx:32-119`; `studio/src/catalogue.ts:26-125`; `studio/src/providerCatalogue.ts:7-35`.
