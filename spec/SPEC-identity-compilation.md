# Terraform and OpenTofu round trips and deployment review — V1

Module 4 of the [approved identity architecture](capability-map.md#independent-identity-providers-and-identity--access) · Approved by owner · 14 December 2026

Depends on identity-relationships, deployment-targets, deployment-state-safety. The [shared commands, stack, style, verification and boundaries](capability-map.md#shared-requirements-for-the-identity-modules) apply.

## Objective

The visible architecture, saved Terraform and OpenTofu requirements and reviewed deployment describe the same identities, permissions, providers and inputs. Preserve [target verification](SPEC-deployment-targets.md) and [state safety](SPEC-deployment-state-safety.md).

## Ownership and boundaries

Use `studio/src/terraformProjection.ts`, `cloudlab-core/terraform.ts`, the extension's guarded edit and Deployment Center paths and the existing backend `service/src/core/terraform_graph.rs`, input and plan boundaries. Coordinate with deployment safety work. Identity editing may be tested offline while managed execution remains unavailable for unverified targets.

## Acceptance

- Generate deterministic references from validated field mappings, preserving provider sources, local names, aliases, constraints, lock evidence, resource modes, module provider maps, module inputs and outputs. Resolve each module independently. Preserve existing custom HCL and expressions. Avoid duplicate requirements, redundant dependencies, automatic imports and redundant provider blocks.
- The mixed application, service principal and Azure role assignment example must survive import, edit, save, reopen and export with both providers and the reviewed permission scope. Do not duplicate inline and separately managed attributes. Repeated exports with no edits are stable. The AzureRM-only workflow remains free of implicit Entra declarations.
- Before managed execution expose additions, removals, replacements, trust expansion, principal and permission scope in existing review surfaces. Check identities and state through the deployment safety contract. Reject an unresolved module, stale binding, changed input, unsupported conversion, broad unconfirmed grant or stale approval. Preserve the exact saved plan. Show incomplete analysis honestly.
- Keep credentials, sensitive values, raw state and raw plan data out of logs, snapshots, project bundles, history, webviews and templates. Never substitute a discovery token for engine authorization.

## Required evidence

Compare real provider trees in disposable roots on both engines, check formatted output, verify round trips including aliases and renamed child providers, and run validation when authorized provider packages are available. Cover mismatches, cancellation and stale digests with simulated workers. A negative test must start zero apply workers. No real cloud mutation, new scheduler or remote-state feature is included.

## Open questions

No unresolved product choices for this scope. The shared authorization boundaries apply.
