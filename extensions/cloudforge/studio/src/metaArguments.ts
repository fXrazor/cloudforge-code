/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Resource, ResourceMeta } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { parseHcl } from './cloudlab-core/hcl.ts';

/** `count = 2`, `for_each = var.zones`: one HCL expression on one line. */
export function metaExpressionIssue(text: string): string | undefined {
	if (!text.trim()) { return undefined; }
	if (/[\r\n]/.test(text)) { return 'Keep the expression on one line, or set it in Terraform.'; }
	try {
		const parsed = parseHcl('value = ' + text);
		return !parsed.blocks.length && Object.keys(parsed.attrs).length === 1 ? undefined : 'Enter one Terraform expression.';
	} catch { return 'Enter one Terraform expression.'; }
}

/** Argument paths for `ignore_changes`: `tags`, `site_config[0].app_command_line`, `tags["env"]`. */
export function ignoreChangesIssue(entries: readonly string[]): string | undefined {
	const bad = entries.find(entry => !/^[A-Za-z_][\w-]*(?:\[(?:\d+|"[^"]*")\]|\.[A-Za-z_][\w-]*)*$/.test(entry));
	return bad ? '"' + bad + '" is not an argument path.' : undefined;
}

/** Removes empty parts so an unset meta-argument leaves no trace in the model or the code. */
export function tidyMeta(meta: ResourceMeta): ResourceMeta | undefined {
	const lifecycle = meta.lifecycle && {
		...(meta.lifecycle.preventDestroy ? { preventDestroy: true } : {}),
		...(meta.lifecycle.createBeforeDestroy ? { createBeforeDestroy: true } : {}),
		...(meta.lifecycle.ignoreChanges?.length ? { ignoreChanges: meta.lifecycle.ignoreChanges } : {}),
	};
	const next: ResourceMeta = {
		...(meta.count?.trim() ? { count: meta.count.trim() } : meta.forEach?.trim() ? { forEach: meta.forEach.trim() } : {}),
		...(meta.dependsOn?.length ? { dependsOn: meta.dependsOn } : {}),
		...(lifecycle && Object.keys(lifecycle).length ? { lifecycle } : {}),
		...(meta.provider?.trim() ? { provider: meta.provider.trim() } : {}),
	};
	return Object.keys(next).length ? next : undefined;
}

/** The provider local name a resource type belongs to: `azurerm_subnet` → azurerm. */
export function resourceProviderName(resource: Resource): string {
	const type = resourceDefinition(resource).type;
	return /^[a-z0-9]+(?=_)/.exec(type)?.[0] ?? (resource.provider === 'azure' ? 'azurerm' : resource.provider === 'gcp' ? 'google' : resource.provider);
}

/** A resource names a provider configuration that no provider block declares. */
export function providerConfigIssue(resource: Resource, providerConfigs: readonly string[] | undefined): string | undefined {
	const provider = resource.meta?.provider;
	if (!provider || !providerConfigs) { return undefined; }
	return providerConfigs.includes(provider) ? undefined : 'provider = ' + provider + ' names a provider configuration no provider block declares; plan fails until one is added.';
}
