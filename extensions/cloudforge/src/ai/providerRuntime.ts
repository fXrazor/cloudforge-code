/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Stage 12G: CloudForge AI Provider Manager & Native VS Code `LanguageModelChatProvider`.
// Wires local models (Ollama, LM Studio), simple OAuth (GitHub Models), encrypted API-key
// providers (OpenAI, Anthropic, Gemini, OpenRouter), and user-added custom models/endpoints
// seamlessly into VS Code's open-source Chat & Agent View model picker.

import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import {
	authentication,
	ConfigurationTarget,
	env,
	EventEmitter,
	l10n,
	LanguageModelChatMessageRole,
	LanguageModelDataPart,
	LanguageModelTextPart,
	LanguageModelThinkingPart,
	LanguageModelToolCallPart,
	LanguageModelToolResultPart,
	lm,
	Uri,
	window,
	workspace,
	type CancellationToken,
	type Disposable,
	type ExtensionContext,
	type LanguageModelChatInformation,
	type LanguageModelChatProvider,
	type LanguageModelChatRequestMessage,
	type LanguageModelResponsePart,
	type PrepareLanguageModelChatModelOptions,
	type Progress,
	type ProvideLanguageModelChatResponseOptions
} from 'vscode';
import {
	AI_PROVIDER_PRESETS,
	buildAnthropicChatPayload,
	buildOllamaChatPayload,
	buildOllamaLoadPayload,
	localModels,
	ollamaOnGraphicsCard,
	buildOpenAiChatPayload,
	estimateMessageTokens,
	findPreset,
	ownsCustomModelKey,
	isLoopbackEndpoint,
	modelFacts,
	ollamaAddress,
	ollamaContext,
	parseAnthropicSseLine,
	parseOllamaLine,
	parseOllamaShowResponse,
	parseOllamaTagsResponse,
	parseOpenAiModelsResponse,
	parseOpenAiSseLine,
	modelFailure,
	redactNormalizedMessages,
	retryAfterMs,
	sanitizeCustomModels,
	sanitizeProvidersConfig,
	streamError,
	toolInput,
	validateProviderEndpointUrl,
	type AiApiFormat,
	type AiAuthKind,
	type AiProviderConfig,
	type AiProviderView,
	type CustomModelEntry,
	type DiscoveredModel,
	type ChatPicture,
	type NormalizedChatMessage,
	type NormalizedToolDef,
	type OllamaDetails
} from './model';
import { ToolInputFeed, toolInputListener } from './toolInput';
import { isOpenRouter, offeredModels, openRouterLists, openRouterOptions, parseOpenRouterModels, priceText, type OpenRouterModel, type OpenRouterRouting, type OpenRouterSettings } from './openRouter';

export const CLOUDFORGE_LM_VENDOR = 'cloudforge';
const SECRET_PREFIX = 'cloudforge.ai.apiKey.';
const OPENROUTER = 'openrouter';
const OPENROUTER_KEY = 'cloudforge.ai.openRouterModels';
/** Prices and models change now and then; a list this old is read again when CloudForge starts. */
const OPENROUTER_FRESH_MS = 12 * 60 * 60 * 1000;

interface ResolvedModelTarget {
	readonly fullId: string;
	readonly modelId: string;
	readonly providerId: string;
	readonly displayName: string;
	readonly baseUrl: string;
	readonly apiFormat: AiApiFormat;
	readonly authKind: AiAuthKind;
	readonly maxInputTokens: number;
	readonly maxOutputTokens: number;
	readonly toolCalling: boolean;
	readonly pictures?: boolean;
	readonly sizeBytes?: number;
	readonly price?: string;
}

/** Both answer a request the same way, so one that started before the model list was read again can go on. */
function sameTarget(a: ResolvedModelTarget | undefined, b: ResolvedModelTarget): boolean {
	return !!a && a.modelId === b.modelId && a.baseUrl === b.baseUrl && a.apiFormat === b.apiFormat && a.authKind === b.authKind;
}

function secretKeyFor(providerId: string): string {
	return `${SECRET_PREFIX}${providerId}`;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs: number, body?: unknown): Promise<unknown> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(url, { headers, signal: controller.signal, ...(body ? { method: 'POST', body: JSON.stringify(body) } : { method: 'GET' }) });
		if (!res.ok) {
			return undefined;
		}
		return await res.json();
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
	}
}

function normalizeMessages(messages: readonly LanguageModelChatRequestMessage[]): NormalizedChatMessage[] {
	const out: NormalizedChatMessage[] = [];
	for (const msg of messages) {
		const role = msg.role === LanguageModelChatMessageRole.Assistant ? 'assistant' : msg.role === LanguageModelChatMessageRole.System ? 'system' : 'user';
		const textChunks: string[] = [];
		const pictures: ChatPicture[] = [];
		const toolCalls: { id: string; name: string; argumentsJson: string }[] = [];
		for (const part of msg.content) {
			if (part instanceof LanguageModelTextPart) {
				textChunks.push(part.value);
			} else if (part instanceof LanguageModelDataPart && part.mimeType.startsWith('image/')) {
				pictures.push({ mime: part.mimeType, data: Buffer.from(part.data).toString('base64') });
			} else if (part instanceof LanguageModelToolCallPart) {
				toolCalls.push({
					id: part.callId,
					name: part.name,
					argumentsJson: JSON.stringify(part.input ?? {})
				});
			} else if (part instanceof LanguageModelToolResultPart) {
				const resultText = part.content
					.map(c => c instanceof LanguageModelTextPart ? c.value : JSON.stringify(c))
					.join('\n');
				out.push({ role: 'tool', toolCallId: part.callId, text: resultText });
			}
		}
		if (textChunks.length > 0 || toolCalls.length > 0 || pictures.length > 0) {
			out.push({
				role,
				text: textChunks.join('\n'),
				...(toolCalls.length > 0 ? { toolCalls } : {}),
				...(pictures.length > 0 ? { pictures } : {})
			});
		}
	}
	return out;
}

