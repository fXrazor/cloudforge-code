/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The web page around an encrypted document (securePackage.ts): it asks for the password, decrypts in the
// browser and shows the pages. It must work as a file opened from disk, so everything it needs is inside it,
// and its content security policy allows no connections and no script but its own.

const STYLE = `:root{color-scheme:light dark;--bg:#f4f6f9;--panel:#fff;--text:#1d2233;--muted:#5b6779;--border:#d9dfe8;--input:#eef1f5;--accent:#6741e8}
@media (prefers-color-scheme:dark){:root{--bg:#12151c;--panel:#1b1f29;--text:#e7ebf3;--muted:#a0abbd;--border:#323947;--input:#262c38;--accent:#a48cff}}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
main.lock{display:grid;place-items:center;min-height:100vh;padding:24px}main.lock form{width:min(420px,100%);padding:28px;border:1px solid var(--border);border-radius:14px;background:var(--panel)}
h1{margin:0 0 6px;font-size:20px;line-height:1.3}p{margin:.55em 0}form p{color:var(--muted);font-size:14px}label{display:block;margin:16px 0 6px;font-weight:600;font-size:14px}
input[type=password],input[type=text]{width:100%;min-height:44px;padding:0 12px;border:1px solid var(--border);border-radius:8px;background:var(--input);color:var(--text);font:16px ui-monospace,Consolas,monospace}
button{min-height:40px;padding:0 16px;border:1px solid var(--border);border-radius:8px;background:var(--panel);color:var(--text);font:600 14px system-ui,sans-serif;cursor:pointer}button.go{width:100%;margin-top:14px;min-height:44px;border-color:transparent;background:#6741e8;color:#fff}button:disabled{opacity:.6;cursor:default}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.show{display:flex;align-items:center;gap:8px;margin:10px 0 0;font-weight:400}#told{min-height:1.6em;color:#c22f2f}@media (prefers-color-scheme:dark){#told{color:#ff9a9a}}
.bar{position:sticky;top:0;z-index:2;display:flex;gap:8px;align-items:center;padding:10px 24px;border-bottom:1px solid var(--border);background:var(--panel)}.bar strong{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.read{display:grid;grid-template-columns:240px minmax(0,1fr);max-width:1080px;margin:0 auto}.read>nav{padding:28px 12px 28px 24px;font-size:13px}.read>nav h2{margin:0 0 8px;font-size:13px}.read>nav ul{margin:0;padding:0;list-style:none}.read>nav ul ul{padding-left:14px}.read>nav a{display:block;padding:3px 0;color:var(--muted);text-decoration:none}.read>nav a:hover{color:var(--accent)}
.read>article{padding:28px 24px 80px}.read>article>h1{margin-bottom:18px;font-size:28px}.picture{width:100%;height:auto;margin-bottom:24px;border:1px solid var(--border);border-radius:10px;background:#fff}section{scroll-margin-top:68px;margin-top:28px}section>header{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px}section>header h2{margin:0;font-size:20px}section section>header h2{font-size:17px}section>header small{color:var(--muted)}
@media (max-width:800px){.read{grid-template-columns:minmax(0,1fr)}.read>nav{display:none}.read>article{padding:20px 16px 60px}.bar{padding:10px 16px}}@media print{.bar,.read>nav{display:none}.read{display:block}body{background:#fff}}
.markdown>:first-child{margin-top:.4em}.markdown p,.markdown ul,.markdown ol,.markdown pre,.markdown blockquote,.markdown-table{margin:.6em 0}.markdown h3,.markdown h4,.markdown h5,.markdown h6{margin:1em 0 .3em;font-size:1.05em;line-height:1.3}.markdown [data-level="1"]{font-size:1.3em}.markdown [data-level="2"]{font-size:1.15em}
.markdown ul,.markdown ol{padding-left:1.5em}.markdown li.is-task{list-style:none;margin-left:-1.5em}.markdown li.is-task>label{display:flex;gap:.5em;align-items:baseline;margin:0;font-weight:400;font-size:inherit}.markdown code{padding:.1em .35em;border-radius:4px;background:var(--input);font-family:ui-monospace,Consolas,monospace;font-size:.92em}.markdown pre{padding:12px;border-radius:8px;background:var(--input);overflow-x:auto}.markdown pre code{padding:0;background:none;white-space:pre}
.markdown blockquote{margin-inline:0;padding-left:12px;border-left:3px solid var(--border);color:var(--muted)}a{color:var(--accent)}.markdown-table{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{padding:.35em .65em;border:1px solid var(--border);text-align:left;vertical-align:top}th{background:var(--input)}hr{border:0;border-top:1px solid var(--border)}
.markdown mark{padding:.05em .15em;border-radius:3px;background:color-mix(in srgb,var(--tint,#ffd43b) 42%,transparent);color:inherit}.markdown :is(td,th)[data-colour]{background:color-mix(in srgb,var(--tint) 18%,transparent)}.red,[data-colour=red]{--tint:#f03e3e}.orange,[data-colour=orange]{--tint:#f76707}.yellow,[data-colour=yellow]{--tint:#ffd43b}.green,[data-colour=green]{--tint:#37b24d}.blue,[data-colour=blue]{--tint:#1c7ed6}.purple,[data-colour=purple]{--tint:#7048e8}.grey,[data-colour=grey]{--tint:#868e96}
.callout{--tint:#1c7ed6;margin:.6em 0;padding:9px 14px;border-left:3px solid var(--tint);border-radius:6px;background:color-mix(in srgb,var(--tint) 9%,transparent)}.callout.is-tip{--tint:#2b8a3e}.callout.is-important{--tint:#7048e8}.callout.is-warning{--tint:#e67700}.callout.is-caution{--tint:#e03131}.callout>:last-child{margin-bottom:0}.callout-title{display:block;color:color-mix(in srgb,var(--tint) 80%,var(--text));font-size:.92em}
.code-comment{color:var(--muted);font-style:italic}.code-string{color:#2b8a3e}.code-number{color:#b3541e}.code-word{color:var(--accent)}@media (prefers-color-scheme:dark){.code-string{color:#8ce99a}.code-number{color:#ffc078}}`;

