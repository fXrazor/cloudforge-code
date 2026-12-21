/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface StudioRequest {
	type: 'studioRequest';
	scope: string;
	action: string;
	value: string;
	version: number;
}
export interface StudioState {
	type: 'studioState';
	scope: string;
	version: number;
	modelKey?: string;
	models: readonly { value: string; label: string }[];
	html: string;
	busy: boolean;
	canSend: boolean;
	chatting: boolean;
	history: readonly { id: string; title: string }[];
}
