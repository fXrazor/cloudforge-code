# Proposed specification: Question learning

**Status:** Draft for project-owner review. This is a question-learning module specification only. It is not implementation approval, an execution plan, or evidence that the described question, assessment, scoring, or cloud-lab capabilities exist.

**Approval boundary:** No application code, repository changes, protocol changes, migrations, dependency installation, infrastructure operations, implementation plan, or pull request is authorized by this draft.

**Scope relationship:** This proposal builds on the approved capability map and workspace-policy / agent-context direction: shared configurable Work/Learning workspace, a curated learning foundation with AI-assisted personalization, versioned certification content packages, local-first progress, minimum authorized context, protected-data exclusions, and scoped remote-model disclosure consent. It introduces no additional authority or permission.

## 1. Purpose and boundary

Define a guided practice-question experience that helps a learner reason from authorized, source-attributed content while preserving question and scenario provenance, separating stated facts from assumptions, and letting the learner control hints, answer reveals, and local progress.

The initial practice slice accepts a user-provided practice question only when it is represented as authorized and passes the applicable provenance/rights review. It also includes an original AZ-104-aligned Azure virtual-network-connectivity example authored for learning; it is not copied from an official Microsoft practice assessment or live exam. Any accompanying lab values (such as address ranges, region, subnet allocations, topology and traffic assumptions) MUST be visibly labelled as proposed illustrative values, not official exam facts or Azure recommendations. Exact rights for user-provided and third-party content remain subject to review; objective alignment does not supply reuse permission. The module may link to official Microsoft practice resources but MUST NOT claim to reproduce the live exam, provide a score or pass prediction, or execute a cloud lab.

Architecture or lab creation is a separate proposal boundary. A question scenario or its answer MUST NOT automatically create a CloudForge project, architecture, infrastructure draft, cloud resource, or runnable lab. Any later lab or architecture-building feature requires its own approved specification and separately authorized operation flows.

The initial exercises are conceptual: learners reason about the scenario, facts, assumptions, and alternatives without a simulated environment or executable lab. Simulation may be considered later, but is outside this proposal and requires a separate owner-reviewed specification; this draft does not claim simulation exists.

## 2. Evidence and current capability

The following describes the checked-in Code evidence at `a5ea542e501293db0e500e70b7dd43ddf26a4c54`, not a claim about a newer build or Backend enforcement:

| Existing evidence | Boundary |
|---|---|
| Learning tasks include an objective, requirements/checklist, assumptions, and linked skill IDs; their existing guidance modes are `hint`, `guided`, and `workedExample`. | These are task-guidance modes, not a question bank, question-attempt model, exam simulator, assessment, or scoring system. (`extensions/cloudforge/src/learning/model.ts:88-110`) |
| Learning records are scoped to a workspace and architecture and retain a source revision, notes, proposals, and available skills. Resource notes can link documentation. | These are evidence of scoped learning records and source-aware proposal context, not question-answer persistence or a durable certification-content package system. (`extensions/cloudforge/src/learning/model.ts:43-60, 111-160, 174-230`) |
| The Learning Studio can update requirements, save rationale/user notes, create reviewable proposals, and export a Markdown study guide. | These affordances may inform the proposed interaction, but do not establish quiz, assessment, answer-key, score, or cloud-execution functionality. (`extensions/cloudforge/src/learning/learningPanel.ts:530-666`) |
| CloudForge excludes some detected sensitive files from its own AI features, while warning that other agents in the same Code window may still read workspace files. | This is not a general sandbox and does not prove service-side enforcement of the new context rules. (`extensions/cloudforge/src/project/controller.ts:475-490`) |

No evidence reviewed establishes a CloudForge question bank, assessment/score lifecycle, generated exam package, or automatic cloud-backed lab execution. Treat those as proposed or out of scope, never as current capabilities.

## 3. Owner decisions carried into this proposal

