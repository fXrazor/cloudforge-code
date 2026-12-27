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
| **History** tab in the canvas side panel | This session only: every canvas step since you opened the canvas, what each one changed, and your snapshots. | Step back through canvas edits, keep a moment, see what a step changed. |
| **Restore Center** (clock icon in the activity bar, or Ctrl+Alt+H / Cmd+Alt+H) | The full revision graph for one architecture, with the details of the selected one. | Find a revision, see what changed, compare, restore, clean up. |
| **History Explorer** (side bar under the clock icon) | Your design now, snapshots, checkpoints, restores and all revisions by day. Click one to see its canvas, files, resources and what differs from now. | Look something up, go back, or start a new architecture from it, without leaving the canvas. |
| **Timeline** (bottom of the Explorer side bar) | For a `.tf` file: the revisions that changed it. With the canvas focused: *Canvas steps (this session)* and the architecture's revisions. | Open a file's changes, or jump to a canvas step without opening the History tab. |
| **Status bar** (bottom left, clock icon) | *Unsaved*, *Adding to history* or *In history* for the open architecture. | See at a glance whether your work is safe. Click it to open the Restore Center. |

## Two kinds of history

CloudForge keeps two separate lists on purpose.

### This session (canvas steps)

Like the History panel in Photoshop. Every canvas action (move, resize, add, rename, style, connect, layout, drawing, code typed in the code panel) is a step with a name and time.

- **Click a step** to go back to the canvas right after it. Click a later step to go forward again.
- If you go back and then make a new edit, the later steps are dropped, the same as Undo.
- Typing code for the same resource within three seconds counts as one step ("Edited code of vnet-hub"), so typing does not flood the list.
- Select a step to see what it added, moved, changed or removed, with the values before and after.
- **New snapshot** (the camera) keeps the whole canvas with a picture. Clicking a snapshot brings the canvas back as one new step, so Ctrl+Z undoes it. You can keep up to 20.
- **Take back** undoes from the selected step on, and **Clear** empties the list without changing the canvas.
- Steps and snapshots last until the canvas closes or you open another architecture. They are not saved. To keep a moment for good, save and then create a snapshot in the Restore Center (see below).

### Saved (revisions)

A revision is a saved state of the architecture: its Terraform files and its canvas layout (positions, frames, drawings). Revisions are stored in CloudForge's own data on this computer, not in the project folder. They survive closing CloudForge, but they do not go along when you share the project through Git, copy its folder or send a protected package. What goes along then is the design as it is now, with its canvas layout.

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
- **Made by and period:** the two lists above the graph show only your changes, only those of AI, imports, restores or edits outside CloudForge, and only the last days.
- **Step through one kind:** choose Snapshots, Restores, AI changes, Deletes, Imports or Days and use the arrows (or `[` and `]`). *Current* (or `c`) goes back to where you are now.
- **History of one resource:** *History* beside a resource shows only the changes to it, also from before it was renamed. Click the purple label above the graph to see everything again.
- **Fold layout changes:** three or more layout changes in a row take one line. Click it to open them.
- **Detailed rows** name the files and resources of each change. The strip at the right edge shows the whole history: click or drag to go there.
- **Right, Below, Hide details** choose where the details are, so the graph can have the whole window.
- **Keyboard:** arrow keys, Page Up/Down, Home and End move through revisions; Enter moves to the inspector.

### In the side bar

Click a snapshot, checkpoint, restore or revision. Its details open under it: a drawing of the canvas, the files with their added and removed lines, changed settings with the old and new value, and what differs from your design now. The buttons go back to it, compare it, open it in the graph, start a new architecture from it, name it, save a copy or remove it. Click a file to see its lines side by side.

- Double-click a row to open it in the graph.
- **Edits, AI, Snapshots, Restores, Layout** show one kind of change. The search box finds names, files and resources.
- A layout change says what it did, such as "Moved 3 resources". Changing only how the canvas is shown, such as a folded group, a hidden layer or another view of the Technical Graph, makes no revision.
- Click a resource under *Recently modified resources* to see every change to it in the graph.

### See what a revision did

