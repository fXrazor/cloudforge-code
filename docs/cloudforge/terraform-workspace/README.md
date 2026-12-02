# Terraform/OpenTofu Workspace Handoff

**Status:** Gate A product decisions are approved; the Backend editor-buffer snapshot proposal is approved at Gate B for incremental implementation, with T03 Backend validation/identity beginning. The capability is only partially implemented in Code. This bundle records requirements, evidence, current implementation boundaries, and remaining gates; it does not authorize work beyond the approved proposal or any Terraform/OpenTofu operation.

## Evidence freshness

The source specifications and audits record historical Code and Backend evidence. Code mainline is now at `4b3e056cc82`; refresh source references before relying on old line numbers. It includes desktop buffer capture and a dirty-buffer save guard, Studio same-field source conflict handling, structured expression editing, guided registry discovery, and Technical Graph provenance. Those commits do not establish that the cross-repository snapshot protocol, settings-first Studio projection, strict unsupported-input stale-view behavior, or a packaged end-to-end feature is complete. The Gate B proposal remains unmerged in the separate Backend review branch; see the [decision matrix](gate-a-decision-matrix.md) for its exact path and approval boundary.

## Documents

- [Executive plan and approval gates](plan.md)
- [Gate A authority and behavior decision matrix](gate-a-decision-matrix.md) (review draft; not approval)
- [Task breakdown](todo.md)
- [Workspace UI audit](specifications/ui-audit.md)
- [Workspace module specification](specifications/workspace.md)
- [Relationships module specification](specifications/relationships.md)
- [Guidance module specification](specifications/guidance.md)
- [Provider package-selection investigation](specifications/provider-package-selection.md)
- [Variables, State & Outputs, and Change Review specifications](specifications/variables-state-change-review.md)
- [Source safety specification](specifications/source-safety.md)
- [Package management specification](specifications/package-management.md)
- [Modules and providers specification](specifications/modules-providers.md)
- [Backend architecture audit](research/backend-architecture-audit.md)
- [Provider catalogue and Entra audit](research/provider-catalogue-entra-audit.md)
- [Terraform/OpenTofu configuration research](research/configuration-workspace-research.md)
- [Registry sidebar brand research](research/registry-sidebar-brand-research.md)

The module documents are proposals and review artifacts. Gate A's approved decisions are recorded in [GATE-A-DECISIONS.md](GATE-A-DECISIONS.md) and the detailed [decision matrix](gate-a-decision-matrix.md); the latter records subsequent user-approved boundaries and open choices. Gate B approved the cited Backend proposal for incremental implementation only. Later gates separately authorize any expanded contract, implementation, accessibility/performance validation, and readiness; neither approval authorizes Terraform/OpenTofu execution or infrastructure operations.

## Remaining work and boundaries

The Code-side capture/save-guard foundation and Studio conflict handling do not provide a complete live projection. The cross-repository snapshot contract and Backend T03 validation/identity remain in progress outside this Code worktree; settings readiness, parser/unsupported construct signaling, and Studio freshness/stale-view publication remain unimplemented or unverified. The approved strict policy withholds a new graph when a snapshot contains an unrepresentable construct, preserves raw text, and keeps the last valid view clearly marked stale; exact supported constructs and detection coverage remain open. Persistent variable profiles, state/runtime access, registry download claims, and final performance budgets remain deferred or unapproved. Use the decision matrix and task list for the bounded next steps.

No infrastructure operation was performed. The Backend checkout contained separate uncommitted changes during inspection; they were preserved and not modified as part of this Code documentation work.

## Current cross-repository template blocker

The Code `origin/main` revision above exposes **Remove from Downloaded** for remote templates and routes the action through `removeCachedTemplate`. Backend `origin/main` at the revision above still implements `removeCachedTemplate` by deleting from `LocalStore` only; its Rust doc comment says it removes an imported version, and the canonical protocol describes writes under the local template store. Therefore the remote Downloaded removal action has no matching Backend operation and cannot remove the online cached package. The [template handoff](../template-remove-and-downloads-handoff.md) must not mark this end-to-end behavior complete until a Backend/protocol contract is implemented and verified. No Backend files were changed here.

## Next authorized step

Continue T03 Backend snapshot validation/identity against the user-approved proposal in the unmerged `fxrazor-backend-synchronization-decisions` review branch. The Backend proposal and handoff still need their approval/status wording reconciled in that repository; this Code session did not edit or verify those files. In Code, do not expose live source updates until the supported settings projection and cross-repository contract are ready. Gate B authorizes incremental implementation against the proposal, not arbitrary syntax, a complete API design, or a claim that the feature is implemented.
