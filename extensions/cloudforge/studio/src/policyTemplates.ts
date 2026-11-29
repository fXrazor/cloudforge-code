/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Ready-made policies. Azure entries follow the rules of the built-in definitions they are named
 * after (Allowed locations, Require a tag…), so a custom copy behaves like the built-in. AWS
 * entries follow the examples in the IAM User Guide. Placeholders use the documentation account
 * 111122223333 and names such as my-bucket; the editor's "Use a canvas resource" swaps in a
 * reference such as ${aws_s3_bucket.logs.arn}.
 */

import type { IamRole, Json, PolicyDialect } from './policyDocuments.ts';

export interface PolicyTemplate {
	readonly id: string;
	readonly dialect: PolicyDialect;
	readonly role?: IamRole;
	readonly category: string;
	readonly title: string;
	readonly description: string;
	readonly value: Json;
	/** Azure definitions: the rest of the definition. */
	readonly azure?: { readonly mode: 'All' | 'Indexed'; readonly category: string; readonly parameters?: Json; readonly builtIn?: string };
	/** The resource type a new policy of this template creates. */
	readonly creates: string;
}

const tagField = "[concat('tags[', parameters('tagName'), ']')]";
const tagName = { type: 'String', metadata: { displayName: 'Tag name', description: 'Name of the tag, such as costCenter.' } };
const tagValue = { type: 'String', metadata: { displayName: 'Tag value', description: 'Value of the tag, such as 1234.' } };
const effect = (allowed: string[], fallback: string) => ({ type: 'String', metadata: { displayName: 'Effect', description: 'Enable or disable the execution of the policy.' }, allowedValues: allowed, defaultValue: fallback });
const contributor = '/providers/Microsoft.Authorization/roleDefinitions/b24988ac-6180-42a0-ab88-20f7382dd24c';

const azure = (id: string, category: string, title: string, description: string, value: Json, details: NonNullable<PolicyTemplate['azure']>): PolicyTemplate => ({ id: 'azure.' + id, dialect: 'azure-policy-rule', category, title, description, value, azure: details, creates: 'azurerm_policy_definition' });

