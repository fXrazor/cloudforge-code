# Large-Architecture Performance Design

**Status:** Approved design; no implementation is authorized by this document.

## Intent

Make CloudForge's technical graph and detailed resource views responsive for large Terraform architectures, without making CloudForge a multi-service platform. Give users an Automatic mode and a manual way to limit CloudForge-managed resource use, while avoiding a misleading promise that the extension can reserve or hard-cap all VS Code/system memory.

The user wants large architectures to remain usable and wants resource use to be automatic or user-adjustable, with low administration. The Photoshop memory allowance is a useful UX analogy, not a requirement to reserve physical RAM. Redis is not selected: it is an external cache/service, not a desktop memory-allocation control, and would not fix webview computation or rendering.

## Goals

- Identify and measure the actual graph, details-view, and Rust service bottlenecks before keeping optimizations.
- Preserve graph semantics, editing behavior, and existing architecture limits.
- Keep the default experience Automatic; offer manual budgets for resources CloudForge owns, such as worker concurrency and bounded caches.
- Keep the implementation inside the existing VS Code extension/webview and Rust service unless profiling proves a new process boundary is necessary.
- Validate both a single large architecture and multiple open CloudForge windows.

## Non-goals

- A Redis installation, always-on daemon, or new set of permanent services.
- A system-wide RAM reservation, a hard limit on VS Code's total memory, or a claim that a cache budget controls all memory use.
- Changing Terraform behavior, provider coverage, or cloud deployment execution.
- Replacing React Flow or the existing Rust parser without measurements showing that the current components are the limiting factor.

## Approaches considered

1. **Local-first, Automatic plus manual budgets — selected direction.** Profile and improve the existing UI and Rust paths, then expose Automatic and user-level manual limits for CloudForge-owned caches/workers. This directly supports the user's request while keeping installation and administration low.
2. **Renderer-only with no resource controls.** Address graph and details rendering but defer user controls. This is the smallest change, but does not meet the requested Auto/manual choice.
3. **Shared Rust compute/cache service.** Move more analysis into a shared process and add process-level limits. This could reduce duplicated work between windows, but adds lifecycle and messaging complexity and cannot remove webview projection/rendering costs. Do not select unless profiling shows substantial repeated backend work across windows.

## Current evidence and review hypotheses

These are source-based risks, not measured performance results:

- In `CloudForge-Code/extensions/cloudforge/studio/src/TechnicalGraph.tsx`, impact counts are computed for every node and every snapshot at line 240, even when the impact overlay is not selected. Each count filters the edge list and calls `traceNode`; `traceNode` scans every edge for every visited node (`technicalGraph.ts`, lines 365–376). On dense graphs this can grow far beyond linear work.
- The same renderer projects all card and edge data before React Flow's `onlyRenderVisibleElements` threshold (`TechnicalGraph.tsx`, lines 280–348 and 455). Security matching scans all visible edges per node; edge projection repeatedly searches the node array for endpoints. Viewport culling therefore does not avoid this derivation work.
- `ResourceWorkspace` is rendered whenever `workspaceResource` exists (`App.tsx`, line 1371), while closing it only sets `open` false. It still recomputes local diagnostics on render (`ResourceWorkspace.tsx`, lines 52–55), and its `CodePanel` recomputes Terraform code when the architecture reference changes (`CodePanel.tsx`, line 24), even while the dialog is closed. `App` already computes the full findings set (`App.tsx`, lines 273–275), but passes only host findings to the workspace. `architectureDiagnostics` includes pairwise network-range checks and recomputes ranges inside that pair loop (`diagnostics.ts`, lines 79–80). This can impose hidden details-view work during graph edits, especially for network-heavy projects.
- Force layout's default scope grouping falls back to a unique resource ID when a node has no scope (`technicalGraphForce.ts`, line 78). `separateGroups` compares every pair of groups per tick (lines 133–145). Initial settling is synchronous for up to 120 ticks on graphs over 600 nodes (`TechnicalGraph.tsx`, line 764); the animation loop later performs two ticks per frame on the webview thread (lines 777–781). The existing 900-node solver test has only nine scope groups (`technicalGraph.test.ts`, lines 342–347), so it does not cover many unscoped resources.
- Layer/scope layout repeatedly filters all nodes for layer/column combinations (`technicalGraphLayout.ts`, lines 88–96); automatic spacing uses repeated row lookups and prefix reductions (lines 200–211). These are candidates to profile, not assumed primary causes.
- Rust already parses sufficiently large Terraform sources across available CPU cores (`terraform_graph.rs`, lines 882–920). `readArchitecture` synchronously rebuilds the graph in `finish_read` (`workspace.rs`, lines 983–1004); the service request loop handles requests sequentially (`main.rs`, lines 761–780). Parser limits are 2,000 nodes and 10,000 edges, and their comment claims responsiveness at 2,000 nodes (`terraform_graph.rs`, lines 23–26). That claim should be revalidated against the reported jank.
- Existing graph tests cover correctness and a 900-node force-solver case with a five-second ceiling. No graph/detail-view interaction-latency budget or Rust graph-read performance threshold was found in the inspected tests. The editor stress tests mentioned by the user do not establish graph/detail-view performance.

## Proposed design

### 1. Establish representative baselines

