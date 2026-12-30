/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import test from 'node:test';
import {
	AI_PROVIDER_PRESETS,
	buildAnthropicChatPayload,
	buildOllamaLoadPayload,
	ollamaOnGraphicsCard,
	buildOpenAiChatPayload,
	estimateMessageTokens,
	ownsCustomModelKey,
	isLoopbackEndpoint,
	buildOllamaChatPayload,
	ollamaAddress,
	ollamaContext,
	parseAnthropicSseLine,
	parseOllamaLine,
	parseOllamaShowResponse,
	parseOllamaTagsResponse,
	parseOpenAiModelsResponse,
	parseOpenAiSseLine,
	redactNormalizedMessages,
	redactSensitiveText,
	sanitizeCustomModels,
	sanitizeProvidersConfig,
	validateProviderEndpointUrl,
	modelFailure,
	providerMessage,
	retryAfterMs,
	streamError,
	toolInput
} from '../src/ai/model.ts';
import { isOpenRouter, offeredModels, openRouterOptions, parseOpenRouterModels, priceText } from '../src/ai/openRouter.ts';

test('validates AI provider endpoints: allows loopback HTTP and remote HTTPS, blocks remote HTTP and embedded credentials', () => {
	assert.equal(validateProviderEndpointUrl('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1');
	assert.equal(validateProviderEndpointUrl('http://localhost:1234/v1'), 'http://localhost:1234/v1');
	assert.equal(validateProviderEndpointUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1');
	assert.equal(validateProviderEndpointUrl('http://api.openai.com/v1'), undefined);
	assert.equal(validateProviderEndpointUrl('https://user:pass@api.openai.com/v1'), undefined);
	assert.equal(validateProviderEndpointUrl('file:///C:/Windows/win.ini'), undefined);
	assert.equal(isLoopbackEndpoint('http://127.0.0.1:11434/v1'), true);
	assert.equal(isLoopbackEndpoint('https://api.openai.com/v1'), false);
});

test('sanitizes provider configs and custom models while rejecting unsafe endpoints', () => {
	assert.ok(AI_PROVIDER_PRESETS.some(p => p.id === 'ollama' && p.authKind === 'none'));
	assert.ok(AI_PROVIDER_PRESETS.some(p => p.id === 'lmstudio' && p.authKind === 'none'));
	assert.ok(AI_PROVIDER_PRESETS.some(p => p.id === 'github-models' && p.authKind === 'githubOAuth'));
	assert.ok(AI_PROVIDER_PRESETS.some(p => p.id === 'vercel-ai-gateway' && p.popular === true));
	assert.ok(AI_PROVIDER_PRESETS.some(p => p.id === 'xai' && p.popular === false));
	assert.ok(AI_PROVIDER_PRESETS.some(p => p.id === 'groq' && p.popular === false));

	const providers = sanitizeProvidersConfig([
		{ id: 'vllm-local', name: 'Local vLLM', baseUrl: 'http://127.0.0.1:8000/v1', apiFormat: 'openai', authKind: 'none' },
		{ id: 'bad-http', name: 'Bad Remote', baseUrl: 'http://evil.example.com/v1', apiFormat: 'openai', authKind: 'apiKey' }
	]);
	assert.equal(providers.length, 1);
	assert.equal(providers[0].id, 'vllm-local');

	const models = sanitizeCustomModels([
		{ id: 'qwen2.5-coder:14b', name: 'Qwen 2.5 Coder 14B', providerId: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', maxInputTokens: 65536, maxOutputTokens: 8192, toolCalling: true },
		{ id: 'bad-remote', providerId: 'custom', baseUrl: 'http://remote-plain.example.com/v1' }
	]);
	assert.equal(models.length, 1);
	assert.equal(models[0].id, 'qwen2.5-coder:14b');
});

test('parses local Ollama tags and OpenAI /v1/models discovery payloads', () => {
	const ollama = parseOllamaTagsResponse({
		models: [{ name: 'qwen2.5-coder:14b' }, { name: 'llama3.2:latest' }, { name: '' }]
	});
	assert.equal(ollama.length, 2);
	assert.equal(ollama[0].providerId, 'ollama');

	const lmStudio = parseOpenAiModelsResponse({
		data: [{ id: 'deepseek-r1-distill-qwen-14b' }]
	}, 'lmstudio', 'LM Studio');
	assert.equal(lmStudio.length, 1);
	assert.equal(lmStudio[0].name, 'deepseek-r1-distill-qwen-14b (LM Studio)');
});

test('builds OpenAI and Anthropic chat payloads with tool calling and parses SSE deltas', () => {
	const msgs = [{ role: 'user' as const, text: 'Build an Azure hub-spoke topology.' }];
	const tools = [{ name: 'cloudforge_scaffold_topology', description: 'Scaffold blueprint', inputSchema: { type: 'object' } }];

	const oai = buildOpenAiChatPayload('gpt-4.1', msgs, tools, 4096);
	assert.equal(oai.model, 'gpt-4.1');
	assert.equal(oai.stream, true);
	assert.equal((oai.tools as unknown[]).length, 1);

	const anth = buildAnthropicChatPayload('claude-sonnet-4-20250514', msgs, tools, 4096);
	assert.equal(anth.model, 'claude-sonnet-4-20250514');
	assert.equal((anth.tools as unknown[]).length, 1);

	assert.deepEqual(
		parseOpenAiSseLine('data: {"choices":[{"delta":{"content":"Hello"}}]}'),
		{ text: 'Hello' }
	);
	assert.deepEqual(parseOpenAiSseLine('data: [DONE]'), { done: true });

	const toolDelta = parseOpenAiSseLine('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"cloudforge_scaffold_topology","arguments":"{\\"blueprintId\\":\\"azure-hub-spoke\\"}"}}]}}]}');
	assert.equal(toolDelta?.toolCallDeltas?.[0].name, 'cloudforge_scaffold_topology');

	assert.deepEqual(
		parseAnthropicSseLine('data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}'),
		{ text: 'Hi' }
	);
	assert.deepEqual(
		parseAnthropicSseLine('data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tu_1","name":"cloudforge_get_guide"}}'),
		{ toolStart: { index: 1, id: 'tu_1', name: 'cloudforge_get_guide' } }
	);
});

test('Ollama models say what they can do, and embedding models are left out', () => {
	const tags = {
		models: [
			{ name: 'qwen3-vl:4b', size: 3_300_000_000, capabilities: ['completion', 'tools', 'vision'], details: { context_length: 262144 } },
			{ name: 'gemma3:1b', size: 800_000_000, capabilities: ['completion'], details: { context_length: 8192 } },
			{ name: 'nomic-embed-text', capabilities: ['embedding'] },
			{ name: 'old' }, { name: 'old-embed' }
		]
	};
	const shown = new Map([['old', parseOllamaShowResponse({ capabilities: ['completion', 'tools'], model_info: { 'llama.context_length': 4096 } })], ['old-embed', { capabilities: ['embedding'] }]]);
	assert.deepEqual(parseOllamaTagsResponse(tags, shown).map(m => [m.id, m.toolCalling, m.maxInputTokens]), [['qwen3-vl:4b', true, 32768], ['gemma3:1b', false, 8192], ['old', true, 4096]]);
});

test('Ollama is asked for enough context through its own API', () => {
	assert.equal(ollamaAddress('ollama', 'http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434');
	assert.equal(ollamaAddress('custom-qwen', 'http://localhost:11434/v1/'), 'http://localhost:11434');
	assert.equal(ollamaAddress('lmstudio', 'http://127.0.0.1:1234/v1'), undefined);
	assert.equal(ollamaAddress('custom', 'https://api.example.com:11434/v1'), undefined);
	assert.equal(ollamaContext(2000, 8192, 32768), 8192);
	const agent = ollamaContext(40_000, 8192, 32768);
	assert.equal(agent, 16384, 'the instructions and tools of an agent fit');
	assert.equal(ollamaContext(2000, 8192, 32768, agent), 16384, 'a short message does not load the model again');
	assert.equal(ollamaContext(400_000, 8192, 32768), 32768);
	const body = buildOllamaChatPayload('qwen3', [
		{ role: 'system', text: 'Be brief.' },
		{ role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'cloudforge_brief', argumentsJson: '{"a":1}' }] },
		{ role: 'tool', toolCallId: 'c1', text: 'ok' }
	], [{ name: 'cloudforge_brief', description: 'd', inputSchema: { type: 'object' } }], 8192, agent) as { messages: unknown[]; options: unknown; tools: unknown[] };
	assert.deepEqual(body.messages, [
		{ role: 'system', content: 'Be brief.' },
		{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'cloudforge_brief', arguments: { a: 1 } } }] },
		{ role: 'tool', tool_name: 'cloudforge_brief', content: 'ok' }
	]);
	assert.deepEqual(body.options, { num_ctx: 16384, num_predict: 8192 });
	assert.deepEqual(parseOllamaLine('{"message":{"role":"assistant","content":"","thinking":"Hm"},"done":false}'), { thinking: 'Hm' });
	assert.deepEqual(parseOllamaLine('{"message":{"content":"","tool_calls":[{"function":{"name":"t","arguments":{"x":1}}}]},"done":true,"done_reason":"stop"}'), { toolCalls: [{ name: 't', input: { x: 1 } }], done: 'stop' });
	assert.deepEqual(parseOllamaLine('{"error":"model not found"}'), { error: 'model not found' });
	assert.equal(parseOllamaLine('not json'), undefined);
});

