let fontConfigVersion = 0;

export function getFontConfigVersion(): number {
  return fontConfigVersion;
}

export function bumpFontConfigVersion(): number {
  return (fontConfigVersion += 1);
}

export function __resetFontConfigVersion(): void {
  fontConfigVersion = 0;
}
