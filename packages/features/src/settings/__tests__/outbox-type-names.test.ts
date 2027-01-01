import fs from 'node:fs';
import path from 'node:path';

import { ALL_DATA_OUTBOX_HANDLERS } from '@resgrid/data';

import english from '../../../../i18n/src/translations/common/en.json';
import { outboxTypeKey } from '../lib/format';

const PACKAGES = path.resolve(__dirname, '../../../..');
const SKIPPED = new Set(['node_modules', '__tests__', '__mocks__']);

/** Outbox types are declared as `…_EVENT = 'area.action'`, also by the packages that register their own (location, navigation). */
const DECLARED_TYPE = /\b[A-Z_]+_EVENT = '([a-zA-Z]+(?:\.[a-zA-Z]+)+)'/g;

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(entry.name)) return [];

    const file = path.join(dir, entry.name);

    if (entry.isDirectory()) return sourceFiles(file);

    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });

const declaredTypes = (): string[] =>
  fs
    .readdirSync(PACKAGES)
    .map((name) => path.join(PACKAGES, name, 'src'))
    .filter((dir) => fs.existsSync(dir))
    .flatMap(sourceFiles)
    .flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(DECLARED_TYPE)].map((match) => match[1]));

// Pending changes showed "checklists.run.save" and the like: a type without a name falls back to its raw id. Parity with the
// other languages is checked by `translations.test.ts`.
it('names every outbox type a member can see in Pending changes', () => {
  const types = new Set([...ALL_DATA_OUTBOX_HANDLERS.map((handler) => handler.type), ...declaredTypes()]);
  const named = new Set(Object.keys(english.storage_sync.types).map((key) => `storage_sync.types.${key}`));

  expect([...types]).toEqual(expect.arrayContaining(['ic.command.establish', 'location.unit', 'navigation.progress', 'units.status.set']));
  expect([...types].filter((type) => !named.has(outboxTypeKey(type)))).toEqual([]);
});
