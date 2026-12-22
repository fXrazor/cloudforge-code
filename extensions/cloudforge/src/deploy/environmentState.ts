/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAutoLoadedVarFile } from './varFileChoice.ts';

/** One environment, and what is deployed in the state that belongs to it. */
export interface EnvironmentState {
	readonly name: string;
	readonly workspace: string;
	/** False when resources are still deployed but the variables file is gone. */
	readonly hasFile: boolean;
	readonly resources: number;
	/** The folder was deployed from one shared state, and nobody has said yet whose resources those are. */
	readonly undecided: boolean;
}

export interface EnvironmentStates {
	/** The state used when no environment is chosen, and the environment that owns it, if any. */
	readonly shared: { readonly workspace: string; readonly resources: number; readonly environment?: string };
	readonly environments: readonly EnvironmentState[];
}

const undecidedCode = 'undecidedEnvironmentState';
const maxEnvironments = 128;

/** `dev.tfvars` is the environment `dev`. Files that every plan loads name no environment. */
export function environmentOfVarFile(file: string | undefined): string | undefined {
	return file && !isAutoLoadedVarFile(file) ? file.replace(/\.tfvars(\.json)?$/i, '') : undefined;
}

/** True when the only thing in the way is the question whose resources the shared state holds. */
export function isEnvironmentUndecided(summary: { readonly ownershipStatus: string; readonly blockers: readonly { readonly code: string }[] } | undefined): boolean {
	return !!summary && summary.blockers.length > 0 && summary.blockers.every(blocker => blocker.code === undecidedCode)
		&& (summary.ownershipStatus === 'new' || summary.ownershipStatus === 'owned');
}

/** Strictly parses `studioInput(inventory).environments`. `null` means the state is not kept in the architecture folder. */
export function parseEnvironmentStates(value: unknown): EnvironmentStates | null | undefined {
	if (value === null) {
		return null;
	}
	const record = (item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item);
	const label = (item: unknown) => typeof item === 'string' && item.length > 0 && item.length <= 128 && !/[\u0000-\u001f\u007f]/.test(item) ? item : undefined;
	const count = (item: unknown) => typeof item === 'number' && Number.isSafeInteger(item) && item >= 0 ? item : undefined;
	if (!record(value) || !record(value.shared) || !Array.isArray(value.environments)) {
		return undefined;
	}
	const workspace = label(value.shared.workspace);
	const resources = count(value.shared.resources);
	if (!workspace || resources === undefined) {
		return undefined;
	}
	const environment = label(value.shared.environment);
	return {
		shared: { workspace, resources, ...(environment ? { environment } : {}) },
		environments: value.environments.slice(0, maxEnvironments).filter(record).flatMap(item => {
			const name = label(item.name);
			const own = label(item.workspace);
			const deployed = count(item.resources);
			return name && own && deployed !== undefined
				? [{ name, workspace: own, hasFile: item.hasFile === true, resources: deployed, undecided: item.undecided === true }]
				: [];
		}),
	};
}

/** What is deployed in the environment of a variables file, in a few words for a list. `undefined` when it is not known. */
export function deployedText(states: EnvironmentStates | null | undefined, file: string | undefined): string | undefined {
	if (!states) {
		return undefined;
	}
	const name = environmentOfVarFile(file);
	if (!name) {
		return states.shared.environment
			? `The deployed resources belong to ${states.shared.environment}`
			: resourcesText(states.shared.resources);
	}
	const state = states.environments.find(item => item.name.toLowerCase() === name.toLowerCase());
	return state?.undecided ? 'Asks once whether the deployed resources are this environment' : resourcesText(state?.resources ?? 0);
}

function resourcesText(count: number): string {
	return count === 0 ? 'Nothing deployed yet' : count === 1 ? '1 resource deployed' : `${count} resources deployed`;
}
