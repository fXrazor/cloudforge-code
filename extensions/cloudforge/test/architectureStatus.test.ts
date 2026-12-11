/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { architectureBoardDescription, describeArchitectureMarker } from '../src/project/model.ts';

test('architecture with errors shows a red error dot even when active and separates errors from warnings', () => {
	const activeWithErrors = describeArchitectureMarker({ errors: 2, warnings: 3 }, true, true, 'Hub');
	assert.equal(activeWithErrors.icon, 'circle-filled');
	assert.equal(activeWithErrors.color, 'problemsErrorIcon.foreground');
	assert.match(activeWithErrors.description ?? '', /active/i);
	assert.match(activeWithErrors.description ?? '', /2 errors/);
	assert.match(activeWithErrors.description ?? '', /3 warnings/);
	assert.match(activeWithErrors.tooltip, /Hub/);
	assert.match(activeWithErrors.tooltip, /2 errors/);
	assert.match(activeWithErrors.tooltip, /3 warnings/);

	const inactiveWithOneError = describeArchitectureMarker({ errors: 1, warnings: 0 }, false, true, 'Spoke');
	assert.equal(inactiveWithOneError.icon, 'circle-filled');
	assert.equal(inactiveWithOneError.color, 'problemsErrorIcon.foreground');
	assert.equal(inactiveWithOneError.description, '1 error');
});

test('architecture with warnings only shows amber warning indicator separate from error dot', () => {
	const warningsOnly = describeArchitectureMarker({ errors: 0, warnings: 2 }, false, true, 'Staging');
	assert.equal(warningsOnly.icon, 'warning');
	assert.equal(warningsOnly.color, 'problemsWarningIcon.foreground');
	assert.equal(warningsOnly.description, '2 warnings');
});

test('clean or unread architecture keeps standard hierarchy icon and active purple highlight', () => {
	const activeClean = describeArchitectureMarker({ errors: 0, warnings: 0 }, true, true, 'Prod');
	assert.equal(activeClean.icon, 'type-hierarchy');
	assert.equal(activeClean.color, 'charts.purple');
	assert.equal(activeClean.description, 'active');

	const unread = describeArchitectureMarker(undefined, false, true, 'Sandbox');
	assert.equal(unread.icon, 'type-hierarchy');
	assert.equal(unread.color, undefined);
	assert.equal(unread.description, undefined);

	const unavailable = describeArchitectureMarker({ errors: 3, warnings: 1 }, false, false, 'MissingRepo');
	assert.equal(unavailable.icon, 'type-hierarchy');
	assert.equal(unavailable.description, 'unavailable');
});

test('board row description adds providers and last edit without growing without bound', () => {
	assert.equal(architectureBoardDescription(undefined, [], undefined), undefined);
	assert.equal(
		architectureBoardDescription('active · 2 errors', ['Azure', 'AWS', 'Google Cloud'], '5 min ago'),
		'active · 2 errors · Azure, AWS +1 · edited 5 min ago',
	);
	assert.equal(architectureBoardDescription(undefined, ['Azure'], undefined), 'Azure');
});
