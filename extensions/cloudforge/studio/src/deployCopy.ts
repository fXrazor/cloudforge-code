export type DeployEngine = 'openTofu' | 'terraform';

export type DeployTone = 'ok' | 'warn' | 'err';

export interface DeployPreflightSummary {
	readonly label: string;
	readonly tone: DeployTone;
}

export function engineLabel(engine: DeployEngine): string {
	return engine === 'openTofu' ? 'OpenTofu' : 'Terraform';
}

export type DeployEngineChoice = 'auto' | DeployEngine;

/** The engine the Studio runs for a choice: a fixed engine only when installed, else the first installed on Auto. */
export function engineForChoice(choice: DeployEngineChoice, installed: readonly DeployEngine[]): DeployEngine | undefined {
	return choice === 'auto' ? installed[0] : installed.includes(choice) ? choice : undefined;
}

/** Says which engines are installed and which one this plan will run. */
export function deployIntro(selected: DeployEngine | undefined, installed: readonly DeployEngine[], choice?: DeployEngineChoice): string {
	if (choice && choice !== 'auto' && !installed.includes(choice)) {
		return `${engineLabel(choice)} is chosen for this architecture but is not installed. Install it on your PATH, or choose another engine.`;
	}
	if (!selected) {
		return 'Install OpenTofu or Terraform to deploy.';
	}
	const present = installed.length > 0 ? installed : [selected];
	const names = [...new Set(present.map(engineLabel))];
	const which = names.length > 1
		? choice === 'auto'
			? `${names.join(' and ')} are installed. Engine: Auto (from the lock file, OpenTofu by default).`
			: `${names.join(' and ')} are installed. This plan uses ${engineLabel(selected)}.`
		: `This plan uses ${engineLabel(selected)}.`;
	return `Deploys the saved configuration. ${which} You review the plan and confirm in a dialog that names the account first. Saving never deploys.`;
}

/** Summarises pre-flight readiness for the Deploy panel header badge. */
export function deployPreflightStatus(input: {
	readonly hasWorkspace: boolean;
	readonly hasEngine: boolean;
	readonly isLinkedRepository: boolean;
	readonly cliValidateFailed: boolean;
	readonly localErrors: number;
	readonly localWarnings: number;
	readonly stateBlocked?: boolean;
	readonly targetUnresolved?: boolean;
}): DeployPreflightSummary {
	if (input.isLinkedRepository) {
		return { label: 'Copy to project', tone: 'warn' };
	}
	if (!input.hasWorkspace) {
		return { label: 'No project', tone: 'warn' };
	}
	if (!input.hasEngine) {
		return { label: 'No engine', tone: 'err' };
	}
	if (input.stateBlocked) {
		return { label: 'State blocked', tone: 'err' };
	}
	if (input.targetUnresolved) {
		return { label: 'Unresolved', tone: 'err' };
	}
	if (input.cliValidateFailed) {
		return { label: 'Validate failed', tone: 'err' };
	}
	if (input.localErrors > 0) {
		return { label: `${input.localErrors} advisory`, tone: 'warn' };
	}
	if (input.localWarnings > 0) {
		return { label: `${input.localWarnings} ${input.localWarnings === 1 ? 'warning' : 'warnings'}`, tone: 'warn' };
	}
	return { label: 'Ready', tone: 'ok' };
}

/** True when the saved architecture revision moved on since the last preview plan. */
export function isPlanStale(planRevision: string | undefined, currentRevision: string | undefined): boolean {
	return Boolean(planRevision && currentRevision && planRevision !== currentRevision);
}

/** Concise summary of a local preview plan's resource counts. */
export function planSummaryLabel(summary: { readonly create: number; readonly update: number; readonly replace: number; readonly delete: number; readonly total: number }): string {
	if (summary.total === 0) {
		return 'No changes';
	}
	return `+${summary.create} ~${summary.update} ±${summary.replace} -${summary.delete}`;
}
