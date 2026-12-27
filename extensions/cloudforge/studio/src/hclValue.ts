/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
// What a Terraform expression comes to when it depends on nothing but variables with known values, so that the canvas
// can say how many machines `count = var.machines` makes and what each is called. It never guesses: an attribute of a
// resource, a local, a function that is not listed here or a part that cannot be read makes the whole value unknown.

import type { VariableDefinition, VariableValue } from './variables.ts';

export type HclValue = string | number | boolean | null | readonly HclValue[] | { readonly [name: string]: HclValue };

export interface HclScope {
	readonly variables?: readonly VariableDefinition[];
	/** `count`, `each` and the names a `for` introduces. */
	readonly names?: Readonly<Record<string, HclValue>>;
}

class Unknown extends Error { }
const unknown = (): never => { throw new Unknown(); };

/** Longer than this, or a list with more in it, is not worked out: it is not what somebody writes for a number of copies. */
const LONGEST = 4_000;
const MOST = 1_000;

const isMap = (value: HclValue): value is { readonly [name: string]: HclValue } => typeof value === 'object' && value !== null && !Array.isArray(value);
const asList = (value: HclValue): readonly HclValue[] => Array.isArray(value) ? value : unknown();
const asNumber = (value: HclValue): number => typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : unknown();
const asBool = (value: HclValue): boolean => typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : unknown();
const asText = (value: HclValue): string => typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : unknown();
const same = (a: HclValue, b: HclValue) => JSON.stringify(a) === JSON.stringify(b);
const distinct = (values: readonly HclValue[]) => values.filter((value, index) => values.findIndex(other => same(other, value)) === index);

/** `format("vm-%02d", 3)`: the verbs people use for names. */
function format(pattern: string, values: readonly HclValue[]): string {
	let next = 0;
	return pattern.replace(/%(?:%|(0?)(\d*)([dsv])|.)/g, (all, zero: string | undefined, width: string | undefined, verb: string | undefined) => {
		if (all === '%%') { return '%'; }
		if (!verb || next >= values.length) { return unknown(); }
		const text = verb === 'd' ? String(Math.trunc(asNumber(values[next++]))) : asText(values[next++]);
		return text.padStart(Number(width || 0), zero && verb === 'd' ? '0' : ' ');
	});
}

const FUNCTIONS: Readonly<Record<string, (...given: HclValue[]) => HclValue>> = {
	length: value => typeof value === 'string' || Array.isArray(value) ? value.length : isMap(value) ? Object.keys(value).length : unknown(),
	toset: value => distinct(asList(value)), tolist: asList, tomap: value => isMap(value) ? value : unknown(),
	tonumber: asNumber, tostring: asText, tobool: asBool,
	keys: value => isMap(value) ? Object.keys(value).sort() : unknown(),
	values: value => isMap(value) ? Object.keys(value).sort().map(name => value[name]) : unknown(),
	concat: (...lists) => lists.flatMap(asList), distinct: value => distinct(asList(value)),
	merge: (...maps) => Object.assign({}, ...maps.map(value => isMap(value) ? value : unknown())) as HclValue,
	compact: value => asList(value).filter(item => item !== '' && item !== null),
	range: (...given) => {
		const [from, to, step] = given.length === 1 ? [0, asNumber(given[0]), 1] : [asNumber(given[0]), asNumber(given[1]), given[2] === undefined ? 1 : asNumber(given[2])];
		const out: number[] = []; if (step <= 0) { return unknown(); }
		for (let at = from; at < to; at += step) { if (out.push(at) > MOST) { return unknown(); } }
		return out;
	},
	min: (...given) => Math.min(...given.map(asNumber)), max: (...given) => Math.max(...given.map(asNumber)),
	floor: value => Math.floor(asNumber(value)), ceil: value => Math.ceil(asNumber(value)), abs: value => Math.abs(asNumber(value)),
	lower: value => asText(value).toLowerCase(), upper: value => asText(value).toUpperCase(), trimspace: value => asText(value).trim(),
	replace: (value, from, to) => { const find = asText(from); return /^\/.*\/$/.test(find) ? unknown() : asText(value).split(find).join(asText(to)); },
	substr: (value, from, size) => { const text = asText(value); const at = asNumber(from); const start = at < 0 ? text.length + at : at; return asNumber(size) < 0 ? text.slice(start) : text.slice(start, start + asNumber(size)); },
	join: (by, list) => asList(list).map(asText).join(asText(by)), split: (by, value) => asText(value).split(asText(by)),
	element: (list, at) => { const items = asList(list); return items.length ? items[((asNumber(at) % items.length) + items.length) % items.length] : unknown(); },
	lookup: (map, name, other) => isMap(map) ? Object.hasOwn(map, asText(name)) ? map[asText(name)] : other ?? unknown() : unknown(),
	contains: (list, value) => asList(list).some(item => same(item, value)),
	zipmap: (names, list) => { const items = asList(list); return Object.fromEntries(asList(names).map((name, index) => [asText(name), items[index] ?? unknown()])); },
	format: (pattern, ...values) => format(asText(pattern), values),
};

