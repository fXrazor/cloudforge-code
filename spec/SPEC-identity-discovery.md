# Optional scoped cloud inventory — V1

Module 5 of the [approved identity architecture](capability-map.md#independent-identity-providers-and-identity--access) · Approved by owner · 14 December 2026

Depends on identity-compilation. The [shared commands, stack, style, verification and boundaries](capability-map.md#shared-requirements-for-the-identity-modules) apply.

## Objective

An operator can explicitly search supported identity inventory and reference an existing identity without transferring ownership, granting permissions or requiring a client secret just to browse.

## Ownership and boundaries

Rust owns authorization, credential acquisition, approved endpoints, pagination, limits and sanitized projections under `service/src/credentials/` and the existing account service. The extension and Studio display scoped results and forward opaque handles. Reuse the existing credentials framework. Review any canonical service change before exposing it. The [discovery evidence](../docs/cloudforge/terraform-workspace/research/identity-library-review.md#discovery-permissions-and-cost) defines the API separation.

## Acceptance

- Distinguish transient inventory, existing external input, declared Terraform data source, new managed resource and separately reviewed import. Selecting a result has no side effect. Explicitly choosing a data source counts toward provider requirements. Choosing a trusted external input does not automatically add an identity provider.
- Use Azure Resource Manager for managed identities and RBAC, Microsoft Graph for directory objects. Bind to the requested national cloud, directory, credential flow and audience. Permit eligible existing user sign-in. No forced app registration for offline authoring. Require suitable scoped authorization and surface consent limitations without silently requesting broader access. Keep delegated and application permissions distinct.
- Scope AWS role, profile, policy and trust lookups to the verified effective principal. Scope Google service account, IAM role, policy and workload pool queries to the verified project and authorized hierarchy. A successful region list cannot qualify these operations.
- Bound requests and retries, honor throttling, validate continuation destinations in Rust, partition caches by grant and identity, and invalidate on switch, sign-out or revoked access. Keep tokens, raw policies containing sensitive data and continuation URLs private. Distinguish partial, empty, unavailable and denied results.

## Required evidence

Use mocked ARM, Graph, AWS and Google responses. Test wrong audience, wrong tenant, expiry, refresh failure, missing consent, malformed pagination, throttling, offline behavior, same display names in different accounts and a slow response after a switch. Assert no cross-scope results, tokens, secret canaries or unrequested code changes. No background enumeration, admin consent automation or live tenant writes.

## Open questions

No unresolved product choices for this scope. The shared authorization boundaries apply.
