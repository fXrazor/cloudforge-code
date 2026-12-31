/**
 * Role library: which roles and permissions a workload identity can be given on each service, for
 * Azure, AWS and Google Cloud, and the typed Terraform that grants one.
 *
 * - Azure grants are `azurerm_role_assignment` resources. Role names and role definition ids come
 *   from Microsoft's built-in role list (azureBuiltInRoles.ts, generated from Microsoft Learn).
 * - AWS grants are a scoped inline `aws_iam_role_policy` on the target's ARN, or an
 *   `aws_iam_role_policy_attachment` for an AWS managed policy that covers the whole role.
 * - Google grants are resource-level `google_*_iam_member` resources (additive), or a project
 *   `google_project_iam_member` for roles that only exist at project level.
 * - Cosmos DB data access (NoSQL API) is an `azurerm_cosmosdb_sql_role_assignment` with a built-in
 *   data role, because Azure RBAC alone does not reach Cosmos DB data.
 * - Microsoft Entra directory roles are an `azuread_directory_role_assignment` on the tenant, with
 *   the role activated by an `azuread_directory_role` (entraDirectoryRoles.ts, generated from Learn).
 *
 * A grant never comes from a drawn line: it is a real resource with typed references to the
 * principal and the target, made in one undoable edit.
 */
import { azureBuiltInRoles } from './azureBuiltInRoles.ts';
import { azureIdentityWorkloads } from './azureIdentityWorkloads.ts';
import { entraDirectoryRoles } from './entraDirectoryRoles.ts';
import { bindingKey } from './fieldBindings.ts';
import { identityIcon } from './identityIcons.ts';
import { resourceDefinition } from './fixture.ts';
import { jsonencodeText, type Json } from './policyDocuments.ts';
import type { Architecture, CatalogueEntry, Provider, Resource, ResourceBlock } from './model.ts';
import type { VariableDefinition } from './variables.ts';
import { resourceTitle } from './resourceNaming.ts';

export type AccessLevel = 'read' | 'write' | 'invoke' | 'admin';
export type RoleProvider = 'azure' | 'aws' | 'gcp';

export interface ServiceRole {
	readonly id: string;
	readonly provider: RoleProvider;
	/** Plain-language name shown in the picker. */
	readonly title: string;
	readonly level: AccessLevel;
	readonly detail: string;
	/** Azure role name, Google role id, or AWS managed policy ARN. Empty for an AWS inline grant. */
	readonly role: string;
	/** Azure role definition id (fixed across tenants). */
	readonly roleId?: string;
	/** AWS inline grant: actions on the target, and the ARN suffixes they apply to ('' is the ARN itself). */
	readonly actions?: readonly string[];
	readonly arnSuffixes?: readonly string[];
	/** AWS actions that only accept `*` as resource (for example ecr:GetAuthorizationToken). */
	readonly accountActions?: readonly string[];
	/** Google role granted at project level although it is offered on this service. */
	readonly projectLevel?: boolean;
	/** Resource types this role is offered on. Empty: identity-wide (managed policy or project role). */
	readonly targets: readonly string[];
	/** Shown when the grant needs something else on the target to work. */
	readonly note?: string;
	/** Azure grants that are not an Azure RBAC role assignment: Cosmos DB data roles, Entra directory roles. */
	readonly grant?: 'cosmos-sql' | 'entra-directory';
}

const builtIn = new Map(azureBuiltInRoles.map(row => [row[0], row]));
export function azureRoleId(name: string): string | undefined { return builtIn.get(name)?.[1]; }

// ---------- Azure ----------
const storageAccount = ['azurerm_storage_account'];
const blobScopes = ['azurerm_storage_account', 'azurerm_storage_container'];
const queueScopes = ['azurerm_storage_account', 'azurerm_storage_queue'];
const tableScopes = ['azurerm_storage_account', 'azurerm_storage_table'];
const keyVault = ['azurerm_key_vault'];
const serviceBus = ['azurerm_servicebus_namespace', 'azurerm_servicebus_queue', 'azurerm_servicebus_topic'];
const eventHubs = ['azurerm_eventhub_namespace', 'azurerm_eventhub'];
const aks = ['azurerm_kubernetes_cluster'];
const vms = ['azurerm_linux_virtual_machine', 'azurerm_windows_virtual_machine', 'azurerm_virtual_machine'];
const webApps = ['azurerm_linux_web_app', 'azurerm_windows_web_app', 'azurerm_linux_function_app', 'azurerm_windows_function_app', 'azurerm_function_app_flex_consumption'];
const scopes = ['azurerm_resource_group'];
const vaultNote = 'The key vault must use Azure RBAC (rbac_authorization_enabled = true). Access policies ignore role assignments.';

