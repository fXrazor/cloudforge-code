# Check a plan before you deploy it

CloudForge checks every plan before you can approve it:

- **Company rules** that you set, such as allowed regions and required tags. A plan that breaks a rule cannot be deployed.
- **The quota left in the region** for virtual machines. This only warns.

The result is in **Deploy**, under the planned changes.

## Change a result before you deploy

A plan is a preview. Running it does not deploy anything or lock your design. To change a result, edit the setting that produced it.

1. In **Deploy**, run **Preview changes**. Find the row you want to change.
2. Choose **Edit resource** to open its form or **Edit module inputs** to open the module call. For example, `module.fleet["east.1"]` is one copy of `fleet`. Changing a shared input may affect other copies too. Review the affected resources before confirming.
3. Use the [expression editor](expression-editor.md) for supported fields. Choose **Edit Terraform** to open the original declaration in the Workbench when source is available. For an imported module this opens your call, keeping the imported source protected.
4. Save the edits and run **Preview changes** again. Compare the new result with what you intended before approving any deployment.

If a row has no matching declaration, such as a deletion, use **Review edit history** to find the change. If the files changed after the preview, run a fresh preview to reconnect rows to their declarations.

## Undo a design edit

Use **Undo** in the editor where you made the change. For several Studio edits, choose **Review edit history** in the preview and select an earlier step. Making a new edit from that point discards later redo steps. For saved versions from earlier sessions, see [Restore Center](restore-center.md).

Undo restores your design. If you already deployed the change, review the new plan carefully. Restoring an earlier configuration can replace or delete infrastructure and cannot recover lost data.

## Wrong values are found while you work

Terraform accepts a machine size that does not exist, and the deployment then fails. CloudForge knows which values, sizes, limits and address ranges Azure, AWS and Google Cloud accept. The form offers them as a list, and a wrong value in a file is shown under **Problems** with its line. Nothing needs to be installed.

A red entry is refused by the provider. A yellow one is not in CloudForge's lists; a very new size or option can be right all the same. A blue one is a variable or local that nothing uses.

## More rules with TFLint

TFLint is an optional extra with more rules, mostly for AWS and Google Cloud.

1. Open the Command Palette (**Ctrl+Shift+P**) and run **CloudForge: Set Up TFLint**. CloudForge asks before it installs anything.
2. From then on CloudForge checks an architecture after every change, and shows what it finds under **Problems**. Agents get the errors before their change is written.

TFLint is a separate program with its own license, so it is not part of CloudForge. To stop the automatic check, turn off **Lint: Automatic** in the CloudForge settings. **Lint Architecture** still runs it when you ask, together with Trivy for security.

## Set company rules

1. In **Deploy**, open the menu with the three dots and choose **Company Rules**. After a plan you can also choose **Add rules**.
2. CloudForge adds a `policies` folder to the project and opens `company.json`. Point at a setting to read what it does.
3. Fill in what applies to you and save.

| Setting | What it does | Ready-made |
| --- | --- | --- |
| `allowed_regions` | Regions that may be used, such as `uksouth` | Every region |
| `required_tags` | Tags that every resource needs. In Google Cloud these are labels. | None |
| `allowed_vm_sizes` | Sizes of virtual machines. `*` stands for anything, as in `Standard_B*`. | Every size |
| `no_public_storage` | Stops storage that anybody on the internet can read | On |
| `no_remote_access_from_internet` | Stops SSH and Remote Desktop that are open to the whole internet | On |
| `never_delete` | Kinds of resources that a deployment must not delete or rebuild | Databases |

An empty list or `false` turns a rule off. The rules count for every architecture in the project. For rules of one architecture only, put a `policies` folder in that architecture.

Share the `policies` folder with the project, so that everybody has the same rules. Somebody who can change the files can also change the rules. To prevent that, protect the folder in your Git host.

## Write your own rules

The rules are in Rego, the language of Open Policy Agent, so rules you already have for Conftest work here too. Add another `.rego` file to `policies`:

```rego
package main

import rego.v1

deny contains message if {
	some resource in input.resource_changes
	resource.type == "aws_nat_gateway"
	"create" in resource.change.actions
	message := sprintf("%s: use the shared NAT gateway.", [resource.address])
}
```

- Names that start with `deny` or `violation` stop the deployment. Names that start with `warn` only show a warning.
- `input` is the plan as Terraform and OpenTofu write it. Sensitive values are replaced before a rule sees them.
- `.json` files in the folder are available as `data`. Files that end in `_test.rego` are skipped.
- A rule with a mistake stops every deployment until it is repaired. The message names the file and the line.
- Rules run on your computer and cannot open web pages.

## Read the quota result

For virtual machines, scale sets and Kubernetes nodes, CloudForge adds up the vCPUs that the plan needs. It compares them with the limit of the linked account in that region and with what runs there now.

- **Enough quota** shows the limit with the least room left.
- **Not enough quota** means that the deployment would probably stop halfway. Choose another size or region, or ask the cloud provider for a higher limit.
- **Not available to this account** means that the cloud does not offer that size to you in that region.
- **Quota not checked** gives the reason. The account needs the right to read quotas. You can still deploy.

Spot machines on AWS and Google Cloud, and the newest Google Cloud families, have separate limits that are not checked. Quota is also not checked for a cloud where the architecture uses more than one account.

An architecture in **Shared runs** follows the same company rules. A run that breaks one is blocked with the code `COMPANY_RULES`. Plan it in **Deploy** to see which rule. Shared runs do not check the quota.
