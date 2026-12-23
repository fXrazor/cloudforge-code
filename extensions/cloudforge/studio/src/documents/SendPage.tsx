/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { OpenPage } from '../../../src/documents/pageProtocol.ts';
import { nameOf, toEditorLinks, wikiRef } from '../../../src/documents/pageModel.ts';
import { typeOf } from '../../../src/documents/pageTypes.ts';
import { blankArchitecture } from '../fixture.ts';
import { docCard, docKindIds, type DocKind } from '../elementDocs.ts';
import type { Architecture } from '../model.ts';
import { SendDocument } from '../SecureShare.tsx';
import { post } from './host.ts';

/** One page of the project as a design with a single card, which is what an encrypted file is made of. */
export function sentPage(page: Pick<OpenPage, 'path' | 'title' | 'type' | 'body'>): { architecture: Architecture; id: string } {
	const id = wikiRef(nameOf(page.path)); const type = typeOf(page.type).id; const kind: DocKind = type === 'decision' ? 'adr' : docKindIds.find(item => item === type) ?? 'note';
	return { id, architecture: { ...blankArchitecture(), name: page.title, items: [docCard(kind, id, { x: 0, y: 0 }, page.title, toEditorLinks(page.body))] } };
}
export default function SendPage({ page, onClose }: { page: OpenPage; onClose: () => void }) {
	const { architecture, id } = sentPage(page); return <SendDocument architecture={architecture} only={id} onFile={(_, html) => post({ type: 'download', name: page.title, html })} onClose={onClose}/>;
}
