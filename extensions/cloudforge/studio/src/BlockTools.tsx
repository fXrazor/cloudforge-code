/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext, useContext, useMemo } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, CloudCog, Frame } from 'lucide-react';
import { blockIds, blocks, blocksIn } from './blocks.ts';
import { providerNames } from './fixture.ts';
import type { Architecture, Provider } from './model.ts';
import { shapeDefinition } from './shapes.ts';

/** Turns the blocks among these elements into resources of one cloud. */
export const MakeReal = createContext<((ids: string[], provider: Provider) => void) | undefined>(undefined);
const clouds: readonly Provider[] = ['azure', 'aws', 'gcp'];

/** "Make real" on the selection bar, for blocks and for networks with blocks in them. */
export function MakeRealMenu({ architecture, ids, container }: { architecture: Architecture; ids: string[]; container: HTMLElement | null }) {
	const makeReal = useContext(MakeReal); const found = useMemo(() => blocksIn(architecture, ids), [architecture, ids]); if (!makeReal || !found.length) { return null; }
	return <DropdownMenu.Root modal={false}><DropdownMenu.Trigger className="make-real" title="Turn this into a real cloud resource, in the same place and with the same lines"><CloudCog size={15}/>Make real<ChevronDown size={13}/></DropdownMenu.Trigger><DropdownMenu.Portal container={container}>
		<DropdownMenu.Content className="canvas-context-menu" aria-label="Choose a cloud" sideOffset={8} collisionPadding={12}>
			<DropdownMenu.Label className="canvas-context-heading">{found.length === 1 ? 'Becomes a resource Terraform builds' : found.length + ' blocks become resources Terraform builds'}</DropdownMenu.Label>
			{clouds.map(provider => <DropdownMenu.Item key={provider} className="canvas-context-item" onSelect={() => makeReal(ids, provider)}><span className="menu-label">{providerNames[provider]}{found.length === 1 && <small>{blocks[found[0].block!].types[provider]}</small>}</span></DropdownMenu.Item>)}
		</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>;
}

/** The blocks to choose from, for the shapes drawer. */
export function BlockTiles({ needle, onReady }: { needle: string; onReady: (id: string) => void }) {
	return <div className="shape-grid block-grid">{matchingBlocks(needle).map(id => { const item = blocks[id]; const shape = 'shape' in item ? shapeDefinition(item.shape) : undefined; return <button key={id} type="button" aria-label={'Add block: ' + item.label} title={item.label + ' · any cloud; make it real later'} draggable onDragStart={event => event.dataTransfer.setData('application/x-cloudforge-ready', 'block:' + id)} onClick={() => onReady('block:' + id)}>
		{shape ? <svg viewBox="-4 -4 108 108" aria-hidden="true"><path d={shape.path} fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/></svg> : <Frame aria-hidden="true"/>}<span>{item.label}</span></button>; })}</div>;
}
export const matchingBlocks = (needle: string) => blockIds.filter(id => ('cloud neutral block any cloud generic ' + blocks[id].label + ' ' + blocks[id].words).toLowerCase().includes(needle));
