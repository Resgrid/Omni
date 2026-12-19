#!/usr/bin/env node
// Writes the Summary section of the pull request that produced a release's commit. That text, and nothing else from the
// description, is the GitHub Release text (release.yml stage 3) and the notes of the private Resgrid build receipt (the
// release notes system) for store builds and for hotfix updates (ota.yml, which falls back to the update message). A
// push to master or hotfix builds the commit GitHub made when it merged the pull request; a dispatch run builds the
// commit it points at, which has one when a merge made it. Only merged pull requests count: an open one that contains
// the commit did not produce it.
//
// The section is the text under the template's "## Summary" heading, up to the next heading at the same or a shallower
// level; a description without that heading gives the text above its first heading (all of it when it has none). HTML
// comments outside fenced code (the template's hints, the markers summary bots wrap their text in) are removed. The file
// is left empty when no merged pull request is found, its summary is empty or GitHub cannot be reached: the notes never
// stop a release.
//
// Usage: node scripts/ci/pr-summary.mjs --commit <sha> --out RELEASE_NOTES.md     (GITHUB_TOKEN, GITHUB_REPOSITORY)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fenceAfter, githubClient, parseArgs, requireArg } from './lib.mjs';

// An ATX heading: its level (the run of #) and its text without the optional closing run of #.
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SUMMARY = /^summary:?$/i;
const COMMENT = /<!--[\s\S]*?-->/g;

/** The merged pull request that produced `sha`: the one merged as that commit, else the first merged one listing it. */
export function pickPullRequest(pulls, sha) {
  const merged = (Array.isArray(pulls) ? pulls : []).filter((p) => p?.merged_at);

  return merged.find((p) => p.merge_commit_sha === sha) ?? merged[0] ?? null;
}

/**
 * The Summary section of a pull request description, without HTML comments and with runs of blank lines collapsed: the
 * lines under its first "Summary" heading up to the next heading at the same or a shallower level, else the text above
 * the description's first heading.
 */
export function summarySection(body) {
  const lines = withoutComments(
    String(body ?? '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
  );

  const headings = [];
  outsideFences(lines, (line, index) => {
    const m = HEADING.exec(line);

    if (m) headings.push({ index, level: m[1].length, text: (m[2] ?? '').trim() });

    return line;
  });
  const start = headings.find((h) => SUMMARY.test(h.text));
  const end = start ? headings.find((h) => h.index > start.index && h.level <= start.level) : headings[0];
  const section = lines.slice(start ? start.index + 1 : 0, end ? end.index : lines.length);

  return section
    .join('\n')
    .replace(/\n(?:[ \t]*\n){2,}/g, '\n\n')
    .trim();
}

// Applies fn to every line outside fenced code blocks.
function outsideFences(lines, fn) {
  let open = null;

  return lines.map((line, index) => {
    const fenced = open !== null || fenceAfter(null, line) !== null;
    open = fenceAfter(open, line);

    return fenced ? line : fn(line, index);
  });
}

// Removes HTML comments, keeping fenced code (an HTML or XML example) as written. Read in order, as Markdown does: a
// comment may span lines, fence markers inside it included; one that never closes stays as text.
function withoutComments(lines) {
  const out = [];
  let open = null;
  let comment = null; // { before, lines }: the text ahead of a comment still open, and the lines it has taken so far

  for (const line of lines) {
    let text = line;

    if (comment) {
      const end = line.indexOf('-->');

      if (end === -1) {
        comment.lines.push(line);
        continue;
      }

      text = comment.before + line.slice(end + 3);
      comment = null;
    } else if (open !== null || fenceAfter(null, line) !== null) {
      open = fenceAfter(open, line);
      out.push(line);
      continue;
    }

    text = text.replace(COMMENT, '');
    const start = text.indexOf('<!--');

    if (start === -1) out.push(text);
    else comment = { before: text.slice(0, start), lines: [text.slice(start)] };
  }

  return comment ? [...out, comment.before + comment.lines[0], ...comment.lines.slice(1)] : out;
}

async function main() {
  const args = parseArgs();
  const commit = requireArg(args, 'commit');
  const out = path.resolve(requireArg(args, 'out'));
  fs.writeFileSync(out, '');
  const client = githubClient();

  if (!client) {
    console.log('GITHUB_TOKEN / GITHUB_REPOSITORY not set; no pull request summary in the release notes.');

    return;
  }

  let pr;

  try {
    pr = pickPullRequest(await client.pullsForCommit(commit), commit);
  } catch (error) {
    console.log(`::warning::Could not look up the pull request for ${commit.slice(0, 12)}: ${error.message}`);

    return;
  }

  if (!pr) {
    console.log(`No merged pull request produced ${commit.slice(0, 12)}; the release has no summary.`);

    return;
  }

  const summary = summarySection(pr.body);

  if (!summary) {
    console.log(`Pull request #${pr.number} has an empty Summary section; the release has no summary.`);

    return;
  }

  fs.writeFileSync(out, `${summary}\n`);
  console.log(`Release notes are the Summary section of pull request #${pr.number}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
