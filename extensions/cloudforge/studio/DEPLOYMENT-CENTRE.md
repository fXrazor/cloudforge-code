# Deployment Centre: investigation, design and handoff (13 Dec 2026)

This note records what the Deployment Centre is built on, what the first slice delivers, and what is left. Another agent should be able to continue from here without repeating the investigation.

## 1. How deployment works today (investigated)

| Layer | Where | What it does |
| --- | --- | --- |
| Rust service | CloudForge-Backend `service/src/deploy.rs` | `prepareDeployment` runs `plan -json` then `show -json` on a saved plan file, returns the change list, plan digest, cloud targets and a one-use confirmation token. `startDeployment` checks the token, source revision, account and plan hash, then runs `apply -input=false -lock=true -lock-timeout=60s -json <plan>` on a thread. `pollDeployment` reports the run. One run at a time (`any_running`), plans expire after 15 minutes, finished runs are kept in memory for an hour. |
| Process runner | `service/src/engine_validate.rs` | Spawns the engine in a Windows job object with a cleared environment, cloud credentials wiped right after spawn, bounded stdout and stderr, a timeout. |
| Electron main | `src/vs/code/electron-main/cloudForgeService*.ts` | Relays RPCs and shows the native confirmation that names the account; the extension never sees the token. |
| Extension | `extensions/cloudforge/src/extension.ts` (`deployArchitecture`), `src/deploy/deployment.ts` | Checks saves, plans, shows the plan in the Deploy output channel, starts the apply, polls, and reports the result in a notification. |
| Studio (webview) | `extensions/cloudforge/studio` | React 19 + `@xyflow/react` 13. Design canvas (`DesignCanvas.tsx`) and technical graph (`TechnicalGraph.tsx`) are both React Flow. The Deploy tab (`DeployPanel.tsx`) holds the deploy and destroy buttons. Messages arrive from the host through `webviewBridge.ts`. |

Findings that shaped the design:

- The engine already ran with `-json`, but the service only parsed stdout after the engine exited, so `pollDeployment` said only "running" for the whole apply. Live progress needed a backend change.
- The service deliberately drops attribute values, output values and cloud resource ids (`id_value`). Its tests assert that. The Deployment Centre keeps that rule: events are built from fields, never from Terraform's `@message`.
- Dependencies are already in the Studio's architecture model (`layoutPairs` in `autoLayout.ts`), and `resourceAddress` maps a Studio resource to its Terraform address. No second resource model was needed.
- No Dagre or ELK dependency exists, and the Studio already has its own layered layouts. A small longest-path layering with barycentre ordering covers the deployment graph without a new dependency.
- There is no cancel RPC, no post-deploy verification and no persisted deployment history in the service.

## 2. What this slice delivers

### Backend (CloudForge-Backend, branch `claude/project-thread-0pwmil`)

- `engine_validate.rs`: `run_process_with_owned_environment_observed` hands each complete stdout line to an observer while the engine runs (`LineTee`). Lines over 1 MiB are skipped, buffers are wiped like the rest of the runner. The full capture is still returned.
- `deploy.rs`: the apply's `ApplyReport` is shared with the run, fed line by line (`ingest`), and returned by `pollDeployment` while the run is going. Each resource now carries the engine's `startedAt`, `finishedAt` and `elapsedSeconds`. A bounded list of up to 2000 normalised events (`running`, `complete`, `errored`, `diagnostic`, `summary`) is kept with a sequence number. Unknown or malformed lines are ignored.
- Tests: `live_apply_events_keep_engine_times_and_never_cloud_ids`, `line_tee_passes_bytes_through_and_reports_whole_lines`.

### Extension

- `deploy/deployment.ts`: strict parsing of the new fields; a `DeploymentView` (stage, targets without the signed-in name, plan changes, plan diagnostics, host times, latest progress) with `viewForPlan` and `viewForProgress`. Stages: `planning`, `planFailed`, `noChanges`, `awaitingApproval`, `cancelled`, `planExpired`, `applying`, `succeeded`, `failed`, `interrupted`, `lost`.
- `extension.ts`: the deploy flow posts the view at every step, and polls every 1.5 s instead of 3 s.
- `canvas/canvasPanel.ts`, `canvas/protocol.ts`: a `deployment` message. The panel keeps the latest view and sends it again when the Studio reloads, so a refresh does not lose the run.

### Studio

