# CloudForge agent and learning work

This folder preserves the product discovery, capability map, owner-approved handoff boundaries, and five module drafts for CloudForge agent and learning work. These documents are planning and review artifacts; they do not authorize implementation, content acquisition, infrastructure operations, or release.

## Status and approval boundaries

- [Capability map](cloudforge-capability-map.md): approved product direction and specification order, not approval of individual specifications or implementation.
- [Integrated handoff](cloudforge-integrated-handoff.md): owner-approved handoff with explicit blockers. Its approval is not implementation authorization.
- [Code/product engineering handoff](cloudforge-code-product-engineering-handoff.md): draft engineering handoff based on module drafts; dependent work remains blocked by its stated decisions and gates.
- [Phase 01 discovery](cloudforge-phase-01-discovery.md): read-only discovery report.
- [Cross-cutting UX review](cloudforge-cross-cutting-ux-journey-review.md): review only; the five module specifications below remain drafts for project-owner review.
- [Workspace policy](cloudforge-workspace-policy-spec.md), [Question learning](cloudforge-question-learning-spec.md), [Learning labs](cloudforge-learning-labs-spec.md), [Repository lessons](cloudforge-repository-lessons-spec.md), and [Agent Profiles and Builder UX](cloudforge-agent-profiles-builder-ux-spec.md): proposals, not approved implementation specifications.

The capability map's approval to use the module drafts as a requirements baseline for a draft engineering handoff does not change the module specifications' draft status. The approved boundaries distinguish product requirements from unresolved choices, implementation authority, Backend enforcement, and shipped behavior.

## Current Code status

The copied discovery/specification artifacts use historical Code evidence at `a5ea542e501293db0e500e70b7dd43ddf26a4c54`; refresh source references before relying on them. At Code implementation evidence revision `4b3e056cc82` (subsequent mainline changes were documentation-only), relevant Terraform/Studio work already present includes:

- Desktop buffer snapshot capture, version identity, debounce/cancellation coordination, and a dirty-buffer save guard (`extensions/cloudforge/src/canvas/bufferSnapshot.ts`, `extensions/cloudforge/src/extension.ts`; commit `4737eb3088e`). This is capture infrastructure, not proof of a Backend snapshot protocol or a complete live Studio projection.
- Same-field source/Studio conflict detection, preservation, review, and resolution in Studio (`extensions/cloudforge/studio/src/sourceConflicts.ts`, `SourceConflictDialog.tsx`, and `App.tsx`; commit `ac338155f76`).
- A bounded structured-expression editor, guided registry discovery, and Technical Graph relationship provenance (commits `0521c8893a0`, `4737eb3088e`, and `31ad94b2b50`).

The Backend proposal and a private bounded snapshot/projection proof are now in Backend main through [PR #15](https://github.com/fXrazor/cloudforge-backend/pull/15); [PR #16](https://github.com/fXrazor/cloudforge-backend/pull/16) updated the Backend handoff. The proof is not wired into the public Stage 14 RPC and does not complete the cross-repository feature. Settings-first Studio publication, strict unsupported-source stale-view behavior, and the proposal's open construct/identity/error/capability/memory decisions remain unimplemented or unresolved.

The copied discovery/specification artifacts preserve their original evidence snapshots and approval-time status. In particular, the copied [Code/product engineering handoff](cloudforge-code-product-engineering-handoff.md) says the Backend proposal remains unmerged; that statement records its earlier review checkpoint and is not current. Do not treat these historical statements as current Backend implementation evidence; use this index and the current [Terraform/OpenTofu decision matrix](../terraform-workspace/gate-a-decision-matrix.md) for the merged private-proof scope and remaining gates.

The selected strict behavior for unrepresentable source constructs remains a requirement, not an implementation claim: withhold the new graph, preserve raw text, and keep the last valid view clearly marked stale; distinguish `parser-unavailable` from invalid syntax and unsupported constructs. Exact supported constructs and detection coverage remain open. See the [Terraform/OpenTofu decision matrix](../terraform-workspace/gate-a-decision-matrix.md), [plan](../terraform-workspace/plan.md), [task list](../terraform-workspace/todo.md), and root [Code handoff](../../../HANDOFF.md) for current status and next actions.

## Documents

| Document | Purpose |
|---|---|
| [Capability map](cloudforge-capability-map.md) | Approved direction, evidence limits, module boundaries, and proposed order |
| [Integrated handoff](cloudforge-integrated-handoff.md) | Cross-workstream outcome, blockers, coordination, and acceptance gates |
| [Code/product engineering handoff](cloudforge-code-product-engineering-handoff.md) | Code-owned task mapping and dependencies |
| [Phase 01 discovery](cloudforge-phase-01-discovery.md) | Existing capability and evidence inventory |
| [Cross-cutting UX review](cloudforge-cross-cutting-ux-journey-review.md) | Alignment and cross-module decisions that remain open |
| [Workspace policy specification](cloudforge-workspace-policy-spec.md) | Project scope, authority, consent, and operation boundaries |
| [Question learning specification](cloudforge-question-learning-spec.md) | Question provenance, answer reveal, and local progress |
| [Learning labs specification](cloudforge-learning-labs-spec.md) | Conceptual learning, architecture preview, and gated export |
| [Repository lessons specification](cloudforge-repository-lessons-spec.md) | Bounded source selection, rights review, and lesson provenance |
| [Agent Profiles and Builder UX specification](cloudforge-agent-profiles-builder-ux-spec.md) | Profile authoring and review UX boundaries |
