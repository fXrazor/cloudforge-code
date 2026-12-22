/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Ready-made drawings: standard cloud patterns and documentation canvases. They are diagrams, not
// resources, so nothing here is deployed; deployable templates live in the Template Library.

import type { Architecture } from './model.ts';
import { docCard, type DocKind } from './elementDocs.ts';
import { drawFlowchart, parseFlowchart } from './mermaid.ts';

type Drawing = Pick<Architecture, 'items' | 'connections'>;
interface Card { readonly kind: DocKind; readonly title: string; readonly body?: string }
interface Pattern { readonly id: string; readonly title: string; readonly detail: string; readonly words: string; readonly chart?: string; readonly icons?: Readonly<Record<string, string>>; readonly cards: readonly Card[]; readonly columns?: number }

const aws = (name: string) => 'catalog-icons/aws/aws-' + name + '.svg'; const azure = (name: string) => 'catalog-icons/azure/azure-' + name + '.svg';

export const designPatterns: readonly Pattern[] = [
	{ id: 'multi-region-vpc', title: 'Multi-region VPC', detail: 'Two AWS regions behind DNS failover', words: 'aws network vpc region failover disaster recovery', chart: `flowchart TB
	U([Users]) --> D[Route 53]
	subgraph one [Region one · primary]
	L1[Load balancer] --> A1[App servers]
	A1 --> B1[Aurora primary]
	end
	subgraph two [Region two · standby]
	L2[Load balancer] --> A2[App servers]
	A2 --> B2[Aurora replica]
	end
	D -->|healthy| L1
	D -.->|failover| L2`, icons: { D: aws('route-53'), L1: aws('elastic-load-balancing'), L2: aws('elastic-load-balancing'), A1: aws('ec2'), A2: aws('ec2'), B1: aws('rds'), B2: aws('rds') },
	cards: [{ kind: 'slo', title: 'Availability' }, { kind: 'runbook', title: 'Fail over to region two', body: '**Use when:** region one is unhealthy for 5 minutes\n\n## Steps\n- [ ] Confirm the outage on the status page\n- [ ] Promote the Aurora replica\n- [ ] Check Route 53 has moved traffic\n- [ ] Tell the business\n\n## Roll back\nRebuild the replica in region one, then fail back out of hours.' }] },
	{ id: 'serverless-events', title: 'Serverless event pipeline', detail: 'API, events, queue and workers on AWS', words: 'aws lambda eventbridge sqs event driven async', chart: `flowchart LR
	C([Client]) --> G[API Gateway]
	G --> P[Publish]
	P --> E[EventBridge]
	E --> Q[Order queue]
	E --> N[Notify]
	Q --> W[Worker]
	W --> T[Orders table]
	Q -.->|after 5 tries| X[Dead letters]`, icons: { G: 'catalog-icons/aws/aws--amazon-api-gateway.svg', P: aws('lambda'), E: aws('eventbridge'), Q: aws('simple-queue-service'), N: aws('simple-notification-service'), W: aws('lambda'), T: aws('dynamodb'), X: aws('simple-queue-service') },
	cards: [{ kind: 'api', title: 'Orders API' }, { kind: 'runbook', title: 'Dead letters are building up' }] },
	{ id: 'zero-trust', title: 'Zero-trust network', detail: 'Verified access to private Azure apps', words: 'azure security identity private endpoint firewall entra', chart: `flowchart LR
	U([Staff and devices]) --> I{Identity check}
	I -->|allowed| F[Front Door and WAF]
	I -.->|refused| R[Sign-in risk review]
	subgraph net [Private network]
	A[App]
	E[Private endpoint]
	W[Firewall]
	end
	F --> A
	A --> E
	A --> W
	E --> D[SQL database]
	E --> K[Key Vault]`, icons: { F: azure('front-doors'), A: azure('kubernetes-services'), E: azure('private-endpoints'), W: azure('firewall-policy'), D: azure('sql-database'), K: azure('key-vaults') },
	cards: [{ kind: 'policy', title: 'Who may reach the app', body: '**Who:** staff on a managed device\n\n**May:** open the app through Front Door\n\n**Never:** reach the database or vault directly' }, { kind: 'adr', title: 'No public endpoints' }] },
	{ id: 'post-mortem', title: 'Incident post-mortem', detail: 'Timeline, causes and actions to fill in', words: 'incident review retrospective outage documentation', columns: 3,
	cards: [{ kind: 'note', title: 'What happened', body: '**Severity:** \n\n**Started:** \n\n**Fixed:** \n\n**Who was affected:** ' }, { kind: 'note', title: 'Timeline', body: '| Time | Event |\n| --- | --- |\n| 09:00 | First alert |\n|  | Cause found |\n|  | Fixed |' }, { kind: 'note', title: 'Root cause', body: '1. Why did it fail?\n2. Why was that possible?\n3. Why was it not caught?' }, { kind: 'note', title: 'What went well', body: '- ' }, { kind: 'slo', title: 'Error budget used', body: '# 0%\nof this month’s budget' }, { kind: 'runbook', title: 'Actions', body: '- [ ] Fix the cause · owner · date\n- [ ] Add an alert · owner · date\n- [ ] Update the runbook · owner · date' }] },
];

/** A pattern as items and lines around the origin. */
export function patternDrawing(id: string, makeId: () => string): Drawing | undefined {
	const pattern = designPatterns.find(item => item.id === id); if (!pattern) { return undefined; }
	const drawing: Drawing = pattern.chart ? drawFlowchart(parseFlowchart(pattern.chart), { x: 0, y: 0 }, makeId, pattern.icons) ?? { items: [], connections: [] } : { items: [], connections: [] };
	const cards = cardGrid(pattern.cards, pattern.columns ?? pattern.cards.length, makeId); const bottom = Math.max(0, ...drawing.items.map(item => item.positions.visual.y + item.height)); const left = Math.min(0, ...drawing.items.map(item => item.positions.visual.x));
	const placed = cards.map(item => { const at = { x: item.positions.visual.x + (pattern.chart ? left : 0), y: item.positions.visual.y + (pattern.chart ? bottom + 70 : 0) }; return { ...item, positions: { visual: at, technical: at } }; });
	const items = [...drawing.items, ...placed];
	const x = Math.min(...items.map(item => item.positions.visual.x)) - 40; const y = Math.min(...items.map(item => item.positions.visual.y)) - 60;
	const frame = { id: makeId(), kind: 'frame' as const, text: pattern.title, width: Math.max(...items.map(item => item.positions.visual.x + item.width)) + 40 - x, height: Math.max(...items.map(item => item.positions.visual.y + item.height)) + 40 - y, positions: { visual: { x, y }, technical: { x, y } }, members: items.map(item => item.id) };
	return { items: [frame, ...items], connections: drawing.connections };
}

/** Cards in rows, each row as high as its highest card. */
export function cardGrid(cards: readonly Card[], columns: number, makeId: () => string) {
	const items = cards.map(card => docCard(card.kind, makeId(), { x: 0, y: 0 }, card.title, card.body)); let y = 0;
	for (let start = 0; start < items.length; start += columns) {
		const row = items.slice(start, start + columns); let x = 0;
		for (const item of row) { item.positions = { visual: { x, y }, technical: { x, y } }; x += item.width + 28; }
		y += Math.max(...row.map(item => item.height)) + 28;
	}
	return items;
}
