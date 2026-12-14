# Cloud Cost Graph — Architecture Baseline

## Offline estimator recheck on 13 December 2026

The extension's canvas/planReview.ts applies static Azure resource-type rates. They are independent of the Studio graph category. The previous UK South fallback could label a plan or baseline without an actual region. Draft review and estimates now use unspecified when no region is supplied. Readiness and advisor summaries distinguish offline subtotals from missing coverage. Deleting an unpriced resource leaves its baseline and savings unknown. A free catalogued node can coexist with unknown paid resources.

The rate table cannot establish a VM price, regional savings, total bill or GBP budget. It has no account usage, regional price refresh, quantity engine or offline price-cache proof. The architecture below remains a design target.

| Metadata | Value |
|---|---|
| Specification ID | CF-FINOPS-GRAPH-001 |
| Version | 0.1.0 — proposed architecture baseline |
| Date | 1 December 2026 |
| Status | Draft — owner decisions incorporated; design approval required; implementation not authorised |
| Intended recipients | GitHub Copilot, autonomous software engineering agents, architecture and UX reviewers |
| Authoring role | Principal software architecture and design engineer |
| Parent system | CloudForge desktop cloud architecture / IaC workspace |
| Suggested location | `docs/cloudforge/CF-FINOPS-GRAPH-001.md` (resolved to the existing CloudForge documentation convention) |
| Applicable repositories | `Z:\CloudForge-Code` and `Z:\CloudForge-Backend` |
| Dependencies | Existing graph model, resource/provider catalogues, project persistence, desktop shell, backend service, design tokens and handoff process |
| Approval | Project owner; architecture and design decisions recorded before implementation |
| Normative language | MUST = mandatory; SHOULD = recommended unless an ADR justifies deviation; MAY = optional |

This is an initiative-level architecture baseline, not an implementation plan or permission to change product code or the service protocol. The approved initiative decomposition is in [the FinOps capability map](../../spec/finops-capability-map.md). Each module still requires its own specification and approval in dependency order.

## 1. Objective

Let a CloudForge user inspect architecture-linked cost estimates and actual provider-reported cost data for AWS, Azure, and Google Cloud from the existing technical graph. The product MUST clearly distinguish a model derived from public/provider price catalogues and user-supplied usage assumptions from cost and usage records reported for a connected cloud account.

The primary user is an infrastructure author who wants to understand likely operating cost while designing an architecture, then inspect costs reported for a connected account separately. V1 does not calculate estimate-versus-actual deltas. The interface should minimize setup, explain uncertainty, and never imply that an estimate is an invoice or that a billing record is attributable to a design resource when it cannot be reliably matched.

## 2. Current state and evidence

- The Studio technical graph projects a `costCategory` for each node, but no price, usage, estimate, or observed-cost value is calculated (`extensions/cloudforge/studio/src/technicalGraph.ts`).
- The resource details view currently says **Cost estimate — Not estimated. A pricing service is not connected** (`extensions/cloudforge/studio/src/ResourceWorkspace.tsx`).
- CloudForge already has per-project Cloud Accounts. The Backend validates linked provider identities and protects optional secrets outside the project directory (`service/src/cloud_connections.rs`, `service/src/credentials.rs`). This is not a billing-data ingestion contract.
- CloudForge Code owns the Studio integration; CloudForge Backend owns the Rust service, guarded operations, and sensitive cloud-data access. The canonical service contract is `docs/protocol/cloudforge-service-v1.md`.
- The Code checkout was inspected at `8cc075e26a4` (`main`, 11 commits behind `origin/main`) and the Backend checkout at `9bf399f` (`main`). Both have pre-existing modifications and untracked work; this specification adds no changes to Backend.

### Provider source semantics

The provider APIs named in the initial proposal expose price catalogues, not the user's actual billed usage:

