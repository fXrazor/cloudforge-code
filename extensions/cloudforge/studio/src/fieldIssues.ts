/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { Diagnostic } from './diagnostics.ts';

/** What the form shows next to one field (or block heading) that has an open issue. */
export type FieldIssueMark = { readonly severity: 'error' | 'warning'; readonly messages: readonly string[] };
export type FieldIssueIndex = ReadonlyMap<string, FieldIssueMark>;

export const NO_FIELD_ISSUES: FieldIssueIndex = new Map();

/**
 * The open issues of one resource, keyed by form field path. A finding on `security_rule.priority`
 * also marks its block (`security_rule`), so a collapsed block still shows that something inside it
 * needs attention. Errors outrank warnings; messages are kept once each, in order.
 */
export function fieldIssueIndex(findings: readonly Diagnostic[], resourceId: string): FieldIssueIndex {
	const index = new Map<string, { severity: 'error' | 'warning'; messages: string[] }>();
	const add = (path: string, severity: 'error' | 'warning', message: string) => {
		const mark = index.get(path);
		if (!mark) {
			index.set(path, { severity, messages: [message] });
			return;
		}
		if (severity === 'error') { mark.severity = 'error'; }
		if (!mark.messages.includes(message)) { mark.messages.push(message); }
	};
	for (const finding of findings) {
		const targets = finding.targets?.length ? finding.targets : [{ resourceId: finding.resourceId, path: finding.path }];
		for (const target of targets) {
			if (target.resourceId !== resourceId || !target.path) { continue; }
			add(target.path, finding.severity, finding.message);
			const segments = target.path.split('.');
			for (let length = 1; length < segments.length; length++) {
				add(segments.slice(0, length).join('.'), finding.severity, finding.message);
			}
		}
	}
	return index;
}

/** The accessible text for a field's issue marker: "Error: …", "2 warnings: …" or "3 issues, including an error: …". */
export function fieldIssueLabel(mark: FieldIssueMark): string {
	const count = mark.messages.length;
	const head = count === 1 ? (mark.severity === 'error' ? 'Error' : 'Warning')
		: mark.severity === 'error' ? count + ' issues, including an error' : count + ' warnings';
	return head + ': ' + mark.messages.join(' ');
}
