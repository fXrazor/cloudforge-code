/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Reads a CloudForge project bundle (`*.cloudforge.zip`, written by Studio's Export) so the
// Add Architecture flow can hand its Terraform to the Rust `createArchitecture` method and its
// canvas layout to Studio. Read-only: this module never writes files. No vscode imports.

import { createHash } from 'crypto';
import { inflateRawSync } from 'zlib';

export const BUNDLE_FORMAT = 'cloudforge.project-bundle';
export const BUNDLE_FORMAT_VERSION = 1;
const MAX_BUNDLE_BYTES = 32 * 1024 * 1024;
const MAX_ENTRIES = 512;
const MAX_ENTRY_BYTES = 16 * 1024 * 1024;
/** `createArchitecture` accepts at most 16 starter files. */
export const MAX_BUNDLE_TERRAFORM_FILES = 16;
/** `importArchitectureFiles` limits for generic / Brainboard Terraform ZIP archives. */
export const MAX_ZIP_IMPORT_FILES = 256;
export const MAX_ZIP_IMPORT_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ZIP_IMPORT_TOTAL_BYTES = 8 * 1024 * 1024;

/** Where an architecture keeps the record of who built what. The service writes and checks it. */
export const WORK_FILE = '.cloudforge/work.jsonl';

export interface TerraformZipFile {
	readonly relativePath: string;
	readonly contents: string;
}

export interface TerraformZipArchive {
	readonly kind: 'terraform-zip';
	readonly suggestedName: string;
	readonly files: readonly TerraformZipFile[];
	readonly tfvarsFiles: readonly TerraformZipFile[];
	readonly skippedCount: number;
	/** The record of who built what, which CloudForge puts into a ZIP it exports. */
	readonly work?: string;
}

export type ZipArchiveImportResult =
	| {
		readonly kind: 'cloudforge-bundle';
		readonly bundle: BundleContents;
		/** Present when the bundle has nested modules or >16 files and should use `importArchitectureFiles`. */
		readonly allTerraformFiles?: readonly TerraformZipFile[];
	}
	| TerraformZipArchive;

export interface BundleContents {
	readonly name: string;
	readonly exportedAt?: string;
	/** Top-level `terraform/*.tf`, `*.tf.json` and `*.tfvars` files, sorted by name. */
	readonly terraformFiles: readonly { readonly fileName: string; readonly contents: string }[];
	/** Files under `terraform/` that cannot be created as starter files (nested folders, other types). */
	readonly skippedFiles: readonly string[];
	/** The canvas model, already JSON-parsed; Studio validates it structurally before use. */
	readonly architecture: unknown;
	readonly warnings: readonly string[];
}

export class BundleReadError extends Error { }

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (let i = 0; i < data.length; i++) { crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8); }
	return (crc ^ 0xffffffff) >>> 0;
}

function isSafePath(path: string): boolean {
	return !!path && path.length <= 512 && !path.startsWith('/') && !path.includes('\\') && !/^[A-Za-z]:/.test(path)
		&& !/[\u0000-\u001f\u007f]/.test(path) && path.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..');
}

