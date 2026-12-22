/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { normaliseInkStyle, type InkStyle } from './ink.ts';

export type PenTool = 'pen' | 'highlighter' | 'smart' | 'eraser' | 'precision-eraser' | 'lasso';
export const penTools: readonly PenTool[] = ['pen', 'highlighter', 'smart', 'eraser', 'precision-eraser', 'lasso'];
type StyledTool = 'pen' | 'highlighter';
/** The pen strip: the tool in use and three ready colours each for the pen and the highlighter. */
export interface PenSettings { readonly tool: PenTool; readonly presets: Record<StyledTool, readonly InkStyle[]>; readonly chosen: Record<StyledTool, number> }

export const HIGHLIGHTER_OPACITY = 0.4;
const defaults: PenSettings = {
	tool: 'pen',
	presets: {
		pen: [{ strokeWidth: 3 }, { strokeColor: '#ff6464', strokeWidth: 6 }, { strokeColor: '#2fc75c', strokeWidth: 12 }],
		highlighter: [{ strokeColor: '#ffd43b', strokeWidth: 16 }, { strokeColor: '#69db7c', strokeWidth: 16 }, { strokeColor: '#ff8fab', strokeWidth: 16 }],
	},
	chosen: { pen: 0, highlighter: 0 },
};
const key = 'cloudforge.pen';

/** Which set of colours a tool draws with; smart drawing uses the pen's. */
export const penStyleKind = (tool: PenTool): StyledTool | undefined => tool === 'highlighter' ? 'highlighter' : tool === 'pen' || tool === 'smart' ? 'pen' : undefined;

export function penStyle(settings: PenSettings): InkStyle & { opacity?: number } {
	const kind = penStyleKind(settings.tool) ?? 'pen';
	return { ...settings.presets[kind][settings.chosen[kind]], ...(kind === 'highlighter' ? { opacity: HIGHLIGHTER_OPACITY } : {}) };
}

export function normalisePenSettings(value: unknown): PenSettings {
	const saved = (value && typeof value === 'object' ? value : {}) as { tool?: PenTool; presets?: Partial<Record<StyledTool, unknown>>; chosen?: Partial<Record<StyledTool, unknown>> };
	const presets = (kind: StyledTool) => { const list = saved.presets?.[kind]; return Array.isArray(list) && list.length === 3 ? list.map(item => normaliseInkStyle(item && typeof item === 'object' ? item : {})) : defaults.presets[kind].map(normaliseInkStyle); };
	const chosen = (kind: StyledTool) => { const index = saved.chosen?.[kind]; return index === 1 || index === 2 ? index : 0; };
	return { tool: penTools.includes(saved.tool!) ? saved.tool! : 'pen', presets: { pen: presets('pen'), highlighter: presets('highlighter') }, chosen: { pen: chosen('pen'), highlighter: chosen('highlighter') } };
}

export function readPenSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): PenSettings {
	// Always start on the pen: opening the strip on an eraser would be a surprise.
	try { return { ...normalisePenSettings(JSON.parse(storage?.getItem(key) ?? 'null')), tool: 'pen' }; } catch { return normalisePenSettings(undefined); }
}

export function rememberPenSettings(settings: PenSettings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
	try { storage?.setItem(key, JSON.stringify(settings)); } catch { /* Kept for this session only. */ }
}