test('thinking is told apart from the answer, whatever the runtime calls it', () => {
	assert.deepEqual(parseOpenAiSseLine('data: {"choices":[{"delta":{"reasoning_content":"Hm"}}]}'), { thinking: 'Hm' });
	assert.deepEqual(parseOpenAiSseLine('data: {"choices":[{"delta":{"content":"","reasoning":"Hm"}}]}'), { thinking: 'Hm' });
	assert.deepEqual(parseAnthropicSseLine('data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Hm"}}'), { thinking: 'Hm' });
});

test('an agent turn on Anthropic marks what it can read from the cache, and leaves a plain request alone', () => {
	const tools = [{ name: 'a', description: '', inputSchema: {} }];
	const messages = [{ role: 'system' as const, text: 'Rules' }, { role: 'user' as const, text: 'Build it' }, { role: 'assistant' as const, text: '', toolCalls: [{ id: 't1', name: 'a', argumentsJson: '{}' }] }, { role: 'tool' as const, text: 'Done', toolCallId: 't1' }];
	const body = buildAnthropicChatPayload('claude', messages, tools, 10) as { system: object[]; messages: { content: object[] | string }[] };
	const cache_control = { type: 'ephemeral' };
	assert.deepEqual(body.system, [{ type: 'text', text: 'Rules', cache_control }]);
	assert.deepEqual(body.messages.at(-1)!.content, [{ type: 'tool_result', tool_use_id: 't1', content: 'Done', cache_control }]);
	assert.equal(body.messages[0].content, 'Build it');
	assert.equal(JSON.stringify(buildAnthropicChatPayload('claude', messages.slice(0, 2), [], 10)).includes('cache_control'), false);
});

