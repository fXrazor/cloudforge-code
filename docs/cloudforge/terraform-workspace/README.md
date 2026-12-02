# Terraform/OpenTofu Workspace Handoff

**Status:** Durable planning and research bundle only. Gate A remains unresolved, and the proposed Terraform/OpenTofu workspace capabilities are not implemented or authorized for implementation. The user-selected direction is guided visual/forms and structured expression authoring alongside optional raw source editing, including live projection of unsaved buffers; this describes intended behavior, not shipped behavior.

## Evidence freshness

The source specifications and audits record Code revision `ac49a9d9748357bdad8669654b7a4ea1d653e42d` and Backend revision `9bf399fca636034ac3c8f8a70bc1009ef6f538ed` as historical evidence baselines. During this documentation integration, Code `origin/main` was `560ce80597ee5b865120d8dff3b790f85689d625`; Backend `origin/main` was fetched and remained `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`. Recheck both repositories and their handoffs before using source line references or starting implementation. These revisions do not establish the packaged product's behavior.

## Documents

- [Executive plan and approval gates](plan.md)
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

The module documents are proposals and review artifacts. Gate A must record the authority/ownership and safety decisions across Code and Backend before any shared implementation contract is drafted. Later gates separately authorize contracts, implementation, accessibility/performance validation, and readiness; approval of a specification or this handoff is not implementation permission.

## Gate A decisions still open

1. Ownership and reconciliation among saved HCL, unsaved editor buffers, and the single Studio `Architecture` draft.
2. The supported HCL/JSON subset and parser behavior, including unsupported syntax preservation.
3. Invalid-buffer behavior, last-valid projection retention, and stale/incomplete labeling.
4. Conflict resolution and undo/history semantics across source, forms, and graph.
5. A coherent multi-file snapshot identity, revision coverage, and compatible Code/Backend protocol.
6. Workspace trust and authorization boundaries for source projection and package access.
7. Variable profile persistence, precedence, secret handling, and consumption.
8. State/output exposure, freshness vocabulary, and permitted provenance.
9. Registry/catalogue ownership, Terraform/OpenTofu service compatibility, navigation, and logo/trademark rights.
10. Measured performance budgets, cancellation/debounce behavior, and large-file/workspace limits.

No infrastructure operation was performed. The Backend checkout contained separate uncommitted changes during inspection; they were preserved and not modified as part of this Code documentation work.

## Current cross-repository template blocker

The Code `origin/main` revision above exposes **Remove from Downloaded** for remote templates and routes the action through `removeCachedTemplate`. Backend `origin/main` at the revision above still implements `removeCachedTemplate` by deleting from `LocalStore` only; its Rust doc comment says it removes an imported version, and the canonical protocol describes writes under the local template store. Therefore the remote Downloaded removal action has no matching Backend operation and cannot remove the online cached package. The [template handoff](../template-remove-and-downloads-handoff.md) must not mark this end-to-end behavior complete until a Backend/protocol contract is implemented and verified. No Backend files were changed here.

## Next authorized step

Name one Code/Backend integration owner and record the Gate A decisions in both repository handoffs. Only then draft and review the bounded source-snapshot contract under Gate B. Do not infer implementation authorization or backend capability from the task breakdown.
