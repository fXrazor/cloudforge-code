/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState } from 'react';
import { Background, Controls, ReactFlow, type Node, type Edge } from '@xyflow/react';

export interface Preview {
	workspaceId: string;
	architectureId: string;
	sourceRevision: string;
	title: string;
	nodes: { address: string; change: string; why: string; tradeoff: string; dependsOn: string[] }[];
}

// Keep proposed nodes outside the canvas reducer and autosave path.
function projection(preview: Preview): { nodes: Node[]; edges: Edge[] } {
	const ids = new Set(preview.nodes.map((n) => n.address));
	const levels = new Map<string, number>();
	const rows = new Map<number, number>();
	const edges: Edge[] = [];
	for (let level = 0; level < preview.nodes.length; level++) {
		const ready = preview.nodes.filter((n) => !levels.has(n.address) && n.dependsOn.every((d) => !ids.has(d) || levels.has(d)));
		if (!ready.length) {
			break;
		}
		for (const n of ready) {
			levels.set(n.address, level);
		}
	}
	const nodes = preview.nodes.map((n) => {
		const level = levels.get(n.address) ?? 0;
		const row = rows.get(level) ?? 0;
		rows.set(level, row + 1);
		for (const dependency of new Set(n.dependsOn)) {
			if (ids.has(dependency)) {
				edges.push({
					id: dependency + '>' + n.address,
					source: dependency,
					target: n.address,
					style: { stroke: '#9874ed', strokeWidth: 2 }
				});
			}
		}
		return {
			id: n.address,
			position: { x: row * 294, y: level * 162 },
			data: {
				label: (
					<>
						<small>{n.change}</small>
						<br />
						<strong>{n.address}</strong>
					</>
				)
			},
			style: {
				width: 248,
				padding: 16,
				overflowWrap: 'anywhere' as const,
				borderRadius: 9,
				borderColor: n.change === 'Removed' ? '#d65757' : '#9673da'
			}
		};
	});
	return { nodes, edges };
}

export function GuidedPreview({
	preview,
	theme,
	close,
	dirty
}: {
	preview: Preview;
	theme: 'dark' | 'light';
	close: () => void;
	dirty: boolean;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const [visible, setVisible] = useState(false);
	const [selected, select] = useState(preview.nodes[0]?.address);
	const graph = useMemo(() => projection(preview), [preview]);
	const node = preview.nodes.find((n) => n.address === selected) ?? preview.nodes[0];
	useEffect(() => {
		const dialog = ref.current!;
		dialog.showModal();
		// Mount the graph only once its dialog has real dimensions for fitView.
		setVisible(true);
		return () => dialog.close();
	}, []);
	return (
		<dialog
			ref={ref}
			aria-label="Proposed architecture"
			onCancel={close}
			onKeyDown={(e) => e.stopPropagation()}
			style={{
				width: '96%',
				height: '94%',
				maxWidth: 'none',
				margin: 'auto',
				border: '1px solid #8974af',
				borderRadius: 10,
				padding: 0,
				colorScheme: theme
			}}
		>
			<div style={{ display: 'grid', height: '100%', gridTemplateRows: 'auto minmax(0, 1fr) auto' }}>
				<div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12 }}>
					<strong style={{ flex: 1 }}>Proposed · {preview.title}</strong>
					<button type="button" className="quiet-button" onClick={close}>
						Return to canvas
					</button>
				</div>
				{visible && (
					<ReactFlow
						{...graph}
						className={theme}
						fitView
						fitViewOptions={{ maxZoom: 1.35 }}
						nodesDraggable={false}
						nodesConnectable={false}
						deleteKeyCode={null}
						onNodeClick={(_, n) => select(n.id)}
					>
						<Background gap={24} />
						<Controls showInteractive={false} />
					</ReactFlow>
				)}
				<div style={{ padding: 16, overflowWrap: 'anywhere', maxHeight: '32vh', overflow: 'auto' }} aria-live="polite">
					{dirty && <p>Based on saved files. Unsaved changes are excluded.</p>}
					<select
						aria-label="Explain a resource"
						value={node?.address}
						onChange={(e) => select(e.target.value)}
						style={{ maxWidth: '100%' }}
					>
						{preview.nodes.map((n) => (
							<option key={n.address} value={n.address}>
								{n.change} · {n.address}
							</option>
						))}
					</select>
					{node && (
						<>
							<p>
								{node.why} {node.tradeoff}
							</p>
							{node.dependsOn.length > 0 && <p>Depends on {node.dependsOn.join(', ')}</p>}
						</>
					)}
				</div>
			</div>
		</dialog>
	);
}
