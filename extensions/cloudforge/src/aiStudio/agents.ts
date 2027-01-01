/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// CloudForge Agents: what runs, on which architecture, and with which rights. No `vscode` import, so the
// tests drive it with a real or a stand-in server.

import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import * as path from 'node:path';
import { choicesFile } from './agentParts.ts';
import { agUiDiscoveryFile } from './agUiCanvas.ts';
import { agentCalls, agentColour, agentConfig, agentTaskLaunch, canvasMarks, canvasPlayers, CHANGED_MS, EMPTY_ROOM, externalAgentChoices, externalAgentLabels, FIRST_START_CALLS, isDefaultOrcaWorkspaceDir, isIsolatedWorktreePath, agentInFront, mcpServerName, mcpServerParams, mergeRoom, parseCanvasCalls, parseLiveRoom, withWorking, type AgentChoice, type AgentQuickTask, type AgentQuickTaskContext, type AgentScope, type AgentsLayout, type AgentsState, type AgentsView, type LiveCanvasCall, type LiveEvent, type LiveRoom } from './agentsModel.ts';
import { callAll, linkEngine, startAgents, type AgentsServer } from './agentsServer.ts';
import type { BridgeModel } from './aiStudioModel.ts';
import { ownAgentsFolder } from './ownAgents.ts';
import type { AgentCanvasCall, CanvasAgents } from '../canvas/protocol.ts';

const POLL_MS = 1200;
/** While agents are here they may be waiting for the canvas. */
const BUSY_POLL_MS = 400;
/** A server that ran this long and then stopped is started again, once in this time. */
const STARTS_AGAIN_MS = 60_000;
const KEPT_RENAMES = 100;
/** An agent says again that it works before each step. One that was stopped says nothing. */
const WORKING_MS = 180_000;
/** A shared architecture is good for a day. It is shared again well before that. */
const SHARE_AGAIN_MS = 12 * 60 * 60 * 1000;
/** How often a running CloudForge Agents looks whether an architecture needs that. */
const LOOK_AGAIN_MS = 60 * 60 * 1000;
const SHARED_MINUTES = 24 * 60;
/** The page of CloudForge Agents answers well within this. */
const ECHO_MS = 3000;

export interface AgentsArchitecture {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly name: string;
	/** The project it is in. */
	readonly project?: string;
}

export interface AgentsHost {
	/** AI Studio's own data folder. */
	readonly dataRoot: string;
	readonly environment: NodeJS.ProcessEnv;
	locate(): { readonly layout?: AgentsLayout; readonly searched: readonly string[] };
	/** CloudForge Agent, when its files are there. */
	engine(): { readonly exe: string; readonly plugin: string; readonly rules: Record<string, unknown>; readonly env?: Readonly<Record<string, string>> } | undefined;
	architecture(): AgentsArchitecture | undefined;
	/** Its folder, with the files CloudForge Agent reads the graph and the comments from. */
	prepare(architecture: AgentsArchitecture): Promise<{ readonly folder: string; readonly engineFile: string; readonly commentsFile: string } | undefined>;
	/** Lets agents read one architecture through CloudForge's tools, and propose changes. */
	share(architecture: AgentsArchitecture): Promise<{ readonly grantId: string; readonly launch: { readonly command: string; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> } } | undefined>;
	call(method: string, params: Record<string, unknown>): Promise<{ readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: { readonly code: string } }>;
	models(): Promise<{ readonly baseURL: string; readonly key: string; readonly models: readonly BridgeModel[] }>;
	subscriptions(): readonly string[];
	model(): string | undefined;
	helperModel?(): { readonly providerID: string; readonly id: string } | undefined;
	confirmLive(architecture: string): Promise<boolean>;
	changed(): void;
	/** Draws what agents hold and just changed on the canvas of this architecture. */
	draw?(architecture: AgentsArchitecture, agents: CanvasAgents): void;
	/** Lets an agent look at the drawing or change it; `undefined` when the canvas is not open. */
	canvas?(architecture: AgentsArchitecture, call: AgentCanvasCall): Promise<Readonly<Record<string, unknown>> | undefined>;
	/** Called when an agent creates one or more new architectures via `cloudforge_new_architecture`. */
	onArchitecturesCreated?(names: readonly string[]): void;
}

/** One architecture that agents can reach. Kept on disk, so what a crash left behind is taken away at the next start. */
interface Shared { readonly name: string; readonly serverId: string; readonly grantId: string; readonly at: number }

