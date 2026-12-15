/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agent Studio (Stage 18A): the grounded tool loop.
// The model proposes; the CloudForge service decides. This loop is written against small
// interfaces (no `vscode` import) so it runs under `node --test` with a scripted model.

import {
	MAX_AGENT_STEPS,
	MAX_VERIFY_ATTEMPTS,
	declaredAddresses,
	parseProposedChangeSet,
	parseVerification,
	toolsForMode,
	unknownAddresses,
	verificationForModel,
	type AgentMode,
	type AgentToolDef,
	type ProposedChangeSet,
	type Verification
} from './agentModel.ts';

/** One message in the provider-neutral conversation the loop keeps. */
export type LoopMessage =
	| { readonly role: 'user'; readonly text: string }
	| { readonly role: 'assistant'; readonly text: string; readonly toolCalls: readonly LoopToolCall[] }
	| { readonly role: 'tool'; readonly callId: string; readonly text: string };

export interface LoopToolCall {
	readonly callId: string;
	readonly name: string;
	readonly input: unknown;
}

export type ModelPart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'toolCall'; readonly call: LoopToolCall };

/** The model adapter: sends the conversation and streams back text and tool calls. */
export interface LoopModel {
	send(system: string, messages: readonly LoopMessage[], tools: readonly AgentToolDef[], signal: AbortSignal): AsyncIterable<ModelPart>;
}

type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string } };

/** What the loop may call on the CloudForge service. Every call is scoped to the open architecture. */
export interface LoopService {
	call<T>(method: string, params: Record<string, unknown>): Promise<ServiceResult<T>>;
}

export interface LoopScope {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly sourceRevision: string;
}

/** Events the panel renders as the turn runs. */
export type LoopEvent =
	| { readonly kind: 'text'; readonly text: string }
	| { readonly kind: 'toolStart'; readonly callId: string; readonly name: string; readonly label: string }
	| { readonly kind: 'toolEnd'; readonly callId: string; readonly ok: boolean; readonly detail: string }
	| { readonly kind: 'verification'; readonly callId: string; readonly changeSet: ProposedChangeSet; readonly verification: Verification }
	| { readonly kind: 'evidence'; readonly unknown: readonly string[] }
	| { readonly kind: 'stopped'; readonly reason: 'done' | 'cancelled' | 'stepLimit' | 'verifyLimit' | 'error'; readonly message?: string };

export interface TurnInput {
	readonly mode: AgentMode;
	readonly system: string;
	readonly history: readonly LoopMessage[];
	readonly prompt: string;
	readonly scope: LoopScope | undefined;
	/** Addresses in the open architecture (from the brief), for the evidence check. */
	readonly knownAddresses: ReadonlySet<string>;
}

export interface TurnResult {
	/** The conversation after this turn, to pass back as `history` next time. */
	readonly history: readonly LoopMessage[];
	/** The last verified change set of this turn, if one passed. */
	readonly verified?: { readonly changeSet: ProposedChangeSet; readonly verification: Verification };
}

const TOOL_LABELS: Record<string, string> = {
	read_architecture_brief: 'Read the Architecture Brief',
	read_resource: 'Read resource',
	read_file: 'Read file',
	search_resource_types: 'Search provider types',
	describe_resource_type: 'Read provider schema',
	propose_changes: 'Verify change set'
};

function toolLabel(call: LoopToolCall): string {
	const base = TOOL_LABELS[call.name] ?? call.name;
	const input = typeof call.input === 'object' && call.input !== null ? call.input as Record<string, unknown> : {};
	const arg = input.address ?? input.fileName ?? input.typeName ?? input.query ?? input.title;
	return typeof arg === 'string' && arg.length > 0 ? `${base}: ${arg.slice(0, 80)}` : base;
}

function errorText(code: string): string {
	switch (code) {
		case 'SCOPE_DENIED': return 'The architecture is no longer open in this window.';
		case 'SCHEMA_UNAVAILABLE': return 'No provider schema is imported for that provider.';
		case 'INVALID_PARAMS': return 'CloudForge rejected the tool input. Check names and sizes.';
		default: return `The CloudForge service could not answer (${code}).`;
	}
}

/**
 * Runs one user turn: model, tools, verifier, until the model answers without tool calls,
 * the user cancels, or a limit is reached.
 */
