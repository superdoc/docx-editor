export type DescriptionPart = { kind: 'text'; text: string } | { kind: 'link'; text: string; url: string };

const inlineLink = /\[([^\]]+)\]\(((?:https:\/\/|\/)[^)\s]+)\)/gu;

export function descriptionParts(description: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  let cursor = 0;
  for (const match of description.matchAll(inlineLink)) {
    if (match.index > cursor) parts.push({ kind: 'text', text: description.slice(cursor, match.index) });
    parts.push({ kind: 'link', text: match[1], url: match[2] });
    cursor = match.index + match[0].length;
  }
  if (cursor < description.length) parts.push({ kind: 'text', text: description.slice(cursor) });
  return parts;
}

export function plainDescription(description: string | undefined) {
  return description?.replace(inlineLink, '$1');
}
