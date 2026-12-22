/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { LiveOfferingPicker } from './LiveOfferingPicker.tsx';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import type { Architecture, Resource } from './model.ts';
import { bindingKey, type FieldTarget } from './fieldBindings.ts';
import { existingCloudKind, existingCloudNotice, existingCloudRows, existingDataResource } from './existingCloud.ts';
import type { AzureExistingResourceInfo, AzureExistingResourcesPayload } from '../../src/canvas/existingCloudResources.ts';

export interface ExistingCloudProps {
	readonly byType: Readonly<Record<string, { readonly loading: boolean; readonly data: AzureExistingResourcesPayload | null }>>;
	readonly onLoad: (armType: string, refresh?: boolean) => void;
	/** Writes the chosen resource as a data source (or reuses one) and points the field at it. */
	readonly onUse: (ownerId: string, target: FieldTarget, terraformType: string, row: AzureExistingResourceInfo, attribute: string) => void;
}

/** "Use existing … from Azure" under a field that holds another resource's ID or name. */
export function ExistingCloudResourcePicker({ resource, architecture, target, definition, existing }: { resource: Resource; architecture?: Architecture; target: FieldTarget; definition?: AttrDef; existing?: ExistingCloudProps }) {
	const kind = existing ? existingCloudKind(resource, definition) : undefined;
	if (!existing || !kind) { return null; }
	const state = existing.byType[kind.armType];
	const payload = state?.data ?? undefined;
	const rows = payload?.status === 'ok' ? existingCloudRows(payload.resources, kind, resource) : [];
	const bound = architecture && existingDataResource(architecture, resource.resourceRefs?.[bindingKey(target)], kind.terraformType);
	const value = bound ? payload?.resources.find(row => row.name === bound.settings.name && row.resourceGroup === bound.settings.resource_group_name)?.id ?? '' : '';
	return <LiveOfferingPicker noun={kind.noun} loading={!!state?.loading} loaded={!!payload} problem={payload && payload.status !== 'ok' ? payload.detail ?? 'Could not list existing Azure resources.' : undefined}
		loadLabel={'Use an existing ' + kind.noun.toLowerCase() + ' from Azure'} onLoad={refresh => existing.onLoad(kind.armType, refresh)} notice={existingCloudNotice(payload, kind, definition?.name)}
		columns={[{ key: 'name', label: 'Name' }, { key: 'group', label: 'Resource group' }, { key: 'location', label: 'Location' }, { key: 'sku', label: 'SKU', hideInSummary: true }, { key: 'state', label: 'State', hideInSummary: true }]}
		rows={rows} value={value} onSelect={id => { const row = payload?.resources.find(item => item.id === id); if (row) { existing.onUse(resource.id, target, kind.terraformType, row, kind.attribute); } }} />;
}