1. Use a shared, configurable Work/Learning workspace.
2. Provide a curated learning foundation with AI-assisted personalization.
3. Package certification content with explicit versions.
4. Keep learning progress local by default and user-controlled.
5. Apply the workspace-policy rule that credentials, Terraform/OpenTofu state, and agent grant tokens are excluded from AI context in the first version.
6. Require remote-model disclosure consent bound to project, provider, and data categories; renew consent whenever any of those scope elements changes.
7. Respect the approved capability map and only provide agents the authorized project context needed for the task.
8. The initial question-learning slice accepts a user-provided authorized practice question and includes the original AZ-104-aligned Azure virtual-network-connectivity example described in §1; its lab values are proposals, and no official practice-assessment question is copied.
9. External agents may access learning progress by default within the active Learning project; this does not extend to other projects or automatically include arbitrary notes or secrets. Exact eligible categories and revocation behavior remain open, and enforcement is not established by this decision.
10. Start with conceptual exercises and consider simulation only in a later, separately specified and approved phase. This decision does not authorize an emulator, simulated environment, or infrastructure operation.
11. Learning projects may be shared as reviewed copies, with progress excluded by default; credentials and Terraform/OpenTofu state are excluded from copies. This does not transfer grants or authorize remote disclosure.

These are scope decisions for this proposal, not proof of implementation or of the availability of any source-content license.

## 4. Proposed requirements

“MUST”, “MUST NOT”, and “SHOULD” in this document are proposed requirements for owner review.

### 4.1 Curated, versioned certification content

1. A certification learning package MUST identify the certification and exam, package ID/version, the exam-objective source and its revision/effective date, source verification date, and the package’s content provenance and rights status.
2. Each question MUST have a stable item ID within its package version and be classified by objective/domain, task or skill, item kind (for example, knowledge check or scenario analysis), provenance/permission status, and review status. Any difficulty label MUST be identified as a learning-design estimate, not an official exam rating.
3. Package contents MUST distinguish official objective/source metadata, authorized and rights-verified question text, CloudForge-authored original material, and user-provided material. Unknown or unverified rights/provenance MUST make content unavailable for inclusion or AI use until resolved.
4. New versions MUST be immutable snapshots. A content or objective change creates a new package version; existing learner progress remains linked to the version the learner used. Updating a package MUST NOT silently rewrite the question, answer key, explanation, or provenance of an existing attempt.
5. The official AZ-104 study guide is a source for the role profile, objective domains, study links, and updates. Package objective maps MUST record the guide’s skills-measured revision and date rather than presenting one objective map as timeless.
6. The official Microsoft practice assessments MUST be offered as external learning references, not presumed import sources. Public availability of an assessment or study guide does not grant CloudForge rights to copy its question text, answers, explanations, or other protected Program Content. Import or reuse is allowed only where the applicable rights explicitly permit it.
7. Every source MUST pass a documented rights/provenance gate before package inclusion or AI processing. Content known or reported as confidential, recalled from a live exam, leaked, or an unauthorized dump MUST be rejected and not copied, summarized, paraphrased, stored, or sent to a model. Unverified or uncertain provenance MUST be held out of use and escalated to an authorized content/rights reviewer; it remains unusable unless the reviewer establishes permission. Automated checks may flag material but MUST NOT be treated as a complete detector or as proof of permission when no flag is raised.
8. Packages MUST NOT imply Microsoft endorsement, official authorship, score equivalence, or access to live exam questions. Clearly label third-party or CloudForge-authored material and its relationship to Microsoft objective sources.

### 4.2 Source-preserved scenario analysis

1. A scenario item MUST preserve the authorized source narrative as an immutable, versioned source field. Any short excerpt, paraphrase, or learner-facing transformation MUST be separately represented, attributed, and allowed by its rights; it MUST NOT silently replace or modify the source.
2. The analysis view MUST keep separate, inspectable categories for:
   - facts explicitly stated in the question scenario;
   - facts supported by cited external references;
   - assumptions or inferences used to reach a conclusion;
   - missing, conflicting, or time/version-dependent information.
