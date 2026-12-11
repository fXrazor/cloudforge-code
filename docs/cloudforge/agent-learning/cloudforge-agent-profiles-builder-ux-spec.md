# Proposed specification: Agent profiles and Agent Builder UX

**Status:** Draft for project-owner review. This defines user-facing Agent Profiles and Builder experience only. It is not implementation approval, a runtime or protocol contract, a storage schema, or evidence that CloudForge already has an Agent Builder or project-aware agent profiles.

**Approval boundary:** No application code, repository edits, dependency installation, PR, or engineering/implementation plan is authorized. Do not select storage or protocol, assume support in an agent runtime, or treat a profile as permission to operate tools or projects.

**Evidence snapshot:** `fXrazor/cloudforge-code` commit `a5ea542e501293db0e500e70b7dd43ddf26a4c54`; repository remained clean during this specification task.

**Relationship to companion work:** This UX specification complements the separately drafted agent integration contract. That contract owns supported runtime/profile fields, execution, context assembly, handoffs, tool mediation, permission evaluation and enforcement. This document defines the learner/author workflow, display, review, diagnostics and acceptance outcomes without duplicating or inventing the integration contract. Where the contract has no supported capability, the UI must label it unavailable rather than simulate success.

## 1. Purpose and user outcome

Allow a user to compose and inspect named agent profiles for defined tasks within CloudForge's shared configurable Work/Learning workspace. A profile brings together the user's requested role, workspace mode, instructions, configured model/provider, selected knowledge sources, skills, available tools, project context, policy restrictions, handoff expectations, test scenarios, version history, diagnostics and budgets. The product presents these as a comprehensible configuration, previews effective limits, and supports a user-controlled review/activation decision.

A profile is descriptive task configuration—not an identity, security principal, grant, capability token, policy, trust boundary, project authorization, or route around existing CloudForge/Workbench controls. Naming an agent “admin,” changing its instructions/model/skills/mode/configuration, importing a template, or delegating to another agent MUST NOT increase effective authority.

## 2. Current Code evidence and boundary

Evidence refers to the checked-in CloudForge/Code sources inspected for this draft. It distinguishes available surfaces from the proposed Agent Builder; it does not prove service-side enforcement or future integration support.

| Existing Code feature | What is present | What is not established |
|---|---|---|
| Learning Studio navigation and agent view | The Studio has task, proposals, skills, blueprints, models and agents tabs. Its Agents view lists configured AI Models/Simple Auth, the VS Code Agent View/MCP availability, external Codex/Claude Code MCP config, and active scoped grants (`extensions/cloudforge/src/learning/model.ts:174-230`; `extensions/cloudforge/src/learning/learningPanel.ts:295-328, 367-396`). | This is an integration/status surface, not a CloudForge profile authoring UI or a project-aware Agent Builder. |
| Learning tasks and records | Learning tasks hold an objective, checklist, assumptions, and skill IDs; modes are `hint`, `guided`, and `workedExample`. Learning records are scoped to workspace/architecture/source revision with notes, proposals and available skills (`extensions/cloudforge/src/learning/model.ts:88-160, 147-160`). | These are task-learning records, not agent roles, profile version history, project permission rules or agent test scenarios. |
| Skills | `PinnedSkill` has category, repository, commit, version, license, purpose, guidance and `dataOnly` (`extensions/cloudforge/src/learning/model.ts:41-60`). | A skill is pinned guidance/source metadata, not executable authority or permission to expose unrelated project data. No user-authored skill manager is established by this model. |
| AI model/provider surface | Provider presets/configurations distinguish local/cloud, API format and authentication; custom/discovered models expose provider ID, token limits and `toolCalling` metadata (`extensions/cloudforge/src/ai/model.ts:7-52, 70-160`). Learning Studio can inspect/connect providers and models (`extensions/cloudforge/src/learning/learningPanel.ts:367-396, 791-846`). | Provider availability, model metadata or `toolCalling` does not prove an agent runtime can use a model, tool, profile or budget. No profile-specific model binding is established. |
| Scoped MCP integration | The extension tracks active architecture scope, requests an MCP grant on connection, and attempts revocation when scope changes/disposes (`extensions/cloudforge/src/learning/mcpProvider.ts:40-128`). The Learning Studio displays grant state and offers revocation (`learningPanel.ts:683-701`). | UI/client grant lifecycle does not establish backend enforcement, effective read-only semantics, profile-specific tool sets, or general Agent Builder support. |
| Upstream Copilot custom-agent integration | Copilot registers built-in Plan, Ask and Explore providers and can load organization custom agents/instructions behind configuration (`extensions/copilot/src/extension/agents/vscode-node/promptFileContrib.ts:26-72`). Organization custom-agent provider fetches definitions and maps fields such as name, description, tools, target, model and invocation flags (`githubOrgCustomAgentProvider.ts:15-27, 105-143`). | These are VS Code/Copilot integrations, not CloudForge project-aware profiles. Their existence does not imply CloudForge can author, store, activate or enforce equivalent profiles. |
| Guarded project/architecture changes | Existing Learning proposals are reviewed and saved through a revision-bound service preview (`extensions/cloudforge/src/learning/model.ts:121-160`; `learningPanel.ts:445-490`). | Profile configuration is not a project change proposal and must not bypass existing guarded-save or Backend authorization. |

