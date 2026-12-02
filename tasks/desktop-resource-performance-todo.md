# Desktop Performance Implementation Checklist

Tasks are ordered by dependency, but the two baseline tasks can run independently. The plan was approved on 2026-12-02. Based on the measured Technical Graph traversal hotspot and the user's request to implement fixes, Task 4 has proceeded; broader optimizations remain evidence-gated.

## Task 1: Repeating controlled Studio measurements

**ID:** `baseline-repeat`
**Status:** In progress; 30 Architecture Design-canvas open, 30 Graph-open, 30 first-usable Network-layout, and 30 Architecture-canvas resource-selection measurements are recorded. One DevTools trace of Configuration-view activation is also recorded (5,808 ms INP; 74,441 DOM elements; see the baseline report). An exploratory five-run inspector open/close check is recorded, but detailed edit/undo, Canvas drag, and diagnostic-control measurements remain. A targeted graph optimization is implemented; 30 post-change Impact-overlay samples, one isolated Graph-open spot-check, and 10 shared-preview Graph-open samples are recorded. The shared-preview Graph results are anomalously slow and not comparable until the served bundle and browser state are verified.

**Description:** Replace exploratory single-run browser evidence with repeated production-preview measurements across the Architecture Design canvas, Technical Graph, and detailed resource editor. Use the deterministic 2,000-resource fixture and a lower-diagnostic comparison; include 200 resources as a small-architecture control.

**Acceptance criteria:**
- [ ] Capture 30 measured repetitions after three warm-ups for Design Canvas open/select/drag, Technical Graph open/layout/selection, details open/edit/close/undo, and workspace read/refresh.
- [ ] Report p50/p95, main-thread long tasks, and frame behavior for high- and low-diagnostic fixtures, with runtime and host details.
- [ ] Preserve fixture correctness and do not change product behavior during this measurement task.

**Verification:**
- [ ] `corepack pnpm test` and `corepack pnpm check` in `extensions/cloudforge/studio`.
- [x] Run `corepack pnpm exec node src/graphPerformance.bench.ts` for local algorithm baselines; the repeat run is recorded in the baseline document.
- [ ] Record production-browser traces and verify each measured interaction reaches the intended completion state. One graph-view activation trace is captured; remaining path-specific profiles are pending.

**Dependencies:** None.

**Files likely touched:** `docs/cloudforge/graph-performance-baseline.md`, Studio performance fixture/benchmark/test files.

**Estimated scope:** Medium.

## Task 2: Profiling native one- and two-window resource use

**ID:** `native-resource-profile`

**Description:** Run the same local fixture in one and two native VS Code windows, each with a separate workspace. Identify process ownership and measure aggregate/per-process CPU and working set while one window opens or edits a graph and the other performs local, non-destructive work.

**Acceptance criteria:**
- [ ] Record whether renderers, extension hosts, workspace sidecars, and app coordinator are shared or separate.
- [ ] Record CPU and native working-set observations for one and two windows; distinguish total-process readings from JavaScript heap.
- [ ] Confirm no real cloud deployment or destructive workspace operation is used.

**Verification:**
- [ ] Manually capture process/resource observations with the supported Windows VS Code build and record the exact runtime.
- [ ] Repeat the two-window observation and report variance; do not infer native behavior from browser tabs.

**Dependencies:** None.

**Files likely touched:** `docs/cloudforge/graph-performance-baseline.md`, Code and Backend `HANDOFF.md`.

**Estimated scope:** Medium.

## Task 3: Attributing full Studio-path hotspots

**ID:** `attribute-hotspots`

**Description:** Use browser CPU/performance profiles and targeted instrumentation to attribute long tasks across Design Canvas projection/rendering, Technical Graph projection/tracing/layout/force simulation, diagnostics, detailed resource edits, and service reads. Confirm or reject the source-level candidates in the approved design.

**Acceptance criteria:**
- [ ] Quantify the cost of Design Canvas projection, the per-node impact calculation, and `traceNode` traversal for the large fixture.
- [ ] Attribute Design Canvas drag, region edit, detail open/close, and undo costs separately rather than assuming they share a bottleneck.
- [ ] Document the highest-cost call paths and remove any measurement-only instrumentation before product implementation.

**Verification:**
- [ ] Compare profiles against Task 1's controlled baseline and verify instrumentation does not materially change timings.
- [ ] Run focused Studio graph/detail tests after any permanent benchmark helper changes.

