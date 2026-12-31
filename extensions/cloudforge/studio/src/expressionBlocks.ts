import { isSensitiveProperty, type VariableDefinition } from './variables.ts';
import { parseStructuredExpression } from './structuredExpression.ts';

export const recipes = {
	prefix: ['Add a prefix', 'Start with a shared value and add your own ending.'],
	suffix: ['Add a suffix', 'Start with your own text and end with a shared value.'],
	lower: ['Lowercase', 'Change capital letters to lowercase.'],
	upper: ['Uppercase', 'Change lowercase letters to capitals.'],
	trimspace: ['Trim spaces', 'Remove spaces from both ends of a value.'],
	choice: ['Choose between two names', 'Use one text value for yes and another for no.'],
} as const;
export type Block = { kind: keyof typeof recipes; variable: string; text: string; otherwise: string };

export function readBlock(raw: string): Block | undefined {
	const parsed = parseStructuredExpression(raw);
	if (parsed.kind === 'stringTemplate' && parsed.segments.length === 2) {
		const [a, b] = parsed.segments;
		if (a.kind === 'var' && b.kind === 'text') { return { kind: 'prefix', variable: a.name, text: b.value, otherwise: '' }; }
		if (a.kind === 'text' && b.kind === 'var') { return { kind: 'suffix', variable: b.name, text: a.value, otherwise: '' }; }
	}
	const fn = /^(lower|upper|trimspace)\(var\.([A-Za-z_][\w-]*)\)$/.exec(raw);
	if (fn) { return { kind: fn[1] as Block['kind'], variable: fn[2], text: '', otherwise: '' }; }
	const choice = /^var\.([A-Za-z_][\w-]*) \? "([^"\\$%\n]*)" : "([^"\\$%\n]*)"$/.exec(raw);
	if (choice) { return { kind: 'choice', variable: choice[1], text: choice[2], otherwise: choice[3] }; }
	return undefined;
}

export function eligible(variable: VariableDefinition, kind: Block['kind']) {
	return !isSensitiveProperty(variable.name, variable.sensitive) && !variable.ephemeral && variable.type === (kind === 'choice' ? 'bool' : 'string') &&
		/^[A-Za-z_][\w-]*$/.test(variable.name);
}

export function buildBlock(block: Block, variables: readonly VariableDefinition[]) {
	const { kind, text, otherwise } = block;
	const input = variables.find(v => v.name === block.variable && eligible(v, kind));
	if (!input) { return { error: 'Choose a project variable first.' }; }
	const ref = 'var.' + input.name;
	const value = input.value !== undefined ? input.value : input.defaultValue;
	if (kind === 'choice' || kind === 'prefix' || kind === 'suffix') {
		if ([text, ...(kind === 'choice' ? [otherwise] : [])].some(s => !s.trim() || /["\\$%\x00-\x1f]/.test(s))) {
			return { error: 'Enter plain text without quotes, backslashes, $ or %.' };
		}
		if (kind === 'choice') {
			return { expression: ref + ' ? "' + text + '" : "' + otherwise + '"', preview: typeof value === 'boolean' ? (value ? text : otherwise) : undefined };
		}
		const join = (s: string) => kind === 'prefix' ? s + text : text + s;
		return { expression: '"' + join('${' + ref + '}') + '"', preview: typeof value === 'string' ? join(value) : undefined };
	}
	const preview = typeof value !== 'string' || /[^\x20-\x7e]/.test(value) ? undefined :
		kind === 'upper' ? value.toUpperCase() : kind === 'lower' ? value.toLowerCase() : value.trim();
	return { expression: kind + '(' + ref + ')', preview };
}
