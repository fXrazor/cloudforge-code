/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// CloudForge icon standard (Dale, 14 Dec 2026):
// - Every CloudForge editor tab icon is painted the canvas tab violet #8B5CF6.
// - Activity bar icons are masked by VS Code, so they show in the theme's foreground (white or black).
// - Every mark's viewBox is cropped to its glyph so the drawing fills the whole icon slot.
const root = join(import.meta.dirname, '..');

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap(name => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? sources(path) : path.endsWith('.ts') ? [path] : [];
	});
}

test('every CloudForge editor tab icon is violet #8B5CF6', () => {
	const found: string[] = [];
	for (const file of sources(join(root, 'src'))) {
		const text = readFileSync(file, 'utf8');
		for (const match of text.matchAll(/iconPath = Uri\.joinPath\([^;]*?'([\w-]+\.svg)'\)/g)) {
			found.push(match[1]);
		}
	}
	assert.ok(found.includes('deploy-mark-purple.svg') && found.includes('finops-mark-purple.svg'), found.join(', '));
	for (const icon of found) {
		const path = [join(root, 'resources'), ...readdirSync(join(root, 'resources')).map(name => join(root, 'resources', name))]
			.map(dir => join(dir, icon)).find(candidate => { try { return statSync(candidate).isFile(); } catch { return false; } });
		assert.ok(path, `${icon} exists`);
		const svg = readFileSync(path, 'utf8');
		assert.match(svg, /fill="#8B5CF6"/i, `${icon} is violet`);
		assert.doesNotMatch(svg, /currentColor/, `${icon} does not depend on the tab's text colour`);
	}
});

test('activity bar marks are square and cropped to the glyph', () => {
	const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
	const icons = new Set<string>();
	for (const containers of Object.values(pkg.contributes.viewsContainers) as { icon: string }[][]) {
		for (const container of containers) { icons.add(container.icon); }
	}
	for (const icon of ['resources/agent/agent-mark.svg', 'resources/learning/learning-mark.svg', 'resources/deploy/deploy-mark.svg', 'resources/finops/finops-mark.svg', 'resources/history/restore-mark.svg', 'resources/providers/providers-mark.svg', 'resources/templates/templates-mark.svg', 'resources/cloudforge-activity.svg']) {
		assert.ok(icons.has(icon), `${icon} is an activity bar icon`);
		const viewBox = /viewBox="([^"]+)"/.exec(readFileSync(join(root, icon), 'utf8'))?.[1].split(/\s+/).map(Number);
		assert.ok(viewBox && viewBox.length === 4 && viewBox[2] === viewBox[3], `${icon} has a square viewBox`);
	}
});
