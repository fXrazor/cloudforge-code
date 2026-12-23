/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createRoot } from 'react-dom/client';
import { Documents } from './Documents.tsx';
import { post } from './host.ts';

const root = document.getElementById('root')!; createRoot(root).render(<Documents view={root.dataset.view}/>); post({ type: 'ready' });
