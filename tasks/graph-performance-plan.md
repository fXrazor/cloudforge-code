# Implementation Plan: Large-Architecture Performance

Source design: [Large-Architecture Performance Design](../docs/superpowers/specs/2026-12-01-graph-performance-design.md)
Task checklist: [graph-performance-todo.md](graph-performance-todo.md)
Status: Draft for user review; design direction is approved, implementation is not authorized.

## Overview

Measure and improve CloudForge Studio's technical graph and detailed resource views for large Terraform architectures, and verify whether Rust graph reads contribute materially. Keep the existing VS Code webview and Rust service architecture. After the measured work is understood, provide Automatic and user-level Manual limits for CloudForge-owned caches and worker concurrency. Do not introduce Redis, a background daemon, or a claim that CloudForge can reserve total VS Code/system RAM.

## Code review findings

These are high-confidence source risks, not measured performance defects. Runtime profiling and clean-checkout benchmark results are still required.

1. **High — Impact overlay does graph-wide repeated traversal even when unused.** `TechnicalGraph.tsx:240` computes each node's impact for every snapshot. It filters the visible edge array for each node and invokes `traceNode`; `technicalGraph.ts:365–376` scans all edges for every visited node in each direction. On connected dense graphs, the total work can grow toward O(V²E). Build adjacency indexes once per snapshot and compute impact only when selected, or use a linear graph pass where cycle behavior permits.
2. **High — Graph projection repeats node/edge scans before viewport culling.** Security-lens matching calls `visibleEdges.some` per node (`TechnicalGraph.tsx:293`); edge construction repeatedly finds endpoint nodes and ports (`:317–346`). `onlyRenderVisibleElements` at `:455` culls rendering, not those derivations. Use snapshot indexes and confirm that hover, selection, and lens updates do not rebuild unrelated node/edge data.
3. **High — Hidden detailed workspace repeats full-architecture work.** `App.tsx:1371` keeps `ResourceWorkspace` mounted whenever `workspaceResource` exists; closing the dialog only sets `open` false. The hidden component still runs full local diagnostics (`ResourceWorkspace.tsx:52–55`) and `CodePanel` recomputes Terraform code on architecture changes (`CodePanel.tsx:24`). The parent already computes all findings (`App.tsx:273–275`), but passes only host findings to the workspace. `diagnostics.ts:79–80` compares network pairs and reparses ranges inside nested loops. Defer closed-view work and reuse parent findings, then index ranges only as needed to preserve current results and draft behavior.
4. **High — Force layout can block the webview thread.** `TechnicalGraph.tsx:764` synchronously settles up to 120 ticks for graphs over 600 nodes. Separately, `technicalGraphForce.ts:78` assigns an unscoped resource its own group and `:133–145` compares all group pairs per tick; the animation loop later runs two ticks per frame (`TechnicalGraph.tsx:777–781`). The existing 900-node test uses only nine scope groups (`technicalGraph.test.ts:342–347`), so add a many-unscoped-groups case before choosing a replacement.
5. **Medium — Layout has repeated whole-graph scans.** Layer/scope grouping repeatedly filters all nodes (`technicalGraphLayout.ts:88–96`); automatic spacing uses repeated row lookup and prefix reductions (`:200–211`). Measure this separately from projection and rendering before changing it.
6. **FYI — Backend contribution is unproven.** Rust already parses sufficiently large files in parallel (`service/src/core/terraform_graph.rs:882–920`), while `workspace.rs:983–1004` rebuilds and projects the graph during each synchronous `readArchitecture` call. Parser limits are 2,000 nodes and 10,000 edges (`terraform_graph.rs:23–26`); the comment's responsiveness claim needs remeasurement. Add no cache or concurrency service unless timing demonstrates a benefit.

The source review was conducted against Code `8cc075e26a49357e7f4409da7db4add4966e9356` and Backend `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`. Both primary checkouts contain pre-existing changes. No tests, builds, runtime traces, or benchmarks were run; all findings above remain unverified hypotheses until the clean-baseline gate.

## Architecture decisions

- **Measure first.** Preserve baseline results and compare repeated runs under the same machine, fixture, and cache conditions. Keep an optimization only if it improves the measured target beyond run-to-run variance and preserves behavior.
- **Local-first.** Keep work in the existing Code OSS Studio and Rust service. Do not add a daemon, Redis, or a new protocol by default.
- **Stable graph semantics.** Preserve nodes, edges, evidence, cycles, focus, overlays, diagnostics, and Terraform output. Viewport filtering may reduce rendered work but may not silently omit graph meaning.
- **Explicit resource controls.** Automatic is the default. Manual controls apply to CloudForge-owned cache and worker budgets, not total process/system memory. Exact numeric ranges follow measurement.
- **Cross-repository ownership.** CloudForge Code owns the Studio integration and is the integration workstream. Implement Backend changes in a separate Backend worktree; coordinate any protocol changes through its canonical protocol and get separate approval before changing that contract.
- **Clean verification base.** The reviewed Code and Backend worktrees contain pre-existing changes; Code was also eight commits behind `origin/main` at review start. Before benchmarks, select and record clean, synchronized source revisions in isolated worktrees. Preserve existing dirty work.