const OPERATORS: readonly (readonly string[])[] = [['||'], ['&&'], ['==', '!='], ['<=', '>=', '<', '>'], ['+', '-'], ['*', '/', '%']];

class Reader {
	private at = 0;
	private readonly source: string;
	private readonly scope: HclScope;
	constructor(source: string, scope: HclScope) { this.source = source; this.scope = scope; }

	whole(): HclValue { const value = this.expression(); this.space(); return this.at < this.source.length ? unknown() : value; }

	private space() { while (/\s/.test(this.source[this.at] ?? '')) { this.at++; } }
	private take(text: string): boolean { this.space(); if (!this.source.startsWith(text, this.at)) { return false; } this.at += text.length; return true; }
	private need(text: string) { if (!this.take(text)) { unknown(); } }
	private word(): string | undefined { this.space(); const found = /^[A-Za-z_][\w-]*/.exec(this.source.slice(this.at, this.at + 200))?.[0]; if (found) { this.at += found.length; } return found; }

	/** The text of one part, up to a separator outside brackets and quotes, so that a part may be worked out later or never. */
	private skip(stops: readonly string[]): string {
		const from = this.at; let depth = 0;
		for (; this.at < this.source.length; this.at++) {
			const char = this.source[this.at];
			if (char === '"') { this.at = endOfText(this.source, this.at + 1); continue; }
			if (!depth && stops.some(stop => this.source.startsWith(stop, this.at))) { break; }
			if ('([{'.includes(char)) { depth++; } else if (')]}'.includes(char)) { if (!depth) { break; } depth--; }
		}
		return this.source.slice(from, this.at);
	}

	/** Only the branch of `a ? b : c` that is taken has to have a known value. */
	private expression(): HclValue {
		const test = this.operation(0);
		this.space(); if (this.source[this.at] !== '?') { return test; }
		this.at++; const yes = this.skip([':']); this.need(':'); const no = this.skip([',', '\n']);
		return read(asBool(test) ? yes : no, this.scope);
	}

	private operation(level: number): HclValue {
		if (level === OPERATORS.length) { return this.unary(); }
		let left = this.operation(level + 1);
		for (; ;) {
			this.space(); const operator = OPERATORS[level].find(item => this.source.startsWith(item, this.at)); if (!operator) { return left; }
			this.at += operator.length; const right = this.operation(level + 1);
			left = operator === '||' ? asBool(left) || asBool(right) : operator === '&&' ? asBool(left) && asBool(right) : operator === '==' ? same(left, right) : operator === '!=' ? !same(left, right)
				: operator === '<' ? asNumber(left) < asNumber(right) : operator === '>' ? asNumber(left) > asNumber(right) : operator === '<=' ? asNumber(left) <= asNumber(right) : operator === '>=' ? asNumber(left) >= asNumber(right)
					: operator === '+' ? asNumber(left) + asNumber(right) : operator === '-' ? asNumber(left) - asNumber(right) : operator === '*' ? asNumber(left) * asNumber(right)
						: asNumber(right) === 0 ? unknown() : operator === '/' ? asNumber(left) / asNumber(right) : asNumber(left) % asNumber(right);
		}
	}

	private unary(): HclValue {
		this.space(); const char = this.source[this.at];
		if (char === '!') { this.at++; return !asBool(this.unary()); }
		if (char === '-') { this.at++; return -asNumber(this.unary()); }
		return this.members(this.primary());
	}

	private members(value: HclValue): HclValue {
		for (; ;) {
			if (this.source[this.at] === '[') {
				this.at++; const index = this.expression(); this.need(']');
				if (Array.isArray(value)) { value = value[asNumber(index)] ?? unknown(); } else if (isMap(value) && Object.hasOwn(value, asText(index))) { value = value[asText(index)]; } else { return unknown(); }
			} else if (this.source[this.at] === '.') {
				this.at++; const name = this.word();
				if (name === undefined || !isMap(value) || !Object.hasOwn(value, name)) { return unknown(); }
				value = value[name];
			} else { return value; }
		}
	}

	private primary(): HclValue {
		this.space(); const char = this.source[this.at];
		if (char === '(') { this.at++; const value = this.expression(); this.need(')'); return value; }
		if (char === '"') { return this.text(); }
		if (char === '[') { this.at++; return this.list(); }
		if (char === '{') { this.at++; return this.map(); }
		const number = /^\d+(?:\.\d+)?/.exec(this.source.slice(this.at, this.at + 40))?.[0];
		if (number) { this.at += number.length; return Number(number); }
		const name = this.word(); if (!name) { return unknown(); }
		if (name === 'true' || name === 'false') { return name === 'true'; }
		if (name === 'null') { return null; }
		if (this.source[this.at] === '(') {
			this.at++; const run = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined; if (!run) { return unknown(); }
			const given: HclValue[] = []; while (!this.take(')')) { given.push(this.expression()); if (!this.take(',')) { this.need(')'); break; } }
			return run(...given);
		}
		if (name === 'var') {
			this.need('.'); const wanted = this.word(); const variable = this.scope.variables?.find(item => item.name === wanted);
			const value: VariableValue | undefined = variable && !variable.sensitive ? variable.value !== undefined ? variable.value : variable.defaultValue : undefined;
			return value === undefined ? unknown() : value as HclValue;
		}
		const names = this.scope.names; return names && Object.hasOwn(names, name) ? names[name] : unknown();
	}

