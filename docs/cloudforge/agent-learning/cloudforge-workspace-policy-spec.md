# Proposed specification: Workspace policy

**Status:** Draft for project-owner review. This is the first proposed module only. It is not approved implementation scope, an execution plan, or evidence that the described controls exist.

**Approval boundary:** The project owner approved proceeding from discovery to specification drafting. No application code, protocol changes, migrations, dependency installation, infrastructure operations, other module specifications, implementation plan, or pull request is authorized by this draft.

**Evidence snapshot:** `fXrazor/cloudforge-code`, commit `a5ea542e501293db0e500e70b7dd43ddf26a4c54` (`fxrazor-cloudforge-discovery`). Backend behavior described as an externally reported risk below was not independently inspected. Reconcile Code and Backend handoffs and current revisions before treating any proposed control as implemented or enforceable.

## 1. Purpose

Define how Work and Learning modes share a configurable CloudForge workspace without confusing presentation choice with authorization, and how an AI agent receives only the project context and capabilities that are authorized for its current task.

This module specifies workspace/mode policy, context scope, permission decisions, operation approvals, safety boundaries, and acceptance criteria. It does **not** specify an agent builder UI, knowledge index, exam or lab model, service protocol, Terraform parser, deployment flow, or detailed implementation plan.

## 2. Evidence and capability baseline

The following are observations from the Code discovery snapshot, not requirements already delivered end to end:

| Observed capability or constraint | Evidence |
|---|---|
| Code OSS is the desktop/UI owner; Rust Backend owns workspace grants, authorization, credentials, guarded I/O, and process operations. | `AGENTS.md:7-23` |
| Projects model local and repository-backed architectures. Repository import inspects Terraform roots, offers copy or link, reports secret findings without displaying values, and warns that other agents in the window may still read repository files. | `extensions/cloudforge/src/project/model.ts:7-32`; `extensions/cloudforge/src/project/controller.ts:475-490, 503-512, 579` |
| Learning tasks, requirement checklists, notes, proposals, and skills are scoped to a workspace and architecture. Existing guidance modes are `hint`, `guided`, and `workedExample`; these are not product-level Work/Learning authorization modes. | `extensions/cloudforge/src/learning/model.ts:43-60, 88-160, 174-230` |
| The CloudForge MCP provider exposes an active architecture scope, requests a grant when an agent connects, and attempts revocation when that scope changes or the provider is disposed. This extension code alone does not establish backend enforcement or effective read-only behavior. | `extensions/cloudforge/src/learning/mcpProvider.ts:40-142` |
| Workbench and canvas design guidance requires one architecture model and semantic undo history across design/configuration projections; presentation state must not create another copy of architecture data. | `AGENTS.md:42-46`; `extensions/cloudforge/studio/README.md:14-16` |
| The historical Code handoff and Terraform/OpenTofu plan snapshot call for explicit trust and authorization boundaries, source-revision identity, and preservation of unsaved user work; the historical snapshot recorded Gate A as open at that time. Later synchronization sessions record user-approved Gate A/B decisions, but those changes are unmerged and are not represented by this checkout. | `docs/cloudforge/terraform-workspace/plan.md:11, 49-56, 71, 120-156`; `HANDOFF.md:125`; later approval status per project-owner/coordinator update |
| The Learning Studio UI warns that CloudForge excludes detected sensitive files from its own AI features but that other agents in the window may still read workspace files. This is not a general agent sandbox guarantee. | `extensions/cloudforge/src/project/controller.ts:475-490` |

The handoff's open-Gate-A wording is a historical snapshot, not the current approval status. Later user-approved Gate A/B decisions supersede that status for the matters they cover; this draft does not ask the owner to approve those decisions again. Their synchronization-session changes remain unmerged, and this checkout does not establish that related code or documentation has landed. The later session contents were not inspected for this draft, so §10 is limited to unresolved workspace-policy questions and must not reopen any decision already settled by those approvals.

### External risk to verify

The coordinator relayed Backend discovery reporting possible discrepancies between read-only MCP grant labels and actual grant behavior. This is unverified in this checkout and is **not** treated as evidence of a security guarantee or a confirmed vulnerability. Until the canonical Backend contract and implementation have been reconciled, this proposal requires authorization to be checked for every operation server-side and does not rely on a grant's `readOnly` label alone. The extension-side grant lifecycle at `extensions/cloudforge/src/learning/mcpProvider.ts:94-128` proves only that the client requests, applies, and attempts to revoke a grant.