/** Stored and deflated entries only; ZIP64, encryption and unsafe paths are rejected. */
export function readZipEntries(bytes: Buffer): Map<string, Buffer> {
	if (bytes.length > MAX_BUNDLE_BYTES) { throw new BundleReadError('This bundle is larger than 32 MB.'); }
	let end = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
		if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break; }
	}
	if (end < 0) { throw new BundleReadError('This file is not a ZIP archive.'); }
	const count = bytes.readUInt16LE(end + 10);
	const centralOffset = bytes.readUInt32LE(end + 16);
	if (count === 0xffff || centralOffset === 0xffffffff) { throw new BundleReadError('ZIP64 bundles are not supported.'); }
	if (count > MAX_ENTRIES) { throw new BundleReadError('This bundle has too many files.'); }
	const entries = new Map<string, Buffer>();
	let cursor = centralOffset;
	let total = 0;
	for (let index = 0; index < count; index++) {
		if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50) { throw new BundleReadError('The ZIP directory is damaged.'); }
		const flags = bytes.readUInt16LE(cursor + 8);
		const method = bytes.readUInt16LE(cursor + 10);
		const crc = bytes.readUInt32LE(cursor + 16);
		const compressed = bytes.readUInt32LE(cursor + 20);
		const size = bytes.readUInt32LE(cursor + 24);
		const nameLength = bytes.readUInt16LE(cursor + 28);
		const extraLength = bytes.readUInt16LE(cursor + 30);
		const commentLength = bytes.readUInt16LE(cursor + 32);
		const local = bytes.readUInt32LE(cursor + 42);
		const path = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
		cursor += 46 + nameLength + extraLength + commentLength;
		if (path.endsWith('/')) { continue; }
		if (flags & 1) { throw new BundleReadError('Encrypted bundles are not supported.'); }
		if (!isSafePath(path)) { throw new BundleReadError('The bundle contains an unsafe path.'); }
		if (size > MAX_ENTRY_BYTES || (total += size) > 4 * MAX_BUNDLE_BYTES) { throw new BundleReadError('This bundle is too large to open.'); }
		if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) { throw new BundleReadError('A ZIP entry is damaged.'); }
		const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
		if (start + compressed > bytes.length) { throw new BundleReadError('A ZIP entry is truncated.'); }
		const raw = bytes.subarray(start, start + compressed);
		let data: Buffer;
		try {
			data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES }) : (() => { throw new BundleReadError('Unsupported ZIP compression.'); })();
		} catch (error) {
			throw error instanceof BundleReadError ? error : new BundleReadError('A ZIP entry is damaged.');
		}
		if (data.length !== size || crc32(data) !== crc) { throw new BundleReadError('A ZIP entry failed its integrity check.'); }
		entries.set(path, data);
	}
	return entries;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function readProjectBundle(bytes: Buffer): BundleContents {
	const entries = readZipEntries(bytes);
	const json = (path: string): unknown => {
		const data = entries.get(path);
		if (!data) { throw new BundleReadError(`This is not a CloudForge project bundle (missing ${path}).`); }
		try { return JSON.parse(data.toString('utf8')); } catch { throw new BundleReadError(`${path} is not valid JSON.`); }
	};
	const manifest = json('cloudforge-project.json');
	if (!isRecord(manifest) || manifest.format !== BUNDLE_FORMAT) { throw new BundleReadError('This is not a CloudForge project bundle.'); }
	if (typeof manifest.formatVersion !== 'number' || manifest.formatVersion > BUNDLE_FORMAT_VERSION) {
		throw new BundleReadError('This bundle was made by a newer CloudForge. Update CloudForge to open it.');
	}
	const warnings: string[] = [];
	for (const file of Array.isArray(manifest.files) ? manifest.files : []) {
		if (!isRecord(file) || typeof file.path !== 'string' || typeof file.sha256 !== 'string') { continue; }
		const data = entries.get(file.path);
		if (!data) { warnings.push(`${file.path} is listed in the manifest but missing.`); continue; }
		if (createHash('sha256').update(data).digest('hex') !== file.sha256) {
			if (file.path === 'architecture.json' || file.path.startsWith('terraform/')) {
				throw new BundleReadError(`${file.path} does not match its manifest digest; the bundle was changed or damaged.`);
			}
			warnings.push(`${file.path} was changed after export.`);
		}
	}
	const terraformFiles: { fileName: string; contents: string }[] = [];
	const skippedFiles: string[] = [];
	for (const [path, data] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
		if (!path.startsWith('terraform/')) { continue; }
		const fileName = path.slice('terraform/'.length);
		const lower = fileName.toLowerCase();
		const starter = !fileName.includes('/') && (lower.endsWith('.tf') || lower.endsWith('.tf.json') || lower.endsWith('.tfvars')) && !lower.startsWith('.');
		if (starter && terraformFiles.length < MAX_BUNDLE_TERRAFORM_FILES) {
			terraformFiles.push({ fileName, contents: data.toString('utf8') });
		} else {
			skippedFiles.push(fileName);
		}
	}
	if (!terraformFiles.length) { throw new BundleReadError('This bundle has no Terraform files to create an architecture from.'); }
	const name = typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim().slice(0, 120) : 'Imported project';
	return {
		name,
		...(typeof manifest.exportedAt === 'string' ? { exportedAt: manifest.exportedAt.slice(0, 40) } : {}),
		terraformFiles,
		skippedFiles,
		architecture: json('architecture.json'),
		warnings,
	};
}

