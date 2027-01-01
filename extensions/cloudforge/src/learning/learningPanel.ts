/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Stage 12B: CloudForge Learning Studio, Baked-in Skills (12), Starter Blueprints (5),
// Pending Proposal Review (with guarded Stage 10D batch save handoff), and Scoped MCP Agents.

import { checkpointBeforeChange, noteHistoryIntent } from '../history/intents';
import { randomBytes } from 'node:crypto';
import {
	commands,
	ConfigurationTarget,
	env,
	EventEmitter,
	l10n,
	ThemeIcon,
	TreeItem,
	TreeItemCollapsibleState,
	Uri,
	ViewColumn,
	window,
	workspace,
	type Disposable,
	type Event,
	type ExtensionContext,
	type TreeDataProvider,
	type WebviewPanel
} from 'vscode';
import { staleUserMessage } from '../canvas/staleRefresh';
import { registerCloudForgeMcpProvider } from './mcpProvider';
import { registerCloudForgeChatParticipant } from './chatParticipant';

import { detectCursorResourceAddress, registerLearningEditorProviders } from './editorNotes';
import { ProposalDiffProvider } from './proposalDiff';
import { aiConnections } from '../aiStudio/aiConnections.ts';
import { agentOf } from '../aiStudio/agentsModel.ts';
import { changeWarning, type ChangeReview } from '../aiStudio/aiStudioModel.ts';
import { CloudForgeAiManager } from '../ai/providerRuntime';
import type { AiProviderView } from '../ai/model';
import {
	buildArchitectureStudyGuideMarkdown,
	buildExternalMcpConfigSnippet,
	buildLearningStudioHtml,
	categoryLabel,
	parseIssuedMcpGrant,
	parseLearningRecord,
	parseLearningStudioMessage,
	parseMcpGrantsList,
	parseSkillsList,
	parseTopologyBlueprint,
	parseTopologyBlueprintList,
	removedBlocks,
	touchedBlocks,
	type LearningMode,
	type LearningRecord,
	type AgentPreferenceKey,
	type AgentPreferences,
	AGENT_TABS,
	type LearningStudioTab,
	type McpGrantSummary,
	type PinnedSkill,
	type ProposalDraft,
	type ProposalFile,
	type SkillCategory,
	type StudyGuideGraphNode,
	type TopologyBlueprintSummary
} from './model';

type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code: string } };

export interface LearningGraph {
	readonly workspaceId: string;
	readonly architectureId: string;
	readonly sourceRevision: string;
	readonly nodes?: readonly (StudyGuideGraphNode & { readonly sourceFile?: string | null })[];
	readonly edges?: readonly unknown[];
}

export interface LearningHost {
	callService<T>(method: string, params: Record<string, unknown>): Promise<ServiceResult<T>>;
	getGraph(): LearningGraph | undefined;
	readonly onDidChangeGraph: Event<unknown>;
	architectureName(): string | undefined;
	reloadActiveArchitecture(): Promise<void>;
	/** Changes on the canvas or in an editor that no file has yet. */
	hasUnsavedWork(): boolean;
	/** Goes back to a revision of the Restore Center. */
	restoreTo(ref: { readonly workspaceId: string; readonly architectureId: string }, revisionId: string): Promise<boolean>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class LearningStore implements Disposable {
	private readonly changeEmitter = new EventEmitter<void>();
	readonly onDidChange = this.changeEmitter.event;
	skills: readonly PinnedSkill[] = [];
	safetyNotice: string | undefined;
	blueprints: readonly TopologyBlueprintSummary[] = [];
	record: LearningRecord | undefined;
	grants: readonly McpGrantSummary[] = [];
	/** Maps masked `grantIdPreview` -> full `grantId` for grants issued during this window session so users can revoke them with one click. */
	private readonly issuedGrantsByPreview = new Map<string, string>();
	private loading: Promise<void> | undefined;
	private pendingReload = false;

	constructor(private readonly host: LearningHost) { }

	rememberIssuedGrant(preview: string, grantId: string): void {
		this.issuedGrantsByPreview.set(preview, grantId);
	}

	resolveGrantId(preview: string): string | undefined {
		return this.issuedGrantsByPreview.get(preview);
	}

	forgetGrant(preview: string): void {
		this.issuedGrantsByPreview.delete(preview);
	}

	refresh(): Promise<void> {
		if (this.loading) {
			this.pendingReload = true;
			return this.loading;
		}
		this.loading = this.load().finally(() => {
			this.loading = undefined;
			if (this.pendingReload) {
				this.pendingReload = false;
				void this.refresh();
			}
		});
		return this.loading;
	}

	private async load(): Promise<void> {
		const graph = this.host.getGraph();
		const [skillsRes, blueprintsRes, recordRes, grantsRes] = await Promise.all([
			this.skills.length > 0
				? Promise.resolve(undefined)
				: this.host.callService<unknown>('listBuiltinSkills', {}),
			this.blueprints.length > 0
				? Promise.resolve(undefined)
				: this.host.callService<unknown>('getTopologyBlueprint', {}),
			graph
				? this.host.callService<unknown>('getLearningRecord', {
					workspaceId: graph.workspaceId,
					architectureId: graph.architectureId
				})
				: Promise.resolve(undefined),
			graph
				? this.host.callService<unknown>('listMcpGrants', {
					workspaceId: graph.workspaceId,
					architectureId: graph.architectureId
				})
				: this.host.callService<unknown>('listMcpGrants', {})
		]);

		if (skillsRes?.ok) {
			const parsed = parseSkillsList(skillsRes.value);
			if (parsed) {
				this.skills = parsed.skills;
				this.safetyNotice = parsed.safetyNotice;
			}
		}
		if (blueprintsRes?.ok) {
			const parsed = parseTopologyBlueprintList(blueprintsRes.value);
			if (parsed) {
				this.blueprints = parsed;
			}
		}
		if (!graph) {
			this.record = undefined;
		} else if (recordRes?.ok) {
			this.record = parseLearningRecord(recordRes.value);
		}
		if (grantsRes?.ok) {
			this.grants = parseMcpGrantsList(grantsRes.value) ?? [];
		}
		this.changeEmitter.fire();
	}

	dispose(): void {
		this.changeEmitter.dispose();
	}
}

type LearnTreeNode =
	| { readonly kind: 'section'; readonly section: 'task' | 'proposals' | 'skills' | 'blueprints' | 'agents' }
	| { readonly kind: 'requirement'; readonly id: string; readonly text: string; readonly addressed: boolean }
	| { readonly kind: 'proposal'; readonly proposal: ProposalDraft }
	| { readonly kind: 'skill'; readonly skill: PinnedSkill }
	| { readonly kind: 'blueprint'; readonly blueprint: TopologyBlueprintSummary }
	| { readonly kind: 'agentInfo'; readonly label: string; readonly description: string; readonly command?: string; readonly tab?: LearningStudioTab };

class CloudForgeLearnTreeProvider implements TreeDataProvider<LearnTreeNode>, Disposable {
	private readonly changeEmitter = new EventEmitter<LearnTreeNode | undefined>();
	readonly onDidChangeTreeData = this.changeEmitter.event;
	private readonly storeListener: Disposable;

