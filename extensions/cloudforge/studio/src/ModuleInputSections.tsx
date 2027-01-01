import { useState, type ReactNode } from 'react';

type Input = { name: string; required?: boolean; description?: string };

export function ModuleInputSections<T extends Input>({ fields, render }: {
	fields: readonly T[]; render: (field: T) => ReactNode;
}) {
	const [query, setQuery] = useState('');
	const [expanded, setExpanded] = useState(false);
	// Keep incomplete edits and pending shared-input approvals mounted across searches.
	const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
	const needle = query.trim().toLowerCase().replaceAll('_', ' ');
	const matches = (field: T) => (field.name + ' ' + (field.description ?? '')).toLowerCase().replaceAll('_', ' ').includes(needle);
	const required = fields.filter(field => field.required);
	const optional = fields.filter(field => !field.required);
	// Avoid building hundreds of pickers on every live edit before a large section is used.
	const large = optional.length > 20;
	function section(title: string, entries: T[], open: boolean, defer = false) {
		if (!entries.length) { return null; }
		const count = entries.filter(matches).length;
		return <details className="form-section" open={open || !!needle} hidden={!count}
			onToggle={event => { if (defer && event.currentTarget.open && !needle) { setExpanded(true); } }}>
			<summary>{title}<span className="schema-type">{count}</span></summary>
			<div className="form-section-body">
				{entries.map(field => {
					const visible = matches(field);
					if (defer && !visited.has(field.name) && (!needle || !visible)) { return null; }
					return <div key={field.name} hidden={!visible} onFocusCapture={defer && !visited.has(field.name)
						? () => setVisited(previous => new Set(previous).add(field.name)) : undefined}>
						{render(field)}
					</div>;
				})}
			</div>
		</details>;
	}
	if (!fields.length) { return <p className="field-help">This module exposes no inputs.</p>; }
	return <>
		<div className="form-section-body">
			<label>Find an input<input type="search" value={query} onChange={event => setQuery(event.target.value)}/></label>
			{!fields.some(matches) && <p className="field-help" role="status">No matching inputs. Try a name or a word from the help text.</p>}
		</div>
		{section('Required inputs', required, true)}
		{section('Optional inputs', optional, !required.length && !large, large && !expanded)}
	</>;
}