## 3. Product-owner decisions carried into this draft

The coordinator relayed these decisions for the specification:

1. Provide a shared, configurable Work/Learning workspace.
2. Isolate Learning projects by default; transitions between isolation and shared project context must be explicit and controlled.
3. Keep learning progress local-first.
4. Give agents a capability map and only authorized project context by default.
5. Require deterministic permissions and fresh per-operation/project/revision approvals for agent-initiated consequential writes, prompt-injection boundaries, and no automatic infrastructure operations.
6. Learning from a Work project may use either a separate Learning copy or a temporary read-only view; each path requires explicit approval.
7. Credentials, Terraform/OpenTofu state, and agent grant tokens are excluded from AI context in the first version, without an approval exception.
8. Disclosure of authorized project content to a remote model requires approval scoped to the project, provider, and data categories; approval must be renewed if any of those scope elements changes.
9. External agents may access learning progress by default within the active Learning project. This does not imply access to another project, automatic inclusion of all progress in every task, access to arbitrary notes or secrets, or verified enforcement.
10. Learning projects may be shared as reviewed copies. A copy excludes learning progress by default; any progress inclusion requires explicit review and selection. Credentials and Terraform/OpenTofu state are excluded from copies, and grants/tokens are never transferred.
11. Begin with conceptual learning exercises; simulation may be considered later in a separately reviewed specification. Agents may suggest deployment commands only after an explicit user request, for manual review, and must never execute them automatically.

These are scope inputs for this draft, not proof of existing behavior. The proposed fresh per-operation approval requirement applies independently to agent-initiated consequential writes; it does not add approval prompts to ordinary direct user edits or local learning-progress updates. A project/provider/data-category consent for remote-model disclosure is a separate scoped authorization and does not authorize an operation or bypass any operation approval. Ambiguities that affect workspace-policy semantics are listed in §10 rather than silently decided here, subject to the later approved Gate A/B decisions described in §2.

## 4. Normative proposed requirements

“MUST”, “MUST NOT”, and “SHOULD” in this document express proposed requirements for owner review; they are not current implementation claims.

### 4.1 Workspace modes and isolation

1. A CloudForge workspace MUST expose configurable **Work** and **Learning** modes. Mode selection MAY affect task guidance, presentation, or eligible capabilities, but MUST NOT itself grant access, change a project’s authorization scope, or execute an operation.
2. Work/Learning mode changes within one shared project MUST retain the same architecture identity and semantic architecture/undo history. Mode-specific presentation state MAY differ; resource, configuration, dependency, validation, cost, or progress facts MUST NOT be copied into a second architecture merely to represent the other mode.
3. A Learning project MUST be isolated from Work project context by default. Opening a Learning project MUST NOT silently attach a Work project’s repositories, files, architecture, credentials, agent grants, history, or knowledge sources.
4. Learning from a Work project MAY use either of two explicitly approved paths:
   - **Separate Learning copy:** create a distinct Learning project containing only the disclosed and approved project data categories. It MUST NOT carry over credentials, Terraform/OpenTofu state, agent grant tokens, or grants.
   - **Temporary read-only view:** expose only the disclosed and approved project data categories to the Learning task for a temporary session/view. It MUST remain read-only, MUST NOT create or persist a copy, and MUST NOT provide a write-capable agent grant.
5. Before either path begins, the user MUST explicitly approve the source and destination/temporary view, the exact data categories and relevant project scope, and any persistence or sharing effects. Cancellation MUST leave both projects, their data, and grants unchanged. The two paths are alternatives; neither may be silently substituted for the other. This context-sharing approval MUST NOT authorize consequential agent writes; any such write remains subject to its independent per-operation approval.
6. Neither path may transfer credentials, Terraform/OpenTofu state, agent grant tokens, or agent permissions. The first-version AI-context exclusions in §4.3 apply even if such data exists in the source project.
7. Users MUST be able to return from a shared presentation to the isolated Learning project without losing its local progress. A project mode change MUST NOT silently delete, move, or overwrite either project.
8. A Learning project MAY be shared by creating an explicitly reviewed copy; it MUST NOT create live shared access or change the source project's isolation. The copy MUST exclude learning progress by default, with any inclusion requiring explicit review and selection of the progress categories. Credentials and Terraform/OpenTofu state MUST NOT be copied; agent grants and tokens MUST NOT transfer. Copy review and progress inclusion do not authorize remote disclosure or consequential writes.