	constructor(
		private readonly store: LearningStore,
		private readonly vscodeAgentEnabled: boolean
	) {
		this.storeListener = store.onDidChange(() => this.changeEmitter.fire(undefined));
	}

	getTreeItem(element: LearnTreeNode): TreeItem {
		switch (element.kind) {
			case 'section': {
				const pending = (this.store.record?.proposals ?? []).filter(p => p.status === 'pending').length;
				const activeGrants = this.store.grants.filter(g => g.active && !g.revoked).length;
				const reqs = this.store.record?.task?.requirements ?? [];
				const meta: Record<typeof element.section, { label: string; count: number; icon: string; expanded: boolean }> = {
					task: { label: this.store.record?.task?.title ?? l10n.t('Learning Task & Notes'), count: reqs.length, icon: 'checklist', expanded: reqs.length > 0 },
					proposals: { label: l10n.t('Pending Proposals'), count: pending, icon: 'git-pull-request', expanded: pending > 0 },
					skills: { label: l10n.t('Skills'), count: this.store.skills.length, icon: 'book', expanded: false },
					blueprints: { label: l10n.t('Starter Blueprints'), count: this.store.blueprints.length, icon: 'layers', expanded: false },
					agents: { label: l10n.t('Connect other agents'), count: activeGrants, icon: 'plug', expanded: false }
				};
				const cfg = meta[element.section];
				const item = new TreeItem(
					`${cfg.label} (${cfg.count})`,
					cfg.expanded ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.Collapsed
				);
				item.iconPath = new ThemeIcon(cfg.icon);
				return item;
			}
			case 'requirement': {
				const item = new TreeItem(element.text, TreeItemCollapsibleState.None);
				item.description = element.addressed ? l10n.t('addressed') : l10n.t('open');
				item.iconPath = new ThemeIcon(element.addressed ? 'pass-filled' : 'circle-outline');
				item.command = { command: 'cloudforge.openLearningStudio', title: l10n.t('Open Learning Task'), arguments: ['task'] };
				return item;
			}
			case 'proposal': {
				const item = new TreeItem(element.proposal.title, TreeItemCollapsibleState.None);
				item.description = `${element.proposal.status} · ${element.proposal.files.length} file(s)`;
				item.tooltip = `${element.proposal.origin}: ${element.proposal.summary}`;
				item.iconPath = new ThemeIcon(element.proposal.status === 'pending' ? 'diff' : 'check');
				item.command = { command: 'cloudforge.openLearningStudio', title: l10n.t('Review Proposal'), arguments: ['proposals'] };
				return item;
			}
			case 'skill': {
				const item = new TreeItem(element.skill.id, TreeItemCollapsibleState.None);
				item.description = categoryLabel(element.skill.category);
				item.tooltip = element.skill.purpose;
				item.iconPath = new ThemeIcon('sparkle');
				item.command = { command: 'cloudforge.openLearningStudio', title: l10n.t('Inspect Skill'), arguments: ['skills', element.skill.category] };
				return item;
			}
			case 'blueprint': {
				const item = new TreeItem(element.blueprint.title, TreeItemCollapsibleState.None);
				item.description = `${element.blueprint.cloud} · ${element.blueprint.fileNames.length} files`;
				item.tooltip = element.blueprint.summary;
				item.iconPath = new ThemeIcon('symbol-structure');
				item.command = { command: 'cloudforge.openLearningStudio', title: l10n.t('Inspect Blueprint'), arguments: ['blueprints'] };
				return item;
			}
			case 'agentInfo': {
				const item = new TreeItem(element.label, TreeItemCollapsibleState.None);
				item.description = element.description;
				item.iconPath = new ThemeIcon('radio-tower');
				if (element.command) {
					item.command = {
						command: element.command,
						title: element.label,
						...(element.tab ? { arguments: [element.tab] } : {})
					};
				}
				return item;
			}
		}
	}

	getChildren(element?: LearnTreeNode): LearnTreeNode[] {
		if (!element) {
			return [
				{ kind: 'section', section: 'task' },
				{ kind: 'section', section: 'proposals' },
				{ kind: 'section', section: 'skills' },
				{ kind: 'section', section: 'blueprints' },
				{ kind: 'section', section: 'agents' }
			];
		}
		if (element.kind !== 'section') {
			return [];
		}
		switch (element.section) {
			case 'task': {
				const reqs = this.store.record?.task?.requirements ?? [];
				if (reqs.length === 0) {
					return [{
						kind: 'agentInfo',
						label: l10n.t('Create Learning Task & Notes…'),
						description: l10n.t('checklist & rationale'),
						command: 'cloudforge.openLearningStudio',
						tab: 'task'
					}];
				}
				return reqs.map(r => ({ kind: 'requirement', id: r.id, text: r.text, addressed: r.status === 'addressed' }));
			}
			case 'proposals':
				return (this.store.record?.proposals ?? []).map(proposal => ({ kind: 'proposal', proposal }));
			case 'skills':
				return this.store.skills.map(skill => ({ kind: 'skill', skill }));
			case 'blueprints':
				return this.store.blueprints.map(blueprint => ({ kind: 'blueprint', blueprint }));
			case 'agents': {
				const rows: LearnTreeNode[] = [
					{
						kind: 'agentInfo',
						label: l10n.t('Models and sign-ins'),
						description: l10n.t('Claude, ChatGPT, API keys, this computer'),
						command: 'cloudforge.openLearningStudio',
						tab: 'models'
					},
					{
						kind: 'agentInfo',
						label: l10n.t('Skills and tokens'),
						description: l10n.t('what each message costs, and switches'),
						command: 'cloudforge.openLearningStudio',
						tab: 'parts'
					},
					{
						kind: 'agentInfo',
						label: l10n.t('VS Code Agent View'),
						description: this.vscodeAgentEnabled ? l10n.t('auto-discovered (cloudforge.mcp)') : l10n.t('unavailable'),
						command: 'cloudforge.openLearningStudio',
						tab: 'agents'
					},
					{
						kind: 'agentInfo',
						label: l10n.t('Copy Codex CLI / Claude Code Config…'),
						description: l10n.t('scoped MCP grant'),
						command: 'cloudforge.copyMcpConfig'
					}
				];
				for (const g of this.store.grants.filter(item => item.active && !item.revoked)) {
					rows.push({
						kind: 'agentInfo',
						label: `${g.clientLabel} (${g.grantIdPreview})`,
						description: g.displayName,
						command: 'cloudforge.openLearningStudio',
						tab: 'agents'
					});
				}
				return rows;
			}
		}
	}

