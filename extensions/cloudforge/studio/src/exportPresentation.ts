import { withPlainTables } from './schema.ts';
import { resourceGraphic } from './resourceGraphic.ts';
import { isOpenShape, shapeDefaults, shapeDefinition, shapeTextColor, shapeStrokeDash } from './shapes.ts';
import { inkDefaults } from './ink.ts';
import { rotatedCorners } from './rotation.ts';
import { connectionPath, connectionDash, connectionPathBounds } from './connectionGeometry.ts';
import { connectionEnds } from './designConnections.ts';
import type { Architecture, BoardItem } from './model.ts';
import { headFit, headScale, lineHead, trimPath } from './arrowHeads.ts';
import { mindBorder, mindBranches, mindCorner, withoutHiddenNodes } from './mindMap.ts';
import { sceneOrder } from './canvasOperations.ts';
import { frameScopeIcon } from './frameScope.ts';
import { withCardText } from './elementDocs.ts';
import { drawingIcon, iconUrl } from './ownShapes.ts';
import { laneBoxes, laneTitleSize } from './swimlanes.ts';
import { lineCrossings, withJumps } from './lineJumps.ts';
import { fontStack } from './fonts.ts';
import { copiesReach, copiesView } from './copies.ts';
import { containerIconSize, resourceIconSize } from './resourceGeometry.ts';
import { resourceDefinition } from './fixture.ts';
import { isIconContainer, isResourceContainer, resourceDimensions } from './resourceHierarchy.ts';
import { NOTE_TAG_FONT, NOTE_TAG_TEXT, chipText, noteTagLayout } from './noteTags.ts';
import { DRAWING_LINE_HEIGHT, captionsBelow, drawingTextAlign, drawingTextBox, drawingVerticalAlign, resolveDrawingTypography } from './drawingTextFit.ts';
import { resourceTitle } from './resourceNaming.ts';

/** Lines without a chosen colour are black in exports, which always have a light background. */
export const LINE_INK = '#1d2233';

const escape = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);

