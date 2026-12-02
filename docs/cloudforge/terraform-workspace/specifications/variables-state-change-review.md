# Proposed module specifications: Variables, State & Outputs, Change Review

**Status:** Draft for product/architecture approval; not implementation authorization.<br>
**Prepared:** 2026-12-02<br>
**Scope:** Three separately identifiable modules within the approved Terraform/OpenTofu configuration-workspace capability map. This document contains no implementation plan, source edits, API/schema contract, migration, or runtime operation.

## Shared context and constraints

The target is a structured workspace for Terraform/OpenTofu configurations, not a replacement for the native file editor or an alternate infrastructure model. Preserve the existing canonical architecture model for design state and Terraform source files as configuration authority. The UI audit recommends contextual Studio surfaces with native Explorer/editor integration; it warns against conflating design links with Terraform dependencies, local checks with engine results, output declarations with state outputs, and local state with remote state.

### Evidence used

- **Backend audit:** `0-terraform-backend-architecture-audit.md`, reviewed backend revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`. It reports a derived, bounded graph; top-level `.tf`/`.tf.json` source revision coverage; no dedicated typed variable-value persistence/selection API; declared/default variable projections distinct from resolved inputs; sanitized local state/output summaries; no output values returned in state summaries; and a Stage 13 capture/run protocol that is specified but not implemented in the reviewed service.
- **UI audit:** `0-terraform-workspace-ui-audit.md`, reviewed UI revision `ac49a9d9748357bdad8669654b7a4ea1d653e42d`. It reports an existing architecture canvas, focused resource workspace, generated code panel, native editor/Explorer, local checks, sanitized plan projection, declared HCL outputs, and local state view. Remote state is explicitly not read in the inspected desktop path; the backend protocol capability was not in the inspected Electron broker allowlist. The audit was source-level plus one unverified-build visual observation, not runtime/usability validation.
- **Official documentation research:** `terraform-opentofu-configuration-workspace-research.md`, fetched 2026-12-02 from current Terraform documentation (source tag shown as `v1.17.x`) and OpenTofu docs (`v1.13`). Treat these as documentation applicability indicators, not verified installed CLI versions.

**Known completeness gap:** the backend audit says the source revision omits `.tfvars`, `.terraform.lock.hcl`, recursively referenced local modules, and other plan-affecting inputs. It recommends a separate complete captured-input identity for plan/run decisions. Neither audit establishes a complete runtime input inventory or verifies Terraform/OpenTofu behavior by executing either CLI.

### Global product boundaries

1. **Runtime-specific behavior is explicit.** Never combine Terraform and OpenTofu into one precedence or feature policy. Show runtime/version provenance; if missing, label behavior or effective values unknown.
2. **Both guided and source editing.** Support guided forms/canvas interactions and a guided expression builder for bounded, known constructs, plus optional raw Terraform source editing where relevant. These are two editing surfaces over the same source-backed project, not competing configuration authorities. No raw JSON, shell, or CLI-argument editor is in scope.
3. **No semantic success-shaped fallbacks.** Distinguish empty, absent, redacted, stale, unavailable, unsupported, and unknown.
4. **No runtime execution or direct state editing in scope.** These specifications do not authorize plan/validate/apply commands, remote state reads, refreshes, state edits, state mutations, or infrastructure changes. Change Review may display existing sanitized evidence only.
5. **Do not overstate safety.** `sensitive` hides ordinary output but does not remove a value from state/plan. A plan or output JSON can contain sensitive data. “Read-only preview” does not mean “no remote reads.”
6. **Preserve authority and provenance.** The visual architecture graph is a projection; source-inferred and explicit Terraform dependencies retain their own evidence. Raw source remains the authority for Terraform syntax; the structured Studio view is reconciled live from the current in-memory editor buffer when supported source parses and maps safely. This projection does not wait for a save or manual refresh and does not imply the disk file changed. Unknown source constructs remain untouched/opaque; if safe preservation cannot be demonstrated, do not overwrite or silently rewrite them.
7. **Buffer, disk, last-valid projection, and runtime evidence are separate.** A valid unsaved buffer can drive the live Studio projection while remaining unsaved. Invalid/incomplete text stays visible in the buffer and diagnostics; retain and label the last-valid projection rather than treating partial parse as current. Disk changes that diverge from an unsaved buffer create a conflict and preserve both. Local checks, engine validation, and plan results must identify the exact source snapshot they evaluated; buffer edits make evidence stale unless it was explicitly produced for that exact buffer and complete input set. No save or runtime operation is implied.

### Shared vocabulary

| Term | Meaning in these specifications |
|---|---|
| Declared input | A root or child-module `variable` declaration and its type/default/sensitivity metadata. It is not necessarily the value used by an operation. |
| Supplied value | A value from a profile, variable file, environment, CLI, or remote workspace context. Its origin and precedence matter. |
| Effective value | The winning value only when the runtime, root module, and all relevant value sources are known and captured. Otherwise unknown. |
| Declared output | An HCL `output` block expression; not necessarily a computed result. |
| State output | A root output value represented in a state snapshot. It can be sensitive and stale; current desktop evidence exposes only names/sensitivity in the state summary. |
| Plan output change | Sanitized output-change metadata from an existing plan preview. Not a current state output or a deployment result. |
| Source revision | Existing focused-edit freshness token for the source set it covers. It is not a complete plan-input identity. |
| Complete input identity | A proposed conceptual freshness boundary covering all relevant inputs (for example source, selected variable sources, runtime/provider selections, modules and target context); details are unresolved and not specified as a contract here. |
| Guided expression | An expression assembled through a constrained visual/form builder using constructs supported in the selected syntactic context; its result may remain unknown until runtime. |
| Editor buffer | Current in-memory Terraform/OpenTofu source text, which may contain unsaved valid or invalid edits and has a content identity distinct from disk. |
| Disk snapshot | Persisted configuration source. It may lag a valid editor buffer or have changed independently while that buffer is open. |
| Last-valid projection | Most recent Studio projection that was successfully parsed/mapped, tagged with whether it came from the editor buffer or disk and which content identity it represents. |
| Raw source draft | Optional user-authored configuration text. Supported valid buffer content is projected live; invalid or unmappable content remains in the buffer and cannot replace the last-valid projection. |
| Source/draft conflict | Disk changed independently of the unsaved editor buffer or Studio changes, so both versions must be preserved and explicitly reconciled; never resolve by last-write-wins. |
| Validation/plan evidence | A local check, engine validation, or plan result tied to the exact source snapshot and available input identity it evaluated; it is not automatically current for another snapshot. |

## Module A — Variables

**Purpose:** Let users inspect declarations and value provenance, prepare reusable literal value profiles, and edit supported variable-related source through guided forms/expression building or an optional raw source editor—without pretending the application can resolve inputs it cannot observe.

### User context and job

Users need to understand which inputs a root module or child module accepts, which have defaults, what a selected execution context would supply, and why two sources may disagree. Users may save reusable value sets for named contexts (for example, environments), but should not mistake a profile for an active runtime value source until an approved execution/export path says how it is consumed.

### Current evidence and capability boundary

- Backend `readResourceValues` projects variable declarations/default expressions; the audit says this is not a resolved-value API. No dedicated typed variable-value persistence/selection API was found in the reviewed revision.
- The source revision omits `.tfvars` and other plan inputs; portable export excludes tfvars.
- UI audit found variable context in the focused resource workspace but recommended verifying project-level declarations, defaults, references, required-value state, and secret treatment.
- Terraform docs define a precedence order including CLI/HCP variables, lexical `*.auto.tfvars`, fixed tfvars files, environment, then defaults. HCP/CLI collision details are not fully specified on the fetched page.
- OpenTofu docs define a different order: environment, `terraform.tfvars`, `terraform.tfvars.json`, lexical auto files, then CLI flags in order. The current docs say later map/object values override earlier ones rather than merge; this changed from earlier OpenTofu versions.
- In both runtimes, values in root variable files do not directly supply child-module variables; the parent module passes child inputs.

### Proposed experience and requirements

1. Present a **Declarations** view for root inputs and, separately, child-module inputs. Show name, type, description, required/default status, nullability if known, sensitivity/ephemeral annotations if supported by the selected runtime, and source location where available.
2. Present a **Values & sources** view that distinguishes observed sources from sources not observable to this workspace. For each value, show source label, runtime-specific precedence rank, and whether it is winning, shadowed, unavailable, or unknown. Do not silently flatten source values into one field.
3. Offer guided typed literal entry for profiles and other literal-value contexts only when the declared type and supported control are known. Do not accept expressions in a value profile as if they were resolved literals.
4. Offer a **guided canvas/form expression builder** in source contexts that allow expressions. It may compose supported literals, variable/local/resource/data/module-output references, operators, conditionals, and selected functions where the target expression position permits them. Preserve the syntactic context and type constraints. A builder-produced expression is source syntax, not a promise of a statically resolved value. Canvas connectors remain design-only unless the user explicitly binds them to a supported source reference.
5. Permit optional **raw configuration-source editing** for relevant variable declarations and source assignments. Reconcile the current in-memory buffer into the Studio projection as supported edits arrive; do not wait for disk save or manual refresh, and do not write source merely to synchronize the view. Do not make a separate editable variable model canonical. Raw editing is not constrained to the builder's vocabulary, but unsupported syntax stays opaque and must not be normalized away. `.tofu` / `.tofu.json` support must be explicitly established for the selected OpenTofu runtime; the reviewed backend source revision only covered `.tf` / `.tf.json`.
6. Permit invalid/incomplete raw text in the editor buffer. Keep the text and show buffer-level syntax diagnostics. Do not consume partial parse output as valid Studio state; retain the last-valid projection with its source identity and show that it is behind the current buffer. Whether invalid buffers may be saved to disk is unresolved and requires an approval checkpoint.
7. Offer named **Profiles** as application-level collections of typed root-input literals. A profile is a saved preset, not automatically a `.tfvars` file, CLI option, HCP workspace value, environment variable, or deployment selection. Until a separately approved integration defines consumption, label it “saved profile—not applied.”
8. Keep profile overlays deterministic and visible. Selecting a profile must not mutate source values or another profile; when multiple profiles are combined, show the selected composition order and collisions before it is treated as a candidate value set. Whether profile composition is supported at all remains an approval question.
9. Preserve child-module boundaries: child input values are shown as module-call assignments or unknown, not as root variable-file entries.
10. Unsupported/unknown declarations remain inspectable as source-linked opaque items and are never silently dropped or converted.
11. When disk changes outside the current editor buffer or guided edit, preserve both snapshots and enter a conflict state. Continue to identify the in-memory projection's source if it remains valid, but mark it divergent from disk. Require explicit comparison/resolution before overwriting; do not use last-write-wins or claim a clean reconciliation.

### Expression and reconciliation semantics

Terraform and OpenTofu expressions can include literals, named-value references, operators, conditionals, built-in functions, collection transformations such as `for`, and other language constructs ([Terraform expressions](https://developer.hashicorp.com/terraform/language/expressions), [OpenTofu expressions](https://opentofu.org/docs/language/expressions/)). The legal constructs depend on the expression position; the general expression overview is not a guarantee that every construct is legal in a variable default, module argument, or other target context. OpenTofu's current docs additionally describe provider-defined functions; do not assume Terraform supports the same provider-defined-function behavior for the selected version.

The expression builder should be deliberately bounded by target context and known type/schema information. It must preserve resource/data/module references and distinguish expressions from constants ([Terraform references](https://developer.hashicorp.com/terraform/language/expressions/references), [OpenTofu references](https://opentofu.org/docs/language/expressions/references/)). A reference can create an implicit dependency edge. `depends_on` is for hidden dependencies, takes references rather than arbitrary expressions, and both vendors recommend it as a last resort because it can make plans more conservative ([Terraform `depends_on`](https://developer.hashicorp.com/terraform/language/meta-arguments/depends_on), [OpenTofu `depends_on`](https://opentofu.org/docs/language/meta-arguments/depends_on/)). The editor must not synthesize `depends_on` from visual order or insert it merely to force a desired graph.

Expression evaluation is not required for safe editing. If an expression depends on unknown input values, provider-computed attributes, state, or an unsupported function/construct, show the expression/source reference and mark its value unknown or unsupported. Both runtimes document sensitive-value redaction and propagation from sensitive inputs to dependent expressions; masking is distinct from non-persistence ([Terraform sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data), [OpenTofu variable sensitivity](https://opentofu.org/docs/language/values/variables/), [OpenTofu output values](https://opentofu.org/docs/language/values/outputs/), [OpenTofu state sensitivity](https://opentofu.org/docs/language/state/sensitive-data/)). Mask values in previews and diagnostics, but do not claim the value is absent from state/plan. Invalid raw text remains a draft and cannot be represented as a valid expression graph.

The existing canvas may provide a contextual entry point into the builder for a selected resource/property, but a drawn connection is not automatically an expression reference. Only an explicit, source-reconciled binding can be represented as a Terraform/OpenTofu reference; otherwise keep the design relationship visually separate.

### Variable precedence matrix (documented order; runtime-specific)

| Priority, highest first | Terraform CLI/current docs | OpenTofu CLI/current docs |
|---:|---|---|
| 1 | CLI `-var` / `-var-file`; HCP Terraform variables are also described at this tier, but collision details between them and CLI flags are not fully specified | CLI `-var` / `-var-file`, with later command-line options winning |
| 2 | `*.auto.tfvars` / `*.auto.tfvars.json`, lexical order | `*.auto.tfvars` / `*.auto.tfvars.json`, lexical order |
| 3 | `terraform.tfvars.json` | `terraform.tfvars.json` |
| 4 | `terraform.tfvars` | `terraform.tfvars` |
| 5 | `TF_VAR_*` environment variables | — |
| 6 | Variable block default | — |
| 7 | — | `TF_VAR_*` environment variables |

This table follows vendor docs: Terraform auto files are below CLI/HCP and above fixed variable files; OpenTofu sources are listed from lowest to highest. Do not infer HCP/TACOS precedence for OpenTofu or remote contexts from the CLI pages. Source availability and current applicability must be verified for the target runtime/version.

### Live-buffer and effective-value semantics

The precedence table describes values an operation actually receives under its runtime/execution context; an unsaved editor buffer is not another Terraform/OpenTofu precedence tier. A live buffer edit to a variable declaration or expression can immediately update the Studio source projection, but it does not change the persisted file or prove the effective value supplied to an operation. An unsaved `.tfvars` buffer, if that file type is in scope, is a candidate value source only; do not count it as active input until it is saved and selected by a later execution context. Similarly, an unsaved profile remains a profile draft, not a CLI, environment, HCP/TACOS, or `tfvars` value.

Show the editor-buffer value/proposal separately from disk-derived values, profile values, environment/CLI inputs, and remote workspace values. If higher-priority or external sources cannot be observed, keep the effective value unknown even when the current buffer parses. Any displayed precedence winner must be explicitly scoped to the saved execution inputs/context, not the unsaved buffer.

### UX states

| State | Required user-facing behavior |
|---|---|
| Loading declarations | Identify the selected module/runtime scope; do not show empty as “no variables” until the read succeeds. |
| No declarations | Say none were found in the inspected module and state source scope. |
| Required, no default | Mark as required; do not imply a plan/run can proceed. |
| Default only | Label as declared default, not confirmed effective value. |
| One observed source | Show source and precedence; effective only if all higher-priority sources are known absent. |
| Conflicting values | Show winner and shadowed candidates using the selected runtime's order; highlight lexical ordering of auto files. |
| Incomplete execution context | Display effective value as unknown and list missing source categories (such as environment or remote workspace variables) without exposing secret contents. |
| Sensitive | Mask by default; avoid copying into logs/history/telemetry; clearly say masking does not prove absence from state/plan. |
| Ephemeral/write-only construct | Show capability only when exact runtime and provider support is known; otherwise mark unsupported/unknown, not “secure.” |
| Unsupported source/type | No typed coercion or structured overwrite; preserve and identify source. Raw source editing remains a separate explicit surface, not an automatic fallback. |
| Guided expression | Show constructed expression and target context; label result unknown unless statically and safely established. |
| Raw editor valid | Reconcile source-backed declarations/references into Studio and show which constructs remain opaque. |
| Raw editor valid, unsaved | Update Studio from the buffer before save/manual refresh; identify the projection as unsaved and leave disk values unchanged. |
| Raw editor invalid/incomplete | Keep buffer text, show syntax errors, retain the last-valid projection with its source (buffer or disk) and mark it stale relative to current buffer; do not silently discard text or project partial semantics. |
| Source/draft conflict | Preserve both disk and buffer versions, show conflict locations and block overwrite until explicit resolution. |
| Unsaved value input | Label as a proposed buffer/profile value, not as the effective runtime value or a precedence winner. |
| Unsupported expression construct | Preserve original source, mark unsupported/opaque and do not infer a resolved value or dependency. |
| Profile saved/not consumed | Show saved status and explicit non-execution semantics. |
| Stale | Identify changed source/profile/context provenance; invalidate effective-value claims that relied on old evidence. |

### Alternatives considered

- **App-level profiles (proposed default):** reusable typed values remain separate from project source. Lowest coupling, but profiles are not automatically consumable by CLI/TACOS.
- **Generated variable files:** familiar runtime integration, but requires a separate decision on file naming, precedence, secret handling, export, and write ownership. `*.auto.tfvars` has particularly high override power, and tfvars is excluded from current portable export. Not selected here.
- **Direct CLI/environment/TACOS binding:** supports real execution context, but exceeds current evidence and requires credential/permission and provenance design. Not selected here.
- **No profile management:** safest if there is no approved persistence owner; retain declaration/source inspection only. Keep as a viable first-scope alternative.
- **Guided builder only:** simpler and easier to validate, but excludes valid Terraform constructs and forces users back to the native editor for advanced cases; not sufficient if raw source editing is an approved product requirement.
- **Raw editor as source authority with Studio reconciliation (proposed):** permits users to author runtime syntax outside the builder's vocabulary while keeping Studio as a derived view. Parser coverage can remain incomplete; this increases conflict, preservation, and accessibility requirements, and unknown constructs must remain opaque.

### Acceptance criteria (observable and measurable)

- For each supported runtime, the displayed precedence sequence matches that runtime's cited documentation, including lexical auto-file ordering; the UI must not reuse one runtime's ordering for the other.
- For a value with a known default and no higher-priority sources, label it “default,” not “effective,” unless the system can establish that higher-priority sources are absent in the active context.
- For every collision among observable sources, identify the winning source and at least one shadowed source; for an unobservable higher-priority source, effective value is unknown.
- Every profile literal is entered through a declared-type-aware control; no profile value is reinterpreted as an expression.
- Every guided expression is constrained to its target syntax context; for any unsupported construct or unobservable dependency, the UI reports unknown/unsupported rather than fabricating a value or edge.
- A canvas relationship alone never changes source or runtime dependency semantics; only an explicit supported binding creates an expression reference.
- Every valid, supported raw-source edit reconciles to a Studio projection tied to that source revision; if parsing/mapping is incomplete, the projection is visibly stale/partial and never claimed current.
- A valid supported editor-buffer change updates the Studio projection before any save or manual refresh and does not change disk contents solely to synchronize the projection.
- Raw editor drafts preserve invalid interim text without overwriting the last-valid Studio projection; the projection's buffer/disk origin is shown and marked behind the invalid buffer.
- Unsaved `.tfvars`/profile values are never presented as runtime-effective or precedence-winning; an effective value remains unknown if active higher-priority or external sources are unobserved.
- A disk change concurrent with an unsaved editor buffer preserves both versions and never resolves silently.
- Root and child-module input scopes are visibly distinct, and no child input is represented as being supplied directly by root `.tfvars`.
- A profile can be saved/selected without altering Terraform source, and its “not applied” status remains visible until an approved consumption mechanism exists.
- Sensitive values are masked in default UI surfaces and excluded from ordinary diagnostic/telemetry content; attempting to reveal one requires a separately approved access model.

### Risk, security, and performance

Primary risks are false confidence about effective values, secret exposure, accidental override through high-precedence sources, divergence between Terraform/OpenTofu behavior, and corruption/loss during reconciliation. The value resolver must be conservative and provenance-based. Parsing many environment/workspace sources may be impossible in a given execution context; that is an unknown state, not an empty source. A valid in-memory buffer can inform Studio without becoming the disk or execution input. Raw source may contain plaintext secrets: the editor is an intentional user-visible source surface, but secret-bearing text must not leak into logs, telemetry, diagnostics, or review summaries. Keep per-module lists and parser work bounded; avoid recomputing whole project projections after a single typed edit. Do not persist secret literals in profile history unless product/security owners explicitly approve storage, encryption, access, and retention.

### Dependencies and ownership questions

- Depends on **workspace** for selected root/module, runtime identity and project context.
- Depends on **source-safety** for declarations, locations, raw draft/source reconciliation, invalid text preservation, conflict detection, and supported preservation guarantees.
- Depends on **package-management / modules-providers** for provider/module/runtime provenance where feature support matters.
- Depends on **guidance** for explaining precedence and unresolved contexts.
- Proposed profile persistence owner is undecided: architecture/project metadata, user-level application storage, or no persistence. Do not assume it belongs in Terraform source or backend service.
- Must resolve whether profiles can be layered, whether secret values are ever persistable, whether profiles are portable/exportable, what execution contexts are in initial scope, which expression contexts the guided builder supports, and whether invalid raw drafts can be saved to disk.

### Approval checkpoint

Approve (a) profile as app-only vs no profiles, (b) profile persistence owner and secret policy, (c) supported value types and bounded expression contexts, (d) optional raw editor placement and reconciliation behavior, (e) invalid-draft save policy and conflict-resolution boundary, (f) whether any source-resolution context is in scope, and (g) runtime/version targets. Until approved, profiles remain proposed and non-executable; raw editing remains optional product scope, not implementation authorization.

## Module B — State & Outputs

**Purpose:** Let users inspect and edit output declarations through guided expression building or optional raw configuration-source editing, while viewing sanitized plan output changes and available local-state summaries as distinct, read-only evidence with explicit freshness and sensitivity limits.

### User context and job

Users want to know what a configuration declares as outputs and what currently known state/plan evidence says. They need to distinguish a declared expression from a computed value or state snapshot. They must not be led to believe that an unavailable remote backend is empty, that a local summary is live, or that a plan projection proves infrastructure was changed.

### Current evidence and capability boundary

- Backend audit: resource values are redacted; state summary reveals output names/sensitivity and structural information, not output values. Remote pulls in service scope are explicit and credential-bound, but this desktop path was not established.
- UI audit: output declarations are HCL expressions; plan output changes are sanitized and retain change/sensitivity metadata; state outputs are names/sensitivity flags from local state. UI labels local state and explains remote state is not read. The backend protocol mentions remote state, but it was not in the inspected Electron allowlist.
- UI audit: `runEnginePlan` is a read-only preview, not a retained/locked deployment plan or apply; current inspected packaged integration predates Stage 13 runtime support. This specification does not authorize running it.
- Official vendor docs: sensitive values can remain in state/plans; JSON/raw inspection may reveal them. Ephemeral outputs/values vary by runtime version and are not universally interchangeable.

### Proposed experience and requirements

1. Keep three separately labeled surfaces:
   - **Declared outputs:** source expression, description, sensitivity and source location; do not display the expression as its evaluated value. Support a guided expression builder in valid output-expression contexts and optional raw source editing with backend reconciliation. `.tofu` / `.tofu.json` editing is supported only if the selected OpenTofu runtime and source-reconciliation path explicitly support those extensions.
   - **Plan output changes:** sanitized metadata from an existing preview, bound to its recorded source/input identity and timestamp if available.
   - **State outputs:** existing sanitized state-summary metadata, with local/remote source label and snapshot provenance when available.
2. The guided canvas/form expression builder may combine supported literals, variable/local/resource/data/module-output references and selected functions where the output expression context allows them. Canvas links remain design relationships unless explicitly bound to a source reference. A computed or unresolved expression remains an expression; do not claim a concrete output value merely because the source parses.
3. Optional raw source editing projects supported, valid in-memory buffer changes into Studio live, before save or manual refresh. Identify the projection as buffer-backed and unsaved; do not write source solely to synchronize the view. Invalid or unmappable text remains in the buffer with diagnostics; do not use partial parse output as current declarations or silently discard the last-valid projection, whose buffer/disk origin and content identity remain visible. A disk change that conflicts with the buffer must preserve both versions and block overwrite pending explicit resolution.
4. Do not surface literal state or plan output values in the default interface. Existing audit evidence shows a deliberate values-not-returned boundary. Any future value-reveal feature is out of this scope and requires separate security approval.
5. State is view-only in this module. Do not edit state, outputs stored in state, backend metadata, or plan artifacts. Editing an HCL output declaration changes configuration source only and is not a state operation.
6. Display freshness as separate dimensions:
   - **Buffer/disk identity:** whether the Studio declaration projection represents the current in-memory buffer or persisted disk source, and whether those snapshots diverge.
   - **Source revision:** whether source used by a plan/state projection still matches the revision that evidence names; a matching buffer projection does not make old evidence current.
   - **Input completeness:** whether the projection covers variable files, lockfile, local modules, runtime/provider identity, and target context.
   - **State/plan age:** when the evidence was captured, only if a trustworthy timestamp is supplied.
   - **Remote freshness:** unknown unless a verified supported remote source and fetch timestamp are present. Do not imply freshness from a UI read time.
7. Since current source revision omits important plan-affecting inputs, a source-revision match alone must not produce “current” or “fresh plan” status. Use “source matches; input completeness unknown/incomplete” until a complete input identity is established.
8. Do not add state pull, refresh, import/export, repair, unlock, write, or remote backend operations to this module. Do not trigger plans or infrastructure execution. It displays evidence already made available by approved existing operations only.
9. Distinguish “no outputs declared,” “state has no output metadata,” “state unavailable/not read,” “remote state unsupported in this surface,” “redacted,” and “read failed.”
10. Keep sensitivity flags attached to declaration, plan and state projections. A masked value is not proof the underlying artifact contains no secret.

### UX states

| State | Required user-facing behavior |
|---|---|
| Declared output | Show expression as source-backed declaration; do not present as a computed value. |
| State summary available | Identify local state source and snapshot time only if authoritative metadata exists; show names/sensitivity only under current capability. |
| Remote state not supported/read | Say exactly that it was not read; never show empty, not deployed, or in sync. |
| Plan output changes available | Mark as plan-preview evidence, show age/revision/input completeness, and state that no apply occurred. |
| Source changed since evidence/projection | Mark plan/state evidence stale when its source identity differs from the current buffer/disk. Mark a declaration projection stale only if it has not reconciled the current valid buffer. |
| Inputs incomplete | State that source revision is not a complete input identity; do not label plan current. |
| Timestamp unavailable | Show freshness unknown; do not substitute the time the UI opened. |
| Sensitive/redacted | Display redaction and sensitivity provenance; provide no raw/JSON reveal path. |
| Ephemeral output/value | Mark as runtime-specific and potentially absent from saved state/plan; do not infer a stored value. |
| Guided output expression | Show the expression and references; label its concrete value unknown unless safely established by existing evidence. |
| Valid unsaved output-source buffer | Update declared-output projection live, label it unsaved and buffer-backed, and leave disk and state/plan evidence unchanged. |
| Invalid output-source buffer | Retain buffer text and diagnostics; declared-output projection remains based on the last-valid buffer/disk snapshot and is marked behind current text. |
| Output source conflict | Show both the unsaved buffer and changed disk source; block overwrite until explicit resolution. |
| Stale plan/state evidence | Show the evidence's source identity separately from the current buffer/disk identity; unsaved edits do not update or validate the evidence. |
| Unsupported output syntax | Preserve source, mark opaque/unsupported and do not infer output value or dependency. |
| Empty/absent | Specify whether there are no declarations, no state output metadata, or no projection. |
| Error/unsupported format | Preserve error origin and scope; do not collapse into “no outputs.” |

### Alternatives considered

- **Metadata-only unified panel (proposed):** one contextual panel with three labeled tabs/sections, no raw values. Best fit with existing UI and service redaction.
- **Separate State and Outputs navigation destinations:** may improve clarity but risks scattering related evidence and duplicating state vocabulary.
- **Expose raw state/plan output values:** rejected for this scope because artifacts may contain sensitive values and the existing backend deliberately avoids returning them. Would require a separate threat model and explicit approval.
- **Fetch remote state in the desktop:** not proposed; the inspected broker does not expose it and remote access crosses permission, service, and credential boundaries.
- **Guided expression builder plus optional raw source editor (proposed):** permits bounded visual construction for common cases and raw authoring beyond the builder's vocabulary, while keeping state evidence read-only. Parser coverage may remain incomplete, raising reconciliation and draft-conflict requirements.
- **Guided expression builder only:** simpler but excludes valid constructs that the builder does not model and fails the clarified requirement for optional raw source editing.

### Acceptance criteria (observable and measurable)

- Every output datum is labeled as declaration, plan change, or state summary; no value is shown in the wrong category.
- The default panel returns/displays no literal output values from state or plan evidence, including for outputs marked sensitive.
- Remote state unavailable/not read is distinguishable from empty state in all rendered states.
- A plan is never labeled current solely because the covered source revision matches if tfvars, lockfile, local modules, runtime/provider, or target completeness is unverified.
- When a trusted plan/state timestamp is missing, freshness is explicitly unknown; UI-open time is not used as a substitute.
- Plan preview status always makes clear that it is not apply/deployment success.
- Every output expression edit is either represented by the guided builder in a supported context or retained as raw source; unsupported syntax is not rewritten or silently lost.
- Every valid, supported raw output-source edit is reflected in the Studio declaration projection at the matching source revision; unsupported parsing/mapping remains explicitly opaque.
- A valid supported output-source buffer edit updates the Studio declaration projection before save/manual refresh and does not change disk, state, or plan evidence.
- Invalid interim output-source text is retained with diagnostics while declarations/projections remain tied to and explicitly behind the last-valid buffer/disk snapshot; conflicting disk and editor buffers are never overwritten silently.
- Plan/state evidence remains tied to the exact source identity it was produced from; edits in the current buffer do not make that evidence appear current or deployed.
- No state output, backend record, or plan artifact is directly editable from this module.
- All states in the UX table have a distinct user-visible label or message; failures retain source/origin rather than becoming empty-success states.

### Risk, security, and performance

Main risks are secret disclosure from state/plan artifacts or raw source, false freshness, incorrect “deployed” implications, source/draft loss, and accidental escalation into unsupported remote-state behavior. Follow the existing backend values-not-returned boundary. Keep plan/state artifact bytes and JSON out of renderer persistence, logs, analytics, and portable export. A raw source editor necessarily displays source text to its user; redact secret-derived values in summaries, diagnostics and review surfaces, and never copy them to telemetry. Render bounded summary metadata; large outputs/resources should not force full state payload transfer into the UI. The UI must not imply the summary is a backup, drift result, lock proof, or recovery mechanism. Live projection is not a state refresh: it must never make saved state or prior plan evidence look synchronized with unsaved source.

### Dependencies and ownership questions

- Depends on **workspace** for active architecture/source identity and stale detection.
- Depends on **package-management / modules-providers** and **variables** for plan input completeness and provenance, but must not claim completeness before those sources are captured.
- Depends on **source-safety** for output-expression edits, parser state, conflict-safe raw source reconciliation, and preserving invalid drafts.
- The backend service owns state projection and secret filtering; Electron/main owns trusted brokering; the Webview renders sanitized projections. Confirm this ownership with current maintainers before changing behavior.
- Resolve whether timestamps, state lineage/serial, backend identity, or only “captured by this service” metadata may be exposed. Audit evidence does not establish a trusted timestamp field or remote freshness guarantee.
- Resolve whether the first release is strictly local-state metadata, and how “not read” differs from “not available.”

### Approval checkpoint

Approve (a) metadata-only/no-values policy, (b) local-only scope, (c) freshness vocabulary and required provenance, (d) whether any timestamp or state identity metadata is approved, and (e) exact output-expression builder contexts and invalid-source-draft save policy. Raw source editing applies to configuration source only; remote reads, direct state edits and value reveal remain explicitly out of scope.

## Module C — Change Review

**Purpose:** Provide a source-linked, provenance-aware review of guided expression edits, optional raw source drafts, and already-produced sanitized validation/plan evidence before a user chooses whether to save configuration source changes. This is not a plan runner, apply workflow, or deployment approval system.

### User context and job

Users need to understand what changed, where it will be saved, which checks or previews assessed it, what remains unsupported, and whether evidence is stale. Review should fit the existing contextual Studio and guarded-save behavior while leaving native file-level work in the native editor/Explorer.

### Current evidence and capability boundary

- UI audit: code panel projects a draft, reviews edits to that draft and saves through a guarded file-review flow. Local checks, host validation and plan diagnostics have distinct origins; engine plan projection is sanitized and read-only.
- Backend audit: focused saves merge targeted changes into existing HCL and are revision-bound, preserving unrelated content/comments where supported. Unsupported forms/merge conflicts must fail visibly. The graph and projections are bounded/partial. Engine validation/plan responses are sanitized.
- The backend source revision currently omits `.tfvars`, `.terraform.lock.hcl`, local module contents and other plan-affecting inputs. Stage 13's broader capture/run protocol is specified but not implemented.
- Official docs: `validate` is configuration-local/internal and not remote service/API validation. A normal plan may read current state/remote objects; speculative plan is not applied; saved plans may be applied later. Plan and JSON outputs can contain sensitive values.

### Proposed experience and requirements

1. Review is a **read-only comparison state** for a guided or raw source draft plus any already-available diagnostics/preview evidence. It does not launch Terraform/OpenTofu.
2. Present:
   - source-linked file/block change summaries (added/changed/removed where reliably known);
   - a clear indication whether edits came from a guided canvas/form, expression builder, or raw source editor, all reconciled live from the current valid buffer when safely supported;
   - separate current-buffer and disk identities, whether the buffer is unsaved, and changed source revision and guard status;
   - preservation/coverage warnings, including opaque constructs and incomplete module/source scope;
   - diagnostic cards grouped by origin (local deterministic check, engine validate, existing plan preview), each with source revision and freshness;
   - existing plan action summary only when sanitized evidence exists, explicitly marked speculative/read-only preview and not applied;
   - dependency/relationship changes with evidence source (expression reference, explicit `depends_on`, or design-only connection).
3. Keep project/source edits, view-state edits, and runtime operations distinct. The review may describe the effect of a proposed source save; it does not save automatically. User-triggered source save remains in the existing guarded flow and its own authorization boundary. A buffer-to-Studio update does not imply a save.
4. Support raw source buffers that are syntactically invalid during editing. Retain the exact text, present buffer parse diagnostics, and mark semantic/graph projections as last-valid and behind the current buffer. Do not use partial parse output as current truth. Distinguish parse diagnostics from local checks, engine validation, and plan results; each must say which exact snapshot it assessed. The policy on explicitly saving invalid source is a product decision; saving invalid text must never invoke a runtime.
5. If disk changes while an unsaved buffer is open, or an unsupported construct would be rewritten, block the save path and identify the conflict; do not silently merge, overwrite, discard draft text, or fall back to whole-file regeneration. Preserve both disk and buffer snapshots until the user resolves the conflict in an explicitly supported flow.
6. Do not mark checks as a single undifferentiated “passed.” Report which check ran, tool/runtime/version if known, whether it assessed buffer or disk, the exact covered source identity, scope, timestamp if authoritative, warnings and skipped checks. A local parse/check, engine validation, and plan are distinct evidence, not interchangeable statuses.
7. Do not claim a plan is reproducible/current unless all relevant inputs and target context are captured and the plan's source identity matches the exact reviewed snapshot. Unsaved buffer edits make disk-based validation/plan evidence stale for the buffer; show “source revision matches; full plan inputs unverified” where appropriate rather than “up to date.”
8. Do not render raw state/plan JSON or secret values in diff, cards, notifications, or exported review summaries. The raw editor itself may show source literals by design; explain that `sensitive` is a display annotation, not secret storage protection.
9. Keep expression dependencies evidence-based: show implicit references and explicit `depends_on` separately; do not treat canvas links as graph edges or invent dependencies from visual ordering. If the expression is unsupported or invalid, mark dependency analysis incomplete.

### UX states

| State | Required user-facing behavior |
|---|---|
| Draft has changes | Show a concise categorized summary and source locations; state that changes are a draft, not yet saved/applied. |
| Guided expression draft | Show constructed expression, target context, type information and any known references; computed value may remain unknown. |
| Raw source buffer valid, unsaved | Show source diff and live Studio projection from the buffer; identify it as unsaved, without implying disk changed. |
| Raw source buffer invalid/incomplete | Keep exact text and buffer parse diagnostics; mark projection/relationship map behind the current buffer and identify the last-valid buffer/disk source. |
| Disk/buffer conflict | Preserve both snapshots, show conflicting locations, prevent overwrite and require explicit resolution. |
| Unsupported expression | Show source and unsupported status; do not claim a value or complete dependency graph. |
| No changes | State no source change is present; do not imply validation or plan success. |
| Saved-source revision current | Show the saved-source revision evidence and supported scope; keep the current buffer identity separate. |
| Saved-source revision stale | Block the guarded source save until conflict handling is resolved; no blind retry or merge. |
| Preservation uncertainty | Mark relevant constructs opaque/unsupported and prevent a save that could alter them. |
| Local check result | Label local/static origin; never call it provider validation. |
| Engine validation result | Show runtime identity and source scope; indicate it does not validate remote services. |
| Existing plan result | Label preview, age/revision/input completeness and “not applied”; mark stale if any covered input changes. |
| Evidence snapshot mismatch | Identify whether evidence was generated from disk, a prior buffer, or another known source identity; never imply it assessed the current buffer. |
| Incomplete input identity | Explicitly list unverified input categories; do not certify plan freshness/reproducibility. |
| Unknown relationship | Keep design-only link distinct from source-derived or explicit runtime dependency. |
| Sensitive finding | Redact values and retain sensitivity markers; no raw artifact reveal. |
| Unsupported/unavailable | Explain which source/check is absent and why; no success-shaped fallback. |

### Alternatives considered

- **Contextual review beside existing canvas/resource selection (proposed):** preserves current architecture task surface and keeps source location/actions close to selection.
- **Dedicated full-width review workspace:** may help source-centric cross-resource review, but risks duplicating native editor/navigation and requiring parallel state coordination. Consider only after user evidence that contextual review is insufficient.
- **Unified “checks passed” status:** rejected because local checks, engine validation and plan evidence have different authority, freshness and side effects.
- **Automatic re-plan or automatic save from review:** rejected for this scope. It would cross the no-runtime-execution/no-automatic-source-change boundary.
- **Structured review only:** simpler but cannot faithfully accommodate users who choose raw source editing or preserve expressions outside the guided builder's supported subset.
- **Raw editor without Studio reconciliation:** preserves a text workflow but makes the canvas/relationship/diagnostic projections diverge from source, contrary to the approved requirement. Keep raw editing optional but reconciled.

### Acceptance criteria (observable and measurable)

- Review UI identifies the exact source locations and category of every supported change; unsupported/opaque areas are explicitly identified rather than omitted silently.
- Every source-draft change is attributed to guided canvas/form, expression builder, or raw editor; valid source reconciles into the same Studio projection, while invalid source remains a retained draft and cannot be reported as current.
- A supported valid editor-buffer edit updates the Studio projection and review diff before save/manual refresh, without writing disk or starting any runtime operation.
- The review identifies current buffer and disk snapshots separately; if they differ, the unsaved buffer is not described as persisted and both versions remain recoverable.
- Parse diagnostics, local checks, engine validation, and plan evidence are distinguishable; each result identifies the exact buffer/disk snapshot it assessed, or explicitly reports that identity as unknown.
- Invalid buffer text remains intact while all semantic projections retain their last-valid source identity and are marked behind the current buffer.
- When source changes after a draft is opened, 100% of conflicting saves are blocked until the user resolves the source/draft conflict; neither version is silently discarded.
- A stale source revision cannot be represented as save-ready, and no automatic overwrite/merge occurs.
- Every diagnostic/plan item displays its origin and covered revision; plan items additionally display available input-completeness and timestamp evidence.
- The UI never labels local checks as provider validation, validation as remote-service validation, or a plan preview as applied/deployed.
- If any plan-affecting input class known to be omitted from the current revision is not captured, the review cannot show “fully current/reproducible.”
- Design-only links and Terraform dependency edges are visually and textually distinguishable by evidence source.
- Dependency analysis from expressions distinguishes implicit references from explicit `depends_on`; invalid or unsupported source is visibly marked incomplete rather than omitted.
- No review surface emits raw state/plan JSON or literal sensitive values.
- Review itself performs no Terraform/OpenTofu CLI operation, remote state access, save, apply, or infrastructure mutation.

### Risk, security, and performance

Main risks are stale or partial diffs, silently dropped source, incorrect readiness claims, sensitive artifact/source-literal leakage, and confusing an in-memory projection with a saved source or infrastructure change. Gate readiness on revision/provenance evidence; treat unknown as blocking for claims, not necessarily for read-only inspection. Raw source editing exposes literal text intentionally, but avoid putting it in ancillary diffs, logs, telemetry or exported review summaries; derived sensitive values remain masked. Use bounded diagnostics and summaries, not full artifacts. Preserve keyboard focus when switching between canvas, structured builder and raw editor; the UI audit found responsive/focus styling but did not verify end-to-end keyboard or assistive-technology behavior.

### Dependencies and ownership questions

- Depends on **source-safety** for revision-bound focused edits, raw draft preservation, reconciliation/conflict handling, and source locations.
- Depends on **workspace** for active architecture/root path and on **relationships** for edge provenance.
- Depends on **variables**, **modules-providers**, and **package-management** for complete plan-input identity and dependency versions; current audit says this coverage is incomplete.
- Depends on **guidance** for distinct vocabulary among local checks, validation, plans, saved files, and infrastructure operations.
- Backend service owns guarded file operations and sanitized validation/plan projections; Electron/main owns trusted brokering; Studio/Webview owns presentation. Confirm current revision and production integration; audited sources are snapshots, not proof of deployed build behavior.
- Resolve who owns a future complete input identity, whether review accepts only current local preview evidence, and which conditions make a source save unavailable. Do not treat Stage 13 protocol text as implemented runtime.

### Approval checkpoint

Approve (a) contextual vs dedicated review surface, (b) evidence categories and freshness vocabulary, (c) whether review is strictly display-only apart from the existing explicit guarded-save path, (d) invalid-source save policy and conflict-resolution interaction, and (e) minimum provenance needed before any “ready” wording. Any plan execution, state read/edit, or apply workflow requires a separate request and approval.

## Cross-module alternatives and sequencing constraints

- **Ship declarations/review before profile persistence:** reduces ownership and secret-storage risk but offers less reusable input convenience.
- **App-owned profiles:** gives the UI a clean separation from source files but needs a persistence, export, access and secret policy.
- **Runtime-consumable profiles:** improves operational utility but introduces precedence, filesystem/CLI/TACOS coupling and complete-input-digest requirements; not included until those boundaries are approved.
- **State values vs metadata:** metadata-only matches current backend/UI security posture; raw values would materially expand data exposure and are not proposed.
- **Existing plan preview vs execution:** review can show existing sanitized preview evidence; initiating even a read-only plan may read remote state and credentials, so it remains outside this specification.

No detailed implementation plan is included. The following cross-module approvals are gates, not a task breakdown:

1. Confirm runtime/version and execution-context scope (local, CI, HCP Terraform, Terraform Enterprise, or another TACOS).
2. Approve module ownership boundaries across Studio, Electron/main, and the backend service.
3. Approve profile persistence and secret handling before profile values may be stored.
4. Approve the metadata-only state/output policy and freshness terms before adding any state-derived surface.
5. Approve the source-review evidence contract and “ready” vocabulary before changing review UX.
6. Only after these specifications are approved should anyone draft detailed implementation plans or task breakdowns; implementation still requires separate authorization.

## Official references

All vendor pages below were fetched/accessed on 2026-12-02 in the prior research. HashiCorp pages exposed source docs tag `v1.17.x` where available; OpenTofu edit links exposed docs tag `v1.13`. These are documentation versions, not local runtime verification.

### Terraform / HashiCorp

- [Input variables and precedence](https://developer.hashicorp.com/terraform/language/values/variables)
- [Files and module boundaries](https://developer.hashicorp.com/terraform/language/files)
- [Expressions overview](https://developer.hashicorp.com/terraform/language/expressions)
- [Expression references](https://developer.hashicorp.com/terraform/language/expressions/references)
- [`depends_on` and planning consequences](https://developer.hashicorp.com/terraform/language/meta-arguments/depends_on)
- [Manage sensitive data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data)
- [Output block reference](https://developer.hashicorp.com/terraform/language/block/output)
- [Dependency lock file](https://developer.hashicorp.com/terraform/language/files/dependency-lock)
- [Module block reference](https://developer.hashicorp.com/terraform/language/block/module)
- [Provider schema command](https://developer.hashicorp.com/terraform/cli/commands/providers/schema)
- [`terraform validate`](https://developer.hashicorp.com/terraform/cli/commands/validate)
- [`terraform plan`](https://developer.hashicorp.com/terraform/cli/commands/plan)
- [`terraform show`](https://developer.hashicorp.com/terraform/cli/commands/show)
- [`terraform output`](https://developer.hashicorp.com/terraform/cli/commands/output)

### OpenTofu

- [Input variables and precedence](https://opentofu.org/docs/language/values/variables/)
- [Files and module boundaries](https://opentofu.org/docs/language/files/)
- [Expressions overview](https://opentofu.org/docs/language/expressions/)
- [Expression references](https://opentofu.org/docs/language/expressions/references/)
- [`depends_on` and planning consequences](https://opentofu.org/docs/language/meta-arguments/depends_on/)
- [Sensitive data in state](https://opentofu.org/docs/language/state/sensitive-data/)
- [Output values](https://opentofu.org/docs/language/values/outputs/)
- [Ephemerality](https://opentofu.org/docs/language/ephemerality/)
- [Write-only attributes](https://opentofu.org/docs/language/ephemerality/write-only-attributes/)
- [Dependency lock file](https://opentofu.org/docs/language/files/dependency-lock/)
- [Provider schema command](https://opentofu.org/docs/cli/commands/providers/schema/)
- [`tofu validate`](https://opentofu.org/docs/cli/commands/validate/)
- [`tofu plan`](https://opentofu.org/docs/cli/commands/plan/)
- [`tofu show`](https://opentofu.org/docs/cli/commands/show/)

## Source audit artifacts

The audit documents were accessible in the coordinator's session file area when this specification was prepared:

- Backend: [Backend architecture audit](../research/backend-architecture-audit.md), reviewed at revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`.
- UI: [Workspace UI audit](ui-audit.md), reviewed at revision `ac49a9d9748357bdad8669654b7a4ea1d653e42d`.
- Official documentation research: `files\terraform-opentofu-configuration-workspace-research.md`