- `deploymentCentre.ts` (pure, tested): builds graph nodes, edges, counts and stage rows from the view plus the architecture. Changed resources are shown; an unchanged resource appears only when a changed one depends on it (one level of context). Columns follow dependency depth, left to right; positions depend only on which resources are in the plan, so status updates never move a card.
- `DeploymentCentre.tsx` + `deployment-centre.css`: header (architecture, engine, account, status, elapsed), stage path (Plan, Approve, Apply, Verify), counts and a resource-count progress bar, the React Flow graph (compact cards with icon, name, type and status, bezier edges, animated only on a confirmed active operation), search, status filter, zoom and fit, minimap above 30 resources, a resource inspector, and a collapsible activity log with problem and selected-resource filters, stage filter, auto-scroll that pauses when you scroll up, and copy.
- Layout (second design): the Centre takes the whole Studio workspace (library and inspector hide while it is open). Resources are circles (icon, action badge `+ ~ ± −`, status badge, then name, friendly type and status with elapsed time underneath), so status is never colour alone.
- Steps: columns are labelled Step 1, 2, … Terraform starts a resource once everything it depends on is done, in parallel up to `-parallelism` (10 by default), so a step is the earliest point an operation can start. A step with more than two parallel operations wraps into extra lanes, so the graph grows sideways rather than tall.
- Scopes: resources sit in bands for where Terraform deploys them: a module (`module.x.…` addresses), the outermost container scope from the design (resource group, network), or the root module. "Group by" switches to service category (from `inferLayerFromType`) or no grouping. Each band shows `x of y done · running · failed` and a small bar; collapsing a band leaves that summary row and reroutes its edges to it (dotted).
- The summary and tools sit above the graph, not on it; the inspector is a drawer over the graph so it never squeezes the layout; the activity log is a drawer below. When fitting the whole graph would shrink labels below a readable size, the view starts at Step 1 at a readable zoom instead.
- `App.tsx`: a new deploy or destroy opens the Centre in place of the canvas; "Design" returns; "Show in Design" selects the resource on the canvas; "Plan Again…" starts a fresh plan (never reuses the old one). `DeployPanel.tsx` gains a button that reopens the Centre.

### State rules (what is shown, and from where)

| Shown | Source |
| --- | --- |
| Planned action per resource | The reviewed plan (`show -json`) |
| Running, completed, failed, times, elapsed | The engine's apply events, relayed by the service |
| Pending, waiting on | Derived: planned, no engine report yet, while the apply runs; dependencies from the architecture |
| Not started | The engine failed before reporting this resource |
| Unknown | The run was interrupted or lost, or the engine's last word for a resource was "running" when it stopped |
| Verify | Always "Not run by CloudForge yet"; never shown as passed |

Resource-count progress is labelled as such and is never turned into a time estimate.

## 3. Cloud SDK research (decision: not in this slice)

Terraform stays the source of truth for apply progress. Provider SDKs could add cloud-side status, but each needs signed-in credentials in the service, per-provider permissions and rate-limit handling:

- Azure: Resource Manager `provisioningState` on each resource id and the Activity Log for the deployment's correlation are the useful signals. Terraform does not create ARM deployments for azurerm resources, so correlation is by resource id.
- AWS: per-service `Describe*` calls give state (for example RDS `DBInstanceStatus`); CloudTrail has a delivery delay that makes it a poor live signal.
- Google Cloud: long-running `Operation` resources and Cloud Logging give operation status per resource.

All three need the cloud resource id, which the service deliberately drops today. A provider adapter would live in the service (credentials never reach the webview), take the address and id after `apply_complete`, and return a labelled "provider-reported" status that the Centre shows apart from Terraform's. The repository already has metadata-only provider clients in the service (the cf-sdk-002 work), which is where such an adapter belongs.

## 4. Not done yet

- Cancel: the service has no cancel RPC. Adding one means signalling the engine (Terraform stops after in-flight operations on the first interrupt) and reporting "cancellation requested" until the process exits.
- Persisted history: runs live in service memory for an hour. Persisting the final `DeploymentView` per architecture (with retention) would give a history list; the Restore Center store is a possible home.
- Raw output view: deliberately not shown, because raw engine text carries resource ids and other values. A redacted raw view would need a redaction pass in the service.
- Post-deployment verification (for example a refresh-only plan after apply).
- Init and validate as separate stages: `prepareDeployment` covers them inside "Plan" today.
- Log virtualisation: the log renders the last 600 entries; the service keeps at most 2000 events per run.
- The service's pre-existing `project_secrets` test failures on Windows are unrelated to this work.

## 5. How it was checked

- Backend: `cargo test` (317 pass; the 3 `project_secrets` failures also fail on unmodified `origin/main`), `cargo clippy --all-targets` clean.
- Extension: `node --test test/deployment.test.ts`; `tsc` on the extension.
- Studio: `pnpm test` (546 pass), `tsc`, `pnpm run build`.
- Browser: the built Studio driven by Playwright with synthetic messages (plan, live apply, a failure with a diagnostic), light and dark, 1440 and 900 px wide, no page errors.
- Not checked: a real deployment against a cloud account.
