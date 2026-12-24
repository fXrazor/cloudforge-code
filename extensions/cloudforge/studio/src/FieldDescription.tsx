/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { TriangleAlert } from 'lucide-react';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import { descriptionParts, fieldHelpLinks } from './fieldHelp.ts';

/** Provider text with its `code` shown as code. */
export function DescriptionText({ text }: { text: string }) {
	return <>{descriptionParts(text).map((part, index) => part.code ? <code key={index}>{part.text}</code> : part.text)}</>;
}

/** Everything known about a field. Shown on request (help icon, field editor), never under the field itself. */
export function FieldDescription({ name, definition, docsUrl }: { name: string; definition?: AttrDef; /** The resource's page, for a field without its own link. */ docsUrl?: string }) {
	const links = fieldHelpLinks({ helpUrl: definition?.helpUrl ?? docsUrl, tutorialUrl: definition?.tutorialUrl });
	return <div className="field-description">
		{definition?.description && <p className="field-help"><DescriptionText text={definition.description}/></p>}
		<p className="field-help"><code>{name}</code> · {definition?.required ? 'Required' : 'Optional'}{definition && ' · ' + definition.type}</p>
		{definition?.cidr && <p className="field-help">Use a CIDR range, such as 10.20.1.0/24. A subnet range must fit inside its parent network.</p>}
		{definition?.riskGuidance && <p className="field-help field-help-risk"><TriangleAlert size={13} aria-hidden="true"/>{definition.riskGuidance}</p>}
		{!!definition?.refTypes?.length && <details className="field-help"><summary>Can point at {definition.refTypes.length === 1 ? '1 resource type' : definition.refTypes.length + ' resource types'}</summary>{definition.refTypes.join(', ')}</details>}
		{(links.docs || links.tutorial) && <p className="field-help field-description-links">{links.docs && <a href={links.docs} target="_blank" rel="noopener noreferrer">Provider documentation</a>}{links.tutorial && <a href={links.tutorial} target="_blank" rel="noopener noreferrer">Tutorial</a>}</p>}
	</div>;
}