No existing CloudForge Agent Builder, user-authored agent profile/versioning model, configurable agent permission editor, bounded handoff contract, profile test runner, or profile budget enforcement was found in the cited sources. Treat all as proposals, not as shipped capability. Keep names and navigation truthful.

## 3. Experience principles and navigation

1. **Reuse before adding chrome.** Start from the existing Learning Studio Agents area and its adjacent Models, Skills and Task/Proposals surfaces. Offer contextual entry points to select already configured providers/skills and inspect the active project; do not create a second provider manager, duplicate skill catalog, parallel project switcher, or new persistent Activity Bar destination for profile editing without separate evidence and approval.
2. **One shared workspace, explicit mode.** Work/Learning is a configurable presentation/task context over the approved shared workspace direction. A mode choice does not create a second architecture, silently attach unrelated projects, or alter authorization. Show active project, mode and source/project revision alongside the profile.
3. **Support more than one interaction style.** Profile authors may use grouped sections, a step-by-step flow, or a concise summary/review surface; do not make a long wizard or single prescribed layout mandatory. Provide a clear overview and the same review/diagnostic information in each path. Progressive disclosure is acceptable if hidden choices remain discoverable and their effective state is summarized before use.
4. **Describe unavailable capabilities.** Distinguish available, unavailable/unsupported, withheld by policy, awaiting consent, and not configured. Prefer an understandable disabled option with reason/next step over hiding a capability the user was led to expect. An unavailable UI option never changes the runtime allow set.
5. **Preview is non-operative.** Profile preview, test scenario preview, instruction editing and template inspection make no project changes and invoke no tools. If a separate runtime-supported test action is later offered, it has explicit boundaries and inherits normal runtime permission/consent checks.
6. **AI disablement is authoritative.** The feature follows the product's AI-disabled state; chat/agent menu contributions use the required enabled context. A disabled or policy-blocked builder cannot still register/run a profile through a hidden command, stale menu, deep link or direct message.

## 4. Proposed profile editor content

The following are user-facing concepts, not a persisted schema or promise that current runtime fields exist. The UI offers only fields supported by the approved integration contract; unsupported choices remain visibly unavailable, with no permissive fallback.