function normalizeTools(options: ProvideLanguageModelChatResponseOptions): NormalizedToolDef[] {
	if (!options.tools || options.tools.length === 0) {
		return [];
	}
	return options.tools.map(t => ({
		name: t.name,
		description: t.description,
		inputSchema: (t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} }) as Record<string, unknown>
	}));
}

/**
 * `fetch` gives up after five minutes without a first byte. A model on this computer can need longer than that to load
 * and read a long request, and it is still working, so there is no limit here. The person can press Stop.
 */
function postLocal(url: string, init: { readonly headers: Record<string, string>; readonly body: string; readonly signal: AbortSignal }): Promise<Response> {
	return new Promise((resolve, reject) => {
		const request = (url.startsWith('https:') ? https : http).request(url, { method: 'POST', headers: { ...init.headers, 'content-length': Buffer.byteLength(init.body) }, signal: init.signal }, message => {
			const headers = new Headers(Object.entries(message.headers).flatMap(([name, value]) => typeof value === 'string' ? [[name, value] as [string, string]] : []));
			resolve(new Response(Readable.toWeb(message) as ReadableStream<Uint8Array>, { status: message.statusCode ?? 502, headers }));
		});
		request.on('error', reject);
		request.end(init.body);
	});
}

/** Opens a streamed answer. A busy provider is asked again, before anything has been shown. */
async function openStream(name: string, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<Response> {
	for (let attempt = 0; ; attempt++) {
		let response: Response;
		try {
			response = await (isLoopbackEndpoint(url) ? postLocal : fetch)(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
		} catch (error) {
			if (signal.aborted) { throw error; }
			throw new Error(l10n.t('CloudForge could not reach {0} at {1}. Check that it is running and that this computer is online.', name, new URL(url).origin));
		}
		if (response.ok && response.body) { return response; }
		const wait = retryAfterMs(response.status, response.headers.get('retry-after'), attempt);
		if (wait === undefined) { throw new Error(modelFailure(name, response.status, (await response.text().catch(() => '')).slice(0, 20_000))); }
		await response.body?.cancel().catch(() => undefined);
		await new Promise<void>((resolve, reject) => {
			const stop = () => { clearTimeout(timer); reject(signal.reason); };
			const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, wait);
			signal.addEventListener('abort', stop, { once: true });
		});
	}
}

/** The lines of a streamed answer, up to the last one. An error sent inside the stream is thrown. */
async function* streamLines(name: string, response: Response): AsyncGenerator<string> {
	const decoder = new TextDecoder();
	let buffer = '';
	for await (const chunk of response.body!) {
		buffer += decoder.decode(chunk, { stream: true });
		const lines = buffer.split(/\r?\n/);
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			const problem = streamError(line);
			if (problem) { throw new Error(l10n.t('{0} stopped answering: {1}', name, problem)); }
			yield line;
		}
	}
	if (buffer) { yield buffer; }
}

export class CloudForgeAiManager implements LanguageModelChatProvider, Disposable {
	private readonly changeEmitter = new EventEmitter<void>();
	readonly onDidChangeLanguageModelChatInformation = this.changeEmitter.event;
	private readonly stateChangeEmitter = new EventEmitter<void>();
	readonly onDidChangeState = this.stateChangeEmitter.event;

	private readonly discoveredLocal = new Map<string, DiscoveredModel[]>();
	private resolvedTargets: ReadonlyMap<string, ResolvedModelTarget> = new Map();
	/** The context each Ollama model was last loaded with, by address and model. */
	private readonly ollamaContexts = new Map<string, number>();
	/** OpenRouter's list as it was read last, so the models are there at once when CloudForge starts. */
	private openRouter: { readonly at: number; readonly models: readonly OpenRouterModel[] };
	private readonly disposables: Disposable[] = [];
	readonly lmProviderEnabled: boolean;