export async function runAgentTurn(
	input: TurnInput,
	model: LoopModel,
	service: LoopService,
	emit: (event: LoopEvent) => void,
	signal: AbortSignal
): Promise<TurnResult> {
	const tools = toolsForMode(input.mode);
	const allowed = new Set(tools.map(t => t.name));
	const messages: LoopMessage[] = [...input.history, { role: 'user', text: input.prompt }];
	const proposedAddresses = new Set<string>();
	let verified: TurnResult['verified'];
	let failedVerifications = 0;
	let answer = '';

	for (let step = 0; step < MAX_AGENT_STEPS; step++) {
		if (signal.aborted) {
			emit({ kind: 'stopped', reason: 'cancelled' });
			return { history: messages, verified };
		}
		let text = '';
		const calls: LoopToolCall[] = [];
		try {
			for await (const part of model.send(input.system, messages, tools, signal)) {
				if (part.kind === 'text') {
					text += part.text;
					emit({ kind: 'text', text: part.text });
				} else {
					calls.push(part.call);
				}
			}
		} catch (error) {
			if (signal.aborted) {
				emit({ kind: 'stopped', reason: 'cancelled' });
			} else {
				emit({ kind: 'stopped', reason: 'error', message: error instanceof Error ? error.message : String(error) });
			}
			return { history: messages, verified };
		}
		messages.push({ role: 'assistant', text, toolCalls: calls });
		answer += text;

		if (calls.length === 0) {
			const known = new Set([...input.knownAddresses, ...proposedAddresses]);
			const unknown = unknownAddresses(answer, known);
			if (unknown.length > 0 && input.scope) {
				emit({ kind: 'evidence', unknown });
			}
			emit({ kind: 'stopped', reason: 'done' });
			return { history: messages, verified };
		}

		for (const call of calls) {
			emit({ kind: 'toolStart', callId: call.callId, name: call.name, label: toolLabel(call) });
			let result: string;
			let ok = true;
			if (!allowed.has(call.name)) {
				ok = false;
				result = input.mode === 'ask' && call.name === 'propose_changes'
					? 'Ask mode cannot change files. Describe the change and suggest Build mode.'
					: `Unknown tool ${call.name}.`;
			} else if (!input.scope && call.name !== 'search_resource_types' && call.name !== 'describe_resource_type') {
				ok = false;
				result = 'No architecture is open. Ask the user to open one.';
			} else {
				const outcome = await runTool(call, input, service);
				ok = outcome.ok;
				result = outcome.text;
				if (outcome.verification && outcome.changeSet) {
					emit({ kind: 'verification', callId: call.callId, changeSet: outcome.changeSet, verification: outcome.verification });
					if (outcome.verification.passed) {
						verified = { changeSet: outcome.changeSet, verification: outcome.verification };
						for (const address of declaredAddresses(outcome.changeSet.files)) {
							proposedAddresses.add(address);
						}
					} else {
						failedVerifications++;
					}
				}
			}
			emit({ kind: 'toolEnd', callId: call.callId, ok, detail: result.split('\n')[0].slice(0, 200) });
			messages.push({ role: 'tool', callId: call.callId, text: result });
		}

		if (failedVerifications >= MAX_VERIFY_ATTEMPTS && !verified) {
			emit({ kind: 'stopped', reason: 'verifyLimit', message: `The change failed CloudForge verification ${MAX_VERIFY_ATTEMPTS} times, so the agent stopped. The findings above show what is blocking.` });
			return { history: messages, verified };
		}
	}
	emit({ kind: 'stopped', reason: 'stepLimit', message: `The agent used its ${MAX_AGENT_STEPS} steps for this message. Ask it to continue if needed.` });
	return { history: messages, verified };
}

interface ToolOutcome {
	readonly ok: boolean;
	readonly text: string;
	readonly changeSet?: ProposedChangeSet;
	readonly verification?: Verification;
}

async function runTool(call: LoopToolCall, input: TurnInput, service: LoopService): Promise<ToolOutcome> {
	const args = typeof call.input === 'object' && call.input !== null ? call.input as Record<string, unknown> : {};
	const scope = input.scope;
	const scoped = scope ? { workspaceId: scope.workspaceId, architectureId: scope.architectureId } : {};
	const asJson = async (method: string, params: Record<string, unknown>, pick?: (value: Record<string, unknown>) => unknown): Promise<ToolOutcome> => {
		const res = await service.call<Record<string, unknown>>(method, params);
		if (!res.ok) {
			return { ok: false, text: errorText(res.error.code) };
		}
		const value = pick ? pick(res.value) : res.value;
		return { ok: true, text: typeof value === 'string' ? value : JSON.stringify(value) };
	};
	switch (call.name) {
		case 'read_architecture_brief':
			return asJson('agentArchitectureBrief', scoped, v => v.markdown);
		case 'read_resource':
			if (typeof args.address !== 'string' || !args.address.trim()) {
				return { ok: false, text: 'read_resource needs an address.' };
			}
			return asJson('agentReadResource', { ...scoped, address: args.address.trim() });
		case 'read_file':
			if (typeof args.fileName !== 'string' || !args.fileName.trim()) {
				return { ok: false, text: 'read_file needs a fileName.' };
			}
			return asJson('agentReadFile', { ...scoped, fileName: args.fileName.trim() });
		case 'search_resource_types':
			if (typeof args.query !== 'string' || !args.query.trim()) {
				return { ok: false, text: 'search_resource_types needs a query.' };
			}
			return asJson('agentSearchTypes', {
				query: args.query.trim().slice(0, 200),
				...(typeof args.limit === 'number' && Number.isSafeInteger(args.limit) ? { limit: Math.min(50, Math.max(1, args.limit)) } : {})
			});
		case 'describe_resource_type':
			if (typeof args.typeName !== 'string' || !/^[a-z0-9_]{1,128}$/.test(args.typeName)) {
				return { ok: false, text: 'describe_resource_type needs an exact type name such as azurerm_subnet.' };
			}
			return asJson('agentDescribeSchema', { typeName: args.typeName, ...(args.kind === 'data' ? { kind: 'data' } : {}) });
		case 'propose_changes': {
			const changeSet = parseProposedChangeSet(call.input);
			if (typeof changeSet === 'string') {
				return { ok: false, text: changeSet };
			}
			const res = await service.call<unknown>('agentVerifyChangeSet', {
				...scoped,
				...(scope ? { baseSourceRevision: scope.sourceRevision } : {}),
				files: changeSet.files.map(f => ({ fileName: f.fileName, contents: f.contents }))
			});
			if (!res.ok) {
				return { ok: false, text: errorText(res.error.code) };
			}
			const verification = parseVerification(res.value);
			if (!verification) {
				return { ok: false, text: 'CloudForge returned an unreadable verification result.' };
			}
			return { ok: verification.passed, text: verificationForModel(verification), changeSet, verification };
		}
		default:
			return { ok: false, text: `Unknown tool ${call.name}.` };
	}
}
