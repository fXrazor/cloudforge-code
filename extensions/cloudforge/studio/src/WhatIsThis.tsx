/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { CircleHelp } from 'lucide-react';
import { createContext, useContext } from 'react';
import { LOOKED_UP, nameOfType, plainWords } from '../../src/learning/plainWords/plainWords.ts';
import { AskAi } from './AskAi.tsx';
import { StripMenu } from './AppearanceStrip.tsx';
import { copiesOf } from './copies.ts';
import { resourceDefinition } from './fixture.ts';
import type { Architecture, Resource } from './model.ts';

/** Writes the page about the whole design; absent where there is no project to keep it in. */
export const ExplainDesign = createContext<(() => void) | undefined>(undefined);

/** Why one block shows as several. The names say which copy is which. */
function copiesNote(resource: Resource, architecture: Architecture): string | undefined {
	const copies = copiesOf(resource, architecture); if (!copies) { return undefined; }
	if (copies.total === 0) { return 'Switched off: none are made with these settings.'; }
	const names = copies.keys.filter(key => typeof key === 'string');
	return `It is one block that makes ${copies.total ?? 'several'} ${copies.total === 1 ? 'copy' : 'copies'}${names.length && names.length === copies.total ? ', for ' + names.join(', ') : ''}. Delete it and all copies go.`;
}

/** What the selected block is, in everyday words, and whether the design needs it. Never needs a model. */
export function WhatIsThis({ resource, architecture }: { resource: Resource; architecture: Architecture }) {
	const explain = useContext(ExplainDesign); const ai = useContext(AskAi);
	const { type } = resourceDefinition(resource); const looked = resource.blockKind === 'data'; const words = plainWords(type); const copies = copiesNote(resource, architecture);
	return <StripMenu label="What is this?" tip="What is this?" trigger={<CircleHelp size={16}/>} wide fromLeft>
		<div className="what-is-this">
			<strong>{words?.name ?? nameOfType(type)}</strong>
			<p>{words?.what ?? (looked ? LOOKED_UP : 'CloudForge has no plain words for this kind of block yet.')}</p>
			{words && looked && words.part !== 'lookup' && <p>{LOOKED_UP}</p>}
			{copies && <><h4>Why there is more than one</h4><p>{copies}</p></>}
			{words && !looked && <><h4>Do I need it?</h4><p>{words.need}</p></>}
			{!words && ai && <button type="button" className="strip-wide-button" onClick={() => ai.ask([resource.id], 'Explain this to me in plain words: what is it for here?', true)}>Ask AI what it is</button>}
			{explain && <button type="button" className="strip-wide-button" onClick={explain}>Explain the whole design</button>}
		</div>
	</StripMenu>;
}