## Task List

### Phase 1: Establish measurable baselines

- [ ] Task 1: Create deterministic graph and detail-view scale fixtures.
- [ ] Task 2: Profile clean baseline across graph, open/closed details, Rust reads, and two windows.

Task 2's baseline report must include host/hardware and software versions, exact revisions and fixture topology, cold/warm state, repetitions, p50/p95 and run-to-run variance, long tasks/dropped frames, per-process CPU/memory, and Rust stage timings. It must recommend numeric interaction and resource-budget targets for user approval before Tasks 3–9 begin. Use only synthetic fixtures unless the user explicitly approves a representative project architecture.

### Checkpoint: Baselines recorded

- [ ] Baselines cover graph sizes through the supported limits, varied edge density, scoped and unscoped groups, and detailed-view edits.
- [ ] Results identify the largest measured costs by phase; no optimization is justified only by source inspection.

### Phase 2: Fix measured UI hot paths

- [ ] Task 3: Index graph traversal and defer impact analysis until needed.
- [ ] Task 4: Reuse graph indexes for node/edge projection and layout.
- [ ] Task 5: Defer closed-workspace work, reuse diagnostics, and remove repeated range work.
- [ ] Task 6: Bound force-layout work and keep simulation within frame budgets.

### Checkpoint: Studio hot paths

- [ ] Focused correctness tests, Studio tests, and typecheck pass.
- [ ] Before/after traces show which user interactions improved; neutral or regressive changes are reverted.

### Phase 3: Verify Backend contribution and budgets

- [ ] Task 7: Measure Rust graph-read stages and optimize only a demonstrated bottleneck.
- [ ] Task 8: Add the user-level Automatic/Manual budget settings.
- [ ] Task 9: Enforce measured cache and worker limits in the existing processes.

### Checkpoint: Resource controls

- [ ] Automatic is usable without configuration.
- [ ] Manual limits are clearly scoped to CloudForge-owned resources and are validated at every boundary.
- [ ] Backend parsing remains correct and does not exceed the selected worker budget.

### Phase 4: Cross-window release gate

- [ ] Task 10: Verify multi-window behavior and record final budgets.

### Checkpoint: Ready for implementation review

- [ ] Full Studio tests, typecheck, and relevant Backend tests pass on clean reviewed revisions.
- [ ] Graph and details interactions meet the agreed measured budgets; two open windows do not cause unacceptable contention.
- [ ] Handoffs identify exact revisions, files, verification results, deferred work, and the next action.

## Verification commands

- Focused graph tests: `corepack pnpm --dir extensions/cloudforge/studio exec node --test src/technicalGraph.test.ts`
- Studio tests: `corepack pnpm --dir extensions/cloudforge/studio test`
- Studio typecheck: `corepack pnpm --dir extensions/cloudforge/studio check`
- Backend service tests: `cargo test --locked --manifest-path service/Cargo.toml` (from the Backend repository root)
- Runtime profiling: capture the same VS Code Developer Tools performance traces and process measurements for each before/after run; record cold/warm state and fixture revision.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Synthetic fixtures miss real architecture shapes | An optimization can look successful while real projects remain janky | Include varied graph topology and a user-approved representative architecture with project data kept local |
| Worker offload moves rather than removes cost | Serialization, cancellation, or UI integration may add latency | First remove algorithmic repeated work; add a worker only when a trace shows a long main-thread task remains |
| Manual setting is mistaken for a hard memory cap | Users may expect total VS Code memory to be constrained | Call it a CloudForge cache/worker budget, describe its scope in settings, and test that the configured budget is honored |
| Per-window budgets multiply across open windows | Aggregate CPU/memory may still be high | Include two-window tests; defer a shared scheduler unless measurement demonstrates the need |
| Backend cache returns stale graph data | Incorrect source locations or relationships | Add cache only with a verified revision key, explicit invalidation, bounded memory, and stale-source tests |
| Performance test thresholds are noisy | Flaky CI blocks changes or accepts regressions | Use repeated measurements and medians/trends; set thresholds from a stable baseline and reference hardware |

## Open questions

- What numeric Manual cache and worker ranges meet the user's hardware expectations? Resolve from the baseline before implementing those controls.
- Is a strict system-wide limit across independently launched windows required? The V1 planning default is per-window controls; measure two-window contention, then request a separate design decision only if shared arbitration appears necessary.
- Does Rust graph construction or serialization materially contribute to perceived jank? Resolve with phase timings before adding caches or a service boundary.

## Handoff state

The approved design is written and the implementation tasks are enumerated in the [task checklist](graph-performance-todo.md). The checklist is not evidence that the upgrade has been implemented. The next actionable step is user review/approval of this plan, followed by selecting clean, synchronized worktrees and recording baseline measurements. No product implementation or benchmark run is authorized by the current documentation request.
