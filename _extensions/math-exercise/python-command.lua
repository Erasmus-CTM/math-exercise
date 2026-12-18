-- The same interpreter runs author tests and resolves generated exercises.
local M = {}

function M.choose()
  local path = os.getenv('MATH_EXERCISE_PYTHON')
  if path and path ~= '' then return path end
  return pandoc.system.os == 'mingw32' and 'python' or 'python3'
end

function M.run(environment, script, payload)
  local python = M.choose()
  local input = quarto.json.encode(payload)
  -- Catch failures inside with_environment so Pandoc preserves the process exit code.
  local ok, result = pandoc.system.with_environment(environment, function()
    return pcall(pandoc.pipe, python, {script, '--stdin'}, input)
  end)
  -- A process that ran and reported an error (e.g. a failed assertion) has an
  -- exit code. Keep that diagnostic intact. A launch error has no exit code.
  if ok or (type(result) == 'table' and result.error_code ~= 127 and result.error_code ~= 9009) then
    return ok, result
  end
  local command = python:find('%s') and ('"' .. python .. '"') or python
  return false, tostring(result) .. '\nCheck the Python installation by running\n  '
    .. command .. ' -c "import sympy, yaml; print(sympy.__version__)"'
    .. '\nIt should print 1.13.3. Set MATH_EXERCISE_PYTHON to the full path of the Python with these packages.'
end

return M
