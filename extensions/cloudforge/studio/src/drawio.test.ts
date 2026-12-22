/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { drawingFromDrawio, iconMatcher, isDrawio, plainLabel } from './drawio.ts';
import type { IconLibraryIndex } from './iconLibrary.ts';

let next = 0; const makeId = () => 'i' + next++;
const { icons } = JSON.parse(await readFile(new URL('../assets/icon-library/index.json', import.meta.url), 'utf8')) as IconLibraryIndex;
const icon = iconMatcher(icons);
const cell = (id: string, attributes: string, geometry: string) => `<mxCell id="${id}" parent="1" ${attributes}><mxGeometry ${geometry} as="geometry"/></mxCell>`;
const model = (body: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${body}</root></mxGraphModel>`;
async function read(text: string) { assert.ok(isDrawio(text)); const result = await drawingFromDrawio(text, makeId, icon); assert.ok('drawing' in result, JSON.stringify(result)); return result; }

test('shapes keep their place, size, look and text, and lines keep bends, ends and labels', async () => {
	const { drawing } = await read(`<mxfile><diagram name="Page-1">${model(
		cell('a', 'value="&lt;b&gt;Web&lt;/b&gt;&lt;br&gt;tier &amp;amp; cache" style="rounded=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontStyle=1;fontSize=14;" vertex="1"', 'x="100" y="100" width="120" height="60"')
		+ cell('b', 'value="Ok?" style="rhombus;fillColor=none;dashed=1;rotation=-45;" vertex="1"', 'x="400" y="100" width="80" height="80"')
		+ `<mxCell id="e" value="yes" parent="1" edge="1" source="a" target="b" style="edgeStyle=orthogonalEdgeStyle;exitX=1;exitY=0.5;endArrow=block;endFill=0;startArrow=oval;dashed=1;dashPattern=1 3;"><mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="300" y="130"/><mxPoint x="300" y="140"/></Array></mxGeometry></mxCell>`)}</diagram></mxfile>`);
	const [web, ok] = drawing.items; const [line] = drawing.connections;
	assert.deepEqual([web.shape, web.text, web.width, web.height, web.fill, web.strokeColor, web.bold, web.fontSize], ['rounded', 'Web\ntier & cache', 120, 60, '#dae8fc', '#6c8ebf', true, 14]);
	assert.deepEqual([ok.shape, ok.fill, ok.strokeStyle, ok.rotation], ['diamond', 'transparent', 'dashed', 315]);
	assert.equal(ok.positions.visual.x - web.positions.visual.x, 300);
	assert.deepEqual([line.label, line.routing, line.pattern, line.startHead, line.endHead], ['yes', 'elbow', 'dotted', 'circle', 'triangle-hollow']);
	assert.deepEqual(line.source, { kind: 'element', elementId: web.id, port: 'output' }); assert.deepEqual(line.target, { kind: 'element', elementId: ok.id, port: 'input' });
	assert.deepEqual(line.points, [{ x: 200, y: 30 }, { x: 200, y: 40 }]);
});

test('containers become frames, what is in them is placed from them, and hidden layers stay out', async () => {
	const { drawing } = await read(model(cell('box', 'value="Network" style="swimlane;" vertex="1"', 'x="50" y="50" width="400" height="300"') + `<mxCell id="in" value="VM" style="ellipse;" vertex="1" parent="box"><mxGeometry x="20" y="40" width="60" height="60" as="geometry"/></mxCell>`
		+ '<mxCell id="hidden" parent="0" visible="0"/><mxCell id="h" value="Secret" vertex="1" parent="hidden"><mxGeometry width="10" height="10" as="geometry"/></mxCell>'));
	assert.deepEqual(drawing.items.map(item => [item.kind, item.text, item.positions.visual]), [['frame', 'Network', { x: 0, y: 0 }], ['shape', 'VM', { x: 20, y: 40 }]]);
});

test('compressed files, exported SVGs and several pages are read', async () => {
	const xml = model(cell('a', 'value="Größe" vertex="1"', 'x="0" y="0" width="100" height="50"'));
	const packed = Buffer.from(await new Response(new Blob([encodeURIComponent(xml)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()).toString('base64');
	const { drawing, pages } = await read(`<mxfile><diagram name="One">${packed}</diagram><diagram name="Two">${packed}</diagram></mxfile>`);
	assert.equal(pages, 2); assert.deepEqual(drawing.items.map(item => item.text), ['One', 'Größe', 'Two', 'Größe']); assert.equal(drawing.items[3].positions.visual.x, 300);
	const quoted = xml.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	assert.equal((await read(`<svg xmlns="http://www.w3.org/2000/svg" content="${quoted}"><g/></svg>`)).drawing.items.length, 1);
});

test('cloud icons are matched by name, never guessed, and unknown ones keep their label', async () => {
	assert.match(icon('azure', 'Virtual_Machine')!, /azure-virtual-machine\.svg$/); assert.match(icon('aws', 's3')!, /simple-storage-service\.svg$/); assert.match(icon('aws', 'dynamodb')!, /amazon-dynamodb\.svg$/); assert.match(icon('gcp', 'cloud_sql')!, /gcp-cloud-sql\.svg$/);
	assert.equal(icon('aws', 'internet'), undefined);
	const { drawing, plain } = await read(model(cell('a', 'value="Logs" style="sketch=0;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.sqs;" vertex="1"', 'width="60" height="60"') + cell('b', 'value="Router" style="shape=mxgraph.cisco.routers.router;" vertex="1"', 'x="100" width="60" height="60"')));
	assert.deepEqual(drawing.items.map(item => [item.kind, item.text]), [['icon', 'Logs'], ['shape', 'Router']]); assert.equal(plain, 1);
});

test('the diagrams in this repository can be read, and damaged files say so', async () => {
	for (const name of ['private-linux-vm', 'aws-three-tier-web-app', 'aws-network-landing-zone']) {
		const { drawing } = await read(await readFile(new URL(`../../../../docs/cloudforge/diagrams/cloudforge-${name}.drawio`, import.meta.url), 'utf8'));
		assert.ok(drawing.items.length > 10 && drawing.connections.length > 1); assert.ok(drawing.items.every(item => item.width > 0 && Number.isFinite(item.positions.visual.x)));
	}
	for (const broken of ['<mxfile><diagram name="x">not base64!</diagram></mxfile>', '<mxfile><diagram><mxGraphModel><root>', '<mxfile/>']) { assert.ok('problem' in await drawingFromDrawio(broken, makeId, icon)); }
	assert.equal(plainLabel('<div>a</div><div>b &lt; c</div>'), 'a\nb < c');
});
