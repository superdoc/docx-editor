export interface NumberingLevel {
  format: 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman' | 'bullet' | 'custom';
  text: string;
  start: number;
  indent: {
    left: number;
    hanging: number;
  };
  alignment?: 'left' | 'center' | 'right';
}

export function formatListLabel(level: NumberingLevel, indices: number[]): { text: string; width: number } {
  const { format, text: template, start } = level;

  if (format === 'bullet' || format === 'custom') {
    return {
      text: template,
      width: estimateTextWidth(template),
    };
  }

  let result = template;
  for (let i = 0; i < indices.length; i++) {
    const placeholder = `%${i + 1}`;
    if (result.includes(placeholder)) {
      const formattedNum = formatNumber(indices[i] + start - 1, format);
      result = result.replace(placeholder, formattedNum);
    }
  }

  return {
    text: result,
    width: estimateTextWidth(result),
  };
}

export function computeListIndent(level: NumberingLevel): {
  labelWidth: number;
  hangingIndent: number;
  firstLineIndent: number;
} {
  const { indent } = level;

  return {
    labelWidth: Math.abs(indent.hanging),
    hangingIndent: indent.hanging,
    firstLineIndent: indent.left - Math.abs(indent.hanging),
  };
}

function formatNumber(num: number, format: NumberingLevel['format']): string {
  switch (format) {
    case 'decimal':
      return num.toString();

    case 'lowerLetter':
      return toLetter(num, false);

    case 'upperLetter':
      return toLetter(num, true);

    case 'lowerRoman':
      return toRoman(num).toLowerCase();

    case 'upperRoman':
      return toRoman(num);

    default:
      return num.toString();
  }
}

function toLetter(num: number, uppercase: boolean): string {
  let result = '';
  let n = num;

  while (n > 0) {
    const remainder = (n - 1) % 26;
    const char = String.fromCharCode((uppercase ? 65 : 97) + remainder);
    result = char + result;
    n = Math.floor((n - 1) / 26);
  }

  return result || (uppercase ? 'A' : 'a');
}

function toRoman(num: number): string {
  const lookup: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];

  let result = '';
  let remaining = num;

  for (const [value, numeral] of lookup) {
    while (remaining >= value) {
      result += numeral;
      remaining -= value;
    }
  }

  return result;
}

function estimateTextWidth(text: string): number {
  return text.length * 7;
}
