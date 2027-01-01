import { tokenize } from './cloudlab-core/hcl.ts';

export interface SubnetRow {
	nicKey: string; ipKey: string; nic: string; ip: string; value: string; reference?: string;
	span?: readonly [number, number];
	update: (value: string, reference?: string) => string;
}

const direct = /^(?:var\.[A-Za-z_][\w-]*|(?:data\.)?azurerm_subnet\.[A-Za-z_][\w-]*\.id)$/;
type Span = { start: number; end: number };

/** Read statically keyed objects only. Token offsets let us splice one leaf without
 * serialising other expressions, comments, or sibling configurations. */
export function networkExpression(raw: string): SubnetRow[] {
	if (raw.length > 32768 || !raw.startsWith('=') || raw.includes('<redacted>')) { return []; }
	try {
		const tokens = tokenize(raw.slice(1));
		let startToken = 0;
		let endToken = tokens.length - 1;
		// Only a final static map wins unconditionally in merge(base, overrides).
		if (tokens[0]?.v === 'merge' || tokens[0]?.v === 'tomap') {
			if (tokens[1]?.v !== '(' || tokens[endToken - 1]?.v !== ')') { return []; }
			startToken = 2;
			endToken--;
			if (tokens[0].v === 'merge') {
				if (!['var', 'local'].includes(tokens[2]?.v) || tokens[3]?.v !== '.' ||
					tokens[4]?.t !== 'id' || tokens[5]?.v !== ',') { return []; }
				startToken = 6;
			}
		}
		function members(range: Span) {
			const result = new Map<string, Span>();
			let i = range.start;
			while (i < range.end && tokens[i]?.t === 'nl') { i++; }
			if (tokens[i++]?.v !== '{') { throw Error(); }
			while (i < range.end) {
				while (i < range.end && tokens[i]?.t === 'nl') { i++; }
				const key = tokens[i++];
				if (key.v === '}') {
					while (i < range.end && tokens[i]?.t === 'nl') { i++; }
					if (i !== range.end) { throw Error(); }
					return result;
				}
				const name = key.t === 'id' ? key.v : key.t === 'str' && !key.raw && /^"[\w-]+"$/.test(key.v) ? key.v.slice(1, -1) : '';
				if (!name || result.has(name) || !['=', ':'].includes(tokens[i++].v)) { throw Error(); }
				const start = i;
				const stack: string[] = [];
				for (; i < range.end; i++) {
					const t = tokens[i];
					if (!stack.length && (t.t === 'nl' || t.v === ',' || t.v === '}')) { break; }
					if (t.t === 'heredoc' || t.e > raw.length - 1) { throw Error(); }
					if (t.t !== 'p') { continue; }
					const open = ['{', '[', '('].indexOf(t.v);
					if (open >= 0) { stack.push(['}', ']', ')'][open]); }
					else if (['}', ']', ')'].includes(t.v) && stack.pop() !== t.v) { throw Error(); }
				}
				if (start === i || stack.length) { throw Error(); }
				result.set(name, { start, end: i });
				if (tokens[i]?.v === ',') { i++; }
			}
			throw Error();
		}
		const rows: SubnetRow[] = [];
		for (const [nicKey, nic] of members({ start: startToken, end: endToken })) {
			const configs = members(nic).get('ip_configurations');
			if (!configs) { continue; }
			for (const [ipKey, ip] of members(configs)) {
				const leaf = members(ip).get('private_ip_subnet_resource_id');
				if (!leaf) { continue; }
				const start = tokens[leaf.start].s + 1;
				const end = tokens[leaf.end - 1].e + 1;
				const original = raw.slice(start, end);
				const reference = direct.test(original) ? original : undefined;
				if (!reference && !/^"[^"\\$%]*"$/.test(original)) { continue; }
				rows.push({
					nicKey, ipKey, span: [start, end], nic: nicKey, ip: ipKey, value: reference ? '' : original.slice(1, -1), reference,
					update(value, ref) {
						if (ref !== undefined && !direct.test(ref)) { return raw; }
						const replacement = ref ?? JSON.stringify(value).replace(/[$%]\{/g, match => match[0] + match);
						return raw.slice(0, start) + replacement + raw.slice(end);
					},
				});
			}
		}
		return rows;
	} catch { return []; }
}

export function wholeNetworkVariable(raw: string) {
	return /^=\s*var\.([A-Za-z_][\w-]*)\s*$/.exec(raw)?.[1] ??
		/^=\s*tomap\(\s*var\.([A-Za-z_][\w-]*)\s*\)\s*$/.exec(raw)?.[1];
}

/** Apply from right to left so earlier token positions remain valid. */
export function renameNetworkReference(raw: string, from: string, to: string) {
	if (!raw.startsWith('=') || !direct.test(to) || !raw.includes(from)) { return raw; }
	if (from.startsWith('var.') && wholeNetworkVariable(raw) === from.slice(4)) { return raw.replace(from, to); }
	if (from.startsWith('var.') &&
		/^=merge\(\s*(var\.[\w-]+)\s*,/.exec(raw)?.[1] === from && networkExpression(raw).length) {
		raw = raw.replace(from, to);
	}
	let next = raw;
	for (const row of networkExpression(raw).reverse()) {
		if (row.reference === from && row.span) {
			next = next.slice(0, row.span[0]) + to + next.slice(row.span[1]);
		}
	}
	return next;
}
