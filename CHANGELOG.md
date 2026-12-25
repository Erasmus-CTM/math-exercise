# Changes

## Unreleased

- Input help follows declared variables and shows Euler’s number and the imaginary unit. Removed the obsolete Euler hint. Use the updated ctm-checkers and ctm-libs pins.

- The Check button regains keyboard focus after a check unless the student has moved on.

- Checked list items inside math exercises stop the render and point to the multiple choice block. Inline code keeps its delimiters in worksheets, and ordinary question text can supply a Quarto listing teaser.
- Drag-and-drop and reasoning exercises omit the similar problem button. A build warning explains when the setting asked for it. Generated problems use the same Check button colour as the original, and saved results use the page language for dates.

- **PDF, Word, EPUB and other files no longer show the answers.** They printed the source of an exercise, with its answers and its checker. Now they print the question, with lines to write on, an empty vector or matrix, the steps to put in order, or an empty table for a matching. A pool prints its first question, and a generated exercise its first variant. This needs the same approval as the web page. A page that sets one key under `ctm-assessment:`, such as `lang`, keeps the approval that the project sets. A misspelt setting or option gives the same warning as on a web page, and `strict: true` stops these files on a warning too. The link `#my-task-question` to the exercise with the label `my-task` works in these files too. A `.solution` block after an exercise is still printed.

- **An opening line such as `{math-exercise #first}` stops the render.** Quarto does not read it as an exercise, and the page showed the source with the answers. The message says what to write.

- The example site uses JSXGraph 1.14.4 for both the board script and its stylesheet.

- Teachers can ask students to differentiate or integrate by hand with `forbid-calls`. Wrong answers can now explain a missing multiplication sign or how to write Euler’s number.
- Stop also cancels Python while it loads. Reasoning exercises wait for their checker, and practice questions explain interrupted replies in the page language.
- Example source keeps backslashes in option values. This version needs ctm-libs interface 5.

- A failed Python startup is reported as a loading problem. Students can check again once the file is available.
- After changing the choices in a template, authors can review new proposals even if none of the previous choices still work. Exact and domain checks keep the original form of the key.
- **Review existing custom variants again.** A custom checker can read variables that the student never sees. The saved approval now covers their values and types. The earlier decisions remain in the history.

- Math exercises warn about unrecognised values for `mode`, `form`, `vecdir`, `partial-credit`, `pool` and `embed-response`. The warning lists the accepted values. A strict CTM Assessment build stops on these warnings.
- When Quarto cannot launch Python for author tests or generated variants, it shows how to check the selected interpreter. Ordinary exercises without tests still render without Python.
- With the updated ctm-checkers, `question-tests.py` checks built-in answer keys even on exercises without test cases. Generated questions are checked after substitution.
- When rechecking a saved Jupyter notebook, the variant tools read each Markdown cell separately. Notebook outputs and code cells are excluded from the source size limit. This needs the updated native authoring tools.

- **The examples site is deployed with the GitHub Pages Actions deploy, not by pushing to `gh-pages`.** The build job uploads the tested site as the Pages artifact (named by the run attempt, so a re-run does not meet the artifact of the first attempt). A separate deploy job, the only one that can write Pages (`pages: write`, `id-token: write`), runs `actions/deploy-pages` in the `github-pages` environment, only for `main`, without a checkout, and skips the deploy when its commit is no longer the head of `main`. Nothing is pushed to a `gh-pages` branch any more. The repository settings for this are: Pages, Source: GitHub Actions; Environments, github-pages, deployment branches: main only. Test: `tests/pages-publish-policy.test.mjs`.

- Stop explains which waiting maths checks will also stop and returns keyboard focus to Check.

- Feedback can use a named note in the same hint or solution as the activity. Exercises outside that box skip the note.

- Switching versions keeps work on generated practice problems. Exports include the question and its teacher-check status.
- Changing the domain or decimal comparison rule on a generated maths question requires a fresh decision and marks earlier grades as out of date.
- An invalid teacher key no longer costs a mark when the learner skips that field in a mixed question.

- **Saved work** includes ordered steps and lines of reasoning. Students can also copy these answers or include them in an export.

- **Stop stays available during a slow check** when you edit your answer or change the question version. You can stop the old check and check the new answer. Removing a practice problem also stops its calculation. Equivalence reasoning exercises can show Stop on pages without a Python notebook.

- **Try another version** sits with the actions below the exercise. The page still remembers the selected version without displaying its number.

- **A later custom check can start faster.** After the first custom check loads its packages, editing a custom answer can prepare one unused Python worker. It waits for Check before running the checker, handles one attempt and stops. A spare expires after 30 seconds or on leaving the page.
- **Check the translated status markers of a dynamic matrix.** The shared catalogue gives the matrix status texts, for example "Column 2: depends on the others", in the page’s language. `docs/reference.md` lists where the shared labels are described. Needs the ctm-libs with translated status texts. Tests: `tests/accessible-names-render.test.mjs` (English and Norwegian).

