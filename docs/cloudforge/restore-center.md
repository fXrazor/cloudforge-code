# CloudForge Restore Center (Stage 17)

Status: implemented on branch `claude/project-thread-tvkh1z` in cloudforge-backend and cloudforge-code (8 December 2026). Awaiting Dale's Windows test.
Protocol: Stage 17 in [cloudforge-service-v1](https://github.com/fXrazor/cloudforge-backend/blob/main/docs/protocol/cloudforge-service-v1.md).

## 1. What it is

An architecture-scoped history of everything that shapes an architecture: the Terraform files, the resources declared in them, the file structure and the canvas layout. People browse it as a GitLens-style revision graph, inspect any revision, compare any two, and restore all of it or part of it. It is not Git: no branches, commits, remotes or merges, and Git commit/push stay explicit and separate.

**A restore never runs `terraform apply`, `destroy`, `import`, state commands or anything that touches the cloud.** It rewrites `.tf` files and the canvas layout only, after taking a checkpoint.

## 2. Audit of the previous work ("Snipefish", Stage 16 + ForgeHistory)

| Area | Found | Consequence |
| --- | --- | --- |
| Stage 16 recovery snapshots | Per-file byte copies before each guarded write, keyed by SHA-256 of the folder path, 200 per folder | Kept as the per-file safety net. Renaming an architecture orphaned its snapshots, so Stage 17 keys by a stable `historyId`. |
| ForgeHistory operations (`cloudforge.historyOperations`) | Front-end list in workspaceState keyed by display name, capped at 80, no parent/canvas/origin | Kept for the Timeline and Studio History tab. Not extended; Stage 17 is the durable store. Migrating those two views onto Stage 17 is a follow-up. |
| Revert of an operation | Deletes then per-file restores; deleted files to a history-trash folder | Not atomic. Stage 17 restore is planned, checkpointed, journaled and rolled back on failure. |
| Old Restore sidebar | Listed architectures; non-selected ones failed (`listRecoverySnapshots` needs the selected one) | Replaced by the History Explorer, which can read any architecture's history. |
| `canvas/history.ts` Phase 7 checkpoints | Not used anywhere | Left alone; candidate for removal. |
| Canvas layout | Lives only in VS Code workspaceState | Stage 17 stores a canonical canvas document with every revision. |

## 3. Decisions (ADRs)

1. **Extend the existing service, no second history service.** History is a module of the Rust sidecar (`service/src/history/`), reached through the existing guarded workspace grants and JSON-RPC. The desktop never touches history files.
2. **Linear history, real ancestry only.** A restore appends a new revision (`restoredFrom`, `restoreScope`); nothing is rewritten. The graph shows one chain plus dashed restore links back to the revision brought back. No invented branches.
3. **Full manifest per revision, content-addressed objects.** Each revision lists every file and its SHA-256; contents are stored once in `objects/`. Any revision can be read or restored without replaying deltas; pruning cannot corrupt later revisions.
4. **Stable identity.** `historyId` lives in `cloudforge.architecture.json`; renames and moves keep history. Folders without the marker use `paths.json`.
5. **Plan, then apply with a one-shot token.** The plan writes nothing and states findings; apply verifies the head and files are unchanged, checkpoints, journals, writes with expected-contents checks, records. Any failure rolls back every file it changed.
6. **Crash recovery by journal.** If CloudForge stops mid-restore, the journal stays; history refuses new records until the person chooses Roll back or Finish.
7. **Coalesced recording.** The desktop notes intents; one revision is recorded after a 0.7 s pause for writes and 4 s for canvas layout. A drag is one revision. Identical state records nothing.
8. **Attribution.** origin (user, ai, system, import, restore, external), authoring (generated from the canvas, manual in the code editor), agent `{source, task, outcome}`. No prompts, keys or tokens are stored.
9. **Canvas restore reopens the canvas.** The Studio may keep old positions in memory, so a canvas restore closes the tab, writes the layout into view state, and reopens it.
10. **Inspector inside the graph editor.** The Revision Inspector is a resizable pane of the Restore Center editor rather than the secondary sidebar, so the graph and the inspector stay together and keyboard focus does not jump between parts.

## 4. Data model

`<service_data_dir>/history/v1/<historyId>/`: `objects/<sha256>` (immutable), `revisions/<sequence>-<id>.json` (immutable, integrity hash), `head`, `lock`, `journal.json` while a restore runs. See `RevisionSummary` in the protocol.

Captured: `.tf`, `.tf.json` in the architecture folder; the canvas document (node positions, frames, annotations, appearance, collapsed groups, hidden layers, board; not zoom or selection), at most 1.5 MiB.
Never captured: `*.tfstate*`, `.tfvars`, `.terraform/`, provider caches, lock files, credentials, dotfiles. Sensitive-looking attributes (password, secret, token, key, connection string…) show as "(hidden)" in resource diffs.

## 5. Data flow

```
Canvas / code editor / AI proposal / template import
   │ guarded write (Stage 5/16 path, unchanged)
   ▼
extension callService ──► intentForServiceWrite ──► ChangeRecorder (debounce, priority)
                                                     │ recordHistoryRevision
                                                     ▼
                                    Rust HistoryState ─► Store (lock, objects, record, prune)
Restore Center / History Explorer ◄── getArchitectureHistory / compare / read*
Restore: plan ─► summary + findings ─► confirm ─► apply (checkpoint, journal, write, record) ─► canvas reopened
```

Ownership: Rust owns storage, integrity, path validation and restore execution. The desktop owns intents, presentation, the canvas document, and the confirmation UI. The bridge validates every parameter in three layers (renderer scope, main-process method list, parameter validator).

## 6. Workbench experience

- **Activity Bar → Restore Center → History Explorer** (WebviewView): current revision, pending changes, named snapshots, automatic checkpoints, restores, recently changed resources, filtered history, storage and settings.
- **Restore Center editor** (Ctrl+Alt+H, Cmd+Alt+H on Mac): virtualised revision graph (30 px rows, SVG lanes; diamond = snapshot, square = checkpoint, small hollow = layout only, ring = current, dashed = restore link), search and filter chips, keyboard navigation, Shift+click to compare two revisions, right-click menu.
- **Revision Inspector**: expandable Canvas, Resources (attribute diffs), Code, Files and All files sections; actions Restore…, Compare with current, Name as snapshot, Undo this restore.
- **Diffs** use the built-in diff editor via the `cloudforge-history:` content provider.

Restore scopes: full, code only (files, not canvas), individual files, canvas only. "Resource" restore is done by restoring the file(s) that declare it; the plan lists the resource changes it implies.

## 7. Performance (measured, Linux container, release build)

| Case | Result |
| --- | --- |
| 1,000 revisions × 20 files, record each | ~3 ms per record (3 s total), after a fast count check before pruning (was 14 ms) |
| List 1,000 revisions | 20 ms |
| Store size for that history | 3.9 MB |
| Graph | Virtualised; renders only visible rows, so 1,000 rows cost the same as 40 |
| Drag of 50 layout steps | 1 record (unit test) |

## 8. Security review

- Paths: the desktop sends only opaque ids, revision ids (32 hex) and plain file names (`.tf`/`.tf.json`, no separators, no leading dot). Rust resolves files through the guarded directory, which refuses links and junctions.
- Scope: reads need an architecture of the open project; plan/apply/recover need the selected architecture. One architecture's restore cannot write another's folder.
- Concurrency: one lock per history across windows; stale plans (head or files moved) are refused with `STALE_SOURCE`; writes use expected-contents checks so an outside edit is never overwritten silently.
- Integrity: objects verified by hash on read; corrupt records skipped and counted.
- Secrets: no credentials, prompts or tokens in metadata; agent info limited to source, task title and outcome; secret attribute values hidden.
- Cloud: no Terraform process is started by any Stage 17 method.

## 9. Acceptance tests (brief) and where they are covered

| # | Test | Coverage |
| --- | --- | --- |
| 1 | Layout-only change makes a canvas-only revision | `layout_only_change_records_canvas_without_code`, recorder drag test |
| 2 | Resource + code change in one revision | store test |
| 3 | Rename keeps identity | store test (rename detection) + `historyId` marker |
| 4 | Manual vs generated authoring | store test |
| 5 | AI change attributed | recorder priority test, Learn panel wiring (manual check) |
| 6 | Template import attributable and restorable | store test (template restore + undo) |
| 7 | Full restore | store test |
| 8 | Canvas-only restore | manual check (canvas reopen) |
| 9 | File restore | store test (partial) |
| 10 | Undo a restore | store test |
| 11 | Stale plan refused | store test |
| 12 | Partial restore with duplicates/empty blocked | store test |
| 13 | Failed restore rolls back | store test |
| 14 | Interrupted restore recovered after restart | store test |
| 15 | Architecture isolation | store test |
| 16 | Corrupt records tolerated | store test |
| 17 | Retention keeps named snapshots | store test |
| 18 | 1,000 revisions performance | store test |

## 10. Limitations and follow-ups

- The Studio History tab and the VS Code Timeline show Stage 17 revisions (11.8).
- AI changes take a checkpoint before the proposal is applied and record one attributed revision; per-step AI history is not shown.
- Stage 17 protocol fixtures: `docs/protocol/fixtures/stage17` (11.8).
- GitLens source (Z:\vscode-gitlens) was read on Dale's PC; the graph follows its row, lane and colour rules.
- Windows `cargo test --locked` and the installed Workbench have not run yet.

## 11. Save lifecycle and history (8 December 2026, second pass)

### 11.1 Terms (one meaning each)

| Term | What it does | Who owns it | Writes |
| --- | --- | --- | --- |
| **Save** | Persists the working state: VS Code Save / Save As / Save All for `.tf` editors, Studio "Save to Terraform" for canvas edits. | VS Code workbench, Studio save dialog | `.tf` files (guarded by the service for Studio saves) |
| **Auto Save** | Saves eligible changes on its own: VS Code `files.autoSave`, Studio Auto mode (valid, conflict-free edits after a pause). | Same as Save | Same as Save |
| **History** | Records a meaningful, recoverable change *after* it is saved. Never saves anything itself. | Restore Center (`ChangeRecorder` → service Stage 17) | `<service_data_dir>/history/v1/<historyId>/` only |
| **Snapshot** | A revision with a name. Kept by retention. | Restore Center | History store |
| **Checkpoint** | A revision CloudForge takes before a restore, an AI change or a template import. | Restore Center | History store |
| **Restore** | Brings back a previous state through plan → confirm → checkpoint → journaled write → record. | Service Stage 17 | `.tf` files + canvas layout |
| **Undo / Redo** | Reverses edits inside the working session (Studio canvas undo stack, editor undo). Not history. | Studio, VS Code editor | Memory only until saved |

People never save twice: every save (manual or auto) becomes history on its own. "Add to history now" exists only for saved changes that no revision holds (for example a record that failed while the service restarted).

### 11.2 Save → history event flow

```
Save (VS Code)        onWillSaveTextDocument(reason) ── reason ≠ Manual ──► recorder.markAuto
                      onDidSaveTextDocument ──────────► recorder.noteWrite(code-edit, file)
Save (Studio)         applyDraftSave / applyFocusedSave[Batch] ─► callService ok ─► intentForServiceWrite ─► noteWrite
Studio Auto mode      applyDraftSave{auto:true} ─► onAutoWrite ─► markAuto, then as above
Canvas layout         viewState saved ─► noteLayout (4 s quiet)
Outside edit          file watcher ─► graph refresh ─► noteWrite(external)
                                     │
recorder (per architecture):         ▼
  manual save: 0.7 s quiet · auto save: 15 s quiet, at most 2 min · layout: 4 s quiet
  higher-priority intent wins (ai > import > restore > user > system > external)
  Save All of several files = one revision ("Edited N files in the code editor")
                                     │ recordHistoryRevision (service reads the files from disk)
                                     ▼
service: nothing changed → no revision; otherwise one immutable revision
```

The service records what is **on disk**, never editor buffers or canvas drafts. So unsaved text cannot become a revision, and discarding (Revert File, close without saving, Studio Discard) adds nothing.

### 11.3 What the person sees

One status per architecture, in the Restore Center toolbar, the History Explorer ("Working changes") and the graph's working row:

| State | Shown as | Meaning |
| --- | --- | --- |
| Unsaved editor text or canvas edits | **Unsaved changes** (amber dot), files marked ● | Not saved, not in history. Save all (VS Code's command) or Studio Save. |
| Saved, revision on its way | **All changes saved** · "Adding the latest save to history…" (blue pulse) | Saved. History groups it in a moment. |
| Saved, no revision holds it | **All changes saved** · "1 saved file is not in a revision yet" + Add to history now | Saved. Only history is behind. |
| Clean | **All changes saved** · "Everything is in history." | |

A saved file never shows as unsaved because history has not caught up, and a revision never implies an unsaved editor was saved. The Studio History tab keeps its own working-copy dot for unsaved editor text.

### 11.4 Lifecycle

| Scenario | Behaviour |
| --- | --- |
| Close a `.tf` editor | VS Code's save/discard prompt. Saved → recorded; discarded → nothing. History untouched. |
| Close the canvas tab | VS Code / Studio prompts as before. A layout change still waiting is recorded now. |
| Close the Restore Center | Nothing is deleted. Filters, inspector width, architecture and selected revision are kept in the page state. |
| Switch architecture | Each architecture has its own pending entry and timers; nothing crosses. Restore never writes another architecture's folder. |
| Switch project | A project is a window; its own service and history ids. Closing the window records pending saves (`deactivate`, 1.5 s cap). |
| Close and reopen CloudForge | The Restore Center tab comes back (webview panel serializer, `onWebviewPanel:cloudforge.restoreCenter`) and rebuilds the graph from the store. Unsaved editor text comes back through VS Code hot exit and is still shown as unsaved. |
| Restart the Rust service | History is on disk; nothing is lost. A restore plan made before the restart is refused ("plan expired"); plan again. A record that failed while it was down shows as "saved, not in a revision yet". |
| Crash | Saved files are safe on disk; at most the last unrecorded grouping is lost and is picked up by the next record. An interrupted restore leaves a journal: CloudForge refuses new records and offers Roll back / Finish. |
| Outside edit | Recorded as "Outside edit" when CloudForge sees the files change (also on first open after edits made while closed). |
| Reopen a saved architecture | The graph is read from the store; `historyId` in `cloudforge.architecture.json` keeps it across renames and moves. |

Unsaved drafts are **not** kept in history. VS Code hot exit / backups already keep unsaved editor text, and Studio keeps its own draft; adding a third copy would create conflicting versions of the same unsaved state.

### 11.5 Persistence model and ownership

| Data | Where | Owner | Notes |
| --- | --- | --- | --- |
| Revision metadata + ancestry (`parentId`, `restoredFrom`) | `history/v1/<historyId>/revisions/<seq>-<id>.json`, immutable, integrity hash | Service | Source of truth for the graph |
| File contents | `objects/<sha256>`, content-addressed, stored once | Service | Full manifest per revision instead of deltas: any revision restores without replay; identical files cost nothing |
| Canvas checkpoint (layout, drawings) | an object referenced by the revision | Service | Same store, same retention |
| Resource / file manifests and diffs | inside the revision record | Service | Computed once at record time |
| Recovery journal | `journal.json` while a restore runs | Service | Deleted on success or recovery |
| Lock | `lock` | Service | Serialises windows; stale after 60 s |
| Current canvas layout | VS Code `workspaceState` | Studio host | Working state, not history |
| Restore Center filters, selection, inspector width | webview state (`vscode.setState`) | Page | Presentation only |
| Unsaved text | VS Code hot exit backups / Studio draft | Workbench / Studio | Never history |

No database is added. The records are small immutable JSON files read in one pass (1,000 revisions in 20 ms); a database would be a second copy of the same metadata. The graph is **derived** on every load from the records (`buildGraphRows`); it is never stored, and there is no graph image on disk.

### 11.6 Graph reconstruction

Open (or reload) → `getArchitectureHistory` (newest first, up to 400) → rows: one chain by `parentId`, restore links by `restoredFrom`, the working row from workbench state on top → virtualised render. Selection is restored from page state if that revision still exists, else the current revision.

### 11.7 Unsaved canvas backup (8 December 2026, evening)

Unsaved canvas edits used to live only in the Studio webview, so a crash or a closed canvas tab lost them. They now get the same treatment VS Code gives unsaved editors.

- **What is kept:** the Save All files the canvas would write (file name, generated text, the base it was generated from, removals and renames), at most 16 files and 8 MB. Layout is already kept by view state.
- **Where:** `<extension global storage>/canvas-backups/<sha256(workspace, architecture)>.json`, on this computer only, outside the project and outside history. It is written with write-then-rename 1.5 s after the canvas changes, and deleted when the canvas is clean again.
- **Not history:** a backup is never a revision. History still only holds saved files (11.1).
- **Reopen:** when the canvas opens and a backup exists, a notification offers *Review and save* or *Discard*. Review opens the normal Save All preview with the recovered files. The service merges them three-way against today's files using their base, so hand-written code and outside edits are kept and conflicts are shown. Nothing is written until the person applies it.
- **Held until decided:** after the offer, newer canvas edits never replace the earlier backup. It is removed only when its recovered changes are saved, or after a confirmed Discard. Dismissing the notification keeps it for next time.
- **Close prompt:** VS Code webview tabs cannot stop a close, so there is no "save before closing" dialog. The backup covers that case instead.
- **Save in flight:** restore, undo, single-file restore and deploy refuse to run while a canvas save is still running (ported from the `m6m9oi` branch).

### 11.8 Recovery hardening (8 December 2026, evening)

- **One history everywhere.** The VS Code Timeline (file and workspace) now lists Restore Center revisions (`history/revisionTimeline.ts`). Clicking a row opens what that revision changed. The row menu has Restore…, Open Changes and Compare with Current Files. The Stage 16 Timeline providers stay registered only as the Studio's fallback, without a Timeline.
- **Older history.** The graph loads 400 revisions at a time; *Load older revisions* pages back with `beforeSequence`, up to the retention limit.
- **History check.** `verifyArchitectureHistory` (toolbar *Check history*, command *CloudForge: Check Architecture History*) hashes every stored file and canvas. A damaged copy whose bytes still exist in the folder is rewritten. Revisions that still cannot be fully restored get a *Damaged* tag, and a banner says which. The check never changes project files.
- **Fixtures.** `docs/protocol/fixtures/stage17` covers all 11 methods; the checker enforces `touchesCloud: false`, `createsCheckpoint: true`, `.tf`-only writes, limited agent attribution and no secrets or absolute paths.

### 11.9 Backend robustness (8 December 2026, night)

Failure cases reviewed in `service/src/history/store.rs` and fixed:

| Case | Before | Now |
| --- | --- | --- |
| Window crashes holding the lock | Taken over after 60 s by deleting it; two windows could both take it over, and a slow operation could lose its lock | Lock carries a random token; takeover moves the stale lock aside atomically and re-checks it; long operations (restore writes, history check) refresh it; a guard only removes its own lock |
| Another window busy | Reported as "revision no longer available"; the save's revision was dropped | `HISTORY_BUSY`; the desktop retries 3 times (0.5, 1, 1.5 s) |
| Interrupted restore, then a new save in another window | Journal checked before taking the lock (race) | Checked under the lock (record, plan/apply, recover) |
| Journal file damaged | Read as "no journal", so a half-done restore went unnoticed | Moved aside as a damaged record (banner shows it); history continues |
| Checkpoint record damaged during an interrupted restore | Recovery failed forever | Recovery uses the before/after hashes in the journal, falling back to the records |
| Crash mid-write | Staging files left forever; two writers in one process could share a staging name | Unique staging names; leftovers older than an hour are removed on open and during cleanup |
| Retention after a restore | Could prune the checkpoint "Undo this restore" needs | Keeps the head, named snapshots, and the newest 20 restores with their checkpoints |
| Unmarked folder opened by two windows | Could get two history IDs | `paths.json` updated under its own lock |
| Restore error kinds | `RECOVERY_REQUIRED`, `RESTORE_BLOCKED`, `RESTORE_ROLLED_BACK` collapsed to generic errors in the desktop | Passed through with their own messages |

Tests: `a_stale_lock_is_taken_over_and_a_live_one_is_respected`, `a_damaged_journal_is_set_aside_instead_of_blocking_history`, `leftover_staging_files_from_a_crash_are_removed_on_open`, `retention_keeps_the_checkpoint_a_restore_can_be_undone_to`, `an_interrupted_restore_rolls_back_even_when_its_checkpoint_record_is_damaged`; desktop: busy retry, error-kind mapping.

### 11.10 Session step list on the canvas (8 December 2026, night)

Dale asked how canvas moves are tracked. Two layers, on purpose:

- **Steps this session** (Studio History tab, top): a Photoshop-style list of every canvas step since the canvas opened (move, resize, add, rename, style, connect, layout, drawing). Newest first, with the time; the current step is filled, undone steps are dashed and italic. Clicking a row jumps back or forward to the canvas right after that step (`jumpTo` in `historyReducer`, which runs undo/redo so live refresh and rebase rules still apply). A new edit after jumping back drops the undone steps, as Undo does. The list is the existing undo stack (100 steps) with a name and time per step (`History.steps`, `studio/src/stepLabels.ts`); it is not saved and adds no save system.
- **Saved history** (below it, and the Restore Center): revisions of saved files only, per section 11.1.

Why not record every drag as a revision: a revision is a saved file state that can be restored outside the canvas; a drag that was never saved has nothing on disk to restore. Unsaved canvas work is still protected by the backup in 11.7.

Tests: `studio/src/sessionSteps.test.ts` (labels, row order, undo/redo carry names, jumping, branch drop, missing names).

### 11.11 Layout, icon, instructions and more GitLens features (9 December 2026)

- **From Dale's PC build (commit 9767260, folded in):** the new history clock icon, cropped to fill its slot and painted the Canvas tab violet in every state; the Studio History tab and the History Explorer side bar fill the panel height with their buttons pinned at the bottom; a How Restore works guide in both; the History Explorer groups revisions by day (Today, Yesterday, Last 7 days, Older), filters with /, moves with the arrow keys, and has Go to current.
- **Restore Center:** a "How restore works" toolbar button (remembered per panel) and the steps in the empty inspector.
- **GitLens features added:** activity minimap above the graph (revisions per day, restores marked, click a day to jump), and Open File at Revision (`openAt`, read-only document from the history content provider) on every code row and every row of "All files in this revision". Already present: search (/), Shift+click compare, multi-file diff, copy id, keyboard navigation, working-changes row.

### 11.12 Friendlier inspector and plan (10 December 2026)

- The inspector leads with the revision name, a byline (who, when, number) and one plain sentence on what restoring it would do; the current revision says "This is where you are now".
- The actions sit at the top, right under that sentence: Restore… (or Undo this restore on a restore that is current), What changed, Compare with now, Name as snapshot. Technical details (kind, operation, parent, id) are folded under Details.
- Restore… opens the plan directly under the actions, scrolls it into view and focuses the choice. The plan says "Step 1 of 2 … Step 2", the choices read Everything / Code only / Canvas only / Chosen files (the same words as the guide), and the footer says the checkpoint comes first.
- Toolbar fits at 1280 px: Check history is a shield icon, the search box flexes.

### 11.13 Canvas positions after a restore, and session pins (10 December 2026)

Dale reported: after restoring the revision of a template import, resources he had moved since did not move back.

Causes and fixes:
- **The template revision stored the layout from before the template was placed.** The Studio places template resources once the graph has them (up to 30 s later), but the revision was recorded 0.7 s after the files were written. Now a template import waits for the canvas to be quiet for 1.5 s after its layout changes (at most 12 s), and a canvas save waits 1.5 s, so the revision stores the real positions (`canvasSettleMs`, `importWaitMs` in `ChangeRecorder`).
- **A restore merged the old layout over the current one.** Keys the revision did not store (for example no positions yet) kept today's values, so later moves survived. `restoredViewState` now replaces every layout key (positions, frames, drawings, board, graph) and keeps only presentation (theme, zoom, panels).
- **The plan now says so** when a revision has no stored canvas layout: "resources stay where they are on the canvas".

Session pins (Photoshop snapshots; since 27 December they are called snapshots, see 11.19): the step list has "Pin now" and a pin button on every step. A pin keeps that whole canvas; clicking it brings the canvas back as one new step ("Went back to pin: …"), so Ctrl+Z undoes it and nothing is saved until Save. Up to 20 pins, cleared when the canvas closes or another architecture opens. A pin that should outlive the session is a Restore Center snapshot (save first, then Create snapshot).

### 11.14 Layout pass and new capabilities (10 December 2026)

Design pass (no impeccable engine in this environment, so its rules were applied by hand: hierarchy, one control height, no empty chrome, every state covered):
- Fixed: hidden elements (warning banner, activity strip) still took space because `display` rules beat the `hidden` attribute; `[hidden]` now always wins.
- Toolbar is one row at any width: 26 px controls, filter chips scroll instead of wrapping, a divider separates filters from actions.
- Activity strip is labelled ("Activity", first day, Today) with slim 12 px bars.
- The inspector hides empty sections (no "Files 0", "No code change" rows); a revision that changed nothing says so in one line. While a revision loads it says "Loading the files in this revision…".

Capabilities:
- **Compare with…**: a button puts the graph in pick mode (dashed outline and a hint bar; Esc or Cancel leaves). The next click compares the two. Shift+click still works.
- **Restore one file**: every row under Code and All files in this revision has Restore, which opens the plan with Chosen files and only that file ticked.

### 11.15 Canvas steps in the Timeline (10 December 2026)

VS Code's Timeline (Explorer side bar) shows the history of the file in the active editor: VS Code Local History and Git, plus CloudForge revisions for `.tf` files (11.8). When the canvas is focused there is no file, so this fork shows workspace sources instead. CloudForge now adds a second one, **Canvas steps (this session)**: every step and pin of the open canvas, mirrored from the Studio (`sessionSteps` message, at most 120 rows, 300 ms debounce). Clicking a step runs `jumpToStep` (undo/redo); clicking a pin brings the canvas back to it as one step. Nothing is saved. The saved architecture revisions stay next to it under "CloudForge".

### 11.16 Live code editing (10 December 2026)

Dale's live-edit direction (branch `claude/merge-editable-forms-final`, commit 19d938f, not yet merged here): the Auto/Restricted switch goes away; code typed in the Studio updates the canvas after a 300 ms pause and is saved through the auto-save queue; the code editor and forms update together.

How history follows it:
- **Steps:** live code edits to the same resources within 3 s of each other are one step ("Edited code of vnet-hub"), so typing does not flood the step list or the undo stack. A pause or another resource starts a new step; Ctrl+Z goes back to before the typing.
- **Saved history:** live saves already go through the auto-save path (`markAuto`): one revision after 15 s of quiet, at most every 2 minutes.
- **Code editor edits:** arrive as live refreshes (rebase), which keep undo/redo and the step list aligned (11.10); they are saved history when the file is saved.

When 19d938f is merged with #69, `App.tsx` conflicts only around the CodePanel props; keep both sides.

### 11.17 Live code panel folded in, History tab layout (10 December 2026)

- Cherry-picked f4d47b6 and 19d938f from `claude/merge-editable-forms-final` (Auto/Restricted removed, live code-canvas sync). 0b6741e (CF-SDK-002 security) was left out, as Cloud SDK work stays out of #69; the one line of CodePanel that depended on it (`terraformCode(..., liveSchemas)`) uses the current signature.
- Studio History tab: two matching section headers, "This session" (steps, pins, Pin button inline) and "Saved" (count), each with one short line of explanation; the two guides are merged into one "How saving and restoring work".

### 11.18 File History, status bar, user guide (10 December 2026, after #69 merged)

- **Open File History** (GitLens): `cloudforge.restoreCenter.fileHistory` on .tf files in the Explorer, editor tab and editor context menus. Opens the Restore Center for the file's architecture with the search set to the file name (one-time `query` in the `state` message) and selects the newest revision that touched it.
- **History status bar entry** (GitLens shows blame there): bottom left while a canvas is open, "Unsaved", "Adding to history" or "In history" from `historyStatusBar(workingState)`, no service call; click opens the Restore Center.
- **User guide:** [user-guide/restore-center.md](user-guide/restore-center.md), written for people using CloudForge.

### 11.19 Session history on the canvas, more in the Restore Center (27 December 2026)

Dale: the canvas had a session undo list and saved history in one panel, which is confusing. Decision: **the canvas has only this session, the Restore Center has everything saved.**

- **Canvas:** the Studio's own revision list, restore dialog and their messages are gone. The History tab is `studio/src/SessionHistory.tsx`: snapshots with a picture, every step with what it changed (`sessionChanges.ts`), tools at the bottom, and a note that leads to the Restore Center. The one message left is `openRestoreCenter`.
- **What a revision did** (`src/history/revisionDetails.ts`, no vscode import):
  - `describeFileLines`: the changed lines in the inspector (Myers, 400 lines at most, falls back to removed-then-added past 1,500 edits). Values that look like secrets are hidden there: by `isSensitiveProperty`, the default of a variable with such a name, and heredocs. The diff editor still shows the file as it is.
  - `mapCanvasChange`: two canvas documents over each other, matched by address, so an element id that was numbered again still matches itself. Replaces `compareCanvasDocuments`.
  - `storedBlocks`: everything declared in a revision and whether it is the same now.
  - `resourceTrail`: the revisions that touched one resource, followed back through renames. It covers the loaded pages.
  - The page asks for these 150 ms after a revision is selected, so stepping through the graph with the keyboard asks for nothing.
- **Restore one block:** `planPutBlock` in `bringBack.ts`. It replaces the block in the file it is in now, or adds it back with its place on the canvas. It shares confirmation, freshness check and writing with Bring back (`writeBlocks` in the panel). There is no button for a renamed block, because the old name would come back beside the new one.
- **Save a copy:** writes the files of a revision to a new folder in a place the person picks. Never overwrites.
- **Graph:** filters for who and when, steps through one kind of change, folded runs of layout changes, detailed rows, a strip of the whole history in place of the scroll bar, and the details on the right, below or hidden.
- **Clean up** (prune): `planHistoryCleanup` and `applyHistoryCleanup` in the service. The window shows what would go before anything goes. A removed revision is taken out of the chain, and the one after it gets the one before it as parent, with its changes worked out again. The retention limit (`prune`) now does the same.
- **Parents that are gone:** histories trimmed by older versions have revisions whose parent is missing. `withKnownParents` points them to the nearest older revision, so "Go to before this change" leads somewhere.

Where the ideas come from: keep-the-last-per-day and the dry run from [restic forget](https://restic.readthedocs.io/en/stable/060_forget.html), restoring one piece from [JetBrains Local History](https://www.jetbrains.com/help/rust/local-history.html), and graph exploration from the [GitKraken commit graph](https://gitkraken.com/features/commit-graph).

Not done: a clean-up over all architectures of a project at once, a schedule for clean-ups, and restoring a single argument of a block.

### 11.20 The side bar shows the details, layout changes say what they did, a new architecture from a revision (27 December 2026)

Dale's side bar listed 266 revisions, and almost all of them said only "Changed the canvas layout".

- **Why there were so many:** the canvas document in history also holds how the canvas is looked at (`graph` lens and layout, `collapsedGroups`, `hiddenLayers`) and bookkeeping (`addresses`, `layoutOrigin`). Any difference made a revision.
- **Now:** `describeLayoutChange` (`revisionDetails.ts`) puts the difference into words and says whether the design changed. `ChangeRecorder` keeps the canvas it sent last (`recorded`). When only the view differs, it sends that one again for a layout or outside change, so the service sees nothing new. The next real change stores the view. Places in the Technical Graph and its pins do count as design.
- **Changes already in history:** `RevisionService.describeLayouts` reads the canvases of changes that only have the service's own words, 40 at a time, and `history()` puts the words in. Nothing stored is rewritten. The words last until the window closes.
- **Side bar** (`historyExplorerPage.ts`, pure and tested; `historyExplorer.ts` is the vscode part): a row opens under itself. The card has the canvas as a drawing, files with line counts, changed settings, and how the design differs now. The canvas and the comparison are read when the row opens. The buttons call the same functions as the graph. Runs of three or more layout changes fold, and there are filters. The page is drawn again after every save, so what is open, the filter and the scroll place are kept in the webview state.
- **New architecture from this…** (`newArchitecture.ts`, `newArchitectureFrom` in the panel, `createArchitectureFromRevision` in the project controller): a separate folder in the same project with the files and canvas of a revision. `backend` and `cloud` settings are left out, because two architectures on one Terraform state would change and destroy each other's resources. Local modules are not in history, so the message names the ones to copy.
- **Not a second Git:** history stays one line (decision 2). Trying something beside the design is a new architecture. Real branches, merges and sharing are Git's.

`importArchitectureFiles` answered with only the new architecture, while the desktop expects the whole project, so adding a Terraform ZIP archive ended in a service error after the folder was made. It now answers like `createArchitecture`, with `createdArchitectureId`. The new action needs that service.

Not done: putting an edited copy back over the original in one step.
