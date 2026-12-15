# Federation and reusable identity patterns — V1

Module 6 of the [approved identity architecture](capability-map.md#independent-identity-providers-and-identity--access) · Approved by owner · 14 December 2026

Depends on identity-discovery. The [shared commands, stack, style, verification and boundaries](capability-map.md#shared-requirements-for-the-identity-modules) apply.

## Objective

Model supported federation and reusable identity patterns without turning a diagram link into an unverified trust relationship. Offer cloud-native workload federation first, then Kubernetes and supported cross-cloud cases.

## Ownership and boundaries

Reuse the shared registry, policy editors, typed references, technical view, existing template authoring and import paths. Backend validates guarded projections and evidence through existing service boundaries. Introduce no parallel template manager, identity store or token exchange service.

## Acceptance

- A supported federation flow identifies the issuing system, recipient, principal mapping, expected audience, subject or provider-specific restriction, conditions and separate permission grants. Preserve exact claim semantics and validate the selected version's fields. An issuer or audience alone is insufficient. Keep unsupported patterns unavailable with explanations.
- Distinguish Entra application credentials from AzureRM managed identity federation. For AWS OIDC require appropriate role trust and verified claims. For Kubernetes include cluster issuer, namespace and service account. For AWS-to-Google model a verified pool, provider, attribute mapping, condition and scoped grant or impersonation. Do not force AzureAD when the selected path needs no directory resource.
- Offer templates through the current library with replaceable inputs, safe names, provider prerequisites and inspectable supporting resources. Initial representative patterns cover an Azure workload accessing storage, EC2 reading an S3 scope and a Google workload using a dedicated service account. No secrets, production IDs, broad default grants or preapproved permissions.
- Keep technical relationships discoverable in the same architecture. Large diagrams must support focused inspection without continuous background inventory. Never present partial trust as effective access.

## Required evidence

Test correct and incorrect issuer, subject, audience, tenant, AWS role, Kubernetes namespace and Google attribute conditions. Verify template insertion twice, rename, undo, deletion, history restore, clean export and both engine requirement trees. Compare overlay cost on the same 100-node and 1,000-node fixtures. Defer unsupported provider combinations, workforce administration, Conditional Access and privileged directory governance.

## Open questions

No unresolved product choices for this scope. The shared authorization boundaries apply.