test('a local model is loaded with the context its first message needs, and says what the graphics card holds', () => {
	const load = buildOllamaLoadPayload('qwen3:8b', 32768);
	const first = buildOllamaChatPayload('qwen3:8b', [{ role: 'user', text: 'x'.repeat(30_000) }], [], 4096, ollamaContext(30_000, 4096, 32768, load.options.num_ctx)) as { options: { num_ctx: number }; keep_alive: string };
	assert.equal(first.options.num_ctx, load.options.num_ctx);
	assert.equal(first.keep_alive, load.keep_alive);
	const running = { models: [{ name: 'qwen3:8b', size: 8, size_vram: 6 }, { name: 'small:latest', size: 4, size_vram: 0 }] };
	assert.deepEqual(['qwen3:8b', 'small', 'gone'].map(id => ollamaOnGraphicsCard(running, id)), [0.75, 0, undefined]);
});

test('instructions reach Anthropic as its system text, and a full context is explained', () => {
	const body = buildAnthropicChatPayload('claude', [{ role: 'system', text: 'Be brief.' }, { role: 'user', text: 'Hi' }], [], 10) as { system: string; messages: unknown[] };
	assert.equal(body.system, 'Be brief.');
	assert.deepEqual(body.messages, [{ role: 'user', content: 'Hi' }]);
	assert.match(modelFailure('Qwen', 400, '{"error":{"message":"request (12997 tokens) exceeds the available context size (4096 tokens), try increasing it"}}'), /too little room.*16,384 tokens/);
});