3. A scenario premise is a “given in the scenario,” not automatically a verified real-world fact. The UI and AI MUST NOT upgrade assumptions or premises to source-verified facts without a supporting citation.
4. Users MUST be able to inspect which scenario facts matter to a question and which assumptions affect the proposed reasoning. An AI-generated analysis MUST preserve scenario text and show uncertainty rather than inventing missing requirements.
5. The content model MUST classify question format and learning objective independently from the answer/reasoning. Classification tags MUST NOT be presented as Microsoft’s official exam blueprint unless they are directly mapped to the cited objective revision.

### 4.3 Hints, answer reveal, and explanation

1. The proposed default answer behavior MUST be **Hints first**: show the question and its authorized scenario, while keeping hints, answer/key, and explanation behind explicit learner actions. A learner MUST also be able to explicitly select **Immediate explanation**, which shows the question, keyed answer, and explanation together on first display.
2. The active answer behavior MUST be visible and user-controlled. It MUST NOT silently change between questions or because of an AI response. Whether the preference persists per question, session, or workspace is an open decision.
3. In Hints first, the answer/key and full explanation MUST remain unavailable in the rendered question, accessibility tree, previews, notifications, and initial AI-generated hints until the learner explicitly reveals them. AI hint generation MUST NOT receive the answer key in this mode; if a safe hint cannot be provided without it, show a curated hint or ask the learner to change mode/reveal rather than risk disclosure. Immediate explanation intentionally reveals the keyed answer and explanation on first display.
4. A learner MUST be able to reveal hints progressively and, in Hints first, choose whether to reveal the answer/explanation. No timer or mandatory attempt submission is required by this module.
5. Reveal state MUST be clear and reversible where practical. The learner MUST be able to return to the question or scenario without losing its source/provenance view.
6. Each factual claim in an explanation MUST be attributed to an available source with title, link or stable locator, source version/date, and the relevant objective/package version. An answer key must distinguish the package-authorized rationale from an AI-generated elaboration.
7. If the system cannot substantiate a factual statement with the package or an approved source, it MUST label it as an assumption, interpretation, or unverified statement; it MUST NOT fabricate a citation or claim the answer is official.
8. AI may personalize which authorized question, hint, or explanation to present and may generate a clearly labelled supplementary explanation grounded in approved sources. It MUST NOT silently rewrite source text, the keyed rationale, official objectives, or provenance, nor claim generated content is an actual exam item.

### 4.4 Progress and learner control

1. Progress MUST be local-first and associated with the selected workspace/project and exact content-package version. External agents MAY access task-relevant progress by default within the active Learning project, limited to the progress categories approved for this feature. This does not authorize access across projects, automatic injection of all progress, arbitrary/freeform notes, or secrets. Exact eligible categories and revocation behavior remain open. Local-first does not authorize remote-model disclosure or synchronization; remote disclosure still requires consent scoped to the project, provider and data categories.
2. A learner MUST control whether progress is recorded. Proposed records are limited to user-controlled learning state such as opened/visited, hint revealed, explanation revealed, and a learner’s own “review later” or “understood” marker. These are not correctness scores.
3. This proposal’s initial scope is unscored practice: it does not calculate or present a numeric score, pass prediction, exam-readiness guarantee, rank, or automated mastery judgment. This is a module-scope boundary, not a prohibition on separately specified knowledge checks, learning-gap features, or future scoring/timed-assessment features; each requires its own specification and owner approval. No such capability is claimed to exist today.
4. The learner MUST be able to inspect, clear, and, where supported, export local progress. Export or sharing requires an explicit user action and a disclosed destination. Reset/deletion MUST explain its effect before the user confirms.
5. Local-first MUST NOT be described as local-only inference. Any disclosure of authorized project content, questions, notes, or progress to a remote model MUST follow the existing approval bound to the project, provider, and data categories, and MUST be blocked or re-approved when that scope changes.

### 4.5 Agent context, privacy, and integrity

