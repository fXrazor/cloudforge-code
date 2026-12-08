# Spec: Restore Center — Save Lifecycle, Persistence and History

## Objective

Saving is the only way history grows. A user never saves twice and never makes a history entry by hand. The Restore Center tells unsaved work, saved files and recorded steps apart, survives every close and restart, and rebuilds each architecture's graph from what is already on disk.

This builds on `SPEC-forge-history.md` (Stage 16 store, Timeline, Restore view) and on the in-flight save guard. It adds no save system, no history engine and no store.

## Vocabulary

| Word | Meaning | Who owns it |
| --- | --- | --- |
| Unsaved | Edits in an editor buffer or on the canvas that are not on disk. Not history. | VS Code text model / Studio webview |
| Save | Writing those edits to the `.tf` files. Manual (Ctrl+S, Save All, the canvas Save) or Auto Save (after delay, on focus change). | VS Code save participants / guarded canvas save (`applyDraftSave`, `applyFocusedSaveBatch`) |
| Snapshot | Stage 16 copy of a file's bytes from just before a save or a restore overwrote it. | Rust service, `recovery.rs` |
| Step | One row in the graph: one save, or one grouped save (template, Save All, several files). Built from snapshots plus the grouped-operation record. | Extension, `history/steps.ts` |
| Restore (Undo a step) | Put one step's files back through preview and apply. Snapshots the current files first, so a restore is itself a step. Never runs Terraform. | `cloudforge.history.jumpToStep` → Stage 16 |
| Undo/Redo (Ctrl+Z) | Unsaved edit history inside one editor or the canvas. Never a step. After a restore it starts from the restored files. | VS Code / Studio |
| Hot exit backup | VS Code's copy of an unsaved editor buffer so it survives a window close or crash. Not history. | VS Code working copy backup service |

## Save → history flow

1. **Canvas save.** The Studio posts `saveActivity {active:true}`. The guarded save in the service snapshots each file it replaces, then writes. The extension records one grouped operation (snapshot ids + created files) in `cloudforge.historyOperations`, fires `ForgeHistory.onDidChange`, and the Restore Center redraws. `saveActivity {active:false}` ends the in-flight state. Undo and deploy wait while a save is in flight.
2. **Editor save.** `workspace.onWillSaveTextDocument` sees a dirty `.tf` directly in `architectures/<name>/` and calls `snapshotBeforeEditorSave` before VS Code writes. The service copies the file on disk (the last saved bytes) into Stage 16, then VS Code writes the new text. The step is an "edit" step built from that snapshot; no operation record is needed.
   - Manual save: always its own step, unless the file on disk is identical to its newest copy.
   - Auto Save: merges into the file's newest step while that step is younger than five minutes (`EDITOR_AUTO_SAVE_MERGE_MS`, service maximum one hour). So the step holds the bytes from before the burst, like VS Code's local history merge window.
   - The wait is capped at 1.5 s. A slow service, an older service without the method, or an error never blocks or fails the save; the Restore Center shows **History paused** with the reason.
   - A new file has nothing to copy. Its first save records no step (the step for a created file comes from a canvas or template save).
3. **Discard.** Reverting or closing without saving writes nothing, so nothing is snapshotted. Discarded edits never become steps.

## Persistence model and ownership

| Data | Where | Owner | Survives |
| --- | --- | --- | --- |
| Terraform files | project folder | user / guarded saves | everything |
| Snapshot bytes + names | `%LOCALAPPDATA%\CloudForge\service\recovery\<sha256(architecture path)>` | Rust `recovery.rs` | close, restart, crash; capped at 200 per architecture |
| Grouped operations | workspaceState `cloudforge.historyOperations`; 80 per architecture, 400 in all | extension `history/view.ts` | close, restart |
| Files a revert removed | globalStorage `history-trash/<id>` + workspaceState `cloudforge.historyTrash.<id>` | extension | close, restart |
| Unsaved editor text | VS Code hot exit backups | workbench | close, crash |
| Unsaved canvas edits | Studio webview memory only | Studio | **nothing** (see Limitations) |
| Restore Center selection | webview `setState` picks | Restore webview | view hide/show, reload |
| Canvas view state | workspaceState `cloudforge.canvasViewStates` | canvas panel | close, restart |

There is one copy of each thing. The graph itself is never stored.

## Graph reconstruction

On every render the Restore Center asks, for each architecture in the open project:

1. `listRecoverySnapshots {workspaceId, architectureId}` → newest-first snapshots with sha256 (any architecture in the project; another project is refused).
2. `ForgeHistory.rowsFor(...)` joins those with the grouped operations of that architecture into steps.
3. For the open architecture only, the working copy row (dirty `.tf` editors, unsaved canvas) and one save word.