test('redactSensitiveText masks high-confidence secrets while preserving normal Terraform HCL', () => {
	const hcl = [
		'resource "azurerm_virtual_network" "hub" {',
		'  name                = "vnet-hub-prod"',
		'  location            = "eastus"',
		'  resource_group_name = azurerm_resource_group.core.name',
		'  address_space       = ["10.0.0.0/16"]',
		'}',
		'resource "azurerm_linux_virtual_machine" "app" {',
		'  admin_password = var.vm_admin_password',
		'}'
	].join('\n');
	assert.equal(redactSensitiveText(hcl), hcl);

	const leaky = [
		'aws=AKIAIOSFODNN7EXAMPLE',
		'-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA12345\n-----END RSA PRIVATE KEY-----',
		'DefaultEndpointsProtocol=https;AccountName=demo;AccountKey=abcDEF123456==;EndpointSuffix=core.windows.net',
		'SharedAccessKey=xyz987654321==',
		'https://demo.blob.core.windows.net/c?sv=2022-11-02&sig=SuperSecretSig123%3D',
		'ghp_1234567890abcdefghijklmnop',
		'sk-ant-api03-1234567890abcdefghijklmnop',
		'sk-proj1234567890abcdefghijklmnop',
		'xoxb-1234567890-abcdef123456',
		'https://admin:TopSecret99@db.example.com/prod',
		'admin_password = "PlaintextPassword1!"',
		'{"client_secret": "SuperSecretValue!"}'
	].join('\n');
	const redacted = redactSensitiveText(leaky);
	for (const forbidden of [
		'AKIAIOSFODNN7EXAMPLE',
		'MIIEowIBAAKCAQEA12345',
		'abcDEF123456==',
		'xyz987654321==',
		'SuperSecretSig123',
		'ghp_1234567890abcdefghijklmnop',
		'sk-ant-api03-1234567890abcdefghijklmnop',
		'sk-proj1234567890abcdefghijklmnop',
		'xoxb-1234567890-abcdef123456',
		'TopSecret99',
		'PlaintextPassword1!',
		'SuperSecretValue!'
	]) {
		assert.ok(!redacted.includes(forbidden), `expected secret ${forbidden} to be redacted`);
	}

	const msgs = redactNormalizedMessages([
		{ role: 'user', text: 'key sk-proj1234567890abcdefghijklmnop' },
		{ role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'write', argumentsJson: '{"password":"PlaintextPassword1!"}' }] }
	]);
	assert.ok(!msgs[0].text.includes('sk-proj1234567890abcdefghijklmnop'));
	assert.ok(!msgs[1].toolCalls![0].argumentsJson.includes('PlaintextPassword1!'));
});

test('tool calls and results consume estimated context even without assistant prose', () => {
	assert.equal(estimateMessageTokens([{ role: 'assistant', text: '', toolCalls: [{ name: 'read', id: '1', argumentsJson: '{}' }] }, { role: 'tool', toolCallId: '1', text: 'data' }]), 3);
});

test('only a sole custom model without a configured provider owns its stored key', () => {
	const models = sanitizeCustomModels([{ id: 'a', providerId: 'custom-a' }, { id: 'b', providerId: 'custom-a' }]);
	assert.equal(ownsCustomModelKey(models.slice(0, 1), [], 'custom-a', 'a'), true);
	assert.equal(ownsCustomModelKey(models, [], 'custom-a', 'a'), false);
	assert.equal(ownsCustomModelKey(models, [], 'missing', 'a'), false);
	assert.equal(ownsCustomModelKey([{ ...models[0], providerId: 'openai' }], [], 'openai', 'a'), false);
	assert.equal(ownsCustomModelKey(models.slice(0, 1), sanitizeProvidersConfig([{ id: 'custom-a', name: 'Custom', baseUrl: 'https://example.org' }]), 'custom-a', 'a'), false);
});

