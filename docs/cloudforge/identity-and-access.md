# Identity & Access in Forge Studio

Use the resource palette's provider selector to open **Identity & Access** across clouds or **Microsoft Entra ID** for directory objects. Switching those views changes no Terraform files. You can search for a role or managed identity, filter by provider and choose **New managed resource** or **Existing reference**.

## Choose a provider

| Work | Provider |
| --- | --- |
| Add a system or user-assigned managed identity and give it Azure resource access | AzureRM |
| Give an existing principal access using its trusted object ID | AzureRM |
| Create an Entra application or service principal, or resolve it with a Terraform directory lookup | AzureAD |
| Create a directory principal and give it a role on an Azure resource | AzureAD and AzureRM |
| Configure AWS roles or Google service accounts | AWS or Google |

Entra is optional. Open Provider Library to obtain the matching Microsoft Entra ID schema when you need directory objects. A downloaded package and a schema are separate. If Studio cannot choose an unambiguous schema for the engine or the current lock, review the provider source, release and schema import. An imported preview does not verify a lock. Existing authored provider constraints are retained. Review any changes to an existing terraform block in Code.

## Model a workload

1. In **Identity & Access**, open **Workload patterns**. Each choice previews the resources it will insert. The Azure patterns grant blob reading, Key Vault secret reading or image pulling at a supplied scope. The AWS patterns create an EC2 trust role and instance profile, a Lambda execution role or an ECS task execution role. The Google pattern creates a service account and project log-writer membership.
2. Review the inputs in Variables. Attach the identity in the workload inspector where supported. Attachment and permission are separate. The AWS pattern grants no S3 permissions.
3. For a directory application, use its client ID on the service principal. In the role assignment, select the receiving directory's service principal object ID or the managed identity's principal ID. Verify the subscription and tenant before planning. The inspector's provider control selects a configuration already declared in source.
4. Toggle **Identity relationships** in canvas visibility settings. Typed links use the shared resource model. The generated references, roles and supporting resources are visible in Code. A decorative line creates no grant. Undo removes a pattern as one edit.
5. Check the Studio identity summary and then inspect the actual changes in Deployment Center. The summary covers the architecture. It cannot establish effective cloud permissions or prove which principal the provider process uses.

## Give an identity access to a service

Select a service on the canvas and open **Access** in the inspector. It lists who can already use the service. Choose an identity and a role, then **Grant**. On an identity, Access lists what it can use and grants a role on a chosen resource, or an identity-wide AWS managed policy or Google project role.

Each grant is a real resource, added as one undoable edit, with typed references you can see in Code:

| Cloud | Resource | Principal | Target |
| --- | --- | --- | --- |
| Azure | `azurerm_role_assignment` | managed identity `principal_id`, service principal `object_id`, a workload's `identity[0].principal_id` (SystemAssigned is turned on if needed), AKS `kubelet_identity[0].object_id` | `scope = <service>.id` |
| AWS | `aws_iam_role_policy` limited to the target ARN, or `aws_iam_role_policy_attachment` for a managed policy | `role = aws_iam_role.<name>.name` | ARN in the policy |
| Google | the service's `google_*_iam_member` (additive), or `google_project_iam_member` | `member = google_service_account.<name>.member` | bucket, topic, secret, repository and so on |

Suggested roles are listed least privilege first. For Azure you can also search all built-in roles. The **Role library** in Identity & Access lists every role with its id and the services it applies to. Studio warns when a Key Vault role targets a vault that still uses access policies, when a role does not fit the service, and when an assignment has no scope, principal or role.

## Reference an existing identity

In a trusted hosted workspace, choose **Find existing identities**. The default project link determines the scope. The picker lists managed identities, directory service principals and applications, AWS roles or Google service accounts. Microsoft Graph uses a separate audience from ARM. General application and service principal listing needs appropriate directory permission. The picker does not grant consent. Azure inventory currently supports the public Azure cloud.

The picker can copy a reference. For an application or service principal, explicitly choosing **Add Terraform data source** adds a lookup if its selected schema supports the object ID. This introduces a provider requirement. It does not import the identity into state. Keep role names, client IDs and principal object IDs distinct.

## Federation

On a new Azure managed identity or Entra application federated credential, **Trust a Kubernetes service account** fills an HTTPS issuer, a namespace-specific subject and the Azure public token exchange audience. On a new Google workload pool provider, **Trust an AWS role** limits the subject mapping to an account and assumed role. Review the pool, project, mappings and trust conditions separately from the IAM grant. The helpers do not exchange real credentials.

See the [six specifications](../../spec/capability-map.md#independent-identity-providers-and-identity--access) and [original audit and sources](terraform-workspace/research/identity-library-review.md).