	dispose(): void {
		this.storeListener.dispose();
		this.changeEmitter.dispose();
	}
}

export function activateLearning(context: ExtensionContext, host: LearningHost): ChangeReview {
	const store = new LearningStore(host);
	const mcp = registerCloudForgeMcpProvider({
		callService: (method, params) => host.callService(method, params),
		getActiveScope: () => {
			const graph = host.getGraph();
			const name = host.architectureName();
			if (!graph || !name) {
				return undefined;
			}
			return {
				workspaceId: graph.workspaceId,
				architectureId: graph.architectureId,
				architectureName: name,
				sourceRevision: graph.sourceRevision
			};
		},
		onDidChangeScope: host.onDidChangeGraph,
		onDidChangeGrants: () => { void store.refresh(); }
	});

	const treeProvider = new CloudForgeLearnTreeProvider(store, mcp.enabled);
	const treeView = window.createTreeView('cloudforge.learn', { treeDataProvider: treeProvider });
	const diffProvider = new ProposalDiffProvider();
	const aiManager = new CloudForgeAiManager(context);
	const editorNotesDisposable = registerLearningEditorProviders({
		getRecord: () => store.record,
		onDidChangeRecord: store.onDidChange
	});

	let agentPanel: WebviewPanel | undefined;
	let agentTab: LearningStudioTab = 'parts';
	let guidePanel: WebviewPanel | undefined;
	let guideTab: LearningStudioTab = 'proposals';
	let skillCategoryFilter: SkillCategory | 'all' = 'all';
	let statusMessage: string | undefined;
	let cachedAiProviders: readonly AiProviderView[] = [];

	async function refreshAiViewsAndRender(): Promise<void> {
		cachedAiProviders = await aiManager.getProviderViews();
		renderPanel();
	}

	function readAgentPreferences(): AgentPreferences {
		const studio = workspace.getConfiguration('cloudforge.aiStudio');
		const ai = workspace.getConfiguration('cloudforge.ai');
		const followUps = studio.get<string>('followUps', 'wait') === 'now' ? 'now' : 'wait';
		const routing = ai.get<string>('openRouter.routing', 'balanced');
		return {
			applyDirectly: studio.get<boolean>('applyDirectly', true),
			autoApprove: studio.get<boolean>('autoApprove', false),
			followUps,
			useDocuments: studio.get<boolean>('useDocuments', true),
			documentDesigns: studio.get<boolean>('documentDesigns', true),
			notify: studio.get<boolean>('notify', true),
			statusBar: studio.get<boolean>('statusBar', true),
			titleBar: studio.get<boolean>('titleBar', true),
			subscriptions: studio.get<boolean>('subscriptions', true),
			startInBackground: studio.get<boolean>('startInBackground', true),
			autoDiscoverLocal: ai.get<boolean>('autoDiscoverLocal', true),
			openRouterRouting: routing === 'fastest' || routing === 'cheapest' ? routing : 'balanced',
			openRouterPrivateOnly: ai.get<boolean>('openRouter.privateOnly', true),
			openRouterAllowFreeTraining: ai.get<boolean>('openRouter.allowFreeTraining', true),
			allowLiveCloudRead: ai.get<boolean>('allowLiveCloudRead', false)
		};
	}

	async function writeAgentPreference(key: AgentPreferenceKey, value: boolean | string): Promise<void> {
		if (key === 'autoDiscoverLocal') {
			await workspace.getConfiguration('cloudforge.ai').update('autoDiscoverLocal', value, ConfigurationTarget.Global);
		} else if (key === 'openRouterRouting') {
			await workspace.getConfiguration('cloudforge.ai').update('openRouter.routing', value, ConfigurationTarget.Global);
		} else if (key === 'openRouterPrivateOnly') {
			await workspace.getConfiguration('cloudforge.ai').update('openRouter.privateOnly', value, ConfigurationTarget.Global);
		} else if (key === 'openRouterAllowFreeTraining') {
			await workspace.getConfiguration('cloudforge.ai').update('openRouter.allowFreeTraining', value, ConfigurationTarget.Global);
		} else if (key === 'allowLiveCloudRead') {
			await workspace.getConfiguration('cloudforge.ai').update('allowLiveCloudRead', value, ConfigurationTarget.Global);
			await commands.executeCommand('cloudforge.aiStudio.setLiveCloudRead', value === true);
		} else {
			await workspace.getConfiguration('cloudforge.aiStudio').update(key, value, ConfigurationTarget.Global);
		}
		renderPanel();
	}

	function renderOne(target: WebviewPanel | undefined, tab: LearningStudioTab): void {
		if (!target) {
			return;
		}
		const graph = host.getGraph();
		const nonce = randomBytes(16).toString('hex');
		target.title = AGENT_TABS.has(tab) ? l10n.t('Agent settings') : l10n.t('Architecture Guide');
		target.webview.html = buildLearningStudioHtml({
			architectureName: host.architectureName(),
			sourceRevision: graph?.sourceRevision,
			activeTab: tab,
			skillCategoryFilter,
			record: store.record,
			skills: store.skills,
			safetyNotice: store.safetyNotice,
			blueprints: store.blueprints,
			grants: store.grants,
			vscodeAgentEnabled: mcp.enabled,
			aiConnections: aiConnections.current,
			aiPreferences: readAgentPreferences(),
			aiProviders: cachedAiProviders,
			customModels: aiManager.getCustomModels(),
			lmProviderEnabled: aiManager.lmProviderEnabled,
			statusMessage
		}, nonce);
	}

	function renderPanel(): void {
		renderOne(agentPanel, agentTab);
		renderOne(guidePanel, guideTab);
	}

	async function copyExternalMcpConfig(preferredClient?: 'codex' | 'claude-code'): Promise<void> {
		const graph = host.getGraph();
		if (!graph) {
			void window.showInformationMessage(l10n.t('Open a CloudForge architecture before issuing a scoped MCP grant.'));
			return;
		}
		let client = preferredClient;
		if (!client) {
			const picked = await window.showQuickPick(
				[
					{ label: 'Codex CLI (TOML)', description: '~/.codex/config.toml', client: 'codex' as const },
					{ label: 'Claude Code (JSON)', description: '.mcp.json / Claude MCP settings', client: 'claude-code' as const }
				],
				{ placeHolder: l10n.t('Choose an AI coding client for the scoped CloudForge MCP grant') }
			);
			if (!picked) {
				return;
			}
			client = picked.client;
		}
		const issued = await host.callService<unknown>('issueMcpGrant', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			clientLabel: client,
			ttlMinutes: 60
		});
		if (!issued.ok) {
			void window.showErrorMessage(l10n.t('Could not issue a scoped MCP grant ({0}).', issued.error.code));
			return;
		}
		const grant = parseIssuedMcpGrant(issued.value);
		if (!grant) {
			void window.showErrorMessage(l10n.t('The CloudForge service returned an invalid MCP grant.'));
			return;
		}
		store.rememberIssuedGrant(grant.grantIdPreview, grant.grantId);
		const snippet = buildExternalMcpConfigSnippet(client, grant);
		await env.clipboard.writeText(snippet);
		statusMessage = l10n.t('Copied {0} MCP configuration ({1}, 60 min TTL) to clipboard.', client === 'codex' ? 'Codex CLI' : 'Claude Code', grant.grantIdPreview);
		await store.refresh();
		renderPanel();
		void window.showInformationMessage(statusMessage);
	}