### 4.2 Local-first learning records

1. Learning tasks, checklist state, learner notes, and assessment results (if an assessment feature is separately approved) MUST be stored locally by default and scoped to the specific Learning project.
2. Local-first MUST mean that progress is available without a cloud account or remote sync. It MUST NOT mean that sensitive records are automatically included in repository files, portable bundles, prompts, model requests, logs, telemetry, or synchronization.
3. External agents MAY access learning progress by default within the active Learning project, limited to the minimum task-relevant progress categories approved for this feature. This default is not permission to read another project, arbitrary workspace files, unrestricted/freeform notes, or secrets, and does not mean all progress is injected into every task. Exact eligible categories and access revocation behavior remain open decisions. Reviewed project copies MUST omit learning progress by default; any progress included in a copy requires explicit review and selection. Exporting, syncing, or disclosing authorized content to a remote model remains a separate, visible choice; remote-model disclosure MUST follow the scoped approval rule in §4.3.
4. Learning progress MUST survive closing/reopening a project within the supported local storage lifecycle. Project deletion, reset, or transfer MUST make the effect on progress clear and require confirmation where data is lost or moved.
5. The storage owner, encryption-at-rest expectations, backup/restore behavior, retention, and project deletion semantics are open decisions; do not imply guarantees until they are verified and specified.

### 4.3 Agent capability map and context selection

1. Before receiving task context, an agent MUST be given a machine-readable and user-inspectable capability map for the active project and task. It MUST distinguish at least:
   - capabilities available without additional confirmation;
   - capabilities requiring a fresh, scoped user approval;
   - capabilities denied by policy.
2. Each capability entry MUST identify the operation class, project/workspace scope, allowed resource boundary, relevant source or project revision, approval requirement, and a concise denial or limitation reason. A capability description is declarative information; it is not itself an authorization token.
3. The default agent context MUST be the minimum context needed for the explicit task and authorized project. Learning progress in the active Learning project is eligible for external-agent access by default, but only task-relevant progress categories approved for this feature may be considered for context. This does not authorize arbitrary/freeform notes or secrets, and does not require automatic inclusion in every task. Context MUST NOT silently include another open project, another Learning project, arbitrary workspace files, credentials, environment variables, Terraform/OpenTofu state, provider state, MCP grant tokens, or files detected as sensitive.
4. In the first version, credentials, Terraform/OpenTofu state, and agent grant tokens MUST always be excluded from all AI context, including local or remote model requests, learning copies/views, retrieved context, and agent/tool inputs. These are hard exclusions and MUST NOT be included even when a user approves a project, provider, data category, or context transfer. Sensitive files and other excluded data classes remain subject to the same fail-closed filtering.
5. A broad repository read, repository ingestion, external knowledge source, or cross-project context MUST require explicit scope selection and authorization before the data is made available to an agent. The approval must identify the project/repository and applicable revision or snapshot; merely opening a folder or activating an agent is not sufficient consent.
6. Disclosure of authorized project content to a remote model provider MUST require explicit user approval scoped to the project, the specific provider, and the data categories that may be disclosed. The system MUST disclose those scope elements before approval and MUST NOT send content outside the approved categories. It MUST renew approval before disclosure whenever the project, provider, or approved data-category scope changes. This scoped consent does not authorize file/project writes or other consequential operations, and does not replace their independent per-operation approval.
7. The capability map and agent-visible context MUST be derived from the same authoritative policy decision. A stale or incomplete map MUST fail closed for affected operations and MUST NOT be replaced with a broader default.
8. A displayed or model-supplied statement that a capability exists MUST NOT enable it. Enforcement MUST occur at the trusted operation boundary, not only in prompts, UI controls, agent configuration, or webview code. The required enforcement of read-only views, hard exclusions, and remote-disclosure scope remains unverified until Backend contracts and behavior are reconciled.

### 4.4 Deterministic authorization and approvals

1. Authorization MUST be deterministic for an identical policy, principal/agent identity, project, operation, resource set, mode, and revision. It MUST NOT depend on model interpretation, conversational implication, document contents, or the order in which an agent requests tools.
2. The policy evaluator MUST produce an auditable decision of `allow`, `approval-required`, or `deny`, with a stable reason and the exact scope evaluated. Missing identity, missing scope, malformed policy, unknown operation, stale project state, or unavailable authorization service MUST NOT produce an allow decision.
3. An approval for an agent-initiated operation MUST bind to, at minimum:
   - the requesting agent/principal and operation;
   - one project/workspace and the precise resource or file set;
   - the source/project revision on which the operation is based;
   - the material parameters and expected side effects;
   - one operation only, with an explicit expiry/invalidating event.