/** Portable SVG text with explicit line positions; no HTML foreignObject dependency. */
function drawingMarkup(item: BoardItem, scopeIcon?: string): string {
	const { x, y } = item.positions.visual;
	if (item.kind === 'icon') {
		// `scopeIcon` carries the library icon's data URL for icon drawings.
		const fontSize = item.fontSize ?? 12;
		const caption = item.text ? `<text x="${item.width / 2}" y="${item.height + fontSize + 6}" text-anchor="middle" fill="${escape(item.textColor ?? '#203049')}" font-size="${fontSize}" font-weight="${item.bold ? 700 : 400}" font-style="${item.italic ? 'italic' : 'normal'}">${escape(item.text)}</text>` : '';
		return `<g data-element="${escape(item.id)}" aria-label="${escape(item.text || 'Icon')}" transform="translate(${x},${y})${item.rotation ? ` rotate(${item.rotation} ${item.width / 2} ${item.height / 2})` : ''}" opacity="${item.opacity ?? 1}">${scopeIcon ? `<image href="${scopeIcon}" width="${item.width}" height="${item.height}" preserveAspectRatio="xMidYMid meet"/>` : ''}${caption}</g>`;
	}
	if (item.kind === 'ink') {
		// Path data is built by ink.ts; only path commands and numbers are allowed through.
		const path = /^[MLQCl0-9 .\-]*$/.test(item.path ?? '') ? item.path ?? '' : '';
		const width = item.strokeWidth ?? inkDefaults.strokeWidth; const inkDash = shapeStrokeDash(item.strokeStyle ?? 'solid', width);
		return `<g data-element="${escape(item.id)}" aria-label="Freehand drawing" transform="translate(${x},${y})${item.rotation ? ` rotate(${item.rotation} ${item.width / 2} ${item.height / 2})` : ''}" opacity="${item.opacity ?? 1}"><svg width="${item.width}" height="${item.height}" viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible"><path d="${path}" fill="none" stroke="${escape(item.strokeColor ?? LINE_INK)}" stroke-width="${width}" ${inkDash ? `stroke-dasharray="${inkDash}"` : ''} stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg></g>`;
	}
	const fill = item.fill ?? (item.kind === 'note' ? '#fff0b5' : item.kind === 'shape' ? shapeDefaults(item.shape, LINE_INK).fill : item.mind?.shape ? '#ffffff' : 'transparent');
	const { fontSize, lines: fitted } = resolveDrawingTypography(item);
	// The "Double-click to add text" hint belongs to the canvas, never to an export.
	const lines = item.text ? fitted : [''];
	const { insetTop, insetRight, insetBottom, insetLeft, width: boxWidth, height: boxHeight } = drawingTextBox(item);
	const alignment = drawingTextAlign(item);
	const vertical = drawingVerticalAlign(item);
	const lineHeight = fontSize * DRAWING_LINE_HEIGHT; const blockHeight = lines.length * lineHeight;
	const textX = alignment === 'center' ? insetLeft + boxWidth / 2 : alignment === 'right' ? item.width - insetRight : insetLeft;
	const textY = item.kind === 'frame' ? -12 : (vertical === 'middle' ? insetTop + (boxHeight - blockHeight) / 2 : vertical === 'bottom' ? item.height - insetBottom - blockHeight : insetTop) + fontSize;
	const family = fontStack(item.fontFamily);
	const colour = item.textColor ?? (item.kind === 'text' || item.kind === 'frame' || (item.kind === 'shape' && (isOpenShape(item.shape) || captionsBelow(item.shape))) ? '#203049' : shapeTextColor(fill));
	const border = escape(item.strokeColor ?? (item.kind === 'shape' ? shapeDefaults(item.shape, LINE_INK).stroke : item.mind ? LINE_INK : '#b8c6dc'));
	const plain = item.kind === 'frame' && item.containerStyle === 'icon';
	const strokeWidth = item.strokeWidth ?? (item.mind ? mindBorder(item) : item.kind === 'shape' ? 1.5 : 1);
	const dash = shapeStrokeDash(item.strokeStyle ?? (item.kind === 'frame' ? 'dashed' : 'solid'), strokeWidth);
	const geometry = item.kind === 'shape' ? `<svg width="${item.width}" height="${item.height}" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${shapeDefinition(item.shape).path}" fill="${escape(fill)}" stroke="${border}" stroke-width="${strokeWidth}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>` : `<rect width="${item.width}" height="${item.height}" rx="${item.kind === 'frame' ? 8 : mindCorner(item)}" fill="${plain ? 'none' : escape(fill)}" stroke="${(item.kind === 'text' && !item.mind?.shape) || plain ? 'none' : border}" stroke-width="${strokeWidth}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
	const clipId = item.kind === 'note' || item.kind === 'shape' ? 'clip-' + escape(item.id.replace(/[^a-zA-Z0-9_-]/g, '_')) : '';
	const clipDef = clipId ? `<defs><clipPath id="${clipId}"><rect x="${insetLeft}" y="${insetTop}" width="${boxWidth}" height="${boxHeight}"/></clipPath></defs>` : '';
	const textEl = `<text x="${textX}" y="${textY}" text-anchor="${alignment === 'center' ? 'middle' : alignment === 'right' ? 'end' : 'start'}" fill="${escape(colour)}" font-family="${family}" font-size="${fontSize}" font-weight="${item.bold ? 700 : 400}" font-style="${item.italic ? 'italic' : 'normal'}" text-decoration="${item.underline ? 'underline' : 'none'}"${clipId ? ` clip-path="url(#${clipId})"` : ''}>${lines.map((line, index) => `<tspan x="${textX}" dy="${index ? lineHeight : 0}">${escape(line)}</tspan>`).join('')}</text>`;
	const scope = scopeIcon ? `<image href="${scopeIcon}" x="0" y="${textY - fontSize - 4}" width="20" height="20"/>` : '';
	const tags = noteTagLayout(item).chips.map(chip => `<rect x="${chip.x}" y="${chip.y}" width="${chip.width}" height="${chip.height}" rx="4" fill="${escape(chip.color ?? '#ffffff')}"/><text x="${chip.x + 7}" y="${chip.y + 13}" fill="${NOTE_TAG_TEXT}" font-size="${NOTE_TAG_FONT}">${escape(chipText(chip))}</text>`).join('');
	const lanes = (item.containerStyle === 'icon' ? [] : laneBoxes(item)).map(lane => { const rows = item.lanes!.direction === 'rows'; const cx = rows ? lane.x + laneTitleSize / 2 : lane.x + lane.width / 2; const cy = rows ? lane.y + lane.height / 2 : lane.y + laneTitleSize / 2; return `<rect x="${lane.x}" y="${lane.y}" width="${lane.width}" height="${lane.height}" fill="none" stroke="${border}"/><rect x="${lane.x}" y="${lane.y}" width="${rows ? laneTitleSize : lane.width}" height="${rows ? lane.height : laneTitleSize}" fill="#eef0f6" stroke="${border}"/><text x="${cx}" y="${cy + 4.5}" text-anchor="middle" font-size="13" font-weight="600" fill="#203049"${rows ? ` transform="rotate(-90 ${cx} ${cy})"` : ''}>${escape(lane.title)}</text>`; }).join('');
	const label = scopeIcon ? `<g transform="translate(26,0)">${textEl}</g>` : textEl;
	return `<g data-element="${escape(item.id)}" aria-label="${escape(item.text)}" transform="translate(${x},${y})${item.rotation ? ` rotate(${item.rotation} ${item.width / 2} ${item.height / 2})` : ''}" opacity="${item.opacity ?? 1}">${clipDef}${geometry}${lanes}${scope}${label}${tags}</g>`;
}

export async function dataUrl(url: string): Promise<string> {
 if (url.startsWith('data:')) { return url; }
 const response = await fetch(url);
 if (!response.ok) { throw new Error('Unable to load export icon'); }
 const blob = await response.blob();
 return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob); });
}

/** The icon of a resource with its name, or of each copy it makes. */
function copiesArea(architecture: Architecture, resource: Architecture['resources'][number]) {
	const size = resourceIconSize(resource); const reach = copiesReach(resource, architecture, size); const { x, y } = resource.positions.visual;
	return { x: x + size / 2 - 70, y: y - (reach.x || reach.y ? 23 : 0), width: 140 + reach.x, height: size + 44 + reach.y + (reach.x || reach.y ? 23 : 0) };
}
function iconMarkup(architecture: Architecture, resource: Architecture['resources'][number], icon: string, size: number): string {
	const view = copiesView(resource, architecture, size);
	const one = (name: string, x: number, y: number) => `<image href="${icon}" x="${x}" y="${y}" width="${size}" height="${size}"/><text x="${x + size / 2}" y="${y + size + 20}" text-anchor="middle" font-size="11">${escape(name)}</text>`;
	const tag = (x: number, y: number) => `<rect x="${x}" y="${y}" width="${view!.text.length * 6 + 14}" height="18" rx="9" fill="white" stroke="#7565bd"/><text x="${x + view!.text.length * 3 + 7}" y="${y + 13}" text-anchor="middle" font-size="10" font-weight="600" fill="#5b4ba3">${escape(view!.text)}</text>`;
	if (!view) { return one(resourceTitle(resource, architecture), 0, 0); }
	if (!view.copies.length) { return one(resourceTitle(resource, architecture), 0, 0) + tag(size - 8, size - 12); }
	const reach = copiesReach(resource, architecture, size); const side = (140 - size) / 2;
	return `<rect x="${-side}" y="-14" width="${reach.x + 140}" height="${reach.y + size + 58}" rx="10" fill="none" stroke="#b8c6dc" stroke-dasharray="4 3"/>${view.copies.map(copy => one(copy.name, copy.x, copy.y)).join('')}${tag(10 - side, -23)}`;
}

/** Export the presentation projection, independent of viewport, panels or active mode. */
export async function presentationSvg(whole: Architecture): Promise<string> {
 const architecture = withPlainTables(withCardText(withoutHiddenNodes(whole)));
 const points = [...architecture.resources.map(resource => isResourceContainer(resource)?{...resource.positions.visual,...resourceDimensions(architecture,resource,'visual')}:copiesArea(architecture, resource)), ...architecture.items.map(item => { if (!item.rotation) { return { ...item.positions.visual, width: item.width, height: item.height }; } const corners = rotatedCorners(item.positions.visual.x, item.positions.visual.y, item.width, item.height, item.rotation); const left = Math.min(...corners.map(c => c.x)); const top = Math.min(...corners.map(c => c.y)); return { x: left, y: top, width: Math.max(...corners.map(c => c.x)) - left, height: Math.max(...corners.map(c => c.y)) - top }; })];
 // Terraform dependencies are hidden on the design until selected, so the export leaves them out too.
 const drawn = architecture.connections.filter(connection => connection.origin?.kind !== 'service');
 for (const connection of drawn) {
  const ends = connectionEnds(architecture, connection, 'visual');
  if (ends) { points.push(connectionPathBounds(connection, ends.source.x, ends.source.y, ends.target.x, ends.target.y, ends.sides)); }
 }
 const x = Math.min(0, ...points.map(point => point.x)) - 40;
 const y = Math.min(0, ...points.map(point => point.y)) - 70;
 const width = Math.max(400, ...points.map(point => point.x + point.width)) - x + 40;
 const height = Math.max(300, ...points.map(point => point.y + point.height)) - y + 40;
 const icons = await Promise.all(architecture.resources.map(resource => dataUrl('./assets/' + resourceGraphic(resource).icon)));
 const itemIcon = (item: BoardItem) => item.kind === 'icon' ? drawingIcon(item) : frameScopeIcon(item);
 const scopeIcons = new Map(await Promise.all([...new Set(architecture.items.map(itemIcon).filter((icon): icon is string => !!icon))].map(async icon => [icon, await dataUrl(iconUrl(icon))] as const)));
 const drawings = new Map(architecture.items.map(item => { const icon = itemIcon(item); return [item.id, drawingMarkup(item, icon ? scopeIcons.get(icon) : undefined)]; }));
 const jumps = lineCrossings(architecture);
 const edges = drawn.map((edge, index) => {
  const ends = connectionEnds(architecture, edge, 'visual');
  if (!ends) { return ''; }
  const [route, labelX, labelY] = connectionPath(edge, ends.source.x, ends.source.y, ends.target.x, ends.target.y, ends.sides);
  const path = withJumps(route, jumps.get(edge.id));
  const colour = escape(edge.stroke ?? LINE_INK); const dash = connectionDash(edge);
  const markers = (['start', 'end'] as const).map(end => { const head = lineHead(edge, end); const size = headScale(edge.width ?? 1.5); return head ? `<marker id="connection-arrow-${index}-${end}" viewBox="-1 -1 12 12" refX="${headFit(head, edge.width ?? 1.5).refX}" refY="5" markerWidth="${size}" markerHeight="${size}" orient="auto-start-reverse"><path d="${head.d}" fill="${head.filled ? colour : head.hollow ? '#ffffff' : 'none'}" stroke="${head.filled ? 'none' : colour}" stroke-width="1.4"/></marker>` : ''; });
  return `<g><defs>${markers.join('')}</defs><path d="${trimPath(path, ...((['start', 'end'] as const).map(end => { const head = lineHead(edge, end); return head ? headFit(head, edge.width ?? 1.5).trim : 0; }) as [number, number]))}" stroke="${colour}" stroke-width="${edge.width ?? 1.5}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linecap="round" fill="none" ${markers[0] && `marker-start="url(#connection-arrow-${index}-start)"`} ${markers[1] && `marker-end="url(#connection-arrow-${index}-end)"`}/>${edge.label ? `<text x="${labelX}" y="${labelY + (edge.labelPosition === 'above' ? -18 : edge.labelPosition === 'below' ? 18 : 0)}" text-anchor="middle" dominant-baseline="middle" font-size="${edge.labelFontSize ?? 11}" fill="${escape(edge.labelColor ?? '#203049')}">${escape(edge.label)}</text>` : ''}</g>`;
 }).join('');
 const branches = mindBranches(architecture.items).map(branch => { const dash = shapeStrokeDash(branch.dash, branch.width); return `<path d="${branch.path}" fill="none" stroke="${escape(branch.colour ?? LINE_INK)}" stroke-width="${branch.width}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`; }).join('');
 const resources = new Map(architecture.resources.map((resource, index) => { const size = resourceIconSize(resource); const bounds=resourceDimensions(architecture,resource,'visual');return [resource.id, `<g data-element="${escape(resource.id)}" transform="translate(${resource.positions.visual.x},${resource.positions.visual.y})">${isIconContainer(resource)?`<image href="${icons[index]}" width="${containerIconSize}" height="${containerIconSize}"/><text x="${containerIconSize/2}" y="${containerIconSize+18}" text-anchor="middle" font-size="11">${escape(resourceTitle(resource, architecture))}</text><text x="${containerIconSize/2}" y="${containerIconSize+32}" text-anchor="middle" font-size="10" fill="#5b6478">${escape(resourceDefinition(resource).label)}</text>`:isResourceContainer(resource)?`<rect width="${bounds.width}" height="${bounds.height}" rx="8" fill="${resource.containerFill ?? '#f8faff'}" fill-opacity="0.3" stroke="${resource.containerBorder ?? '#b8c6dc'}"/><rect width="${bounds.width}" height="44" rx="8" fill="white" stroke="${resource.containerBorder ?? '#b8c6dc'}"/><image href="${icons[index]}" x="12" y="11" width="22" height="22"/><text x="42" y="27" font-size="12">${escape(resourceTitle(resource, architecture))} · ${escape(resourceDefinition(resource).label)}</text>`:iconMarkup(architecture, resource, icons[index], size)}</g>`]; }));
 const frames = new Set([...architecture.items.filter(item => item.kind === 'frame').map(item => item.id),...architecture.resources.filter(isResourceContainer).map(item=>item.id)]);
 const order = sceneOrder(architecture);
 const items = order.filter(id => frames.has(id)).map(id => drawings.get(id)??resources.get(id)??'').join('');
 const nodes = order.filter(id => !frames.has(id)).map(id => drawings.get(id) ?? resources.get(id) ?? '').join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" font-family="Segoe UI, sans-serif" fill="#203049"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#7565bd"/></marker></defs><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="white"/><text x="${x + 20}" y="${y + 30}" font-size="20">${escape(architecture.name)}</text>${items}${edges}${branches}${nodes}</svg>`;
}

