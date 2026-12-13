# Equivalence reasoning

An exercise can ask the learner for an argument written line by line: solving an equation in steps, simplifying an expression in steps,
a chain of implications. The input is STACK's equivalence reasoning input. ctm-libs draws it (a list of single-line boxes, with the
check of each line under it), and the argument is graded by STACK's own equivalence tests, `ATEquiv` and `ATEquivFirst`, in the
Maxima runtime that ctm-stack serves. Nothing of this runs in Python: no Pyodide or SymPy is loaded for such a page.

The design (data flow, what the learner may write, the security of the lines, size and loading of the runtime, and where it differs from
STACK) is in [ctm-stack's design note](https://github.com/Erasmus-CTM/ctm-stack/blob/main/docs/equiv-input.md). The page
[Equivalence reasoning](../equiv-examples.qmd) has working examples, each with its source.

## Writing a cell

````markdown
```{math-exercise}
#| label: solve
Solve $x^2-5x+6=0$.

::: {.equiv #solve}
x^2-5*x+6=0
:::
#| answer: |
#|   x^2-5*x+6=0
#|   (x-2)*(x-3)=0
#|   x=2 or x=3
```
````

* The text of the div is the first lines of the learner's argument (it may be empty). It is plain text in the syntax of the input
  (`x^2-5*x+6=0`, not TeX), at most 200 lines, 500 characters in a line and 8000 characters in all.
* `#| answer: |` is the model answer, one line of the argument on each line, in the same syntax; comment lines are written in double
  quotes. It is the one answer of the cell. Like every answer of a math-exercise cell it is part of the page's data.
* An exercise has one equiv input. It does not combine with answer fields, a parsons input, `variables:`, `pool:`, `partial-credit:`,
  `checker:` or `#| tests:`, and its `mode:` is `equiv` (the default for such a cell). A source that does one of these stops the build with a message.
* A cell grades to 0 or 1.

## The options of the input

Written on the div as `key=value`:

| Option | Meaning |
|---|---|
| `firstline=true`/`false` | the argument has to start with the model answer's first line (STACK's `ATEquivFirst`). The default is `true` when the model answer has two lines or more (see below) |
| `minlines=0..20` | the answer needs at least this many lines that are not comments. The default is 2 when the model answer has two lines or more, else 0 |
| `comments=true` | a line in double quotes is a comment: shown with the argument, not a step (comments are left out of the grade) |
| `assume_pos=true`, `assume_real=true` | the variables are positive, or real |
| `calculus=true` | STACK's calculus option for the equivalence test |
| `hideequiv=true`, `hidedomain=true` | leave out the equivalence signs, or the domain, in the argument shown |
| `forbidfloat=true` | refuse decimal numbers in the lines |
| `final=form`/`equiv`/`none` | how the last line of the answer is checked against the last line of the model answer. `form` (the default): it is the same expression up to the order of terms and factors and of the sides of an equation (STACK's `ATEqualComAss`: `x=3 or x=2` is `x=2 or x=3`, `(2+x)*(x-2)=0` is `(x-2)*(x+2)=0`, and `x^2=1` is not `x^2-1=0`). `equiv`: it is equivalent to it (a restated first line is equivalent too, see below). `none`: not checked. `final=false` is `none`, `final=true` is `form` |
| `insertstars=0..5` | where STACK inserts the missing `*` (as the option of the input) |
| `checkvars=0..20` | how many variables are checked in a line |
| `align=left\|right`, `monospace=true` | how the boxes look |

## An argument is more than its result

A learner who writes only the result of the model answer (`x=2 or x=3`), or only the start of it, has not argued anything. So, by default, a cell asks for three
things of an argument, and a cell whose model answer has two lines or more (comments do not count) asks for all three:

1. **the first line** of the answer is the model answer's first line (`firstline`: STACK's `ATEquivFirst`). A different start is refused on the line: "You have used
   the wrong first line in your argument!".