type AzureSpec = [title: string, role: string, level: AccessLevel, targets: readonly string[], detail: string, note?: string];
const azureSpecs: AzureSpec[] = [
	['Read blobs', 'Storage Blob Data Reader', 'read', blobScopes, 'Read and list containers and blobs.'],
	['Read and write blobs', 'Storage Blob Data Contributor', 'write', blobScopes, 'Read, write and delete containers and blobs.'],
	['Own blob data', 'Storage Blob Data Owner', 'admin', blobScopes, 'Full access to blob data, including POSIX access control.'],
	['Read queue messages', 'Storage Queue Data Reader', 'read', queueScopes, 'Read and list queues and messages.'],
	['Send queue messages', 'Storage Queue Data Message Sender', 'write', queueScopes, 'Add messages to a queue.'],
	['Process queue messages', 'Storage Queue Data Message Processor', 'write', queueScopes, 'Peek, receive and delete messages.'],
	['Manage queue data', 'Storage Queue Data Contributor', 'write', queueScopes, 'Read, write and delete queues and messages.'],
	['Read table entities', 'Storage Table Data Reader', 'read', tableScopes, 'Read tables and entities.'],
	['Read and write table entities', 'Storage Table Data Contributor', 'write', tableScopes, 'Read, write and delete tables and entities.'],
	['Read file shares (SMB)', 'Storage File Data SMB Share Reader', 'read', ['azurerm_storage_account', 'azurerm_storage_share'], 'Read files and folders over SMB.'],
	['Read and write file shares (SMB)', 'Storage File Data SMB Share Contributor', 'write', ['azurerm_storage_account', 'azurerm_storage_share'], 'Read, write and delete files over SMB.'],
	['Manage storage account', 'Storage Account Contributor', 'admin', storageAccount, 'Manage the account, including its access keys. Does not grant data access directly, but keys do.'],
	['Read secrets', 'Key Vault Secrets User', 'read', keyVault, 'Read secret contents.', vaultNote],
	['Manage secrets', 'Key Vault Secrets Officer', 'write', keyVault, 'Create, update and delete secrets.', vaultNote],
	['Use keys (encrypt, sign)', 'Key Vault Crypto User', 'write', keyVault, 'Perform cryptographic operations with keys.', vaultNote],
	['Wrap keys for service encryption', 'Key Vault Crypto Service Encryption User', 'read', keyVault, 'Read key metadata and wrap/unwrap. Used for customer-managed keys.', vaultNote],
	['Read certificates', 'Key Vault Certificate User', 'read', keyVault, 'Read certificate contents, including the secret part.', vaultNote],
	['Read vault metadata', 'Key Vault Reader', 'read', keyVault, 'Read metadata of the vault and its objects, not their contents.', vaultNote],
	['Administer key vault', 'Key Vault Administrator', 'admin', keyVault, 'All data-plane operations on the vault.', vaultNote],
	['Pull images', 'AcrPull', 'read', ['azurerm_container_registry'], 'Pull images from the registry.'],
	['Push and pull images', 'AcrPush', 'write', ['azurerm_container_registry'], 'Push and pull images.'],
	['Send Service Bus messages', 'Azure Service Bus Data Sender', 'write', serviceBus, 'Send messages to queues and topics.'],
	['Receive Service Bus messages', 'Azure Service Bus Data Receiver', 'read', [...serviceBus, 'azurerm_servicebus_subscription'], 'Receive messages from queues and subscriptions.'],
	['Own Service Bus data', 'Azure Service Bus Data Owner', 'admin', serviceBus, 'Send, receive and manage entities.'],
	['Send events', 'Azure Event Hubs Data Sender', 'write', eventHubs, 'Send events to event hubs.'],
	['Receive events', 'Azure Event Hubs Data Receiver', 'read', eventHubs, 'Receive events from event hubs.'],
	['Own Event Hubs data', 'Azure Event Hubs Data Owner', 'admin', eventHubs, 'Send, receive and manage event hubs.'],
	['Publish Event Grid events', 'EventGrid Data Sender', 'write', ['azurerm_eventgrid_topic', 'azurerm_eventgrid_domain', 'azurerm_eventgrid_namespace'], 'Send events to a topic or domain.'],
	['Read Cosmos DB account', 'Cosmos DB Account Reader Role', 'read', ['azurerm_cosmosdb_account'], 'Read account data and keys metadata.', 'Cosmos DB data access uses azurerm_cosmosdb_sql_role_assignment, not Azure RBAC.'],
	['Manage Cosmos DB account', 'DocumentDB Account Contributor', 'admin', ['azurerm_cosmosdb_account'], 'Manage the account, including its keys.'],
	['Get cluster credentials', 'Azure Kubernetes Service Cluster User Role', 'read', aks, 'Download the cluster user kubeconfig.'],
	['Read Kubernetes objects', 'Azure Kubernetes Service RBAC Reader', 'read', aks, 'Read most objects in a namespace.', 'Requires Azure RBAC for Kubernetes authorization on the cluster.'],
	['Write Kubernetes objects', 'Azure Kubernetes Service RBAC Writer', 'write', aks, 'Read and write most objects in a namespace.', 'Requires Azure RBAC for Kubernetes authorization on the cluster.'],
	['Administer Kubernetes', 'Azure Kubernetes Service RBAC Cluster Admin', 'admin', aks, 'Every action on every object in the cluster.'],
	['Join or manage network', 'Network Contributor', 'write', ['azurerm_virtual_network', 'azurerm_subnet', 'azurerm_resource_group'], 'Manage networks. Needed by an AKS control-plane identity on a custom subnet.'],
	['Sign in to VM', 'Virtual Machine User Login', 'read', vms, 'Sign in to the VM with Entra ID as a regular user.'],
	['Sign in to VM as administrator', 'Virtual Machine Administrator Login', 'admin', vms, 'Sign in to the VM with Entra ID as administrator.'],
	['Manage virtual machines', 'Virtual Machine Contributor', 'write', [...vms, 'azurerm_resource_group'], 'Manage VMs, not their network or storage access.'],
	['Publish metrics', 'Monitoring Metrics Publisher', 'write', ['azurerm_application_insights', 'azurerm_monitor_data_collection_rule', 'azurerm_resource_group'], 'Send metrics and logs through a data collection rule.'],
	['Read monitoring data', 'Monitoring Reader', 'read', ['azurerm_resource_group', 'azurerm_log_analytics_workspace', 'azurerm_application_insights'], 'Read all monitoring data.'],
	['Query logs', 'Log Analytics Reader', 'read', ['azurerm_log_analytics_workspace'], 'Query and read workspace data.'],
	['Read configuration', 'App Configuration Data Reader', 'read', ['azurerm_app_configuration'], 'Read key-values.'],
	['Manage configuration', 'App Configuration Data Owner', 'write', ['azurerm_app_configuration'], 'Read, write and delete key-values.'],
	['Deploy and manage web apps', 'Website Contributor', 'write', webApps, 'Manage the app, not its plan.'],
	['Manage SQL databases', 'SQL DB Contributor', 'write', ['azurerm_mssql_server', 'azurerm_mssql_database'], 'Manage databases, not their security policies.', 'Database sign-in uses Entra users or groups inside SQL, not this role.'],
	['Use Azure OpenAI', 'Cognitive Services OpenAI User', 'invoke', ['azurerm_cognitive_account', 'azurerm_ai_foundry'], 'Call deployments for completions and embeddings.'],
	['Use AI services', 'Cognitive Services User', 'invoke', ['azurerm_cognitive_account', 'azurerm_ai_foundry'], 'Call Cognitive Services APIs and read keys.'],
	['Query search indexes', 'Search Index Data Reader', 'read', ['azurerm_search_service'], 'Read index data.'],
	['Write search indexes', 'Search Index Data Contributor', 'write', ['azurerm_search_service'], 'Read and write index data.'],
	['Run logic apps', 'Logic App Operator', 'invoke', ['azurerm_logic_app_workflow', 'azurerm_logic_app_standard'], 'Read, enable and disable logic apps and run them.'],
	['Manage data factories', 'Data Factory Contributor', 'write', ['azurerm_data_factory'], 'Manage data factories and their child resources.'],
	['Manage Redis cache', 'Redis Cache Contributor', 'write', ['azurerm_redis_cache', 'azurerm_managed_redis'], 'Manage caches, including their access keys.'],
	['Assign this identity', 'Managed Identity Operator', 'write', ['azurerm_user_assigned_identity'], 'Assign this user-assigned identity to other resources.'],
	['Read everything', 'Reader', 'read', scopes, 'Read all resources in the scope, not their data or secrets.'],
	['Contribute (broad)', 'Contributor', 'admin', scopes, 'Manage all resources in the scope except access.'],
	['Own (broad)', 'Owner', 'admin', scopes, 'Full control, including granting access.'],
	['Manage role assignments', 'Role Based Access Control Administrator', 'admin', scopes, 'Grant and remove roles in the scope.'],
	['Manage access (broad)', 'User Access Administrator', 'admin', scopes, 'Manage user access to Azure resources.'],
];

