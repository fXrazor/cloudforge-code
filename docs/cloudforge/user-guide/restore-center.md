# Saving, history and restore in CloudForge

This guide explains how CloudForge keeps your work safe and how to go back to an earlier version of an architecture. It is written for people who use CloudForge, not for developers. The technical design is in [../restore-center.md](../restore-center.md).

## The short version

- **Save keeps your work.** Until you save, edits live only in the open canvas or editor. CloudForge backs up unsaved canvas edits on this computer in case it closes, but they are not history yet.
- **Every save becomes history.** A few seconds after you save, CloudForge adds a revision to the architecture's history. Quick saves in a row are grouped into one revision.
- **Restore brings back saved files and canvas layout.** It shows you a plan first, saves a checkpoint of where you are now, and can be undone.
- **Restore never touches the cloud.** It never runs Terraform plan, apply or destroy, never changes Terraform state, and never changes another architecture.

## Where to find history

| Where | What it shows | Use it to |
| --- | --- | --- |
| **History** tab in the canvas side panel | *This session*: every canvas step since you opened the canvas, and your pins. *Saved*: the saved revisions. | Step back through canvas edits, pin a moment, glance at recent saves. |
| **Restore Center** (clock icon in the activity bar, or Ctrl+Alt+H / Cmd+Alt+H) | The full revision graph for one architecture, with an inspector on the right. | Find a revision, see what changed, compare, restore. |
| **History Explorer** (side bar under the clock icon) | Revisions grouped by day: Today, Yesterday, Last 7 days, Older. | Quick look and quick jump into the Restore Center. |
| **Timeline** (bottom of the Explorer side bar) | For a `.tf` file: the revisions that changed it. With the canvas focused: *Canvas steps (this session)* and the architecture's revisions. | Open a file's changes, or jump to a canvas step without opening the History tab. |
| **Status bar** (bottom left, clock icon) | *Unsaved*, *Adding to history* or *In history* for the open architecture. | See at a glance whether your work is safe. Click it to open the Restore Center. |

## Two kinds of history

CloudForge keeps two separate lists on purpose.

### This session (canvas steps)

Like the History panel in Photoshop. Every canvas action (move, resize, add, rename, style, connect, layout, drawing, code typed in the code panel) is a step with a name and time.

- **Click a step** to go back to the canvas right after it. Click a later step to go forward again.
- If you go back and then make a new edit, the later steps are dropped, the same as Undo.
- Typing code for the same resource within three seconds counts as one step ("Edited code of vnet-hub"), so typing does not flood the list.
- **Pin now** (or the pin button on any step) keeps that whole canvas as a pin. Clicking a pin brings the canvas back as one new step, so Ctrl+Z undoes it. You can keep up to 20 pins.
- Steps and pins last until the canvas closes or you open another architecture. They are not saved. To keep a moment for good, save and then create a snapshot (see below).

### Saved (revisions)

A revision is a saved state of the architecture: its Terraform files and its canvas layout (positions, frames, drawings). Revisions are stored inside the project folder, so they travel with it, and they survive closing CloudForge.

- **Automatic:** saving adds a revision. Auto-save is grouped: one revision after 15 seconds of quiet, at most one every 2 minutes.
- **Checkpoint:** made automatically before every restore, so you can always go back.
- **Snapshot:** a revision you name yourself, for example "Before splitting the hub". Use *Create snapshot* in the Restore Center or History Explorer, or *Name as snapshot* on any revision.
- **Restore:** a revision made by a restore, linked to the revision it brought back.
- **Layout only:** a revision where only the canvas layout changed. You can hide these with the *Hide layout-only* filter.

Discarded edits never become revisions, and history never saves a file for you.

## Is my work safe right now?

Look at the status bar entry or the top of the Restore Center:

| You see | What it means | What to do |
| --- | --- | --- |
| **Unsaved** (amber dot) | Canvas edits or editor text are not saved. | Save (Ctrl+S, or Save in the canvas). |
| **Adding to history** | Saved. History is grouping your latest save. | Nothing. Wait a moment. |
| **1 saved file is not in a revision yet** | Saved, but history has not caught up (for example a file changed outside CloudForge). | Click *Add to history now*. |
| **In history** / **Everything is in history** | Saved and recorded. | Nothing. |

If CloudForge or the computer closes with unsaved canvas edits, the next time you open that canvas a notification offers **Review and save** or **Discard**. Review shows the normal save preview, merged with any changes made to the files since, so nothing you wrote by hand is overwritten.