export class Agents {
	private state: AgentsState = 'off';
	private message = '';
	private focusing: Promise<void> = Promise.resolve();
	private showing: Promise<void> = Promise.resolve();
	private searched: readonly string[] = [];
	private server: AgentsServer | undefined;
	private starting: Promise<AgentsServer | undefined> | undefined;
	private generation = 0;
	/** The architecture whose agents are on screen. */
	private shown: AgentsArchitecture | undefined;
	/** The architecture currently open in the workbench, watched for canvas calls even when Agents is closed. */
	private active: AgentsArchitecture | undefined;
	private worktree: string | undefined;
	/** What CloudForge just brought to the front, and when. The page reports that back once, and it is not a choice of the person. */
	private readonly brought = new Map<string, number>();
	private live: AgentsArchitecture | undefined;
	private togglingLive = false;
	private known: LiveRoom = EMPTY_ROOM;
	private renamed: CanvasAgents['renamed'] = [];
	private drawn = '';
	/** What agents changed without live editing: a proposal that went onto the canvas. */
	private landed: (LiveEvent & { readonly architectureId: string })[] = [];
	private readonly colours = new Map<string, number>();
	/** Agents take turns on the canvas, in the order they asked. */
	private canvasTurn: Promise<void> = Promise.resolve();
	/** Keyed by `${architectureId}:${callId}` so switching architectures never drops a new architecture's call id 1. */
	private readonly canvasTaken = new Set<string>();
	/** Last processed `created` event sequence per architecture so switching architectures never skips creations. */
	private readonly seenCreatedSeq = new Map<string, number>();
	/** Grants issued or renewed during this CloudForge process (so stale shared.json entries from an earlier run are always verified). */
	private readonly verifiedGrants = new Set<string>();
	/** Architectures whose MCP server has been verified & registered in Orca during this run (`architectureId -> serverId`). */
	private readonly sharedThisRun = new Map<string, string>();
	private startedAt = 0;
	private detected: readonly string[] = [];
	private choices: readonly AgentChoice[] = [{ id: 'opencode2', label: 'CloudForge Agent' }];
	private timer: ReturnType<typeof setTimeout> | undefined;
	private readonly host: AgentsHost;

	constructor(host: AgentsHost) { this.host = host; }

	private get dataDir(): string { return path.join(this.host.dataRoot, 'agents'); }
	/** Isolated directory for CloudForge Agents worktrees (separate from standalone Orca's ~/orca/workspaces and outside Terraform folders). */
	get workspacesDir(): string { return path.join(this.dataDir, 'workspaces'); }
	private file(name: string): string { return path.join(this.host.dataRoot, 'agents-setup', name); }

	get view(): AgentsView {
		const open = this.host.architecture();
		const now = Date.now();
		const busyHere = [...this.busy.values()].filter(work => work.architectureId === (this.shown ?? open)?.architectureId && now < work.until).length;
		return {
			state: this.state,
			generation: this.generation,
			message: this.message,
			searched: this.searched,
			architecture: open?.name,
			elsewhere: this.shown && open && this.shown.architectureId !== open.architectureId ? this.shown.name : undefined,
			live: !!this.live,
			shared: this.server?.owned === false,
			activeAgents: Math.max(this.known.agents.length, busyHere)
		};
	}

	/** The person has read what went wrong. */
	dismiss(): void {
		this.message = '';
		this.host.changed();
	}

	get running(): boolean { return this.state === 'ready'; }

	/** True when this architecture's MCP server has been verified and registered in the running Agents server. */
	isShared(architectureId: string | undefined): boolean {
		return !!architectureId && this.running && this.sharedThisRun.has(architectureId);
	}

	get detectedAgents(): readonly string[] { return this.detected; }

	get agentChoices(): readonly AgentChoice[] { return this.choices; }

	/** Reads which external agent CLIs are installed on this computer without holding up startup. */
	async refreshDetected(): Promise<void> {
		const server = this.server;
		if (!server) { return; }
		const raw = await server.call<unknown>('preflight.detectAgents', {}).catch(() => []);
		const found = externalAgentLabels(raw);
		const choices = externalAgentChoices(raw);
		if (this.server !== server || (JSON.stringify(found) === JSON.stringify(this.detected) && JSON.stringify(choices) === JSON.stringify(this.choices))) { return; }
		this.detected = found;
		this.choices = choices;
		this.host.changed();
	}

	/** A sign-in address for one view of the interface. It works once. */
	async address(): Promise<string | undefined> {
		return this.server?.address();
	}

	/** Starts the server when it is not running. Two callers share one start. */
	start(): Promise<AgentsServer | undefined> {
		if (this.server) { return Promise.resolve(this.server); }
		this.starting ??= this.launch().finally(() => { this.starting = undefined; });
		return this.starting;
	}

	/** Before anyone opens the window: the server runs and lists the open architecture. Nothing is shared with an agent, and no chat is opened. */
	async getReady(): Promise<void> {
		const server = await this.start();
		const architecture = this.host.architecture();
		// Opening the window tries this again, and says what went wrong.
		if (server && architecture) { await this.project(server, architecture).catch(() => undefined); }
	}

