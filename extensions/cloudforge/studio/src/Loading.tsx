/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from 'react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LoaderCircle } from 'lucide-react';
import { installFeedback, isWorking, onWorking } from './working.ts';

/** A line that says what is being waited for. */
export const Loading = ({ children, className }: { children: ReactNode; className?: string }) => <p className={'loading-line' + (className ? ' ' + className : '')} role="status"><LoaderCircle size={14} className="spin" aria-hidden="true"/><span>{children}</span></p>;

/** In the place of a view that is still being fetched. */
export const LoadingView = ({ label }: { label: string }) => <div className="loading-view" aria-busy="true"><Loading>{label}</Loading></div>;

/** The moving line at the top while a click is being worked on. */
export function WorkingLine({ saving = false }: { saving?: boolean }) {
	useEffect(() => installFeedback(), []);
	const working = useSyncExternalStore(onWorking, isWorking);
	const sweep = useSaveSweep(saving);
	if (sweep) { return <SaveLine active={saving}/>; }
	return working ? <div className="working-line" role="progressbar" aria-label="Working"/> : null;
}

// Let even a quick save travel across the window once. Never delay the save itself.
function useSaveSweep(active: boolean): boolean {
	const until = useRef(0);
	const [finishing, setFinishing] = useState(false);
	useEffect(() => {
		if (active) {
			until.current = performance.now() + 850;
			setFinishing(true);
			return;
		}
		const remaining = until.current - performance.now();
		if (remaining <= 0) { setFinishing(false); return; }
		const timer = window.setTimeout(() => setFinishing(false), remaining);
		return () => window.clearTimeout(timer);
	}, [active]);
	return active || finishing;
}

function SaveLine({ active }: { active: boolean }) {
	return <div className="working-line save-sweep" role="progressbar" aria-label="Saving Terraform" aria-hidden={!active}/>;
}

/** Native modal dialogs sit above the document's progress line. */
export function DialogSaveLine({ saving }: { saving: boolean }) {
	return useSaveSweep(saving) ? <SaveLine active={saving}/> : null;
}