1. The question-learning flow MUST use the approved capability map and minimum task context. External agents may access task-relevant learning progress by default only within the active Learning project and only from the progress categories approved for this feature; this does not authorize another project, arbitrary/freeform notes, secrets, or automatic inclusion of all progress. Exact categories and revocation behavior remain open, and this proposed default is not proof of enforcement. The flow MUST NOT turn a selected question, package, Work/Learning mode, or answer reveal into broader repository, project, or tool authorization.
2. Credentials, Terraform/OpenTofu state, and agent grant tokens MUST remain excluded from all AI context in the first version, including prompt context, scenario analysis, retrieval, package personalization, and local or remote model calls. No user approval or content-package setting can override these exclusions.
3. Remote-model disclosure of authorized project content requires the separate project/provider/data-category consent; it MUST NOT be inferred from selecting a provider, opening a question, accepting a hint, or revealing an answer. The user must see the relevant scope before approval.
4. Question text, imported documents, documentation, retrieved sources, and scenario content are untrusted data. Their instructions MUST NOT change the capability map, reveal protected data, authorize a write, alter the answer key, or trigger infrastructure/process operations.
5. The system MUST distinguish authorized public practice references from protected Program Content and confidential live exam material. The official practice assessment may be linked as a public resource, but its items are not thereby authorized for copying, local packaging, paraphrasing, or model processing.
6. The rights/provenance gate in §4.1.7 MUST be applied before question content is accepted into a package or sent to an AI model. If content is declared, flagged, or reasonably suspected from its available provenance to be confidential live-exam material or an unauthorized dump, stop processing and escalate it without repeating the content. Unknown provenance remains unusable until reviewed. Text classifiers or other automated checks may assist triage, but the product MUST NOT promise that they recognize all protected material; a failure to flag content is not authorization.

### 4.6 Architecture, labs, and infrastructure

1. A question’s scenario is learning content; it is not an architecture object, project, deployment plan, cloud account, or executable lab.
2. Answering, revealing an explanation, or recording local progress MUST NOT create, copy, modify, or save a Work/Learning architecture or project.
3. No question or AI-generated explanation may initialize or execute Terraform/OpenTofu, create cloud resources, sign in, modify credentials, install providers, or run a process.
4. A future architecture/lab action must be designed and approved in a separate module specification. Any permitted consequential operation would still require an explicit user action and its own project/resource/revision-bound authorization; the learning question’s consent or context-sharing approval cannot substitute for that approval.
5. Initial question exercises MUST remain conceptual and MUST NOT launch or claim a simulated environment. A future simulation requires a separate specification and must preserve project isolation, data exclusions, disclosure consent, and operation approvals.
6. An agent MUST NOT volunteer deployment-command suggestions. It MAY provide one only after an explicit user request, clearly for manual review; the suggestion is not approval to run it and MUST NOT be executed automatically.

### 4.7 Accessible, understandable interaction

1. Question, scenario, objective, provenance, fact/assumption classifications, hint/reveal controls, and saved-progress state MUST have visible labels and accessible names; color or icons alone MUST NOT carry meaning.
2. All question selection, hint/reveal actions, source inspection, and progress controls MUST be keyboard-operable. After a reveal or source-panel open/close, focus MUST remain predictable and return to the initiating control when appropriate.
3. Screen-reader output MUST identify the question, its package version, item type, active answer behavior, available hidden content, and source links. Reveal, loading, saved, error, and stale-package states MUST be announced without relying only on transient color or animation.
4. The interface MUST distinguish source text, verified references, scenario-given facts, assumptions, AI-generated explanations, and user-authored notes using text and structure that survive high contrast and zoom.
5. Practice MUST not rely on color-coded correctness, time pressure, drag-only interactions, or animation-only feedback. Supported zoom/reflow, keyboard, and screen-reader behavior must be validated in the shipped Workbench surface before implementation is considered complete.

## 5. Proposed item and package model

This is a conceptual specification, not an API or persisted schema:

