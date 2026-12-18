# Drag-and-drop answers: ordering, grouping and matching

An exercise can ask the learner to put steps of a proof in order, to sort items into groups, or to match items in a table. The
input is STACK's Parsons / drag-and-drop input: ctm-libs draws it (Sortable.js, offline), and ctm-checkers grades it in Python
(standard library only; no SymPy is loaded for it). The answer the learner's page keeps is STACK's own JSON, which
`#| checker:` code can also read.

Everything works from the keyboard: Tab to an item, Space or Enter picks it up, the arrow keys move it, Space or Enter drops
it, Escape cancels, Delete puts it back; changes are announced to screen readers. Touch works as the mouse does, and on a phone the widget also takes taps: below about 32rem of its own width the answer sits above the
available items at full width, a tap on an available item places it, a tap on a placed item selects it and shows up, down and return
buttons (grouping and matching: tap an item, then a column or cell), and the keyboard instructions are hidden but still read by screen
readers (ctm-libs 0.9.1, see its `docs/parsons-input.md`).

## Ordering a proof

````markdown
```{.math-exercise}
#| label: odd-square
#| partial-credit: true
Put the steps of this proof in order: if $n$ is even then $n^2$ is even.

::: {.parsons #proof}
- a: Assume $n$ is even.
- b: Then $n = 2k$ for some integer $k$.
- c: So $n^2 = 2(2k^2)$ is even.
- x: Then $n = 2k+1.$
:::
#| answer: [a, b, c]
```
````

The list holds the items, `- key: text`. A key is letters, digits, `_`, `.` and `-` (at most 40); the text is the page's usual
exercise text (inline Markdown, `$...$` math; a line that continues the text is indented). **Items that are not in the answer are
distractors.** The exercise has `mode: parsons` unless it says `mode: custom` and gives a `#| checker:` (below).

`#| answer:` is the model proof, in a small notation:

| Notation | Meaning |
|---|---|
| `[a, b, c]` | the steps in this order |
| `c(b, c)` | `b` and `c` may come in either order (STACK's `proof_c`) |
| `opt(b)` | the step `b` may be left out |
| `iff([a, b], [c, d])` | an "if and only if" proof: the two directions may come in either order (`proof_iff`) |
| `cases(a, [b], [c])` | proof by cases: `a` first, then the cases in any order (`proof_cases`) |
| `goal(a, b, g)` | the cases `a`, `b` in any order, then the goal `g` (`proof_goal`) |
| `ind(a, [b], [c], d)` | induction: first, the base and the step in any order, last (`proof_ind`) |

Sub-lists nest: `[a, iff([b, c], [d]), e]`. A key can be quoted if it needs other characters (`"a b"`). This is **nested proofs
as nested lists** (the `proof_*` types of STACK); the items in the `:::` div stay one flat list, because that is what the learner
drags.

**Grading** is that of STACK's `proof_assessment`: the learner's list is compared with every order the model allows, by the
Damerau-Levenshtein distance (a swap of neighbours counts once). Distance 0 is correct. With `partial-credit: true` the score is
`1 - distance / length`; without it, anything else is wrong. The page tells the learner how many steps must change.

For proofs that can be written in several interleaved orders, give the **dependencies** instead (STACK's
`proof_assessment_dag`): chains of steps that must keep their order; steps in no chain are not allowed, steps of the chains that are
missing are reported.

```markdown
#| depends: [[s1, s2, s3, s5, c6], [s1, s2, s4, c6]]
```

## Grouping and matching

````markdown
```{.math-exercise}
#| label: parity
Sort the numbers.

::: {.parsons #sort columns="Even|Odd"}
- a: $2$
- b: $7$
- c: $10$
- d: $3$
:::
#| answer: {Even: [a, c], Odd: [b, d]}
```
````

`columns="Even|Odd"` makes a **grouping**: one list per column, headed by the texts (or `columns="2"` for numbered columns). The
answer is a mapping from the column to its keys. With `rows="3"` too the input is a **matching** grid: one item in each cell, the
answer lists the cells of a column top to bottom, `-` is an empty cell:

````markdown
::: {.parsons #match columns="Function|Derivative" rows="2" index="|1|2"}
- f1: $x^2$
- f2: $\sin x$
- d1: $2x$
- d2: $\cos x$
:::
#| answer: {Function: [f1, f2], Derivative: [d1, d2]}
#| compare: set-rows
````

`compare` says how the model and the learner's answer are compared (the helpers of STACK's `matchlib.mac`): `cells` (the default of
a matching: each cell holds the model's key), `column-sets` (the default of a grouping: the order within a column does not matter),
`row-sets` (the order within a row does not matter), `set-columns`, `set-rows` (the order of the columns or the rows does not
matter). `compare` is only for a grouping or a matching; an ordering is compared step by step, and a `compare` on its own div stops the build. Any other value stops the build with a message that names `compare`, the value and the valid ones, and so does `cells`, `row-sets` or
`set-rows` on an input without `rows`. Partial credit (`partial-credit: true`) is the keys in the right place less those in a wrong place, over the keys of the
model.

## Using an item more than once (`clone`)

With `clone="true"` every item can be used any number of times: dragging an item from the list takes a copy, the list keeps
every item, and a bin (or Delete) removes a copy. The answer may then repeat a key, and the learner's list is graded against it as
usual (a copy too many or too few is a change). Repeated keys are accepted only with `clone`; without it a key used twice is an
error, in the answer and in the `#| tests:`.

````markdown
```{.math-exercise}
#| label: banana
#| partial-credit: true
Spell the word with the letters; a letter can be used again.

::: {.parsons #word clone="true"}
- b: B
- a: A
- n: N
:::
#| answer: [b, a, n, a, n, a]
#| tests: |
#|   - name: banana
#|     answers: {word: [b, a, n, a, n, a]}
#|     expect: correct
#|   - name: one letter missing
#|     answers: {word: [b, a, n, a, n]}
#|     expect: partial
```
````

The tests build the learner's JSON as the widget writes it: with `clone` the `available` list holds every key.
The grading of an ordering that clones is bounded: a learner who puts more copies than the work allows (the items placed times the steps of
all alternatives, at most 1 000 000) is told to take some away. The page's checker reads the learner's JSON strictly. The decoders of
ctm-checkers that mirror STACK's `parsons_decode` and `match_decode` differ from Maxima's only on JSON that no widget writes (they refuse an
extra object key, a missing `available` and a missing or negative timestamp, and decode the wrapped log form `[[{...},1]]`); that matters only
to code that calls them directly (see ctm-checkers' `docs/parsons.md`).

## Attributes of the div

`columns`, `rows`, `transpose` (lists side by side or one under the other), `clone` (every item can be used any number of times;
a bin removes them), `header` (the heading of an ordering), `available-header`, `index` (a corner and one text per row, `|`
separated), `item-height` and `item-width` (pixels), `width`, `height` (a number and a CSS unit: `px`, `em`, `rem`, `%`, `vw`, ...; `500px`, `12.5em`), `aspect-ratio` (`4/3` or `1.5`, at
most four digits each; with `width` or `height`, not both). A size that the widget would refuse is refused at build time. `answer`, `depends` and `compare` can also be written on the div, which several inputs in one
exercise need. Anything else, or a malformed attribute, stops the render with a message.

A cell holds either drag-and-drop inputs or answer fields (`_[ ]`, `vec[ ]`, `mat[ ]`), not both; several inputs in one cell are
graded one by one and the score is their mean. They are not offered with `variables` or a pool (an exercise with `variables` that only mentions `.parsons` in its text is not
affected).

Give the exercise a unique label to save the learner's arrangement in the
browser. The steps return in the same order when the page reopens. If you
change the exercise, the learner can still read the old arrangement.
**Copy answer** and **Export my answers** include the placed steps even when
saving is off.

## A custom checker

With `#| mode: custom` and `#| checker:` the checker receives the input in `response["inputs"][name]`, read strictly (only the
input's keys, the shape of its mode): `item["order"]` (an ordering: the keys placed, in order), `item["groups"]` (a grouping: a list
of keys per column) or `item["cells"]` (a matching: per column the key of each cell or `None`), and `item["json"]`, STACK's JSON. The
name `parsons` (there when the exercise has a drag-and-drop input) gives the ports of STACK's proof functions:

```python
def check(response, symbols):
    item = response["inputs"]["proof"]
    alternatives = parsons.proof_alternatives(parsons.parse_proof("[a, c(b, c)]"))
    distance, actions = parsons.proof_assessment(item["order"], alternatives)
    return {"score": 1 / (1 + distance), "feedback": "%d steps to change" % distance}
```

## Tests

`#| tests:` works as for other exercises; an answer is written in the notation of `answer`, naming the input:

```yaml
#| tests: |
#|   - name: right
#|     answers: {proof: [a, b, c]}
#|     expect: correct
#|   - name: the distractor
#|     answers: {proof: [a, x, c]}
#|     expect: partial
#|   - name: groups
#|     answers: {sort: {Even: [a, c], Odd: [b, d]}}
#|     expect: correct
```

They run at build time in ctm-checkers, with the real checker (or the author's, in custom mode).

## What the answer looks like (JSON)

STACK's format, `editor.read().json` of ctm-libs: `[[{"used": USED, "available": [keys]}, seconds]]`, `USED[column][row]` a list of
keys: an ordering has `[[[a, b, c]]]` (one column, one list), a grouping one list per column (`[[[a, c]], [[b, d]]]`), a matching one
cell per row (`[[[f1], [f2]], [[d1], []]]`; `[]` is an empty cell). ctm-checkers reads it with the strict reader of
`docs/parsons.md` in that repository: unknown or repeated keys, the wrong shape and oversized text are refused before grading.