	private text(): string {
		const end = endOfText(this.source, this.at + 1); const inside = this.source.slice(this.at + 1, end); this.at = end + 1;
		let out = '';
		for (let at = 0; at < inside.length; at++) {
			if (inside.startsWith('$${', at) || inside.startsWith('%%{', at)) { out += inside.slice(at + 1, at + 3); at += 2; }
			else if (inside.startsWith('%{', at)) { return unknown(); }
			else if (inside.startsWith('${', at)) { const close = endOfPart(inside, at + 2); out += asText(read(inside.slice(at + 2, close), this.scope)); at = close; }
			else if (inside[at] === '\\') { at++; out += inside[at] === 'n' ? '\n' : inside[at] === 't' ? '\t' : inside[at] ?? ''; }
			else { out += inside[at]; }
		}
		return out;
	}

	/** `for key, value in list :`, once its first word has been read. */
	private loop(): { readonly over: HclValue; readonly each: (key: HclValue, value: HclValue) => HclScope } {
		const first = this.word() ?? unknown(); const second = this.take(',') ? this.word() ?? unknown() : undefined;
		if (this.word() !== 'in') { unknown(); }
		const over = this.expression(); this.need(':');
		return { over, each: (key, value) => ({ ...this.scope, names: { ...this.scope.names, ...(second === undefined ? { [first]: value } : { [first]: key, [second]: value }) } }) };
	}
	private isLoop(): boolean { this.space(); if (!/^for\s/.test(this.source.slice(this.at, this.at + 4))) { return false; } this.at += 3; return true; }
	private entries(over: HclValue): readonly (readonly [HclValue, HclValue])[] { return Array.isArray(over) ? over.map((value, index) => [index, value] as const) : isMap(over) ? Object.keys(over).sort().map(name => [name, over[name]] as const) : unknown(); }

	private list(): HclValue {
		if (this.isLoop()) {
			const { over, each } = this.loop(); const body = this.skip([' if ']); const when = this.take('if ') ? this.skip([]) : undefined; this.need(']');
			return this.entries(over).filter(([key, value]) => when === undefined || asBool(read(when, each(key, value)))).map(([key, value]) => read(body, each(key, value)));
		}
		const out: HclValue[] = [];
		while (!this.take(']')) { out.push(this.expression()); if (out.length > MOST) { return unknown(); } if (!this.take(',')) { this.need(']'); break; } }
		return out;
	}

	private map(): HclValue {
		if (this.isLoop()) {
			const { over, each } = this.loop(); const name = this.skip(['=>']); this.need('=>'); const body = this.skip([' if ']); const when = this.take('if ') ? this.skip([]) : undefined; this.need('}');
			return Object.fromEntries(this.entries(over).filter(([key, value]) => when === undefined || asBool(read(when, each(key, value)))).map(([key, value]) => [asText(read(name, each(key, value))), read(body, each(key, value))]));
		}
		const out: Record<string, HclValue> = {};
		while (!this.take('}')) {
			this.space(); const char = this.source[this.at];
			const name = char === '"' ? this.text() : char === '(' ? asText(this.primary()) : this.word() ?? asText(this.primary());
			if (!this.take('=') && !this.take(':')) { return unknown(); }
			out[name] = this.expression(); this.take(',');
		}
		return out;
	}
}

/** Where a quoted text ends, given the place after its first quote. */
function endOfText(source: string, from: number): number {
	for (let at = from; at < source.length; at++) {
		if (source[at] === '\\') { at++; }
		else if (source.startsWith('$${', at)) { at += 2; }
		else if (source.startsWith('${', at)) { at = endOfPart(source, at + 2); }
		else if (source[at] === '"') { return at; }
	}
	return unknown();
}
/** Where `${…}` ends, given the place after its bracket. */
function endOfPart(source: string, from: number): number {
	let depth = 0;
	for (let at = from; at < source.length; at++) {
		if (source[at] === '"') { at = endOfText(source, at + 1); }
		else if (source[at] === '{') { depth++; }
		else if (source[at] === '}') { if (!depth) { return at; } depth--; }
	}
	return unknown();
}

function read(source: string, scope: HclScope): HclValue { return source.length > LONGEST ? unknown() : new Reader(source, scope).whole(); }

/** The value of an expression, or undefined when it is only known after a plan. */
export function hclValue(source: string, scope: HclScope = {}): HclValue | undefined {
	try { return read(source, scope); } catch (error) { if (error instanceof Unknown || error instanceof RangeError) { return undefined; } throw error; }
}
