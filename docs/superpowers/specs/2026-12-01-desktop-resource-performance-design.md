# Desktop Performance and Resource-Use Design

**Status:** Approved for planning by the project owner on 2026-12-01; product optimization is not authorized until the implementation plan is reviewed.
**Date:** 2026-12-01
**Scope:** CloudForge Studio and its existing Rust service, with emphasis on large architecture graphs, detailed resource views, and multiple open workspaces.

## Intent

Keep CloudForge responsive on large cloud architectures while using available desktop CPU, memory, and GPU effectively. People should be able to keep multiple CloudForge workspaces open and run work for different environments without configuring a fleet of services or having one slow view freeze another.

The owner selected the staged, hardware-aware approach. This written design makes that direction concrete; approval of this document is still required before product code changes.

## Goals

- Treat CloudForge's Architecture Design canvas, Technical Graph, detailed resource editor, and supporting workspace/service work as one high-cardinality performance problem, rather than tuning only one view.
- Remove avoidable graph and detail-view work before adding parallelism.
- Use CPU workers for remaining independent, CPU-bound tasks, with bounded concurrency, cancellation, and responsiveness for interactive work.
- Use GPU-backed rendering only if profiling proves that drawing—not graph analysis—is still a bottleneck.
- Let Automatic mode choose safe, bounded worker and cache budgets based on the workload and available machine resources.
- Offer optional Manual tuning for CloudForge-managed limits without requiring it for normal use.
- Keep separate workspaces usable concurrently and measure real VS Code process behavior rather than infer it from browser tabs.
- Keep large-architecture interactions within the proposed, measurable budgets below.

## Non-goals and anti-goals

- Do not turn CloudForge into a set of permanent microservices or add Redis for desktop-local performance.
- Do not reserve or preallocate RAM, change the operating system's memory policy, or promise a cap on total VS Code/system memory.
- Do not require a discrete GPU, WebGPU, or a particular graphics driver.
- Do not increase every thread/cache limit globally or run background work at maximum priority.
- Do not refactor or tune unrelated Code OSS editor features or third-party extensions as part of CloudForge performance work.
- Do not optimize the Rust service speculatively: its measured end-to-end graph read is about 75 ms p95 on the synthetic 2,000-node fixture.
- Do not change Terraform behavior, deployment semantics, or persisted architecture data as a side effect of graph presentation work.

## Approaches considered

1. **Staged, hardware-aware optimization — selected direction.** Remove redundant algorithm work first; move remaining CPU-heavy work to cancellable workers; profile details and rendering separately; adopt Canvas/WebGL only if rendering remains the measured limit. Automatic budgets and bounded caches are the default, with optional Manual limits. This addresses the observed bottleneck with lower cross-platform risk and preserves a CPU fallback.
2. **GPU-first renderer rewrite.** Replace the Network SVG with Canvas/WebGL and move simulation work alongside it immediately. This may improve large-scene drawing, but increases implementation, accessibility, testing, and driver-compatibility risk. It does not fix repeated graph traversal.
3. **Raise global thread and memory limits.** Easy to attempt, but risks starving other VS Code windows and the operating system. More memory or workers do not correct inefficient graph algorithms and are not supported by the current measurements.

## Current evidence

- The initial baseline report is [graph-performance-baseline.md](../../cloudforge/graph-performance-baseline.md).
- In `TechnicalGraph.tsx`, impact counts are computed for every graph node on each snapshot, even when the Impact overlay is not active. `traceNode` in `technicalGraph.ts` scans the full edge list for every visited node in each direction. This is a strong algorithmic bottleneck candidate; it still needs an isolated profile after the baseline.
- Network force settling and animation currently run on the browser main thread, with React state updates redrawing an SVG network. Repulsion becomes approximate above 400 nodes, but the simulation and SVG work remain on the UI path.
- The Rust service already parses large roots across available CPU cores. The synthetic release baseline reports 74.54 ms p95 end-to-end read, compared with multi-second browser interactions.
- The exploratory two-preview-tab observation is not representative of two native VS Code windows. Extension-host/service sharing, native process memory, and CPU contention remain unknown.
- The Code handoff records an earlier Design Canvas benchmark at 1,008 resources (3.8 s open after prior optimizations). It used a different workload and measurement setup, so rebaseline that surface instead of comparing it directly with the new Technical Graph measurements.

## Builder-check resolutions

- The extension manifest declares VS Code `^1.74.0` and `extensionKind: ui`. Preserve that compatibility range and use the existing supported CI platforms for compatibility checks. Use the measured Windows/VS Code 1.148.0 machine as the reference for the initial latency targets; report its hardware with results and do not imply those timings are guaranteed on every machine. No minimum hardware tier has been declared, so do not create one as part of this work.
- Manual worker/cache choices are workspace-specific so separate projects can have different needs. Automatic and Manual settings still run under an effective process-level concurrency budget to avoid oversubscribing cores when workspaces share a host process.
- The Network layout latency target means **first usable and interactive layout**, not full force-simulation settlement. Measure and report full settlement separately so a quick initial view cannot hide a poor or unstable final layout.

