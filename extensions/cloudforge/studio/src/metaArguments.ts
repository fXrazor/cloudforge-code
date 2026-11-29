/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { ResourceMeta } from './model.ts';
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
	};
	return Object.keys(next).length ? next : undefined;
}
