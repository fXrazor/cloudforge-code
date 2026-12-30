/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, ClipboardCopy, LockKeyhole, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { documentSections, type DocSection } from './elementDocs.ts';
import { Markdown } from './Markdown.tsx';
import type { Architecture } from './model.ts';
import { packedHtml } from './packedHtml.tsx';
import { chosenSections, packedPages, withoutPages, writtenSections } from './packedPages.ts';
import { pageRef } from './pageLinks.ts';
import { documentSecrets, secretsText } from './pageSecrets.ts';
import { minPassword, newPassword, openPackedDocument, packDocument, passwordProblem, type PackedDocument } from './securePackage.ts';

/** The desktop refuses a larger export. */
const maxFile = 8 * 1024 * 1024;
export const secureFileName = 'encrypted-document.html';

function Box({ title, about, onClose, children }: { title: string; about: string; onClose: () => void; children: ReactNode }) {
	return <Dialog.Root open onOpenChange={open => { if (!open) { onClose(); } }}><Dialog.Portal container={document.querySelector<HTMLElement>('.studio') ?? undefined}><Dialog.Overlay className="environment-overlay"/><Dialog.Content className="environment-dialog secure-dialog" onKeyDown={event => event.stopPropagation()} onPaste={event => event.stopPropagation()}>
		<header><div><Dialog.Title>{title}</Dialog.Title><Dialog.Description>{about}</Dialog.Description></div><Dialog.Close type="button" aria-label="Close" title="Close (Esc)"><X size={17}/></Dialog.Close></header>{children}
	</Dialog.Content></Dialog.Portal></Dialog.Root>;
}

/** Puts pages of the design into one encrypted file that opens in any browser. */
export function SendDocument({ architecture, only, picture, onFile, onClose }: { architecture: Architecture; /** Start with just this element's page. */ only?: string; /** Draws a design as SVG. Without it only the pages are sent. */ picture?: (design: Architecture) => Promise<string>; onFile: (name: string, content: string) => void; onClose: () => void }) {
	const sections = useMemo(() => documentSections(architecture), [architecture]); const pages = useMemo(() => writtenSections(sections), [sections]); const id = useId();
	const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(only ? [only] : pages.map(page => page.section.id))); const [drawn, setDrawn] = useState(!only); const [password, setPassword] = useState(newPassword);
	const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false); const [saved, setSaved] = useState(false); const [problem, setProblem] = useState('');
	const sent = useMemo(() => chosenSections(sections, chosen), [sections, chosen]); const secrets = useMemo(() => documentSecrets(sent), [sent]);
	const pick = (section: DocSection, on: boolean) => setChosen(before => { const next = new Set(before); if (on) { next.add(section.id); } else { next.delete(section.id); } return next; });
	const copy = () => { void navigator.clipboard.writeText(password.trim()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => setProblem('The password could not be copied. Select it and copy it by hand.')); };
	const save = async (event: FormEvent) => {
		event.preventDefault(); const wrong = chosen.size ? passwordProblem(password) : 'Choose at least one page.'; if (wrong) { setProblem(wrong); return; }
		setBusy(true); setProblem(''); setSaved(false);
		try {
			const refs = new Map([...architecture.resources, ...architecture.items].map(element => [element.id, pageRef(element)])); const made = new Date().toLocaleDateString('sv'); const title = only && chosen.size === 1 ? packedPages(sent, refs)[0].title : architecture.name;
			const pack = (image?: string) => packDocument({ title, made, pages: packedPages(sent, refs) }, { html: packedHtml(title, made, sent, refs, !!image), ...(image ? { picture: image } : {}) }, password);
			let file = await pack(drawn && picture ? await picture(withoutPages(architecture, new Set(pages.map(page => page.section.id).filter(page => !chosen.has(page))))) : undefined); let left = false;
			if (drawn && picture && file.length > maxFile) { file = await pack(); left = true; }
			if (file.length > maxFile) { throw new Error('This document is too large for one file. Choose fewer pages.'); }
			onFile(secureFileName, file); setSaved(true); if (left) { setProblem('The picture was left out, because it made the file too large.'); }
		} catch (error) { setProblem(error instanceof Error ? error.message : 'The file could not be made.'); }
		setBusy(false);
	};
	return <Box title="Send an encrypted document" about="Makes one file that opens in any web browser with the password. In CloudForge, its pages can be added to a design. Nothing is uploaded." onClose={onClose}>
		{pages.length ? <form className="secure-body" onSubmit={event => { void save(event); }}>
			<fieldset><legend>Pages to send</legend><div className="secure-pages">{pages.map(({ section, level }) => <label key={section.id} style={{ paddingLeft: level * 16 }}><input type="checkbox" checked={chosen.has(section.id)} onChange={event => pick(section, event.target.checked)}/><span>{section.title}</span><small>{section.type}</small></label>)}</div>
				{(pages.length > 1 || picture) && <div className="secure-row">{pages.length > 1 && <><button type="button" className="quiet-button" onClick={() => setChosen(new Set(pages.map(page => page.section.id)))}>All</button><button type="button" className="quiet-button" onClick={() => setChosen(new Set())}>None</button></>}{picture && <label className="secure-picture" title="Notes, cards and boards that are not ticked are left out of the picture"><input type="checkbox" checked={drawn} onChange={event => setDrawn(event.target.checked)}/>Include a picture of the design</label>}</div>}</fieldset>
			{secrets.length > 0 && <p className="secure-note"><TriangleAlert size={15} aria-hidden="true"/><span>These pages seem to hold {secretsText(secrets)}. It is encrypted with the rest, but everyone with the password can read it.</span></p>}
			<label htmlFor={id}>Password</label>
			<div className="secure-row"><input id={id} type="text" value={password} spellCheck={false} autoComplete="off" autoCapitalize="none" minLength={minPassword} aria-describedby={id + '-help'} onChange={event => { setPassword(event.target.value); setSaved(false); }}/><button type="button" className="quiet-button" onClick={copy}>{copied ? <Check size={14}/> : <ClipboardCopy size={14}/>}{copied ? 'Copied' : 'Copy'}</button><button type="button" className="quiet-button" onClick={() => { setPassword(newPassword()); setSaved(false); }}><RefreshCw size={14}/>New</button></div>
			<p id={id + '-help'} className="secure-help">Send the password another way than the file, for example by phone. CloudForge does not keep it, and nobody can recover it.</p>
			<footer><p role="status">{problem || (saved ? 'Keep the file somewhere you can send it from, and give the password separately.' : '')}</p><button type="button" className="quiet-button" onClick={onClose}>{saved ? 'Done' : 'Cancel'}</button><button type="submit" className="primary-button" aria-busy={busy || undefined} disabled={busy}><LockKeyhole size={14}/>{busy ? 'Encrypting…' : 'Save encrypted file'}</button></footer>
		</form> : <p className="secure-body">There are no written pages in this design yet. Add a documentation card, or write a page on any element.</p>}
	</Box>;
}

