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

// The text of one top-level job, from "  name:" to the next key at the same depth.
function job(name) {
  const lines = pages.split('\n');
  const start = lines.findIndex(line => line === `  ${name}:`);
  assert.notEqual(start, -1, `job ${name} exists`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {0,2}\S/.test(lines[i]) && !/^ {2}#/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}
// The lines of a block: those after the line that equals `header`, indented by exactly `indent` spaces.
function blockKeys(text, header, indent) {
  const lines = text.split('\n');
  const start = lines.indexOf(header);
  assert.notEqual(start, -1, `${header.trim()} exists`);
  const keys = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(' '.repeat(indent)) || line[indent] === ' ') break;
    keys.push(line.slice(indent).trim());
  }
  return keys;
}
// The text of the step of a job that uses the action (a step starts with "      - ").
function stepOf(text, action) {
  const lines = text.split('\n');
  const start = lines.findIndex(line => line.startsWith('      - ') && line.includes(action));
  assert.notEqual(start, -1, `a step uses ${action}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('      - ')) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}
const jobNames = () => [...pages.slice(pages.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):\s*$/gm)].map(m => m[1]);

test('the workflow can only read; only the publish job writes, from main, without a checkout', () => {
  assert.match(pages, /^permissions:\n {2}contents: read\n/m);
  for (const name of jobNames()) {
    const text = job(name);
    const permissions = text.match(/^ {4}permissions:(.*)$/m);
    if (permissions) assert.equal(permissions[1].trim(), '', `permissions of ${name} is a mapping`);
    if (name !== 'publish') assert.doesNotMatch(text, /contents: write/, name);
  }
  const publish = job('publish');
  const condition = publish.match(/^ {4}if: (.*)$/m);
  assert.ok(condition, 'the publish job has a condition');
  assert.ok(condition[1].startsWith("github.ref == 'refs/heads/main'"), condition[1]);
  assert.doesNotMatch(condition[1], /\|\|/);
  assert.match(publish, /needs: build/);
  assert.deepEqual(blockKeys(publish, '    permissions:', 6), ['contents: write']);
  assert.doesNotMatch(publish, /actions\/checkout/);
  const checkout = stepOf(job('build'), 'actions/checkout@');
  assert.ok(blockKeys(checkout, '        with:', 10).includes('persist-credentials: false'), 'the build checkout keeps no token');
});

test('the site is written at the root, whole, with no kept files or preview folder', () => {
  const publish = job('publish');
  assert.match(publish, /destination_dir: \.\s*$/m);
  assert.equal(pages.split('actions-gh-pages').length - 1, 1);
  assert.doesNotMatch(pages, /keep_files|previews|branch_slug|GITHUB_REF_NAME/);
});

test('no other workflow publishes to gh-pages', () => {
  for (const name of readdirSync(workflows)) {
    if (name === 'examples-pages.yml') continue;
    assert.doesNotMatch(read(name), /peaceiris\/actions-gh-pages|publish_branch|deploy-pages/, name);
  }
});

test('the test workflow can only read and cannot run for ever', () => {
  const text = read('test.yml');
  assert.match(text, /^permissions:\n {2}contents: read\n/m);
  assert.match(job2(text, 'test'), /^ {4}timeout-minutes: \d+$/m);
});

function job2(text, name) {
  const lines = text.split('\n');
  const start = lines.findIndex(line => line === `  ${name}:`);
  assert.notEqual(start, -1);
  return lines.slice(start, start + 8).join('\n');
}
