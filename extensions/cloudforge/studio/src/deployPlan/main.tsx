/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './deployPlan.css';
import { DeployPlanApp, type HostApi } from './DeployPlanApp.tsx';

declare const acquireVsCodeApi: undefined | (() => { postMessage(message: unknown): void });

const api = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;
const host: HostApi = { post: message => api?.postMessage(message) };
createRoot(document.getElementById('root')!).render(<DeployPlanApp host={host} />);
