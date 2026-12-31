import { tokenize } from './cloudlab-core/hcl.ts';

export interface SubnetRow {
	nicKey: string; ipKey: string; nic: string; ip: string; value: string; reference?: string;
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
		for (const [nicKey, nic] of members({ start: 0, end: tokens.length - 1 })) {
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
					nicKey, ipKey, nic: nicKey, ip: ipKey, value: reference ? '' : original.slice(1, -1), reference,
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
