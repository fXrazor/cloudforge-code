/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Colours for short examples in AI Studio: Terraform, Azure CLI, AWS CLI, gcloud, PowerShell and JSON. It marks
// comments, strings, numbers and the words that carry the meaning, and returns escaped HTML. Pure.

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

type Rule = readonly [kind: 'c' | 's' | 'k' | 'n' | 'f', pattern: RegExp];
const STRING: Rule = ['s', /"(?:\\.|[^"\\\n])*"/y];
const NUMBER: Rule = ['n', /\b\d+(?:\.\d+)?\b/y];
const TERRAFORM: readonly Rule[] = [
	['c', /#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\//y], STRING, NUMBER,
	['k', /\b(?:resource|data|variable|output|provider|terraform|module|locals|moved|import|for_each|count|depends_on|dynamic|true|false|null|var|local|each)\b/y],
	['f', /[A-Za-z_][\w-]*(?=\s*=[^=>])/y],
];
const SHELL: readonly Rule[] = [
	['c', /(?<=^|\s)#[^\n]*/y], STRING, ['s', /'[^'\n]*'/y],
	['f', /(?<=\s)--?[A-Za-z][\w-]*/y],
	['k', /(?<=^|\n|\|\s*|\$\()(?:az|aws|gcloud|gsutil|bq|kubectl|terraform|tofu|curl|ssh)\b|\b(?:Get|Set|New|Add|Remove|Update|Start|Stop|Test|Connect|Invoke|Enable|Disable)-[A-Za-z]+\b/y],
	NUMBER,
];
const JSON_RULES: readonly Rule[] = [['f', /"(?:\\.|[^"\\\n])*"(?=\s*:)/y], STRING, NUMBER, ['k', /\b(?:true|false|null)\b/y]];

const LANGUAGES: Readonly<Record<string, readonly Rule[]>> = {
	hcl: TERRAFORM, terraform: TERRAFORM, tf: TERRAFORM, json: JSON_RULES, bicep: TERRAFORM,
	bash: SHELL, sh: SHELL, shell: SHELL, azurecli: SHELL, 'azurecli-interactive': SHELL, cli: SHELL, powershell: SHELL, pwsh: SHELL, ps1: SHELL, 'azurepowershell-interactive': SHELL, azurepowershell: SHELL, console: SHELL
};

/** What unlabelled code looks like. */
function guess(code: string): readonly Rule[] | undefined {
	if (/^\s*(?:resource|data|variable|output|provider|module|terraform|locals)\b[^\n]*\{/m.test(code)) { return TERRAFORM; }
	if (/^\s*(?:\$ )?(?:az|aws|gcloud|kubectl|terraform|tofu) \w/m.test(code) || /^\s*[A-Z][a-z]+-Az\w+/m.test(code)) { return SHELL; }
	return /^\s*[{[]\s*"/.test(code) ? JSON_RULES : undefined;
}

export function colourCode(code: string, language = ''): string {
	const rules = LANGUAGES[language.toLowerCase()] ?? (language ? undefined : guess(code));
	if (!rules || code.length > 20_000) { return escape(code); }
	let html = '';
	let plain = 0;
	for (let at = 0; at < code.length;) {
		let end = 0;
		for (const [kind, pattern] of rules) {
			pattern.lastIndex = at;
			const match = pattern.exec(code);
			if (match?.[0]) {
				end = at + match[0].length;
				html += escape(code.slice(plain, at)) + `<span class="hl-${kind}">${escape(match[0])}</span>`;
				break;
			}
		}
		if (end) { at = plain = end; continue; }
		// A word is taken whole, so a rule never starts inside one.
		const word = /[\w-]+/y;
		word.lastIndex = at;
		at += word.exec(code)?.[0].length ?? 1;
	}
	return html + escape(code.slice(plain));
}

export const CODE_CSS = `
.hl-c { color: var(--vscode-descriptionForeground); font-style: italic; }
.hl-s { color: var(--vscode-debugTokenExpression-string, #ce9178); }
.hl-n { color: var(--vscode-debugTokenExpression-number, #b5cea8); }
.hl-k { color: var(--vscode-symbolIcon-keywordForeground, var(--violet)); font-weight: 600; }
.hl-f { color: var(--vscode-debugTokenExpression-name, var(--vscode-textLink-foreground)); }
.table { overflow-x: auto; margin: 0 0 8px; }
.table table { border-collapse: collapse; font-size: .95em; min-width: 60%; }
.table th, .table td { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); padding: 4px 9px; text-align: left; vertical-align: top; }
.table th { background: color-mix(in srgb, var(--violet) 12%, transparent); font-weight: 600; white-space: nowrap; }
`;
