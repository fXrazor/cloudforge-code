# Implementation Plan: Desktop Performance and Hardware Use

**Status:** Approved by the project owner on 2026-12-02; evidence gathering in progress.
**Integration owner:** Dale, project owner. Desktop work stays in the Code worktree; any measured Rust change stays in the Backend worktree and uses the existing protocol unless separately approved.

Source design: [2026-12-01-desktop-resource-performance-design.md](../docs/superpowers/specs/2026-12-01-desktop-resource-performance-design.md)
Baseline evidence: [graph-performance-baseline.md](../docs/cloudforge/graph-performance-baseline.md)

## Overview

Improve responsiveness across CloudForge Studio's Architecture Design canvas, Technical Graph, detailed resource views, and supporting workspace/service work, then make CPU, GPU, and memory use adapt safely to project size and multiple open workspaces. The work is measurement-led: repeat and attribute the baseline across those surfaces, remove repeated work, and only then add workers, bounded caches, or GPU rendering when the measurements justify them. Automatic remains the default; optional Manual controls tune CloudForge-managed worker and cache limits, not total VS Code or system memory.

Product performance optimization remains paused until the evidence checkpoint is completed and reviewed. No cloud resources are provisioned as part of performance testing.

## Worktree and revision baseline

- Code: `Z:\CloudForge-Code.worktrees\graph-performance`, branch `copilot/graph-performance-baseline`, base `99fa7162431c1771410477cf4a1ec03711fe2d47`.
- Backend: `Z:\CloudForge-Backend.worktrees\graph-performance`, branch `copilot/graph-performance-backend`, base `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`.
- The existing Rust per-window sidecar and app-scoped coordinator remain the process boundary. Do not add a permanent worker service.

## Architecture decisions

- Fix graph complexity before spending more cores or memory. Build reusable adjacency indexes for traversals and avoid computing all-node impact when the Impact overlay is not in use.
- Use cancellable workers only for measured CPU work that remains on the UI thread after algorithm fixes. Bound concurrency across the actual host/process topology found in the native-window baseline.
- Network layout's initial latency target is first usable and interactive layout. Record full force-simulation settlement separately.
- Manual resource settings are per workspace; all workspaces remain subject to a process-level safety budget. Expose worker concurrency and a bounded graph-cache budget only after their useful ranges are measured.
- Keep GPU rendering conditional. Prototype Canvas/WebGL only if profiling shows SVG drawing remains a bottleneck after CPU-side improvements. Keep accessible interactions and a CPU/SVG fallback.
- Make Backend changes only if native profiling shows the existing Rust path exceeds the approved read target or contends with interactive work. The current synthetic end-to-end read is 74.54 ms p95.
- Reference performance targets are the approved design's 2,000 ms Architecture Design/Technical Graph open, 1,000 ms first-usable Network layout, 200 ms common interaction, 500 ms detail action, no recurring main-thread task at or above 50 ms, and 100 ms Backend graph read p95. Re-measure before judging completion; report reference machine/runtime with every result.

## Dependency graph

```text
Repeat Studio baseline ─────┬─> Attribute hotspots ─> Index graph traversal ─┬─> Worker go/no-go ─> Offload if needed ─┐
                            │                                                ├─> Optimize Design Canvas ────────────┤
Native 1-/2-window profile ─┴─> Backend performance gate                    ├─> Optimize detail path ──────────────┤
                                                                             ├─> GPU go/no-go after CPU/render fixes ┤
                                                                             └─> Manual controls only if useful ────┤
                                                                                                                    v
                                                                                                      End-to-end acceptance
```

Independent baseline tasks can run in parallel. Product optimizations follow the evidence checkpoint. Conditional tasks may conclude with a documented no-change decision when their gate is not met.

## Task List

### Phase 1: Establish reliable evidence

- [ ] `baseline-repeat` — Repeat Studio Design Canvas, Technical Graph, and detail measurements with controlled diagnostics and sample counts. No product changes.
- [ ] `native-resource-profile` — Measure actual one- and two-window VS Code process topology, CPU, working set, and workspace interference.
- [ ] `attribute-hotspots` — Attribute canvas, graph, detail, and service long tasks to source operations and verify which bottlenecks dominate.

