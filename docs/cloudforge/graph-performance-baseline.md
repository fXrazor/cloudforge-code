# Large-Architecture Performance Baseline

**Status:** Implementation plan approved on 2026-12-02. A targeted Technical Graph traversal/impact optimization is implemented and passes focused correctness, type-check, full-suite, production-build, and algorithm benchmark validation. One post-change production-preview spot-check is recorded below; controlled 30-run repeats and the remaining interactions, lower-diagnostic control, and native one-/two-window profiling remain open. Two exploratory aggregate Code.exe samples are recorded below, but neither meets the controlled native-profile criteria.
**Scope:** Synthetic local fixtures only. No project data was used or transmitted.

## Revisions and environment

- Code worktree: `copilot/graph-performance-baseline`, `99fa7162431c1771410477cf4a1ec03711fe2d47`.
- Backend worktree: `copilot/graph-performance-backend`, `9bf399fca636034ac3c8f8a70bc1009ef6f538ed`.
- Host: Windows 11 Pro, build 26200 x64; AMD Ryzen 9 3900X (12 cores / 24 logical processors); 128 GiB installed RAM; NVIDIA GeForce GTX 1070; NVMe SSDs present; Windows High performance power plan active.
- Studio: Node v24.22.1; minified production preview; Code 1.148.0 / Chrome 150.0.7871.250 / Electron 43.8.10; 1401 × 1432 viewport at DPR 1.
- Rust baseline: optimized release test build; 24 available processors; 9 Terraform files.
- The browser fixture is `?sample=estate-large&copies=16` (2,016 resources). It is synthetic, but its 2,640 local errors and 320 warnings may affect UI timing and are a confounder.

Algorithm timings use one warm-up followed by three measurements. Reported p50 is the middle sample; with only three samples, p95 is the maximum and is not a robust tail estimate. Earlier browser interactions are single observations and are diagnostic evidence, not release percentiles. Controlled browser repeats are detailed below.

## Studio algorithm measurements

Run from `extensions/cloudforge/studio`:

```powershell
corepack pnpm exec node src/graphPerformance.bench.ts
```

| Case | Fixture | p50 | p95 |
|---|---:|---:|---:|
| Relationship construction | 200 resources / 940 edges | 2.23 ms | 2.41 ms |
| Graph projection | 200 resources / 940 edges | 16.76 ms | 16.99 ms |
| Single-node trace | 200 resources / 940 edges | 3.58 ms | 3.69 ms |
| Layer layout | 200 resources / 940 edges | 2.20 ms | 2.54 ms |
| Relationship construction | 1,000 resources / 4,940 edges | 5.86 ms | 7.10 ms |
| Graph projection | 1,000 resources / 4,940 edges | 71.60 ms | 71.68 ms |
| Single-node trace | 1,000 resources / 4,940 edges | 97.92 ms | 99.02 ms |
| Layer layout | 1,000 resources / 4,940 edges | 14.08 ms | 14.86 ms |
| Relationship construction | 2,000 resources / 9,940 edges | 11.56 ms | 14.28 ms |
| Graph projection | 2,000 resources / 9,940 edges | 123.30 ms | 141.09 ms |
| Single-node trace | 2,000 resources / 9,940 edges | 290.88 ms | 300.34 ms |
| Layer layout | 2,000 resources / 9,940 edges | 13.77 ms | 16.01 ms |
| Unscoped force simulation | 900 resources / 899 edges / 12 ticks | 175.14 ms | 177.35 ms |
| Architecture diagnostics | 1,890-resource multi-cloud estate | 170.70 ms | 173.47 ms |

Construction p50s were 0.58 / 0.74 / 1.97 ms at 200 / 1,000 / 2,000 resources. The maximum fixture is exactly 2,000 projected nodes and 9,940 edges. Correctness tests additionally cover cyclic graphs, dense acyclic graphs, scope assignment, and 900 unique unscoped force groups.

The trace cost grows sharply with graph size, consistent with the current traversal repeatedly scanning the full edge list. This is a measured candidate, not yet authorization to optimize. Layer-layout measurements are not strictly monotonic because the synthetic resource type maps every workload to the same unknown layer.

### Repeat command run

The same benchmark command was rerun on the same recorded host during resumed evidence gathering. It still uses one warm-up and only three measured repetitions, so these p95 values are maxima rather than robust tail estimates. This is a repeat observation, not an optimization delta.

