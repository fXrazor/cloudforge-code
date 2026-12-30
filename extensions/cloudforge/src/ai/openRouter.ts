/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// OpenRouter's models as OpenRouter lists them now, instead of a list in this code that grows old. Zero `vscode` imports.

/** A model on OpenRouter that can work as an agent. */
export interface OpenRouterModel {
	readonly id: string;
	readonly name: string;
	readonly maxInputTokens: number;
	readonly maxOutputTokens: number;
	/** US dollars for a million tokens it reads and writes. */
	readonly inputPrice: number;
	readonly outputPrice: number;
	/** It can look at pictures. */
	readonly pictures?: boolean;
}

/** `balanced` puts slow providers last, `fastest` and `cheapest` always take the first one of that order. */
export type OpenRouterRouting = 'balanced' | 'fastest' | 'cheapest';
export interface OpenRouterSettings {
	readonly routing: OpenRouterRouting;
	/** Only providers that do not keep or train on what they are sent. */
	readonly privateOnly: boolean;
	/** When explicitly picking a `:free` model, skip `data_collection: 'deny'` so free endpoints can answer (default true). */
	readonly allowFreeTraining?: boolean;
}

const MODEL_ID = /^[A-Za-z0-9._:/@-]{1,128}$/;
/** An agent's instructions, tools and a design need this much room. */
const LEAST_CONTEXT = 32_000;
/** OpenRouter holds back credit for the longest answer that is allowed, so a small balance refuses a high limit. */
const MOST_OUTPUT = 32_000;
/** Words a person reads as fast. Slower providers are asked only when no other one answers. */
const GOOD_SPEED = 50;

const record = (value: unknown): Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
const texts = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** Where to ask, best first. The first list leaves out what the person's own OpenRouter settings do not allow. */
export function openRouterLists(baseUrl: string): string[] {
	return [`${baseUrl}/models/user?output_modalities=text&sort=agentic-high-to-low&limit=1000`, `${baseUrl}/models?supported_parameters=tools`];
}

/** The models that can call tools and answer in text, in the order OpenRouter gives them. */
export function parseOpenRouterModels(payload: unknown, now = Date.now()): OpenRouterModel[] {
	const list = record(payload).data;
	return (Array.isArray(list) ? list : []).flatMap(item => {
		const entry = record(item);
		const id = typeof entry.id === 'string' ? entry.id.trim() : '';
		const top = record(entry.top_provider);
		const price = record(entry.pricing);
		const million = (value: unknown) => Math.round(Number(value) * 1e6 * 1e4) / 1e4;
		const context = Math.min(...[entry.context_length, top.context_length].filter((size): size is number => typeof size === 'number' && size > 0));
		const [inputPrice, outputPrice] = [million(price.prompt), million(price.completion)];
		const output = texts(record(entry.architecture).output_modalities);
		const ends = typeof entry.expiration_date === 'string' ? Date.parse(entry.expiration_date) : NaN;
		const router = id === 'openrouter/auto' || id.startsWith('openrouter/') && inputPrice < 0 && outputPrice < 0;
		const priced = router ? Number.isFinite(inputPrice) && Number.isFinite(outputPrice) : inputPrice >= 0 && outputPrice >= 0;
		const tools = router || texts(entry.supported_parameters).includes('tools');
		if (!MODEL_ID.test(id) || !tools || output.length && !output.includes('text')
			|| !Number.isFinite(context) || context < LEAST_CONTEXT || !priced || ends <= now) { return []; }
		const most = typeof top.max_completion_tokens === 'number' && top.max_completion_tokens > 0 ? top.max_completion_tokens : 16_384;
		const maxOutputTokens = Math.min(most, MOST_OUTPUT, Math.floor(context / 2));
		return [{ id, name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 100) : id, maxInputTokens: context - maxOutputTokens, maxOutputTokens, inputPrice, outputPrice, ...(texts(record(entry.architecture).input_modalities).includes('image') ? { pictures: true } : {}) }];
	});
}

export function isFree(model: OpenRouterModel): boolean {
	return model.inputPrice === 0 && model.outputPrice === 0;
}

export function priceText(model: OpenRouterModel): string {
	if (model.inputPrice < 0 || model.outputPrice < 0) { return 'Auto (varies by model)'; }
	const dollars = (value: number) => `$${value >= 1 ? Number(value.toFixed(2)) : Number(value.toPrecision(2))}`;
	return isFree(model) ? 'Free' : `${dollars(model.inputPrice)} in, ${dollars(model.outputPrice)} out per million tokens`;
}

/** The models in the model list: the ones the person chose, or else the full OpenRouter catalog (paid, free, and Auto Router). */
export function offeredModels(all: readonly OpenRouterModel[], chosen: readonly string[], _privateOnly: boolean): OpenRouterModel[] {
	const wanted = all.filter(model => chosen.includes(model.id));
	if (wanted.length) { return wanted; }
	const auto = all.filter(model => model.id === 'openrouter/auto');
	return auto.length ? [...auto, ...all.filter(model => model.id !== 'openrouter/auto')] : [...all];
}

export function isOpenRouter(baseUrl: string): boolean {
	try { return new URL(baseUrl).hostname === 'openrouter.ai'; } catch { return false; }
}

export function isFreeModelId(modelId: string): boolean {
	return modelId.endsWith(':free') || modelId === 'openrouter/free';
}

/** What a request to OpenRouter says besides the conversation. */
export function openRouterOptions(modelId: string, settings: OpenRouterSettings, agent: boolean): Record<string, unknown> {
	const denyCollection = settings.privateOnly && !(settings.allowFreeTraining !== false && isFreeModelId(modelId));
	return {
		provider: {
			...(settings.routing === 'balanced' ? { preferred_min_throughput: GOOD_SPEED } : { sort: settings.routing === 'fastest' ? 'throughput' : 'price' }),
			...(denyCollection ? { data_collection: 'deny' } : {})
		},
		// Each turn of an agent sends everything again. Most makers read it from their cache by themselves, Claude when asked.
		...(agent && modelId.startsWith('anthropic/') ? { cache_control: { type: 'ephemeral' } } : {})
	};
}