## Using the Restore Center

### Find a revision

- **Graph:** newest at the top. A diamond is a snapshot, a square is a checkpoint, a small hollow dot is layout only, a ring is where you are now, and a dashed line joins a restore to the revision it brought back.
- **Search** (press `/`): matches revision names, descriptions, file names and resource addresses.
- **Filters:** *Canvas*, *Resource*, *Code* and *Files* show revisions that changed that part; *Snapshots* shows only named snapshots and checkpoints; *Hide layout-only* hides revisions that only moved things on the canvas.
- **Activity strip** above the graph: saves per day, restores marked. Click a day to jump to it.
- **File History:** right-click a `.tf` file (in the Explorer, on its editor tab or in the editor) and choose **Open File History**. The Restore Center opens with only the revisions that changed that file.
- **Keyboard:** arrow keys, Page Up/Down, Home and End move through revisions; Enter moves to the inspector.

### See what a revision did

Select a revision. The inspector shows its name, who or what made it and when, and one sentence on what restoring it would do.

- **What changed** opens every file it changed in one multi-file diff.
- **Compare with now** shows the differences between that revision and your current files and canvas.
- **Compare with…** lets you click any second revision to compare the two. Shift+click in the graph does the same. Press Esc to cancel.
- Each file row has **Open** (the file as it was, read-only) and **Restore** (just that file).
- **Details** (folded) holds the technical facts: kind, operation, parent and id.

### Restore

A revision is the design **right after** its change. "Deleted 2 resources" is the design with them already gone. So first choose where to go:

- **Bring back what was deleted** (only on a change that deleted something): puts those blocks back at the end of their files, in their old place on the canvas, and keeps every other edit.
- **Go to before this change:** undoes this change and everything after it.
- **Go to just after this change:** keeps this change and undoes everything after it.

Later changes stay in the list, so you can go forward again. Edits saved together with a delete are in the same revision; use *Bring back what was deleted* to keep them. Then:

1. Select the change and click one of the two **Go to** choices.
2. **Step 1 of 2: choose what to bring back.**
   - *Everything*: Terraform files and canvas layout.
   - *Code only*: the Terraform files; the canvas stays as it is.
   - *Canvas only*: positions, frames and drawings; the files stay as they are.
   - *Chosen files*: tick the files you want.
3. **Step 2: check the plan.** It lists each file that will be written, added or removed, and the resources that change as a result. If the revision has no saved canvas layout, the plan says resources stay where they are.
4. Click **Restore**. CloudForge first saves a checkpoint of where you are now, then writes the files and layout.

To restore a single file quickly, use **Restore** on that file's row. The plan opens with only that file chosen.

### Undo a restore

Select the restore revision at the top and click **Undo this restore**. It returns everything to the checkpoint made just before. You can also restore the checkpoint like any other revision.

### If a restore is interrupted

CloudForge writes a journal before it changes anything. If it stops part way (power cut, crash), the Restore Center shows a banner next time ("A restore was interrupted") with **Roll back** and **Finish restore**. Choose one; your files are never left half changed.

### Check history

The shield button in the toolbar checks the stored history for damage and repairs what it can from the files in the project. It reports what it found. Damaged revisions are marked in the graph and cannot be restored.

## What restore will never do

- Run Terraform plan, apply or destroy, or deploy anything.
- Change Terraform state, provider caches or anything in your cloud accounts.
- Change a different architecture.
- Store credentials, keys, tokens or your prompts in history.
- Overwrite your work without a plan you have seen and a checkpoint to come back to.

To change real infrastructure after a restore, use the separate Plan and Deploy steps, which always ask you first.

## Questions

**I moved resources, restored an older revision and they did not move back.**
The older revision may have been recorded before the canvas had a layout. The plan says so ("resources stay where they are"). Revisions recorded now wait for the canvas to settle, so they keep the real positions.

**Does a pin survive closing CloudForge?**
No. Pins and steps are for this session. Save and then create a snapshot to keep a moment for good.

**Is history the same as Git?**
No. History is local to the project and needs no Git. Git commit and push stay separate and only happen when you ask for them.

**How much history is kept?**
Up to `cloudforge.history.maxRevisions` revisions per architecture (500 by default). When older revisions are trimmed, named snapshots, the 20 newest restores and their checkpoints are kept. Turn off `cloudforge.history.recordLayoutChanges` if you do not want layout-only revisions.
