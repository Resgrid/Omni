import fs from 'fs';
import path from 'path';
import ts from 'typescript';

// React Native Web drops `accessibilityState`. `@resgrid/ui`'s Pressable and Button pass it on as aria props
// (`ariaStateProps`); a pressable taken straight from 'react-native' does not, so it sets them itself: `aria-checked` for
// a checked state, `aria-selected` for a selected tab and `aria-pressed` for a selected button. Only a role written as a
// literal is seen here.
const ROOTS = [path.resolve(__dirname, '../../../..'), path.resolve(__dirname, '../../../../../apps/omni')];
const REPO = path.resolve(__dirname, '../../../../..');
const SKIP = new Set(['node_modules', '__tests__', 'dist', 'ios', 'android']);
const RAW_PRESSABLES = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback']);

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (SKIP.has(entry.name) ? [] : walk(path.join(dir, entry.name))) : /\.tsx$/.test(entry.name) ? [path.join(dir, entry.name)] : []));

const attribute = (element: ts.JsxOpeningLikeElement, name: string): ts.JsxAttribute | undefined =>
  element.attributes.properties.find((property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name);

/** The local names of the pressables a file imports from 'react-native'. */
const rawPressableNames = (source: ts.SourceFile): Set<string> => {
  const names = new Set<string>();

  for (const statement of source.statements) {
    const bindings = ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === 'react-native' ? statement.importClause?.namedBindings : undefined;

    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (RAW_PRESSABLES.has((element.propertyName ?? element.name).text)) names.add(element.name.text);
      }
    }
  }

  return names;
};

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

const literalRole = (element: ts.JsxOpeningLikeElement): string | undefined => {
  const initializer = (attribute(element, 'role') ?? attribute(element, 'accessibilityRole'))?.initializer;

  return initializer && ts.isStringLiteral(initializer) ? initializer.text : undefined;
};

const rawPressableProblems = (file: string): string[] => {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const raw = rawPressableNames(source);
  const found: string[] = [];

  const visit = (node: ts.Node): void => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && raw.has(node.tagName.getText())) {
      const state = attribute(node, 'accessibilityState')?.initializer;
      const keys = state ? stateKeys(state) : [];
      const role = literalRole(node);
      const where = `${path.relative(REPO, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;

      if (keys.includes('checked') && !attribute(node, 'aria-checked')) found.push(`${where} checked state without aria-checked`);

      if (keys.includes('selected') && role === 'tab' && !attribute(node, 'aria-selected')) found.push(`${where} selected tab without aria-selected`);

      if (keys.includes('selected') && role === 'button' && !attribute(node, 'aria-pressed')) found.push(`${where} selected button without aria-pressed`);
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
};

describe('raw pressable state source rule', () => {
  it('gives every react-native pressable with a checked or selected state the aria prop the web reads', () => {
    expect(ROOTS.flatMap(walk).flatMap(rawPressableProblems)).toEqual([]);
  });
});
