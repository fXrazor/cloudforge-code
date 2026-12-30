/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge AI Studio (phase C): the model bridge.
// The agent engine is a separate process. Rather than hand it API keys, the extension host serves an
// OpenAI-compatible endpoint on loopback, guarded by a per-launch key, and answers with the VS Code
// language models that CloudForge AI Providers (and any other installed provider) register. Keys stay
// in the OS credential store behind CloudForge; the engine only ever sees the loopback key.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import {
	CancellationTokenSource,
	LanguageModelChatMessage,
	LanguageModelChatMessageRole,
	LanguageModelDataPart,
	LanguageModelTextPart,
	LanguageModelThinkingPart,
	LanguageModelToolCallPart,
	LanguageModelToolResultPart,
	lm,
	type LanguageModelChat
} from 'vscode';
import { modelFacts } from '../ai/model.ts';
import { listenToToolInput } from '../ai/toolInput.ts';
import { DirectLane, type DirectCanvas } from './directBuild.ts';
import {
	AGUI_CALL_PATH,
	AGUI_EVENTS_PATH,
	AGUI_STATE_PATH,
	formatSseEvent,
	parseAgUiCanvasCall,
	type AgUiCanvasCallPayload,
	type AgUiCanvasHub
} from './agUiCanvas.ts';
import {
	BridgeStream,
	bearerMatches,
	bridgeCompletion,
	bridgeFailure,
	bridgeModelKey,
	bridgeUsage,
	BRIDGE_CHAT_PATH,
	localTools,
	parseBridgeRequest,
	type BridgeMessage,
	type BridgeModel,
	type BridgePart,
	type BridgeRequest
} from './aiStudioModel.ts';

const MAX_BODY_BYTES = 16 * 1024 * 1024;
const SSE = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' };

export interface AgUiBridgeHandler {
	readonly hub: AgUiCanvasHub;
	invoke(payload: AgUiCanvasCallPayload): Promise<{ readonly status: number; readonly body: Readonly<Record<string, unknown>> }>;
}

export interface ModelBridge {
	readonly baseURL: string;
	readonly origin: string;
	readonly key: string;
	models(): Promise<{ readonly models: BridgeModel[]; readonly chats: ReadonlyMap<string, LanguageModelChat> }>;
	close(): Promise<void>;
}

/** How often a waiting engine hears that the model is still working. */
const WAITING_MS = 15_000;

/**
 * VS Code messages for one request. CloudForge's own models take instructions as a system message, which small models
 * follow far better. Other extensions' models may not, so for those the instructions go first as a user turn.
 */
export function toChatMessages(messages: readonly BridgeMessage[], ownModel = false): LanguageModelChatMessage[] {
	const out: LanguageModelChatMessage[] = [];
	const system = messages.filter(m => m.role === 'system').map(m => m.text).filter(Boolean).join('\n\n');
	if (system && ownModel) {
		out.push(new LanguageModelChatMessage(LanguageModelChatMessageRole.System, system));
	} else if (system) {
		out.push(LanguageModelChatMessage.User(`[Instructions]\n${system}`));
		out.push(LanguageModelChatMessage.Assistant('Understood.'));
	}
	let results: LanguageModelToolResultPart[] = [];
	const flush = () => {
		if (results.length) {
			out.push(LanguageModelChatMessage.User(results));
			results = [];
		}
	};
	for (const message of messages) {
		if (message.role === 'system') {
			continue;
		}
		if (message.role === 'tool') {
			results.push(new LanguageModelToolResultPart(message.callId, [new LanguageModelTextPart(message.text)]));
			continue;
		}
		flush();
		if (message.role === 'user') {
			out.push(LanguageModelChatMessage.User(message.pictures?.length ? [
				...message.pictures.map(picture => LanguageModelDataPart.image(Buffer.from(picture.data, 'base64'), picture.mime)),
				...(message.text ? [new LanguageModelTextPart(message.text)] : [])
			] : message.text));
		} else {
			const parts: (LanguageModelTextPart | LanguageModelToolCallPart)[] = [];
			if (message.text) {
				parts.push(new LanguageModelTextPart(message.text));
			}
			for (const call of message.toolCalls) {
				parts.push(new LanguageModelToolCallPart(call.id, call.name, (call.input ?? {}) as object));
			}
			out.push(LanguageModelChatMessage.Assistant(parts.length ? parts : ''));
		}
	}
	flush();
	return out;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of req) {
		size += (chunk as Buffer).length;
		if (size > MAX_BODY_BYTES) {
			throw new Error('Request too large.');
		}
		chunks.push(chunk as Buffer);
	}
	return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function fail(res: ServerResponse, status: number, message: string): void {
	if (res.headersSent) {
		res.end();
		return;
	}
	// CloudForge already retried transient 429s once in providerRuntime.ts; mark exhausted rate limits as
	// insufficient_quota so OpenCode fails fast and shows "Change model" instead of looping 10 more times (~84s).
	const error = status === 429
		? { message, type: 'insufficient_quota', code: 'insufficient_quota' }
		: { message, type: status === 401 ? 'authentication_error' : 'invalid_request_error' };
	res.writeHead(status, { 'content-type': 'application/json' });
	res.end(JSON.stringify({ error }));
}

