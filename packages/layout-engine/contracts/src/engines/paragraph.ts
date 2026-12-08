export interface ParagraphSpacing {
  before: number;
  after: number;
  line: number;
  lineUnit?: 'px' | 'multiplier';
  lineRule: 'auto' | 'exact' | 'atLeast';
}

export interface ParagraphIndent {
  left: number;
  right: number;
  firstLine: number;
  hanging: number;
}

export interface ParagraphStyleInput {
  spacing?: {
    before?: number;
    after?: number;
    line?: number;
    lineRule?: 'auto' | 'exact' | 'atLeast';
  };
  indent?: {
    left?: number;
    right?: number;
    firstLine?: number;
    hanging?: number;
  };
}

export interface NumberingStyleInput {
  indent?: {
    left?: number;
    hanging?: number;
  };
}

export function resolveSpacingIndent(
  style: ParagraphStyleInput,
  numbering?: NumberingStyleInput,
): { spacing: ParagraphSpacing; indent: ParagraphIndent } {
  const spacing: ParagraphSpacing = {
    before: style.spacing?.before ?? 0,
    after: style.spacing?.after ?? 0,
    line: style.spacing?.line ?? 12,
    lineRule: style.spacing?.lineRule ?? 'auto',
  };

  let indent: ParagraphIndent = {
    left: style.indent?.left ?? 0,
    right: style.indent?.right ?? 0,
    firstLine: style.indent?.firstLine ?? 0,
    hanging: style.indent?.hanging ?? 0,
  };

  if (numbering?.indent) {
    indent = {
      ...indent,
      left: numbering.indent.left ?? indent.left,
      hanging: numbering.indent.hanging ?? indent.hanging,
    };
  }

  return { spacing, indent };
}
