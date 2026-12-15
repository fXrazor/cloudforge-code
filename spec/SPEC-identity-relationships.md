# Workload attachments, grants and trust — V1

Module 3 of the [approved identity architecture](capability-map.md#independent-identity-providers-and-identity--access) · Approved by owner · 14 December 2026

Depends on identity-collection. The [shared commands, stack, style, verification and boundaries](capability-map.md#shared-requirements-for-the-identity-modules) apply.

## Objective

An operator can attach a workload identity and grant a chosen operation at a specific scope without copying identifiers. A drawn connector alone changes no permission. Extend [graph provenance](SPEC-graph-relationship-provenance.md).

## Ownership and boundaries

`studio/src/model.ts`, `designConnections.ts`, `graphProvenance.ts`, `referenceInference.ts`, `resourceLinks.ts` and `policyDocuments.ts` own existing edits, references and evidence. Backend graph and validation remain authoritative for source-backed behavior. Reuse the inspector and the existing semantic undo history.

## Acceptance

- Distinguish workload attachment, scoped grant, policy attachment, trust, federation, impersonation, authentication evidence, inherited access, Terraform dependency and network connectivity. Label them in text, use distinguishable lines, expose keyboard details and make overlays optional. Show provider, API, scope, alias and supporting addresses in Technical view. Preserve design-only connectors.
- Validate source and target field types, identity purpose, cardinality, tenant, account, project and scope before acceptance. Application client ID feeds the service principal client ID. The receiving tenant's principal object ID feeds Azure RBAC. Managed identity resource ID attaches to the workload while its principal ID receives the grant. An application resource ID for federation is a separate identifier. Block incompatible or unproven conversions, ambiguous aliases and cycles.
- Respect workload-specific behavior. EC2 uses a compatible instance profile. Lambda uses the role reference. Distinguish ECS task and execution roles. Google service account attachment, an additive IAM member grant and impersonation have different scopes. Detect overlapping authoritative policies. Permit multiple attachments only where supported.
- Require explicit intent, role and scope confirmation. Optional profiles show provider-specific actions and conditions before acceptance. Flag wildcard scope, administrative grants, escalation paths, public members and weak trust. No auto-grant on connect. Show all proposed helper resources. On acceptance they have stable, inspectable addresses. Removing a link never silently deletes shared, imported or externally owned infrastructure.

## Required evidence

Test the three cloud examples and negative ID, role, cardinality and tenant cases, cancel with zero edits, undo and redo as one edit, duplicate, save/reload, history restore, source refresh, delete and template import. Verify no orphaned grants or helpers. A second graph database and exhaustive effective-permission analysis are excluded.

## Open questions

No unresolved product choices for this scope. The shared authorization boundaries apply.
