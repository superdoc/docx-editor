import { Bold, X } from 'lucide-react';
import type { SVGProps } from 'react';
import type { IconId } from 'superdoc';
import { SuperDocEditor } from '../../src/index';
import type { SuperDocEditorProps, SuperDocIcon } from '../../src/index';

const lucideCheck = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M20 6 9 17l-5-5"/></svg>';
const Dot = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox='0 0 8 8' {...props}>
    <circle cx='4' cy='4' r='4' />
  </svg>
);

const icons: Partial<Record<IconId, SuperDocIcon>> = { bold: Bold, close: X, add: Dot, 'accept-change': lucideCheck };

export const editors = [
  <SuperDocEditor ui={{ icons }} />,
  <SuperDocEditor
    ui={{ icons: { bold: Bold }, toolbar: { container: '#toolbar', icons: { italic: X, underline: lucideCheck } } }}
  />,
  <SuperDocEditor ui={false} />,
];

type Accepts<Value, Target> = [Value] extends [Target] ? true : false;
type Expect<Value extends true> = Value;
type UiProp = SuperDocEditorProps['ui'];

export type IconTypeChecks = [
  Expect<Accepts<{ icons: { bold: typeof Bold; 'accept-change': string } }, UiProp>>,
  Expect<Accepts<{ toolbar: { icons: { italic: typeof X } } }, UiProp>>,
  Expect<Accepts<typeof Dot, SuperDocIcon>>,
  Expect<Accepts<{ icons: { colorOption: typeof Bold } }, UiProp> extends false ? true : false>,
  Expect<Accepts<{ icons: { bold: number } }, UiProp> extends false ? true : false>,
  Expect<Accepts<(props: { label: string }) => null, SuperDocIcon> extends false ? true : false>,
];
