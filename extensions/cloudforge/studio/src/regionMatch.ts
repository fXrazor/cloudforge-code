/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { HostCloudRegionsPayload } from './webviewBridge.ts';

/**
 * A region is stored either as its display label ("UK South") or as the provider's code
 * ("uksouth", as written in Terraform). Both name the same region; this maps a stored value
 * onto the listed option so the form, the checks and the code agree.
 */
export function availableRegion(value: string, source?: HostCloudRegionsPayload): string {
	if (source?.discovery === 'loading') { return ''; }
	if (!source || source.isFallback) { return value; }
	return source.regions.some(region => regionKey(region.name) === regionKey(value)) ? value : '';
}

const regionKey = (name: string) => name.toLowerCase().replace(/\s/g, '');

export function listedRegion(value: string, options: readonly string[]): string {
	if (!value || options.includes(value)) { return value; }
	return options.find(option => regionKey(option) === regionKey(value)) ?? value;
}

// Imported resources can also carry the Terraform attribute in settings. Keep both
// representations in one undoable edit so projection cannot overwrite the new region.
export function regionPatch(settings: Record<string, string>, attribute: 'location' | 'region' | undefined, region: string) {
	return attribute && Object.hasOwn(settings, attribute)
		? { region, settings: { ...settings, [attribute]: regionKey(region) } }
		: { region };
}
