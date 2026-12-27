# Deleted projects

## A recent project that is not found

In **File > Open Recent > More**, a project whose folder is gone says **Not found**. It was deleted or moved, or its drive is not connected. Choose it for:

- **Locate**: show where the project is now.
- **Recover from History**: make it again from what CloudForge kept.
- **Remove from List**: only the entry goes, no files.

With two or more, the button beside "folders & workspaces" removes all that were not found.

## Recover a deleted project

First look in the Windows Recycle Bin, or in the recycle bin of your cloud drive. Restoring the folder there brings everything back.

If it is not there:

1. Run **Recover a Deleted Project** from the Command Palette (Ctrl+Shift+P).
2. Choose the project, and which architectures you want.
3. Give it a name and choose where it goes. It gets a new folder and never replaces a project you have.

| Comes back | Does not come back |
|---|---|
| Terraform files, as last recorded | Terraform state |
| The canvas | Variable values and saved secrets |
| The history in the Restore Center | Modules in subfolders, and documents |

**Is something of it still running in the cloud?** CloudForge no longer knows about it. [Import it](import-from-the-cloud.md) before you deploy, or it can be created a second time.

A project that you deleted permanently in CloudForge has no history left and cannot be recovered. History is only on the computer where you worked.
