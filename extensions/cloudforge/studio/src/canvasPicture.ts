/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The picture of the canvas that the project dashboard shows: the part of the design that was on
// screen, drawn again from the design so toolbars, panels and selection outlines stay out of it.

import type { Architecture } from './model.ts';

export interface PictureFrame { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface CanvasView { readonly x: number; readonly y: number; readonly zoom: number; readonly width: number; readonly height: number }

const ASPECT = 16 / 10;
const PICTURE_WIDTH = 1280;
/** A view this empty says nothing about the architecture, so the whole design is shown instead. */
const MIN_SHARE = 0.02;

function padToAspect(frame: PictureFrame): PictureFrame {
	const width = Math.max(frame.width, frame.height * ASPECT);
	const height = width / ASPECT;
	return { x: frame.x - (width - frame.width) / 2, y: frame.y - (height - frame.height) / 2, width, height };
}

/** What to show: the last view, or the whole design when the view holds all of it or almost none. */
export function pictureFrame(content: PictureFrame, view: CanvasView | undefined): PictureFrame {
	if (!view || !(view.zoom > 0) || !(view.width > 0) || !(view.height > 0)) {
		return padToAspect(content);
	}
	const seen = { x: -view.x / view.zoom, y: -view.y / view.zoom, width: view.width / view.zoom, height: view.height / view.zoom };
	const overlapX = Math.min(seen.x + seen.width, content.x + content.width) - Math.max(seen.x, content.x);
	const overlapY = Math.min(seen.y + seen.height, content.y + content.height) - Math.max(seen.y, content.y);
	const overlap = Math.max(0, overlapX) * Math.max(0, overlapY);
	const share = overlap / Math.min(seen.width * seen.height, content.width * content.height);
	const whole = overlapX >= content.width && overlapY >= content.height;
	return padToAspect(whole || share < MIN_SHARE ? content : seen);
}

/** Exports are drawn for white paper. These are the canvas colours of the dark theme. */
const DARK: Readonly<Record<string, string>> = {
	white: '#0d1420', '#f8faff': '#2a3246', '#eef0f6': '#1d2536', '#203049': '#f3f1fa', '#5b6478': '#a5a9bd', '#1d2233': '#c9cce0', '#b8c6dc': '#4a5168',
};

export function darkPicture(svg: string): string {
	return svg.replace(/\b(fill|stroke)="(white|#[0-9a-f]{6})"/g, (whole, name: string, colour: string) => DARK[colour] ? `${name}="${DARK[colour]}"` : whole);
}

/** `x y width height` of an exported drawing. */
export function pictureBounds(svg: string): PictureFrame | undefined {
	const [x, y, width, height] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '').split(' ').map(Number);
	return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

/** The part of the drawing that `frame` shows. */
export function framedPicture(svg: string, frame: PictureFrame): string {
	return svg.replace(/<svg [^>]*?width="[^"]*" height="[^"]*" viewBox="[^"]*"/, head => head
		.replace(/width="[^"]*" height="[^"]*"/, `width="${PICTURE_WIDTH}" height="${PICTURE_WIDTH / ASPECT}"`)
		.replace(/viewBox="[^"]*"/, `viewBox="${frame.x} ${frame.y} ${frame.width} ${frame.height}"`));
}

async function draw(svg: string, width: number, height: number, background: string): Promise<HTMLCanvasElement | undefined> {
	const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const context = canvas.getContext('2d');
		if (!context) {
			return undefined;
		}
		context.fillStyle = background;
		context.fillRect(0, 0, width, height);
		context.drawImage(image, 0, 0, width, height);
		return canvas;
	} finally {
		URL.revokeObjectURL(url);
	}
}

/** The part of `frame` that is not background, given its pixels (RGBA) at `width` × `height`. */
export function drawnPart(pixels: ArrayLike<number>, width: number, height: number, frame: PictureFrame): PictureFrame {
	let left = width, top = height, right = -1, bottom = -1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const at = (y * width + x) * 4;
			if (Math.abs(pixels[at] - pixels[0]) + Math.abs(pixels[at + 1] - pixels[1]) + Math.abs(pixels[at + 2] - pixels[2]) > 12) {
				left = Math.min(left, x); right = Math.max(right, x);
				top = Math.min(top, y); bottom = Math.max(bottom, y);
			}
		}
	}
	if (right < 0) {
		return frame;
	}
	const scale = frame.width / width;
	const margin = Math.max(24, (right - left) * scale * 0.05);
	return { x: frame.x + left * scale - margin, y: frame.y + top * scale - margin, width: (right - left + 1) * scale + margin * 2, height: (bottom - top + 1) * scale + margin * 2 };
}

/** Draws the picture and returns it as base64 WebP. Empty for a design with nothing on it. */
export async function canvasPicture(architecture: Architecture, theme: 'light' | 'dark', view: CanvasView | undefined, unchanged?: (drawing: string) => boolean): Promise<string | undefined> {
	if (!architecture.resources.length && !architecture.items.length) {
		return '';
	}
	const { presentationSvg } = await import('./exportPresentation.ts');
	const exported = await presentationSvg({ ...architecture, name: '' });
	const drawing = theme === 'dark' ? darkPicture(exported) : exported;
	const bounds = pictureBounds(drawing);
	if (!bounds || unchanged?.(JSON.stringify(view) + drawing)) {
		return undefined;
	}
	const background = theme === 'dark' ? DARK.white : '#ffffff';
	// Exports leave room for a title and start at the origin; a small copy shows where the design really is.
	const whole = padToAspect(bounds);
	const probe = await draw(framedPicture(drawing, whole), 480, 300, background);
	const content = probe ? drawnPart(probe.getContext('2d')!.getImageData(0, 0, 480, 300).data, 480, 300, whole) : bounds;
	const picture = await draw(framedPicture(drawing, pictureFrame(content, view)), PICTURE_WIDTH, PICTURE_WIDTH / ASPECT, background);
	const data = picture?.toDataURL('image/webp', 0.85) ?? '';
	return data.startsWith('data:image/webp;base64,') ? data.slice(data.indexOf(',') + 1) : undefined;
}
