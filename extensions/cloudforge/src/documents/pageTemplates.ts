/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** What a new page of each kind starts with, on the canvas and in the project's documents. */
export const pageTemplates = {
	adr: '**Status:** Proposed\n\n## Context\nWhat makes this decision necessary?\n\n## Decision\nWhat we will do.\n\n## Consequences\n- What becomes easier\n- What becomes harder',
	runbook: '**Use when:** describe the alert or symptom\n\n## Steps\n- [ ] Check the dashboard\n- [ ] Confirm the impact\n- [ ] Apply the fix\n\n## Roll back\nHow to undo it.\n\n## Escalate\nWho to call.',
	api: '**Base URL:** `https://api.example.com/v1`\n\n| Method | Path | Does |\n| --- | --- | --- |\n| GET | /orders | List orders |\n| POST | /orders | Create an order |\n\n**Sign-in:** OAuth 2.0',
	slo: '# 99.9%\nof requests succeed, over 30 days',
	policy: '**Who:** team or identity\n\n**May:** read secrets\n\n**Where:** this resource only\n\n```json\n{ "Effect": "Allow" }\n```',
} as const;
