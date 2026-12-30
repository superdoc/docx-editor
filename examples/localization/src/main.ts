import { SuperDoc, type SuperDocTranslations } from 'superdoc';
import 'superdoc/style.css';

const picker = document.querySelector<HTMLSelectElement>('#language');

if (!picker) throw new Error('The language picker is missing.');

const pickerValues = { en: 'en', pt: 'pt-BR' } as const;

const translations = {
  en: { 'toolbar.search': 'Find in contract' },
  'pt-BR': { 'toolbar.search': 'Buscar no contrato' },
} satisfies SuperDocTranslations;

function pickerValueFor(tags: readonly string[]): string {
  for (const tag of tags) {
    const language = tag.split('-')[0]?.toLowerCase();
    if (language === 'en' || language === 'pt') return pickerValues[language];
  }
  return pickerValues.en;
}

const open = (locale: string | readonly string[], source: string | Blob): SuperDoc => {
  picker.disabled = true;
  return new SuperDoc({
    selector: '#editor',
    document: source,
    locale,
    translations,
    ui: {
      toolbar: { container: '#toolbar' },
      search: true,
    },
    onReady: () => {
      picker.disabled = false;
    },
    onContentError: ({ error }) => {
      console.error('SuperDoc could not open the document.', error);
    },
    onException: ({ error }) => {
      console.error('SuperDoc could not open the document.', error);
    },
  });
};

picker.value = pickerValueFor(navigator.languages);
let superdoc = open(navigator.languages, '/sample.docx');

picker.addEventListener('change', async () => {
  picker.disabled = true;
  try {
    const current = await superdoc.export({ exportType: ['docx'], triggerDownload: false });
    if (!(current instanceof Blob)) throw new Error('SuperDoc did not return a DOCX blob.');
    superdoc.destroy();
    superdoc = open(picker.value, current);
  } catch (error) {
    console.error('SuperDoc could not switch the language.', error);
    picker.disabled = false;
  }
});

window.addEventListener('beforeunload', () => superdoc.destroy());
