# The project file

Every CloudForge project has one file that opens all of it: `<project name>.cfproject`, in the project folder. Double-click it in Windows and CloudForge opens the project the way you left it.

## What comes back

- The canvas of every architecture you had open, and where everything sits on it.
- Your open Terraform files, documents and CloudForge pages, in the same split.
- The side bars and the panel, with their sizes.

Deployment Studio and the Restore Center open from their own buttons, because they need a fresh look at your cloud or history.

If the project uses Git repositories that are not on this computer, CloudForge lists them and **Get Them** opens or downloads them. Missing providers are offered by **Get Ready**, as before.

## Saving

CloudForge makes the file the first time you open the project, and keeps it up to date as you work. **Save Project File** in the Projects view menu (`...`) saves it right away.

A project kept in Git is different: tabs and side bars are written only when you choose **Save Project File**, so moving a tab is never a change to share. Someone who opens the project for the first time gets the saved layout. After that, they keep their own.

**Restore Saved Layout** brings back the layout in the file. It closes nothing.

To turn off saving as you work, clear `cloudforge.projectFile.autoSave` in the settings.

## Moving a project

| What you have | What happens |
| --- | --- |
| The whole project folder, copied to another computer | Double-click the file: the project opens with its layout. |
| Only the file, on a computer that has the project | The project opens from its own folder. A copy on the desktop works as a shortcut. |
| Only the file, on a computer without the project | CloudForge offers to download the project if it is shared, or asks for its folder. |

The file holds names and the layout. It has no Terraform, values or passwords, and no paths outside the project folder. To send a whole project as one file, use **Export > Project bundle** on the canvas.
