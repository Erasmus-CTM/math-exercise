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
| `firstline=true` | the argument has to start with the model answer's first line (STACK's `ATEquivFirst`) |
| `comments=true` | a line in double quotes is a comment: shown with the argument, not a step (comments are left out of the grade) |
| `assume_pos=true`, `assume_real=true` | the variables are positive, or real |
| `calculus=true` | STACK's calculus option for the equivalence test |
| `hideequiv=true`, `hidedomain=true` | leave out the equivalence signs, or the domain, in the argument shown |
| `forbidfloat=true` | refuse decimal numbers in the lines |
| `final=false` | do not require that the last line is equivalent to the model answer's last line (the default is to require it) |
| `insertstars=0..5` | where STACK inserts the missing `*` (as the option of the input) |
| `checkvars=0..20` | how many variables are checked in a line |
| `align=left\|right`, `monospace=true` | how the boxes look |

## What is checked and shown

**Check** first reads every line with the same admission as every STACK input (ctm-checkers). A line that is not an expression, an
argument that mixes expressions and equations, or a first line that is not the model answer's (`firstline`) is refused, with a message
on the line, and is not graded. A valid argument is graded: every step has to be equivalent to the line before it, and (unless
`final=false`) the last line has to be equivalent to the last line of the model answer. A wrong argument is shown back as STACK's own typeset
argument, with the step where it breaks marked.

The cell loads ctm-libs' widget and messages, the shared admission of ctm-checkers, and ctm-stack's runtime files, only when the page has
an equiv cell; the runtime (about 4 MB compressed) is requested when the first line is checked, from the page's own server (`site_libs`).
A page works offline once it is loaded. For an offline exam, build with `assets: local`: the equiv cell then needs nothing from the
network, as the page's own math renderer is local too.

## Installation

The page needs ctm-stack next to ctm-libs and ctm-checkers (CTM Assessment installs all three) and a staged runtime package. In a
repository that builds against the three, `.github/pins.json` pins ctm-stack, and its CI action runs `stage-native.py --download
--output _ctm-stack-native`; `CTM_STACK_NATIVE_PACKAGE` names another staged package. Without ctm-stack the build stops and
says so.
