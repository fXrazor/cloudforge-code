# Build names and values with the expression editor

An expression tells Terraform how to work out a value. Imagine three resources named `north-web`, `north-db` and `north-api`. If each name starts with the same prefix variable, changing that variable to `south` changes all three names. Editing just the ending of one name affects only that field.

## Try a prefix

1. In **Variables**, choose or create a text variable called `prefix`. Give it the value `north`.
2. Open a resource with an existing editable Terraform expression in a text field. Choose **Edit** beside the expression. In the expanded form, the editor appears directly under the field.
3. Choose **Start with a block**, then **Add a prefix**. Select `prefix` and type `-web` for the ending. Include the dash if you want one.
4. Check the preview. You should see **north-web**. The line underneath shows what Terraform will read. You do not have to type that code.
5. Choose **Update value** to change this field. **Cancel** discards the block draft. Use **Undo** to reverse an applied field change.

If the form already shows **Name suffix**, you can change the ending there and keep the existing prefix.

## Choose a starting block

| What you want | Choose | Example result |
| --- | --- | --- |
| A shared start to every name | Add a prefix | `north` followed by `-web` gives `north-web` |
| An environment at the end | Add a suffix | `web-` followed by `test` gives `web-test` |
| Consistent small letters | Lowercase | `North` becomes `north` |
| Consistent capitals | Uppercase | `api` becomes `API` |
| Remove extra spaces at either end | Trim spaces | `  North  ` becomes `North` |
| Pick a name using a yes/no variable | Choose between two names | If `production` is yes, use `live`. Otherwise use `test`. |

These blocks use existing text or yes/no variables. Sensitive and temporary variables are excluded. An unknown preview means Terraform still needs a value. Check the selected variable and its default. A preview cannot guarantee that a cloud provider will accept a name.

## When the blocks do not fit

For a plain field, use **Value** to enter fixed text, **Variable** to reuse an input, or **Reference** to read a compatible resource setting where available. The starter blocks appear on supported text expressions. For more than two pieces, use **Text template** to combine text, variables and resource attributes.

In Terraform, `"${var.prefix}-web"` means “take the current prefix and add -web”. A function such as `lower(var.prefix)` changes the result for this field while keeping the original variable intact. Use **Edit in Terraform** for custom functions, nested conditions or expressions the form cannot safely rebuild.

## Check what else changes

Before changing a shared variable, look at **Used by** in Variables. A name change can replace an existing cloud resource. [Check the plan before deploying](check-before-deploying.md).

A module can use a condition to decide which resources to create. For example, a site might be included only when it is enabled and either visible or explicitly requested. CloudForge can review supported conditions when all the inputs are available. If some values come from the cloud, save your changes and run a plan. Open the module and expand **Instances seen in the last plan** when available.

This list shows module addresses reported by the plan. It may omit unchanged instances and excludes deletions. An address like `module.sites["east"]` means the copy called `east`. The preview shows the result of your expressions. Use **Edit module inputs** or **Edit Terraform** in the plan to change the source. Use **Review edit history** to revisit a Studio change, then save and run a fresh plan. [See how to change or undo a planned edit](check-before-deploying.md#change-a-result-before-you-deploy).