	private async launch(): Promise<AgentsServer | undefined> {
		const { layout, searched } = this.host.locate();
		this.searched = searched;
		if (!layout) { this.set('missing'); return undefined; }
		this.set('starting');
		try {
			await mkdir(path.dirname(this.file('x')), { recursive: true, mode: 0o700 });
			const server = await startAgents(layout, this.dataDir, this.host.environment);
			this.server = server;
			this.verifiedGrants.clear();
			this.sharedThisRun.clear();
			if (server.owned) {
				await this.takeAwayAll(server);
				await this.offerEngine(server);
				for (const [done, calls] of Object.entries(FIRST_START_CALLS)) {
					if (existsSync(this.file(done))) { continue; }
					await callAll(server, calls);
					await writeFile(this.file(done), '', 'utf8');
				}
				await this.isolateWorkspaceDir(server).catch(() => undefined);
			}
			const renewing = setInterval(() => { void this.renewAll().catch(() => undefined); }, LOOK_AGAIN_MS);
			renewing.unref();
			void server.closed.then(() => clearInterval(renewing));
			void server.closed.then(said => { if (this.server === server) { this.ended(said); } });
			this.generation++;
			this.startedAt = Date.now();
			this.set('ready');
			void this.refreshDetected();
			return server;
		} catch (error) {
			const server = this.server;
			this.server = undefined;
			await server?.stop().catch(() => undefined);
			this.set('failed', error instanceof Error ? error.message : String(error));
			return undefined;
		}
	}

	private set(state: AgentsState, message = ''): void {
		this.state = state;
		this.message = message;
		this.host.changed();
	}

	/** It stopped by itself, or with the window that ran it. One that worked until now is started again; one that keeps stopping is left for the person. */
	private ended(said: string): void {
		const joined = this.server?.owned === false;
		const again = joined || Date.now() - this.startedAt >= STARTS_AGAIN_MS;
		const used = !!this.shown;
		this.server = undefined;
		this.verifiedGrants.clear();
		this.sharedThisRun.clear();
		this.detected = [];
		this.choices = [{ id: 'opencode2', label: 'CloudForge Agent' }];
		this.forgetLive();
		this.shown = undefined;
		this.worktree = undefined;
		this.set('failed', said || 'CloudForge Agents stopped by itself.');
		if (!again) { return; }
		// Nobody had opened it here, so it only gets ready again.
		if (!used) { void this.getReady(); return; }
		void this.show().then(() => {
			if (!this.running || this.message) { return; }
			this.message = (joined ? 'The CloudForge window that ran the agents was closed, so they were started again here.' : 'CloudForge Agents stopped by itself and was started again.') + ' Open a conversation to go on with it, and turn on live editing again if you need it.';
			this.host.changed();
		});
	}

	/** Keeps CloudForge Agents worktrees in CloudForge's own isolated folder instead of clashing with standalone Orca's ~/orca/workspaces. */
	private async isolateWorkspaceDir(server: AgentsServer): Promise<void> {
		if (existsSync(this.file('isolated-workspaces'))) { return; }
		const current = await server.call<{ settings?: { workspaceDir?: string }; workspaceDir?: string }>('settings.get', {}).catch(() => undefined);
		const dir = current?.settings?.workspaceDir ?? current?.workspaceDir;
		if (isDefaultOrcaWorkspaceDir(dir, homedir())) {
			await mkdir(this.workspacesDir, { recursive: true });
			await server.call('settings.update', { workspaceDir: this.workspacesDir });
		}
		await writeFile(this.file('isolated-workspaces'), '', 'utf8');
	}

	/** Lists CloudForge Agents worktrees with their exact disk paths and whether they can safely be wiped from disk. */
	async listWorktrees(protectedFolders: readonly string[] = []): Promise<readonly { readonly id: string; readonly name: string; readonly path: string; readonly canWipe: boolean }[]> {
		const server = this.server ?? await this.start();
		if (!server) { return []; }
		const { worktrees } = await server.call<{ worktrees: { id: string; name?: string; displayName?: string; path?: string }[] }>('worktree.list', {}).catch(() => ({ worktrees: [] }));
		return worktrees.filter(wt => typeof wt.path === 'string' && wt.path.length > 0).map(wt => ({
			id: wt.id,
			name: wt.displayName || wt.name || path.basename(wt.path!),
			path: wt.path!,
			canWipe: isIsolatedWorktreePath(wt.path!, this.workspacesDir, protectedFolders)
		}));
	}

	/** Removes a CloudForge Agents worktree and, when it lives strictly inside CloudForge's isolated workspaces folder, wipes it from disk. */
	async wipeWorktree(worktree: { readonly id: string; readonly path: string }, protectedFolders: readonly string[] = []): Promise<{ readonly removed: boolean; readonly wiped: boolean; readonly reason?: string }> {
		if (!isIsolatedWorktreePath(worktree.path, this.workspacesDir, protectedFolders)) {
			return { removed: false, wiped: false, reason: 'Refused: this folder is outside CloudForge Agents isolated workspaces or belongs to an active architecture.' };
		}
		const server = this.server;
		if (server) {
			await server.call('worktree.sleep', { worktree: `id:${worktree.id}` }).catch(() => undefined);
			await server.call('worktree.rm', { worktree: `id:${worktree.id}`, force: true }).catch(() => undefined);
		}
		await rm(worktree.path, { recursive: true, force: true });
		return { removed: true, wiped: !existsSync(worktree.path) };
	}

