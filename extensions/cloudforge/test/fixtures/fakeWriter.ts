/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A model that writes questions and answers them the second time by looking for the option called "right".

export const PAGE = { title: 'NAT gateway', url: 'https://learn.microsoft.com/nat', text: 'A NAT gateway can be attached to **several subnets** of one virtual network. It is zonal.' };
export const QUOTE = 'A NAT gateway can be attached to several subnets of one virtual network.';
let written = 0;

export const question = (over: object = {}) => ({ kind: 'singleChoice', scenario: `Situation ${++written}: a hospital group has a network.`, question: 'What do you do?', options: ['wrong one', 'right', 'wrong two', 'wrong three'], answer: 'B', explanation: 'The rule decides.', quote: QUOTE, url: PAGE.url, ...over });

export function fakeWriter(over: (n: number) => object = () => ({}), look: (letter: string, n: number) => string | null = letter => letter) {
	return (prompt: string): string => {
		const count = Number(/^Write (\d+) new/.exec(prompt)?.[1]);
		if (count) { return 'Here:\n```json\n' + JSON.stringify({ questions: Array.from({ length: count }, (_, i) => question(over(i))) }) + '\n```'; }
		return JSON.stringify({ answers: [...prompt.matchAll(/<question id="(\d+)"[^>]*>([^]*?)<\/question>/g)].map(([, id, text]) => ({ id: Number(id), answer: look(/^([A-Z])\. right$/m.exec(text)?.[1] ?? '', Number(id)) })) });
	};
}