**Dependencies:** `baseline-repeat`.

**Files likely touched:** `extensions/cloudforge/studio/src/TechnicalGraph.tsx`, `technicalGraph.ts`, `DesignCanvas.tsx`, focused tests, baseline report.

**Estimated scope:** Medium.

## Task 4: Indexing graph traversal and impact summaries

**ID:** `index-graph-traversal`
**Status:** Algorithm implementation and local verification complete; post-change Graph-open verification is inconclusive pending a clean, profiled repeat.

**Description:** Build reusable adjacency indexes for graph traversals and avoid independently scanning the full edge list for each visited node. Compute all-node impact only when the Impact overlay is needed, using SCC-condensed bitset reachability for exact counts, and reuse a summary only while its graph inputs remain unchanged.

**Acceptance criteria:**
- [x] Preserve upstream/downstream trace, self-edge, cycle, filtering, and ordering semantics.
- [x] Match a test-only reference implementation on deterministic sparse, dense, cyclic, and maximum-size fixtures.
- [x] Improve the measured trace/impact p95 on the 2,000-resource fixture without regressing the 200-resource case beyond normal run variance.

**Verification:**
- [x] Run focused graph tests and `corepack pnpm exec node src/graphPerformance.bench.ts`.
- [ ] Re-run the controlled production-browser graph and Impact-overlay interactions from Task 1.

**Dependencies:** `attribute-hotspots`.

**Files likely touched:** `technicalGraph.ts`, `TechnicalGraph.tsx`, `technicalGraph.test.ts`, `graphPerformance.test.ts`.

**Estimated scope:** Medium.

## Task 5: Optimizing measured Architecture Design canvas work

**ID:** `optimize-canvas`

**Description:** Use Task 3 profiles to address only avoidable Design Canvas projection or interaction work. Reuse the existing hierarchy and node-projection caches where they help; do not rewrite the canvas renderer without evidence. If no actionable hotspot remains, record the no-change result.

**Acceptance criteria:**
- [ ] Any code change addresses a named, measured Canvas call path and preserves node identity, hierarchy, selection, editing, and saved positions.
- [ ] The 2,000-resource open/select/drag measurements improve without a 200-resource regression beyond normal variance.
- [ ] Existing hierarchy/projection cache invalidation remains correct for edits and service snapshot replacement.

**Verification:**
- [ ] Run focused `canvasProjection` and hierarchy tests plus the existing large-diagram benchmark.
- [ ] Re-run repeated production-preview Canvas measurements and inspect frame/long-task traces.

**Dependencies:** `attribute-hotspots`.

**Files likely touched:** `canvasProjection.ts`, `DesignCanvas.tsx`, `resourceHierarchy.ts`, focused tests.

**Estimated scope:** Medium.

## Task 6: Optimizing measured detailed-view work

**ID:** `optimize-detail-path`

**Description:** Fix only the detailed-view operations whose costs are confirmed by Task 3. Prefer incremental projections, shared selectors, and avoiding repeated full-workspace updates over adding parallelism. If no actionable repeated work is found, record the evidence and close this task without product changes.

**Acceptance criteria:**
- [ ] The implementation targets a named, measured detail-view call path.
- [ ] Edit, undo, close, and workspace-update behavior remains correct and undo history is unchanged.
- [ ] The 2,000-resource detail interactions improve against the repeated baseline with no small-fixture regression beyond run variance.

**Verification:**
- [ ] Run focused resource form/history tests and the Studio suite/check.
- [ ] Re-run the repeated detail-view browser measurements and inspect long tasks.

**Dependencies:** `attribute-hotspots`.

**Files likely touched:** Only the profile-identified detail component/model files and their focused tests.

**Estimated scope:** Medium.

## Task 7: Defining a cancellable worker contract

**ID:** `worker-runtime-contract`

**Description:** Only if recurring UI-thread CPU work remains after Tasks 4-6, prove the supported Studio webview worker mechanism, CSP, build output, and lifecycle. Define a small bounded request/result protocol with generation IDs and cancellation before wiring it to graph behavior. Otherwise record the no-worker decision and make no worker-related product changes.