### Checkpoint: Evidence review

- [ ] Record repeatable p50/p95 and test method, including the low-diagnostic control and reference host.
- [ ] Confirm or revise target interpretation before optimization if controlled measurements contradict the design.
- [ ] Confirm which CPU work is UI-bound, which is already in Rust, and whether multiple windows share processes.

### Phase 2: Remove measured work

- [ ] `index-graph-traversal` — Reuse adjacency indexes and compute impact summaries only when required, preserving cycle and ordering semantics.
- [ ] `optimize-canvas` — Improve only Architecture Design canvas work shown by profiling to remain expensive; retain existing hierarchy/projection caches when they are effective.
- [ ] `optimize-detail-path` — Improve only the detailed-view operations shown by profiling to cause long tasks; record a no-change result if no actionable hotspot is found.

### Checkpoint: Algorithm results

- [ ] Compare correctness and p50/p95 for the Architecture Design canvas and Technical Graph against the baseline at 200, 1,000, and 2,000 resources.
- [ ] Verify the 200-resource experience does not regress while the large graph improves.

### Phase 3: Use available resources safely

- [ ] `worker-runtime-contract` — Only if recurring UI-thread CPU work remains after Phase 2, prove worker hosting/CSP and define bounded, cancellable messages.
- [ ] `offload-heavy-work` — Only if the worker gate passes and UI blocking remains, move measured simulation/analysis work with stale-result rejection.
- [ ] `adaptive-resource-controls` — Keep Automatic as default; expose workspace-specific Manual limits only for worker/cache resources that profiling shows are useful.
- [ ] `backend-performance-gate` — Re-measure Rust under one- and two-window load; leave Backend product code unchanged if it remains within target and causes no contention.

### Checkpoint: Resource policy

- [ ] Verify cancellation, process/workspace isolation, bounded cache eviction, and coexistence with independent work.
- [ ] Confirm no setting claims to cap total VS Code or system memory.

### Phase 4: Conditional GPU evaluation and acceptance

- [ ] `gpu-renderer-evaluation` — Prototype Canvas/WebGL only if SVG remains the limiting factor; ship only if the go/no-go criteria in `tasks/desktop-resource-performance-todo.md` pass.
- [ ] `end-to-end-acceptance` — Run final canvas/graph/detail, multi-window, accessibility, and relevant build/test checks; update both repository handoffs.

### Checkpoint: Completion

- [ ] Approved performance budgets are met on the recorded reference host, or deviations are explicitly reviewed.
- [ ] Automatic behavior is verified in a real VS Code host; expose Manual controls only where measurements demonstrate useful control.
- [ ] Backend changes, if any, are isolated in its worktree and preserve the canonical service protocol.
- [ ] The user reviews the final measurements and handoffs before merge or release.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Initial browser sample overstates graph cost because diagnostic volume is high | Wrong optimization target | Repeat the same fixture with a low-diagnostic control and separate diagnostic timing |
| Worker pools multiply across VS Code windows | CPU or memory contention | Profile native process topology first; apply process-level concurrency bounds and cancellation |
| Cached indexes or layouts increase working set | Memory pressure on large or multiple workspaces | Bound caches, evict on workspace/input changes, measure native working set, and expose only a CloudForge cache limit |
| GPU path differs across Electron, drivers, and accessibility modes | Regressions or unsupported rendering | Keep SVG/CPU fallback; require a measured improvement and keyboard/accessibility parity before shipping |
| Backend optimization expands protocol scope | Cross-repository integration and security risk | Keep the current protocol; require a new approved design if a wire-contract change becomes necessary |
| Proposed latency targets are based on exploratory samples | False pass/fail | Collect repeated controlled samples and report host/runtime; revise targets only with evidence and owner review |

## Open questions

No owner decisions block planning. Worker implementation details, Manual setting ranges, process coordination, and renderer choice are intentionally resolved from profiling during the tasks above.

## Task checklist

Detailed descriptions, acceptance criteria, verification, dependencies, and likely files are in [desktop-resource-performance-todo.md](desktop-resource-performance-todo.md).