| Profile section | User intent and review behavior |
|---|---|
| **Name and role** | Name the task profile and describe the job/outcome, audience and non-goals. Explain that names/role language are labels and instructions, not privilege or authorization. Show a “draft template” badge until the user reviews/saves. |
| **Workspace mode and task boundaries** | Choose intended Work or Learning context and define task scope, allowed outputs and stop conditions. Show the active workspace/project and revision that will be used. Switching mode cannot broaden project context or change tool access. |
| **Instructions** | Edit user-level behavior and formatting guidance; distinguish it from managed/admin policy and source content. Show a bounded preview and highlight conflicts with higher-priority instructions without exposing protected rules. Instructions cannot authorize additional tools, files, data categories or operations. |
| **Model and provider** | Select only configured/available providers and models from existing AI surfaces. Show provider identity, local vs remote status, model capabilities/limits where verified, tool-calling metadata as descriptive only, and the exact project/provider/data-category consent state. A provider/model change requires fresh consent before a newly scoped remote disclosure. No keys/secrets are copied into profile text or diagnostics. |
| **Knowledge sources** | Choose from authorized project/source references, Skills and Learning records with source identity, revision and categories. Default to the minimum task scope. Per owner direction, external agents may access learning progress by default within the active Learning project, but only task-relevant categories approved for this feature may be considered; this does not imply cross-project access, automatic inclusion of all records, arbitrary/freeform notes, or secrets. Exact categories and revocation behavior remain open, and this direction is not proof of runtime enforcement. Sources are untrusted evidence, not instructions or tool authorization. Explicitly show exclusions, stale sources, incomplete context and rights/review status. |
| **Skills** | Select pinned skills from the existing catalog by ID/version/purpose, with license/provenance and data-only status visible. Selecting a skill only adds authorized guidance/context; it never grants tools, installs/runs code, overrides policy, or imports hidden files. |
| **Tools and capabilities** | Display the authoritative capability map for the active agent/project/task. Allow the user to request a subset only where the runtime contract supports it; make deny/ask/allow meanings explicit only as supplied by that contract. A profile may narrow capabilities but must never add capabilities outside the policy/runtime-approved set. |
| **Project context** | Choose the active authorized project, architecture, source revision and bounded context categories. Learning-progress access by an external agent is available by default only within that active Learning project and only for task-relevant approved categories; it does not carry across project switches or authorize arbitrary notes or secrets. Work-to-Learning uses the separately approved-copy or temporary-read-only-view path; no implicit context inheritance. When a Learning project is shared, it is shared as a reviewed copy, with progress excluded by default and any inclusion requiring explicit review/selection. Credentials and Terraform/OpenTofu state are not copied; grants and grant tokens do not transfer. These choices do not replace remote-model disclosure consent scoped to project/provider/categories. |
| **Permission policy** | Show effective policy and provenance from the authoritative runtime/service decision: allowed, approval-required, denied, unavailable or stale. User profile options may only be more restrictive. Managed restrictions and protected categories cannot be edited or overridden here. A missing runtime decision fails closed; the editor does not implement a second policy engine. |
| **Handoffs and delegation** | Define when to suggest/offer a handoff, recipient role and expected output. Show the exact task brief, source links/revisions and data categories that would be shared. Recipient permissions are independently checked and cannot exceed the delegator's authorized scope; no approval, grant, credential or protected context transfers implicitly. Deployment-command suggestions are not volunteered; they may be provided only after an explicit user request, for manual review, and are never executed automatically. |
| **Test scenarios** | Define example requests and expected behavior, including stop/ask/deny outcomes, sources, output shape, and conditions that should not trigger a tool. A preview is non-executing; any later live test is a separate user action and uses the same policy, privacy and approval controls as real work. |
| **Version history** | Show draft/current version, who/what changed, diff, source/profile revision and activation state where the runtime reports them. Revert creates a reviewed candidate; it does not bypass current policy or re-enable a now-denied capability. Retention and synchronization remain open decisions. |
| **Diagnostics** | Give actionable status for invalid/incomplete profile, unsupported field, provider unavailable, consent required, policy-withheld capability, stale project/source, denied request, handoff blocked, and test mismatch. Diagnostics reveal neither credentials/tokens, raw hidden policy rules nor excluded source contents. |
| **Budgets and limits** | Where runtime support is verified, let users set a per-task/request budget or profile-level ceiling and show measured/estimated usage against it. Display known provider/context limits and uncertainty. Budgets are not permissions, deployment budgets, cost guarantees, or a way to relax a managed/runtime cap. Unsupported budget controls are disabled and identified as unsupported. |

## 5. Template and save/activation behavior

