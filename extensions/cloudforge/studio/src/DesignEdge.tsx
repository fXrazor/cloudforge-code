import { withJumps } from './lineJumps.ts';
import { memo, type CSSProperties } from 'react';
import { BaseEdge, useInternalNode, type Edge, type EdgeProps, type InternalNode } from '@xyflow/react';
import type { DesignConnection } from './model.ts';
import { connectionDash, connectionPath, floatingAnchors, type ElementBox } from './connectionGeometry.ts';
import type { InfrastructureRelationship } from './infrastructureRelationships.ts';

export type DesignEdgeType = Edge<{
	connection: DesignConnection; showLabel: boolean; dependency?: boolean; category?: InfrastructureRelationship['category'];
	/** Leave from the side facing the other element (Terraform dependencies and other port-less links). */
	floating?: boolean;
	/** Draw as marching dots: the dependency belongs to the selected resource. */
	flowing?: boolean;
	/** Where the line hops over others. */
	jumps?: readonly { readonly x: number; readonly y: number }[];
}, 'design'>;

function nodeBox(node: InternalNode | undefined): ElementBox | undefined {
	if (!node?.measured?.width || !node.measured.height) { return undefined; }
	const { x, y } = node.internals.positionAbsolute;
	return { x, y, width: node.measured.width, height: node.measured.height };
}

export const DesignEdge = memo(function DesignEdge(props: EdgeProps<DesignEdgeType>) {
	const connection = props.data!.connection;
	const sourceBox = nodeBox(useInternalNode(props.source));
	const targetBox = nodeBox(useInternalNode(props.target));
	const floating = props.data?.floating && sourceBox && targetBox ? floatingAnchors(sourceBox, targetBox) : undefined;
	const [route, labelX, labelY] = floating
		? connectionPath(connection, floating.sourceX, floating.sourceY, floating.targetX, floating.targetY, { source: floating.sourcePosition, target: floating.targetPosition })
		: connectionPath(connection, props.sourceX, props.sourceY, props.targetX, props.targetY);
	const path = withJumps(route, props.data?.jumps);
	const dependency = props.data?.dependency;
	// A Terraform dependency nobody has selected is a thin, light, solid line unless its style was chosen.
	const quiet = dependency && !props.data?.flowing && !props.selected;
	const dash = props.data?.flowing ? '2 7' : props.data?.category === 'attachment' ? '6 5' : props.data?.category === 'ownership' ? undefined : dependency ? (connection.pattern === 'dotted' ? '2 6' : connection.pattern ? connectionDash(connection) : undefined) : connectionDash(connection);
	return <BaseEdge id={props.id} path={path} markerStart={props.markerStart} markerEnd={props.markerEnd} interactionWidth={24}
		style={{ '--line-width': (connection.width ?? (props.data?.flowing ? 2 : quiet ? 1 : 1.5)) + 'px', stroke: connection.stroke ?? (quiet ? 'var(--dependency-quiet)' : dependency ? 'var(--dependency)' : 'var(--text)'), strokeWidth: connection.width ?? (props.data?.flowing ? 2 : quiet ? 1 : 1.5), strokeDasharray: dash, strokeLinecap: 'round' } as CSSProperties}
		label={props.data!.showLabel || props.selected ? connection.label : undefined} labelX={labelX} labelY={labelY + (connection.labelPosition === 'above' ? -18 : connection.labelPosition === 'below' ? 18 : 0)} labelStyle={{ fill: connection.labelColor ?? 'var(--text)', fontSize: connection.labelFontSize ?? 11 }} labelBgStyle={{ fill: 'var(--panel-solid)' }} labelBgPadding={[6, 3]} labelBgBorderRadius={4}/>;
});