2. **at least two lines** that are not comments (`minlines`). A one-line answer is marked down and says why ("An argument needs at least two lines ..."). A line that has
   the form of a line before it, the line just before it or an earlier one (the same line in another order of terms or factors, with the sides of the equation turned, with an
   inequality turned the other way: `ATEqualComAss`), is that line written again and does not count: an answer that pads itself with the result written twice, with a line and its
   mirror, or with a line that comes back later (`A`, `B`, `A`, `B` has two lines that count) has fewer lines than the cell asks for and says so ("A line that only repeats
   the line before it ... does not count as a step": the message names the line before, the rule is the same for an earlier line). An argument that comes back to an earlier line is not refused for that: only the lines that count are counted. Only exact
   restatements are caught (up to the order of terms and factors, the sides, the plus/minus and the direction of an inequality); a trivial rewrite (`+0`, `4/2` for `2`, `1*x`
   for `x`) is another line and counts as a step. With `firstline=false` and `final=form` (the default) an argument that starts with the form of the model answer's last line,
   the result, is not an argument either ("The argument starts with the result ..."); with `final=equiv` or `final=none` that check is not made, and an argument that starts at the
   result and comes to another equivalent line has the lines it asks for.
3. **every step is equivalent to the one before it** (STACK's `ATEquiv`), and **the last line is the model answer's last line in form** (`final=form`): the same
   expression up to the order of terms and factors, of the operands of `and`/`or`, and of the sides of an equation (STACK's `ATEqualComAss`). `x=3 or x=2`
   ends the argument of the model answer `x=2 or x=3`; `x^2=1` does not, and neither does `(x-1)*(x+1)=0`, which is only equivalent to it.

What the form leaves out, so that the same answer in another notation is the same line: a plus/minus is its `or` (`x=+-2` is `x=2 or x=-2`, `x=+-sqrt(2)` is
`x=sqrt(2) or x=-sqrt(2)`, both ways), and an inequality is the same turned round (`2<x` is `x>2`, `2<=x` is `x>=2`, also inside `and` and `or`: `2<x and x<5` is `x>2 and x<5`).
What stays a difference of form: a decimal and a fraction (`0.5` is not `1/2`) and a power and a root (`2^(1/2)` is not `sqrt(2)`); the message of the last line says so, and a cell
that takes any equivalent last line says `final=equiv`.

One step from the given line to the result has full marks if STACK's `ATEquiv` takes it as one step: an argument of two lines, the given line and the result, is an argument
(as it is for STACK). `minlines` counts lines, it does not ask for more steps than the exercise needs; a cell that asks for a particular step gives a model answer with it.

The last check is by form, not by value, because the first line of a correct argument is always equivalent to its last: with all three checks by equivalence an
answer that writes the given first line again (`x^2-5*x+6=0` twice), or rewrites it once without solving anything, would have full marks. A line that
only restates the previous one is still a valid step; it does not bring the argument to the model answer's form, so the answer is marked down
("The argument does not end with the result that the exercise asks for.").

Write `firstline=false` where several starting lines are fine, `minlines=0` where the result alone is an answer. Write `final=equiv` where any equivalent last line
is an answer (the learner can then finish with the starting line: a cell with this option cannot tell an argument from a restated first line, so it is for cells that
check something else too) and `final=none` where the last line is not checked. A model answer of one line asks for neither the first line nor a second line,
but its last line is still the form that the cell asks for (`x=2` is not `x=1+1` until the cell says `final=equiv`).

An `allowempty` attribute is not an option of a cell (an empty answer is not graded); the build stops if a cell has one. If STACK's equivalence test itself
fails on an answer that the lines admitted, the answer has no marks and the cell says that it could not be graded; the check of the others is not harmed.

## What is checked and shown

**Check** first reads every line with the same admission as every STACK input (ctm-checkers). A line that is not an expression, an
argument that mixes expressions and equations, or a first line that is not the model answer's (`firstline`) is refused, with a message
on the line, and is not graded. A valid argument is graded: every step has to be equivalent to the line before it, and (unless
`final=equiv` or `final=none`) the last line has to be the last line of the model answer in form (`final`, above). A line that takes too long to check (30 seconds in a check of lines, a minute in a
grade) says that it is too large to check and the worker is replaced. A wrong argument is shown back as STACK's own typeset
argument, with the step where it breaks marked.

The cell loads ctm-libs' widget and messages, the shared admission of ctm-checkers, and ctm-stack's runtime files, only when the page has
an equiv cell; the runtime (about 4 MB compressed, about 26 MB uncompressed) is requested when the first line is checked, from the page's own server (`site_libs`).
The 4 MB needs a server that compresses what it sends (GitHub Pages and the usual web servers do; a plain file share does not): for an exam use one that does,
and open the page once beforehand so that the browser has the runtime. A page works offline once it is loaded. For an offline exam, build with `assets: local`: the equiv cell then needs nothing from the
network, as the page's own math renderer is local too.

## Checked when the site is built

The model answer and the lines filled in beforehand are read by the same admission as the learner's lines when the page is built (`node`, the
admission of ctm-checkers), and the build stops with the line and the message when one is not valid input (a number in scientific notation, a text in quotes inside
an expression, `let` without `name = value`, ...). Without `node` (20 or later; `MATH_EXERCISE_NODE` names another) the build stops and says so: a model answer that was not read is not a checked one.

Then the model answers of the page are checked in the Maxima runtime that the page is served with, once for all the cells of the page (`native/equiv-build-check.mjs` of ctm-stack, started
at the end of the document, one Maxima start): each model answer is validated as input of the cell (its lines, the kind of reasoning: a system of equations written as lists, a chain that mixes an
expression chain and an equation chain, or a function that makes a text are not valid input) and graded against itself with the options of the cell, and it must have full marks. The build stops
with the name of the cell and the reason: STACK does not take the model answer (the line and STACK's message), it has lines that only repeat a line before them so that fewer than `minlines` count,
it starts with its own last line under `firstline=false` and `final=form`, a step does not follow, or its last line is not its own last line in form. The build of a page with equivalence cells takes
the time of that Maxima start and of the check of each cell (about 15 seconds for the first equivalence cell of a page, then about 3 to 4 seconds for each further cell: six cells took 36 seconds). `tests/browser/equiv.spec.mjs` then grades the model answer
of every cell of the page [Equivalence reasoning](../equiv-examples.qmd) against itself in the real runtime in a browser, expects full marks, and expects the same cell to refuse every argument
that writes its result twice.

## Installation

The page needs ctm-stack next to ctm-libs and ctm-checkers (CTM Assessment installs all three) and a staged runtime package. In a
repository that builds against the three, `.github/pins.json` pins ctm-stack, and its CI action runs `stage-native.py --download
--output _ctm-stack-native`; `CTM_STACK_NATIVE_PACKAGE` names another staged package. Without ctm-stack the build stops and
says so.