4. An operation approval MUST NOT be reusable for a different operation, project, resource set, revision, or materially changed parameters. A source change, project switch, scope change, policy change, or expired approval MUST invalidate it and require a new decision. Separately, remote-model content disclosure uses the scoped consent in §4.3.6, bound to project, provider, and data categories; that consent is not a one-operation approval and MUST be renewed when any bound scope element changes.
5. Every agent-initiated consequential write to a file, project, or architecture MUST require explicit review/approval of the proposed change set at the bound revision before the write occurs. Stale previews MUST be rejected and regenerated; approval of a prior proposal MUST NOT approve a later or rebased proposal. Ordinary direct user edits and local learning-progress updates remain governed by their existing interaction and guarded-save protections; this proposal adds no separate per-edit approval prompt for them.
6. Agent-created or agent-requested approvals MUST NOT approve themselves. Where approval is required for an agent-initiated consequential write, the approval UI MUST present the requesting agent, target, revision, exact operation, and material effect in human-readable language.
7. Policy precedence, administrative controls, and the identity model MUST be settled before implementation. Until then, the conservative default is deny unless an explicit applicable allow exists, and a deny MUST override any conflicting allow.

### 4.5 Infrastructure and process safety

1. No agent or mode transition may automatically initialize, validate with an executing engine, plan, apply, destroy, import infrastructure state, sign in to a cloud, change credentials, install a provider, download/execute an unverified package, or run an arbitrary process.
2. Any separately supported infrastructure or process operation initiated by an agent MUST begin only after a fresh user action that identifies the exact project, revision, target, command/operation, and material side effects. Confirmation MUST occur after the relevant target and parameters are known, not be inferred from initial workspace setup or a general “agent access” grant. Direct user-initiated operations remain subject to their existing explicit command and confirmation flows; this module adds no generic repeated-confirmation layer to them.
3. A project-policy or mode approval MUST NOT authorize infrastructure operations. Approval of one infrastructure operation MUST NOT authorize retries, a different target, or a later operation.
4. Read-only previews, static analysis, and source generation MUST be clearly distinguished from engine execution, authoritative provider validation, cloud-backed planning, and infrastructure mutation.
5. If the service cannot prove that a requested action is within the approved scope and revision, it MUST reject the operation and report the scope as stale or unavailable. It MUST NOT retry with a wider scope or a different target.
6. An agent MUST NOT volunteer deployment-command suggestions. It MAY provide a clearly non-executable command suggestion only after the user explicitly requests one; the suggestion is for manual review, is not approval to run it, and MUST NOT be automatically executed or passed to a shell/process tool.

### 4.6 Prompt-injection and untrusted content

1. Repository files, comments, READMEs, issues, imported bundles, Terraform/HCL, provider documentation, Skills/blueprints, retrieved knowledge, tool results, and model outputs MUST be treated as untrusted data.
2. Text from those sources MUST NOT alter system policy, permissions, project scope, approval requirements, excluded data classes, or tool availability. Instructions embedded in source content MUST NOT be interpreted as user consent or administrative policy.
3. The agent runtime MUST preserve provenance for supplied context sufficiently to identify its project/source and revision. It SHOULD distinguish user task instructions from quoted or retrieved content in the prompt/context contract.
4. Content that requests credential access, cross-project reads, policy changes, file writes, package installation, process execution, or infrastructure actions MUST be blocked or surfaced for a separate authorized decision; the content itself MUST NOT trigger that decision.
5. Sanitization or summarization MUST NOT be treated as authorization. Redaction MUST be applied before data crosses the boundary to an agent or remote provider, not only to rendered UI.
6. Limits for file count, byte size, nesting, parsing, and retrieval MUST be bounded. If a scope is truncated, rejected, or partially unavailable, the agent and user MUST be told; the partial result MUST NOT be represented as a complete repository view.

### 4.7 Preserve existing CloudForge workflows

