// #region example
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';

const moreContrast = window.matchMedia('(prefers-contrast: more)');

const superdoc = new SuperDoc({
  selector: '#editor',
  document: '/sample.docx',
  ui: {
    toolbar: { container: '#toolbar' },
  },
  onReady: ({ superdoc: ready }) => {
    ready.setHighContrastMode(moreContrast.matches);
  },
});

moreContrast.addEventListener('change', (event) => {
  superdoc.setHighContrastMode(event.matches);
});
// #endregion

window.addEventListener('beforeunload', () => superdoc.destroy());
