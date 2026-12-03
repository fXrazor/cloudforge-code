# Cost Data Contracts — Task Checklist

Status: Approved for implementation by the user on 1 December 2026.

Source: [Implementation plan](finops-cost-data-contracts-plan.md)

Specification: [Cost Data Contracts — V1](../spec/SPEC-cost-data-contracts.md)

This checklist is limited to `cost-data-contracts`. Provider adapters, estimating behavior, graph UI, and their executable tasks remain gated on their own approved module specs and plans.

## Phase 1: Implement the Rust contract

### Task 1: Add Rust cost-domain types and validation

**Description:** Add serde-backed Rust representations for catalogue-price, estimate, observed-cost, provenance, unit, period, attribution, component-breakdown, collection-outcome, and issue records. Validate amount strings, currency codes, period bounds, and record invariants without adding provider calls or protocol methods.

**Acceptance criteria:**
- [x] The three record kinds serialize and deserialize with explicit discriminators and preserve decimal strings exactly.
- [x] Invalid decimal syntax, unsupported currency codes, reversed periods, invalid units, and impossible attribution combinations fail explicitly.
- [x] Partial and unavailable outcomes require safe issue codes and cannot be serialized as successful zero-cost results.
- [x] Unknown provider detail does not pass through as raw payload; credentials, full account identifiers, absolute paths, and Terraform source are absent.
- [x] No dependency, service method, protocol change, persistence, or live cloud operation is added.

**Verification:**
- [x] `cargo test --locked --manifest-path service/Cargo.toml --test cost_data` (12 passed)

**Dependencies:** None.

**Files likely touched:** `service/src/cost_data.rs`, `service/src/lib.rs`, `service/tests/cost_data.rs`.

**Estimated scope:** Medium.

## Phase 2: Implement the Studio contract

### Task 2: Add TypeScript cost-domain types and boundary validation

**Description:** Add TypeScript discriminated unions and strict validators that match the approved Rust/JSON semantics. Keep the module independent of graph rendering and provider adapters.

**Acceptance criteria:**
- [x] TypeScript models the same three record kinds, periods, provenance, units, attribution, component breakdown, and collection outcomes as Rust.
- [x] Runtime validation rejects malformed decimal/currency/period values and unsupported record combinations; it never converts money through JavaScript `number`.
- [x] Unrecognized units, unmatched costs, freshness, and partial/unavailable outcomes remain explicit.
- [x] No UI component, JSON-RPC method, provider call, or persistence behavior is introduced.

**Verification:**
- [x] `corepack pnpm@12.16.0 --dir extensions/cloudforge/studio exec node --test src/costData.test.ts` (6 passed)
- [x] `corepack pnpm@12.16.0 --dir extensions/cloudforge/studio check`

**Dependencies:** None; implement against the approved spec and keep its JSON semantics aligned with Task 1.

**Files likely touched:** `extensions/cloudforge/studio/src/costData.ts`, `extensions/cloudforge/studio/src/costData.test.ts`, `extensions/cloudforge/studio/package.json`.

**Estimated scope:** Small.

## Phase 3: Prove serialized contract parity

### Task 3: Add paired JSON conformance fixtures and redaction/edge-case checks

**Description:** Create matching valid and invalid fixture cases in the existing Rust and Studio test-fixture conventions. Exercise both implementations against the same bytes and compare fixture hashes before integrating the paired commits.

**Acceptance criteria:**
- [x] Fixtures cover catalogue price, estimate, observed net cost, separately reported credits/adjustments, not-reported breakdown, all attribution states, freshness/finality, and complete/partial/unavailable outcomes.
- [x] Invalid fixtures cover negative estimate totals, negative zero, exponent notation, malformed currency, invalid period bounds, unknown required semantics, and sensitive fields.
- [x] Rust and TypeScript produce equivalent JSON for valid cases and reject the same invalid cases.
- [x] Paired fixtures are byte-identical; their SHA-256 values and both tested repository revisions are recorded in the handoff.
- [x] The final diff contains no provider API code, graph UI, protocol method, dependency, or persistence change.

**Verification:**
- [x] `cargo test --locked --manifest-path service/Cargo.toml --test cost_data` (12 passed)
- [x] `corepack pnpm@12.16.0 --dir extensions/cloudforge/studio exec node --test src/costData.test.ts` (6 passed)
- [x] Compare paired fixture files byte-for-byte and record SHA-256 values.
- [x] `corepack pnpm@12.16.0 --dir extensions/cloudforge/studio check`

**Dependencies:** Tasks 1 and 2.

**Files likely touched:** Rust and Studio conformance fixture files and their focused tests; keep the total within five files by extending the test files from Tasks 1–2 where practical.

**Estimated scope:** Medium.

## Checkpoint: Contract complete

- [x] All three tasks meet their implementation acceptance criteria.
- [x] Focused and integration checks pass in isolated Code and Backend worktrees.
- [ ] Paired commits are recorded; no commits were requested or created. Fixture hashes and tested HEAD revisions are recorded in both handoffs.
- [ ] User approval is obtained before planning `provider-price-catalogs` or `billing-observed-costs`.

## Later design gate (not an executable task in this checklist)

After provider and estimate module specs establish the available data, create and review a separate Cloud Cost Graph design brief using the Cloudcraft/Datadog research and requirements in the [plan](finops-cost-data-contracts-plan.md#downstream-cost-graph-design-brief-gate). Do not implement the cost page from this checklist.
