import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';

const open = (locale: string | readonly string[], document: string | Blob) =>
  new SuperDoc({ selector: '#editor', document, locale });

let superdoc = open(navigator.languages, '/sample.docx');

export async function switchLanguage(locale: string): Promise<void> {
  const current = await superdoc.export({ exportType: ['docx'], triggerDownload: false });
  if (!(current instanceof Blob)) throw new Error('SuperDoc did not return a DOCX file.');
  superdoc.destroy();
  superdoc = open(locale, current);
}
