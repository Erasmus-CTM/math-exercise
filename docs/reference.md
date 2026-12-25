# Detailed functionality reference

[Start here](../README.md) · [Authoring guide](authoring.md)

## Basic syntax

````markdown
```{.math-exercise}
#| label: my-task
#| caption: Task title
#| vars: x
Question text with an input field: _[correct_answer]
```
````

Give every option in a `#|` line at the top of the block. Anything else on the opening line
(an `#id`, other classes, `key=value`) is ignored: it sets no option and gives the exercise no
anchor on the web page. To link to an exercise, use its label: `[Task 1](#my-task-question)`.
The older opening ```` ```{math-exercise} ```` still works on Quarto 1.8, but only without
anything else on the line; see [installation](installation.md) for newer Quarto.

---

## Formatting the question text

The question text is Markdown-like text, not HTML:

- Math in `$...$`, `$$...$$`, `\(...\)`, `\[...\]` or `\begin{...}...\end{...}`
  is passed to the math renderer unchanged, so `$a<b<c$` works. Math may span
  several lines (a line break inside math is a space). A bare
  `\begin{...}...\end{...}` gets its own delimiters: inline for matrices,
  `array`, `cases`, `aligned`, `gathered` and `split`, display for the others.
- Outside math, `***bold italic***`, `**bold**`, `*italic*` and `` `code` `` are
  formatted, also around math (`**Part $a$:**`); `$` inside a code span is a
  dollar. `\*` and `` \` `` give a literal `*` and `` ` ``.
- A line break in the source is a line break on the page; a blank line leaves
  an empty line. A backslash at the end of a line (Markdown's hard break) is
  the same as a plain line break.
- HTML tags and entities (`<strong>`, `&nbsp;`, `<br>`) are shown as text. Use
  the Markdown above instead: put several answer fields on separate lines
  rather than spacing them with `&nbsp;`.

Native generated variants use `#| variables:` and the exact native authoring API.
Legacy `parameters` syntax fails explicitly. See [native authoring](build-time-variants.md).

---

## Input fields in the question text

| Marker | Width | Element |
|--------|-------|---------|
| `_[answer]` | narrow (~10 chars) | `<input>` |
| `__[answer]` | medium (~20 chars) | `<input>` |
| `___[answer]` | wide, 2-row | `<textarea>` |
| `vec[a,b,c]` | bracketed vector | one `<input>` per component |
| `mat[a,b;c,d]` | bracketed matrix | one `<input>` per cell |
| `mat{name=A, rows=2, cols=auto, ...}` | resizable matrix | student chooses an `auto` dimension |

Multiple fields in one exercise are checked together when clicking **Check**.
In a one-line field, Enter clicks **Check**. In a wide (two-row) field, Enter
starts a new line. In every kind of input (fields, matrix cells, equivalence
reasoning lines, drag-and-drop lists), Ctrl+Enter (Cmd+Enter on a Mac) clicks
**Check**; or Tab to the button.
The answer inside `[...]` is a SymPy expression, e.g. `pi * 9`, `x**2 + 2*x + 1`.

Vector components are separated by commas. Matrix columns are separated by
commas and rows by semicolons. Separators nested inside parentheses, brackets,
or braces are preserved, so `vec[atan2(y,x),sqrt(x)]` has two components.
Vectors are columns by default; add `#| vecdir: row` for a row vector. Each
component or cell is checked independently, highlighted independently, and
receives a localized label in feedback. Explicit `field-labels` override those
generated labels. The same label is the field's accessible name (its
`aria-label`), which a screen reader announces: the author's label, else
`Component 2` or `Row 1, column 2`, else `Answer` or `Answer field 2`. In a
question with several vectors or matrices, a name also gives the number of its
answer (in the order of the markers): `Answer field 2, Component 1`, and
`Answer field 3` for a scalar field after them. A cell of a dynamic matrix is
named by ctm-libs from the catalogue text `matrixCell`, as `A, row 1, column 2`.

Dynamic matrices use `mat{...}` and currently require `mode: custom`. Each
matrix needs a unique `name`; `rows` and `cols` are either a fixed non-negative
integer or `auto`. For an automatic axis, configure `initial-rows` or
`initial-cols` and optional `min-*`/`max-*` bounds. A minimum of zero lets the
student select the single canonical empty matrix.

```{.math-exercise}
#| mode: custom
#| checker: |
#|   def check(response, symbols):
#|       Z = response["inputs"]["Z"]["matrix"]
#|       return Z == Matrix(0, 0, [])
#| tests: |
#|   def test(check, symbols):
#|       assert check({"inputs": {"Z": {"matrix": zeros(0,0)}}}, symbols)
#|       assert not check({"inputs": {"Z": {"matrix": zeros(3,1)}}}, symbols)

Enter a matrix whose number of columns is part of the answer:
mat{name=Z, rows=3, cols=auto, initial-cols=1, min-cols=0, max-cols=3}
```

The checker receives a SymPy `Matrix` at
`response["inputs"][name]["matrix"]`, plus `rows`, `cols`, `raw`, and parsed
`expressions` in the same named input record. The legacy flattened
`response["expressions"]` remains available for backward compatibility.

```{.math-exercise}
#| vars: x
Enter a vector: vec[x+1,2*x]
Enter a matrix: mat[1,0;0,x]
```

### Optional starting answers

Fields are empty by default. Only an activity that intentionally asks students to
revise an existing draft should declare `initial-values`:

````markdown
```{.math-exercise}
#| initial-values: ["40"]
What is $6\cdot7$? _[42]
```
````

The JSON array contains one string per answer field, in displayed order (matrix
entries row by row). Use `""` for a field that should remain empty. These are
starting responses, never replacement answer keys. The array must match the
initial fields; pooled tasks reapply it when another task is selected. Omit the
option for ordinary exercises. No page script or MutationObserver is needed.


---

