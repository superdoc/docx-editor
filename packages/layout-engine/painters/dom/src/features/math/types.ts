export type OmmlJsonNode = {
  name?: string;
  type?: string;
  attributes?: Record<string, string>;
  elements?: OmmlJsonNode[];
  text?: string;
};

export type MathObjectConverter = (
  node: OmmlJsonNode,
  doc: Document,
  convertChildren: (children: OmmlJsonNode[]) => DocumentFragment,
) => Node | null;
