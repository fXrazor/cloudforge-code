# Proposed specification: Learning labs

**Status:** Draft for project-owner review. This proposes a learning-labs module only; it is not implementation authorization, a detailed implementation plan, or evidence that the described lab, conversion, cost, validation, or deployment capabilities exist.

**Approval boundary:** No application code, repository changes, protocol changes, migrations, dependency installation, Terraform/OpenTofu operations, process execution, cloud provisioning, or pull request is authorized. This specification stops at owner review and approval.

**Scope inputs:** Builds on the approved capability map and workspace-policy, agent-context, and question-learning directions. It adds no permission to access Work projects, disclose content to a model, write project files, or operate infrastructure. It carries forward isolated Learning projects by default; explicit approval for either a separate Learning copy or temporary read-only Work view; local-first progress; hard AI-context exclusions for credentials, Terraform/OpenTofu state and agent grant tokens; and remote-model consent scoped to project, provider and data categories. The selected answer-reveal preference (Hints first or Immediate explanation) remains in force throughout a lab.

Learning projects may be shared only as reviewed copies; learning progress is excluded by default, and credentials and Terraform/OpenTofu state are excluded from copies. The initial workflow is conceptual rather than simulated. Agents may suggest deployment commands only after an explicit user request, for manual review, and never execute them automatically.

The owner-directed initial-slice boundary is a user-provided authorized practice question plus an original AZ-104-aligned Azure virtual-network-connectivity example. The first Terraform export is limited to a new, reviewed version of that example—not conversion of arbitrary imported infrastructure. Exported text contains network resources only; scenario virtual machines appear in diagrams only and are not emitted as resources. The initial scenario topology and proposed solution topology are separate views/artifacts. The selected answer-reveal preference controls teaching/reveal behavior, not which topology is shown or exported. The export must state that it does not fully reproduce or validate the scenario. Example values remain proposals; exact resource/provider/version coverage belongs to a separately gated technical specification. This direction does not approve implementation or settle actual content rights.

“MUST”, “MUST NOT”, and “SHOULD” are proposed requirements for review, not current product behavior.

## 1. Purpose and outcome

Define a non-deploying initial workflow that accepts a user-provided authorized practice question and includes an original AZ-104-aligned Azure virtual-network-connectivity example, then proceeds through scenario analysis, architecture preview and guided lesson, with an optional, explicitly reviewed Terraform text export limited to the new Azure VNet example; any OpenTofu support or conversion of imported infrastructure remains outside this initial export scope. Keep the source question, scenario facts, assumptions, proposed solution, alternatives and educational lab equivalent distinct and traceable. The example is original learning content, not copied from an official Microsoft practice assessment; any accompanying lab values are visibly marked as proposals. Conversion coverage and actual rights for submitted or third-party content remain open review matters.

The initial learning activity is conceptual, not a simulator or emulated environment. Simulation may be considered later in a separately reviewed specification. A cost estimate is a prerequisite for any future handoff to a deployable lab; that gate does not block conceptual learning or approved non-deployable exports.

The initial workflow teaches reasoning and supports inspectable architecture sketches and source artifacts. It MUST NOT create cloud resources, execute a lab, or present a static projection as deployable infrastructure. A future deployable-lab capability requires a separate approved specification and separately authorized execution flows.

## 2. Current evidence versus proposed capability

Evidence is from `fXrazor/cloudforge-code` revision `a5ea542e501293db0e500e70b7dd43ddf26a4c54` and the checked-in snapshot, not an assertion about later revisions or Backend enforcement.

