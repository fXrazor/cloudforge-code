# Shared Identity & Access collection — V1

Module 2 of the [approved identity architecture](capability-map.md#independent-identity-providers-and-identity--access) · Approved by owner · 14 December 2026

Depends on identity-provider. The [shared commands, stack, style, verification and boundaries](capability-map.md#shared-requirements-for-the-identity-modules) apply.

## Objective

Someone searching for a role, principal or workload identity can start in a provider library or in Identity & Access and reach the same editable definition. Extend [resource forms](SPEC-forms.md) without shrinking the default canvas.

## Ownership and boundaries

`studio/src/ResourceCatalogue.tsx`, `catalogue.ts`, `App.tsx`, `providerCatalogue.ts`, `serviceAdapter.ts` and `ResourceFields.tsx` own browse, placement and inspection. The host forwards verified inventory and coverage. Reuse existing search, icon index and provider package actions. Do not create another provider, region selector or parallel resource registry for this collection.

## Acceptance

- Offer function groups for workload identities, applications, permissions, trust and federation. Filter by actual provider, scope, ownership and compatible workload. Global search deduplicates exact definition keys. Both entry points produce the same node, defaults, field editors and HCL. Switching views changes no source, account, selection history or undo state.
- Entra has an independent Studio entry with separate resource and data listings, release and evidence status. When unavailable, provide an actionable schema or package explanation without silently downloading anything. An unsupported field or type remains available in preserved source. Gate edits by the exact selected schema.
- Include managed identities, Azure RBAC definitions and assignments, Entra registrations and service principals, AWS IAM roles, profiles and policies, and Google service accounts and IAM from the existing definitions. Do not duplicate configuration, rules or icons. Resolve Entra scope to the directory, AWS global IAM to its account and Google identities to the appropriate project. Never inherit a resource group, UK South or subnet solely from the selected canvas container.
- Use a compact contextual inspector with keyboard search, visible focus, screen-reader labels and an explanation for unavailable actions. Keep visual placement separate from infrastructure arguments.

## Required evidence

Test selecting the same item twice via different views, data versus managed mode, package-only and stale inventory, narrow panes, keyboard return, offline use and no credential requests on load. Compare idle startup, first open and warm search on identical projects. Keep provider payloads lazy. A separate always-visible identity dashboard and workforce administration are deferred.

## Open questions

No unresolved product choices for this scope. The shared authorization boundaries apply.
