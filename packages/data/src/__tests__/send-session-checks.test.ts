import fs from 'fs';
import path from 'path';
import ts from 'typescript';

/**
 * Source rule (omni-offline-first rule 5). A queued write's answer can land after the session changed (sign-out, another
 * department). The outbox then skips the handler's `afterAck`, `refresh` and `rollback`, but it cannot skip what `send` does
 * itself, nor what an `afterAck` does after awaiting a read. So in every outbox handler's `send`, and in its `afterAck` after an
 * `await`, each store action (`useX.setState`, `useX.getState().action()`, a store kept from `getState()`), each step-up request
 * and each helper that does one of these unchecked runs only behind `isDataSessionScope(event.scope)`, with no `await` between the
 * check and it.
 *
 * Syntactic: helpers are followed through functions of the same file and relative imports; a function picked from a table at
 * run time (IC `SENDERS[type]`) is not followed.
 */
const PACKAGES = path.resolve(__dirname, '../../..');
const REPO = path.resolve(PACKAGES, '..');
const SKIP = new Set(['node_modules', '__tests__', '__mocks__']);
const SESSION_CHECK = 'isDataSessionScope';

/** Session effects that are not store actions: the step-up sheet belongs to whoever is signed in. */
const SESSION_EFFECTS = new Set(['requestDataStepUp']);

/** Helpers whose store write is the event's own bookkeeping, recorded under the event's scope on purpose (offline-first rules 3 and 5). */
const OWN_BOOKKEEPING: ReadonlyMap<string, string> = new Map([
  ['packages/data/src/incident-command/command-handlers.ts#recordCreatedId', 'the server id of a board create, for the writes its member queued against the placeholder'],
]);

type Hook = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration | ts.MethodDeclaration;

interface ParsedFile {
  file: string;
  functions: Map<string, Hook>;
  imports: Map<string, { file: string; name: string }>;
}

interface ParsedSource {
  parsed: ParsedFile;
  source: ts.SourceFile;
}

interface Handler {
  file: string;
  line: number;
  send: Hook;
  afterAck: Hook | undefined;
}

interface Violation {
  file: string;
  line: number;
  hook: 'send' | 'afterAck';
  effect: string;
}

interface Analysis {
  handlers: Handler[];
  violations: Violation[];
}

const lineOf = (node: ts.Node): number => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;

const isHook = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression => ts.isArrowFunction(node) || ts.isFunctionExpression(node);

/** Whether `expression` being truthy (or falsy) means the event's session is the signed-in one. */
const asserts = (expression: ts.Expression, truthy: boolean): boolean => {
  if (ts.isParenthesizedExpression(expression)) return asserts(expression.expression, truthy);

  if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken) return asserts(expression.operand, !truthy);

  if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === SESSION_CHECK) return truthy;

  if (!ts.isBinaryExpression(expression)) return false;
  const kind = expression.operatorToken.kind;

  if (kind === ts.SyntaxKind.AmpersandAmpersandToken && truthy) return asserts(expression.left, true) || asserts(expression.right, true);

  return kind === ts.SyntaxKind.BarBarToken && !truthy && (asserts(expression.left, false) || asserts(expression.right, false));
};

const exits = (statement: ts.Statement): boolean =>
  ts.isReturnStatement(statement) || ts.isThrowStatement(statement) || (ts.isBlock(statement) && statement.statements.length > 0 && exits(statement.statements[statement.statements.length - 1]));

/** `if (!isDataSessionScope(event.scope)) return;` */
const returnsUnlessSession = (statement: ts.Statement): boolean => ts.isIfStatement(statement) && !statement.elseStatement && exits(statement.thenStatement) && asserts(statement.expression, false);

