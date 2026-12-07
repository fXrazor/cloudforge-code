# Spec: Cost Data Contracts — V1

**Status:** Specification approved for planning; implementation authorized by approval of the plan and task checklist on 1 December 2026.
**Capability:** `cost-data-contracts` from the [approved FinOps capability map](finops-capability-map.md).
**Initiative:** CF-FINOPS-GRAPH-001.
**Scope:** Define the shared value contract for catalogue prices, architecture estimates, and observed account costs. This is not a provider adapter, service protocol, graph UI, or implementation plan.

## Objective

Define a stable, provider-neutral contract that lets CloudForge pass price, estimate, and observed-cost values between the Rust service and Studio without confusing modeled estimates with account-reported costs or erasing provider-specific metric meaning.

The contract supports the approved V1 choices:

- AWS, Azure, and Google Cloud are separate sources with explicitly labelled provider-native actual/net metric semantics.
- Estimate and Actual are distinct data kinds and user-facing modes. V1 does not calculate estimate-versus-actual deltas.
- Actual cost is non-amortized. Credits and adjustments are identified separately when the source reports them.
- Currency conversion, unsupported resource estimates, ambiguous attribution, and unavailable or partial data remain explicit; none become a fabricated zero.

This module establishes value semantics only. Provider field mappings, billing permissions, refresh policy, and any service method are defined and approved in later module specifications or a separate protocol change.

## Approaches considered

| Approach | Benefits | Trade-offs | Decision |
|---|---|---|---|
| Normalized common contract with separate estimate and observed-cost variants | Keeps graph and service consumers consistent; exact currency, period, provenance, freshness, match, and metric semantics remain inspectable | Provider details that cannot be represented without changing meaning must be marked unsupported or deferred | **Selected** |
| Common envelope plus a typed provider-specific detail union | Preserves more provider detail without passing arbitrary payloads | Every consumer must handle provider-specific variants; risks moving provider logic into Studio | Not selected for V1 |
| Minimal envelope around provider payloads | Lowest adapter work initially | Leaks provider schemas, weakens validation, and makes cross-provider behavior inconsistent | Rejected |

The selected approach is a normalized core, not a claim that AWS, Azure, and Google Cloud metrics are accounting-equivalent. The observed-cost record retains the exact provider metric identity and the declared semantic basis used for the V1 Actual view.

## Tech Stack

- CloudForge Code OSS Studio: TypeScript and JSON serialization.
- CloudForge Backend: Rust and serde-based JSON serialization at the existing service boundary.
- The canonical service contract remains [CloudForge service protocol v1](../../CloudForge-Backend/docs/protocol/cloudforge-service-v1.md). This specification does not authorize adding or changing a JSON-RPC method.
- Reuse existing dependencies. Do not add a decimal or currency package unless an approved implementation plan establishes a concrete need.

## Commands

These are candidate implementation checks, not commands run for this documentation change.

From CloudForge Code:

```powershell
corepack pnpm --dir extensions/cloudforge/studio check
corepack pnpm --dir extensions/cloudforge/studio test
```

From CloudForge Backend:

```powershell
cargo test --locked --manifest-path service/Cargo.toml
```

## Project Structure

- `spec/finops-capability-map.md` — approved module boundary and dependency order.
- `spec/SPEC-cost-data-contracts.md` — this module specification.
- `extensions/cloudforge/studio/src/` — eventual TypeScript consumer types and validators, if required by the approved plan.
- Backend `service/src/` — eventual Rust contract types and boundary validation, if required by the approved plan.
- Backend `docs/protocol/cloudforge-service-v1.md` — the only canonical service protocol document; any protocol change requires separate review and explicit approval.

Exact implementation files and whether types are generated or maintained in both repositories are decisions for the implementation plan. This specification does not authorize changing either repository's source.

## Contract Design

### Shared invariants