// ---------- AWS ----------
type AwsSpec = [title: string, level: AccessLevel, target: string, actions: readonly string[], arnSuffixes: readonly string[], detail: string, accountActions?: readonly string[]];
const awsSpecs: AwsSpec[] = [
	['Read objects', 'read', 'aws_s3_bucket', ['s3:GetObject', 's3:ListBucket'], ['', '/*'], 'List the bucket and read objects.'],
	['Read and write objects', 'write', 'aws_s3_bucket', ['s3:GetObject', 's3:PutObject', 's3:DeleteObject', 's3:ListBucket'], ['', '/*'], 'List, read, write and delete objects.'],
	['Read items', 'read', 'aws_dynamodb_table', ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:DescribeTable', 'dynamodb:ConditionCheckItem'], ['', '/index/*'], 'Read items and indexes.'],
	['Read and write items', 'write', 'aws_dynamodb_table', ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:DescribeTable', 'dynamodb:ConditionCheckItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:BatchWriteItem'], ['', '/index/*'], 'Read and write items.'],
	['Send messages', 'write', 'aws_sqs_queue', ['sqs:SendMessage', 'sqs:GetQueueAttributes', 'sqs:GetQueueUrl'], [''], 'Send messages to the queue.'],
	['Consume messages', 'read', 'aws_sqs_queue', ['sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:ChangeMessageVisibility', 'sqs:GetQueueAttributes', 'sqs:GetQueueUrl'], [''], 'Receive and delete messages. Also what a Lambda event source mapping needs.'],
	['Publish notifications', 'write', 'aws_sns_topic', ['sns:Publish'], [''], 'Publish to the topic.'],
	['Read secret', 'read', 'aws_secretsmanager_secret', ['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret'], [''], 'Read the secret value.'],
	['Read parameter', 'read', 'aws_ssm_parameter', ['ssm:GetParameter', 'ssm:GetParameters'], [''], 'Read the parameter value. A SecureString also needs Decrypt on its KMS key.'],
	['Decrypt with key', 'read', 'aws_kms_key', ['kms:Decrypt', 'kms:DescribeKey'], [''], 'Decrypt data encrypted with this key.'],
	['Encrypt and decrypt with key', 'write', 'aws_kms_key', ['kms:Encrypt', 'kms:Decrypt', 'kms:ReEncryptFrom', 'kms:ReEncryptTo', 'kms:GenerateDataKey', 'kms:GenerateDataKeyWithoutPlaintext', 'kms:DescribeKey'], [''], 'Use the key for envelope encryption.'],
	['Pull images', 'read', 'aws_ecr_repository', ['ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer', 'ecr:BatchCheckLayerAvailability'], [''], 'Pull images from this repository.', ['ecr:GetAuthorizationToken']],
	['Push and pull images', 'write', 'aws_ecr_repository', ['ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer', 'ecr:BatchCheckLayerAvailability', 'ecr:PutImage', 'ecr:InitiateLayerUpload', 'ecr:UploadLayerPart', 'ecr:CompleteLayerUpload'], [''], 'Push and pull images.', ['ecr:GetAuthorizationToken']],
	['Invoke function', 'invoke', 'aws_lambda_function', ['lambda:InvokeFunction'], ['', ':*'], 'Invoke the function and its versions or aliases.'],
	['Write records', 'write', 'aws_kinesis_stream', ['kinesis:PutRecord', 'kinesis:PutRecords', 'kinesis:DescribeStreamSummary'], [''], 'Put records on the stream.'],
	['Read records', 'read', 'aws_kinesis_stream', ['kinesis:GetRecords', 'kinesis:GetShardIterator', 'kinesis:DescribeStream', 'kinesis:DescribeStreamSummary', 'kinesis:ListShards'], [''], 'Read records from the stream.'],
	['Write logs', 'write', 'aws_cloudwatch_log_group', ['logs:CreateLogStream', 'logs:PutLogEvents'], [':*'], 'Create streams and put log events in this group.'],
	['Start executions', 'invoke', 'aws_sfn_state_machine', ['states:StartExecution'], [''], 'Start the state machine.'],
	['Put events', 'write', 'aws_cloudwatch_event_bus', ['events:PutEvents'], [''], 'Send events to this bus.'],
];
type AwsManaged = [title: string, level: AccessLevel, arn: string, detail: string];
const awsManaged: AwsManaged[] = [
	['Lambda basic execution (logs)', 'write', 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole', 'Write CloudWatch logs. Every Lambda execution role needs this or an equivalent.'],
	['Lambda in a VPC', 'write', 'arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole', 'Logs plus network interfaces for a Lambda in a VPC.'],
	['Systems Manager for EC2', 'write', 'arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore', 'Session Manager and patching for an instance.'],
	['CloudWatch agent', 'write', 'arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy', 'Metrics and logs from the CloudWatch agent.'],
	['ECS task execution', 'read', 'arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy', 'Pull images and write logs for an ECS task (execution role).'],
	['EKS cluster', 'write', 'arn:aws:iam::aws:policy/AmazonEKSClusterPolicy', 'Required on the EKS cluster role.'],
	['EKS worker nodes', 'write', 'arn:aws:iam::aws:policy/AmazonEKSWorkerNodePolicy', 'Required on the node group role.'],
	['EKS networking (CNI)', 'write', 'arn:aws:iam::aws:policy/AmazonEKS_CNI_Policy', 'VPC CNI on the node group role.'],
	['Read any ECR image', 'read', 'arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryReadOnly', 'Pull from every repository in the account. Prefer a repository grant.'],
	['X-Ray tracing', 'write', 'arn:aws:iam::aws:policy/AWSXRayDaemonWriteAccess', 'Send traces to X-Ray.'],
	['Read-only (whole account)', 'admin', 'arn:aws:iam::aws:policy/ReadOnlyAccess', 'Read every service in the account. Broad.'],
	['Administrator (whole account)', 'admin', 'arn:aws:iam::aws:policy/AdministratorAccess', 'Full access to everything. Avoid for workloads.'],
];

// ---------- Google Cloud ----------
type GcpSpec = [title: string, level: AccessLevel, role: string, targets: readonly string[], detail: string, projectLevel?: boolean];
const gcpSpecs: GcpSpec[] = [
	['Read objects', 'read', 'roles/storage.objectViewer', ['google_storage_bucket'], 'Read and list objects.'],
	['Create objects', 'write', 'roles/storage.objectCreator', ['google_storage_bucket'], 'Create objects, not read or overwrite them.'],
	['Read and write objects', 'write', 'roles/storage.objectUser', ['google_storage_bucket'], 'Read, create, overwrite and delete objects.'],
	['Administer objects', 'admin', 'roles/storage.objectAdmin', ['google_storage_bucket'], 'Full control of objects, including their ACLs.'],
	['Publish messages', 'write', 'roles/pubsub.publisher', ['google_pubsub_topic'], 'Publish to the topic.'],
	['View topic', 'read', 'roles/pubsub.viewer', ['google_pubsub_topic', 'google_pubsub_subscription'], 'View the topic or subscription.'],
	['Consume messages', 'read', 'roles/pubsub.subscriber', ['google_pubsub_subscription'], 'Pull and acknowledge messages.'],
	['Read secret', 'read', 'roles/secretmanager.secretAccessor', ['google_secret_manager_secret'], 'Access secret versions.'],
	['Read dataset', 'read', 'roles/bigquery.dataViewer', ['google_bigquery_dataset'], 'Read tables and views.'],
	['Edit dataset', 'write', 'roles/bigquery.dataEditor', ['google_bigquery_dataset'], 'Read, create and change tables.'],
	['Own dataset', 'admin', 'roles/bigquery.dataOwner', ['google_bigquery_dataset'], 'Full control, including sharing.'],
	['Pull artifacts', 'read', 'roles/artifactregistry.reader', ['google_artifact_registry_repository'], 'Download images and packages.'],
	['Push artifacts', 'write', 'roles/artifactregistry.writer', ['google_artifact_registry_repository'], 'Upload and download artifacts.'],
	['Encrypt and decrypt with key', 'write', 'roles/cloudkms.cryptoKeyEncrypterDecrypter', ['google_kms_crypto_key'], 'Use the key. Also what a CMEK service agent needs.'],
	['Decrypt with key', 'read', 'roles/cloudkms.cryptoKeyDecrypter', ['google_kms_crypto_key'], 'Decrypt only.'],
	['Invoke service', 'invoke', 'roles/run.invoker', ['google_cloud_run_v2_service'], 'Call the Cloud Run service.'],
	['Invoke function', 'invoke', 'roles/cloudfunctions.invoker', ['google_cloudfunctions2_function'], 'Call the function.'],
	['Act as this service account', 'write', 'roles/iam.serviceAccountUser', ['google_service_account'], 'Deploy workloads that run as this account.'],
	['Create tokens for this account', 'admin', 'roles/iam.serviceAccountTokenCreator', ['google_service_account'], 'Impersonate the account. Privileged.'],
	['Kubernetes workload identity', 'write', 'roles/iam.workloadIdentityUser', ['google_service_account'], 'Let a Kubernetes service account act as this account.'],
	['Connect to Cloud SQL', 'invoke', 'roles/cloudsql.client', ['google_sql_database_instance'], 'Connect through the Cloud SQL connector. Granted on the project.', true],
	['Write logs', 'write', 'roles/logging.logWriter', [], 'Write log entries in the project.', true],
	['Write metrics', 'write', 'roles/monitoring.metricWriter', [], 'Write monitoring metrics in the project.', true],
	['Write traces', 'write', 'roles/cloudtrace.agent', [], 'Send traces in the project.', true],
	['Report errors', 'write', 'roles/errorreporting.writer', [], 'Send errors to Error Reporting.', true],
];

// Cosmos DB for NoSQL built-in data roles: fixed ids under every account's sqlRoleDefinitions.
const cosmosNote = 'Applies to the NoSQL (SQL) API. Account keys still work until local_authentication_enabled = false.';
const cosmosData: [title: string, role: string, guid: string, level: AccessLevel, detail: string][] = [
	['Read Cosmos DB data', 'Cosmos DB Built-in Data Reader', '00000000-0000-0000-0000-000000000001', 'read', 'Read items, run queries and read the change feed in every database and container.'],
	['Read and write Cosmos DB data', 'Cosmos DB Built-in Data Contributor', '00000000-0000-0000-0000-000000000002', 'write', 'Create, read, change and delete items in every database and container.'],
];

// Microsoft Entra directory roles offered first; every other one is found by search.
const entraRows = new Map(entraDirectoryRoles.map(row => [row[0], row]));
const entraPicks: [title: string, role: string, level: AccessLevel][] = [
	['Read the directory', 'Directory Readers', 'read'],
	['Read everything in the tenant', 'Global Reader', 'read'],
	['Read security information', 'Security Reader', 'read'],
	['Read usage reports', 'Reports Reader', 'read'],
	['Register applications', 'Application Developer', 'write'],
	['Manage app registrations', 'Cloud Application Administrator', 'admin'],
	['Manage all applications', 'Application Administrator', 'admin'],
	['Manage groups', 'Groups Administrator', 'admin'],
	['Manage users', 'User Administrator', 'admin'],
	['Assign directory roles', 'Privileged Role Administrator', 'admin'],
	['Global administrator', 'Global Administrator', 'admin'],
];
const entraNote = 'Assigned on the whole tenant. The identity running Terraform needs Privileged Role Administrator (or RoleManagement.ReadWrite.Directory).';
function entraRole(row: readonly [string, string, string, string, 0 | 1], title?: string, level?: AccessLevel): ServiceRole {
	return { id: 'entra.' + row[1], provider: 'azure', grant: 'entra-directory', title: title ?? row[0], role: row[0], roleId: row[1], level: level ?? (/administrator/i.test(row[0]) ? 'admin' : /reader/i.test(row[0]) ? 'read' : 'write'), targets: [], detail: row[3], note: entraNote };
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const serviceRoles: readonly ServiceRole[] = [
	...azureSpecs.map(([title, role, level, targets, detail, note]): ServiceRole => ({ id: 'azure.' + slug(role), provider: 'azure', title, role, roleId: azureRoleId(role), level, targets, detail, ...(note ? { note } : {}) })),
	...awsSpecs.map(([title, level, target, actions, arnSuffixes, detail, accountActions]): ServiceRole => ({ id: 'aws.' + target.slice(4) + '.' + slug(title), provider: 'aws', title, role: '', level, targets: [target], actions, arnSuffixes, detail, ...(accountActions ? { accountActions } : {}) })),
	...awsManaged.map(([title, level, arn, detail]): ServiceRole => ({ id: 'aws.managed.' + slug(arn.split('/').at(-1)!), provider: 'aws', title, role: arn, level, targets: [], detail })),
	...cosmosData.map(([title, role, guid, level, detail]): ServiceRole => ({ id: 'azure.cosmos.' + slug(role), provider: 'azure', grant: 'cosmos-sql', title, role, roleId: guid, level, targets: ['azurerm_cosmosdb_account'], detail, note: cosmosNote })),
	...entraPicks.flatMap(([title, role, level]) => { const row = entraRows.get(role); return row ? [entraRole(row, title, level)] : []; }),
	...gcpSpecs.map(([title, level, role, targets, detail, projectLevel]): ServiceRole => ({ id: 'gcp.' + slug(role), provider: 'gcp', title, role, level, targets, detail, ...(projectLevel ? { projectLevel } : {}) })),
];
const byId = new Map(serviceRoles.map(role => [role.id, role]));
export function serviceRole(id: string): ServiceRole | undefined {
	if (byId.has(id)) { return byId.get(id); }
	const entra = /^entra\.([0-9a-f-]{36})$/.exec(id);
	if (entra) { const row = entraDirectoryRoles.find(entry => entry[1] === entra[1]); return row ? entraRole(row) : undefined; }
	// Any other Azure built-in role, by its definition id: assignable at a resource group or a listed scope.
	const match = /^azure\.builtin\.([0-9a-f-]{36})$/.exec(id);
	const row = match && azureBuiltInRoles.find(entry => entry[1] === match[1]);
	return row ? { id, provider: 'azure', title: row[0], role: row[0], roleId: row[1], level: /owner|administrator|contributor/i.test(row[0]) ? 'admin' : row[4] ? 'write' : 'read', targets: [], detail: row[3] } : undefined;
}

const levelOrder: Record<AccessLevel, number> = { read: 0, invoke: 1, write: 2, admin: 3 };
/** Roles offered on a target service, least privilege first. */
export function rolesForService(type: string): ServiceRole[] {
	return serviceRoles.filter(role => role.targets.includes(type)).sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
}
/** Identity-wide roles for a principal type: AWS managed policies on a role, Google project roles on a service account. */
export function rolesForPrincipal(type: string): ServiceRole[] {
	const provider = principalProvider(type);
	return serviceRoles.filter(role => role.provider === provider && !role.targets.length).sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
}

/** Search the whole library, including every Azure built-in role. */
export function searchRoles(query: string, provider?: RoleProvider, limit = 80): ServiceRole[] {
	const term = query.trim().toLowerCase();
	const curated = serviceRoles.filter(role => (!provider || role.provider === provider) && role.grant !== 'entra-directory');
	const names = new Set(curated.filter(role => role.provider === 'azure').map(role => role.role));
	const azure = !provider || provider === 'azure' ? azureBuiltInRoles.filter(row => !names.has(row[0])).map(row => serviceRole('azure.builtin.' + row[1])!) : [];
	const all = [...curated, ...azure];
	if (!term) { return all.slice(0, limit); }
	const words = term.split(/\s+/);
	return all.filter(role => { const text = [role.title, role.role, role.detail, role.roleId ?? '', ...role.targets, ...(role.actions ?? [])].join(' ').toLowerCase(); return words.every(word => text.includes(word)); }).slice(0, limit);
}

/** Search the Microsoft Entra built-in directory roles. */
export function searchDirectoryRoles(query: string, limit = 40): ServiceRole[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return entraDirectoryRoles.filter(row => words.every(word => (row[0] + ' ' + row[3] + ' ' + row[1]).toLowerCase().includes(word))).slice(0, limit).map(row => serviceRole('entra.' + row[1])!);
}

// ---------- Principals ----------
const principalAttribute: Record<string, string> = {
	azurerm_user_assigned_identity: 'principal_id',
	// azurerm_role_assignment.principal_id is the object id of a user, group, or service principal. Not the application id.
	azuread_service_principal: 'object_id',
	azuread_user: 'object_id',
	azuread_group: 'object_id',
	// The kubelet identity pulls images and reads node-level resources. The control-plane identity is identity[0].principal_id.
	azurerm_kubernetes_cluster: 'kubelet_identity[0].object_id',
	aws_iam_role: 'name',
	google_service_account: 'member',
};
export function principalProvider(type: string): RoleProvider | undefined {
	if (type.startsWith('azurerm_') || type.startsWith('azuread_')) { return isPrincipalType(type) ? 'azure' : undefined; }
	if (type === 'aws_iam_role') { return 'aws'; }
	if (type === 'google_service_account') { return 'gcp'; }
	return undefined;
}
export function isPrincipalType(type: string): boolean { return Object.hasOwn(principalAttribute, type) || azureIdentityWorkloads.has(type); }
/** The attribute that identifies a principal for authorization (never the resource id). */
export function principalOutput(type: string): string | undefined {
	return Object.hasOwn(principalAttribute, type) ? principalAttribute[type] : azureIdentityWorkloads.has(type) ? 'identity[0].principal_id' : undefined;
}
/** All AzureRM role assignment principal sources and the attribute each must be referenced by. */
export function azurePrincipalSources(): Record<string, string> {
	const out: Record<string, string> = {};
	for (const type of azureIdentityWorkloads) { out[type] = 'identity[0].principal_id'; }
	for (const [type, attribute] of Object.entries(principalAttribute)) { if (type.startsWith('azure')) { out[type] = attribute; } }
	return out;
}
/** Attribute each scope type is referenced by in `azurerm_role_assignment.scope`. */
export function azureScopeTargets(): Record<string, string> {
	const out: Record<string, string> = { azurerm_resource_group: 'id' };
	for (const role of serviceRoles) { if (role.provider === 'azure') { for (const type of role.targets) { out[type] = 'id'; } } }
	for (const type of azureIdentityWorkloads) { out[type] ??= 'id'; }
	return out;
}

// ---------- Google target bindings ----------
interface GcpBinding { type: string; fields: Record<string, string>; }
const gcpBindings: Record<string, GcpBinding> = {
	google_storage_bucket: { type: 'google_storage_bucket_iam_member', fields: { bucket: 'name' } },
	google_pubsub_topic: { type: 'google_pubsub_topic_iam_member', fields: { topic: 'name' } },
	google_pubsub_subscription: { type: 'google_pubsub_subscription_iam_member', fields: { subscription: 'name' } },
	google_secret_manager_secret: { type: 'google_secret_manager_secret_iam_member', fields: { secret_id: 'id' } },
	google_bigquery_dataset: { type: 'google_bigquery_dataset_iam_member', fields: { dataset_id: 'dataset_id' } },
	google_artifact_registry_repository: { type: 'google_artifact_registry_repository_iam_member', fields: { repository: 'name', location: 'location' } },
	google_kms_crypto_key: { type: 'google_kms_crypto_key_iam_member', fields: { crypto_key_id: 'id' } },
	google_cloud_run_v2_service: { type: 'google_cloud_run_v2_service_iam_member', fields: { name: 'name', location: 'location' } },
	google_cloudfunctions2_function: { type: 'google_cloudfunctions2_function_iam_member', fields: { cloud_function: 'name', location: 'location' } },
	google_service_account: { type: 'google_service_account_iam_member', fields: { service_account_id: 'name' } },
};
/** Fields of a Google resource-level IAM member that reference its target, by member type. */
export function gcpMemberTargets(): Record<string, Record<string, { type: string; attribute: string }>> {
	const out: Record<string, Record<string, { type: string; attribute: string }>> = {};
	for (const [target, binding] of Object.entries(gcpBindings)) {
		out[binding.type] = Object.fromEntries(Object.entries(binding.fields).map(([field, attribute]) => [field, { type: target, attribute }]));
	}
	return out;
}

// ---------- Grants ----------
export interface GrantRequest { principalId: string; roleId: string; targetId?: string; }
export interface GrantResult { architecture: Architecture; grant: Resource; label: string; }
export type EntryLookup = (type: string) => CatalogueEntry | undefined;

/** The Terraform resource type a grant creates. */
export function grantType(role: ServiceRole, targetType?: string): string {
	if (role.grant === 'cosmos-sql') { return 'azurerm_cosmosdb_sql_role_assignment'; }
	if (role.grant === 'entra-directory') { return 'azuread_directory_role_assignment'; }
	if (role.provider === 'azure') { return 'azurerm_role_assignment'; }
	if (role.provider === 'aws') { return role.actions ? 'aws_iam_role_policy' : 'aws_iam_role_policy_attachment'; }
	if (role.projectLevel || !targetType) { return 'google_project_iam_member'; }
	return gcpBindings[targetType]?.type ?? 'google_project_iam_member';
}

const terraformId = (text: string) => text.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, '_$1').slice(0, 60) || 'grant';
function entryOrFallback(type: string, lookup: EntryLookup, provider: Provider): CatalogueEntry {
	return lookup(type) ?? { type, label: type.split('_').slice(1).join(' ').replace(/\b\w/g, l => l.toUpperCase()), category: 'Security & Identity', icon: identityIcon(type) ?? '', service: provider === 'azure' ? 'Azure RBAC' : provider === 'aws' ? 'IAM' : 'Cloud IAM', fields: [] };
}
const ref = (resourceId: string, attribute: string) => ({ refs: [{ resourceId, attribute }] });

/** Why a grant cannot be made, or undefined when it can. */
export function grantProblem(architecture: Architecture, request: GrantRequest): string | undefined {
	const role = serviceRole(request.roleId);
	if (!role) { return 'Choose a role from the library.'; }
	const principal = architecture.resources.find(resource => resource.id === request.principalId);
	if (!principal || principal.kind === 'module') { return 'Choose the identity that receives access.'; }
	const principalType = resourceDefinition(principal).type;
	if (principalProvider(principalType) !== role.provider) { return 'This role belongs to a different cloud than the identity.'; }
	const target = request.targetId ? architecture.resources.find(resource => resource.id === request.targetId) : undefined;
	if (request.targetId && !target) { return 'The target resource no longer exists.'; }
	if (role.grant === 'entra-directory') { return target ? 'Directory roles apply to the whole tenant, not to one resource.' : undefined; }
	if (role.targets.length && !target) { return 'Choose the resource this role applies to.'; }
	if (target) {
		const targetType = resourceDefinition(target).type;
		if (target.provider !== principal.provider) { return 'The identity and the resource must use the same cloud.'; }
		if (role.targets.length && !role.targets.includes(targetType)) { return role.title + ' does not apply to ' + targetType + '.'; }
		if (!role.targets.length && role.provider === 'azure' && !Object.hasOwn(azureScopeTargets(), targetType)) { return 'Azure roles can be assigned on a resource group or a supported resource.'; }
	}
	if (role.provider === 'azure' && !target) { return 'Choose the scope (a resource or resource group) for this role.'; }
	return undefined;
}

/**
 * Adds the grant as one new resource (and, for an Azure workload without an identity, a
 * SystemAssigned identity block on it), with typed references to the principal and the target.
 */
export function grantAccess(architecture: Architecture, request: GrantRequest, lookup: EntryLookup, origin?: { x: number; y: number }): GrantResult | string {
	const problem = grantProblem(architecture, request);
	if (problem) { return problem; }
	const role = serviceRole(request.roleId)!;
	const principal = architecture.resources.find(resource => resource.id === request.principalId)!;
	const target = request.targetId ? architecture.resources.find(resource => resource.id === request.targetId) : undefined;
	const principalType = resourceDefinition(principal).type;
	const targetType = target ? resourceDefinition(target).type : undefined;
	const type = grantType(role, targetType);
	const provider = principal.provider;
	const names = new Set(architecture.resources.map(resource => resource.terraformName ?? resource.name));
	const base = terraformId(principal.terraformName ?? principal.name) + '_' + terraformId(role.provider === 'aws' && !role.actions ? role.role.split('/').at(-1)! : role.role || role.title) + (target ? '_' + terraformId(target.terraformName ?? target.name) : '');
	let name = base.slice(0, 64);
	for (let i = 2; names.has(name); i++) { name = base.slice(0, 60) + '_' + i; }
	const at = origin ?? { x: ((target ?? principal).positions.visual.x) + 40, y: ((target ?? principal).positions.visual.y) + 140 };
	const grant: Resource = {
		id: crypto.randomUUID(), name: name.replaceAll('_', '-'), terraformName: name, kind: 'generic', provider, region: '',
		catalogue: entryOrFallback(type, lookup, provider), settings: {}, blocks: [], resourceRefs: {},
		positions: { visual: at, technical: { x: ((target ?? principal).positions.technical.x) + 40, y: ((target ?? principal).positions.technical.y) + 140 } },
		...(principal.meta?.provider ? { meta: { provider: principal.meta.provider } } : {}),
	};
	const bind = (field: string, resourceId: string, attribute: string) => { grant.settings[field] = ''; grant.resourceRefs![bindingKey({ kind: 'setting', name: field })] = ref(resourceId, attribute); };
	let resources = architecture.resources;
	const variables: VariableDefinition[] = [];
	const input = (field: string, description: string) => {
		const key = terraformId(name + '_' + field);
		if (!(architecture.variables ?? []).some(variable => variable.name === key)) { variables.push({ name: key, id: crypto.randomUUID(), type: 'string', description, sensitive: false }); }
		return 'var.' + key;
	};

	if (role.provider === 'azure') {
		if (role.grant === 'entra-directory') {
			// The role is activated once per tenant by azuread_directory_role; reuse one already in the architecture.
			const directory = { source: 'hashicorp/azuread', service: 'Microsoft Entra ID' };
			grant.catalogue = { ...grant.catalogue!, providerSource: grant.catalogue?.providerSource ?? directory.source, service: directory.service };
			delete grant.meta;
			let activation = resources.find(resource => resource.blockKind !== 'data' && resourceDefinition(resource).type === 'azuread_directory_role' && resource.settings.template_id === role.roleId);
			if (!activation) {
				let roleName = 'directory_role_' + terraformId(role.role);
				for (let i = 2; names.has(roleName); i++) { roleName = 'directory_role_' + terraformId(role.role) + '_' + i; }
				names.add(roleName);
				const entry = entryOrFallback('azuread_directory_role', lookup, provider);
				activation = {
					id: crypto.randomUUID(), name: roleName.replaceAll('_', '-'), terraformName: roleName, kind: 'generic', provider, region: '',
					catalogue: { ...entry, providerSource: entry.providerSource ?? directory.source, service: directory.service }, settings: { template_id: role.roleId! }, blocks: [], resourceRefs: {},
					positions: { visual: { x: at.x - 160, y: at.y }, technical: { x: grant.positions.technical.x - 160, y: grant.positions.technical.y } },
				};
				resources = [...resources, activation];
			}
			bind('role_id', activation.id, 'template_id');
			bind('principal_object_id', principal.id, principalOutput(principalType)!);
		} else if (role.grant === 'cosmos-sql') {
			const address = targetType + '.' + (target!.terraformName ?? target!.name);
			// Same resource group as the account: reuse its reference (or value) so Studio's picker accepts it.
			const groupKey = bindingKey({ kind: 'setting', name: 'resource_group_name' });
			const group = target!.resourceRefs?.[groupKey];
			const groupValue = target!.settings.resource_group_name?.trim();
			if (group) { grant.settings.resource_group_name = ''; grant.resourceRefs![groupKey] = structuredClone(group); } else if (groupValue) { grant.settings.resource_group_name = groupValue; }
			bind('account_name', target!.id, 'name');
			bind('scope', target!.id, 'id');
			bind('principal_id', principal.id, principalOutput(principalType)!);
			grant.terraformExtras = { attrs: { role_definition_id: { $expr: '"${' + address + '.id}/sqlRoleDefinitions/' + role.roleId + '"' }, ...(group || groupValue ? {} : { resource_group_name: { $expr: address + '.resource_group_name' } }) }, blocks: [] };
		} else {
			grant.settings.role_definition_name = role.role;
			bind('scope', target!.id, 'id');
			bind('principal_id', principal.id, principalOutput(principalType)!);
			grant.settings.principal_type = 'ServicePrincipal';
		}
		// A system-assigned principal exists only once the workload enables it.
		if (azureIdentityWorkloads.has(principalType) && principalType !== 'azurerm_kubernetes_cluster') {
			const identity = principal.blocks.find(block => block.type === 'identity');
			const kind = identity?.values.type ?? '';
			if (!identity || !/SystemAssigned/.test(kind)) {
				const block: ResourceBlock = identity ? { ...identity, values: { ...identity.values, type: kind ? 'SystemAssigned, UserAssigned' : 'SystemAssigned' } } : { id: crypto.randomUUID(), type: 'identity', values: { type: 'SystemAssigned' }, blocks: [] };
				const updated = { ...principal, blocks: identity ? principal.blocks.map(item => item.id === identity.id ? block : item) : [...principal.blocks, block] };
				resources = resources.map(resource => resource.id === principal.id ? updated : resource);
			}
		}
	} else if (role.provider === 'aws') {
		bind('role', principal.id, 'name');
		if (role.actions) {
			grant.settings.name = name.replaceAll('_', '-');
			const address = targetType + '.' + (target!.terraformName ?? target!.name);
			const statements: Json[] = [{ Sid: terraformId(role.title).replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()).replace(/ /g, ''), Effect: 'Allow', Action: [...role.actions], Resource: role.arnSuffixes!.map(suffix => '${' + address + '.arn}' + suffix) }];
			if (role.accountActions?.length) { statements.push({ Sid: 'AccountLevel', Effect: 'Allow', Action: [...role.accountActions], Resource: '*' }); }
			grant.terraformExtras = { attrs: { policy: { $expr: jsonencodeText({ Version: '2012-10-17', Statement: statements }) } }, blocks: [] };
		} else {
			grant.settings.policy_arn = role.role;
		}
	} else {
		grant.settings.role = role.role;
		bind('member', principal.id, 'member');
		const binding = targetType && !role.projectLevel ? gcpBindings[targetType] : undefined;
		if (binding && target) {
			for (const [field, attribute] of Object.entries(binding.fields)) { bind(field, target.id, attribute); }
		} else {
			const project = principal.settings.project || target?.settings.project;
			grant.settings.project = project && (/^var\.[A-Za-z_][\w-]*$/.test(project) || /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) ? project : input('project', 'Google Cloud project ID for ' + role.role);
		}
	}
	const label = 'Grant ' + role.title + (target ? ' on ' + resourceTitle(target, architecture) : '') + ' to ' + resourceTitle(principal, architecture);
	const next: Architecture = { ...architecture, resources: [...resources, grant], ...(variables.length ? { variables: [...(architecture.variables ?? []), ...variables] } : {}) };
	return { architecture: next, grant, label };
}