- **A blank field in a partial-credit exercise is saved as zero, as it is shown.** With two fields, one correct and one blank, the page showed 50 % but saved no result at all (the blank field made the saved result invalid). The score on the screen and the saved result now come from one function (`aggregateResults`): a blank field is a valid field worth zero, and a field that cannot be read (such as `7+`) also earns zero and keeps its message, and the saved result is invalid only when no field could be checked at all (every field blank or unreadable). An exercise with no answer at all is still not an attempt and is not saved. Without partial credit, a blank field now saves the exercise as wrong (it was not saved). Tests: `tests/store.test.mjs`, `tests/browser/answer-checking.spec.mjs` (the displayed score, the saved record and the restored page agree).
- **Text the checker refuses no longer stops the whole check.** A slip such as `(`, `sin(`, `x=` or `@` in one field now earns zero for that field, shows its message, and the other fields are graded and saved. The same applies to notation the checker cannot read in a generated practice problem (for example, an unknown variable). A stopped, restarted or not-loaded runtime still ends the check, as does a problem with the practice question itself. Tests: `tests/store.test.mjs` and `tests/browser/answer-checking.spec.mjs`.
- **A field whose key cannot be checked is left out of the grade.** When the checker says the exercise itself cannot decide (its key cannot be evaluated or cannot be read to the decimal places asked for), that field shows the "tell your teacher" text and counts neither as zero nor in the total: one such field and one correct answer save as correct, not 50 %. If no field could be graded, nothing is saved. Tests: `tests/store.test.mjs`.
- **Enter and Ctrl+Enter.** Enter in a one-line field checks, as before; Enter that confirms an input-method composition (`isComposing`, or `keyCode` 229 in Safari) no longer checks. In a wide (two-row) field Enter starts a new line. Ctrl+Enter or Cmd+Enter checks from every kind of input (fields, matrix cells, equivalence reasoning lines, drag-and-drop items), once, before the input uses the key; the inputs say so with `aria-keyshortcuts`. Docs: `docs/reference.md`. Tests: `tests/store.test.mjs`, `tests/browser/answer-checking.spec.mjs`.
- **Each check is announced once.** One field: the line that is shown ("Correct!", "Mathematically correct, but not in the requested form. ...", "Please enter an answer."). Several fields: "2 of 3 correct. Overall score: 67%." The text goes to a polite live region (`role="status"`, hidden from sight; also in practice problems), is emptied when the answer changes or a new check starts (including cancelling a delayed announcement from the previous check), and is spoken after the result is saved, so a missing text of an older ctm-libs (`resSummary`, `resNotChecked`) cannot stop grading. In an equivalence reasoning exercise the editor's own validation message is silent during a check, so the check speaks once. The detailed feedback stays an ordinary region that can be read by moving to it. Test page: `answer-checking-tests.qmd`. Tests: `tests/browser/answer-checking.spec.mjs`, `tests/store.test.mjs`, `tests/catalogue-keys.test.mjs` (every text the script uses is in the real catalogue). Not tried with a screen reader.

- **Three ways to ask for more than ordinary equivalence: a kind in `vars`, `check-domain` and `decimals: exact`.** All are off by default, so an existing exercise is graded as before; the page sends them to ctm-checkers only when they are set,
  and the pool revision of an existing exercise does not change. A kind after a variable (`vars: x real, n integer`; `real`, `positive`, `nonnegative`, `integer`) reads the correct answer and the student's answer with it, so `Abs(x)` is accepted for `sqrt(x^2)`
  when `x` is real; the kinds are taken out of `vars` before the page sees it, so every other use of `vars` reads the variables as before. `check-domain: true` also asks that the answer is defined at the same real values as the correct one, so
  `(x^2-1)/(x-1)` is not accepted for `x+1`; the student sees where: "Your answer is not defined at x = 1, but the correct answer is." (texts in the ctm-libs catalogue; the English text is the fallback). `decimals: exact` accepts a decimal only
  when it is exactly the value, so `0.33333333333` is not accepted for `1/3` (`decimals: close` is the default). They apply to the equivalent, exact and set modes; in another mode the build warns. A kind word in the wrong place, a misspelt kind and
  another value of `decimals` stop the build with a message that says what to write; a value other than `true` or `false` for `check-domain` warns (a strict build stops). A page that uses them needs ctm-checkers API 1.2 and says so otherwise.
  A similar practice problem stores only the kinds of the variables it has (so a renamed variable never leaves a kind behind), and the model is told. A point that is not exact is written with "≈" (`x ≈ 1.414`), with the decimal comma on a Norwegian or German page. Docs: "Variables, domains and exact values" in `docs/reference.md`; `options.yml`.
  Tests: `tests/assume-domain-exact-value.test.mjs`.

- **Two exercises with the same generated label stop the build, and the setup is described in one table.** A generated exercise keeps its review history in
  `_variants/<label>.yml`, one file per label for the whole project, so two pages (or a math exercise and a STACK card) with the same label
  shared one history and mixed up their approvals. `question-variants.py` now stops before anything is generated or saved and names both places
  ("The label ... is used by more than one question ... Rename the label in one of them"); histories saved before keep their approvals and are
  marked with their page the next time they are saved. The same exercise on several pages (the same block text) is one question and may share its history; a translated copy is another exercise and needs its own label. The check reads every page Quarto builds, `.md` pages included, and a profile file never hides pages from it. The label option and the docs now say "unique in the project", not "unique on the page".
  The option list describes both forms of `tests` (a list of cases, or Python). `docs/installation.md` has one table of what the build needs
  (Python 3.12 recommended, PyYAML 6, SymPy 1.13.3) with `python3 -m pip` and `python3 -c` commands (`python` on Windows) that match the interpreter the build runs, and the README links to it instead of saying "Python 3 and PyYAML".
  Needs the ctm-checkers with `ctm_variants.identity`; with an older one the check is skipped. A history that records its page can be read only by that ctm-checkers or newer, so move the CTM Assessment pins together. The `tests` example names its case `model answer`. Tests: `tests/test_variant_label_per_project.py`,
  `tests/test_options.py`.

- **A dynamic matrix cell has a singular name in the page's language.** The Lua and JavaScript renderers and feedback use the ctm-libs catalogue text `matrixCell`, for example "B, row 1, column 2", instead of the plural size-control words. Needs ctm-libs with `matrixCell`. Tests: `tests/accessible-names-render.test.mjs` and `tests/store.test.mjs`.

