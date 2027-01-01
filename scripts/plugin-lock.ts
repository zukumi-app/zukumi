import ts from 'typescript';

/** Part of the lock, as people read it if a browser does not let it work. No build changes a text. */
const lockText = 'A worker for plugins cannot give up';

/**
 * Lists what a built worker for plugins runs before its lock. A bundler puts all modules in one file
 * and may change their order. A plugin that runs first could keep what the lock takes away.
 */
export function findCodeBeforeLock(path: string, source: string): string[] {
  const { statements } = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const lock = statements.findIndex(
    (statement) => isLoop(statement) && statement.getText().includes(lockText),
  );
  if (lock === -1) return [`${path} has no lock for plugins`];
  const until = statements.slice(0, lock + 1);
  const before = until.filter((statement) =>
    statement === statements[lock] && isLoop(statement)
      ? !beginsIdle(statement)
      : !isIdle(statement),
  );
  // Runs before everything else, wherever it stands.
  const imports = statements.filter(
    (statement) => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement),
  );
  return [...new Set([...before, ...imports])].map(
    (statement) => `${path} runs this before the lock for plugins: ${beginningOf(statement)}`,
  );
}

function isLoop(statement: ts.Statement): statement is ts.WhileStatement | ts.ForStatement {
  return ts.isWhileStatement(statement) || ts.isForStatement(statement);
}

/** Whether a statement only prepares something. Everything unknown counts as running. */
function isIdle(statement: ts.Statement): boolean {
  if (ts.isFunctionDeclaration(statement) || ts.isEmptyStatement(statement)) return true;
  if (!ts.isVariableStatement(statement)) return false;
  return areFixed(statement.declarationList);
}

/** All that the lock calls up to the first thing it takes away. */
const callsOfLock = /^(?:Reflect\.(?:ownKeys|getPrototypeOf|deleteProperty)|[\w$]+\.has)$/;

/** A build also moves what stands before a loop into it. */
function beginsIdle(loop: ts.WhileStatement | ts.ForStatement): boolean {
  const calls = runningIn(loop.statement);
  const first = calls.findIndex((call) => call.endsWith('.deleteProperty'));
  const until = [...runningIn(conditionOf(loop)), ...calls.slice(0, first + 1)];
  return first !== -1 && until.every((call) => callsOfLock.test(call)) && hasIdleHead(loop);
}

function conditionOf(loop: ts.WhileStatement | ts.ForStatement): ts.Node | undefined {
  return ts.isWhileStatement(loop) ? loop.expression : loop.condition;
}

/** What a part of the lock calls or creates, in the order in which it is written. */
function runningIn(node: ts.Node | undefined): string[] {
  if (node === undefined) return [];
  const isRunning =
    ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node);
  const own = isRunning ? [ts.isTaggedTemplateExpression(node) ? 'a tag' : nameOf(node)] : [];
  return [...own, ...node.getChildren().flatMap(runningIn)];
}

const nameOf = ({ expression }: ts.CallExpression | ts.NewExpression): string =>
  expression.getText();

function hasIdleHead(loop: ts.WhileStatement | ts.ForStatement): boolean {
  if (ts.isWhileStatement(loop) || loop.initializer === undefined) return true;
  return ts.isVariableDeclarationList(loop.initializer) && areFixed(loop.initializer);
}

function areFixed({ declarations }: ts.VariableDeclarationList): boolean {
  return declarations.every(
    ({ name, initializer }) =>
      ts.isIdentifier(name) && (initializer === undefined || isFixed(initializer)),
  );
}

const simpleKinds: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
]);

function isFixedProperty(property: ts.ObjectLiteralElementLike): boolean {
  if (property.name !== undefined && ts.isComputedPropertyName(property.name)) return false;
  return (
    ts.isMethodDeclaration(property) ||
    (ts.isPropertyAssignment(property) && isFixed(property.initializer))
  );
}

/** Whether a value is written down as it is, without asking anybody for it. */
function isFixed(value: ts.Expression): boolean {
  if (ts.isLiteralExpression(value) || ts.isFunctionLike(value)) return true;
  if (ts.isArrayLiteralExpression(value)) return value.elements.every(isFixed);
  if (ts.isPrefixUnaryExpression(value)) return ts.isLiteralExpression(value.operand);
  if (ts.isObjectLiteralExpression(value)) return value.properties.every(isFixedProperty);
  if (simpleKinds.has(value.kind)) return true;
  if (ts.isSpreadElement(value)) return isFixed(value.expression);
  return isPartOfLock(value);
}

/** The names that stay, and the worker itself. */
function isPartOfLock(value: ts.Expression): boolean {
  if (ts.isIdentifier(value)) return value.text === 'self';
  return (
    ts.isNewExpression(value) &&
    value.expression.getText() === 'Set' &&
    (value.arguments ?? []).every(isFixed)
  );
}

function beginningOf(statement: ts.Statement): string {
  return statement.getText().slice(0, 80);
}
