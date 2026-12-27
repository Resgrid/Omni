import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

// TypeScript checks an import against `x.ts`, but Metro bundles `x.web.ts` (or `x.native.ts`, …) when there is one. A name
// the twin does not export type-checks, passes the tests that run on `x.ts`, and is `undefined` in the shipped app
// (`setStreamAudioActive` was missing from `audio-session.web.ts`: scanner streams and the logout teardown failed on web).
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'ios', 'android', '__tests__', 'e2e']);

/** Per platform: the suffixes Metro tries before the plain file, and those it never bundles. */
const PLATFORMS = [
  { name: 'web', suffixes: ['.web'], foreign: /\.(native|ios|android)\.tsx?$/ },
  { name: 'ios', suffixes: ['.ios', '.native'], foreign: /\.(web|android)\.tsx?$/ },
  { name: 'android', suffixes: ['.android', '.native'], foreign: /\.(web|ios)\.tsx?$/ },
];

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIPPED_FOLDERS.has(entry.name) ? [] : walk(path.join(dir, entry.name));

    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path.join(dir, entry.name)] : [];
  });

const files = new Set(['packages', 'apps/omni'].flatMap((dir) => walk(path.join(REPO_ROOT, dir))));
const relative = (file: string): string => path.relative(REPO_ROOT, file).replace(/\\/g, '/');

const firstFile = (candidates: string[]): string | undefined => candidates.find((file) => files.has(file));
const withExtensions = (stem: string): string[] => [`${stem}.ts`, `${stem}.tsx`];

/** The platform's own file for an import, or undefined when Metro takes the plain file TypeScript already checked. */
const twinOf = (stem: string, suffixes: string[]): string | undefined => firstFile(suffixes.flatMap((suffix) => [...withExtensions(`${stem}${suffix}`), ...withExtensions(path.join(stem, `index${suffix}`))]));

const plainFileOf = (stem: string): string | undefined => firstFile([...withExtensions(stem), ...withExtensions(path.join(stem, 'index'))]);

/** The path an import points at, without its extension; undefined for a third-party package. */
const stemOf = (importer: string, specifier: string): string | undefined => {
  if (specifier.startsWith('.')) return path.resolve(path.dirname(importer), specifier);
  const [, name, rest] = /^@resgrid\/([^/]+)(?:\/(.+))?$/.exec(specifier) ?? [];

  return name ? path.join(REPO_ROOT, 'packages', name, 'src', rest ?? 'index') : undefined;
};

const parsed = new Map<string, ts.SourceFile>();

const parse = (file: string): ts.SourceFile => {
  const source = parsed.get(file) ?? ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.ESNext);
  parsed.set(file, source);

  return source;
};

const hasModifier = (node: ts.Statement, kind: ts.SyntaxKind): boolean => (ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind) : false);

const specifierOf = (node: ts.ImportDeclaration | ts.ExportDeclaration): string | undefined => (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : undefined);

const declaredNames = (node: ts.Statement): string[] => {
  if (ts.isVariableStatement(node)) return node.declarationList.declarations.flatMap(({ name }) => (ts.isIdentifier(name) ? [name.text] : []));

  if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) return node.name ? [node.name.text] : [];

  return [];
};

/** The names a module exports at runtime (no types), following `export *` as the platform resolves it. */
const runtimeExports = (file: string, suffixes: string[]): Set<string> => {
  const names = new Set<string>();

  for (const node of parse(file).statements) {
    if (ts.isExportAssignment(node)) names.add('default');
    else if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly) continue;
      const stem = stemOf(file, specifierOf(node) ?? '');

      if (node.exportClause && ts.isNamedExports(node.exportClause)) node.exportClause.elements.filter((element) => !element.isTypeOnly).forEach((element) => names.add(element.name.text));
      else if (node.exportClause) names.add(node.exportClause.name.text);
      else if (stem) {
        const target = twinOf(stem, suffixes) ?? plainFileOf(stem);

        if (target && target !== file) runtimeExports(target, suffixes).forEach((name) => names.add(name));
      }
    } else if (hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      if (hasModifier(node, ts.SyntaxKind.DefaultKeyword)) names.add('default');
      else declaredNames(node).forEach((name) => names.add(name));
    }
  }

  return names;
};

/** The runtime names a statement takes from another module by name (`import { a }`, `import a`, `export { a } from`). */
const takenNames = (node: ts.ImportDeclaration | ts.ExportDeclaration): string[] => {
  const named = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
  const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword : node.isTypeOnly;

  if (typeOnly) return [];
  const names = ts.isImportDeclaration(node) && node.importClause?.name ? ['default'] : [];

  if (named && (ts.isNamedImports(named) || ts.isNamedExports(named))) {
    for (const element of named.elements) if (!element.isTypeOnly) names.push((element.propertyName ?? element.name).text);
  }

  return names;
};

/** The names exported as types by the plain file: importing one without `type` is erased, so a twin need not have it. */
const typeNames = (file: string): Set<string> =>
  new Set(
    parse(file).statements.flatMap((node) => {
      if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return [node.name.text];

      if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause))
        return node.exportClause.elements.filter((element) => node.isTypeOnly || element.isTypeOnly).map((element) => element.name.text);

      return [];
    })
  );

const missingFromTwins = ({ suffixes, foreign }: (typeof PLATFORMS)[number]): string[] =>
  [...files].flatMap((importer) => {
    const stem = importer.replace(/\.tsx?$/, '');

    // Not in this platform's bundle: another platform's file, or a plain file replaced by its twin.
    if (foreign.test(importer) || suffixes.some((suffix) => firstFile(withExtensions(`${stem}${suffix}`)))) return [];

    return parse(importer).statements.flatMap((node) => {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return [];
      const target = stemOf(importer, specifierOf(node) ?? '');
      const twin = target ? twinOf(target, suffixes) : undefined;

      if (!target || !twin) return [];
      const available = runtimeExports(twin, suffixes);
      const plain = plainFileOf(target);
      const types = plain ? typeNames(plain) : new Set<string>();

      return takenNames(node)
        .filter((name) => !available.has(name) && !types.has(name))
        .map((name) => `${relative(twin)} does not export ${name}, used by ${relative(importer)}`);
    });
  });

describe('platform twins (.web, .native, .ios, .android)', () => {
  it.each(PLATFORMS)('export every name the $name bundle takes from them', (platform) => {
    expect(missingFromTwins(platform)).toEqual([]);
  });
});
