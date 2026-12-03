import { SuperDocEditor, type SuperDocEditorProps } from '@superdoc/react';
import '@superdoc/react/style.css';
import { Bold, Check, Italic, X } from 'lucide-react';

const ThinItalic = () => <Italic strokeWidth={1.5} />;

const ui = {
  icons: { bold: Bold, italic: ThinItalic, close: X, 'accept-change': Check, 'reject-change': X },
} satisfies SuperDocEditorProps['ui'];

export default function App() {
  return <SuperDocEditor document='/sample.docx' ui={ui} />;
}