/** Opens an encrypted document that somebody sent. */
export function OpenDocument({ text, onAdd, onClose }: { text: string; onAdd: (pages: PackedDocument) => void; onClose: () => void }) {
	const [password, setPassword] = useState(''); const [shown, setShown] = useState(false); const [busy, setBusy] = useState(false); const [problem, setProblem] = useState(''); const [opened, setOpened] = useState<PackedDocument>(); const id = useId();
	const open = async (event: FormEvent) => { event.preventDefault(); setBusy(true); setProblem(''); const read = await openPackedDocument(text, password); setBusy(false); if ('problem' in read) { setProblem(read.problem); } else { setPassword(''); setOpened(read); } };
	return opened ? <Box title={opened.title} about={`${opened.pages.length} ${opened.pages.length === 1 ? 'page' : 'pages'}${opened.made ? `, made on ${new Date(opened.made + 'T12:00:00').toLocaleDateString()}` : ''}. Pages you add to the design are saved with it, without this password.`} onClose={onClose}>
		<div className="secure-body"><div className="secure-read">{opened.pages.map(page => <section key={page.ref}><h3>{page.title} <small>{page.type}</small></h3><Markdown text={page.body}/></section>)}</div>
			<footer><p/><button type="button" className="quiet-button" onClick={onClose}>Close</button><button type="button" className="primary-button" onClick={() => onAdd(opened)}>Add to this design</button></footer></div>
	</Box> : <Box title="Open an encrypted document" about="Enter the password you were given. The file is opened on this computer." onClose={onClose}>
		<form className="secure-body" onSubmit={event => { void open(event); }}><label htmlFor={id}>Password</label><input id={id} type={shown ? 'text' : 'password'} value={password} autoFocus required spellCheck={false} autoComplete="off" onChange={event => setPassword(event.target.value)}/>
			<label className="secure-picture"><input type="checkbox" checked={shown} onChange={event => setShown(event.target.checked)}/>Show password</label>
			<footer><p role="alert">{problem}</p><button type="button" className="quiet-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" aria-busy={busy || undefined} disabled={busy || !password.trim()}>{busy ? 'Opening…' : 'Open'}</button></footer></form>
	</Box>;
}