Nothing else is read. Closing and reopening anything, a service restart or a crash rebuilds the same graph.

## UI states

One word per open architecture, in the section header:

| Word | When | Tip |
| --- | --- | --- |
| Saved | nothing unsaved, no save in flight | every edit is on disk; each save below is a step |
| Unsaved | a dirty `.tf` editor or unsaved canvas edits | not on disk, not in history; saving keeps a step |
| Saving… | a canvas save is in flight | Undo waits |
| History paused | the last editor-save copy failed | saves still write files but are not kept as steps |

Diffs reuse VS Code's own editors and write nothing:

- **Open Changes** on a step opens the multi-file changes editor (`vscode.changes`): each file as it was before the step (left; empty for a file the step added) against what the step left behind (right; the next kept copy of that file, or the file on disk when no later save touched it).
- A file on a step opens one diff, that saved copy against the current file.
- A file on the Working copy row opens Compare with Saved: unsaved edits against the file on disk.

The dotted **Working copy** row is unsaved work. **You are here** (HEAD) is the files on disk. Neither is a restore point. A selected step shows its time, files and Undo. A step is never shown as "unsaved", and "Saved" never means a step was added.

The graph follows a commit-graph layout: 24 px rows, a 2 px lane at 0.78 opacity, 10 px dots (filled for HEAD, dotted ring for the working copy) that grow on hover, a HEAD ref pill with an inset outline that fills on hover or selection, list hover/selection tokens, an inset focus outline, and one lane colour per architecture from the theme's chart colours.

## Lifecycle matrix

| Event | Files | Steps | Unsaved work |
| --- | --- | --- | --- |
| Close a `.tf` editor | as saved | kept | VS Code asks to save; Don't Save discards, no step |
| Close the canvas | as saved | kept | unsaved canvas edits are lost (no prompt yet) |
| Close or hide the Restore Center | — | kept; redrawn on show | — |
| Switch architecture | — | each architecture keeps its own | editors keep theirs; canvas tab keeps its own until closed |
| Switch project / window | — | per project; not mixed | hot exit for editors |
| Close and reopen CloudForge | — | rebuilt from disk + workspaceState | hot exit restores editors |
| Rust service restart | — | snapshots on disk; graph rebuilds on next render | — |
| Crash | — | as of the last save | editors from hot exit; canvas lost |
| External modification | changed on disk | no step (nothing guarded the write) | canvas refreshes, keeps its unsaved edits |
| Rename an architecture | folder renamed | snapshots move to the new key | — |
| Restore a step | files replaced | the current files are snapshotted first, so the restore is a step | blocked while unsaved or saving |

Closing never deletes history. The only removals are the caps (oldest first).

## Boundaries

- Always: snapshot before overwriting a `.tf` file; never block or fail a save because history failed; keep two architectures and two projects apart.
- Ask first: a second store, a journal for canvas drafts, moving grouped operations into the service.
- Never: a second save path, a manual "record" action, a step for discarded edits, file contents over the protocol.

## Limitations and follow-ups

1. **Canvas drafts are not backed up.** Closing the canvas or a crash loses unsaved canvas edits. Follow-up: back the Studio draft with the workbench working-copy backup service (as hot exit does for editors) and prompt on close.
2. **Grouped operations live in workspaceState.** Opening the same project from another folder or machine shows snapshots as single-file steps. Follow-up: move operations into the Stage 16 store.
3. **Rename gives snapshots new ids.** Grouped operations that pointed at old ids fall back to single-file steps.
4. **Moving the project folder** while it is closed does not move recovery copies (the key is the path).
5. **External edits are not recorded.** Only CloudForge-guarded writes and editor saves snapshot.
6. **First save of a brand-new file** records no step from the editor.
7. **Trash records** in workspaceState are not pruned with their operations.

## Success criteria

- Ctrl+S, Save All and Auto Save of a `.tf` in an architecture each add a step without a second action; repeated auto-saves inside five minutes are one step.
- Closing the editor, canvas or Restore Center, or restarting, keeps every step.
- Discarding unsaved edits adds nothing.
- Every architecture in the project loads its graph, not just the open one.
- The header word matches the true state; failures are visible and never block a save.

## Commands

```
node --experimental-strip-types --test extensions/cloudforge/test/forgeHistory.test.ts extensions/cloudforge/test/restoreCenter.test.ts
npx tsc -p extensions/cloudforge/tsconfig.json --noEmit
cargo test --lib draft_save recovery::   # CloudForge-Backend/service
```