- **Two rounding options on one exercise are reported, and an exercise that cannot check an answer says so.** (1) In numeric mode only one of `decplaces`, `sigfigs` and `tolerance` is used, in that order, and the others were ignored without a word. The build now warns, for example "decplaces and tolerance are both set; only decplaces is used. Remove the other." (`ctm-assessment: strict: true` stops on it, as on any warning). (2) When the checker reports that the teacher's answer cannot be read to the decimal places or figures asked for ("This answer cannot be checked: ..."), the student sees "This exercise cannot check answers at this precision. Please tell your teacher." instead of "The input could not be processed", which blamed the student. Other input errors keep the generic text. The new text is `errNotCheckable` in the ctm-libs catalogue (English, German, Bokmål); with an older ctm-libs the generic text stays. Tests: `tests/option-names.test.mjs`, `tests/not-checkable.test.mjs`.

- **At `approval: agent`, "approved by an agent only" is a note, not a warning.** The level is chosen on purpose, so the message
  "N of N published variants were approved by an agent only" is now shown as a note (an ordinary output line, always visible), and a strict build (`ctm-assessment: strict: true`)
  no longer stops on it. At `optional` the warnings about unapproved variants are unchanged, and a strict build still stops on them.
  `question-variants.py` passes on the `notes` of ctm-checkers and `native-variants.lua` shows them as notes with `quarto.log.output`; with an older ctm-checkers that has no notes
  the message stays a warning. Needs the ctm-checkers that returns notes. Docs: "Who approves a variant" in `docs/build-time-variants.md`.
  Tests: `tests/agent-level-strict-render.test.mjs` (a strict render passes at `agent` and stops at `optional`), `tests/test_agent_approval.py`.

