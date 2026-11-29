/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { BoardItem } from './model.ts';

/** Official icons for frames that stand for a cloud scope. Azure's subscription icon is the gold key. */
export const frameScopeIcons: Readonly<Record<NonNullable<BoardItem['scope']>, string>> = {
	subscription: 'catalog-icons/azure/azure-subscriptions.svg',
};

/** The scope a palette container creates, by its caption. */
export function scopeForCaption(caption: string | undefined): BoardItem['scope'] {
	return caption === 'Subscription' ? 'subscription' : undefined;
}

/** A frame's scope. Frames added before scopes were stored are recognised by their untouched caption. */
export function frameScope(item: BoardItem): BoardItem['scope'] {
	if (item.kind !== 'frame') { return undefined; }
	return item.scope ?? scopeForCaption(item.text.trim());
}

export function frameScopeIcon(item: BoardItem): string | undefined {
	const scope = frameScope(item);
	return scope ? frameScopeIcons[scope] : undefined;
}
