# Import from the cloud

Bring resources that already exist in Azure, AWS or Google Cloud into an architecture. CloudForge writes their Terraform, draws them on the canvas and takes them over with your next deployment. You do not have to write any import commands.

## Import resources

Open the architecture that the resources should join, and save or undo any open changes. Then open **Import from the cloud** in one of these places:

- **From cloud** at the top of the resource library.
- **Import from your cloud** above the prompt bar, in an empty architecture.
- **Import resources…** next to a linked account in **Cloud Accounts**.
- **Import from the cloud…** in the **Export** menu, or **CloudForge: Import from the Cloud…** in the command palette.

The window leads you through four steps:

1. **Account.** Shows for each cloud whether an account is linked and signed in, and how many resources it has. Choose one. If you link an account or sign in first, the window looks again when you come back.
2. **Resources.** Tick what you want, up to 50 at once. Tick a heading to take a whole resource group or network. For AWS, choose the region here.
3. **Review.** CloudForge reads the settings and checks with a plan that the Terraform matches the cloud. This often takes a minute or two, and you can close the window meanwhile. You then see what will be added, what was left out and why, and the Terraform. Nothing is written until you choose **Add to the design**.
4. **Deploy.** The plan lists the resources as **import**: Terraform starts to manage them, and nothing in the cloud changes for that.

Import resources that use each other together. A subnet that is imported with its network refers to that network, and the two stay connected on the canvas.

## What CloudForge writes

- One `resource` block for each resource, without settings that only repeat the default.
- In Azure, the link between a subnet and its security group or route table, when you import the network, the subnet and the group together.
- One `import` block under each resource. You can delete it after the deployment. If you delete the resource before the deployment, the `import` block goes with it.
- A sensitive variable for each password or key that the cloud does not give back. Fill these in before you deploy.

If a deployment would still change a setting, the review names the resource and the setting. Check these before you deploy.

## What is in the list

- **Already here**: a resource that this architecture manages, so you cannot import it twice.
- Resources that belong to something else, such as the disks of a cluster or the default network, are hidden. Choose **Show those too** to see them.
- The list has at most 2,000 resources, and only the kinds that CloudForge can import. The text under the list says how many kinds are missing.

A resource that cannot be written as Terraform is left out, and CloudForge tells you why.

## If the list is empty or does not appear

| Message | What to do |
| --- | --- |
| The project has no account | Link one in **Cloud Accounts** |
| You are not signed in | Sign in to that cloud and refresh the list |
| Google Cloud needs the Cloud Asset API | Turn on the Cloud Asset API in the linked Google project |
| The account may not read the resources | Ask for read access: Reader in Azure, ReadOnlyAccess in AWS, Cloud Asset Viewer in Google Cloud |

Only one architecture should manage a resource. If another architecture or another tool already manages it, do not import it here as well.

## How it works

CloudForge uses [the import that is built into Terraform and OpenTofu](https://developer.hashicorp.com/terraform/language/import): `import` blocks and generated configuration. It then removes what the engine refuses, joins the resources with references and plans again until nothing differs. Terraform's bulk import (`terraform query`) is not used, because OpenTofu does not have it and it cannot list many common Azure resources.