## Options (`#|`)

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `label` | string | `math-exercise-N` | Unique ID of the exercise |
| `caption` | string | — | Title shown above the exercise. With a caption the exercise starts closed, and a student opens it by selecting the title |
| `vars` | comma-separated, each with an optional kind | — | the variables of the answer, e.g. `x, y, r`. A kind after a variable says what it is: `x real, n integer`. See [Variables, domains and exact values](#variables-domains-and-exact-values) |
| `check-domain` | `true` / `false` | `false` | also ask that the answer is defined at the same real values as the correct answer. See [Variables, domains and exact values](#variables-domains-and-exact-values). For `equivalent`, `exact` and `set` |
| `decimals` | `close` / `exact` | `close` | `exact` accepts a decimal only when it is exactly the value, so `0.33333333333` is not accepted for `1/3`. See [Variables, domains and exact values](#variables-domains-and-exact-values). For `equivalent`, `exact` and `set` |
| `mode` | see [Check modes](#check-modes) | `equivalent` | Check mode |
| `forbid-calls` | function names | — | Ask students to carry out these operations themselves. |
| `reject` | SymPy expression | — | Reject this expression (even if correct) — only for `mode: equivalent`/`exact`; in `mode: numeric` it has no effect and the build warns (use `mode: exact` for a required form) |
| `tolerance` | number or `N%` | — | only for `mode: numeric`: absolute or relative tolerance |
| `decplaces` | integer | — | only for `mode: numeric`: round both sides to N decimal places before comparing |
| `sigfigs` | integer | — | only for `mode: numeric`: round both sides to N significant figures before comparing |
| `form` | `factored` / `expanded` / `single_fraction` / `lowest_terms` | — | representation additionally required for correctness — only for `mode: equivalent`/`exact` |
| `checker` | multiline Python | — | trusted author checker for `mode: custom`; define `check(response, symbols)` |
| `tests` | list of cases, multiline Python or `.py` path | — | optional build-time checks: a list of cases (name, answers, expected result), or Python that defines `test(check, symbols)`; see [Tests owned by an exercise](question-tests.md) |
| `packages` | comma-separated package names | — | Pyodide packages the checker needs, e.g. `networkx`; intended for `mode: custom`. They load into the checker's own worker; a fresh custom worker loads them on every Check, using cached downloads where available |
| `givens` | multiline `name = expression` | — | exact data for a `mode: custom` checker without variants; the checker reads `response['variables']`. Same restricted grammar as generated mathematics; not together with `variables` |
| `similar-data` | comma-separated names | — | givens (or number/expression variables of `variables`) that a generated similar problem may replace; `mode: custom` only. See [Similar practice problems](#similar-practice-problems) |
| `note` | text | — | a short note that names each generated variant in the review, written with the variables (`variables` only) |
| `variants` | integer | `25` | the number of approved variants that the generator aims for in an exercise with `variables` |
| `response` | `jsxgraph:iframe-id` | — | obtain arbitrary JSON from a JSXGraph assessment iframe instead of expression fields |
| `embed-response` | `true` / `false` | `false` | move the referenced JSXGraph iframe into the exercise card, between the question and controls |
| `partial-credit` | `true` / `false` | `false` | average multiple fields, partially score sets, and award `form-credit` for equivalent answers in the wrong form |
| `form-credit` | number from `0` to `1` | `0.5` | score for an equivalent answer that fails `mode: exact` or the requested `form` |
| `pool` | `true` / `false` | `false` | enable a task pool |
| `vecdir` | `col` / `row` | `col` | orientation of every `vec[...]` marker in the exercise |
| `field-labels` | comma-separated | — | optional human-readable labels for answer fields, e.g. `S, E, M`; missing labels fall back to `Answer` or numbered field names |
| `context` | comma-separated element IDs, or `none` | — | AI-feedback context: reference explicit `.math-exercise-context` block(s) by id, or `none` to disable the automatic context. See [AI feedback context](#ai-feedback-context) |
| `context-text` | authored text | — | Adds explicit learning context alongside the rendered question and selected context. `context: none` suppresses it. Generated variants resolve its placeholders per variant. |
| `save` | `true` / `false` | follows `math-exercise: save`, then the shared `ctm-assessment: save` | `false` does not keep this exercise's answers in the browser; `true` keeps them |
| `similar` | `true` / `false` | follows `ai-feedback: similar` (`false`) | offer the similar practice problem button for this exercise. See [Similar practice problems](#similar-practice-problems) |
| `harder`, `simpler`, `same` | short text | — | guidance for the AI when it makes a harder, simpler or same-level similar problem |
| `feedback-policy` | policy name | — | the AI feedback policy of this exercise. See [AI feedback](#ai-feedback) |
| `feedback-context` | comma-separated element IDs, `none` or `auto` | — | the same as `context`; when both are set, `feedback-context` wins. A `jsxgraph:<id>` entry names a board |
| `answer` | notation of [Drag-and-drop answers](parsons.md) or [equivalence reasoning](equiv.md) | — | the model answer of a drag-and-drop or equivalence exercise |
| `depends` | list of lists | — | chains of steps that must keep their order, for proofs with several valid orders; they replace the model order (see [parsons.md](parsons.md)) |
| `compare` | `cells`, `column-sets`, `row-sets`, `set-columns` or `set-rows` | `cells` for matching, `column-sets` for grouping | how a grouping or matching answer is compared with the model (see [parsons.md](parsons.md)) |
| `boards` | comma-separated iframe IDs | — | JSXGraph iframes that receive the values of a generated variant, or the values of a handwritten pool of variants. See [Optional figures for variants](variant-figures.md) |
| `board-title` | text | — | accessible title of those figure iframes |
| `solution-target` | element ID | — | page element that shows the solution of a generated variant, instead of the exercise card |

The build warns when it ignores an unknown `#|` option. The warning names the exercise and suggests a similar option when it can
(for example, `tolerance` for `#| tolerence: 0.01`). It also lists the accepted values for an unrecognised choice such as
`#| mode: numric` or `#| pool: ture`. This check covers `mode`, `form`, `vecdir`, `partial-credit`, `pool` and `embed-response`.
The CTM Assessment package builds with warnings by default. Setting `ctm-assessment: strict: true` stops the build on these warnings.

---

## Document options (YAML front matter)

```yaml
math-exercise:
  lang: de          # UI language (default: ctm-assessment: lang, then lang, then en)
  feedback: auto    # auto (default) | true | false
  stop-after: 30    # seconds before a running check offers Stop (default: ctm-assessment: stop-after, then 20)
```

`feedback: auto` (the default) and `true` give every exercise the **Feedback**
button; `false` hides it. AI feedback is part of CTM Assessment, so nothing has
to be installed for it (before 0.10.0, `auto` showed the button only when the
separate ai-feedback extension was installed). A site built without AI
feedback (`ai-feedback: enabled: false`, for example in a profile, or
`CTM_FEEDBACK=off quarto render`) has no Feedback button; a page that sets
`feedback: true` is then named in one build message.

An exercise in `mode: custom` without a `checker` has no static check: only
AI feedback can assess it. In a build without AI feedback (where its feedback
is on, any `feedback:` but `false`) the setting `ai-feedback: without-ai`
decides: unset, the build stops and names the exercise; `text` shows its
caption and question (a pool's first task, a generated exercise's first
variant) without answer fields and Check button, with a note that it has no
automatic feedback in this version; `self-check` is the same as `text` for
now; `drop` leaves it out. See CTM Assessment's reference for the setting.
This needs a ctm-libs that offers `ctm.policy.withoutAI`; with an older one
such an exercise is rendered as before.

These options combine key by key across `_quarto.yml`, profiles,
`_quarto.yml.local`, `_metadata.yml` files and the page's front matter: a
page that sets `lang` keeps the project's `feedback` and `stop-after`.
`ctm-assessment: {lang: nb, stop-after: 30}` sets the language and Stop time
of every CTM Assessment component at once; `math-exercise:` overrides them
for this component.

---

## PDF, Word and other files

A format without the page's scripts (PDF, Word, EPUB, Markdown, a notebook)
prints the question with room to write. The answers, the checker and the
options of the cell are left out.

| In the exercise | On paper |
|---|---|
| `_[ ]`, `__[ ]`, `___[ ]` | a short line, a longer line, several lines |
| `vec[ ]`, `mat[ ]` | an empty vector or matrix of the same size |
| `mat{ }` | a line; the size is not given away |
| `initial-values` | the starting answer before the line; the rows of a matrix are separated by semicolons |
| `.parsons` | the items, with a line for the number of each step; an empty table for a grouping or a matching (its columns are always across the top) |
| `.equiv` | the first lines, then empty lines |
| `pool: true` | the first question of the pool |
| `variables` | the first variant, with the same approval as on the web page; a book needs that setting in `_quarto.yml`, not in a chapter |

The items of a `.parsons` input are printed in the order in which you wrote
them, as on the web page. So do not write them in the right order.

Quarto prints a `.solution` block as well. To keep it out of these files, put
it in `::: {.content-visible when-format="html:js"}`. A page’s `\newcommand`
does not reach exercise formulas in Word or Typst. Write out the formula in the exercise for those formats.

A checked list item such as `- [x]` stops the build in a math exercise. Use a
`{.choice-exercise}` block for multiple choice.

For a page that opens with a pool or a question with a diagram or another block
inside it, set `description:` in the page header to supply the teaser for a Quarto listing.

---

## Interface language

Currently supported: **English (`en`)**, **German (`de`)**, and
**Norwegian Bokmål (`nb`; `no` is accepted as an alias)**.
**Default is English** – without any setting, the interface appears in English.

The extension resolves the language in this order:

1. `math-exercise: lang:` – explicit override
2. `ctm-assessment: lang:` – the language of every CTM Assessment component
3. **Quarto's own `lang:`** – the normal case
4. `en` – fallback

Quarto's own key is therefore enough; no extra option is needed:

```yaml
---
title: "Math Exercises"
lang: de
filters:
  - ctm-assessment
---
```

Regional variants are shortened (`de-DE` → `de`); Norwegian `no` and Nynorsk
`nn` get the Bokmål interface. An unsupported language (e.g. `fr`) silently
falls back to English instead of breaking the render. The interface texts are
in CTM Assessment's message catalogue, shared by all its components.

Translated: the buttons (**Check**, **Input help**, **Feedback**), the
input-help table, all answer feedback messages, the settings dialog, and the
instruction given to the AI: on a Norwegian Bokmål page, the tutor responds
in Norwegian Bokmål.

**Not** translated: the exercise text itself – that lives in the code block
and stays exactly as you write it.

### Multilingual projects

Since the language comes from Quarto's own `lang:`, the extension works with
multilingual setups without any extra effort. With a Quarto-profile-based
setup, one `lang:` per profile is enough:

```yaml
# _quarto-de.yml
project:
  output-dir: docs/de
lang: de
```

```yaml
# _quarto-en.yml
project:
  output-dir: docs/en
lang: en
```

Each language is its own render pass; the text is then fixed in the
respective HTML output. A language switcher linking to the other version
therefore also switches the extension's language automatically.

### Adding another language

The interface texts, in Lua (the buttons) and in JavaScript (everything else),
are in CTM Assessment's message catalogue, in ctm-libs
(`locales/math-exercise.js`, shared with the other components' catalogues). A
new language is added there with all its texts; see ctm-libs'
[development guide](https://github.com/Erasmus-CTM/ctm-libs/blob/main/docs/development.md#messages).

---

## Check modes

### `mode: equivalent` *(default)*

Accepts **any mathematically equivalent** representation.
`pi*9`, `9*pi`, `3**2 * pi` are all correct for `[pi * 9]`.

An exact key is compared with an exact answer exactly: a different number is wrong however
small the difference, so `0` and `(1/2)**41` are not accepted for `(1/2)**40`. When a decimal number is
involved (`0.1 + 0.2` for `0.3`), the usual noise of floating-point numbers is allowed: up to 10⁻¹⁰, and
for values below 1 up to 10⁻¹⁰ times the value, so `1.602e-19` is not accepted for `-1.602e-19`. For large values
the allowance is in proportion to the value (`6.022e23` and `6.022*10**23` are the same number). A sum of decimal
numbers that comes to zero is zero: `0.1 + 0.2 - 0.3` and `0` accept each other, because the noise of such a sum is
that of its terms, not of its value.
`mode: set` compares each element the same way, with 10⁻⁸ for decimal numbers.

### `forbid-calls`

Use `#| forbid-calls: diff, integrate` or `#| forbid-calls: [diff, integrate]` when students should carry out an operation themselves. For example, `diff(x^2,x)` normally earns full marks for `2*x`. With `forbid-calls: diff`, the student must give the derivative without calling `diff` or `Derivative`. The key can still use these functions. This works in equivalent, exact, numeric and set modes and requires ctm-checkers API 1.3.

### `mode: equivalent` + `reject: expression`

Equivalent terms are accepted – **except** the given expression.
Useful for simplification tasks: the student can't just type the original.
The comparison uses SymPy's normalised form of that one expression, so other
unfinished forms (for example `(-x-1)^2` below) are still accepted. Use
`form: expanded` or `form: factored` when the whole task depends on the form.

```yaml
#| mode: equivalent
#| reject: (x+1)**2
```

→ `(x+1)^2` and `(1+x)^2` are rejected; `x^2 + 2x + 1` is accepted.

### `mode: exact`

The **strictest** check mode: accepts only the canonical SymPy representation
of the answer expression. Useful when exactly one specific form is required.

```yaml
#| mode: exact
Give 6/8 fully reduced: _[3/4]
```

→ `3/4` is accepted. `6/8` is rejected – **even though** SymPy reduces `6/8`
and `3/4` to the same internal object on parse (so a plain string comparison
of the two couldn't tell them apart): `mode: exact` additionally checks the
**raw text you originally typed** for un-reduced numeric fractions (including
ones hidden inside expressions like `1/4 + 2/4`) and rejects them.

For algebraic expressions, `exact` is equally strict via the canonical string
comparison, e.g. factored vs. expanded:

```yaml
#| mode: exact
#| vars: x
Give the factored form of x² + 2x + 1: __[(x+1)**2]
```

→ `(x+1)**2` is accepted; `x**2+2*x+1` (mathematically equivalent, but a
different representation) is rejected.

### `mode: numeric`

Compares **numeric values** instead of symbolic expressions – useful for
rounding, measurement, or approximation tasks. Exactly one of the following
options controls the allowed deviation. Without one, the answer must equal the
correct value to within 10⁻⁸ of the correct value's size: |answer − correct| ≤ 10⁻⁸·|correct|, so
`1.000000005` is accepted for `1`, `3.2000000001e-9` for `3.2e-9`, and `0` or `1.602e-19`
are not accepted for `-1.602e-19`. A correct value of `0` accepts only `0` (and a value that is zero up to rounding
noise, such as `0.1 + 0.2 - 0.3`, or an exact number that is zero though not simplified, such as
`sqrt(2) + sqrt(3) - sqrt(5 + 2*sqrt(6))`); use `tolerance` to accept small deviations from it:

| Option | Meaning |
|--------|---------|
| `tolerance: 0.5` | absolute tolerance: \|answer − correct\| ≤ 0.5 |
| `tolerance: 5%` | relative tolerance: 5% of the correct value |
| `decplaces: 2` | round both values to 2 decimal places, then compare (school rounding of the decimal value: 5.395 → 5.40, 0.125 → 0.13) |
| `sigfigs: 3` | round both values to 3 significant figures, then compare (same school rounding) |

Set one of the three. If you set more, only the first of `decplaces`, `sigfigs`, `tolerance` (in this order) is used, and the build warns about the others.

```yaml
#| mode: numeric
#| tolerance: 0.005
Approximate π to two decimal places: _[pi]
```

→ `3.14` is accepted (|3.14 − π| ≈ 0.0016); `3.15` (≈ 0.0084) and `3.13`
(≈ 0.0116) are not. With `tolerance: 0.01`, the wrongly rounded `3.15` would
also be accepted, so choose a tolerance no larger than half a unit in the last
requested digit.

Numbers outside the range of a floating-point number (about 10³⁰⁸ and 10⁻³⁰⁸) are compared
exactly, by the same options: `10**400 + 10**380` is not accepted for `10**400` with
`tolerance: 0` or `tolerance: 1`, and `1e-400` is not accepted for `0` with `tolerance: 1%`.
A number whose exponent is above 10000 (`1e20000`) is accepted only when it equals the correct
value to the 15 digits the checker keeps of it; `tolerance`, `decplaces` and `sigfigs` do not apply
to it. A `Sum`, `Integral` or `Limit` that reaches infinity is evaluated first, so a divergent key
such as `Limit(x**2, x, oo)` is the infinity `oo`.

### `mode: string` / `mode: string_ci`

Compares the entered text **literally** (`string`) or **case-insensitively**
(`string_ci`) – no SymPy parsing. Useful for terms, units, or free-text
answers that aren't mathematical expressions.

```yaml
#| mode: string_ci
What is the name of pi? __[Pi]
```

→ `pi`, `Pi`, `PI` are accepted; `3.14` is not.

### `mode: set`

The answer is a **comma-separated list**; order doesn't matter, each element
is checked individually like `equivalent`. Useful for "list all solutions"
tasks.

```yaml
#| mode: set
#| vars: x
Solve x² = 4. All solutions: __[2, -2]
```

→ `-2, 2`, `2,-2`, `sqrt(4), -2` are all accepted; a missing or duplicate
solution is rejected.

### `mode: custom`

Runs trusted, instructor-authored SymPy/Python once for the complete exercise
response. Expression fields and external interactive responses use the same
checker contract.

The checker must define `check(response, symbols)`. For ordinary expression
fields, `response` contains `kind`, `raw`, and an ordered `expressions` list of
parsed SymPy values. `symbols` maps names from `vars` to SymPy symbols. Normal
SymPy names such as `diff`, `minimum`, `Interval`, and `Matrix` are available.
Named dynamic matrices additionally appear in `response["inputs"]`; their
current shape and entries are preserved while they are nonempty. Removing the
final row or column produces the canonical empty `Matrix(0, 0, [])`. AI feedback
receives the matrix name, dimensions, and entries as structured answer data.
The function may return a boolean, a score from `0` to `1`, or a dictionary
containing `score` (or `correct`) and optional plain-text `feedback`. A checker
can assess complete row or column vectors with, for example,
`assessment: {"Z": {"columns": [True, False, True]}}` or
`assessment: {"R": {"rows": [True, False]}}`; the corresponding vectors are
marked as units, and the structured statuses are also available to AI feedback.
Besides booleans and numeric scores, an assessment entry may be `correct`,
`dependent`, `partial`, `incorrect`, `empty`, or `invalid`.

Custom result dictionaries may also set `show_score: False`. The numeric score
is still returned for assessment, but a partial result is displayed as
“Partially correct” without a percentage. This is useful when a percentage
would disclose a hidden property of the answer.

#### Matrix basis assessment

For basis problems, use the shared `assess_basis(...)` helper instead of
duplicating rank, dependence, scoring, coloring, and feedback logic in every
checker. See the **[complete `assess_basis` API reference](../docs/assess-basis.md)**
for its parameters, callback contract, scoring rule, statuses, edge cases, and
row/column examples.

#### Graph construction assessment

For graph-theory construction problems, use the shared free-placement
`JXG.QuartoGraphEditor` API and convert its response with the browser-side
`graph_from_response(...)` helper. See the **[complete graph-editor API
reference](../docs/graph-editor.md)** for interactions, configuration, response
schema, NetworkX validation, and a complete Quarto example.

#### General custom-checker example

The following example demonstrates a custom checker that assesses a property
of one symbolic expression. It does not use the matrix basis helper.

````markdown
```{.math-exercise}
#| label: monotone-increasing
#| vars: x
#| mode: custom
#| checker: |
#|   def check(response, symbols):
#|       from sympy.calculus.util import continuous_domain
#|       f = response["expressions"][0]
#|       x = symbols["x"]
#|       interval = Interval(0, 1)
#|       try:
#|           derivative = diff(f, x)
#|           regular = (f.free_symbols <= {x}
#|                      and f.subs(x, 0).is_real is True
#|                      and continuous_domain(f, x, interval) == interval
#|                      and continuous_domain(derivative, x, interval) == interval)
#|           lower = minimum(derivative, x, interval) if regular else S.NegativeInfinity
#|           rise = simplify(f.subs(x, 1) - f.subs(x, 0))
#|           valid = regular and lower.is_nonnegative is True and rise.is_positive is True
#|       except (NotImplementedError, ValueError, TypeError):
#|           valid = False
#|       return {"correct": valid,
#|               "feedback": "Require a real function with a continuous derivative, non-negative derivative throughout [0,1], and a positive endpoint rise. Use an expression whose domain and derivative sign SymPy can establish."}
#| tests: |
#|   def test(check, symbols):
#|       x = symbols["x"]
#|       for f in (x, x**2, exp(x), x**3+x):
#|           assert check({"expressions": [f]}, symbols)["correct"]
#|       for f in (S.One, -x, x-1/(100*(x-Rational(1,2))), I*x):
#|           assert not check({"expressions": [f]}, symbols)["correct"]

Give a real function with a continuous derivative that is non-decreasing on $[0,1]$ and satisfies $f(1)>f(0)$:
$f(x)=$ ___[]
```
````

Custom checker code is shipped in the generated HTML, is visible to students,
and executes in browser-side Pyodide. It must therefore come only from trusted
document authors. Student strings go through the extension's existing SymPy
expression parser and are never concatenated into the custom checker source;
invalid expressions and checker exceptions are shown as errors.

#### Tests belong to the exercise

See the [question-test guide](question-tests.md) for both formats and runner commands.

For `mode: custom`, an optional `tests: |` block lives directly beside the
checker. Define `test(check, symbols)` and use ordinary Python assertions to
cover valid answers, invalid answers, and important edge cases. SymPy names
and the same assessment helpers as the browser checker are available.

````markdown
```{.math-exercise}
#| label: positive-integer
#| mode: custom
#| checker: |
#|   def check(response, symbols):
#|       n = response["expressions"][0]
#|       return {"correct": n.is_integer is True and n.is_positive is True}
#| tests: |
#|   def test(check, symbols):
#|       assert check({"expressions": [Integer(3)]}, symbols)["correct"]
#|       assert not check({"expressions": [Rational(3,2)]}, symbols)["correct"]
#|       assert not check({"expressions": [Integer(-1)]}, symbols)["correct"]

Give a positive integer: _[]
```
````

When an exercise contains tests, `quarto render` runs them using native
Python and stops the build on failure, identifying the exercise label. Install
the packages in [What the build needs](installation.md#what-the-build-needs),
plus any packages imported by the checker (for example, NetworkX). Set `MATH_EXERCISE_PYTHON` to choose a Python
executable. Exercises without a tests block retain their existing build
requirements. The tests run in ctm-checkers, CTM Assessment's Python checker
library, which also grades in the browser (see
[where the runner lives](question-tests.md#where-the-runner-lives)).

Run the same tests directly, without rendering, with:

```bash
python _extensions/math-exercise/question-tests.py lesson.qmd
```

Pass the files that contain exercise blocks, including any included QMD files.
For longer fixtures, keep the question readable with one line:
`#| tests: _includes/tests/tree.py`. That file defines the same
`test(check, symbols)` function. Paths are relative to the Quarto project root,
or the document directory outside a project; run the standalone command from
that directory too. Each test file belongs to its named exercise. The examples'
source panels show referenced test files in a separate collapsed section, so
authors can copy the exercise and its tests together.

This repository's `npm test` and GitHub action call that same runner. Tests
travel with the copied exercise and remain visible in its documentation source
panel; they are excluded from the page's grading data. They are trusted
author code executed during the build. Native tests exercise checker logic;
they do not replace browser interaction checks or certify Pyodide parity.

### Arbitrary JSON from JSXGraph

Graphical answers use the MIT-licensed
[`jsxgraph-quarto`](https://github.com/jsxgraph/jsxgraph-quarto) extension
(version 1.1.0 or later, which contains the generic assessment bridge). It is
part of CTM Assessment, whose filter runs it before math-exercise. A component
development build installs it with `quarto add jsxgraph/jsxgraph-quarto` and
enables both filters, in either order:

```yaml
filters:
  - jsxgraph
  - math-exercise
```

Give a JSXGraph iframe an `assessment_id` and register a response provider:

````markdown
```{.jsxgraph assessment_id="my-board"}
var board = JXG.JSXGraph.initBoard(BOARDID, {axis: true});
var point = board.create('point', [0, 0]);

JXG.QuartoAssessment.register({
  board: board,
  response: function () {
    // Any JSON-serializable value is allowed.
    return { point: [point.X(), point.Y()] };
  },
  ai: {
    render: true,
    summary: function (data) {
      return { point: data.point };
    }
  }
});
```

```{.math-exercise}
#| mode: custom
#| response: jsxgraph:my-board
#| embed-response: true
#| checker: |
#|   def check(response, symbols):
#|       x, y = response["point"]
#|       return {"score": 1 if y > x else 0}
#| tests: |
#|   def test(check, symbols):
#|       assert check({"point": [1,2]}, symbols)["score"] == 1
#|       assert check({"point": [2,1]}, symbols)["score"] == 0
#|       assert check({"point": [1,1]}, symbols)["score"] == 0

Move the point above the line $y=x$.
```
````

`embed-response: true` changes only the rendered placement: the JSXGraph block
remains a separate source block, but its iframe is moved into the exercise card
between the question and the controls. Leaving the option unset preserves the
standalone board placement.

The two fenced blocks deliberately remain siblings rather than being nested.
This lets the JSXGraph and `math-exercise` Quarto filters parse their own block
types independently; the browser relocates the already-rendered iframe after
the page loads.

The payload has no required educational schema: objects, arrays, numbers,
strings, booleans, and null values are decoded into ordinary Python types.
Functions, cyclic structures, DOM nodes, and live JSXGraph objects are not JSON
and must be converted by the response provider. The transport validates the
iframe window and request id, times out after five seconds, and has a 1 MB
accidental-overload limit.

Custom checkers that need another package included with Pyodide may list it in
the exercise options. The browser can cache package downloads, but every custom Check loads the packages into a fresh interpreter:

```yaml
#| mode: custom
#| packages: networkx
```

The optional `ai` configuration is independent of local assessment:

- `summary` may be a JSON value or a function of the response. It is capped
  before inclusion in the AI prompt.
- `render: true` converts the current JSXGraph board to a PNG and attaches it
  for vision-capable providers.
- Providers that reject image input with a format/capability error are retried
  once with the textual summary only.
- The full arbitrary response JSON stays local and is not sent to the AI.

Because the generated JSXGraph iframe is sandboxed with an opaque origin, the
bridge communicates with `postMessage`; the parent never attempts direct DOM
access. Custom checker code and board source remain visible in the generated
page and must come from trusted document authors.

### Variables, domains and exact values

Three options change what "the same value" means. Each is off by default, so an exercise that does not use them is graded as before. They work with the `equivalent`, `exact` and `set` modes; in another mode the build warns that they have no effect.

**A kind in `vars`: what is known about a variable.** Without a kind, a variable may be any number, even a complex one, so `Abs(x)` is not accepted for `sqrt(x^2)`. For a real `x` the two are equal.
Write the kind after the variable, and the correct answer and the student's answer are both read with it.

```
#| vars: x real
#| reject: sqrt(x^2)
Simplify $\sqrt{x^2}$ for real $x$: _[Abs(x)].
```

The kinds are `real`, `positive`, `nonnegative` and `integer`. Each stands directly after its variable, and the entries are separated by commas or spaces: `vars: x positive, n integer, y`. Here `y` has no kind.
With `x positive`, the answer `x` is accepted for `sqrt(x^2)`. This is different from the `assume_pos=true` setting of the step-by-step input (see [equiv.md](equiv.md)) and from Maxima's `assume(...)` in STACK question code; they work on other inputs.
Only equivalence uses the kind. `reject`, `mode: exact` and `form` look at how the answer is written, with no kind, so the student's `sqrt(x^2)` is still caught by `reject: sqrt(x^2)` and still not an exact copy of `Abs(x)`.
In mathematics fields, `e` and `E` stand for Euler's number, and `i`, `I` and `j` for the imaginary unit.
Declare a letter in `vars` to use it as a variable. Declarations are case sensitive.
For example, with `vars: x E`, `E` is a variable and `e^x` means `exp(x)`.
Scientific notation such as `2e-3` remains a number.

Only these four lowercase words are kinds; every other name is a variable, as before. A kind word with no variable before it, two kinds for one variable and a misspelt kind after a variable (`x reals`, `x Real`) stop the build and say what to write.

**`check-domain: true`: the same real values.** An ordinary check accepts `(x^2-1)/(x-1)` for `x+1`, because they are equal wherever both are defined. That suits a task that asks the student to simplify.
If the domain is part of the task, add `check-domain: true`: the answer must also be defined at the same real values as the correct answer, and `(x^2-1)/(x-1)` is then not accepted for `x+1`.
The student is told where it differs, at the difference nearest to 0: "Your answer is not defined at x = 1, but the correct answer is." A point is written exactly when it is simple (`1`, `-7/13`, `3.14`, `π/2`) and as a decimal with "≈" otherwise (`x ≈ 1.414`). On a Norwegian or German page the decimal comma is used (`x ≈ 1,414`, `3,14`).
The check looks at the places where a fraction, a root or a logarithm stops being defined. It finds them exactly for a fraction of polynomials (up to degree 24), on the whole real line. For any other expression, and for a polynomial of higher degree (searched only out to 300), it looks for a change of sign: closely between -30 and 30, more coarsely out to 300, and out to 3000 when the expression has `exp` or `log`.
It cannot prove that two domains are equal. It misses a place that it does not find: one where the expression touches 0 without changing sign (`cos(x-1/3)-1`), one beyond that range, or one in a very large expression. A step that is not a real number counts as undefined, so `x^(1/3)` is undefined for negative `x`. In `mode: set` this check looks at each item separately. It does not check the domain of a matrix or a set written as a single mathematical object.

**`decimals: exact`: the exact value.** By default (`decimals: close`) a decimal that agrees with the correct answer to about ten digits is accepted, so `0.33333333333` is accepted for `1/3`. That suits an answer from a measurement.
If the task asks for the exact value, write `decimals: exact`: a decimal is accepted only when it is exactly the value (`0.5` for `1/2`). It does not ask for a particular way of writing the answer; for that, use `mode: exact` or `form`.

In the page's request to ctm-checkers the options are `var_kinds`, `check_domain` and `decimals`; teachers write only the names above.

### Partial credit

Partial credit is opt-in for built-in modes:

```yaml
#| partial-credit: true
#| form-credit: 0.5
```

- Multiple fields are averaged, with empty fields counting as zero. The score
  on the screen and the score that is saved are the same number; a blank field
  does not make the saved result invalid. A field that cannot be read (a typing
  error such as `7+`) also earns zero and keeps its "could not read" message; the
  other fields keep their share. (An exercise where nothing could be checked, every field blank
  or unreadable, is not an attempt and is not saved as one.) A field whose key
  cannot be checked (the student sees "tell your teacher") is left out of the
  grade altogether: it counts neither as zero nor in the total, so one such
  field and one correct answer are saved as correct.
- `set` uses `max(0, M − (S − M)) / E`, where `M` is the number of matched
  elements, `E` the number expected, and `S` the number submitted: each extra
  guess cancels one match. For an expected set of four, `1, 2` scores 0.5 and
  `1, 2, 5` scores 0.25.
- A mathematically equivalent answer that fails `mode: exact` or `form`
  receives `form-credit`.
- Other individual built-in checks remain binary.
- Custom checkers may always return any score from `0` to `1`.

The default remains binary, so existing documents keep their current behavior.

### Form checking (`form`)

In addition to correctness, the answer can be required to be in a specific
**representation** (combinable with `mode: equivalent` or `mode: exact`):

| Value | Required form |
|-------|---------------|
| `factored` | fully factored, e.g. `(x+1)*(x+2)` |
| `expanded` | fully expanded, e.g. `x**2 + 3*x + 2` |
| `single_fraction` | a single fraction instead of a sum of fractions |
| `lowest_terms` | a fully reduced fraction |

```yaml
#| mode: equivalent
#| vars: x
#| form: factored
Factor x² + 3x + 2: __[(x+1)*(x+2)]
```

→ `(x+1)*(x+2)` is accepted; `x**2 + 3*x + 2` is mathematically correct but
not factored, so it's reported as "correct, but not in factored form".

`form: lowest_terms` works both for algebraic fractions (via SymPy's
`cancel()`) and for **plain numeric fractions** – there, the raw text is
checked directly against `numerator/denominator`, independent of SymPy's
automatic reduction at parse time:

```yaml
#| mode: equivalent
#| form: lowest_terms
Reduce 6/8 fully: _[3/4]
```

→ `3/4` is accepted; `6/8` (mathematically equal, but not fully reduced) is
rejected as "not in reduced form".

Difference from `mode: exact`: `form: lowest_terms` + `mode: equivalent`
accepts **any** value-equal, fully reduced notation (e.g. `3/4` or `0.75`)
without requiring the exact string of the `correct` field. `mode: exact`
additionally requires that exact string.

---

## Task pool

With `#| pool: true` and `---` as a separator, you can define **multiple
variants**. One variant is picked randomly per page load and stored for the
session.

````markdown
```{.math-exercise}
#| label: circle-pool
#| caption: Circle area
#| pool: true

Compute the area of a circle with r = 3 cm.
A = _[pi * 9] cm²

---

Compute the area of a circle with r = 5 cm.
A = _[pi * 25] cm²

---

Compute the area of a circle with r = 7 cm.
A = _[pi * 49] cm²
```
````

- All variants share the same options (`vars`, `mode`, `reject`).
- The chosen variant stays stable within the browser session (no change on
  re-render).
- A **↻ button** in the top-right of the exercise loads a new (different)
  random variant.

---

## AI feedback

Every exercise has a **Feedback** button using CTM Assessment's shared AI
feedback ([ctm-libs](https://github.com/Erasmus-CTM/ctm-libs)). By default it
builds a copyable prompt without an API account. The cogwheel opens the shared
settings dialog for copy/API mode, base URL, model, API key and browser storage.
No provider presets are bundled. Existing math credentials are available through
an explicit import in that dialog; they are never selected silently.

**Check** runs the mathematical checker. **Feedback** does not run Python or the
checker: it collects the current response and reuses only matching prior Check
results. Editing, resizing or selecting another pool variant invalidates that
evidence and pending feedback. Graph payloads stay local; only the explicitly
provided AI summary and optional image are sent for feedback.

AI feedback comes with CTM Assessment; math-exercise loads it from ctm-libs, so
nothing is bundled here. To hide the button, see `feedback` under
[Document options](#document-options-yaml-front-matter).

All context collection and teaching instructions belong to ctm-libs' AI feedback.
Omitted `context` collects preceding section prose; `context: none` opts out;
`context: id1,id2` selects reusable `.ai-context` blocks shared with text and both
Python integrations, followed by the prose of the exercise's own section
without those blocks. See the [shared guide](https://github.com/Erasmus-CTM/ctm-libs/blob/main/docs/reference.md).

### Progressive hints

Each further Feedback click on the same exercise (on the same page) makes
the feedback more concrete:

| Attempt | Behavior |
|---------|----------|
| 1st | One diagnostic question pointing toward the first likely mistake; no formula, method, intermediate value, or answer |
| 2nd | A conceptual hint naming what to inspect; no formulas, calculations, substitutions, intermediate values, or answer |
| 3rd | Procedural guidance in at most three steps; a general formula is allowed, but task values, arithmetic, and the final answer remain hidden |
| 4th+ | A concise complete worked solution with substitutions, calculations, and the final answer |

The attempt count is stored per page path and exercise label in
`sessionStorage`, so it survives a page reload within the browser session.
Failed, cancelled and stale requests do not consume a hint.

Before producing any hint, the tutor is instructed to treat the exact task and
learning context as authoritative. It must preserve stated givens, grouping,
signs, operators, notation, units, domains, assumptions, and constraints; avoid
silently importing conventions from a familiar problem type; and verify factual
and mathematical claims against the supplied material. Unsupported claims about
"typical" values, plausible ranges, magnitudes, or likely error causes are
forbidden. When the source is genuinely ambiguous, the tutor should ask a
guiding question rather than invent an interpretation.

### How the feedback prompt is assembled

The shared API builds a structured request with task, materials, labelled current
responses, private checker evidence, localized teaching criteria and an explicit
hint step. Mathematics retains its English, German and Norwegian Bokmål teaching
instructions: exact givens and notation, private assessment, short feedback,
LaTeX formatting and the four levels above. Step four permits a full solution;
earlier steps prohibit it.

Evidence includes only statuses, finite scores and known matrix row/column
assessments from an unchanged earlier Check. Expected answers, checker code,
checker messages, arbitrary result properties and Python errors are excluded.
Copy mode exposes the same prompt policy as API mode. Images must be attached
separately when using a copied prompt.

### Provider and model portability

The shared runtime owns provider negotiation, the 60-second timeout,
cancellation, capability caching and safe Markdown/LaTeX rendering. Mathematics
adds a language-script validation retry and allows an image-unsupported endpoint
to retry using the explicit graphical summary. Errors never consume hint steps.
See the [shared API](https://github.com/Erasmus-CTM/ctm-libs/blob/main/docs/api.md)
for current settings, request limits and transport behavior.

### AI feedback context

By default, the LLM only saw the exercise text itself – it had no idea that,
say, "convert to binary" actually means "convert to 8-bit two's complement",
because that rule was explained in a paragraph above the exercise, not inside
it. `math-exercise` sends that surrounding context along automatically, with
an explicit option for context that doesn't live in the same section.

**Automatic (no authoring changes needed).** Every exercise collects the
prose (paragraphs, lists, its own section heading) written since the last
heading in the document, and sends it to the LLM as background context. Just
explain the scheme in normal text above the exercise(s) – as many exercises
as you like can share the same explanation. This part is resolved once, at
render time.

**Explicit, for context outside the current section.** Tag any Quarto
content with a unique id and the `.math-exercise-context` class, and
reference it from any exercise – anywhere on the page, in any order – via
`#| context: id1, id2, ...`:

````markdown
::: {#fp16 .math-exercise-context}
IEEE-754 half precision: 1 sign bit, 5 exponent bits (bias 15),
10 mantissa bits.
:::

```{.math-exercise}
#| label: fp-decode
#| context: fp16
Decode 0x3C00 as a half-precision float: _[1]
```
````

The block renders as normal, visible content on the page (styled as a light
callout) – students see the same explanation the AI gets. Unlike the
automatic case, this part is resolved lazily, client-side, when Feedback is
clicked, using the current prose and preserved LaTeX source. The Quarto filter
attaches source metadata to formulas in explicit context blocks. Dynamically
generated mathematics can also be recovered from MathJax 3/4 (HTML or SVG) and
KaTeX. Inline and display mathematics retain their delimiters; rendered glyphs
are never flattened into a substitute formula.

Context rules for explicit references:

- Several ids may be supplied as a comma-separated list; their order becomes
  the order in the AI request, and the same block may be reused by several
  exercises.
- Missing ids, elements without the `.math-exercise-context` class, empty
  blocks, and blocks that exceed the remaining budget are skipped with a
  browser console warning rather than failing the request.
- Combined budget: 6,000 characters across all of an exercise's explicit
  context blocks; a block that would exceed it is omitted whole (never cut
  mid-block). The automatic case has its own, separate 1,500-character cap
  (keeping the most recent whole blocks, since those are closest to the
  exercise). Collection stops before a block that would exceed the cap; a
  single oversized final block therefore leaves automatic context empty.
  Use explicit references for longer explanations. Neither path cuts through
  a formula to meet its budget.
- Since CTM Assessment 0.9 the listed blocks are followed by the prose of the
  exercise's own section (since its heading), without the listed blocks, under
  the automatic case's 1,500-character cap: the task's data stated in the
  section reaches the feedback too.

To opt an exercise out of context entirely, use `#| context: none`.

**Question and caption mathematics.** The filter also preserves the question
and caption before typesetting. Pool questions refresh that source on every
draw. Correct-answer attributes are removed from the saved question source;
inputs become their current field labels in the request, and dynamic matrices
remain named placeholders. Student work is sent separately. When reading page
content, the serializer excludes hidden elements, controls and previous feedback.

If rendered mathematics has neither saved source nor a supported renderer's
source, the request contains `[Mathematical source unavailable]` and the browser
console reports it. This avoids silently turning, for example, `\frac{N}{l}`
into `Nl`. Re-rendering a document with the updated extension adds the source
metadata; existing published HTML is not changed by updating the extension alone.

The [AI feedback examples](https://erasmus-ctm.github.io/math-exercise/ai-feedback.html)
include a solenoid example. To inspect a request, open the browser's Network
panel, request feedback, and examine the chat-completions request's
`messages[1].content`, especially `<learning_context>` and `<task>`.

The regression tests use local renderers and a mocked AI endpoint; no model or
credentials are needed. How to run them: [development](installation.md#development-of-math-exercise).

The AI request contains the selected context, the task, and the student's
current response as individually labelled fields. A separate private assessment
list, when a matching Check exists, contains only the corresponding checker statuses and normalized scores
(`correct`, `partial`, `incorrect`, `empty`, or `invalid`) and is labelled as internal evidence that must
never be quoted or summarized to the student. Everything is clearly delimited
and accompanied by an instruction to treat it as data rather than as
instructions (a prompt-injection mitigation, given that both course content and
the student's own answer end up inside the prompt). It does **not** include the
expected answer. The limited private status metadata lets feedback acknowledge
correct work and focus on the next mathematical idea without exposing the
solution or repeating information already shown by the interface.

For clearer multi-field feedback, authors can provide labels explicitly:

```yaml
#| field-labels: S, E, M
```

Without this option, existing documents remain compatible: a single input is
labelled `Answer`, while multiple inputs become `Answer field 1`, `Answer field
2`, and so on. Too few supplied labels are completed with these fallbacks;
extra labels are ignored with a browser console warning. Empty fields are kept
in the AI request so feedback can identify what is still missing.

### Privacy

The base URL, API key, and model configuration remain in the student's
browser. However, requesting feedback sends the resolved context, exercise
text, and student response to the configured AI provider. Course authors
should reference only material they are comfortable sending to that
provider, and students should follow the provider's applicable privacy
policy.

---

## Input syntax for students

The collapsible **input help** shows all the important notations:

| Expression | Input |
|------------|-------|
| x² | `x^2` or `x**2` |
| √x | `sqrt(x)` |
| ⁿ√x | `root(x, n)` |
| π | `pi` |
| e | `E` |
| sin(x) | `sin(x)` |
| ln(x) | `ln(x)` |
| \|x\| | `Abs(x)` |
| ∞ | `oo` |
| ∫f dx | `integrate(f, x)` |
| d/dx f | `diff(f, x)` |

Basic operators: `+` `-` `*` `/`
Power: `^` or `**`
Brackets: `(` `)`

---

## Interaction with a Pyodide extension

Math exercises work with or without interactive Python cells on the same page.
All ordinary math questions on a page use one dedicated Python worker, independent
of the notebook and programming exercises. SymPy starts loading in the background.
Drag-and-drop questions use the same worker but do not need SymPy.

Custom checkers run teacher-written Python code. Every custom Check uses a fresh
Python worker, which is discarded afterwards. Packages used in custom checkers
can take time to load on each Check, even when their downloads are cached.
Equivalence-reasoning questions use their Maxima runtime instead.

A slow Check offers **Stop** after 20 seconds. Loading has its own timer: after
180 seconds the page offers Stop, or reports a startup failure. Stop discards only the math worker involved; if ordinary
math checks are waiting for that worker, they are cancelled too. The next
Check starts a new worker. Interactive Python notebook variables and running
programming exercises are unaffected. Change the check time with
`math-exercise: {stop-after: 30}` (seconds), or for all CTM components with
`ctm-assessment: {stop-after: 30}`.

Grading runs in the learner's browser; this separation prevents accidental
interference between activities, not deliberate changes to browser-side grades.

Python cells (pyodide-interaktiv) come with CTM Assessment. List only the
package as the filter:

```yaml
filters: [ctm-assessment]
```

## Rendered examples

The examples from `main` are published as a small navigable
[math-exercise examples site](https://erasmus-ctm.github.io/math-exercise/),
with focused pages for basic exercise features, expressions and equivalence,
AI feedback and context, open-ended assessment, graphical JSXGraph responses,
graph-theory constructions, and Norwegian vector/matrix input. Every rendered
exercise and graph has a collapsed panel containing its complete source. The
graphics page includes
pooled point selection, a draggable one-period window, movable piecewise-linear
graphs, and freehand-curve assessment. The original all-in-one regression page remains
available from the site. The complete Quarto project is rebuilt automatically
whenever `main` changes. Only `main` is published, with the GitHub Pages Actions deploy;
branches publish no preview, and each deployment replaces the whole published site.

---

## Configurable shared teaching policies

AI feedback loads named definitions from `ai-feedback: policy-files:` (one path
or an ordered list, relative to the project root); the files of the project,
profiles, `_metadata.yml` and the page add up. Files contain
`ai-feedback.policies` and optional targeted `exercises` entries. Loading a
file alone does not change the baseline. Select a policy with
`ai-feedback: policy:` (the nearest setting wins); use
`#| feedback-policy: name` on a cell for an exercise specialization. The
earlier keys `project-policy`, `page-policy` and `page-policy-files` keep
working in CTM Assessment 0.9 with a build warning.

A named policy can `extend` another using `extends: parent-name`. Omitted fields
inherit from its parent and effective integration baseline. `base-prompt`
applies throughout the activity; each step adds its `step-prompt`. A supplied
`steps` list replaces the complete inherited sequence; `steps: []` selects review
mode. Step limits and solution permissions override policy-level values.
Run/Check resets by default; select `reset-on-run: false` to preserve progression.
Explicit Reset always restarts it. The old `prompt`, authored `defaults` and
`integrations` forms are rejected.

See the [shared policy guide](https://github.com/Erasmus-CTM/ctm-libs/blob/main/docs/feedback-policies.md).

### Standalone example

`example.qmd` demonstrates this package with shared feedback. In a [development setup](installation.md#development-of-math-exercise) run `CTM_COMPONENT_DEV=1 quarto render example.qmd`; no other integration extension is required. The example builds automatically on pushes and pull requests; download the `standalone-example` Actions artifact. Feedback defaults to copy mode, which needs no API key.

### Page and exercise feedback policies

Put teaching policy definitions in YAML files and activate them explicitly with
`policy` or a cell's `#| feedback-policy: name`. A policy file registers
definitions; `policy-files` alone does not change page behavior. The same
named policy can be reused across integrations.

YAML `ai-feedback.exercises.<integration>.<label>` targets one authored label;
an explicit named selection takes precedence over that entry. Omitted settings
inherit; `steps` replaces the entire list. See the
[shared policy guide](https://github.com/Erasmus-CTM/ctm-libs/blob/main/docs/feedback-policies.md).
# Reusable matrix-input API

The editor has one shared home in ctm-libs. The Lua filter calls
`ctm.matrix.use()` to register its scripts and styles once per page.

`_extensions/ctm-libs/ui/ctm-matrix-input.js` and `ctm-matrix-input.css` expose the
existing dynamic editor independently of the exercise runtime, Python checker,
and AI feedback. Include both assets and use the classic browser global:

```js
const renderer = MatrixInput.create({
  idPrefix: 'question1',
  zeroDimensions: 'reject',
  maxEntries: 64,
  labels: { matrixCell: '{name}, row {row}, column {column}' },
  onChange({ kind, value }) {
    // Invalidate validation, grading and feedback evidence on every change.
    // kind is edit, resize, or write; value contains untouched raw strings.
  },
});
const spec = {
  name: 'A',
  rows: { auto: true, initial: 2, min: 1, max: 8 },
  cols: { auto: false, initial: 2, min: 2, max: 2 },
};
host.innerHTML = renderer.renderHTML(spec).html;
const editor = renderer.mount(host.firstElementChild);
editor.write({ rows: 2, cols: 2, raw: ['x+x', '0.1', '1/2', ''] });
const response = editor.read(); // {type: 'matrix', rows: 2, cols: 2, raw: [...]}
editor.resize(3, 2);
editor.setState({ status: 'incorrect', cells: [['invalid']] });
editor.reset();
editor.destroy(); // Call before removing/replacing the editor.
```

Dimensions and bounds are integers up to 20. Fixed axes have equal `initial`,
`min` and `max`; resizable axes use `auto: true`. `maxEntries`, when supplied,
bounds the product of the configured axis maxima, so every selectable shape
fits. Invalid writes and resizes are rejected before changing the DOM.
`resize` preserves surviving cells by row/column; removed cells are discarded.
`write` requires exactly `rows * cols` raw strings in row-major order. No
trimming, scalar parsing, decimal normalization or algebraic rewriting occurs.
`reset` restores the mounted shape and raw values. `destroy` removes component
listeners and is idempotent. Remounting destroys the previous instance.

The default `zeroDimensions: 'reject'` requires positive axes. The explicit
`'canonical'` policy collapses any shape with a zero axis to 0 by 0 and restores
the other configured axis when adding a row/column. Math-exercise opts into
this historical policy and retains its custom-checker transport's whitespace
trimming; other consumers must choose their own zero-dimension contract.

The optional labels (the cell name `matrixCell`, the size controls and the
status texts) are listed in ctm-libs' `docs/step6-matrix-labels.md`.
Existing math-exercise locales supply them through its adapter. Each consumer
should choose a distinct `idPrefix` for each editor group.

`setState` accepts an overall `status`, optional `rows`/`columns` arrays and
optional `cells` rows of statuses. A cell overrides its column, then its row,
then the overall status. Supported presentation statuses are `correct`,
`incorrect`, `invalid` (or `error`), `partial`, `dependent`, `empty`, and `''`.
Supplied coordinates must fit the current shape. This only displays a
consumer's assessment; it computes no score or partial-credit policy. Edits,
resizes and writes clear supplied states before notifying the consumer.

The source of this editor is math-exercise. Independent consumers may vendor
these two files under their licenses, recording the upstream repository,
commit and file hashes. Updates should replace the pinned files together;
consumer parsing and grading remain outside the component.

### Similar practice problems

Authors opt in with `ai-feedback: similar: true` (course/page) or
`#| similar: true`; an exercise's `#| similar: false` overrides course opt-in.
Drag-and-drop and reasoning exercises do not offer similar problems. The build warns if you enable them for one of these exercises.
AI-off/exam builds keep generation off. In Feedback settings choose Direct API
and a reasoning generation model (`generator-model` supplies a course default).
Copy mode shows disabled generation actions. Easier, Harder and Another one like
this share the same checks and saved practice panel, without course score events.

Use existing policy files and `generation-policy` to select generation guidance
from the same named dictionary as teaching policies. A common mapping such as
`generation-policy: {default: practice}` retains the shipped generation base.
Policies may define `harder`, `easier` and `same`; exercises append short
`#| harder: ...`, `#| simpler: ...` and `#| same: ...` directives. Generation
ignores teaching hint steps. See `similar-problems.qmd` for three working kinds.

SymPy computes admitted fixed-operation recipes; model answers must agree through
the checker. Where no recipe fits, an independent solve is required and the key
is labelled unverified. Only compatible trusted checkers from the original can
be reused; the model never supplies Python, imports or new response contracts.
The current inherited-data contract permits the original's declared matrix `A`
as exact rational entries and the same fixed scalar response fields. The checker
must enforce any hard task bounds, such as coordinate count at most five.
Resizable matrices, graphical responses and model-written checkers are excluded.

`#| similar-data: h, x0` opens number and expression givens of a custom
exercise to generation, so a similar problem can have new givens for the same
authored checker (example 4 on the similar-problems page: the function and
point of a tangent). The givens come from `#| givens:` (one `name = expression`
per line, exact data without variants, approval or a variant chooser) or from
the number and expression variables of `variables`. The model must supply exactly these names as
mathematical text and write `{{h}}` in the question wherever a given appears.
ctm-checkers' `math_exercise.bind_data` interprets the text with the restricted
grammar used for model keys (never Python source): a number stays an exact real
number, an expression stays a non-constant expression in `vars`, with the
original Symbols. Values outside the exact-value codec are rejected. The checker
then sees the bound values in `response['variables']`, as the original
exercise sees its own givens; the original teacher
answers are not carried over, so it must compute from the variables. The
question shows the bound values from the LaTeX that ctm-checkers returns
(natural logarithms as `\ln`), inside math wherever the marker stands (inline,
display or an environment). With new givens, recipes never replace the
independent solve: only the solve confirms that the question text and the
checker agree, so the key is labelled unverified. The saved problem keeps the
givens as data and the shown LaTeX; reload needs neither AI nor Python, and
before its first check the givens are bound again from the original context and
must show the same LaTeX, otherwise the problem is not graded. A rejected
candidate gets the reason for repair. `similar-data` takes precedence over the
implicit matrix `A` contract.

Practice specifications, answers, results and local key flags are nested in the
original exercise's saved record, with a maximum of ten and a UTF-8 byte budget.
Reload restores without requesting AI, computing keys or grading. Practice is
never scored. A restored key counts as computed only after its recipe gives it
again: it is labelled unverified until then, and the first Check computes it
before grading. If the recipe gives another key, or one its saved answer does
not match, Check stays disabled; if the key cannot be computed (Python fails, or
is stopped), the check reports it and the next Check tries again. A saved
problem in another mode than the exercise's is outdated, as one whose givens
changed. The record is kept in the learner's browser, which cannot bind a key to
its question: a record edited to claim no computed key, to drop the recipe, or
to change answer, recipe and key together is graded with the edited key
(labelled unverified, except in the last case), and a restored problem keeps its
saved grading options. Copy/export
include practice questions, answers and report state. “I think the expected answer is wrong” starts one
independent solve. Disagreement marks the key disputed and suppresses wrong-answer
verdicts; agreement retains the flag. No reports go to GitHub or a central service.

Generation accepts a complete JSON code fence, finite numeric JSON answers, and
variable-name arrays, normalizing them to the same stored mathematical strings.
Omitted mode/variables inherit the original exercise contract. These conveniences
do not bypass recipe admission, computed-key agreement, the original checker, or
independent solving. A rejected candidate receives the concrete validation reason
for repair within the existing two-candidate limit. The panel's **Details** shows
the final rejection reason locally; no report is sent elsewhere. Each generation
request to the provider may take five minutes (ctm-libs' generation budget; a
corrective retry gets a fresh budget), and the independent solve three minutes.

Generated learner responses use the original checker's notation and grading
options, including implicit multiplication (`21x`, `3x^2`), implicit function
application and factorial notation. The original mode, form restrictions,
precision/tolerance, rejection rules and partial-credit settings are inherited;
the model cannot select a less restrictive grading mode. Model keys and recipes
remain separately admitted before a generated problem is shown.

The original toolbar has one Similar problem disclosure. Difficulty choices appear
inside it; saved practice reopens it without a request. Input help and Copy answers
are quiet utilities. Generated cards place reporting and removal in More, expose
reporting beside a mismatch, and show Create another problem when disputed.
Creating another problem keeps the reported record and its local flag.

The reviewed generation stack includes the shared Settings/saved-answer panel
from ctm-libs PR48. Practice-only writes use the adapter's auxiliary-save path;
they retain the original question's score and do not mark it answered. Pending
ordinary edits still notify and invalidate credit normally.

When the original response is a fixed matrix, generated responses must use
`mat[...]` with one answer field per cell in row-major order. Separate scalar
blanks are not accepted as a new matrix response. Flat numbered slots can be
normalized to a grid when the recipe selectors identify every cell unambiguously;
that same upgrade preserves saved cell answers during restore without AI/Python.
Older ambiguous saved layouts remain readable rather than discarding work.
