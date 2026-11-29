/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * How Design mode shows lines, after draw.io, Brainboard and the CloudLab board:
 * - Lines the user drew are diagram content and always show; while a resource is selected, lines
 *   that do not touch it fade so its own links stand out.
 * - Terraform dependencies (service graph edges and inherited references) are the data behind the
 *   picture. They stay hidden until one of their resources is selected, then draw as animated dots
 *   labelled with the referencing field. "Always show dependencies" keeps them all on, quietly.
 * - Lines without a fixed port float: they leave from the side facing the other element, so a line
 *   to a resource group or VNet never runs through its title row.
 */
import type { Architecture, DesignConnection } from './model.ts';
import { endpointElementId } from './connectionEndpoints.ts';

export interface InheritedDependency { readonly id: string; readonly source: string; readonly target: string; readonly fields: readonly string[] }

export interface EdgePresentation {
	readonly dependency: boolean;
	readonly visible: boolean;
	/** One of its ends is selected: draw as marching dots with its label. */
	readonly flowing: boolean;
	/** Something else is selected: draw it quietly. */
	readonly faded: boolean;
	readonly floating: boolean;
	readonly label?: string;
}

const pairKey = (a: string, b: string) => a < b ? a + '\u0000' + b : b + '\u0000' + a;

export function isFloating(connection: Pick<DesignConnection, 'source' | 'target'>): boolean {
	return connection.source.kind === 'element' && !connection.source.port && !connection.source.anchor
		&& connection.target.kind === 'element' && !connection.target.port && !connection.target.anchor;
}

export function designEdgePresentation(
	architecture: Pick<Architecture, 'connections'>,
	dependencies: readonly InheritedDependency[],
	options: {
		readonly selectedIds: readonly string[]; readonly showConnections: boolean; readonly allDependencies: boolean; readonly selectedDependencyId?: string;
		/** True when one element sits inside the other on the canvas: the container already shows that link. */
		readonly nested?: (a: string, b: string) => boolean;
		/** The documented referencing field for a pair, used as the label when the files gave none. */
		readonly fieldFor?: (a: string, b: string) => string | undefined;
	},
): { readonly connections: ReadonlyMap<string, EdgePresentation>; readonly dependencies: ReadonlyMap<string, EdgePresentation> } {
	const focus = new Set(options.selectedIds);
	const fieldsByPair = new Map<string, string[]>();
	for (const dependency of dependencies) {
		const key = pairKey(dependency.source, dependency.target);
		fieldsByPair.set(key, [...new Set([...(fieldsByPair.get(key) ?? []), ...dependency.fields])]);
	}
	const servicePairs = new Set<string>();
	const connections = new Map<string, EdgePresentation>();
	for (const connection of architecture.connections) {
		const source = endpointElementId(connection.source); const target = endpointElementId(connection.target);
		const touches = (!!source && focus.has(source)) || (!!target && focus.has(target));
		if (connection.origin?.kind === 'service' && source && target) {
			const key = pairKey(source, target); servicePairs.add(key);
			const fields = fieldsByPair.get(key);
			const nested = !!options.nested?.(source, target);
			connections.set(connection.id, {
				dependency: true, visible: !nested && options.showConnections && (options.allDependencies || touches), flowing: touches,
				faded: options.allDependencies && focus.size > 0 && !touches, floating: isFloating(connection),
				label: connection.label ?? (fields?.length ? fields.join(', ') : options.fieldFor?.(source, target)),
			});
			continue;
		}
		connections.set(connection.id, { dependency: false, visible: options.showConnections, flowing: false, faded: focus.size > 0 && !touches, floating: isFloating(connection) });
	}
	const inherited = new Map<string, EdgePresentation>();
	for (const dependency of dependencies) {
		// A Terraform edge for the same pair already draws this dependency.
		if (servicePairs.has(pairKey(dependency.source, dependency.target))) { continue; }
		const touches = focus.has(dependency.source) || focus.has(dependency.target);
		const picked = dependency.id === options.selectedDependencyId;
		const nested = !!options.nested?.(dependency.source, dependency.target);
		inherited.set(dependency.id, {
			dependency: true, visible: options.showConnections && (picked || !nested && (options.allDependencies || touches)), flowing: touches || picked,
			faded: options.allDependencies && focus.size > 0 && !touches && !picked, floating: true, label: dependency.fields.join(', '),
		});
	}
	return { connections, dependencies: inherited };
}
