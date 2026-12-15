import fs from 'fs';
import path from 'path';
import ts from 'typescript';

// A radio's state is `checked` (aria-checked on the web). `selected` is not a radio state: React Native Web has no
// aria-selected for a radio and screen readers may not say which option is picked. Every element whose role is written
// as 'radio' sets `accessibilityState` with `checked` and never `selected` or `aria-selected`. A role passed in a
// variable (`accessibilityRole={mode}`) is not seen here; keep those components on `checked` by hand.
const ROOTS = [path.resolve(__dirname, '../../../..'), path.resolve(__dirname, '../../../../../apps/omni')];
const REPO = path.resolve(__dirname, '../../../../..');
const SKIP = new Set(['node_modules', '__tests__', 'dist', 'ios', 'android']);
const RADIO = /(['"])radio\1/;

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (SKIP.has(entry.name) ? [] : walk(path.join(dir, entry.name))) : /\.tsx$/.test(entry.name) ? [path.join(dir, entry.name)] : []));

const attribute = (element: ts.JsxOpeningLikeElement, names: string[]): ts.JsxAttribute | undefined =>
  element.attributes.properties.find((property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && names.includes(property.name.getText()));

/** The property names written in every object literal of an expression (both branches of a conditional count). */
const stateKeys = (node: ts.Node): string[] => {
  const keys: string[] = [];

  const visit = (child: ts.Node): void => {
    if (ts.isObjectLiteralExpression(child)) {
      for (const property of child.properties) {
        if ((ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && property.name) keys.push(property.name.getText());
      }
    }

    ts.forEachChild(child, visit);
  };

  visit(node);

  return keys;
};

const radioStateProblems = (file: string): string[] => {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const role = attribute(node, ['accessibilityRole', 'role'])?.initializer?.getText() ?? '';

      if (RADIO.test(role)) {
        const where = `${path.relative(REPO, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
        const state = attribute(node, ['accessibilityState'])?.initializer;
        const keys = state ? stateKeys(state) : [];

        if (!keys.includes('checked')) found.push(`${where} radio without accessibilityState.checked`);

        if (keys.includes('selected')) found.push(`${where} radio with accessibilityState.selected`);

        if (attribute(node, ['aria-selected'])) found.push(`${where} radio with aria-selected`);
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
};

describe('radio state source rule', () => {
  it('gives every radio a checked state and never a selected one', () => {
    expect(ROOTS.flatMap(walk).flatMap(radioStateProblems)).toEqual([]);
  });
});
