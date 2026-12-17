# Installation and setup

[Start here](../README.md) · [Authoring guide](authoring.md)

## Install CTM Assessment

math-exercise is a part of [CTM Assessment](https://github.com/Erasmus-CTM/ctm-assessment),
which installs it together with AI feedback, JSXGraph and the Python
extensions at versions tested together. Install and list only the package:

```sh
quarto add https://erasmus-ctm.github.io/ctm-assessment/ctm-assessment.zip
```

```yaml
filters: [ctm-assessment]
```

math-exercise uses CTM Assessment's library ctm-libs for its settings, its
languages, the page's Python runtime and AI feedback, and its checker library
ctm-checkers for every check (in the browser, in the build-time question tests
and in the rounding of generated variants). Without the package, or without
ctm-checkers in it, a page with math-exercise stops rendering with the install
command above; with a CTM Assessment older than 0.10 it stops with the update
command.

Requirements: Quarto 1.8.27 or later (the earliest version tested) and a browser. Students'
browsers download Pyodide 0.28.3 and SymPy from jsDelivr: Pyodide starts loading
in the background when a page with exercises opens, and SymPy, the packages
the page's checkers import and the exercises' `packages:` follow in that
start stage (the page lists them when it is rendered, with the Python of the
other CTM components on it), so the first **Check** finds them there; a package
the list missed loads on the first **Check** as before. No `{pyodide}` block is needed; if a Pyodide extension is on the
page, math-exercise reuses its runtime. The exercise scripts and styles are
files the browser caches, loaded once per page.

**Block form.** Write exercises as ` ```{.math-exercise} ` (with the dot). This
renders on every supported Quarto, with no setting in the page. The older form
` ```{math-exercise} ` still works on Quarto 1.8, but newer Quarto (checked with
1.11.9) reads its name as the language `math` and sends the page to Jupyter, so
a page that uses it needs `engine: markdown` in its front matter (in
`_quarto.yml` it has no effect). A `{pyodide-python}` block, from the Pyodide
extension, needs `engine: markdown` on newer Quarto in either case.

| Feature | What it needs | If it is missing |
|---|---|---|
| **Feedback** button (AI feedback or a copyable prompt) | nothing: AI feedback is part of CTM Assessment | `math-exercise: {feedback: false}` hides the button; a site built without AI feedback (`ai-feedback: enabled: false`) has none. |
| Graphical answers, diagram context (`jsxgraph:<id>`) | the JSXGraph extension, part of CTM Assessment | No block with that `assessment_id`: rendering stops with a message naming the fix. |
| Extra Pyodide packages (`#| packages: networkx`) | nothing to install | Loaded in the browser on first Check. |

Invalid exercise source (for example a malformed `mat[...]` or a diagram
reference without its block) stops rendering with a message. Before 0.9.0
these messages were printed but the render continued and published a broken
exercise.

## What the build needs

Most pages need nothing on your computer beyond Quarto. You need Python when
you generate variants (`#| variables:`) or test an exercise (`#| tests:`).
Install it once, with the packages in this table:

| What | Version | Why |
|---|---|---|
| Python | 3.12 (recommended: the tests run on it). The checker library supports 3.9 and newer. | Runs the build-time tools. |
| PyYAML | 6 or newer | Reads the declarative `tests:` lists and the project settings (`_quarto.yml`) that the label check reads. |
| SymPy | 1.13.3 | The version students' browsers use. A newer one can grade an edge case differently. |

```sh
python3 -m pip install pyyaml sympy==1.13.3
```

To check the installation, run:

```sh
python3 -c "import sympy, yaml; print(sympy.__version__)"
```

It should print `1.13.3`. The build runs `python3` on macOS and Linux and
`python` on Windows, so on Windows write `python` (or `py -3`) in both
commands. If the build cannot find this Python, set the environment variable
`MATH_EXERCISE_PYTHON` to the full path of the Python you installed the
packages into.

---

## Feedback setup

For feedback directly on the page, follow the [connection guide](https://github.com/Erasmus-CTM/ctm-libs/blob/main/docs/installation.md#provider-settings-and-data-sent). Without a connection, Feedback prepares a message to copy into an AI chat.

---

## Development of math-exercise

The repository builds and tests math-exercise without the CTM Assessment
package, against installations of ctm-libs, ctm-checkers (the Python checker
library math-exercise grades with, in the browser and at build time) and
JSXGraph (for graphical answers). All three are git-ignored here:

```sh
quarto add ../ctm-libs --no-prompt                   # a ctm-libs checkout (its main)
quarto add ../ctm-checkers --no-prompt               # a ctm-checkers checkout (its main)
quarto add jsxgraph/jsxgraph-quarto --no-prompt
CTM_COMPONENT_DEV=1 quarto render
```

`CTM_COMPONENT_DEV=1` tells the component's `ctm-bootstrap.lua` (a copy of
ctm-libs' `bootstrap/ctm-bootstrap.lua`, kept byte-identical) that this is a
development build; without it the render stops because the package is
missing. CI does the same with the current `main` of ctm-libs, ctm-checkers and
ctm-stack (math-exercise pins none of them), or the commits that a review
commit's `CTM-Review-Refs` trailer names, and logs the commits it resolved. A page with an exercise needs ctm-checkers too: without it the render
stops with the CTM Assessment install command.

Regression tests: install Node dependencies with `npm ci` and the three
extensions above, then run `npm test`. The tests read ctm-libs' files from
`CTM_LIBS_EXTENSION` (for example `_extensions/Erasmus-CTM/ctm-libs`; without
the variable they look in `_extensions/`), ctm-checkers from
`CTM_CHECKERS_EXTENSION` (its `_extensions/ctm-checkers` folder; without the
variable they look in `_extensions/` and its owner folders) and render their
projects with `CTM_COMPONENT_DEV=1`. Set `JSXGRAPH_EXTENSION` if JSXGraph is
installed outside `_extensions/`. The checker tests also require Python with
SymPy 1.13 or later and NetworkX 3.4 or later (CI uses the browser's SymPy
1.13.3).
Install Quarto (or set `QUARTO_BIN`) to run the rendered-document tests; they
are skipped when Quarto is unavailable. CI requires and runs them. The tests
use local renderers and a mocked AI endpoint; no model or credentials are
needed. In VS Code, **Terminal → Run Task…** offers the same commands
(`.vscode/tasks.json`): the default test task runs the tests, the default
build task renders and then tests. For the Playwright tests see the
[browser-test guide](browser-tests.md).
