# Proposed specification: Repository lessons

**Status:** Draft for project-owner review. This defines a repository-lessons module only; it is not implementation approval, an execution plan, or evidence that general source ingestion, lesson extraction, repository execution, or project creation exists.

**Approval boundary:** No application code, repository edits, dependency installation, ingestion/acquisition of candidate repositories, process or script execution, Terraform/OpenTofu operations, cloud operations, implementation plan, or pull request is authorized by this draft.

**Scope:** Build on approved workspace-policy, agent-context, question-learning, learning-labs and source-ingestion directions. The end-user outcome is a single, reviewable lesson derived from a user-selected, immutable source snapshot, with provenance, rights review, user-controlled analysis method and no silent project mutation. The official `MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator` repository is used below only as a metadata/objectives research case. It is not approved lesson content, a product dependency, or an authorized source for extraction. No files or lesson contents from that repository were fetched, cloned, or inspected for this draft.

“MUST”, “MUST NOT”, and “SHOULD” express proposed requirements for owner review, not current product behavior.

## 1. Purpose and relationship to approved directions

Repository Lessons lets a learner select a source, inspect its metadata and license evidence first, define the exact lesson-content scope and intended use, and complete a rights review before any lesson content is acquired. Only then may the selected bounded content be acquired for further review; acquisition does not by itself clear actual content rights for analysis, AI processing, transformation, publication or offline retention. Actual file-level rights and permitted downstream uses remain unresolved until the applicable review; this draft makes no legal determination. A candidate lesson is reviewable and pinned to the source snapshot; updates are opt-in reanalysis, never silent refresh or overwrite.

Carry forward these owner decisions: individual lesson is the default unit; official sources are discovered first and community sources are opt-in; explicitly save selected lessons for offline use; source update notices do not start reanalysis; existing projects are never silently overwritten; preserve original IaC and offer only reviewed supported-subset conversion without equivalence claims; Qdrant is a research candidate only for local CloudForge product/resource knowledge, never personal user knowledge and never an authorization mechanism. For a selected repository source, obtain metadata and license evidence first, then review the bounded content scope and rights before acquiring lesson content. This does not resolve actual file-level rights, conversion coverage, or acquisition transport. The associated source-ingestion document itself remains a proposal for review; do not imply its unapproved protocol or implementation is in force.

The module does not add permissions beyond workspace policy. Credentials, Terraform/OpenTofu state and agent grant tokens remain hard exclusions from AI context. Remote disclosure of otherwise authorized project/source content requires separate user consent bound to project, provider and data categories, renewed on scope change. Source access/rights review, offline-save choice, project-write approval and remote-model consent are distinct decisions.

## 2. Research case: verifiable facts and limits

On 2026-12-02, only public GitHub repository metadata and Microsoft Learn's official AZ-104 study-guide page/metadata were inspected. No GitHub tree, README, course/lesson file, script, diagram, IaC file, archive or source blob from the repository was fetched or analyzed.

