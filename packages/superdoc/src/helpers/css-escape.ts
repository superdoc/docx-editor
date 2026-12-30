function escapeCssStringCharacter(character: string): string {
  if (character === '\n') return '\\a ';
  if (character === '\r') return '\\d ';
  if (character === '\f') return '\\c ';
  return `\\${character}`;
}

export function escapeCssAttributeValue(value: string): string {
  if (globalThis.CSS?.escape) return globalThis.CSS.escape(value);
  return value.replace(/['"\\\n\r\f]/g, escapeCssStringCharacter);
}
