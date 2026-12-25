import fs from 'fs';
import path from 'path';
import ts from 'typescript';

// A screen opened from a link, a push or a web reload has nothing to go back to, and `router.back()` then does nothing: the
// Back button is dead. Screens go back with `goBackOr(<the module's list>)` (auth-ui/lib/navigation), or ask
// `router.canGoBack()` first where they do more than navigate.
const FEATURES = path.resolve(__dirname, '..');

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);

    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });

const isRouterBack = (node: ts.Node): boolean => ts.isPropertyAccessExpression(node) && node.name.text === 'back' && /\brouter$/i.test(node.expression.getText());

/** Whether an `if` or `?:` around the node asks `canGoBack()`, with the node on the side it holds. */
const isGuarded = (node: ts.Node): boolean => {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isIfStatement(parent) && child === parent.thenStatement && parent.expression.getText().includes('canGoBack()')) return true;

    if (ts.isConditionalExpression(parent) && child === parent.whenTrue && parent.condition.getText().includes('canGoBack()')) return true;
  }

  return false;
};

const bareBacks = (fileName: string, text: string): string[] => {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];

  const visit = (node: ts.Node): void => {
    if (isRouterBack(node) && !isGuarded(node)) found.push(`${fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
};

describe('going back from a screen', () => {
  it('tells a guarded router.back() from a bare one', () => {
    expect(bareBacks('a.tsx', 'const back = () => router.back();')).toEqual(['a.tsx:1']);
    expect(bareBacks('a.tsx', 'const x = <A onBack={router.back} />;')).toEqual(['a.tsx:1']);
    expect(bareBacks('a.tsx', 'if (router.canGoBack()) router.push("/");\nelse router.back();')).toEqual(['a.tsx:2']);
    expect(bareBacks('a.tsx', 'if (router.canGoBack()) router.back();\nelse router.replace("/");')).toEqual([]);
    expect(bareBacks('a.tsx', 'const back = () => (router.canGoBack() ? router.back() : router.replace("/"));')).toEqual([]);
  });

  it('never relies on a bare router.back()', () => {
    const files = sourceFiles(FEATURES);

    expect(files.length).toBeGreaterThan(500);
    expect(files.flatMap((file) => bareBacks(path.relative(FEATURES, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')))).toEqual([]);
  });
});
