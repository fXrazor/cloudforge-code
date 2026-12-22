/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { l10n, ThemeIcon, window } from 'vscode';

/** A hidden input with an eye button, so what is typed or pasted can be checked before it is stored. */
export function askSecret(title: string, prompt: string): Promise<string | undefined> {
	const box = window.createInputBox();
	const eye = () => [{ iconPath: new ThemeIcon(box.password ? 'eye' : 'eye-closed'), tooltip: box.password ? l10n.t('Show Value') : l10n.t('Hide Value') }];
	box.title = title;
	box.prompt = prompt;
	box.password = true;
	box.buttons = eye();
	return new Promise(resolve => {
		box.onDidTriggerButton(() => { box.password = !box.password; box.buttons = eye(); });
		box.onDidAccept(() => { resolve(box.value); box.hide(); });
		box.onDidHide(() => { resolve(undefined); box.dispose(); });
		box.show();
	});
}