**Acceptance criteria:**
- [ ] If the gate is met, worker assets start within the existing VS Code webview security policy and shut down on view disposal.
- [ ] If the gate is met, messages are typed, size-bounded, versioned, and can cancel or ignore obsolete work; otherwise record the measured reason to skip workers.
- [ ] No permanent service or product UI behavior changes in this task.

**Verification:**
- [ ] If workers are implemented, test message validation, cancellation, stale generations, worker startup failure, and disposal.
- [ ] If workers are implemented, confirm the production webview CSP and bundled asset path in a real VS Code host.

**Dependencies:** `index-graph-traversal`, `optimize-canvas`, `optimize-detail-path`, `attribute-hotspots`.

**Files likely touched:** One worker module, one message contract/helper, focused tests, webview build configuration if required.

**Estimated scope:** Medium.

## Task 8: Offloading measured force-layout or analysis work

**ID:** `offload-heavy-work`

**Description:** Only if Task 7 confirms both recurring UI-thread CPU work after Tasks 4-6 and a viable worker runtime, move only measured CPU computation (not React/UI rendering) to its contract. Otherwise record a no-change outcome. Do not introduce a permanent service.

**Acceptance criteria:**
- [ ] If implemented, worker results are versioned, stale results are discarded, and obsolete work is cancelled on graph/view changes or close.
- [ ] If implemented, the first usable Network layout is interactive before full simulation settlement; full settlement is separately measured and remains stable.
- [ ] If implemented, selection, keyboard access, reduced motion, drag behavior, and fallback behavior remain correct; otherwise the no-change rationale is recorded.

**Verification:**
- [ ] If implemented, add deterministic worker protocol/cancellation tests, profile the real webview, and re-run production-preview p50/p95 measurements.
- [ ] If skipped, verify the optimized main-thread path against the same measurements and document remaining long tasks.

**Dependencies:** `worker-runtime-contract`, `index-graph-traversal`, `optimize-canvas`, `optimize-detail-path`, `attribute-hotspots`.

**Files likely touched:** `technicalGraphForce.ts`, `TechnicalGraph.tsx`, worker integration, focused tests.

**Estimated scope:** Medium.

## Task 9: Adding Automatic and Manual resource controls

**ID:** `adaptive-resource-controls`

**Description:** Keep Automatic as the default. Add advanced workspace-specific Manual settings only for worker concurrency or bounded graph-cache size that profiling proves useful, with a process-level safety budget informed by Task 2. If no useful tunable resource remains, record a no-control decision instead of adding inert settings. Do not expose a total-RAM or OS-memory slider.

**Acceptance criteria:**
- [ ] Automatic behavior scales only implemented worker/cache resources to workload/hardware without unbounded work or duplicate caches.
- [ ] Any Manual limits apply to the selected workspace but cannot exceed the effective process-level cap across shared workspaces.
- [ ] Any cache allowance has bounded eviction/release after input changes and workspace close; UI/docs describe cache allowance, not total VS Code memory.

**Verification:**
- [ ] If controls are implemented, test defaults, invalid values, bounds, workspace isolation, cache eviction, and multiple workspaces; otherwise verify the no-control decision against Task 2/3 evidence.
- [ ] Verify Automatic in native VS Code with one and two windows; verify Manual only if implemented, and record CPU and working set.

**Dependencies:** `native-resource-profile`, `index-graph-traversal`, `worker-runtime-contract`, `offload-heavy-work`, `optimize-canvas`, `optimize-detail-path`.

**Files likely touched:** CloudForge extension settings manifest/localization, resource-budget helper, Studio/host integration, focused tests (no more than five per slice).

**Estimated scope:** Medium; split if the selected implementation exceeds five files.

## Task 10: Applying the Backend performance gate

**ID:** `backend-performance-gate`

**Description:** Re-measure `read_architecture` and service CPU/working set under the native one-/two-window scenarios. The current synthetic release baseline already measures 74.54 ms p95 against a 100 ms proposed target; keep Backend product code unchanged if it remains within target and does not contend with Studio work.

**Acceptance criteria:**
- [ ] Record stage and end-to-end p50/p95 on the same bounded fixture, including the active process/window setup.
- [ ] If the Backend remains within target, document a no-change result; do not add a cache, service split, or thread pool speculatively.
- [ ] If it misses target, identify one measured stage before proposing a Rust change; preserve the protocol and separate the change in the Backend worktree.

