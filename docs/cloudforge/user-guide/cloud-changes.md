# Changes made in the cloud

Somebody can change a resource in the Azure, AWS or Google Cloud portal after you deployed it. Your files then say one thing and the cloud another. CloudForge can find those changes and lets you decide on each one.

## Check the cloud

1. Open an architecture that you deployed from CloudForge and link the cloud account.
2. Open **Deploy** in the panel on the right and press **Check the cloud** under **Changes made in the cloud**.

The check reads your resources and changes nothing, in the cloud or in your files. It takes about as long as a plan. Save your design first: the check uses the saved files.

Every resource with a change gets an orange outline on the canvas, or a red one when somebody deleted it. Press the label on the outline to go to the list.

## Decide

| Choice | What happens |
| --- | --- |
| **Keep** | The cloud's value goes into your design. Save the design to write it to the Terraform files. |
| **Ignore** | Terraform stops looking at that setting (`ignore_changes`). Use it when something else manages the value, such as autoscaling or a tagging policy. |
| **Put back with a deployment** | Plans a normal deployment, which you review and approve. It sets everything you left open back to what your files say. |
| **Remove from the design** | For a resource that was deleted in the cloud and that you do not want back. |

Undo works for every choice in the design.

If a value comes from a variable or an expression, CloudForge says so and leaves the change to you. A secret is reported as changed, without its value.

**Putting this back deletes the resource and builds it again** appears where the cloud cannot change that setting on a running resource. Read the plan with care, because data in the resource can be lost.

**See all changes** shows the old and new value of every setting on the graph, together with what your own edits change. See [See what a deployment changes](deployment-changes.md).

## What the check does not find

- Resources that somebody added by hand. They are not in the Terraform state. Use [Import from the cloud](import-from-the-cloud.md) to add them.
- Resources in an architecture that was never deployed from CloudForge.
- Architectures with a remote state backend, which CloudForge does not deploy yet.
