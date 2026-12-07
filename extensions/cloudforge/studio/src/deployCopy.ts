export type DeployEngine = 'openTofu' | 'terraform';

export function engineLabel(engine: DeployEngine): string {
	return engine === 'openTofu' ? 'OpenTofu' : 'Terraform';
}

/** Says which engines are installed and which one this plan will run. */
export function deployIntro(selected: DeployEngine | undefined, installed: readonly DeployEngine[]): string {
	if (!selected) {
		return 'Install OpenTofu or Terraform to deploy.';
	}
	const present = installed.length > 0 ? installed : [selected];
	const names = [...new Set(present.map(engineLabel))];
	const which = names.length > 1
		? `${names.join(' and ')} are installed. This plan uses ${engineLabel(selected)}.`
		: `This plan uses ${engineLabel(selected)}.`;
	return `Deploys the saved configuration. ${which} You review the plan and confirm in a dialog that names the account first. Saving never deploys.`;
}