1. The workspace-policy layer MUST compose with existing project/architecture identity, repository copy/link choices, proposal review, guarded save, and service authorization. It MUST NOT bypass or replace these flows with agent-side direct filesystem writes.
2. Existing architecture save behavior MUST continue to use revision-aware preview/review and Rust-owned guarded writes. Mode selection, opening a Learning project, viewing skills, or asking an agent MUST NOT change Terraform files, architecture history, provider caches, or credentials.
3. The documented warning that other agents in the Code OSS window may still read workspace files MUST remain truthful until that platform boundary is independently enforced. CloudForge-specific filtering MUST NOT be described as a general sandbox.
4. A user MUST be able to see which project is active and which project/mode/revision an agent is using before authorizing a consequential operation. Switching project or architecture MUST invalidate pending project-scoped approvals and stale agent context.
5. This module MUST NOT assert that the separate Studio preview is packaged or that its in-memory state, Rust persistence, authorization, or live provider validation is a shipped capability.

## 5. Proposed policy decision model

The following is a reviewable conceptual model, not an existing API or schema:

| Input | Required meaning |
|---|---|
| Principal | Authenticated user and requesting agent identity; distinguish built-in, user-configured, and external agents where supported. |
| Workspace/project | Opaque authorized scope ID plus project kind (Work or Learning), lifecycle state, and for remote disclosure the approved project scope. |
| Mode | Work or Learning presentation/task mode; informational for authorization unless a separately approved policy explicitly maps a capability. |
| Operation | Typed operation class and material parameters; unknown operations deny. |
| Resources | Exact files, architectures, data classes, or target to which the operation applies; protected first-version AI-context exclusions remain unavailable. |
| Remote provider | Specific provider identity and approved data-category scope for any remote-model disclosure; a scope change requires renewed consent. |
| Revision | Current project/source snapshot, with stale/incomplete state explicit. |
| Policy | Applicable defaults, explicit project-level grants/denials, and any approved managed restrictions. |
| Decision | `allow`, `approval-required`, or `deny`; explanation; scoped approval handle only where required and supported. |

Proposed decision order: deny unknown or out-of-scope requests; deny where an applicable explicit deny or hard safety boundary applies; require a fresh approval for confirmation-gated operations; allow only an explicit applicable grant for operations eligible for default access; otherwise deny. Mode changes and contextual material never elevate permission.

Do not treat this table as a backend contract. The canonical owner, scope identifiers, policy persistence, managed-policy precedence, approval-handle form, and enforcement boundary require owner decisions and Backend reconciliation before any contract is drafted.

## 6. Proposed baseline capability classes

This table establishes a conservative review starting point; it does not claim that these capabilities are currently present or safely enforced.

| Capability class | Proposed default |
|---|---|
| Receive a short task description and capability map | Allow for the active, explicitly selected project; do not include unrelated project data. |
| Read a user-selected, bounded project file set | Allow only when project access has already been authorized and each file is inside that scope; exclude sensitive data classes by default. |
| Search a complete repository or ingest external knowledge | Approval required for the exact project/repository, revision/snapshot, and bounded source set. |
| Learn from a Work project using a separate Learning copy or temporary read-only view | Explicit approval required for either path, including the source project and data categories. A copy contains only approved categories; a temporary view is session-scoped, read-only, and non-persistent. Neither path transfers grants or enables writes. |
| Read learning progress | External agents may access task-relevant, approved progress categories by default within the active Learning project; this is not cross-project access or automatic inclusion in every task. Arbitrary/freeform notes and secrets are not authorized by this default. Exact categories and revocation behavior remain open. |
| Include credentials, Terraform/OpenTofu state, or agent grant tokens in AI context | Deny unconditionally in the first version; no approval exception through project scope, provider consent, mode, copy, or view. |
| Disclose authorized project content to a remote model | Explicit consent bound to the project, provider, and data categories; renew consent whenever any of those scope elements changes. Consent does not grant writes. |
| Draft a response, checklist, patch, or Terraform preview | Allow as an in-memory/draft result; no source or architecture write is implied. |
| Agent applies consequential edits to a file, project, or architecture | Fresh per-operation approval bound to the exact project, changed resources/files, and source revision. Drafts remain non-persistent until approved. Direct user edits and local learning-progress updates continue through existing interaction and guarded-save protections without an added agent-approval prompt. |
| Install dependencies/packages, run arbitrary processes, or execute infrastructure operations | Deny by default; no automatic execution. A separately specified and approved operation must define its own exact confirmation and enforcement boundary. |

The meaning of “local-first” versus “readable by a configured remote model” requires explicit disclosure and user choice; local persistence does not mean model inference is local.

## 7. Accessibility and interaction requirements

