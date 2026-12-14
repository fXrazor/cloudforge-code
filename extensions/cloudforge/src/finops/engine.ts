/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Turns cost inputs into an estimate: rules → price refs → one lookup per distinct ref (deduped,
 * cached for a day) → line items. IO is injected so tests run offline. Only public catalogue
 * queries leave the machine: a region, a SKU or service name and a currency, never project data.
 */

import type { FetchLike } from '../pricing/azureRetailPrices.ts';
import { withAssumedRegion, type CostInput } from './inputs.ts';
import { buildEstimate, toLine, type CostEstimate, type CostLine, type PriceRef, type ResolvedPrice } from './model.ts';
import { componentsFor, GCP_COMPUTE_SERVICE, GCP_GKE_SERVICE } from './rules.ts';
import { awsGetProductsArgs, azureQueryUrl, describeAwsCliFailure, fetchAzureItems, gcpSkusUrl, parseGcpSkus, pickAwsPrice, pickAzureItem, pickGcpSku, type GcpSku, type PriceLookup } from './sources.ts';

export interface EngineIo {
	readonly fetch: FetchLike;
	/** Runs the AWS CLI with these arguments; stdout or a failure. */
	readonly runAws?: (args: readonly string[]) => Promise<{ ok: true; stdout: string } | { ok: false; stderr: string; notFound: boolean }>;
	/** A short-lived access token from `gcloud auth print-access-token`, or undefined when not signed in. */
	readonly gcpToken?: () => Promise<string | undefined>;
	readonly cache?: PriceCache;
	readonly now?: () => Date;
}

export interface PriceCache {
	get(key: string): PriceLookup | undefined;
	set(key: string, value: PriceLookup): void;
}

export interface EstimateOptions {
	readonly architectureName: string;
	readonly sourceRevision: string;
	/** Currency for Azure and Google lookups (AWS lists USD only). */
	readonly currency: string;
	/** Region for AWS resources (the region lives on the provider block, which values do not carry). */
	readonly awsRegion: string;
	readonly awsProfile?: string;
	readonly enabled: { readonly azure: boolean; readonly aws: boolean; readonly google: boolean };
	readonly truncated?: boolean;
}

export function refKey(ref: PriceRef, currency: string): string {
	return JSON.stringify([currency, ref]);
}

const GCP_WANTED = ['E2 Instance', 'N2 Instance', 'N2D AMD Instance', 'N1 Predefined Instance', 'Storage PD Capacity', 'Balanced PD Capacity', 'SSD backed PD Capacity', 'Regional Kubernetes Clusters', 'Zonal Kubernetes Clusters'];

