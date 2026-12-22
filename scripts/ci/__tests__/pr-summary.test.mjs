// node --test scripts/ci/__tests__ — scripts/ci/pr-summary.mjs (the pull request Summary section used as the release notes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { pickPullRequest, summarySection } from '../pr-summary.mjs';

const sha = 'fa26ff99ce0b9a7032d4cdeb3122b3488ebfbd3b';
const template = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.github/pull_request_template.md'), 'utf8').replace(/\r\n?/g, '\n');

describe('pickPullRequest', () => {
  it('prefers the pull request merged as the commit', () => {
    const pulls = [
      { number: 7, merged_at: '2026-11-01T10:00:00Z', merge_commit_sha: 'other' },
      { number: 8, merged_at: '2026-11-02T21:44:43Z', merge_commit_sha: sha },
    ];
    assert.equal(pickPullRequest(pulls, sha)?.number, 8);
  });

  it('falls back to the first merged pull request listing the commit', () => {
    const pulls = [
      { number: 9, merged_at: null, merge_commit_sha: 'test-merge' },
      { number: 7, merged_at: '2026-11-01T10:00:00Z', merge_commit_sha: 'other' },
    ];
    assert.equal(pickPullRequest(pulls, sha)?.number, 7);
  });

  it('ignores open and closed-unmerged pull requests', () => {
    assert.equal(pickPullRequest([{ number: 9, merged_at: null, merge_commit_sha: sha }], sha), null);
    assert.equal(pickPullRequest([], sha), null);
    assert.equal(pickPullRequest(undefined, sha), null);
  });
});

describe('summarySection', () => {
  it('takes only the Summary section of a description written from the pull request template', () => {
    const body = template.replace('## Summary\n', '## Summary\n\nNew release pipeline.\n\nFixes #123\n').replace('- [ ] iOS', '- [x] iOS');
    assert.equal(summarySection(body), 'New release pipeline.\n\nFixes #123');
  });

  it('is empty for the untouched template', () => {
    assert.equal(summarySection(template), '');
    assert.equal(summarySection(template.replace(/\n/g, '\r\n')), '');
  });

  it('keeps deeper headings inside the Summary section and stops at the next heading at its level or above', () => {
    assert.equal(summarySection('## Summary\n\nText\n\n### Details\n\nMore\n\n## How it was tested\n\nJest'), 'Text\n\n### Details\n\nMore');
    assert.equal(summarySection('# Title\n\n## Summary\n\nText\n\n# Other\n\nOut'), 'Text');
    assert.equal(summarySection('### Summary\n\nText\n\n## Apps affected\n\nOut'), 'Text');
  });

  it('matches the heading in any case, with a colon or a closing run of #', () => {
    assert.equal(summarySection('Intro\n\n# SUMMARY:\n\nText\n\n# Checklist'), 'Text');
    assert.equal(summarySection('## Summary ##\n\nText\n\n## Next ##'), 'Text');
    assert.equal(summarySection('## Summary of changes\n\nText'), '');
  });

  it('uses the text above the first heading when there is no Summary heading', () => {
    assert.equal(summarySection('Plain description.\n\nSecond paragraph.'), 'Plain description.\n\nSecond paragraph.');
    assert.equal(summarySection('Lead text.\n\n## Apps affected\n\n- [x] Unit'), 'Lead text.');
    assert.equal(summarySection('## Apps affected\n\n- [x] Unit'), '');
  });

  it('ignores headings in fenced code and text that only starts with #', () => {
    const body = '## Summary\n\n```sh\n# a shell comment\n## Checklist\n```\n\n~~~\n## not a heading\n~~~\n\n#123 fixed\n\n## Checklist\n\n- [x] Done';
    assert.equal(summarySection(body), '```sh\n# a shell comment\n## Checklist\n```\n\n~~~\n## not a heading\n~~~\n\n#123 fixed');
  });

  it('removes HTML comments, including multi-line template hints and bot markers', () => {
    const body = '<!-- kody-pr-summary:start -->\r\n## Summary\r\n\r\n<!-- What changes\r\nand why -->\r\nNew pipeline.\r\n<!-- kody-pr-summary:end -->\r\n';
    assert.equal(summarySection(body), 'New pipeline.');
  });

  it('finds no Summary heading inside a comment', () => {
    assert.equal(summarySection('Lead.\n\n<!--\n## Summary\n\nHidden\n-->\n\n## Notes\n\nOut'), 'Lead.');
  });

  it('keeps HTML comments inside fenced code', () => {
    const body = '## Summary\n\n```html\n<!-- the header -->\n<header></header>\n```\n<!-- hint -->\nDone.';
    assert.equal(summarySection(body), '```html\n<!-- the header -->\n<header></header>\n```\n\nDone.');
    assert.equal(summarySection('~~~xml\n<!-- a\nb -->\n~~~'), '~~~xml\n<!-- a\nb -->\n~~~');
  });

  it('removes a comment that hides a fenced example, and joins the text around a multi-line comment', () => {
    assert.equal(summarySection('Text\n\n<!--\n```sh\n# example\n```\n-->\n\nMore'), 'Text\n\nMore');
    assert.equal(summarySection('One <!-- a\nb --> two <!-- c --> three'), 'One  two  three');
  });

  it('leaves a comment that never closes as text', () => {
    assert.equal(summarySection('Keep <!-- open\nrest'), 'Keep <!-- open\nrest');
  });

  it('collapses the blank lines removed comments leave behind', () => {
    assert.equal(summarySection('## Summary\n\nOne\n\n<!-- a -->\n\n<!-- b -->\n\nTwo'), 'One\n\nTwo');
  });

  it('returns an empty string for an empty description', () => {
    assert.equal(summarySection(null), '');
    assert.equal(summarySection('<!-- only a hint -->\n'), '');
  });
});
