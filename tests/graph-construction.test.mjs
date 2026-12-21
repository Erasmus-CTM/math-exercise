import {matrixInputSource} from './helpers/ctm-libs.mjs';
import { sharedTestApi } from './helpers/shared-client.mjs';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import vm from 'node:vm';
import { FEEDBACK, LOCALE, RUNTIME, runInContext, sources } from './helpers/ctm-libs.mjs';
import { pythonEnv } from './helpers/ctm-checkers.mjs';

// The JSXGraph extension is a declared dependency (jsxgraph/jsxgraph-quarto),
// installed with `quarto add`, not vendored here.
// `quarto add jsxgraph/jsxgraph-quarto` installs under an owner folder.
const extensionsDir = fileURLToPath(new URL('../_extensions/', import.meta.url));
const jsxgraphDir = process.env.JSXGRAPH_EXTENSION || [join(extensionsDir, 'jsxgraph'),
  ...(existsSync(extensionsDir) ? readdirSync(extensionsDir).map(owner => join(extensionsDir, owner, 'jsxgraph')) : [])]
  .find(dir => existsSync(join(dir, 'lua/jsxgraph.lua'))) || join(extensionsDir, 'jsxgraph');
if (!existsSync(jsxgraphDir + '/lua/jsxgraph.lua')) {
  throw new Error('Install the JSXGraph dependency first: `quarto add` a checkout of jsxgraph/jsxgraph-quarto at 7a6cc35, the commit CI tests (.github/actions/quarto-dependencies), or set JSXGRAPH_EXTENSION');
}
const [source, lua, css, jsxLua, editorSource, examples, docs, quarto, graphics] = await Promise.all([
  readFile(new URL('../_extensions/math-exercise/math-exercise.js', import.meta.url), 'utf8'),
  readFile(new URL('../_extensions/math-exercise/math-exercise.lua', import.meta.url), 'utf8'),
  readFile(new URL('../_extensions/math-exercise/math-exercise.css', import.meta.url), 'utf8'),
  readFile(jsxgraphDir + '/lua/jsxgraph.lua', 'utf8'),
  readFile(jsxgraphDir + '/graph-editor.js', 'utf8'),
  readFile(new URL('../_includes/graph-theory-examples.qmd', import.meta.url), 'utf8'),
  readFile(new URL('../docs/graph-editor.md', import.meta.url), 'utf8'),
  readFile(new URL('../_quarto.yml', import.meta.url), 'utf8'),
  readFile(new URL('../_includes/graphics-new-examples.qmd', import.meta.url), 'utf8'),
]);

function loadBundle(loadPackage) {
  const context = {
    AbortController,
    console,
    document: { addEventListener() {} },
    CTMWorker: {start: async () => ({loadPackage, terminate() {}})},
    setTimeout,
    clearTimeout,
    window: { addEventListener() {},
      __mathExerciseConfig: { lang: 'en' },
      __mathExerciseTestMode: true,
    },
  };
  vm.createContext(context);
  for (const code of sources(FEEDBACK.slice(0, 2))) {
    vm.runInContext(code, context);
    context.window.AIFeedback = context.AIFeedback;
  }
  context.addEventListener = () => {};
  runInContext(context, RUNTIME);
  runInContext(context, LOCALE);
  vm.runInContext(matrixInputSource, context);
  vm.runInContext(source, context);
  return {...context.window.__mathExerciseTestApi, ...sharedTestApi(context.AIFeedback, context.window.__mathExerciseConfig.lang, context.localStorage)};
}

// The names a #| checker: sees (ctm-checkers' checker namespace), as the
// page's checks give them; Python runs with ctm-checkers' wheel (pythonEnv).
function checkerNamespace() {
  return 'from ctm_checkers.math_exercise import namespace as _namespace\nglobals().update(_namespace())';
}

function checker(label) {
  const start = examples.indexOf(`#| label: ${label}`);
  assert.ok(start >= 0, `${label} exercise is missing`);
  const block = examples.slice(start, examples.indexOf('\n```', start));
  return block.split('\n')
    .filter((line) => line.startsWith('#|   '))
    .map((line) => line.slice(5))
    .join('\n');
}

function graph(nodes, edges) {
  return {
    representation: 'undirected-graph',
    nodes: nodes.map((id) => ({ id, x: id, y: -id })),
    edges,
  };
}

