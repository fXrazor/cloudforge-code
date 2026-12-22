/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { iconUrl, isOwnShape } from './ownShapes.ts';
import { dataUrl, svgToPng } from './exportPresentation.ts';
import type { Architecture } from './model.ts';
import { buildPowerPoint } from './powerPoint.ts';

/** The design as a .pptx, with each icon drawn at twice its size so it stays sharp when projected. */
export function powerPointFile(architecture: Architecture): Promise<Uint8Array> {
	return buildPowerPoint(architecture, async icon => {
		const image = await dataUrl(iconUrl(icon));
		const png = await svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192"><image href="${image}" width="192" height="192" preserveAspectRatio="${isOwnShape(icon) ? 'none' : 'xMidYMid meet'}"/></svg>`);
		return new Uint8Array(await png.arrayBuffer());
	});
}