| Case | Fixture | p50 | p95 |
|---|---:|---:|---:|
| Architecture construction | 200 resources / 940 edges | 0.53 ms | 1.12 ms |
| Relationship construction | 200 resources / 940 edges | 2.58 ms | 2.83 ms |
| Graph projection | 200 resources / 940 edges | 18.99 ms | 20.30 ms |
| Single-node trace | 200 resources / 940 edges | 3.15 ms | 3.22 ms |
| Layer layout | 200 resources / 940 edges | 2.17 ms | 2.56 ms |
| Architecture construction | 1,000 resources / 4,940 edges | 0.99 ms | 1.85 ms |
| Relationship construction | 1,000 resources / 4,940 edges | 6.56 ms | 6.64 ms |
| Graph projection | 1,000 resources / 4,940 edges | 75.31 ms | 78.95 ms |
| Single-node trace | 1,000 resources / 4,940 edges | 90.51 ms | 90.80 ms |
| Layer layout | 1,000 resources / 4,940 edges | 8.59 ms | 10.32 ms |
| Architecture construction | 2,000 resources / 9,940 edges | 2.06 ms | 2.96 ms |
| Relationship construction | 2,000 resources / 9,940 edges | 13.12 ms | 15.31 ms |
| Graph projection | 2,000 resources / 9,940 edges | 153.05 ms | 157.42 ms |
| Single-node trace | 2,000 resources / 9,940 edges | 311.48 ms | 320.62 ms |
| Layer layout | 2,000 resources / 9,940 edges | 13.43 ms | 15.19 ms |
| Unscoped force simulation | 900 resources / 899 edges / 12 ticks | 180.48 ms | 182.00 ms |
| Architecture diagnostics | 1,890-resource multi-cloud estate | 163.75 ms | 182.67 ms |

The 2,000-resource projection and trace repeats were 153.05 ms and 311.48 ms p50, respectively, versus 123.30 ms and 290.88 ms in the initial run. The available three-sample summaries are insufficient to characterize the cause or normal run-to-run variance; preserve both runs and use a controlled profile before attributing the difference.

### Indexed traversal and lazy impact counts — 2 December 2026

The fresh pre-change benchmark and the post-change benchmark below both used Node v24.22.1 on the recorded Windows 11 / Ryzen 9 3900X host, with one warm-up and three measured repetitions. With three samples, p95 is the maximum. These are algorithm timings, not browser-view timings.

| Case | Fixture | Pre-change p50 / p95 | Post-change p50 / p95 |
|---|---:|---:|---:|
| Single-node trace | 200 resources / 940 edges | 4.36 / 7.18 ms | 0.53 / 1.01 ms |
| Single-node trace | 1,000 resources / 4,940 edges | 115.49 / 117.76 ms | 1.94 / 2.09 ms |
| Single-node trace | 2,000 resources / 9,940 edges | 371.15 / 432.16 ms | 5.28 / 6.82 ms |
| Reused-index trace | 200 resources / 940 edges | Not measured | 0.23 / 0.23 ms |
| Reused-index trace | 1,000 resources / 4,940 edges | Not measured | 1.02 / 1.41 ms |
| Reused-index trace | 2,000 resources / 9,940 edges | Not measured | 3.30 / 3.43 ms |

The initial implementation of all-node impact counts indexed adjacency but still traversed from every node independently. It measured p50 32.77 / 1,277.32 / 6,073.67 ms at 200 / 1,000 / 2,000 resources. The final implementation condenses strongly connected components and computes unique downstream reachability with bitsets:

| Fixture | Initial indexed traversal p50 / p95 | Final SCC/bitset p50 / p95 |
|---|---:|---:|
| 200 resources / 940 edges | 32.77 / 33.53 ms | 1.90 / 1.99 ms |
| 1,000 resources / 4,940 edges | 1,277.32 / 1,405.23 ms | 5.48 / 5.67 ms |
| 2,000 resources / 9,940 edges | 6,073.67 / 6,582.62 ms | 18.45 / 22.47 ms |

The UI now creates the visible-edge adjacency index once, reuses it for the selected-node trace, and calculates impact counts only while the Impact overlay is selected. Destructive-plan impact also shares one ordering-edge index. Focused reference tests cover cycles, self-edges, parallel edges, converging paths, sparse/dense graphs, and the maximum fixture. The three-run improvement is compelling at the algorithm level, but the controlled production-preview graph-open and Impact-overlay interactions must still be repeated before attributing a user-visible gain.