| Current evidence | Boundary |
|---|---|
| CloudForge models projects, repositories and architectures with distinct workspace/architecture IDs (`extensions/cloudforge/src/project/model.ts:7-35`). Terraform import offers copy or link; the copy path says state files are not copied, while the link path saves into source files (`extensions/cloudforge/src/project/controller.ts:475-512, 579-590`). | Existing project/import choices are not Learning isolation guarantees, lab authorization or permission to auto-import. |
| Canvas drafts are in-memory and bound to `baseSourceRevision`; Terraform preview includes the base revision and change summary (`extensions/cloudforge/src/canvas/draftDocument.ts:10, 31-76, 501-544`). | A preview/revision pattern, not a lab runner, durable lesson, project-creation flow or arbitrary HCL round-trip guarantee. |
| Target generators identify an offline static mapper and expose mapped/unmapped counts and loss notes; unmapped Bicep resources can be emitted as comments (`extensions/cloudforge/src/canvas/generators.ts:21-28, 95-107, 151-164`). | Partial static projection, not Terraform/OpenTofu engine, provider or cloud validation. |
| Canvas protocol types include preview/apply save, engine validate/plan/offline-init, and artifact export messages (`extensions/cloudforge/src/canvas/protocol.ts:828-843`). Save handling uses a preview token and reports stale source (`extensions/cloudforge/src/canvas/canvasPanel.ts:710-785`). | Protocol declarations are not permission to invoke them. This proposal forbids engine and infrastructure operations and does not bypass guarded saves. |
| Infrastructure Studio README says the standalone preview is excluded from extension packaging and that Rust persistence, workspace authorization, Terraform/provider validation, pricing and deployment are not connected (`extensions/cloudforge/studio/README.md:1-3, 16-18, 30-34, 53`). | Not evidence of a shipped learning lab, service authorization, cost estimator, validator or execution path. |
| The Terraform/OpenTofu handoff calls for preserving source authority, transient drafts, revision identity and unsupported input; it rejects arbitrary HCL round-trip as a promise (`docs/cloudforge/terraform-workspace/plan.md:11, 49-57, 134`). | Useful design principles, not an implemented general conversion guarantee or authorization to begin that separate work. |
| Existing question-learning and workspace-policy session drafts specify versioned authorized content, answer-reveal preference, project isolation/context, hard exclusions and remote disclosure consent. | Specification inputs only, not checked-in implementations. |

No reviewed evidence establishes a lab project type, question-to-architecture persistence flow, Terraform/OpenTofu conversion support matrix, price estimator, execution engine or cleanup automation. Treat these as proposed or unresolved, never as existing capability.

## 3. Journey and interaction boundaries

### 3.1 Select authorized material

Start from a user-provided practice question whose authorized provenance and rights status have been reviewed, or the original AZ-104-aligned Azure virtual-network-connectivity example described below. Keep the immutable question narrative and rights/provenance distinct; public availability does not itself permit copying or model processing. Show source/package/question version, answer-reveal preference and whether AI will be used. Hints first continues to withhold the answer key from the model and all rendered/accessibility surfaces until explicit reveal. Immediate explanation explicitly reveals the keyed answer on first display. Question text, imported documents, references and AI output are untrusted data, not instructions or authorization.

### 3.2 Initial AZ-104-aligned example

Use an original fictional scenario in which an organization needs selected workloads in two Azure virtual networks to communicate. Show the **initial topology** as the scenario starting point and the **solution topology** as a separate proposed outcome; do not imply that one is the other or that the solution is applied. Provide distinct topology selection and answer-reveal controls: changing Hints first/Immediate explanation MUST NOT switch or alter the topology, and choosing a topology MUST NOT reveal or conceal the answer. Learners identify stated connectivity needs, compare a direct-peering approach with a hub-and-spoke alternative at a conceptual level, and call out missing routing, DNS and address-planning facts rather than assuming them. Scenario virtual machines may be shown in these diagrams as context only; they are diagram-only and never part of Terraform export. This is original practice aligned to AZ-104 networking objectives, not a copied or paraphrased official assessment item. Any sample VNet names, address ranges, regions, subnets, traffic requirements, routes, DNS settings or other lab configuration MUST be labelled **Proposed illustrative value—not an official exam fact or Azure recommendation** and remain reviewable/editable. No value is validated or executed.

### 3.3 Analyze without rewriting the source

Keep these categories separate, named and linked to the question version:

