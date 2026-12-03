# Cross-cutting UX and user-journey review

**Status:** Specification-only review of the five CloudForge module drafts linked below, refreshed for the latest owner decisions on project sharing, conceptual learning, cost-gated deployable-lab handoff, and deployment-command suggestions. Reviewed 2026-12-02 against the Code evidence snapshot `a5ea542e501293db0e500e70b7dd43ddf26a4c54`. This review identifies alignment and remaining gaps; it does not approve any module or authorize implementation.

## Decision status: direction is not specification approval

Recorded owner-approved/owner-directed inputs to preserve include: a shared configurable Work/Learning workspace; Learning isolation by default with two explicit Work-to-Learning alternatives (separate copy or temporary read-only view); Learning projects shared only as reviewed copies, with progress excluded by default and credentials/state excluded; local-first user-controlled progress; an agent capability map and minimum authorized context; hard AI-context exclusions for credentials, Terraform/OpenTofu state and grant tokens; remote disclosure consent bound to project/provider/data categories and renewed on scope change; fresh approval for agent-initiated consequential writes; conceptual exercises first, with simulation considered only in a later specification; a cost estimate required before any future deployable-lab handoff; agent deployment-command suggestions only on explicit user request, for manual review and never automatic execution; and question-learning with versioned curated content, Hints first as the proposed default, and an explicitly selectable Immediate explanation mode. These decisions constrain the drafts; they are not evidence of shipped behavior.

All five module documents remain **drafts for project-owner review**. Their MUST statements, acceptance criteria, screen flows and unresolved details are not fully approved specifications. The approval history in Workspace Policy §2/§12 also distinguishes the historical Gate A-open handoff from later approved Gate A/B decisions recorded in unmerged synchronization sessions: do not reopen decisions already approved, and do not imply those changes have merged or are implemented. Specification approval and approval of an execution plan are separate gates; neither is granted by this review.

## Cross-document consistency

- **No direct contradiction found in the central safety rules.** The modules consistently separate mode from authorization, keep question/source text distinct from generated analysis, preserve protected-data exclusions, treat source/model content as untrusted, prohibit implicit project creation and infrastructure execution, and distinguish offline/static checks from engine/cloud validation.
- **Work/Learning transitions agree in principle.** Both approved paths require explicit approval; the read-only view cannot write, persist a copy, or silently fall back to copying. The unresolved choice is which paths and data categories ship first, plus view lifetime and the relationship between a workspace mode and a project's identity. Agent Builder also leaves its own Work/Learning applicability open.
- **Approval words describe different decisions.** Keep source-rights review, Work-to-Learning context-sharing approval, project/provider/category remote-disclosure consent, agent-write approval, ordinary user save confirmation, and future budget acknowledgement distinct. None substitutes for another. Workspace Policy explicitly avoids adding per-edit approval to ordinary user edits or local progress; that should govern any ambiguous “approval” wording elsewhere.
- **Teaching/reveal is aligned but not fully integrated.** Question Learning requires the active preference to govern every question presentation and prevents answer leakage in Hints first; Learning Labs carries that preference forward. Preference persistence scope remains open. Any lab handoff must preserve it across initial AI hints, UI/accessibility surfaces and generated explanations; selecting Immediate explanation is a reveal choice, not tool, project or remote-disclosure consent.
- **The initial question-to-export path is a proposal, not an approved release slice.** Learning Labs sketches question → analysis → transient architecture preview → guided lesson → optional text export. Question Learning intentionally stops before architecture/lab creation. The owner-directed first Terraform export is a new, reviewed Azure VNet example only; actual content rights, supported resource/provider/version coverage, destination behavior and loss limits remain unresolved. Keep export unavailable until its separate technical coverage is approved; no step permits init, validate, plan, apply, destroy, scripts or cloud provisioning.
- **Progress, sharing and inference are not conflated.** Local-first progress is not automatic sync, local-only inference, or permission to include progress in a model request. External agents may access approved task-relevant progress by default only within the active Learning project; reviewed copies omit progress unless the user explicitly reviews and selects categories to include. Remote-model disclosure still needs project/provider/category consent; storage durability, retention, deletion, backup and export remain open.
- **Conceptual exercises and deployable handoffs are distinct.** Initial question/repository lessons are conceptual/manual, not simulated environments. Simulation is deferred to a separate specification. A future deployable-lab handoff is blocked until a scoped estimate is available; this does not block conceptual learning or approved non-deployable exports. Estimates and acknowledgements are not execution consent or spending guarantees.
- **Deployment-command suggestions are bounded.** Agents do not volunteer deployment commands. An explicit user request may produce a clearly non-executable suggestion for manual review, but neither a profile nor a handoff may run it or authorize deployment.
- **Repository-source acquisition has an ordering ambiguity.** Repository Lessons requires rights/intended-use review before content acquisition, while the review needs source/license evidence. Specify the boundary between permissible source/repository metadata lookup and downloading selected lesson payloads; do not let “public” or a repository-level license field stand in for per-content rights review.

## Proposed end-to-end UX flow (15 nodes)

