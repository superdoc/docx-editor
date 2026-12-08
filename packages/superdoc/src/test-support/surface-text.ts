const RECORDED_ATTRIBUTES = [
  'lang',
  'role',
  'aria-label',
  'aria-roledescription',
  'aria-pressed',
  'aria-checked',
  'title',
  'placeholder',
  'alt',
  'data-linked-style-id',
] as const;

const UNRECORDED_ELEMENTS = new Set(['svg', 'script', 'style', 'template']);

function ownText(element: Element): string {
  return [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function elementName(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const className = element.classList[0];
  return className ? `${tag}.${className}` : tag;
}

function recordedAttributes(element: Element): string[] {
  return RECORDED_ATTRIBUTES.flatMap((name) => {
    const value = element.getAttribute(name);
    return value === null ? [] : [`${name}=${JSON.stringify(value)}`];
  });
}

export function recordSurfaceText(root: Element): string {
  const lines: string[] = [];
  const visit = (element: Element, depth: number) => {
    if (UNRECORDED_ELEMENTS.has(element.tagName.toLowerCase())) return;
    const attributes = recordedAttributes(element);
    const text = ownText(element);
    const recorded = attributes.length > 0 || text !== '';
    if (recorded) {
      const parts = [elementName(element), ...attributes, ...(text ? [JSON.stringify(text)] : [])];
      lines.push(`${'  '.repeat(depth)}${parts.join(' ')}`);
    }
    for (const child of element.children) visit(child, recorded ? depth + 1 : depth);
  };
  visit(root, 0);
  return `${lines.join('\n')}\n`;
}