Select a revision. The inspector shows its name, who or what made it and when, and one sentence on what restoring it would do.

- **What changed** opens every file it changed in one multi-file diff.
- **Compare with now** shows the differences between that revision and your current files and canvas.
- **Compare with…** lets you click any second revision to compare the two. Shift+click in the graph does the same. Press Esc to cancel.
- **Changed files** lists the changed lines right there. Values that look like passwords or keys are hidden. Click the file name for the diff editor. Each file also has **Open** (the file as it was, read-only) and **Restore** (just that file).
- **Changed resources** lists every value before and after. **Undo** puts one resource back to how it was before this change, **Restore** uses the version of this revision, **Bring back** returns a deleted one. Every other edit stays.
- **Canvas** draws what moved, what is new and what is gone. *Since then* compares that canvas with the one of now.
- **Everything in this revision** lists all resources, variables, outputs and modules stored in it, says which differ from now, and restores a single one.
- **New architecture from this…** makes a separate architecture in the same project from the files and canvas of the revision. See *Try something beside your design* below.
- **Save a copy…** writes the Terraform files of the revision to a folder you choose. Your design stays as it is.
- **Revision information** (folded) holds the technical facts: kind, operation, parent and id.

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

### Snapshots, trying things and Git

**Going back to a snapshot makes it your design again.** Edit on from there and that is your main design. What you had is the checkpoint above it, and everything stays in history.

**Try something beside your design:** choose **New architecture from this…** on a snapshot or any other revision, in the side bar or in the graph, and give it a name. You get a second architecture in the same project with those files and that canvas. The original stays as it is.

- The new one has its own history, and nothing is deployed for it. Set its variables again, because values and `.tfvars` files are not part of history.
- Its resources still have the same names in Azure, AWS or Google. Change them before you deploy both, or the cloud refuses the second.
- A setting that says where Terraform keeps its state (`backend` or `cloud`) is left out, so the two can never change each other's resources.
- Local modules, such as `./modules/network`, are not in history. CloudForge names the ones to copy.

**Which one is the main one?** The one you deploy from. If the original is already deployed and you want the new design there, go back to the snapshot in the original and make the edits there. Deploying the copy builds a second set of resources.

**When to use Git:** for real branches, merging the work of two people, reviews, and a copy that is not on this computer. History in CloudForge is for going back and comparing on this computer. They work side by side.

### Undo a restore

Select the restore revision at the top and click **Undo this restore**. It returns everything to the checkpoint made just before. You can also restore the checkpoint like any other revision.

### If a restore is interrupted

CloudForge writes a journal before it changes anything. If it stops part way (power cut, crash), the Restore Center shows a banner next time ("A restore was interrupted") with **Roll back** and **Finish restore**. Choose one; your files are never left half changed.

### Check history

The shield button in the toolbar checks the stored history for damage and repairs what it can from the files in the project. It reports what it found. Damaged revisions are marked in the graph and cannot be restored.

### Clean up history

**Clean up history…** is at the bottom of the graph and in the side bar under *History retention*.

1. Choose what may go: layout-only changes, safety copies, all but the last of each day, or everything that may go. Choose how old it must be.
2. Read what it says: how many revisions go, from when, the space it frees, and what stays.
3. Click **Remove**. This cannot be undone.

Named snapshots and the current revision always stay, and so do your newest 20 restores with their safety copies. Name a revision as a snapshot if you want to be sure of it. To take out only one, select it and choose **Remove…**. A clean-up never changes your design, its files or anything deployed.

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

**Does a snapshot in the History tab survive closing CloudForge?**
No. That tab is for this session. Save and then create a snapshot to keep a moment for good.

**Is history the same as Git?**
No. History is local to the project and needs no Git. Git commit and push stay separate and only happen when you ask for them.

**How much history is kept?**
Up to `cloudforge.history.maxRevisions` revisions per architecture (500 by default). When older revisions are trimmed, named snapshots, the 20 newest restores and their checkpoints are kept. You can remove more yourself with *Clean up history…*. Turn off `cloudforge.history.recordLayoutChanges` if you do not want layout-only revisions.
