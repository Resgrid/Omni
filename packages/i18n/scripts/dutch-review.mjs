#!/usr/bin/env node
// Keeps review/nl-review.csv in step with the Dutch files. The table lists every string that has a Dutch translation, with
// the English it was made from and a status: `machine` (nobody has checked it) or `reviewed` (a Dutch speaker has).
//
//   node packages/i18n/scripts/dutch-review.mjs --check   list what is out of step; exit 1 when something is
//   node packages/i18n/scripts/dutch-review.mjs --write   rewrite the table; a string whose English or Dutch changed goes back to `machine`
//
// Set `reviewed` in the table by hand, or with a reviewer's corrections, after the text itself is in the Dutch files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAMESPACES = ['common', 'responder', 'unit', 'ic', 'dispatch', 'bigboard'];
const HEADER = ['namespace', 'key', 'english', 'dutch', 'status'];
const STATUSES = ['machine', 'reviewed'];

// A string is a leaf: Object(value) is the value itself only for a group of keys.
const flatten = (tree, prefix = '') => Object.entries(tree).flatMap(([key, value]) => (Object(value) === value ? flatten(value, `${prefix}${key}.`) : [[prefix + key, value]]));

/** Reads RFC 4180 CSV: quoted fields may hold commas, doubled quotes and line breaks. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      row.push(field);
      field = '';

      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else if (c !== '\r') field += c;
  }

  if (field || row.length) rows.push([...row, field]);

  return rows;
}

const toCsv = (rows) => rows.map((row) => row.map((field) => (/[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field)).join(',')).join('\n') + '\n';

/** Compares the review table with the translation files: `problems` in words, and the `rows` the table should hold. */
export function reviewDutch({ english, dutch, finished, table }) {
  const problems = [];
  const rows = [];
  const listed = new Map(table.map((row) => [`${row[0]}|${row[1]}`, row]));

  for (const ns of Object.keys(english)) {
    const translated = new Map(flatten(dutch[ns]));
    const groups = new Set(finished[ns] ?? []);

    for (const [key, source] of flatten(english[ns])) {
      const text = translated.get(key);
      const row = listed.get(`${ns}|${key}`);
      listed.delete(`${ns}|${key}`);

      if (text === undefined) continue; // key parity reports it

      if (!row) {
        if (text !== source) problems.push(`${ns} ${key}: translated but not in the review table`);
        else if (groups.has(key.split('.')[0]) && /\p{L}{2}/u.test(source.replace(/\{\{[^}]*\}\}/g, ''))) {
          problems.push(`${ns} ${key}: still English in a finished group`);
          continue;
        } else continue;
        rows.push([ns, key, source, text, 'machine']);
      } else {
        const current = row[2] === source && row[3] === text;

        if (!current) problems.push(`${ns} ${key}: the ${row[2] === source ? 'Dutch' : 'English'} text changed since it was listed`);
        else if (!STATUSES.includes(row[4])) problems.push(`${ns} ${key}: unknown status "${row[4]}"`);
        rows.push([ns, key, source, text, current && row[4] === 'reviewed' ? 'reviewed' : 'machine']);
      }
    }
  }

  for (const id of listed.keys()) problems.push(`${id.replace('|', ' ')}: listed, but the key is gone`);

  return { problems, rows };
}

export function loadDutchReview(root = packageDir) {
  const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
  const load = (lang) => Object.fromEntries(NAMESPACES.map((ns) => [ns, JSON.parse(read('src', 'translations', ns, `${lang}.json`))]));
  const [header, ...table] = parseCsv(read('review', 'nl-review.csv'));

  if (header.join() !== HEADER.join()) throw new Error(`nl-review.csv must start with ${HEADER.join()}`);

  return { english: load('en'), dutch: load('nl'), finished: JSON.parse(read('review', 'nl-finished.json')), table };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootArgument = process.argv.indexOf('--root');
  const root = rootArgument > 0 ? path.resolve(process.argv[rootArgument + 1]) : packageDir;
  const { problems, rows } = reviewDutch(loadDutchReview(root));
  const blocking = problems.filter((problem) => problem.includes('still English'));

  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(root, 'review', 'nl-review.csv'), toCsv([HEADER, ...rows]));
    console.log(`Listed ${rows.length} Dutch strings, ${rows.filter((row) => row[4] === 'reviewed').length} reviewed.`);

    if (blocking.length) console.error(`Translate these first:\n- ${blocking.join('\n- ')}`);
    process.exit(blocking.length ? 1 : 0);
  }

  if (problems.length) console.error(`Dutch review table is out of step (${problems.length}):\n- ${problems.slice(0, 50).join('\n- ')}`);
  else console.log(`Dutch review table OK: ${rows.length} strings, ${rows.filter((row) => row[4] === 'reviewed').length} reviewed.`);
  process.exit(problems.length ? 1 : 0);
}
