/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ContextPopover } from './ContextPopover.tsx';
import { filterAzureVmSkus, formatSkuSpecs } from './azureVmOfferings.ts';
import { sortSkusByPrice, vmPricesNotice, vmSkuPrice, type VmPriceOs } from './vmPrices.ts';
import type { HostAzureVmPricesPayload, HostAzureVmSizesPayload } from './webviewBridge.ts';

export function VmSkuPicker({ payload, value, onSelect, prices, os = 'linux' }: { payload: HostAzureVmSizesPayload; value: string; onSelect: (name: string) => void; prices?: HostAzureVmPricesPayload | null; os?: VmPriceOs }) {
	const [query, setQuery] = useState('');
	const [hideRestricted, setHideRestricted] = useState(false);
	const [cheapestFirst, setCheapestFirst] = useState(false);
	const { location, skus } = payload;
	const hasPrices = !!prices && (prices.status === 'ok' || prices.status === 'partial') && prices.prices.length > 0;
	const ordered = cheapestFirst && hasPrices ? sortSkusByPrice(skus, prices, os) : skus;
	const filteredSkus = filterAzureVmSkus(ordered, query, !hideRestricted, 50);
	const notice = vmPricesNotice(prices, os);
	return <ContextPopover label={'Browse sizes'} description={'Filter live sizes in ' + location + ' and select one to update this resource.'}>
		<label className={'live-sku-toggle'}><input type={'checkbox'} checked={hideRestricted} onChange={event => setHideRestricted(event.target.checked)} /> Hide restricted</label>
		{hasPrices && <label className={'live-sku-toggle'}><input type={'checkbox'} checked={cheapestFirst} onChange={event => setCheapestFirst(event.target.checked)} /> Cheapest first</label>}
		<input type={'search'} className={'live-sku-search'} aria-label={'Filter Azure VM SKUs'} placeholder={'Filter SKUs (e.g. D2s_v5, B2s)'} value={query} onChange={event => setQuery(event.target.value)} />
		<ul className={'live-sku-list'} aria-label={'Azure VM SKUs in ' + location}>
			{filteredSkus.map(sku => {
				const price = hasPrices ? vmSkuPrice(prices, sku.name, os) : undefined;
				return <li key={sku.name}>
					<Dialog.Close asChild><button type={'button'} className={'live-sku-item' + (sku.name.toLowerCase() === value.trim().toLowerCase() ? ' is-selected' : '')} onClick={() => onSelect(sku.name)} title={price ? `${price.hourly} ${prices!.currency}/hour list price` : undefined}>
						<span className={'live-sku-name'}>{sku.name}{sku.restricted && <em className={'live-sku-badge'}>Restricted</em>}</span>
						<span className={'live-sku-specs'}>{formatSkuSpecs(sku) || (sku.family ?? '')}</span>
						{hasPrices && <span className={'live-sku-price' + (price ? '' : ' is-unpriced')}>{price ? price.label : 'No price'}</span>}
					</button></Dialog.Close>
				</li>;
			})}
			{filteredSkus.length === 0 && <li className={'field-help'}>No SKUs match "{query}".</li>}
		</ul>
		{notice && <p className={'field-help live-sku-price-note'}>{notice}</p>}
	</ContextPopover>;
}