export async function estimateCost(rawInputs: readonly CostInput[], options: EstimateOptions, io: EngineIo): Promise<CostEstimate> {
	const now = io.now ?? (() => new Date());
	const inputs = withAssumedRegion(rawInputs, 'aws', options.awsRegion);
	const planned = inputs.flatMap(input => componentsFor(input).map(spec => ({ input, spec })));
	const issues: string[] = [];
	const results = new Map<string, PriceLookup>();
	const gcpCatalogues = new Map<string, Promise<{ skus: GcpSku[] } | { issue: string }>>();

	async function gcpCatalogue(serviceId: string): Promise<{ skus: GcpSku[] } | { issue: string }> {
		const existing = gcpCatalogues.get(serviceId);
		if (existing) { return existing; }
		const run = (async () => {
			const token = io.gcpToken ? await io.gcpToken() : undefined;
			if (!token) { return { issue: 'Google Cloud prices need a gcloud sign-in (gcloud auth login).' }; }
			const skus: GcpSku[] = [];
			let pageToken: string | undefined;
			for (let page = 0; page < 8; page++) {
				const url = gcpSkusUrl(serviceId, options.currency, pageToken);
				if (!url) { return { issue: 'Invalid Google Cloud catalogue request.' }; }
				const controller = new AbortController();
				const timer = setTimeout(() => controller.abort(), 30_000);
				try {
					const response = await io.fetch(url, { signal: controller.signal, headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
					if (!response.ok) { return { issue: response.status === 403 ? 'Google Cloud prices need the Cloud Billing API enabled for your gcloud project.' : `Google Cloud catalogue answered HTTP ${response.status}.` }; }
					const parsed = parseGcpSkus(await response.json(), GCP_WANTED);
					if (!parsed) { return { issue: 'Google Cloud catalogue returned an unexpected response.' }; }
					skus.push(...parsed.skus);
					pageToken = parsed.next;
				} catch {
					return { issue: controller.signal.aborted ? 'Google Cloud catalogue timed out.' : 'Google Cloud catalogue could not be reached.' };
				} finally {
					clearTimeout(timer);
				}
				if (!pageToken) { break; }
			}
			return { skus };
		})();
		gcpCatalogues.set(serviceId, run);
		return run;
	}

	async function lookup(ref: PriceRef): Promise<PriceLookup> {
		const retrievedAt = now().toISOString();
		if (ref.cloud === 'azure') {
			if (!options.enabled.azure) { return { issue: 'Azure price lookups are turned off.' }; }
			const url = azureQueryUrl(ref, options.currency);
			if (!url) { return { issue: 'This Azure SKU or region cannot be looked up.' }; }
			const fetched = await fetchAzureItems(url, io.fetch);
			return 'issue' in fetched ? fetched : pickAzureItem(fetched.items, ref, options.currency, retrievedAt);
		}
		if (ref.cloud === 'aws') {
			if (!options.enabled.aws) { return { issue: 'AWS price lookups are turned off.' }; }
			if (!io.runAws) { return { issue: 'AWS prices need the AWS CLI.' }; }
			const args = awsGetProductsArgs(ref, options.awsProfile);
			if (!args) { return { issue: 'This AWS type or region cannot be looked up.' }; }
			const result = await io.runAws(args);
			if (!result.ok) { return { issue: describeAwsCliFailure(result.stderr, result.notFound) }; }
			let reply: unknown;
			try { reply = JSON.parse(result.stdout); } catch { return { issue: 'AWS Price List returned unreadable output.' }; }
			return pickAwsPrice(reply, ref, retrievedAt);
		}
		if (!options.enabled.google) { return { issue: 'Google Cloud price lookups are turned off.' }; }
		if (ref.serviceId !== GCP_COMPUTE_SERVICE && ref.serviceId !== GCP_GKE_SERVICE) { return { issue: 'Unknown Google Cloud service.' }; }
		const catalogue = await gcpCatalogue(ref.serviceId);
		return 'issue' in catalogue ? catalogue : pickGcpSku(catalogue.skus, ref, retrievedAt);
	}

	// One lookup per distinct ref, a few at a time (the AWS CLI is a process per call).
	const refs = new Map<string, PriceRef>();
	for (const { spec } of planned) {
		if (spec.price && !spec.free && !spec.unpricedReason) { refs.set(refKey(spec.price, options.currency), spec.price); }
	}
	const queue = [...refs.entries()];
	async function worker(): Promise<void> {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const [key, ref] = next;
			const cached = io.cache?.get(key);
			if (cached) { results.set(key, cached); continue; }
			let result: PriceLookup;
			try { result = await lookup(ref); } catch { result = { issue: 'The price lookup failed unexpectedly.' }; }
			results.set(key, result);
			// Cache prices; do not cache sign-in or network failures so a retry can succeed.
			if ('price' in result || /^No matching/.test(result.issue)) { io.cache?.set(key, result); }
		}
	}
	await Promise.all(Array.from({ length: 4 }, worker));

	const lines: CostLine[] = planned.map(({ input, spec }) => {
		const result = spec.price ? results.get(refKey(spec.price, options.currency)) : undefined;
		const price: ResolvedPrice | undefined = result && 'price' in result ? result.price : undefined;
		const issue = result && 'issue' in result ? result.issue : undefined;
		if (issue && !/^No matching/.test(issue)) { issues.push(issue); }
		return toLine({
			address: input.address, resourceType: input.type, cloud: input.cloud,
			...(input.region ? { region: input.region } : {}), regionAssumed: input.regionFrom === 'assumed',
			spec, ...(price ? { price } : {}), ...(issue ? { priceIssue: issue } : {}), scope: input.scope,
		});
	});
	return buildEstimate(options.architectureName, options.sourceRevision, lines, issues, options.truncated ?? false, now());
}