1. Use distinct tagged records for catalogue prices, estimates, and observed costs. Consumers MUST branch on the tag; a record MUST NOT be converted from observed cost into an estimate or vice versa.
2. Monetary values MUST use a bounded, canonical base-10 decimal string, not a JSON floating-point number. The canonical grammar is `-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?`, with a maximum length of 64 ASCII characters; negative zero, exponents, locale separators, `NaN`, and infinity are invalid. Signed values are supported for observed credits and adjustments; estimate totals MUST NOT be negative.
3. Every monetary value MUST carry an explicit uppercase ISO 4217 currency code. Aggregation across currencies is invalid unless a separately approved conversion contract is introduced.
4. Quantities MUST carry an explicit unit. Units that have no reviewed canonical mapping MUST remain unrecognized and MUST NOT contribute to an estimate.
5. Periods MUST distinguish a price's effective interval from an observed record's usage interval. Day/month periods use `YYYY-MM-DD` start and exclusive end dates, with the provider's source time zone when available. Hour/custom periods use RFC 3339 start and exclusive end instants with explicit offsets. Granularity MUST be explicit; consumers MUST NOT infer a period from retrieval time.
6. Every record MUST identify its provider and source kind. Price/estimate provenance includes the catalogue or rate identity, effective time, and retrieval time where available. Observed-cost provenance includes the billing source, exact provider metric identity, authorized opaque scope reference, usage period, retrieval time, and provider finality/freshness evidence where available.
7. An observed record MUST label its semantic basis as `actual-net-non-amortized`. The source detail MUST identify whether the value is a provider-native net metric or is derived from separately reported source components. Provider adapters define the exact field mapping and derivation; consumers MUST NOT infer it.
8. If credits or adjustments are separately reported, the contract MUST preserve their category, signed amount, and whether each component is included in the observed net amount. If the source does not expose a breakdown, the contract MUST say so rather than imply there were no credits or adjustments.
9. Resource attribution MUST be explicit. Only a verified match may carry an architecture resource ID for graph-node attribution. Unmatched, ambiguous, unsupported, or candidate matches remain distinguishable and MUST NOT be rendered as verified matches.
10. Data completeness and source finality are separate facts. A complete response may contain a valid empty set; a partial or unavailable response MUST carry an explicit state and safe issue code. An unavailable or failed response MUST NOT be represented as a successful zero-cost result.
11. The shared contract MUST NOT contain credentials, raw provider responses, full account identifiers, absolute paths, Terraform source, or unbounded provider text. Unknown provider fields MUST NOT pass through to Studio; if an unknown field changes how a value must be interpreted, the adapter MUST report the record as unsupported.

### Conceptual TypeScript shape

This sketch shows the intended distinction and is not a frozen public declaration:

```ts
type DecimalString = string;
type CurrencyCode = string;

type CostMoney = {
	value: DecimalString;
	currency: CurrencyCode;
};

type ProviderId = 'aws' | 'azure' | 'google';
type CostPeriod =
	| {
			granularity: 'day' | 'month';
			startDate: string;
			endDateExclusive: string;
			sourceTimeZone?: string;
	  }
	| {
			granularity: 'hour' | 'custom';
			startAt: string;
			endAtExclusive: string;
	  };

type UnitReference =
	| { status: 'canonical'; id: string }
	| { status: 'unrecognized'; providerUnit: string };

type Freshness = 'current' | 'stale' | 'unknown';

type CatalogueProvenance = {
	provider: ProviderId;
	sourceKind: 'public-catalogue';
	catalogueId: string;
	serviceId: string;
	skuId: string;
	region?: string;
	retrievedAt: string;
	freshness: Freshness;
};

type BillingProvenance = {
	provider: ProviderId;
	sourceKind: 'billing-api' | 'billing-export';
	scopeRef: string;
	nativeMetricId: string;
	semanticBasis: 'actual-net-non-amortized';
	derivation: 'native-net' | 'reported-components';
	retrievedAt: string;
	freshness: Freshness;
	finality: 'provisional' | 'final' | 'unknown';
};

type EstimateAssumption = {
	name: string;
	value: DecimalString;
	unit: UnitReference;
	origin: 'user' | 'approved-default';
};

type ComponentBreakdown =
	| {
			status: 'reported';
			items: readonly {
				category: 'charge' | 'credit' | 'adjustment' | 'tax' | 'other';
				amount: CostMoney;
				includedInNet: boolean;
			}[];
	  }
	| { status: 'not-reported' };

type CostRecord =
	| {
			kind: 'catalogue-price';
			unitPrice: CostMoney;
			unit: UnitReference;
			source: CatalogueProvenance;
			effectivePeriod: CostPeriod;
	  }
	| {
			kind: 'estimate';
			amount: CostMoney;
			period: CostPeriod;
			assumptions: readonly EstimateAssumption[];
			source: CatalogueProvenance;
			attribution: ResourceAttribution;
	  }
	| {
			kind: 'observed-cost';
			netAmount: CostMoney;
			usagePeriod: CostPeriod;
			source: BillingProvenance;
			components: ComponentBreakdown;
			attribution: ResourceAttribution;
	  };

type ResourceAttribution =
	| { status: 'verified'; resourceId: string; confidence: 'verified' }
	| { status: 'unmatched' | 'ambiguous' | 'unsupported' };

type CollectionOutcome<T> =
	| { status: 'complete'; records: readonly T[]; issues: readonly CostIssue[] }
	| { status: 'partial'; records: readonly T[]; issues: readonly [CostIssue, ...CostIssue[]] }
	| { status: 'unavailable'; issues: readonly [CostIssue, ...CostIssue[]] };

type CostIssue = {
	code: string;
	retryable: boolean;
};
```

