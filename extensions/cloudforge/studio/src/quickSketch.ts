/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { providers } from './cloudlab-core/catalog/index.ts';
import type { HostSketchSummary } from './webviewBridge.ts';

/** Shown until the first save gives the sketch its dated name. */
export const NEW_SKETCH_NAME = 'New sketch';

/** A quick sketch is backed up about a second after the last change. */
export const SKETCH_SAVE_DELAY_MS = 1000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "just now", "5 min ago", "3 h ago", "yesterday", "8 Dec". */
export function sketchAge(updatedAt: number, now: number): string {
	const minutes = Math.floor(Math.max(0, now - updatedAt) / 60_000);
	if (minutes < 1) { return 'just now'; }
	if (minutes < 60) { return minutes + ' min ago'; }
	const hours = Math.floor(minutes / 60);
	if (hours < 24) { return hours + ' h ago'; }
	if (hours < 48) { return 'yesterday'; }
	const date = new Date(updatedAt);
	return date.getDate() + ' ' + MONTHS[date.getMonth()];
}

/** "3 resources · 2 drawings", or "Empty". */
export function sketchContents(sketch: Pick<HostSketchSummary, 'resources' | 'drawings'>): string {
	const parts: string[] = [];
	if (sketch.resources) { parts.push(sketch.resources + (sketch.resources === 1 ? ' resource' : ' resources')); }
	if (sketch.drawings) { parts.push(sketch.drawings + (sketch.drawings === 1 ? ' drawing' : ' drawings')); }
	return parts.length ? parts.join(' · ') : 'Empty';
}

/** "Shop.cfsketch" from its full path, on Windows or elsewhere. */
export const sketchFileLabel = (file: string) => file.split(/[\\/]/).at(-1) ?? file;

/** "Saved to Shop.cfsketch 20:41", or "Saved on this computer 20:41" for a sketch without a file. */
export function sketchSavedLabel(savedAt: number | undefined, draft = false, file?: string): string {
	if (draft) { return 'Not saved'; }
	if (savedAt === undefined) { return 'Not saved yet'; }
	const date = new Date(savedAt);
	return (file ? `Saved to ${sketchFileLabel(file)} ` : 'Saved on this computer ') + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
}

export type StarterCloud = 'azure' | 'aws' | 'google';

export const STARTER_CLOUDS: readonly { readonly id: StarterCloud; readonly label: string; readonly regionLabel?: string; readonly defaultRegion?: string }[] = [
	{ id: 'azure', label: 'Azure' },
	{ id: 'aws', label: 'AWS', regionLabel: 'Region', defaultRegion: 'eu-west-1' },
	{ id: 'google', label: 'Google Cloud', regionLabel: 'Region', defaultRegion: 'europe-west2' },
];

const quote = (value: string) => JSON.stringify(value);

/**
 * versions.tf, providers.tf and variables.tf for a new project's first architecture, in the same
 * shape the canvas writes on Save, so a later Save finds them declared and adds nothing twice.
 * Credentials are never written: they come from the person's own environment.
 */
export function projectStarterFiles(cloud: StarterCloud, options: { readonly region?: string; readonly googleProject?: string } = {}): { fileName: string; contents: string }[] {
	const providerId = cloud === 'azure' ? 'azurerm' : cloud;
	const info = providers[providerId];
	const region = (options.region ?? '').trim() || STARTER_CLOUDS.find(item => item.id === cloud)?.defaultRegion || '';
	const versions = [
		'# Terraform and provider versions chosen for this project.',
		'terraform {',
		'  required_version = ">= 1.9.0"',
		'',
		'  required_providers {',
		`    ${providerId} = {`,
		`      source  = "${info.source}"`,
		`      version = "${info.defaultConstraint}"`,
		'    }',
		'  }',
		'}',
		'',
	].join('\n');
	const provider = ['# Provider settings. Credentials come from your own environment, never from these files.', '', `provider "${providerId}" {`];
	const variables: string[] = ['# Inputs of this architecture. Set values in terraform.tfvars or with -var; never commit secrets.', ''];
	const variable = (name: string, description: string, value: string) => variables.push(
		`variable "${name}" {`,
		'  type        = string',
		`  description = ${quote(description)}`,
		`  default     = ${quote(value)}`,
		'}',
		'',
	);
	if (cloud === 'azure') {
		provider.push('  subscription_id = var.azure_subscription_id != "" ? var.azure_subscription_id : null', '  features {}');
		variable('azure_subscription_id', 'Azure subscription to deploy to. Leave empty to use ARM_SUBSCRIPTION_ID from your environment.', '');
	} else if (cloud === 'aws') {
		provider.push('  region = var.aws_region');
		variable('aws_region', 'AWS region to deploy to.', region);
	} else {
		provider.push('  project = var.google_project', '  region  = var.google_region');
		variable('google_project', 'Google Cloud project id.', (options.googleProject ?? '').trim());
		variable('google_region', 'Google Cloud region.', region);
	}
	provider.push('}', '');
	return [
		{ fileName: 'versions.tf', contents: versions },
		{ fileName: 'providers.tf', contents: provider.join('\n') },
		{ fileName: 'variables.tf', contents: variables.join('\n') },
		{ fileName: 'main.tf', contents: '# Resources you add on the canvas are written here or in files named after their purpose.\n' },
	];
}