// Plain, old-fashioned script on purpose: it runs in whatever browser the other person has.
const SCRIPT = `(function(){
'use strict';
var get=function(id){return document.getElementById(id)},form=get('open'),field=get('password'),told=get('told'),go=get('go'),show=get('show');
var pack=JSON.parse(get('cloudforge-document').textContent);
var bytes=function(text){var raw=atob(text),out=new Uint8Array(raw.length);for(var i=0;i<raw.length;i++){out[i]=raw.charCodeAt(i)}return out};
if(!window.crypto||!crypto.subtle||!window.TextEncoder){told.textContent='This browser cannot open the document. Use a current version of Edge, Chrome, Firefox or Safari.';go.disabled=true;return}
show.addEventListener('change',function(){field.type=show.checked?'text':'password'});
form.addEventListener('submit',function(event){
event.preventDefault();if(go.disabled){return}
var text=new TextEncoder();go.disabled=true;go.textContent='Opening…';told.textContent='';
crypto.subtle.importKey('raw',text.encode(field.value.trim().normalize('NFKC')),'PBKDF2',false,['deriveKey']).then(function(secret){
return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes(pack.kdf.salt),iterations:pack.kdf.iterations},secret,{name:'AES-GCM',length:256},false,['decrypt'])}).then(function(key){
var head=[pack.format,pack.version,pack.kdf.name,pack.kdf.hash,pack.kdf.iterations,pack.kdf.salt,pack.cipher.name,pack.cipher.iv].join('|');
return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(pack.cipher.iv),additionalData:text.encode(head)},key,bytes(pack.data))}).then(function(plain){
var made=JSON.parse(new TextDecoder().decode(plain));field.value='';
document.title=made.title;get('title').textContent=made.title;get('read').innerHTML=made.view.html;
var picture=get('read').querySelector('.picture');if(picture&&made.view.picture){picture.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(made.view.picture)}
get('lock').hidden=true;get('document').hidden=false;window.scrollTo(0,0);get('title').focus()}).catch(function(){
go.disabled=false;go.textContent='Open';told.textContent='That password does not open this document.';field.select()})});
get('print').addEventListener('click',function(){window.print()});
get('close').addEventListener('click',function(){location.reload()});
})();`;

const hash = async (text: string) => { const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))); return `'sha256-${btoa(String.fromCharCode(...digest))}'`; };

/** `held` is the encrypted document as JSON. It is only base64 and fixed words, so it needs no escaping. */
export async function viewerPage(held: string): Promise<string> {
	if (held.includes('<')) { throw new Error('The encrypted document could not be written.'); }
	const policy = `default-src 'none'; script-src ${await hash(SCRIPT)}; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><title>Encrypted document</title><style>${STYLE}</style></head>
<body><main id="lock" class="lock"><form id="open"><h1>Encrypted document</h1><p>Enter the password you were given. The document is opened on this computer; nothing is sent.</p><label for="password">Password</label><input id="password" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus required><label class="show"><input id="show" type="checkbox">Show password</label><button id="go" class="go" type="submit">Open</button><p id="told" role="alert"></p><noscript><p>Open this file in a web browser. Previews in mail and chat apps cannot open it.</p></noscript></form></main>
<div id="document" hidden><header class="bar"><strong id="title" tabindex="-1"></strong><button id="print" type="button">Print</button><button id="close" type="button">Lock</button></header><div id="read" class="read"></div></div>
<script type="application/json" id="cloudforge-document">${held}</script><script>${SCRIPT}</script></body></html>
`;
}
