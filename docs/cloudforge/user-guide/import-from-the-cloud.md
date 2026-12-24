# Import from the cloud

Bring resources that already exist in Azure, AWS or Google Cloud into an architecture. CloudForge writes their Terraform, draws them on the canvas and takes them over with your next deployment. You do not have to write any import commands.

## Import resources

1. Open the architecture and save or undo any open changes.
2. Choose **Export**, then **Import from the cloud…**. In an empty architecture you can also choose **Import from your cloud** above the prompt bar.
3. Choose the cloud. For AWS, choose the region too.
4. Tick what you want, up to 50 resources at once. Tick a heading to take a whole resource group or network.
5. Choose **Import**. CloudForge reads the settings and checks them with a plan. This can take a few minutes, and you can close the window in the meantime.
6. Read what will be added and confirm. The Terraform goes into your files and the resources appear on the canvas.
7. Deploy. The plan lists them as **import**: Terraform starts to manage them, and nothing in the cloud changes for that.

Import resources that use each other together. A subnet that is imported with its network refers to that network, and the two stay connected on the canvas.

## What CloudForge writes

- One `resource` block for each resource, without settings that only repeat the default.
- One `import` block under each resource. You can delete it after the deployment. If you delete the resource before the deployment, the `import` block goes with it.
- A sensitive variable for each password or key that the cloud does not give back. Fill these in before you deploy.

If a deployment would still change a setting, the confirmation names the resource and the setting. Check these before you deploy.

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