The implementation plan must preserve this semantic separation even if the concrete type names or wire representation differ.

### Price and estimate records

- A catalogue-price record represents a rate, not an estimate or actual charge. It includes a provider SKU/service identity, region when relevant, rate amount, canonical or explicitly unrecognized unit, currency, source catalogue, effective interval, and retrieval time where available.
- An estimate record contains the calculated amount, currency, estimate period, source price provenance, resource attribution, and the assumptions needed to explain the result. User-supplied quantities and system defaults MUST remain distinguishable.
- The contract carries values and assumptions; it does not prescribe SKU matching, estimation formulas, 730-hour default eligibility, resource coverage, or presentation. Those belong to `provider-price-catalogs`, `architecture-cost-estimates`, and `cost-graph`.
- A missing rate, unknown unit, unsupported resource, or missing usage quantity is an explicit unestimated state, not a zero-valued estimate.

### Observed-cost records

- The top-level amount is the provider's actual/net amount for the selected period, using the provider's native non-amortized metric or a documented derivation from its reported components.
- The source descriptor carries the exact native metric identifier and a stable semantic label. A provider whose source cannot establish the selected semantic basis is unsupported for this V1 view until reviewed; adapters MUST NOT silently substitute amortized cost or an unlabeled metric.
- Separately returned credits and adjustments are represented as signed components with a category and an inclusion flag indicating whether each component contributes to the top-level net amount. A source that reports only the net amount uses an explicit `not-reported` breakdown state. Tax and other invoice composition are provider-specific; the adapter specification MUST document them when the source exposes them.
- The record carries the provider-reported usage interval, query scope as an opaque handle, retrieval/as-of time, and finality/freshness metadata where available. It MUST NOT expose raw account IDs or credentials.
- Provider-specific field names, permission requirements, query scopes, and calculation formulas are specified in the corresponding provider module. The common contract stores only the bounded provenance needed to explain the normalized result.

### Outcomes and validation

- A collection result distinguishes `complete`, `partial`, and `unavailable` states and carries zero or more validated records plus bounded typed issues. Empty `complete` is a valid no-data result; `unavailable` is never an empty-success substitute.
- Provider/network authorization and protocol failures retain the canonical service's explicit error semantics. A domain-level partial result is not a success-shaped fallback for a transport or validation failure.
- Validate external provider data before constructing a canonical record. Reject invalid decimal, currency, period, unit, metric, provenance, and attribution values with a stable issue/error kind. Do not leak raw provider messages or payloads.
- Freshness thresholds and retention are not part of this module; the contract preserves timestamps and a `current`, `stale`, or `unknown` state. When neither the source nor an approved policy can establish freshness, use `unknown`.

## Testing Strategy

