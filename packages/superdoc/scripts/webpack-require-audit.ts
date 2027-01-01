import ts from 'typescript';

function declaresRequire(scope: ts.Node): boolean {
  if (ts.isFunctionLike(scope) && scope.parameters.some((parameter) => isRequireName(parameter.name))) return true;
  const statements = ts.isSourceFile(scope) || ts.isBlock(scope) ? scope.statements : [];
  return statements.some(
    (statement) =>
      (ts.isFunctionDeclaration(statement) && statement.name?.text === 'require') ||
      (ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some((declaration) => isRequireName(declaration.name))),
  );
}

function isRequireName(name: ts.BindingName): boolean {
  return ts.isIdentifier(name) && name.text === 'require';
}

const requireMembersWebpackSupports = new Set(['cache', 'main']);

function isSupportedRequireMember(member: ts.PropertyAccessExpression): boolean {
  if (requireMembersWebpackSupports.has(member.name.text)) return true;
  if (member.name.text !== 'resolve') return false;
  const { parent } = member;
  return (
    ts.isTypeOfExpression(parent) ||
    (ts.isCallExpression(parent) && parent.expression === member && parent.arguments.length === 1)
  );
}

function isMemberName(node: ts.Identifier): boolean {
  const { parent } = node;
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  );
}

function isFreeRequireReference(node: ts.Identifier): boolean {
  const { parent } = node;
  if (isMemberName(node)) return false;
  for (let scope: ts.Node | undefined = parent; scope; scope = scope.parent) {
    if (declaresRequire(scope)) return false;
  }
  return true;
}

export function findUnanalyzableRequires(source: string): string[] {
  const file = ts.createSourceFile('chunk.cjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === 'require' && isFreeRequireReference(node)) {
      const { parent } = node;
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      if (ts.isCallExpression(parent) && parent.expression === node) {
        if (parent.arguments.length !== 1)
          found.push(`line ${line}: require() with ${parent.arguments.length} arguments`);
      } else if (
        !ts.isTypeOfExpression(parent) &&
        !(ts.isPropertyAccessExpression(parent) && parent.expression === node && isSupportedRequireMember(parent))
      ) {
        found.push(`line ${line}: require used as a value`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
