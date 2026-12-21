// math-exercise pins no other Erasmus-CTM repository: its CI builds against the current main of
// ctm-libs, ctm-checkers and ctm-stack, a review ref or an input selects other commits, and each run logs the
// commits it resolved. JSXGraph (another owner) stays pinned.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const workflows = readdirSync(join(root, '.github/workflows')).filter(name => /\.ya?ml$/.test(name)).map(name => `.github/workflows/${name}`);
const files = ['.github/actions/quarto-dependencies/action.yml', ...workflows];

test('there is no pin file and nothing reads one', () => {
  assert.equal(existsSync(join(root, '.github/pins.json')), false);
  for (const path of [...files, 'tests/helpers/ctm-libs.mjs', 'tests/helpers/ctm-checkers.mjs', 'tests/helpers/ctm-stack.mjs', 'docs/installation.md', 'docs/equiv.md']) {
    assert.doesNotMatch(read(path), /pins\.json|steps\.pins/, path);
  }
});

test('every Erasmus-CTM checkout follows main unless a review ref or an input names a ref', () => {
  let seen = 0;
  for (const path of files) {
    const lines = read(path).split('\n');
    lines.forEach((line, i) => {
      const match = line.match(/repository:\s*Erasmus-CTM\/([\w-]+)/);
      if (!match || match[1] === 'math-exercise') return;
      const ref = lines.slice(i, i + 4).find(x => /^\s*ref:/.test(x));
      assert.ok(ref, `${path}: ${line.trim()}`);
      assert.doesNotMatch(ref, /[0-9a-f]{40}/, `${path}: ${ref.trim()}`);
      // A branch name, the action's resolved ref (inputs, then review refs, then main), or an override whose default is a branch (never a commit).
      assert.match(ref, /ref:\s*(main|\$\{\{\s*steps\.refs\.outputs\.ctm-[a-z]+\s*\}\}|\$\{\{[^}]*\|\|\s*'[\w\/-]+'\s*\}\})\s*$/, `${path}: ${ref.trim()}`);
      seen += 1;
    });
  }
  assert.ok(seen >= 6, 'the action and the parity workflow check the dependencies out');
  const action = read('.github/actions/quarto-dependencies/action.yml');
  for (const name of ['ctm-libs', 'ctm-checkers', 'ctm-stack']) {
    assert.match(action, new RegExp(`inputs\\.${name}-ref \\|\\| steps\\.review\\.outputs\\['${name}'\\] \\|\\| 'main'`), name);
  }
  assert.match(read('.github/workflows/parity.yml'), /repository: Erasmus-CTM\/ctm-assessment\n\s+ref: main\n/);
});

test('JSXGraph stays pinned to a commit', () => {
  for (const path of ['.github/actions/quarto-dependencies/action.yml', '.github/workflows/parity.yml']) {
    assert.match(read(path), /JSXGRAPH: .*\|\| '5c68cfd0ba9696bc733e30ed9652d9a2b4c4d073'/, path);
  }
});

test('the example site uses the matching JSXGraph core and stylesheet', () => {
  const config = read('_quarto.yml');
  const base = 'https://cdn.jsdelivr.net/npm/jsxgraph@1.14.4/distrib/';
  assert.ok(config.includes('src_jxg: ' + base + 'jsxgraphcore.js'));
  assert.ok(config.includes('src_css: ' + base + 'jsxgraph.css'));
});

test('each run logs the dependency commits it resolved', () => {
  for (const path of ['.github/actions/quarto-dependencies/action.yml', '.github/workflows/parity.yml']) {
    const text = read(path);
    assert.match(text, /Dependency commits this run resolved/, path);
    assert.match(text, /rev-parse HEAD/, path);
    assert.match(text, /GITHUB_STEP_SUMMARY/, path);
  }
});
