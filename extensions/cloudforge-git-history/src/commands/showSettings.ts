'use strict';
import { commands } from 'vscode';
import { command, Command, CommandContext, Commands } from './common';

/** CloudForge: settings open in the Settings editor, filtered to the part that was asked for. */
const settingsFor = new Map<string, string>([
	[Commands.ShowSettingsPage, 'gitlens'],
	[Commands.ShowSettingsPageAndJumpToBranchesView, 'gitlens.views.branches'],
	[Commands.ShowSettingsPageAndJumpToCommitsView, 'gitlens.views.commits'],
	[Commands.ShowSettingsPageAndJumpToContributorsView, 'gitlens.views.contributors'],
	[Commands.ShowSettingsPageAndJumpToFileHistoryView, 'gitlens.views.fileHistory'],
	[Commands.ShowSettingsPageAndJumpToLineHistoryView, 'gitlens.views.lineHistory'],
	[Commands.ShowSettingsPageAndJumpToRemotesView, 'gitlens.views.remotes'],
	[Commands.ShowSettingsPageAndJumpToRepositoriesView, 'gitlens.views.repositories'],
	[Commands.ShowSettingsPageAndJumpToSearchAndCompareView, 'gitlens.views.searchAndCompare'],
	[Commands.ShowSettingsPageAndJumpToStashesView, 'gitlens.views.stashes'],
	[Commands.ShowSettingsPageAndJumpToTagsView, 'gitlens.views.tags'],
	[Commands.ShowSettingsPageAndJumpToViews, 'gitlens.views'],
]);

@command()
export class ShowSettingsCommand extends Command {
	constructor() {
		super([...settingsFor.keys()] as Commands[]);
	}

	protected override preExecute(context: CommandContext) {
		return this.execute(context.command as Commands);
	}

	async execute(command: Commands) {
		await commands.executeCommand('workbench.action.openSettings', settingsFor.get(command) ?? 'gitlens');
	}
}
