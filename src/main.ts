/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { enableNodeCompileCache } from './vs/base/node/nodeCompileCache.js';

// Node reads files with four threads unless told otherwise. A few reads on a drive that hangs take all of them, and then no
// window can read or save anything. Set before the first read; the extension host and the other processes inherit it.
process.env['UV_THREADPOOL_SIZE'] ??= '16';

enableNodeCompileCache('main');

await import('./mainImpl.js');
