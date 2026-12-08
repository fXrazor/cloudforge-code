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

- The Studio History tab shows Stage 17 revisions (Restore… opens the plan). The VS Code Timeline still uses ForgeHistory/Stage 16; moving it is a follow-up.
- AI changes take a checkpoint before the proposal is applied and record one attributed revision; per-step AI history is not shown.
- No Stage 17 protocol fixtures yet.
- GitLens source at `z:\gitlens-vscode` was not inspected from the cloud; the graph follows GitLens's public look.
- Windows `cargo test --locked` and the installed Workbench have not run yet.