async function listModels(): Promise<{ models: BridgeModel[]; chats: Map<string, LanguageModelChat> }> {
	const all = await lm.selectChatModels({});
	const chats = new Map<string, LanguageModelChat>();
	const models: BridgeModel[] = [];
	for (const chat of all) {
		const key = bridgeModelKey(chat.vendor, chat.id);
		if (chats.has(key)) {
			continue;
		}
		chats.set(key, chat);
		const facts = chat.vendor === 'cloudforge' ? modelFacts.get(chat.id) : undefined;
		models.push({
			key, name: chat.vendor === 'cloudforge' ? chat.name : `${chat.name} (${chat.vendor})`, maxInputTokens: chat.maxInputTokens, maxOutputTokens: facts?.maxOutputTokens ?? 16384,
			...(facts ? { ...(facts.local ? { localId: chat.id } : {}), local: facts.local, tools: facts.toolCalling, pictures: facts.pictures, ...(facts.sizeBytes ? { sizeBytes: facts.sizeBytes } : {}), source: facts.source, modelId: facts.modelId, ...(facts.price ? { price: facts.price } : {}) } : { source: chat.vendor })
		});
	}
	return { models, chats };
}

export async function startModelBridge(canvas?: DirectCanvas & { live(): boolean }, portFile?: string, agUi?: AgUiBridgeHandler): Promise<ModelBridge> {
	const key = randomBytes(32).toString('base64url');
	let cached: Promise<{ models: BridgeModel[]; chats: Map<string, LanguageModelChat> }> | undefined;
	const lookup = () => (cached ??= listModels().catch(error => {
		cached = undefined;
		throw error;
	}));
	const changes = lm.onDidChangeChatModels(() => { cached = undefined; });
	let nextId = 1;
	const direct = canvas && new DirectLane(canvas);

	const server: Server = createServer((req, res) => {
		void (async () => {
			if (!bearerMatches(req.headers.authorization, key)) {
				fail(res, 401, 'Missing or wrong key.');
				return;
			}
			const url = (req.url ?? '').replace(/\?.*$/, '');
			if (req.method === 'GET' && url.endsWith('/models')) {
				const { models } = await lookup();
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ object: 'list', data: models.map(m => ({ id: m.key, object: 'model', owned_by: 'cloudforge' })) }));
				return;
			}
			if (req.method === 'POST' && url.endsWith('/direct') && direct) {
				const answer = JSON.stringify(await direct.ask(await readBody(req), url.includes(`${BRIDGE_CHAT_PATH}/`)).catch(() => ({})));
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(answer);
				return;
			}
			if (agUi && req.method === 'POST' && url === AGUI_CALL_PATH) {
				const parsed = parseAgUiCanvasCall(await readBody(req).catch(() => undefined));
				if (!parsed) {
					fail(res, 400, 'Invalid AG-UI canvas call payload.');
					return;
				}
				const result = await agUi.invoke(parsed);
				res.writeHead(result.status, { 'content-type': 'application/json' });
				res.end(JSON.stringify(result.body));
				return;
			}
			if (agUi && req.method === 'GET' && url === AGUI_STATE_PATH) {
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(JSON.stringify({ state: agUi.hub.state() ?? null }));
				return;
			}
			if (agUi && req.method === 'GET' && url === AGUI_EVENTS_PATH) {
				res.writeHead(200, SSE);
				const unsubscribe = agUi.hub.subscribe(event => {
					if (!res.writableEnded) { res.write(formatSseEvent(event)); }
				});
				const ping = setInterval(() => {
					if (!res.writableEnded) { res.write(': ping\n\n'); }
				}, 25_000);
				ping.unref?.();
				res.on('close', () => { clearInterval(ping); unsubscribe(); });
				return;
			}
			if (req.method !== 'POST' || !url.endsWith('/chat/completions')) {
				fail(res, 404, 'Not found.');
				return;
			}
			let request: BridgeRequest | string;
			try {
				request = parseBridgeRequest(await readBody(req));
			} catch (error) {
				fail(res, 400, error instanceof Error ? error.message : 'Bad request.');
				return;
			}
			if (typeof request === 'string') {
				fail(res, 400, request);
				return;
			}
			const { chats, models } = await lookup();
			const chat = chats.get(request.model);
			if (!chat) {
				fail(res, 404, `Model ${request.model} is not connected in CloudForge.`);
				return;
			}
			const fromChat = url.includes(`${BRIDGE_CHAT_PATH}/`);
			const id = `chatcmpl-cf${nextId++}`;
			const stream = request.stream ? new BridgeStream(id, request.model) : undefined;
			const finish = (parts: readonly BridgePart[]) => {
				const usage = bridgeUsage(asked, parts);
				if (stream) {
					if (!res.headersSent) { res.writeHead(200, SSE); }
					res.end(stream.end(usage));
				} else {
					res.writeHead(200, { 'content-type': 'application/json' });
					res.end(JSON.stringify(bridgeCompletion(id, asked.model, parts, usage)));
				}
			};
			// Whatever goes wrong on the short way, the model can still answer.
			// It works from the words alone, so a message with a picture always goes to the model.
			const pictured = request.messages.some(message => message.role === 'user' && !!message.pictures?.length);
			const taken = (pictured ? undefined : await direct?.take(request, fromChat).catch(() => undefined));
			const asked = taken?.request ?? request;
			if (taken?.parts) {
				if (stream) {
					res.writeHead(200, SSE);
					for (const part of taken.parts) { res.write(stream.part(part)); }
				}
				finish(taken.parts);
				return;
			}
			const local = models.find(model => model.key === asked.model)?.local;
			const tools = local ? localTools(asked.tools, !fromChat && !!canvas?.live()) : asked.tools;
			const cts = new CancellationTokenSource();
			res.on('close', () => cts.cancel());
			const parts: BridgePart[] = [];
			// A model on this computer can be silent for minutes, before its first word or while it writes a long tool
			// call. The engine must not take that for a lost connection.
			const start = () => { if (!res.headersSent) { res.writeHead(200, SSE); } };
			const waiting = stream && setInterval(() => {
				start();
				res.write(stream.waiting());
			}, WAITING_MS);
			// Only CloudForge's own models know this option. Others could pass it on to a provider that refuses it.
			const writing = stream && chat.vendor === 'cloudforge' ? listenToToolInput(piece => {
				waiting?.refresh();
				start();
				res.write(stream.toolInput(piece));
			}) : undefined;
			try {
				const response = await chat.sendRequest(
					toChatMessages(asked.messages, chat.vendor === 'cloudforge'),
					{ tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })), justification: 'CloudForge AI Studio runs your request with this model.', ...(writing ? { modelOptions: writing.modelOptions } : {}) },
					cts.token
				);
				for await (const part of response.stream) {
					const mapped: BridgePart | undefined = part instanceof LanguageModelTextPart
						? { kind: 'text', text: part.value }
						: part instanceof LanguageModelToolCallPart
							? { kind: 'toolCall', id: part.callId, name: part.name, input: part.input }
							: part instanceof LanguageModelThinkingPart
								? { kind: 'thinking', text: Array.isArray(part.value) ? part.value.join('') : part.value }
								: undefined;
					if (!mapped) {
						continue;
					}
					parts.push(mapped);
					waiting?.refresh();
					if (stream) {
						// The head goes out with the first words, so a failure before them keeps its HTTP status.
						start();
						const text = stream.part(mapped);
						if (text) { res.write(text); }
					}
				}
				if (!parts.some(part => part.kind !== 'thinking') && !cts.token.isCancellationRequested) {
					throw new Error('The model returned an empty answer. Try again, or choose another model.');
				}
				const drawn = await direct?.answered(request, parts, fromChat).catch(() => undefined);
				if (drawn) {
					const said: BridgePart = { kind: 'text', text: `\n\n${drawn}` };
					parts.push(said);
					if (stream) { res.write(stream.part(said)); }
				}
				finish(parts);
			} catch (error) {
				const failure = bridgeFailure(error);
				if (stream && res.headersSent) { res.end(stream.error(failure)); } else { fail(res, failure.status, failure.message); }
			} finally {
				clearInterval(waiting);
				writing?.dispose();
				cts.dispose();
			}
		})().catch(error => fail(res, 500, error instanceof Error ? error.message : 'Bridge error.'));
	});

	const saved = portFile ? Number(await readFile(portFile, 'utf8').catch(() => '')) : 0;
	const preferred = Number.isInteger(saved) && saved > 1023 && saved < 65536 ? saved : 0;
	const bind = (port: number) => new Promise<number>((resolve, reject) => {
		const onError = (error: Error) => { server.off('listening', onListening); reject(error); };
		const onListening = () => { server.off('error', onError); resolve((server.address() as AddressInfo).port); };
		server.once('error', onError);
		server.once('listening', onListening);
		server.listen(port, '127.0.0.1');
	});
	// Reuse the last port when free so resumed CloudForge Agents sessions do not hit a dead bridge port.
	const port = preferred ? await bind(preferred).catch(() => bind(0)) : await bind(0);
	if (portFile && (!preferred || port === preferred)) {
		await mkdir(path.dirname(portFile), { recursive: true, mode: 0o700 }).catch(() => undefined);
		await writeFile(portFile, String(port), 'utf8').catch(() => undefined);
	}
	return {
		baseURL: `http://127.0.0.1:${port}/v1`,
		origin: `http://127.0.0.1:${port}`,
		key,
		models: lookup,
		close: () => new Promise<void>(resolve => {
			changes.dispose();
			server.closeAllConnections?.();
			server.close(() => resolve());
		})
	};
}
