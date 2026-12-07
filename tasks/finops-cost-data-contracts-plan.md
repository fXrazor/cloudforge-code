# Implementation Plan: Cost Data Contracts

Source spec: [Cost Data Contracts — V1](../spec/SPEC-cost-data-contracts.md)

Capability map: [Cloud Cost Graph](../spec/finops-capability-map.md)

Status: Approved for implementation by the user on 1 December 2026; implementation remains limited to this plan and its approved task checklist.

## Overview

Implement the approved `cost-data-contracts` foundation: matching Rust and TypeScript representations for catalogue prices, estimates, observed costs, provenance, outcomes, and attribution. Keep estimate and actual semantics distinct, use decimal-safe amounts, and make invalid, partial, unavailable, or unverified data explicit.

This plan does not implement a provider integration, graph UI, service method, protocol change, persistence, or live billing request. It is limited to the first module in the approved capability map.

## Architecture Decisions

- **One normalized core:** Keep the tagged catalogue-price, estimate, and observed-cost variants selected in the spec. Preserve each provider's exact metric identity and the `actual-net-non-amortized` semantic basis; do not claim cross-cloud accounting equivalence.
- **Hand-maintained language types:** Add Rust serde types and TypeScript types/validators without introducing code generation or a new dependency. The approved specification and paired JSON fixtures are the contract source of truth.
- **Exact amounts:** Validate canonical decimal strings; do not convert contract amounts through binary floating-point. Rounding and estimation arithmetic remain in later module specs.
- **No wire-method change:** These types establish value semantics only. Do not add a JSON-RPC method or alter the canonical protocol. If a later consumer requires a protocol change, stop for separate review and approval.
- **Cross-repository ownership:** CloudForge Code is the integration workstream owner. Implement Backend changes in a separate Backend worktree; record the paired revisions and verify both language implementations against the same fixture bytes.
- **No live data:** Use synthetic fixtures only. Do not call provider APIs, request billing permissions, or access an account.

## Project Structure

- Backend Rust contract: `service/src/cost_data.rs`, exported through `service/src/lib.rs`.
- Backend tests and fixtures: `service/tests/cost_data.rs` and `service/tests/fixtures/cost_data/`.
- Studio TypeScript contract and tests: `extensions/cloudforge/studio/src/costData.ts` and `costData.test.ts`, registered in the Studio test script.
- Studio contract fixtures: `extensions/cloudforge/studio/src/fixtures/costData/`.
- Canonical semantics: `spec/SPEC-cost-data-contracts.md`; service methods remain governed by Backend `docs/protocol/cloudforge-service-v1.md`.

These are proposed locations based on current repository layout. The implementation owner may adjust a path to match a closer existing pattern, but must keep ownership and test coverage explicit.

## Task List

### Phase 1: Implement the Rust contract

- [x] Task 1: Add Rust cost-domain types and validation.

### Phase 2: Implement the Studio contract

- [x] Task 2: Add TypeScript cost-domain types and boundary validation.

### Checkpoint: Both language models

- [x] Rust and TypeScript represent the same tagged variants, field semantics, and outcomes.
- [x] Focused Rust and Studio tests pass; no provider API or service protocol changes exist.

### Phase 3: Prove serialized contract parity

- [x] Task 3: Add paired JSON conformance fixtures and redaction/edge-case checks.

### Checkpoint: Contract complete

- [x] Both repositories accept the same valid fixture bytes and reject the same invalid cases.
- [ ] The user reviews the paired revisions and results before planning `provider-price-catalogs` or `billing-observed-costs`.

Implementation verification: Rust formatting check and full test suite passed (249 tests across 18 test binaries); Studio full suite passed (323 tests) and `check` passed. The focused fixture tests passed (Rust 12, Studio 6). No commits were created; tested HEAD revisions, fixture hashes, and the remaining integration gate are recorded in both repository `HANDOFF.md` files.

## Downstream Cost-Graph Design Brief Gate

The cost-graph design brief is a separate, later deliverable—not an implementation task in this module's checklist. Prepare it after the price-catalogue, estimate, and observed-billing specs establish which values, periods, and matching states the UI can actually receive, and before the `cost-graph` module spec/plan is approved.

The brief should:

- Research [Cloudcraft](https://www.cloudcraft.co/) and its [pricing/product page](https://www.cloudcraft.co/pricing), plus [Datadog Cloud Cost Management](https://docs.datadoghq.com/cloud_cost_management/) and its [tag/allocation model](https://docs.datadoghq.com/cloud_cost_management/tags/).
- Treat Cloudcraft as visual precedent, not a feature-equivalent model: its current public product describes a live, Datadog-integrated, multi-cloud map with a Cloud Cost overlay, monthly per-resource labels, a heatmap, and spend-ownership context. The Cloud Cost overlay requires Datadog's Cloud Cost subscription. Cloudcraft describes actual spend and potential savings—not CloudForge's price-catalogue estimate of an unbuilt architecture.
- Account for the documented separation between cost exploration/allocation and data freshness. Datadog distinguishes bill receipt/processing timestamps from the latest usage period; its [AWS setup documentation](https://docs.datadoghq.com/cloud_cost_management/setup/aws/) notes that cost-report data may take 48–72 hours to populate. CloudForge must likewise avoid calling provider-delayed data “live.”
- Sketch the Cost lens on CloudForge's existing graph, not a second topology. The current [TechnicalGraph](../extensions/cloudforge/studio/src/TechnicalGraph.tsx) already has lenses, layouts, a scope spotlight, overlays, search, and zoom controls; the graph currently has no cost lens. The [resource workspace](../extensions/cloudforge/studio/src/ResourceWorkspace.tsx) currently says a pricing service is not connected.
- Compare candidate views for different questions: per-resource heatmap/labels on the architecture, a ranked cost breakdown for dense graphs, and a time-series view only where the selected actual-cost periods support it. State which belong in V1 and which should be deferred.
- Show Estimate and Actual as separate modes, not a variance chart. Keep currencies separate, identify provider metric and period, distinguish verified matches from unmatched/ambiguous costs, and include stale/partial/unavailable states.
- Specify keyboard and screen-reader labels, color-independent meaning, a dense-architecture strategy, and performance checks against the existing graph performance baseline. Do not copy Cloudcraft artwork, branding, or unsupported real-time claims.

The later brief should include source links, a small annotated visual sketch, rejected chart options, V1/deferred boundaries, and a user review gate. It must not define cost-graph implementation tasks until the `cost-graph` spec is approved.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Rust and TypeScript representations drift | One language accepts data the other rejects or interprets differently | Maintain byte-identical paired fixtures, test both implementations against them, and record paired commits at the integration checkpoint |
| Decimal parsing or calculations lose precision | Cost values or comparisons become inaccurate | Keep monetary values as canonical decimal strings at the contract boundary; defer arithmetic/rounding decisions to the estimate module |
| A provider metric cannot satisfy the approved actual/net meaning | The UI could imply incomparable or amortized spend | Require exact metric provenance; mark unsupported rather than silently substitute a metric |
| Unsupported units or attribution become plausible-looking values | Estimates or graph links mislead users | Preserve unrecognized units and non-verified attribution states; only known units and verified matches contribute to those views |
| Contract work expands into service or UI work | Creates unapproved protocol, permission, or product scope | Keep this plan limited to data types, validators, and fixtures; stop for separate approval when a consumer requires new behavior |
| Existing user work is overwritten | Loss of unrelated active planning | Keep this plan/checklist in dedicated files; do not alter `tasks/plan.md`, `tasks/todo.md`, or the graph-performance plan |

## Verification Strategy

Run focused checks first, then the existing Studio typecheck and Rust test suite at the integration checkpoint:

```powershell
corepack pnpm --dir extensions/cloudforge/studio exec node --test src/costData.test.ts
corepack pnpm --dir extensions/cloudforge/studio check
cargo test --locked --manifest-path service/Cargo.toml --test cost_data
cargo test --locked --manifest-path service/Cargo.toml
```

For paired fixture parity, compare the fixture files in the Code and Backend worktrees byte-for-byte and record their SHA-256 values with the tested revisions. No provider credentials or live billing smoke test is required.

## Open Questions

- No product decision blocks this plan. If a provider cannot supply the specified semantic basis, record that provider as unsupported and return for a spec revision rather than broadening the contract.
- Before starting implementation, confirm the paired worktree commits and the canonical fixture locations with the integration owner.