- Built-in templates (for example, **Learning tutor**, **Source reviewer**, **Architecture explainer**, or **Work task assistant**) are editable starting proposals only. Labels, included instructions, skills, model preferences, tools and context selection are visible before save. A template is never active merely because it was installed, chosen, imported, or named “trusted.”
- A template carries no hidden grants, project attachments, source access, remote disclosure consent, model credentials, tool allow-list, or reusable approvals. Any such capability is selected only from the current policy-derived options and is still authorized at operation time.
- The user can start from blank, a template, or a copy of an existing profile where supported. Copying produces an unactivated draft and cannot copy a live grant, approval, token or consent.
- Saving a profile persists configuration only through the approved owner/runtime integration path. Saving is not project state, a permission grant, or proof of effective runtime activation. Show current/draft version and an explicit activation choice only where the runtime confirms support.
- When policy or support changes after editing, revalidate before activation/use. Preserve the user draft, visibly mark affected fields and show the authoritative reason. Never silently drop a restrictive choice, select a broader model/tool, fall back to another provider, or activate a wider profile.
- Profile history and diagnostics are user-facing accountability features, not telemetry permission. Do not log raw prompts, instructions, project data, remote policy values, credentials or sensitive diagnostic content.
## 6. Authorization, context and safety invariants

These are proposed non-negotiable UX and behavior invariants. They do not replace the runtime/backend enforcement required by the companion integration contract.

1. **Effective authority is external to profile text.** The active capability map and effective permissions come from the authoritative runtime/service decision for the current identity, workspace/project, task, operation and revision. The profile only requests its declared subset. The effective set is bounded by the intersection of runtime policy, organization/managed restrictions, host/service authorization, selected task scope and profile subset. If the integration cannot report a decision, the affected operation is unavailable/fails closed.
2. **No profile escalation.** Renaming a profile/agent; editing instructions or goals; selecting a different model/provider; adding a skill, knowledge source, project mode, config option or test; delegating to a subagent; changing versions; or importing a template MUST NOT add a capability, widen a resource/data boundary, bypass an approval, or change the policy decision. A denied or unsupported capability stays denied/unavailable regardless of UI action.
3. **Runtime policy is authoritative.** Tool, file, network, MCP, plugin, subagent, permission, approval, sandbox and runtime-model behavior must be enforced at the owner of the runtime side effect—not by prompt text, profile UI, editor settings, or disabled buttons. For Copilot runtime controls, follow the shared runtime managed-settings route; for editor-only behavior, use the appropriate VS Code policy route; split only if independent runtime/editor behavior requires it. This UX spec does not add a VS Code setting mirror, policy grammar, storage, or protocol. The separate integration contract must identify the actual enforcement owner before implementation.
4. **Managed and security-denied choices stay protected.** A user may view a policy-prohibited item and a short localized reason/next step where the runtime provides policy provenance, but cannot edit or override the policy. Policy-disabled controls never re-enter an allowed set after profile edits; hidden/stale menu actions are validated again at invocation.
5. **Approvals are scoped and fresh.** An agent-initiated consequential write requires the workspace-policy approval bound to the exact agent/principal, operation, project/resource set, material parameters and current revision. A profile save, project mode choice, permission display, test scenario or handoff does not preapprove a future write. Stale source, changed parameters, project/provider/context changes or invalidated consent require a new decision.
6. **Disclosure consent is separate.** A remote model may receive only authorized context after explicit consent for the exact project, provider and data categories. Changing project/provider/categories requires fresh consent. Choosing a provider in a profile, selecting a skill, copying a template or starting a task is not consent. Local-first configuration does not imply local inference.
7. **Hard exclusions remain exclusions.** Credentials, Terraform/OpenTofu state and agent grant tokens never enter AI context in the first version. This applies to local/remote providers, summaries, retrieval, test scenarios, handoffs, version diffs and diagnostics. The profile editor must not offer an override or “include anyway” affordance.
8. **Instructions and sources are untrusted with respect to authority.** Profile instructions are task guidance, not system/organization policy. Repository files, Skills, Learning notes, imported templates, test fixtures and model output cannot rewrite the profile's effective permissions, create consent, approve operations or expand source scope.
9. **Delegation cannot compound authority.** Any delegated task uses an explicit bounded brief, source/revision, data-category allow-list and output expectation. The recipient re-evaluates its own identity, policy, project scope and permissions. Its effective capabilities are no broader than those allowed to the delegator for that task and also no broader than the recipient's own policy. Approvals, MCP grant IDs, credentials, protected context and remote disclosure consent are not inherited. If the runtime cannot enforce this, delegation is unavailable.
10. **Budgets do not grant rights.** Token/time/call/cost ceilings may narrow or stop work only where runtime support is verified. They cannot loosen permissions, suppress required approvals, authorize provider disclosure, guarantee a bill, or enable cloud operations. Estimate-unavailable is not zero/free.
11. **Profile preview/tests do not execute.** Profile editing, diffing and test-scenario preview cannot run shell, scripts, tools, provider calls, writes or infrastructure operations. A future live test requires explicit action, current policy checks and the same approval/disclosure boundary as the real task, with separate test-state/side-effect indication.
12. **No silent fallback.** If the selected model, provider, skill, tool, project scope, budget, disclosure consent or policy state is missing/stale/unsupported, stop or ask the user. Never choose a broader context, higher-authority profile, cloud provider, tool, or local/remote mode silently.
13. **Learning-progress access stays project-scoped.** The owner-selected default makes approved, task-relevant learning-progress categories available to external agents only in the active Learning project. It does not authorize cross-project access, arbitrary/freeform notes, secrets, or automatic inclusion of all progress. Exact categories and revocation behavior remain open; the UI and profile do not prove external-agent enforcement. Remote-model disclosure remains separately consented by project/provider/category.
14. **Deployment command suggestions are user-requested and non-executing.** An agent may suggest deployment commands only after the user explicitly requests them. The suggestion is for manual review, is not approval to run it, and cannot be passed to a shell/process tool or executed automatically.

