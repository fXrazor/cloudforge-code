# Work plan · Live editing first, then reusable modules

[Overview](../README.md) · [Decision record](../decisions.md) · [Proposed capability map](../spec/capability-map.md) · [Assignments](todo.md) · [Checks](../tests.md)

**First visible outcome.** Dale edits a single field and sees it in both editors without saving or moving anything. Ctrl+S includes an active field. Undo from any surface reverses the same change once. Preserve existing resource editing even if module work is stopped after this phase.

## Delivery sequence

Each phase ends with evidence and a decision to continue, repair or revert. Release decisions apply per pinned version. This plan authorises no merges, infrastructure operations or installers.

| Phase | Handoffs | Deliverable | Evidence required to continue |
|---|---|---|---|
| 0 · Measure before changes | A1–A3 | Reproduce the save fault, capture native forms and legacy projects, assess the 136 candidates against the five native indexes. | Every candidate has evidence or an explicit blocker. Every exposed input and output has an assessment path. Reproduction and rollback fixtures reviewed. No product edits during assessment. |
| 1 · Make edits reliable | L1–L4 | Take the common VM text edit all the way from the focused control to the correct Workbench file. Make the reverse trip, conflict resolution and Undo work before extending to nested fields. | Checks L01–L08 pass including Auto Save on and off, immediate Ctrl+S, invalid text, unrelated simultaneous edits, crash recovery and no card movement. |
| 2 · Simplify module entry safely | R1–R2 | Prove the replacement personal import path first. Retire the redundant public surfaces using the [rollback inventory](../audit.md). Keep support for saved calls. | Checks R01–R03 pass on all ten existing pins, unknown versions and personal sources. Every previous user destination has a supported route. |
| 3 · Prove the mapping | M1–M3 | Inspect one local VM module, trace the subnet input to one NIC, edit from its card and verify the caller change. Repeat on the pinned Azure VM with indirect types and shared expressions. | A single verified input path changes. Unrelated bytes and protected source are identical. Ambiguous paths explain why editing is unavailable. |
| 4 · Complete the editing experience | F1–F3, C1–C3 | Reuse both native editing surfaces, add the project library and connect compact and expanded cards to plan, import, updates and removal. | Checks M01–M10 pass, including security, missing sources, review before shared edits and layout retention. |
| 5 · Prove generality | P1–P2 | Exercise all seven pilot fixtures, using one common parser and form path. Repeat the resource baseline and fix regressions. | Record all seven outcomes. Every supported workflow must pass before expansion. An unsupported case stays deferred and blocks claims for that capability. |
| 6 · Curate by provider | Q1–Q3 | Complete per-release qualification. Publish only reviewed qualifying entries through a separately reviewed paired change. No bulk import of the drafts. | All 136 rows have a reasoned disposition. Every Include row has its own passing evidence. Provider UX and personal imports pass Q01–Q04. |
| 7 · Independent release review | V1–V2 | Replay old projects, negative cases and service compatibility. Rehearse reversal in an isolated checkout. | Zero unexplained regressions, no lost edits, no exposed secrets, no changed source outside expected ranges. Hand off matching revisions, known gaps and evidence for review. |

## Proposed engineering decisions

### One live edit across views

1. Trace the existing paths first. Use Workbench document versions for editable file text. The architecture is the shared semantic representation of that text plus pending changes. Studio Code and the graph project the same edits. Keep saved files as the disk checkpoint. Reuse the current projection and guarded edit mechanisms wherever proven.
2. Identify a change by workspace, architecture or isolated sketch, file, document version, originating action and affected address or field. Coalesce typing into a logical action. Ignore the corresponding echo from the receiving editor. Cancel outdated parsing and discard responses for another tab or revision.
3. Mark a changed field immediately. Update ordinary values promptly and parse complex changes in the background. Never replace a newer buffer with generated text or serialize a guessed expression. Preserve unknown syntax, spacing, comments, line endings and original file ownership.
4. Save must collect focused control drafts, complete earlier edits in order, validate the latest revision and acknowledge only what actually reached disk. An intervening edit stays unsaved. Use existing guarded checks for writes, including ordinary saves without a modal. Raw unfinished text remains recoverable. A valid block missing provider arguments is saveable.
5. Combine disjoint changes only against a common version with verified scopes. If both sides edit the same input differently, or one deletes a changed object, retain both versions for the existing differences window. Resolve only the conflict. Cancellation retains both drafts.
6. Route coordinated configuration actions through one Undo owner per action. Verify multi-file Undo with a small proof before choosing the mechanism. Preserve normal text editing while typing, avoid duplicate semantic steps, keep camera and selection out, and never treat Timeline, Git or a backup as live Undo.

### One verified path back to a module input

A selectable child resource is a view of the module call. Its editing authority comes from a traceable exposed input at the call site. Record module source and revision, full nested address, instance key, child property path, expression chain, caller file and source span, declared type, default origin, sensitivity and affected dependants. Prefer existing protocol fields. Record gaps before proposing a bounded addition to the service protocol.

For example, selecting a NIC’s subnet might map to `network_interfaces["primary"].ip_configurations["internal"].private_ip_subnet_resource_id`. Confirm both keys and the exact expression in that release. Preserve references and collection keys. For a shared prefix show every affected consumer before applying. If a local expression cannot be safely inverted, expose the controlling input separately or link to protected source. Never infer a write from a similar label, replace an entire object blindly or emit another NIC block at the root.

Treat external code as untrusted. Inspect only authorised source through the Rust service. No background fetches, execution of imported code or automatic upgrades. Separate public eligibility from parsing. Never make personal imports depend on the public review list. Prevent a general editing path from bypassing the remote AI insertion guard.

## Failures and recovery

| Risk | Stop condition and recovery |
|---|---|
| A late response drops an edit | Preserve both drafts. Revert the isolated integration change and replay L01–L05 with delayed and reversed events. |
| An existing field or block disappears | Suspend new form rollout. Restore the previous renderer and compare native fixtures in both sizes and themes. |
| A project depends on a removed catalogue entry | Continue resolving the saved address and version from compatibility metadata or preserved caller text. Restore the entry path if import is unreachable. Never rewrite project files. |
| A secret or project identity crosses scopes | Stop the affected work, keep sensitive evidence out of reports and isolate the failing path before repeating security checks. |
| Inspection, review or plan evidence is incomplete | Mark the field protected or the release Defer. A stale or partial plan cannot remove cards or certify compatibility. |
| The service and desktop disagree | Keep the last compatible pair and fail closed for unsafe writes. Coordinate changes against the canonical protocol before enabling new behaviour. |

**Independent work.** A1–A3 can collect evidence in parallel. After Phase 1, R1–R2 and M1 can proceed separately. The integration owner serialises changes to shared files. Start provider qualification in small reviewed batches only after the pilot. Keep unrelated graph, installer, Windows shell and workspace expansion work out of these changes.
