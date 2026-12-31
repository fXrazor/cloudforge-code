/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowUpRight, Braces, Code2, Pencil, TriangleAlert, Unlink, X } from 'lucide-react';
import { ConfiguredValue, NameSuffix, type ConfiguredValueProps } from './ConfiguredValue.tsx';
import { FieldDescription } from './FieldDescription.tsx';
import type { AttrDef } from './cloudlab-core/catalog/index.ts';
import { fieldLabel } from './fieldLabel.ts';
import { resourceDefinition } from './fixture.ts';
import { evaluateCidrExpression } from './networkAddressing.ts';
import { editableNameSuffix, parseStructuredExpression } from './structuredExpression.ts';
import { expressionPreview, expressionSummary } from './terraformExpression.ts';
import { foreignReferenceWarning } from './referenceChoices.ts';

/** True inside the large configuration form, which edits every value in place. */
export const FullFormContext = createContext(false);

export type TerraformFieldValue = { expression: string; onConfigure?: () => void; onUnlink?: () => void } & Omit<ConfiguredValueProps, 'expression'>;

/**
 * A field whose value Terraform works out. The side panel shows one line, what it uses and Edit, and Edit
 * opens a dialog with the rest. The large configuration form has room, so the same editor is part of the
 * form there: never a dialog on top of that dialog (Dale, 24 Dec).
 */
export function TerraformField({ id, labelId, name, definition, terraform, alternatives, docsUrl, resolvedValue }: { id: string; labelId: string; name: string; definition?: AttrDef; terraform: TerraformFieldValue; /** Other ways to fill the field, such as an existing cloud resource. */ alternatives?: ReactNode; docsUrl?: string; /** What a reference comes to, when it is known. */ resolvedValue?: string }) {
	const inline = useContext(FullFormContext);
	const [open, setOpen] = useState(false);
	const row = useRef<HTMLDivElement>(null);
	const edit = useRef<HTMLButtonElement>(null);
	const { expression, architecture, onChange, onRevealResource, owner, liveSchemas } = terraform;
	const preview = architecture && (expressionPreview(expression, architecture.variables) ?? evaluateCidrExpression(expression, architecture.variables));
	const foreign = owner && architecture ? foreignReferenceWarning(architecture, owner, expression, definition, liveSchemas) : undefined;
	const summary = expressionSummary(expression, architecture ?? { resources: [] }, preview);
	const suffix = definition?.name === 'name' && onChange ? editableNameSuffix(expression, parseStructuredExpression(expression)) : undefined;
	const target = summary.resource;
	const label = fieldLabel(name);
	return <div className="terraform-configured" id={id} ref={row} role="group" aria-labelledby={labelId} aria-describedby={id + '-help'}>
		{suffix && onChange && <NameSuffix key={expression} suffix={suffix} onChange={onChange}/>}
		<div className="configured-row">
			{target ? <img src={'./assets/' + resourceDefinition(target).icon} alt=""/> : <Braces size={14} aria-hidden="true"/>}
			<span className="configured-row-text" title={expression}>{summary.code ? <code>{summary.title}</code> : <strong>{summary.title}</strong>}{summary.detail && <small>{summary.code && preview !== undefined ? '= ' : ''}{summary.detail}</small>}{resolvedValue && preview === undefined && <small>= {resolvedValue}</small>}</span>
			{target && onRevealResource && <button type="button" className="configured-row-open" aria-label={'Open ' + summary.title} title={'Open ' + summary.title} onClick={() => onRevealResource(target.id)}><ArrowUpRight size={14} aria-hidden="true"/></button>}
			{!inline && <button ref={edit} type="button" className="quiet-button configured-row-edit" aria-haspopup="dialog" aria-label={'Edit ' + label} title="See where this value comes from, or change it" onClick={() => setOpen(true)}><Pencil size={12} aria-hidden="true"/>Edit</button>}
		</div>
		{summary.missing && architecture && <p className="configured-row-missing"><TriangleAlert size={13} aria-hidden="true"/>{summary.missing}</p>}
		{foreign && <p className="configured-row-missing"><TriangleAlert size={13} aria-hidden="true"/>{foreign}</p>}
		{inline && <div className="field-editor-inline">
			<ConfiguredValue {...terraform} definition={definition} inline alternatives={alternatives} onClose={() => { /* Part of the form: nothing to close. */ }}/>
			<FieldEditorActions terraform={terraform}/>
		</div>}
		{open && !inline && <FieldEditorDialog name={name} definition={definition} terraform={terraform} alternatives={alternatives} docsUrl={docsUrl} container={row.current?.closest<HTMLElement>('dialog') ?? row.current?.closest<HTMLElement>('.studio') ?? null} onClose={() => setOpen(false)} onClosed={() => edit.current?.focus()}/>}
	</div>;
}