- **The READMEs link to the new documentation site, and a stale statement is fixed** (documentation only, no change to the code). The README and docs/README point to the new documentation (draft). `docs/graph-editor.md` lists only `ctm-assessment` as the filter, as the other guides do.
- **Review of generated variants by an AI agent, and the approval level `agent`.** `approval` now has three levels: `required` (the default; a person's approval),
  `agent` (a person's or an agent's approval) and `optional` (unchanged). `question-variants.py` takes the levels from ctm-checkers (`history.APPROVAL_LEVELS`) and
  names them when it meets another value, where it used to say only "invalid approval/render mode". New commands let an agent judge the variants without an API key:
  `agent-export` (the proposals as JSON: values, model answers, worked solutions, feedback, tests, the template as authored and earlier decisions), `agent-decide`
  (a decisions file and `--agent NAME`; every decision needs a reason) and `agent-approve-again` (changed variants with unchanged answers, recorded as the agent's).
  `variants-review.py` offers them as `--agent-export FILE`, `--agent NAME --decisions FILE` and `--approve-again`, and its `--help` lists the steps, what to judge (fit, and
  exceptional cases) and what never to do. The commands rebuild the records from the source and the saved history, as `apply` does, and accept no request file.
  A person's decision always wins: an agent cannot change it, and a person's decision on the review page replaces an agent's. Because `apply` and a decide request on standard input
  record a person's decision, they now refuse to run inside an agent session (a guard, not a lock); the review server, which records a person's click, is not affected, even when an agent started it.
  The review page is given the page's level (`--approval`, else `CTM_VARIANTS`, else `ctm-assessment: variants: approval` of the page, read with ctm-libs' own settings reader, else `required`; a wrong `CTM_VARIANTS` stops with the build's message), so variants that an agent decided read as decided at `agent`
  and as waiting for a person at `required`. Docs: "Who approves a variant" in `docs/build-time-variants.md`. Tests: `tests/test_agent_approval.py`.
  Needs the ctm-checkers that has the agent path (`ctm_variants.agent`), and for `approval: agent` on a page a ctm-libs that accepts the level.

- **A `#|` option that math-exercise does not know is reported.** `#| tolerence: 0.01` was ignored without a word: the exercise was built and graded with no tolerance.
  The build now warns, naming the exercise and the option the name looks like (`did you mean tolerance?`), and `ctm-assessment: strict: true` stops on the warning like on any other.
  The names that count are the `where: cell` entries of `options.yml`, read by `option-names.lua`. The options of a generated exercise (`variables:`) are checked too
  (`note`, which only such an exercise uses, is now listed in `options.yml` and the reference). `options.yml` now lists `variants` (the target number of approved variants, read by the generator), which the check would otherwise
  have reported, and `caption` says that the exercise starts closed. `tests/test_options.py` now reads the Python files of the extension too, so an option they read and the file lacks fails. Tests: `tests/option-names.test.mjs`, `tests/test_options.py`.
- **`#| reject:` in `mode: numeric` is reported.** It has no effect there (numeric mode does not compare the form of an answer), so the build warns "`reject` has no effect in numeric mode; use `mode: exact` for a required form.", and `ctm-assessment: strict: true` stops on it. An empty `reject` does not warn. Grading does not change. Test: `tests/option-names.test.mjs`.
- **Reference: the default of `mode: numeric`, exact constants and large and small numbers** (`docs/reference.md`). Without `tolerance`, `decplaces` or `sigfigs`, `mode: numeric`
  allows 10⁻⁸ of the correct value's size (a correct value of `0` accepts only `0`, and a value that is zero up to rounding noise, such as `0.1 + 0.2 - 0.3`), as ctm-checkers from 0.15 does; before, small correct values were compared with 10⁻⁸ absolute. The same
  page now describes the exact comparison of exact constants, and what is compared exactly or not at all beyond the range of a float.

- **A wrong `compare` of a drag-and-drop input stops the build.** `parsons.lua` did not check the value, so a page with `compare: rows` built, and
  the learner saw "The input could not be processed" at Check; with tests the build stopped at "invalid or empty input needs an explicit verdict
  expectation", which does not name `compare`. The build now stops for a value other than `cells`, `column-sets`, `row-sets`, `set-columns` and
  `set-rows` (the ways ctm-checkers knows), and for `cells`, `row-sets` or `set-rows` on an input without `rows`, with a message that names `compare`, the
  value and the valid values. The example of `compare` in `options.yml` and `docs/parsons.md` was `rows`, which is invalid; it is now `set-rows`, and the
  description in `options.yml` says in plain English what each of the five values does. Tests: `tests/parsons.test.mjs`.
- **Comments in equivalence reasoning answers no longer show a red `\mbox`.** STACK writes the text of a comment as `\mbox{...}`, which KaTeX does not know, so
  the comment appeared as a red `\mbox` followed by squashed italic letters. `math-exercise.js` now gives KaTeX the macro `\mbox` as `\text`, for every
  formula it typesets. Test: `tests/browser/equiv.spec.mjs` (an equivalence comment in the page has no red text and shows its text as text).

- **The browser tests seed the AI-feedback settings under the per-site name.** ctm-libs now keeps the settings under
  `ai-feedback-config-v2|<course>` instead of one fixed name, so `tests/browser/similar-problems.spec.mjs` saves them through one helper
  (`aiConfigInitScript` in `tests/helpers/ctm-libs.mjs`) that uses `AIFeedback.configKey()` when the page has it and builds the same
  name otherwise. No change to the package.
- **Branches no longer publish previews of the examples site.** Only a push to `main` publishes it, and each main deployment writes the whole site at the root and replaces everything else on `gh-pages`. Every site of the organisation shares one browser origin, so a page published from a branch could read what the real sites save in the browser (a learner's AI key, saved answers). The build job only reads the repository (its checkout keeps no token) and hands the tested site on as an artifact; a separate publish job, the only one that can write, deploys it from main without a checkout. Test: `tests/pages-publish-policy.test.mjs`.

- **The install command in messages and docs uses the `.zip`** (no behaviour change). `quarto add .../ctm-assessment.tar.gz` fails on Windows, so the errors of the extension (`math-exercise.lua`; `author-imports.lua`; `question-tests.py`) and the installation guide print `quarto add https://erasmus-ctm.github.io/ctm-assessment/ctm-assessment.zip`, the same files. Tests: `tests/standalone-dependencies.test.mjs`, `tests/author-imports.test.mjs`, `tests/question-tests-shim.test.mjs`. `ctm-bootstrap.lua` (a copy of ctm-libs' file, byte for byte) keeps the `.tar.gz` hint for now, because pyodide-interaktiv copies it too; the hint moves to the `.zip` together with pyodide-interaktiv later (the `.tar.gz` is still published).
- **`{.math-exercise}`: the exercise block has a form that renders on every Quarto.** Newer Quarto reads the name of the block `{math-exercise}` up to the hyphen as a
  language (`math`) and sends the page to Jupyter; without Jupyter the render fails, and the setting `engine: markdown` works only in the page's own front matter. The dot form
  `{.math-exercise}` is a class, not a language: every Quarto leaves it for the filter, so the page needs no setting. The older form works as before (on Quarto 1.8; on newer
  Quarto it still needs `engine: markdown` on the page). Both give the same cell: nothing else of the block differs, and attributes on the opening line (`#id`, `key=value`) are not options,
  as before, so options stay in the `#|` lines. The filter, the example-source panels (they show the opening the author wrote), the native variants wrapper (`question-variants.py`, which
  finds the block in the source file) and the student review page of `variants-review.py` take both. The guides, examples and the example pages use the dot form; the example pages no
  longer set `engine: markdown`. Tests: `tests/dot-form-render.test.mjs` renders the same exercises in both forms and compares the cells (and, with `CTM_QUARTO_NEWER` set to a newer Quarto, renders the dot
  form there with no `engine:` and a Python without Jupyter), `tests/test_variant_wrapper.py` (the wrapper finds a dot-form block). `scripts/check-page-languages.py` (run by CI, and by `tests/test_page_languages.py`) reads every example page with its includes, as Quarto 1.11.9 does, and fails for a page that has a block newer Quarto reads as a language (`{math-exercise}` is read as `math`) and no `engine: markdown`. The source panels of the example pages show the whole opening line the author wrote (`#id`, other classes, `key=value`), and the reference says that anything on the opening line except the class is ignored. The CI download of Quarto 1.11.9 is checked against the release's checksums file. Needs ctm-checkers with the dot form in its question tests.
- **`options.yml` lists every `#|` option and `math-exercise:` setting** in one file next to the extension, with its type, allowed values,
  default, a one-sentence description and an example. The documentation tables are generated from it (the new reference is built in
  ctm-assessment). `tests/test_options.py` compares it with the options that the Lua files read, in both directions, and with the allowed
  values and literal defaults of the `ctm.settings` calls, so an option that is added, removed or changed without the file fails CI.
  `scripts/options_drift.py` is the shared checker (the same file is in every component repository). No behaviour changes.
- **Variant warnings are reported through `quarto.log.warning`.** `native-variants.lua` wrote the warnings of the variant resolver straight to
  stderr, where `ctm-assessment: strict: true` and the documentation build do not see them. They now stop a strict render like any other warning. The text is the same.
  `tests/test_options.py` also compares the literal defaults that the Lua code gives an option (`opts["k"] or "x"`, `opts["k"] == "true"`, the
  vector direction) with `options.yml`, in value and in type, and compares the modes of the file with the modes the code documents, in both directions.

- **AI feedback now sees drag-and-drop answers.** Feedback on a question whose only inputs were drag-and-drop ones always answered "Please
  enter an answer first", because the request was built from the text fields only. Each drag-and-drop input now goes into the request as
  one response, labelled with the input's name, written as text: the items as the learner sees them (TeX kept as TeX), in the order placed;
  the column headers and, for a matching, the row numbers and names, with `(empty)` for a cell without an item; and the items not used
  (`Not used: ...`; not for an input that clones, where every item stays available). An input with nothing placed sends no value, so a
  question with nothing placed still asks for an answer first. The request's identity and the evidence of the last Check already followed the
  arrangement: the assessment of Check is sent while the arrangement is unchanged, and none after it changed. Tests: `tests/parsons.test.mjs`
  (ordering, grouping, matching, clone, empty, evidence, task text) and `tests/browser/parsons.spec.mjs` (copy mode on the example page; the
  layout button is fully visible with its label in every mode).

- **CI builds against the current `main` of ctm-libs, ctm-checkers and ctm-stack** (no behaviour change). `.github/pins.json` is removed: `.github/actions/quarto-dependencies` and
  `parity.yml` check the three out at `main` (and the umbrella's `tools/ci/review-dependencies.py` and parity harness at its `main`), so a merge in a dependency needs no re-pin pull request here.
  The action's `ctm-libs-ref`, `ctm-checkers-ref` and `ctm-stack-ref` inputs and a head commit's `CTM-Review-Refs` trailer still select other commits for a coordinated change. Each run logs the commits
  it resolved in its step summary ("Dependency commits"). JSXGraph, which another owner maintains, stays pinned. `tests/ci-follow-main.test.mjs` keeps this in step.
- **`NOTICE`** (no behaviour change): states that math-exercise stores no vendored or derived third-party file, and names the projects it works next to and where their notices are (ctm-libs: coi-serviceworker MIT; ctm-checkers: the ports of STACK's proof library).
  Review fixes: `_extensions/math-exercise/LICENSE` carries the AGPL-3.0-or-later text (NOTICE pointed to the repository's file, which `quarto add`
  does not copy). The fallback text of the message for a line that only repeats an earlier line (used when the page's catalogue has none), and
  `docs/equiv.md`, now say "a line before it": the check compares a line with every line before it, not only the one just before it. The
  browser test accepts both wordings, because this repository is built against the ctm-libs commit of `.github/pins.json`.

- **SymPy and the checkers' packages arrive in the page's start stage, before the first Check.** Each exercise adds to the page's one
  list of Python packages (ctm-libs API level 4, `ctm.python`): SymPy for every mode that grades with it (not the drag-and-drop and
  the equivalence reasoning ones), the exercise's `packages:`, and what its checker, or the checker of each generated variant,
  imports (numpy, networkx, ...). The shared Python worker loads the list, with dependencies, in its background stage, once for the
  whole page, together with what py-exercise and pyodide-interaktiv cells on the page ask for; a Check never waits for it longer than
  it waits for the start of Python today. On a page that also has pyodide-interaktiv cells, only that extension's own packages are in the
  start stage (its Run never waits for an exercise's packages); the rest follows in the background, and a Check that needs a package that
  is on its way takes part in that download (every byte once). The lazy load at the first Check stays as the fallback (an older ctm-libs has no list, and
  a package the list missed loads there). Tests: `tests/browser/preload.mjs` (one page per case, with the requests) and
  `tests/browser/mixed.mjs` (pyodide-interaktiv cells, a py-exercise and a math-exercise on one page: each package once).
- **Equivalence reasoning (arguments written line by line).** A fenced div `::: {.equiv #solve}` in an exercise cell, with the model
  answer in `#| answer: |` (one line of the argument on each line), makes STACK's equivalence reasoning input: ctm-libs draws it (one
  box for each line, with the check of the line under it, 44px targets and 16px text on a phone), and the argument is graded by STACK's
  own `ATEquiv` / `ATEquivFirst` in the Maxima runtime of ctm-stack, not in Pyodide (no Python is started for a page whose cells are all
  equivalence cells). The options `firstline`, `comments`, `assume_pos`, `assume_real`, `calculus`, `hideequiv`, `hidedomain`,
  `forbidfloat`, `final`, `insertstars`, `checkvars`, `align`, `monospace` are written on the div as `key=value`; the lines are read by the
  shared admission of ctm-checkers (a line that is not an expression, mixed reasoning and a first line that is not the model answer's are refused
  with a message on the line); a wrong argument is shown back as STACK's typeset argument. The runtime (about 4 MB compressed, about 26 MB when the server does not compress) is served from the page's own
  site and is requested when the first line is checked; a page without an equiv cell carries none of it, and the page needs no connection once it is loaded
  (with `assets: local` for the page's own maths). A new example page, `equiv-examples.qmd` ("Equivalence reasoning", in the navigation, each example with its
  source), and `docs/equiv.md`. Needs ctm-stack (new pin in `.github/pins.json`, installed next to ctm-libs and ctm-checkers; the CI action stages the
  runtime package) and the commits of `.github/pins.json` for ctm-libs 0.10.0 and ctm-checkers. Tests: `tests/equiv.test.mjs` (the build and
  its refusals), `tests/browser/equiv.spec.mjs` (a correct chain, a wrong step, hostile lines, with every other origin refused, no request of
  the runtime on a page without a cell, Pixel 7 and iPhone 13).
  Review fixes: a cell asks for an argument by default (when the model answer has two lines or more the first line of the answer is the model answer's, `firstline`,
  and the answer has two lines at least, the new option `minlines`; `firstline=false` and `minlines=0` turn them off; a one-line answer is marked down and says
  why, all six published examples checked); the markers of STACK's domain TeX (`!LEFTSQ!`, `!RIGHTR!`, ...) are replaced as on a card, and an expression chain
  and a domain `x ∉ {0}` are shown in full; a text in quotes inside an expression is refused, and a fault of STACK's test on an admitted answer is no marks and a
  message, not "could not run"; the model answer and the lines filled in beforehand are read by the admission at build time (`equiv-admit.mjs`, with node) and
  the build stops on a line that no learner could write; `tests/browser/equiv.spec.mjs` grades the model answer of every example against itself in the real
  runtime; `allowempty` stops the build; a line that takes too long says that it is too large to check; messages that echo the learner's text are plain text; a
  step marked wrong has no tick; Copy and Remove are 44px icon buttons on the row of the box on a phone; the dependency of the runtime is named after the
  version of ctm-stack. Fix (a blocker): a trivial argument had full marks (the given line written again, or rewritten once without solving anything), because the
  last line was only required to be equivalent to the model answer's and the first line of a correct argument is equivalent to its last. The last line is now compared
  by form (STACK's `ATEqualComAss`: up to the order of terms and factors, of the parts of an `or` and of the sides of an equation); the new option `final` of a cell is
  `form` (default), `equiv` (the earlier check) or `none` (`true` and `false` are the older spellings of `form` and `none`), the build refuses another value;
  `tests/browser/equiv.spec.mjs` grades trivial, unfinished and wrong arguments in every example, and the same end in another order; `docs/equiv.md` and the example page say what is
  checked. Merge order: ctm-libs, ctm-checkers, ctm-stack, then this pull request (it needs `native/equiv-assets.lua` of ctm-stack).
  Second review: a line that has the form of the line before it (the same line in another order, or with the sides turned) does not count toward `minlines`, and where an
  argument may start anywhere (`firstline=false`) it may not start with the result: the result written twice, and a padding with repeated lines, are not full marks (the cell
  says why: `repeat`, `start`), in every example of the page; the last line is compared after the plus/minus is written out as `or` and the inequalities are turned one way
  (`x=+-2` is `x=2 or x=-2`, `2<x` is `x>2`), while `0.5` and `1/2`, `2^(1/2)` and `sqrt(2)` stay differences of form, which the message and `docs/equiv.md` say; the model answer
  of every cell is validated and graded against itself when the page is built (ctm-stack's `native/equiv-build-check.mjs`, one Maxima start for the page), so a model answer
  that STACK does not take as input (a list system), or that cannot have full marks (`x^2=-1` then `false`, a repeated line), stops the build, and a build without node 20 or later
  stops with a message that says what to install (it was a warning); `tests/mutate-equiv-build.py` runs on a scratch copy and no longer changes the files of the repository.
  `.github/pins.json` takes the heads of ctm-libs, ctm-checkers and ctm-stack of this round. One step from the given line to the result has full marks, as for STACK.
  Third review: a line that has the form of any earlier line (not only the line just before it) does not count toward `minlines` (`A`, `B`, `A`, `B` has two lines that count), while
  an argument that comes back to an earlier line is not refused for that; the start-at-the-result check is made only for `final=form`, so `final=equiv` and `final=none` take the
  reverse chain (`x^2+2*x+1`, `=(x+1)^2` against `(x+1)^2`, `=x^2+2*x+1`); `docs/equiv.md` says that only exact restatements are caught (a rewrite such as `+0`, `4/2` or `1*x`
  counts as a step) and what the build check costs (about 15 s for the first cell and 3 to 4 s for each further cell). `.github/pins.json` takes the new ctm-stack head.
- **Drag-and-drop answers on a phone.** `.github/pins.json` takes ctm-libs 0.9.1 (`180256b`): the widget stacks its regions below about
  32rem of its own width, takes taps as well as drags (tap an item to place it; tap a placed item for up, down and return), hides the
  long keyboard instructions on touch screens and shows a hint in an empty answer. Answers, grading and the STACK JSON are unchanged.
- **Drag-and-drop answers (ordering a proof, grouping, matching).** A fenced div `::: {.parsons #proof}` with a list of items
  (`- key: text`) in an exercise cell, and `#| answer: [a, b, c]`, makes STACK's Parsons input: ctm-libs draws it with Sortable.js
  (keyboard, touch and mouse; announcements for screen readers), ctm-checkers grades it in Python (no SymPy is loaded). Items that
  are not in the answer are distractors; `c(...)`, `opt(...)`, `iff(...)`, `cases(...)`, `goal(...)`, `ind(...)` nest in the answer;
  `depends:` takes the dependency chains of STACK's `proof_assessment_dag`; `columns="Even|Odd"` (grouping) and `rows` (matching)
  with the answer as a mapping and `compare:`. `#| checker:` receives the input in `response["inputs"][name]` and the name
  `parsons`; `#| tests:` writes answers in the same notation. See `docs/parsons.md`. Needs the commits of `.github/pins.json`.
  `clone="true"` lets every item be used any number of times (the page sends the option to the checker, which then accepts repeated
  keys in the learner's list and the model answer; the tests build the widget's state, with every key available); sizes are
  held to the widget's own patterns at build time (`width="5foo"` stops the build, not the page); an exercise with `variables` or
  a pool is refused only when its text has a parsons div, not when it merely mentions `.parsons`; the notice of a page whose
  ctm-libs lacks the widget is in the page's language. The text a screen reader gets for an item (`data-text`) is stored before KaTeX typesets it, without the formula delimiters. A key used twice in an ordering answer is an error without `clone`, and the grading of an ordering that clones is bounded.

- A restored practice key is computed again as part of its first Check, with
  the check's Checking… text and, when slow, its Stop button. Only a recipe
  that gives another key (or one the saved answer does not match) leaves Check
  disabled (`Outdated`); an error while computing it (a failed `compute_key`,
  Python that does not load) is reported as for any check, the key stays
  unverified and the next Check tries again. Before, any such error disabled
  Check until reload. A saved practice problem in another mode than the
  exercise's is outdated, as one whose givens changed. The reference says what
  a browser-saved record can and cannot guarantee: practice is not scored, and
  a key counts as computed only after its recipe gives it again.
- In a question with several vectors or matrices, each field's accessible name
  starts with the number of its answer: `Answer field 2, Component 1`, and
  `Answer field 3` for a scalar field after them. Before, two vectors both had
  `Component 1`. Both renderers give the same names.

- CI tests against the commits CTM Assessment ships (H3): ctm-libs 3916076 and
  ctm-checkers 8ece8a1 (the Release 1.0 review heads; ctm-libs was 365eadc) and
  JSXGraph jsxgraph/jsxgraph-quarto 5cd0d1e (was the tag v1.1.0; the package
  ships upstream's merge of the fork's fixes).

- Every answer field has an accessible name, which screen readers announce:
  the exercise's `field-labels`, else the localized component or cell (`Row 1,
  column 2`), else `Answer` or `Answer field n`, as in feedback. Before, the
  inputs had none. The Lua and JS renderers name fields the
  same way; dynamic matrix cells keep ctm-libs' names, now also in the first
  (Lua) render, whose size controls are localized too.
- A restored practice problem's computed key is computed again from its recipe
  before the first check, and is labelled unverified until then. Before, an
  edited saved key kept its computed label and was graded with it; now Check
  stays disabled, as for changed givens. Restoring still
  needs neither AI nor Python. Enter in an answer field clicks Check, so a
  restored problem's checks before grading also run for Enter.
- Similar problems accept model output that means the same: a custom-checked
  field keeps its authored checker and variables when the model leaves out
  `checker` or writes `x` for `x, e`; an answer written as `y = x - 1` or
  `f(x) = …` is its right-hand side; the independent solve may give JSON
  numbers. A Python error is reported (to the model for repair and under
  Details) by its last line instead of the whole traceback.
- Similar problems can change the givens of a custom-checked exercise.
  `#| similar-data: h, x0` names number or expression variables of the
  exercise's `variables` that a generated problem may replace. The model gives
  new values as mathematical text; ctm-checkers' `bind_data` admits them
  (restricted grammar, same kind as the original, exact-value codec), the
  question shows them through `{{name}}` with the LaTeX it returns, and the
  same authored checker grades the new problem. The bound data is saved with
  the practice problem and restores without AI or Python. Example 4 on the
  similar-problems page. Needs a ctm-checkers with `math_exercise.bind_data`.
  With new givens the independent solve always runs (recipes do not replace
  it), and a restored problem's givens are bound again before its first check.
- `#| givens:` gives a custom checker exact data without variants (one
  `name = expression` per line); the checker reads `response['variables']`,
  in the browser and in declarative tests. `similar-data` can name givens.
- In a numeric field, a generated recipe key is compared with the model's
  answer under the field's tolerance, decimal places or significant figures.
- A generated problem for a custom checker may write its variables with other
  separators (`a b` for `a, b`); before, every such candidate was rejected,
  although the prompt asks for space-separated variables.
- Math that spans several lines, and a bare `\begin{...}...\end{...}` without
  `$`, are typeset. Before, the line break became `<br>` inside the formula, and
  KaTeX's auto-render left such math (and bare environments) as raw TeX. This
  was common in AI-generated similar problems, especially matrices. Lua and JS
  rendering stay identical.
- The independent solve of a generated problem (and of a reported key) may take
  three minutes instead of ordinary feedback's 60 seconds.

- Declarative question tests run through the real grader in every mode at
  build time and through the direct question-tests.py command. Named fields,
  raw student strings and score/partial expectations share ctm-checkers'
  runner; legacy custom test(check, symbols) assertions remain supported.

- Math answers use CTM Assessment's shared browser store. Matching sources or
  deployed variant hashes restore fields and matrix sizes without running a
  check. Changed or withdrawn answers remain read-only; the last result is
  shown as historical until a new Check. Exercise labels are required for
  saving; duplicate or missing labels use the shared warning and remain unsaved.
- A visible Copy answer button uses CTM Assessment's shared copy helper.
  Components can export typed fields and matrices through the shared page
  export. Graphical responses are not restored. Checker requests and grading
  are unchanged.

- `ctm-bootstrap.lua` is ctm-libs' new copy (CTM Assessment consolidation
  step 3): the bootstrap takes options for pyodide-interaktiv 1.9. math-exercise
  passes none, so its messages and behaviour are unchanged.

## 0.11.0 (CTM Assessment 0.10.0)

math-exercise grades with ctm-checkers, the Python checker library of CTM
Assessment, instead of checker code of its own. Every verdict is unchanged.

### Changed for authors

- **The checks are ctm-checkers**, which CTM Assessment installs next to
  math-exercise: the Python of every check mode, custom checkers,
  `assess_basis` and `graph_from_response`, in the browser, in the
  build-time question tests and in the rounding of generated variants. A
  page with an exercise loads ctm-checkers' page script once
  (`ctm-checkers.js`, about 40 KB, cached with the page's other files), and
  `math-exercise.js` is about 20 KB smaller. Without ctm-checkers such a
  page stops with the CTM Assessment install command; with a ctm-libs that
  has no `ctm.checkers` (before CTM Assessment 0.10) it stops with the
  update command.
- **Builds without AI feedback and exercises without a static check**: an
  exercise in `mode: custom` without a `checker` (where its feedback is on)
  is assessed by AI feedback only. In a build without AI feedback,
  math-exercise asks ctm-libs (`ctm.policy.withoutAI`), and
  `ai-feedback: without-ai` decides: the build stops and names it (unset),
  the question is shown as text without answer fields and Check button,
  with a note (`text`, and `self-check` for now), or the exercise is left
  out (`drop`). The text keeps the question's maths, shows a pool's first
  task and a generated exercise's first variant. A generated exercise's
  checker in its YAML options counts. With a ctm-libs that has no
  `ctm.policy.withoutAI`, such exercises are rendered as before.

### Changed for learners

- **Stop**: a check waiting behind the one the learner stops is now stopped
  too and shows "Stopped. Python was restarted …" (the next Check runs on the
  restarted Python); in 0.10 it ran after the restart. Checks that were still
  loading Python were already stopped this way.
- A runtime that stops answering after Stop no longer holds up the next
  checks: they run on the restarted runtime.

### Fixed

- Learner code in a Pyodide cell that rebinds `__import__` or `globals` no
  longer stops every check on the page.

### Unchanged

Grading: the status, score, feedback and details of every check. CI grades
every exercise of the example site with math-exercise 0.10's code and with
this version's under Pyodide 0.28.3 (answer keys and their perturbations,
probes, authored responses, every variant's fixtures and the question
tests) and fails on any difference. The exercise syntax, the question-test
command (`question-tests.py`) with its output and exit status, generated
variants, every interface text and the exercise HTML.

### For maintainers

- The 385 lines of checker Python in `math-exercise.js` are gone; its checks
  send one JSON request, `_ctm_request`, through ctm-libs'
  `MathExerciseRuntime.callCheckers` (`math_exercise.check`,
  `math_exercise.check_custom`), which installs ctm-checkers once per
  runtime and again after learner code removed it or after a restart. The
  request carries the values 0.10 set as `_math_*` globals; nothing of a
  check stays in the namespace learner code shares.
- Checks are no longer queued for the whole page: ctm-libs runs the checks
  of one runtime one after another, so a runtime that stops answering holds
  up no check on the next one (the Stop changes under *Changed for
  learners*).
- `question-tests.py` finds ctm-checkers' wheel (`CTM_CHECKERS_WHEEL`, the
  `ctm-checkers` folder next to math-exercise, or the project's
  `_extensions/[owner/]ctm-checkers`) and runs
  `ctm_checkers.math_exercise.authored`; Quarto runs it and `variants.py`
  with the wheel on `PYTHONPATH` (`ctm.checkers.environment()`).
  `CTM_CHECKERS_WHEEL` naming a missing file stops the command with a message
  that says so. `variants.py` rounds with ctm-checkers' `round_places`.
- CI and the tests install ctm-libs and ctm-checkers at the commits of
  `.github/pins.json` (`CTM_LIBS_EXTENSION`, `CTM_CHECKERS_EXTENSION`,
  `CTM_CHECKERS_WHEEL`; before, CI used ctm-libs `main`), or those of a review
  commit's `CTM-Review-Refs` trailer, read by the umbrella's
  `tools/ci/review-dependencies.py` (the umbrella commit is pinned there
  too; `.github/review-dependencies.py` is removed). The basis assessment
  tests moved to ctm-checkers. New workflow `parity.yml` (grading parity
  with the pull request's base, the umbrella's parity harness).

## 0.10.0 (CTM Assessment 0.9.0)

math-exercise is a part of CTM Assessment and loads its library ctm-libs for
settings, languages, the page's Python runtime and AI feedback.

### Changed for authors

- **Install CTM Assessment**: a page with math-exercise stops rendering with
  the CTM Assessment install command when the package is missing (component
  development builds set `CTM_COMPONENT_DEV=1`).
- **`feedback: auto` gives every exercise the Feedback button**: AI feedback
  is part of CTM Assessment. Before, `auto` showed the button only when the
  separate ai-feedback extension was installed. `feedback: false` hides it; a
  site built without AI feedback (`ai-feedback: enabled: false` or
  `CTM_FEEDBACK=off`) has none, and a page with `feedback: true` is named in
  one build message.
- **Settings combine key by key** across `_quarto.yml`, profiles,
  `_quarto.yml.local`, `_metadata.yml` and the page: a page that sets one
  `math-exercise:` option keeps the project's other options.
- **Languages**: `ctm-assessment: lang` sets the language of every component;
  Nynorsk (`nn`) pages get the Bokmål interface, like `no` and `nb`.
- **Explicit context** (`#| context: id`) is followed by the prose of the
  exercise's own section, without the listed blocks, so the task's data
  stated in the section reaches the feedback too.
- Teaching policies: `policy-files` and `policy` replace `page-policy-files`,
  `page-policy` and `project-policy`, which keep working with a warning.
- **Pyodide 0.28.3** (Python 3.13; SymPy 1.13.3 as before) for the page's
  Python runtime.

### Unchanged

The exercise syntax, the checkers and grading, every interface text, and the
exercise HTML apart from the explicit context above.

### For maintainers

- Scripts and styles are cacheable HTML dependencies, loaded once per page:
  `math-exercise` (`matrix-input.css`, `math-exercise.css`; `matrix-input.js`
  and `math-exercise.js` at the end of the body), and from ctm-libs the
  runtime (`ctm-runtime`) and the message catalogue (`ctm-locale`,
  `ctm-locale-math-exercise`). Before, about 140 KB were inlined in every page.
- Inline JSON (`window.__mathExerciseConfig`) is written with `<`, `>` and
  `&` as `\u` escapes, so text in it cannot end its `<script>`; catalogue
  texts in `title` attributes are escaped.
- `ctm-bootstrap.lua` is a byte-for-byte copy of ctm-libs'
  `bootstrap/ctm-bootstrap.lua`. Removed: `feedback-loader.lua` and
  `shared/pyodide-runtime.js` (now in ctm-libs), the LOCALES table and the
  language resolver (now ctm-libs' catalogue), the ai-feedback version gates
  (0.5.0, 0.7.0) and the "install ai-feedback" message.
- CI and the tests build against ctm-libs (`CTM_LIBS_EXTENSION`,
  `CTM_COMPONENT_DEV=1`); `CTM-Review-Refs` trailers name `ctm-libs` (the old
  name `ai-feedback` is read as `ctm-libs`).