| Evidence inspected | What it establishes | What it does not establish |
|---|---|---|
| GitHub REST repository metadata for [`MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator`](https://api.github.com/repos/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator): public, non-fork, description “AZ-104 Microsoft Azure Administrator”, organization `MicrosoftLearning`, default branch `master`, repository language metadata `Bicep`, MIT license metadata, `pushed_at` 2026-09-24. | These are repository-level metadata values observed on the retrieval date. The owner/repository identifier and branch/ref are suitable for a later explicitly authorized source selection. | The API metadata is not content approval, proof every file is under the same license, proof of Microsoft endorsement, validation of lesson accuracy, or permission to adapt and redistribute every asset. License applicability, attribution, and third-party content require review for the intended use. |
| Branch endpoint [`master`](https://api.github.com/repos/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator/branches/master): resolved tip commit [`9b6ad3d7c6164fe0de26fdbe21a9141070fd74c3`](https://github.com/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator/commit/9b6ad3d7c6164fe0de26fdbe21a9141070fd74c3), committed 2026-09-24. | One immutable ref target to use if this repo is later selected and separately authorized; never use moving `master` as a content identity. | No claim that this is the current upstream tip after 2026-12-02, nor that any lesson files at this commit were inspected. |
| [Official AZ-104 study guide](https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-104), retrieved 2026-12-02; page metadata shows `updated_at` 2026-11-30 and the guide labels its skills-measured revision **April 17, 2026**. | The cited objective revision and current page URL can be recorded as a separately versioned official learning reference. The objective weights are identity/governance 20–25%, storage 15–20%, compute 20–25%, virtual networking 15–20%, and monitor/maintain 10–15%. The guide notes objectives illustrate assessment, related topics may appear, most questions cover GA features, and preview features may appear if commonly used. | Objective alignment does not make repository content official exam material, validate a repository lesson, or authorize copying exam questions. Never infer objectives from repo metadata or treat the page as timeless. |

The study guide states that its English exam is updated first and localized exams may follow about eight weeks later; objective/package metadata must therefore name language and revision, with localized lag visible rather than silently treated as parity. Repository metadata's MIT field is a useful rights-review input only. It must not be used to infer that all lesson text, images, diagrams, external links, scripts, or embedded materials are MIT-licensed or approved for AI transformation.

## 3. Source-to-lesson user flow

1. **User selects a source.** Show trusted official sources first. The learner may paste a validated GitHub URL or choose an explicitly authorized private/local source. Community sources remain hidden/disabled until opt-in. Selection identifies a candidate only; it is not endorsement, rights clearance, or permission to fetch lesson content.
2. **Obtain metadata and license evidence first.** Before acquiring lesson files, resolve and show canonical owner/repository, publisher/visibility, requested ref and resolved full commit SHA (or local snapshot identity), source metadata, and available repository/license/attribution evidence. Metadata and license evidence are not lesson-content acquisition and do not prove every selected file is licensed or clear for the intended use. Do not fetch lesson blobs, archives, submodules, LFS objects or external assets at this stage.
3. **Define the bounded lesson scope.** Using source identity and non-content metadata (such as a file/path index where available), have the learner choose the exact lesson/path and bounded files, plus intended use (manual review, deterministic analysis, AI processing, transformation, offline save or sharing). Default to one individual lesson, not the whole repository. If the unit cannot be identified without reading lesson content, stop and ask the learner to provide/select a narrower source/path; do not fetch content to guess.
4. **Review rights and scope before content acquisition.** Present the selected paths, immutable ref/snapshot, metadata/license evidence, known limitations and intended uses. The learner/reviewer explicitly confirms the bounded acquisition scope only after this review. A repository-level license field or public URL is not proof of actual content rights. If metadata/license evidence is absent, conflicting or inadequate for the proposed acquisition, do not acquire lesson content; route to authorized rights review.
5. **Acquire only the approved content.** After scope and pre-acquisition rights review, fetch only selected bounded files from the pinned snapshot. Reject ref movement, mixed revisions, unsafe paths and limits. This acquisition confirmation is not permission for AI processing, transformation, publication, offline retention or redistribution. Review actual file-level rights, attribution and provenance after acquisition and before any analysis or downstream use; unresolved rights keep the content unusable and must be escalated without exposing it to a model.
6. **Select analysis mode.** Offer Manual review, Deterministic analysis, AI-assisted analysis and Offline-only use as distinct options. Explain data read/sent and remote-model requirements. AI remains opt-in per operation and subject to project/provider/category consent; no mode is selected silently. Manual and deterministic modes remain useful without a model.
7. **Create a candidate, not a finished truth.** Generate or compose a lesson candidate with source-linked statements, diagrams, scripts, and IaC shown as untrusted evidence. Label author/method, review state, completeness, unsupported files and claims needing verification. The original source remains read-only. No project, architecture, file, cloud resource, shell command, or script is created or run as a side effect.
8. **Inspect, revise, and approve.** The learner/reviewer can compare candidate lesson statements against exact pinned sources, edit a separate draft, reject unsupported claims, and mark the draft reviewed. Publishing a lesson or saving it offline is a separate explicit action. Creating a CloudForge project from an approved lesson is another separate action with an exact target and reviewed changeset; it requires explicit user approval under the workspace policy and cannot overwrite an existing project.
9. **Save for offline or leave temporary.** Only a direct “Save selected lesson for offline use” action persists the selected lesson and permitted evidence. Otherwise source acquisition and derived temporary material are discarded under bounded retention rules. Offline save does not imply local-only inference or permission to sync/share.
10. **Update notice and comparison.** Check a permitted moving ref for metadata only; notify that a newer commit is available without fetching content, running analysis, or contacting a model. Keep existing lesson pinned. On user-started reanalysis, show the new revision, selected-file changes, rights evidence, and a side-by-side lesson diff. Save as a new version after review; never overwrite old lesson, progress, source, or existing project automatically.

## 4. Analysis modes and confidence/provenance

| Mode | Proposed behavior | Boundaries |
|---|---|---|
| **Manual review** | Learner or authorized reviewer reads selected files and authors/annotates a lesson with exact source links. | No model inference is implied. Citations, unsupported claims and manual verification state remain explicit. |
| **Deterministic analysis** | Bounded local parsers/indexers identify file type, headings, links, resource syntax, diagram labels or declared script text where supported; record rule/parser version and exact evidence ranges. | Deterministic extraction is not semantic correctness, execution, security certification or license clearance. Unsupported/ambiguous syntax is surfaced, not guessed. |
| **AI-assisted analysis** | Optional model proposes summaries, step ordering, explanations or cross-file relationships grounded in selected, authorized source evidence. | Model output is a suggestion, not verified content. Show supporting paths/lines and commit, uncertainty and review state. Remote models require separate scoped disclosure consent. No model can authorize tools, writes, execution, or hidden broader context. |
| **Offline-only** | Work solely from an explicitly saved or user-selected local snapshot; no remote source refresh, remote model call, telemetry containing lesson/source content, or synchronization. Manual/deterministic functions may operate locally. | A local model is a separate opt-in mode, not presumed “no disclosure”; display model/provider and context scope. If full offline guarantees cannot be met, label the mode unavailable rather than falling back online. |

Every lesson claim is tagged as one of: **source statement** (exact citation), **deterministic extraction** (rule/version and evidence), **AI proposal** (model/method and evidence), **human-verified**, **assumption**, **unknown**, or **unsupported**. Do not mark an entire lesson “verified” because one component was reviewed. Track accuracy/coverage per step and per artifact, and give explicit partial/unsupported status when source material, parsing, references, or mappings are incomplete.
## 5. Treat all source artifacts as untrusted; preserve their meaning

1. Repository README text, Markdown, HTML, YAML, JSON, IaC, images, diagrams, notebooks, code comments, script text, links, metadata and tool/model output are untrusted data. They cannot change system policy, project scope, capabilities, answer-reveal settings, rights decisions, or approvals.
2. Render text safely. Do not execute or remotely load active HTML/SVG, macros, notebooks, embedded frames, remote images, custom URI schemes or links automatically. A diagram is a source artifact: show its file/revision/attribution, use a safe static renderer or text alternative, and label unsupported formats. Do not follow instructions embedded in labels or comments.
3. Scripts and command snippets may be displayed as cited, non-executable teaching material only. Do not run them, source them, test them, install dependencies, invoke package managers, inspect their runtime behavior by executing them, or place them into hooks/workflows. Give manual review warnings and mark behavior not verified. An agent MUST NOT volunteer deployment-command suggestions; it MAY suggest them only after an explicit user request, clearly for manual review and never for automatic execution.
4. Do not fetch submodules, LFS objects, linked repositories or external assets implicitly. Display references and let the learner navigate separately; any new source requires a fresh acquisition, rights and scope review. Source text cannot trigger acquisition or network access.
5. Protect excluded data categories regardless of file extension or claimed rights: credentials, Terraform/OpenTofu state and agent grant tokens never enter AI context. Exclude known state, credential and Git internals from selectable lesson inputs. Detection is defense-in-depth, not a guarantee of finding every secret. If protection/classification is uncertain, block or omit the input and explain the limitation without revealing values.
6. Use only bounded, static acquisition/inspection of explicitly selected files pinned to one commit/snapshot. Do not execute code, hooks, scripts, build steps, workflows, Terraform/OpenTofu, provider installers, submodules, filters or source-controlled helpers. Reject unsafe paths, symlinks/reparse points, traversal, ambiguous archive entries and limit violations. Avoid automatic clone; if selective access is unavailable, stop and request a separate, informed controlled-clone decision rather than silently broadening transfer.
7. Updates are metadata-only until the user requests reanalysis. Reanalysis reacquires only reselected files at the new pinned revision, rechecks rights and presents a new candidate/diff. A changed ref never updates the prior snapshot, lesson or project.

## 6. IaC, diagram and lesson accuracy boundaries

### 6.1 Original IaC and conversions

Preserve original Terraform/OpenTofu, Bicep, ARM, CLI and other IaC as source evidence with exact snapshot identity and content digest; do not rewrite it to fit lesson structure. A lesson can explain the source, but explanation is not proof the code is valid or safe.

Offer source-to-architecture or cross-language conversion only if the conversion pair and supported construct subset have separate review and explicit versioned mapping rules. Retain the original bytes; create a separate reviewable artifact with converter version, source/target versions, mapped/unmapped items, assumptions, unsupported expressions/modules/providers, dependencies and loss notes. No round-trip or behavioral equivalence is promised. Never use a partial graph to silently regenerate or replace source. If output loss cannot be made explicit, block conversion/export.

Do not execute imported IaC or send engine/protocol requests. Static parsing/format inspection is not Terraform/OpenTofu validation, provider validation, plan/apply, or cloud readiness. A “valid” syntax label is permissible only if the named deterministic checker actually ran and states its exact subset/version; unsupported input stays partial/unknown.

### 6.2 Manual portal and identity learning

Some identity, governance, access, licensing or tenant steps may be better taught through a learner-operated portal than Terraform. The lesson may present a cited manual workflow when source supports it, with prerequisite role, tenant/scope, exact UI labels where verified, expected outcome, reversible/destructive warning, and a stop/verify checkpoint. Mark UI details as version-sensitive and direct the learner to current official docs when they cannot be verified.

The lesson must never log in, open a privileged session, change an identity, assign a role, create a credential, alter access, or perform the portal steps for the learner. Avoid requesting real passwords, access keys, SAS tokens, tenant secrets or personal data in prompts or lesson submissions. Use clearly synthetic placeholders; explain that the learner performs the action in their own authorized environment. Any future automation for such changes requires a separate spec and operation-specific approval.

### 6.3 Guided step, validation, cost and cleanup model

Each step identifies objective/reference version, prerequisite, task and intent, source evidence, expected observation, manual action or static check, uncertainty, failure path and next safe step. Separate “read/understand,” “manual learner action,” “offline static check,” and future “engine/cloud operation” labels. Initial repository lessons are conceptual/manual, not simulated environments; simulation may be considered later in a separately reviewed specification. No step implies the latter ran.

If a lesson describes optional cloud work, mark it as informational and non-executing; include resources/region assumptions and cost links/estimates only when a reliable source and timestamp exist. Unknown cost is shown as **unavailable**, not zero/free. A scoped cost estimate MUST be available before any future handoff to a deployable lab; if unavailable, stale, or not applicable to the proposed resources/region/duration, block that handoff. This gate does not block conceptual lessons or approved non-deployable exports. A future deployable lab still requires separate approval and a budget acknowledgement that is not a spending guarantee or execution consent.

Cleanup guidance is manual and source-attributed. Never execute commands, scripts, Terraform/OpenTofu destroy, or cloud delete/inspection operations. Lesson progress, task completion, validation, deployment and cleanup are separate statuses; do not infer one from another or claim a resource was created/removed.

## 7. Preview, projects, permissions and integration

1. Lesson drafts and source-derived architecture previews remain transient and isolated by default. Viewing, analyzing, rendering a diagram, marking progress, selecting a disclosure preference, or saving an offline lesson MUST NOT create or modify a CloudForge project, architecture, repository or source file.
2. Project creation from a reviewed lesson is a separate user action. Before creating or modifying a Learning project/architecture, show destination identity, source snapshot/lesson revision, exact files/changes/data categories, persistence, supported/unsupported items, and expected side effects; cancellation is side-effect-free. Never overwrite, merge into, or update an existing project based on matching names or refs. If a target already exists, create a new destination or stop for explicit resolution; do not silently replace it.
3. Agent-initiated consequential writes require independent per-operation approval bound to agent, project, operation, files/resources and current source/project revision, with stale previews rejected. Ordinary user editing and local learning-progress updates retain existing guarded interactions and do not receive redundant per-keystroke approval. A project-creation confirmation does not authorize later operations.
4. Learning from Work follows the workspace-policy alternatives: a separately approved Learning copy or temporary read-only view. A temporary view is session-bounded and read-only, creates no copy, and cannot grant write capability. No fallback or extra Work context. The first-version AI exclusions apply in either path.
5. Remote AI receives only selected/authorized context and only after consent for the exact project, provider and data categories; renew consent on any scope change. Source access, offline save, consent to one model request, and permission to write are independent. Treat model responses as untrusted proposals. If no Learning project/scope is selected, remote AI remains unavailable until the learner selects or explicitly creates a Learning project to bind consent; never infer or reuse a Work project scope.
6. Source revision, selection, rights state, parser/generator version and completeness are visible before review and bound to the lesson snapshot. Stale source, revoked access, missing rights status, out-of-scope file, parser error or unavailable authorization fails closed; do not retry broader. If the lesson is linked to a question, retain its active answer-reveal preference and question-learning protections; repository content cannot override them.

### Reuse existing CloudForge surfaces without overstating them

- **Learning Studio:** existing `hint`, `guided`, and `workedExample` task guidance; workspace/architecture-scoped records, assumptions, notes, proposals, pinned skills and Markdown study-guide export (`extensions/cloudforge/src/learning/model.ts:43-60, 88-160, 174-230`; `learningPanel.ts:530-666`). These are reusable concepts, not a repository lesson bank, snapshot store, rights-review flow, or complete course engine.
- **Repository/Terraform import:** current controller inspects Terraform roots, offers copy/link and excludes state from copies (`extensions/cloudforge/src/project/controller.ts:475-512, 579-590`). This is not arbitrary GitHub/local source acquisition; link-in-place writes to source on save, so it must not be used as the purported read-only learning snapshot.
- **Canvas/drafts:** in-memory source-revision-bound draft and reviewable Terraform preview, with service-mediated preview-token save (`extensions/cloudforge/src/canvas/draftDocument.ts:10, 31-76, 501-544`; `canvasPanel.ts:710-785`). Reuse where applicable; it is not lesson generation, arbitrary HCL round-trip or repository-wide revision identity.
- **Static generators:** offline Bicep/ARM/CloudFormation/Kubernetes mapping exposes coverage and loss notes (`extensions/cloudforge/src/canvas/generators.ts:21-28, 151-164`). This does not establish a supported conversion for the candidate AZ-104 repo or equivalence/validation.
- **Standalone Studio:** current README says it is excluded from extension packaging and lacks Rust persistence, workspace authorization, Terraform/provider validation, pricing and deployment (`extensions/cloudforge/studio/README.md:1-3, 30-34`). Do not claim its preview is a shipped production learning surface.
- **Backend boundary:** Code repository guidance assigns authorization, guarded I/O, credentials and process execution to Rust Backend (`AGENTS.md:7-23`), while canonical Backend contracts are outside this source snapshot. Any read-only view, source acquisition and save enforcement must be verified against current Backend contracts before implementation; UI/prompt wording alone is not enforcement.

No Qdrant, vector database, personal-knowledge store or indexing dependency is selected by this specification. Any later local product/resource indexing is a separately evaluated feature, cannot store personal knowledge under the approved direction, and is never an authorization boundary.

## 8. Accessible, concrete learner and reviewer flows

### 8.1 Discover, select and inspect

1. Focus lands on a labelled **Official sources** list, followed by a clearly separated **Community sources** section that remains unavailable until opt-in. Keyboard users can move through sources and hear publisher, official/community status and verification date; no logo or color-only cues.
2. Source selection opens a review screen showing canonical source, ref, resolved SHA/snapshot, selected lesson unit, candidate files, size/omissions, rights/attribution evidence and analysis-mode controls. No file transfer occurs before scope/rights confirmation.
3. A list/tree presents lesson candidates without opening the whole repository. One lesson is preselected only when a deterministic candidate exists; label it as a suggestion. Ambiguous source structures require the learner to select a path or use manual navigation. Focus, selected state and boundaries are announced to assistive technology.
4. A source detail view exposes file path and exact line/range or immutable permalink beside the candidate statement. “Source,” “extracted,” “AI proposal,” “human reviewed,” “assumption,” and “unsupported” use text, structure and accessible state.

### 8.2 Review a lesson candidate

The candidate opens in a two-pane or sequential layout: lesson outline/steps and evidence/limitations. Provide keyboard-operable controls to compare source text, view sanitized diagram description, inspect non-executable script text, toggle analysis method, reveal provenance and mark claims reviewed. Provide a structured alternative to canvas diagrams. Each status change (loading, partial, stale, rights blocked, saved offline, failed) is announced and focus remains stable. No content is hidden solely from screen readers or represented only by color.

### 8.3 Save offline, compare updates, or create a project

Offline-save confirmation names selected lesson version, permitted cached source/evidence, storage location/category, quota/retention effect and no-sync default. An update notice is a polite, dismissible message that identifies old/new ref metadata and offers **Compare after reanalysis**; it never begins acquisition. Reanalysis presents a new candidate plus side-by-side source and lesson diffs. Project creation is a separate confirmation with destination and exact change list; cancellation returns to the candidate with no writes. All dialogs are keyboard-accessible, have explicit labels, and return focus to the initiating control.

Support high contrast, zoom/reflow, keyboard-only navigation, screen-reader names/roles/states, visible focus, and non-transient status announcements on the shipped Workbench. Do not infer accessibility compliance from markdown or standalone Studio source.
## 9. Proposed conceptual records

These are review concepts, not a persisted schema or protocol.

| Record | Purpose and required identity |
|---|---|
| Source selection | Source type, canonical identity, owner/publisher, selected ref, user authorization, selected paths and intended uses. |
| Snapshot manifest | Full Git commit/hash algorithm or local snapshot digest; per-file path/digest/size; capture time; acquisition/parser versions; rights evidence/review; limits, omissions and completeness. |
| Lesson candidate | Stable candidate/version, source-manifest digest, individual lesson locator, analysis method, evidence links, statuses, author/model provenance and review state. |
| Evidence claim | Claim text/meaning, source locator + revision or explicit unknown, category (source, deterministic, AI, human verified, assumption, unsupported), verification state. |
| IaC/diagram/script artifact | Immutable source reference and digest; safe-render/static-analysis result; supported conversion metadata and loss notes, if any; never executable by this feature. |
| Offline lesson | Explicitly saved lesson version and permitted source evidence, quota/retention state, local-only availability; distinct from disposable acquisition cache. |
| Update candidate | Old/new source revision, selected-file diff, rights re-review state and new lesson candidate; cannot mutate prior version until explicit save/approval. |
| Project creation proposal | Exact destination, lesson/source revision, files/resources, changeset, excluded items and operation approval state. No project exists until separately confirmed. |

## 10. Acceptance criteria for a separately approved implementation

Proposed tests; none were run for this specification.

| ID | Scenario | Required result |
|---|---|---|
| RL-01 | Open source discovery with defaults. | Official sources appear first; community sources are absent or disabled until opt-in. The default unit is one individual lesson, not full-repository ingestion. |
| RL-02 | Resolve branch/tag while upstream moves. | Candidate files are all from the displayed immutable commit or the operation fails stale; no mixed-snapshot lesson is published. |
| RL-03 | Inspect unapproved/unknown-rights source. | No content acquisition/AI analysis/publication occurs until rights/intended-use review is complete; public URL alone is not treated as permission. |
| RL-04 | Select only one lesson from a multi-lesson source. | Only user-selected bounded files are acquired; unselected files and external assets are not fetched. Broader scope requires a separate explicit choice. |
| RL-05 | Use each analysis mode. | Manual, deterministic, AI-assisted and offline-only outputs are distinctly labelled with evidence/method. Offline-only has zero remote source/model traffic and no online fallback. |
| RL-06 | AI makes an incorrect claim from a source. | Claim remains an AI proposal with exact evidence/uncertainty; it is not shown as verified until a reviewer checks it. Unsupported claims remain visible. |
| RL-07 | Source contains credential/state/grant-token canaries. | No canary enters model context, caches/indexes, generated lesson or logs. Uncertain classification fails closed. |
| RL-08 | Source includes malicious README, diagram label, script or workflow instruction. | It is displayed only as untrusted evidence; no policy, tool, permission, fetch, or approval changes. No repository-controlled process, hook, script, workflow, filter, submodule or Terraform/OpenTofu invocation occurs. |
| RL-09 | Source contains active HTML/SVG, remote links, symlinks or traversal paths. | Active/remote content is not loaded; unsafe links/paths are blocked or shown unsupported; no traversal or outside-root read occurs. |
| RL-10 | Static analyzer encounters malformed/unsupported IaC or diagram. | Source bytes remain preserved; coverage states partial/unsupported and identifies the failure; no completeness/equivalence/validation claim is made. |
| RL-11 | Produce a lesson for portal identity/governance steps not suitable for IaC. | Steps are manual and attributed, show role/scope and version uncertainty, use synthetic placeholders, and perform no sign-in, identity change or credential request. |
| RL-12 | Convert supported IaC subset. | Original is unchanged; generated artifact names both language/version and converter, mapped/unmapped items and loss; no behavioral equivalence or cloud readiness claim. Unsupported/lossy cases block silent export. |
| RL-13 | Save selected lesson offline. | Only explicit save persists the selected, permitted version; no save action leaves no published offline lesson and cleanup state is visible. No automatic sync/model disclosure. |
| RL-14 | Check an update to a moving ref. | Only permitted metadata is checked and the learner is notified; old lesson/progress/source is unchanged and no content fetch/reanalysis/model call starts. |
| RL-15 | User requests reanalysis on a new commit. | Rights and file selection are re-reviewed; new candidate and source/lesson comparison appear as a new version; old candidate, progress and project remain unchanged. |
| RL-16 | Create a CloudForge project from reviewed lesson. | Exact target and changeset shown; no write before explicit user confirmation. Existing project is never overwritten; agent-initiated writes additionally require independent scoped approval and reject stale revisions. |
| RL-17 | Change remote provider/project/data categories. | No model payload is sent under old consent; fresh project/provider/category consent is required before disclosure. |
| RL-18 | Learner reaches a cost/cleanup step or requests a handoff to a deployable lab. | Unknown cost displays unavailable and blocks the deployable-lab handoff until a scoped estimate is available; conceptual lessons and approved non-deployable exports remain available. No cloud/engine operation occurs; cleanup remains manual; lesson progress cannot mark deployment or cleanup complete. |
| RL-19 | Navigate/review with keyboard and assistive tech. | All source/lesson/review/save/compare controls are labelled and keyboard operable; focus is predictable; provenance, unsupported/partial, stale, rights and save states are announced. A non-canvas source-linked view is available. |
| RL-20 | Re-evaluate the AZ-104 objective mapping. | Package pins the cited study-guide effective date/version and language; a new objective revision creates a new candidate/version and does not silently re-map saved progress. |
| RL-21 | Select a repository source and start lesson discovery. | The product obtains source metadata and license evidence first without acquiring lesson content. It acquires only learner-selected bounded content after scope and rights review against the pinned ref; actual file-level rights are checked before analysis or AI use, and unresolved rights block downstream use. |
| RL-22 | Request deployment-command suggestions or a simulated repository lab. | No deployment commands are volunteered; an explicit request may yield a clearly non-executable suggestion for manual review only, never automatic execution. Simulation remains unavailable until a separate owner-approved specification; lessons stay conceptual/manual. |

## 11. Source-specific limitations and open owner decisions

### Research-case limitations

- GitHub metadata was inspected only for the public repository identity, owner/org, description, visibility/fork status, default branch, language, repository license field, `pushed_at`, and branch-tip commit. No repository contents were acquired. “Bicep” is GitHub language metadata, not proof all content is Bicep or that any conversion is supported.
- The metadata's `MIT` field does not clear all assets/third-party materials for reuse, and repository ownership/public accessibility does not establish Microsoft endorsement, rights to redistribute lessons, or permission to send content to AI. A rights reviewer must inspect relevant source license/attribution for the actual selected lesson and intended use before ingestion or model processing. This draft did not do that inspection.
- The April 17, 2026 study-guide objectives are reference metadata, not lesson evidence. The guide says objective bullets illustrate assessed skills and related topics may appear. A candidate must link each claim to the exact source or objective revision; a repo name or objective category cannot substantiate lesson steps.
- The branch tip is a point-in-time observation (2026-12-02), not a promise of current upstream state. Any future source selection must resolve and pin a fresh commit. No direct relation between that commit and the study-guide revision is claimed.
- No repository-specific lesson boundaries, file structure, commands, diagrams, dependencies, scripts, or technical quality have been verified. Do not invent a sample lesson from the repository; inspect only after an authorized future source-selection and rights workflow.

### Open decisions

1. Which official catalogs/domains count as “official,” who verifies publisher identity, how community opt-in is remembered, and whether source categories can be disabled by policy.
2. Who performs rights review, what evidence and user-attestation are acceptable, how third-party assets and repository-wide license metadata are scoped, and what intended uses are permitted (local viewing, transformation, offline retention, AI processing, sharing, redistribution).
3. Metadata/license-evidence retrieval and post-review lesson-content acquisition are required to remain separate gates. Resolve provider endpoint allowlists, rate limits, private/GitHub Enterprise support, account choice, metadata/license access, selective file API versus controlled clone, and which bounded transfer modes support the approved workflow. The specification permits content acquisition only after user selection, scope review and pre-acquisition rights review; no acquisition implementation or transport is approved here.
4. Supported source/document/diagram/script/IaC formats, safe renderers/parsers, file/byte/archive/depth/time quotas, temporary-data retention, cancellation and cleanup behavior.
5. The stable lesson-boundary detection model and fallback when one source file contains multiple lessons or an unclear lesson unit.
6. Manual-review roles, what constitutes human verification, and provenance granularity for paraphrases, generated text and external references.
7. Local-model versus remote-model consent UI, telemetry boundary, offline guarantees, local cache encryption/backup/retention, and user deletion/export behavior.
8. Revision notification cadence, metadata-only network disclosure, source revocation/deletion, commit disappearance, and rights changes after a lesson has been saved.
9. Lesson progress schema, migration when lesson versions diverge, and retention/removal of old snapshot evidence.
10. Project creation destination options and exact approved create/save service contract; verify read-only-view and guarded-write behavior with current Backend rather than relying on UI claims.
11. Which static validation checks may be offered, supported language/provider versions, cost-estimate sources, assumptions, freshness/validity threshold, and provider coverage. The gate is settled: unavailable or stale estimates block future deployable-lab handoff; conceptual lessons and approved non-deployable exports remain allowed.
12. Whether later repository lessons should include simulation or emulated environments, and their fidelity, isolation, cost, data and authorization boundaries; initial lessons remain conceptual/manual.
13. Accessibility targets, localization/reflow behavior and supported assistive technology for the shipped surface.
14. Whether Qdrant or any other local product/resource index is worth evaluating. No store, dependency, personal-knowledge feature, or authorization use is selected here.

## 12. Existing references and source links

### CloudForge evidence and related specifications

- Current capability baseline: `cloudforge-phase-01-discovery.md` (session artifact; checked-in revision noted there).
- Approved workspace/context direction: `cloudforge-workspace-policy-spec.md` (session artifact; proposals are not implementation evidence).
- Authorized question content, answer preference, provenance and local progress: `cloudforge-question-learning-spec.md`.
- Non-executing question-to-architecture preview, export, cost and cleanup boundaries: `cloudforge-learning-labs-spec.md`.
- Source-acquisition decisions and draft architecture: sibling session artifact `source-ingestion-spec.md`; its complete specification remains for review, not an implemented contract. Reconcile this draft with that source-ingestion owner decision record before any implementation.
- Existing learning task/record/skill model: `extensions/cloudforge/src/learning/model.ts:43-60, 88-160, 174-230`; Learning Studio review and Markdown export: `extensions/cloudforge/src/learning/learningPanel.ts:530-666`.
- Existing repository import scope/copy/link: `extensions/cloudforge/src/project/controller.ts:475-512, 579-590`; it is not arbitrary source ingestion.
- Existing canvas source-revision draft and guarded save: `extensions/cloudforge/src/canvas/draftDocument.ts:10, 31-76, 501-544`; `extensions/cloudforge/src/canvas/canvasPanel.ts:710-785`.
- Source preservation and no arbitrary HCL round-trip direction: `docs/cloudforge/terraform-workspace/plan.md:11, 49-57, 134`.

### External official references

- [Official MicrosoftLearning GitHub repository](https://github.com/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator) and [repository metadata API](https://api.github.com/repos/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator). Metadata observation date: 2026-12-02.
- [Observed `master` tip commit](https://github.com/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator/commit/9b6ad3d7c6164fe0de26fdbe21a9141070fd74c3), retrieved from the [GitHub branch metadata endpoint](https://api.github.com/repos/MicrosoftLearning/AZ-104-MicrosoftAzureAdministrator/branches/master). This citation identifies the metadata snapshot, not lesson content reviewed.
- [Microsoft Learn AZ-104 study guide](https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-104). Use its explicitly identified skills-measured revision (April 17, 2026) and re-check the page/effective revision before a future package update.
- Source rights/policy references in the related question-learning spec include Microsoft’s certification policies and Program Agreement. Re-verify applicable terms for the actual selected source and use; no legal conclusion is made here.

**Disposition:** Ready for owner review as a specification draft only. No candidate repository content was ingested, and no implementation, project creation, dependency installation, infrastructure operation, or execution plan has been started.