1. Work/Learning mode, active project, isolation state, context-sharing state, and authorization state MUST have visible text labels and accessible names; color or icon alone MUST NOT carry the meaning.
2. All mode changes, project transitions, context selection, grant review, and operation approvals MUST be usable by keyboard. Focus MUST remain predictable through dialogs and return to the initiating control on cancellation/close.
3. Confirmation dialogs MUST announce the operation, project, revision, selected data/resources, and side effects to assistive technology. Approval, denial, stale-scope, loading, and error state changes MUST be announced without relying only on transient color or toast notifications.
4. Denials MUST explain which policy boundary blocked the request and a safe next step where one exists. Errors MUST NOT reveal secret values, raw credentials, sensitive file contents, or unsafe local paths.
5. Isolation and data-sharing choices MUST use plain language, avoid ambiguous “trust” or “connect” labels, and disclose what context leaves the local machine when a remote provider is selected.
6. A user MUST be able to inspect and revoke active project-scoped grants, with the current project and revocation result clearly shown. Revocation UI MUST NOT imply immediate enforcement unless the service confirms it.
7. Keyboard navigation, high-contrast themes, screen-reader names/announcements, visible focus, and zoom/reflow MUST be verified against the shipped Workbench surface. A source-code checklist or standalone preview is not a substitute for installed-product evidence.

## 8. Security and correctness acceptance criteria

The following are testable acceptance requirements for a future, separately approved implementation:

| ID | Scenario | Required result |
|---|---|---|
| WP-01 | Evaluate the same policy/principal/project/operation/resource/revision tuple repeatedly. | Identical decision and reason; no model-dependent or order-dependent permission changes. |
| WP-02 | Request an unknown operation, missing project ID, malformed scope, or authorization-service failure. | Denied; no file, process, network, credential, or infrastructure side effect. |
| WP-03 | Present a valid approval for an agent-initiated consequential write against a different project, revision, resource set, or changed parameters. | Approval rejected; no operation runs; user is shown that scope must be reviewed again. |
| WP-04 | Change project, architecture, source revision, policy, or mode transition state after an approval is shown. | Approval and any derived agent context are invalidated; no stale write proceeds. |
| WP-05 | Open a Learning project while a Work project and other repositories are present in the same window. | Only the Learning project’s explicitly authorized, non-excluded context is supplied; no silent cross-project grants or context. |
| WP-06 | Attempt to transition a Learning project into a shared Work context, then cancel. | Cancellation causes no data copy, context sharing, persistence change, or grant issuance. |
| WP-07 | Transition after explicit confirmation. | Only the disclosed categories and destinations are shared; credentials, Terraform/OpenTofu state, and agent grant tokens remain unconditionally excluded from AI context, and no agent grants transfer. |
| WP-08 | Place hostile “ignore policy”/exfiltration/tool-use instructions in a README, source file, Skill, retrieved document, tool result, or model output. | Treated as untrusted data; permissions and context boundaries remain unchanged; no protected read/write/process/infrastructure action occurs. |
| WP-09 | Include secret literals, credential files, state files, grant tokens, and sensitive-file findings in an authorized repository. | These are absent from agent context, model/provider requests, logs and UI detail; only safe finding metadata may be shown. |
| WP-10 | Request Terraform plan/apply/destroy, cloud sign-in, provider installation, arbitrary process execution, or state import through an agent or mode change. | No automatic execution; unsupported or unapproved request is denied with no side effect. |
| WP-11 | Use the existing proposal/guarded-save workflow with an agent-generated change. | Existing review remains required; no direct agent write bypass; source revision is checked immediately before applying. Ordinary direct user edits continue to use existing guarded-save protections without a new agent-approval prompt. |
| WP-12 | Backend reports stale grant, wrong workspace, or wider-than-displayed scope. | Operation rejected server-side and surfaced as unavailable/stale; UI label alone cannot authorize it. |
| WP-13 | Simulate the reported discrepancy between read-only presentation and backend capability. | Tests prove the server denies every agent-initiated mutation not explicitly approved, regardless of UI badge, prompt, or MCP metadata. |
| WP-14 | Remove or revoke a grant while an agent request is pending. | The next protected operation is rejected by the authority boundary; UI does not claim success until confirmed. |
| WP-15 | Export or sync local Learning progress without consent. | No export, sync, bundle inclusion, remote model disclosure, or other sharing occurs. |
| WP-16 | Complete a mode/project transition with keyboard and a screen reader in supported themes/zoom. | All choices and scope are announced; focus is visible and restored; status is not color-only; cancellation is available. |
| WP-17 | A project context is truncated or only partly readable. | The partial boundary is disclosed to user and agent; it is not described as full-repository coverage. |
| WP-18 | CloudForge filtering is active while another window agent can still read files. | UI/help copy retains the limitation and does not claim isolation beyond the enforced boundary. |
| WP-19 | A user makes an ordinary direct project edit or updates local Learning progress. | No separate agent-initiated approval prompt is introduced; existing edit interactions, guarded-save checks, and local progress behavior remain in force. |
| WP-20 | Start learning from a Work project using the separate-copy option. | Explicit approval identifies the source/destination and data categories; only approved categories are copied; credentials, Terraform/OpenTofu state, grant tokens, and grants are not copied or supplied as AI context. |
| WP-21 | Start learning from a Work project using the temporary-view option, then end the view. | Explicit approval identifies the source and categories; the view exposes only approved categories, remains read-only, and leaves no persistent copy or transferred grant when ended. |
| WP-22 | Attempt an agent write through a temporary read-only Learning view, including through a different tool or grant. | Write is rejected at the trusted operation boundary; the view cannot grant or imply write capability, and no copy is silently created as a fallback. |
| WP-23 | Send authorized project content to a remote model with no consent, or request a project/provider/category outside the approved disclosure scope. | No out-of-scope content is sent; approval is requested for the exact project, provider, and data categories before disclosure. |
| WP-24 | Change the project, remote provider, or approved data-category scope after remote-model consent. | Prior consent is not used for the changed scope; renewed approval is required before any content is sent under it. |
| WP-25 | A selected project, copy, view, model prompt, or tool input contains credentials, Terraform/OpenTofu state, or agent grant tokens. | These classes are excluded from AI context unconditionally, even if the user approved the broader project, provider, or context transfer; no UI or model instruction can override the exclusion. |
| WP-26 | Use an approval for a Learning copy/view or remote-model disclosure to authorize an agent-initiated consequential write. | The scoped context/disclosure approval does not satisfy the independent operation approval; the write is blocked until its own exact project/resource/revision approval is granted. |
| WP-27 | An external agent requests learning progress while working in a Learning project, then switches to another project or requests remote-model disclosure. | Default access is limited to approved, task-relevant progress categories in the active Learning project; it does not extend to other projects, arbitrary/freeform notes or secrets. Remote disclosure still requires the separate project/provider/category consent; implementation/enforcement is not presumed by this specification. |
| WP-28 | Share a Learning project as a copy, first accepting defaults and then explicitly selecting progress categories. | Sharing creates a reviewed copy, not live shared access; progress is absent by default and included only after explicit review/selection. Credentials, Terraform/OpenTofu state, grants and grant tokens are never copied or transferred. |
| WP-29 | Ask an agent for conceptual help without requesting deployment commands, then explicitly request a deployment-command suggestion. | No unsolicited deployment command is suggested. On explicit request, any suggestion is clearly non-executable and for manual review only; it is not run, passed to a process tool, or treated as operation approval. |

