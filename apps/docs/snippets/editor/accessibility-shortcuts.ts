// #region example
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';

const superdoc = new SuperDoc({
  selector: '#editor',
  document: '/sample.docx',
  keyboardShortcuts: {
    bindings: {
      'select-table-mac': 'Ctrl+Shift+T',
      'header-focus': 'Ctrl+Alt+H',
      'footer-focus': 'Ctrl+Alt+F',
    },
  },
});
// #endregion

window.addEventListener('beforeunload', () => superdoc.destroy());
