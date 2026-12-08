# Spec: Forge History — V1

## Objective

The open architecture has its own history in the existing Timeline. Small saves stay as separate steps. A later Rust stage records a large change, such as a template import, as one step on the same service. Restoring a step never runs Terraform and never changes another architecture.

## Decision

One CloudForge window already runs one Rust sidecar (`startWindow` in `cloudForgeServiceChannel.ts`). A second window, with another project, already runs another sidecar. History does not need another process, another machine service, or Entra resources.

The Timeline follows the active architecture id. Switching architecture replaces the list. Two architectures in one project do not share a history view.

## What V1 uses

Stage 16 on the existing sidecar is the store:

- `listRecoverySnapshots` for the open `workspaceId` and `architectureId`
- `previewRestoreSnapshot` then `applyRestoreSnapshot`
- Copies live under the service data directory, outside the project
- Each copy is the file from before a guarded `.tf` save, or from before a code-editor save (`snapshotBeforeEditorSave`)
- A restore snapshots the current file first, so the restore itself can be restored back
- File contents never cross the protocol

## Workflow

One architecture, one Timeline. The top row is where you are now.

- Click a step to undo that step. Other steps stay. A template add is one step.
- The new "Reverted to …" row puts that step back.
- Ctrl+Z is for edits you have not saved. After you undo a saved step, Ctrl+Z starts from the restored files.
- If files change while you are working, the canvas updates itself and keeps those unsaved edits. Do the action again.
- Editing a Terraform file shows on the canvas. It stays unsaved until that file is saved.

A step is one saved file, or one larger save such as a template or several files. The detail reads `+4` or `~3`. File copies come from Stage 16. Files a revert removes are kept under the extension's storage so that revert can be undone. A restore never runs Terraform.

The activity bar Restore view lists every architecture in the project as its own graph, with the open one first. Its activity-bar icon is `resources/history/restore-mark.svg` on the `cloudforge-restore` container. Each architecture is a lane plus a side inspector for the selected step. The canvas History tab stays one column. This stays on the existing view and does not add a service. The list is the built-in Timeline. Each open architecture has its own graph. Clicking a Terraform file inside that architecture narrows the graph to that file. Switching back to another file, or to a file in another architecture, switches the graph. Undo of a step in an architecture that is not open asks you to open that architecture. The inspector History tab draws the selected graph as one line, newest at the top, with the time of each step. Unsaved editor text is one open dot above that line, and only when it is in the file or architecture on screen. Saving the editor removes the open dot and adds a step, the same as a canvas save (see `SPEC-restore-lifecycle.md`). A syntax error or a failed live sync is a warning on that dot, not a new step. Ctrl+Z does not add a dot. Pin Workspace Timeline shows the open architecture. A file Timeline shows that file only when it is inside `architectures/<open architecture>/`.

## Commands

```
node --experimental-strip-types --test extensions/cloudforge/test/forgeHistory.test.ts
npx tsc -p extensions/cloudforge/tsconfig.json --noEmit
```

## Boundaries

- Always: scope every restore to the open architecture. A list may read any architecture in the open project, never another project. Keep secrets and Terraform state out of history. Confirm before a restore.
- Ask first: a new protocol method, a second service process, or a change to Stage 16 snapshot bytes.
- Never: run Terraform or change cloud resources as part of a restore. Mix two architectures in one Timeline. Return snapshot contents or absolute paths over the protocol.

## Success Criteria

- With architecture A open, the Timeline lists only A's Stage 16 snapshots.
- A file in architecture B does not show A's snapshots, including when the file name matches.
- Restore still goes through preview and apply, and the current file is kept as a new snapshot.
- No additional `cloudforge-service.exe` is started for history.

## Out of Scope (Deferred)

- Stage 17 architecture transactions: one id for a template import, directory reorganisation, or generated Terraform batch, restored as one step. Same sidecar, same architecture key. Not in V1 because Stage 16 is one file per snapshot.
- Agent lanes and branches. The inspector line is one column for the open architecture.
- Canvas positions that are not in the saved Terraform.

## Open Questions

None for V1. Stage 17 starts only after this Timeline is in use.