| Provider | Catalogue rates for estimates | Actual account cost/usage source |
|---|---|---|
| AWS | [Price List Query API](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_pricing_GetProducts.html), including `GetProducts` product and price information | [Cost Explorer `GetCostAndUsage`](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_GetCostAndUsage.html) |
| Azure | [Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices), which provides retail rates and is unauthenticated | [Cost Management Query - Usage](https://learn.microsoft.com/en-us/rest/api/cost-management/query/usage), queried at an authorized scope |
| Google Cloud | [Cloud Billing Catalog API](https://cloud.google.com/billing/v1/how-tos/catalog-api), which lists public SKU pricing; account-specific pricing is a different API | [Cloud Billing export to BigQuery](https://cloud.google.com/billing/docs/how-to/export-data-bigquery); resource-level records require an appropriate detailed export and are not available for every service |

The actual-cost connectors therefore have different authorization and setup requirements from the catalogue adapters. In particular, Google Cloud actual cost data is not returned by the public catalogue API and requires a configured billing export.

## 3. Goals, non-goals, and anti-goals

### Goals

- Provide separate **Estimate** and **Actual** views on the existing technical graph, without creating a second architecture model or duplicate topology.
- Integrate the three provider price catalogues and account-reported cost sources identified above through separate adapters.
- Offer a useful monthly estimate for a prioritized set of common compute, storage, network, and managed-database resources.
- Make pricing source, effective date, usage assumptions, observed time period, freshness, and resource-attribution confidence inspectable.
- Use an existing per-project Cloud Account only after explicit user consent and confirmation that it has read-only billing access.
- Preserve the existing CloudForge desktop and Rust service boundary; no permanent service or external cache infrastructure is part of this proposal.

### Non-goals

- Changing Terraform configuration, provider CRUD behavior, deployment plans, or infrastructure state.
- Applying, destroying, or otherwise mutating cloud resources.
- Treating public list prices as customer-specific negotiated rates, invoice totals, or actual spend.
- Cost optimization recommendations, rightsizing, budgets, alerts, commitment purchases, or automated savings actions.
- Estimating every resource type in the current provider catalog in the first release.
- Introducing Redis, a billing SaaS, a new always-on service, or an account-wide orchestration service.

### Anti-goals

- Never display a missing price or missing usage quantity as zero cost.
- Never silently mix estimates and actual records in one total or present different currencies as a single comparable amount.
- Never match a cost to a resource by display name, graph proximity, or an unsupported guess.
- Never request write access to cloud resources for cost reporting or silently broaden a Cloud Account's permissions.
- Never persist credentials, billing records, account identifiers, or provider responses in Terraform, the architecture model, source control, or telemetry.

## 4. Approaches considered

| Approach | Benefits | Trade-offs |
|---|---|---|
| Public price catalogue estimates only | Lowest access and privacy burden; useful during design | Does not answer what an existing account actually spent |
| Account-reported costs only | Shows provider-reported usage/cost without inventing assumptions | Does not forecast a proposed architecture and may require billing setup and permissions |
| Dual-source cost lens — selected | Meets both design-time and operational questions while preserving the meaning of each source | Requires separate data contracts, authorization, refresh, attribution, and uncertainty handling |

The project owner selected the dual-source approach, existing Cloud Accounts with explicit read-only billing access, prioritized resource coverage, editable estimation baselines, and a cost lens on the existing graph. V1 Actual uses provider-reported actual/net cost with the provider's native metric semantics. Where credits or adjustments are returned separately, show them as identified components and explain their contribution to the net amount; do not amortize commitments. Preserve and label each provider's metric definition rather than claiming accounting equivalence across clouds. V1 presents Estimate and Actual as separate modes and does not calculate direct deltas. The module decomposition is approved; the detailed data contract and all implementation remain subject to later review.

## 5. Architecture and data boundaries

### Capability decomposition

See [finops-capability-map.md](../../spec/finops-capability-map.md) for stable module IDs and dependencies:

1. `cost-data-contracts`
2. `provider-price-catalogs` and `billing-observed-costs` can be specified and implemented independently after the shared contract.
3. `architecture-cost-estimates` depends on the catalogue adapters.
4. `cost-graph` depends on estimates and observed billing data.

This document records the initiative baseline; each module must get a focused specification with its own acceptance criteria before implementation planning.

### Provider adapters

- Each provider adapter MUST be isolated behind a normalized CloudForge contract. It MUST validate external response shapes, amounts, currencies, units, effective dates, pagination state, and truncation rather than trusting provider JSON.
- Catalogue responses MUST retain provider, service/SKU identity, region, unit, currency, effective date, and retrieval time where available. The API's catalogue price is not proof that the user's account is eligible for that price.
- Actual-cost responses MUST retain provider, authorized query scope, cost metric, currency, usage period, retrieval time, and source finality/freshness metadata where available. A report that is partial, delayed, or revised MUST be labelled accordingly.
- The V1 Actual view MUST use each provider's native actual/net metric without commitment amortization. Where credits or adjustments are returned separately, they MUST remain identifiable and their contribution to the net amount MUST be clear. Provider-specific metric mappings and definitions belong in the relevant module specifications; the shared contract MUST NOT imply that differently defined provider metrics are equivalent.
- Incomplete pagination, provider throttling, malformed data, unavailable permissions, and stale data MUST be explicit states. They MUST NOT become success-shaped zero totals.
- The Rust service is the proposed owner of provider calls and strict adapters, reusing the existing supervised service process. Any new service method or protocol change requires a separately reviewed canonical contract and explicit approval.

### Estimates

- V1 coverage is prioritized, not universal: common compute, storage, network, and managed-database resources are candidates. A reviewed per-resource coverage list and provider SKU-mapping evidence are required before implementation.
- A monthly baseline MAY use 730 hours only for a provisioned resource the user marks as always-on. The assumption MUST be visible and editable.
- Variable quantities such as storage consumed, requests, throughput, or data transfer MUST be explicitly supplied before those components contribute to a monthly total.
- Missing SKU matches, unsupported resource types, absent usage quantities, and ambiguous pricing MUST remain visible as unestimated components, not zero-valued components.
- The estimate model excludes taxes, credits, negotiated discounts, reservations/commitments, and support charges unless a later approved module specification adds them.
- An estimate MUST retain the assumptions and catalogue version/effective date used to calculate it.

### Observed costs and authorization

- Actual-cost retrieval MUST be read-only and MUST require explicit user consent for the connected account and selected billing scope.
- Reuse an existing per-project Cloud Account only when its identity is verified and has the provider's required read-only billing permission. Do not silently use deployment credentials for billing queries or change a user's grants.
- The UI and extension host MUST NOT receive secret material. Provider authentication remains within the trusted Backend boundary; responses MUST omit credentials and full account identifiers.
- Google Cloud actual-cost support requires a configured billing export to BigQuery. The experience MUST identify missing export/setup or access as unavailable, not as zero spend.
- A cost row MAY be associated with an architecture resource only when a stable provider identity or other explicitly verified mapping proves the relationship. Otherwise, retain it at its provider-reported account, service, or resource level and show it as unmatched to the architecture.
- An observed cost is not necessarily invoice-final or real-time. Show the provider-reported period and as-of/refresh time; do not describe it as live spend unless the provider guarantees that meaning.

### Graph presentation

- Add a **Cost** lens to the existing technical graph with distinct **Estimate** and **Actual** modes. No second resource topology or duplicate architecture state is introduced.
- V1 MUST NOT calculate estimate-versus-actual deltas or present the two modes as a direct comparison. A future comparison requires separately approved period, currency, and resource-matching semantics.
- Show an architecture summary and resource-level cost labels only when data is available. The user can select a resource to inspect estimate assumptions or matched actual-cost rows.
- Missing, stale, unsupported, or unmatched data MUST be represented explicitly. Colour alone MUST NOT carry cost source or validity.
- Totals MUST remain grouped by currency. V1 MUST NOT sum unlike currencies or invent an exchange rate.
- Cost fetching, SKU matching, and aggregation MUST not run synchronously in the graph render path. Cache and refresh details are deferred to the relevant module specification and must preserve graph responsiveness.

### Illustrative record shape

The following is conceptual only; the stable types and serialization belong to `cost-data-contracts` and are not frozen here:

```json
{
  "kind": "estimate",
  "amount": "12.34",
  "currency": "USD",
  "period": "monthly",
  "source": { "provider": "aws", "catalogue": "price-list", "effectiveAt": "..." },
  "assumptions": [{ "name": "runningHours", "value": 730, "origin": "user" }],
  "resourceMatch": { "status": "matched", "confidence": "verified" }
}
```

An observed-cost record uses a distinct discriminator and carries the provider-reported scope and usage period. It does not inherit estimate assumptions or become an estimate when no resource match exists.

## 6. User workflow

1. Open the **Cost** lens on an existing architecture. No provider sign-in or billing API call occurs merely because the architecture opens.
2. Choose **Estimate** or **Actual**. Estimate mode shows supported resources, price source/effective date, assumptions, and any unestimated gaps.
3. For an always-on resource, explicitly enable the 730-hour baseline. Add required variable usage quantities through an editable, clearly labelled cost-assumption surface. The actual Terraform fields remain unchanged.
4. In Actual mode, select an already linked Cloud Account and billing scope, review the read-only permission and data period, and explicitly request retrieval.
5. Inspect matched resource rows and unmatched provider/service/account totals separately. Refresh and retry actions are explicit; failures never erase a previously valid result without explaining its age.
6. Close the cost lens without changing architecture state, Terraform source, semantic undo history, or deployment state.

## 7. Success criteria

- AWS, Azure, and Google Cloud catalogue adapters can ingest all pages of bounded fixture responses and preserve SKU, region, unit, currency, and effective-date distinctions.
- The three actual-cost sources are handled as observed cost/usage data, not catalogue prices. Authorization denial, missing Google billing export, throttling, partial pages, and malformed responses have explicit non-zero/unavailable states.
- Actual costs use the provider's native actual/net metric without commitment amortization; separately reported credits or adjustments remain identifiable. The UI labels provider-specific metric semantics and does not claim cross-provider accounting equivalence.
- A supported estimate includes a traceable SKU/rate and all usage assumptions. An unsupported or incomplete estimate identifies why and contributes no fabricated zero.
- Estimate and actual values are never merged into one unlabeled series. Totals do not cross currencies without a separately approved conversion contract.
- V1 offers separate Estimate and Actual modes only; it shows no computed estimate-versus-actual delta.
- A resource-level observed cost is displayed on a graph node only with a verified match. All other costs remain accessible in an unmatched or aggregate view.
- The Cost lens makes no changes to the architecture model, Terraform files, provider credentials, or deployment state.
- Sensitive billing data and credentials do not enter telemetry, logs, project files, or webview messages.
- Existing graph and details interactions remain within the performance budgets established by a measured baseline before implementation.

## 8. Technology, repository structure, and conventions

### Technology

- Desktop UI: existing CloudForge Studio, TypeScript/React in the Code OSS extension/webview.
- Provider access and sensitive cloud-data operations: existing Rust service in CloudForge Backend, through the Electron-main broker and canonical protocol.
- No new permanent process, database, external cache, cloud resource, or dependency is selected by this baseline.

### Project structure

- Initiative map: `spec/finops-capability-map.md`.
- Initiative baseline: `docs/cloudforge/CF-FINOPS-GRAPH-001.md`.
- Studio implementation owner: `extensions/cloudforge/studio/`.
- Service implementation owner: Backend `service/src/`; contract changes belong in Backend `docs/protocol/cloudforge-service-v1.md`.
- Focused tests remain beside the existing Studio modules or in the Backend's existing Rust test structure. Each module specification will refine exact files.

### Code and interface conventions

- Follow the repositories' existing TypeScript and Rust patterns, including strict boundary parsing, explicit errors, bounded responses, localized user copy, and tests for malformed and partial external responses.
- Use additive, versioned protocol fields and one consistent explicit error shape. Never expose provider payloads, credential material, raw account identifiers, or source paths directly to the renderer.
- Third-party API responses are untrusted. Validate at the provider boundary and preserve unknown/unsupported states rather than applying permissive defaults.
- Define the shared data contract before parallel provider adapter work. Do not add a competing cost model to the architecture or a provider-specific shape to the graph renderer.

## 9. Commands and testing strategy

These are candidate verification commands for later module implementation; no build, test, or provider API call was run for this documentation pass.

```powershell
corepack pnpm --dir extensions/cloudforge/studio test
corepack pnpm --dir extensions/cloudforge/studio check
cargo test --locked --manifest-path service/Cargo.toml
```

- Provider adapter tests MUST use bounded, sanitized fixtures by default and cover pagination, stale/effective prices, unit/tier conversion, currencies, partial results, throttling, malformed responses, and permission errors.
- Cost calculations MUST have deterministic tests for usage assumptions, tier boundaries, missing quantities, and currency separation.
- Resource matching MUST test exact matches, ambiguous matches, and unmatched costs; no display-name or proximity fallback is permitted.
- Live cloud/billing smoke tests are opt-in, read-only, explicitly consented, and must never be a required CI test.
- UI checks MUST cover keyboard access, screen-reader labels, source/estimate distinction, stale/unavailable states, and no mutation of architecture/undo state.
- Multi-window and large-architecture performance checks reuse the CloudForge graph performance baseline work; no numeric latency target is invented here.

## 10. Boundaries

### Always

- Preserve the approved capability map and the separate estimate/observed data semantics.
- Keep cloud access read-only, scoped, user-consented, and inside the trusted service boundary.
- Expose data provenance, freshness, currency, assumptions, and incomplete coverage.
- Keep unpriced resources and unmatched costs visible without fabricating values.
- Preserve existing architecture, Terraform, deployment, and undo behavior.

### Ask first

- Adding or changing the canonical service protocol, cloud permission model, credential storage, disk persistence, or telemetry.
- Adding a new permanent service, database, external cache, package dependency, or provider billing source.
- Expanding V1 beyond the prioritized resource set, adding estimate-side discount or tax modeling, or adding budgets, alerts, or recommendations.
- Reading Terraform state or other files containing deployed values to improve resource attribution.
- Introducing currency conversion or presenting a cross-currency aggregate.

### Never

- Never call a write, plan, apply, destroy, or resource-mutation API as part of cost retrieval.
- Never call public retail/catalogue prices actual billing data.
- Never silently escalate cloud permissions, retry an authorization failure with another identity, or turn a failed/partial response into a healthy zero.
- Never write credentials or raw billing data into Terraform, architecture exports, source control, logs, or telemetry.
- Never assign unmatched cost to a graph resource by name, location on the canvas, or unsupported inference.

## 11. Out of scope (deferred)

- Customer-specific negotiated pricing and commitment/discount modeling.
- Full coverage of every resource in the provider catalog.
- Automated resource discovery, state-file ingestion, or cloud inventory reconciliation.
- Budget enforcement, alerts, rightsizing recommendations, savings actions, or deployment approval policy.
- Scheduled background polling, shared cross-window billing cache, and server-side billing analytics.
- Export/share/reporting workflows for cost data.

## 12. Open questions for module specifications

1. Define provider-specific least-privilege permission checks and the exact billing scopes a linked Cloud Account may query.
2. Define refresh policy, cache lifetime, and whether any billing rows may be persisted outside process memory. No billing data may be stored in a project by default.
3. Define the user-facing time-window/granularity choices and how provider-revised or not-yet-final periods are labelled.
4. Define the exact prioritized resource/SKU coverage list and the evidence required to call a resource mapping supported.
5. Define resource-level matching inputs for observed cost without reading Terraform state by default.
6. Decide whether future versions need currency conversion, and which authoritative FX source and date rule would apply.
7. Define thresholds for stale catalogue rates and stale actual-cost results.

## Approval requested

Approve or correct this architecture baseline before creating implementation plans. Approval covers the proposed product boundaries and design direction only; it does not authorize module plans, protocol changes, implementation, live billing queries, or deployment operations. After approval, continue with the `cost-data-contracts` module specification, then proceed through the approved capability map in dependency order.
