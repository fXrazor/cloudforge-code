# Deployment Studio: live observability (13 December 2026)

Dale's brief: "Advanced Deployment Centre and Real-Time Infrastructure Observability" plus "React Flow Visualisation Enhancement". This note records what was found, what was built, and what is still open.

## 1. What existed

| Layer | Where | State before this work |
| --- | --- | --- |
| Terraform execution | backend `service/src/deploy.rs` (Stage 15) | `prepareDeployment` plans with `-json`, keeps the saved plan and a one-time token; `startDeployment` runs `apply -json <plan>` on a thread; `pollDeployment` returned only `running` + duration until the engine exited, then parsed stdout once. |
| Process runner | backend `engine_validate.rs` | Bounded stdout/stderr readers, Job Object, timeout, env wiping. No line streaming. |
| Confirmation | Electron main `cloudForgeServiceChannel.ts` | Native dialog names the account; strips the token; strict param allowlist per method. |
| Desktop flow | extension `extension.ts`, `src/deploy/*` | Sidebar Deployment Center, Deployment Studio tab (React Flow), run history in workspace state (summary only), 3 s polling. |
| Designed, not built | backend `docs/superpowers/specs/2026-12-01-app-scoped-run-orchestration-design.md` (Stage 13) | App-scoped coordinator, durable run history, `pollDeploymentRun` with `afterSeq` / `nextSeq` / `cursorGap`, cancel semantics. |

Reusable: the `apply -json` projection (already value-free), the Stage 13 event cursor shape, the strict parsers, the Studio catalogue icon seed, React Flow 12 (`@xyflow/react`). No Dagre or ELK is installed; the layout below needs neither.

## 2. What was built

**Backend (cloudforge-backend PR #39).** `apply -json` is read line by line while the engine runs. Each message becomes a sequence-numbered event with the service's own time since apply start (`atMs`): stage, resource (start/complete/errored), progress (the engine's `elapsed_seconds`), provisioner, diagnostic (sanitized), summary, outputs (count only). The newest 4,000 events per run are kept. `pollDeployment` takes `afterSeq` / `maxEvents` and returns `events`, `nextSeq`, `cursorGap` (Stage 13 shape) and, while running, the live resource snapshot. `startedAtUnixMs` / `finishedAtUnixMs` are on the result.

**Desktop (cloudforge-code PR #75).**
- Electron main allows `afterSeq` (whole number) and `maxEvents` (≤ 512).
- `followDeployment` polls every 2 s with the cursor and falls back to summary-only polling when an older service or desktop answers `INVALID_PARAMS`.
- Reconnect: the running deployment (id, reviewed plan without the signed-in user) is kept in workspace state, so reloading the window picks the run up again.
- History: the 10 newest runs keep their operations, up to 300 events and 20 diagnostics; older runs keep the summary. A discarded plan is recorded as Cancelled. History runs open in the Studio and are rebuilt from their stored events.
- `src/deploy/deployObservability.ts`: job lifecycle status, stage timeline, per-resource timings, structured log, raw redacted lines, diagnostics with separate suggestions, sanitized export.
- Studio: stage timeline with observed start/end/duration and warning/error counts; horizontal dependency layout (longest-path layers + 4 barycenter sweeps to reduce crossings); compact nodes with the catalogue icon, name, type and status; group by module or by service with collapse; search, filter, Fit, Reset; minimap above 8 nodes; dependency highlighting on selection; collapsible inspector (right) and console (bottom: operations, log, raw redacted, diagnostics, with search, level filter, pause, autoscroll, export); history panel.

### Second design (13 December late)

The Studio is graph-first: circular resource nodes, dependency-level columns and scope blocks that show where Terraform deploys each resource (module from the address; otherwise the nearest resource group, VPC or project it depends on; a tie or nothing stays in the provider account block, so nothing is guessed). Block headers show change counts while planning and "x of y done" from reported statuses while applying. Chrome is slim or floating (canvas-first rule). The backend adds the engine's per-resource `@timestamp` and `elapsed_seconds` to resource results.

## 3. Rules kept

- Statuses come only from engine messages. A resource the engine never mentioned stays Queued while running and shows Not run afterwards. No percentages and no estimated finish time; elapsed seconds are labelled as the engine's.
- Animation only while the job is Applying: the ring of a resource the engine reports as applying, and the edges out of it.
- No credentials or values reach the page, the log, the history or an export. The one exception is `planned`: the old and new value of each changed setting, for the review before a deployment. The service leaves out secrets there (see "Planned changes" in the protocol file) and the desktop keeps them in memory only. Otherwise the service never reads attribute, output, id or state values; the desktop masks anything credential-like again before showing raw lines or exporting.
- Diagnostics show the engine's words first; CloudForge's guess is a separate, labelled suggestion and only for errors.
- A retry always plans again (the saved plan is consumed on every start attempt).

## 4. Not done (and why)

| Item | Reason / next step |
| --- | --- |
| Cancel during apply ("Cancellation requested") | Stopping Terraform part-way needs a graceful interrupt on Windows (CTRL_BREAK to a process group) and state-lock handling; untested here, so not offered. Discard before apply is recorded as Cancelled. |
| Queued, Initialising, Validating, Verifying statuses | Nothing reports them yet. They are in the vocabulary (`JobStatus`) but never shown. Stage 13 or a post-apply verification plan would supply them. |
| Durable history across service restarts | The run lives in the per-window service. The desktop keeps history; a run interrupted by closing the window reports Interrupted / lost. Stage 13 owns durable runs. |
| Provider SDK enrichment (adapter) | Not started. The existing read-only SDK methods (`listAzure*`, `listAws*`, `listGcp*`) are the place for an adapter; nothing in the Studio claims SDK data today. |
| ELK / Dagre | Not added: the built-in layout handles the plan-sized graphs here (≤ 600 nodes; since 24 December plans of more than 36 nodes are laid out in blocks side by side). Revisit if crossings stay high on large plans. |
| Push transport | Polling every 2 s with a cursor. A notification channel from the service would cut latency; the cursor model already supports it. |

## 5. Risks

- Windows `cargo test --locked` has not run for backend #39; clippy (windows-gnu) is clean.
- Event volume: `apply -json` progress messages arrive every 10 s per running resource; 4,000 events covers long applies, after which `cursorGap` is reported and the snapshot stays authoritative.
- Old service + new desktop: works without events. New service + old desktop: unchanged behaviour.