	/** Hands a summarized conversation from Workbench Chat directly to a chosen agent in CloudForge Agents. */
	async handoffConversation(prompt: string, agent?: string): Promise<boolean> {
		const open = this.host.architecture();
		if (!this.server || !this.worktree || !this.shown || (open && this.shown.architectureId !== open.architectureId)) {
			await this.show();
		}
		if (!this.server || !this.worktree || !prompt.trim()) { return false; }
		await this.server.call('agent.launch', {
			agent: agent?.trim() || 'opencode2',
			target: { kind: 'existing', worktree: `id:${this.worktree}` },
			surface: 'chat',
			presentation: 'focused',
			prompt: { text: prompt.trim(), delivery: 'draft' }
		});
		return true;
	}

	/** Reads Orca daemon-wide multi-agent activity & chat-history disk usage (gracefully returns undefined fields when unsupported). */
	async readDaemonUsage(): Promise<{ readonly attentionCount?: number; readonly orcaChatBytes?: number; readonly codexChatBytes?: number }> {
		const server = this.server;
		if (!server) { return {}; }
		const [marks, orcaDisk, codexDisk] = await Promise.all([
			server.call<{ marks?: unknown[]; items?: unknown[] }>('agentActivity.marks', {}).catch(() => undefined),
			server.call<{ bytes?: number }>('workspaceCleanup.orcaChatHistoryDiskUsage', {}).catch(() => undefined),
			server.call<{ bytes?: number }>('workspaceCleanup.codexHistoryDiskUsage', {}).catch(() => undefined)
		]);
		const markList = Array.isArray(marks?.marks) ? marks.marks : Array.isArray(marks?.items) ? marks.items : undefined;
		return {
			...(markList ? { attentionCount: markList.length } : {}),
			...(typeof orcaDisk?.bytes === 'number' ? { orcaChatBytes: orcaDisk.bytes } : {}),
			...(typeof codexDisk?.bytes === 'number' ? { codexChatBytes: codexDisk.bytes } : {})
		};
	}

	/** Runs Orca's safe built-in cleanup for old deleted-workspace chat history. */
	async cleanOldChatHistory(): Promise<boolean> {
		const server = this.server ?? await this.start();
		if (!server) { return false; }
		return server.call('workspaceCleanup.deleteOldOrcaChats', {}).then(() => true, () => false);
	}

	// ----- CloudForge Agent

	private async offerEngine(server: AgentsServer): Promise<void> {
		const engine = this.host.engine();
		if (!engine) { return; }
		const link = await linkEngine(engine.exe, this.host.dataRoot, process.platform);
		await this.writeEngineConfig();
		await callAll(server, agentCalls(link, this.file('engine.json'), this.host.dataRoot, engine.env));
	}

	/** Agents started from now on use the models as they are connected now. */
	async writeEngineConfig(): Promise<void> {
		const engine = this.host.engine();
		if (!engine || this.server?.owned === false) { return; }
		const { baseURL, key, models } = await this.host.models();
		await writeFile(this.file('model-key'), key, { encoding: 'utf8', mode: 0o600 });
		await this.replace('engine.json', agentConfig({
			rules: engine.rules, plugin: engine.plugin, scopesFile: this.file('scopes.json'), choicesFile: choicesFile(this.host.dataRoot), ownAgents: ownAgentsFolder(this.host.dataRoot), baseURL, keyFile: this.file('model-key'), models,
			subscriptions: this.host.subscriptions(), model: this.host.model(), helperModel: this.host.helperModel?.()
		}));
	}

	private async replace(name: string, value: unknown): Promise<void> {
		const next = this.file(`${name}.${process.pid}.new`);
		await writeFile(next, JSON.stringify(value, undefined, '\t'), { encoding: 'utf8', mode: 0o600 });
		await rename(next, this.file(name));
	}

	private async read<T>(name: string): Promise<Record<string, T>> {
		try {
			const value: unknown = JSON.parse(await readFile(this.file(name), 'utf8'));
			return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, T> : {};
		} catch {
			return {};
		}
	}

	// ----- architectures

	/** Makes an architecture's folder a project of CloudForge Agents. Nothing is shared with an agent by that. */
	async project(server: AgentsServer, architecture: AgentsArchitecture): Promise<string> {
		const ready = await this.host.prepare(architecture);
		if (!ready) { throw new Error('The architecture could not be read. Refresh it and try again.'); }
		const scopes = await this.read<AgentScope>('scopes.json');
		await this.replace('scopes.json', { ...scopes, [ready.folder]: { engineFile: ready.engineFile, commentsFile: ready.commentsFile, cache: path.join(this.host.dataRoot, 'context', 'graph-cache.json') } });
		const { repo } = await server.call<{ repo: { id: string } }>('repo.add', { path: ready.folder, kind: 'folder', displayName: architecture.name });
		// Only how the list looks, so the agents work without it too.
		if (architecture.project) { await this.putUnder(server, repo.id, architecture.project).catch(() => undefined); }
		return repo.id;
	}