/** The session check through which `node` reaches its `child`, if any. */
const sessionCheck = (node: ts.Node, child: ts.Node): ts.Node | undefined => {
  if (ts.isIfStatement(node)) return (child === node.thenStatement && asserts(node.expression, true)) || (child === node.elseStatement && asserts(node.expression, false)) ? node.expression : undefined;

  if (ts.isConditionalExpression(node)) return (child === node.whenTrue && asserts(node.condition, true)) || (child === node.whenFalse && asserts(node.condition, false)) ? node.condition : undefined;

  if (ts.isBinaryExpression(node) && child === node.right) {
    const kind = node.operatorToken.kind;

    return (kind === ts.SyntaxKind.AmpersandAmpersandToken && asserts(node.left, true)) || (kind === ts.SyntaxKind.BarBarToken && asserts(node.left, false)) ? node.left : undefined;
  }

  if (!ts.isBlock(node)) return undefined;

  return node.statements
    .slice(
      0,
      node.statements.findIndex((statement) => statement === child)
    )
    .filter(returnsUnlessSession)
    .pop();
};

const awaitsIn = (root: Hook): ts.AwaitExpression[] => {
  const found: ts.AwaitExpression[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isAwaitExpression(node)) found.push(node);
    ts.forEachChild(node, visit);
  };

  if (root.body) visit(root.body);

  return found;
};

/** Whether a session check covers `call` inside `root`, with no `await` settling between the check and the call. */
const checked = (call: ts.CallExpression, root: Hook, awaits: readonly ts.AwaitExpression[]): boolean => {
  const clear = (check: ts.Node): boolean => !awaits.some((pending) => pending.getStart() >= check.getEnd() && pending.getEnd() <= call.getStart());
  let child: ts.Node = call;
  let node: ts.Node | undefined = call.parent;

  while (node && node !== root) {
    const check = sessionCheck(node, child);

    if (check && clear(check)) return true;
    child = node;
    node = node.parent;
  }

  return false;
};

/** Stores kept from `useX.getState()` inside `root`. */
const storeAliases = (root: Hook): Set<string> => {
  const found = new Set<string>();

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer)) {
      const callee = node.initializer.expression;

      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'getState') found.add(node.name.text);
    }

    ts.forEachChild(node, visit);
  };

  if (root.body) visit(root.body);

  return found;
};

const resolveImport = (files: ReadonlyMap<string, string>, from: string, specifier: string): string | undefined => {
  const base = path.posix.join(path.posix.dirname(from), specifier);

  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((candidate) => files.has(candidate));
};

const parse = (files: ReadonlyMap<string, string>, file: string, text: string): ParsedSource => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const parsed: ParsedFile = { file, functions: new Map(), imports: new Map() };

  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) parsed.functions.set(statement.name.text, statement);

    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer && isHook(declaration.initializer)) parsed.functions.set(declaration.name.text, declaration.initializer);
      }
    }

    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('.')) {
      const target = resolveImport(files, file, statement.moduleSpecifier.text);
      const named = statement.importClause?.namedBindings;

      if (target && named && ts.isNamedImports(named)) {
        for (const element of named.elements) parsed.imports.set(element.name.text, { file: target, name: (element.propertyName ?? element.name).text });
      }
    }
  }

  return { parsed, source };
};

