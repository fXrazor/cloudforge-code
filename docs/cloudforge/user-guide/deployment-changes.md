# See what a deployment changes

Before you deploy, CloudForge shows every resource that is created, changed, rebuilt or deleted, with the value of each setting now and afterwards. That covers your own edits and what somebody changed in the cloud since the last deployment.

To stop plans that break your own rules, see [Check a plan before you deploy it](check-before-deploying.md).

## Open it

| Where | What to press |
| --- | --- |
| Technical view | **Changes before deployment** in the tools on the left |
| **Deploy**, under **Changes made in the cloud** | **See all changes** |
| **Deploy**, after a preview | **See old and new values** |
| Deployment Studio | A resource in the graph. Its settings are under **Changes**. |

The first time, choose what to compare with:

- **Compare with the cloud** reads your resources in the cloud. It finds changes made in the portal too. It changes nothing.
- **Preview without the cloud** compares with your last deployment. It is quicker, but does not see what was changed in the cloud.

Both use the files as they are saved. With edits that are not saved, the list says so.

## Read the graph

Each card shows the first settings that change, such as `size  Standard_B2s → Standard_D4s_v5`. The colour of the edge and the word on the card say what happens:

- **New**: the deployment creates it.
- **Changed**: it stays and gets the new values.
- **Rebuilt**: one of the settings cannot be changed on a running resource, so it is deleted and built again. The list marks the setting that causes it. Data in the resource can be lost.
- **Deleted**: the deployment removes it, with what is stored in it.

In a design of more than 40 resources, only what changes and its direct neighbours are drawn. Clear **Draw only what changes** to see everything.

An exported image of the graph shows the same values. Use it to ask somebody else for approval.

## Use the list

- Press a resource to open its settings and move the graph to it. The arrows go through the list one by one.
- The filters show only one kind of change. The search field finds a name, an address, a setting or a value.
- **To decide** marks a change that somebody made in the cloud. **Keep** and **Ignore** are the same as in [Changes made in the cloud](cloud-changes.md).
- **Open in the Azure portal** (or AWS, Google Cloud) opens the resource in your browser. **Who changed this** opens the cloud's own log.

A secret is listed as changed, without its value. A value that only the cloud can fill in, such as an id, is listed as filled in during the deployment.

## Large deployments

Deployment Studio switches to small cards when a plan has more than 36 resources. The blocks (resource groups, VPCs, modules) stand side by side, and when you zoom out each block shows its name and how many changes it has.

- **Go to a block** moves to one block. **Collapse all** keeps only the blocks.
- The arrows beside the count go through the risky changes. During a deployment they go through what failed, and during a search through what it found.
- **Full view** hides the steps and the log. Press Esc to go back.
- **Open in its own window** puts the graph on a second screen.
- Copies of one resource (`count`, `for_each`) are one card with their number. Resources in a module and resources that you removed from the design are drawn too.

The counts at the top always cover the whole plan. At most 500 changes are listed and drawn, first the ones that destroy or replace something. When some are left out, a message above the graph says how many.