function FieldEditorDialog({ name, definition, terraform, alternatives, docsUrl, container, onClose, onClosed }: { name: string; definition?: AttrDef; terraform: TerraformFieldValue; alternatives?: ReactNode; docsUrl?: string; container: HTMLElement | null; onClose: () => void; /** Focus goes back to the form. */ onClosed: () => void }) {
	const { onConfigure, onUnlink, onRevealResource, onManageVariables, ...value } = terraform;
	return <Dialog.Root open onOpenChange={next => { if (!next) { onClose(); } }}>
		<Dialog.Portal container={container}>
			<Dialog.Overlay className="offering-overlay"/>
			<Dialog.Content className="offering-dialog field-editor-dialog" onCloseAutoFocus={event => { event.preventDefault(); onClosed(); }} onKeyDown={event => event.stopPropagation()}>
				<header className="offering-header">
					<div>
						<Dialog.Title>{fieldLabel(name)}</Dialog.Title>
						<Dialog.Description className="field-help">Terraform works this value out when it runs.</Dialog.Description>
					</div>
					<Dialog.Close className="icon-button" aria-label="Close"><X size={16}/></Dialog.Close>
				</header>
				<div className="field-editor-body">
					<ConfiguredValue {...value} definition={definition} alternatives={alternatives} onClose={onClose} onRevealResource={onRevealResource && (id => { onClose(); onRevealResource(id); })} onManageVariables={onManageVariables && (() => { onClose(); onManageVariables(); })}/>
					<details className="field-editor-about"><summary>About this field</summary><FieldDescription name={name} definition={definition} docsUrl={docsUrl}/></details>
				</div>
				{(onConfigure || onUnlink) && <footer className="field-editor-footer"><FieldEditorActions terraform={terraform} onLeave={onClose}/></footer>}
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>;
}

function FieldEditorActions({ terraform, onLeave }: { terraform: TerraformFieldValue; onLeave?: () => void }) {
	const { onConfigure, onUnlink } = terraform;
	return onConfigure || onUnlink ? <div className="field-editor-actions">
		{onConfigure && <button type="button" className="code-action" onClick={() => { onLeave?.(); onConfigure(); }}><Code2 size={14} aria-hidden="true"/>Edit in Terraform</button>}
		{onUnlink && <UnlinkTerraform expression={terraform.expression} onUnlink={onUnlink}/>}
	</div> : null;
}

/** Hands a field back to the form: removes its Terraform expression from the draft only. */
function UnlinkTerraform({ expression, onUnlink }: { expression: string; onUnlink: () => void }) {
	const [asking, setAsking] = useState(false);
	if (!asking) { return <button type="button" className="code-action terraform-unlink" onClick={() => setAsking(true)}><Unlink size={14} aria-hidden="true"/>Use my own value</button>; }
	return <div className="terraform-unlink-confirm" role="alertdialog" aria-label="Use my own value">
		<p className="field-help">This removes <code>{expression}</code> so you can type a value, or pick a variable or resource, in the form.</p>
		<div className="terraform-unlink-actions"><button type="button" className="code-action" onClick={() => { setAsking(false); onUnlink(); }}>Remove expression</button><button type="button" className="code-action" onClick={() => setAsking(false)}>Cancel</button></div>
	</div>;
}