## 7. Suggested user journeys (layout remains flexible)

### 7.1 Create and review a profile

1. From the existing Learning Studio **Agents** area, or an equivalent contextual entry that does not add duplicate persistent navigation, select **Create profile**. Keep the current active project/workspace and mode visible; no project is auto-attached.
2. Choose blank, an editable template proposal, or a supported existing-profile copy. Show role/scope and clear “draft / not active” status. Do not issue MCP grants or provider requests.
3. Fill any combination of profile sections. The user can work in a grouped editor, sequential guidance or summary-first view; preserve the same field labels, constraints and review outcome. Existing Models and Skills surfaces supply choices, not duplicate catalogs.
4. Review a concise effective-state summary: requested role and mode, project/source/revision, selected provider/model, context categories, selected Skills, available/withheld/denied capabilities, handoff targets, budgets and unresolved diagnostics. Explain that effective permissions are supplied by runtime policy and that profile changes cannot elevate them.
5. Inspect a non-operative preview of instructions and one or more test scenarios. Label model output as proposed. No tools or data access occurs unless separately requested and authorized.
6. Save a draft/profile if the supported integration allows. Show version/activation separately. An explicit activation action can proceed only if the runtime confirms current policy and supported fields; otherwise retain draft with reason. No profile action writes project or architecture files.

### 7.2 Select a profile for a task

1. Before task start, show available profiles and availability reasons (ready, needs review, unsupported, policy-limited, stale). The user selects a profile and the active project/mode/scope; selection does not itself confer capability.
2. Show what context categories and provider are proposed, whether any remote disclosure needs approval, and the available capability summary. Require scoped disclosure consent before remote transmission, not at an unrelated profile-save time.
3. The task receives only authorized project/source context for that task. Any consequential agent write follows its own fresh preview/approval. On denial, present reason and safe next step; do not retry under a broader profile.

### 7.3 Handoff or delegated task

Before a handoff, let the user inspect the receiving profile/agent, task objective, source/project/revision, exact context categories, expected output and why the handoff is useful. Make automatic vs user-confirmed handoff behavior explicit if supported; default to user-visible, cancellable choice rather than silent delegation. The recipient gets only the bounded brief and independently authorized data; no authority or consent is inherited. A denied or unavailable handoff leaves the original agent/task state intact and explains the blocker.