```mermaid
flowchart TD
  Q["1 Select question and version"] --> R["2 Review source rights and provenance"]
  R --> A["3 Choose Hints first or Immediate explanation"]
  A --> S["4 Select project and context scope"]
  S --> C["5 If remote: scope consent; enforce exclusions"]
  C --> F["6 Separate facts, assumptions and unknowns"]
  F --> H["7 Teach with the active reveal preference"]
  H --> P["8 Review solution and alternatives"]
  P --> V["9 Preview architecture transiently"]
  V --> G["10 Check coverage, support and revision"]
  G --> L["11 Continue to guided lesson"]
  L --> T["12 Optional explicit Learning-project save"]
  T --> X["13 Review optional IaC text export and omissions"]
  X --> E["14 Explicitly save reviewed text; do not run"]
  H -. "independent, user-controlled" .-> LP["15 Local progress, version-linked"]
```

A failed rights, consent, authorization, stale-revision or support check must stop the affected path, explain the boundary and preserve the draft; it must not broaden context, switch provider, create a project, or retry through an alternate path. Progress is independent of export, validation, deployment and cleanup.

## Priority-ordered gaps for owner resolution

**P0 — Approve scope, not just direction.** Decide whether these five modules form one initial experience or staged releases, and explicitly approve each resulting specification before any execution plan. Keep Gate A/B history accurate; do not treat later unmerged decisions as implementation evidence.

**P0 — Bound the initial question-to-export slice.** Preserve the owner-directed first Terraform export as a new, reviewed Azure VNet example only—not arbitrary imported infrastructure—and define its supported resource/provider/version subset, loss-report threshold, destination/save behavior and unsupported-state UX. If the separately gated technical coverage is not approved, keep export unavailable rather than imply generated text is validated or deployable. Preserve the prohibition on execution. Any future deployable-lab handoff requires an available, appropriately scoped cost estimate; an unavailable estimate blocks that handoff, not conceptual learning or non-deployable export.

**P1 — Set Work/Learning transition semantics.** Decide which of the approved copy/read-only options ships, the exact categories each can expose, temporary-view lifetime and cleanup, cancellation/return behavior, and whether mode is workspace preference, project capability, or both. Keep Learning-project sharing as reviewed copies, omit progress by default, and require explicit review to include selected progress categories. Reconcile this with Agent Builder's unresolved profile scope without equating a mode switch with authorization.

**P1 — Define fault isolation and recovery across modules.** Existing drafts mention stale state, unsupported/partial input, provider failure, denied grants, rights blocks, consent and save errors, but lack one user-facing fault map. Distinguish source/rights, context filtering, provider/consent, parser/converter coverage, revision conflict, guarded save/export, and local-progress storage failures; state what can continue without AI, how to retry safely, what draft/progress is preserved, and which authority owns the diagnosis. Diagnostics must be actionable and redacted. A failure in one stage must not produce a success-shaped fallback in another.

**P1 — Unify navigation and accessibility across Studio, canvas and lesson flow.** Reuse the existing Learning Studio Models/Skills/Agents surfaces and existing project/canvas identity; avoid a parallel persistent navigation tree. Specify cross-surface breadcrumbs/context labels (mode, project, revision, answer preference), focus/selection restoration on transition or cancellation, and a consistent accessible alternative to architecture diagrams. Each surface needs keyboard/screen-reader/zoom/high-contrast status behavior. If this adds a new interactive surface, include focus-scoped Accessibility Help, Accessible View for rich content, and verbosity hint; if it extends Learning Studio, update its existing help/view rather than duplicating navigation.

**P1 — Close local-progress lifecycle and disclosure boundaries.** Confirm local storage owner, durability, retention, deletion/reset, backup/restore and export/sync behavior. Keep content-package version links; resolve eligible progress categories for copy inclusion and active-project agent context, revocation behavior, and any remote disclosure under the existing category-scoped consent. Local-first must not imply a storage-security guarantee or local inference that has not been specified.

**P2 — Define cross-module provenance and offline semantics.** Relate question/package version, source snapshot/commit, lesson version, project/source revision and export provenance so a learner can trace an exported file back to reviewed inputs and compare updates without overwriting. Clarify that Repository Lessons “offline-only” starts from an already authorized local snapshot and differs from explicitly saving a lesson for offline use.

## Trace links to module drafts

| Draft | Relevant coverage in this review |
|---|---|
| [Workspace policy](cloudforge-workspace-policy-spec.md) §§2–8, 10–12 | Approved direction vs draft status; mode/context boundaries, approvals, exclusions, accessibility and unresolved policy decisions. |
| [Question learning](cloudforge-question-learning-spec.md) §§3–6, 8 | Versioned/right-checked content, answer preference, source-preserved reasoning, local progress, privacy, accessibility and open decisions. |
| [Learning labs](cloudforge-learning-labs-spec.md) §§1–7, 9–10 | Initial question-to-preview/lesson/export path, non-execution, partial support, project save, cost/cleanup and acceptance outcomes. |
| [Repository lessons](cloudforge-repository-lessons-spec.md) §§1–10, 11–12 | Source pinning and rights gate, analysis/review, offline save, project creation, provenance, accessibility and acquisition questions. |
| [Agent Builder UX](cloudforge-agent-profiles-builder-ux-spec.md) §§3–10 | Shared-surface navigation, profile/context boundaries, permissions, handoffs, diagnostics, accessibility and unresolved Work/Learning scope. |

**Disposition:** Cross-cutting review only, refreshed alongside the five source drafts to reflect the latest owner decisions. This is not an implementation plan, spec approval, or authorization to change code, install dependencies, operate infrastructure, or open a PR.