/** Folder-safe architecture name from a bundle name: `Production network` → `production-network`. */
export function bundleArchitectureName(name: string, taken: ReadonlySet<string>): string {
	const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'imported';
	let candidate = base;
	for (let suffix = 2; taken.has(candidate.toLowerCase()); suffix++) { candidate = `${base}-${suffix}`; }
	return candidate;
}

const TERRAFORM_CONFIG_RE = /\.(tf|tf\.json|tofu|tofu\.json)$/i;
const TFVARS_RE = /\.tfvars(\.json)?$/i;
const SUPPORTED_IMPORT_RE = /\.(tf|tf\.json|tofu|tofu\.json|md|tftpl|tpl|sh|ps1|yaml|yml)$/i;
const FORBIDDEN_FILE_RE = /(\.tfstate(\.|$)|^\.env(\.|$)|\.(pem|key|p12|pfx|jks|kdbx|p8|crt)$|^id_(rsa|ed25519|ecdsa|dsa)(\.|$))/i;

function isForbiddenZipPath(relativePath: string): boolean {
	const segments = relativePath.split('/');
	for (let i = 0; i < segments.length; i++) {
		const lower = segments[i].toLowerCase();
		if (lower === '__macosx' || lower === '.git' || lower === '.terraform' || lower === '.hg' || lower === '.svn') {
			return true;
		}
		if (i < segments.length - 1 && lower.startsWith('.')) {
			return true;
		}
	}
	const fileName = segments[segments.length - 1];
	const lowerFile = fileName.toLowerCase();
	if (lowerFile === '.terraform.lock.hcl') {
		return false;
	}
	if (lowerFile.startsWith('.')) {
		return true;
	}
	return FORBIDDEN_FILE_RE.test(fileName);
}

function stripCommonTopLevelFolder(paths: readonly string[]): { readonly prefix?: string; readonly mapPath: (p: string) => string } {
	if (paths.length === 0) {
		return { mapPath: p => p };
	}
	const firstSlash = paths[0].indexOf('/');
	if (firstSlash <= 0) {
		return { mapPath: p => p };
	}
	const candidate = paths[0].slice(0, firstSlash);
	const prefixWithSlash = candidate + '/';
	if (paths.every(p => p.startsWith(prefixWithSlash) && p.length > prefixWithSlash.length)) {
		return { prefix: candidate, mapPath: p => p.slice(prefixWithSlash.length) };
	}
	return { mapPath: p => p };
}

function stripZipExtension(fileName: string): string {
	const base = fileName.replace(/^.*[\\/]/, '');
	return base.replace(/\.cloudforge\.zip$/i, '').replace(/\.zip$/i, '').trim() || 'imported-archive';
}

/**
 * Inspects a `.zip` archive (CloudForge project bundle, Brainboard export, or generic Terraform ZIP).
 * - If `cloudforge-project.json` and `architecture.json` exist, parses as a CloudForge bundle.
 * - Otherwise extracts Terraform & supporting files, strips a single common wrapper folder,
 *   separates `.tfvars` files for opt-in, skips state/secrets/metadata, and enforces size/count limits.
 */
