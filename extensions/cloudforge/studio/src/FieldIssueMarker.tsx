/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext, useContext } from 'react';
import { fieldIssueLabel, NO_FIELD_ISSUES, type FieldIssueIndex } from './fieldIssues.ts';

/** The selected resource's open issues by field path; the form marks those fields. */
export const FieldIssuesContext = createContext<FieldIssueIndex>(NO_FIELD_ISSUES);

/** A small dot after a field label (red for errors, amber for warnings), with the issue as its accessible name. */
export function FieldIssueMarker({ path }: { path: string | undefined }) {
	const mark = useContext(FieldIssuesContext).get(path ?? '');
	if (!mark) {
		return null;
	}
	const label = fieldIssueLabel(mark);
	return <span className={'field-issue-dot is-' + mark.severity} role="img" aria-label={label} title={label} />;
}
