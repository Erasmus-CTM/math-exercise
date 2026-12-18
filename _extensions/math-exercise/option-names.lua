-- The `#|` options of an exercise that options.yml lists, and a check of the options an exercise sets.
--
-- options.yml is the one list of options (tests/test_options.py compares it with the code). An option
-- that is not in it is a misspelling or an option that does not exist, and an exercise that sets it
-- would be graded without it: `#| tolerence: 0.01` leaves the tolerance off. unknown(opts) names such
-- options; math-exercise.lua reports each one as a Quarto warning, which `ctm-assessment: strict: true`
-- turns into a stop.
local M = {}

-- Set or read by the code itself (tests/test_options.py INTERNAL); an author never needs to write them,
-- but a generated exercise carries `translations` and `solution` in its source.
local INTERNAL = {
  ['tests-base'] = true, question = true, parsons = true, translations = true, solution = true, parameters = true,
}

-- Read the cell keys and their single-line lists of choices from options.yml.
function M.cellKeys(text)
  local keys, choices, key = {}, {}, nil
  for line in (text .. "\n"):gmatch("([^\r\n]*)\n") do
    local name = line:match("^%s*%-%s*key:%s*([%w%-]+)%s*$")
    if name then key = name end
    local where = line:match("^%s+where:%s*(%a+)")
    if key and where == "cell" then keys[key] = true end
    if keys[key] then
      local values = line:match("^%s+values:%s*%[(.-)%]")
      if line:match("^%s+type:%s*boolean%s*$") then values = "true, false" end
      if values then
        choices[key] = {}
        for value in values:gmatch("[%w_%-]+") do table.insert(choices[key], value) end
      end
    end
  end
  return keys, choices
end

local function distance(a, b)
  local previous = {}
  for j = 0, #b do previous[j] = j end
  for i = 1, #a do
    local row = {[0] = i}
    for j = 1, #b do
      local cost = a:sub(i, i) == b:sub(j, j) and 0 or 1
      row[j] = math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost)
    end
    previous = row
  end
  return previous[#b]
end

-- The listed option closest to a name, when it is at most two edits away (and at most half the name's length).
function M.closest(name, keys)
  local best, bestDistance
  for key in pairs(keys) do
    local d = distance(name, key)
    if not bestDistance or d < bestDistance or (d == bestDistance and key < best) then best, bestDistance = key, d end
  end
  if best and bestDistance <= 2 and bestDistance * 2 <= #name then return best end
  return nil
end

-- The names in opts that options.yml does not list, and values outside the listed choices.
-- `text` is the content of options.yml.
function M.unknown(opts, text)
  local keys, choices = M.cellKeys(text)
  if next(keys) == nil then return {}, {} end -- options.yml unreadable: say nothing rather than everything
  local names = {}
  for name in pairs(opts) do
    if not keys[name] and not INTERNAL[name] then names[#names + 1] = name end
  end
  table.sort(names)
  local found = {}
  for _, name in ipairs(names) do found[#found + 1] = {name = name, suggestion = M.closest(name, keys)} end
  -- Other options (e.g. similar, check-domain and compare) have their own validation.
  local invalid = {}
  for _, name in ipairs({'mode', 'form', 'vecdir', 'partial-credit', 'pool', 'embed-response'}) do
    local value, allowed = opts[name], choices[name]
    if allowed and value and value ~= '' and value ~= '""' and value ~= "''" then
      local valid = false
      for _, choice in ipairs(allowed) do
        if choice == value then valid = true; break end
      end
      if not valid then
        invalid[#invalid + 1] = {name = name, value = value, allowed = table.concat(allowed, ', ')}
      end
    end
  end
  return found, invalid
end

return M