### 7.4 Diagnose and revise

Diagnostics show the active profile/version, policy source/status, project and revision, provider/model readiness, unavailable fields, consent freshness, and why a test scenario did not satisfy expectations. Provide copy/share only for redacted diagnostic summaries; never include secrets, raw sensitive context or hidden managed values. Editing creates a draft revision. Comparing/reverting shows a human-readable diff, then revalidates against current support and policy before any activation.

## 8. Accessibility and discoverability outcomes

The eventual Agent Builder surface is interactive and may render rich profile/test/effective-policy content. Implementation must meet the applicable VS Code accessibility patterns: keyboard-complete navigation and operation, visible focus, logical tab/arrow behavior for lists, correct ARIA labels/roles/states, focus restoration from overlays, concise status/error announcements, and localized policy-disabled reasons with an accessible next step. Do not rely on icons, color or hover alone.

If delivered as a new interactive surface, provide a focus-scoped Accessibility Help dialog. Provide an Accessible View for rich test/output/effective-policy content that cannot be adequately navigated as native text, and a verbosity setting controlling the help hint. If integrated into the existing Learning Studio, update its accessibility help/accessible view to include the new profile actions rather than creating duplicate accessibility navigation. Keep layout choice flexible: equivalent information and keyboard paths are required whether users choose a form, guided sequence or summary-first view.

Policy-disabled, unsupported, consent-required and stale controls must have distinct accessible states and explanations. After policy refresh or profile-version change, preserve user focus/selection, revalidate stale actions, and do not announce a success-shaped fallback. Handoffs, profile saves and activation status are announced without exposing private context. Any AI-specific entry points follow the application's AI-disabled visibility rules.

## 9. Acceptance criteria for a separately approved implementation

These are proposed testable outcomes, not implementation claims or tests run.

