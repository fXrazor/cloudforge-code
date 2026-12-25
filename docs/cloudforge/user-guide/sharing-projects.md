# Sharing projects and architectures

This guide explains how to share a CloudForge project through GitHub or any Git host, and how to open one that was shared with you.

## Share a project

1. Open the project and choose **Share Project** at the top of the Projects view.
2. Choose where to share it. On GitHub, sign in and CloudForge makes the repository, private unless you choose Public. For GitLab, Azure DevOps, Bitbucket or another Git server, make an empty repository there and paste its address.
3. Check what will be shared. Lines that look like passwords or keys are listed with a link to each one.
4. Choose **Share project**, then send people the invite text.

The Terraform and the diagram layout are both shared. The layout is in `.cloudforge/canvas.json` inside each architecture.

These files stay on your computer: Terraform state, `.tfvars` files, plan files, `.env` files, keys and certificates, and downloaded providers.

To send a project with its secrets, use a [protected package](protected-package.md).

## Share one architecture

Right-click the architecture in the Projects view and choose **Share Architecture on GitHub**. It gets its own repository. Do it again later to update it. For other Git hosts, share the whole project.

## Open a shared project

Choose **Open from GitHub or Git** in the Projects view. Pick one of your GitHub repositories or paste any Git address, then choose a folder.

## Day to day

| Button | What it does |
| --- | --- |
| **Share version** | Saves your changes as a version and sends it. |
| **Get latest** | Brings in versions other people shared. Your own changes are saved as a version first. |
| **Suggest changes** | Sends your changes for review on the host's website, without changing the shared version. |
| **Go back to main** | Leaves your suggestion and returns to the shared version. |

If you and someone else changed the same lines, CloudForge asks which to keep for each file. **Go back to before** undoes the attempt.

## Git history

File history, blame, commits, branches and comparisons are in Source Control. They come from CloudForge Git History, which is based on GitLens 11.7. If you install GitLens yourself, the built-in one stands aside.

Restore Center history is separate: it stays on your computer and is not shared.