test('package lists are validated, deduplicated, and loaded only once', async () => {
  const loaded = [];
  const api = loadBundle(async (name) => { loaded.push(name); });

  assert.deepEqual(Array.from(api.parsePackageList([' networkx ', 'NetworkX', 'sympy'])), ['networkx', 'sympy']);
  assert.throws(() => api.parsePackageList(['https://example.test/package.whl']), /Invalid Pyodide package name/);

  await Promise.all([api.ensurePackages(['networkx']), api.ensurePackages(['NetworkX'])]);
  await api.ensurePackages(['networkx']);
  assert.deepEqual(loaded, ['networkx']);
});

test('parent layout notification targets the sandboxed JSXGraph iframe', () => {
  const api = loadBundle(async () => {});
  const messages = [];
  const iframe = {
    id: 'collapsed-board',
    tagName: 'IFRAME',
    contentWindow: { postMessage: (message, origin) => messages.push([message, origin]) },
  };
  assert.equal(api.notifyExternalLayout(iframe), true);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)), [[{
    protocol: 'jsxgraph-quarto-assessment',
    version: 1,
    type: 'layout',
    assessmentId: 'collapsed-board',
  }, '*']]);
});

test('graph editor creates vertices, toggles edges, serializes, and registers', () => {
  const container = {
    id: 'board', style: {}, children: [], listeners: {}, attributes: {},
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; },
    appendChild(child) { this.children.push(child); },
    addEventListener(name, callback) {
      this.listeners[name] = callback;
    },
    setAttribute(name, value) { this.attributes[name] = value; },
  };
  const events = {};
  const createdPoints = [];
  const registrations = [];
  const resizeCalls = [];
  const board = {
    containerObj: container,
    canvasWidth: 0,
    canvasHeight: 0,
    getBoundingBox: () => [-5, 4, 5, -4],
    getMousePosition: (event) => [event.clientX ?? event.x, event.clientY ?? event.y],
    create(type, args, attributes) {
      if (type === 'point') {
        const point = {
          x: args[0], y: args[1], attributes,
          X() { return this.x; }, Y() { return this.y; },
          setAttribute(next) { Object.assign(this.attributes, next); },
          hasPoint(screenX, screenY) {
            if (!(container.clientWidth > 0 && container.clientHeight > 0)) return false;
            const ownX = (this.x + 5) / 10 * container.clientWidth;
            const ownY = (4 - this.y) / 8 * container.clientHeight;
            return (screenX - ownX) ** 2 + (screenY - ownY) ** 2 <= 100;
          },
        };
        createdPoints.push(point);
        return point;
      }
      if (type === 'button') return { text: args[2], setText(text) { this.text = text; } };
      return { type, args, attributes };
    },
    on(name, callback) { events[name] = callback; },
    resizeContainer(width, height) {
      this.canvasWidth = width;
      this.canvasHeight = height;
      resizeCalls.push([width, height]);
    },
    fullUpdate() {},
    update() {},
    removeObject() {},
  };
  const element = () => ({
    style: {}, children: [], textContent: '', listeners: {},
    setAttribute() {},
    appendChild(child) { this.children.push(child); },
    addEventListener(name, callback) { this.listeners[name] = callback; },
  });
  const context = {
    document: {
      createElement: element,
      querySelector: () => container,
    },
    JXG: {
      JSXGraph: { initBoard: () => board },
      QuartoAssessment: { register: (spec) => registrations.push(spec) },
      Coords: function (_mode, screen) { this.usrCoords = [1, screen[0] / 10, screen[1] / 10]; },
      COORDS_BY_SCREEN: 0,
    },
  };
  vm.createContext(context);
  vm.runInContext(editorSource, context);

  const editor = context.JXG.QuartoGraphEditor.createBoard();
  const first = editor.addVertex(-1.25, 0.5);
  const second = editor.addVertex(1.25, -0.5);
  assert.equal(editor.toggleEdge(first, second), true);
  assert.equal(editor.toggleEdge(first, second), false);
  assert.equal(editor.toggleEdge(first, second), true);
  const expected = {
    representation: 'undirected-graph',
    nodes: [{ id: 1, x: -1.25, y: 0.5 }, { id: 2, x: 1.25, y: -0.5 }],
    edges: [[1, 2]],
  };
  assert.deepEqual(JSON.parse(JSON.stringify(editor.response())), expected);
  assert.deepEqual(JSON.parse(JSON.stringify(editor.summarize({ feedbackPolicy: 'Focus on structure.' }))), {
    representation: 'undirected-graph',
    vertexCount: 2,
    edgeCount: 1,
    vertexIds: [1, 2],
    edges: [[1, 2]],
    degrees: [{ vertex: 1, degree: 1 }, { vertex: 2, degree: 1 }],
    connected: true,
    componentCount: 1,
    components: [[1, 2]],
    isolatedVertices: [],
    cycleRank: 0,
    feedbackPolicy: 'Focus on structure.',
  });
  assert.equal(editor.showControls(true), true);
  assert.equal(container.children[0].style.display, 'block');
  assert.equal(container.attributes['data-graph-editor-ready'], 'true');
  assert.equal(container.children[1].children[2].textContent, 'Hide controls');
  assert.equal(typeof events.down, 'function');
  assert.equal(typeof events.up, 'function');
  editor.register();
  assert.equal(registrations.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(registrations[0].response())), expected);

  editor.clear();
  container.clientWidth = 800;
  container.clientHeight = 520;
  assert.equal(editor.resize(), true);
  assert.deepEqual(resizeCalls, [[800, 520]]);
  const blankTarget = { closest: () => null };
  events.down({ clientX: 400, clientY: 260, target: blankTarget });
  events.up({ clientX: 400, clientY: 260, target: blankTarget });
  assert.deepEqual(JSON.parse(JSON.stringify(editor.response().nodes)), [{ id: 1, x: 0, y: 0 }]);
  events.down({ clientX: 560, clientY: 260, target: blankTarget });
  events.up({ clientX: 560, clientY: 260, target: blankTarget });
  const [firstClicked] = createdPoints.slice(-2);
  events.down({ clientX: 400, clientY: 260, target: blankTarget });
  events.up({ clientX: 400, clientY: 260, target: blankTarget });
  assert.equal(firstClicked.attributes.fillColor, '#f59e0b');
  events.down({ clientX: 560, clientY: 260, target: blankTarget });
  events.up({ clientX: 560, clientY: 260, target: blankTarget });
  assert.deepEqual(JSON.parse(JSON.stringify(editor.response().edges)), [[1, 2]]);
});

