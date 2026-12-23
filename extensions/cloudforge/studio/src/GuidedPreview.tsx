/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Background, BaseEdge, Controls, getBezierPath, ReactFlow, type Edge, type EdgeProps, type Node } from '@xyflow/react';
import { floatingAnchors } from './connectionGeometry.ts';
import { guidedProjection } from './guidedProjection.ts';
import type { Architecture } from './model.ts';

export interface Preview {
	workspaceId: string;
	architectureId: string;
	sourceRevision: string;
	title: string;
	nodes: { address: string; change: string; why: string; tradeoff: string; dependsOn: string[] }[];
}

const CHANGE: Record<string, string> = { Added: '#2b8a3e', 'Updated file': '#b7791f', Removed: '#d65757' };

// Keep proposed nodes outside the canvas reducer and autosave path.
function projection(preview: Preview, current: Architecture): { nodes: Node[]; edges: Edge[] } {
	const { boxes, lines } = guidedProjection(preview.nodes, current);
	const change = new Map(preview.nodes.map((n) => [n.address, n.change]));
	return {
		nodes: boxes.map((box) => ({
			id: box.address,
			position: { x: box.x, y: box.y },
			// Lines run over boxes and under cards.
			zIndex: box.container ? box.depth : 40,
			className: box.container ? 'guided-box' : 'guided-card',
			style: { width: box.width, height: box.height, '--change': CHANGE[change.get(box.address) ?? ''] ?? '#7d8590' } as CSSProperties,
			data: {
				label: (
					<span title={box.address}>
						<strong>{box.name}</strong>
						<small>{box.type.replace(/^[a-z]+_/, '').replaceAll('_', ' ')}</small>
						<em>{change.get(box.address)}</em>
					</span>
				)
			}
		})),
		edges: lines.map(({ source, target }) => {
			const ends = floatingAnchors(boxes.find((box) => box.address === source)!, boxes.find((box) => box.address === target)!);
			return { id: source + '>' + target, source, target, type: 'proposed', zIndex: 20, data: { path: getBezierPath(ends)[0] } };
		})
	};
}

// Nothing can be dragged here, so a line's path is known when it is made.
const edgeTypes = { proposed: ({ id, data, style }: EdgeProps<Edge<{ path: string }>>) => <BaseEdge id={id} path={data!.path} style={style} /> };

export function GuidedPreview({
	preview,
	current,
	theme,
	close,
	dirty
}: {
	preview: Preview;
	/** What is on the canvas, which keeps its place. */
	current: Architecture;
	theme: 'dark' | 'light';
	close: () => void;
	dirty: boolean;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const [visible, setVisible] = useState(false);
	const [selected, select] = useState(preview.nodes[0]?.address);
	const graph = useMemo(() => projection(preview, current), [preview, current]);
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
						nodes={graph.nodes}
						edges={graph.edges.map((edge) => ({ ...edge, style: { stroke: '#9874ed', strokeWidth: 1.5, opacity: edge.source === node?.address || edge.target === node?.address ? 1 : 0.45 } }))}
						edgeTypes={edgeTypes}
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
