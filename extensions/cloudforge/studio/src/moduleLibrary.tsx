import { createRoot } from 'react-dom/client';
import { ModuleImport, type ModuleReference } from './ModuleImport.tsx';
import { getVsCodeApi } from './webviewBridge.ts';
import './styles.css';
import './moduleLibrary.css';

const api = getVsCodeApi();
const root = createRoot(document.getElementById('root')!);
let session = 0;
function show(initial?: ModuleReference) {
	const send = (type: 'file' | 'remember' | 'canvas') => (reference: ModuleReference) => api?.postMessage({ type, reference });
	root.render(<main ref={() => { theme(); }} className="studio module-workbench">
		<ModuleImport key={++session} request={{ provider: initial?.provider ?? 'azure' }} taken={[]}
			workbench={{ initial, onFile: send('file'), onRemember: send('remember') }}
			onImport={send('canvas')} onClose={() => api?.postMessage({ type: 'closeLibrary' })} />
	</main>);
}
const theme = () => document.querySelector('.module-workbench')?.classList.toggle('theme-dark',
	document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast'));
new MutationObserver(theme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
window.addEventListener('message', event => {
	if (event.data?.type === 'pickPersonal') { show(event.data.initial); }
});
show();
api?.postMessage({ type: 'libraryReady' });