## Proposed design

### 1. Measure the complete path

Retain the deterministic 2,000-node/approximately 10,000-edge fixture, and add a lower-diagnostic control so validation/diagnostic volume is not confused with graph cost. Collect repeated p50/p95 timings for Design Canvas open/edit/select, Technical Graph open/layout/selection/search/focus, detailed resource open/edit/close/undo, and workspace read/refresh. Capture main-thread long tasks, frame behavior, JavaScript heap, native VS Code process working set, CPU use, and service timings.

Run one- and two-native-window scenarios with separate workspaces. Record which processes are shared and whether a graph operation interferes with an independent workspace operation. Use local fixtures and non-destructive validation work; do not provision real cloud resources to benchmark.

### 2. Remove repeated work

Build reusable adjacency indexes for graph traversals and calculate impact summaries without independently rescanning every edge for every node. Reuse snapshot-derived indexes across selection and presentation changes, with explicit invalidation when graph relationships change. Recheck the existing Design Canvas hierarchy/node-projection caches and retain them unless profiles show remaining avoidable work. Preserve cycle behavior and graph semantics with focused tests and benchmark the 200-, 1,000-, and 2,000-node cases.

Profile detailed resource view edits, undo, and workspace updates independently. Apply the same rule there: fix measured repeated work before adding a worker or cache.

### 3. Use CPU concurrency deliberately

After algorithmic improvements, move any remaining CloudForge computation that blocks interaction to cancellable worker execution. Reuse the current Rust service and Studio worker mechanisms where suitable; do not add a permanently running service. Automatic mode should select bounded concurrency from workload size and available processors, avoid duplicate work, and yield/cancel stale computations. Manual mode may tune CloudForge worker concurrency.

Measure task behavior across multiple workspaces before deciding whether a shared process-level coordinator is necessary. Do not assume one worker pool per window is safe to scale to every logical core.

### 4. Add GPU rendering only with evidence

If profiles show SVG/DOM rendering is still the limiting factor after computation is improved, prototype Canvas or WebGL for the dense Network view (or another proven CloudForge visual bottleneck). Keep graph semantics, hit-testing, keyboard operation, labels, and screen-reader access available; retain a CPU/SVG fallback for unsupported or unstable GPU contexts. Choose the renderer only after comparing the same workload on the supported VS Code/Electron runtime.

GPU acceleration is a rendering option, not a substitute for graph indexing, CPU-side analysis, or accessible interactions.

### 5. Bound memory rather than reserve it

Automatic mode may retain useful per-workspace graph indexes/layout results in bounded caches and release them when workspaces close or inputs change. A manual setting may tune the cache budget. Do not eagerly duplicate full graph models or allocate memory simply to increase a displayed allowance. Determine any cache ranges from measured working sets, including two-window use.

Keep the controls low-administration: Automatic is the default; Manual is an advanced opt-in. Expose only limits that CloudForge can enforce and explain, rather than a misleading total-RAM slider.

## Proposed initial acceptance targets

These are engineering recommendations based on the initial measurements. Repeated baselines must confirm them before implementation work is declared complete; adjust the targets if the controlled measurements show they are not meaningful.

| Measure | Proposed target |
|---|---:|
| Open the 2,000-resource Architecture Design or Technical Graph view | p95 at or below 2,000 ms |
| Initial Network layout interaction | p95 at or below 1,000 ms |
| Selection, focus, search, and canvas drag updates | p95 at or below 200 ms |
| Resource details open, edit, and close | p95 at or below 500 ms |
| Main-thread blocking during normal interactions | No recurring task at or above 50 ms |
| Rust end-to-end read on the 2,000-node fixture | p95 at or below 100 ms |

These targets apply to the controlled fixture and host/runtime recorded with each result; they are not universal guarantees for every machine or project. Do not set a numeric memory cap until native one-/two-window working-set measurements are available.

## Constraints and open implementation choices

- Preserve existing VS Code webview security policy and supported Electron runtimes.
- Avoid GPU-only paths; test the fallback and accessibility interactions as first-class behaviors.
- Determine worker hosting and lifecycle from existing Studio/backend APIs during implementation planning.
- Determine whether process-wide coordination is needed from the native multi-window baseline, not from assumptions about VS Code instance isolation.
- Select Manual control ranges only after measuring representative host memory/CPU conditions. The initial setting should remain Automatic.
- Keep the implementation focused on measured Studio and service bottlenecks; unrelated app-wide refactors are out of scope.

## Approval gate

Approval authorizes planning the staged design, not an unrestricted GPU rewrite or total-memory cap. Product performance optimizations remain paused until the implementation plan is approved. Numeric Manual memory/worker ranges remain a later decision based on native process measurements.
