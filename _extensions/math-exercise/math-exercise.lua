-- math-exercise is a part of CTM Assessment. Its library ctm-libs (settings,
-- languages, the Python runtime, AI feedback, the JSXGraph check) is found by
-- the canonical bootstrap, which stops the render with the install command
-- when CTM Assessment is missing. The checks run in ctm-checkers, the Python
-- checker library of CTM Assessment, which ctm-libs finds (ctm.checkers):
-- in the browser (its page script) and at build time (its wheel, for the
-- authored question tests and the variant generator).
local ctm = dofile(quarto.utils.resolve_path("ctm-bootstrap.lua"))("math-exercise", {api = 5})
-- Quarto replaces the global error() with a logger that lets the render
-- continue; authoring errors must stop the render, so fail through assert.
local function fail(message) assert(false, message) end
-- A web page or slides, where the scripts run. Every other format gets the printed question (printExercise).
local function onPage() return quarto.doc.is_format("html:js") end
-- The model answers of the equivalence reasoning cells of the page, checked once at the end of the document (equivFinish): the Maxima runtime starts once
-- for all of them, not once for each cell.
local equivPending = {node = nil, script = nil, bundle = nil, runtime = nil, cells = {}}

-- Without AI feedback on the page these stand-ins keep the rendered data
-- attributes valid.
local noFeedback = {
  selection = function(block, opts) return { exercise = opts.label or block.identifier or "", name = "" } end,
  context = function() return { mode = "none", refs = "", text = "" } end,
}
local feedback = noFeedback

-- Decided per page before any other pass (preparePage). `math-exercise:
-- feedback:` auto (default) and true give every exercise the Feedback button,
-- false none; a build without AI feedback (ai-feedback: enabled: false or
-- CTM_FEEDBACK=off) gives none either. ctm-libs' feedback preparation runs
-- when exercises want feedback or the page has `.ai-feedback` activities
-- (which are prepared even with exercise feedback off).
local feedbackForExercises, feedbackForPage = false, false
-- Whether exercises get AI feedback where it is on (math-exercise: feedback
-- is not false), also in a build without it.
local feedbackWanted = false