	/** The list shows an architecture under its project. */
	private async putUnder(server: AgentsServer, repoId: string, project: string): Promise<void> {
		const { groups } = await server.call<{ groups: { id: string; name: string }[] }>('projectGroup.list', {});
		const group = groups.find(g => g.name === project) ?? (await server.call<{ group: { id: string } }>('projectGroup.create', { name: project })).group;
		await server.call('projectGroup.moveProject', { repo: `id:${repoId}`, groupId: group.id });
	}

	/** Registers a newly created architecture in the already-running Agents sidebar without switching focus. */
	async registerArchitecture(architecture: AgentsArchitecture): Promise<boolean> {
		if (!this.server) { return false; }
		try {
			await this.project(this.server, architecture);
			return true;
		} catch {
			return false;
		}
	}

	/** Brings the open architecture to the front and lets its agents read it. One after the other, so the last one opened stays. */
	show(): Promise<void> {
		return this.showing = this.showing.catch(() => undefined).then(async () => { await this.showOpen(false); });
	}

	/** Force-rebinds the open architecture's MCP server in Orca and re-attaches the live canvas bridge. */
	async reconnect(): Promise<{ readonly reconnected: boolean; readonly serverName?: string; readonly liveRestored: boolean; readonly error?: string }> {
		let outcome: { readonly reconnected: boolean; readonly serverName?: string; readonly liveRestored: boolean; readonly error?: string } = { reconnected: false, liveRestored: false };
		await (this.showing = this.showing.catch(() => undefined).then(async () => {
			outcome = await this.showOpen(true);
		}));
		return outcome;
	}

	private async showOpen(forceShare: boolean): Promise<{ readonly reconnected: boolean; readonly serverName?: string; readonly liveRestored: boolean; readonly error?: string }> {
		const server = await this.start();
		// Asked after the start: that takes seconds, and by then another architecture can be open.
		const architecture = this.host.architecture();
		if (!server || !architecture) {
			return { reconnected: false, liveRestored: false, error: !server ? (this.message || 'CloudForge Agents is not running.') : 'Open an architecture in CloudForge first.' };
		}
		try {
			const repoId = await this.project(server, architecture);
			const before = (await this.read<Shared>('shared.json'))[architecture.architectureId]?.grantId;
			const shared = await this.shareWith(server, architecture, repoId, forceShare);
			// Shared again after half a day or after reconnect: move live editing onto the fresh grant.
			let liveRestored = false;
			if (this.live?.architectureId === architecture.architectureId && (forceShare || shared.grantId !== before)) {
				if ((await this.host.call('setMcpGrantLive', { grantId: shared.grantId, live: true })).ok) {
					liveRestored = true;
				} else {
					this.forgetLive();
				}
			}
			const { worktrees } = await server.call<{ worktrees: { id: string; repoId: string }[] }>('worktree.list', {});
			this.worktree = worktrees.find(w => w.repoId === repoId)?.id;
			await this.focus();
			if (this.live && this.live.architectureId !== architecture.architectureId) { await this.setLive(false); }
			if (this.shown && this.shown.architectureId !== architecture.architectureId) {
				const prev = this.shown;
				this.known = EMPTY_ROOM;
				this.renamed = [];
				this.drawn = '';
				for (const key of this.canvasTaken) {
					if (key.startsWith(`${prev.architectureId}:`)) { this.canvasTaken.delete(key); }
				}
				this.draw(prev);
			}
			this.shown = architecture;
			if (this.host.canvas) { this.scheduleWatch(); }
			this.host.changed();
			return { reconnected: true, serverName: shared.name, liveRestored };
		} catch (error) {
			const msg = error instanceof Error ? error.message : String(error);
			this.message = msg;
			this.host.changed();
			return { reconnected: false, liveRestored: false, error: msg };
		}
	}

	/** Launches a focused native Orca agent chat tab on the active architecture with a pre-built task prompt. */
	async launchTask(task: AgentQuickTask, context: AgentQuickTaskContext = {}): Promise<boolean> {
		const open = this.host.architecture();
		if (!this.server || !this.worktree || !this.shown || (open && this.shown.architectureId !== open.architectureId)) {
			await this.show();
		}
		if (!this.server || !this.worktree) { return false; }
		const call = agentTaskLaunch(`id:${this.worktree}`, task, {
			architecture: this.shown?.name ?? this.host.architecture()?.name,
			...context
		});
		if (!call) { return false; }
		await this.server.call(call.method, call.params);
		return true;
	}

	/** The folder of a project that the person chose in the interface. Nothing when CloudForge itself brought it to the front. */
	async chosenFolder(worktree: string): Promise<string | undefined> {
		const at = this.brought.get(worktree);
		this.brought.delete(worktree);
		if (!this.server || worktree === this.worktree || at !== undefined && Date.now() - at < ECHO_MS) { return undefined; }
		const { worktrees } = await this.server.call<{ worktrees: { id: string; path?: string }[] }>('worktree.list', {});
		return worktrees.find(w => w.id === worktree)?.path;
	}

	/** A page that has just connected starts empty, so it asks for this again. One after the other: two at a time would open two chats. */
	focus(): Promise<void> {
		return this.focusing = this.focusing.catch(() => undefined).then(() => this.toFront());
	}

