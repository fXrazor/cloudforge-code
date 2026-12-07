# Large-Architecture Performance — Task Checklist

Source: [Implementation plan](graph-performance-plan.md)
Design: [Approved performance design](../docs/superpowers/specs/2026-12-01-graph-performance-design.md)

This is a dedicated cross-repository task list. It does not replace the active low-code plan in `tasks/plan.md` or the deployment plan in the Backend repository. Code is the integration workstream; Backend tasks must use an isolated Backend worktree and preserve existing changes.

## Handoff checklist: what “finished” means

The upgrade is not finished when the source-level review or a single optimization is complete. It is finished only when the measured graph/details bottlenecks are addressed, the Automatic/Manual controls are honored where justified, and the cross-window release gate passes.

- [x] Approved local-first design recorded; Automatic is the default, Manual is opt-in, and Redis/always-on services are excluded.
- [x] Source-based review findings and candidate hotspots recorded in the design and plan.
- [ ] User reviews and approves the implementation plan before implementation begins.
- [ ] Select clean, synchronized Code and Backend worktrees; record exact revisions and hardware.
- [ ] Build deterministic fixtures and record reproducible baselines for graph, detailed views, Rust reads, and one/two open windows. Record host/hardware and software versions, fixture topology and revisions, cold/warm state, repetitions, p50/p95 and variance, long tasks/dropped frames, per-process CPU/memory, and Rust stage timings.
- [ ] Have the user approve the baseline-derived numeric performance targets and Manual budget ranges before optimization work begins.
- [ ] Fix only measured UI bottlenecks; preserve graph, diagnostic, editor-draft, and Terraform behavior.
- [ ] Measure Rust stages; change Backend only if its contribution is material.
- [ ] Implement Automatic/Manual limits only after measurements define defensible cache and worker ranges; clearly state that these are not total VS Code/system RAM limits.
- [ ] Use per-window limits for V1; request separate approval for cross-window arbitration only if two-window measurements show unacceptable contention.
- [ ] Use a representative real architecture only with explicit user approval; otherwise document synthetic-fixture coverage and its limits.
- [ ] Re-run correctness and performance checks on the same fixtures/conditions; revert neutral or regressive optimizations.
- [ ] Complete the one/two-window release matrix and update both repository handoffs with revisions, measurements, retained/reverted work, and remaining limitations.

Until the plan is approved and clean baselines are recorded, the remaining items are planning gates, not permission to change product code or run benchmarks in the dirty primary checkouts.

## Phase 1: Establish measurable baselines

### Task 1: Create deterministic graph and detail-view scale fixtures

**Description:** Extend the existing graph test fixtures with deterministic sizes up to the supported 2,000-node/10,000-edge limits, variable edge densities, cyclic and acyclic shapes, few and many ownership scopes, and high-cardinality unscoped resources. Add algorithm-level measurements for graph projection, traversal, layout, force ticks, and architecture diagnostics without adding a benchmark dependency.

**Acceptance criteria:**
- [ ] Fixtures are reproducible and include the many-unscoped-groups case missing from the existing 900-node solver test.
- [ ] Measurements isolate graph construction, projection, trace/impact, layout, force settling, and diagnostics rather than timing one combined test.
- [ ] Performance checks are deterministic enough for CI or are explicitly kept as local benchmark output; correctness assertions remain independent of timing thresholds.

**Verification:**
- [ ] `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/technicalGraph.test.ts`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`

**Dependencies:** None.
**Files likely touched:** `extensions/cloudforge/studio/src/graphFixtures.ts`, `technicalGraph.test.ts`, and a focused performance test if keeping the benchmark separate.
**Estimated scope:** Medium.

### Task 2: Profile clean baseline across graph, details, Rust reads, and two windows

**Description:** On clean, recorded Code and Backend revisions, profile graph open/layout, selection, hover, search, focus, details open/edit, graph edits while the details dialog is closed after first opening, Rust `readArchitecture`, and two concurrently open CloudForge windows. Record the machine, fixture, cold/warm state, p50/p95 interaction-to-next-paint, long tasks, dropped frames, per-process CPU/memory, and per-stage service timings.

**Acceptance criteria:**
- [ ] The baseline includes the supported large-graph boundary and a many-unscoped force layout, plus at least one lower-size control case.
- [ ] Measurements distinguish renderer, extension/service process, and Rust graph-read time; no private project content is sent to telemetry.
- [ ] The baseline report names the highest measured bottlenecks and sets provisional regression budgets for the implementation tasks.
- [ ] The report recommends numeric targets for user review; the user approves or adjusts those targets before optimization tasks start.
- [ ] A real project architecture is used only with explicit user approval; otherwise the report states the limitations of synthetic coverage.

**Verification:**
- [ ] Run the existing focused Studio tests and typecheck on the selected clean revision.
- [ ] Run `cargo test --locked --manifest-path service/Cargo.toml` from Backend.
- [ ] Capture repeatable VS Code Developer Tools profiles under the same conditions for later comparisons.

**Dependencies:** Task 1; user approval of the baseline-derived targets is a gate before Tasks 3–9.
**Files likely touched:** `docs/cloudforge/` performance baseline report and, only if needed, development-only timing hooks in the measured Code/Backend paths.
**Estimated scope:** Medium.

## Phase 2: Fix measured UI hot paths

### Task 3: Index graph traversal and defer impact analysis until needed

**Description:** Build incoming/outgoing adjacency indexes once per immutable graph snapshot and reuse them for trace, impact, and neighborhood traversal. Avoid computing all impact counts during ordinary graph rendering; preserve cycle behavior and the current ordering-edge semantics.

**Acceptance criteria:**
- [ ] Trace and impact results are identical for disconnected graphs, cycles, self-edges, and dense graphs.
- [ ] Ordinary graph render does not traverse the whole graph once per node when the impact overlay is inactive.
- [ ] Scale measurements show that traversal work grows with visited nodes and edges rather than repeated full-edge scans.

**Verification:**
- [ ] `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/technicalGraph.test.ts`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`
- [ ] Compare Task 1 measurements and confirm the improvement exceeds run-to-run variance.

