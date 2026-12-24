/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/** The settings of one resource with their value now and after the deployment. Shared by the Technical view and the Deployment Studio. */
import { Cloud, Hammer } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DriftValue } from '../../../src/deploy/cloudDrift.ts';
import { Breakable } from '../Breakable.tsx';
import { driftBlockText } from '../cloudDrift.ts';
import { isUnset, valueText, type ChangeRow, type DeployChanges, type ResourceChange } from '../deployChanges.ts';
import './changes.css';

/** The heading of the first column of values: what the comparison was made with. */
export const nowLabel = (source: DeployChanges['source']): string => source === 'files' ? 'Last deployed' : 'In the cloud now';

function Value({ value, side }: { value: DriftValue | undefined; side: 'now' | 'next' }) {
	return <span className={'chg-value is-' + side + (isUnset(value) ? ' is-unset' : '')}>{valueText(value)}</span>;
}

const cloudTag = <span className="chg-tag is-cloud" title="Somebody changed this outside CloudForge since the last deployment"><Cloud size={11} aria-hidden="true"/>Changed in the cloud</span>;

function Row({ row, creates, note }: { row: ChangeRow; creates: boolean; note?: ReactNode }) {
	return <li className={'chg-row' + (row.forces ? ' is-forcing' : '') + (row.cloud ? ' is-cloud' : '')}>
		<span className="chg-name">
			<code><Breakable text={row.name}/></code>
			{row.forces && <span className="chg-tag is-forcing" title="This cannot be changed on a running resource, so the resource is deleted and built again"><Hammer size={11} aria-hidden="true"/>Causes the rebuild</span>}
			{row.cloud && !note && cloudTag}
		</span>
		{row.without ? <span className="chg-whole">{row.without === 'secret' ? 'Changes, but it is a secret, so its value is not shown.' : 'Changes, but it is too long to show here.'}</span>
			: row.removed || row.added ? <span className="chg-whole chg-blocks">
				{row.removed?.map((block, index) => <span key={'-' + index} className="is-removed"><b>Removed</b> {driftBlockText(block) || 'an empty block'}</span>)}
				{row.added?.map((block, index) => <span key={'+' + index} className="is-added"><b>Added</b> {driftBlockText(block) || 'an empty block'}</span>)}
			</span>
			: creates ? <span className="chg-whole"><Value value={row.next} side="next"/></span>
			: <><Value value={row.now} side="now"/><Value value={row.next} side="next"/></>}
		{note && <div className="chg-note">{cloudTag}{note}</div>}
	</li>;
}

export function SettingChanges({ item, source, note }: { item: ResourceChange; source: DeployChanges['source']; note?: (row: ChangeRow) => ReactNode }) {
	const creates = item.action === 'create';
	return <>
		{item.rows.length > 0 && <ul className={'chg-rows' + (creates ? ' is-new' : '')} aria-label={'Settings of ' + item.key}>
			{!creates && <li className="chg-row chg-head" aria-hidden="true"><span>Setting</span><span>{nowLabel(source)}</span><span>After deployment</span></li>}
			{item.rows.map(row => <Row key={row.name} row={row} creates={creates} note={note?.(row)}/>)}
		</ul>}
		{item.later.length > 0 && <details className="chg-later">
			<summary>{item.later.length === 1 ? '1 value' : item.later.length + ' values'} the cloud fills in during the deployment</summary>
			<p>{item.later.map(name => <code key={name}>{name}</code>)}</p>
		</details>}
	</>;
}
