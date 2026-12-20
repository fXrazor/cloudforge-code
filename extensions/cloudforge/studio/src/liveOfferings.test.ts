import test from 'node:test';
import assert from 'node:assert/strict';
import { offeringRows, type OfferingColumn, type OfferingRow } from './liveOfferings.ts';

const columns: OfferingColumn[] = [{ key: 'name', label: 'Size' }, { key: 'cpu', label: 'vCPU', numeric: true }, { key: 'price', label: 'Price / month', numeric: true }];
const rows: OfferingRow[] = [
	{ value: 'Standard_D4s_v5', cells: { name: 'Standard_D4s_v5', cpu: '4 vCPU', price: '£140.16/mo' }, sort: { price: 140.16 } },
	{ value: 'Standard_B2s', cells: { name: 'Standard_B2s', cpu: '2 vCPU', price: '£30.37/mo' }, sort: { price: 30.37 } },
	{ value: 'Standard_E64s_v5', cells: { name: 'Standard_E64s_v5', cpu: '64 vCPU' }, restricted: true },
	{ value: 'Standard_D16s_v5', cells: { name: 'Standard_D16s_v5', cpu: '16 vCPU', price: '£560.64/mo' }, sort: { price: 560.64 } },
];

test('the offering browser searches every word, hides restricted rows and sorts by column', () => {
	assert.deepEqual(offeringRows(rows, columns, { query: '_d s_v5' }).map(row => row.value), ['Standard_D4s_v5', 'Standard_D16s_v5']);
	assert.deepEqual(offeringRows(rows, columns, { query: 'd16 vcpu' }).map(row => row.value), ['Standard_D16s_v5']);
	assert.equal(offeringRows(rows, columns, { hideRestricted: true }).length, 3);
	assert.deepEqual(offeringRows(rows, columns, { sort: { key: 'price', direction: 'asc' } }).map(row => row.value), ['Standard_B2s', 'Standard_D4s_v5', 'Standard_D16s_v5', 'Standard_E64s_v5'], 'cheapest first, unpriced last');
	assert.deepEqual(offeringRows(rows, columns, { sort: { key: 'price', direction: 'desc' } }).map(row => row.value).at(-1), 'Standard_E64s_v5', 'unpriced stays last when descending');
	assert.deepEqual(offeringRows(rows, columns, { sort: { key: 'cpu', direction: 'desc' } }).map(row => row.cells.cpu), ['64 vCPU', '16 vCPU', '4 vCPU', '2 vCPU'], 'numbers read from the cell text');
	assert.deepEqual(offeringRows(rows, columns, { sort: { key: 'name', direction: 'asc' } }).map(row => row.value), ['Standard_B2s', 'Standard_D4s_v5', 'Standard_D16s_v5', 'Standard_E64s_v5'], 'natural name order');
});
