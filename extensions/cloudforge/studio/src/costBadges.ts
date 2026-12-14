/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * FinOps cost badges on the design canvas. The host sends the list-price estimate of the saved
 * Terraform files per address; this turns it into one short label per resource. A missing price is
 * never shown as zero, and a container adds up what is drawn inside it, marked "at least" when any
 * part has no price.
 */
import type { Architecture } from './model.ts';
import { isResourceContainer, visualDescendants } from './resourceHierarchy.ts';
import { resourceIdentity } from './resourceIdentity.ts';
import type { HostCostBadges } from './webviewBridge.ts';

export interface CostBadgeView {
	readonly text: string;
	readonly title: string;
	readonly tone: 'priced' | 'partial' | 'free' | 'unpriced';
}

export function formatMonthly(amount: number, currency: string): string {
	const digits = amount >= 100 ? 0 : 2;
	try {
		return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
	} catch {
		return currency + ' ' + amount.toFixed(digits);
	}
}

function view(monthly: number | undefined, partial: boolean, free: boolean, currency: string, inside?: number): CostBadgeView {
	const scope = inside !== undefined ? ' for the ' + inside + ' resource' + (inside === 1 ? '' : 's') + ' in this group' : '';
	const note = 'List-price estimate for the saved Terraform files, not a bill.';
	if (monthly !== undefined && monthly > 0) {
		const amount = formatMonthly(monthly, currency) + '/mo';
		return partial
			? { text: '≥ ' + amount, tone: 'partial', title: 'At least ' + amount + scope + '. Some parts have no list price or quantity; see the FinOps dashboard. ' + note }
			: { text: amount, tone: 'priced', title: 'About ' + amount + scope + '. ' + note };
	}
	if (free && !partial) {
		return { text: 'Free', tone: 'free', title: 'No charge in the provider price list' + scope + '. ' + note };
	}
	return { text: 'No price', tone: 'unpriced', title: 'CloudForge could not estimate this' + scope + '; see the FinOps dashboard for the reason. ' + note };
}

/**
 * Badge per resource id. Only shown for the files the estimate was made for: an estimate for other
 * files (unsaved edits change nothing here, but a newer save does) gives no badges.
 */
export function costBadgeViews(architecture: Architecture, badges: HostCostBadges | null | undefined, sourceRevision: string | undefined): ReadonlyMap<string, CostBadgeView> {
	const out = new Map<string, CostBadgeView>();
	if (!badges || !sourceRevision || badges.sourceRevision !== sourceRevision) {
		return out;
	}
	const own = new Map<string, HostCostBadges['items'][string]>();
	for (const resource of architecture.resources) {
		const item = badges.items[resourceIdentity(resource)];
		if (item) { own.set(resource.id, item); }
	}
	for (const resource of architecture.resources) {
		if (isResourceContainer(resource)) {
			let monthly: number | undefined; let partial = false; let free = true; let counted = 0;
			for (const item of [own.get(resource.id), ...visualDescendants(architecture, resource.id).map(child => own.get(child.id))]) {
				if (!item) { continue; }
				counted++;
				if (item.monthly !== undefined) { monthly = (monthly ?? 0) + item.monthly; }
				if (item.partial || (item.monthly === undefined && !item.free)) { partial = true; }
				if (!item.free) { free = false; }
			}
			if (counted) { out.set(resource.id, view(monthly, partial, free, badges.currency, counted)); }
			continue;
		}
		const item = own.get(resource.id);
		if (item) { out.set(resource.id, view(item.monthly, item.partial, item.free, badges.currency)); }
	}
	// A "Free" badge adds noise on every network and group (Dale, 14 Dec): only priced or unknown costs show.
	for (const [id, badge] of out) { if (badge.tone === 'free') { out.delete(id); } }
	return out;
}