**Dependencies:** Tasks 1–2.
**Files likely touched:** `extensions/cloudforge/studio/src/technicalGraph.ts`, `TechnicalGraph.tsx`, `technicalGraph.test.ts`.
**Estimated scope:** Medium.

### Task 4: Reuse graph indexes for node/edge projection and layout

**Description:** Use stable snapshot indexes for security-lens membership, edge endpoint labels, and visible ports. Replace measured repeated layer/scope/row scans with maps or one-pass grouping. Keep full graph meaning and the existing layouts.

**Acceptance criteria:**
- [ ] Node and edge data still contain the same IDs, endpoint labels, handles, and port visibility for all current layouts and lenses.
- [ ] Hover, selection, and lens changes do not perform repeated linear endpoint lookups for each edge or each node.
- [ ] Layout and graph-projection baselines improve without introducing additional recomputation or unstable node identity.

**Verification:**
- [ ] Run focused graph, routing, and contract tests with `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/technicalGraph.test.ts src/technicalGraphRouting.test.ts src/technicalGraphContract.test.ts`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`
- [ ] Compare Task 1 measurements and a browser trace.

**Dependencies:** Tasks 1–3.
**Files likely touched:** `extensions/cloudforge/studio/src/TechnicalGraph.tsx`, `technicalGraph.ts`, `technicalGraphLayout.ts`, and focused tests.
**Estimated scope:** Medium.

### Task 5: Defer closed-workspace work and reuse detailed-view diagnostics

**Description:** Stop the closed `ResourceWorkspace` from recomputing expensive projections during unrelated architecture updates, and stop it from recalculating the entire local diagnostics set when `App` has already computed it. Profile network-range checks and, if material, parse/index ranges once per architecture instead of repeatedly inside every network pair comparison. Preserve editor drafts and stale-draft detection when the workspace is reopened.

**Acceptance criteria:**
- [ ] The selected resource shows the same local and host findings, including network overlap and subnet containment cases.
- [ ] A form edit does not independently trigger duplicate full-architecture diagnostics in both `App` and `ResourceWorkspace`.
- [ ] After a resource workspace is closed, unrelated graph edits do not recompute its diagnostics or Terraform preview; reopening reflects current architecture and preserves correct draft/stale state.
- [ ] Network-heavy diagnostics no longer reparse each network range for every pair; performance and diagnostic counts are verified on the scale fixture.

**Verification:**
- [ ] Run `corepack pnpm --dir extensions/cloudforge/studio test`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`
- [ ] Profile opening details and repeated field edits before and after.

**Dependencies:** Tasks 1–2.
**Files likely touched:** `extensions/cloudforge/studio/src/App.tsx`, `ResourceWorkspace.tsx`, `diagnostics.ts`, and focused diagnostics tests.
**Estimated scope:** Medium.

### Task 6: Bound force-layout work and keep simulation within frame budgets

**Description:** Use the many-unscoped-groups baseline to decide how to replace or bound `separateGroups`' all-pairs loop and synchronous initial settling. Keep force ticks cancellable and within a measured frame-time budget; move calculation to a worker or time-sliced job only if algorithmic work still blocks the webview thread.

**Acceptance criteria:**
- [ ] Force layouts with many scopes and many unscoped resources remain finite, deterministic, and meaningfully separated.
- [ ] Simulation can be cancelled or superseded when inputs change; stale results are not rendered.
- [ ] Initial settling and subsequent force interactions do not block the webview beyond the agreed frame budget on the reference fixture.