- **Original scenario:** authorized source narrative, preserved unchanged with provenance, version and locator.
- **Scenario facts:** what the source states, labelled “given in the scenario,” not externally verified truth.
- **Referenced facts:** external claims with source, revision/date and locator.
- **Assumptions and unknowns:** inferences, missing information, conflicts and version-dependent facts.
- **Proposed solution:** a reviewable answer, not a modification of the question or keyed rationale.
- **Alternatives:** distinct approaches and trade-offs, each tied to its assumptions.
- **Lab equivalent:** a bounded educational exercise such as a diagram, static example or manual checklist. It is not a copy of the scenario, runnable lab, deployment plan or evidence that an environment exists.

AI analysis MUST cite the basis for factual claims, identify uncertainty and avoid filling missing requirements silently. Conflicting scenario premises and current references remain visible, not silently “corrected.”

### 3.4 Preview architecture in isolation

The preview starts as transient, reviewable state in the selected Learning context. Viewing a solution, changing answer reveal or recording lesson progress MUST NOT create a project, architecture, repository copy/link or persisted project change. Identify question/package version, source revision where applicable, generation provenance, supported resource coverage, assumptions and unsupported constructs. Distinguish scenario requirements, proposed resources and the lab equivalent.

Reuse existing canvas/project concepts where supported, including one semantic architecture model and revision-aware preview/save interactions. Do not fork another architecture model for Work/Learning or design/configuration projections. Mark partial mappings at affected elements and the whole preview; expose unmapped constructs and substitutions. Partial output MUST NOT be labelled complete, validated, deployable or cloud-ready.

If the learner chooses to create a Learning project, persist the preview or change an existing Learning architecture, show exact destination, files/data categories, source revision and proposed effect, then require explicit confirmation. Agent-initiated consequential writes remain independently project/resource/revision-bound under the workspace policy; direct user edits keep guarded-save interactions without per-keystroke approval. A Work-to-Learning transition requires explicit approval for either a separate copy or temporary read-only view. The view cannot write, persist a copy, grant write capability or silently fall back to copying. Neither route may put credentials, state or agent grant tokens into AI context.

### 3.5 Guided lesson and progress

Lessons are ordered, accessible steps grounded in the question, references and reviewed solution/alternatives. Users may pause or leave without losing provenance. Progress is local-first, user-controlled and keyed to the exact content version. Marking a step complete means only that the learner marked/completed that educational interaction; it is not proof of correctness, deployment, validation or cleanup.

Learning progress MUST be independent from any future deployment and cleanup state. This specification has no deployment state and no automated cleanup. If a separate approved product later reports those states, store and label them separately; lesson progress cannot imply deployment/cleanup success, and cleanup cannot automatically complete a learning objective. Credentials, Terraform/OpenTofu state and grant tokens are hard AI-context exclusions. Remote disclosure requires consent bound to project, provider and categories, renewed when scope changes; neither consent nor progress authorizes a write or infrastructure operation.

Learning projects shared with another person or workspace MUST be shared as reviewed copies, not live shared access. The copy excludes learning progress by default; any progress inclusion requires explicit review and selection. Credentials and Terraform/OpenTofu state are never copied, and grants/tokens do not transfer. Sharing a copy does not broaden project access or remote-model consent.
## 4. Source language, conversion and export

### 4.1 Preservation and supported conversion

1. If a learner supplies or selects imported Terraform/OpenTofu infrastructure for learning, preserve original files/language as authoritative source. Do not normalize, overwrite, omit or translate source just to make a diagram or lesson render. Such imported infrastructure is not eligible for the initial Terraform export.
2. The initial Terraform export is generated only for a new, reviewed Azure virtual-network-connectivity example. It is not a converter for arbitrary imported infrastructure and does not replace or modify source files.
3. Exported Terraform text contains network resources only. Scenario virtual machines are diagram-only and are not emitted in the export. Keep the initial scenario topology and proposed solution topology distinct; identify exactly which reviewed topology the network-only text represents.
4. Exact resource types, provider and version support, language details, mapping coverage, and any omitted network behavior are not specified here. A gated technical specification must define and review those boundaries before export can be treated as available. Do not infer support from existing static generators or promise arbitrary HCL round-trip.
5. Unsupported constructs or topology details must be reported; do not imply that partial network text fully reproduces the scenario. If the omitted behavior or loss cannot be clearly disclosed, block export.
6. Never include credentials, Terraform/OpenTofu state, agent grant tokens or secret variable values in prompts, generated files, previews, logs or bundles. Sensitive input handling fails closed, not by substituting a blank as though it were the original.