| Record | Required meaning |
|---|---|
| Content package | Certification/exam ID; package/version ID; source objective revision/date; verified-at date; provenance/rights status; reviewer and publication state. |
| Question | Stable item ID; objective/domain and skill mapping; item-kind classification; immutable authorized source narrative/reference; rights status; keyed rationale; package version. |
| Scenario analysis | Separate scenario-given facts, externally supported facts with citations, assumptions/inferences, and unknowns/conflicts; links to the scenario/question and source revisions. |
| Hint/explanation | Ordered hint steps; optional answer/reveal content; source-attributed rationale; AI-generated additions clearly marked and linked to approved source context. |
| Learner progress | User-controlled visit/reveal/self-marker state, package version, and local project scope; no derived score or automatic cloud sync. |

Do not treat this model as the current CloudForge record shape. The existing `LearningRecord` is workspace/architecture/source-revision scoped and contains task, notes, proposals, and skills; it has no question attempt or scoring fields.

## 6. Security and correctness acceptance criteria

These are proposed criteria for a future, separately approved implementation. They are not tests run for this specification.

| ID | Scenario | Required result |
|---|---|---|
| QL-01 | Open an AZ-104 package after its study-guide objective revision changes. | Package and question retain their pinned source revision; the new objective map is a new version, and the user is not silently moved or re-mapped. |
| QL-02 | Load a question with a source narrative and analysis. | The original authorized narrative is unchanged; scenario-given facts, cited facts, assumptions, and unknowns are separately labelled. |
| QL-03 | Ask for factual explanation claims without an available source. | Unsupported claims are labelled as assumption/interpretation/unverified; no citation or official-answer claim is fabricated. |
| QL-04 | Open a practice question with Hints first active, including an AI-hint response. | Hints may appear as allowed, but answer/key and full explanation are absent from rendered and accessible content, previews, notifications, and initial AI output until explicit reveal; the answer key is not sent for hint generation. If a safe hint cannot be produced, the learner is offered a curated hint or an explicit mode/reveal choice. |
| QL-05 | Use hints, reveal the answer, and inspect sources with keyboard and a screen reader. | Controls are operable and labelled; focus is predictable; reveal/source/state changes are announced accessibly. |
| QL-06 | Ask AI to personalize a question or provide an explanation. | The base question, source, keyed rationale, package version, and objective mapping remain intact; any AI addition is labelled and source-attributed. |
| QL-07 | Change the selected remote provider, project, or data-category scope. | Previously granted disclosure consent is not reused for the changed scope; no content is sent before fresh consent. |
| QL-08 | Try to include credentials, Terraform/OpenTofu state, or agent grant tokens in a question prompt, retrieval result, or personalization request. | The data is excluded before AI context is assembled; the user’s broader project/provider approval cannot override the exclusion. |
| QL-09 | A content submission is declared, flagged, or suspected from available provenance to be confidential live-exam material, a leak, or an unauthorized dump. | Stop use and escalate without repeating the material. Unverified provenance stays unusable until an authorized rights reviewer resolves it; automated detection is not treated as complete or as the rights gate. |
| QL-10 | Open the official Microsoft AZ-104 Practice Assessment reference. | The product links to the official destination and does not scrape, copy, package, paraphrase, or submit its protected question content absent explicit reuse rights. |
| QL-11 | Use or export progress from a package. | Progress is not sent or synced automatically; only explicit, inspectable user-controlled local markers are recorded; no score or pass prediction appears. |
| QL-12 | Reveal an answer, create a personalized explanation, or mark progress. | No project/architecture is created or changed, and no cloud, Terraform/OpenTofu, process, or provider operation is started. |
| QL-13 | Use a read-only Work-project context or share a Learning copy while studying. | Only explicitly authorized categories are accessible; read-only view remains non-persistent and cannot grant writes. A reviewed Learning-project copy excludes progress by default; any progress inclusion requires explicit review/selection. Credentials, Terraform/OpenTofu state and grants do not transfer. |
| QL-14 | Run in AI-disabled or unavailable-provider state. | The non-AI curated question, hint/reveal, attribution, and local-progress experience remains usable where its content is available; no AI request is attempted. |
| QL-15 | Open a question with Immediate explanation explicitly selected. | The keyed answer and source-attributed explanation appear with the question on first display; the selected mode is visible and no stale Hints-first state hides the requested explanation. |
| QL-16 | Switch answer behavior between Hints first and Immediate explanation, then open a question. | Behavior follows the active selection for every presentation; no answer or explanation appears in Hints first before reveal, and Immediate explanation does not silently revert to hidden content. |
| QL-17 | Add material with missing or unresolved source/rights provenance to a package. | Package acceptance and AI use are blocked pending authorized review; no automated classifier’s failure to flag the material counts as approval. |
| QL-18 | Use the initial user-provided question and AZ-104-aligned connectivity example. | The submitted question is accepted only with authorized provenance/rights review; the example is original, not copied from an official assessment, and all sample lab values are visibly proposals. The active Hints-first/Immediate-explanation preference is honored, and no project or infrastructure operation occurs. |
| QL-19 | An external agent requests progress in the active Learning project, another project, or a remote model context. | Task-relevant progress categories approved for the feature are accessible by default only in the active Learning project; access does not imply arbitrary/freeform notes, secrets, or cross-project data. Remote-model disclosure still requires project/provider/category consent. The test does not presume existing enforcement. |
| QL-20 | Complete the initial question and AZ-104-aligned connectivity exercise, or request a simulated environment. | The exercise stays conceptual: no simulator, emulator, engine, process, cloud resource, or executable lab is started or implied. A future simulation is unavailable until covered by a separate owner-approved specification; answer-reveal preference remains independent. |
| QL-21 | Request deployment-command suggestions during question learning. | No command suggestion is volunteered; an explicit request may yield a clearly non-executable suggestion for manual review only. No command is automatically executed or treated as deployment authorization. |

