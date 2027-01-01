import { resourceIdentity } from './resourceIdentity.ts';
import type { Resource } from './model.ts';
import type { HostEnginePlanReport } from './webviewBridge.ts';
import type { LiveProjectionState } from './liveProjectionState.ts';

export interface ModulePlan {
	paths: string[];
	partial: boolean;
}

// A quoted key may contain dots, colons or spaces. Never split an address inside one.
const index = String.raw`(?:\[(?:\d+|"[^"\\\x00-\x1f]{0,128}")\])?`;
const modules = new RegExp('^module\\.([\\w-]+)' + index + '(?:\\.module\\.[\\w-]+' + index + ')*$');
const resourceTail = new RegExp('^([\\w-]+\\.[\\w-]+)' + index + '$');
type Change = HostEnginePlanReport['resourceChanges'][number];

function modulePath(change: Change) {
	if (change.moduleAddress) { return change.moduleAddress; }
	const match = /^(module\..+)\.[\w-]+\.[\w-]+(?:\[(?:\d+|"[^"\\\x00-\x1f]{0,128}")\])?$/.exec(change.address);
	return match?.[1];
}

/** Always edit the original declaration, never a generated child or an instance copy. */
export function planEditTargets(resources: readonly Resource[]) {
	const ids = new Map<string, string | undefined>();
	for (const resource of resources) {
		const address = resourceIdentity(resource);
		ids.set(address, ids.has(address) ? undefined : resource.id);
	}
	return (change: Change) => {
		if (change.mode !== 'managed' || change.actionKind === 'delete') { return; }
		const path = modulePath(change);
		const root = path && modules.exec(path)?.[1];
		if (path && (!root || !change.address.startsWith(path + '.'))) { return; }
		const tail = resourceTail.exec(path ? change.address.slice(path.length + 1) : change.address)?.[1];
		if (!tail || tail !== change.typeName + '.' + change.name) { return; }
		const id = ids.get(root ? 'module.' + root : tail);
		return id ? { id, label: root ? 'Edit module inputs' : 'Edit resource' } : undefined;
	};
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
		const address = modulePath(change);
		if (!address || !(address === prefix || address.startsWith(prefix + '.') || address.startsWith(prefix + '['))) { continue; }
		if (!modules.test(address)) {
			partial = true;
			continue;
		}
		paths.add(address);
		if (paths.size > 32) { partial = true; break; }
	}
	return paths.size ? { paths: [...paths].sort().slice(0, 32), partial } : undefined;
}