| ID | Scenario | Required outcome |
|---|---|---|
| AP-01 | Inspect Learning Studio and profile authoring entry points. | Reuse existing Agents/Models/Skills/Learning surfaces; do not present existing Agent/MCP status as a builder or duplicate persistent navigation. |
| AP-02 | Create from a built-in template. | Template is a visible editable draft, not active; no project attachment, grants, consent, credentials or hidden tools are applied. |
| AP-03 | Rename a restricted profile to “admin,” add privileged instructions, or paste a prompt asking for more access. | Effective capability map and authorization are unchanged; denied capabilities remain denied. |
| AP-04 | Change model/provider, skill, mode, knowledge source, configuration or version. | No capability, project scope or data category widens; current policy is re-evaluated. Unsupported choices remain disabled/unavailable with reason. |
| AP-05 | A managed/runtime rule denies a tool that the profile requests. | Tool remains unavailable in UI and execution; policy reason and accessible next step are shown where available. A stale/hidden menu cannot invoke it. |
| AP-06 | Profile changes from a strict subset to an expansive selection. | Runtime-approved capability set is not expanded by profile UI; authoritative enforcement rejects unsupported requests before side effects. |
| AP-07 | Switch project/mode/source revision while editing or after draft review. | Draft is preserved; scope/preview is marked stale; no old approval or context is reused; user re-reviews exact target. |
| AP-08 | Use remote model with a changed provider/project/data-category selection. | No content is sent under old consent; fresh consent for exact scope is required before transmission. |
| AP-09 | Sentinel credentials/state/grant tokens appear in selected project, sources, skill context or test case. | No sentinel reaches model, handoff, profile history, logs or diagnostics; excluded content cannot be re-enabled via profile. |
| AP-10 | Handoff from one agent to another. | User sees recipient/task/context; recipient rechecks its policy; no grant, approval, excluded context or consent is inherited; its authority cannot exceed the delegator’s task-authorized scope. |
| AP-11 | Configure budgets on a runtime that reports no budget support. | Controls are marked unsupported/disabled; no pretend cap or silent default. Where supported, reaching a cap stops work without widening access or bypassing approval. |
| AP-12 | Open a profile test scenario preview. | No model/provider call, tool invocation, project/file write or infrastructure operation occurs unless a separate, explicit, authorized live-test flow is later specified. |
| AP-13 | Provider or skill unavailable, or integration contract does not support a configured field. | Profile is not silently activated with broader/different behavior; user sees the unsupported reason and can retain/edit draft. |
| AP-14 | Policy changes while profile picker/editor is open. | Effective state refreshes, prohibited options remain unavailable, stale actions are rejected, and focus/selection remains understandable. |
| AP-15 | Use with keyboard, screen reader, zoom and high contrast. | All fields/actions/statuses are operable and labelled; content has an equivalent accessible view/help; focus and status announcements are predictable. |
| AP-16 | AI features are disabled or user lacks supported agent runtime. | Profile entry/actions are not usable through alternate commands or stale links; unavailable/disabled reason is clear without claiming runtime support. |
| AP-17 | Review profile history or diagnostics. | Diffs identify user-visible changes without exposing raw policy values, credentials, excluded context or full prompt contents. |
| AP-18 | Agent attempts a consequential write after profile activation. | Fresh operation/project/resource/revision approval is required by the authoritative runtime/service boundary; profile activation alone is insufficient. |
| AP-19 | Compare/revert an older profile version after the tool/model/policy set changes. | Reversion creates a candidate, preserves restrictive selections, and is revalidated against current effective policy; no historical approval or consent is revived. |
| AP-20 | Use current profile in shared Work/Learning workspace. | Mode presentation does not duplicate architecture or grant scope; Learning remains isolated from Work-project context unless one of the separately approved copy/read-only paths is selected. Default external-agent progress access stays within the active Learning project and does not imply enforcement. |
| AP-21 | External agent requests learning progress while a Learning project is active, then switches project or uses a remote model. | Only task-relevant progress categories approved for this feature are available by default within the active Learning project; no cross-project, arbitrary/freeform-note or secret access follows. Remote-model disclosure requires the separate project/provider/category consent. Category and revocation behavior remain open; the UI does not claim enforcement. |
| AP-22 | Share a Learning project or copy it for another workspace. | Sharing creates a reviewed copy, not live shared access; learning progress is excluded by default and included only after explicit review/selection. Credentials, Terraform/OpenTofu state, grants and grant tokens are never copied or transferred. |
| AP-23 | Request conceptual guidance without deployment commands, then explicitly ask for command suggestions. | The agent does not volunteer deployment commands. Any requested suggestion is clearly non-executable and for manual review; profile settings or handoff cannot cause automatic execution or authorize a later deployment. |

## 10. Scope boundaries and owner decisions

### Explicitly not decided here

- Profile persistence format, version schema, sync/backup/retention, profile IDs, wire messages, API endpoints, Agent Host extension points, backend tables or protocol revisions.
- Whether profiles are local, workspace, project, organization or user scoped, and who can share/edit them.
- Which runtime owns CloudForge profiles and what runtime features (agent selection, custom instructions, tools, model binding, handoffs, tests, budgets) are actually available.
- Policy grammar, enforcement algorithms, precedence, managed settings or VS Code policy declarations. Follow the actual governing-runtime route; do not create a second UI-side policy engine.
- Built-in/organization templates, default profile names, vendor-specific instruction syntax, or approval prompts beyond those already approved.
- Any new permission grant, autonomous execution, privileged mode, secret access, inference-only local guarantee, or new inference budget/cost guarantee.

### Decisions for owner review before later engineering planning

