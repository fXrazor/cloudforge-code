/*---------------------------------------------------------------------------------------------
 *  Form fields are marked with the issues the Issues panel and Problems list for them.
 *--------------------------------------------------------------------------------------------*/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldIssueIndex, fieldIssueLabel } from './fieldIssues.ts';
import type { Diagnostic } from './diagnostics.ts';

const finding = (patch: Partial<Diagnostic>): Diagnostic => ({ id: Math.random().toString(36), resourceId: 'nsg', severity: 'warning', message: 'Check this.', source: 'local', ...patch });

test('marks the field and its block, errors outrank warnings', () => {
	const index = fieldIssueIndex([
		finding({ path: 'security_rule.priority', severity: 'warning', message: 'Low priority.' }),
		finding({ path: 'security_rule.priority', severity: 'error', message: 'Priority 100 is used twice.' }),
		finding({ path: 'security_rule.priority', severity: 'error', message: 'Priority 100 is used twice.' }),
		finding({ resourceId: 'other', path: 'name', severity: 'error' }),
		finding({ path: undefined }),
	], 'nsg');
	assert.deepEqual([...index.keys()].sort(), ['security_rule', 'security_rule.priority']);
	assert.deepEqual(index.get('security_rule.priority'), { severity: 'error', messages: ['Low priority.', 'Priority 100 is used twice.'] });
	assert.equal(index.get('security_rule')?.severity, 'error');
	assert.equal(fieldIssueLabel(index.get('security_rule.priority')!), '2 issues, including an error: Low priority. Priority 100 is used twice.');
});

test('a multi-resource finding marks each target on its own field', () => {
	const overlap = finding({ resourceId: 'vnet-a', path: 'address_space', message: 'Ranges overlap.', targets: [{ resourceId: 'vnet-a', path: 'address_space' }, { resourceId: 'vnet-b', path: 'address_space' }] });
	assert.equal(fieldIssueLabel(fieldIssueIndex([overlap], 'vnet-b').get('address_space')!), 'Warning: Ranges overlap.');
	assert.equal(fieldIssueIndex([overlap], 'vnet-c').size, 0);
});