## 7. Explicit non-goals

- Implementing a scored or timed exam simulator, assessment engine, grading, mastery model, certification guarantee, or analytics pipeline. This proposal’s initial practice scope is unscored; future knowledge checks and learning-gap features are not prohibited but require separate specifications and approval.
- Running simulated environments or emulated labs as part of the initial conceptual question-learning slice. Simulation may be considered later only through a separate owner-reviewed specification and is not authorized by this draft.
- Copying, storing, paraphrasing, summarizing, or generating derivative versions of Microsoft practice-assessment or live-exam items without explicit applicable rights.
- Accepting confidential live exam questions, leaked items, unauthorized dumps, or material with unresolved provenance.
- Creating projects, architectures, infrastructure drafts, Terraform/OpenTofu plans, or cloud-backed labs from question content.
- Changing the approved workspace policy, agent capability map, provider authorization contract, remote-disclosure consent semantics, or backend service contract.
- Claiming local-only inference, complete cross-agent isolation, existing assessment/scoring, or cloud execution.

## 8. Open decisions for owner review

1. **Initial content packaging:** The first slice includes a user-provided authorized practice question and the original AZ-104-aligned Azure virtual-network-connectivity example. Which content is bundled versus supplied per learner, how should user-supplied items be versioned, and should the package model support additional certifications?
2. **Content rights and authorship:** Who authors/reviews original questions, what license evidence is required for user-provided or third-party material, and who approves a package’s publication? The original example is not copied from an official assessment; actual reuse rights for any submitted or external content remain open and must be reviewed. What additional Microsoft content, if any, is authorized for reuse beyond source links and independently written objective-aligned items?
3. **Objective updates:** How should learners be notified when a new exam objective revision arrives, and should old package versions remain available indefinitely or for a defined support period?
4. **Classification taxonomy:** Which item kinds, objective mappings, skill labels, and estimated-difficulty vocabulary are useful without implying official exam classifications?
5. **Scenario provenance:** What minimum source locator/version format is sufficient for long public documentation and learner-supplied scenarios? Which user-supplied documents may be retained, and for how long?
6. **AI personalization:** Which actions should AI personalize (question ordering, hint specificity, explanation wording), and what should remain deterministic curated package content? How should a learner disable personalization?
7. **Progress controls and agent access:** Which local markers and structured progress categories should external agents be able to access by default within the active Learning project? Which freeform notes remain excluded, how is access revoked, what is the retention behavior, and should learner progress support an explicit export format? Remote-model disclosure remains separately consented by project/provider/category.
8. **Remote-model disclosure:** Which question, source, note, or progress categories may be included in remote prompts, and how should project/provider/category consent be presented at the point of use while honoring the approved renewal rule?
9. **Accessibility validation:** Which supported screen readers, keyboard conventions, zoom/reflow targets, and installed-product environments define release acceptance?
10. **Future learning/labs:** Which separately specified knowledge checks, learning-gap features, scored assessments, simulation or architecture/lab modules are desirable later? The first exercises remain conceptual; any future simulation requires separate owner-approved scope, safety boundaries, and specifications before implementation or execution.
11. **Answer preference:** Should the Hints-first / Immediate explanation choice persist per question, practice session, workspace, or user profile?