export async function exportPresentation(architecture: Architecture, format: 'svg' | 'png' | 'pdf' | 'pptx') {
 // Open print window during the user gesture, before awaiting icon loading.
 const printWindow = format === 'pdf' ? window.open('', '_blank') : null;
 try {
  if (format === 'pptx') {
   const { powerPointFile } = await import('./powerPointFile.ts');
   const url = URL.createObjectURL(new Blob([await powerPointFile(architecture) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })); const link = document.createElement('a');
   link.href = url; link.download = 'cloudforge-architecture.pptx'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); return;
  }
  const svg = await presentationSvg(architecture);
  if (format === 'pdf') {
   if (!printWindow) { throw new Error('Allow the print window to save a PDF.'); }
   printWindow.document.write(`<html><head><title>CloudForge Architecture</title><style>@page{size:landscape;margin:10mm}body{margin:0}svg{width:100%;height:90vh}</style></head><body>${svg}</body></html>`);
   printWindow.document.close(); printWindow.focus(); printWindow.print(); return;
  }
  let blob = new Blob([svg], { type: 'image/svg+xml' });
  if (format === 'png') {
   const url = URL.createObjectURL(blob);
   try {
    const image = new Image(); image.src = url; await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 8192 / Math.max(image.width, image.height));
    canvas.width = Math.ceil(image.width * scale); canvas.height = Math.ceil(image.height * scale);
    const context = canvas.getContext('2d'); if (!context) { throw new Error('PNG canvas unavailable'); }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG export failed')), 'image/png'));
   } finally { URL.revokeObjectURL(url); }
  }
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = 'cloudforge-architecture.' + format; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
 } catch (error) { printWindow?.close(); window.alert(error instanceof Error ? error.message : 'Export failed'); }
}

/** Download an SVG string as SVG or a 2x PNG (outside the VS Code host). */
export async function downloadSvg(svg: string, format: 'svg' | 'png', fileName: string) {
 let blob = new Blob([svg], { type: 'image/svg+xml' });
 if (format === 'png') { blob = await svgToPng(svg); }
 const url = URL.createObjectURL(blob); const link = document.createElement('a');
 link.href = url; link.download = fileName + '.' + format; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function svgToPng(svg: string): Promise<Blob> {
 const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
 try {
  const image = new Image(); image.src = url; await image.decode();
  const canvas = document.createElement('canvas'); const scale = Math.min(2, 8192 / Math.max(image.width, image.height));
  canvas.width = Math.ceil(image.width * scale); canvas.height = Math.ceil(image.height * scale);
  const context = canvas.getContext('2d'); if (!context) { throw new Error('PNG canvas unavailable'); }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG export failed')), 'image/png'));
 } finally { URL.revokeObjectURL(url); }
}