export const azurePolicyTemplates: readonly PolicyTemplate[] = [
	azure('allowed-locations', 'General', 'Allowed locations', 'Deny resources outside the regions you list. Global resources and B2C directories are exempt.', {
		if: { allOf: [
			{ field: 'location', notIn: "[parameters('listOfAllowedLocations')]" },
			{ field: 'location', notEquals: 'global' },
			{ field: 'type', notEquals: 'Microsoft.AzureActiveDirectory/b2cDirectories' },
		] },
		then: { effect: 'deny' },
	}, { mode: 'Indexed', category: 'General', builtIn: 'e56962a6-4747-49cd-b67b-bf8b01975c4c', parameters: { listOfAllowedLocations: { type: 'Array', metadata: { displayName: 'Allowed locations', description: 'The locations that can be specified when deploying resources.', strongType: 'location' } } } }),
	azure('allowed-locations-rg', 'General', 'Allowed locations for resource groups', 'Deny resource groups outside the regions you list.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Resources/subscriptions/resourceGroups' },
			{ field: 'location', notIn: "[parameters('listOfAllowedLocations')]" },
		] },
		then: { effect: 'deny' },
	}, { mode: 'All', category: 'General', builtIn: 'e765b5de-1225-4ba3-bd56-1ac6695af988', parameters: { listOfAllowedLocations: { type: 'Array', metadata: { displayName: 'Allowed locations', strongType: 'location' } } } }),
	azure('not-allowed-types', 'General', 'Not allowed resource types', 'Block resource types your organisation does not use.', {
		if: { field: 'type', in: "[parameters('listOfResourceTypesNotAllowed')]" },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'All', category: 'General', builtIn: '6c112d4e-5bc7-47ae-a041-ea2d9dccd749', parameters: { listOfResourceTypesNotAllowed: { type: 'Array', metadata: { displayName: 'Not allowed resource types', strongType: 'resourceTypes' } }, effect: effect(['Audit', 'Deny', 'Disabled'], 'Deny') } }),
	azure('require-tag', 'Tags', 'Require a tag on resources', 'Deny resources created without the tag.', {
		if: { field: tagField, exists: 'false' },
		then: { effect: 'deny' },
	}, { mode: 'Indexed', category: 'Tags', builtIn: '871b6d14-10aa-478d-b590-94f262ecfa99', parameters: { tagName } }),
	azure('require-tag-value', 'Tags', 'Require a tag and its value on resources', 'Deny resources whose tag is missing or has another value.', {
		if: { not: { field: tagField, equals: "[parameters('tagValue')]" } },
		then: { effect: 'deny' },
	}, { mode: 'Indexed', category: 'Tags', builtIn: '1e30110a-5ceb-460c-a204-c1c3969c6d62', parameters: { tagName, tagValue } }),
	azure('require-tag-rg', 'Tags', 'Require a tag on resource groups', 'Deny resource groups created without the tag.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Resources/subscriptions/resourceGroups' },
			{ field: tagField, exists: 'false' },
		] },
		then: { effect: 'deny' },
	}, { mode: 'All', category: 'Tags', builtIn: '96670d01-0a4d-4649-9c89-2d3abc0a5025', parameters: { tagName } }),
	azure('inherit-tag-rg', 'Tags', 'Inherit a tag from the resource group if missing', 'Copy the resource group\'s tag onto resources that lack it. Its assignment needs a managed identity with Contributor.', {
		if: { allOf: [
			{ field: tagField, exists: 'false' },
			{ value: "[resourceGroup().tags[parameters('tagName')]]", notEquals: '' },
		] },
		then: { effect: 'modify', details: { roleDefinitionIds: [contributor], operations: [{ operation: 'add', field: tagField, value: "[resourceGroup().tags[parameters('tagName')]]" }] } },
	}, { mode: 'Indexed', category: 'Tags', builtIn: 'ea3f2387-9b95-492a-a190-fcdc54f7b070', parameters: { tagName } }),
	azure('add-replace-tag', 'Tags', 'Add or replace a tag on resources', 'Set the tag to your value on every resource, including existing ones after remediation.', {
		if: { field: tagField, notEquals: "[parameters('tagValue')]" },
		then: { effect: 'modify', details: { roleDefinitionIds: [contributor], operations: [{ operation: 'addOrReplace', field: tagField, value: "[parameters('tagValue')]" }] } },
	}, { mode: 'Indexed', category: 'Tags', builtIn: '5ffd78d9-436d-4b41-a421-5baa819e3008', parameters: { tagName, tagValue } }),
	azure('allowed-vm-skus', 'Compute', 'Allowed virtual machine size SKUs', 'Deny virtual machines of any size not on your list.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Compute/virtualMachines' },
			{ not: { field: 'Microsoft.Compute/virtualMachines/sku.name', in: "[parameters('listOfAllowedSKUs')]" } },
		] },
		then: { effect: 'deny' },
	}, { mode: 'Indexed', category: 'Compute', builtIn: 'cccc23c7-8427-4f53-ad12-b6a63eb452b3', parameters: { listOfAllowedSKUs: { type: 'Array', metadata: { displayName: 'Allowed Size SKUs', strongType: 'VMSKUs' } } } }),
	azure('deny-public-ip', 'Network', 'Deny public IP addresses', 'Block new public IP address resources, so workloads stay behind private endpoints, gateways or a firewall.', {
		if: { field: 'type', equals: 'Microsoft.Network/publicIPAddresses' },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'Indexed', category: 'Network', parameters: { effect: effect(['Audit', 'Deny', 'Disabled'], 'Deny') } }),
	azure('nic-no-public-ip', 'Network', 'Network interfaces should not have public IPs', 'Deny network interfaces with a public IP in any IP configuration.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Network/networkInterfaces' },
			{ not: { field: 'Microsoft.Network/networkInterfaces/ipconfigurations[*].publicIpAddress.id', notLike: '*' } },
		] },
		then: { effect: 'deny' },
	}, { mode: 'Indexed', category: 'Network', builtIn: '83a86a26-fd1f-447c-b59d-e51f44264114' }),
	azure('storage-https', 'Storage', 'Secure transfer to storage accounts should be enabled', 'Storage accounts must accept HTTPS only.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Storage/storageAccounts' },
			{ field: 'Microsoft.Storage/storageAccounts/supportsHttpsTrafficOnly', equals: 'false' },
		] },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'Indexed', category: 'Storage', builtIn: '404c3081-a854-4457-ae30-26a93ef643f9', parameters: { effect: effect(['Audit', 'Deny', 'Disabled'], 'Audit') } }),
	azure('storage-no-public-blob', 'Storage', 'Storage account public access should be disallowed', 'Anonymous public read access to blobs must be turned off.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Storage/storageAccounts' },
			{ not: { field: 'Microsoft.Storage/storageAccounts/allowBlobPublicAccess', equals: 'false' } },
		] },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'Indexed', category: 'Storage', builtIn: '4fa4b6c0-31ca-4c0d-b10d-24b96f62a751', parameters: { effect: effect(['Audit', 'Deny', 'Disabled'], 'Audit') } }),
	azure('key-vault-purge', 'Key Vault', 'Key vaults should have deletion protection enabled', 'Purge protection must be on, so deleted vaults and keys can be recovered.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.KeyVault/vaults' },
			{ not: { field: 'Microsoft.KeyVault/vaults/createMode', equals: 'recover' } },
			{ anyOf: [
				{ field: 'Microsoft.KeyVault/vaults/enablePurgeProtection', exists: 'false' },
				{ field: 'Microsoft.KeyVault/vaults/enablePurgeProtection', equals: 'false' },
			] },
		] },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'Indexed', category: 'Key Vault', builtIn: '0b60c0b2-2dc2-4e1c-b5c9-abbed971de53', parameters: { effect: effect(['Audit', 'Deny', 'Disabled'], 'Audit') } }),
	azure('app-service-https', 'App Service', 'App Service apps should only be accessible over HTTPS', 'Web apps must redirect HTTP to HTTPS.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Web/sites' },
			{ field: 'Microsoft.Web/sites/httpsOnly', notEquals: 'true' },
		] },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'Indexed', category: 'App Service', builtIn: 'a4af4a39-4135-47fb-b175-47fbdf85311d', parameters: { effect: effect(['Audit', 'Deny', 'Disabled'], 'Audit') } }),
	azure('sql-tls', 'SQL', 'Azure SQL servers should use TLS 1.2 or newer', 'Refuse older TLS versions on SQL logical servers.', {
		if: { allOf: [
			{ field: 'type', equals: 'Microsoft.Sql/servers' },
			{ field: 'Microsoft.Sql/servers/minimalTlsVersion', notIn: ['1.2', '1.3'] },
		] },
		then: { effect: "[parameters('effect')]" },
	}, { mode: 'Indexed', category: 'SQL', parameters: { effect: effect(['Audit', 'Deny', 'Disabled'], 'Audit') } }),
	azure('audit-diagnostics', 'Monitoring', 'Audit diagnostic setting for selected resource types', 'Report resources of the listed types that send no logs and metrics anywhere.', {
		if: { field: 'type', in: "[parameters('listOfResourceTypes')]" },
		then: { effect: 'AuditIfNotExists', details: { type: 'Microsoft.Insights/diagnosticSettings', existenceCondition: { allOf: [
			{ field: 'Microsoft.Insights/diagnosticSettings/logs.enabled', equals: 'true' },
			{ field: 'Microsoft.Insights/diagnosticSettings/metrics.enabled', equals: 'true' },
		] } } },
	}, { mode: 'All', category: 'Monitoring', builtIn: '7f89b1eb-583c-429a-8828-af049802c1d9', parameters: { listOfResourceTypes: { type: 'Array', metadata: { displayName: 'Resource Types', strongType: 'resourceTypes' } } } }),
];