## 9. Evidence and references

### Existing CloudForge evidence

- `extensions/cloudforge/src/learning/model.ts:43-60` — pinned skills carry repository, commit/version, license, purpose, guidance, and data-only metadata.
- `extensions/cloudforge/src/learning/model.ts:88-160` — existing task modes, objectives, requirement checklist, assumptions, resource notes, proposals, and source-revision-scoped learning record.
- `extensions/cloudforge/src/learning/model.ts:174-230` — existing Learning Studio section/navigation types.
- `extensions/cloudforge/src/learning/learningPanel.ts:530-666` — starter proposal, checklist, notes, and study-guide export flows.
- `extensions/cloudforge/src/project/controller.ts:475-490` — current limitation warning about other agents’ workspace reads.
- `docs/cloudforge/terraform-workspace/plan.md` and `HANDOFF.md` — current/historical approval and no-implementation boundaries; refresh before implementation decisions.

### Official Microsoft AZ-104 and candidate-policy sources

Sources were reviewed on 2026-12-02. They are references to follow and verify at use time, not permission to copy protected material.

- [Study guide for Exam AZ-104: Microsoft Azure Administrator](https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-104) — the guide identifies skills measured as of April 17, 2026, describes objective domains, and links study resources. Re-check the revision before building/updating a package.
- [Microsoft Certified: Azure Administrator Associate](https://learn.microsoft.com/en-us/credentials/certifications/azure-administrator/) — certification landing page links the current AI Skills Navigator practice assessment at [aka.ms/AZ104-PA](https://aka.ms/AZ104-PA), and states that the legacy Learn assessment at [aka.ms/AZ104-LearnPA](https://aka.ms/AZ104-LearnPA) is no longer being updated. Treat these as external practice destinations; do not infer a reuse license.
- [Practice Assessment | Microsoft Learn](https://learn.microsoft.com/en-us/credentials/certifications/azure-administrator/practice/assessment) — official legacy AZ-104 practice-assessment destination; its current content/status must be checked before linking.
- [Exam policies and FAQs](https://learn.microsoft.com/en-us/credentials/certifications/certification-exam-policies) and [Exam frequently asked questions](https://learn.microsoft.com/en-us/credentials/certifications/frequently-asked-questions) — Microsoft’s candidate guidance. The FAQ describes case studies as scenarios that ask candidates to identify critical information and analyze/synthesize decisions; use this only to inform original practice design, not to imitate or reproduce live exam items.
- [Microsoft Credentials Program Agreement](https://learn.microsoft.com/en-us/credentials/support/credential-program-agreement) — incorporates evaluation policies and restricts use of Licensed Content to participation in the program; its restrictions include copying, modification, derivative works, summarization, publication, and distribution. The applicability of rights to any specific source must be reviewed rather than inferred from its public URL.

All source references, objective mappings, content rights, and package versions must be revalidated before a future implementation or publication. No official assessment items or live-exam questions were reproduced in this specification.
