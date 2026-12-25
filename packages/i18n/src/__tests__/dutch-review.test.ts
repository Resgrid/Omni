// Runs scripts/dutch-review.mjs on the committed files and on a synthetic package, and checks its rules.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { TranslationTree } from '../resources/types';

const script = path.resolve(__dirname, '../../scripts/dutch-review.mjs');
const NAMESPACES = ['common', 'responder', 'unit', 'ic', 'dispatch', 'bigboard'];

const run = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  return { status, output: stdout + stderr };
};

describe('dutch-review.mjs', () => {
  let root: string;
  const table = () => fs.readFileSync(path.join(root, 'review', 'nl-review.csv'), 'utf8');

  const write = (english: TranslationTree, dutch: TranslationTree, rows: string[]) => {
    for (const ns of NAMESPACES) {
      const dir = path.join(root, 'src', 'translations', ns);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'en.json'), JSON.stringify(ns === 'common' ? english : {}));
      fs.writeFileSync(path.join(dir, 'nl.json'), JSON.stringify(ns === 'common' ? dutch : {}));
    }

    fs.mkdirSync(path.join(root, 'review'), { recursive: true });
    fs.writeFileSync(path.join(root, 'review', 'nl-finished.json'), JSON.stringify({ common: ['calls'] }));
    fs.writeFileSync(path.join(root, 'review', 'nl-review.csv'), ['namespace,key,english,dutch,status', ...rows, ''].join('\n'));
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-dutch-review-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('the committed table lists every Dutch string, and finished groups hold no English', () => {
    expect(run('--check')).toEqual({ status: 0, output: expect.stringContaining('Dutch review table OK') });
  });

  it('allows English in an unfinished group, and a listed word that Dutch shares with English', () => {
    write({ calls: { title: 'Calls', status: 'Status', count: '{{count}}' }, reports: { title: 'Reports' } }, { calls: { title: 'Interventies', status: 'Status', count: '{{count}}' }, reports: { title: 'Reports' } }, [
      'common,calls.title,Calls,Interventies,reviewed',
      'common,calls.status,Status,Status,machine',
    ]);

    expect(run('--check', '--root', root)).toEqual({ status: 0, output: expect.stringContaining('2 strings, 1 reviewed') });
  });

  it('refuses English left in a finished group, also when rewriting the table', () => {
    write({ calls: { title: 'Calls', close: 'Close call' } }, { calls: { title: 'Interventies', close: 'Close call' } }, ['common,calls.title,Calls,Interventies,machine']);

    expect(run('--check', '--root', root)).toEqual({ status: 1, output: expect.stringContaining('common calls.close: still English in a finished group') });
    expect(run('--write', '--root', root).status).toBe(1);
  });

  it('sends a reviewed string back to machine when its English changed', () => {
    write({ calls: { title: 'Incidents', note: 'Note, "short"' } }, { calls: { title: 'Interventies', note: 'Notitie, "kort"' } }, [
      'common,calls.title,Calls,Interventies,reviewed',
      'common,calls.note,"Note, ""short""","Notitie, ""kort""",reviewed',
    ]);

    expect(run('--check', '--root', root).output).toContain('common calls.title: the English text changed since it was listed');
    expect(run('--write', '--root', root).status).toBe(0);
    expect(table()).toBe('namespace,key,english,dutch,status\ncommon,calls.title,Incidents,Interventies,machine\ncommon,calls.note,"Note, ""short""","Notitie, ""kort""",reviewed\n');
    expect(run('--check', '--root', root).status).toBe(0);
  });

  it('reports an unlisted translation, a removed key and an unknown status', () => {
    write({ calls: { title: 'Calls', type: 'Type of call' } }, { calls: { title: 'Interventies', type: 'Type interventie' } }, ['common,calls.title,Calls,Interventies,checked', 'common,calls.gone,Gone,Weg,machine']);

    const { status, output } = run('--check', '--root', root);

    expect(status).toBe(1);
    expect(output).toContain('common calls.type: translated but not in the review table');
    expect(output).toContain('common calls.gone: listed, but the key is gone');
    expect(output).toContain('common calls.title: unknown status "checked"');
  });
});
