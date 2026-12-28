/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Loading } from './Loading.tsx';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link2, Plus } from 'lucide-react';
import type { Architecture, Resource } from './model.ts';
import { resourceDefinition } from './fixture.ts';
import { catalogRevision, ensureTypes, loadProviderIndex, subscribeCatalog, type ProviderId } from './cloudlab-core/catalog/index.ts';
import { associationCandidates, associationConflictReason, associationExists, associationOptions, associationTargets, incomingLinks, type AssociationOption } from './resourceLinks.ts';
import { fieldLabel } from './fieldLabel.ts';
import { resourceTitle } from './resourceNaming.ts';

const providerIds: Record<Resource['provider'], ProviderId> = { azure: 'azurerm', aws: 'aws', gcp: 'google' };

/**
 * Links: what points at this resource, and the association resources that can join it to another
 * one (Brainboard draws these as labelled links; Terraform needs a resource for each).
 */
export function ResourceLinks({ resource, architecture, onReveal, onCreateAssociation }: { resource: Resource; architecture: Architecture; onReveal?: (id: string) => void; onCreateAssociation?: (resource: Resource, option: AssociationOption, target?: Resource) => void }) {
	const revision = useSyncExternalStore(subscribeCatalog, catalogRevision, catalogRevision);
	const type = resourceDefinition(resource).type;
	const provider = providerIds[resource.provider];
	const [open, setOpen] = useState(false);
	const [picked, setPicked] = useState<Record<string, string>>({});
	const candidates = useMemo(() => provider && open ? associationCandidates(type, provider) : [], [type, provider, open, revision]);
	useEffect(() => { if (provider && open) { void loadProviderIndex(provider).then(() => ensureTypes(associationCandidates(type, provider))); } }, [type, provider, open]);
	const options = useMemo(() => associationOptions(type, candidates), [type, candidates, revision]);
	const incoming = incomingLinks(architecture, resource);
	const name = (item: Resource) => resourceTitle(item, architecture) + ' · ' + resourceDefinition(item).type;
	return (
		<details className="form-section resource-links" open={open || undefined} onToggle={event => setOpen(event.currentTarget.open)}>
			<summary>Links<span className="schema-type">{incoming.length ? incoming.length + ' linked' : 'References and associations'}</span></summary>
			<div className="form-section-body">
				<p className="field-help">Other resources reach this one through a reference (an argument such as subnet_id) or through an association resource that joins two resources.</p>
				{incoming.length > 0 && <ul className="links-incoming" aria-label="Resources that point at this one">
					{incoming.map(link => <li key={link.from.id + link.field}>
						<Link2 size={13} aria-hidden="true" />
						<span><strong>{link.from.name}</strong><small>{resourceDefinition(link.from).type} · {link.field}{link.inherited ? ' (from its container)' : ''}</small></span>
						{onReveal && <button type="button" className="literal-ghost" onClick={() => onReveal(link.from.id)}>Open</button>}
					</li>)}
				</ul>}
				{!incoming.length && <p className="field-help">Nothing points at this resource yet.</p>}
				{onCreateAssociation && <div className="links-associate">
					<span className="meta-label">Associate with</span>
					{!options.length && (candidates.length ? <Loading>Loading association types…</Loading> : <p className="field-help">The provider has no association resource for this type.</p>)}
					{options.map(option => {
						const selfConflict = associationConflictReason(architecture, resource, option);
						const allTargets = associationTargets(architecture, resource, option);
						const targets = selfConflict ? [] : allTargets.filter(target => !associationExists(architecture, resource, option, target) && !associationConflictReason(architecture, resource, option, target));
						const chosen = targets.find(target => target.id === picked[option.type]) ?? targets[0];
						const done = !option.other && associationExists(architecture, resource, option);
						const blockedHint = selfConflict ?? (allTargets.length > 0 && targets.length === 0 ? 'All matching targets are already associated or incompatible.' : undefined);
						return <div className="links-option" key={option.type}>
							<div><strong>{option.label}</strong><code>{option.type}</code>{option.description && <small>{option.description}</small>}</div>
							<div className="links-option-action">
								{option.other && (targets.length
									? <select aria-label={'Target for ' + option.label} value={chosen?.id ?? ''} onChange={event => setPicked(previous => ({ ...previous, [option.type]: event.target.value }))}>{targets.map(target => <option key={target.id} value={target.id}>{name(target)}</option>)}</select>
									: <small className="field-help">{blockedHint ?? ('Add a ' + fieldLabel(option.other.refTypes[0].replace(/^(azurerm|aws|google)_/, '')) + ' to the canvas first.')}</small>)}
								<button type="button" className="quiet-button" disabled={done || !!selfConflict || (!!option.other && !chosen)} onClick={() => onCreateAssociation(resource, option, option.other ? chosen : undefined)}><Plus size={13} aria-hidden="true" />{done ? 'Added' : 'Create'}</button>
							</div>
						</div>;
					})}
				</div>}
			</div>
		</details>
	);
}