## Browser and detailed-view observations

Measured in the minified production preview on the 2,016-resource synthetic estate:

| Interaction | Elapsed | Longest observed main-thread task |
|---|---:|---:|
| Open Configuration graph view | 7.26 s | 3.46 s |
| Switch to Network force layout | 4.16 s | 2.29 s |
| Select a scope | 1.12 s | 586 ms |
| Focus selected scope | 735 ms | 171 ms |
| Open resource details | 1.55 s | 797 ms |
| Change Region field | 2.04 s | 1.37 s |
| Close resource details | 1.30 s | 621 ms |
| Undo an architecture edit with details closed | 1.99 s | 1.51 s |

The browser reported 2,016 resource controls. `performance.memory.usedJSHeapSize` was about 188 MB in one loaded graph page. In a separate two-preview-tab observation, graph opening was 7.00 s in the second tab and 7.60 s in the first while both were open; their per-page heap readings were about 400 MB and 344 MB. These readings are noisy, affected by garbage collection, and are not process or total VS Code memory.

The two-tab check is **not** a native two-VS-Code-window or shared-service test. Native renderer/extension-host CPU, process memory, and service contention remain unmeasured. The controlled repeats below include requestAnimationFrame gap measurements for Architecture Design, Graph, Network, and resource selection, but these are not a DevTools dropped-frame trace. Percentiles for remaining Canvas/detail interactions and a lower-diagnostic control fixture are still needed.

The Code handoff records an earlier Design Canvas observation at 1,008 resources: 3.8 s to open after prior optimizations. It used a different workload and measurement setup, so it is historical context, not a comparable result. Controlled Design Canvas and Technical Graph results are now recorded below.

## Controlled browser repeats — 2 December 2026

The approved plan is now in progress. The production preview was restarted locally with the synthetic URL `?sample=estate-large&copies=16`; no saved project was opened or modified. The fixture has 2,016 resources and 2,960 local findings (2,640 errors and 320 warnings), as calculated by `architectureDiagnostics`.

For each interaction, three warm-ups were excluded and 30 measured repetitions were taken. Graph open switched Architecture to Configuration; Design Canvas open switched Configuration to Architecture; each measurement ended after the target view was present and two animation frames had elapsed. Network layout measurement ended after selecting Network and two animation frames, before full force-simulation settlement. Resource selection alternated four visible Subnet resources in the Architecture canvas with the inspector already open, ending after two animation frames. p50 is the average of the middle two samples; p95 is nearest-rank (29th of 30). Long tasks were observed with `PerformanceObserver`; frame gaps are requestAnimationFrame intervals over 50 ms during the measured transition.

| Interaction | Fixture | p50 | p95 | Range | Main-thread / frame observations |
|---|---|---:|---:|---:|---|
| Open Architecture Design canvas | 2,016 resources / 2,960 findings | 3,473.3 ms | 3,727.3 ms | 3,003.7–3,751.1 ms | All 30 runs had long tasks; longest 2,019 ms. Each run had 5–7 frame gaps over 50 ms; median largest gap 2,116.8 ms, maximum 2,666.9 ms. |
| Open Technical Graph | 2,016 resources / 2,960 findings | 6,959.7 ms | 8,799.8 ms | 6,009.2–8,928.7 ms | All 30 runs had long tasks; 148 total, longest 4,211 ms. Each run had 6–7 frame gaps over 50 ms; median largest gap 3,658.6 ms, maximum 4,667 ms. |
| First usable Network layout | Same | 2,817.8 ms | 3,412.5 ms | 2,536.3–3,692.5 ms | All 30 runs had a long task; longest 2,515 ms. Median largest frame gap 2,050.2 ms, maximum 2,500.1 ms. Full settlement was not measured. |
| Select a Subnet resource in Architecture Design | Same | 814.2 ms | 922.8 ms | 737.6–1,107.2 ms | All 30 runs had a long task; longest 571 ms. All runs had frame gaps over 50 ms; largest 666.7 ms. Inspector was already open; four visible Subnet nodes were alternated. |

All repeated p95s exceed the proposed targets (2,000 ms Architecture Design/Technical Graph open; 1,000 ms first-usable Network layout; 200 ms common selection). These results are from this high-diagnostic fixture on the recorded host; the lower-diagnostic same-size control and isolated CPU profile are still needed before attributing the delay to diagnostics or selecting an optimization. No product code was changed for these measurements.