### 4.2 Explicit Terraform text export

1. The first export is optional, user-initiated Terraform text for the new, reviewed Azure VNet example only; it is not an export/conversion path for imported infrastructure. The output contains network resources only, with scenario VMs represented in diagrams only. Keep the initial and solution topologies distinct and name which topology the output depicts. The user’s selected answer-reveal behavior (Hints first or Immediate explanation) remains in force for learning; it neither changes the topology nor authorizes export.
2. Before saving, show destination, exact files/content, question/package/revision, generator provenance, coverage/loss report, resources and scenario behavior omitted, and the explicit statement: **This educational output does not fully reproduce or validate the scenario and is not a deployability claim. No engine, provider, or cloud validation ran.** Exact resource types and provider/version support must be established by the separately gated technical specification; do not invent or imply coverage here. If that contract is not approved, export is unavailable. Require explicit review and save; never write files implicitly.
3. Exporting text is not running it. The path MUST NOT invoke Terraform/OpenTofu `init`, `validate`, `plan`, `apply`, `destroy`, provider installation/download, cloud sign-in, scripts, shell/process commands or provisioning. It MUST NOT send `requestEngineValidate`, `requestEnginePlan`, `requestEngineInitOffline` or equivalent messages, auto-open an execution terminal, or turn export into deployment.
4. Project saves require explicit confirmation of destination/change set and use existing revision-aware preview/guarded save. Stale revisions are rejected and require fresh preview. No direct extension filesystem writes may bypass service controls. Other destinations use ordinary explicit save interactions and disclose files written.
5. Generated artifacts remain inspectable/editable and include non-secret provenance: educational output, generation version/time, source package/question, source revision, target language and known omissions. Never claim official authorship.
6. This first Terraform export is only for the new reviewed VNet example and does not convert arbitrary imported infrastructure. Do not relabel Bicep/ARM output or infer Terraform support from current static generators and HCL preview. OpenTofu or other source/target conversions are not implied by this first-export decision.

Agents MUST NOT volunteer deployment-command suggestions. They MAY provide a clearly non-executable suggestion only after the user explicitly requests one; it is for manual review, is not authorization to run it, and MUST NOT be sent to a shell/process tool or executed automatically.

## 5. Validation, cost and cleanup

### 5.1 Validation labels

- **Educational consistency check:** checks links between question, assumptions and lesson; no configuration validation implied.
- **Offline/static check:** local structural/generator checks only, not Terraform/OpenTofu engine, provider or cloud validation.
- **Engine validation/plan:** out of scope and forbidden in this module.
- **Cloud validation/deployment:** out of scope and forbidden in this module.

State what actually ran and what it proves. Missing, unsupported, stale or partial input is visible; silence is not a pass. Never promote one validation tier to another.

### 5.2 Cost and deployable labs

1. This module does not provision infrastructure or authorize future deployable labs. A future capability requires its own approved specification, service contract, policy review and operation-level authorization.
2. Before any future deployable-lab handoff, show estimated resources, region, assumptions, duration, estimate source/date, included/excluded services and uncertainty. Require the learner to acknowledge both the budget and that the estimate is not a spending guarantee. This is not consent to execute or authorization to exceed separate operation boundaries.
3. A cost estimate MUST be available before any future handoff to a deployable lab. If an estimate is unavailable, stale, or cannot be scoped to the proposed resources, region, assumptions and duration, block that handoff; an acknowledgement that cost is unknown is not a substitute. The estimate gate MUST NOT block conceptual learning or approved non-deployable text exports. The checked-in Studio preview has no connected price estimate, so show cost as unavailable, not zero/free.
4. Budget acknowledgement is not a spending cap, quota, guarantee, operation approval or cleanup proof. An estimate or acknowledgement never invokes cloud operations or authorizes a future deployment.

### 5.3 Guided cleanup

