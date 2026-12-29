/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceTimeout } from '../../../base/common/async.js';
import { Schemas } from '../../../base/common/network.js';
import { URI } from '../../../base/common/uri.js';
import { IFileService } from './files.js';

/** How long the answer of a drive counts for the next files on it. */
const ANSWER_LIFETIME_MS = 5_000;

interface IProbe {
	readonly startedAt: number;
	readonly answered: Promise<void>;
	answeredAt?: number;
}

/**
 * Asks a drive for one file before several of its files are read.
 *
 * Reading from a failing or sleeping drive can hang for minutes, and giving up on the read does not free the thread that
 * waits in the operating system. The main process has few of those threads and every window reads its files through them,
 * so a list of old projects on one bad drive can stop all file access. With this, at most one request waits per drive.
 */
export class DriveProbe {

	private readonly probes = new Map<string, IProbe>();

	/** Whether the drive of `resource` answers within `limitMs`. A drive that is not there answers too: the file is missing. */
	async answers(fileService: Pick<IFileService, 'stat'>, resource: URI, limitMs: number): Promise<boolean> {
		const drive = driveOf(resource);
		if (!drive) {
			return true;
		}
		let probe = this.probes.get(drive);
		if (!probe || (probe.answeredAt !== undefined && Date.now() - probe.answeredAt > ANSWER_LIFETIME_MS)) {
			const started: IProbe = {
				startedAt: Date.now(),
				answered: fileService.stat(resource).then(() => undefined, () => undefined).then(() => { started.answeredAt = Date.now(); })
			};
			probe = started;
			this.probes.set(drive, started);
		}
		if (probe.answeredAt !== undefined) {
			return true;
		}
		const remaining = probe.startedAt + limitMs - Date.now();
		if (remaining <= 0) {
			return false;
		}
		return await raceTimeout(probe.answered.then(() => true), remaining) === true;
	}
}

/** The drive letter or network computer of a local file, or undefined where one drive cannot be told from another. */
export function driveOf(resource: URI): string | undefined {
	if (resource.scheme !== Schemas.file) {
		return undefined;
	}
	if (resource.authority) {
		return `//${resource.authority.toLowerCase()}`;
	}
	return /^\/(?<letter>[a-z]):/i.exec(resource.path)?.groups?.letter.toLowerCase();
}

/** Kept for the window, so that opening the same list again does not ask a drive that still has not answered. */
export const driveProbe = new DriveProbe();
