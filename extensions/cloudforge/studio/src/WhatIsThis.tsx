/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { CircleHelp } from 'lucide-react';
import { createContext, useContext } from 'react';
import { LOOKED_UP, nameOfType, officialPage, plainWords, terraformPage } from '../../src/learning/plainWords/plainWords.ts';
import { AskAi } from './AskAi.tsx';
import { StripMenu } from './AppearanceStrip.tsx';
import { copiesOf } from './copies.ts';
import { resourceDefinition } from './fixture.ts';
import type { Architecture, Resource } from './model.ts';
import { doINeedIt } from './doINeedIt.ts';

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
	const official = officialPage(type); const terraform = terraformPage(type, { data: looked, source: resource.catalogue?.providerSource, version: resource.catalogue?.providerVersion });
	return <StripMenu label="What is this?" tip="What is this?" trigger={<CircleHelp size={16}/>} wide fromLeft>
		<div className="what-is-this">
			<strong>{words?.name ?? nameOfType(type)}</strong>
			{official?.quote && <figure><blockquote cite={official.url}>{official.quote}</blockquote><figcaption>{official.source}</figcaption></figure>}
			<p>{official?.quote && words && <b>In short: </b>}{words?.what ?? (looked ? LOOKED_UP : 'CloudForge has no plain words for this kind of block yet.')}</p>
			{words && looked && words.part !== 'lookup' && <p>{LOOKED_UP}</p>}
			{copies && <><h4>Why there is more than one</h4><p>{copies}</p></>}
			<h4>Do I need it here?</h4>{doINeedIt(resource, architecture, words).map(line => <p key={line}>{line}</p>)}
			{(official || terraform) && <><h4>Read more</h4><ul className="what-is-this-links">
				{official && <li><a href={official.url} target="_blank" rel="noopener noreferrer">{official.title}</a> <span>{official.source}</span></li>}
				{terraform && <li><a href={terraform} target="_blank" rel="noopener noreferrer">Every setting, with examples</a> <span>Terraform Registry</span></li>}
			</ul></>}
			{!words && ai && <button type="button" className="strip-wide-button" onClick={() => ai.ask([resource.id], 'Explain this to me in plain words: what is it for here?', true)}>Ask AI what it is</button>}
			{explain && <button type="button" className="strip-wide-button" onClick={explain}>Explain the whole design</button>}
		</div>
	</StripMenu>;
}