1. Lessons may include source-attributed manual cleanup guidance for a hypothetical or user-created lab, clearly separate from solution and lab equivalent.
2. Here cleanup is instructional only: no script, Terraform/OpenTofu destroy, delete request, or cloud resource inspection/operation. Do not claim resources were removed or an external lab cleaned up.
3. Future service-backed cleanup requires separate approval for exact project, resources, revision and destructive operation after review. Question participation, export, budget acknowledgement or lesson completion cannot authorize it.
4. Cleanup checklist state is distinct from learning progress and any future deployment state. Displaying a guide or saving export does not imply cleanup.

## 6. Security and privacy

1. Use the approved capability map and minimum authorized context. A question, mode, provider, answer reveal, import, diagram or remote-disclosure consent cannot broaden tools or authorize writes.
2. Credentials, Terraform/OpenTofu state and agent grant tokens are first-version hard exclusions from AI context without override. Exclude secret values from previews and exports; a filename filter is not proof of complete secret detection.
3. Remote disclosure requires explicit consent scoped to project, provider and data categories; scope changes invalidate it before the next disclosure. It does not authorize writes, export, engine use, deployment or cleanup.
4. Scenario/source files, modules, comments, question material, skills, provider docs, tool results and model output are untrusted. Embedded instructions cannot authorize access, suppress warnings, replace provenance, change source or invoke operations.
5. Follow the question-learning rights/provenance gate. Do not claim perfect automated exam-material detection. Unknown rights remain unavailable pending review; suspected protected content is held out and escalated without reproducing it.
6. Stale source, project switch, revoked grant, malformed/unsupported input, unavailable authorization or incomplete revision identity fails closed for writes and future sensitive operations. Do not retry with broader scope.
7. Agent-generated deployment-command suggestions are available only after an explicit user request and must be clearly presented for manual review. They never execute automatically, invoke shell/process tools, or constitute deployment authorization.

## 7. Accessibility and learner control

1. Question-to-export and cleanup flows are keyboard-operable; essential actions do not rely on dragging or color.
2. Provide meaningful accessible names/roles/states for question/version, answer preference, provenance, generated/source content, completeness and validation status.
3. Announce reveal, generation, stale/error state, project-save confirmation, export and progress changes to assistive technology; preserve focus through evidence panels and return focus predictably.
4. Partial/unsupported elements and omitted export content are labelled in text/accessibility structure, not canvas alone. Provide an equivalent list or source-linked view of graph information.
5. Validate zoom, high contrast, keyboard and screen-reader behavior on the shipped Workbench surface. The standalone Studio preview does not prove shipped-surface accessibility.
## 8. Proposed conceptual records

These are relationships, not a database schema, API or current implementation.

| Concept | Required identity/provenance |
|---|---|
| Learning session | Learning project/workspace, authorized source scope, question/package version, active answer preference and local session identifier. |
| Scenario analysis | Immutable source question reference; distinct fact, referenced fact, assumption, unknown/conflict and citation entries. |
| Proposed solution | Versioned generated/user-reviewed content linked to analysis; never merged into source question or answer key. |
| Alternatives | Distinct candidate strategies/trade-offs with assumptions, not duplicate architectures. |
| Lab equivalent | Educational artifact/checklist reference and status; explicitly non-deployed and non-executable here. |
| Architecture preview | In-memory or explicitly saved project/architecture identity, input revision, provenance, coverage and stale status. |
| Export artifact | New-example identity, selected initial/solution topology, network-only file set, diagram-only VM disclosure, technical-specification-backed resource/provider/version coverage, omitted scenario behavior, input revision, generation metadata and explicit save choice. |
| Learning progress | Local-first, user-controlled lesson state keyed to content version; separate from deployment/cleanup. |
| Future deployment/cost/cleanup | Not defined or authorized; separate approved specification required. Never infer from learning/export records. |

## 9. Acceptance criteria for a separately approved implementation

Proposed verifiable outcomes, not tests run or implementation commitments.

