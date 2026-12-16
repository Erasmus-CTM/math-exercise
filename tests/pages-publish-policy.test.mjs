// Only a run for main publishes the examples site. Every site of the organisation shares one browser
// origin, so a page published from a branch or pull request could read what the real sites save in the
// browser. The whole site is written at the root, and nothing else is kept on gh-pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflows = join(root, '.github/workflows');
const read = name => readFileSync(join(workflows, name), 'utf8').replace(/\r\n/g, '\n');
const pages = read('examples-pages.yml');

test('the pages workflow is not started by branches other than main or by pull requests', () => {
  const on = pages.match(/^on:\n((?: .*\n|\n)*)/m)[1];
  assert.doesNotMatch(on, /pull_request/);
  assert.doesNotMatch(on, /feature\//);
  assert.match(on, /branches:\s*\n\s*- main\s*\n/);
});

test('the publish step runs only for main, at the root, without keep_files', () => {
  const step = pages.slice(pages.indexOf('peaceiris/actions-gh-pages'));
  const before = pages.slice(0, pages.indexOf('peaceiris/actions-gh-pages'));
  const header = before.slice(before.lastIndexOf('      - name:'));
  assert.match(header, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(step, /destination_dir: \.\s*$/m);
  assert.doesNotMatch(pages, /keep_files/);
  assert.doesNotMatch(pages, /previews|branch_slug|GITHUB_REF_NAME/);
});

test('no other workflow publishes to gh-pages', () => {
  for (const name of readdirSync(workflows)) {
    if (name === 'examples-pages.yml') continue;
    assert.doesNotMatch(read(name), /peaceiris\/actions-gh-pages|publish_branch|deploy-pages/, name);
  }
});
