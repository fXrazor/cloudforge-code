/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../base/common/async.js';
import { ResourceSet } from '../../../base/common/map.js';
import { Schemas } from '../../../base/common/network.js';
import { URI } from '../../../base/common/uri.js';
import { DriveProbe, driveProbe } from '../../../platform/files/common/driveProbe.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../platform/files/common/files.js';

/** Open Recent waits at most this long, so that a sleeping or disconnected drive does not hold it back. */
const CHECK_TIMEOUT_MS = 400;

/**
 * The local folders and workspace files among `resources` that no longer exist. One that cannot be read for another reason, or
 * that does not answer in time, is not reported, nor is a remote one.
 */
export async function findMissingRecents(fileService: Pick<IFileService, 'stat'>, resources: readonly URI[], timeoutMs = CHECK_TIMEOUT_MS, drives: DriveProbe = driveProbe): Promise<ResourceSet> {
	const missing = new ResourceSet();
	const checks = Promise.all(resources.filter(resource => resource.scheme === Schemas.file).map(async resource => {
		if (!await drives.answers(fileService, resource, timeoutMs)) {
			return;
		}
		try {
			await fileService.stat(resource);
		} catch (error) {
			if (toFileOperationResult(error) === FileOperationResult.FILE_NOT_FOUND) {
				missing.add(resource);
			}
		}
	}));
	const limit = timeout(timeoutMs);
	try {
		await Promise.race([checks, limit]);
	} finally {
		limit.cancel();
	}
	// A copy: checks that answer later must not change what is already shown
	return new ResourceSet([...missing]);
}