const iam = (id: string, role: IamRole, category: string, title: string, description: string, creates: string, value: Json): PolicyTemplate => ({ id: 'aws.' + id, dialect: 'aws-iam', role, category, title, description, value, creates });
const document = (...statements: Json[]): Json => ({ Version: '2012-10-17', Statement: statements });

export const awsPolicyTemplates: readonly PolicyTemplate[] = [
	iam('s3-read', 'identity', 'Storage', 'Read one S3 bucket', 'List the bucket and read its objects.', 'aws_iam_policy', document(
		{ Sid: 'ListBucket', Effect: 'Allow', Action: ['s3:ListBucket'], Resource: 'arn:aws:s3:::my-bucket' },
		{ Sid: 'ReadObjects', Effect: 'Allow', Action: ['s3:GetObject'], Resource: 'arn:aws:s3:::my-bucket/*' },
	)),
	iam('s3-read-write', 'identity', 'Storage', 'Read and write one S3 bucket', 'List the bucket, and read, write and delete its objects.', 'aws_iam_policy', document(
		{ Sid: 'ListBucket', Effect: 'Allow', Action: ['s3:ListBucket'], Resource: 'arn:aws:s3:::my-bucket' },
		{ Sid: 'ReadWriteObjects', Effect: 'Allow', Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], Resource: 'arn:aws:s3:::my-bucket/*' },
	)),
	iam('dynamodb-crud', 'identity', 'Database', 'Read and write one DynamoDB table', 'Item reads and writes, queries and scans on the table and its indexes.', 'aws_iam_policy', document(
		{ Sid: 'TableAccess', Effect: 'Allow', Action: ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Query', 'dynamodb:Scan', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:BatchWriteItem'], Resource: ['arn:aws:dynamodb:eu-west-2:111122223333:table/my-table', 'arn:aws:dynamodb:eu-west-2:111122223333:table/my-table/index/*'] },
	)),
	iam('logs-write', 'identity', 'Monitoring', 'Write CloudWatch logs', 'What a Lambda function needs to write its logs (as AWSLambdaBasicExecutionRole).', 'aws_iam_policy', document(
		{ Sid: 'WriteLogs', Effect: 'Allow', Action: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'], Resource: 'arn:aws:logs:*:*:*' },
	)),
	iam('sqs-worker', 'identity', 'Messaging', 'Send to and receive from one SQS queue', 'A worker that reads, deletes and sends messages on the queue.', 'aws_iam_policy', document(
		{ Sid: 'QueueAccess', Effect: 'Allow', Action: ['sqs:SendMessage', 'sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes', 'sqs:ChangeMessageVisibility'], Resource: 'arn:aws:sqs:eu-west-2:111122223333:my-queue' },
	)),
	iam('secret-read', 'identity', 'Security', 'Read one Secrets Manager secret', 'Read the secret value; nothing else.', 'aws_iam_policy', document(
		{ Sid: 'ReadSecret', Effect: 'Allow', Action: ['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret'], Resource: 'arn:aws:secretsmanager:eu-west-2:111122223333:secret:my-secret-*' },
	)),
	iam('kms-use', 'identity', 'Security', 'Use one KMS key', 'Encrypt, decrypt and create data keys with the key.', 'aws_iam_policy', document(
		{ Sid: 'UseKey', Effect: 'Allow', Action: ['kms:Encrypt', 'kms:Decrypt', 'kms:ReEncrypt*', 'kms:GenerateDataKey*', 'kms:DescribeKey'], Resource: 'arn:aws:kms:eu-west-2:111122223333:key/1234abcd-12ab-34cd-56ef-1234567890ab' },
	)),
	iam('ec2-read-only', 'identity', 'Compute', 'Describe EC2 only', 'See instances, volumes and networks without changing them.', 'aws_iam_policy', document(
		{ Sid: 'Describe', Effect: 'Allow', Action: ['ec2:Describe*'], Resource: '*' },
	)),
	iam('deny-regions', 'identity', 'Guardrails', 'Deny actions outside approved regions', 'Global services (IAM, CloudFront, Route 53, Organizations, Support) stay usable.', 'aws_iam_policy', document(
		{ Sid: 'DenyOtherRegions', Effect: 'Deny', NotAction: ['iam:*', 'organizations:*', 'route53:*', 'cloudfront:*', 'support:*', 'sts:*', 'budgets:*', 'health:*'], Resource: '*', Condition: { StringNotEquals: { 'aws:RequestedRegion': ['eu-west-2', 'eu-west-1'] } } },
	)),
	iam('require-mfa', 'identity', 'Guardrails', 'Require MFA', 'Deny everything except managing your own MFA device until you sign in with MFA.', 'aws_iam_policy', document(
		{ Sid: 'DenyWithoutMfa', Effect: 'Deny', NotAction: ['iam:CreateVirtualMFADevice', 'iam:EnableMFADevice', 'iam:GetUser', 'iam:ListMFADevices', 'iam:ListVirtualMFADevices', 'iam:ResyncMFADevice', 'sts:GetSessionToken'], Resource: '*', Condition: { BoolIfExists: { 'aws:MultiFactorAuthPresent': 'false' } } },
	)),
	iam('trust-lambda', 'trust', 'Trust', 'Lambda can assume this role', 'The execution role trust for a Lambda function.', 'aws_iam_role', document(
		{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' },
	)),
	iam('trust-ec2', 'trust', 'Trust', 'EC2 can assume this role', 'For an instance profile, so instances get credentials without keys.', 'aws_iam_role', document(
		{ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' },
	)),
	iam('trust-ecs-task', 'trust', 'Trust', 'ECS tasks can assume this role', 'The task role trust for containers on ECS or Fargate.', 'aws_iam_role', document(
		{ Effect: 'Allow', Principal: { Service: 'ecs-tasks.amazonaws.com' }, Action: 'sts:AssumeRole' },
	)),
	iam('trust-github-oidc', 'trust', 'Trust', 'GitHub Actions can assume this role (OIDC)', 'Short-lived credentials for one repository\'s workflows; no stored keys.', 'aws_iam_role', document(
		{ Effect: 'Allow', Principal: { Federated: 'arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com' }, Action: 'sts:AssumeRoleWithWebIdentity', Condition: { StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com' }, StringLike: { 'token.actions.githubusercontent.com:sub': 'repo:my-org/my-repo:*' } } },
	)),
	iam('trust-account', 'trust', 'Trust', 'Another account can assume this role', 'Cross-account access, guarded by an external ID.', 'aws_iam_role', document(
		{ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: 'sts:AssumeRole', Condition: { StringEquals: { 'sts:ExternalId': 'my-external-id' } } },
	)),
	iam('s3-tls-only', 'resource', 'Storage', 'Bucket: deny requests without TLS', 'Refuse plain HTTP to the bucket and its objects.', 'aws_s3_bucket_policy', document(
		{ Sid: 'DenyInsecureTransport', Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: ['arn:aws:s3:::my-bucket', 'arn:aws:s3:::my-bucket/*'], Condition: { Bool: { 'aws:SecureTransport': 'false' } } },
	)),
	iam('s3-cloudfront', 'resource', 'Storage', 'Bucket: allow a CloudFront distribution to read', 'Origin access control: only your distribution can read objects.', 'aws_s3_bucket_policy', document(
		{ Sid: 'AllowCloudFrontRead', Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Action: 's3:GetObject', Resource: 'arn:aws:s3:::my-bucket/*', Condition: { StringEquals: { 'AWS:SourceArn': 'arn:aws:cloudfront::111122223333:distribution/EDFDVBD6EXAMPLE' } } },
	)),
	iam('sqs-from-sns', 'resource', 'Messaging', 'Queue: accept messages from an SNS topic', 'Let one topic deliver to the queue.', 'aws_sqs_queue_policy', document(
		{ Sid: 'AllowTopic', Effect: 'Allow', Principal: { Service: 'sns.amazonaws.com' }, Action: 'sqs:SendMessage', Resource: 'arn:aws:sqs:eu-west-2:111122223333:my-queue', Condition: { ArnEquals: { 'aws:SourceArn': 'arn:aws:sns:eu-west-2:111122223333:my-topic' } } },
	)),
	iam('sns-from-events', 'resource', 'Messaging', 'Topic: allow EventBridge to publish', 'Let EventBridge rules send to the topic.', 'aws_sns_topic_policy', document(
		{ Sid: 'AllowEventBridge', Effect: 'Allow', Principal: { Service: 'events.amazonaws.com' }, Action: 'sns:Publish', Resource: 'arn:aws:sns:eu-west-2:111122223333:my-topic' },
	)),
	iam('kms-key-default', 'resource', 'Security', 'Key policy: the account administers the key', 'The default key policy, so IAM policies decide who uses the key.', 'aws_kms_key', document(
		{ Sid: 'EnableIamUserPermissions', Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: 'kms:*', Resource: '*' },
	)),
];

export const gcpPolicyTemplates: readonly PolicyTemplate[] = [
	{ id: 'gcp.bucket-viewers', dialect: 'gcp-iam', role: 'resource', category: 'Storage', title: 'Bucket: a group can read objects', description: 'One binding for readers; add more bindings as needed.', creates: 'google_storage_bucket_iam_policy', value: { bindings: [{ role: 'roles/storage.objectViewer', members: ['group:readers@example.com'] }] } },
	{ id: 'gcp.service-account-user', dialect: 'gcp-iam', role: 'resource', category: 'Identity', title: 'Service account: a group can act as it', description: 'Who may run workloads as the service account.', creates: 'google_service_account_iam_policy', value: { bindings: [{ role: 'roles/iam.serviceAccountUser', members: ['group:deployers@example.com'] }] } },
];

export const policyTemplates: readonly PolicyTemplate[] = [...azurePolicyTemplates, ...awsPolicyTemplates, ...gcpPolicyTemplates];

/** Templates that fit an argument: same language and, for IAM, the same job. */
export function templatesFor(dialect: PolicyDialect, role?: IamRole): PolicyTemplate[] {
	return policyTemplates.filter(template => template.dialect === dialect && (dialect !== 'aws-iam' || template.role === role));
}

/** The argument of `template.creates` that holds the policy. */
export function templateAttribute(template: PolicyTemplate): string {
	if (template.dialect === 'azure-policy-rule') { return 'policy_rule'; }
	if (template.dialect === 'gcp-iam') { return 'policy_data'; }
	return template.creates === 'aws_iam_role' ? 'assume_role_policy' : 'policy';
}

/** A Terraform-safe name from a template title: "Require a tag on resources" → require_a_tag_on_resources. */
export const templateName = (template: PolicyTemplate) => template.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'policy';
