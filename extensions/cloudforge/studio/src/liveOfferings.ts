/** Rows and columns for a live offering list (sizes, SKUs, versions, zones…) shown by LiveOfferingPicker. */
export interface OfferingColumn {
	readonly key: string;
	readonly label: string;
	/** Right-aligned and sorted by its numeric value. */
	readonly numeric?: boolean;
	/** Left out of the one-line dropdown text. */
	readonly hideInSummary?: boolean;
}
export interface OfferingRow {
	/** The value written to the field. */
	readonly value: string;
	readonly cells: Readonly<Record<string, string | number | undefined>>;
	/** Numbers to sort by when a cell's text is not one (for example a price label). */
	readonly sort?: Readonly<Record<string, number | undefined>>;
	readonly badges?: readonly string[];
	readonly restricted?: boolean;
	/** Tooltip on the restricted badge. */
	readonly title?: string;
}
export interface OfferingSort { readonly key: string; readonly direction: 'asc' | 'desc'; }

const numberOf = (row: OfferingRow, key: string): number | undefined => {
	const explicit = row.sort?.[key];
	if (explicit !== undefined) { return explicit; }
	const cell = row.cells[key];
	if (typeof cell === 'number') { return cell; }
	const match = typeof cell === 'string' ? /-?\d+(?:\.\d+)?/.exec(cell.replace(/,/g, '')) : null;
	return match ? Number(match[0]) : undefined;
};

/** Filter by every word of `query` across the value and cells, hide restricted rows if asked, then sort. Rows without a value for the sort key stay last. */
export function offeringRows(rows: readonly OfferingRow[], columns: readonly OfferingColumn[], options: { query?: string; hideRestricted?: boolean; sort?: OfferingSort }): OfferingRow[] {
	const words = (options.query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
	const filtered = rows.filter(row => !(options.hideRestricted && row.restricted) && (!words.length || words.every(word => [row.value, ...Object.values(row.cells), ...(row.badges ?? [])].join(' ').toLowerCase().includes(word))));
	const sort = options.sort;
	if (!sort) { return filtered; }
	const column = columns.find(item => item.key === sort.key);
	const sign = sort.direction === 'asc' ? 1 : -1;
	return filtered.map((row, index) => ({ row, index })).sort((a, b) => {
		if (column?.numeric) {
			const x = numberOf(a.row, sort.key), y = numberOf(b.row, sort.key);
			if (x === undefined || y === undefined) { return x === y ? a.index - b.index : x === undefined ? 1 : -1; }
			return (x - y) * sign || a.index - b.index;
		}
		const x = String(a.row.cells[sort.key] ?? ''), y = String(b.row.cells[sort.key] ?? '');
		if (!x || !y) { return x === y ? a.index - b.index : !x ? 1 : -1; }
		return x.localeCompare(y, undefined, { numeric: true }) * sign || a.index - b.index;
	}).map(item => item.row);
}