test('a provider failure says what the provider said, without the key', () => {
	const text = modelFailure('OpenAI', 401, JSON.stringify({ error: { message: 'Incorrect API key provided: sk-abc123456789xyz.' } }));
	assert.match(text, /did not accept the key.*Incorrect API key provided: \[key\].*\(HTTP 401\)$/);
	assert.match(modelFailure('Ollama', 404, '<html>nope</html>'), /does not have this model\. Choose another one\. \(HTTP 404\)$/);
	assert.equal(providerMessage('{"error":"model is loading"}'), 'model is loading');
	assert.equal(providerMessage('{"ok":true}'), undefined);
});

test('a busy provider is asked again, a refusal or a long wait is not', () => {
	assert.equal(retryAfterMs(429, '2', 0), 2000);
	assert.equal(retryAfterMs(429, '1', 1), undefined);
	assert.equal(retryAfterMs(429, '10', 0), undefined);
	assert.equal(retryAfterMs(503, null, 1), 3000);
	assert.equal(retryAfterMs(429, '3600', 0), undefined);
	assert.equal(retryAfterMs(429, '1', 2), undefined);
	assert.equal(retryAfterMs(401, null, 0), undefined);
});

test('errors inside a stream and cut-off tool calls are not taken for answers', () => {
	assert.equal(streamError('data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'), 'Overloaded');
	assert.equal(streamError('data: {"choices":[{"delta":{"content":"the \\"error\\" word"}}]}'), undefined);
	assert.equal(streamError('data: [DONE]'), undefined);
	assert.deepEqual(toolInput('a', ''), {});
	assert.throws(() => toolInput('cloudforge_node', '{"ref":"azurerm'), /cut off while it was calling cloudforge_node/);
	assert.throws(() => toolInput('cloudforge_build', '{"hcl":"resource', true), /hit its output token limit while calling cloudforge_build/);
	assert.deepEqual(parseOpenAiSseLine('data: {"choices":[{"delta":{},"finish_reason":"length"}]}'), { truncated: true });
	assert.deepEqual(parseAnthropicSseLine('data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}'), { truncated: true });
});

test('OpenRouter models come with their own limits and prices, and only those that can work as an agent', () => {
	const entry = (id: string, more: object = {}) => ({ id, name: id.toUpperCase(), context_length: 200000, top_provider: { max_completion_tokens: 64000 }, pricing: { prompt: '0.000003', completion: '0.000015' }, supported_parameters: ['tools'], architecture: { output_modalities: ['text'] }, ...more });
	const now = Date.parse('2026-12-24');
	const models = parseOpenRouterModels({ data: [
		entry('a/big'), entry('a/words', { supported_parameters: ['temperature'] }), entry('a/picture', { architecture: { output_modalities: ['image'] } }),
		entry('a/old', { expiration_date: '2026-12-01' }), entry('a/router', { pricing: { prompt: '-1', completion: '-1' } }), entry('openrouter/auto', { pricing: { prompt: '-1', completion: '-1' }, supported_parameters: [] }), entry('a/small', { context_length: 8000 }),
		entry('b/free:free', { pricing: { prompt: '0', completion: '0' }, top_provider: null, context_length: 40000 }), entry('bad id'), null
	] }, now);
	assert.deepEqual(models, [
		{ id: 'a/big', name: 'A/BIG', maxInputTokens: 168000, maxOutputTokens: 32000, inputPrice: 3, outputPrice: 15 },
		{ id: 'openrouter/auto', name: 'OPENROUTER/AUTO', maxInputTokens: 168000, maxOutputTokens: 32000, inputPrice: -1000000, outputPrice: -1000000 },
		{ id: 'b/free:free', name: 'B/FREE:FREE', maxInputTokens: 23616, maxOutputTokens: 16384, inputPrice: 0, outputPrice: 0 }
	]);
	assert.deepEqual(models.map(priceText), ['$3 in, $15 out per million tokens', 'Auto (varies by model)', 'Free']);
	assert.equal(priceText({ ...models[0], inputPrice: 0.075, outputPrice: 0.3 }), '$0.075 in, $0.3 out per million tokens');
	assert.deepEqual([parseOpenRouterModels(undefined), parseOpenRouterModels({ data: 'x' })], [[], []]);
});

