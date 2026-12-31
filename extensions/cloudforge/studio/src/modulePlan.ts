import type { HostEnginePlanReport } from './webviewBridge.ts';
import type { LiveProjectionState } from './liveProjectionState.ts';

export interface ModulePlan {
	paths: string[];
	partial: boolean;
}

/** A plan is evidence for display only. A changes report can omit unchanged instances. */
export function modulePlan(report: HostEnginePlanReport | null, label: string, revision: string | undefined,
	live: LiveProjectionState, dirty: boolean): ModulePlan | undefined {
	if (!report || report.status !== 'planned' || report.errored || !revision || report.sourceRevision !== revision ||
		dirty || live.status !== 'saved' || live.dirtyFiles.length || live.invalidFiles.length || live.incomplete || live.omittedFiles.length ||
		(live.diskSourceRevision && live.diskSourceRevision !== revision) || !/^[A-Za-z_][\w-]*$/.test(label)) { return; }
	const prefix = 'module.' + label;
	const paths = new Set<string>();
	let partial = report.truncated;
	for (const change of report.resourceChanges) {
		if (change.mode !== 'managed' || change.actionKind === 'delete') { continue; }
		const address = change.moduleAddress ?? change.address.match(/^(module\..+)\.[\w-]+\.[\w-]+(?:\[(?:\d+|"[\w-]+")\])?$/)?.[1];
		if (!address || !(address === prefix || address.startsWith(prefix + '.') || address.startsWith(prefix + '['))) { continue; }
		if (!/^module\.[\w-]+(?:\[(?:\d+|"[\w-]{1,128}")\])?(?:\.module\.[\w-]+(?:\[(?:\d+|"[\w-]{1,128}")\])?)*$/.test(address)) {
			partial = true;
			continue;
		}
		paths.add(address);
		if (paths.size > 32) { partial = true; break; }
	}
	return paths.size ? { paths: [...paths].sort().slice(0, 32), partial } : undefined;
}
