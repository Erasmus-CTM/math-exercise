# Native build-time variants

The former `parameters`/`derived` generator and its browser selection controls
have been retired on this authoring branch. Legacy syntax fails explicitly;
there is no alias or converter. Write `variables` manually using the exact
native API, then review actual tested proposals before approving them.

The [five source examples](../generated-variants.qmd) each live in
`_includes/variants/`. They use `pick`, named `field-labels`, distinct `note`
values and exact `{@expression@}` mathematical or `{#expression#}` raw markers.
Custom checkers read `response.answers`, `response.variables` and
`response.teacher`; they do not interpolate executable checker source.
The coupled teacher answers are the valid positive split `1,total-1`.
The matrix example has four scalar fields assembled into a fixed 2×2 Matrix;
it does not implement native dynamic named matrices. The circle example grades
two typed coordinates, with a separate illustrative board; it does not promise
native graphical-response context. Ordinary dynamic/named matrix and graphical
assessment examples remain unchanged.

A generated exercise keeps its review history in `_variants/<label>.yml`: one
file per label for the whole project, not one per page. Give every generated
exercise a label that no other exercise or STACK card in the project uses. When
two use the same label, the build stops before any history is changed and names
both places. Rename the label in one of them. The build checks this for
exercises that generate variants (`variables:`); it does not check handwritten
exercises, but give them their own labels too.

The same exercise may stand on several pages, and then it shares one history.
"The same" means the same text of the block (extra spaces do not count). A
translated copy is another exercise: give it its own label.

An ordinary render defaults to required approval and refuses zero-approved
questions. `CTM_VARIANTS=review quarto render generated-variants.qmd --profile variants-review` explicitly
renders nonstudent proposals with a review banner and null variant identity.
`CTM_VARIANTS=optional` is the explicit OPEN exception and emits warnings.
`CTM_VARIANTS=agent` lets an agent's approvals publish; see
[Who approves a variant](#who-approves-a-variant).
Neither route records teacher decisions or invents a variant number zero.
The approval-less authoring page is excluded from the ordinary example website;
CI renders it separately into `_review-examples` as a review artifact only.

Install the authoring-capable CTM pack, including its verified checker wheel and
separate native authoring inventory. Legacy `setup.py` installation alone is
insufficient. For one included question, run from the project directory:

```sh
python _extensions/math-exercise/question-variants.py \
  --project . --file _includes/variants/triangle.qmd \
  --label variant-triangle generate25more
python _extensions/math-exercise/variants-review.py \
  --project . --file _includes/variants/triangle.qmd --label variant-triangle
```

For a Jupyter notebook (`.ipynb`), keep each exercise in one Markdown cell.
The current source check reads the saved Markdown cells separately. Its
1 MiB limit applies to their combined text. Code, outputs and notebook metadata
are ignored. This requires a CTM Assessment installation with notebook support
in its native authoring tools.

The helper shows the current overview and actual rendered student views. Saving
uses the current source and manifest lease. Downloaded decisions are rechecked
against fresh disk source; changed content needs explicit reapproval. Historical
numbers are retained and never reused. Reject with a reason; do not delete old
history to conceal a changed question.

See [the CLI contract](native-variants-cli.md),
[connected review](variants-connected-review.md), and
[the native adapter](native-variants-authoring.md) for bounded execution,
installed import verification, failure/timeout semantics and remaining browser
and live GitHub acceptance limits. There are no approvals in these examples and
no student deployment is authorized by their focused source/build checks.

## Who approves a variant

A page chooses how strictly its variants are checked with `approval`. Set it for
the whole site in `_quarto.yml` (`ctm-assessment: variants: approval: ...`) or for
one build with `CTM_VARIANTS`.

| Level | A variant publishes when |
| --- | --- |
| `required` (the default) | a person approved it |
| `agent` | a person or an AI agent approved it |
| `optional` | it passed its tests; approval is not needed, and the build warns |

At every level a rejection keeps a variant out, and a change to the question
makes every earlier decision stale, so the changed variant needs a new decision.
The setting `agent` needs a ctm-libs that accepts it. Choose `agent` when nobody has the time to read every generated variant but you
want each one looked at: the agent reads them all, and a person can still check
the ones that matter.

At `agent` the build tells you how many of the published variants only an agent approved. That is
a note, not a warning, because you chose the level: a strict build (`ctm-assessment: strict: true`) does not stop on it.
At `optional` the build still warns about the unapproved variants, and a strict build stops.

### A person's decision always wins

Every decision is stored with who made it. An agent's decision carries the agent's
name and a reason; the review page marks it, so you can see which variants an
agent decided and why. A person can approve or reject any variant on the review
page, and that decision replaces the agent's. An agent cannot change a variant that a
person has already decided. At `required` an agent's approval does not publish
anything, and the review page still lists those variants as waiting for a person.
The buttons "Approve all passing" and "Approve again" on the review page leave
the agent's decisions alone: a person confirms an agent's approval one variant at
a time.

### Review by an agent

The agent needs no API key: it is the assistant that runs these commands. Variants
must be generated first (`generate25more`, above). Then, with the same `--project`,
`--file` and `--label` as for a person's review:

1. Export the proposals as JSON:
   `python _extensions/math-exercise/variants-review.py --project . --file lesson.qmd --label q --agent-export proposals.json`.
   For each variant the export holds the values, the model answer, the worked
   solution, the feedback, the test results and any earlier decision. It also holds the
   template as the author wrote it, and says which variants a person has already
   decided (`canDecide: false`).
2. Judge every variant (see below) and write `decisions.json`: the `baseHash` of the
   export, and for each variant its `id` and `hash` (copied from the export), a
   `status` of `approved` or `rejected`, and a `reason` of a sentence or two. A reason is
   required for approvals as well as rejections, because a person reads it later. A variant
   whose tests failed cannot be approved.
3. Record the decisions and name the model or tool that made them:
   `... --agent "Claude Opus 5.5 via Claude Code" --decisions decisions.json`.
   If one decision is wrong (a stale hash, a missing reason, a variant that a
   person decided), none is recorded and every problem is listed. If the question or the
   history changed meanwhile, export again.
4. After an edit that does not change the answers (a reworded solution, say) the changed
   variants lose their approval. `... --agent "..." --approve-again` approves
   those again as the agent, for every changed approval whose model answers are
   unchanged and whose tests pass. It does not read the new text, so use it
   only when that is what you want.

`variants-review.py --help` lists the same steps, so an agent can start there.
The agent never edits the files in `_variants/`, and never applies a review page
download, sends a decide request or ticks a pull request checklist: those record a
person's decision. Inside an agent session the commands that record a person's decision
refuse to run, and an agent should not try to get round the refusal. The check is a guard, not a lock.

### What an agent should judge

- **Fit.** Does the variant keep the intent of the template: the sizes and
  ranges of the numbers, nice numbers rather than awkward ones, and the same
  difficulty as the other variants?
- **Exceptional cases.** Does it hit a division by zero, a degenerate matrix, `a = b`,
  a zero or repeated root, an answer that is also what a typical mistake gives, a model answer that the
  checks would not accept, or a worked solution or feedback that no longer matches
  the values?

Approve only when the variant fits and hits no exceptional case; otherwise reject
it and say which one. The page marks the decision, so a reviewing person can read
the reason and override it.
