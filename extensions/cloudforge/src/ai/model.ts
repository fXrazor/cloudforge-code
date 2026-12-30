/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pure data models, URL/security validators, preset registry, model discovery parsers,
// and OpenAI/Anthropic chat + SSE stream formatters for CloudForge AI Providers.
// Zero `vscode` imports so every function is unit-tested directly with `node --test`.

export type AiAuthKind = 'none' | 'apiKey' | 'githubOAuth';
export type AiApiFormat = 'openai' | 'anthropic';

export interface AiProviderPreset {
	readonly id: string;
	readonly name: string;
	readonly kind: 'local' | 'cloud';
	readonly apiFormat: AiApiFormat;
	readonly authKind: AiAuthKind;
	readonly defaultBaseUrl: string;
	readonly defaultModels: readonly { readonly id: string; readonly name: string; readonly maxInputTokens: number; readonly maxOutputTokens: number; readonly toolCalling: boolean; /** It can look at pictures. */ readonly pictures?: boolean }[];
	readonly keyPortalUrl?: string;
	readonly description: string;
	/** Shown in the Popular providers list; others sit under "Show more providers". */
	readonly popular?: boolean;
}

export interface AiProviderConfig {
	readonly id: string;
	readonly name: string;
	readonly baseUrl: string;
	readonly apiFormat: AiApiFormat;
	readonly authKind: AiAuthKind;
	readonly enabled: boolean;
}

export interface CustomModelEntry {
	readonly id: string;
	readonly name: string;
	readonly providerId: string;
	readonly baseUrl?: string;
	readonly apiFormat?: AiApiFormat;
	readonly authKind?: AiAuthKind;
	readonly maxInputTokens: number;
	readonly maxOutputTokens: number;
	readonly toolCalling: boolean;
}

export interface DiscoveredModel {
	readonly id: string;
	readonly name: string;
	readonly providerId: string;
	readonly maxInputTokens: number;
	readonly maxOutputTokens: number;
	readonly toolCalling: boolean;
	/** It can look at pictures. */
	readonly pictures?: boolean;
	/** The size of the model's file, for models that run on this computer. */
	readonly sizeBytes?: number;
}

/** What CloudForge knows about a model it offers and VS Code's model API does not pass on. */
export interface ModelFacts {
	/** It runs on this computer, so its speed depends on this computer. */
	readonly local: boolean;
	readonly toolCalling: boolean;
	/** It can look at pictures. */
	readonly pictures?: boolean;
	readonly maxOutputTokens: number;
	readonly sizeBytes?: number;
	/** The provider's name, such as OpenRouter or Ollama. */
	readonly source: string;
	/** The provider's own id of the model. */
	readonly modelId: string;
	/** What it costs, where the provider says so. */
	readonly price?: string;
}

/** Facts by `provider/model`, the id VS Code knows the model by. Filled each time the models are listed. */
export const modelFacts = new Map<string, ModelFacts>();

/** Loads a model on this computer into memory ahead of the first message, and answers how much of it the graphics card holds. */
export const localModels: { load?: (id: string) => Promise<number | undefined> } = {};

