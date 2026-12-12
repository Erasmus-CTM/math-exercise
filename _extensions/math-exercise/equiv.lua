-- The equivalence reasoning input of math-exercise: a fenced div inside an exercise cell. The learner writes an argument line by
-- line; the page checks it with STACK's own equivalence tests (ATEquiv / ATEquivFirst) in the Maxima runtime of ctm-stack.
--
--   ::: {.equiv #solve firstline=true}
--   x^2-5*x+6=0
--   :::
--   #| answer: |
--   #|   x^2-5*x+6=0
--   #|   (x-2)*(x-3)=0
--   #|   x=2 or x=3
--
-- The text of the div is the first lines of the learner's argument (it may be empty); the cell's `answer:` is the model answer, one
-- line of the argument per line, written in the syntax that the learner uses. Attributes of the div (all but id are options of STACK's
-- input, written as key=value): firstline, comments, assume_pos, assume_real, calculus, hideequiv, hidedomain, forbidfloat
-- (true or false), final (form, equiv or none), insertstars (0 to 5), checkvars (0 to 20), minlines (0 to 20), align (left or right), monospace (true or
-- false). An argument is more than its result: when the model answer has two lines or more, the first line of the answer must be the model answer's (firstline=false turns that off)
-- and the answer must have two lines (minlines=0 turns that off); a cell that asks for allowempty stops the build (an empty answer is not graded).
-- This module only reads the notation and checks its bounds: the page grades with ctm-stack's equivalence worker (docs/equiv.md).
local M = {}

local MARK_OPEN, MARK_CLOSE = "\u{E052}EQUIV", "\u{E053}"
local MAX_LINES, MAX_CHARS, MAX_LINE = 200, 8000, 500

local function fail(message) assert(false, "math-exercise: " .. message) end

local function trim(value) return (value:match("^%s*(.-)%s*$")) end

-- The attributes of `{.equiv #id key=value key="value"}`.
local function parseAttributes(text)
  local attrs, classes, position = {}, {}, 1
  while position <= #text do
    local space = text:match("^%s+", position)
    if space then
      position = position + #space
    elseif text:sub(position, position) == "." then
      local name = text:match("^%.([%w_%-]+)", position)
      if not name then fail("a class in the attributes of an equiv input is not a name: " .. text) end
      classes[#classes + 1] = name
      position = position + 1 + #name
    elseif text:sub(position, position) == "#" then
      local name = text:match("^#([%w_%-]+)", position)
      if not name then fail("the id of an equiv input is letters, digits, - and _: " .. text) end
      attrs.id = name
      position = position + 1 + #name
    else
      local key, rest = text:match("^([%w_%-]+)=()", position)
      if not key then fail("cannot read the attributes of an equiv input at: " .. text:sub(position, position + 20) .. " (write options as key=true)") end
      position = rest
      local quote, value = text:sub(position, position), nil
      if quote == '"' or quote == "'" then
        local stop = text:find(quote, position + 1, true)
        if not stop then fail("a quote is not closed in the attributes of an equiv input") end
        value = text:sub(position + 1, stop - 1)
        position = stop + 1
      else
        value = text:match("^[^%s]*", position)
        position = position + #value
      end
      if attrs[key] ~= nil then fail("the attribute " .. key .. " of an equiv input is given twice") end
      attrs[key] = value
    end
  end
  return attrs, classes
end

local BOOLEANS = {"firstline", "comments", "assume_pos", "assume_real", "calculus", "hideequiv", "hidedomain", "forbidfloat",
  "monospace"}
-- `final`: how the last line of the answer is checked against the last line of the model answer: its form (default), its value, or not at all.
-- true and false are the older spellings of form and none.
local FINAL = {form = "form", equiv = "equiv", none = "none", ["true"] = "form", ["false"] = "none"}
local INTEGERS = {insertstars = {0, 5}, checkvars = {0, 20}, minlines = {0, 20}}

-- The lines of a text (the div's or the model answer's): bounded in number and length, no control characters.
local function linesOf(text, what, name)
  local lines, total = {}, 0
  for line in (text .. "\n"):gmatch("([^\n]*)\n") do lines[#lines + 1] = (line:gsub("\r$", "")) end
  while #lines > 0 and not lines[#lines]:match("%S") do lines[#lines] = nil end
  while #lines > 0 and not lines[1]:match("%S") do table.remove(lines, 1) end
  if #lines > MAX_LINES then fail("equiv " .. name .. ": " .. what .. " has more than " .. MAX_LINES .. " lines") end
  for _, line in ipairs(lines) do
    total = total + #line + 1
    if #line > MAX_LINE then fail("equiv " .. name .. ": a line of " .. what .. " is longer than " .. MAX_LINE .. " characters") end
    if line:find("[\0-\8\11\12\14-\31\127]") then fail("equiv " .. name .. ": " .. what .. " has a control character") end
  end
  if total > MAX_CHARS then fail("equiv " .. name .. ": " .. what .. " is longer than " .. MAX_CHARS .. " characters") end
  return lines
end

local function specOf(attrs, body, cell)
  local name = attrs.id
  if not name then fail("an equiv input needs an id: ::: {.equiv #solve}") end
  local known = {id = true, align = true}
  for _, key in ipairs(BOOLEANS) do known[key] = true end
  for key in pairs(INTEGERS) do known[key] = true end
  known.final = true
  if attrs.allowempty ~= nil then
    fail("equiv " .. name .. ": allowempty is not an option of a cell: an empty answer is not graded (leave the attribute out)")
  end
  for key in pairs(attrs) do
    if not known[key] then fail("equiv " .. name .. ": unknown attribute " .. key) end
  end
  local options, spec = {}, {name = name}
  for _, key in ipairs(BOOLEANS) do
    local value = attrs[key]
    if value ~= nil then
      if value ~= "true" and value ~= "false" then fail("equiv " .. name .. ": " .. key .. " must be true or false, not " .. value) end
      options[key] = value == "true"
    end
  end
  if attrs.final ~= nil then
    options.final = FINAL[attrs.final]
    if not options.final then fail("equiv " .. name .. ": final must be form, equiv or none, not " .. attrs.final) end
  end
  for key, range in pairs(INTEGERS) do
    local value = attrs[key]
    if value ~= nil then
      local n = value:match("^%d+$") and tonumber(value)
      if not n or n < range[1] or n > range[2] then fail("equiv " .. name .. ": " .. key .. " must be a whole number from " .. range[1] .. " to " .. range[2]) end
      options[key] = n
    end
  end
  if attrs.align ~= nil and attrs.align ~= "left" and attrs.align ~= "right" then fail("equiv " .. name .. ": align must be left or right") end
  spec.align = attrs.align or "left"
  spec.monospace = options.monospace == true
  options.monospace = nil
  -- The engine's names of the two options that STACK writes with an underscore.
  options.assumepos, options.assume_pos = options.assume_pos, nil
  options.assumereal, options.assume_real = options.assume_real, nil
  spec.options = options
  spec.initial = linesOf(body, "the first lines", name)
  local answer = cell.answer
  if not answer or not answer:match("%S") then
    fail("the equiv input " .. name .. " needs the model answer: #| answer: | followed by the lines of the argument, each as #|   line")
  end
  spec.answer = linesOf(answer, "the model answer", name)
  if #spec.answer == 0 then fail("the model answer of the equiv input " .. name .. " is empty") end
  return spec
end

-- Takes the equiv divs out of the question text. Returns the text with a mark in the place of each, and the specs in order.
-- `cell` carries the cell's option answer.
function M.extract(text, cell)
  local lines, out, specs, names = {}, {}, {}, {}
  for line in (text .. "\n"):gmatch("([^\n]*)\n") do lines[#lines + 1] = line end
  local index = 1
  while index <= #lines do
    local line = lines[index]
    local attributes = line:match("^:::+%s*{(.-)}%s*$")
    local isEquiv = false
    if attributes then
      local _, classes = parseAttributes(attributes)
      for _, class in ipairs(classes) do if class == "equiv" then isEquiv = true end end
    end
    if isEquiv then
      local attrs = parseAttributes(attributes)
      local body, closed = {}, false
      index = index + 1
      while index <= #lines do
        if lines[index]:match("^:::+%s*$") then closed = true; break end
        body[#body + 1] = lines[index]
        index = index + 1
      end
      if not closed then fail("an equiv div is not closed with :::") end
      local spec = specOf(attrs, table.concat(body, "\n"), cell)
      if names[spec.name] then fail("two equiv inputs are called " .. spec.name) end
      names[spec.name] = true
      specs[#specs + 1] = spec
      out[#out + 1] = MARK_OPEN .. #specs .. MARK_CLOSE
    else
      out[#out + 1] = line
    end
    index = index + 1
  end
  return table.concat(out, "\n"), specs
end

M.MARK_OPEN, M.MARK_CLOSE = MARK_OPEN, MARK_CLOSE
M.trim = trim

-- The text of the exercise holds an equiv div.
function M.present(text)
  return text:find(":::", 1, true) ~= nil and text:find("%.equiv") ~= nil
end

return M