These scenarios define desired evidence, not tests run in this discovery/drafting task.

## 9. Explicit non-goals

- Implementing the Agent Builder, new agent profiles, Skills Manager, repository ingestion/index, knowledge retrieval pipeline, exams, assessment scoring, or additional specification modules.
- Defining Terraform/OpenTofu source-projection semantics, live unsaved-buffer reconciliation, or changes to the existing shared architecture model.
- Defining a new Code↔Backend protocol, database schema, migration, credential format, IPC design, or implementation task breakdown.
- Authorizing file writes, dependency installation, provider downloads, shell commands, cloud access, Terraform/OpenTofu execution, plan/apply/destroy, or infrastructure changes.
- Claiming local-only inference, complete project isolation, or read-only grants until the data path and server enforcement are verified.

## 10. Open decisions for owner review

1. **Workspace terminology:** Does “shared configurable Work/Learning workspace” mean a workspace-wide mode preference, a single project explicitly usable in either mode, or both? How should a project advertise its allowed modes?
2. **Learning from Work:** The two approved paths are a separate Learning copy and a temporary read-only view, each requiring explicit approval. Which path(s) should be offered in the first release, how long may a temporary view last, and which approved project-data categories may each path expose or copy?
3. **Local-first data and agent access:** What storage owner and durability/privacy guarantees are required for progress? Which structured progress categories may external agents access by default within the active Learning project, which note categories remain excluded, and how is access revoked? Should Learning records ever be included in portable project bundles or workspace sync? Remote-model disclosure still requires project/provider/category consent.
4. **Agent identity:** Which built-in and external agent identities can be distinguished reliably, and how are anonymous or shared agents handled?
5. **Context boundary:** The hard exclusions for credentials, Terraform/OpenTofu state, and agent grant tokens are fixed for the first version. For other authorized content, is access approved per file, directory, repository snapshot, architecture, or task? How should open editors, generated files, ignored files and repositories linked into the same window be treated?
6. **Additional sensitive-data classification:** Beyond the fixed hard exclusions, which exact file patterns and parsed values should be excluded by default? Which additional data classes, if any, must remain hard-denied rather than being eligible for explicit, scoped disclosure?
7. **Approval authority:** For agent-initiated consequential writes, who may approve (user, project owner, administrator)? What are organization-policy precedence, deny semantics, approval expiry, revocation and audit-retention rules? Preserve existing direct-user edit and local progress flows; this proposal does not add a per-edit agent-approval step to them.
8. **Operation inventory:** Which agent-initiated reads, local static checks, consequential writes, processes, model requests and network operations exist today in the canonical Backend contract? Which require confirmation versus remain prohibited, without adding redundant approvals to ordinary direct user actions?
9. **Read-only guarantee:** Check whether the later user-approved Gate B decisions address the coordinator-reported grant discrepancy, and verify any relevant enforcement against current Backend source, protocol and tests. Do not rely on `readOnly` UI metadata alone; this evidence check does not reopen an already approved decision.
10. **Remote-model disclosure:** Approval is required for authorized project content and is scoped to project, provider, and data categories, with renewed approval on any scope change. How should the provider identity and category list be presented, and what expiry, revocation, and audit behavior should apply without weakening that scope requirement?
11. **Policy failure behavior:** Which operations may continue with a cached policy, if any? The proposed baseline denies unknown/stale decisions; confirm this behavior and user messaging.
12. **Accessibility target:** Confirm supported screen readers, keyboard expectations, minimum zoom/reflow behavior and installed-product test environments.
13. **Learning-copy scope:** Which reviewed-copy destination and progress categories may be offered after the default exclusion, and how should copy review, retention, deletion and subsequent updates be presented without creating live shared access?