// ---------- Existing grants ----------
export interface GrantSummary { grant: Resource; role: string; title: string; level?: AccessLevel; principalId?: string; targetId?: string; }
const targetFields = ['scope', 'bucket', 'topic', 'subscription', 'secret_id', 'dataset_id', 'repository', 'crypto_key_id', 'name', 'cloud_function', 'service_account_id'];
function refOf(resource: Resource, field: string) { return resource.resourceRefs?.[bindingKey({ kind: 'setting', name: field })]?.refs[0]?.resourceId; }
function awsPolicyTarget(architecture: Architecture, grant: Resource): string | undefined {
	const text = JSON.stringify(grant.terraformExtras?.attrs.policy ?? grant.settings.policy ?? '');
	return architecture.resources.find(resource => text.includes(resourceDefinition(resource).type + '.' + (resource.terraformName ?? resource.name) + '.arn'))?.id;
}
/** Grants in the architecture, with the principal and target each references. */
export function grantSummaries(architecture: Architecture): GrantSummary[] {
	const out: GrantSummary[] = [];
	for (const grant of architecture.resources) {
		if (grant.blockKind === 'data') { continue; }
		const type = resourceDefinition(grant).type;
		const isGrant = type === 'azurerm_role_assignment' || type === 'azurerm_cosmosdb_sql_role_assignment' || type === 'azuread_directory_role_assignment' || type === 'aws_iam_role_policy' || type === 'aws_iam_role_policy_attachment' || /^google_.*_iam_member$/.test(type);
		if (!isGrant) { continue; }
		let role = grant.settings.role_definition_name || grant.settings.role || grant.settings.policy_arn || (type === 'aws_iam_role_policy' ? 'Inline policy' : '');
		let known = serviceRoles.find(entry => entry.role && entry.role === role && !entry.grant);
		if (type === 'azurerm_cosmosdb_sql_role_assignment') {
			const text = JSON.stringify(grant.terraformExtras?.attrs.role_definition_id ?? grant.settings.role_definition_id ?? '');
			known = serviceRoles.find(entry => entry.grant === 'cosmos-sql' && text.includes(entry.roleId!));
			role = known?.role ?? 'Cosmos DB data role';
		} else if (type === 'azuread_directory_role_assignment') {
			const activation = architecture.resources.find(resource => resource.id === refOf(grant, 'role_id'));
			const templateId = activation?.settings.template_id || grant.settings.role_id;
			known = templateId ? serviceRole('entra.' + templateId) : undefined;
			role = known?.role ?? 'Directory role';
		}
		const principalId = refOf(grant, 'principal_id') ?? refOf(grant, 'principal_object_id') ?? refOf(grant, 'member') ?? (type.startsWith('aws_') ? refOf(grant, 'role') : undefined);
		const targetId = type === 'aws_iam_role_policy' ? awsPolicyTarget(architecture, grant) : type === 'azuread_directory_role_assignment' ? undefined : targetFields.map(field => refOf(grant, field)).find(Boolean);
		out.push({ grant, role, title: known?.title ?? role, ...(known ? { level: known.level } : {}), ...(principalId ? { principalId } : {}), ...(targetId ? { targetId } : {}) });
	}
	return out;
}

