/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useSyncExternalStore } from 'react';
import '../styles.css';
import '../controls.css';
import './documents.css';
import { ControlTips } from '../ControlTips.tsx';
import { GraphPane } from './GraphView.tsx';
import { LibraryView } from './LibraryView.tsx';
import { PageView } from './PageView.tsx';

const isDark = () => document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast') && !document.body.classList.contains('vscode-high-contrast-light');
const watchTheme = (changed: () => void) => { const watch = new MutationObserver(changed); watch.observe(document.body, { attributes: true, attributeFilter: ['class'] }); return () => watch.disconnect(); };

export function Documents({ view }: { view: string | undefined }) { const dark = useSyncExternalStore(watchTheme, isDark); return <div className={'studio documents' + (dark ? ' theme-dark' : '')}>{view === 'library' ? <LibraryView dark={dark}/> : view === 'graph' ? <GraphPane dark={dark}/> : <PageView/>}<ControlTips/></div>; }
