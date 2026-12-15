# Independent Entra schemas and provider requirements — V1

Module 1 of the [approved identity architecture](capability-map.md#independent-identity-providers-and-identity--access) · Approved by owner · 14 December 2026

Depends on Existing provider store. The [shared commands, stack, style, verification and boundaries](capability-map.md#shared-requirements-for-the-identity-modules) apply.

## Objective

A project can use Entra on its own, alongside AzureRM or through a child module. A project that does not use it gains no AzureAD requirement, installation, login, region or configuration. This extends [package discovery](SPEC-provider-package-discovery.md) and [provider switching](SPEC-provider-switching-workflow.md).

## Ownership and boundaries

Reuse `src/providers/model.ts`, `src/canvas/lockedCatalogue.ts`, `src/canvas/serviceAdapters.ts` and `src/extension.ts`. Studio's `studio/src/providerCatalogue.ts`, `catalogue.ts` and `cloudlab-core/catalog/` must distinguish a cloud used for placement from the provider owning a schema. Backend `service/src/catalogue.rs` and `service/src/core/catalogue/` remain the authority for immutable snapshots. Reuse the two current resource and data-source form kinds. Provider settings require a separate verified schema projection before offering editable provider arguments. Until then preserve unsupported configuration and link to its source.

## Acceptance

- Identify a definition by full source including registry, exact release, schema format and digest, mode and type. Verify the project's dependency report, current source revision and unique lock match. Preserve provider provenance. A versionless preview cannot claim a verified match. Refuse swapped publishers, stale reports, conflicting hashes and unsupported schema formats. Do not silently select the newest release.
- Bind local provider names, aliases, module paths and tenants separately from the immutable shared definition. Keep same-named aliases under different providers distinct. Switching releases, projects or engines invalidates stale fields and responses. Resource and data source sharing a name expose their own fields. Provider configuration uses a separate mode. A provider package is distinct from a usable schema.
- Resolve real usage from structural configuration, including explicit provider mappings. A directory resource or lookup requires its actual provider. A child with its own provider requirement contributes to the resolved dependency tree without manufacturing unused root configuration. Preserve manually declared providers and aliases. Preserve owner-authored settings even when unused. Offer reviewed removal of obsolete generated requirements only after accounting for modules and prior state. Never edit lockfiles automatically.
- Catalog selection, installed schema, drawing-only icon, display cloud, comment, label, quoted example, directory inventory result, user-supplied object ID and AzureRM managed identity do not create an AzureAD dependency. Do not infer a new provider from a type prefix when the configuration explicitly maps it elsewhere. An unknown or unresolved mapping stays visible with a diagnostic.
- A directory-only root can use application registration, service principal and supported lookups without AzureRM, Azure region or subscription fields. Combined projects retain independent constraints. Keep alternative directory providers opt-in and separate.

## Required evidence

Replay the [engine comparison](../docs/cloudforge/terraform-workspace/research/identity-library-review.md#provider-requirement-checks) on generated configurations and check an unchanged AzureRM-only file set byte for byte. Compare the exact selected version before and after importing an explicit AzureAD constraint and a mixed grant. Run synthetic same-type, cross-registry, two-release, two-alias and kind-confusion tests in Node and Rust. Verify no initialization, auth or writes on browse. Defer non-workload directory administration and any automatic upgrade.

## Open questions

No unresolved product choices for this scope. The shared authorization boundaries apply.