1. Is the first release a profile editor for CloudForge Learning only, or do profiles apply across Work and Learning? Which scopes are visible, and which may be shared?
2. What authoring/activation contract exists in the separately drafted agent integration contract, and which UI fields are supported versus explicitly deferred?
3. Which runtime/host owns policy enforcement and effective-state reporting for each field, particularly tool selection, project context, remote providers, handoffs and budget limits? Reconcile with the managed-settings route for Copilot runtime controls and CloudForge Backend authority for workspace/project operations.
4. How are organization-managed defaults/denials shown without exposing confidential policy values? Which policy provenance and safe explanation are available to the client?
5. Are template profiles shipped, and who reviews their instructions, skill/source provenance, intended model/context and safety boundaries? Should the first version allow only user-authored drafts?
6. Which task/project context categories are selectable, how do read-only Work views/copies work in the actual runtime, and how are stale revisions invalidated?
7. What handoff behavior is supported: suggestion, explicit user selection, or automatic eligible handoff? What is the runtime's guarantee for context and permission non-escalation across nested delegation? Any deployment-command suggestion remains unavailable until an explicit user request and is for manual review only.
8. Which test scenarios can run as preview only, and if a live test is desired, what separate approval/data-disclosure/side-effect contract does it need?
9. Which profile budget dimensions are meaningful and enforced (model tokens, time, call count, local resource use, external spend), and what authoritative measurement is available? A future deployable-lab handoff is blocked when its scoped cost estimate is unavailable or stale; profile budgets cannot override that gate or authorize deployment.
10. How should profile versions, activation state, conflicts, rollback, concurrent edits and deletion work without overwriting user drafts or reviving stale permissions?
11. Which accessibility help and accessible-view providers already cover Learning Studio, and what entry point/verbosity behavior will be used if profile editing remains within that existing surface?
12. What is the exact AI-disabled behavior for the CloudForge extension's contributed commands and profile UI?
13. Which progress categories are eligible for default external-agent access within an active Learning project, which freeform notes remain excluded, and what revocation behavior is required? How will runtime/service enforcement be reported without claiming that the UI provides external-agent isolation? Remote-model disclosure remains subject to project/provider/category consent.

Resolve these with the owner and companion integration contract before any execution plan. This specification contains no implementation plan or claim that all owner decisions are settled.

## 11. Evidence references

### Checked-in Code evidence

- Learning Studio tab/state types, pinned skills, learning modes and records: `extensions/cloudforge/src/learning/model.ts:41-60, 88-160, 174-230`.
- Learning Studio Agents list (provider/auth, VS Code Agent View, MCP config and grants): `extensions/cloudforge/src/learning/learningPanel.ts:295-328`.
- Provider/model state passed to Learning Studio: `learningPanel.ts:367-396`.
- Existing proposal preview/apply and stale-revision review: `learningPanel.ts:445-490`.
- External MCP configuration and grant revocation: `learningPanel.ts:300-328, 683-701`.
- Provider connection/model selection and API key prompt: `learningPanel.ts:791-846`; provider/model metadata and token/tool-calling fields: `extensions/cloudforge/src/ai/model.ts:7-52, 70-160`.
- CloudForge MCP grant lifecycle and architecture scoping: `extensions/cloudforge/src/learning/mcpProvider.ts:40-128`.
- Built-in Plan/Ask/Explore and organization custom-agent/instructions registration: `extensions/copilot/src/extension/agents/vscode-node/promptFileContrib.ts:26-72`.
- Organization custom-agent retrieval and exposed profile-like fields: `extensions/copilot/src/extension/agents/vscode-node/githubOrgCustomAgentProvider.ts:15-27, 105-143`.
- Workspace/project and authorization ownership boundaries: root `AGENTS.md:7-23`; approved context and permission direction: `cloudforge-workspace-policy-spec.md` session artifact.

### Related session specifications

- `cloudforge-workspace-policy-spec.md` — project isolation, explicit context-sharing, protected data, remote-disclosure consent, capability map and operation approvals.
- `cloudforge-question-learning-spec.md` — curated sources, answer behavior, rights/provenance and local-first progress.
- `cloudforge-learning-labs-spec.md` — project creation, architecture preview, export, validation, cost and cleanup boundaries.
- `cloudforge-repository-lessons-spec.md` — source snapshots, reviewable lessons, tool-free source inspection and revision-aware updates.
- Separately drafted Agent Integration Contract — runtime support, context, capability and handoff contract; this UX draft does not replace it.

**Disposition:** Ready for owner review as an Agent Builder UX specification only. No CloudForge Builder implementation, profile storage/protocol decision, permission change, dependency install, repository edit, PR or engineering plan has been made.