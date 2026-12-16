// #region example
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';

const superdoc = new SuperDoc({
  selector: '#editor',
  document: '/sample.docx',
  viewOptions: { layout: 'web' },
});
// #endregion

window.addEventListener('beforeunload', () => superdoc.destroy());
