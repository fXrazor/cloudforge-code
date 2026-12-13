# Input review before a run — V1

Approved by the user on 13 December 2026. [Shared commands, conventions and boundaries](capability-map.md#studio-inputs-and-form-refinement) apply.

## Objective

Let a user see what a selected run can resolve and correct missing or conflicting inputs without leaving Studio. Keep this review contextual to the run.

## Acceptance

- Summarize required, missing, overridden, protected and unresolved inputs for the selected root, runtime, workspace and ordered file selection. List actionable problems first. Show each contributing source and the winning source only when proven by the service. Distinguish defaults, previews, auto-loaded files, explicitly selected files and protected bindings.
- Offer Go to declaration, Edit assignment or Set secret for the relevant issue. Restore focus and recompute on return. Never include secret values in summaries, diffs or errors.
- Prevent a managed noninteractive run with a known missing required input, stale review, unavailable protected binding or conflicting protected assignment. Explain any unknown external inputs. Invalidate review on source, scope, file selection or binding changes. Keep the existing run confirmation and authorization boundaries.

## Evidence required

Compare review against disposable Terraform and OpenTofu runs with differing file order, unset inputs, defaults, overrides and protected bindings. Test stale changes between review and start. Verify keyboard correction and re-entry. Defer remote workspace variable management.