const handlersIn = (parsed: ParsedFile, source: ts.SourceFile): Handler[] => {
  const found: Handler[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const members = new Map<string, Hook>();
      let typed = false;

      for (const property of node.properties) {
        const name = property.name && ts.isIdentifier(property.name) ? property.name.text : null;

        if (name === 'type') typed = true;

        if (name && ts.isMethodDeclaration(property)) members.set(name, property);

        if (name && ts.isPropertyAssignment(property) && isHook(property.initializer)) members.set(name, property.initializer);
      }

      const send = members.get('send');

      if (typed && send) found.push({ file: parsed.file, line: lineOf(node), send, afterAck: members.get('afterAck') });
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
};

/** Outbox handlers in `files` (repo-relative path to source) and the session effects their `send` / late `afterAck` leave unchecked. */
const analyze = (files: ReadonlyMap<string, string>, ownBookkeeping: ReadonlyMap<string, string> = OWN_BOOKKEEPING): Analysis => {
  const parsedFiles = new Map<string, ParsedSource>();

  const parsedFile = (file: string): ParsedSource | undefined => {
    const text = files.get(file);

    if (text === undefined) return undefined;
    const known = parsedFiles.get(file) ?? parse(files, file, text);

    parsedFiles.set(file, known);

    return known;
  };

  const helpers = new Map<string, { effects: number; late: boolean }>();

  /** A helper's own unchecked effects; `late` when it awaits, so they may run after the session changed even if called first. */
  const helperEffects = (parsed: ParsedFile, name: string, fn: Hook): { effects: number; late: boolean } => {
    const key = `${parsed.file}#${name}`;
    const known = helpers.get(key);

    if (known) return known;
    // Recursion adds nothing while the helper is being looked at.
    helpers.set(key, { effects: 0, late: false });
    const result = ownBookkeeping.has(key) ? { effects: 0, late: false } : { effects: unchecked(parsed, fn, () => true).length, late: awaitsIn(fn).length > 0 };

    helpers.set(key, result);

    return result;
  };

  const effectOf = (parsed: ParsedFile, call: ts.CallExpression, aliases: ReadonlySet<string>): { effect: string; late: boolean } | null => {
    const callee = call.expression;

    if (ts.isPropertyAccessExpression(callee)) {
      const owner = callee.expression;
      const getState = ts.isCallExpression(owner) && ts.isPropertyAccessExpression(owner.expression) && owner.expression.name.text === 'getState';

      return callee.name.text === 'setState' || getState || (ts.isIdentifier(owner) && aliases.has(owner.text)) ? { effect: callee.getText(), late: false } : null;
    }

    if (!ts.isIdentifier(callee)) return null;

    if (SESSION_EFFECTS.has(callee.text)) return { effect: callee.text, late: false };
    const imported = parsed.imports.get(callee.text);
    const owner = parsed.functions.has(callee.text) ? parsed : imported ? parsedFile(imported.file)?.parsed : undefined;
    const name = parsed.functions.has(callee.text) ? callee.text : (imported?.name ?? callee.text);
    const fn = owner?.functions.get(name);

    if (!owner || !fn) return null;
    const helper = helperEffects(owner, name, fn);

    return helper.effects > 0 ? { effect: `${callee.text}()`, late: helper.late } : null;
  };

  /** Session effects in `root` no check covers, among those `mustCheck` asks a check for. */
  const unchecked = (parsed: ParsedFile, root: Hook, mustCheck: (call: ts.CallExpression, late: boolean, awaits: readonly ts.AwaitExpression[]) => boolean): { effect: string; line: number }[] => {
    const aliases = storeAliases(root);
    const awaits = awaitsIn(root);
    const found: { effect: string; line: number }[] = [];

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const effect = effectOf(parsed, node, aliases);

        if (effect && mustCheck(node, effect.late, awaits) && !checked(node, root, awaits)) found.push({ effect: effect.effect, line: lineOf(node) });
      }

      ts.forEachChild(node, visit);
    };

    if (root.body) visit(root.body);

    return found;
  };

  const handlers = [...files.entries()]
    .filter(([, text]) => /\bsend\b/.test(text))
    .flatMap(([file]) => {
      const entry = parsedFile(file);

      return entry ? handlersIn(entry.parsed, entry.source) : [];
    });

  const afterAwait = (call: ts.CallExpression, late: boolean, awaits: readonly ts.AwaitExpression[]): boolean => late || awaits.some((pending) => pending.getEnd() <= call.getStart());

  const violations = handlers.flatMap((handler): Violation[] => {
    const parsed = parsedFile(handler.file)?.parsed;

    if (!parsed) return [];
    const send = unchecked(parsed, handler.send, () => true).map(({ effect, line }): Violation => ({ file: handler.file, line, hook: 'send', effect }));
    const afterAck = handler.afterAck ? unchecked(parsed, handler.afterAck, afterAwait).map(({ effect, line }): Violation => ({ file: handler.file, line, hook: 'afterAck', effect })) : [];

    return [...send, ...afterAck];
  });

  return { handlers, violations };
};

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : walk(full);

    return /\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name) ? [full] : [];
  });

