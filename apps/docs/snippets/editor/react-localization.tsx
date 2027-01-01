import { useRef, useState } from 'react';
import { SuperDocEditor, type SuperDocRef, type SuperDocTranslations } from '@superdoc/react';
import '@superdoc/react/style.css';

const translations = {
  en: { 'toolbar.search': 'Find in contract' },
  'pt-BR': { 'toolbar.search': 'Buscar no contrato' },
} satisfies SuperDocTranslations;

type Session = { locale: string; document: string | Blob; mount: number };

export default function App() {
  const editor = useRef<SuperDocRef>(null);
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session>({ locale: 'en', document: '/sample.docx', mount: 0 });

  async function switchLanguage(locale: string) {
    setReady(false);
    try {
      const current = await editor.current?.getInstance()?.export({ exportType: ['docx'], triggerDownload: false });
      if (!(current instanceof Blob)) throw new Error('SuperDoc did not return a DOCX file.');
      setSession((previous) => ({ locale, document: current, mount: previous.mount + 1 }));
    } catch (error) {
      console.error('Could not switch the language.', error);
      setReady(true);
    }
  }

  return (
    <>
      <select
        aria-label='Language'
        value={session.locale}
        disabled={!ready}
        onChange={(event) => void switchLanguage(event.target.value)}
      >
        <option value='en'>English</option>
        <option value='pt-BR'>Português (Brasil)</option>
      </select>
      <SuperDocEditor
        key={session.mount}
        ref={editor}
        document={session.document}
        locale={session.locale}
        translations={translations}
        onReady={() => setReady(true)}
      />
    </>
  );
}