/** Principals on the canvas that can receive a role from this cloud. */
export function principalCandidates(architecture: Architecture, provider: Provider): Resource[] {
	return architecture.resources.filter(resource => resource.provider === provider && resource.kind !== 'module' && principalProvider(resourceDefinition(resource).type) === provider);
}
/** Resources on the canvas a role from this principal's cloud can be granted on. */
export function targetCandidates(architecture: Architecture, principal: Resource): Resource[] {
	return architecture.resources.filter(resource => resource.id !== principal.id && resource.provider === principal.provider && resource.kind !== 'module' && rolesForService(resourceDefinition(resource).type).length > 0);
}

// ---------- Documentation links ----------
const providerDocs: Record<string, [string, string]> = { azurerm: ['azurerm', '5.16.0'], azuread: ['azuread', 'latest'], aws: ['aws', '6.75.0'], google: ['google', '8.12.0'] };
/** Terraform Registry page for a resource type, at the bundled provider version. */
export function terraformDocsUrl(type: string, kind: 'resources' | 'data-sources' = 'resources'): string | undefined {
	const prefix = type.split('_')[0];
	const provider = providerDocs[prefix];
	return provider ? 'https://registry.terraform.io/providers/hashicorp/' + provider[0] + '/' + provider[1] + '/docs/' + kind + '/' + type.slice(prefix.length + 1) : undefined;
}
/** The cloud's own reference page for a role: Microsoft Learn, AWS managed policy reference or Google IAM roles. */
export function roleDocsUrl(role: ServiceRole): string | undefined {
	if (role.grant === 'entra-directory') {
		const row = entraRows.get(role.role) ?? entraDirectoryRoles.find(entry => entry[1] === role.roleId);
		return row ? 'https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/permissions-reference#' + row[2] : undefined;
	}
	if (role.grant === 'cosmos-sql') { return 'https://learn.microsoft.com/en-us/azure/cosmos-db/how-to-setup-rbac'; }
	if (role.provider === 'azure') {
		const row = builtIn.get(role.role);
		return row ? 'https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/' + row[2] + '#' + row[0].toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-') : undefined;
	}
	if (role.provider === 'aws') {
		return role.actions ? 'https://docs.aws.amazon.com/service-authorization/latest/reference/reference_policies_actions-resources-contextkeys.html' : 'https://docs.aws.amazon.com/aws-managed-policy/latest/reference/' + role.role.split('/').at(-1) + '.html';
	}
	const match = /^roles\/([a-z]+)\.(.+)$/.exec(role.role);
	return match ? 'https://cloud.google.com/iam/docs/roles-permissions/' + match[1] + '#' + match[1] + '.' + match[2] : undefined;
}