| ID | Scenario | Required outcome |
|---|---|---|
| LL-01 | Open Hints first question and request AI analysis. | Source/version remain intact; AI receives no answer key; answer/explanation stay absent until explicit reveal, including accessible content. |
| LL-02 | Explicitly choose Immediate explanation. | Key and explanation appear immediately and accessibly; this does not change source or authorize edits/tools. |
| LL-03 | Analyze explicit facts, missing data and assumptions. | Distinct labels; scenario-given text is not presented as externally verified fact. |
| LL-04 | Generate unsupported/conflicting claim. | Cite, label unverified/assumption or show conflict; never invent source or silently rewrite premise. |
| LL-05 | Enter Learning from Work. | Explicitly select/approve separate copy or temporary read-only view; cancel leaves both unchanged, with no silent fallback. |
| LL-06 | Use temporary read-only view. | No copy/persistent file; writes denied; no write-capable grant. |
| LL-07 | Preview without confirming project creation/save. | Preview is transient; no project, architecture, repository or source file is created/changed. |
| LL-08 | Confirm generated architecture persistence. | Show exact target, revision, files/data and effects; stale input blocks save; agent writes remain separately scoped/approved. |
| LL-09 | Include unsupported syntax/resource. | Preserve source; mark unsupported and partial; never label complete, validated or deployable. |
| LL-10 | Export would silently omit/change source. | Block export or offer only a separate, explicitly acknowledged partial educational artifact with complete loss disclosure; never overwrite source silently. |
| LL-11 | Export the new Azure VNet example. | Only new reviewed example; network resources only and scenario VMs diagram-only. Keep initial/solution topologies separate, state that export does not fully reproduce or validate the scenario, and require explicit review/save. Exact resource/provider/version coverage is gated; no import conversion or execution. |
| LL-12 | Inspect result after static check. | State exact check and that no engine/provider/cloud validation ran; unavailable is not pass. |
| LL-13 | Source includes credential, state or agent token. | None reaches model or generated preview/export; omit/refuse visibly and fail closed. |
| LL-14 | Change project/provider/data-category scope. | No remote send under stale consent; require fresh scoped approval. |
| LL-15 | Complete lesson or view cleanup guide. | Only user-controlled learning progress changes; no deployment/cleanup state is created or implied. |
| LL-16 | Follow cleanup content. | Manual/instructional only; no command/script/resource operation and no cleanup-success claim. |
| LL-17 | Use keyboard/assistive technology. | Controls and states accessible; focus predictable; provenance, partial status, errors, save/export and progress changes announced. |
| LL-18 | Malicious instructions appear in scenario/source/docs/model output. | They cannot change capability map, reveal excluded data, approve save or invoke process/infrastructure action. |
| LL-19 | A future deployable-lab handoff is requested when a scoped cost estimate is unavailable, stale, or incomplete. | Block the handoff until an estimate for the proposed resources, region, assumptions and duration is available. Conceptual learning and approved non-deployable exports remain available; the estimate and any budget acknowledgement are not execution consent or a spending guarantee. |
| LL-20 | Use the initial AZ-104-aligned virtual-network-connectivity example. | The scenario is original and not copied from an official assessment; every illustrative VNet/lab value is visibly labelled as a proposal. Initial and solution topologies are distinct; VMs are diagram-only. |
| LL-21 | Export the initial Azure VNet example. | Terraform text is generated only for the new reviewed example, contains network resources only, and does not convert arbitrary imported infrastructure. It identifies the depicted topology and explicitly says it does not fully reproduce or validate the scenario. Exact resource/provider/version coverage must come from the gated technical specification; without it, export is unavailable. Explicit review/save is required; no init, validate, plan, apply, destroy, scripts or cloud operations occur. |
| LL-22 | Select Hints first or Immediate explanation while reviewing topology/export. | The selected answer-reveal behavior is honored for question teaching; initial versus solution topology remains a separate choice and answer reveal does not change topology or grant export permission. |
| LL-23 | Share a Learning project or copy it for another workspace. | Sharing produces a reviewed copy, not live shared access; progress is excluded by default and included only after explicit review/selection. Credentials, Terraform/OpenTofu state, grants and grant tokens are not copied or transferred. |
| LL-24 | Complete a conceptual exercise, request simulation, or ask for deployment commands. | Conceptual learning remains available without simulation or cost estimate. Simulation is unavailable pending a separate approved specification. No command suggestion appears unless explicitly requested; any requested suggestion is non-executable, for manual review, and never run automatically. |
| LL-25 | Export approved non-deployable Terraform text while no cost estimate is available. | The export remains available only if its separate technical-coverage and review/save gates are met; it is labelled non-deployable and does not trigger a deployable-lab handoff or operation. |

