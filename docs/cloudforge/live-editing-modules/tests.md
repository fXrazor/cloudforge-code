# Verification and test checklist

**Status at handoff** — plan checks only. The application scenarios below are required future evidence. No pilot, deployment or live desktop reproduction is claimed here.

## Source evidence to verify first

- [Form batching](../../../extensions/cloudforge/studio/src/App.tsx#L2291-L2322) waits 600 ms, [dirty detection](../../../extensions/cloudforge/studio/src/App.tsx#L2595-L2612) separately waits 400 ms and [Studio Code](../../../extensions/cloudforge/studio/src/CodePanel.tsx#L63-L94) can apply after 700 ms. The [Terraform identifier field](../../../extensions/cloudforge/studio/src/ResourceFields.tsx#L1080-L1099) can wait for Enter or blur. These are leads, not a confirmed cause of Dale’s failure.
- [Workbench document events](../../../extensions/cloudforge/src/extension.ts#L4044-L4052) feed the live projection. [Canvas key capture](../../../extensions/cloudforge/studio/src/App.tsx#L2934-L2946) handles its own Undo. Check order, acknowledgement and history ownership before replacing any mechanism.
- [Current plan grouping](../../../extensions/cloudforge/studio/src/deployChanges.ts#L202-L214) can group a change under its parent module. [Module icons](../../../extensions/cloudforge/studio/src/fixture.ts#L18-L28) use a resource group placeholder on Azure. Pin both as regression cases.

## Pilot fixtures

Use the [register](release-audit.csv) for exact source links. Keep one synthetic source unfamiliar to the catalogue until the common implementation is stable. Use synthetic values, isolated fixtures and sanitised recorded plan results. No customer workspaces, authenticated cloud calls, installer builds, untrusted module execution or infrastructure changes.

| Fixture | Reason for inclusion | Decisive assertion |
|---|---|---|
| azurerm-21 · Azure VM 0.23.0 | AzAPI and nested network configuration, defaults, credentials, conditional disks | Change only the exposed subnet path. Show the VM and NIC icons. Prove that additional disks and public IPs are opt-in. |
| azurerm-53 · Azure VNet 0.23.0 | Address spaces, subnets, indirect resource types | Reject invalid combinations without rewriting input. Match keyed subnets after reorder. |
| aws-35 · AWS VPC 6.9.0 | Broad inputs, multiple resources and conditions | One configuration change creates one Undo step. No phantom instances or new dependencies. |
| google-15 · Google network 18.4.0 | Nested module paths, references and outputs | Preserve nested identity, map a consumer and distinguish source-owned internals. |
| azuread-12 · Entra group 1.0.0 | Individual release exception, identity fields and membership | Preserve references and sensitive boundaries. A pilot pass alone does not qualify this wrapper. |
| Local fixture outside inventory | Renamed inputs, shared prefix, two NIC keys, fixed suffix and computed field | No lookup by module name. Identify editable and protected paths correctly. |
| Git fixture outside inventory | Authorised source snapshot, fixed commit, missing and changed revision | Offline recognition, safe reconnect, review before upgrade, no background fetch. |

For each case record the baseline file hashes, versions, differences after each action, canvas positions, editable field map, selection, redacted errors and Undo result. Rerun after saving, closing and reopening. Use an ordinary native resource as the control. Mark an inapplicable assertion with its reason. Missing evidence remains open.

## Checks for future implementation worktrees

Use each repo’s pinned tools. At the source baseline the desktop uses Node 24.23.0 and pnpm 12.26.0. Install only where necessary with `corepack pnpm install --frozen-lockfile` from the desktop root. Keep dependencies separate. These commands target existing regression suites. Add failing cases for the new requirements first.

From the Code root in PowerShell

```powershell
Push-Location extensions/cloudforge/studio
node --test src/formControls.test.ts src/providerForms.test.ts src/readyModules.test.ts src/attributeBlocks.test.ts src/fieldImpact.test.ts src/resourceNaming.test.ts src/iconLibrary.test.ts
node --test src/autoSaveQueue.test.ts src/liveProjectionState.test.ts src/historyRebase.test.ts src/sourceConflicts.test.ts src/m7IntegratedReconciliation.test.ts src/projectFiles.test.ts src/deployChanges.test.ts
corepack pnpm run check
corepack pnpm run test
Pop-Location
Push-Location extensions/cloudforge
node --test test/liveProjection.test.ts test/saveReview.test.ts test/moduleLibrary.test.ts test/pendingCanvasDraft.test.ts test/openSketch.test.ts
corepack pnpm exec tsc --noEmit -p tsconfig.json
Pop-Location
git diff --check
```

From the Backend root in PowerShell

```powershell
Push-Location service
cargo test --locked --test stage7_modules --test project_index --test stage14_ephemeral_snapshot --test draft_save
cargo test --locked --lib
Pop-Location
git diff --check
```

Record each exit code independently. Stop on failure and retain failing commands. Type checks and unit tests cannot establish visual parity, file persistence or a working Undo experience. Test those in the desktop development host.

## Live editing and preservation

- [ ] **L01 · Reproduce first.** Create a native VM in a scratch project. Edit only the suffix. With focus still in the field press Ctrl+S immediately. Inspect the actual file, close and reopen. Repeat for a nested block, dropdown, reference and variable. Compare with the control run that moves a card. Save succeeds without movement or blur.
- [ ] **L02 · Cross-view latency.** Open Studio Code and the matching Workbench editor. Edit each surface in turn with Auto Save disabled, then enabled. All reflect the latest valid input without manual reload. No echo, flicker, lost focus, repeated Undo step or stale dirty dot.
- [ ] **L03 · Safe partial text.** Type a partial IP, unfinished list and incomplete expression. Keep the original buffer and last valid graph, allow safe unrelated edits and recover without Save. Add a minimal resource with missing provider inputs, save and reopen it. Block deployment on confirmed errors without running a deployment.
- [ ] **L04 · Conflict review.** Edit location and VM size independently, then the same field incompatibly, then delete versus edit. Combine only independent edits. Voluntary preview works, genuine conflicts offer both values with sensitive values concealed, Cancel keeps both and Undo reverses resolution. No routine modal.
- [ ] **L05 · Ordering and history.** Delay parsing, reverse acknowledgements, save twice, switch tabs and type while Save is running. Test grouped typing, multi-file references and Undo/Redo from each surface. No action applies twice. A later edit remains unsaved. Presentation changes never displace a configuration Undo step.
- [ ] **L06 · Preservation.** Include comments, unknown blocks, heredocs, keyed collections, explicit null, CRLF, locals, expressions, tfvars and separate source files. Compare bytes on no-op save. After a change allow only approved source spans. Simulate a stale or rejected write and retain the draft.
- [ ] **L07 · Recovery and scope.** Use two projects with an architecture named Production, a disconnected service and a sketch. Simulate restart, invalid credentials and denied read or write. Verify recovery of eligible draft text and no cross-tab save, secret disclosure or erroneous success.
- [ ] **L08 · File placement.** Keep existing declarations in place. Add a VM to a recognised compute file and a new type to a project with no pattern. Verify fallback and override. Dismiss Organise files, grow by ten more blocks and reopen. It remains manually accessible without prompting again.

## Import and rollback

- [ ] **R01.** Open baseline native projects and templates, all ten current releases, a hidden draft-only pin and unknown custom module. Disable public discovery in the fixture. Compare original files, references, pins and layout through reopening.
- [ ] **R02.** Reach the same personal import preview from the resource library, Quick add and context menu by keyboard. Exercise Git commit and local paths, a blocked path, a duplicate address, external attribution, version pin, cancel, code insertion and canvas insertion. No write before confirmation.
- [ ] **R03.** Verify normal palette, shapes, diagrams, templates, keyboard commands and personal source list. No standalone public page, activity bar, large promotions or mixed results. Undo removal commits on an isolated branch and prove old projects still open.

## Module editing

- [ ] **M01.** Trace child control to the correct caller path through keys, overrides and locals. Test a many-to-one expression, ambiguous transformation and inaccessible source. Protect ambiguous paths. Hash local module source before and after.
- [ ] **M02.** Compare both form sizes and themes with a native VM. Check spacing, labels, help, nested controls, search inside collapsed sections, required ordering, keyboard navigation and focus return. No duplicate writes, unexpected prices or inaccessible labels.
- [ ] **M03.** Round-trip unset, true, false, empty, explicit null where permitted, values equal to defaults and reset. Add, duplicate, reorder and remove nested instances where supported. Check stable keys, suffixes, shared prefixes and no flattened expressions.
- [ ] **M04.** Edit a single resource directly. For a shared input list all affected consumers, cancel once and approve once. Confirm the proposed references are type-compatible, bidirectional where supported and cycle-safe. Refuse to invent an existing-resource input.
- [ ] **M05.** Use synthetic canaries in sensitive inputs. Inspect summaries, previews, diagnostics, logs, recovery, telemetry and history. No new plaintext copies or leaked resolved secrets. Only existing authorised credential paths may resolve a reference.
- [ ] **M06.** Expand, position and collapse a mixed module. Test VM, NIC, disk, unknown and manual override icons. Replay matching, stale and partial plan fixtures with count, keyed instances, disabled condition and planned deletion. Keep unrelated positions, zoom and selection. No source edit from plan display.
- [ ] **M07.** Add the same source twice with distinct addresses, reuse only supported existing resources, select each instance, connect outputs and remove one with dependants. Preserve the other instance and any independent infrastructure. Undo restores connections.
- [ ] **M08.** Lose access to a source and restore it. Keep stale details labelled, existing references intact and unrelated work usable. Reject unexpected versions and invalid or mismatched service responses. Never display secrets or fetch unrequested source.
- [ ] **M09.** Compare two revisions with a renamed input, added requirement and removed output. Preview dependants, cancel and then approve a compatible upgrade. Verify Undo, saved version and unchanged upstream source.
- [ ] **M10.** Test a module without metadata, an indirect AzAPI resource, a dynamic block and a collection keyed by an expression. Expose understood typed inputs, protect everything else and explain its origin in Code.

## Qualification, release and deferred scenarios

- [ ] **Q01.** Reconcile exactly 136 unique release rows with source, licence, scope and signed-off verdict. No discovery side effects. Include a weak wrapper and a meaningful composition as contrasting cases.
- [ ] **Q02.** Every public Include has verified value, exact pin, security and compatibility evidence. Confirm exclusion has no effect on personal import or legacy projects. Verify individual Entra exceptions independently.
- [ ] **Q03.** Verify compact provider-specific component tiles, larger filtered table, publisher, version, licence, source and plain summary. Show default, optional, reused and required parts before insertion. Verify each optional starter configuration on the pinned version with no silent extras.
- [ ] **Q04.** Confirm AI suggestions remain labelled and pinned, and the service rejects remote insertion. Ensure ordinary resources remain searchable first and discovery stays dormant.
- [ ] **V01.** Compare the five resource indexes, all native control families and any changed paths against A2. Repeat the same small and large fixtures on identical hardware. Record median and p95 input-to-view, Save and expand times plus focus losses and full redraw counts. Investigate repeatable regressions before proceeding.
- [ ] **V02.** Independently reopen previous project versions and replay the critical pilot and rejection paths. Record actual service and desktop revisions, unsupported areas, rollback proof and failed or skipped tests.
- [ ] **Deferred project proof.** Later test untitled creation, current/new/existing destinations, independent names, cancellation, failed transfer, restart and identical names in two windows. Verify preserved Undo and layout, no wrong window secrets or state and no removal of the original before confirmation. Track separately from module release.