A separate reload observation to the Architecture tab took 10,911 ms; this is one cold/reload sample, not a percentile. Unforced `performance.memory.usedJSHeapSize` readings ranged from about 126 MiB after a selection to about 928 MiB after repeated canvas/graph toggles; one pre-render read after reload was about 281 MiB. The readings are strongly affected by garbage collection and page state, are not native working sets, and do not establish a leak. The browser environment also had other Code/Chrome processes running, so native CPU and memory attribution remains open.

### Single DevTools Performance trace — Configuration view

On 2 December 2026, Chrome DevTools recorded one production-preview interaction in the VS Code/Electron webview: switching from Architecture Design to Configuration on `?sample=estate-large&copies=16` (2,016 resources; 2,640 errors and 320 warnings). The complete recording lasted about 117.5 seconds; use the selected interaction slice below, not the full recording duration, as the diagnostic sample.

- DevTools reported INP **5,808 ms** (bad), with **0 ms input delay**, **5.04 s processing duration**, and **767 ms presentation delay**. CLS was 0.00; LCP was unavailable. This is one interaction, not a percentile.
- The selected `pointerdown` call-tree entry accounted for **5,085.4 ms total time** (71.1% of the selected range) but only **48.4 ms self time**. The trace therefore points to work below the event-dispatch frame rather than a slow input wait.
- The bottom-up table attributed **682.2 ms self / 692.0 ms total** to `addEventListener`, **613.1 / 616.8 ms** to `appendChild`, **496.5 / 498.8 ms** to Recalculate Style, **486.7 / 636.5 ms** to `TechnicalGraph.tsx:336:226`, **423.8 / 430.4 ms** to `setAttribute`, and **375.5 / 379.7 ms** to `useResizeHandler.ts:16:48`. These are contributions in this selected trace slice, not isolated benchmark timings.
- DevTools' DOM-size insight counted **74,441 DOM elements**, a maximum DOM depth of **20**, and **2,026 children** on `svg.react-flow__minimap-svg`. This is a substantial DOM/rendering lead to investigate; it does not by itself prove the minimap caused the interaction delay.
- `TechnicalGraph.tsx:336` is the `visibleEdges.filter(...).map(...)` graph-edge projection. Its per-edge construction also looks up node labels from `snapshot.nodes`, making this a concrete candidate to test against the trace and scale fixtures. The trace does not establish that this code alone accounts for the observed time.

The profile corroborates a main-thread DOM/style/rendering bottleneck during graph-view activation and narrows the next investigation to edge projection, React Flow node/edge DOM creation, and resize observation. It is still a single high-diagnostic synthetic-fixture observation: it does not isolate diagnostics, establish a native CPU bottleneck, or authorize an optimization by itself. No product code was changed. The trace remains open in the DevTools session and was not exported as a file.

### Post-change production-preview spot-check — 2 December 2026

The production bundle was built into an isolated temporary directory and served locally at `127.0.0.1:8765`; the browser used the same `?sample=estate-large&copies=16` synthetic fixture (2,016 resources, 2,960 local findings).

The Technical Graph was opened once from Architecture. The transition took **8,891.6 ms** and rendered 592 `.react-flow__node` elements. This is a single exploratory sample, not a controlled post-change percentile.

Impact-overlay selection was also measured with three warm-ups and 30 repetitions. Each sample selected Dependents/Impact from No overlay and ended after two animation frames; the overlay was reset between samples.

| Interaction | Runs | p50 | p95 (nearest-rank) | Range | View state |
|---|---:|---:|---:|---:|---|
| Select Dependents/Impact overlay | 30 | 819.4 ms | 1,281.9 ms | 707.0–1,369.9 ms | 592 graph node elements; verified reset to No overlay after each sample |

The graph-open observation is within the earlier 30-run range (6,009.2–8,928.7 ms), but above its p95 of 8,799.8 ms; it does not show a user-visible improvement. The overlay p50 is much larger than the algorithm-only 18.45 ms p50, indicating that graph rendering/state updates remain material and need a profile. No long-task or frame-gap observer was enabled for these post-change samples. The screenshot showed the dense graph in its expected default layout, but visual inspection does not establish smooth interaction. Keep the controlled post-change graph-open repeats open.

### Shared-preview Graph-open follow-up — 2 December 2026