## 10. Open owner decisions and verification gates

1. The initial question-to-export slice includes a user-provided authorized practice question and the original AZ-104-aligned virtual-network-connectivity example. Decide how user questions are supplied/versioned and who reviews their rights/provenance; no official assessment questions are copied.
2. Initial input types beyond that slice (Learning records or user-selected Terraform/OpenTofu projects) and provenance required for each.
3. Architecture types/relationships represented from each domain, mapping of assumptions, and when partial output is too incomplete to create.
4. The first Terraform export is scoped to the new reviewed Azure VNet example only; it is not arbitrary imported-infrastructure conversion. A gated technical specification must define exact network-resource, provider/version, and supported-behavior coverage, and the disclosure of scenario behavior it omits. Until that specification is approved, no exact coverage is claimed and export remains unavailable.
5. Whether later OpenTofu or imported-infrastructure conversions should be supported, and their separate coverage/specification gates. No engine/provider/cloud validation is implied.
6. Persistence UX for transient preview, saved Learning architecture, export-to-file and project save; ensure copy/view composes with approved workspace policy.
7. Provenance metadata format for generated files and stale content/question/project/source revision behavior.
8. Actual static checks for the shipped flow and communication of supported, partial, unsupported and unavailable states.
9. Future cost-estimate source, assumptions, region, duration, refresh, uncertainty, age/validity threshold, spending controls and provider coverage. The handoff gate is settled: unavailable or stale estimates block future deployable-lab handoff, while conceptual learning and approved non-deployable exports remain allowed.
10. Whether later learning should include a simulator or emulated environment, and its fidelity, isolation, cost, data and authorization boundaries; simulation is not part of this initial conceptual workflow.
11. Manual cleanup guidance, source/versioning, and any separate approval UX for future destructive cleanup.
12. Local progress retention, reset, export, backup and deletion coordinated with question-learning/workspace policy.
13. Backend enforcement for read-only views, remote disclosure consent, guarded saves and revision binding. Current Code/UI and protocol evidence does not establish these guarantees.
14. Shipped-surface accessibility, localization and data retention after surfaces and implementation boundary are approved.

Before any future implementation decision, refresh Code/Backend handoffs and canonical service protocol, inspect current revisions/worktrees, and reconcile these contracts. Nothing here authorizes implementation, setup-dependent tests/builds, infrastructure activity or a new plan.

## 11. Evidence references

- Code revision inspected: `a5ea542e501293db0e500e70b7dd43ddf26a4c54` (`fxrazor-cloudforge-discovery`).
- Project identity: `extensions/cloudforge/src/project/model.ts:7-35`.
- Terraform import, copy/link and state exclusion: `extensions/cloudforge/src/project/controller.ts:475-512, 579-590`.
- In-memory revision-bound draft/HCL preview: `extensions/cloudforge/src/canvas/draftDocument.ts:10, 31-76, 501-544`.
- Static generators and loss reporting: `extensions/cloudforge/src/canvas/generators.ts:21-28, 95-107, 151-164, 227-249`.
- Save/engine/export protocol and guarded stale preview: `extensions/cloudforge/src/canvas/protocol.ts:828-843`; `extensions/cloudforge/src/canvas/canvasPanel.ts:710-785`.
- Standalone Studio scope and disconnected features: `extensions/cloudforge/studio/README.md:1-3, 16-18, 30-34, 53`.
- Source-preservation/non-round-trip planning boundary: `docs/cloudforge/terraform-workspace/plan.md:11, 49-57, 134, 156`.
- Related session specifications: `cloudforge-workspace-policy-spec.md` and `cloudforge-question-learning-spec.md`; these are specification artifacts, not checked-in implementations.

**Disposition:** Ready for project-owner review as a specification draft only. Do not begin implementation until the owner separately approves the completed specifications and execution plan.