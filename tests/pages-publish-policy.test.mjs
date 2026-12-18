// Only a run for main publishes the examples site. Every site of the organisation shares one browser
// origin, so a page published from a branch or pull request could read what the real sites save in the
// browser. The site is deployed with the Actions deploy of GitHub Pages; nothing is pushed to a gh-pages branch.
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
  const steps = text.split(/\n(?=      - )/).filter(step => step.startsWith('      - '));
  const found = steps.find(step => step.includes(action));
  assert.ok(found, `a step uses ${action}`);
  return found;
}
const jobNames = () => [...pages.slice(pages.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):\s*$/gm)].map(m => m[1]);

test('the workflow can only read; only the deploy job writes Pages, from main, without a checkout', () => {
  assert.match(pages, /^permissions:\n {2}contents: read\n/m);
  assert.ok(jobNames().includes('deploy'));
  for (const name of jobNames()) {
    const text = job(name);
    const permissions = text.match(/^ {4}permissions:(.*)$/m);
    if (permissions) assert.equal(permissions[1].trim(), '', `permissions of ${name} is a mapping`);
    if (name !== 'deploy') assert.doesNotMatch(text, /(pages|id-token|contents): write/, name);
  }
  const deploy = job('deploy');
  const condition = deploy.match(/^ {4}if: (.*)$/m);
  assert.ok(condition, 'the deploy job has a condition');
  assert.ok(condition[1].startsWith("github.ref == 'refs/heads/main'"), condition[1]);
  assert.doesNotMatch(condition[1], /\|\|/);
  assert.match(deploy, /needs: build/);
  assert.deepEqual(blockKeys(deploy, '    permissions:', 6), ['pages: write', 'id-token: write']);
  assert.equal(blockKeys(deploy, '    environment:', 6)[0], 'name: github-pages');
  assert.doesNotMatch(deploy, /actions\/checkout/);
  assert.match(deploy, /uses: actions\/deploy-pages@v5/);
  const checkout = stepOf(job('build'), 'actions/checkout@');
  assert.ok(blockKeys(checkout, '        with:', 10).includes('persist-credentials: false'), 'the build checkout keeps no token');
});

test('the Pages artifact is the tested site, only for main, named by the attempt, read by the deploy under that name', () => {
  assert.equal(pages.split('upload-pages-artifact').length - 1, 1);
  const upload = stepOf(job('build'), 'actions/upload-pages-artifact@');
  assert.match(upload, /upload-pages-artifact@v5/);
  assert.match(upload, /if: success\(\) && github\.ref == 'refs\/heads\/main'/);
  const name = upload.match(/^ {10}name: (.*)$/m);
  assert.ok(job('build').includes(`outputs:\n      site: ${name[1]}`));
  assert.ok(name && name[1].includes('${{ github.run_attempt }}'), 'the artifact name carries the attempt');
  assert.match(upload, /^ {10}path: _site\/$/m);
  assert.ok(stepOf(job('deploy'), 'actions/deploy-pages@').includes('artifact_name: ${{ needs.build.outputs.site }}'), 'deploy-pages reads the same name');
});

test('a deploy of an older commit is skipped: the head check is the first step and guards the deploy', () => {
  const deploy = job('deploy');
  const steps = deploy.slice(deploy.indexOf('\n    steps:\n') + 12).replace(/^ {6}#.*\n/gm, '').split(/\n(?=      - )/);
  assert.match(steps[0], /git ls-remote "https:\/\/github\.com\/\$\{GITHUB_REPOSITORY\}" refs\/heads\/main/);
  assert.match(steps[0], /GITHUB_SHA/);
  // a head that cannot be read fails the job; it must not look like "main moved on"
  assert.ok(steps[0].includes('test -n "$head" || { echo "::error::could not read the head of main"; exit 1; }'));
  assert.ok(steps[0].indexOf('test -n "$head"') < steps[0].indexOf('if [ "$head" = "$GITHUB_SHA" ]'));
  assert.doesNotMatch(steps[0], /secrets|token/i);
  for (const step of steps.slice(1)) assert.match(step, /if: steps\.head\.outputs\.current == 'true'/);
});

test('the site is not pushed to a branch and no other workflow uses the Pages deploy', () => {
  assert.doesNotMatch(pages, /peaceiris|actions-gh-pages|publish_branch|keep_files|gh-pages|previews|branch_slug|GITHUB_REF_NAME/);
  for (const name of readdirSync(workflows)) {
    if (name === 'examples-pages.yml') continue;
    assert.doesNotMatch(read(name), /peaceiris\/actions-gh-pages|publish_branch|deploy-pages|upload-pages-artifact|pages: write|id-token: write/, name);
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
