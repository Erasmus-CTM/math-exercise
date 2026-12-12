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
2. **at least two lines** that are not comments (`minlines`). A one-line answer is marked down and says why ("An argument needs at least two lines ...").
3. **every step is equivalent to the one before it** (STACK's `ATEquiv`), and **the last line is the model answer's last line in form** (`final=form`): the same
   expression up to the order of terms and factors, of the operands of `and`/`or`, and of the sides of an equation (STACK's `ATEqualComAss`). `x=3 or x=2`
   ends the argument of the model answer `x=2 or x=3`; `x^2=1` does not, and neither does `(x-1)*(x+1)=0`, which is only equivalent to it.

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
an expression, `let` without `name = value`, ...). Without `node` the build says that it did not read them. `tests/browser/equiv.spec.mjs` then grades the model answer
of every cell of the page [Equivalence reasoning](../equiv-examples.qmd) against itself in the real runtime, and expects full marks.

## Installation

The page needs ctm-stack next to ctm-libs and ctm-checkers (CTM Assessment installs all three) and a staged runtime package. In a
repository that builds against the three, `.github/pins.json` pins ctm-stack, and its CI action runs `stage-native.py --download
--output _ctm-stack-native`; `CTM_STACK_NATIVE_PACKAGE` names another staged package. Without ctm-stack the build stops and
says so.