export function readTerraformZipArchive(bytes: Uint8Array, fileName: string): ZipArchiveImportResult {
	const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const entries = readZipEntries(buffer);

	if (entries.has('cloudforge-project.json') && entries.has('architecture.json')) {
		const bundle = readProjectBundle(buffer);
		let allTerraformFiles: TerraformZipFile[] | undefined;
		if (bundle.skippedFiles.length > 0) {
			const collected: TerraformZipFile[] = [];
			let totalBytes = 0;
			for (const [path, data] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
				if (!path.startsWith('terraform/')) { continue; }
				const rel = path.slice('terraform/'.length);
				if (!isSafePath(rel) || isForbiddenZipPath(rel)) { continue; }
				const lower = rel.toLowerCase();
				const fileBase = lower.split('/').pop() ?? lower;
				if (!SUPPORTED_IMPORT_RE.test(fileBase) && !TFVARS_RE.test(fileBase) && fileBase !== '.terraform.lock.hcl') { continue; }
				if (data.length > MAX_ZIP_IMPORT_FILE_BYTES) { continue; }
				if (collected.length >= MAX_ZIP_IMPORT_FILES || totalBytes + data.length > MAX_ZIP_IMPORT_TOTAL_BYTES) { break; }
				totalBytes += data.length;
				collected.push({ relativePath: rel, contents: data.toString('utf8') });
			}
			if (collected.length > bundle.terraformFiles.length) {
				allTerraformFiles = collected;
			}
		}
		return {
			kind: 'cloudforge-bundle',
			bundle,
			...(allTerraformFiles ? { allTerraformFiles } : {}),
		};
	}

	const rawPaths = [...entries.keys()].sort((a, b) => a.localeCompare(b));
	const { prefix, mapPath } = stripCommonTopLevelFolder(rawPaths);

	const files: TerraformZipFile[] = [];
	const tfvarsFiles: TerraformZipFile[] = [];
	let skippedCount = 0;
	let work: string | undefined;
	let totalBytes = 0;
	let hasTerraformConfig = false;

	for (const rawPath of rawPaths) {
		const data = entries.get(rawPath)!;
		const relativePath = mapPath(rawPath);
		if (!isSafePath(relativePath)) {
			throw new BundleReadError('The archive contains an unsafe path.');
		}
		if (relativePath === WORK_FILE && data.length <= MAX_ZIP_IMPORT_FILE_BYTES) {
			work = data.toString('utf8');
			continue;
		}
		if (isForbiddenZipPath(relativePath)) {
			skippedCount++;
			continue;
		}
		const baseName = relativePath.split('/').pop() ?? relativePath;
		const lowerBase = baseName.toLowerCase();
		const isTfvars = TFVARS_RE.test(lowerBase);
		const isSupported = lowerBase === '.terraform.lock.hcl' || SUPPORTED_IMPORT_RE.test(lowerBase);
		if (!isTfvars && !isSupported) {
			skippedCount++;
			continue;
		}
		if (data.length > MAX_ZIP_IMPORT_FILE_BYTES) {
			throw new BundleReadError(`"${relativePath}" exceeds the 2 MB per-file import limit.`);
		}
		if (files.length + tfvarsFiles.length >= MAX_ZIP_IMPORT_FILES) {
			throw new BundleReadError(`This ZIP archive exceeds the ${MAX_ZIP_IMPORT_FILES}-file import limit.`);
		}
		totalBytes += data.length;
		if (totalBytes > MAX_ZIP_IMPORT_TOTAL_BYTES) {
			throw new BundleReadError('This ZIP archive exceeds the 8 MB total import limit.');
		}
		const contents = data.toString('utf8');
		if (isTfvars) {
			tfvarsFiles.push({ relativePath, contents });
		} else {
			if (TERRAFORM_CONFIG_RE.test(lowerBase)) {
				hasTerraformConfig = true;
			}
			files.push({ relativePath, contents });
		}
	}

	if (!hasTerraformConfig) {
		throw new BundleReadError('This ZIP archive does not contain any Terraform (.tf, .tf.json, .tofu) files.');
	}

	return {
		kind: 'terraform-zip',
		suggestedName: prefix ?? stripZipExtension(fileName),
		files,
		tfvarsFiles,
		skippedCount,
		...(work ? { work } : {}),
	};
}