----
-- math-exercise.lua
--
-- Quarto filter for interactive math exercises evaluated via SymPy in Pyodide.
-- Works standalone or alongside coatless-quarto/pyodide.
--
-- Single-task syntax:
--
--   ```{.math-exercise}
--   #| label: circle
--   #| caption: Area
--   #| vars: r
--   #| mode: equivalent
--   #| reject: (x+1)**2
--   Calculate ... A = _[pi * 9] cm²
--   ```
--
-- Modes (#| mode:):
--   equivalent (default) – any algebraically equivalent expression
--   exact                – only the canonical SymPy form of the answer
--   numeric              – numeric closeness; see tolerance/decplaces/sigfigs
--   string / string_ci   – exact / case-insensitive text comparison
--   set                  – comma-separated list, compared as a multiset
--                          (each item checked via equivalent-mode matching)
--   custom               – author-supplied SymPy/Python checker, run once for
--                          all expression fields in the exercise
--
-- Extra options for mode: numeric (pick at most one; default: small abs. tol.):
--   #| tolerance: 0.5     – absolute, or "5%" for relative to the correct value
--   #| decplaces: 2       – round both sides to N decimal places before comparing
--   #| sigfigs: 3         – round both sides to N significant figures
--
-- Form option (combinable with mode: equivalent/exact) requires the answer be
-- correct AND already written in the given canonical form:
--   #| form: factored | expanded | single_fraction | lowest_terms
--
-- Optional human-readable labels for multi-field feedback:
--   #| field-labels: S, E, M
--
-- Partial credit (opt-in for built-in modes; custom checkers always may score):
--   #| partial-credit: true
--   #| form-credit: 0.5
--
-- Custom checker (trusted author code; student input is parsed separately):
--   #| mode: custom
--   #| packages: networkx                   -- optional Pyodide packages
--   #| response: jsxgraph:board-iframe-id   -- optional external JSON source
--   #| checker: |
--   #|   def check(response, symbols):
--   #|       return {"score": 1.0, "feedback": "Well done."}
--
-- Pool syntax  (#| pool: true, tasks separated by lines containing only ---):
--
--   ```{.math-exercise}
--   #| label: circle-pool
--   #| pool: true
--   Task variant A: _[pi*9]
--   ---
--   Task variant B: _[pi*25]
--   ```
--
-- Input field markers:
--   _[answer]   → short  input
--   __[answer]  → medium input
--   ___[answer] → 2-row  textarea
--   vec[a,b,c]  → bracketed vector with one field per component
--   mat[a,b;c,d] → bracketed matrix; semicolons separate rows
--   mat{name=A, rows=3, cols=auto, ...} → named resizable matrix for custom mode
--
-- Vector orientation defaults to a column and can be changed per exercise:
--   #| vecdir: row
--
-- Context for AI feedback (hybrid: automatic + optional explicit):
--
--   By default, every exercise auto-collects the prose (paragraphs, lists,
--   its own section heading) since the last heading as background context
--   for the "Feedback" button's LLM prompt. No authoring changes needed:
--   just explain the scheme in normal text above the exercise(s). This part
--   is resolved here, at render time, from the Pandoc document tree.
--
--   For context that lives outside the current section, or that several
--   exercises across the page should share, tag it explicitly and list its
--   id(s) (comma-separated) on the exercise. This part is resolved lazily,
--   client-side (see math-exercise.js), so blocks may appear anywhere on
--   the page and in any order relative to the exercises that use them:
--
--   ::: {#fp16 .math-exercise-context}
--   IEEE-754 half precision: 1 sign bit, 5 exponent bits (bias 15),
--   10 mantissa bits.
--   :::
--
--   ```{.math-exercise}
--   #| label: fp-decode
--   #| context: fp16
--   Decode 0x3C00 as a half-precision float: _[1]
--   ```
--
--   #| context: none   – opt out of context entirely
--
--   Auto-collected context is capped at ~1500 characters (keeping the most
--   recent part); explicit context has a combined 6000-character budget
--   enforced client-side (see MAX_FEEDBACK_CONTEXT_CHARS in the JS file).
----

local hasSetup      = false
local exerciseCount = 0

----
-- Localization (i18n)
--
-- Active UI language, resolved per page by ctm-libs (see Meta below). Every
-- interface text, in Lua and in math-exercise.js, is in ctm-libs' message
-- catalogue (locales/math-exercise.js).
----
local lang = "en"

-- Named uiT (not t) so it does not shadow the local `t` used further below.
local function uiT(key, ...)
  return ctm.locale.text("math-exercise", key, lang, ...)
end

-- This extension's version (its _extension.yml), for its HTML dependency.
local function extensionVersion()
  local f = io.open(quarto.utils.resolve_path("_extension.yml"), "r")
  local version = f and f:read("*a"):match("\nversion:%s*['\"]?([%w%.%-]+)")
  if f then f:close() end
  return version or "0"
end

-- ctm-checkers, once per page: an older ctm-libs has no ctm.checkers, and
-- ctm.checkers.require stops the render when ctm-checkers is missing or has
-- another API level, each with the command that fixes it.
local INSTALL = "quarto add https://erasmus-ctm.github.io/ctm-assessment/ctm-assessment.zip"
local function requireCheckers()
  if not ctm.checkers then
    -- No ctm-libs version in the text: whether ctm.checkers exists decides.
    fail("math-exercise " .. extensionVersion() .. " needs ctm-checkers, which the ctm-libs in " .. ctm.dir
      .. " does not provide. Update CTM Assessment: " .. INSTALL)
  end
  ctm.checkers.require("math-exercise", 1)
end

local function requireAssets()
  if type(ctm.runtime.page) ~= "function" then
    ctm.fail("P13 requires an updated CTM Assessment page-worker runtime. Reinstall CTM Assessment: " .. INSTALL)
  end
  if type(ctm.assets) ~= "table" or type(ctm.assets.use) ~= "function"
      or type(ctm.assets.mode) ~= "function" or type(ctm.assets.url) ~= "function" then
    ctm.fail("math-exercise needs the shared assets API. Update CTM Assessment: " .. INSTALL)
  end
end

-- Scripts and styles as cacheable HTML dependencies, once per page: ctm-libs'
-- Python runtime (MathExerciseRuntime), ctm-checkers' page script and the
-- message catalogue (CTMLocales) in the head, then this extension's styles,
-- and its scripts at the end of the body (they read
-- window.__mathExerciseConfig, written before the body).
local function ensureSetup()
  if hasSetup then return end
  hasSetup = true
  requireCheckers()
  requireAssets()
  ctm.assets.use()
  ctm.runtime.page()
  ctm.checkers.use()
  ctm.locale.use("math-exercise")
  ctm.locale.use("ui")
  if not ctm.matrix or type(ctm.matrix.use) ~= "function" then
    ctm.fail("math-exercise needs the shared matrix editor. Update CTM Assessment: " .. INSTALL)
  end
  ctm.matrix.use()
  quarto.doc.add_html_dependency({
    name = "math-exercise",
    version = extensionVersion(),
    stylesheets = {"math-exercise.css"},
    scripts = {
      {path = "math-store.js", afterBody = true},
      {path = "math-exercise.js", afterBody = true},
      feedbackForExercises and {path = "math-similar.js", afterBody = true} or nil,
    },
  })
end

----
-- Parse #| key: value lines; return opts table + remaining content
----
local boardSetup = false
local function ensureVariantBoards()
  if boardSetup then return end
  boardSetup = true
  quarto.doc.add_html_dependency({
    name = 'math-exercise-variants-board', version = extensionVersion(),
    scripts = {{path='variants-board.js',afterBody=true}},
  })
end

local function parseOptions(raw, native)
  local opts, lines, source = {}, {}, {}
  for line in (raw .. "\n"):gmatch("([^\r\n]*)\n") do
    table.insert(source, line)
  end

  local i = 1
  while i <= #source do
    local line = source[i]
    local k, v = line:match("^#|%s*(.-):%s*(.-)%s*$")
    if k and v then
      if k == "forbid-calls" then
        local names
        names, i = native.forbidCalls(v, source, i + 1)
        if names ~= "" then opts[k] = names end
      elseif v == "|" or (k == "tests" and v == "") then
        local block = {}
        i = i + 1
        while i <= #source do
          local blockLine = source[i]
          if blockLine:match("^#|%s*$") then
            table.insert(block, "")
          elseif blockLine:sub(1, 5) == "#|   " then
            table.insert(block, blockLine:sub(6))
          else
            break
          end
          i = i + 1
        end
        opts[k] = table.concat(block, "\n")
      else
        opts[k] = v
        i = i + 1
      end
    else
      table.insert(lines, line)
      i = i + 1
    end
  end
  return opts, table.concat(lines, "\n"):match("^%s*(.-)%s*$")
end

----
-- HTML-attribute-safe escaping
----
-- An option that options.yml does not list is a misspelling: the exercise would be graded without it. quarto.log.warning is
-- the path that `ctm-assessment: strict: true` collects.
local function warnUnknownOptions(opts, eid)
  local file = io.open(quarto.utils.resolve_path('options.yml'), 'r')
  if not file then return end
  local text = file:read('*a')
  file:close()
  local unknown, invalid = dofile(quarto.utils.resolve_path('option-names.lua')).unknown(opts, text)
  local label = 'math-exercise: ' .. (opts['label'] or eid) .. ': '
  for _, option in ipairs(unknown) do
    quarto.log.warning(label .. '`#| ' .. option.name .. '` is not an option of math-exercise'
      .. (option.suggestion and (' (did you mean `' .. option.suggestion .. '`?)') or '') .. ' and is ignored.')
  end
  for _, option in ipairs(invalid) do
    quarto.log.warning(label .. '`#| ' .. option.name .. ': ' .. option.value .. '` is not understood. Choose one of ' .. option.allowed .. '.')
  end
end

-- What `vars` says about each variable: `vars: x real, n integer`. A kind word stands directly after its variable; the entries are
-- separated by commas or spaces. Returns the names as `vars` always meant them (the text itself when no kind is written, so that
-- every existing exercise is as before) and the kinds as `x real, n integer`, or "". A kind word with no variable before it, two kinds
-- for one variable and a misspelt kind stop the build, with a message for the teacher. The same rules are in ctm-checkers (parsing.parse_vars).
local KIND_WORDS = {real = true, positive = true, nonnegative = true, integer = true}
local function distance(a, b)
  local row = {}
  for j = 0, #b do row[j] = j end
  for i = 1, #a do
    local previous, diagonal = row[0], row[0]
    row[0] = i
    for j = 1, #b do
      previous = row[j]
      row[j] = math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a:sub(i, i) == b:sub(j, j) and 0 or 1))
      diagonal = previous
    end
  end
  return row[#b]
end
local function misspeltKind(word)
  local lowered = word:lower()
  for kind in pairs(KIND_WORDS) do
    local d = distance(lowered, kind)
    if d > 0 and ((#lowered >= 5 and d == 1) or (#lowered >= 6 and #kind >= 7 and d <= 2)) then return kind end
  end
  return nil
end
-- The same rule as the checker's: only the four lowercase words are kinds, and every other word is a variable. The build adds one help:
-- a word that follows a variable in the same entry and looks like a kind (`x reals`, `x Real`) stops the build with the spelling to write,
-- while a name of its own (`x, x_real`, `r, rel`, `inter`) stays a variable.
local function parseVars(text, where)
  local names, kinds, order, last = {}, {}, {}, nil
  local seen = {}
  for entry in ((text or '') .. ','):gmatch('([^,]*),') do
    local position = 0
    for token in entry:gmatch('%S+') do
      position = position + 1
      if KIND_WORDS[token] then
        if not last then
          fail(where .. ': in `vars`, the word `' .. token .. '` must stand after a variable, for example `x ' .. token .. '`.')
        end
        if kinds[last] then
          fail(where .. ': in `vars`, `' .. last .. '` has two kinds (`' .. kinds[last] .. '` and `' .. token .. '`). Write one kind for each variable, for example `x real, n integer`.')
        end
        kinds[last] = token
      else
        local close = position > 1 and (KIND_WORDS[token:lower()] and token:lower() or misspeltKind(token))
        if close then
          fail(where .. ': in `vars`, `' .. token .. '` is not a kind of number. Did you mean `' .. close .. '`? The kinds are real, positive, nonnegative and integer, written in lowercase after the variable: `vars: x real, n integer`.')
        end
        if not seen[token] then seen[token] = true; names[#names + 1] = token end
        last = token
      end
    end
  end
  for _, name in ipairs(names) do
    if kinds[name] then order[#order + 1] = name .. ' ' .. kinds[name] end
  end
  if #order == 0 then return text or '', '' end
  return table.concat(names, ', '), table.concat(order, ', ')
end

-- `true` and `false` are the only values of a switch such as `check-domain`: another word (`yes`, `True`) would leave the option off without a word.
local function trimmed(value)
  if value == nil then return '' end
  return (value:gsub('^%s+', ''):gsub('%s+$', ''))
end
local function isSwitchValue(value)
  value = trimmed(value)
  return value == '' or value == 'true' or value == 'false'
end

-- `reject` compares the answer's form, which numeric mode does not look at: the exercise would be graded without it.
-- The options that make equivalence stricter (kinds in `vars`, `check-domain`, `decimals: exact`) belong to the equivalent, exact and set modes.
local function warnIgnoredOptions(opts, eid)
  local mode = opts['mode'] or 'equivalent'
  local label = 'math-exercise: ' .. (opts['label'] or eid) .. ': '
  if not isSwitchValue(opts['check-domain']) then
    quarto.log.warning(label .. '`check-domain: ' .. opts['check-domain'] .. '` is not understood and is ignored. Write `check-domain: true` or `check-domain: false`.')
  end
  local decimals = trimmed(opts['decimals'])
  if decimals ~= '' and decimals ~= 'close' and decimals ~= 'exact' then
    fail(label .. '`decimals: ' .. opts['decimals'] .. '` is not understood. Write `decimals: close` (the default) or `decimals: exact`.')
  end
  if not (mode == 'equivalent' or mode == 'exact' or mode == 'set') then
    local _, kinds = parseVars(opts['vars'] and opts['vars'] or '', (label:gsub(': $', '')))
    local used = {}
    if kinds ~= '' then used[#used + 1] = 'a kind in `vars`' end
    if trimmed(opts['check-domain']) == 'true' then used[#used + 1] = '`check-domain`' end
    if decimals == 'exact' then used[#used + 1] = '`decimals: exact`' end
    for _, name in ipairs(used) do
      quarto.log.warning(label .. name .. ' has no effect in ' .. mode .. ' mode; it applies to the equivalent, exact and set modes.')
    end
  end
  local reject = (opts['reject'] or ''):gsub('^%s*(["\'])%s*%1%s*$', '')   -- `reject: ""` is no expression
  if opts['mode'] == 'numeric' and reject:match('%S') then
    quarto.log.warning('math-exercise: ' .. (opts['label'] or eid) .. ': `reject` has no effect in numeric mode; use `mode: exact` for a required form.')
  end
  -- numeric mode rounds by decplaces, else by sigfigs, else by tolerance, and does not look at the others.
  if opts['mode'] == 'numeric' then
    local set = {}
    for _, name in ipairs({'decplaces', 'sigfigs', 'tolerance'}) do
      local value = tostring(opts[name] or ''):gsub('^%s*(["\'])%s*%1%s*$', '')   -- an empty value is not set
      if value:match('%S') then set[#set + 1] = name end
    end
    if #set > 1 then
      local rest = {table.unpack(set, 2)}
      local list = #set == 2 and (set[1] .. ' and ' .. set[2] .. ' are both set') or (set[1] .. ', ' .. set[2] .. ' and ' .. set[3] .. ' are all set')
      quarto.log.warning('math-exercise: ' .. (opts['label'] or eid) .. ': ' .. list .. '; only ' .. set[1] .. ' is used. Remove '
        .. (#rest == 1 and 'the other.' or 'the others.'))
    end
  end
end

local function attrEsc(s)
  return s:gsub("&","&amp;"):gsub('"',"&quot;"):gsub("<","&lt;"):gsub(">","&gt;")
end

----
-- JSON helpers
----
-- JSON for an inline <script>: <, > and & as \u escapes, so that text such as
-- "</script>" cannot end the script (as ctm-libs' feedback.lua writes its data).
local function scriptJson(value)
  return (quarto.json.encode(value):gsub("<", "\\u003c"):gsub(">", "\\u003e"):gsub("&", "\\u0026"))
end

local function jsonEsc(s)
  return s:gsub('\\','\\\\'):gsub('"','\\"'):gsub('\n','\\n'):gsub('\r','\\r'):gsub('\t','\\t')
end

-- Build a JSON array of strings safe for use inside a double-quoted HTML attribute
-- (inner " are encoded as &quot; so the HTML parser reconstructs valid JSON for JS)
local function jsonArrAttr(t)
  if #t == 0 then return "[]" end
  local parts = {}
  for _, v in ipairs(t) do
    table.insert(parts, '"' .. jsonEsc(v) .. '"')
  end
  return attrEsc("[" .. table.concat(parts, ",") .. "]")
end

-- Same idea as jsonArrAttr, but for a single string (used for data-context).
local function jsonStrAttr(s)
  return attrEsc('"' .. jsonEsc(s) .. '"')
end

local function splitCsv(s)
  local result = {}
  for item in (s or ""):gmatch("[^,]+") do
    local trimmed = item:match("^%s*(.-)%s*$")
    if trimmed ~= "" then table.insert(result, trimmed) end
  end
  return result
end

-- Split on a separator only at the top nesting level. This preserves commas
-- inside expressions such as atan2(y, x).
local function splitTop(s, sep)
  local parts, depth, current = {}, 0, {}
  for i = 1, #s do
    local ch = s:sub(i, i)
    if ch == "(" or ch == "[" or ch == "{" then
      depth = depth + 1
    elseif ch == ")" or ch == "]" or ch == "}" then
      depth = depth - 1
    end
    if ch == sep and depth == 0 then
      table.insert(parts, table.concat(current):match("^%s*(.-)%s*$"))
      current = {}
    else
      table.insert(current, ch)
    end
  end
  table.insert(parts, table.concat(current):match("^%s*(.-)%s*$"))
  return parts
end

----
-- AI-feedback auto-context helpers
--
-- Keep whole recent blocks: slicing a string can split a formula or UTF-8
-- character. Math is serialized from the AST before any renderer touches it.
----
-- The empty aria-label of a field becomes its accessible name once the
-- whole question is known (see nameFields).
local function scalarFieldHtml(fid, answer, vars, underscoreCount)
  local base = ' id="'          .. fid             .. '" aria-label=""'
             .. ' data-answer="' .. attrEsc(answer) .. '"'
             .. ' data-vars="'   .. attrEsc(vars)   .. '"'
             .. ' autocomplete="off" autocorrect="off" spellcheck="false"'
  if underscoreCount >= 3 then
    return '<textarea' .. base .. ' class="math-input math-input-large" rows="2"></textarea>'
  elseif underscoreCount == 2 then
    return '<input type="text"' .. base .. ' class="math-input math-input-medium">'
  end
  return '<input type="text"' .. base .. ' class="math-input math-input-small">'
end

local function matrixCellHtml(fid, answer, vars)
  return '<input type="text" id="' .. fid .. '" aria-label=""'
       .. ' data-answer="' .. attrEsc(answer) .. '"'
       .. ' data-vars="'   .. attrEsc(vars)   .. '"'
       .. ' autocomplete="off" autocorrect="off" spellcheck="false"'
       .. ' class="math-input math-mat-cell">'
end

local MAX_DYNAMIC_DIMENSION = 12

local function parseDynamicMatrixSpec(content)
  local spec = {}
  for _, part in ipairs(splitTop(content, ",")) do
    local key, value = part:match("^%s*([%w%-]+)%s*=%s*(.-)%s*$")
    if not key or value == "" then
      fail("math-exercise: mat{...} entries must use key=value")
    end
    if spec[key] ~= nil then
      fail("math-exercise: duplicate mat{...} option " .. key)
    end
    spec[key] = value
  end

  local allowed = {
    name=true, rows=true, cols=true,
    ["initial-rows"]=true, ["initial-cols"]=true,
    ["min-rows"]=true, ["max-rows"]=true,
    ["min-cols"]=true, ["max-cols"]=true,
  }
  for key, _ in pairs(spec) do
    if not allowed[key] then
      fail("math-exercise: unknown mat{...} option " .. key)
    end
  end

  local name = spec.name or ""
  if not name:match("^[A-Za-z][A-Za-z0-9_%-]*$") then
    fail("math-exercise: mat{...} requires name beginning with a letter")
  end

  local function integerOption(key, default)
    if spec[key] == nil then return default end
    local value = tonumber(spec[key])
    if not value or value % 1 ~= 0 or value < 0 or value > MAX_DYNAMIC_DIMENSION then
      fail("math-exercise: " .. key .. " must be an integer from 0 to " .. MAX_DYNAMIC_DIMENSION)
    end
    return value
  end

  local function axis(name)
    local raw = spec[name]
    if raw == nil then fail("math-exercise: mat{...} requires " .. name) end
    if raw ~= "auto" then
      local fixed = integerOption(name, nil)
      return { auto=false, initial=fixed, min=fixed, max=fixed }
    end
    local min = integerOption("min-" .. name, 0)
    local max = integerOption("max-" .. name, 8)
    if min > max then fail("math-exercise: min-" .. name .. " cannot exceed max-" .. name) end
    local initial = integerOption("initial-" .. name, math.min(max, math.max(1, min)))
    if initial < min or initial > max then
      fail("math-exercise: initial-" .. name .. " must lie between min-" .. name .. " and max-" .. name)
    end
    return { auto=true, initial=initial, min=min, max=max }
  end

  return { name=name, rows=axis("rows"), cols=axis("cols") }
end

local function dynamicMatrixCellHtml(exerciseId, spec, row, column, vars)
  local fid = exerciseId .. "-dm-" .. spec.name .. "-" .. row .. "-" .. column
  local label = "dm:" .. spec.name .. ":" .. row .. "," .. column
  local html = '<input type="text" id="' .. fid .. '"'
             .. ' data-answer="" data-vars="' .. attrEsc(vars) .. '"'
             .. ' data-dynamic-matrix-name="' .. attrEsc(spec.name) .. '"'
             .. ' data-matrix-row="' .. row .. '" data-matrix-column="' .. column .. '"'
             .. ' data-structural-label="' .. attrEsc(label) .. '"'
             .. ' aria-label="' .. attrEsc(uiT("matrixCell", spec.name, row, column)) .. '"'
             .. ' autocomplete="off" autocorrect="off" spellcheck="false"'
             .. ' class="math-input math-mat-cell">'
  return html, fid, label
end

local function buildDynamicMatrix(exerciseId, content, vars, mode)
  if mode ~= "custom" then
    fail("math-exercise: mat{...} currently requires mode: custom")
  end
  local spec = parseDynamicMatrixSpec(content)
  local configuredRows, configuredCols = spec.rows.initial, spec.cols.initial
  local rows, cols = configuredRows, configuredCols
  if rows == 0 or cols == 0 then rows, cols = 0, 0 end
  local ids, labels, cells = {}, {}, {}
  for row = 1, rows do
    for column = 1, cols do
      local html, fid, label = dynamicMatrixCellHtml(exerciseId, spec, row, column, vars)
      table.insert(cells, html)
      table.insert(ids, fid)
      table.insert(labels, label)
    end
  end
  local matrix = '<span class="math-mat math-dynamic-mat"'
               .. ' style="--cols:' .. math.max(cols, 1) .. '"'
               .. ' data-matrix-name="' .. attrEsc(spec.name) .. '"'
               .. ' data-rows="' .. rows .. '" data-cols="' .. cols .. '"'
               .. ' data-auto-rows="' .. tostring(spec.rows.auto) .. '"'
               .. ' data-auto-cols="' .. tostring(spec.cols.auto) .. '"'
               .. ' data-min-rows="' .. spec.rows.min .. '" data-max-rows="' .. spec.rows.max .. '"'
               .. ' data-min-cols="' .. spec.cols.min .. '" data-max-cols="' .. spec.cols.max .. '"'
               .. ' data-last-rows="' .. configuredRows .. '" data-last-cols="' .. configuredCols .. '">'
               .. table.concat(cells) .. '</span>'
  local controls = '<span class="math-dynamic-matrix-controls" aria-label="' .. attrEsc(uiT("matrixSizeControls")) .. '">'
                 .. '<span class="math-dynamic-axis" data-dynamic-axis="row"><span class="math-dynamic-axis-label"></span>'
                 .. '<button type="button" data-dynamic-action="remove-row">−</button><output></output>'
                 .. '<button type="button" data-dynamic-action="add-row">+</button></span>'
                 .. '<span class="math-dynamic-axis" data-dynamic-axis="col"><span class="math-dynamic-axis-label"></span>'
                 .. '<button type="button" data-dynamic-action="remove-col">−</button><output></output>'
                 .. '<button type="button" data-dynamic-action="add-col">+</button></span>'
                 .. '</span>'
  local html = '<span class="math-dynamic-matrix-wrap" data-matrix-name="' .. attrEsc(spec.name) .. '">'
             .. matrix .. controls .. '</span>'
  return html, ids, labels
end

local function buildVector(exerciseId, count, content, vars, vecdir)
  local components = splitTop(content, ",")
  local ids, labels, cells = {}, {}, {}
  for index, answer in ipairs(components) do
    count = count + 1
    local fid = exerciseId .. "-f" .. count
    table.insert(ids, fid)
    table.insert(labels, "v" .. index)
    table.insert(cells, matrixCellHtml(fid, answer, vars))
  end
  local rowClass = vecdir == "row" and " math-vec-row" or ""
  local html = '<span class="math-vec' .. rowClass .. '" style="--n:' .. #components .. '">'
            .. table.concat(cells) .. '</span>'
  return html, ids, labels, count
end

local function buildMatrix(exerciseId, count, content, vars)
  local rawRows = splitTop(content, ";")
  local rows, columnCount = {}, nil
  for _, rawRow in ipairs(rawRows) do
    local columns = splitTop(rawRow, ",")
    if columnCount == nil then
      columnCount = #columns
    elseif #columns ~= columnCount then
      fail("math-exercise: mat[...] rows must have the same number of columns")
    end
    table.insert(rows, columns)
  end

  local ids, labels, cells = {}, {}, {}
  for row, columns in ipairs(rows) do
    for column, answer in ipairs(columns) do
      count = count + 1
      local fid = exerciseId .. "-f" .. count
      table.insert(ids, fid)
      table.insert(labels, "m" .. row .. "," .. column)
      table.insert(cells, matrixCellHtml(fid, answer, vars))
    end
  end
  local html = '<span class="math-mat" style="--cols:' .. columnCount .. '">'
            .. table.concat(cells) .. '</span>'
  return html, ids, labels, count
end

local function atWordBoundary(text, position)
  if position <= 1 then return true end
  return not text:sub(position - 1, position - 1):match("[%w_]")
end

-- A code span: the next backtick on the same line, with something between.
local function codeSpanEnd(s, i)
  if i > 1 and s:sub(i - 1, i - 1) == "\\" then return nil end   -- \` is a literal backtick
  local k = s:find("`", i + 1, true)
  if not k or k == i + 1 then return nil end
  local newline = s:find("\n", i + 1, true)
  if newline and newline < k then return nil end
  return k
end

-- Exercise bodies are inserted as raw HTML, outside Pandoc's Markdown math
-- parser. Canonical delimiters keep page-level MathJax from consuming a bare
-- \\begin{...} environment and leaving literal dollar signs behind.
-- A literal dollar is emitted as its own element after HTML escaping, so that
-- neither KaTeX auto-render nor MathJax can take it for a math delimiter.
local LITERAL_DOLLAR = "\u{E024}"
local LITERAL_DOLLAR_HTML = '<span class="math-literal-dollar">$</span>'
-- Same rules as normalizeTaskMathDelimiters in math-exercise.js (which redraws
-- tasks): an escaped \$ is literal, and $...$ / $$...$$ need a closing
-- delimiter that is not escaped.
local function normalizeTaskMathDelimiters(text)
  local function unescapedAt(needle, start)
    local found = text:find(needle, start, true)
    while found do
      local slashes, i = 0, found - 1
      while i >= 1 and text:sub(i, i) == "\\" do slashes = slashes + 1; i = i - 1 end
      if slashes % 2 == 0 then return found end
      found = text:find(needle, found + #needle, true)
    end
    return nil
  end
  local output, position = {}, 1
  while position <= #text do
    local char = text:sub(position, position)
    local codeEnd = char == "`" and codeSpanEnd(text, position)
    if codeEnd then
      -- A dollar inside a code span is literal.
      table.insert(output, text:sub(position, codeEnd)); position = codeEnd + 1
    elseif char == "$" and position > 1 and text:sub(position - 1, position - 1) == "\\" then
      -- An escaped dollar becomes a placeholder (see LITERAL_DOLLAR).
      output[#output] = LITERAL_DOLLAR; position = position + 1
    elseif char ~= "$" then
      table.insert(output, char); position = position + 1
    else
      local display = text:sub(position, position + 1) == "$$"
      local delimiter = display and "$$" or "$"
      local close = unescapedAt(delimiter, position + #delimiter)
      if not close then
        table.insert(output, char); position = position + 1
      else
        table.insert(output, (display and "\\[" or "\\(") .. text:sub(position + #delimiter, close - 1) .. (display and "\\]" or "\\)"))
        position = close + #delimiter
      end
    end
  end
  return table.concat(output)
end

-- Replace scalar, vector, and matrix markers with HTML input elements.
-- The third return value contains structural label tokens used by the browser
-- for localized component/cell feedback. Author-supplied field-labels still
-- take precedence.
----
-- Exercise text is Markdown-like plain text: HTML is shown as text (so a<b<c
-- in TeX stays intact), and outside math a small inline Markdown subset is
-- formatted: ***both***, **bold**, *italic*, `code`; \* and \` are literal; a
-- trailing backslash is a line break. Emphasis may contain math. The same
-- rules are in inlineMarkdown()/proseHtml() in math-exercise.js (parity test).
local MATH_SLOT = "\u{E030}"   -- stands for one math span while formatting

local function inlineMarkdown(s)
  local out, i, n = {}, 1, #s
  -- Closing delimiter for emphasis opened just before `from`: on the same
  -- line, not escaped, not after whitespace, not followed by another "*"
  -- (or, for "*", by a letter or digit). Linear in the line length.
  local function closing(delim, from)
    local first = s:sub(from, from)
    if first == "" or first:match("%s") then return nil end
    local newline = s:find("\n", from, true) or (n + 1)
    local j = from + 1
    while true do
      local k = s:find(delim, j, true)
      if not k or k >= newline then return nil end
      local nextChar = s:sub(k + #delim, k + #delim)
      local before = s:sub(k - 1, k - 1)
      if nextChar == "*" or before == "\\" or before:match("%s")
          or (delim == "*" and nextChar:match("[%w]")) then
        j = k + 1
      else
        return k
      end
    end
  end
  while i <= n do
    local c = s:sub(i, i)
    local nextChar = s:sub(i + 1, i + 1)
    local k
    if c == "\\" and (nextChar == "*" or nextChar == "`") then
      table.insert(out, nextChar); i = i + 2
    elseif c == "\\" and nextChar == "\n" then
      i = i + 1   -- Markdown hard line break: the newline already breaks the line
    elseif c == "`" and codeSpanEnd(s, i) then
      k = codeSpanEnd(s, i)
      table.insert(out, "<code>" .. s:sub(i + 1, k - 1) .. "</code>"); i = k + 1
    elseif s:sub(i, i + 2) == "***" and closing("***", i + 3) then
      k = closing("***", i + 3)
      table.insert(out, "<em><strong>" .. inlineMarkdown(s:sub(i + 3, k - 1)) .. "</strong></em>"); i = k + 3
    elseif c == "*" and nextChar == "*" then
      k = closing("**", i + 2)
      if k then table.insert(out, "<strong>" .. inlineMarkdown(s:sub(i + 2, k - 1)) .. "</strong>"); i = k + 2
      else table.insert(out, "**"); i = i + 2 end
    elseif c == "*" and not (i > 1 and s:sub(i - 1, i - 1):match("[%w]")) then
      k = closing("*", i + 1)
      if k then table.insert(out, "<em>" .. inlineMarkdown(s:sub(i + 1, k - 1)) .. "</em>"); i = k + 1
      else table.insert(out, c); i = i + 1 end
    else
      table.insert(out, c); i = i + 1
    end
  end
  return table.concat(out)
end

-- A math span as the renderer must see it, as mathSpan() in math-exercise.js:
-- a line break inside math becomes a space (the task's newlines become <br>
-- afterwards, which KaTeX's auto-render cannot match across), and a bare
-- \begin{..}..\end{..} gets delimiters of its own, inline for environments
-- KaTeX allows in inline math, display for the others.
local INLINE_ENVIRONMENTS = {
  matrix = true, pmatrix = true, bmatrix = true, Bmatrix = true, vmatrix = true, Vmatrix = true,
  smallmatrix = true, array = true, cases = true, aligned = true, gathered = true, split = true,
}
local function mathSpan(span, env)
  span = span:gsub("\r?\n", " ")
  if not env then return span end
  if INLINE_ENVIRONMENTS[(env:gsub("%*$", ""))] then return "\\(" .. span .. "\\)" end
  return "\\[" .. span .. "\\]"
end

-- Escapes a run of exercise text and formats inline Markdown outside math
-- (\( \), \[ \], \begin{..} \end{..} after normalizeTaskMathDelimiters) and
-- outside code spans. Each math span is a slot while formatting, so emphasis
-- may contain math.
local function proseHtml(text)
  local plain, maths, position = {}, {}, 1
  while position <= #text do
    local c = text:sub(position, position)
    local codeEnd = c == "`" and codeSpanEnd(text, position)
    local env = text:match("^\\begin{([^}]*)}", position)
    local closer = (text:sub(position, position + 1) == "\\(" and "\\)")
      or (text:sub(position, position + 1) == "\\[" and "\\]")
      or (env and ("\\end{" .. env .. "}"))
    if codeEnd then
      table.insert(plain, text:sub(position, codeEnd)); position = codeEnd + 1
    elseif closer then
      local close = text:find(closer, position + 2, true)
      local stop = close and (close + #closer - 1) or #text
      table.insert(maths, (attrEsc(mathSpan(text:sub(position, stop), env))))
      table.insert(plain, MATH_SLOT)
      position = stop + 1
    else
      table.insert(plain, c); position = position + 1
    end
  end
  local index = 0
  return (inlineMarkdown(attrEsc(table.concat(plain))):gsub(MATH_SLOT, function()
    index = index + 1
    return maths[index]
  end))
end

-- The accessible name of each fixed answer field, as nameFields() in
-- math-exercise.js: the author's field-labels, else the component or cell,
-- else "Answer" ("Answer field n" when there are several). A dynamic
-- matrix cell is named as ctm-libs names it (see dynamicMatrixCellHtml).
-- With several vectors or matrices, `answers` gives each field the number
-- of its answer (marker), which its name starts with: "Answer field 2,
-- Component 1", and "Answer field 3" for a scalar field after them.
local function nameFields(html, fieldIds, structuralLabels, fieldLabels, answers)
  for index, fid in ipairs(fieldIds) do
    local supplied, token = (fieldLabels or {})[index], structuralLabels[index] or ""
    local component = token:match("^v(%d+)$")
    local row, column = token:match("^m(%d+),(%d+)$")
    local number = answers and answers[index] or index
    local structural = component and uiT("vecComponent", component)
      or row and uiT("matCell", row, column)
    local name = supplied and supplied ~= "" and supplied
      or structural and answers and uiT("feedbackFieldNumbered", number) .. ", " .. structural
      or structural
      or #fieldIds == 1 and uiT("feedbackFieldSingle")
      or uiT("feedbackFieldNumbered", number)
    local unnamed = ' id="' .. fid .. '" aria-label=""'
    html = html:gsub((unnamed:gsub("%p", "%%%0")), function()
      return ' id="' .. fid .. '" aria-label="' .. attrEsc(name) .. '"'
    end, 1)
  end
  return html
end

-- With `blank`, every marker becomes "…" (an exercise shown as text, without
-- answer fields), or what the function `blank(head, content)` returns as HTML. With `isHtml` the text is a generated variant's question,
-- which Pandoc has already rendered: its prose stays as it is, as in
-- renderTaskText(..., questionIsHtml) in math-exercise.js.
local function processMarkers(text, exerciseId, vars, vecdir, mode, blank, isHtml, fieldLabels)
  if not isHtml then text = normalizeTaskMathDelimiters(text) end
  local count, fieldIds, structuralLabels = 0, {}, {}
  local dynamicNames, answers, answerCount, fixedStructures = {}, {}, 0, 0
  local output, position, prose = {}, 1, {}
  local function flush()
    if #prose > 0 then
      table.insert(output, isHtml and table.concat(prose) or proseHtml(table.concat(prose))); prose = {}
    end
  end

  while position <= #text do
    local rest = text:sub(position)
    local scalarHead = rest:match("^_+%[")
    local vectorHead, matrixHead, dynamicMatrixHead
    if not scalarHead and atWordBoundary(text, position) then
      vectorHead = rest:match("^vec%[")
      if not vectorHead then matrixHead = rest:match("^mat%[") end
      if not vectorHead and not matrixHead then dynamicMatrixHead = rest:match("^mat{") end
    end
    local head = scalarHead or vectorHead or matrixHead or dynamicMatrixHead
    local bracket = head and text:sub(position + #head - 1):match("^%b[]")
    local brace = dynamicMatrixHead and text:sub(position + #dynamicMatrixHead - 1):match("^%b{}")

    if (bracket or brace) and blank then
      if blank == true then table.insert(prose, "…")
      else flush(); table.insert(output, blank(head, (bracket or brace):sub(2, -2))) end
      position = position + #head - 1 + #(bracket or brace)
    elseif bracket or brace then
      local balanced = bracket or brace
      -- Inside an answer marker an escaped dollar is a plain dollar.
      local content = balanced:sub(2, -2):gsub(LITERAL_DOLLAR, "$")
      local html, ids, labels
      if scalarHead then
        count = count + 1
        local fid = exerciseId .. "-f" .. count
        html, ids, labels = scalarFieldHtml(fid, content, vars, #scalarHead - 1), { fid }, { "" }
      elseif vectorHead then
        html, ids, labels, count = buildVector(exerciseId, count, content, vars, vecdir)
      elseif matrixHead then
        html, ids, labels, count = buildMatrix(exerciseId, count, content, vars)
      else
        local dynamicSpec = parseDynamicMatrixSpec(content)
        if dynamicNames[dynamicSpec.name] then
          fail("math-exercise: duplicate dynamic matrix name " .. dynamicSpec.name)
        end
        dynamicNames[dynamicSpec.name] = true
        html, ids, labels = buildDynamicMatrix(exerciseId, content, vars, mode)
      end
      flush()
      answerCount = answerCount + 1
      if vectorHead or matrixHead then fixedStructures = fixedStructures + 1 end
      for _ in ipairs(ids) do table.insert(answers, answerCount) end
      for _, fid in ipairs(ids) do table.insert(fieldIds, fid) end
      for _, label in ipairs(labels) do table.insert(structuralLabels, label) end
      table.insert(output, html)
      position = position + #head - 1 + #balanced
    else
      table.insert(prose, text:sub(position, position))
      position = position + 1
    end
  end
  flush()

  local html = nameFields(table.concat(output), fieldIds, structuralLabels, fieldLabels,
    fixedStructures > 1 and answers or nil)
  html = html:gsub(LITERAL_DOLLAR, LITERAL_DOLLAR_HTML)
  -- "{{" before markup would start a Quarto shortcode and swallow the rest.
  html = html:gsub("{{<", "{&#123;<")
  return html, fieldIds, structuralLabels
end

----
-- Split text into pool tasks on lines that contain only ---
----
local function splitTasks(text)
  local tasks   = {}
  local current = {}
  for line in (text .. "\n"):gmatch("([^\r\n]*)\n") do
    if line:match("^%s*---%s*$") then
      local t = table.concat(current, "\n"):match("^%s*(.-)%s*$")
      if t ~= "" then table.insert(tasks, t) end
      current = {}
    else
      table.insert(current, line)
    end
  end
  local t = table.concat(current, "\n"):match("^%s*(.-)%s*$")
  if t ~= "" then table.insert(tasks, t) end
  return tasks
end

----
-- Shared controls HTML (same for single and pool mode)
----
local function controlsHtml(noLegend)
  local withFeedback = feedbackForExercises
  return table.concat({
    '<div class="math-exercise-controls">',
    '  <button type="button" class="btn btn-primary math-check-btn">&#10003;&nbsp;' .. uiT("checkButton") .. '</button>',
    '  <button type="button" class="btn btn-light math-legend-btn"' .. (noLegend and ' hidden' or '') .. '>&#9432;&nbsp;' .. uiT("legendButton") .. '</button>',
    withFeedback and '  <div class="btn-group">' or '',
    withFeedback and ('    <button type="button" class="btn btn-light math-feedback-btn">&#128172;&nbsp;' .. uiT("feedbackButton") .. '</button>') or '',
    withFeedback and ('    <button type="button" class="btn btn-light math-reconfig-btn" title="' .. attrEsc(uiT("reconfigTitle")) .. '">&#9881;</button>') or '',
    withFeedback and '  </div>' or '',
    '</div>',
  }, "\n")
end

----
-- AI-feedback context mode for this exercise.
--   "none"     – #| context: none
--   "explicit" – #| context: id1, id2, ...  (resolved client-side, see JS)
--   "auto"     – no #| context: option, falls back to the auto section text
----

----
-- Exercise cell builder (called from the document-order block walk below so
-- it can read the auto-collected section context).
----
-- A storage revision follows deployed content and checker inputs, not the
-- page's exercise order or a whole generator-definition fingerprint. Sort
-- nested map keys so equivalent generated data hashes the same on every build.
local function storageContent(value)
  if type(value) ~= "table" then return quarto.json.encode(value) end
  local keys, parts = {}, {}
  for key in pairs(value) do keys[#keys + 1] = key end
  table.sort(keys, function(a, b)
    return type(a) .. ":" .. tostring(a) < type(b) .. ":" .. tostring(b)
  end)
  for _, key in ipairs(keys) do
    parts[#parts + 1] = "[" .. quarto.json.encode(type(key) .. ":" .. tostring(key))
      .. "," .. storageContent(value[key]) .. "]"
  end
  return "[" .. table.concat(parts, ",") .. "]"
end

-- An exercise block is written ```{.math-exercise} (the dot form, which every Quarto reads as a block for filters) or ```{math-exercise}
-- (the form of older pages, whose class Quarto keeps with its braces). Both mean the same; nothing else of the block differs.
local function isExerciseBlock(b)
  return b.classes:includes("math-exercise") or b.classes:includes("{math-exercise}")
end

-- ctm.settings reads the settings for web pages only. For the other formats its reader is run here: in the metadata, a page that sets one key of a
-- section has lost the project's other keys.
local printSettings
local function printSetting(meta, section, key)
  if not printSettings then
    printSettings = {}
    local sections = {'math-exercise', 'ctm-assessment'}
    local function plain(value)
      local kind = pandoc.utils.type(value)
      if kind ~= 'table' and kind ~= 'List' then return kind == 'boolean' and value or pandoc.utils.stringify(value) end
      local out = {}
      for name, item in pairs(value) do out[name] = plain(item) end
      return out
    end
    local own = {}
    for _, name in ipairs(sections) do if meta[name] ~= nil then own[name] = plain(meta[name]) end end
    if next(own) then
      local cli = quarto.config and quarto.config.cli_path and quarto.config.cli_path() or 'quarto'
      -- On stdin, as ctm-libs does it: other users can see a command line.
      local read, output = pcall(pandoc.pipe, cli, {'run', ctm.path('read-settings.ts')}, quarto.json.encode({projectDirectory = quarto.project.directory,
        inputFile = quarto.doc.input_file, profiles = quarto.project.profile, sections = sections, documentMeta = own, assetsMeta = {}}))
      if not read then fail('the settings reader failed: ' .. tostring(output)) end
      local result = quarto.json.decode((output:gsub('%s+$', '')))
      printSettings = result.settings or {}
      -- `strict: true` turns every warning into a stop, in these formats as on a web page.
      local strict = printSettings['ctm-assessment'] and printSettings['ctm-assessment'].strict
      if strict and tostring(strict.value) == 'true' then ctm.settings.enableStrict() end
      for _, warning in ipairs(result.warnings or {}) do quarto.log.warning(warning) end
      if result.errors and #result.errors > 0 then fail(table.concat(result.errors, '\n')) end
    end
  end
  local entry = printSettings[section] and printSettings[section][key]
  return entry and entry.value ~= nil and tostring(entry.value) or nil
end

-- PDF, Word, EPUB and other formats: the question with room to write. The options, the answers and the checker stay out.
-- The page's own reader (processMarkers) reads the text, so both show the same words and formulas.
local function printExercise(el, meta)
  local native = dofile(quarto.utils.resolve_path('native-variants.lua'))
  local opts, question = parseOptions(el.text, native)
  local notice
  -- The warnings about misspelt settings and options, as on a web page.
  printSetting(meta, 'ctm-assessment', 'strict')
  local unnamed = "an exercise without a label"
  warnUnknownOptions(opts, unnamed)
  if opts['variables'] then
    opts, question = native.parseSource(el.text)
    local own = printSetting(meta, 'math-exercise', 'lang') or printSetting(meta, 'ctm-assessment', 'lang')
    local language = own and ctm.locale.language('math-exercise', own) or ctm.locale.resolve('math-exercise')
    local approval = printSetting(meta, 'ctm-assessment', 'variants.approval')
    local built, generated = pcall(native.generate, el.text, question, opts, ctm, language, approval)
    if not built then
      fail(tostring(generated) .. (meta.book and '\nIn a book, set `ctm-assessment: {variants: {approval: ...}}` in _quarto.yml: PDF, Word and EPUB files do not read it from a chapter.' or ''))
    end
    question = generated.variants[1].question
    if generated.renderMode == 'review' or generated.unapproved then
      notice = ctm.locale.text('math-exercise', generated.renderMode == 'review' and 'variantReview' or 'variantUnapproved', language)
    end
  elseif opts['pool'] == 'true' then
    question = splitTasks(question)[1] or ''
  end
  -- An option that parseOptions could not read (a YAML list, a checker with an empty line) can hold the answer.
  local kept, dropped = {}, false
  for text in (question .. "\n"):gmatch("([^\n]*)\n") do
    if text:match("^%s*#|") then dropped = true else kept[#kept + 1] = text end
  end
  if dropped then
    question = table.concat(kept, "\n")
    quarto.log.warning("math-exercise: " .. (opts['label'] or unnamed) .. ": a line that starts with `#|` is not an option and is not printed.")
  end

  local function line(length) return pandoc.Str(("_"):rep(length)) end
  -- In two parts, so that it wraps in a narrow column.
  local function writingLine() return pandoc.Para({line(25), pandoc.Space(), line(25)}) end
  local function matrix(rows, columns)
    -- LaTeX's bmatrix has at most 10 columns.
    local wide = columns > 10
    local row = ((wide and "\\underline{\\quad} & " or "\\underline{\\quad\\quad\\quad} & ")):rep(columns):sub(1, -4)
    local open, close = "\\begin{bmatrix} ", " \\end{bmatrix}"
    if wide then open, close = "\\left[\\begin{array}{" .. ("c"):rep(columns) .. "} ", " \\end{array}\\right]" end
    return pandoc.Math("InlineMath", open .. row .. (" \\\\[1ex] " .. row):rep(rows - 1) .. close)
  end
  local starts = opts['initial-values'] and quarto.json.decode(opts['initial-values']) or {}
  local blanks, fields = {}, 0
  local function blank(head, content)
    local room, count, width = nil, 1, nil
    if head:match("^_") then
      -- One line for a short answer, and three that can wrap for a long one.
      room = #head > 3 and {line(25), pandoc.Space(), line(25), pandoc.Space(), line(25)} or {line(#head == 3 and 20 or 10)}
    elseif head == "mat{" then
      -- Its size can be part of the answer, so only a starting matrix shows it.
      local spec = parseDynamicMatrixSpec(content)
      room, count, width = {line(20)}, spec.rows.initial * spec.cols.initial, spec.cols.initial
    else
      local rows = head == "mat[" and splitTop(content, ";") or {content}
      local columns = #splitTop(rows[1], ",")
      count, width = #rows * columns, columns
      if head == "vec[" and opts['vecdir'] ~= "row" then room, width = {matrix(columns, 1)}, nil else room = {matrix(#rows, columns)} end
    end
    local given, any = {}, false
    for index = 1, count do
      local start = starts[fields + index] or ""
      any = any or start ~= ""
      given[index] = (start ~= "" and start or "…") .. (index == count and "" or width and index % width == 0 and "; " or ", ")
    end
    if any then room = {pandoc.Code(table.concat(given)), pandoc.Space(), table.unpack(room)} end
    fields = fields + count
    blanks[#blanks + 1] = room
    return '<span class="math-blank">' .. #blanks .. '</span>'
  end
  local function read(text)
    text = trimmed(text)
    if not text or text == "" then return pandoc.Blocks({}) end
    local html = processMarkers(text, "", "", "", "", blank)
      :gsub('(">%d+</span>)(<span class="math%-blank)', "%1 %2"):gsub("\n%s*\n", "</p><p>"):gsub("\n", "<br>")
    return pandoc.read("<p>" .. html .. "</p>", "html+tex_math_single_backslash").blocks:walk({
      Span = function(span)
        if span.classes:includes("math-blank") then return blanks[tonumber(pandoc.utils.stringify(span))] end
        return span.content
      end,
      Inlines = function(inlines)
        -- A formula on its own line already breaks the line.
        local function display(inline) return inline and inline.t == "Math" and inline.mathtype == "DisplayMath" end
        local out = pandoc.Inlines({})
        for index, inline in ipairs(inlines) do
          local broken = inline.t == "LineBreak" and (display(inlines[index - 1]) or display(inlines[index + 1]))
          out:insert(broken and pandoc.SoftBreak() or inline)
        end
        return out
      end,
    })
  end
  local function inlines(text) return pandoc.utils.blocks_to_inlines(read(text)) end

  local out = pandoc.Blocks({})
  if notice then out:insert(pandoc.Para({pandoc.Strong({pandoc.Str(notice)})})) end
  if opts['caption'] then out:insert(pandoc.Para({pandoc.Strong(inlines(opts['caption']))})) end
  local function withInputs(module, cell, printed)
    if not module.present(question) then return false end
    local text, specs = module.extract(question, cell)
    if #specs == 0 then return false end
    for before, index in (text .. module.MARK_OPEN .. "0" .. module.MARK_CLOSE):gmatch("(.-)" .. module.MARK_OPEN .. "(%d+)" .. module.MARK_CLOSE) do
      out:extend(read(before))
      if index ~= "0" then printed(specs[tonumber(index)]) end
    end
    return true
  end
  local parsons, equiv = dofile(quarto.utils.resolve_path('parsons.lua')), dofile(quarto.utils.resolve_path('equiv.lua'))
  local cell = {answer = opts['answer'], depends = opts['depends'], compare = opts['compare']}
  local done = withInputs(parsons, cell, function(spec)
    local numbered = not spec.columns and not spec.clone
    local items = {}
    for _, item in ipairs(spec.items) do
      local content = inlines(item.text)
      if numbered then content = pandoc.Inlines({line(4), pandoc.Space()}) .. content end
      items[#items + 1] = {pandoc.Plain(content)}
    end
    local function heading(text) if text then out:insert(pandoc.Para({pandoc.Strong(inlines(text))})) end end
    if numbered then heading(spec.headers and spec.headers[1]) end
    heading(spec["available-header"])
    out:insert(pandoc.BulletList(items))
    if spec.columns then
      -- An empty table: a matching has its rows, a grouping one for each item.
      local first = spec.index and 1 or 0
      local headers, aligns, widths, rows = {}, {}, {}, {}
      if spec.index then headers[1] = read(spec.index[1]) end
      for column = 1, spec.columns do headers[first + column] = read(spec.headers and spec.headers[column] or tostring(column)) end
      for column = 1, first + spec.columns do aligns[column], widths[column] = "AlignDefault", 1 / (first + spec.columns) end
      for row = 1, spec.rows or #spec.items do
        rows[row] = {}
        if spec.index then rows[row][1] = read(spec.index[row + 1]) end
        for column = 1, spec.columns do rows[row][first + column] = {pandoc.Plain({line(first + spec.columns > 5 and 4 or 10)})} end
      end
      out:insert(pandoc.utils.from_simple_table(pandoc.SimpleTable({}, aligns, widths, headers, rows)))
    elseif spec.clone then
      heading(spec.headers and spec.headers[1])
      out:insert(writingLine())
    end
  end) or withInputs(equiv, cell, function(spec)
    for _, given in ipairs(spec.initial) do out:insert(pandoc.Para({pandoc.Code(given)})) end
    for _ = 1, 4 do out:insert(writingLine()) end
  end)
  if not done then out:extend(read(question)) end
  if quarto.doc.is_format("latex") then
    -- The web page's formulas may be bare environments. In LaTeX most of them are no part of a formula.
    local own = {align = true, alignat = true, flalign = true, gather = true, multline = true, equation = true, eqnarray = true}
    out = out:walk({Math = function(math)
      if own[math.text:match("^%s*\\begin{(%a+)%*?}") or ""] then return pandoc.RawInline("latex", trimmed(math.text)) end
      math.text = math.text:gsub("{split}", "{aligned}")
      return math
    end})
  end
  if quarto.doc.is_format("pptx") then return out end   -- Pandoc loses a table in a Div on a slide.
  -- Quarto reads a Div with one of these ids as a theorem or a listing, and stops.
  local function anchored(blocks, id)
    if (" thm lem cor prp cnj def exm exr lst "):find(" " .. (id:match("^(%a+)%-") or "?") .. " ", 1, true) then id = "" end
    return pandoc.Div(blocks, pandoc.Attr(id))
  end
  -- The id that the question has on the web page. In LaTeX the inner Div also keeps the paragraphs apart in a layout cell.
  if opts['label'] or quarto.doc.is_format("latex") then out = pandoc.Blocks({anchored(out, opts['label'] and opts['label'] .. "-question" or "")}) end
  return anchored(out, el.identifier)
end

-- An opening line with more than the older form allows, such as ```{math-exercise #first}, is no exercise for Quarto: the block would be shown with
-- its answers. Quarto reads some of these as a code block with that text as its class, others as inline code.
local function stopOnOpening(opening)
  if opening ~= "{math-exercise}" and opening:match("^{%s*%.?math%-exercise%f[^%w%-]") then
    fail("math-exercise: the opening line `" .. opening .. "` is not an exercise, and the block would be shown with its answers. "
      .. "Write `{.math-exercise}`; an id, other classes and attributes go after it: `{.math-exercise #my-id .my-class key=\"value\"}`.")
  end
end
local checkOpenings = {
  CodeBlock = function(b) for _, class in ipairs(b.classes) do stopOnOpening(class) end end,
  Code = function(code)
    if code.text:match("^{[^}]*}.*[%[|]") then stopOnOpening(code.text:match("^{[^}]*}")) end
  end,
}

local function buildExercise(el, state)
  ensureSetup()
  exerciseCount = exerciseCount + 1
  local eid = "math-exercise-" .. exerciseCount

  local native = dofile(quarto.utils.resolve_path('native-variants.lua'))
  local opts, questionText = parseOptions(el.text, native)
  if opts['variables'] then opts, questionText = native.parseSource(el.text) end
  warnUnknownOptions(opts, eid)
  warnIgnoredOptions(opts, eid)
  if opts['parameters'] then
    fail('math-exercise: legacy parameters syntax was removed; use variables and review the generated candidates.')
  end

  -- Drag-and-drop inputs (docs/parsons.md): fenced `.parsons` divs with a list of items. Their text is taken out of the
  -- question here and put back as hosts for ctm-libs' widget after the markers are processed.
  local parsons = dofile(quarto.utils.resolve_path('parsons.lua'))
  local parsonsSpecs = {}
  if parsons.present(questionText) then
    -- Only a text that has a parsons div is refused with variables or a pool: one that merely mentions `.parsons` is an ordinary exercise.
    local extracted, found = parsons.extract(questionText, {answer = opts['answer'], depends = opts['depends'], compare = opts['compare']})
    if #found > 0 then
      if opts['variables'] or opts['pool'] == 'true' then fail('math-exercise: a parsons input does not combine with variables or a pool') end
      questionText, parsonsSpecs = extracted, found
    end
    if #parsonsSpecs > 0 then
      local mode = opts['mode'] or 'parsons'
      if mode ~= 'parsons' and mode ~= 'custom' then fail('math-exercise: an exercise with a parsons input has mode parsons or custom, not ' .. mode) end
      opts['mode'] = mode
      for _, spec in ipairs(parsonsSpecs) do
        if mode == 'parsons' and (not spec.answer or not spec.answer:match('%S')) and not spec.depends:match('%S') then
          fail('math-exercise: the parsons input ' .. spec.name .. ' needs an answer: (#| answer: [a, b, c], or answer="..." on the div) or depends:')
        end
      end
      local forPython = {}
      for _, spec in ipairs(parsonsSpecs) do
        local keys = {}
        for _, item in ipairs(spec.items) do keys[#keys + 1] = item.key end
        forPython[#forPython + 1] = {name = spec.name, keys = keys, columns = spec.columns, rows = spec.rows, headers = spec.headers, clone = spec.clone,
          answer = spec.answer or '', depends = spec.depends, compare = spec.compare, partial = opts['partial-credit'] == 'true'}
      end
      opts['parsons'] = quarto.json.encode(forPython)
      if not ctm.parsons or type(ctm.parsons.use) ~= "function" then
        ctm.fail("math-exercise needs the shared drag-and-drop input. Update CTM Assessment: " .. INSTALL)
      end
      ctm.parsons.use()
    end
  end

  -- Equivalence reasoning inputs (docs/equiv.md): a fenced `.equiv` div, the model answer in the cell's `answer:`. The page grades with
  -- STACK's own equivalence tests in the Maxima runtime of ctm-stack, which only a page with such a cell loads.
  local equiv = dofile(quarto.utils.resolve_path('equiv.lua'))
  local equivSpecs, equivPackage = {}, nil
  if equiv.present(questionText) then
    local extracted, found = equiv.extract(questionText, {answer = opts['answer']})
    if #found > 0 then
      if #parsonsSpecs > 0 then fail('math-exercise: an equiv input does not combine with a parsons input in one exercise') end
      if #found > 1 then fail('math-exercise: an exercise has one equiv input (the model answer is the one answer: of the cell)') end
      for _, key in ipairs({'variables', 'checker', 'tests', 'givens', 'parsons', 'depends', 'compare', 'forbid-calls', 'reject', 'form', 'tolerance', 'decplaces', 'sigfigs', 'vars', 'check-domain', 'decimals'}) do
        if opts[key] ~= nil then fail('math-exercise: an equiv input does not combine with the option ' .. key .. ':') end
      end
      if opts['pool'] == 'true' then fail('math-exercise: an equiv input does not combine with a pool') end
      if opts['partial-credit'] == 'true' then fail('math-exercise: an equiv input does not combine with partial-credit') end
      local mode = opts['mode'] or 'equiv'
      if mode ~= 'equiv' then fail('math-exercise: an exercise with an equiv input has mode equiv, not ' .. mode) end
      opts['mode'] = mode
      questionText, equivSpecs = extracted, found
      if not ctm.equiv or type(ctm.equiv.use) ~= "function" then
        ctm.fail("math-exercise needs the shared equivalence reasoning input. Update CTM Assessment: " .. INSTALL)
      end
      -- The STACK admission of ctm-checkers (the lines are read by the same code as on a STACK card) and ctm-stack's runtime files. The page script
      -- of the admission is registered here and not with ctm.checkers.use('stack'), which stops a build with local assets: it refuses the STACK
      -- questions that need an online Maxima or SymPy, and this cell grades in the runtime that the page itself serves.
      local checkersFolder, checkersManifest = ctm.checkers.folder(), ctm.checkers.manifest()
      local part = type(checkersManifest.parts) == "table" and checkersManifest.parts.stack or nil
      if not checkersFolder or type(part) ~= "table" or type(part.script) ~= "string" then
        ctm.fail("an equiv input needs the STACK admission of ctm-checkers 0.2 or later. Update CTM Assessment: " .. INSTALL)
      end
      ctm.deps.html({name = "ctm-checkers", version = tostring(checkersManifest.dependency or checkersManifest.version),
        scripts = {pandoc.path.join({checkersFolder, checkersManifest.script})}})
      ctm.deps.html({name = "ctm-checkers-stack", version = tostring(part.dependency or checkersManifest.version),
        scripts = {pandoc.path.join({checkersFolder, part.script})}})
      ctm.equiv.use()
      local stackFolder = ctm.deps.folder('ctm-stack')
      if not stackFolder then
        ctm.fail("an equiv input needs ctm-stack, which holds the Maxima runtime. Install CTM Assessment: " .. INSTALL)
      end
      local register = dofile(pandoc.path.join({stackFolder, 'native', 'equiv-assets.lua'}))
      local python = dofile(quarto.utils.resolve_path('python-command.lua')).choose()
      local equivRuntime
      equivPackage, equivRuntime = register({folder = stackFolder, project = quarto.project.directory or pandoc.path.directory(quarto.doc.input_file),
        version = tostring(ctm.version), python = python})
      -- The model answer and the lines filled in beforehand are read by the admission that the learner's lines are read by, here, at build time:
      -- a model answer that no learner could write stops the build with the line and the message (equiv-admit.mjs, run with node).
      local cells = {}
      for _, spec in ipairs(equivSpecs) do
        cells[#cells + 1] = {name = spec.name, options = spec.options, answer = spec.answer, initial = spec.initial}
      end
      local node = os.getenv('MATH_EXERCISE_NODE') or os.getenv('CTM_STACK_NODE') or 'node'
      local checked, reply = pcall(pandoc.pipe, node, {quarto.utils.resolve_path('equiv-admit.mjs')},
        quarto.json.encode({bundle = pandoc.path.join({checkersFolder, part.script}), cells = cells}))
      local verdict = checked and pcall(quarto.json.decode, reply) and quarto.json.decode(reply) or nil
      if type(verdict) ~= 'table' then
        -- node reads the model answer (admission, STACK's validation, the grade against itself): without it the page could carry a model answer that nobody can answer
        fail('math-exercise: node could not run, so the model answer of ' .. (opts['label'] or eid) .. ' could not be checked at build time. An equivalence reasoning cell ' ..
          'needs node 20 or later when the page is built (install node from https://nodejs.org, or set MATH_EXERCISE_NODE to it)')
      elseif type(verdict.problems) == 'table' and #verdict.problems > 0 then
        local lines = {}
        for _, problem in ipairs(verdict.problems) do
          lines[#lines + 1] = 'equiv ' .. problem.name .. ', ' .. problem.what .. (problem.line > 0 and (', line ' .. problem.line) or '') ..
            (problem.text ~= '' and (' `' .. problem.text .. '`') or '') .. ': ' .. problem.message
        end
        fail('math-exercise: the lines that the author wrote are not valid input of an equivalence reasoning cell: ' .. table.concat(lines, '; ') .. ' (blank lines are not counted in the numbering)')
      end
      -- The model answer is also read by STACK's validation and graded against itself, in the Maxima runtime of ctm-stack: done once, with every cell of the page, at the end.
      local checker = pandoc.path.join({stackFolder, 'native', 'equiv-build-check.mjs'})
      if not equivRuntime or not io.open(checker, 'r') then
        fail('math-exercise: this ctm-stack cannot check the model answer of an equivalence reasoning cell at build time (native/equiv-build-check.mjs). Update CTM Assessment: ' .. INSTALL)
      end
      equivPending.node, equivPending.script, equivPending.runtime = node, checker, equivRuntime
      equivPending.bundle = pandoc.path.join({checkersFolder, part.script})
      for _, spec in ipairs(equivSpecs) do
        equivPending.cells[#equivPending.cells + 1] = {name = spec.name, label = opts['label'] or eid, options = spec.options, answer = spec.answer}
      end
    end
  end

  -- The options of API level 1.2 of ctm-checkers: an older ctm-checkers would ignore them and grade as before. The check comes first, so
  -- that the clear message is the first one (the tests and the variants below would otherwise fail with a confusing one).
  do
    local _, usedKinds = parseVars(opts['vars'] or '', 'math-exercise: ' .. (opts['label'] or eid))
    if opts["forbid-calls"] then
      ctm.checkers.require("math-exercise", "1.3")
    elseif usedKinds ~= '' or trimmed(opts['check-domain']) == 'true' or trimmed(opts['decimals']) == 'exact' then
      ctm.checkers.require("math-exercise", "1.2")
    end
  end

  -- Tests opt into native build-time checking. They are never sent to the
  -- learner runtime; exercises without tests need no native Python. The
  -- script runs them in ctm-checkers (its wheel on PYTHONPATH).
  if not opts["variables"] and opts["tests"] and opts["tests"]:match("%S") then
    local script = quarto.utils.resolve_path("question-tests.py")
    local python = dofile(quarto.utils.resolve_path('python-command.lua'))
    opts["tests-base"] = quarto.project.directory or pandoc.path.directory(quarto.doc.input_file)
    opts["question"] = questionText
    local ok, result = python.run(ctm.checkers.environment(), script, opts)
    if not ok then
      io.stderr:write("math-exercise: author tests failed for " .. (opts["label"] or eid) .. "\n" .. tostring(result) .. "\n")
      io.stderr:flush()
      os.exit(1)
    end
  end

  local variants = opts['variables'] and native.generate(el.text, questionText, opts, ctm, lang) or nil
  if variants then opts = variants.options; opts["pool"] = "true" end

  local caption   = opts["caption"]   or nil
  local label     = opts["label"]     or eid
  local questionId = label .. '-question'
  assert(not questionId:find('%s'), 'math-exercise: question label must not contain whitespace: ' .. label)
  state.questionIds = state.questionIds or {}
  assert(not state.questionIds[questionId], 'math-exercise: duplicate question id: ' .. questionId)
  state.questionIds[questionId] = true
  local questionAttr = ' id="' .. attrEsc(questionId) .. '" class="math-exercise-question ai-feedback-context"'
  local varsText = opts["vars"] or ""
  local vars, varKinds = parseVars(varsText, 'math-exercise: ' .. (opts['label'] or eid))
  local checkDomain = (opts["check-domain"] == "true")
  local decimals  = opts["decimals"]  or "close"
  local mode      = opts["mode"]      or "equivalent"
  local reject    = opts["reject"]    or ""
  local tolerance = opts["tolerance"] or ""
  local decplaces = opts["decplaces"] or ""
  local sigfigs   = opts["sigfigs"]   or ""
  local form      = opts["form"]      or ""
  local checker   = opts["checker"]   or ""
  local packages  = splitCsv(opts["packages"] or "")
  dofile(quarto.utils.resolve_path("author-imports.lua"))(ctm, checker, packages, label, variants, mode)
  local response  = opts["response"]  or ""
  local diagramRefs = {}
  for ref in ((response .. "," .. (opts["context"] or "") .. "," .. (opts["feedback-context"] or "")):gmatch("jsxgraph:([^,%s\"']+)")) do
    table.insert(diagramRefs, ref)
  end
  if #diagramRefs > 0 then
    state.jsxgraphRefs = state.jsxgraphRefs or {}
    for _, ref in ipairs(diagramRefs) do table.insert(state.jsxgraphRefs, {ref = ref, label = opts["label"] or eid}) end
  end
  local embedResponse = (opts["embed-response"] == "true")
  local partialCredit = (opts["partial-credit"] == "true")
  local formCredit = opts["form-credit"] or "0.5"
  local fieldLabels = splitCsv(opts["field-labels"] or "")
  local initialValues = {}
  if opts["initial-values"] then
    local ok, values = pcall(quarto.json.decode, opts["initial-values"])
    if not ok or type(values) ~= "table" or not opts["initial-values"]:match("^%s*%[") then
      fail("math-exercise: initial-values must be a JSON array of strings")
    end
    for key, value in pairs(values) do
      if type(key) ~= "number" or type(value) ~= "string" then
        fail("math-exercise: initial-values must be a JSON array of strings")
      end
    end
    initialValues = values
  end
  local isPool    = (opts["pool"]     == "true")
  if isPool then
    assert(ctm.variants and ctm.variants.use, 'math-exercise pools need the shared variant chooser. Update CTM Assessment.')
    ctm.variants.use()
  end
  local boards = splitCsv(opts['boards'] or '')
  if #boards > 0 then
    assert(isPool, 'math-exercise: boards requires generated variants or a handwritten pool.')
    local seen = {}
    for _, id in ipairs(boards) do
      assert(not id:find('%s') and not seen[id], 'math-exercise: boards must name distinct iframe IDs without whitespace.')
      seen[id] = true
    end
    ensureVariantBoards()
  end
  local vecdir    = opts["vecdir"] == "row" and "row" or "col"

  -- An exercise without a static check (custom mode without a checker) is
  -- assessed by AI feedback only. In a build without AI feedback ctm-libs
  -- decides (ai-feedback: without-ai): the question shown as text, or left
  -- out; with without-ai unset it names the exercise in the error that stops
  -- the build. An older ctm-libs has no ctm.policy.withoutAI: the exercise is
  -- rendered as before.
  local withoutAI = ctm.policy and ctm.policy.withoutAI
  if withoutAI and feedbackWanted and mode == "custom" and not checker:match("%S") then
    local decision = withoutAI({component = "math-exercise", kind = "math-exercise in custom mode without a checker",
      name = opts["label"], text = questionText, lang = lang})
    if decision and decision.action == "drop" then return {} end
    if decision then
      -- The question (a pool's first task, a generated exercise's first
      -- variant) without answer fields and controls, then ctm-libs' note.
      local question = variants and variants.variants[1].question or (isPool and splitTasks(questionText)[1]) or questionText
      local body = processMarkers(question, eid, vars, vecdir, mode, true, variants ~= nil and not variants.native):gsub("\n", "<br>\n")
      local html = (caption and ('<div class="math-exercise-caption">' .. caption .. '</div>\n') or '')
        .. '<div' .. questionAttr .. '>' .. body .. '</div>'
      return pandoc.Div({pandoc.RawBlock("html", html), decision.note}, pandoc.Attr(eid, {"math-exercise-text"}))
    end
  end

  local captionHtml = ""
  if caption then
    captionHtml = '<div class="math-exercise-caption math-exercise-toggle" data-math-exercise-source="'
               .. attrEsc(caption) .. '" role="button" tabindex="0" aria-expanded="false">'
               .. '<span class="math-chevron" aria-hidden="true"></span>'
               .. caption .. '</div>\n'
  end

  -- AI feedback's learning context: mode and explicit references (stand-ins
  -- when the exercises have no feedback), and the prose of the exercise's
  -- section that ctm-libs' feedback preparation recorded. The prose is taken
  -- from ctm-libs also when this component's feedback is off: where the page
  -- was prepared (the package always prepares it) it stays in the page, as before.
  local fc = feedback.context(el, opts)
  local sectionText = ctm.feedback.context(el, opts).text

  local similar = feedbackForExercises and ctm.settings.bool("ai-feedback", "similar", {default = false})
  if opts["similar"] ~= nil then
    if opts["similar"] ~= "true" and opts["similar"] ~= "false" then ctm.fail("math-exercise: similar must be true or false") end
    similar = feedbackForExercises and opts["similar"] == "true"
  end
  local generationPolicy = {exercise = label, name = ""}
  if feedbackForExercises then generationPolicy = ctm.feedback.selection(el, opts, "generation-policy") end
  -- Variables of the authored checker that generated problems may change
  -- (`#| similar-data: h, x0`); their values are bound in ctm-checkers.
  local similarData = {}
  -- Exact data for the authored checker without variants (#| givens:), one
  -- `name = expression` per line; ctm-checkers parses and checks them.
  local givens = opts["givens"] or ""
  local givenNames = {}
  if givens:match("%S") then
    if mode ~= "custom" or not opts["checker"] then fail('math-exercise: givens need mode: custom with a checker') end
    if opts["variables"] then fail('math-exercise: use either givens or variables, not both') end
    for line in givens:gmatch("[^\n]+") do
      local name = line:match("^%s*([A-Za-z][A-Za-z0-9_]*)%s*=")
      if line:match("%S") and not name then fail('math-exercise: givens: write one "name = expression" per line: ' .. line) end
      if name then givenNames[name] = true end
    end
  end
  if opts["similar-data"] then
    if mode ~= "custom" or not opts["checker"] then fail('math-exercise: similar-data needs mode: custom with a checker and givens or variables') end
    for name in opts["similar-data"]:gmatch("[^,%s]+") do
      if not name:match("^[A-Za-z][A-Za-z0-9_]*$") or name:find("__", 1, true) or #name > 32 then
        fail('math-exercise: similar-data: invalid variable name ' .. name)
      end
      for _, seen in ipairs(similarData) do
        if seen == name then fail('math-exercise: similar-data lists ' .. name .. ' twice') end
      end
      if givens:match("%S") and not givenNames[name] then fail('math-exercise: similar-data: ' .. name .. ' is not one of the givens') end
      similarData[#similarData + 1] = name
    end
    if #similarData == 0 or #similarData > 8 then fail('math-exercise: similar-data lists one to eight variables') end
  end
  -- Base data attributes shared by both modes
  local attrs = ' data-similar="' .. tostring(similar) .. '"'
             .. ' data-similar-guidance="' .. attrEsc(quarto.json.encode(similar and {harder = opts.harder or "", easier = opts.simpler or "", same = opts.same or ""} or {})) .. '"'
             .. ' data-generation-policy="' .. attrEsc(quarto.json.encode(similar and generationPolicy or {})) .. '"'
             .. ' data-similar-data="' .. attrEsc(similar and table.concat(similarData, ",") or "") .. '"'
             .. ' id="'             .. eid                .. '"'
             .. ' data-label="'     .. attrEsc(label)     .. '"'
             .. ' data-mode="'      .. attrEsc(mode)      .. '"'
             .. (opts["forbid-calls"] and ' data-forbid-calls="' .. attrEsc(opts["forbid-calls"]) .. '"' or "")
             .. ' data-reject="'    .. attrEsc(reject)    .. '"'
             .. ' data-vars="'      .. attrEsc(vars)      .. '"'
             .. (varKinds ~= "" and (' data-var-kinds="' .. attrEsc(varKinds) .. '"') or "")
             .. (checkDomain and ' data-check-domain="true"' or "")
             .. (decimals == "exact" and ' data-decimals="exact"' or "")
             .. ' data-tolerance="' .. attrEsc(tolerance) .. '"'
             .. ' data-decplaces="' .. attrEsc(decplaces) .. '"'
             .. ' data-sigfigs="'   .. attrEsc(sigfigs)   .. '"'
             .. ' data-form="'      .. attrEsc(form)      .. '"'
             .. ' data-checker="'   .. jsonStrAttr(checker) .. '"'
             .. ' data-givens="'    .. jsonStrAttr(givens) .. '"'
             .. ' data-packages="'  .. jsonArrAttr(packages) .. '"'
             .. ' data-response="'  .. attrEsc(response) .. '"'
             .. ' data-embed-response="' .. tostring(embedResponse) .. '"'
             .. ' data-partial-credit="' .. tostring(partialCredit) .. '"'
             .. ' data-form-credit="' .. attrEsc(formCredit) .. '"'
             .. ' data-field-labels="' .. jsonArrAttr(fieldLabels) .. '"'
             .. ' data-vecdir="' .. vecdir .. '"'
             .. ' data-feedback-policy="' .. attrEsc(quarto.json.encode(feedback.selection(el, opts))) .. '"'
             .. ' data-variant-boards="' .. jsonArrAttr(boards) .. '"'
             .. ' data-variant-board-title="' .. attrEsc(opts['board-title'] or '') .. '"'
             .. ' data-context-mode="' .. fc.mode .. '"'
             .. ' data-context-refs="' .. attrEsc(fc.refs) .. '"'
             .. ' data-context="'      .. attrEsc('"' .. jsonEsc(sectionText) .. '"') .. '"'
             .. ' data-context-text="' .. jsonStrAttr(fc.mode ~= 'none' and (opts['context-text'] or '') or '') .. '"'

  if ctm.ui and ctm.ui.exercise then
    local saved = ctm.ui.exercise{
      component = "math-exercise", id = opts["label"], block = el,
      source = pandoc.utils.sha1(el.text):sub(1, 16), save = opts["save"]
    }
    for key, value in pairs(saved.attributes or {}) do
      attrs = attrs .. ' ' .. key .. '="' .. attrEsc(tostring(value)) .. '"'
    end
  end

  if opts["initial-values"] then
    attrs = attrs .. ' data-initial-values="' .. jsonArrAttr(initialValues) .. '"'
  end

  local questionHtml

  if isPool then
    local tasks = splitTasks(questionText)
    if variants then
      tasks = {}
      for _, record in ipairs(variants.variants) do tasks[#tasks+1] = record.question end
      attrs = attrs .. ' data-variants="' .. attrEsc(variants.native and pandoc.json.encode(variants) or quarto.json.encode(variants)) .. '"'
    end
    local descriptors = {}
    for index, task in ipairs(tasks) do
      local record = variants and variants.variants[index] or nil
      -- Parameters and derived values reach custom checkers even when they do
      -- not appear in the question. Grading options also change the revision.
      -- Keep generated stable ids; omit only the whole-definition fingerprint
      -- so reordering or adding unrelated variants preserves exact matches.
      local content = not (variants and variants.native) and storageContent({
        question = record and record.question or task,
        solution = record and record.solution or "",
        context = record and record["variant-context"] or "",
        parameters = record and record.parameters or false,
        derived = record and record.derived or false,
        variantId = record and record.id or false,
        grading = {mode = mode, reject = reject, forbidCalls = opts["forbid-calls"], tolerance = tolerance,
          decplaces = decplaces, sigfigs = sigfigs, form = form, vars = vars,
          -- (left out when not set, so that the revision of an existing exercise does not change)
          varKinds = varKinds ~= "" and varKinds or nil, checkDomain = checkDomain or nil, decimals = decimals == "exact" and "exact" or nil,
          checker = record and record.checker or checker, packages = packages,
          response = response, partialCredit = partialCredit, formCredit = formCredit,
          vecdir = vecdir, fieldLabels = fieldLabels}
      }) or nil
      local hash = record and variants.native and record.hash or pandoc.utils.sha1(content):sub(1, 16)
      local descriptor = {id = record and record.id or ("pool:" .. hash), hash = hash}
      -- Legacy generated records have stable ids but no stable number. An
      -- invented position would mask an id match after a deployment reorder.
      descriptor.n = record and record.n or (not record and index or nil)
      if record and variants.native then descriptor.proposal = record.proposal end
      descriptors[#descriptors + 1] = descriptor
    end
    attrs = attrs .. ' data-storage-variants="' .. attrEsc(variants and variants.native and pandoc.json.encode(descriptors) or quarto.json.encode(descriptors)) .. '"'
    if not (variants and variants.native) then
      attrs = attrs .. ' data-pool="' .. jsonArrAttr(tasks) .. '"'
    end
    attrs        = attrs .. ' data-fields="[]"'
                         .. ' data-structural-field-labels="[]"'
    questionHtml = '<button type="button" class="math-pool-reload" title="' .. attrEsc(uiT("poolReloadTitle")) .. '">&#8635;</button>\n'
                .. '<div' .. questionAttr .. '></div>'
    if variants and variants.native and (variants.unapproved or variants.renderMode == 'review') then
      local warning = variants.renderMode == 'review' and 'variantReview' or 'variantUnapproved'
      questionHtml = '<p class="math-variant-unapproved" role="status">' .. attrEsc(uiT(warning)) .. '</p>\n' .. questionHtml
    end
  else
    local body, fieldIds, structuralLabels = processMarkers(questionText, eid, vars, vecdir, mode, false, false, fieldLabels)
    body         = body:gsub("\n", "<br>\n"):gsub("{{<", "{&#123;<")   -- not a shortcode
    if #parsonsSpecs > 0 then
      if #fieldIds > 0 then fail('math-exercise: a parsons input does not combine with answer fields (_[ ], vec[ ], mat[ ]) in one exercise') end
      for index, spec in ipairs(parsonsSpecs) do
        local mark = parsons.MARK_OPEN .. index .. parsons.MARK_CLOSE
        -- The items as a list, as the page shows them until the input is mounted (and where scripts are off).
        local entries = {}
        for _, item in ipairs(spec.items) do
          entries[#entries + 1] = '<li>' .. (proseHtml(normalizeTaskMathDelimiters(item.text)):gsub(LITERAL_DOLLAR, LITERAL_DOLLAR_HTML)) .. '</li>'
        end
        local host = '<div class="math-parsons" id="' .. eid .. '-parsons-' .. attrEsc(spec.name) .. '" data-parsons-name="' .. attrEsc(spec.name)
          .. '"><ul class="math-parsons-static">' .. table.concat(entries) .. '</ul></div>'
        local from, to = body:find(mark, 1, true)
        if not from then fail('math-exercise: the parsons input ' .. spec.name .. ' was lost in the text') end
        body = body:sub(1, from - 1) .. host .. body:sub(to + 1)
      end
      attrs = attrs .. ' data-parsons="' .. attrEsc(quarto.json.encode(parsonsSpecs)) .. '"'
    end
    if #equivSpecs > 0 then
      if #fieldIds > 0 then fail('math-exercise: an equiv input does not combine with answer fields (_[ ], vec[ ], mat[ ]) in one exercise') end
      for index, spec in ipairs(equivSpecs) do
        local mark = equiv.MARK_OPEN .. index .. equiv.MARK_CLOSE
        -- The first lines as text, as the page shows them until the input is mounted (and where scripts are off).
        local entries = {}
        for _, line in ipairs(spec.initial) do entries[#entries + 1] = '<li><code>' .. attrEsc(line) .. '</code></li>' end
        local host = '<div class="math-equiv" id="' .. eid .. '-equiv-' .. attrEsc(spec.name) .. '" data-equiv-name="' .. attrEsc(spec.name)
          .. '"><ol class="math-equiv-static">' .. table.concat(entries) .. '</ol></div>'
        local from, to = body:find(mark, 1, true)
        if not from then fail('math-exercise: the equiv input ' .. spec.name .. ' was lost in the text') end
        body = body:sub(1, from - 1) .. host .. body:sub(to + 1)
      end
      attrs = attrs .. ' data-equiv="' .. attrEsc(quarto.json.encode({inputs = equivSpecs, packageHash = equivPackage})) .. '"'
    end
    attrs        = attrs .. ' data-fields="' .. jsonArrAttr(fieldIds) .. '"'
                         .. ' data-structural-field-labels="' .. jsonArrAttr(structuralLabels) .. '"'
    -- Retain the pre-typesetting HTML, but never copy answer keys into the
    -- AI source. Inputs keep their ids so JS can insert current field labels.
    local source = body:gsub(' data%-answer="[^"]*"', '')
    questionHtml = '<div' .. questionAttr .. ' data-math-exercise-source="'
      .. attrEsc(source) .. '">' .. body .. '</div>'
  end

  local bodyHtml = table.concat({
    questionHtml,
    embedResponse and '<div class="math-exercise-response-slot"></div>' or '',
    controlsHtml(#parsonsSpecs > 0 or #equivSpecs > 0),
    '<div class="math-legend-panel" style="display:none;"></div>',
    -- The short result of a check, read out once per check; the detailed
    -- feedback below is not a live region.
    '<div class="math-exercise-status" role="status" aria-live="polite" aria-atomic="true"></div>',
    '<div class="math-feedback-area"></div>',
  }, "\n")

  local html
  if caption then
    html = table.concat({
      '<div class="math-exercise-cell" ' .. attrs .. '>',
      captionHtml,
      '<div class="math-exercise-body" aria-hidden="true">',
      bodyHtml,
      '</div>',
      '</div>',
    }, "\n")
  else
    html = table.concat({
      '<div class="math-exercise-cell" ' .. attrs .. '>',
      bodyHtml,
      '</div>',
    }, "\n")
  end

  return pandoc.RawBlock("html", html)
end

----
-- Meta filter: resolve the UI language and hand it to the JavaScript side.
--
-- ctm-libs' resolver (ctm.locale.resolve), in order of precedence:
--   1. `math-exercise: lang: xx`   – explicit override
--   2. `ctm-assessment: lang: xx`  – every component of the project
--   3. Quarto's own `lang:`        – set per profile in a multilingual project
--   4. "en"                        – fallback
--
-- Region subtags are dropped ("de-DE" -> "de", "no" and "nn" -> "nb");
-- unsupported languages fall back to English instead of failing the render.
----
local function Meta(meta)
  if not onPage() then return meta end
  lang = ctm.locale.resolve("math-exercise")

  -- math-exercise.js reads this to pick its language. stop-after:
  -- `math-exercise: stop-after`, `ctm-assessment: stop-after`, 20 seconds.
  quarto.doc.include_text("before-body",
    '<script>window.__mathExerciseConfig = ' ..
    scriptJson({ lang = lang, stopAfter = ctm.runtime.stopAfter("math-exercise") }) .. ';</script>')

  return meta
end

----
-- Document-order block walk
--
-- Needed (instead of a plain per-type CodeBlock filter) so exercise cells can
-- see prose that appeared earlier in the same document: tracks `sectionCtx`,
-- the prose collected since the last heading, in document order.
--
-- Recurses into plain Divs/BlockQuotes (callouts, columns, …) so exercises or
-- headings nested inside them are still found; list/table content is only
-- captured as flattened text (a nested exercise inside a bullet list would
-- be missed – an accepted, documented limitation).
--
-- `.math-exercise-context` divs are explicit-context blocks: their id is
-- referenced from `#| context:`, but resolution happens client-side (JS),
-- not here – this walk only folds their text into sectionCtx (so they also
-- count as ambient auto-context for neighboring exercises) and otherwise
-- adds source metadata to their math, still visible on the page.
----
local function walkBlocks(blocks, state)
  return blocks:walk({CodeBlock = function(b)
    if isExerciseBlock(b) then return buildExercise(b, state) end
  end})
end

-- Each referenced diagram must exist on the page and need the JSXGraph filter.
local function checkDiagramReferences(doc, refs)
  if not refs or #refs == 0 then return end
  local present = {}
  doc.blocks:walk({
    CodeBlock = function(b)
      local id = b.attributes["assessment_id"] or b.attributes["iframe_id"]
      if b.classes:includes("jsxgraph") and id then present[id] = "code" end
    end,
    RawBlock = function(b)
      for id in b.text:gmatch('<iframe[^>]-%sid="([^"]+)"') do present[id] = "html" end
    end,
  })
  for _, item in ipairs(refs) do
    if not present[item.ref] then
      assert(false, "math-exercise: exercise " .. item.label .. " refers to jsxgraph:" .. item.ref
        .. ", but this page has no JSXGraph block with assessment_id=\"" .. item.ref .. "\".")
    end
  end
  -- A board whose extension is not installed has already stopped the render
  -- (ctm.deps.requireUsed in preparePage).
end

-- First pass: read the page's settings, stop if the page uses JSXGraph
-- without the extension, and decide whether the page needs AI feedback.
local function preparePage(doc)
  if not onPage() then return doc end
  local exercises = false
  doc.blocks:walk({ CodeBlock = function(b) if isExerciseBlock(b) then exercises = true end end })
  -- A partial/older API3 library must name the missing capability before a
  -- local settings preflight can obscure the package update diagnostic.
  if exercises then requireAssets() end
  ctm.settings.load(doc.meta)
  local setting, origin = ctm.settings.choice("math-exercise", "feedback", {"auto", "true", "false"}, {default = "auto"})
  ctm.deps.requireUsed(doc, "math-exercise")
  feedbackWanted = setting ~= "false"
  local wanted = exercises and feedbackWanted
  if setting == "true" then
    -- Asked for explicitly: a build without AI feedback names it in its message.
    feedbackForExercises = ctm.feedback.request("math-exercise", wanted, "feedback: true" .. (origin and (" in " .. origin) or ""))
  else
    feedbackForExercises = wanted and (ctm.feedback.enabled())
  end
  feedbackForPage = wanted or ctm.deps.uses(doc)["ai-feedback"] == true
  feedback = feedbackForPage and ctm.feedback or noFeedback
  return doc
end

-- The check of the model answers that the cells of the page queued (equivPending): STACK's validation of each, and each graded against itself, which has
-- to be full marks, or a learner could never have them. One Maxima session for all of them (ctm-stack's equiv-build-check.mjs, run with node).
local function equivFinish(doc)
  local pending = equivPending
  if #pending.cells == 0 then return doc end
  equivPending = {node = nil, script = nil, bundle = nil, runtime = nil, cells = {}}
  local cells = {}
  for _, cell in ipairs(pending.cells) do
    cells[#cells + 1] = {name = cell.label .. ':' .. cell.name, options = cell.options, answer = cell.answer}
  end
  local ran, reply = pcall(pandoc.pipe, pending.node, {pending.script},
    quarto.json.encode({runtimeRoot = pending.runtime, bundle = pending.bundle, cells = cells}))
  local verdict = nil
  if ran then
    local decoded, value = pcall(quarto.json.decode, reply)
    if decoded and type(value) == 'table' then verdict = value end
  end
  if not ran or not verdict then
    fail('math-exercise: the model answers of the equivalence reasoning cells could not be checked at build time: ' .. tostring(not ran and reply or 'no answer from node'))
  end
  if verdict.error then fail('math-exercise: the model answers of the equivalence reasoning cells could not be checked at build time: ' .. tostring(verdict.error)) end
  if type(verdict.problems) == 'table' and #verdict.problems > 0 then
    local lines = {}
    for _, problem in ipairs(verdict.problems) do lines[#lines + 1] = 'equiv ' .. tostring(problem.name) .. ': ' .. tostring(problem.message) end
    fail('math-exercise: the model answer of an equivalence reasoning cell cannot have full marks: ' .. table.concat(lines, '; '))
  end
  return doc
end

local function Pandoc(doc)
  if not onPage() then
    ctm.settings.load(doc.meta)
    doc.blocks = doc.blocks:walk({CodeBlock = function(b) if isExerciseBlock(b) then return printExercise(b, doc.meta) end end})
    return doc
  end
  if feedbackForPage then doc = ctm.feedback.prepare(doc) end
  doc.meta = Meta(doc.meta)
  local ids = {}
  local function remember(el)
    if el.identifier and el.identifier ~= '' then ids[el.identifier] = true end
  end
  local function rememberRaw(el)
    if el.format ~= 'html' then return end
    local function rememberId(id)
      -- The HTML reader decodes character references exactly as a DOM ID.
      local parsed = pandoc.read('<div id="' .. id:gsub('"', '&quot;') .. '">x</div>', 'html')
      local decoded = parsed.blocks[1] and parsed.blocks[1].identifier
      ids[decoded or id] = true
    end
    for quote, id in el.text:gmatch([=[%s[iI][dD]%s*=%s*(["'])(.-)%1]=]) do rememberId(id) end
    for id in el.text:gmatch([=[%s[iI][dD]%s*=%s*([^%s"'=<>`]+)]=]) do rememberId(id) end
  end
  doc:walk({Header=remember,Div=remember,Span=remember,CodeBlock=remember,
    Link=remember,Image=remember,Table=remember,Figure=remember,
    RawBlock=rememberRaw,RawInline=rememberRaw})
  local state = { sectionCtx = {}, review = doc.meta["math-exercise-review"] == true, questionIds=ids }
  doc.blocks = walkBlocks(doc.blocks, state)
  checkDiagramReferences(doc, state.jsxgraphRefs)
  return doc
end

return {
  checkOpenings,
  { Pandoc = preparePage },
  { Pandoc = function(doc)
      if onPage() and ctm.progress and ctm.progress.prepare then
        return ctm.progress.prepare(doc)
      end
      return doc
    end },
  { Callout = function(c)
      if feedbackForPage and onPage() then
        return ctm.feedback.markCallout(c)
      end
      return c
    end },
  { Pandoc = Pandoc },
  { Pandoc = equivFinish },
  { Pandoc = function(doc)
      if onPage() and ctm.ui and ctm.ui.finalize then
        return ctm.ui.finalize(doc)
      end
      return doc
    end },
}