test('Lua injects the common editor and exercise packages reach the runtime', () => {
  assert.match(jsxLua, /GRAPH_EDITOR_JS = ioRead/);
  // Either script order: the bridge before the code (v1.1) or after (deferred start).
  assert.match(jsxLua, /assessment_bridge, GRAPH_EDITOR_JS, jsxgraph|jsxgraph, GRAPH_EDITOR_JS, assessment_bridge/);
  assert.match(lua, /data-packages=.*jsonArrAttr\(packages\)/);
  // graph_from_response is ctm-checkers' (the checker namespace has it; the CPython test below uses it).
  assert.doesNotMatch(source, /def graph_from_response/);
  assert.equal((examples.match(/#\| packages: networkx/g) || []).length, 4);
  assert.equal((examples.match(/#\| partial-credit: true/g) || []).length, 4);
  assert.equal((examples.match(/JXG\.QuartoGraphEditor\.summarize\(data/g) || []).length, 4);
  assert.equal((examples.match(/return \{"score": 0\.5/g) || []).length, 4);
  assert.doesNotMatch(examples, /min\(n \/|min\(m \//);
  assert.match(docs, /## `graph_from_response\(response, \*, directed=False\)`/);
});

test('graphical AI context keeps topology, assessment, and learning context separate', () => {
  const api = loadBundle(async () => {});
  const topology = JSON.stringify({ edges: [[1, 2]], degrees: [{ vertex: 1, degree: 1 }] });
  const prompt = api.buildUserPrompt(
    'Construct a tree.',
    `<jsxgraph_response>${topology}</jsxgraph_response>`,
    '<exercise status="partial" score="0.6">The graph contains a cycle.</exercise>',
    [{ id: 'tree-notes', content: 'A tree is connected and acyclic.' }],
  );
  assert.equal(JSON.parse(prompt).materials[0].id, 'tree-notes');
  assert.match(JSON.parse(prompt).responses[0].value, /<jsxgraph_response>/);
  assert.match(JSON.parse(prompt).evidence[0].text, /score="0.6"/);
});

test('graph theory is the final examples tab and exercises use the requested order', () => {
  const tree = examples.indexOf('## Construct a tree');
  const euler = examples.indexOf('## Give a graph with an Euler circuit');
  const nonplanar = examples.indexOf('## Make a non-planar graph');
  const bipartite = examples.indexOf('## Give an example of a bipartite graph');
  assert.ok(tree >= 0 && tree < euler && euler < nonplanar && nonplanar < bipartite);
  assert.equal((examples.match(/#\| caption:/g) || []).length, 4);
  assert.doesNotMatch(graphics, /bipartite-graph-board/);
  assert.match(quarto, /- href: dynamic-matrix-tests\.qmd\n\s+text: Dynamic matrices\n\s+- href: graph-theory\.qmd\n\s+text: Graph theory\n\s+right:/);
});

test('collapsed JSXGraph assessments request layout when opened', () => {
  assert.match(source, /type: 'layout'/);
  assert.match(source, /if \(open && responseFrame\) scheduleExternalLayout\(responseFrame\)/);
  assert.match(lua, /aria-expanded="false"/);
  assert.match(jsxLua, /if \(message\.type === 'layout'\)/);
  // JSXGraph 1.2 accepts this protocol and sizes boards with its own resize
  // observer. Its implementation is covered by the umbrella's layout browser
  // checks; the consumer must not require the retired manual fullUpdate loop.
  assert.doesNotMatch(lua, /math-exercise-body" style="display:none/);
  assert.match(lua, /math-exercise-body" aria-hidden="true"/);
  assert.doesNotMatch(source, /bodyEl\.style\.display/);
  assert.match(source, /bodyEl\.setAttribute\('aria-hidden', String\(!open\)\)/);
  assert.match(css, /math-exercise-cell:not\(\.math-exercise-open\) > \.math-exercise-body[\s\S]*?height: 0;[\s\S]*?visibility: hidden;/);
});

test('shared response conversion and all four NetworkX checkers work', () => {
  const fixtures = {
    tree: graph([1, 2, 3, 4, 5], [[1, 2], [2, 3], [3, 4], [4, 5]]),
    treeCycle: graph([1, 2, 3, 4, 5], [[1, 2], [2, 3], [3, 1], [3, 4], [4, 5]]),
    euler: graph([1, 2, 3, 4], [[1, 2], [2, 3], [3, 4], [4, 1]]),
    nonEuler: graph([1, 2, 3, 4], [[1, 2], [2, 3], [3, 4], [4, 1], [1, 3]]),
    nonplanar: graph([1, 2, 3, 4, 5], [
      [1, 2], [1, 3], [1, 4], [1, 5], [2, 3],
      [2, 4], [2, 5], [3, 4], [3, 5], [4, 5],
    ]),
    planar: graph([1, 2, 3, 4, 5], [
      [1, 2], [1, 3], [1, 4], [1, 5], [2, 3],
      [2, 4], [2, 5], [3, 4], [3, 5],
    ]),
    bipartite: graph([1, 2, 3, 4], [[1, 2], [2, 3], [3, 4], [4, 1]]),
    oddCycle: graph([1, 2, 3, 4], [[1, 2], [2, 3], [3, 1], [3, 4]]),
    tooSmall: graph([1, 2], [[1, 2]]),
  };
  const script = [
    checkerNamespace(),
    `fixtures = ${JSON.stringify(fixtures)}`,
    `exec(${JSON.stringify(checker('jsxgraph-tree-construction'))})`,
    'assert check(fixtures["tree"], {})["score"] == 1',
    'assert check(fixtures["treeCycle"], {})["score"] == 0.5',
    'assert check(fixtures["tooSmall"], {})["score"] == 0',
    `exec(${JSON.stringify(checker('jsxgraph-euler-construction'))})`,
    'assert check(fixtures["euler"], {})["score"] == 1',
    'assert check(fixtures["nonEuler"], {})["score"] == 0.5',
    'assert check(fixtures["tooSmall"], {})["score"] == 0',
    `exec(${JSON.stringify(checker('jsxgraph-nonplanar-construction'))})`,
    'assert check(fixtures["nonplanar"], {})["score"] == 1',
    'assert check(fixtures["planar"], {})["score"] == 0.5',
    'assert check(fixtures["tooSmall"], {})["score"] == 0',
    `exec(${JSON.stringify(checker('jsxgraph-bipartite-construction'))})`,
    'assert check(fixtures["bipartite"], {})["score"] == 1',
    'assert check(fixtures["oddCycle"], {})["score"] == 0.5',
    'assert check(fixtures["tooSmall"], {})["score"] == 0',
    'converted = graph_from_response(fixtures["bipartite"])',
    'assert converted.nodes[1]["x"] == 1.0 and converted.nodes[1]["y"] == -1.0',
    'malformed = fixtures["bipartite"].copy()',
    'malformed["edges"] = [[1, 2], [2, 1]]',
    'try:',
    '    graph_from_response(malformed)',
    '    raise AssertionError("duplicate edge was accepted")',
    'except ValueError:',
    '    pass',
  ].join('\n');
  const result = spawnSync(process.env.PYTHON || 'python3', ['-c', script], { encoding: 'utf8', env: pythonEnv });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