const repoSources = (): Map<string, string> =>
  new Map(
    fs
      .readdirSync(PACKAGES)
      .map((name) => path.join(PACKAGES, name, 'src'))
      .filter((src) => fs.existsSync(src))
      .flatMap(walk)
      .map((file): [string, string] => [path.relative(REPO, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')])
  );

const describeViolation = ({ file, line, hook, effect }: Violation): string => `${file}:${line} ${hook} runs ${effect} without ${SESSION_CHECK}(event.scope) first`;

describe('outbox handlers check the session before a send touches the stores', () => {
  const sources = repoSources();
  const analysis = analyze(sources);

  it('finds the handlers of every package', () => {
    const files = new Set(analysis.handlers.map((handler) => handler.file));

    expect(analysis.handlers.length).toBeGreaterThanOrEqual(25);

    for (const file of [
      'packages/data/src/tasks/tasks-store.ts',
      'packages/data/src/shift-logs/shift-logs-store.ts',
      'packages/data/src/protocols/protocol-acknowledgments-store.ts',
      'packages/data/src/incident-command/command-handlers.ts',
      'packages/data/src/calls/call-create-handler.ts',
      'packages/navigation/src/store/progress-reports.ts',
      'packages/location/src/outbox-handlers.ts',
    ]) {
      expect(files).toContain(file);
    }
  });

  it('a send, or an afterAck after an await, changes a store or asks for a step-up only for the signed-in session', () => {
    expect(analysis.violations.map(describeViolation)).toEqual([]);
  });

  it('lists as own bookkeeping only helpers that still write (offline-first rule 3)', () => {
    expect(
      analyze(sources, new Map())
        .violations.map(({ file, hook, effect }) => `${file} ${hook} ${effect}`)
        .sort()
    ).toEqual(['packages/data/src/incident-command/command-handlers.ts send recordCreatedId()']);
  });
});

describe('the send session rule itself', () => {
  const fixture = new Map([
    ['src/notes.ts', `export const note = (error) => useX.setState({ error });`],
    [
      'src/handler.ts',
      `
import { note } from './notes';

const quiet = (event) => {
  if (failed || !isDataSessionScope(event.scope)) return;
  useX.setState({});
};

export const handler = defineDataHandler({
  type: 'fixture',
  send: async (event) => {
    try {
      return await api();
    } catch (error) {
      useX.setState({ error });
      if (isDataSessionScope(event.scope)) useX.getState().apply(error);
      const ok = isDataSessionScope(event.scope) && useX.getState().keep(error);
      quiet(event);
      note(error);
      if (isDataSessionScope(event.scope)) {
        await api();
        useX.getState().late(error);
      }
      const store = useX.getState();
      store.alias(error);
      requestDataStepUp(error);
      throw error;
    }
  },
  afterAck: async (event) => {
    useX.getState().first(event);
    const read = await api();
    useX.getState().afterRead(read);
    if (!isDataSessionScope(event.scope)) return;
    useX.getState().checked(read);
  },
});
`,
    ],
  ]);

  it('flags every unchecked store action, helper and step-up, and passes the checked ones', () => {
    const { handlers, violations } = analyze(fixture, new Map());

    expect(handlers).toHaveLength(1);
    expect(violations.map(({ hook, effect }) => `${hook}: ${effect}`)).toEqual([
      'send: useX.setState',
      'send: note()',
      'send: useX.getState().late',
      'send: store.alias',
      'send: requestDataStepUp',
      'afterAck: useX.getState().afterRead',
    ]);
  });
});
