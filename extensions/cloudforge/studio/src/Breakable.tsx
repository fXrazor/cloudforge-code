/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Fragment } from 'react';

/** A long name, such as a Terraform address, that goes on to the next line after a dot, a slash or an underscore. */
export function Breakable({ text }: { text: string }) {
	return text.split(/(?<=[._/])/).map((part, index) => <Fragment key={index}>{index > 0 && <wbr/>}{part}</Fragment>);
}