	/** The person finds an agent to talk to, not an empty terminal. Says why when that does not work; the rest does. */
	private async toFront(): Promise<void> {
		if (!this.server || !this.worktree) { return; }
		const worktree = `id:${this.worktree}`;
		this.brought.set(this.worktree, Date.now());
		await this.server.call('worktree.activate', { worktree, navigation: 'all' });
		this.message = '';
		if (!this.host.engine()) { return; }
		try {
			const { tabs } = await this.server.call<{ tabs: Parameters<typeof agentInFront>[1] }>('session.tabs.list', { worktree });
			const agent = agentInFront(worktree, tabs);
			if (agent) { await this.server.call(agent.method, agent.params); }
		} catch (error) {
			this.message = error instanceof Error ? error.message : String(error);
		}
	}

	private async shareWith(server: AgentsServer, architecture: AgentsArchitecture, repoId: string, force = false): Promise<Shared> {
		const name = mcpServerName(architecture.name, architecture.architectureId);
		const all = await this.read<Shared>('shared.json');
		const known = all[architecture.architectureId];
		const { servers } = await server.call<{ servers: { id: string; name: string }[] }>('mcpServers.list', {});
		const stillInCatalog = !!known && servers.some(entry => entry.id === known.serverId && entry.name === name);
		if (!force && known && stillInCatalog) {
			const freshHere = (!server.owned || this.verifiedGrants.has(known.grantId)) && Date.now() - known.at < SHARE_AGAIN_MS;
			if (freshHere || await this.renew(architecture.architectureId, known)) {
				this.verifiedGrants.add(known.grantId);
				this.sharedThisRun.set(architecture.architectureId, known.serverId);
				return known;
			}
		}
		const issued = await this.host.share(architecture);
		if (!issued) { throw new Error('CloudForge could not share this architecture with the agents.'); }
		if (known) { await this.takeAway(server, known); }
		try {
			// An entry that CloudForge no longer knows of, for example after a crash or restart, would block the name for good.
			const latest = known ? (await server.call<{ servers: { id: string; name: string }[] }>('mcpServers.list', {})).servers : servers;
			for (const left of latest.filter(entry => entry.name === name)) { await server.call('mcpServers.remove', { id: left.id }); }
			const engine = this.host.engine();
			const launch = {
				...issued.launch,
				env: {
					...issued.launch.env,
					CLOUDFORGE_AGENT_CHOICES_FILE: choicesFile(this.host.dataRoot),
					CLOUDFORGE_AGUI_DISCOVERY_FILE: agUiDiscoveryFile(this.host.dataRoot),
					...(engine ? { CLOUDFORGE_SKILLS_DIR: path.join(engine.plugin, 'skills') } : {})
				}
			};
			const added = await server.call<{ server: { id: string } }>('mcpServers.add', mcpServerParams(name, launch, repoId));
			const shared: Shared = { name, serverId: added.server.id, grantId: issued.grantId, at: Date.now() };
			this.verifiedGrants.add(shared.grantId);
			this.sharedThisRun.set(architecture.architectureId, shared.serverId);
			await this.replace('shared.json', { ...await this.read<Shared>('shared.json'), [architecture.architectureId]: shared });
			return shared;
		} catch (error) {
			await this.host.call('revokeMcpGrant', { grantId: issued.grantId });
			throw error;
		}
	}

	/** More time for the same access, so an agent that is at work keeps its tools. */
	private async renew(architectureId: string, shared: Shared): Promise<boolean> {
		if (!(await this.host.call('renewMcpGrant', { grantId: shared.grantId, ttlMinutes: SHARED_MINUTES })).ok) { return false; }
		this.verifiedGrants.add(shared.grantId);
		await this.replace('shared.json', { ...await this.read<Shared>('shared.json'), [architectureId]: { ...shared, at: Date.now() } });
		return true;
	}

	/** Agents can work for days without anyone opening their tab. */
	async renewAll(): Promise<void> {
		for (const [architectureId, shared] of Object.entries(await this.read<Shared>('shared.json'))) {
			if (this.server?.owned && Date.now() - shared.at >= SHARE_AGAIN_MS) { await this.renew(architectureId, shared); }
		}
	}

	private async takeAway(server: AgentsServer | undefined, shared: Shared): Promise<void> {
		this.verifiedGrants.delete(shared.grantId);
		for (const [archId, serverId] of this.sharedThisRun) {
			if (serverId === shared.serverId) { this.sharedThisRun.delete(archId); }
		}
		await this.host.call('revokeMcpGrant', { grantId: shared.grantId }).catch(() => undefined);
		await server?.call('mcpServers.remove', { id: shared.serverId }).catch(() => undefined);
	}

	/** Nothing an earlier run shared stays reachable. */
	private async takeAwayAll(server: AgentsServer | undefined): Promise<void> {
		const all = Object.values(await this.read<Shared>('shared.json'));
		await Promise.all(all.map(shared => this.takeAway(server, shared)));
		this.verifiedGrants.clear();
		this.sharedThisRun.clear();
		await this.replace('shared.json', {});
	}