**Verification:**
- [ ] Run the ignored release baseline harness with `CLOUDFORGE_SERVICE_COMMIT` set to the exact Backend HEAD and `CARGO_BUILD_JOBS=2`.
- [ ] If Rust product code changes, run targeted tests, `cargo fmt --check`, and the applicable full service suite.

**Dependencies:** `native-resource-profile`.

**Files likely touched:** Backend `service/src/workspace.rs` benchmark or the single profile-identified Rust module; Backend handoff.

**Estimated scope:** Small if the gate passes; medium if a measured fix is needed.

## Task 11: Evaluating GPU-backed rendering

**ID:** `gpu-renderer-evaluation`

**Description:** Only if Task 8 leaves SVG/DOM drawing as a measured bottleneck in the Network view or another dense CloudForge visual, compare an isolated Canvas/WebGL renderer with the existing path. Keep GPU selection automatic and preserve a CPU/SVG fallback. Do not rewrite a renderer solely to increase GPU usage.

**Acceptance criteria:**
- [ ] The prototype reduces p95 render/frame time by at least 20% on the 2,000-resource fixture and does not regress the 200-resource case by more than 10%.
- [ ] Keyboard operation, labels, focus, selection, and screen-reader access remain equivalent; fallback works when GPU context creation fails.
- [ ] If the gate fails, discard the prototype and record why SVG remains the chosen renderer. If it passes, ship only the bounded Network renderer, not unrelated graph views.

**Verification:**
- [ ] Compare 30 repeated runs on the same runtime/fixture and record frame-time, interaction, and memory deltas.
- [ ] Run accessibility checks and verify real VS Code webview behavior on supported CI platforms.

**Dependencies:** `index-graph-traversal`, `optimize-canvas`, `offload-heavy-work`.

**Files likely touched:** Network renderer component, `TechnicalGraph.tsx`, renderer styles, focused visual/accessibility tests.

**Estimated scope:** Large; keep the prototype isolated and split production integration if it passes.

## Task 12: Final end-to-end acceptance and handoff

**ID:** `end-to-end-acceptance`

**Description:** Verify the accepted performance budgets, small-graph behavior, accessibility, and native multi-window resource use. Update the baseline report and both repository handoffs with exact revisions, files, test results, remaining gaps, and next action.

**Acceptance criteria:**
- [ ] Repeated p95 measurements meet the design targets or deviations are explicitly reviewed by the owner.
- [ ] Two native workspaces remain independently usable; no real cloud operation was used for the tests.
- [ ] Worker, Manual-control, Backend, and GPU no-change decisions are documented wherever their evidence gates are not met.
- [ ] All product changes have targeted tests, accessibility results, and a clean integration handoff.

**Verification:**
- [ ] Studio: `corepack pnpm test`, `corepack pnpm check`, and the graph benchmark.
- [ ] Backend: full `cargo test --locked --manifest-path service/Cargo.toml` and `cargo fmt --check` if Rust product code changed.
- [ ] Native VS Code manual run: graph, details, Automatic, one/two windows, Manual controls if shipped, and GPU fallback if shipped.

**Dependencies:** `adaptive-resource-controls`, `backend-performance-gate`, `gpu-renderer-evaluation`, `optimize-canvas`, `optimize-detail-path`.

**Files likely touched:** baseline report, Code `HANDOFF.md`, Backend `HANDOFF.md`, and implementation-specific release notes if needed.

**Estimated scope:** Medium.

## Checkpoint: After Tasks 1-3

- [ ] Repeated low/high-diagnostic browser baselines and native process profiles are recorded.
- [ ] The impact traversal and detail-view root causes are confirmed or explicitly rejected.
- [ ] The owner is notified before changing a proposed acceptance target based on new evidence.

## Checkpoint: After Tasks 4-8

- [ ] Canvas, graph, and detail algorithms have focused correctness and scale coverage.
- [ ] If workers are used, cancellation and stale-result handling pass in the real webview; otherwise the worker no-change decision and main-thread validation are recorded.
- [ ] Large- and small-fixture p50/p95 comparisons are recorded.

## Checkpoint: Before completion

- [ ] Automatic is the default; any shipped Manual values are bounded and workspace-scoped.
- [ ] GPU rendering is shipped only if its measured and accessibility gates pass.
- [ ] Backend changes are limited to measured regressions and preserve the canonical protocol.
- [ ] Final handoffs identify any conditional task closed with no code change.
