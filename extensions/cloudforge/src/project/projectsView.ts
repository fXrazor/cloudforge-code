/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, EventEmitter, l10n, ThemeColor, ThemeIcon, TreeItem, TreeItemCollapsibleState, workspace, type CancellationToken, type DataTransfer, type Event, type TreeDataProvider, type TreeDragAndDropController } from 'vscode';
import { parseTemplateDrop, TEMPLATE_TREE_MIME } from '../templates/libraryProtocol';
import type { ProjectController } from './controller';
import type { DeletedArchitecture } from './deletion';
import { providerLabel, relativeTime } from './gallery';
import { architectureBoardDescription, describeArchitectureMarker, type ProjectArchitecture, type ProjectRepository } from './model';

type ProjectNode =
	| { readonly type: 'repository'; readonly repository: ProjectRepository }
	| { readonly type: 'local' }
	| { readonly type: 'architecture'; readonly architecture: ProjectArchitecture; readonly readable: boolean }
	| { readonly type: 'deletedGroup' }
	| { readonly type: 'deleted'; readonly deleted: DeletedArchitecture }
	| { readonly type: 'folders' }
	| { readonly type: 'folder'; readonly index: number };

/** D6: the project's repositories, architectures, and folders not yet imported. */
export class ProjectsViewProvider implements TreeDataProvider<ProjectNode>, TreeDragAndDropController<ProjectNode> {
	readonly dragMimeTypes = [];
	readonly dropMimeTypes = [TEMPLATE_TREE_MIME];
	private readonly changeEmitter = new EventEmitter<ProjectNode | undefined>();
	readonly onDidChangeTreeData: Event<ProjectNode | undefined> = this.changeEmitter.event;

	constructor(private readonly controller: ProjectController) {
		controller.onDidChange(() => this.changeEmitter.fire(undefined));
	}

	async handleDrop(target: ProjectNode | undefined, transfer: DataTransfer, token: CancellationToken): Promise<void> {
		const workspaceId = this.controller.current?.workspaceId;
		if (!workspaceId || (target && target.type !== 'local')) {
			return;
		}
		const item = transfer.get(TEMPLATE_TREE_MIME);
		const draft = item && parseTemplateDrop(await item.asString());
		if (draft && !token.isCancellationRequested && this.controller.current?.workspaceId === workspaceId) {
			await commands.executeCommand('cloudforge.templates.createDraft', draft.templateId, draft.version);
		}
	}

	getChildren(element?: ProjectNode): ProjectNode[] {
		const project = this.controller.current;
		if (!project) {
			return [];
		}
		if (!element) {
			const nodes: ProjectNode[] = project.repositories.map(repository => ({ type: 'repository', repository }));
			nodes.push({ type: 'local' });
			if (this.controller.deletedArchitectures.length > 0) {
				nodes.push({ type: 'deletedGroup' });
			}
			if (project.unimportedFolders.length > 0) {
				nodes.push({ type: 'folders' });
			}
			return nodes;
		}
		switch (element.type) {
			case 'repository':
				return project.architectures
					.filter(architecture => architecture.repositoryId === element.repository.repositoryId)
					.map(architecture => ({ type: 'architecture', architecture, readable: element.repository.status === 'available' }));
			case 'local':
				return project.architectures
					.filter(architecture => architecture.source === 'local')
					.map(architecture => ({ type: 'architecture', architecture, readable: true }));
			case 'deletedGroup':
				return this.controller.deletedArchitectures.map(deleted => ({ type: 'deleted', deleted }));
			case 'folders':
				return project.unimportedFolders.map(index => ({ type: 'folder', index }));
			default:
				return [];
		}
	}

