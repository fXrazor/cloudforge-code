# Code and Studio variable synchronization — V1

Approved by the user on 13 December 2026. [Shared commands, conventions and boundaries](capability-map.md#studio-inputs-and-form-refinement) apply.

## Objective

A user editing a root module sees the same declarations and references from code, Variables and the field picker. App.tsx and resourceValues.ts already hydrate declarations. The cause of a missing declaration in the reported session remains unverified.

## Acceptance

- In a root containing only variables.tf, add a string declaration named region. After a valid live projection it appears once, with its source and unsaved status. Save, reopen and verify the same entry. Repeat with a declaration in main.tf and with the inspector initially closed.
- Selecting region on a compatible resource generates `var.region`. Show its uses and jump to each field or source. Offer to declare a missing reference with user-confirmed type. Distinguish undeclared uses from assignments without declarations.
- Creating a variable in Studio shows the target variables.tf or existing owning file. Preserve unrelated blocks, validation, comments and exact type constraints. Show pending, saved or failed status. Keep unsupported declarations visible with Open source. Never silently drop a skipped edit.
- Reconcile add, edit, delete and rename across files. Block ambiguous duplicates, stale saves and conflicting edits with a comparison and reload option. Preserve last valid data during partial parses and mark it stale. No cross-root leakage or resurrection after delete. Protect sensitive and ephemeral metadata even on refresh.

## Evidence required

Exercise resourceValues, projectFiles, live projection and hosted save/reopen with empty graphs, dirty buffers, split files, duplicate names, malformed source and simultaneous edits. Confirm undo restores bindings. Defer automatic bulk renames across modules until references can be proven complete.