- Type-level and serialization tests prove estimate, catalogue-price, and observed-cost variants remain distinguishable across TypeScript and Rust JSON round trips.
- Decimal tests cover signed credits, exact precision preservation, malformed syntax, exponent notation, locale separators, non-finite values, and negative estimate rejection without binary floating-point conversion.
- Currency tests reject missing or malformed codes and prove mixed-currency totals cannot be created implicitly.
- Unit and period tests cover canonical and unrecognized units, effective versus usage intervals, invalid/reversed bounds, and explicit granularity.
- Provenance tests require the observed metric identity and semantic basis; verify that native and component-derived net amounts retain their derivation details.
- Component tests cover separately reported credits/adjustments, inclusion in net amount, and an explicit not-reported state.
- Attribution tests cover verified, unmatched, ambiguous, and unsupported records; only verified attribution may include a graph resource ID.
- Outcome tests distinguish complete-empty, partial, unavailable, and transport/error cases; no unavailable state may serialize as zero cost.
- Redaction tests prove credentials, raw provider payloads, full account identifiers, absolute paths, and Terraform source are rejected or omitted.
- Tests use bounded synthetic fixtures. Live cloud calls are not required or authorized by this spec.

## Boundaries

- **Always:** Keep estimate and observed-cost records separate; carry currency, units, time periods, provenance, metric semantics, source status, and attribution explicitly; use decimal-safe amounts; preserve unknown/partial/unavailable states; reject unsupported conversions rather than guessing.
- **Ask first:** Change the approved semantic basis, add amortization or currency conversion, expose provider-specific payloads to consumers, persist billing records, alter the canonical protocol, add dependencies, or broaden the module beyond shared data contracts.
- **Never:** Use floating-point values for money; mix currencies without an approved conversion; treat catalogue rates as billed cost; present unverified resource matches as fact; turn unavailable data into a zero; include credentials, full account IDs, raw provider payloads, paths, or Terraform source in the contract.

## Success Criteria

1. The contract has distinct, serialized catalogue-price, estimate, and observed-cost variants.
2. Amounts round-trip without binary floating-point conversion, and every amount has an explicit supported currency.
3. Every usage/rate quantity has an explicit unit; unrecognized units cannot contribute to an estimate.
4. Effective price periods and observed usage periods are distinguishable; period bounds are start-inclusive/end-exclusive and have explicit granularity and source time-zone context where applicable.
5. Each observed record identifies its provider-native metric and `actual-net-non-amortized` semantic basis or is explicitly unsupported.
6. Separately reported credits/adjustments remain identifiable and state whether they are included in the net amount.
7. Only verified resource attribution includes an architecture resource ID.
8. Complete-empty, partial, unavailable, and service-error outcomes are distinguishable; no failure path produces a successful zero.
9. TypeScript and Rust serialization fixtures agree on the accepted contract and reject malformed or sensitive input.
10. The contract introduces no provider calls, UI behavior, new service method, persistence, dependency, or protocol change.

## Out of Scope (Deferred)

- Provider API field mappings, permission checks, query scopes, and live billing retrieval — `billing-observed-costs`.
- Provider price-catalogue adapters and the canonical supported-unit registry — `provider-price-catalogs`.
- Resource-to-SKU matching, estimate formulas, and resource coverage — `architecture-cost-estimates`.
- Graph labels, cost views, and UI attribution behavior — `cost-graph`.
- Estimate-versus-actual comparisons, currency conversion, commitment amortization, forecasting, budgets, alerts, and cost optimization.
- Cache lifetimes, persisted billing history, export/reporting, and scheduled refresh.
- JSON-RPC methods or any other canonical service protocol change.

## Open Questions

- The provider-price-catalogs specification must approve the initial canonical unit registry and its conversion rules before any rate is used in an estimate.
- The provider module specifications must document which native fields or source-component formulas satisfy the V1 actual/net non-amortized semantic basis for each provider. A source that cannot support it remains unavailable for that semantic view; no silent substitute is allowed.
- The implementation plan resolves this module's representation as hand-maintained TypeScript and Rust types, with paired JSON conformance fixtures and no protocol version change.

## Approval Record

The user approved the shared value semantics and acceptance criteria for planning. The user subsequently approved the `cost-data-contracts` implementation plan and task checklist, authorizing only the tasks in those artifacts. Provider API calls, permission changes, persistence, service methods, and protocol changes remain out of scope and unauthorized.