**Verification:**
- [ ] `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/technicalGraph.test.ts`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`
- [ ] Compare force timing, overlap correctness, and browser frame traces against Task 2.

**Dependencies:** Tasks 1–2; Task 4 if shared graph indexes are reused.
**Files likely touched:** `extensions/cloudforge/studio/src/technicalGraphForce.ts`, `TechnicalGraph.tsx`, `technicalGraph.test.ts`.
**Estimated scope:** Medium.

## Phase 3: Verify Backend contribution and budgets

### Task 7: Measure Rust graph-read stages and optimize only a demonstrated bottleneck

**Description:** Instrument or benchmark bounded source read, parse, resolution, projection, and JSON response generation independently. The default outcome is no cache or architectural change if Backend time is not material to the reported jank. If measurements show material cost, implement only the smallest justified improvement, preserving revision and response limits.

**Acceptance criteria:**
- [ ] Timings separate read, parse, projection, and serialization on the same fixtures used for Studio.
- [ ] Any retained change improves a measured Backend stage and passes source-revision, output-limit, and graph-correctness tests.
- [ ] A source-revision cache is introduced only if repeated-read benefit is measured, with bounded memory, exact invalidation, and stale-source tests.

**Verification:**
- [ ] `cargo test --locked --manifest-path service/Cargo.toml`
- [ ] Compare repeated and cold `readArchitecture` measurements on a clean Backend revision.
- [ ] Confirm sequential RPC error/response behavior and existing node/edge/source limits remain unchanged.

**Dependencies:** Tasks 1–2.
**Files likely touched:** `service/src/core/terraform_graph.rs`, `service/src/workspace.rs`, and focused Rust tests in CloudForge Backend.
**Estimated scope:** Medium.

### Task 8: Add user-level Automatic/Manual budget settings

**Description:** Add a global VS Code configuration with Automatic as the default and Manual as an opt-in. Define a CloudForge-owned graph/cache budget and background-worker maximum using Task 2 measurements. Make labels explicit that these settings are not a total process memory limit.

**Acceptance criteria:**
- [ ] Settings are user-scoped, validated, documented, and absent from architecture/project exports.
- [ ] Automatic is useful without hardware tuning; Manual values remain within validated bounds and affect future work without corrupting an active graph.
- [ ] UI wording does not imply RAM reservation, total VS Code memory control, or an OS-level process cap.

**Verification:**
- [ ] Focused configuration parsing/settings tests and Studio typecheck pass.
- [ ] Verify Automatic and Manual settings in the packaged Code OSS host.
- [ ] Confirm settings survive reload and do not alter project/undo state.

**Dependencies:** Tasks 2–7.
**Files likely touched:** `extensions/cloudforge/package.json`, its configuration localization, extension settings/provider code, and focused settings tests.
**Estimated scope:** Medium.

### Task 9: Enforce measured cache and worker limits in existing processes

**Description:** Apply the configured budgets to the actual Studio graph work and, only when Task 7 demonstrates a need, Backend parsing/concurrency. Reuse the existing extension-to-service process boundary; do not add a protocol or daemon solely to distribute these settings.

**Acceptance criteria:**
- [ ] Configured cache limits are enforced with an explicit eviction/retention policy; worker limits are applied at the operation that creates workers.
- [ ] Automatic mode stays within the validated limits and chooses a responsive fallback on constrained machines.
- [ ] No user setting can bypass workspace authorization, source limits, cancellation, or service error handling.
- [ ] If the existing process boundary cannot convey the settings safely without a protocol change, stop and request approval before changing the canonical protocol.

**Verification:**
- [ ] Studio tests/typecheck and `cargo test --locked --manifest-path service/Cargo.toml` pass.
- [ ] Verify minimum, default, and maximum settings and invalid settings.
- [ ] Measure one and two CloudForge windows to detect per-window multiplication or contention.

**Dependencies:** Task 8; Task 7 for any Backend worker changes.
**Files likely touched:** Studio graph/cache worker paths and existing service launcher; Backend parser/configuration only if measured, plus focused tests.
**Estimated scope:** Medium.

## Phase 4: Cross-window release gate

### Task 10: Verify multi-window behavior and record final budgets

**Description:** Run the full cross-surface performance and correctness matrix on clean reviewed revisions, with one and two CloudForge windows, then record final budgets and remaining limits in the handoffs.

**Acceptance criteria:**
- [ ] Graph, details, and Rust read measurements meet the agreed budgets on repeat runs and preserve all correctness tests.
- [ ] Two windows remain usable under Automatic and Manual settings; any aggregate limit that remains is documented rather than presented as controlled.
- [ ] Handoffs record repository, worktree, branch, revision, files, commands/results, known limitations, and the exact next action.

**Verification:**
- [ ] `corepack pnpm --dir extensions/cloudforge/studio test`
- [ ] `corepack pnpm --dir extensions/cloudforge/studio check`
- [ ] `cargo test --locked --manifest-path service/Cargo.toml`
- [ ] Repeat runtime performance profiles on the Task 2 reference fixtures.

**Dependencies:** Tasks 1–9.
**Files likely touched:** Performance plan/baseline report and both repository handoffs.
**Estimated scope:** Medium.

## Checkpoint: Performance initiative complete

- [ ] Each retained optimization has before/after measurements beyond run-to-run variance.
- [ ] No unrelated plan, task list, protocol, or dirty worktree content was overwritten.
- [ ] User reviews the final performance report before any broader architectural expansion.