export interface AiProviderView {
	readonly id: string;
	readonly name: string;
	readonly kind: 'local' | 'cloud' | 'custom';
	readonly baseUrl: string;
	readonly apiFormat: AiApiFormat;
	readonly authKind: AiAuthKind;
	readonly enabled: boolean;
	readonly connected: boolean;
	readonly authDetail: string;
	readonly keyPortalUrl?: string;
	readonly modelCount: number;
	readonly description: string;
	/** Shown in the Popular providers list; others sit under "Show more providers". */
	readonly popular?: boolean;
}

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
	{
		id: 'ollama',
		name: 'Ollama (Local)',
		kind: 'local',
		apiFormat: 'openai',
		authKind: 'none',
		defaultBaseUrl: 'http://127.0.0.1:11434/v1',
		defaultModels: [],
		description: 'Auto-discovers models running locally in Ollama with zero API key setup.'
	},
	{
		id: 'lmstudio',
		name: 'LM Studio (Local)',
		kind: 'local',
		apiFormat: 'openai',
		authKind: 'none',
		defaultBaseUrl: 'http://127.0.0.1:1234/v1',
		defaultModels: [],
		description: 'Connects to LM Studio local server on 127.0.0.1:1234 with zero auth.'
	},
	{
		id: 'github-models',
		name: 'GitHub Models',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'githubOAuth',
		defaultBaseUrl: 'https://models.inference.ai.azure.com',
		defaultModels: [
			{ id: 'gpt-4o', name: 'GPT-4o (GitHub Models)', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true, pictures: true },
			{ id: 'gpt-4o-mini', name: 'GPT-4o mini (GitHub Models)', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true, pictures: true }
		],
		description: 'One-click sign-in using your GitHub account (no manual API key needed).'
	},
	{
		id: 'openai',
		name: 'OpenAI',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.openai.com/v1',
		defaultModels: [
			{ id: 'gpt-4.1', name: 'GPT-4.1', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true, pictures: true },
			{ id: 'gpt-4.1-mini', name: 'GPT-4.1 mini', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true, pictures: true },
			{ id: 'o4-mini', name: 'o4-mini', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true, pictures: true }
		],
		keyPortalUrl: 'https://platform.openai.com/api-keys',
		description: 'Direct OpenAI API with encrypted OS credential storage.'
	},
	{
		id: 'anthropic',
		name: 'Anthropic (Claude)',
		kind: 'cloud',
		apiFormat: 'anthropic',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.anthropic.com/v1',
		defaultModels: [
			{ id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', maxInputTokens: 200000, maxOutputTokens: 16384, toolCalling: true, pictures: true },
			{ id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', maxInputTokens: 200000, maxOutputTokens: 8192, toolCalling: true, pictures: true }
		],
		keyPortalUrl: 'https://console.anthropic.com/settings/keys',
		description: 'Native Anthropic Messages API with tool calling and encrypted key storage.'
	},
	{
		id: 'gemini',
		name: 'Google Gemini',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
		defaultModels: [
			{ id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', maxInputTokens: 1000000, maxOutputTokens: 65536, toolCalling: true, pictures: true },
			{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', maxInputTokens: 1000000, maxOutputTokens: 65536, toolCalling: true, pictures: true }
		],
		keyPortalUrl: 'https://aistudio.google.com/apikey',
		description: 'Google AI Studio Gemini models via OpenAI-compatible endpoint.'
	},
	{
		id: 'openrouter',
		name: 'OpenRouter',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://openrouter.ai/api/v1',
		// Read from OpenRouter, see openRouter.ts.
		defaultModels: [],
		keyPortalUrl: 'https://openrouter.ai/keys',
		description: 'One key for the models of many makers, with their real limits and prices.',
		popular: true
	},
	{
		id: 'vercel-ai-gateway',
		name: 'Vercel AI Gateway',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://ai-gateway.vercel.sh/v1',
		defaultModels: [
			{ id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4 (Vercel)', maxInputTokens: 200000, maxOutputTokens: 16384, toolCalling: true, pictures: true },
			{ id: 'openai/gpt-4.1', name: 'GPT-4.1 (Vercel)', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true, pictures: true },
			{ id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro (Vercel)', maxInputTokens: 1000000, maxOutputTokens: 65536, toolCalling: true, pictures: true }
		],
		keyPortalUrl: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%2Fapi-keys',
		description: 'Unified access to AI models with smart routing.',
		popular: true
	},
	{
		id: 'xai',
		name: 'xAI (Grok)',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.x.ai/v1',
		defaultModels: [
			{ id: 'grok-3', name: 'Grok 3', maxInputTokens: 131072, maxOutputTokens: 16384, toolCalling: true },
			{ id: 'grok-3-mini', name: 'Grok 3 Mini', maxInputTokens: 131072, maxOutputTokens: 16384, toolCalling: true }
		],
		keyPortalUrl: 'https://console.x.ai/',
		description: 'Grok models via xAI API.',
		popular: false
	},
	{
		id: 'groq',
		name: 'Groq',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.groq.com/openai/v1',
		defaultModels: [
			{ id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B (Groq)', maxInputTokens: 128000, maxOutputTokens: 32768, toolCalling: true },
			{ id: 'qwen/qwen3-32b', name: 'Qwen 3 32B (Groq)', maxInputTokens: 131072, maxOutputTokens: 16384, toolCalling: true }
		],
		keyPortalUrl: 'https://console.groq.com/keys',
		description: 'Fast open-weight inference via Groq.',
		popular: false
	},
	{
		id: 'mistral',
		name: 'Mistral AI',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.mistral.ai/v1',
		defaultModels: [
			{ id: 'mistral-large-latest', name: 'Mistral Large', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true },
			{ id: 'devstral-medium-latest', name: 'Devstral Medium', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true }
		],
		keyPortalUrl: 'https://console.mistral.ai/api-keys',
		description: 'Mistral and Devstral coding models.',
		popular: false
	},
	{
		id: 'deepseek',
		name: 'DeepSeek',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.deepseek.com/v1',
		defaultModels: [
			{ id: 'deepseek-chat', name: 'DeepSeek Chat', maxInputTokens: 128000, maxOutputTokens: 8192, toolCalling: true },
			{ id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', maxInputTokens: 128000, maxOutputTokens: 8192, toolCalling: true }
		],
		keyPortalUrl: 'https://platform.deepseek.com/api_keys',
		description: 'DeepSeek chat and reasoning models.',
		popular: false
	},
	{
		id: 'together',
		name: 'Together AI',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.together.xyz/v1',
		defaultModels: [
			{ id: 'Qwen/Qwen2.5-Coder-32B-Instruct', name: 'Qwen 2.5 Coder 32B (Together)', maxInputTokens: 32768, maxOutputTokens: 8192, toolCalling: true },
			{ id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', name: 'Llama 3.3 70B Turbo (Together)', maxInputTokens: 128000, maxOutputTokens: 8192, toolCalling: true }
		],
		keyPortalUrl: 'https://api.together.xyz/settings/api-keys',
		description: 'Open-weight models hosted on Together AI.',
		popular: false
	},
	{
		id: 'fireworks',
		name: 'Fireworks AI',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
		defaultModels: [
			{ id: 'accounts/fireworks/models/deepseek-v3', name: 'DeepSeek V3 (Fireworks)', maxInputTokens: 128000, maxOutputTokens: 16384, toolCalling: true }
		],
		keyPortalUrl: 'https://fireworks.ai/account/api-keys',
		description: 'Low-latency inference on Fireworks AI.',
		popular: false
	},
	{
		id: 'cerebras',
		name: 'Cerebras',
		kind: 'cloud',
		apiFormat: 'openai',
		authKind: 'apiKey',
		defaultBaseUrl: 'https://api.cerebras.ai/v1',
		defaultModels: [
			{ id: 'qwen-3-32b', name: 'Qwen 3 32B (Cerebras)', maxInputTokens: 65536, maxOutputTokens: 16384, toolCalling: true },
			{ id: 'llama-3.3-70b', name: 'Llama 3.3 70B (Cerebras)', maxInputTokens: 65536, maxOutputTokens: 16384, toolCalling: true }
		],
		keyPortalUrl: 'https://cloud.cerebras.ai/',
		description: 'High-speed inference via Cerebras Cloud.',
		popular: false
	}
];

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const MODEL_ID_PATTERN = /^[A-Za-z0-9._:/@-]{1,128}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates a provider base URL:
 * - Allows `https://` for any non-credentialed remote or local host.
 * - Allows `http://` ONLY for loopback addresses (`127.0.0.1`, `localhost`, `[::1]`) so local
 *   model runtimes (Ollama, LM Studio, vLLM, llama.cpp) work seamlessly without weakening
 *   transport security for remote API keys.
 * - Strips trailing slashes for deterministic path joining.
 */
export function validateProviderEndpointUrl(raw: string): string | undefined {
	const trimmed = raw.trim();
	if (trimmed.length === 0 || trimmed.length > 512 || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
		return undefined;
	}
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return undefined;
	}
	if (parsed.username !== '' || parsed.password !== '') {
		return undefined;
	}
	if (parsed.protocol === 'https:') {
		return trimmed.replace(/\/+$/, '');
	}
	if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
		return trimmed.replace(/\/+$/, '');
	}
	return undefined;
}

export function isLoopbackEndpoint(raw: string): boolean {
	try {
		const parsed = new URL(raw);
		return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
	} catch {
		return false;
	}
}

export function findPreset(id: string): AiProviderPreset | undefined {
	return AI_PROVIDER_PRESETS.find(p => p.id === id);
}

export function sanitizeProvidersConfig(raw: unknown): AiProviderConfig[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const seen = new Set<string>();
	const out: AiProviderConfig[] = [];
	for (const item of raw.slice(0, 32)) {
		if (!isRecord(item)) {
			continue;
		}
		const id = typeof item.id === 'string' ? item.id.trim().toLowerCase() : '';
		const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
		const baseUrl = typeof item.baseUrl === 'string' ? validateProviderEndpointUrl(item.baseUrl) : undefined;
		const apiFormat: AiApiFormat = item.apiFormat === 'anthropic' ? 'anthropic' : 'openai';
		const authKind: AiAuthKind = item.authKind === 'none' || item.authKind === 'githubOAuth' || item.authKind === 'apiKey'
			? item.authKind
			: (baseUrl && isLoopbackEndpoint(baseUrl) ? 'none' : 'apiKey');
		if (!PROVIDER_ID_PATTERN.test(id) || !name || !baseUrl || seen.has(id)) {
			continue;
		}
		seen.add(id);
		out.push({
			id,
			name,
			baseUrl,
			apiFormat,
			authKind,
			enabled: item.enabled !== false
		});
	}
	return out;
}

export function sanitizeCustomModels(raw: unknown): CustomModelEntry[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const seen = new Set<string>();
	const out: CustomModelEntry[] = [];
	for (const item of raw.slice(0, 64)) {
		if (!isRecord(item)) {
			continue;
		}
		const id = typeof item.id === 'string' ? item.id.trim() : '';
		const name = typeof item.name === 'string' && item.name.trim().length > 0 ? item.name.trim().slice(0, 100) : id;
		const providerId = typeof item.providerId === 'string' && PROVIDER_ID_PATTERN.test(item.providerId.trim().toLowerCase())
			? item.providerId.trim().toLowerCase()
			: 'custom';
		const baseUrl = typeof item.baseUrl === 'string' && item.baseUrl.trim().length > 0
			? validateProviderEndpointUrl(item.baseUrl)
			: undefined;
		if (typeof item.baseUrl === 'string' && item.baseUrl.trim().length > 0 && !baseUrl) {
			continue;
		}
		const apiFormat: AiApiFormat | undefined = item.apiFormat === 'anthropic' ? 'anthropic' : item.apiFormat === 'openai' ? 'openai' : undefined;
		const authKind: AiAuthKind | undefined = item.authKind === 'none' || item.authKind === 'apiKey' || item.authKind === 'githubOAuth'
			? item.authKind
			: undefined;
		const maxInputTokens = typeof item.maxInputTokens === 'number' && Number.isFinite(item.maxInputTokens) && item.maxInputTokens >= 1024 && item.maxInputTokens <= 2_000_000
			? Math.floor(item.maxInputTokens)
			: 65536;
		const maxOutputTokens = typeof item.maxOutputTokens === 'number' && Number.isFinite(item.maxOutputTokens) && item.maxOutputTokens >= 256 && item.maxOutputTokens <= 200_000
			? Math.floor(item.maxOutputTokens)
			: 8192;
		const key = `${providerId}:${id}`;
		if (!MODEL_ID_PATTERN.test(id) || seen.has(key)) {
			continue;
		}
		seen.add(key);
		out.push({
			id,
			name,
			providerId,
			...(baseUrl ? { baseUrl } : {}),
			...(apiFormat ? { apiFormat } : {}),
			...(authKind ? { authKind } : {}),
			maxInputTokens,
			maxOutputTokens,
			toolCalling: item.toolCalling !== false
		});
	}
	return out;
}

/** An Ollama model's context, when CloudForge asks for it. More would need more memory than most computers have to spare. */
const OLLAMA_MAX_CONTEXT = 32768;

export interface OllamaDetails {
	readonly capabilities?: readonly string[];
	readonly contextLength?: number;
}

/** What `/api/show` says about one model. Older Ollama versions leave this out of `/api/tags`. */
export function parseOllamaShowResponse(payload: unknown): OllamaDetails {
	if (!isRecord(payload)) {
		return {};
	}
	const info = isRecord(payload.model_info) ? payload.model_info : {};
	const contextLength = Object.entries(info).find(([key, value]) => key.endsWith('.context_length') && typeof value === 'number')?.[1] as number | undefined;
	return {
		...(Array.isArray(payload.capabilities) ? { capabilities: payload.capabilities.filter((c): c is string => typeof c === 'string') } : {}),
		...(contextLength ? { contextLength } : {})
	};
}

/** The models in `/api/tags` that can hold a conversation. `shown` adds what `/api/show` said, by model name. */
export function parseOllamaTagsResponse(payload: unknown, shown: ReadonlyMap<string, OllamaDetails> = new Map()): DiscoveredModel[] {
	if (!isRecord(payload) || !Array.isArray(payload.models)) {
		return [];
	}
	const out: DiscoveredModel[] = [];
	for (const entry of payload.models.slice(0, 64)) {
		if (!isRecord(entry) || typeof entry.name !== 'string') {
			continue;
		}
		const id = entry.name.trim();
		if (!MODEL_ID_PATTERN.test(id)) {
			continue;
		}
		const details = isRecord(entry.details) ? entry.details : {};
		const extra = shown.get(id);
		const capabilities = Array.isArray(entry.capabilities) ? entry.capabilities : extra?.capabilities;
		if (capabilities?.length && !capabilities.includes('completion')) {
			continue; // An embedding model cannot answer.
		}
		const contextLength = typeof details.context_length === 'number' && details.context_length > 0 ? details.context_length : extra?.contextLength;
		const maxInputTokens = Math.min(contextLength ?? OLLAMA_MAX_CONTEXT, OLLAMA_MAX_CONTEXT);
		out.push({
			id,
			name: `${id} (Ollama)`,
			providerId: 'ollama',
			maxInputTokens,
			maxOutputTokens: Math.min(8192, Math.floor(maxInputTokens / 4)),
			toolCalling: capabilities?.length ? capabilities.includes('tools') : true,
			...(capabilities?.includes('vision') ? { pictures: true } : {}),
			...(typeof entry.size === 'number' && entry.size > 0 ? { sizeBytes: entry.size } : {})
		});
	}
	return out;
}

export function parseOpenAiModelsResponse(payload: unknown, providerId: string, suffix?: string): DiscoveredModel[] {
	if (!isRecord(payload) || !Array.isArray(payload.data)) {
		return [];
	}
	const out: DiscoveredModel[] = [];
	for (const entry of payload.data.slice(0, 64)) {
		if (!isRecord(entry) || typeof entry.id !== 'string') {
			continue;
		}
		const id = entry.id.trim();
		if (!MODEL_ID_PATTERN.test(id)) {
			continue;
		}
		out.push({
			id,
			name: suffix ? `${id} (${suffix})` : id,
			providerId,
			maxInputTokens: 65536,
			maxOutputTokens: 8192,
			toolCalling: true
		});
	}
	return out;
}

export interface NormalizedChatMessage {
	readonly role: 'system' | 'user' | 'assistant' | 'tool';
	readonly text: string;
	readonly toolCallId?: string;
	readonly toolCalls?: readonly { readonly id: string; readonly name: string; readonly argumentsJson: string }[];
	/** Only with the person's own messages. */
	readonly pictures?: readonly ChatPicture[];
}

/** A picture, its bytes in base64. */
export interface ChatPicture { readonly mime: string; readonly data: string }

/** What a picture costs at most with the usual providers, which make a larger one smaller. Its bytes say nothing about it. */
export const PICTURE_TOKENS = 1600;

/** Estimate only. Include tool arguments and results in the same character budget as text. */
export function estimateMessageTokens(messages: readonly NormalizedChatMessage[]): number {
	let chars = 0;
	for (const message of messages) {
		chars += message.text.length + (message.toolCallId?.length ?? 0) + (message.pictures?.length ?? 0) * PICTURE_TOKENS * 4;
		for (const call of message.toolCalls ?? []) {
			chars += call.name.length + call.id.length + call.argumentsJson.length;
		}
	}
	return Math.ceil(chars / 4);
}

export function ownsCustomModelKey(models: readonly CustomModelEntry[], providers: readonly AiProviderConfig[], providerId: string, modelId: string): boolean {
	const owners = models.filter(model => model.providerId === providerId);
	return owners.length === 1 && owners[0].id === modelId && !findPreset(providerId) && !providers.some(provider => provider.id === providerId);
}

const REDACTION_RULES: readonly [RegExp, string][] = [
	[/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
	[/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
	[/\b(AccountKey|SharedAccessKey)=([^;\s"'`]+)/gi, '$1=[REDACTED]'],
	[/([?&]sig=)([^&\s"'`]+)/gi, '$1[REDACTED]'],
	[/\b(?:ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[REDACTED_GITHUB_TOKEN]'],
	[/\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_API_KEY]'],
	[/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED_SLACK_TOKEN]'],
	[/(\b[a-z][a-z0-9+.-]*:\/\/)([^/\s:@"'`]+):([^/\s@"'`]+)@/gi, '$1[REDACTED]@'],
	[/\b([A-Za-z0-9_.-]*(?:password|passwd|secret|token))(["']?[ \t]*[:=][ \t]*)(["'])([^"'\r\n]{4,})\3/gi, '$1$2$3[REDACTED]$3']
];

export function redactSensitiveText(text: string): string {
	let result = text;
	for (const [pattern, replacement] of REDACTION_RULES) {
		result = result.replace(pattern, replacement);
	}
	return result;
}

export function redactNormalizedMessages(messages: readonly NormalizedChatMessage[]): NormalizedChatMessage[] {
	return messages.map(msg => ({
		...msg,
		text: redactSensitiveText(msg.text),
		...(msg.toolCalls ? {
			toolCalls: msg.toolCalls.map(tc => ({
				...tc,
				argumentsJson: redactSensitiveText(tc.argumentsJson)
			}))
		} : {})
	}));
}

export interface NormalizedToolDef {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: Record<string, unknown>;
}

export function buildOpenAiChatPayload(
	modelId: string,
	messages: readonly NormalizedChatMessage[],
	tools: readonly NormalizedToolDef[],
	maxOutputTokens: number
): Record<string, unknown> {
	const mapped = messages.map(msg => {
		if (msg.role === 'tool' && msg.toolCallId) {
			return { role: 'tool', tool_call_id: msg.toolCallId, content: msg.text };
		}
		if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
			return {
				role: 'assistant',
				content: msg.text || null,
				tool_calls: msg.toolCalls.map(tc => ({
					id: tc.id,
					type: 'function',
					function: { name: tc.name, arguments: tc.argumentsJson }
				}))
			};
		}
		return { role: msg.role, content: msg.pictures?.length ? [{ type: 'text', text: msg.text }, ...msg.pictures.map(({ mime, data }) => ({ type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }))] : msg.text };
	});
	const body: Record<string, unknown> = {
		model: modelId,
		messages: mapped,
		stream: true,
		max_tokens: maxOutputTokens
	};
	if (tools.length > 0) {
		body.tools = tools.map(t => ({
			type: 'function',
			function: {
				name: t.name,
				description: t.description,
				parameters: t.inputSchema
			}
		}));
	}
	return body;
}

export function buildAnthropicChatPayload(
	modelId: string,
	messages: readonly NormalizedChatMessage[],
	tools: readonly NormalizedToolDef[],
	maxOutputTokens: number
): Record<string, unknown> {
	const mapped: Record<string, unknown>[] = [];
	const system: string[] = [];
	for (const msg of messages) {
		if (msg.role === 'system') {
			system.push(msg.text);
		} else if (msg.role === 'tool' && msg.toolCallId) {
			mapped.push({
				role: 'user',
				content: [{ type: 'tool_result', tool_use_id: msg.toolCallId, content: msg.text }]
			});
		} else if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
			const blocks: Record<string, unknown>[] = [];
			if (msg.text) {
				blocks.push({ type: 'text', text: msg.text });
			}
			for (const tc of msg.toolCalls) {
				let parsedInput: unknown = {};
				try {
					parsedInput = JSON.parse(tc.argumentsJson);
				} catch {
					parsedInput = {};
				}
				blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: parsedInput });
			}
			mapped.push({ role: 'assistant', content: blocks });
		} else {
			mapped.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: msg.pictures?.length ? [...msg.pictures.map(({ mime, data }) => ({ type: 'image', source: { type: 'base64', media_type: mime, data } })), ...(msg.text ? [{ type: 'text', text: msg.text }] : [])] : msg.text });
		}
	}
	// Each turn of an agent sends everything again. Marked like this, Anthropic reads the instructions, the tools and the
	// conversation so far from its cache, which is much faster and cheaper than reading them anew.
	const cache = { cache_control: { type: 'ephemeral' } };
	const last = mapped.at(-1);
	if (last && tools.length) {
		const content = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content as Record<string, unknown>[];
		const end = content.at(-1);
		// An empty text cannot be marked.
		if (end && end.text !== '') { last.content = [...content.slice(0, -1), { ...end, ...cache }]; }
	}
	const body: Record<string, unknown> = {
		model: modelId,
		...(system.length ? { system: tools.length ? [{ type: 'text', text: system.join('\n\n'), ...cache }] : system.join('\n\n') } : {}),
		messages: mapped,
		stream: true,
		max_tokens: maxOutputTokens
	};
	if (tools.length > 0) {
		body.tools = tools.map(t => ({
			name: t.name,
			description: t.description,
			input_schema: t.inputSchema
		}));
	}
	return body;
}

// ---------------------------------------------------------------------------------------------
// Ollama's own chat API. Its OpenAI-compatible endpoint cannot say how much context a request needs, and Ollama then
// uses 4,096 tokens on most computers. An agent's instructions and tools alone are longer than that.

/** The address of Ollama's own API when this endpoint is Ollama, whether CloudForge found it or the user added it. */
export function ollamaAddress(providerId: string, baseUrl: string): string | undefined {
	let url: URL;
	try { url = new URL(baseUrl); } catch { return undefined; }
	if (providerId !== 'ollama' && !(isLoopbackEndpoint(baseUrl) && url.port === '11434')) {
		return undefined;
	}
	return baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
}

/**
 * The context to ask Ollama for. Changing it makes Ollama load the model again, so it goes up in doubles and never
 * back down (`previous`), and an agent's first message already gets room for the turns that follow.
 */
export function ollamaContext(characters: number, maxOutputTokens: number, limit: number, previous = 0): number {
	const needed = Math.ceil(characters / 3.5) + Math.min(maxOutputTokens, 4096);
	let size = 8192;
	while (size < needed) { size *= 2; }
	return Math.min(Math.max(size, previous), Math.max(limit, 2048));
}

/** How long a model stays in memory after an answer. Ollama's own five minutes are over while a person reads and tries things. */
const OLLAMA_KEEP = '30m';

/** An agent's instructions and tools, in characters: what a model is made ready for before the first message. */
const AGENT_CHARACTERS = 36_000;

/** Loads a model without asking it anything. The context has to be the one the first message needs, or Ollama loads it twice. */
export function buildOllamaLoadPayload(modelId: string, limit: number, previous = 0): { readonly model: string; readonly messages: readonly []; readonly keep_alive: string; readonly options: { readonly num_ctx: number } } {
	return { model: modelId, messages: [], keep_alive: OLLAMA_KEEP, options: { num_ctx: ollamaContext(AGENT_CHARACTERS, 4096, limit, previous) } };
}

/** How much of a loaded model is on the graphics card, from 0 to 1, as Ollama's `/api/ps` reports it. */
export function ollamaOnGraphicsCard(payload: unknown, modelId: string): number | undefined {
	const models = isRecord(payload) && Array.isArray(payload.models) ? payload.models : [];
	const found = models.find(model => isRecord(model) && (model.name === modelId || model.model === modelId || model.name === `${modelId}:latest`));
	if (!isRecord(found) || typeof found.size !== 'number' || found.size <= 0) { return undefined; }
	return Math.min(1, (typeof found.size_vram === 'number' ? found.size_vram : 0) / found.size);
}

export function buildOllamaChatPayload(
	modelId: string,
	messages: readonly NormalizedChatMessage[],
	tools: readonly NormalizedToolDef[],
	maxOutputTokens: number,
	contextTokens: number
): Record<string, unknown> {
	const toolNames = new Map(messages.flatMap(msg => (msg.toolCalls ?? []).map(call => [call.id, call.name] as const)));
	const mapped = messages.map(msg => {
		if (msg.role === 'tool' && msg.toolCallId) {
			return { role: 'tool', tool_name: toolNames.get(msg.toolCallId) ?? 'tool', content: msg.text };
		}
		if (msg.role === 'assistant' && msg.toolCalls?.length) {
			return { role: 'assistant', content: msg.text, tool_calls: msg.toolCalls.map(call => ({ function: { name: call.name, arguments: argumentsObject(call.argumentsJson) } })) };
		}
		return { role: msg.role, content: msg.text, ...(msg.pictures?.length ? { images: msg.pictures.map(picture => picture.data) } : {}) };
	});
	return {
		model: modelId,
		messages: mapped,
		stream: true,
		keep_alive: OLLAMA_KEEP,
		options: { num_ctx: contextTokens, num_predict: Math.min(maxOutputTokens, Math.floor(contextTokens / 2)) },
		...(tools.length ? { tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })) } : {})
	};
}

function argumentsObject(json: string): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(json || '{}');
		return isRecord(value) ? value : {};
	} catch {
		return {};
	}
}

export interface OllamaStreamPart {
	readonly text?: string;
	readonly thinking?: string;
	readonly toolCalls?: readonly { readonly name: string; readonly input: Record<string, unknown> }[];
	readonly error?: string;
	/** Why the answer ended: `stop`, or `length` when it ran out of room. */
	readonly done?: string;
}

/** One line of Ollama's answer. Each line is a whole JSON object. */
export function parseOllamaLine(line: string): OllamaStreamPart | undefined {
	let value: unknown;
	try { value = JSON.parse(line); } catch { return undefined; }
	if (!isRecord(value)) { return undefined; }
	if (value.error) { return { error: providerMessage(line) ?? 'Ollama reported an error.' }; }
	const message = isRecord(value.message) ? value.message : {};
	const toolCalls = (Array.isArray(message.tool_calls) ? message.tool_calls : []).flatMap(call => {
		const fn = isRecord(call) && isRecord(call.function) ? call.function : undefined;
		if (!fn || typeof fn.name !== 'string' || !fn.name) { return []; }
		return [{ name: fn.name, input: isRecord(fn.arguments) ? fn.arguments : typeof fn.arguments === 'string' ? argumentsObject(fn.arguments) : {} }];
	});
	return {
		...(typeof message.content === 'string' && message.content ? { text: message.content } : {}),
		...(typeof message.thinking === 'string' && message.thinking ? { thinking: message.thinking } : {}),
		...(toolCalls.length ? { toolCalls } : {}),
		...(value.done === true ? { done: typeof value.done_reason === 'string' ? value.done_reason : 'stop' } : {})
	};
}

export interface OpenAiStreamDelta {
	readonly text?: string;
	/** What a reasoning model thinks before it answers. */
	readonly thinking?: string;
	readonly toolCallDeltas?: readonly { readonly index: number; readonly id?: string; readonly name?: string; readonly argumentsChunk?: string }[];
	readonly truncated?: boolean;
	readonly done?: boolean;
}

export function parseOpenAiSseLine(line: string): OpenAiStreamDelta | undefined {
	const trimmed = line.trim();
	if (!trimmed.startsWith('data:')) {
		return undefined;
	}
	const data = trimmed.slice(5).trim();
	if (data === '[DONE]') {
		return { done: true };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(data);
	} catch {
		return undefined;
	}
	if (!isRecord(parsed) || !Array.isArray(parsed.choices) || parsed.choices.length === 0) {
		return undefined;
	}
	const first = parsed.choices[0];
	if (!isRecord(first)) {
		return undefined;
	}
	const truncated = first.finish_reason === 'length';
	const delta = isRecord(first.delta) ? first.delta : undefined;
	const text = delta && typeof delta.content === 'string' && delta.content.length > 0 ? delta.content : undefined;
	// Ollama and OpenRouter say `reasoning`; LM Studio, DeepSeek and llama.cpp say `reasoning_content`.
	const thought = delta ? [delta.reasoning_content, delta.reasoning].find((value): value is string => typeof value === 'string' && value.length > 0) : undefined;
	const toolCallDeltas: { index: number; id?: string; name?: string; argumentsChunk?: string }[] = [];
	if (delta && Array.isArray(delta.tool_calls)) {
		for (const rawTc of delta.tool_calls) {
			if (!isRecord(rawTc)) {
				continue;
			}
			const index = typeof rawTc.index === 'number' && Number.isInteger(rawTc.index) ? rawTc.index : 0;
			const fn = isRecord(rawTc.function) ? rawTc.function : undefined;
			toolCallDeltas.push({
				index,
				...(typeof rawTc.id === 'string' ? { id: rawTc.id } : {}),
				...(fn && typeof fn.name === 'string' ? { name: fn.name } : {}),
				...(fn && typeof fn.arguments === 'string' ? { argumentsChunk: fn.arguments } : {})
			});
		}
	}
	if (!text && !thought && toolCallDeltas.length === 0 && !truncated) {
		return undefined;
	}
	return {
		...(text ? { text } : {}),
		...(thought ? { thinking: thought } : {}),
		...(toolCallDeltas.length > 0 ? { toolCallDeltas } : {}),
		...(truncated ? { truncated: true } : {})
	};
}

export interface AnthropicStreamEvent {
	readonly text?: string;
	readonly thinking?: string;
	readonly toolStart?: { readonly index: number; readonly id: string; readonly name: string };
	readonly toolInputDelta?: { readonly index: number; readonly partialJson: string };
	readonly truncated?: boolean;
	readonly done?: boolean;
}

export function parseAnthropicSseLine(line: string): AnthropicStreamEvent | undefined {
	const trimmed = line.trim();
	if (!trimmed.startsWith('data:')) {
		return undefined;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(trimmed.slice(5).trim());
	} catch {
		return undefined;
	}
	if (!isRecord(parsed) || typeof parsed.type !== 'string') {
		return undefined;
	}
	if (parsed.type === 'message_stop') {
		return { done: true };
	}
	if (parsed.type === 'message_delta' && isRecord(parsed.delta) && parsed.delta.stop_reason === 'max_tokens') {
		return { truncated: true };
	}
	if (parsed.type === 'content_block_start' && isRecord(parsed.content_block) && parsed.content_block.type === 'tool_use') {
		const index = typeof parsed.index === 'number' ? parsed.index : 0;
		const id = typeof parsed.content_block.id === 'string' ? parsed.content_block.id : `tool-${index}`;
		const name = typeof parsed.content_block.name === 'string' ? parsed.content_block.name : '';
		return name ? { toolStart: { index, id, name } } : undefined;
	}
	if (parsed.type === 'content_block_delta' && isRecord(parsed.delta)) {
		if (parsed.delta.type === 'text_delta' && typeof parsed.delta.text === 'string') {
			return { text: parsed.delta.text };
		}
		if (parsed.delta.type === 'thinking_delta' && typeof parsed.delta.thinking === 'string') {
			return { thinking: parsed.delta.thinking };
		}
		if (parsed.delta.type === 'input_json_delta' && typeof parsed.delta.partial_json === 'string') {
			const index = typeof parsed.index === 'number' ? parsed.index : 0;
			return { toolInputDelta: { index, partialJson: parsed.delta.partial_json } };
		}
	}
	return undefined;
}

// ---------------------------------------------------------------------------------------------
// Failures: say what the provider said, and wait out a busy one

/** The provider's own words from an error body or an error event, with anything that looks like a key removed. */
export function providerMessage(body: string): string | undefined {
	let text = body;
	try {
		const value = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown } | null;
		const said = typeof value?.error === 'string' ? value.error : value?.error?.message ?? value?.message;
		if (typeof said !== 'string') { return undefined; }
		text = said;
	} catch {
		if (/^\s*</.test(body)) { return undefined; }
	}
	const line = text.replace(/\s+/g, ' ').replace(/\b(?:(?:sk|pk|key|gsk|ghp|xox[bp])[-_]|AIza)[-_A-Za-z0-9*.]{8,}/g, '[key]').replace(/Bearer\s+\S+/gi, 'Bearer [key]').trim();
	return line ? line.slice(0, 400) : undefined;
}

const CONTEXT_TOO_SMALL = /context (size|length|window)|exceeds the available context|too many tokens|prompt is too long/i;

export function modelFailure(name: string, status: number, body: string): string {
	const said = providerMessage(body);
	const meaning = said && CONTEXT_TOO_SMALL.test(said) ? 'has too little room for this conversation. Start a new chat, or give the model a context of at least 16,384 tokens where it runs.'
		: status === 404 && said && /data policy|privacy/i.test(said) ? 'has no provider that keeps your text private. Choose another model, check openrouter.ai/settings/privacy for free endpoints, or adjust OpenRouter privacy in Agent settings → Preferences.'
		: status === 402 ? 'needs more credit on your account, or a smaller request.'
		: status === 401 || status === 403 ? 'did not accept the key. Check it in AI Providers.'
		: status === 404 ? 'does not have this model. Choose another one.'
			: status === 429 ? 'is limiting requests or the quota is used up. Wait, or choose another model.'
				: status >= 500 ? 'is having problems. Try again in a moment.'
					: 'refused the request.';
	return `${name} ${meaning}${said ? ` It said: ${said}` : ''} (HTTP ${status})`;
}

/** How long to wait before asking again, or undefined when asking again will not help. */
export function retryAfterMs(status: number, retryAfter: string | null, attempt: number): number | undefined {
	if (![408, 429, 500, 502, 503, 504, 529].includes(status)) { return undefined; }
	// Rate limits (especially free/shared tiers) rarely clear in seconds; try once quickly, then let the user switch models.
	if (status === 429 && attempt >= 1) { return undefined; }
	if (attempt >= 2) { return undefined; }
	const seconds = Number(retryAfter);
	const wait = retryAfter && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000 * 3 ** attempt;
	const maxWait = status === 429 ? 3_000 : 5_000;
	// A long wait is better told than sat through.
	return wait <= maxWait ? wait : undefined;
}

/** An error the provider sent inside a stream that had already started. */
export function streamError(line: string): string | undefined {
	if (!line.startsWith('data:')) { return undefined; }
	const data = line.slice(5).trim();
	if (!data.includes('"error"')) { return undefined; }
	try {
		const value = JSON.parse(data) as { error?: unknown };
		return value?.error ? providerMessage(data) ?? 'The provider reported an error.' : undefined;
	} catch {
		return undefined;
	}
}

/** Tool input from a finished stream. Broken JSON means the answer was cut off; the tool must not run with guesses. */
export function toolInput(name: string, args: string, truncated = false): object {
	try {
		const parsed: unknown = JSON.parse(args || '{}');
		if (parsed && typeof parsed === 'object') { return parsed; }
	} catch { /* reported below */ }
	throw new Error(truncated
		? `The model hit its output token limit while calling ${name}. Ask for a smaller part, or choose a model with a larger output limit.`
		: `The model's answer was cut off while it was calling ${name}. Try again, or ask for something smaller.`);
}
