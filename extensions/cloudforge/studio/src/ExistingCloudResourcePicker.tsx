/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useState } from 'react';
import { LiveOfferingPicker } from './LiveOfferingPicker.tsx';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import type { Resource } from './model.ts';
import { bindingKey, type FieldTarget } from './fieldBindings.ts';
import { existingCloudKinds, existingCloudNotice, existingCloudRows } from './existingCloud.ts';
import type { AzureExistingResourceInfo, AzureExistingResourcesPayload } from '../../src/canvas/existingCloudResources.ts';

export interface ExistingCloudProps {
	readonly byType: Readonly<Record<string, { readonly loading: boolean; readonly data: AzureExistingResourcesPayload | null }>>;
	readonly onLoad: (armType: string, refresh?: boolean) => void;
	/** Writes the chosen resource as a data source (or reuses one) and points the field at it. */
	readonly onUse: (ownerId: string, target: FieldTarget, terraformType: string, row: AzureExistingResourceInfo, attribute: string) => void;
}

/** "Use existing … from Azure" under a field that holds another resource's ID or name. */
export function ExistingCloudResourcePicker({ resource, region, target, definition, existing }: { resource: Resource; /** The region the resource ends up in. */ region: string; target: FieldTarget; definition?: AttrDef; existing?: ExistingCloudProps }) {
	const kinds = existing ? existingCloudKinds(resource, definition) : [];
	const [chosen, setChosen] = useState('');
	const kind = kinds.length === 1 ? kinds[0] : kinds.find(item => item.terraformType === chosen);
	// A field that already points at something needs no second way to fill it.
	if (!existing || !kinds.length || resource.resourceRefs?.[bindingKey(target)]?.refs.length) { return null; }
	const state = kind && existing.byType[kind.armType];
	const payload = state?.data ?? undefined;
	return <div className="existing-cloud">
		{kinds.length > 1 && <select className="existing-cloud-kind" aria-label="Use an existing Azure resource" value={kind?.terraformType ?? ''} onChange={event => {
			const next = kinds.find(item => item.terraformType === event.target.value);
			setChosen(event.target.value);
			if (next && !existing.byType[next.armType]) { existing.onLoad(next.armType); }
		}}><option value="">Use an existing Azure resource…</option>{kinds.map(item => <option key={item.terraformType} value={item.terraformType}>{item.noun}</option>)}</select>}
		{kind && <LiveOfferingPicker key={kind.terraformType} noun={kind.noun} loading={!!state?.loading} loaded={!!payload} problem={payload && payload.status !== 'ok' ? payload.detail ?? 'Could not list existing Azure resources.' : undefined}
			loadLabel={'Use an existing ' + kind.noun.toLowerCase() + ' from Azure'} onLoad={refresh => existing.onLoad(kind.armType, refresh)} notice={existingCloudNotice(payload, kind, definition?.name)}
			columns={[{ key: 'name', label: 'Name' }, { key: 'group', label: 'Resource group' }, { key: 'location', label: 'Location' }, { key: 'sku', label: 'SKU', hideInSummary: true }, { key: 'state', label: 'State', hideInSummary: true }]}
			rows={payload?.status === 'ok' ? existingCloudRows(payload.resources, kind, region) : []} value="" onSelect={id => { const row = payload?.resources.find(item => item.id === id); if (row) { existing.onUse(resource.id, target, kind.terraformType, row, kind.attribute); } }} />}
	</div>;
}