	// ----- live editing

	/** Off means: changes only as proposals. On is asked for in a native dialog, for this architecture and this run. */
	async setLive(on: boolean): Promise<void> {
		const target = on ? this.shown : this.live;
		if (!target || on === !!this.live) { return; }
		this.togglingLive = true;
		clearTimeout(this.timer);
		this.timer = undefined;
		try {
			if (on && !await this.host.confirmLive(target.name)) { return; }
			let shared = (await this.read<Shared>('shared.json'))[target.architectureId];
			let result = shared && await this.host.call('setMcpGrantLive', { grantId: shared.grantId, live: on });
			if (on && !result?.ok && this.server) {
				// Auto-heal a dropped MCP grant/catalog entry instead of making the user restart Agents.
				try {
					const repoId = await this.project(this.server, target);
					shared = await this.shareWith(this.server, target, repoId, true);
					result = await this.host.call('setMcpGrantLive', { grantId: shared.grantId, live: true });
				} catch {
					// Fall through to the user-facing message below.
				}
			}
			if (on && !result?.ok) {
				this.message = 'CloudForge could not turn on live editing. Click Reconnect in the toolbar and retry.';
				this.host.changed();
				return;
			}
			this.message = '';
			this.forgetLive();
			if (on) {
				this.live = target;
				this.poll();
			} else if (this.shown && this.host.canvas) {
				this.scheduleWatch();
			}
			this.host.changed();
		} finally {
			this.togglingLive = false;
			if (!this.timer && this.watched()) { this.scheduleWatch(); }
		}
	}

	private forgetLive(): void {
		const was = this.live;
		this.live = undefined;
		this.known = EMPTY_ROOM;
		this.canvasTaken.clear();
		clearTimeout(this.timer);
		this.timer = undefined;
		if (was) { this.draw(was); }
	}

	/** Keeps the canvas bridge listening for the open architecture even when CloudForge Agents is closed (e.g. Workbench Chat). */
	watchActive(architecture: AgentsArchitecture | undefined): void {
		const same = this.active?.workspaceId === architecture?.workspaceId && this.active?.architectureId === architecture?.architectureId;
		this.active = architecture;
		if (!same && !this.live) {
			this.known = EMPTY_ROOM;
			this.renamed = [];
			this.drawn = '';
			this.canvasTaken.clear();
		}
		if (this.watched()) { this.scheduleWatch(); }
		else { clearTimeout(this.timer); this.timer = undefined; }
	}

	private watched(): AgentsArchitecture | undefined {
		return this.live ?? (this.host.canvas ? (this.active ?? this.shown) : undefined);
	}

	/** Gentle background watch so canvas `look`/`how` (and Workbench Chat `edit`) calls are answered even when Agents or Live editing is off. */
	private scheduleWatch(): void {
		clearTimeout(this.timer);
		const target = this.watched();
		if (!target) { return; }
		const delay = this.live || this.known.agents.length ? BUSY_POLL_MS : POLL_MS;
		this.timer = setTimeout(() => { this.poll(); }, delay);
		this.timer.unref?.();
	}

	private poll(): void {
		clearTimeout(this.timer);
		const target = this.watched();
		if (!target) { return; }
		void this.sync().finally(() => {
			if (this.watched() === target) {
				this.scheduleWatch();
			}
		});
	}

	/** Reads what agents did since the last time. The canvas waits for it before it shows files agents changed. */
	async sync(): Promise<void> {
		const target = this.watched();
		if (!target) { return; }
		await this.host.call('readLiveAgents', { workspaceId: target.workspaceId, architectureId: target.architectureId, sinceSequence: this.known.sequence }).then(result => {
			if (this.watched() !== target) { return; }
			const next = result.ok ? parseLiveRoom(result.value) : undefined;
			if (next) {
				const beforeCount = this.known.agents.length;
				this.known = mergeRoom(this.known, next);
				this.renamed = [...this.renamed, ...next.events.flatMap(e => e.renamed)].slice(-KEPT_RENAMES);
				this.draw(target);
				if (this.known.agents.length !== beforeCount) { this.host.changed(); }
				const lastCreatedSeq = this.seenCreatedSeq.get(target.architectureId) ?? 0;
				let maxCreatedSeq = lastCreatedSeq;
				const created = next.events
					.filter(event => event.kind === 'created' && event.sequence > lastCreatedSeq)
					.flatMap(event => {
						maxCreatedSeq = Math.max(maxCreatedSeq, event.sequence);
						return event.addresses;
					});
				if (maxCreatedSeq > lastCreatedSeq) { this.seenCreatedSeq.set(target.architectureId, maxCreatedSeq); }
				if (created.length > 0) { this.host.onArchitecturesCreated?.([...new Set(created)]); }
				for (const call of parseCanvasCalls(result.ok && result.value)) { this.onCanvas(target, call); }
			}
		}, () => undefined);
	}