Use a clean reviewed ref and deterministic fixtures at several sizes up to the supported 2,000-node/10,000-edge limits. Include different edge densities, scopes, cycles, and a high-cardinality unscoped case. Add a representative real architecture only with the user's approval and without exposing project data in telemetry.

Measure graph first-render/layout time, p50/p95 interaction-to-next-paint for selection/hover/search/focus, long tasks and dropped frames, detailed-view edit latency, renderer/service CPU and memory, and Rust `readArchitecture` latency. Repeat with two windows open. Record the machine and cold/warm conditions so results are comparable.

Use a 16.7 ms frame budget as the 60 Hz frame target and investigate main-thread tasks over 50 ms. Set absolute load/latency budgets only after a reproducible baseline; use the web INP good threshold (200 ms at p75) as a reference for user interactions, not as a substitute for measuring the VS Code host.

### 2. Remove repeated graph-wide work

- Build reusable node, incoming-edge, outgoing-edge, and visible-port indexes per immutable graph snapshot.
- Use adjacency-based traversal for trace, impact, neighborhood, and path queries. Compute impact only when requested, or derive all DAG impacts in one graph pass where cycle semantics permit.
- Reuse indexes for edge projection and security-lens matching rather than repeating array scans.
- Keep layout and graph results immutable and revision-keyed; invalidate them only when their actual inputs change.

### 3. Make the details view proportional to the selected resource

- Reuse the already-computed findings from `App` instead of running all local diagnostics again in `ResourceWorkspace`.
- Profile field edits and details opening separately. If diagnostics remain dominant, index network ranges once per architecture and avoid re-parsing them within every network pair comparison; preserve all existing findings and messages.
- Reduce repeated scans of resources and connections in the workspace only where the profile shows they matter. Keep provider/schema checks correct and immediate for the edited resource.

### 4. Bound layout and force work

- Pre-group nodes by layer/scope and use direct row indexes in layered layout.
- Measure force-group counts and per-tick time. Replace the all-pairs group check with a spatial broad phase or another equivalent bounded approach only if the unscoped test confirms it is material.
- Keep long-running layout off the rendering critical path. Move pure calculations to a cancellable worker or time-sliced job only if traces show they exceed the frame budget after algorithmic fixes.
- Preserve a useful reduced-detail/focused view while work is pending; do not silently omit resources or dependencies.

### 5. Treat Rust as an evidence-led contributor

- Add phase timing in development/test instrumentation for source read, parse, graph resolution, projection, JSON serialization, and response size.
- Measure repeated reads and concurrent windows before adding a source-revision cache. If caching is justified, key by the verified source revision and define invalidation and memory limits.
- Keep parallel parse concurrency bounded by a CloudForge-owned setting only if overlapping windows cause measured CPU oversubscription. Retain the existing source/node/edge limits and return explicit limit errors.

### 6. User-facing resource mode

Add a VS Code user-level setting with **Automatic** as the default and **Manual** as an opt-in. Automatic should favor interaction responsiveness and choose bounded worker/cache budgets from the host that owns the work. Manual should let users set a maximum background-worker count and a CloudForge-owned graph/cache budget; final ranges and defaults come from baseline measurements.

Label the setting as an application budget, not “RAM reserved” or a total process memory limit. It does not cap VS Code, React, Rust allocations outside the managed cache, or other extensions. Apply limits per CloudForge window and validate aggregate behavior with two windows. A strict system-wide cap across independent extension hosts would need shared arbitration and is deferred unless measurements show that per-window budgets are inadequate.

For V1 planning, budgets are per CloudForge window. The two-window test measures aggregate contention but does not imply a shared hard cap. If the measured aggregate is unacceptable, stop and get a separate design decision before adding cross-window arbitration.

## Verification gates

- Before/after runs use the same fixtures, machine, cache state, and measurement commands; repeat enough to distinguish improvement from noise.
- Preserve graph projection, traversal, cycle, overlay, diagnostics, and Terraform output tests.
- Add performance cases for graph derivation, layout, detail-view edits, and force layout with many unscoped groups; test both 900-node and supported-limit fixtures where practical.
- Keep an optimization only if the targeted metric improves beyond run-to-run variance and correctness remains unchanged. Record reverted experiments so they are not repeated.
- Do not add a new cache, worker, or service without measurements that justify its lifecycle, invalidation, and memory costs.

## Calls left to the implementation plan

- The exact benchmark harness and reference hardware.
- The numeric performance targets and Manual budget ranges, to be proposed from baseline results and approved by the user before optimization work.
- Whether a worker is justified after the graph indexes and diagnostic duplication are addressed.
- Whether a shared cross-window cap is needed; default is per-window limits unless the two-window baseline demonstrates unacceptable contention.
- Whether backend caching is justified by repeated-read measurements.

## Approval and authorization boundary

The user approved the local-first direction, Automatic default, and opt-in Manual budgets in the preceding design discussion. This document records that approved design; it does not authorize product-code changes, performance benchmarks, a new process or protocol, or deployment of a memory-control feature. The implementation plan and [handoff checklist](../../../tasks/graph-performance-todo.md) remain for user review.

The source findings above are hypotheses, not benchmark results. Implementation must begin from clean, recorded Code and Backend revisions, establish repeatable baselines, and retain only changes that improve their target beyond measurement variance while preserving correctness. If the measured bottleneck does not justify a planned optimization or Backend change, record that result and leave the optimization out.
