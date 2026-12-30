export type CssToken = {
  css: string;
  fallback: string;
};

export const cssToken = (varName: string, fallback: string): CssToken => ({
  css: `var(${varName}, ${fallback})`,
  fallback,
});
