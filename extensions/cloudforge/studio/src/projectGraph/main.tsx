/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createRoot } from 'react-dom/client';
import { post } from './host.ts';
import { ProjectGraphPage } from './ProjectGraphPage.tsx';

createRoot(document.getElementById('root')!).render(<ProjectGraphPage/>); post({ type: 'ready' });