test('all OpenRouter models (paid, free, and Auto Router) are offered until the person chooses a subset', () => {
	const model = (id: string, price = 1) => ({ id, name: id, maxInputTokens: 100000, maxOutputTokens: 8000, inputPrice: price, outputPrice: price });
	const all = [model('a/1'), model('a/2'), model('a/3'), model('b/1', 0), model('openrouter/auto', -1), model('c/1')];
	assert.deepEqual(offeredModels(all, [], true).map(m => m.id), ['openrouter/auto', 'a/1', 'a/2', 'a/3', 'b/1', 'c/1']);
	assert.deepEqual(offeredModels(all, [], false).map(m => m.id), ['openrouter/auto', 'a/1', 'a/2', 'a/3', 'b/1', 'c/1']);
	assert.deepEqual(offeredModels(all, ['b/1', 'a/3', 'gone/1'], true).map(m => m.id), ['a/3', 'b/1']);
	assert.equal(offeredModels(all, ['gone/1'], true).length, 6);
});

test('a request to OpenRouter says how to choose the provider, and nothing about the person', () => {
	assert.deepEqual(openRouterOptions('anthropic/x', { routing: 'balanced', privateOnly: true }, true), { provider: { preferred_min_throughput: 50, data_collection: 'deny' }, cache_control: { type: 'ephemeral' } });
	assert.deepEqual(openRouterOptions('prime-intellect/intellect-4:free', { routing: 'balanced', privateOnly: true, allowFreeTraining: true }, true), { provider: { preferred_min_throughput: 50 } });
	assert.deepEqual(openRouterOptions('prime-intellect/intellect-4:free', { routing: 'balanced', privateOnly: true, allowFreeTraining: false }, true), { provider: { preferred_min_throughput: 50, data_collection: 'deny' } });
	assert.deepEqual(openRouterOptions('openrouter/free', { routing: 'balanced', privateOnly: true }, true), { provider: { preferred_min_throughput: 50 } });
	assert.deepEqual(openRouterOptions('openai/x', { routing: 'fastest', privateOnly: false }, true), { provider: { sort: 'throughput' } });
	assert.deepEqual(openRouterOptions('anthropic/x', { routing: 'cheapest', privateOnly: false }, false), { provider: { sort: 'price' } });
	assert.deepEqual([isOpenRouter('https://openrouter.ai/api/v1'), isOpenRouter('https://openrouter.ai.example.com/v1'), isOpenRouter('x')], [true, false, false]);
	assert.match(modelFailure('X', 404, '{"error":{"message":"No endpoints found matching your data policy"}}'), /keeps your text private/);
	assert.match(modelFailure('X', 402, '{"error":{"message":"Insufficient credits"}}'), /needs more credit/);
});

test('pictures reach each kind of provider in its own form', () => {
	const said: NormalizedChatMessage[] = [{ role: 'user', text: 'Build this', pictures: [{ mime: 'image/png', data: 'AAAA' }] }];
	const first = (body: Record<string, unknown>) => (body.messages as { content: unknown; images?: unknown }[])[0];
	assert.deepEqual(first(buildOpenAiChatPayload('m', said, [], 10)).content, [{ type: 'text', text: 'Build this' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }]);
	assert.deepEqual(first(buildAnthropicChatPayload('m', said, [], 10)).content, [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'Build this' }]);
	assert.deepEqual(first(buildOllamaChatPayload('m', said, [], 10, 4096)), { role: 'user', content: 'Build this', images: ['AAAA'] });
	assert.ok(estimateMessageTokens(said) > 1000);
	const listed = (input: string[]) => parseOpenRouterModels({ data: [{ id: 'a/b', context_length: 64_000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'], architecture: { input_modalities: input } }] })[0].pictures;
	assert.deepEqual([listed(['text', 'image']), listed(['text'])], [true, undefined]);
	const local = (capabilities: string[]) => parseOllamaTagsResponse({ models: [{ name: 'x', capabilities }] })[0].pictures;
	assert.deepEqual([local(['completion', 'vision']), local(['completion'])], [true, undefined]);
});