	constructor(private readonly context: ExtensionContext) {
		this.openRouter = context.globalState.get(OPENROUTER_KEY, { at: 0, models: [] });
		const register = lm?.registerLanguageModelChatProvider;
		if (typeof register === 'function') {
			this.disposables.push(register(CLOUDFORGE_LM_VENDOR, this));
			this.lmProviderEnabled = true;
		} else {
			this.lmProviderEnabled = false;
		}
		this.disposables.push(
			workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration('cloudforge.ai')) {
					this.notifyChanged();
				}
			})
		);
		localModels.load = id => this.loadLocal(id);
		// Non-blocking initial local model scan if enabled in settings.
		if (workspace.getConfiguration('cloudforge.ai').get<boolean>('autoDiscoverLocal', true)) {
			void this.scanLocalRuntimes();
		}
		if (Date.now() - this.openRouter.at > OPENROUTER_FRESH_MS) { void this.readOpenRouter(); }
	}

	private openRouterSettings(): OpenRouterSettings & { readonly chosen: readonly string[] } {
		const settings = workspace.getConfiguration('cloudforge.ai.openRouter');
		const chosen = settings.get<unknown>('models', []);
		return {
			routing: settings.get<OpenRouterRouting>('routing', 'balanced'),
			privateOnly: settings.get<boolean>('privateOnly', true),
			allowFreeTraining: settings.get<boolean>('allowFreeTraining', true),
			chosen: Array.isArray(chosen) ? chosen.filter((id): id is string => typeof id === 'string') : []
		};
	}

	/** Reads the models this OpenRouter account can use. False when there is no key or no answer; the last list stays. */
	private async readOpenRouter(): Promise<boolean> {
		const provider = this.mergedProviders().find(p => p.id === OPENROUTER);
		const key = provider?.enabled ? await this.context.secrets.get(secretKeyFor(OPENROUTER)) : undefined;
		if (!provider || !key) { return false; }
		for (const url of openRouterLists(provider.baseUrl)) {
			const models = parseOpenRouterModels(await fetchJsonWithTimeout(url, { Authorization: `Bearer ${key}` }, 15_000));
			if (!models.length) { continue; }
			this.openRouter = { at: Date.now(), models };
			await this.context.globalState.update(OPENROUTER_KEY, this.openRouter);
			this.notifyChanged();
			return true;
		}
		return false;
	}

	/** Lets the person pick which of OpenRouter's models the model lists show. */
	async chooseOpenRouterModels(): Promise<string | undefined> {
		if (Date.now() - this.openRouter.at > 60_000) { await this.readOpenRouter(); }
		const { models } = this.openRouter;
		if (!models.length) { return l10n.t('OpenRouter did not send its model list. Check the key and that this computer is online, then try again.'); }
		const { chosen, privateOnly } = this.openRouterSettings();
		const now = new Set(offeredModels(models, chosen, privateOnly).map(model => model.id));
		const items = models.map(model => ({
			label: model.name, description: model.id, picked: now.has(model.id), id: model.id,
			detail: `${priceText(model)} · ${l10n.t('{0} tokens of context', model.maxInputTokens.toLocaleString())}`
		}));
		const picked = await window.showQuickPick([...items.filter(item => item.picked), ...items.filter(item => !item.picked)], {
			title: l10n.t('OpenRouter models in the model lists'), canPickMany: true, matchOnDescription: true, matchOnDetail: true,
			placeHolder: l10n.t('Only models that can work as an agent are listed. Choose none to show all OpenRouter models.')
		});
		if (!picked) { return undefined; }
		await workspace.getConfiguration('cloudforge.ai.openRouter').update('models', picked.map(item => item.id), ConfigurationTarget.Global);
		return picked.length ? l10n.t('{0} OpenRouter models are in the model lists.', picked.length) : l10n.t('All OpenRouter models are in the model lists.');
	}

	/** The models of a connected OpenRouter account that the model lists leave out. */
	async otherOpenRouterModels(): Promise<{ readonly id: string; readonly name: string; readonly context: number; readonly price: string }[]> {
		const provider = this.mergedProviders().find(p => p.id === OPENROUTER);
		if (!provider?.enabled || !(await this.hasAuthForProvider(provider)).connected) { return []; }
		const offered = new Set(this.offeredOpenRouter().map(model => model.id));
		return this.openRouter.models.filter(model => !offered.has(model.id)).map(model => ({ id: model.id, name: model.name, context: model.maxInputTokens, price: priceText(model) }));
	}

	/** Puts one more model in the model lists, beside the ones that are there. */
	async addOpenRouterModel(id: string): Promise<void> {
		if (!this.openRouter.models.some(model => model.id === id)) { return; }
		await workspace.getConfiguration('cloudforge.ai.openRouter').update('models', [...this.offeredOpenRouter().map(model => model.id), id], ConfigurationTarget.Global);
	}

	private notifyChanged(): void {
		this.changeEmitter.fire();
		this.stateChangeEmitter.fire();
	}

	private configuredProviders(): AiProviderConfig[] {
		const raw = workspace.getConfiguration('cloudforge.ai').get<unknown>('providers', []);
		return sanitizeProvidersConfig(raw);
	}

	getCustomModels(): CustomModelEntry[] {
		const raw = workspace.getConfiguration('cloudforge.ai').get<unknown>('customModels', []);
		return sanitizeCustomModels(raw);
	}

	private mergedProviders(): AiProviderConfig[] {
		const overrides = new Map(this.configuredProviders().map(p => [p.id, p]));
		const merged: AiProviderConfig[] = [];
		for (const preset of AI_PROVIDER_PRESETS) {
			const override = overrides.get(preset.id);
			overrides.delete(preset.id);
			merged.push(override ?? {
				id: preset.id,
				name: preset.name,
				baseUrl: preset.defaultBaseUrl,
				apiFormat: preset.apiFormat,
				authKind: preset.authKind,
				enabled: true
			});
		}
		for (const extra of overrides.values()) {
			merged.push(extra);
		}
		return merged;
	}

	async hasAuthForProvider(provider: AiProviderConfig): Promise<{ readonly connected: boolean; readonly detail: string }> {
		if (provider.authKind === 'none') {
			const discovered = this.discoveredLocal.get(provider.id) ?? [];
			const customCount = this.getCustomModels().filter(m => m.providerId === provider.id).length;
			const total = discovered.length + customCount;
			return {
				connected: total > 0,
				detail: total > 0 ? l10n.t('Local · {0} model(s) ready', total) : l10n.t('Local · click Scan to detect running models')
			};
		}
		if (provider.authKind === 'githubOAuth') {
			try {
				// A sign-in helper that does not answer must not hold up the list of all the other providers.
				const session = await Promise.race([authentication.getSession('github', ['read:user'], { silent: true }), new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), 1000))]);
				return session
					? { connected: true, detail: l10n.t('Signed in as {0} (GitHub OAuth)', session.account.label) }
					: { connected: false, detail: l10n.t('Not signed in — click Sign in with GitHub') };
			} catch {
				return { connected: false, detail: l10n.t('GitHub auth unavailable') };
			}
		}
		const stored = await this.context.secrets.get(secretKeyFor(provider.id));
		return stored
			? { connected: true, detail: l10n.t('API key saved in OS credential store') }
			: { connected: false, detail: l10n.t('Not connected — click Connect') };
	}

	private async resolveBearerOrKey(providerId: string, authKind: AiAuthKind, interactive: boolean): Promise<string | undefined> {
		if (authKind === 'none') {
			return undefined;
		}
		if (authKind === 'githubOAuth') {
			try {
				const session = await authentication.getSession('github', ['read:user'], interactive ? { createIfNone: true } : { silent: true });
				return session?.accessToken;
			} catch {
				return undefined;
			}
		}
		return await this.context.secrets.get(secretKeyFor(providerId));
	}

	async getProviderViews(): Promise<AiProviderView[]> {
		const providers = this.mergedProviders();
		const customModels = this.getCustomModels();
		const views: AiProviderView[] = [];
		for (const p of providers) {
			const preset = findPreset(p.id);
			const auth = await this.hasAuthForProvider(p);
			const localCount = (this.discoveredLocal.get(p.id) ?? []).length;
			const customCount = customModels.filter(m => m.providerId === p.id).length;
			const presetCount = !auth.connected || !preset ? 0 : p.id === OPENROUTER ? this.offeredOpenRouter().length : preset.defaultModels.length;
			views.push({
				id: p.id,
				name: p.name,
				kind: preset ? preset.kind : (isLoopbackEndpoint(p.baseUrl) ? 'local' : 'custom'),
				baseUrl: p.baseUrl,
				apiFormat: p.apiFormat,
				authKind: p.authKind,
				enabled: p.enabled,
				connected: auth.connected,
				authDetail: auth.detail,
				...(preset?.keyPortalUrl ? { keyPortalUrl: preset.keyPortalUrl } : {}),
				modelCount: localCount + customCount + presetCount,
				description: preset?.description ?? p.baseUrl,
				popular: preset ? preset.popular !== false : false
			});
		}
		return views;
	}

	private offeredOpenRouter(): OpenRouterModel[] {
		const { privateOnly } = this.openRouterSettings();
		return offeredModels(this.openRouter.models, [], privateOnly);
	}

	/** Asks an older Ollama, whose model list has no capabilities, about each model. */
	private async ollamaDetails(root: string, tags: unknown): Promise<ReadonlyMap<string, OllamaDetails>> {
		const listed = (tags as { models?: unknown } | undefined)?.models;
		const names = (Array.isArray(listed) ? listed : []).slice(0, 64).flatMap((model: { name?: unknown; capabilities?: unknown } | null) => typeof model?.name === 'string' && !Array.isArray(model.capabilities) ? [model.name.trim()] : []);
		return new Map(await Promise.all(names.map(async name => [name, parseOllamaShowResponse(await fetchJsonWithTimeout(`${root}/api/show`, { 'Content-Type': 'application/json' }, 3000, { model: name }))] as const)));
	}

	async scanLocalRuntimes(): Promise<{ readonly ollama: number; readonly lmstudio: number }> {
		const providers = new Map(this.mergedProviders().map(p => [p.id, p]));
		const ollamaUrl = providers.get('ollama')?.baseUrl ?? 'http://127.0.0.1:11434/v1';
		const ollamaRoot = ollamaUrl.replace(/\/v1\/?$/, '');
		const lmStudioUrl = providers.get('lmstudio')?.baseUrl ?? 'http://127.0.0.1:1234/v1';

		const [ollamaJson, lmStudioJson] = await Promise.all([
			isLoopbackEndpoint(ollamaRoot) ? fetchJsonWithTimeout(`${ollamaRoot}/api/tags`, {}, 2000) : Promise.resolve(undefined),
			isLoopbackEndpoint(lmStudioUrl) ? fetchJsonWithTimeout(`${lmStudioUrl}/models`, {}, 2000) : Promise.resolve(undefined)
		]);

		const ollamaModels = parseOllamaTagsResponse(ollamaJson, await this.ollamaDetails(ollamaRoot, ollamaJson));
		const lmStudioModels = parseOpenAiModelsResponse(lmStudioJson, 'lmstudio', 'LM Studio');
		this.discoveredLocal.set('ollama', ollamaModels);
		this.discoveredLocal.set('lmstudio', lmStudioModels);
		this.notifyChanged();
		return { ollama: ollamaModels.length, lmstudio: lmStudioModels.length };
	}

	async connectProvider(providerId: string): Promise<string | undefined> {
		const provider = this.mergedProviders().find(p => p.id === providerId);
		if (!provider) {
			return undefined;
		}
		if (provider.authKind === 'none') {
			const counts = await this.scanLocalRuntimes();
			return l10n.t('Scanned local runtimes: {0} Ollama model(s), {1} LM Studio model(s).', counts.ollama, counts.lmstudio);
		}
		if (provider.authKind === 'githubOAuth') {
			try {
				const session = await authentication.getSession('github', ['read:user'], { createIfNone: true });
				this.notifyChanged();
				return session
					? l10n.t('Connected GitHub Models as {0}. Models are now available in Chat & Agent View.', session.account.label)
					: l10n.t('GitHub sign-in was cancelled.');
			} catch {
				return l10n.t('Could not start GitHub sign-in in this window.');
			}
		}
		const preset = findPreset(provider.id);
		const openPortalLabel = preset?.keyPortalUrl ? l10n.t('Open API Keys Page') : undefined;
		if (openPortalLabel && preset?.keyPortalUrl) {
			const choice = await window.showQuickPick(
				[
					{ label: l10n.t('$(key) Enter {0} API key', provider.name), action: 'enter' as const },
					{ label: `$(link-external) ${openPortalLabel}`, description: preset.keyPortalUrl, action: 'portal' as const }
				],
				{ placeHolder: l10n.t('Connect {0} — key is stored encrypted in your OS credential store', provider.name) }
			);
			if (!choice) {
				return undefined;
			}
			if (choice.action === 'portal') {
				await env.openExternal(Uri.parse(preset.keyPortalUrl));
			}
		}
		const apiKey = await window.showInputBox({
			title: l10n.t('Connect {0}', provider.name),
			prompt: l10n.t('Paste your {0} API key (stored encrypted in OS SecretStorage, never in settings.json)', provider.name),
			password: true,
			ignoreFocusOut: true,
			validateInput: val => val.trim().length < 8 ? l10n.t('Enter a valid API key.') : undefined
		});
		if (!apiKey) {
			return undefined;
		}
		await this.context.secrets.store(secretKeyFor(provider.id), apiKey.trim());
		if (provider.id === OPENROUTER) {
			const read = await this.readOpenRouter();
			this.notifyChanged();
			return read
				? l10n.t('Connected OpenRouter. {0} models are ready in the model picker.', this.offeredOpenRouter().length)
				: l10n.t('The key is saved, but OpenRouter did not send its model list. Check the key and that this computer is online.');
		}
		this.notifyChanged();
		return l10n.t('Connected {0}. Models are now available in VS Code Chat & Agent View.', provider.name);
	}

	async disconnectProvider(providerId: string): Promise<string> {
		await this.context.secrets.delete(secretKeyFor(providerId));
		this.notifyChanged();
		return l10n.t('Removed stored API key for {0}.', providerId);
	}

	async addCustomModel(entry: CustomModelEntry, optionalApiKey?: string): Promise<void> {
		const cfg = workspace.getConfiguration('cloudforge.ai');
		const existing = this.getCustomModels().filter(m => !(m.providerId === entry.providerId && m.id === entry.id));
		existing.push(entry);
		await cfg.update('customModels', existing, ConfigurationTarget.Global);
		if (optionalApiKey && optionalApiKey.trim().length > 0) {
			await this.context.secrets.store(secretKeyFor(entry.providerId), optionalApiKey.trim());
		}
		this.notifyChanged();
	}

	async removeCustomModel(providerId: string, modelId: string): Promise<boolean> {
		const models = this.getCustomModels();
		const remaining = models.filter(m => !(m.providerId === providerId && m.id === modelId));
		if (remaining.length === models.length) { return false; }
		const exclusive = ownsCustomModelKey(models, this.configuredProviders(), providerId, modelId);
		const confirm = l10n.t('Remove');
		const detail = exclusive ? l10n.t('Any stored key for this model will also be deleted.') : l10n.t('The provider and any shared key will be retained.');
		if (await window.showWarningMessage(l10n.t('Remove model {0}?', modelId), { modal: true, detail }, confirm) !== confirm) { return false; }
		if (JSON.stringify(models) !== JSON.stringify(this.getCustomModels()) || exclusive !== ownsCustomModelKey(models, this.configuredProviders(), providerId, modelId)) {
			throw new Error(l10n.t('Model configuration changed. Try again.'));
		}
		if (exclusive) { await this.context.secrets.delete(secretKeyFor(providerId)); }
		await workspace.getConfiguration('cloudforge.ai').update('customModels', remaining, ConfigurationTarget.Global);
		this.notifyChanged();
		return true;
	}

	async promptAddCustomModel(): Promise<string | undefined> {
		const modelId = await window.showInputBox({
			title: l10n.t('Add Custom / Local AI Model — Model ID'),
			prompt: l10n.t('Exact model identifier sent to the API (e.g. qwen2.5-coder:14b, llama-3.3-70b, gpt-4.1)'),
			placeHolder: 'qwen2.5-coder:14b'
		});
		if (!modelId?.trim()) {
			return undefined;
		}
		const baseUrl = await window.showInputBox({
			title: l10n.t('Endpoint Base URL'),
			prompt: l10n.t('Local loopback http://127.0.0.1:<port>/v1 or remote https://... OpenAI-compatible / Anthropic endpoint'),
			value: 'http://127.0.0.1:11434/v1',
			validateInput: val => validateProviderEndpointUrl(val) ? undefined : l10n.t('Use https:// for remote endpoints or http://127.0.0.1 / localhost for local runtimes.')
		});
		if (!baseUrl) {
			return undefined;
		}
		const validatedUrl = validateProviderEndpointUrl(baseUrl);
		if (!validatedUrl) {
			return undefined;
		}
		const defaultAuth: AiAuthKind = isLoopbackEndpoint(validatedUrl) ? 'none' : 'apiKey';
		const authPick = await window.showQuickPick(
			[
				{ label: l10n.t('No authentication (local runtime)'), authKind: 'none' as const },
				{ label: l10n.t('API key (stored encrypted in OS SecretStorage)'), authKind: 'apiKey' as const }
			],
			{ placeHolder: defaultAuth === 'none' ? l10n.t('Loopback detected — No auth recommended') : l10n.t('Choose authentication mode') }
		);
		if (!authPick) {
			return undefined;
		}
		const providerId = `custom-${modelId.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'model'}`;
		let apiKey: string | undefined;
		if (authPick.authKind === 'apiKey') {
			apiKey = await window.showInputBox({
				title: l10n.t('API Key for {0}', modelId.trim()),
				password: true,
				ignoreFocusOut: true
			});
			if (!apiKey?.trim()) {
				return undefined;
			}
		}
		await this.addCustomModel({
			id: modelId.trim(),
			name: modelId.trim(),
			providerId,
			baseUrl: validatedUrl,
			apiFormat: 'openai',
			authKind: authPick.authKind,
			maxInputTokens: 65536,
			maxOutputTokens: 8192,
			toolCalling: true
		}, apiKey);
		return l10n.t('Added custom model "{0}" ({1}). It is now selectable in VS Code Chat & Agent View.', modelId.trim(), validatedUrl);
	}

	async provideLanguageModelChatInformation(
		_options: PrepareLanguageModelChatModelOptions,
		_token: CancellationToken
	): Promise<LanguageModelChatInformation[]> {
		// Swapped in at the end: a chat that is being answered must not lose its model while the list is read.
		const targets = new Map<string, ResolvedModelTarget>();
		const providers = this.mergedProviders();
		const providerMap = new Map(providers.map(p => [p.id, p]));
		const infos: LanguageModelChatInformation[] = [];

		const pushTarget = (target: ResolvedModelTarget, detail: string) => {
			if (targets.has(target.fullId)) {
				return;
			}
			targets.set(target.fullId, target);
			infos.push({
				id: target.fullId,
				name: target.displayName,
				family: target.modelId,
				version: '1.0',
				detail,
				tooltip: `${target.displayName} (${target.baseUrl})`,
				maxInputTokens: target.maxInputTokens,
				maxOutputTokens: target.maxOutputTokens,
				capabilities: { toolCalling: target.toolCalling, imageInput: !!target.pictures }
			});
		};

		// 1. Discovered local models (Ollama, LM Studio).
		for (const [providerId, models] of this.discoveredLocal.entries()) {
			const provider = providerMap.get(providerId);
			if (!provider || !provider.enabled) {
				continue;
			}
			for (const m of models) {
				pushTarget({
					fullId: `${providerId}/${m.id}`,
					modelId: m.id,
					providerId,
					displayName: m.name,
					baseUrl: provider.baseUrl,
					apiFormat: provider.apiFormat,
					authKind: provider.authKind,
					maxInputTokens: m.maxInputTokens,
					maxOutputTokens: m.maxOutputTokens,
					toolCalling: m.toolCalling,
					pictures: m.pictures,
					sizeBytes: m.sizeBytes
				}, l10n.t('Local'));
			}
		}

		// 2. Preset models for connected cloud providers.
		for (const preset of AI_PROVIDER_PRESETS) {
			const provider = providerMap.get(preset.id);
			const models: readonly (OpenRouterModel | (typeof preset.defaultModels)[number])[] = preset.id === OPENROUTER ? this.offeredOpenRouter() : preset.defaultModels;
			if (!provider || !provider.enabled || models.length === 0) {
				continue;
			}
			const auth = await this.hasAuthForProvider(provider);
			if (!auth.connected) {
				continue;
			}
			for (const m of models) {
				const routed = 'inputPrice' in m;
				pushTarget({
					fullId: `${provider.id}/${m.id}`,
					modelId: m.id,
					providerId: provider.id,
					displayName: routed ? `${m.name} (OpenRouter)` : m.name,
					baseUrl: provider.baseUrl,
					apiFormat: provider.apiFormat,
					authKind: provider.authKind,
					maxInputTokens: m.maxInputTokens,
					maxOutputTokens: m.maxOutputTokens,
					toolCalling: routed || m.toolCalling,
					pictures: m.pictures,
					...(routed ? { price: priceText(m) } : {})
				}, routed ? priceText(m) : provider.name);
			}
		}

		// 3. User-added custom & local models from `cloudforge.ai.customModels`.
		for (const custom of this.getCustomModels()) {
			const provider = providerMap.get(custom.providerId);
			if (provider && !provider.enabled) { continue; }
			const baseUrl = custom.baseUrl ?? provider?.baseUrl;
			if (!baseUrl) {
				continue;
			}
			const apiFormat = custom.apiFormat ?? provider?.apiFormat ?? 'openai';
			const authKind = custom.authKind ?? provider?.authKind ?? (isLoopbackEndpoint(baseUrl) ? 'none' : 'apiKey');
			pushTarget({
				fullId: `${custom.providerId}/${custom.id}`,
				modelId: custom.id,
				providerId: custom.providerId,
				displayName: custom.name,
				baseUrl,
				apiFormat,
				authKind,
				maxInputTokens: custom.maxInputTokens,
				maxOutputTokens: custom.maxOutputTokens,
				toolCalling: custom.toolCalling
			}, isLoopbackEndpoint(baseUrl) ? l10n.t('Custom Local') : l10n.t('Custom'));
		}

		this.resolvedTargets = targets;
		modelFacts.clear();
		for (const target of targets.values()) {
			modelFacts.set(target.fullId, {
				local: isLoopbackEndpoint(target.baseUrl), toolCalling: target.toolCalling, pictures: target.pictures, maxOutputTokens: target.maxOutputTokens, sizeBytes: target.sizeBytes,
				source: providerMap.get(target.providerId)?.name ?? target.providerId, modelId: target.modelId, ...(target.price ? { price: target.price } : {})
			});
		}
		return infos;
	}

	async provideLanguageModelChatResponse(
		model: LanguageModelChatInformation,
		messages: readonly LanguageModelChatRequestMessage[],
		options: ProvideLanguageModelChatResponseOptions,
		progress: Progress<LanguageModelResponsePart>,
		token: CancellationToken
	): Promise<void> {
		const target = this.resolvedTargets.get(model.id);
		if (!target) {
			throw new Error(`CloudForge model "${model.id}" is no longer configured.`);
		}
		if (token.isCancellationRequested) { return; }
		const secret = await this.resolveBearerOrKey(target.providerId, target.authKind, true);
		if (token.isCancellationRequested) { return; }
		if (!sameTarget(this.resolvedTargets.get(model.id), target)) { throw new Error(l10n.t('Model configuration changed. Select the model again.')); }
		if (target.authKind !== 'none' && !secret) {
			throw new Error(`Authentication required for ${target.displayName}. Connect it in CloudForge Learning Studio → AI Models.`);
		}

		const normalizedMessages = redactNormalizedMessages(normalizeMessages(messages));
		// A model without tool calling refuses a request that offers tools. It can still answer in words.
		const normalizedTools = target.toolCalling ? normalizeTools(options) : [];
		const controller = new AbortController();
		const cancelSub = token.onCancellationRequested(() => controller.abort());

		try {
			const ollama = target.apiFormat === 'openai' ? ollamaAddress(target.providerId, target.baseUrl) : undefined;
			if (ollama) {
				await this.streamOllama(target, ollama, secret, normalizedMessages, normalizedTools, progress, controller.signal);
			} else if (target.apiFormat === 'anthropic') {
				await this.streamAnthropic(target, secret ?? '', normalizedMessages, normalizedTools, progress, controller.signal, new ToolInputFeed(toolInputListener(options.modelOptions)));
			} else {
				await this.streamOpenAi(target, secret, normalizedMessages, normalizedTools, progress, controller.signal, new ToolInputFeed(toolInputListener(options.modelOptions)));
			}
		} finally {
			cancelSub.dispose();
		}
	}

	/** Loading a model takes from seconds to a minute. Started when the chat opens, it is over before the question is written. */
	private async loadLocal(id: string): Promise<number | undefined> {
		const target = this.resolvedTargets.get(id);
		const root = target?.apiFormat === 'openai' && isLoopbackEndpoint(target.baseUrl) ? ollamaAddress(target.providerId, target.baseUrl) : undefined;
		if (!target || !root) { return undefined; }
		const loaded = `${root} ${target.modelId}`;
		const body = buildOllamaLoadPayload(target.modelId, target.maxInputTokens, this.ollamaContexts.get(loaded));
		this.ollamaContexts.set(loaded, body.options.num_ctx);
		const secret = await this.resolveBearerOrKey(target.providerId, target.authKind, false);
		const headers = { 'Content-Type': 'application/json', ...(secret ? { Authorization: `Bearer ${secret}` } : {}) };
		const response = await fetch(`${root}/api/chat`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
		await response.text();
		if (!response.ok) { return undefined; }
		const running = await fetch(`${root}/api/ps`, { headers, signal: AbortSignal.timeout(5000) });
		return running.ok ? ollamaOnGraphicsCard(await running.json(), target.modelId) : undefined;
	}

	private async streamOllama(
		target: ResolvedModelTarget,
		root: string,
		bearer: string | undefined,
		messages: readonly NormalizedChatMessage[],
		tools: readonly NormalizedToolDef[],
		progress: Progress<LanguageModelResponsePart | LanguageModelThinkingPart>,
		signal: AbortSignal
	): Promise<void> {
		const loaded = `${root} ${target.modelId}`;
		const context = ollamaContext(JSON.stringify([messages, tools]).length, target.maxOutputTokens, target.maxInputTokens, this.ollamaContexts.get(loaded));
		this.ollamaContexts.set(loaded, context);
		const body = buildOllamaChatPayload(target.modelId, messages, tools, target.maxOutputTokens, context);
		const response = await openStream(target.displayName, `${root}/api/chat`, { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body, signal);
		let answered = false;
		for await (const line of streamLines(target.displayName, response)) {
			const part = parseOllamaLine(line);
			if (!part) { continue; }
			if (part.error) { throw new Error(l10n.t('{0} stopped answering: {1}', target.displayName, part.error)); }
			if (part.thinking) { progress.report(new LanguageModelThinkingPart(part.thinking)); }
			if (part.text) { progress.report(new LanguageModelTextPart(part.text)); }
			for (const call of part.toolCalls ?? []) {
				// Ollama gives tool calls no id. The conversation needs one that is never used twice.
				progress.report(new LanguageModelToolCallPart(`call_${randomUUID().replace(/-/g, '').slice(0, 24)}`, call.name, call.input));
			}
			answered ||= !!part.text || !!part.toolCalls;
			if (part.done === 'length' && !answered) {
				throw new Error(l10n.t('{0} ran out of room while it was still thinking. Ask for something smaller, or choose a larger model.', target.displayName));
			}
		}
	}

	private async streamOpenAi(
		target: ResolvedModelTarget,
		bearer: string | undefined,
		messages: readonly NormalizedChatMessage[],
		tools: readonly NormalizedToolDef[],
		progress: Progress<LanguageModelResponsePart | LanguageModelThinkingPart>,
		signal: AbortSignal,
		feed: ToolInputFeed
	): Promise<void> {
		const headers: Record<string, string> = { 'Content-Type': 'application/json' };
		if (bearer) {
			headers.Authorization = `Bearer ${bearer}`;
		}
		const body = {
			...buildOpenAiChatPayload(target.modelId, messages, tools, target.maxOutputTokens),
			...(isOpenRouter(target.baseUrl) ? openRouterOptions(target.modelId, this.openRouterSettings(), tools.length > 0) : {})
		};
		const response = await openStream(target.displayName, `${target.baseUrl}/chat/completions`, headers, body, signal);
		const pendingToolCalls = new Map<number, { id: string; name: string; args: string }>();
		let truncated = false;

		for await (const line of streamLines(target.displayName, response)) {
			const parsed = parseOpenAiSseLine(line);
			if (!parsed) {
				continue;
			}
			if (parsed.truncated) {
				truncated = true;
			}
			if (parsed.thinking) {
				progress.report(new LanguageModelThinkingPart(parsed.thinking));
			}
			if (parsed.text) {
				progress.report(new LanguageModelTextPart(parsed.text));
			}
			for (const tc of parsed.toolCallDeltas ?? []) {
				const acc = pendingToolCalls.get(tc.index) ?? { id: tc.id ?? `call_${randomUUID().replace(/-/g, '').slice(0, 24)}`, name: tc.name ?? '', args: '' };
				if (tc.id) {
					acc.id = tc.id;
				}
				if (tc.name) {
					acc.name = tc.name;
				}
				if (tc.argumentsChunk) {
					acc.args += tc.argumentsChunk;
				}
				pendingToolCalls.set(tc.index, acc);
				feed.grown(acc);
			}
		}

		for (const tc of pendingToolCalls.values()) {
			if (!tc.name) {
				continue;
			}
			progress.report(new LanguageModelToolCallPart(tc.id, tc.name, toolInput(tc.name, tc.args, truncated)));
		}
	}

	private async streamAnthropic(
		target: ResolvedModelTarget,
		apiKey: string,
		messages: readonly NormalizedChatMessage[],
		tools: readonly NormalizedToolDef[],
		progress: Progress<LanguageModelResponsePart | LanguageModelThinkingPart>,
		signal: AbortSignal,
		feed: ToolInputFeed
	): Promise<void> {
		const body = buildAnthropicChatPayload(target.modelId, messages, tools, target.maxOutputTokens);
		const response = await openStream(target.displayName, `${target.baseUrl}/messages`, {
			'Content-Type': 'application/json',
			'x-api-key': apiKey,
			'anthropic-version': '2023-06-01'
		}, body, signal);
		const pendingTools = new Map<number, { id: string; name: string; args: string }>();
		let truncated = false;

		for await (const line of streamLines(target.displayName, response)) {
			const evt = parseAnthropicSseLine(line);
			if (!evt) {
				continue;
			}
			if (evt.truncated) {
				truncated = true;
			}
			if (evt.thinking) {
				progress.report(new LanguageModelThinkingPart(evt.thinking));
			}
			if (evt.text) {
				progress.report(new LanguageModelTextPart(evt.text));
			}
			if (evt.toolStart) {
				pendingTools.set(evt.toolStart.index, { id: evt.toolStart.id, name: evt.toolStart.name, args: '' });
			}
			if (evt.toolInputDelta) {
				const acc = pendingTools.get(evt.toolInputDelta.index);
				if (acc) {
					acc.args += evt.toolInputDelta.partialJson;
					feed.grown(acc);
				}
			}
		}

		for (const tc of pendingTools.values()) {
			progress.report(new LanguageModelToolCallPart(tc.id, tc.name, toolInput(tc.name, tc.args, truncated)));
		}
	}

	async provideTokenCount(_model: LanguageModelChatInformation, text: string | LanguageModelChatRequestMessage): Promise<number> {
		if (typeof text === 'string') {
			return Math.ceil(text.length / 4);
		}
		return estimateMessageTokens(normalizeMessages([text]));
	}

	dispose(): void {
		for (const d of this.disposables) {
			d.dispose();
		}
		this.changeEmitter.dispose();
		this.stateChangeEmitter.dispose();
	}
}
