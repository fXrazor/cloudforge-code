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

/** One or two short sentences at the top of the Deploy panel. The engine has its own row and picker below. */
export function deployIntro(selected: DeployEngine | undefined, installed: readonly DeployEngine[], choice?: DeployEngineChoice): string {
	if (choice && choice !== 'auto' && !installed.includes(choice)) {
		return `${engineLabel(choice)} is chosen for this architecture but is not installed.`;
	}
	if (!selected) {
		return 'Install OpenTofu or Terraform to deploy.';
	}
	return 'Deploys your saved files. You review the plan and confirm the account before anything changes.';
}

/** Which engine plans and deploys, and why, for the Engine row. */
export function engineStatus(selected: DeployEngine | undefined, choice: DeployEngineChoice): string {
	if (!selected) {
		return choice === 'auto' ? 'OpenTofu or Terraform was not found' : `${engineLabel(choice)} was not found`;
	}
	return `${engineLabel(selected)} is ready`;
}

/** A plan action in words, in the order a review needs them: what goes away first. */
const PLAN_ACTIONS: Readonly<Record<string, { readonly label: string; readonly order: number }>> = {
	delete: { label: 'Destroy', order: 0 },
	replace: { label: 'Replace', order: 1 },
	update: { label: 'Update', order: 2 },
	create: { label: 'Create', order: 3 },
	import: { label: 'Import', order: 4 },
	read: { label: 'Read', order: 4 },
	noOp: { label: 'No change', order: 5 },
};

export function planActionLabel(actionKind: string): string {
	return PLAN_ACTIONS[actionKind]?.label ?? actionKind;
}

/** Destroyed and replaced resources first, so they are not missed at the end of a long list. */
export function sortPlanChanges<T extends { readonly address: string; readonly actionKind: string }>(changes: readonly T[]): T[] {
	const order = (change: T) => PLAN_ACTIONS[change.actionKind]?.order ?? 6;
	return [...changes].sort((a, b) => order(a) - order(b) || a.address.localeCompare(b.address));
}

/** Engine times are in milliseconds; people read seconds. */
export function secondsText(ms: number): string {
	return ms < 1000 ? 'under a second' : ms < 60_000 ? `${(ms / 1000).toFixed(1).replace(/\.0$/, '')} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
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
		return { label: 'Copy it to your project', tone: 'warn' };
	}
	if (!input.hasWorkspace) {
		return { label: 'No project', tone: 'warn' };
	}
	if (!input.hasEngine) {
		return { label: 'No engine found', tone: 'err' };
	}
	if (input.stateBlocked) {
		return { label: 'State needs attention', tone: 'err' };
	}
	if (input.targetUnresolved) {
		return { label: 'Account not verified', tone: 'err' };
	}
	if (input.cliValidateFailed) {
		return { label: 'Validation failed', tone: 'err' };
	}
	if (input.localErrors > 0) {
		return { label: `${input.localErrors} ${input.localErrors === 1 ? 'error' : 'errors'} to check`, tone: 'warn' };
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
export function planSummaryLabel(summary: { readonly create: number; readonly update: number; readonly replace: number; readonly delete: number; readonly import?: number; readonly total: number }): string {
	if (summary.total === 0) {
		return 'No changes';
	}
	return `+${summary.create} ~${summary.update} ±${summary.replace} -${summary.delete}${summary.import ? `, ${summary.import} to import` : ''}`;
}
