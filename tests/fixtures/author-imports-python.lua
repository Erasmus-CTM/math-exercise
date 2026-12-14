-- The production adapter with a ctm that has the page's package list (ctm.python, API level 4):
-- what the exercises add to it. Pandoc's Lua runtime, no assets.
local adapter = dofile(os.getenv("MATH_IMPORT_ADAPTER"))
return {{Pandoc = function(doc)
  local api = tonumber(pandoc.utils.stringify(doc.meta.api or "4"))
  local added = {}
  local ctm = {api = api, assets = {mode = function() return "cdn" end}, fail = function(message) assert(false, message) end,
    python = {add = function(spec) added[#added + 1] = spec end}}
  _G.__ctmAuthorImports = nil
  adapter(ctm, "", {}, "equivalent", nil, "equivalent")
  adapter(ctm, "def check(response, symbols):\n    import numpy as np", {"networkx"}, "custom", nil, "custom")
  adapter(ctm, "", {}, "drag", nil, "parsons")
  adapter(ctm, "", {}, "reasoning", nil, "equiv")
  adapter(ctm, "TEMPLATE {{x}}", {}, "generated", {variants = {{id = "v1", checker = "import scipy"}}}, "custom")
  return pandoc.Pandoc({pandoc.CodeBlock(pandoc.json.encode(added))}, doc.meta)
end}}
