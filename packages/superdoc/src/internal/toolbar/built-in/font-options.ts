import type { ToolbarFontOption } from '../../../core/types/index.js';

export const normalizeFontOption = <T extends ToolbarFontOption>(option: T): T => {
  if (!option) return option;
  const fontFamily = option.props?.style?.fontFamily ?? option.label ?? option.key;
  return {
    ...option,
    props: {
      ...option.props,
      style: {
        ...option.props?.style,
        fontFamily,
      },
      'data-item': option.props?.['data-item'] ?? 'btn-fontFamily-option',
    },
  };
};