After the owner shared the existing preview at `127.0.0.1:54860`, Graph-open was measured from Architecture to Technical Graph with three warm-ups and ten measured repetitions, ending after two animation frames. The fixture query remained `?sample=estate-large&copies=16`.

| Runs | p50 | p95 (nearest-rank max) | Range |
|---:|---:|---:|---:|
| 10 | 18,480.6 ms | 24,723.5 ms | 14,945.9–24,723.5 ms |

This is substantially slower than both the earlier 30-run baseline (p50 6,959.7 ms; range 6,009.2–8,928.7 ms) and the isolated production-preview spot-check (8,891.6 ms). It is not safe to treat this as a comparable regression: the shared page differs from the isolated temporary production build, has prior test activity in its console history, and no long-task/frame-gap observer was active. Its console history contained a `DETAIL_REPEAT_ERROR` dated 14:07Z, before this measurement. Confirm the served bundle and repeat from a clean browser/page state with profiling before drawing a conclusion. This is the next-agent priority; do not broaden optimization to workers, GPU, backend, or memory controls until the graph-open profile identifies the remaining cost.

### Exploratory native Code.exe samples

One 8.1-second aggregate process sample was taken while the synthetic preview was open in the Agents window, with the DevTools trace window also open. No UI interaction began during the sample: the attempted coordinate click was rejected because it was outside the captured window. The process count stayed at 32 and all 32 PIDs were present at both endpoints.

- Aggregate CPU increased by 6.0 process-seconds, equivalent to about 74% of one logical processor on average, or 3.08% of the host's 24 logical processors.
- Aggregate working set was 9,731.8 MiB at the start and 9,513.4 MiB at the end; aggregate private bytes at the end were 7,745.5 MiB.

A second 8.1-second sample was launched concurrently with a Configuration-to-Architecture view switch. The post-action screenshot confirmed Architecture view and the process count again remained at 32, with all PIDs stable.

- Aggregate CPU increased by 20.0 process-seconds, equivalent to about 247% of one logical processor on average, or 10.29% of the host's 24 logical processors.
- Aggregate working set was 9,737.0 MiB at the start and 9,910.8 MiB at the end; aggregate private bytes at the end were 8,220.2 MiB.

These are short, unattributed samples across all `Code.exe` processes, not a controlled graph-switch profile or a one-/two-window comparison. The switch sample's timing was not synchronized tightly enough to attribute CPU to a specific render interval. Neither sample distinguishes renderers, extension hosts, sidecars, or individual VS Code windows, and endpoint memory values are not peak or stable baselines. Controlled native profiling remains required.

### Additional detail-view repeats — continuation

A five-run inspector open/close check was performed on the same production preview and high-diagnostic 2,016-resource fixture, targeting the selected subnet `snet-prod-app-a~10`. Each timing measured from the inspector-toggle click until two animation frames had elapsed. The panel state was verified by its toggle title and 19 visible inputs on every open; it was closed and verified at the end. A `PerformanceObserver` was active for long tasks.

| Interaction | Runs | p50 | p95 (nearest-rank max) | Range |
|---|---:|---:|---:|---:|
| Open resource inspector | 5 | 3,680.2 ms | 3,807.6 ms | 3,577.9–3,807.6 ms |
| Close resource inspector | 5 | 3,633.3 ms | 3,887.5 ms | 3,534.6–3,887.5 ms |

The observer reported repeated long tasks, including entries around 3.5–3.9 seconds and shorter entries around 150–170 ms. This is exploratory evidence, not a 30-run controlled percentile or an isolated CPU profile; the DevTools Console was used to drive and time the UI. A preceding single canary measured 22.1 ms to open and 3,469.7 ms to close under a different setup and is not combined with these repeats. No resource values were edited, and no workspace save, edit, or undo was performed. These results establish that inspector visibility transitions are slow in this fixture, but do not identify their underlying cause.

**Still required for Task 1:** Design Canvas drag and other selection cases, 30-run resource-details open/edit/close/undo measurements, a same-size lower-diagnostic comparison, a 200-resource control, workspace/service read/refresh, and repeated path-specific production-browser profiles. The single graph-view trace above is diagnostic only. Task 2 also remains open: no native two-window test has been performed.

## Rust graph-read measurements

The ignored `manual_graph_read_baseline` test creates a temporary 893,701-byte Terraform root with 2,000 nodes, 9,985 edges, and 9 files. It reports source read/revision, combined parse-and-resolve graph construction, projection, JSON serialization, and end-to-end `read_architecture`. One warm-up is excluded; three optimized samples follow.

