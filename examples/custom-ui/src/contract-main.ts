import { createEditorUIContract } from 'superdoc/ui';
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';
import { bindBoldButton } from './bold-control';

const button = document.querySelector<HTMLButtonElement>('#contract-bold');
const status = document.querySelector<HTMLElement>('#contract-status');
if (!button || !status) throw new Error('The contract controls are missing.');

let stop: (() => void) | undefined;
const superdoc = new SuperDoc({
  selector: '#contract-editor',
  document: '/sample.docx',
  ui: { toolbar: false },
  onReady: ({ superdoc: readySuperDoc }) => {
    const contract = createEditorUIContract(readySuperDoc.ui);
    stop = bindBoldButton(contract, button, status);
    status.textContent = 'Select text to format it.';
    Object.assign(window, { contractSuperDoc: readySuperDoc });
  },
  onException: () => {
    status.textContent = 'The document could not be opened.';
  },
});

window.addEventListener('beforeunload', () => {
  stop?.();
  superdoc.destroy();
});
