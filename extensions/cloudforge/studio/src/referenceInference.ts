/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { AttrDef } from './cloudlab-core/catalog/index.ts';

/** Provider names that differ from the argument stem (`public_ip_address_id` points at `azurerm_public_ip`). */
const aliases: Record<string, string> = {
	azurerm_public_ip_address: 'azurerm_public_ip',
	azurerm_os_managed_disk: 'azurerm_managed_disk',
	azurerm_source_image: 'azurerm_image',
	aws_vpc_security_group: 'aws_security_group',
};
/**
 * Arguments whose name does not say what they point at: IAM attachments name a role by `role` and a
 * policy by `policy_arn`; resource policies name their bucket, queue or key. [type, attribute].
 */
const known: Readonly<Record<string, Readonly<Record<string, readonly [string, string]>>>> = {
	aws_iam_role_policy_attachment: { role: ['aws_iam_role', 'name'], policy_arn: ['aws_iam_policy', 'arn'] },
	aws_iam_user_policy_attachment: { user: ['aws_iam_user', 'name'], policy_arn: ['aws_iam_policy', 'arn'] },
	aws_iam_group_policy_attachment: { group: ['aws_iam_group', 'name'], policy_arn: ['aws_iam_policy', 'arn'] },
	aws_iam_role_policy: { role: ['aws_iam_role', 'name'] },
	aws_iam_user_policy: { user: ['aws_iam_user', 'name'] },
	aws_iam_group_policy: { group: ['aws_iam_group', 'name'] },
	aws_iam_instance_profile: { role: ['aws_iam_role', 'name'] },
	aws_s3_bucket_policy: { bucket: ['aws_s3_bucket', 'id'] },
	aws_sqs_queue_policy: { queue_url: ['aws_sqs_queue', 'url'] },
	aws_sns_topic_policy: { arn: ['aws_sns_topic', 'arn'] },
	aws_kms_key_policy: { key_id: ['aws_kms_key', 'id'] },
	aws_ecr_repository_policy: { repository: ['aws_ecr_repository', 'name'] },
	aws_secretsmanager_secret_policy: { secret_arn: ['aws_secretsmanager_secret', 'arn'] },
	aws_lambda_permission: { function_name: ['aws_lambda_function', 'function_name'] },
};

/** Stems that name an identity or tenant value rather than a resource on the board. */
const ignored = new Set(['tenant', 'subscription', 'client', 'object', 'principal', 'application', 'user', 'account', 'owner', 'parent', 'resource']);

/**
 * Most provider arguments that hold another resource's ID are named after it (`subnet_id`, `network_interface_ids`,
 * `vpc_security_group_ids`, and on AzureRM `resource_group_name`). Only about fifty are curated, so the rest of the 1,000+ catalogue types infer the target
 * type from the name. The Reference control for an inferred type only appears once a matching resource is on the board.
 */
export function withInferredReferenceTypes(resourceType: string, definition: AttrDef | undefined): AttrDef | undefined {
	if (!definition || definition.sensitive) { return definition; }
	if (definition.refTypes?.length) {
		// Provider forms list the target type without the attribute. An AzureRM `*_name` argument
		// (`resource_group_name`, `virtual_network_name`) takes the target's name, never its id.
		return !definition.refAttr && definition.type === 'string' && resourceType.startsWith('azurerm_') && /_name$/.test(definition.name)
			? { ...definition, refAttr: 'name' }
			: definition;
	}
	const listed = known[resourceType]?.[definition.name];
	if (listed && definition.type === 'string') { return { ...definition, refTypes: [listed[0]], refAttr: listed[1], refInferred: true }; }
	const prefix = resourceType.slice(0, resourceType.indexOf('_'));
	// Google's project argument takes the project id (`my-project`), which google_project exports as project_id. Its id is `projects/{{project}}` and is the wrong value. The project's own project_id is the id being created.
	if (prefix === 'google' && definition.type === 'string' && (definition.name === 'project' || definition.name === 'project_id')) {
		if (resourceType === 'google_project') { return definition; }
		return { ...definition, refTypes: ['google_project'], refAttr: 'project_id', refInferred: true };
	}
	// AzureRM also points at a parent by its name (`resource_group_name`, `virtual_network_name`).
	const match = /^([a-z][a-z0-9_]*?)_(ids?|name)$/.exec(definition.name);
	if (!prefix || !match || ignored.has(match[1])) { return definition; }
	const byName = match[2] === 'name';
	if (byName ? prefix !== 'azurerm' || definition.type !== 'string' : match[2] === 'id' ? definition.type !== 'string' : definition.type !== 'list') { return definition; }
	// `source_application_security_group_ids`, `destination_...`, `remote_virtual_network_id`: the role is not part of the type.
	const type = prefix + '_' + match[1].replace(/^(?:source|destination|remote)_/, '');
	return { ...definition, refTypes: [aliases[type] ?? type], ...(byName ? { refAttr: 'name' } : {}), refInferred: true };
}

const modulePrefix = { azure: 'azurerm', aws: 'aws', gcp: 'google' } as const;

/** A module input is not a provider argument. The same name rule still decides which resources it may list. */
export function moduleInputDefinition(cloud: keyof typeof modulePrefix, name: string, field: { type?: string; description?: string; sensitive?: boolean }): AttrDef {
	const kind = (field.type?.replace(/^\$\{/, '') ?? 'any').match(/^[a-z]+/)?.[0] ?? 'any';
	const type = kind === 'set' ? 'list' : kind === 'string' || kind === 'number' || kind === 'bool' || kind === 'list' || kind === 'map' ? kind : 'json';
	const definition: AttrDef = { name, type, description: field.description ?? '', ...(field.sensitive ? { sensitive: true } : {}) };
	return withInferredReferenceTypes(modulePrefix[cloud] + '_module', definition) ?? definition;
}