	getTreeItem(element: ProjectNode): TreeItem {
		const project = this.controller.current;
		switch (element.type) {
			case 'repository': {
				const { repository } = element;
				const archCount = project?.architectures.filter(arch => arch.repositoryId === repository.repositoryId).length ?? 0;
				const item = new TreeItem(repository.displayName, TreeItemCollapsibleState.Expanded);
				item.iconPath = new ThemeIcon(repository.status === 'available' ? 'repo' : 'warning');
				const status = statusText(repository);
				const countLabel = archCount === 1 ? l10n.t('1 architecture') : l10n.t('{0} architectures', archCount);
				item.description = status ? `${countLabel} · ${status}` : countLabel;
				item.tooltip = repository.remote ? `${repository.displayName}\n${repository.remote}` : repository.displayName;
				item.contextValue = `cloudforge.repository.${repository.status}${repository.remote ? '.remote' : ''}`;
				return item;
			}
			case 'local': {
				const localCount = project?.architectures.filter(arch => arch.source === 'local').length ?? 0;
				const item = new TreeItem(l10n.t('Project architectures'), localCount ? TreeItemCollapsibleState.Expanded : TreeItemCollapsibleState.None);
				item.iconPath = new ThemeIcon('folder');
				item.description = localCount === 1 ? l10n.t('1 architecture') : l10n.t('{0} architectures', localCount);
				item.contextValue = 'cloudforge.localProject';
				item.tooltip = l10n.t('Drop a template here to create a new draft architecture.');
				if (!localCount) {
					item.command = { command: 'cloudforge.addArchitecture', title: l10n.t('Add Architecture') };
				}
				return item;
			}
			case 'architecture': {
				const isActive = element.architecture.architectureId === this.controller.activeArchitectureId;
				const diagnostics = this.controller.architectureDiagnostics(element.architecture.architectureId);
				const marker = describeArchitectureMarker(diagnostics, isActive, element.readable, element.architecture.displayName);
				const item = new TreeItem(element.architecture.displayName, TreeItemCollapsibleState.None);
				item.id = element.architecture.architectureId;
				item.iconPath = marker.color
					? new ThemeIcon(marker.icon, new ThemeColor(marker.color))
					: new ThemeIcon(marker.icon);
				item.contextValue = element.readable
					? `cloudforge.architecture.${element.architecture.source}.readable`
					: 'cloudforge.architecture.unavailable';
				if (element.readable) {
					item.command = { command: 'cloudforge.openArchitectureCanvas', title: l10n.t('Open Architecture Canvas'), arguments: [element.architecture.architectureId] };
				}
				const summary = this.controller.architectureSummary(element.architecture.architectureId);
				const providers = (summary?.providers ?? []).map(providerLabel);
				const edited = relativeTime(summary?.lastModified, Date.now());
				const description = architectureBoardDescription(marker.description, providers, edited);
				if (description) {
					item.description = description;
				}
				const tip = [marker.tooltip];
				if (providers.length > 0) {
					tip.push(providers.join(', '));
				}
				if (edited) {
					tip.push(l10n.t('Last edited {0}', edited));
				}
				item.tooltip = tip.join('\n');
				return item;
			}
			case 'deletedGroup': {
				const item = new TreeItem(l10n.t('Deleted architectures'), TreeItemCollapsibleState.Collapsed);
				item.iconPath = new ThemeIcon('trash');
				item.description = String(this.controller.deletedArchitectures.length);
				item.tooltip = l10n.t('Kept with their files, state, canvas and history until you delete them permanently.');
				return item;
			}
			case 'deleted': {
				const { deleted } = element;
				const item = new TreeItem(deleted.displayName, TreeItemCollapsibleState.None);
				item.id = deleted.deletedId;
				item.iconPath = new ThemeIcon(deleted.deployedResources ? 'warning' : 'type-hierarchy');
				const when = l10n.t('deleted {0}', relativeTime(new Date(deleted.deletedMs).toISOString(), Date.now()) ?? '');
				item.description = deleted.deployedResources ? `${when} · ${l10n.t('{0} still deployed', deleted.deployedResources)}` : when;
				item.contextValue = 'cloudforge.deletedArchitecture';
				return item;
			}
			case 'folders': {
				const item = new TreeItem(l10n.t('Other folders in this window'), TreeItemCollapsibleState.Collapsed);
				item.iconPath = new ThemeIcon('folder-library');
				return item;
			}
			case 'folder': {
				const folder = workspace.workspaceFolders?.[element.index];
				const item = new TreeItem(folder?.name ?? l10n.t('Folder {0}', element.index + 1), TreeItemCollapsibleState.None);
				item.iconPath = new ThemeIcon('folder');
				item.description = l10n.t('not imported');
				item.contextValue = 'cloudforge.unimportedFolder';
				item.command = { command: 'cloudforge.importRepository', title: l10n.t('Import Terraform…'), arguments: [element.index] };
				return item;
			}
		}
	}

	dispose(): void {
		this.changeEmitter.dispose();
	}
}

function statusText(repository: ProjectRepository): string {
	switch (repository.status) {
		case 'available': return repository.location === 'external' ? l10n.t('outside the project folder') : '';
		case 'notInWorkspace': return l10n.t('not in this window');
		case 'missing': return l10n.t('missing on disk');
		case 'changed': return l10n.t('folder replaced; import again');
	}
}
