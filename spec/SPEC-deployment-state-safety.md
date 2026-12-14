# Prove local state ownership and bind approval to one plan

Approved by the owner · 14 December 2026 · Module 2 of the [approved order](capability-map.md#deployment-targets-and-state-safety) · Requires [verified targets](SPEC-deployment-targets.md)

## Outcome

An operator can tell which state a plan will read and change, whether a different selection shares it, and exactly what an approval permits. A second window, another root, an environment change or a different engine cannot bypass the state guard. Retain the current single-root deployment boundary.

## State identity and isolation

- Under a valid Rust workspace grant, resolve the actual initialized backend, selected engine workspace and effective local state object. Check HCL and JSON declarations, initialization metadata, custom `path`, `workspace_dir`, effective data directory and any permitted environment overrides. Resolve the default workspace and named workspace according to engine behavior. Refuse remote or cloud backends, ambiguous or inconsistent initialization, unverifiable workspace and inaccessible state before deployment. Never initialize, migrate or repair a backend implicitly.
- Identify the physical storage object across Windows case variants, relative paths, filesystem links and alternate spellings. For new files require a verified parent and canonical destination. Prevent redirection between validation and use. Block path escapes, ambiguous aliases, untrusted storage and paths whose lock or identity guarantees cannot be established. Display a safe distinguishable state label without exposing absolute paths.
- Treat state identity independently from the selected credentials, engine, architecture label, variable files and request key. Deny conflicting ownership even when runs are sequential. For existing state require trusted ownership evidence and agreement with the intended root and prior target set. A target change that could repurpose state requires reconciliation. Never infer ownership from the latest selection. Unattributed state stays blocked with an explanation.
- Guard the same state across processes during planning and applying. Preserve normal engine locking and refresh. A pending review cannot authorize a competing mutation. If a guard is released while awaiting approval, reacquire it and verify unchanged ownership, state generation and review evidence before use. An external change invalidates review even with unchanged Terraform files. Do not implement a second scheduler.

## Review and apply

The existing Deployment Center and native confirmation show architecture, action, actual workspace, state label, verified destination summary, input sources, engine and version, freshness and changes. The Studio environment label has no authority. Highlight state reuse or ownership conflict before planning. A different file on the same state is an update to that deployment unless incompatible with its owner or target. Changing files never creates an isolated deployment.

Bind the one-use approval to the validated grant and root, operation, resolved provider identities and locations, effective state and prior revision including absence, engine identity, source and module content, provider selections and lockfile, actual ordered input filenames and content revisions, protected binding versions and exact saved plan digest. Keep secret material out of public identifiers. A masked display label is insufficient. Preserve the existing 15-minute expiry or expire earlier on invalidation.

Revalidate under the guard at apply. Reject stale or mismatched requests and consume invalid approvals. Apply only the reviewed saved plan. No implicit replan, fallback credentials, forced unlock, automatic retry or automatic rollback. After an interrupted or partial run require reconciliation with current state before a fresh plan. Never report an unknown outcome as success. Protect and dispose of saved plans and limit the response to sanitized evidence.

## Ownership and verification

The [shared stack, executable commands, conventions, example and boundaries](capability-map.md#shared-requirements-for-the-two-deployment-safety-specifications) apply. Backend owns workspace grants, guarded path identity, locking, reviewed inputs and plan lifecycle under `service/src/` including `deploy.rs`, `inputs.rs` and `main.rs`, and the canonical protocol and fixtures. Desktop owns `extensions/cloudforge/src/deploy/` and `extension.ts` in that extension, Studio review and `src/vs/code/electron-main/cloudForgeServiceChannel.ts`. A renderer never supplies a trusted state path, account identity or approval bypass.

Acceptance requires disposable local engine roots, two independent service processes, synthetic identities, controlled failure injection and host tests. Use a fake apply worker for negative cases and assert zero starts.

| Case | Required observation |
| --- | --- |
| Default local, initialized custom path, named workspace, nondefault workspace directory | Resolve the same actual storage object as each engine or block with a specific reason. A new tfvars selection on its own leaves the state label unchanged. |
| Two windows, two roots or two engines point at the same state through different paths | One owner only. No competing worker or stale approval. An independent state is not falsely marked as the same object. |
| Initialized remote metadata with local-looking code, cloud or remote declaration in either syntax, escaping link or changed parent | Reject before engine deployment. No implicit reconfiguration or state copying. |
| Same state with different customer, account, subscription, project or unverified ownership | Explain the mismatch and block reuse. Preserve the existing state and all bindings. |
| Change state, workspace, module, provider lock, selected file, secret version, role, engine or operation after review | Invalidate approval even when labels match. Preserve file order in evidence if multiple files become supported. |
| Tamper with plan bytes, replay token, expire approval, lose grant or race two approvals | No start for invalid cases. At most one exact saved plan starts for a valid approval. |
| Lock contention, partial result, timeout or process loss | No unsafe retry. Identify unresolved state and require reconciliation. Logs and history contain no plan bytes, raw state, secrets or full identifiers. |

**Always** keep physical state exclusion distinct from approval identity and future idempotency. **Ask first** before modifying the protocol, introducing durable ownership storage or supporting migration and adoption of existing state. **Never** write remote state or auto-adopt an unknown state. Out of scope are remote backend enablement, automatic recovery, shared run history, multi-root scheduling and broad destroy approval. No unresolved product questions for this restricted scope. Existing state without sufficient evidence remains unavailable for managed deployment.
