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
2. **Resources.** Narrow the list down with the filters on the left, then tick what you want, up to 500 at once. For AWS, choose the region here. See [Find your way in a large account](#find-your-way-in-a-large-account).
3. **Review.** CloudForge reads the settings and checks with a plan that the Terraform matches the cloud. This often takes a minute or two, and longer for hundreds of resources. You can close the window meanwhile. You then see what will be added, what was left out and why, and the Terraform. Nothing is written until you choose **Add to the design**.
4. **Deploy.** The plan lists the resources as **import**: Terraform starts to manage them, and nothing in the cloud changes for that.

## Find your way in a large account

- **Filters** on the left: resource group (network in AWS), type, region and tag, each with the number of resources. Choices within one filter add up, and different filters narrow each other down.
- **Search** looks at names, types, places, tags and IDs. Several words must all match.
- **Group by** resource group, type or region. Tick a heading to take the whole group, or open it to choose one by one.
- **Select all** takes everything that the filters leave, when that is 500 resources or fewer. Your selection stays when you change the filters. **Show selected** lists it.
- If your choice uses other resources, such as the resource group or a subnet, the review names them. **Add and read again** takes them along, so that everything is connected on the canvas.

One architecture manages one Azure subscription. The first step also names the other subscriptions that your sign-in can read. To import from one of those, choose **Change subscription**, or use a project of its own for it.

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
- The list has at most 10,000 resources, and only the kinds that CloudForge can import. **What cannot be imported yet** under the list names the other kinds that it found.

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

CloudForge uses [the import that is built into Terraform and OpenTofu](https://developer.hashicorp.com/terraform/language/import): `import` blocks and generated configuration. It then removes what the engine refuses, joins the resources with references and plans again until nothing differs. CloudForge does the same as [Terraform's query files](https://developer.hashicorp.com/terraform/language/files/tfquery), which list resources, write their configuration and import them. Only the list comes from somewhere else: the inventory of the cloud itself, such as Azure Resource Graph. One question there finds every resource in the subscription. A query file needs a `list` block for each type, and for some types one for each resource group. AzureRM 5.16 can list 61 of the 224 Azure types that CloudForge imports, and OpenTofu does not have query files.