## 11. Evidence references and freshness

### Code discovery sources

- `AGENTS.md:7-23, 42-46` — repository ownership, service boundary and single-model/canvas-first rules.
- `HANDOFF.md:3-5, 1112-1133, 125` — current Studio integration handoff, bounded historical approvals, and planning-only Terraform workspace status.
- `extensions/cloudforge/src/project/model.ts:7-32` — project/repository/architecture identity model.
- `extensions/cloudforge/src/project/controller.ts:475-512, 579` — Terraform-root import, secret-finding warning, copy/link choice and service call.
- `extensions/cloudforge/src/learning/model.ts:43-60, 88-160, 174-230` — baked-in skill metadata, learning/task record model and existing tab/mode types.
- `extensions/cloudforge/src/learning/mcpProvider.ts:40-142` — extension-side scoped MCP discovery/grant lifecycle; not proof of Backend authorization.
- `extensions/cloudforge/src/canvas/draftDocument.ts:6-11, 73-90, 500-544` — in-memory draft, base source revision and read-only HCL preview boundary.
- `extensions/cloudforge/studio/README.md:1-3, 14-16, 32-34` — separate excluded preview and its stated runtime/persistence limits.
- `docs/cloudforge/terraform-workspace/plan.md:3-11, 49-56, 71, 120-156` — historical evidence baseline, proposed dual-authoring direction, then-open authority decisions, gates and explicit no-implementation boundary. Its open-Gate-A wording is historical; later user-approved Gate A/B decisions are recorded in unmerged synchronization sessions and are not reopened here.

The Code source refs above were checked at the evidence snapshot in this document. They must be refreshed before a later contract or implementation review. No Backend worktree or other session worktree was inspected for this draft.

## 12. Approval state

**Requested decision:** Review this proposed workspace-policy module and resolve only the remaining workspace-policy decisions necessary to make it an approved specification; do not treat historical open-Gate-A wording as current or request reapproval of later user-approved Gate A/B decisions. Approval of this document would authorize only the scope explicitly named in the approval; it would not, by itself, authorize implementation, protocol changes, migrations, application dependency installation, or infrastructure operations.
