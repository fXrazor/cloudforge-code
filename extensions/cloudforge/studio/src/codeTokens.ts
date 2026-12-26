/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Colours for code on a page. It is a reading aid, not a parser: comments, strings, numbers and the common words.

export const codeLanguages = { '': 'Plain text', hcl: 'Terraform (HCL)', json: 'JSON', yaml: 'YAML', bash: 'Bash', powershell: 'PowerShell', python: 'Python', typescript: 'TypeScript', javascript: 'JavaScript', go: 'Go', csharp: 'C#', sql: 'SQL', kusto: 'KQL', dockerfile: 'Dockerfile', bicep: 'Bicep', xml: 'XML', markdown: 'Markdown', mermaid: 'Mermaid', math: 'Formula (TeX)' } as const;
const also: Record<string, string> = { terraform: 'hcl', tf: 'hcl', yml: 'yaml', sh: 'bash', shell: 'bash', ps1: 'powershell', pwsh: 'powershell', py: 'python', ts: 'typescript', js: 'javascript', cs: 'csharp', kql: 'kusto', docker: 'dockerfile', md: 'markdown', html: 'xml' };
const words: Record<string, string> = {
	hcl: 'resource data variable output module provider terraform locals moved import check for in if true false null dynamic each count depends_on lifecycle', json: 'true false null', yaml: 'true false null yes no', bash: 'if then else elif fi for in do done while case esac function return export local set echo cd exit',
	powershell: 'if else elseif foreach for while function param return try catch finally throw switch in', python: 'def class return if elif else for while in not and or import from as with try except finally raise None True False lambda yield async await pass', typescript: 'const let var function return if else for while of in import export from type interface class extends new async await try catch throw true false null undefined',
	go: 'func package import return if else for range type struct interface var const map chan go defer switch case nil true false', csharp: 'public private class static void return if else for foreach in var new using namespace async await string int bool true false null', sql: 'select from where join left right inner on group by order insert into values update set delete create table and or not null as limit',
	kusto: 'where project extend summarize by join on kind order sort take top let ago bin count union render and or not in', dockerfile: 'FROM RUN COPY ADD CMD ENTRYPOINT ENV ARG WORKDIR EXPOSE USER VOLUME LABEL AS', bicep: 'param var resource module output targetScope existing if for in true false null', mermaid: 'flowchart graph subgraph end sequenceDiagram classDiagram participant'
};
words.javascript = words.typescript;

export interface CodeToken { readonly from: number; readonly to: number; readonly type: 'comment' | 'string' | 'number' | 'word' }
export function codeTokens(text: string, language: string): CodeToken[] {
	const name = also[language] ?? language; if (!Object.hasOwn(codeLanguages, name) || !name || name === 'markdown') { return []; }
	const slash = /^(?:hcl|typescript|javascript|go|csharp|kusto|bicep)$/.test(name); const hash = /^(?:hcl|yaml|bash|powershell|python|dockerfile)$/.test(name);
	const known = new Set((words[name] ?? '').split(' ')); const loose = name === 'sql'; const out: CodeToken[] = [];
	const comment = [slash ? '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)' : '', hash ? '(?<![\\w$&])#[^\\n]*' : '', name === 'sql' ? '--[^\\n]*' : '', name === 'mermaid' ? '%%[^\\n]*' : '', name === 'xml' ? '<!--[\\s\\S]*?(?:-->|$)' : ''].filter(Boolean).join('|') || '(?!)';
	const find = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_][\\w-]*)`, 'g');
	for (const match of text.matchAll(find)) {
		const type = match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'number' : known.has(loose ? match[4].toLowerCase() : match[4]) ? 'word' : undefined;
		if (type) { out.push({ from: match.index, to: match.index + match[0].length, type }); }
	}
	return out;
}
