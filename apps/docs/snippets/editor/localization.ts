import { SuperDoc, type SuperDocTranslations } from 'superdoc';
import 'superdoc/style.css';

const translations = {
  en: { 'toolbar.search': 'Find in contract' },
  'pt-BR': { 'toolbar.search': 'Buscar no contrato' },
} satisfies SuperDocTranslations;

const superdoc = new SuperDoc({
  selector: '#editor',
  document: '/sample.docx',
  locale: navigator.languages,
  translations,
});

window.addEventListener('beforeunload', () => superdoc.destroy());
