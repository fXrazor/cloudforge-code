/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from 'node:path';
import { SketchStore, type SketchSaveResult } from './sketchStore.ts';

/** The project a component belongs to: its folder on disk and the name people see. */
export interface ComponentProject {
	readonly folder: string;
	readonly name: string;
}

export interface StoredComponent {
	readonly id: string;
	readonly name: string;
	readonly createdAt: number;
	readonly architecture: Readonly<Record<string, unknown>>;
}

/**
 * Reusable components belong to a project and are shared by its architectures, so they are
 * files in the project folder (`.cloudforge/components`). With no project open, such as in a
 * quick sketch, they wait on this computer until someone moves them into a project.
 */
export class ComponentShelf {
	private readonly loose: SketchStore;
	private readonly now: () => number;
	private readonly project: () => ComponentProject | undefined;
	/** One store per project folder, so its writes stay in order. */
	private readonly stores = new Map<string, SketchStore>();

	constructor(globalStoragePath: string, project: () => ComponentProject | undefined, now: () => number = Date.now) {
		this.loose = new SketchStore(globalStoragePath, now, 'components');
		this.project = project;
		this.now = now;
	}

	private store(): SketchStore {
		const folder = this.project()?.folder;
		if (folder === undefined) {
			return this.loose;
		}
		let store = this.stores.get(folder);
		if (!store) {
			store = new SketchStore(join(folder, '.cloudforge'), this.now, 'components');
			this.stores.set(folder, store);
			void store.purgeDeleted().catch(() => undefined);
		}
		return store;
	}

	/** The components of the open project, and how many wait outside any project. */
	async list(): Promise<{ readonly components: readonly StoredComponent[]; readonly project?: string; readonly loose?: number }> {
		const project = this.project();
		const components = await read(this.store());
		return project ? { components, project: project.name, loose: (await this.loose.list()).length } : { components };
	}

	save(name: string, architecture: unknown): Promise<SketchSaveResult> {
		return this.store().save(undefined, architecture, name);
	}

	rename(id: string, name: string): Promise<SketchSaveResult> {
		return this.store().rename(id, name);
	}

	delete(id: string): Promise<SketchSaveResult> {
		return this.store().delete(id);
	}

	/** Moves the components kept outside any project into the open one. One that cannot be written stays where it was. */
	async moveIn(): Promise<{ readonly moved: number; readonly failed: number }> {
		const store = this.store();
		if (store === this.loose) {
			return { moved: 0, failed: 0 };
		}
		let moved = 0;
		let failed = 0;
		for (const component of await read(this.loose)) {
			if ((await store.save(undefined, component.architecture, component.name)).ok) {
				await this.loose.delete(component.id);
				moved++;
			} else {
				failed++;
			}
		}
		return { moved, failed };
	}

	purgeDeleted(): Promise<number> {
		return this.loose.purgeDeleted();
	}
}

async function read(store: SketchStore): Promise<StoredComponent[]> {
	const records = await Promise.all((await store.list()).map(summary => store.load(summary.id)));
	return records.flatMap(record => record ? [{ id: record.id, name: record.name, createdAt: record.createdAt, architecture: record.architecture }] : []);
}
