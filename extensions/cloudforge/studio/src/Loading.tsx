/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from 'react';
import { useEffect, useSyncExternalStore } from 'react';
import { LoaderCircle } from 'lucide-react';
import { installFeedback, isWorking, onWorking } from './working.ts';

/** A line that says what is being waited for. */
export const Loading = ({ children, className }: { children: ReactNode; className?: string }) => <p className={'loading-line' + (className ? ' ' + className : '')} role="status"><LoaderCircle size={14} className="spin" aria-hidden="true"/><span>{children}</span></p>;

/** In the place of a view that is still being fetched. */
export const LoadingView = ({ label }: { label: string }) => <div className="loading-view" aria-busy="true"><Loading>{label}</Loading></div>;

/** The moving line at the top while a click is being worked on. */
export function WorkingLine() {
	useEffect(() => installFeedback(), []);
	return useSyncExternalStore(onWorking, isWorking) ? <div className="working-line" role="progressbar" aria-label="Working"/> : null;
}