Run from the Backend worktree root:

```powershell
$env:CLOUDFORGE_SERVICE_COMMIT = (git rev-parse HEAD).Trim()
$env:CARGO_BUILD_JOBS = '2'
cargo test --release --locked --manifest-path service/Cargo.toml manual_graph_read_baseline -- --ignored --nocapture
```

| Stage | p50 | p95 |
|---|---:|---:|
| Source read and revision hash | 3.10 ms | 3.59 ms |
| Parse, resolve, and build graph | 30.63 ms | 34.79 ms |
| Graph projection | 40.01 ms | 40.56 ms |
| JSON serialization | 6.96 ms | 7.72 ms |
| End-to-end `read_architecture` | 71.14 ms | 74.54 ms |

Parsing and resolution are combined inside `build_graph`; they were not instrumented separately. On this fixture, the Rust end-to-end read is much shorter than the measured multi-second Studio interactions, so the baseline does not justify a Rust cache, service split, or concurrency change.

## Source-level performance findings

These are source-level findings, with the first measured candidate now addressed:

- **Addressed:** `TechnicalGraph.tsx` previously computed impact counts for every node on every graph snapshot, even when the Impact overlay was inactive. It now calculates them only when requested. A visible-edge adjacency index is reused for the selected-node trace; `technicalGraph.ts` uses SCC condensation and bitset reachability for exact all-node impact counts, and shares the ordering index across destructive-plan impact calculations.
- **Verified at algorithm level:** 2,000-resource single-node trace p50 fell from 371.15 ms to 5.28 ms; all-node impact-count p50 fell from the first indexed implementation's 6,073.67 ms to 18.45 ms. These three-sample local benchmark results do not replace controlled production-browser measurements.
- **Browser spot-check:** one Graph-open sample was 8,891.6 ms and one Impact-overlay selection was 1,421.6 ms; these do not show a controlled user-visible improvement. Profile/render costs and 30-run repeats remain open.
- The Network layout settles synchronously in the React component and advances its force simulation on the browser main thread. Each animation frame updates React state and redraws an SVG containing the network. The force simulation already switches to approximate repulsion above 400 nodes, but that does not move its CPU work off the UI thread.
- The Rust service already parses independent Terraform files across available CPU cores when the root exceeds 256 KiB. Its measured end-to-end read is about 75 ms p95, so the larger observed delay is currently in the Studio/UI path, not demonstrated backend starvation.
- Detailed-view edits and undo also produce long tasks, but the current evidence does not establish that they share the graph's root cause; profile those paths separately.

This supports a staged whole-Studio strategy: remove redundant graph work first; move remaining CPU-heavy work to cancellable workers where it improves responsiveness; profile rendering separately, then consider Canvas/WebGL for the Network view if SVG remains the limiting factor. GPU rendering cannot accelerate graph traversal, and simply allowing more RAM does not make an expensive traversal faster. Automatic mode can use hardware-aware worker and bounded-cache budgets; a manual control should tune CloudForge-managed limits rather than reserve system memory.

## Initial budget proposal

These are engineering-recommended acceptance targets for the maximum synthetic fixture. They are included in the design for owner review; the owner does not need to supply raw numbers. Repeat the browser measurements before treating them as final:

- Graph open: p95 at or below **2,000 ms**.
- Network layout initial interaction: p95 at or below **1,000 ms**.
- Selection, focus, and search: p95 at or below **200 ms**.
- Details open, edit, and close: p95 at or below **500 ms**.
- No interaction should introduce a main-thread long task over **50 ms**.
- Rust end-to-end read: p95 at or below **100 ms** for the 2,000-node fixture.

The Rust proposal is above the observed 74.54 ms p95 and leaves modest headroom. Numeric cache/worker limits and any claim about aggregate memory remain unproposed until native process and true two-window measurements are available. No product optimization has started.

## Verification

- `corepack pnpm test`: 325 passed, 0 failed.
- `corepack pnpm check`: passed.
- Focused graph suite including new scale cases: 38 passed, 0 failed.
- `cargo fmt --manifest-path service/Cargo.toml -- --check`: passed.
- Rust baseline harness compiled and ran in release mode; 1 passed.
- Existing Node `[MODULE_TYPELESS_PACKAGE_JSON]` test-runner warnings remain unrelated to this change.
