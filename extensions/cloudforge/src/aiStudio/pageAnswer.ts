/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, l10n } from 'vscode';
import type { PageAnswer, PageAsk } from './pageAi.ts';

/** Asks AI Studio for a page. The page always hears back, also when AI Studio is switched off. */
export async function answerPage(ask: PageAsk, path?: string): Promise<PageAnswer> {
	try { return await commands.executeCommand<PageAnswer | undefined>('cloudforge.aiStudio.askPage', ask, path) ?? { id: ask.id, problem: l10n.t('This could not be sent to the AI. Try a shorter part of the page.') }; }
	catch { return { id: ask.id, problem: l10n.t('AI Studio is not available in this window.') }; }
}
