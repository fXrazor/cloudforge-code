/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef } from 'react';
import { canvasPicture, type CanvasView } from './canvasPicture.ts';
import type { Architecture } from './model.ts';

interface PictureSource {
	readonly architecture: Architecture;
	readonly theme: 'light' | 'dark';
	/** Undefined while there is no project architecture on the canvas. */
	readonly architectureId: string | undefined;
	view(): CanvasView | undefined;
	send(architectureId: string, content: string): void;
}

/**
 * Keeps the dashboard's picture of the canvas current: taken once things have been still for a moment,
 * because a tab that closes gives no time to draw. Returns what to call when the view has moved.
 */
export function useCanvasPicture(source: PictureSource): () => void {
	const latest = useRef(source);
	latest.current = source;
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const last = useRef('');
	const running = useRef(false);
	const schedule = useCallback(() => {
		clearTimeout(timer.current);
		const { architecture } = latest.current;
		const large = architecture.resources.length + architecture.items.length > 300;
		timer.current = setTimeout(async () => {
			const { architecture, theme, architectureId, view, send } = latest.current;
			if (!architectureId) {
				return;
			}
			if (running.current) {
				schedule();
				return;
			}
			running.current = true;
			try {
				let drawing = architectureId;
				const content = await canvasPicture(architecture, theme, view(), svg => (drawing += svg) === last.current);
				if (content !== undefined && latest.current.architectureId === architectureId && (content || last.current !== architectureId)) {
					last.current = drawing;
					send(architectureId, content);
				}
			} catch {
				// The dashboard keeps the previous picture.
			} finally {
				running.current = false;
			}
		}, large ? 6000 : 1500);
	}, []);
	useEffect(() => {
		schedule();
	}, [schedule, source.architecture, source.theme, source.architectureId]);
	useEffect(() => () => clearTimeout(timer.current), []);
	return schedule;
}