	/** The canvas carries it out while this goes on listening. A call is taken once, however often it is seen. */
	private onCanvas(architecture: AgentsArchitecture, { id, agent, own, request }: LiveCanvasCall): void {
		const { canvas } = this.host;
		const key = `${architecture.architectureId}:${id}`;
		const isEdit = request.op === 'edit';
		if (!canvas || this.canvasTaken.has(key) || (isEdit && !own && this.togglingLive)) { return; }
		this.canvasTaken.add(key);
		if (this.canvasTaken.size > 200) {
			const first = this.canvasTaken.values().next().value;
			if (first !== undefined) { this.canvasTaken.delete(first); }
		}
		this.canvasTurn = this.canvasTurn.then(async () => {
			if (isEdit && this.live !== architecture && !own) {
				const refused = await this.host.call('answerLiveCanvas', {
					workspaceId: architecture.workspaceId,
					architectureId: architecture.architectureId,
					id,
					answer: { applied: false, reason: 'Live editing is off for this architecture. Ask the person to switch it on in CloudForge Agents.' }
				});
				if (!refused.ok) { this.canvasTaken.delete(key); }
				return;
			}
			if (this.live !== architecture && this.shown !== architecture && this.active !== architecture) { return; }
			const answer = await canvas(architecture, { agent, request }).catch(() => undefined) ?? { applied: false, reason: 'The architecture is not open on the canvas. Ask the person to open it in CloudForge.' };
			const replied = await this.host.call('answerLiveCanvas', { workspaceId: architecture.workspaceId, architectureId: architecture.architectureId, id, answer });
			if (!replied.ok) { this.canvasTaken.delete(key); }
		}).catch(() => { this.canvasTaken.delete(key); });
	}

	colourOf(agent: string): number { return agentColour(agent, this.colours); }

	/** An agent's proposal goes onto the canvas now. Called before the files change, so the canvas knows what was there. No addresses: it did not work out. */
	landing(architecture: AgentsArchitecture, agent: string, addresses: readonly string[]): void {
		this.landed = addresses.length
			? [...this.landed, { sequence: 0, at: new Date().toISOString(), agent, kind: 'edited', text: '', addresses, renamed: [], architectureId: architecture.architectureId }]
			: this.landed.filter(event => event.agent !== agent);
		this.draw(architecture);
		// The marks go by themselves, also when nothing else draws.
		setTimeout(() => this.draw(architecture), CHANGED_MS + 100).unref();
	}

	/** Agents that began on a message, each with its end in case nobody says so. */
	private readonly busy = new Map<string, { readonly architectureId: string; readonly doing: string; readonly at: readonly string[]; readonly until: number }>();

	/** An agent began on something, or ended with no `doing`. `at`: the blocks it looks at. */
	working(architecture: AgentsArchitecture, agent: string, doing: string | undefined, at: readonly string[] = []): void {
		if (doing) {
			this.busy.set(agent, { architectureId: architecture.architectureId, doing, at, until: Date.now() + WORKING_MS });
			setTimeout(() => this.draw(architecture), WORKING_MS + 100).unref();
		} else {
			this.busy.delete(agent);
		}
		this.draw(architecture);
	}

	private draw(architecture: AgentsArchitecture): void {
		const now = Date.now();
		const working = new Map([...this.busy].filter(([, work]) => work.architectureId === architecture.architectureId && now < work.until).map(([agent, work]) => [agent, work]));
		this.landed = this.landed.filter(event => now - Date.parse(event.at) < CHANGED_MS);
		const events = [...this.known.events, ...this.landed.filter(event => event.architectureId === architecture.architectureId)];
		const room = withWorking({ ...this.known, events }, working);
		const agents = { marks: canvasMarks(room, now, this.colours), players: canvasPlayers(room, now, this.colours), renamed: this.renamed };
		const drawn = JSON.stringify(agents);
		if (drawn === this.drawn) { return; }
		this.drawn = drawn;
		this.host.draw?.(architecture, agents);
	}

	// ----- end

	/** Ends every agent. Their conversations stay and can be opened again after the next start. */
	async stop(): Promise<void> {
		await this.starting?.catch(() => undefined);
		const server = this.server;
		if (!server) { this.set('off'); return; }
		if (this.live) { await this.setLive(false); }
		clearTimeout(this.timer);
		this.timer = undefined;
		this.server = undefined;
		this.verifiedGrants.clear();
		this.sharedThisRun.clear();
		this.detected = [];
		this.choices = [{ id: 'opencode2', label: 'CloudForge Agent' }];
		this.shown = undefined;
		this.worktree = undefined;
		this.set('off');
		// The window that started it ends it. Until then its agents keep what they were given there.
		if (!server.owned) { await server.stop(); return; }
		const { worktrees } = await server.call<{ worktrees: { id: string }[] }>('worktree.list', {}).catch(() => ({ worktrees: [] }));
		await Promise.all(worktrees.map(w => server.call('terminal.sleep', { worktree: `id:${w.id}` }).catch(() => undefined)));
		await this.takeAwayAll(server).catch(() => undefined);
		await server.stop();
	}
}