	/** Where each applied proposal can go back to, for as long as this window is open. */
	const undoTo = new Map<string, { readonly checkpoint: string; readonly sourceRevision: string | undefined }>();

	/** `asked` is true when the person already pressed Apply on a card that names the change and its files. */
	let landing: ((agent: string, addresses: readonly string[]) => void) | undefined;

	/** The files of the architecture as they are now. A file that is not there yet is left out. Undefined when they cannot be read. */
	async function currentFiles(graph: LearningGraph, names: readonly string[]): Promise<ProposalFile[] | undefined> {
		const result = await commands.executeCommand<unknown>('_cloudforge.sourceFileUris', graph.workspaceId, graph.architectureId, graph.sourceRevision, names);
		if (!isRecord(result) || result.ok !== true || !isRecord(result.value)) { return undefined; }
		const uris = result.value;
		const files = await Promise.all(names.map(async fileName => {
			const uri = uris[fileName];
			const bytes = typeof uri === 'string' && uri.startsWith('file:') ? await workspace.fs.readFile(Uri.parse(uri)).then(bytes => bytes, () => undefined) : undefined;
			return bytes && { fileName, contents: new TextDecoder().decode(bytes) };
		}));
		return files.filter(file => !!file);
	}

	async function applyProposalGuarded(proposalId: string, asked = false): Promise<'applied' | 'outdated' | 'failed'> {
		const graph = host.getGraph();
		const proposal = store.record?.proposals.find(p => p.proposalId === proposalId);
		if (!graph || !proposal) {
			return 'failed';
		}
		if (proposal.baseSourceRevision !== graph.sourceRevision) {
			await host.reloadActiveArchitecture();
			if (host.getGraph()?.sourceRevision !== proposal.baseSourceRevision) {
				void window.showWarningMessage(l10n.t(staleUserMessage(true)));
				return 'outdated';
			}
			return applyProposalGuarded(proposalId, asked);
		}
		const before = await currentFiles(graph, proposal.files.map(file => file.fileName)).catch(() => undefined);
		const removed = removedBlocks(graph.nodes ?? [], proposal.files);
		const preview = await host.callService<unknown>('previewFocusedSaveBatch', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			expectedSourceRevision: graph.sourceRevision,
			files: proposal.files.map(file => {
				// A save keeps what the new text leaves out, unless it knows the text the change started from.
				const baseContents = before?.find(old => old.fileName === file.fileName)?.contents;
				return { fileName: file.fileName, contents: file.contents, ...(baseContents ? { baseContents } : { removeAddresses: removed }) };
			})
		});
		if (!preview.ok || !isRecord(preview.value) || typeof preview.value.previewToken !== 'string') {
			const code = preview.ok ? 'SERVICE_ERROR' : preview.error.code;
			void window.showErrorMessage(l10n.t('Proposal save preview failed ({0}). Refresh the architecture and try again.', code));
			return code === 'STALE_SOURCE' ? 'outdated' : 'failed';
		}
		const fileList = proposal.files.map(f => f.fileName).join(', ');
		const warning = changeWarning({ removes: removed, flagged: proposal.findings.length > 0 });
		const confirmAction = l10n.t('Apply Proposal Changes');
		const choice = asked && !proposal.findings.length ? confirmAction : await window.showWarningMessage(
			l10n.t('Apply "{0}" to {1} ({2})? {3}', proposal.title, host.architectureName() ?? 'architecture', fileList, warning),
			{ modal: true },
			confirmAction
		);
		if (choice !== confirmAction) {
			return 'failed';
		}
		// Mark accepted while the live source revision still matches baseSourceRevision
		// (before applyFocusedSaveBatch advances the revision on disk).
		const accepted = await host.callService<unknown>('reviewProposal', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			proposalId: proposal.proposalId,
			action: 'markAccepted'
		});
		if (!accepted.ok) {
			if (accepted.error.code === 'STALE_SOURCE') {
				await host.reloadActiveArchitecture();
				void window.showWarningMessage(l10n.t(staleUserMessage(true)));
			} else {
				void window.showErrorMessage(l10n.t('Could not accept proposal ({0}).', accepted.error.code));
			}
			await store.refresh();
			renderPanel();
			return accepted.error.code === 'STALE_SOURCE' ? 'outdated' : 'failed';
		}
		const agent = agentOf(proposal.origin);
		if (agent && before) { landing?.(agent, touchedBlocks(before, proposal.files)); }
		// Restore Center: a checkpoint first, then the AI change as one attributable revision.
		const historyRef = { workspaceId: graph.workspaceId, architectureId: graph.architectureId };
		const checkpoint = await checkpointBeforeChange(historyRef, l10n.t('Before AI proposal "{0}"', proposal.title));
		noteHistoryIntent(historyRef, {
			origin: 'ai',
			operation: 'ai',
			authoring: 'generated',
			label: l10n.t('AI proposal: {0}', proposal.title),
			description: proposal.summary.slice(0, 600),
			agent: { source: (agent ?? proposal.origin).slice(0, 80), task: proposal.title.slice(0, 160), outcome: 'applied' },
		});
		const applied = await host.callService<unknown>('applyFocusedSaveBatch', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			expectedSourceRevision: graph.sourceRevision,
			previewToken: preview.value.previewToken
		});
		if (!applied.ok) {
			if (agent) { landing?.(agent, []); }
			void window.showErrorMessage(l10n.t('Applying proposal changes failed ({0}).', applied.error.code));
			await store.refresh();
			renderPanel();
			return 'failed';
		}
		statusMessage = l10n.t('Applied "{0}" ({1} file(s)).', proposal.title, proposal.files.length);
		await host.reloadActiveArchitecture();
		if (checkpoint) { undoTo.set(proposalId, { checkpoint, sourceRevision: host.getGraph()?.sourceRevision }); }
		await store.refresh();
		renderPanel();
		return 'applied';
	}

	async function rejectProposal(proposalId: string): Promise<boolean> {
		const graph = host.getGraph();
		if (!graph) {
			return false;
		}
		const reviewed = await host.callService<unknown>('reviewProposal', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			proposalId,
			action: 'reject'
		});
		if (!reviewed.ok) {
			void window.showErrorMessage(l10n.t('Could not reject proposal ({0}).', reviewed.error.code));
			return false;
		}
		statusMessage = l10n.t('Proposal rejected.');
		await store.refresh();
		renderPanel();
		return true;
	}

	async function proposeBlueprint(blueprintId: string, prefix?: string, region?: string, cidrBaseOctet?: number): Promise<void> {
		const graph = host.getGraph();
		if (!graph) {
			void window.showInformationMessage(l10n.t('Open a CloudForge architecture before proposing a blueprint.'));
			return;
		}
		const bpRes = await host.callService<unknown>('getTopologyBlueprint', {
			blueprintId,
			...(prefix ? { prefix } : {}),
			...(region ? { region } : {}),
			...(cidrBaseOctet !== undefined ? { cidrBaseOctet } : {})
		});
		if (!bpRes.ok) {
			void window.showErrorMessage(l10n.t('Could not load blueprint ({0}).', bpRes.error.code));
			return;
		}
		const blueprint = parseTopologyBlueprint(bpRes.value);
		if (!blueprint) {
			void window.showErrorMessage(l10n.t('The CloudForge service returned an invalid topology blueprint.'));
			return;
		}
		const submitted = await host.callService<unknown>('submitProposal', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			origin: 'blueprint',
			title: blueprint.title,
			summary: blueprint.summary,
			baseSourceRevision: graph.sourceRevision,
			skillIds: [...blueprint.skillIds],
			files: blueprint.files.map(file => ({
				fileName: file.fileName,
				contents: file.contents,
				rationale: file.rationale
			}))
		});
		if (!submitted.ok) {
			const msg = submitted.error.code === 'SCOPE_DENIED'
				? l10n.t('Imported repositories are read-only and cannot accept proposals.')
				: l10n.t('Could not submit blueprint proposal ({0}).', submitted.error.code);
			void window.showErrorMessage(msg);
			return;
		}
		guideTab = 'proposals';
		statusMessage = l10n.t('Created reviewable proposal for "{0}" ({1} files). Review and apply when ready.', blueprint.title, blueprint.files.length);
		await store.refresh();
		renderPanel();
	}

	async function saveTaskFromStudio(title: string, mode: LearningMode, objective: string, newRequirement?: string): Promise<void> {
		const graph = host.getGraph();
		if (!graph) {
			return;
		}
		const existing = store.record?.task;
		const requirements = [...(existing?.requirements ?? [])];
		if (newRequirement) {
			requirements.push({
				id: `req-${requirements.length + 1}`,
				text: newRequirement,
				status: 'open',
				linkedAddresses: []
			});
		}
		const saved = await host.callService<unknown>('saveLearningRecord', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			task: {
				title,
				mode,
				objective,
				requirements,
				assumptions: [...(existing?.assumptions ?? [])],
				skillIds: [...(existing?.skillIds ?? [])]
			}
		});
		if (!saved.ok) {
			void window.showErrorMessage(l10n.t('Could not save learning task ({0}).', saved.error.code));
			return;
		}
		statusMessage = l10n.t('Saved learning task "{0}".', title);
		await store.refresh();
		renderPanel();
	}

	async function toggleRequirementStatus(requirementId: string): Promise<void> {
		const graph = host.getGraph();
		const task = store.record?.task;
		if (!graph || !task) {
			return;
		}
		const requirements = task.requirements.map(req => req.id === requirementId
			? { ...req, status: req.status === 'addressed' ? 'open' : 'addressed' }
			: req
		);
		const saved = await host.callService<unknown>('saveLearningRecord', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			task: {
				title: task.title,
				mode: task.mode,
				objective: task.objective,
				requirements,
				assumptions: [...task.assumptions],
				skillIds: [...task.skillIds]
			}
		});
		if (!saved.ok) {
			void window.showErrorMessage(l10n.t('Could not update requirement ({0}).', saved.error.code));
			return;
		}
		await store.refresh();
		renderPanel();
	}

	async function saveResourceNoteFromStudio(address: string, why?: string, userNote?: string, docLabel?: string, docUrl?: string): Promise<void> {
		const graph = host.getGraph();
		if (!graph) {
			return;
		}
		const currentNotes = store.record?.notes ?? {};
		const existing = currentNotes[address];
		const docs = [...(existing?.docs ?? [])];
		if (docLabel && docUrl) {
			docs.push({ label: docLabel, url: docUrl });
		}
		const nextNotes: Record<string, unknown> = {
			...currentNotes,
			[address]: {
				...(why ? { why } : existing?.why ? { why: existing.why } : {}),
				...(userNote ? { userNote } : existing?.userNote ? { userNote: existing.userNote } : {}),
				docs
			}
		};
		const saved = await host.callService<unknown>('saveLearningRecord', {
			workspaceId: graph.workspaceId,
			architectureId: graph.architectureId,
			notes: nextNotes
		});
		if (!saved.ok) {
			const msg = saved.error.code === 'INVALID_PARAMS'
				? l10n.t('Could not save resource note. Check that documentation links use an allowlisted HTTPS domain (registry.terraform.io, learn.microsoft.com, docs.aws.amazon.com, cloud.google.com, developer.hashicorp.com, opentofu.org).')
				: l10n.t('Could not save resource note ({0}).', saved.error.code);
			void window.showErrorMessage(msg);
			return;
		}
		statusMessage = l10n.t('Saved note on {0}.', address);
		await store.refresh();
		renderPanel();
	}

	async function revokeGrantByPreview(grantIdPreview: string): Promise<void> {
		const fullId = store.resolveGrantId(grantIdPreview);
		const grantId = fullId ?? await window.showInputBox({
			title: l10n.t('Revoke MCP Grant'),
			prompt: l10n.t('Paste the full MCP grant ID ({0}) to revoke it immediately.', grantIdPreview),
			placeHolder: 'cfmcp-...'
		});
		if (!grantId) {
			return;
		}
		const revoked = await host.callService<unknown>('revokeMcpGrant', { grantId: grantId.trim() });
		if (!revoked.ok) {
			void window.showErrorMessage(l10n.t('Could not revoke MCP grant ({0}).', revoked.error.code));
			return;
		}
		store.forgetGrant(grantIdPreview);
		statusMessage = l10n.t('Revoked MCP grant {0}. Connected agents will fail closed.', grantIdPreview);
		await store.refresh();
		renderPanel();
	}

	async function exportStudyGuide(): Promise<void> {
		const graph = host.getGraph();
		if (!graph) {
			void window.showInformationMessage(l10n.t('Open a CloudForge architecture before exporting a study guide.'));
			return;
		}
		await store.refresh();
		const markdown = buildArchitectureStudyGuideMarkdown({
			architectureName: host.architectureName() ?? 'Architecture',
			sourceRevision: graph.sourceRevision,
			nodes: graph.nodes ?? [],
			edgeCount: graph.edges?.length ?? 0,
			record: store.record,
			skills: store.skills
		});
		const doc = await workspace.openTextDocument({ language: 'markdown', content: markdown });
		await window.showTextDocument(doc, { preview: false, viewColumn: ViewColumn.Beside });
	}

	function wirePanelMessages(target: WebviewPanel, isAgents: boolean): void {
		target.webview.onDidReceiveMessage(raw => {
			const msg = parseLearningStudioMessage(raw);
			if (!msg) {
				return;
			}
			switch (msg.type) {
				case 'switchTab':
					if (AGENT_TABS.has(msg.tab) !== isAgents) {
						openLearningStudio(msg.tab);
						return;
					}
					if (isAgents) { agentTab = msg.tab; } else { guideTab = msg.tab; }
					statusMessage = undefined;
					renderOne(target, msg.tab);
					break;
				case 'filterSkills':
					skillCategoryFilter = msg.category;
					renderPanel();
					break;
				case 'applyProposal':
					void applyProposalGuarded(msg.proposalId);
					break;
				case 'rejectProposal':
					void rejectProposal(msg.proposalId);
					break;
				case 'diffProposalFile': {
					const proposal = store.record?.proposals.find(p => p.proposalId === msg.proposalId);
					if (proposal) {
						void diffProvider.openFileDiff(proposal, msg.fileName);
					}
					break;
				}
				case 'proposeBlueprint':
					void proposeBlueprint(msg.blueprintId, msg.prefix, msg.region, msg.cidrBaseOctet);
					break;
				case 'saveTask':
					void saveTaskFromStudio(msg.title, msg.mode, msg.objective, msg.newRequirement);
					break;
				case 'toggleRequirement':
					void toggleRequirementStatus(msg.requirementId);
					break;
				case 'saveNote':
					void saveResourceNoteFromStudio(msg.address, msg.why, msg.userNote, msg.docLabel, msg.docUrl);
					break;
				case 'copyMcpConfig':
					void copyExternalMcpConfig(msg.client);
					break;
				case 'revokeGrant':
					void revokeGrantByPreview(msg.grantIdPreview);
					break;
				case 'exportStudyGuide':
					void exportStudyGuide();
					break;
				case 'connectAiProvider':
					void aiManager.connectProvider(msg.providerId).then(result => {
						if (result) {
							statusMessage = result;
						}
						return refreshAiViewsAndRender();
					});
					break;
				case 'disconnectAiProvider':
					void aiManager.disconnectProvider(msg.providerId).then(result => {
						statusMessage = result;
						return refreshAiViewsAndRender();
					});
					break;
				case 'aiConnection':
					void commands.executeCommand('cloudforge.aiStudio.connection', msg.action);
					break;
				case 'agentSwitch':
					void commands.executeCommand('cloudforge.aiStudio.agentSwitch', msg.change);
					break;
				case 'setPreference':
					void writeAgentPreference(msg.key, msg.value);
					break;
				case 'scanLocalModels':
					void aiManager.scanLocalRuntimes().then(counts => {
						statusMessage = l10n.t('Scanned local runtimes: {0} Ollama model(s), {1} LM Studio model(s).', counts.ollama, counts.lmstudio);
						return refreshAiViewsAndRender();
					});
					break;
				case 'addCustomModel':
					void (async () => {
						let apiKey: string | undefined;
						if (msg.authKind === 'apiKey') {
							apiKey = await window.showInputBox({
								title: l10n.t('API Key for {0}', msg.name),
								prompt: l10n.t('Stored encrypted in OS SecretStorage (leave blank to reuse existing provider key)'),
								password: true,
								ignoreFocusOut: true
							});
							if (apiKey === undefined) {
								return;
							}
						}
						await aiManager.addCustomModel({
							id: msg.id,
							name: msg.name,
							providerId: msg.providerId,
							baseUrl: msg.baseUrl,
							apiFormat: msg.apiFormat,
							authKind: msg.authKind,
							maxInputTokens: msg.maxInputTokens,
							maxOutputTokens: 8192,
							toolCalling: msg.toolCalling
						}, apiKey);
						statusMessage = l10n.t('Added model "{0}" ({1}) to VS Code Chat & Agent View.', msg.name, msg.baseUrl);
						await refreshAiViewsAndRender();
					})();
					break;
				case 'removeCustomModel':
					void aiManager.removeCustomModel(msg.providerId, msg.modelId).then(removed => {
						if (!removed) { return; }
						statusMessage = l10n.t('Removed custom model "{0}".', msg.modelId);
						return refreshAiViewsAndRender();
					}).catch(() => window.showErrorMessage(l10n.t('Could not complete model removal. Check the model settings and stored key before retrying.')));
					break;
				case 'openAiSettings':
					void commands.executeCommand('workbench.action.openSettings', 'cloudforge.ai');
					break;
				case 'companyRules':
					void commands.executeCommand('cloudforge.deploy.companyRules');
					break;
				case 'syncCloudPolicies':
					void commands.executeCommand('cloudforge.deploy.syncCloudPolicies');
					break;
				case 'managePolicies':
					void commands.executeCommand('cloudforge.deploy.managePolicies');
					break;
				case 'refresh':
					statusMessage = undefined;
					void Promise.all([store.refresh(), refreshAiViewsAndRender()]);
					break;
			}
		});
	}

	function openLearningStudio(tab?: LearningStudioTab, category?: SkillCategory | 'all'): void {
		if (category) {
			skillCategoryFilter = category;
		}
		const forAgents = tab !== undefined && AGENT_TABS.has(tab);
		if (forAgents) {
			agentTab = tab;
			if (agentPanel) {
				agentPanel.reveal(ViewColumn.Beside);
				renderOne(agentPanel, agentTab);
				void Promise.all([store.refresh(), refreshAiViewsAndRender()]);
				return;
			}
			agentPanel = window.createWebviewPanel(
				'cloudforge.agentSettings',
				l10n.t('Agent settings'),
				ViewColumn.Beside,
				{ enableScripts: true, retainContextWhenHidden: false }
			);
			agentPanel.onDidDispose(() => { agentPanel = undefined; });
			wirePanelMessages(agentPanel, true);
			renderOne(agentPanel, agentTab);
			void Promise.all([store.refresh(), refreshAiViewsAndRender()]);
			return;
		}
		if (tab) {
			guideTab = tab;
		}
		if (guidePanel) {
			guidePanel.reveal(ViewColumn.Beside);
			renderOne(guidePanel, guideTab);
			void store.refresh().then(() => renderOne(guidePanel, guideTab));
			return;
		}
		guidePanel = window.createWebviewPanel(
			'cloudforge.learningStudio',
			l10n.t('Architecture Guide'),
			ViewColumn.Beside,
			{ enableScripts: true, retainContextWhenHidden: false }
		);
		guidePanel.onDidDispose(() => { guidePanel = undefined; });
		wirePanelMessages(guidePanel, false);
		renderOne(guidePanel, guideTab);
		void store.refresh().then(() => renderOne(guidePanel, guideTab));
	}

	const chatDisposable = registerCloudForgeChatParticipant({
		callService: (method, params) => host.callService(method, params),
		getActiveGraph: () => host.getGraph(),
		architectureName: () => host.architectureName(),
		vscodeAgentEnabled: () => mcp.enabled,
		refreshLearning: () => store.refresh()
	});

	context.subscriptions.push(
		store,
		mcp.disposable,
		chatDisposable,
		commands.registerCommand('cloudforge.agent.open', () => commands.executeCommand('cloudforge.aiStudio.open')),
		commands.registerCommand('cloudforge.agent.improve', () => commands.executeCommand('cloudforge.aiStudio.improve')),
		commands.registerCommand('cloudforge.agent.explain', () => commands.executeCommand('cloudforge.aiStudio.teach')),
		diffProvider,
		aiManager,
		aiConnections.onDidChange(() => { if (agentPanel && (agentTab === 'models' || agentTab === 'parts')) { renderOne(agentPanel, agentTab); } }),
		workspace.onDidChangeConfiguration(event => {
			if (agentPanel && agentTab === 'preferences' && (event.affectsConfiguration('cloudforge.aiStudio') || event.affectsConfiguration('cloudforge.ai'))) {
				renderOne(agentPanel, agentTab);
			}
		}),
		aiManager.onDidChangeState(() => { void refreshAiViewsAndRender(); }),
		editorNotesDisposable,
		treeProvider,
		treeView,
		host.onDidChangeGraph(() => {
			void store.refresh().then(() => renderPanel());
		}),
		store.onDidChange(() => renderPanel()),
		commands.registerCommand('cloudforge.openLearningStudio', (tab?: LearningStudioTab, category?: SkillCategory | 'all') => {
			openLearningStudio(tab, category);
		}),
		commands.registerCommand('cloudforge.configureAiProviders', () => {
			openLearningStudio('models');
		}),
		commands.registerCommand('_cloudforge.aiProviders', () => aiManager.getProviderViews()),
		commands.registerCommand('_cloudforge.otherOpenRouterModels', () => aiManager.otherOpenRouterModels()),
		commands.registerCommand('_cloudforge.addOpenRouterModel', (id: string) => aiManager.addOpenRouterModel(id)),
		commands.registerCommand('_cloudforge.connectAiProvider', async (providerId: string) => {
			const result = await aiManager.connectProvider(providerId);
			if (result) { void window.showInformationMessage(result); }
			await refreshAiViewsAndRender();
		}),
		commands.registerCommand('cloudforge.scanLocalModels', async () => {
			const counts = await aiManager.scanLocalRuntimes();
			statusMessage = l10n.t('Scanned local runtimes: {0} Ollama model(s), {1} LM Studio model(s).', counts.ollama, counts.lmstudio);
			await refreshAiViewsAndRender();
			void window.showInformationMessage(statusMessage);
		}),
		commands.registerCommand('cloudforge.addCustomModel', async () => {
			const msg = await aiManager.promptAddCustomModel();
			if (msg) {
				statusMessage = msg;
				await refreshAiViewsAndRender();
				void window.showInformationMessage(msg);
			}
		}),
		commands.registerCommand('cloudforge.exportStudyGuide', async () => {
			await exportStudyGuide();
		}),
		commands.registerCommand('cloudforge.addResourceNote', async (explicitAddress?: string) => {
			const graph = host.getGraph();
			if (!graph) {
				void window.showInformationMessage(l10n.t('Open a CloudForge architecture before adding a resource note.'));
				return;
			}
			const detected = typeof explicitAddress === 'string' && explicitAddress.trim().length > 0
				? explicitAddress.trim()
				: detectCursorResourceAddress();
			const address = detected ?? await window.showInputBox({
				title: l10n.t('CloudForge: Resource Address'),
				prompt: l10n.t('Enter the Terraform resource address (for example azurerm_virtual_network.hub)'),
				placeHolder: 'azurerm_virtual_network.hub'
			});
			if (!address || !/^[A-Za-z0-9._\-\[\]"]+$/.test(address.trim())) {
				return;
			}
			const trimmedAddress = address.trim();
			const existing = store.record?.notes[trimmedAddress];
			const why = await window.showInputBox({
				title: l10n.t('Why does {0} exist?', trimmedAddress),
				value: existing?.why ?? '',
				placeHolder: l10n.t('Short architectural rationale for this resource')
			});
			if (why === undefined) {
				return;
			}
			const userNote = await window.showInputBox({
				title: l10n.t('Personal study note for {0} (optional)', trimmedAddress),
				value: existing?.userNote ?? '',
				placeHolder: l10n.t('Press Enter to skip or leave unchanged')
			});
			if (userNote === undefined) {
				return;
			}
			await saveResourceNoteFromStudio(trimmedAddress, why.trim() || undefined, userNote.trim() || undefined);
		}),
		commands.registerCommand('cloudforge.refreshLearning', async () => {
			await store.refresh();
			renderPanel();
		}),
		commands.registerCommand('cloudforge.copyMcpConfig', async () => {
			await copyExternalMcpConfig();
		}),
		commands.registerCommand('cloudforge.revokeMcpGrants', async () => {
			await store.refresh();
			const active = store.grants.filter(g => g.active && !g.revoked);
			if (active.length === 0) {
				void window.showInformationMessage(l10n.t('There are no active CloudForge MCP grants to revoke.'));
				return;
			}
			const picked = await window.showQuickPick(
				active.map(g => ({ label: g.grantIdPreview, description: `${g.clientLabel} · ${g.displayName}`, grant: g })),
				{ placeHolder: l10n.t('Select an active MCP grant to revoke immediately') }
			);
			if (picked) {
				await revokeGrantByPreview(picked.grant.grantIdPreview);
			}
		})
	);

	// Load baked-in skills & blueprints once on activation so the sidebar is populated immediately.
	void store.refresh();

	const find = async (id: string): Promise<ProposalDraft | undefined> => {
		// The first read can join one that began before the agent stored the change.
		for (let attempt = 0; attempt < 2; attempt++) {
			const known = store.record?.proposals.find(p => p.proposalId === id);
			if (known) { return known; }
			await store.refresh();
		}
		return store.record?.proposals.find(p => p.proposalId === id);
	};
	const described = (proposal: ProposalDraft) => ({
		title: proposal.title, summary: proposal.summary, files: proposal.files.map(file => file.fileName), agent: agentOf(proposal.origin),
		removes: removedBlocks(host.getGraph()?.nodes ?? [], proposal.files), flagged: proposal.findings.length > 0
	});
	return {
		read: async id => {
			const proposal = await find(id);
			return proposal && described(proposal);
		},
		show: async (id, file) => {
			const proposal = await find(id);
			if (proposal) { await diffProvider.openFileDiff(proposal, file); }
		},
		apply: async id => await find(id) ? applyProposalGuarded(id, true) : 'failed',
		safe: async (id, removals) => {
			const proposal = await find(id);
			return !!proposal && !proposal.findings.length && !host.hasUnsavedWork() && (removals || !removedBlocks(host.getGraph()?.nodes ?? [], proposal.files).length);
		},
		undo: async id => {
			const graph = host.getGraph();
			const back = undoTo.get(id);
			if (!graph || !back || back.sourceRevision !== graph.sourceRevision) {
				await commands.executeCommand('cloudforge.restoreCenter.open', graph?.architectureId, back?.checkpoint, !!back);
				return false;
			}
			return host.restoreTo({ workspaceId: graph.workspaceId, architectureId: graph.architectureId }, back.checkpoint);
		},
		discard: rejectProposal,
		waiting: async () => {
			const graph = host.getGraph();
			if (!graph) { return undefined; }
			const { workspaceId, architectureId } = graph;
			const read = await host.callService<unknown>('getLearningRecord', { workspaceId, architectureId });
			const record = read.ok ? parseLearningRecord(read.value) : undefined;
			if (!record || host.getGraph()?.architectureId !== architectureId) { return undefined; }
			const pending = record.proposals.filter(proposal => proposal.status === 'pending');
			// The list on screen is drawn again only when something came in.
			if (pending.some(proposal => !store.record?.proposals.some(known => known.proposalId === proposal.proposalId))) { await store.refresh(); }
			return {
				architectureId, changes: pending.flatMap(proposal => {
					const agent = agentOf(proposal.origin);
					return agent ? [{ ...described(proposal), id: proposal.proposalId, agent, ours: proposal.own === true, asked: proposal.applyAskedAt }] : [];
				})
			};
		},
		bindLanding: handler => { landing = handler; }
	};
}
