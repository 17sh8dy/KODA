/**
 * Syntax helpers for JavaScript that declares and exports by assignment (ADR 0012):
 * `module.exports = …`, `exports.name = …`, `Name.prototype.method = …`.
 */
import ts from "typescript";

const isModuleExports = (n: ts.Node): boolean =>
  ts.isPropertyAccessExpression(n) && n.name.text === "exports" && ts.isIdentifier(n.expression) && n.expression.text === "module";

const isAssignment = (n: ts.Node): n is ts.BinaryExpression => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken;

/** "module" for `module.exports`, the name node for `exports.name` or `module.exports.name`. */
export function exportTarget(left: ts.Node): "module" | ts.Identifier | undefined {
  if (isModuleExports(left)) return "module";
  if (!ts.isPropertyAccessExpression(left) || !ts.isIdentifier(left.name)) return undefined;
  const owner = left.expression;
  return isModuleExports(owner) || (ts.isIdentifier(owner) && owner.text === "exports") ? left.name : undefined;
}

/** `Owner.prototype.name` → owner and name. */
export function prototypeMember(left: ts.Node): { readonly owner: string; readonly name: ts.Identifier } | undefined {
  if (!ts.isPropertyAccessExpression(left) || !ts.isIdentifier(left.name)) return undefined;
  const proto = left.expression;
  if (!ts.isPropertyAccessExpression(proto) || proto.name.text !== "prototype" || !ts.isIdentifier(proto.expression)) return undefined;
  return { owner: proto.expression.text, name: left.name };
}

/** A `require` call with one argument, or a property read directly from it. */
export function isRequireCall(n: ts.Expression): boolean {
  const call = ts.isPropertyAccessExpression(n) ? n.expression : n;
  return ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === "require" && call.arguments.length === 1;
}

/** The function a variable or an assigned property holds, if it is written there. */
export function assignedFunction(node: ts.Node): ts.FunctionExpression | ts.ArrowFunction | undefined {
  const value = ts.isVariableDeclaration(node)
    ? node.initializer
    : ts.isPropertyAccessExpression(node) && isAssignment(node.parent) && node.parent.left === node
      ? node.parent.right
      : undefined;
  return value && (ts.isFunctionExpression(value) || ts.isArrowFunction(value)) ? value : undefined;
}

/** The statement that consists only of the assignment `node` belongs to. */
export function statementOf(node: ts.Node): ts.Node | undefined {
  const assignment = ts.isBinaryExpression(node) ? node : node.parent;
  return isAssignment(assignment) && ts.isExpressionStatement(assignment.parent) ? assignment.parent : undefined;
}

/** For an export that only passes on another symbol (`module.exports = { a }`, `exports.a = a`): that symbol's identifier. */
export function linkedIdentifier(declaration: ts.Node): ts.Identifier | undefined {
  if (ts.isShorthandPropertyAssignment(declaration) || ts.isPropertyAssignment(declaration)) {
    const assignment = declaration.parent.parent;
    if (!isAssignment(assignment) || !isModuleExports(assignment.left)) return undefined;
    if (ts.isShorthandPropertyAssignment(declaration)) return declaration.name;
    return ts.isIdentifier(declaration.initializer) ? declaration.initializer : undefined;
  }
  const assignment = ts.isPropertyAccessExpression(declaration) ? declaration.parent : declaration;
  if (!isAssignment(assignment) || !exportTarget(assignment.left)) return undefined;
  return ts.isIdentifier(assignment.right) ? assignment.right : undefined;
}

/** Names of top-level declarations that a file exports in a separate statement. */
export function exportedNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sf.statements) {
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) names.add(statement.expression.text);
    else if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) names.add((element.propertyName ?? element.name).text);
    } else if (ts.isExpressionStatement(statement) && isAssignment(statement.expression) && exportTarget(statement.expression.left)) {
      const { right } = statement.expression;
      if (ts.isIdentifier(right)) names.add(right.text);
      else if (ts.isObjectLiteralExpression(right)) {
        for (const property of right.properties) {
          if (ts.isShorthandPropertyAssignment(property)) names.add(property.name.text);
          else if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.initializer)) names.add(property.initializer.text);
        }
      }
    }
  }
  return names;
}
