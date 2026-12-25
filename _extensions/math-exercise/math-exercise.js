(function () {
  'use strict';
  // Interface texts: ctm-libs' message catalogue (locales/math-exercise.js),
  // compiled for the page's language (an unknown language gives English).
  // The feedback interface and prompts live in ctm-libs' AI feedback.
  var ME_CFG = window.__mathExerciseConfig || { lang: 'en' };
  var L = CTMLocales.table('math-exercise', ME_CFG.lang);

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function promptXmlEsc(str) {
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function displayErrorMessage(err) {
    var msg = err && typeof err.message === 'string' ? err.message : String(err || '');
    var prefixes = ['Error:', L.errorPrefix];
    var changed = true;
    while (changed) {
      changed = false;
      prefixes.forEach(function (prefix) {
        if (prefix && msg.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()) {
          msg = msg.slice(prefix.length).trim();
          changed = true;
        }
      });
    }
    return msg;
  }

  function simpleMarkdown(text) { return window.AIFeedback.renderMarkdown(text); }

  // ---------------------------------------------------------------------------
  // Pyodide bootstrap: own the grader, never the notebook's interpreter.
  // ---------------------------------------------------------------------------

  var normalSession = null, normalEpoch = 0;
  function cancelledError() {
    var error = new Error('math-exercise: stopped by the learner');
    error.cancelled = true;
    return error;
  }
  function endSession(session, reason) {
    if (!session || session.closed) return;
    session.closed = true;
    session.reject(reason);
    session.controller.abort();
    if (session.py) session.py.terminate(reason);
  }
  function startSession(warmSympy) {
    var session = {py: null, closed: false, controller: new AbortController()};
    session.cancelled = new Promise(function (_, reject) { session.reject = reject; });
    session.cancelled.catch(function () {});
    var runtime = globalThis.MathExerciseRuntime;
    var timer;
    var started = Promise.resolve().then(function () {
      if (!globalThis.CTMWorker || typeof globalThis.CTMWorker.start !== 'function') {
        throw new Error('The Python worker dependency is missing. Reinstall CTM Assessment.');
      }
      if (session.closed) throw cancelledError();
      return globalThis.CTMWorker.start({
        signal: session.controller.signal,
        indexURL: runtime.indexURL, publish: false, page: false, pagePackages: false,
        loadTimeout: runtime.loadTimeout,
        background: {optional: warmSympy ? ['sympy'] : []},
        onFailure: function (error) {
          if (prepared === session) takePrepared();
          if (normalSession === session) normalSession = null;
          endSession(session, error);
        }
      });
    }).then(function (py) {
      if (session.closed) { py.terminate('Math exercise startup cancelled'); throw cancelledError(); }
      session.py = py;
      return py;
    });
    var limit = new Promise(function (_, reject) {
      timer = setTimeout(function () { reject(new Error('Python did not finish loading. Try again.')); }, runtime.loadTimeout);
    });
    session.ready = Promise.race([started, session.cancelled, limit]).catch(function (error) {
      if (normalSession === session) normalSession = null;
      endSession(session, error);
      throw error;
    }).finally(function () { clearTimeout(timer); });
    return session;
  }
  function normalWorker(warmSympy) {
    if (!normalSession) normalSession = startSession(warmSympy);
    return normalSession;
  }
  async function ensurePyodide() { return normalWorker().ready; }
  function stopNormal() {
    normalEpoch++;
    var session = normalSession;
    normalSession = null;
    endSession(session, cancelledError());
  }
  function stopCustom(attempt) {
    attempt.stopped = true;
    endSession(attempt.session, cancelledError());
  }
  // Only after a successful setup, overlap the next setup with editing.
  // No teacher checker, answer or exercise-specific import reaches a spare.
  var prepared = null, customReady = false;
  var initialized = new WeakSet();
  function takePrepared() {
    var session = prepared;
    prepared = null;
    if (session) clearTimeout(session.expiry);
    return session;
  }
  function releasePrepared() {
    endSession(takePrepared(), new Error('Unused maths worker released'));
  }
  function prepareWhileEditing() {
    if (!customReady || prepared || document.hidden) return;
    var session = prepared = startSession();
    session.ready = session.ready.then(async function (py) {
      await initializeSympy(py);
      return py;
    });
    session.ready.catch(function () {
      if (prepared === session) releasePrepared();
    });
    session.expiry = setTimeout(function () {
      if (prepared === session) releasePrepared();
    }, 30000);
  }
  window.addEventListener?.('pagehide', releasePrepared);
  async function runPrivate(run, attempt) {
    attempt = attempt || {};
    if (attempt.stopped) throw cancelledError();
    var session = attempt.session = takePrepared() || startSession();
    try {
      return await Promise.race([session.ready.then(run), session.cancelled]);
    } finally {
      endSession(session, new Error('Custom math check finished'));
      if (attempt.session === session) attempt.session = null;
    }
  }

  // ---------------------------------------------------------------------------
  // KaTeX  (legend rendering – loaded independently of page math)
  // ---------------------------------------------------------------------------

  var katexReady = false;
  var katexLib = null;
  var renderMathInElementFn = null;
  async function ensureKatex() {
    if (katexReady) return;
    var KATEX = window.CTMAssets.url('katex', '');
    var link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = KATEX + 'dist/katex.min.css';
    var stylesheet = new Promise(function (resolve, reject) {
      link.onload = resolve;
      link.onerror = function () { reject(new Error('Failed to load: ' + link.href)); };
    });
    document.head.appendChild(link);
    // Load the package's own ES modules in both asset modes, not classic <script>
    // tags. Reason: KaTeX's classic UMD bundles register themselves through
    // Monaco's global AMD loader (vs/loader.js, injected here for the code
    // editor) instead of setting window.katex / window.renderMathInElement,
    // and RequireJS throws "Can only have one anonymous define call per
    // script file" when they do. Dynamic import() uses a separate module
    // system AMD detection can't see, so it sidesteps the collision instead
    // of racing Monaco's own concurrent module loads (a "temporarily hide
    // define.amd" workaround was tried first and broke Monaco's lazily
    // loaded markdown renderer for hover tooltips).
    var modules = await Promise.all([
      import(KATEX + 'dist/katex.mjs'),
      import(KATEX + 'dist/contrib/auto-render.mjs'),
      stylesheet
    ]);
    var katexMod = modules[0], autoRenderMod = modules[1];
    katexLib = katexMod.default;
    renderMathInElementFn = autoRenderMod.default;
    katexReady = true;
  }

  var KATEX_DELIMITERS = [
    { left: '$$', right: '$$', display: true  },
    { left: '$',  right: '$',  display: false },
    { left: '\\(', right: '\\)', display: false },
    { left: '\\[', right: '\\]', display: true  },
  ];

  // KaTeX has no \mbox, which STACK writes around the text of a comment in an equivalence reasoning argument; \text is what it means.
  // A fresh copy goes to every call: KaTeX writes \\gdef and \\global\\def into the object it is given, and one formula must not change the next.
  var KATEX_MACROS = { '\\mbox': '\\text{#1}' };

  function renderMathInQuestion(el) {
    if (!el || typeof renderMathInElementFn !== 'function') return;
    renderMathInElementFn(el, { delimiters: KATEX_DELIMITERS, macros: Object.assign({}, KATEX_MACROS), throwOnError: false });
  }

  // ---------------------------------------------------------------------------
  // SymPy  (lazy – first Check click)
  // ---------------------------------------------------------------------------

  // Package and checker setup is cached only for the dedicated normal grader.
  var sympyRuntime = null;
  var packageLoads = new WeakMap();

  function parsePackageList(value) {
    var packages = Array.isArray(value) ? value : [];
    var seen = Object.create(null);
    return packages.map(function (name) { return String(name || '').trim(); })
      .filter(function (name) {
        if (!name || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
          if (name) throw new Error('Invalid Pyodide package name: ' + name);
          return false;
        }
        var key = name.toLowerCase();
        if (seen[key]) return false;
        seen[key] = true;
        return true;
      });
  }

  async function ensurePackages(packages, py) {
    var requested = parsePackageList(packages);
    if (!requested.length) return;
    py = py || await ensurePyodide();
    var loads = packageLoads.get(py);
    if (!loads) { loads = Object.create(null); packageLoads.set(py, loads); }
    await Promise.all(requested.map(function (name) {
      var key = name.toLowerCase();
      if (!loads[key]) {
        loads[key] = globalThis.MathExerciseRuntime.transaction(py, function () {
          return py.loadPackage(name);
        }).catch(function (error) {
          delete loads[key];
          throw error;
        });
      }
      return loads[key];
    }));
  }

  var sympyLoading = null;
  // Resolves to the runtime on which SymPy and the checker helpers are ready.
  async function ensureSympy() {
    var py = await ensurePyodide();
    if (sympyRuntime === py) return py;
    if (!sympyLoading || sympyLoading.runtime !== py) {
      var loading = initializeSympy(py).then(function () { sympyRuntime = py; return py; },
        function (error) { if (sympyLoading === loading) sympyLoading = null; throw error; });
      loading.runtime = py;
      sympyLoading = loading;
    }
    return sympyLoading;
  }
  // Install ctm-checkers into this worker, never into the notebook.
  async function initializeSympy(py) {
    if (initialized.has(py)) return;
    await globalThis.MathExerciseRuntime.transaction(py, async function () {
      await py.loadPackage('sympy');
      await globalThis.MathExerciseRuntime.ensureGuard(py);
    });
    await globalThis.MathExerciseRuntime.ensureCheckers(py);
    initialized.add(py);
  }

  // ---------------------------------------------------------------------------
  // Legend
  // ---------------------------------------------------------------------------

  var LEGEND = L.legend;

  async function buildLegend(container, variables) {
    try { await ensureKatex(); }
    catch (error) { console.warn('math-exercise: showing input help without mathematical formatting', error); }
    var names = new Set(variables.split(/[,\s]+/));
    var rows = LEGEND.map(function (item) {
      // A declared letter denotes the variable here, even in the input help.
      var input = item[1];
      if (item[0] === 'e' && (names.has('e') || names.has('E'))) {
        input = names.has('e') ? (names.has('E') ? 'exp(1)' : 'E') : 'e';
      }
      if (item[0] === 'e^x' && names.has('e')) input = 'exp(x)';
      if (item[0] === 'i' && (names.has('i') || names.has('I'))) {
        input = names.has('i') ? (names.has('I') ? 'sqrt(-1)' : 'I') : 'i';
      }
      var math;
      try { math = katexLib.renderToString(item[0], { throwOnError: false }); }
      catch (e) { math = escHtml(item[0]); }
      return '<tr>'
        + '<td class="math-legend-math">'  + math + '</td>'
        + '<td><code class="math-legend-code">' + input + '</code></td>'
        + '<td class="math-legend-desc">'  + item[2] + '</td>'
        + '</tr>';
    }).join('');
    container.innerHTML =
      '<div class="math-legend-inner">'
      + '<p class="math-legend-ops">'
      + L.legendOps
      + '</p>'
      + '<table class="math-legend-table"><thead><tr>'
      + '<th>' + L.legendThExpr + '</th><th>' + L.legendThInput + '</th><th>' + L.legendThMeaning + '</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table>'
      + '</div>';
  }

  // ---------------------------------------------------------------------------
  // Convert low-level errors into localized, human-readable messages
  // ---------------------------------------------------------------------------

  function runtimeUnavailable(error) {
    return error && (error.workerFailed || error.code === 'python-runtime-unavailable' ||
      error.code === 'python-worker-missing' || error.code === 'pyodide-timeout');
  }

  // True when the checker refused the learner's text itself (it raises before
  // reading it), and not when the runtime was stopped, replaced or not loaded.
  function refusedStudentText(err, generated, student) {
    if (!err || err.cancelled || err.restarted || runtimeUnavailable(err)) return false;
    var msg = String(err && err.message || err);
    if (/did not finish loading|Failed to load|stopped by the learner/i.test(msg)) return false;
    if (/ValueError: SyntaxError: unsupported input\s*$/.test(msg)) return true;
    // Generated practice problems admit learner notation separately from keys.
    // Only learner-specific refusals count here, not failures in the model
    // answer, variable declaration, mode or runtime. Match the last exception,
    // rather than text from a source line inside the Python traceback.
    if (!generated) return false;
    if (/ValueError: (Unsupported learner mathematics|Learner expression is too large|Unsupported mathematical name|Unsupported learner syntax)\s*$/.test(msg)) return true;
    // This message is also used for a key; it identifies learner text only
    // when the submitted field itself exceeds the generated answer limit.
    return /ValueError: Invalid generated answer\s*$/.test(msg) && Array.from(student.trim()).length > 4096;
  }

  function uncheckableKeyMessage(raw) {
    return /^(This answer cannot be checked:|the key could not be evaluated$)/.test(String(raw || ''));
  }

  function friendlyError(raw) {
    if (runtimeUnavailable(raw)) return L.errRuntime;
    var msg = String(raw || '');
    if (/did not finish loading|Failed to load: https?:/.test(msg))
      return L.errRuntime;
    if (/stopped by the learner/i.test(msg))
      return L.errStopped;
    // The checker says the exercise itself cannot decide (the key cannot be read to the places asked for): not the learner's input.
    if (L.errNotCheckable && uncheckableKeyMessage(msg))
      return L.errNotCheckable;
    if (/SyntaxError/i.test(msg))
      return L.errSyntax;
    var nm = msg.match(/name ['"]([\w]+)['"] is not defined/);
    if (nm)
      return L.errUnknownName(nm[1]);
    if (/NameError/i.test(msg))
      return L.errNameGeneric;
    if (/ZeroDivisionError/i.test(msg) || /\bzoo\b/.test(msg))
      return L.errDivZero;
    if (/TypeError/i.test(msg))
      return L.errType;
    return L.errGeneric;
  }

  // ---------------------------------------------------------------------------
  // Task-text renderer. Pool exercises are rendered in the browser, so this
  // mirrors the scalar/vector/matrix parser in math-exercise.lua.
  // ---------------------------------------------------------------------------

  function splitTop(text, separator) {
    var parts = [], depth = 0, current = '';
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
      if (ch === separator && depth === 0) { parts.push(current.trim()); current = ''; }
      else current += ch;
    }
    parts.push(current.trim());
    return parts;
  }

  // The empty aria-label of a field becomes its accessible name once the
  // whole question is known (see nameFields).
  function scalarFieldHtml(fid, answer, vars, underscoreCount) {
    var base = ' id="' + fid + '" aria-label=""'
             + ' data-answer="' + escHtml(answer) + '"'
             + ' data-vars="'   + escHtml(vars)   + '"'
             + ' autocomplete="off" autocorrect="off" spellcheck="false"';
    if (underscoreCount >= 3) return '<textarea' + base + ' class="math-input math-input-large" rows="2"></textarea>';
    if (underscoreCount === 2) return '<input type="text"' + base + ' class="math-input math-input-medium">';
    return '<input type="text"' + base + ' class="math-input math-input-small">';
  }

  function matrixCellHtml(fid, answer, vars) {
    return '<input type="text" id="' + fid + '" aria-label=""'
         + ' data-answer="' + escHtml(answer) + '"'
         + ' data-vars="'   + escHtml(vars)   + '"'
         + ' autocomplete="off" autocorrect="off" spellcheck="false"'
         + ' class="math-input math-mat-cell">';
  }

  function buildVector(exerciseId, count, content, vars, vecdir) {
    var components = splitTop(content, ',');
    var ids = [], labels = [], cells = [];
    components.forEach(function (answer, index) {
      count++;
      var fid = exerciseId + '-f' + count;
      ids.push(fid);
      labels.push('v' + (index + 1));
      cells.push(matrixCellHtml(fid, answer, vars));
    });
    var rowClass = vecdir === 'row' ? ' math-vec-row' : '';
    return {
      html: '<span class="math-vec' + rowClass + '" style="--n:' + components.length + '">' + cells.join('') + '</span>',
      ids: ids, labels: labels, count: count
    };
  }

  function buildMatrix(exerciseId, count, content, vars) {
    var rows = splitTop(content, ';').map(function (row) { return splitTop(row, ','); });
    var columnCount = rows.length ? rows[0].length : 0;
    if (!columnCount || rows.some(function (row) { return row.length !== columnCount; })) {
      throw new Error('math-exercise: mat[...] rows must have the same number of columns');
    }
    var ids = [], labels = [], cells = [];
    rows.forEach(function (row, rowIndex) {
      row.forEach(function (answer, columnIndex) {
        count++;
        var fid = exerciseId + '-f' + count;
        ids.push(fid);
        labels.push('m' + (rowIndex + 1) + ',' + (columnIndex + 1));
        cells.push(matrixCellHtml(fid, answer, vars));
      });
    });
    return {
      html: '<span class="math-mat" style="--cols:' + columnCount + '">' + cells.join('') + '</span>',
      ids: ids, labels: labels, count: count
    };
  }

  var MAX_DYNAMIC_DIMENSION = 12;

  function parseDynamicMatrixSpec(content) {
    var raw = {};
    splitTop(content, ',').forEach(function (part) {
      var match = /^\s*([\w-]+)\s*=\s*(.*?)\s*$/.exec(part);
      if (!match || !match[2]) throw new Error('math-exercise: mat{...} entries must use key=value');
      if (Object.prototype.hasOwnProperty.call(raw, match[1]))
        throw new Error('math-exercise: duplicate mat{...} option ' + match[1]);
      raw[match[1]] = match[2];
    });
    var allowed = {
      name: true, rows: true, cols: true,
      'initial-rows': true, 'initial-cols': true,
      'min-rows': true, 'max-rows': true,
      'min-cols': true, 'max-cols': true,
    };
    Object.keys(raw).forEach(function (key) {
      if (!allowed[key]) throw new Error('math-exercise: unknown mat{...} option ' + key);
    });
    var name = raw.name || '';
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name))
      throw new Error('math-exercise: mat{...} requires name beginning with a letter');

    function integerOption(key, fallback) {
      if (raw[key] === undefined) return fallback;
      var value = Number(raw[key]);
      if (!Number.isInteger(value) || value < 0 || value > MAX_DYNAMIC_DIMENSION)
        throw new Error('math-exercise: ' + key + ' must be an integer from 0 to ' + MAX_DYNAMIC_DIMENSION);
      return value;
    }
    function axis(axisName) {
      if (raw[axisName] === undefined) throw new Error('math-exercise: mat{...} requires ' + axisName);
      if (raw[axisName] !== 'auto') {
        var fixed = integerOption(axisName, null);
        return { auto: false, initial: fixed, min: fixed, max: fixed };
      }
      var min = integerOption('min-' + axisName, 0);
      var max = integerOption('max-' + axisName, 8);
      if (min > max) throw new Error('math-exercise: min-' + axisName + ' cannot exceed max-' + axisName);
      var initial = integerOption('initial-' + axisName, Math.min(max, Math.max(1, min)));
      if (initial < min || initial > max)
        throw new Error('math-exercise: initial-' + axisName + ' must lie between min-' + axisName + ' and max-' + axisName);
      return { auto: true, initial: initial, min: min, max: max };
    }
    return { name: name, rows: axis('rows'), cols: axis('cols') };
  }

  function matrixEditorOptions(exerciseId, vars, onChange) {
    return {idPrefix:exerciseId, vars:vars, labels:L, zeroDimensions:'canonical', onChange:onChange};
  }

  function buildDynamicMatrix(exerciseId, content, vars, mode) {
    if (mode !== 'custom') throw new Error('math-exercise: mat{...} currently requires mode: custom');
    return window.MatrixInput.create(matrixEditorOptions(exerciseId,vars)).renderHTML(parseDynamicMatrixSpec(content));
  }

  function matchBalanced(text, position, open, close) {
    if (text.charAt(position) !== open) return null;
    var depth = 0;
    for (var i = position; i < text.length; i++) {
      if (text.charAt(i) === open) depth++;
      else if (text.charAt(i) === close && --depth === 0) return text.slice(position, i + 1);
    }
    return null;
  }

  // Raw exercise bodies bypass Pandoc's Markdown math handling. Normalize
  // paired dollar delimiters before inserting HTML so a page-level MathJax
  // pass cannot claim a bare \\begin{...} environment and strand the dollars.
  // Same placeholder as math-exercise.lua: a literal dollar becomes its own
  // element, so neither KaTeX auto-render nor MathJax treats it as a delimiter.
  var LITERAL_DOLLAR = '\uE024';
  var LITERAL_DOLLAR_HTML = '<span class="math-literal-dollar">$</span>';
  // A code span: the next backtick on the same line, with something between;
  // \` is a literal backtick. Returns the closing index or -1.
  function codeSpanEnd(s, i) {
    if (i > 0 && s.charAt(i - 1) === '\\') return -1;
    var k = s.indexOf('`', i + 1);
    if (k < 0 || k === i + 1) return -1;
    var newline = s.indexOf('\n', i + 1);
    return newline >= 0 && newline < k ? -1 : k;
  }

  function normalizeTaskMathDelimiters(text) {
    var output = '', position = 0;
    function unescapedAt(needle, start) {
      var found = text.indexOf(needle, start);
      while (found >= 0) {
        var slashes = 0;
        for (var i = found - 1; i >= 0 && text.charAt(i) === '\\'; i--) slashes++;
        if (slashes % 2 === 0) return found;
        found = text.indexOf(needle, found + needle.length);
      }
      return -1;
    }
    while (position < text.length) {
      var codeEnd = text.charAt(position) === '`' ? codeSpanEnd(text, position) : -1;
      if (codeEnd >= 0) {
        // A dollar inside a code span is literal.
        output += text.slice(position, codeEnd + 1); position = codeEnd + 1;
        continue;
      }
      if (text.charAt(position) === '$' && position > 0 && text.charAt(position - 1) === '\\') {
        // Escaped dollar: placeholder, turned into its own element after escaping.
        output = output.slice(0, -1) + LITERAL_DOLLAR; position++;
        continue;
      }
      if (text.charAt(position) !== '$') {
        output += text.charAt(position++);
        continue;
      }
      var display = text.slice(position, position + 2) === '$$';
      var delimiter = display ? '$$' : '$';
      var close = unescapedAt(delimiter, position + delimiter.length);
      if (close < 0) { output += text.charAt(position++); continue; }
      output += (display ? '\\[' : '\\(') + text.slice(position + delimiter.length, close) +
        (display ? '\\]' : '\\)');
      position = close + delimiter.length;
    }
    return output;
  }

  // Exercise text is Markdown-like plain text: HTML is shown as text (so a<b<c
  // in TeX stays intact), and outside math a small inline Markdown subset is
  // formatted: ***both***, **bold**, *italic*, `code`; \* and \` are literal; a
  // trailing backslash is a line break. Emphasis may contain math. Same rules
  // as inlineMarkdown()/proseHtml() in math-exercise.lua (parity test).
  var MATH_SLOT = '';   // stands for one math span while formatting
  var SPACE = /[ \t\r\n\f\v]/, WORD = /[A-Za-z0-9]/;

  function inlineMarkdown(s) {
    var out = '', i = 0, n = s.length;
    // Closing delimiter for emphasis opened just before `from`: on the same
    // line, not escaped, not after whitespace, not followed by another "*"
    // (or, for "*", by a letter or digit). Linear in the line length.
    function closing(delim, from) {
      if (from >= n || SPACE.test(s.charAt(from))) return -1;
      var newline = s.indexOf('\n', from); if (newline < 0) newline = n;
      var j = from + 1;
      for (;;) {
        var k = s.indexOf(delim, j);
        if (k < 0 || k >= newline) return -1;
        var next = s.charAt(k + delim.length), before = s.charAt(k - 1);
        if (next === '*' || before === '\\' || SPACE.test(before) || (delim === '*' && WORD.test(next))) j = k + 1;
        else return k;
      }
    }
    while (i < n) {
      var c = s.charAt(i), next = s.charAt(i + 1), k;
      if (c === '\\' && (next === '*' || next === '`')) { out += next; i += 2; }
      else if (c === '\\' && next === '\n') i++;   // Markdown hard line break: the newline already breaks the line
      else if (c === '`' && (k = codeSpanEnd(s, i)) >= 0) { out += '<code>' + s.slice(i + 1, k) + '</code>'; i = k + 1; }
      else if (s.slice(i, i + 3) === '***' && (k = closing('***', i + 3)) >= 0) {
        out += '<em><strong>' + inlineMarkdown(s.slice(i + 3, k)) + '</strong></em>'; i = k + 3;
      } else if (c === '*' && next === '*') {
        k = closing('**', i + 2);
        if (k >= 0) { out += '<strong>' + inlineMarkdown(s.slice(i + 2, k)) + '</strong>'; i = k + 2; }
        else { out += '**'; i += 2; }
      } else if (c === '*' && !(i > 0 && WORD.test(s.charAt(i - 1)))) {
        k = closing('*', i + 1);
        if (k >= 0) { out += '<em>' + inlineMarkdown(s.slice(i + 1, k)) + '</em>'; i = k + 1; }
        else { out += c; i++; }
      } else { out += c; i++; }
    }
    return out;
  }

  // A math span as the renderer must see it. The task's newlines become <br>
  // afterwards, and KaTeX's auto-render cannot match delimiters across
  // elements, so a line break inside math becomes a space (TeX treats both as
  // white space). A bare \begin{..}..\end{..} gets delimiters of its own,
  // which auto-render needs: inline for environments KaTeX allows in inline
  // math, display for the others.
  var INLINE_ENVIRONMENT = /^(?:[pbBvV]?matrix|smallmatrix|array|cases|aligned|gathered|split)\*?$/;
  function mathSpan(span, env) {
    span = span.replace(/\r?\n/g, ' ');
    if (!env) return span;
    return INLINE_ENVIRONMENT.test(env) ? '\\(' + span + '\\)' : '\\[' + span + '\\]';
  }

  // Escapes a run of exercise text and formats inline Markdown outside math
  // (\( \), \[ \], \begin{..} \end{..} after normalizeTaskMathDelimiters) and
  // outside code spans. Each math span is a slot while formatting, so emphasis
  // may contain math.
  function proseHtml(text) {
    var plain = '', maths = [], position = 0;
    while (position < text.length) {
      var c = text.charAt(position), codeEnd = c === '`' ? codeSpanEnd(text, position) : -1;
      var two = text.slice(position, position + 2);
      var env = /^\\begin\{([^}]*)\}/.exec(text.slice(position, position + 200));
      var closer = two === '\\(' ? '\\)' : two === '\\[' ? '\\]' : env ? '\\end{' + env[1] + '}' : null;
      if (codeEnd >= 0) { plain += text.slice(position, codeEnd + 1); position = codeEnd + 1; }
      else if (closer) {
        var close = text.indexOf(closer, position + 2);
        var stop = close >= 0 ? close + closer.length : text.length;
        maths.push(escHtml(mathSpan(text.slice(position, stop), env && env[1])));
        plain += MATH_SLOT;
        position = stop;
      } else { plain += c; position++; }
    }
    var index = 0;
    return inlineMarkdown(escHtml(plain)).replace(//g, function () { return maths[index++]; });
  }

  // The accessible name of each fixed answer field, as nameFields() in
  // math-exercise.lua: the author's field-labels, else the component or
  // cell, else "Answer" ("Answer field n" when there are several). ctm-libs
  // names the cells of a dynamic matrix. With several vectors or matrices,
  // `answers` gives each field the number of its answer (marker), which
  // its name starts with: "Answer field 2, Component 1", and "Answer field
  // 3" for a scalar field after them.
  function nameFields(html, fieldIds, structuralLabels, fieldLabels, answers) {
    fieldIds.forEach(function (fid, index) {
      var supplied = (fieldLabels || [])[index];
      var structural = localizeStructuralLabel(structuralLabels[index]);
      var number = answers ? answers[index] : index + 1;
      var name = typeof supplied === 'string' && supplied.trim() ? supplied.trim()
        : structural && answers ? L.feedbackFieldNumbered(number) + ', ' + structural
        : structural || (fieldIds.length === 1 ? L.feedbackFieldSingle : L.feedbackFieldNumbered(number));
      html = html.replace(' id="' + fid + '" aria-label=""', function () {
        return ' id="' + fid + '" aria-label="' + escHtml(name) + '"';
      });
    });
    return html;
  }

  function renderTaskText(text, exerciseId, vars, vecdir, mode, questionIsHtml, fieldLabels) {
    // Generated variants have already been rendered by Pandoc; preserve their
    // markup and source annotations. Ordinary exercise bodies are plain text.
    if (!questionIsHtml) text = normalizeTaskMathDelimiters(text);
    mode = mode || 'equivalent';
    var count = 0, fieldIds = [], structuralLabels = [], output = [], position = 0, prose = '';
    var dynamicNames = {}, answers = [], answerCount = 0, fixedStructures = 0;
    function flush() {
      if (prose) { output.push(questionIsHtml ? prose : proseHtml(prose)); prose = ''; }
    }
    while (position < text.length) {
      var scalar = /^_+\[/.exec(text.slice(position));
      var boundary = !scalar && (position === 0 || !/[\w]/.test(text.charAt(position - 1)));
      var vector = !scalar && boundary && text.slice(position, position + 4) === 'vec[';
      var matrix = !scalar && !vector && boundary && text.slice(position, position + 4) === 'mat[';
      var dynamicMatrix = !scalar && !vector && !matrix && boundary && text.slice(position, position + 4) === 'mat{';
      var headLength = scalar ? scalar[0].length : (vector || matrix || dynamicMatrix ? 4 : 0);
      var bracket = headLength && !dynamicMatrix ? matchBalanced(text, position + headLength - 1, '[', ']') : null;
      var brace = dynamicMatrix ? matchBalanced(text, position + headLength - 1, '{', '}') : null;
      var balanced = bracket || brace;

      // Task prose and TeX are text, never HTML (see proseHtml); generated
      // controls below remain markup. In particular, a<b<c must reach the
      // math renderer.
      if (!balanced) { prose += text.charAt(position++); continue; }
      flush();

      // Inside an answer marker an escaped dollar is a plain dollar.
      var content = balanced.slice(1, -1).split(LITERAL_DOLLAR).join('$'), rendered;
      if (scalar) {
        count++;
        var fid = exerciseId + '-f' + count;
        output.push(scalarFieldHtml(fid, content, vars, scalar[0].length - 1));
        fieldIds.push(fid);
        structuralLabels.push('');
        answers.push(++answerCount);
      } else if (vector || matrix) {
        rendered = vector
          ? buildVector(exerciseId, count, content, vars, vecdir)
          : buildMatrix(exerciseId, count, content, vars);
        output.push(rendered.html);
        fieldIds = fieldIds.concat(rendered.ids);
        structuralLabels = structuralLabels.concat(rendered.labels);
        count = rendered.count;
        answerCount++; fixedStructures++;
        rendered.ids.forEach(function () { answers.push(answerCount); });
      } else {
        var spec = parseDynamicMatrixSpec(content);
        if (dynamicNames[spec.name]) throw new Error('math-exercise: duplicate dynamic matrix name ' + spec.name);
        dynamicNames[spec.name] = true;
        rendered = buildDynamicMatrix(exerciseId, content, vars, mode);
        output.push(rendered.html);
        fieldIds = fieldIds.concat(rendered.ids);
        structuralLabels = structuralLabels.concat(rendered.labels);
        answerCount++;
        rendered.ids.forEach(function () { answers.push(answerCount); });
      }
      position += headLength - 1 + balanced.length;
    }
    flush();
    return {
      html: nameFields(output.join(''), fieldIds, structuralLabels, fieldLabels, fixedStructures > 1 ? answers : null)
        .split(LITERAL_DOLLAR).join(LITERAL_DOLLAR_HTML).replace(/\n/g, '<br>\n'),
      fieldIds: fieldIds,
      structuralLabels: structuralLabels
    };
  }

  // Pool questions are replaced on every draw. Save this draw's source before
  // typesetting, without answer keys; input ids remain for current field labels.
  function setQuestionContent(el, rendered) {
    el.dataset.mathExerciseSource = rendered.html.replace(/ data-answer="[^"]*"/g, '');
    el.innerHTML = rendered.html;
  }

  function localizeStructuralLabel(token) {
    if (!token) return '';
    if (/^v\d+$/.test(token)) return L.vecComponent(token.slice(1));
    var dynamicMatrix = /^dm:([A-Za-z][A-Za-z0-9_-]*):(\d+),(\d+)$/.exec(token);
    if (dynamicMatrix) return L.matrixCell(dynamicMatrix[1], dynamicMatrix[2], dynamicMatrix[3]);
    var matrix = /^m(\d+),(\d+)$/.exec(token);
    return matrix ? L.matCell(matrix[1], matrix[2]) : '';
  }

  function dynamicSpecFromElement(matrix) {
    return {
      name: matrix.dataset.matrixName,
      rows: {
        auto: matrix.dataset.autoRows === 'true',
        initial: Number(matrix.dataset.lastRows),
        min: Number(matrix.dataset.minRows),
        max: Number(matrix.dataset.maxRows),
      },
      cols: {
        auto: matrix.dataset.autoCols === 'true',
        initial: Number(matrix.dataset.lastCols),
        min: Number(matrix.dataset.minCols),
        max: Number(matrix.dataset.maxCols),
      },
    };
  }

  function collectDynamicMatrixInputs(root) {
    var inputs = {};
    root.querySelectorAll('.math-dynamic-mat').forEach(function (matrix) {
      var name = matrix.dataset.matrixName;
      if (matrix.parentElement.matrixInput) {
        var value = matrix.parentElement.matrixInput.read();
        value.raw = value.raw.map(function (raw) { return raw.trim(); });
        inputs[name] = value; return;
      }
      var rows = Number(matrix.dataset.rows), cols = Number(matrix.dataset.cols);
      var raw = [];
      for (var row = 1; row <= rows; row++) {
        for (var column = 1; column <= cols; column++) {
          var selector = 'input[data-matrix-row="' + row + '"][data-matrix-column="' + column + '"]';
          var input = matrix.querySelector(selector);
          raw.push(input ? input.value.trim() : '');
        }
      }
      inputs[name] = { type: 'matrix', rows: rows, cols: cols, raw: raw };
    });
    return inputs;
  }

  function resizedDynamicMatrixShape(matrix, spec, action) {
    return window.MatrixInput.create({zeroDimensions:'canonical'}).resizedShape(matrix, spec, action);
  }

  function initializeDynamicMatrices(root, exerciseId, vars, onChange) {
    var wraps = root.querySelectorAll('.math-dynamic-matrix-wrap');
    var names = Object.create(null);
    // Validate the complete question before attaching any editors or handlers.
    wraps.forEach(function (wrap) {
      var matrix = wrap.querySelector('.math-dynamic-mat');
      if (!matrix) return;
      var name = matrix.dataset.matrixName;
      if (names[name]) throw new Error('math-exercise: duplicate dynamic matrix name ' + name);
      names[name] = true;
    });
    wraps.forEach(function (wrap) {
      window.MatrixInput.create(matrixEditorOptions(exerciseId,vars,onChange)).mount(wrap);
    });
  }

  // ---------------------------------------------------------------------------
  // External response bridge
  //
  // Sandboxed JSXGraph data-URL iframes have an opaque origin, so the parent
  // cannot read their DOM directly. The transport therefore uses postMessage,
  // validates the responding window/request id, and otherwise leaves the JSON
  // payload completely application-defined.
  // ---------------------------------------------------------------------------

  var ASSESSMENT_PROTOCOL = 'jsxgraph-quarto-assessment';
  var ASSESSMENT_VERSION = 1;
  var MAX_ASSESSMENT_JSON_BYTES = 1024 * 1024;
  var assessmentSequence = 0;

  function notifyExternalLayout(iframe) {
    if (!iframe || iframe.tagName !== 'IFRAME' || !iframe.contentWindow) return false;
    iframe.contentWindow.postMessage({
      protocol: ASSESSMENT_PROTOCOL,
      version: ASSESSMENT_VERSION,
      type: 'layout',
      assessmentId: iframe.id
    }, '*');
    return true;
  }

  function scheduleExternalLayout(iframe) {
    notifyExternalLayout(iframe);
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () {
        notifyExternalLayout(iframe);
        window.requestAnimationFrame(function () { notifyExternalLayout(iframe); });
      });
    } else {
      window.setTimeout(function () { notifyExternalLayout(iframe); }, 0);
    }
  }

  function requestExternalResponse(sourceSpec, includeAI) {
    var match = /^jsxgraph:(.+)$/.exec(sourceSpec || '');
    if (!match) return Promise.reject(new Error('Unsupported response source: ' + sourceSpec));
    var iframeId = match[1].trim();
    var iframe = document.getElementById(iframeId);
    if (!iframe || iframe.tagName !== 'IFRAME' || !iframe.contentWindow) {
      return Promise.reject(new Error('JSXGraph response iframe not found: ' + iframeId));
    }

    var requestId = 'math-exercise-' + Date.now() + '-' + (++assessmentSequence);
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = window.setTimeout(function () {
        finish(new Error('Timed out waiting for JSXGraph response: ' + iframeId));
      }, 5000);

      function finish(err, value) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        if (err) reject(err); else resolve(value);
      }

      function onMessage(event) {
        if (event.source !== iframe.contentWindow) return;
        var message = event.data;
        if (!message || message.protocol !== ASSESSMENT_PROTOCOL ||
            message.version !== ASSESSMENT_VERSION || message.type !== 'response' ||
            message.requestId !== requestId || message.assessmentId !== iframeId) return;
        if (message.error) {
          finish(new Error(String(message.error)));
          return;
        }
        try {
          var serialized = JSON.stringify(message.payload);
          if (typeof serialized !== 'string') throw new Error('Assessment response is not JSON-serializable');
          var byteLength = typeof TextEncoder !== 'undefined'
            ? new TextEncoder().encode(serialized).length
            : serialized.length;
          if (byteLength > MAX_ASSESSMENT_JSON_BYTES) {
            throw new Error('Assessment response exceeds the 1 MB transport limit');
          }
          finish(null, { response: message.payload, ai: message.ai || null });
        } catch (err) {
          finish(err);
        }
      }

      window.addEventListener('message', onMessage);
      iframe.contentWindow.postMessage({
        protocol: ASSESSMENT_PROTOCOL,
        version: ASSESSMENT_VERSION,
        type: 'request',
        assessmentId: iframeId,
        requestId: requestId,
        includeAI: !!includeAI
      }, '*');
    });
  }

  async function collectCustomResponse(fieldIds, opts, includeAI, structuredInputs) {
    if (opts.responseSource) return requestExternalResponse(opts.responseSource, includeAI);
    var values = fieldIds.map(function (id) {
      var el = document.getElementById(id);
      return el ? el.value.trim() : '';
    });
    var hasStructuredInput = structuredInputs && Object.keys(structuredInputs).length > 0;
    var response = { kind: 'expressions', raw: values, inputs: structuredInputs || {} };
    if ((!values.length && !hasStructuredInput) || values.some(function (value) { return value === ''; })) {
      return { empty: true, response: response, ai: null };
    }
    return { response: response, ai: null };
  }

  function externalAISummary(ai) {
    if (!ai || ai.summary === undefined || ai.summary === null) return '';
    var text = typeof ai.summary === 'string' ? ai.summary : JSON.stringify(ai.summary);
    return String(text || '').slice(0, 4000);
  }

  function normalizedAssessmentStatus(value) {
    if (value === true) return 'correct';
    if (value === false) return 'incorrect';
    if (typeof value === 'number') return value >= 1 - 1e-9 ? 'correct' : (value <= 1e-9 ? 'incorrect' : 'partial');
    var status = String(value || '').toLowerCase();
    if (status === 'wrong') return 'incorrect';
    return /^(correct|dependent|partial|incorrect|empty|invalid)$/.test(status) ? status : '';
  }

  // The one grade of an exercise, from the safe result of each field (see
  // safeResult): the percentage on the screen and the result that is saved
  // both come from here. A blank field and a field that could not be read (a
  // typing error such as 7+) both earn zero; the other fields keep their
  // share. The grade is invalid only when no field could be checked at all
  // (every field blank or unreadable): that is not an attempt. `score` runs
  // from 0 to 1 and `percent` is the rounded score.
  function aggregateResults(results, options) {
    options = options || {};
    // A field whose KEY cannot be checked (`notCheckable`) is the exercise's problem, not the learner's: it is left out of the
    // grade, as zero and in the total alike. A blank or unreadable answer earns zero.
    var graded = results.filter(function (result) { return !(result && result.notCheckable); });
    var checked = 0, correct = 0, total = 0;
    graded.forEach(function (result) {
      var status = result && result.status;
      if (!/^(correct|partial|incorrect|dependent)$/.test(status)) return;   // blank, unreadable: zero
      checked++;
      var score = typeof result.score === 'number' && Number.isFinite(result.score)
        ? Math.min(1, Math.max(0, result.score)) : status === 'correct' ? 1 : 0;
      if (status === 'correct') correct++;
      total += score;
    });
    var score = checked ? total / graded.length : 0;
    if (checked && !options.partialCredit && !options.custom && score < 1) score = 0;
    var status = !checked ? 'invalid' : score >= 1 ? 'correct' : score > 0 ? 'partial' : 'wrong';
    if (checked && options.custom) {
      status = graded[0].status === 'correct' ? 'correct' : graded[0].status === 'partial' ? 'partial' : 'wrong';
    }
    // `complete`: there is a grade to show (at least one field was checked).
    return {status: status, score: score, percent: Math.round(100 * score), complete: checked > 0, correct: correct, count: graded.length};
  }

  function structuredGroupStatus(assessment, name, axis, index) {
    var matrix = assessment && assessment[name];
    var values = matrix && matrix[axis];
    return Array.isArray(values) ? normalizedAssessmentStatus(values[index - 1]) : '';
  }

  function applyCustomAssessment(questionDiv, result) {
    var assessment = result.assessment || {};
    questionDiv.querySelectorAll('.math-dynamic-matrix-wrap').forEach(function (wrap) {
      if (!wrap.matrixInput) return;
      var matrix = assessment[wrap.dataset.matrixName] || {};
      var shape = wrap.matrixInput.read();
      function axisStatuses(values, bound) {
        return Array.isArray(values) ? values.slice(0, bound).map(normalizedAssessmentStatus) : [];
      }
      wrap.matrixInput.setState({
        status: result.status === 'wrong' ? 'incorrect' : result.status,
        rows: axisStatuses(matrix.rows, shape.rows),
        columns: axisStatuses(matrix.columns, shape.cols),
      });
    });
    questionDiv.querySelectorAll('input.math-input').forEach(function (input) {
      if (input.dataset.dynamicMatrixName && input.closest('.math-dynamic-matrix-wrap').matrixInput) return;
      input.classList.remove('math-input-ok', 'math-input-dependent', 'math-input-partial', 'math-input-wrong', 'math-input-err');
      var status = '';
      if (input.dataset.dynamicMatrixName) {
        status = structuredGroupStatus(
          assessment, input.dataset.dynamicMatrixName, 'columns', Number(input.dataset.matrixColumn)
        ) || structuredGroupStatus(
          assessment, input.dataset.dynamicMatrixName, 'rows', Number(input.dataset.matrixRow)
        );
      }
      status = status || result.status;
      if (status === 'correct') input.classList.add('math-input-ok');
      else if (status === 'dependent') input.classList.add('math-input-dependent');
      else if (status === 'partial') input.classList.add('math-input-partial');
      else if (status === 'error' || status === 'invalid') input.classList.add('math-input-err');
      else if (status !== 'empty') input.classList.add('math-input-wrong');
    });
  }

  function structuredAssessmentXml(structuredAssessment) {
    return Object.keys(structuredAssessment || {}).map(function (name) {
      var assessment = structuredAssessment[name];
      var groups = [];
      ['rows', 'columns'].forEach(function (axis) {
        var values = assessment && assessment[axis];
        if (!Array.isArray(values)) return;
        values.forEach(function (value, index) {
          var status = normalizedAssessmentStatus(value);
          if (status) groups.push('<' + axis.slice(0, -1) + ' index="' + (index + 1) +
            '" status="' + status + '"/>');
        });
      });
      return groups.length ? '<matrix name="' + promptXmlEsc(name) + '">' + groups.join('') + '</matrix>' : '';
    }).filter(Boolean).join('\n');
  }

  function expressionAnswersXml(responses, structuredInputs) {
    var parts = responses.filter(function (field) {
      return !(field.element && field.element.dataset.dynamicMatrixName);
    }).map(function (field) {
      return '<field label="' + promptXmlEsc(field.label) + '">' +
        promptXmlEsc(field.value) + '</field>';
    });
    Object.keys(structuredInputs || {}).forEach(function (name) {
      var matrix = structuredInputs[name];
      var entries = [];
      for (var row = 0; row < matrix.rows; row++) {
        var values = matrix.raw.slice(row * matrix.cols, (row + 1) * matrix.cols);
        entries.push('<row index="' + (row + 1) + '">' +
          values.map(function (value, column) {
            return '<entry column="' + (column + 1) + '">' + promptXmlEsc(value) + '</entry>';
          }).join('') + '</row>');
      }
      parts.push('<matrix name="' + promptXmlEsc(name) + '" rows="' + matrix.rows +
        '" columns="' + matrix.cols + '">' + entries.join('') + '</matrix>');
    });
    return parts.join('\n');
  }

  // ---------------------------------------------------------------------------
  // SymPy checker
  // ---------------------------------------------------------------------------

  // One request per check (ctm-checkers docs/api.md: the values math-exercise
  // 0.10 set as `_math_*` globals, under their names without `_math_`),
  // through ctm-libs' MathExerciseRuntime.callCheckers, which installs
  // ctm-checkers again and repeats a call once when learner code removed it.
  // form_credit: a number from 0 to 1, else 0.5 (the default of
  // `form-credit`, also for api.checkField without formCredit; JSON has no
  // NaN). setupCell reads data-form-credit through it too.
  function finiteCredit(value) {
    var credit = Number(value);
    return Number.isFinite(credit) && credit >= 0 && credit <= 1 ? credit : 0.5;
  }
  // check-domain: the point where the answer and the correct answer differ in being defined ("x = 1"), in plain words. The texts are in
  // ctm-libs' catalogue; a ctm-libs from before them gets the English text.
  // A decimal point of the checker (1.414) in the number format of the page language (1,414 on a Norwegian or German page).
  function pointNumber(text) {
    if (!/^-?\d+\.\d+$/.test(text)) return text;
    try {
      var part = new Intl.NumberFormat(ME_CFG.lang).formatToParts(1.1).filter(function (p) { return p.type === 'decimal'; })[0];
      return part ? text.replace('.', part.value) : text;
    } catch (error) { return text; }
  }
  function answerHint(res) {
    var text = res.hint === 'missing-times' && res.name ? L.hintMissingTimes(res.name) : '';
    return text ? '<br> <span class="math-fb-note">' + escHtml(text) + '</span>' : '';
  }
  function domainNote(res) {
    var d = res && res.domain;
    if (!d || !Array.isArray(d.point) || !d.point.length) return '';
    var point = d.point.map(function (pair) { var v = String(pair[1]); return escHtml(String(pair[0])) + (v.charAt(0) === '\u2248' ? ' \u2248 ' + escHtml(pointNumber(v.slice(1).trim())) : ' = ' + escHtml(pointNumber(v))); }).join(', ');
    var gap = L.resDomainGap, extra = L.resDomainExtra;
    var text = d.answer_defined
      ? (typeof extra === 'function' ? extra(point) : 'Your answer is defined at ' + point + ', but the correct answer is not.')
      : (typeof gap === 'function' ? gap(point) : 'Your answer is not defined at ' + point + ', but the correct answer is.');
    // Keep a space after the line break for the live region that reads this as one line.
    return '<br> <span class="math-fb-domain">' + text + '</span>';
  }
  function callCheckers(py, name, request, onStart) {
    return globalThis.MathExerciseRuntime.callCheckers(py, 'math_exercise.' + name, request, undefined, {onStart: onStart});
  }

  // A check is one request through ctm-libs' callCheckers, which runs the
  // checks of one runtime one after another (the request is one global
  // there). There is no queue for the whole page: a runtime that hangs holds
  // up no check on the next one (after a restart). The answer and the
  // options are copied when the check is asked for.
  function checkField(el, mode, opts, onStart) {var field={value:el.value,dataset:Object.assign({},el.dataset)}, options=JSON.parse(JSON.stringify(opts||{}));return checkFieldNow(field,mode,options,onStart);}
  function checkCustom(response, opts, onStart, attempt) {var answer=JSON.parse(JSON.stringify(response)),options=JSON.parse(JSON.stringify(opts));return checkCustomNow(answer,options,onStart,attempt);}
  async function checkFieldNow(el, mode, opts, onStart) {
    var val = el.value.trim();
    opts = opts || {};
    var empty = { status: 'empty', score: 0.0 };
    var canCheckKey = !opts.generated && mode !== 'string' && mode !== 'string_ci';
    if (!val && !(canCheckKey && opts.checkBlankKeys)) return empty;
    if (canCheckKey && !(el.dataset.answer || '').trim())
      return {status: 'error', message: 'the key could not be evaluated'};
    return runOnCurrentRuntime(async function (py) {
      var result = JSON.parse(await callCheckers(py, 'check', {
        ...(opts.generated ? {generated: true, learner: true} : {}),
        student:   val,
        correct:   el.dataset.answer || '',
        vars:      el.dataset.vars   || '',
        mode:      mode || 'equivalent',
        ...(opts.forbidCalls ? {forbid_calls: opts.forbidCalls} : {}),
        reject:    opts.reject    || '',
        tolerance: opts.tolerance || '',
        decplaces: opts.decplaces || '',
        sigfigs:   opts.sigfigs   || '',
        form:      opts.form      || '',
        partial_credit: !!opts.partialCredit,
        form_credit: finiteCredit(opts.formCredit),
        // The options that most exercises do not use are sent only when set, so that the request of every other exercise is as before.
        ...(opts.varKinds ? {var_kinds: opts.varKinds} : {}),
        ...(opts.checkDomain ? {check_domain: true} : {}),
        ...(opts.decimals === 'exact' ? {decimals: 'exact'} : {}),
      }, onStart));
      // An empty request checks the key alone. Older checkers can give a
      // syntax error for an empty answer, which must still count as blank.
      return val || uncheckableKeyMessage(result.message) ? result : empty;
    });
  }

  // A failed or stopped operation is not replayed: the next explicit Check
  // uses a fresh worker after a stop or a worker failure.
  var SLOW_CHECK_MS = (typeof window !== 'undefined' && window.__mathExerciseSlowCheckMs) ||
    (Number(ME_CFG.stopAfter) > 0 ? Number(ME_CFG.stopAfter) * 1000 : 20000);
  async function runOnCurrentRuntime(run, packages, prepare) {
    var session = normalWorker();
    prepare = prepare || ensureSympy;
    return Promise.race([prepare().then(function (py) {
      if (session.closed) throw cancelledError();
      return run(py);
    }), session.cancelled]);
  }
  function prepareRuntime(packages) {
    return runOnCurrentRuntime(function (py) { return ensurePackages(packages, py); });
  }

  // The drag-and-drop input is graded by ctm-checkers' pure-Python checker (parsons.check): no SymPy is loaded for it.
  var lightRuntime = null, lightLoading = null;
  async function ensureLight() {
    var py = await ensurePyodide();
    if (lightRuntime === py) return py;
    if (!lightLoading || lightLoading.runtime !== py) {
      var loading = globalThis.MathExerciseRuntime.transaction(py, function () { return globalThis.MathExerciseRuntime.ensureGuard(py); })
        .then(function () { return globalThis.MathExerciseRuntime.ensureCheckers(py); })
        .then(function () { lightRuntime = py; return py; },
          function (error) { if (lightLoading === loading) lightLoading = null; throw error; });
      loading.runtime = py;
      lightLoading = loading;
    }
    return lightLoading;
  }
  function runOnLightRuntime(run) {
    return runOnCurrentRuntime(run, undefined, ensureLight);
  }
  function parsonsRequest(spec, read, opts) {
    return {
      mode: 'parsons', student: read.json,
      parsons: {keys: spec.items.map(function (item) { return item.key; }), columns: spec.columns || null, rows: spec.rows || null, headers: spec.headers || null, clone: !!spec.clone},
      answer: spec.answer || '', depends: spec.depends || '', partial: !!opts.partialCredit, compare: spec.compare || ''
    };
  }
  function parsonsIsEmpty(read) {
    return !read.used.some(function (column) { return column.some(function (cell) { return cell.length > 0; }); });
  }
  // The arrangement of one input as plain text for the AI feedback request: what the learner sees (the items' text, TeX kept as TeX, the
  // column headers and the row names, the order of each list) and the items not used, never the internal keys alone. An empty arrangement is ''.
  function parsonsAnswerText(spec, read) {
    if (!read || parsonsIsEmpty(read)) return '';
    var byKey = {};
    spec.items.forEach(function (item) { byKey[item.key] = item.text ? normalizeTaskMathDelimiters(item.text) : item.key; });
    function textOf(key) { return Object.prototype.hasOwnProperty.call(byKey, key) ? byKey[key] : String(key); }
    function listOf(keys) { return keys.map(textOf).join('; '); }
    var lines = [], columns = read.used, headers = spec.headers || [];
    if (read.mode === 'proof' || (!spec.columns && !spec.rows)) {
      lines.push('Placed, in order:');
      (columns[0] && columns[0][0] || []).forEach(function (key, i) { lines.push((i + 1) + '. ' + textOf(key)); });
    } else if (read.mode === 'grid' || spec.rows) {
      var index = spec.index || [];
      var rows = columns[0] ? columns[0].length : 0;
      for (var r = 0; r < rows; r++) {
        var cells = columns.map(function (column, c) {
          return (headers[c] || 'Column ' + (c + 1)) + ': ' + (column[r].length ? listOf(column[r]) : '(empty)');
        });
        var rowName = index[r + 1] ? ' (' + index[r + 1] + ')' : '';
        lines.push('Row ' + (r + 1) + rowName + ' - ' + cells.join(' | '));
      }
    } else {
      columns.forEach(function (column, c) {
        var keys = column[0] || [];
        lines.push((headers[c] || 'Column ' + (c + 1)) + ': ' + (keys.length ? listOf(keys) : '(empty)'));
      });
    }
    // With clone every item stays available, so the pool says nothing about the answer.
    if (!spec.clone && read.available && read.available.length) lines.push('Not used: ' + listOf(read.available));
    return lines.join('\n');
  }
  // One input of the question against its model answer; an error of the checker is a result, as for the other inputs.
  async function checkParsons(spec, read, opts, onStart) {
    if (parsonsIsEmpty(read)) return {status: 'empty', score: 0};
    var request = JSON.parse(JSON.stringify(parsonsRequest(spec, read, opts)));
    try {
      return await runOnLightRuntime(async function (py) {
        return JSON.parse(await globalThis.MathExerciseRuntime.callCheckers(py, 'parsons.check', request, undefined, {onStart: onStart}));
      });
    } catch (error) {
      if (error && (error.cancelled || error.restarted || error.workerFailed)) throw error;
      return {status: 'error', score: 0, message: String(error && error.message || error)};
    }
  }
  // The text of the checker's assessment in the page's language.
  function parsonsFeedback(result) {
    var T = parsonsLabels(), a = result.assessment || {}, out = [];
    function say(key, values, fallback) {
      var value = T && T[key];
      return typeof value === 'function' ? value.apply(null, values) : fallback;
    }
    if (a.kind === 'order' && a.distance > 0) out.push(say('feedbackChanges', [a.distance], 'Steps to change: ' + a.distance + '.'));
    if (a.kind === 'dependencies') (a.problems || []).forEach(function (problem) {
      if (problem.problem === 'missing') out.push(say('feedbackMissing', [problem.keys.join(', ')], 'Missing steps: ' + problem.keys.join(', ') + '.'));
      else if (problem.problem === 'extra') out.push(say('feedbackExtra', [problem.keys.join(', ')], 'Steps that do not belong: ' + problem.keys.join(', ') + '.'));
      else out.push(say('feedbackMust', [problem.before, problem.after], problem.before + ' must come before ' + problem.after + '.'));
    });
    if (a.total && a.kind !== 'order' && a.kind !== 'dependencies' && result.status !== 'correct') {
      out.push(say('feedbackPlaced', [a.right, a.total], 'Placed correctly: ' + a.right + ' of ' + a.total + '.'));
    }
    return out.join(' ');
  }
  var parsonsTable = null;
  function parsonsLabels() {
    if (!parsonsTable) { try { parsonsTable = CTMLocales.table('parsons', ME_CFG.lang); } catch (error) { parsonsTable = {}; } }
    return parsonsTable;
  }
  // The item text of the input: the page's escaping and inline Markdown (proseHtml), math as in the question.
  function renderParsonsItem(el, text) {
    el.innerHTML = proseHtml(normalizeTaskMathDelimiters(text)).split(LITERAL_DOLLAR).join(LITERAL_DOLLAR_HTML);
    // What a screen reader is told of the item is its text before the typesetting (the glyphs of the typeset formula make poor words), without
    // the delimiters of the formulas. The widget reads it from data-text.
    el.setAttribute('data-text', (el.textContent || '').replace(/\\[()[\]]|\$/g, '').replace(/\s+/g, ' ').trim());
    renderMathInQuestion(el);
  }
  function parsonsWidgetSpec(spec, label) {
    return {
      name: spec.name, label: label, items: spec.items.map(function (item) { return {key: item.key, text: item.text}; }),
      columns: spec.columns || undefined, rows: spec.rows || undefined, headers: spec.headers || undefined,
      availableHeader: spec['available-header'] || undefined, index: spec.index || undefined,
      transpose: !!spec.transpose, clone: !!spec.clone,
      itemHeight: spec['item-height'] || undefined, itemWidth: spec['item-width'] || undefined,
      width: spec.width || undefined, height: spec.height || undefined, aspectRatio: spec['aspect-ratio'] || undefined
    };
  }

  async function checkCustomNow(response, opts, onStart, attempt) {
    if (opts.variant && !opts.questionContext) {
      if (!response || typeof response !== 'object' || Array.isArray(response)) throw new Error('Generated custom responses must be objects');
      response = Object.assign({}, response, {variant: opts.variant});
    }
    return runPrivate(async function (py) {
      await prepareCustom(py, opts);
      customReady = true;
      var request = {
        response: response,
        ...(opts.generated ? {generated: true, learner: true} : {}),
        vars:     opts.vars || '',
        checker:  opts.checker || '',
      };
      if (opts.questionContext) request.question_context = opts.questionContext;
      else if (opts.givens) request.givens = opts.givens;
      return JSON.parse(await callCheckers(py, 'check_custom', request, onStart));
    }, attempt);
  }

  async function prepareCustom(py, opts) {
    await initializeSympy(py);
    var packages = opts.packages || [];
    // Use the build-time import scan for this exercise, not the page union.
    try {
      var entry = document.getElementById('ctm-python-preload');
      var groups = entry && JSON.parse(entry.textContent).groups || {};
      packages = packages.concat(groups['math-exercise-' + opts.packageGroup] || []);
    } catch (error) { /* explicit packages are still loaded */ }
    await ensurePackages(packages.filter(function (p) { return p.toLowerCase() !== 'sympy'; }), py);
    // Older builds have no named group; the current checker can still load
    // its ordinary imports before it executes.
    if (py.loadPackagesFromImports && opts.checker) await py.loadPackagesFromImports(opts.checker);
  }

  // Domain extraction delegates shared context and math-safe serialization.
  // Without ai-feedback on the page (feedback off) a plain text snapshot is
  // enough: these texts only detect edits and build feedback requests.
  function contextText(root, labels) {
    if (window.AIFeedback) return window.AIFeedback.contextText(root, labels);
    return root ? root.textContent.trim() : '';
  }
  function questionText(cell, ids, label) {
    if (window.AIFeedback) return window.AIFeedback.questionText(cell, ids, label);
    var question = cell.querySelector('.math-exercise-question');
    return question ? question.textContent.trim() : '';
  }
  function resolveContexts(cell) {
    var text = '';
    try { text = JSON.parse(cell.dataset.context || '""'); } catch (_) {}
    var materials = window.AIFeedback.contextMaterials({mode:cell.dataset.contextMode || 'auto', refs:cell.dataset.contextRefs || '', text}, cell);
    var authoredContext = '';
    try { authoredContext = JSON.parse(cell.dataset.contextText || '""'); } catch (_) {}
    if (cell.dataset.contextMode !== 'none' && authoredContext) {
      materials.push({id:cell.dataset.label + '-context-text', title:'Authored context', text:authoredContext});
    }
    var current = cell.mathExercise?.getVariant();
    var variantContext = cell.mathExercise?.getVariantContext
      ? cell.mathExercise.getVariantContext() : current && current.context;
    if (cell.dataset.contextMode !== 'none' && variantContext) {
      materials.push({id:cell.dataset.label + '-variant', title:'Variant context', text:variantContext});
    }
    return materials;
  }

  // ---------------------------------------------------------------------------
  // Exercise cell setup
  // ---------------------------------------------------------------------------

  function setupVariantReview(cell, generated) {
    var panel=document.createElement('details');panel.className='math-variant-review ai-feedback-ignore';
    var summary=document.createElement('summary');summary.textContent='Review variants ('+generated.variants.length+')'+(generated.staleReview?' — previous approval is outdated':'');panel.append(summary);
    var runners=[], table=document.createElement('table'), selected=new Set(generated.variants.filter(v=>v.included).map(v=>v.id));
    var heading=document.createElement('tr');['Include','Variant','Parameters','Tests'].forEach(function(text){var th=document.createElement('th');th.textContent=text;heading.append(th);});table.append(heading);
    generated.variants.forEach(function(record,index){
      var tr=document.createElement('tr'),choose=document.createElement('td'),input=document.createElement('input');input.type='checkbox';input.checked=selected.has(record.id);input.setAttribute('aria-label','Include '+record.id);
      input.addEventListener('change',function(){if(input.checked)selected.add(record.id);else selected.delete(record.id);});choose.append(input);tr.append(choose);
      var label=document.createElement('td'),inspect=document.createElement('button');inspect.type='button';inspect.textContent=(index+1)+' · '+record.id;inspect.addEventListener('click',function(){cell.mathExercise.selectVariant(record.id);});label.append(inspect);tr.append(label);
      var params=document.createElement('td');params.textContent=JSON.stringify(record.parameters);tr.append(params);
      var tests=document.createElement('td'),run=document.createElement('button');run.type='button';run.textContent=record.tests.length?'Run '+record.tests.length+' tests':'No authored tests';run.disabled=!record.tests.length;
      var result=document.createElement('span');result.setAttribute('role','status');
      var runTests=async function(){
        run.disabled=true;result.textContent=' Running…';
        try{
          for(var fixture of record.tests){
            var actual=(await cell.mathExercise.checkFixture(record,fixture)).map(x=>x.status);
            var expected=Array.isArray(fixture.expected)?fixture.expected:[fixture.expected];
            if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error((fixture.name||'Fixture')+': expected '+expected+', got '+actual);
          }
          result.textContent=' Passed';
        }catch(error){result.textContent=' Failed: '+error.message;}finally{run.disabled=false;}
      };run.addEventListener('click',runTests);if(record.tests.length)runners.push(runTests);tests.append(run,result);tr.append(tests);table.append(tr);
    });panel.append(table);
    var runAll=document.createElement('button');runAll.type='button';runAll.textContent='Run all authored tests';runAll.disabled=!runners.length;
    runAll.addEventListener('click',async function(){runAll.disabled=true;try{for(var run of runners)await run();}finally{runAll.disabled=false;}});panel.append(runAll);
    var exportButton=document.createElement('button');exportButton.type='button';exportButton.textContent='Copy selection';
    var output=document.createElement('textarea');output.rows=5;output.readOnly=true;output.setAttribute('aria-label','Selection options to replace in the exercise QMD');
    exportButton.addEventListener('click',function(){
      if(!selected.size){output.value='Select at least one variant.';return;}
      output.value='#| reviewed-fingerprint: '+generated.fingerprint+'\n#| include-variants: '+JSON.stringify(Array.from(selected).sort())+'\n';
      output.focus();output.select();
      if(navigator.clipboard)navigator.clipboard.writeText(output.value).catch(function(){});
    });panel.append(exportButton,output);cell.append(panel);
  }

  function setupCell(cell) {
    if (cell._mathExerciseSetup) return;
    var vars   = cell.dataset.vars   || '';
    var mode   = cell.dataset.mode   || 'equivalent';
    var reject = cell.dataset.reject || '';
    var label  = cell.dataset.label  || cell.id;
    var vecdir = cell.dataset.vecdir || 'col';
    var configuredFieldLabels = [];
    try { configuredFieldLabels = JSON.parse(cell.dataset.fieldLabels || '[]'); } catch (e) {}
    var structuralFieldLabels = [];
    try { structuralFieldLabels = JSON.parse(cell.dataset.structuralFieldLabels || '[]'); } catch (e) {}
    var checker = '', givens = '';
    try { checker = JSON.parse(cell.dataset.checker || '""'); } catch (e) {}
    try { givens = JSON.parse(cell.dataset.givens || '""'); } catch (e) {}
    var packages = [];
    try { packages = JSON.parse(cell.dataset.packages || '[]'); } catch (e) {}
    var formCredit = finiteCredit(cell.dataset.formCredit || '0.5');
    var checkOpts = {
      generated: cell.dataset.similarGenerated === "true",
      reject:    reject,
      forbidCalls: cell.dataset.forbidCalls || '',
      tolerance: cell.dataset.tolerance || '',
      decplaces: cell.dataset.decplaces || '',
      sigfigs:   cell.dataset.sigfigs   || '',
      form:      cell.dataset.form      || '',
      varKinds:  cell.dataset.varKinds  || '',
      checkDomain: cell.dataset.checkDomain === 'true',
      decimals:  cell.dataset.decimals  || 'close',
      vars:       vars,
      checker:    checker,
      givens:     givens,
      packages:   packages,
      packageGroup: label,
      responseSource: cell.dataset.response || '',
      partialCredit: cell.dataset.partialCredit === 'true',
      formCredit: formCredit
    };

    if (cell.dataset.embedResponse === 'true' && checkOpts.responseSource.indexOf('jsxgraph:') === 0) {
      var assessmentId = checkOpts.responseSource.slice('jsxgraph:'.length);
      var responseFrame = document.getElementById(assessmentId);
      var responseSlot = cell.querySelector('.math-exercise-response-slot');
      if (responseFrame && responseFrame.tagName === 'IFRAME' && responseSlot) {
        responseSlot.appendChild(responseFrame);
        responseFrame.addEventListener('load', function () {
          scheduleExternalLayout(responseFrame);
        });
      } else {
        console.warn('math-exercise: could not embed JSXGraph response "' + assessmentId + '".');
      }
    }

    // A generated practice problem's context; a restored one is verified (and
    // set) before its first check, so it is read when the check starts.
    if ('_similarContext' in cell)
      Object.defineProperty(checkOpts, 'questionContext', {enumerable: true, configurable: true,
        get: function () { return cell._similarContext || undefined; }});
    var storedAnswers = cell._generatedStore || null, variantBoards = null;
    var storageVariants = JSON.parse(cell.dataset.storageVariants || '[]');
    function storedVariant() { return storageVariants[idx] || null; }
    var generated = cell.dataset.variants ? JSON.parse(cell.dataset.variants) : null;
    var nativeVariants = !!(generated && generated.native), chooser = null;
    // A static review catalog selects one exact tested record, without learner state.
    var catalogReview = false;
    if (nativeVariants && generated.renderMode === 'review') {
      var reviewKeys = new URLSearchParams(location.search).getAll('ctm-review');
      if (generated.reviewCatalog === true || reviewKeys.length) {
        if (reviewKeys.length !== 1 || !/^[0-9a-f]{64}$/.test(reviewKeys[0])) throw new Error('Invalid review candidate selector.');
        var matches = generated.variants.filter(function (record) {return record.reviewKey === reviewKeys[0];});
        if (matches.length !== 1) throw new Error('Unknown or ambiguous review candidate selector.');
        var selected = matches[0];
        generated.variants = [selected];
        storageVariants = [{n:selected.n, id:selected.id, hash:selected.hash, proposal:selected.proposal === true}];
        catalogReview = true;
      }
    }
    if (!catalogReview && (nativeVariants || (!generated && cell.dataset.pool)) && (!window.CTMVariants || !window.CTMStore)) {
      throw new Error('Shared variant selection is unavailable. Update CTM Assessment or reload the page.');
    }
    function makeChooser(saved) {
      chooser = window.CTMVariants.create({label: label, variants: storageVariants,
        allowProposals: nativeVariants, saved: saved});
      return storageVariants.indexOf(chooser.current());
    }
    function variantIndex(variant) {
      var index = storageVariants.indexOf(variant);
      if (index >= 0) return index;
      return storageVariants.findIndex(function (item) {
        return item.hash === variant.hash && item.id === variant.id && item.n === variant.n;
      });
    }
    function currentVariant() {
      if (!generated) return null;
      var record = generated.variants[idx];
      if (nativeVariants) return JSON.parse(JSON.stringify(record.context.variant));
      return JSON.parse(JSON.stringify({id:record.id, parameters:record.parameters, derived:record.derived,
        fingerprint:record.fingerprint, context:record['variant-context']}));
    }
    function publishVariant() {
      if (!generated) return;
      var record = generated.variants[idx];
      checkOpts.variant = currentVariant();
      if (nativeVariants) checkOpts.questionContext = JSON.parse(JSON.stringify(record.context));
      checkOpts.checker = record.checker;
      cell.dataset.variantId = record.id;
      if (!chooser && !catalogReview) { try { sessionStorage.setItem(poolKey + '|id', record.id); } catch (_) {} }
      var target = generated.solutionTarget && document.getElementById(generated.solutionTarget);
      if (!target && record.solution) {
        var details = cell.querySelector('.math-variant-solution');
        if (!details) {
          details = document.createElement('details'); details.className='math-variant-solution ai-feedback-ignore';
          var summary=document.createElement('summary');summary.textContent='Løsningsforslag / Solution';details.append(summary);
          target=document.createElement('div');target.className='math-variant-solution-body';details.append(target);cell.append(details);
        } else target=details.querySelector('.math-variant-solution-body');
        details.open=false;
      }
      if (target) {
        target.classList.add('ai-feedback-ignore');
        if(window.MathJax?.typesetClear)window.MathJax.typesetClear([target]);
        target.innerHTML=record.solution;
        renderMathInQuestion(target);
      }
      var detail = {label:label, variant:currentVariant()};
      if (nativeVariants && record.proposal) detail.proposal = {id:record.id,hash:record.hash};
      cell.dispatchEvent(new CustomEvent('math-exercise:variant-change', {bubbles:true, detail:detail}));
      updateVariantLabel();
    }
    var poolRaw   = cell.dataset.pool;
    var poolTasks = nativeVariants ? generated.variants.map(function (record) {return record.question;})
      : poolRaw ? JSON.parse(poolRaw) : null;
    var poolKey   = 'math-pool|' + location.pathname + '|' + label;

    // Shared pools restore a stable choice; legacy generated tasks retain their compatibility path.
    if (poolTasks) {
      var idx;
      if (catalogReview) idx = 0;
      else if ((!generated || nativeVariants) && window.CTMVariants && window.CTMStore) {
        idx = makeChooser(null);
      } else try {
        idx = generated ? generated.variants.findIndex(function(v){return v.id === sessionStorage.getItem(poolKey + '|id');})
          : parseInt(sessionStorage.getItem(poolKey));
      } catch(e) {}
      if (isNaN(idx) || idx < 0 || idx >= poolTasks.length) {
        idx = nativeVariants ? 0 : Math.floor(Math.random() * poolTasks.length);
        try { sessionStorage.setItem(poolKey, String(idx)); } catch(e) {}
      }
      var r = renderTaskText(poolTasks[idx], cell.id, vars, vecdir, mode, !!generated && !nativeVariants, configuredFieldLabels);
      var qDiv = cell.querySelector('.math-exercise-question');
      setQuestionContent(qDiv, r);
      cell.dataset.fields = JSON.stringify(r.fieldIds);
      cell.dataset.structuralFieldLabels = JSON.stringify(r.structuralLabels);
      structuralFieldLabels = r.structuralLabels;
      renderMathInQuestion(qDiv);
    } else {
      renderMathInQuestion(cell.querySelector('.math-exercise-question'));
    }

    // Collapsible (only when caption toggle exists)
    var toggleEl = cell.querySelector('.math-exercise-toggle');
    var bodyEl   = cell.querySelector('.math-exercise-body');
    if (toggleEl && bodyEl) {
      function toggleOpen() {
        var open = cell.classList.toggle('math-exercise-open');
        toggleEl.setAttribute('aria-expanded', String(open));
        bodyEl.setAttribute('aria-hidden', String(!open));
        if (open && responseFrame) scheduleExternalLayout(responseFrame);
      }
      toggleEl.addEventListener('click', toggleOpen);
      toggleEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleOpen(); }
      });
    }

    var fieldIds    = JSON.parse(cell.dataset.fields || '[]');
    var checkBtn    = cell.querySelector('.math-check-btn');
    var legendBtn   = cell.querySelector('.math-legend-btn');
    var feedbackBtn  = cell.querySelector('.math-feedback-btn');
    var reconfigBtn  = cell.querySelector('.math-reconfig-btn');
    var reloadBtn    = cell.querySelector('.math-pool-reload');
    var variantLabel = null, variantAnnouncement = null;
    var variantUI = L;
    if (reloadBtn && poolTasks) {
      reloadBtn.classList.add('ctm-version-switch');
      reloadBtn.textContent = variantUI.newVariant || 'Try another version';
      reloadBtn.title = reloadBtn.textContent;
      reloadBtn.hidden = catalogReview || poolTasks.length < 2;
      reloadBtn.disabled = reloadBtn.hidden;
      var actions = cell.querySelector('.math-exercise-controls');
      if (actions) actions.appendChild(reloadBtn);
    }
    if (chooser && reloadBtn) {
      // Preserve the stable number for saved answers and the live announcement.
      variantLabel = document.createElement('span'); variantLabel.className = 'math-variant-number'; variantLabel.hidden = true;
      variantAnnouncement = document.createElement('span'); variantAnnouncement.className = 'visually-hidden ctm-sr-only math-variant-announcement';
      variantAnnouncement.setAttribute('role', 'status'); variantAnnouncement.setAttribute('aria-live', 'polite');
      reloadBtn.after(variantLabel, variantAnnouncement);
    }
    function updateVariantLabel(announce) {
      if (!chooser) return;
      var choice = chooser.current(), proposal = choice.proposal === true;
      var text = proposal ? variantUI.variantUnapproved || 'Not approved' : typeof variantUI.variantNumber === 'function'
        ? variantUI.variantNumber(choice.n) : 'Variant ' + choice.n;
      if (variantLabel) variantLabel.textContent = text;
      if (announce && variantAnnouncement) variantAnnouncement.textContent = !proposal && typeof variantUI.variantSelected === 'function'
        ? variantUI.variantSelected(choice.n) : text;
      var notice = cell.querySelector('.math-variant-unapproved');
      if (notice) notice.hidden = generated.renderMode === 'review' ? false : !proposal;
    }
    updateVariantLabel();
    var legendPanel = cell.querySelector('.math-legend-panel');
    var fbDiv       = cell.querySelector('.math-feedback-area');
    // The short result of a check (for example "2 of 3 correct") goes to a
    // polite live region, once per check. The detailed feedback in fbDiv is
    // not a live region: it changes while a check runs, field by field.
    var statusDiv   = cell.querySelector('.math-exercise-status');
    if (!statusDiv && fbDiv) {
      // A practice problem (math-similar.js) builds its cell without one.
      statusDiv = document.createElement('div');
      statusDiv.className = 'math-exercise-status';
      statusDiv.setAttribute('role', 'status');
      statusDiv.setAttribute('aria-live', 'polite');
      statusDiv.setAttribute('aria-atomic', 'true');
      fbDiv.parentNode.insertBefore(statusDiv, fbDiv);
    }
    // `later`: the text comes a moment after the empty one (30 ms, as the
    // equivalence editor's own region), so that the same text twice in a row is
    // read twice.
    var announcementTimer = null;
    function announce(text, later) {
      if (!statusDiv) return;
      if (announcementTimer !== null) clearTimeout(announcementTimer);
      announcementTimer = null;
      if (!text) { statusDiv.textContent = ''; return; }
      if (later) announcementTimer = setTimeout(function () {
        announcementTimer = null;
        statusDiv.textContent = text;
      }, 30);
      else statusDiv.textContent = text;
    }
    // Saying the result never stops grading: a text that this ctm-libs does not
    // have, or any other error here, leaves the check and its saved result as
    // they are.
    function announceResult(make, later) {
      try { announce(make(), later); } catch (error) { console.warn('math-exercise: the result could not be announced', error); }
    }
    // A text of the catalogue, or the fallback when an older ctm-libs lacks it.
    function say(key, fallback) {
      var value = L[key];
      var args = Array.prototype.slice.call(arguments, 2);
      if (typeof value === 'function') return value.apply(null, args);
      return typeof value === 'string' ? value : fallback;
    }
    // What a screen reader says: the text on one line, without the symbol
    // (a tick, a cross, a warning sign) that starts a line on the screen.
    function plain(html) {
      var holder = document.createElement('div');
      holder.innerHTML = String(html);
      return holder.textContent.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').trim();
    }
    // The short result of one check. One field: the line that is shown. Several
    // fields: how many are correct (and the score with partial credit).
    function summaryOf(results, grade, noScore) {
      if (!results.length) return '';
      if (results.length === 1) return plain(fbDiv.firstElementChild ? fbDiv.firstElementChild.textContent : fbDiv.textContent);
      if (results.every(function (r) { return r.status === 'empty'; })) return plain(L.resEmpty);
      if (grade.status === 'invalid') return plain(say('resNotChecked', 'The answer could not be checked.'));
      var text = plain(say('resSummary', grade.correct + ' / ' + grade.count, grade.correct, grade.count)).replace(/[.]$/, '') + '.';
      return checkOpts.partialCredit && grade.complete ? text + ' ' + plain(L.resScore(grade.percent)) : text;
    }
    var legendBuilt = false;
    var questionDiv = cell.querySelector('.math-exercise-question');
    var structuralLabelById = {};
    var checkedEvidence = null;
    var feedbackHandle = null;
    var stopOnRemoval = null;
    var revision = 0;
    var visualKey = null, visual = null;
    function invalidateFeedback() {
      revision++;
      announce('');
      checkedEvidence = null;
      // An edit or a change of version invalidates the result. The checker
      // may still be busy, so keep its Stop button until the check ends.
      if (!fbDiv.querySelector('.math-stop-btn')) fbDiv.replaceChildren();
      if (output && feedbackHandle) output.replaceChildren();
      if (feedbackHandle) feedbackHandle.cancel();
    }
    function localSnapshot() {
      refreshFields();
      var identityOptions = Object.assign({}, checkOpts);
      delete identityOptions.questionContext;
      delete identityOptions.checker;
      delete identityOptions.variant;
      return JSON.stringify({ task: questionText(cell, fieldIds, fieldLabel),
        variant: poolTasks ? idx : null,
        fields: fieldIds.map(function (id, i) { return [id, fieldLabel(i), document.getElementById(id).value.trim()]; }),
        matrices: collectDynamicMatrixInputs(questionDiv), parsons: parsonsSpecs.map(function (spec) { return [spec.name, parsonsEditors[spec.name] ? parsonsEditors[spec.name].read().json : '']; }),
        equiv: equivEditor ? equivEditor.read().text : null,
        options: identityOptions, revision: revision });
    }
    function safeResult(result) {
      var status = normalizedAssessmentStatus(result.status);
      if (!status && /^(rejected|not_exact|not_form)$/.test(result.status)) status = result.score > 0 ? 'partial' : 'incorrect';
      var value = { status: status || 'invalid' };
      // The checker says the key cannot be checked (not the answer): kept apart from an answer that cannot be read.
      if (result.status === 'error' && uncheckableKeyMessage(result.message)) value.notCheckable = true;
      if (typeof result.score === 'number' && Number.isFinite(result.score)) value.score = result.score;
      var allowed = {};
      Object.keys(collectDynamicMatrixInputs(questionDiv)).forEach(function (name) {
        if (result.assessment && result.assessment[name]) allowed[name] = result.assessment[name];
      });
      var matrices = structuredAssessmentXml(allowed);
      if (matrices) value.matrices = matrices;
      return value;
    }


    function rememberCurrentLabels() {
      fieldIds.forEach(function (id, index) {
        structuralLabelById[id] = structuralFieldLabels[index] || '';
      });
    }

    function refreshFields() {
      var ids = [], labels = [];
      questionDiv.querySelectorAll('input.math-input, textarea.math-input').forEach(function (input) {
        ids.push(input.id);
        labels.push(input.dataset.structuralLabel || structuralLabelById[input.id] || '');
      });
      fieldIds = ids;
      structuralFieldLabels = labels;
      rememberCurrentLabels();
      cell.dataset.fields = JSON.stringify(fieldIds);
      cell.dataset.structuralFieldLabels = JSON.stringify(structuralFieldLabels);
    }

    function clearAssessmentAfterResize() {
      invalidateFeedback();
      questionDiv.querySelectorAll('.math-input').forEach(function (input) {
        input.classList.remove('math-input-ok', 'math-input-dependent', 'math-input-partial', 'math-input-wrong', 'math-input-err');
      });
      questionDiv.querySelectorAll('.math-parsons, .math-equiv').forEach(function (host) {
        host.classList.remove('math-input-ok', 'math-input-partial', 'math-input-wrong', 'math-input-err');
      });
      if (storedAnswers) storedAnswers.changed();
    }

    function setupDynamicMatrices() {
      initializeDynamicMatrices(questionDiv, cell.id, vars, function () {
        refreshFields();
        attachKeyListeners();
        clearAssessmentAfterResize();
      });
      refreshFields();
    }

    rememberCurrentLabels();
    setupDynamicMatrices();

    // Drag-and-drop inputs (docs/parsons.md): ctm-libs' widget in each host the Lua filter left in the question.
    var parsonsSpecs = [], parsonsEditors = {}, parsonsMissing = false;
    try { parsonsSpecs = JSON.parse(cell.dataset.parsons || '[]'); } catch (e) {}
    function setupParsons() {
      if (!parsonsSpecs.length) return;
      if (!window.ParsonsInput || !window.Sortable) {
        // A page whose ctm-libs does not have the shared widget (an older CTM Assessment): the list of the steps stays as the no-script fallback and
        // the cell says why it cannot be answered; nothing else of the cell is affected.
        console.warn('math-exercise: the drag-and-drop input is not loaded. Update CTM Assessment.');
        parsonsMissing = true;
        questionDiv.querySelectorAll('.math-parsons').forEach(function (node) {
          var note = document.createElement('p');
          note.className = 'math-parsons-missing'; note.setAttribute('role', 'alert');
          note.textContent = L.parsonsMissing || 'The drag-and-drop input could not load. Update CTM Assessment.';
          node.appendChild(note);
        });
        return;
      }
      var factory = window.ParsonsInput.create({labels: parsonsLabels(), idPrefix: cell.id + '-parsons', renderContent: renderParsonsItem,
        onChange: function () { clearAssessmentAfterResize(); }});
      parsonsSpecs.forEach(function (spec) {
        var host = null;
        questionDiv.querySelectorAll('.math-parsons').forEach(function (node) { if (node.dataset.parsonsName === spec.name) host = node; });
        if (!host) throw new Error('math-exercise: the drag-and-drop input ' + spec.name + ' has no place in the question');
        var editor = factory.mount(host, parsonsWidgetSpec(spec, spec.name));
        parsonsEditors[spec.name] = editor;
      });
    }
    setupParsons();
    function parsonsReads() {
      if (parsonsMissing) throw new Error('math-exercise: the drag-and-drop input is not loaded. Update CTM Assessment.');
      return parsonsSpecs.map(function (spec) { return {spec: spec, read: parsonsEditors[spec.name].read()}; });
    }
    // What a custom checker receives for each input: the editor's reading and the input's keys (checked again in Python).
    function collectInputs() {
      var inputs = collectDynamicMatrixInputs(questionDiv);
      parsonsReads().forEach(function (entry) {
        inputs[entry.spec.name] = Object.assign({}, entry.read, {type: 'parsons', keys: entry.spec.items.map(function (item) { return item.key; })});
      });
      return inputs;
    }

    // Equivalence reasoning input (docs/equiv.md): ctm-libs' widget in the host the Lua filter left in the question. The argument is graded by
    // STACK's own equivalence tests in the Maxima runtime that ctm-stack serves (CTMEquivRuntime), never in Pyodide, and the runtime is
    // downloaded when the learner first checks.
    var equivData = null, equivEditor = null, equivMissing = false, equivTable = null;
    try { equivData = JSON.parse(cell.dataset.equiv || 'null'); } catch (e) {}
    function equivLabels() {
      if (!equivTable) { try { equivTable = CTMLocales.table('equiv', ME_CFG.lang); } catch (error) { equivTable = {}; } }
      return equivTable;
    }
    function equivText(key, fallback) { var value = equivLabels()[key]; return typeof value === 'string' && value ? value : fallback; }
    function equivTeX(element, tex) {
      if (typeof renderMathInElementFn !== 'function') { element.textContent = tex; return; }
      element.textContent = '\\(' + tex + '\\)';
      renderMathInQuestion(element);
    }
    function setupEquiv() {
      if (!equivData || !equivData.inputs || !equivData.inputs.length) return;
      var spec = equivData.inputs[0];
      var host = questionDiv.querySelector('.math-equiv');
      if (!host) throw new Error('math-exercise: the equiv input ' + spec.name + ' has no place in the question');
      var stackAdmission = window.CTMCheckersStack && window.CTMCheckersStack.admission;
      if (!window.EquivInput || !window.CTMEquivRuntime || !stackAdmission || typeof stackAdmission.admitEquiv !== 'function') {
        console.warn('math-exercise: the equivalence reasoning input is not loaded. Update CTM Assessment.');
        equivMissing = true;
        var note = document.createElement('p');
        note.className = 'math-equiv-missing'; note.setAttribute('role', 'alert');
        note.textContent = equivText('equivMissing', 'The equivalence reasoning input could not load. Update CTM Assessment.');
        host.appendChild(note);
        return;
      }
      var factory = window.EquivInput.create({labels: equivLabels(), renderTeX: equivTeX,
        onChange: function () { clearAssessmentAfterResize(); }});
      equivEditor = factory.mount(host, {name: spec.name, monospace: !!spec.monospace, align: spec.align,
        lines: spec.initial && spec.initial.length ? spec.initial : ['']});
    }
    function equivClient() {
      return window.CTMEquivRuntime.open({packageHash: equivData.packageHash});
    }
    // The verdict of the engine on the lines: the check under each line and the messages about the argument as a whole.
    function showEquivVerdict(seq, verdict) {
      if (!verdict) { setEquivValidation({seq: seq, state: 'error', lines: [], messages: []}); return; }
      setEquivValidation({seq: seq, state: verdict.valid ? 'valid' : 'invalid', lines: verdict.lines || [], messages: verdict.messages || [], plainMessages: verdict.plainMessages === true});
    }
    // A check speaks once, in the exercise's own region. The editor speaks its
    // own validation after setValidation (a polite region of its own), so that
    // region is silent for the moment of the call and then restored.
    function setEquivValidation(validation) {
      var live = cell.querySelector('.ctm-equiv-live');
      if (!live) { equivEditor.setValidation(validation); return; }
      live.removeAttribute('role');
      live.setAttribute('aria-live', 'off');
      try { equivEditor.setValidation(validation); }
      finally {
        setTimeout(function () { live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); }, 100);
      }
    }
    // What is said of an equivalence check: the lines of the verdict that are shown, without the argument's typeset steps.
    function spokenOf(out) {
      return out.filter(function (node) { return /math-fb-(ok|wrong|err|empty|note)\b/.test(node.className); })
        .map(function (node) { return plain(node.textContent); }).join(' ');
    }
    // STACK's own typeset argument of a check that failed (steps that follow, steps that do not): a block of TeX that the widget's
    // tags (!OR!, !AND!, ...) have been replaced in with the words of the page's language. Written with textContent, then typeset.
    function equivArgument(tex) {
      var box = document.createElement('div');
      box.className = 'math-equiv-argument';
      var title = document.createElement('div');
      title.className = 'math-equiv-argument-title';
      title.textContent = equivText('argumentTitle', 'Your argument, line by line');
      var body = document.createElement('div');
      body.className = 'math-equiv-argument-body';
      var shown = window.EquivInput && window.EquivInput.applyTags ? window.EquivInput.applyTags(tex, equivLabels()) : tex;
      if (typeof renderMathInElementFn === 'function') { body.textContent = '\\[' + shown + '\\]'; renderMathInQuestion(body); }
      else { body.textContent = shown; body.classList.add('math-equiv-tex-raw'); }
      box.append(title, body);
      return box;
    }
    function equivMessage(className, symbol, text) {
      var line = document.createElement('div');
      line.className = className;
      line.textContent = symbol + text;
      return line;
    }
    async function runEquivCheck(restoreCheckFocus) {
      feedbackHandle?.reset('run');
      if (feedbackHandle) feedbackHandle.cancel();
      checkedEvidence = null;
      announce('');
      var snapshot = localSnapshot(), client = null, slowTimer;
      checkBtn.disabled = true;
      if (feedbackBtn) feedbackBtn.disabled = true;
      var notice = function (text) {
        var line = document.createElement('div');
        line.className = 'math-fb-checking';
        line.textContent = text;
        fbDiv.replaceChildren(line);
        return line;
      };
      try {
        if (equivMissing || !equivEditor) throw Object.assign(new Error(equivText('equivMissing', 'The equivalence reasoning input could not load. Update CTM Assessment.')), {equivMissing: true});
        var spec = equivData.inputs[0], read = equivEditor.read(), seq = equivEditor.seq;
        if (!read.text.trim()) {
          fbDiv.replaceChildren(equivMessage('math-fb-empty', '', L.resEmpty));
          setEquivValidation({seq: seq, state: 'blank', lines: [], messages: []});
          announceResult(function () { return plain(L.resEmpty); }, true);
          return;
        }
        client = equivClient();
        var loading = !client.running;
        notice(loading ? equivText('checkLoading', 'Loading the equivalence checker…') : L.checking);
        // A check that takes long can be stopped: the worker is replaced at the next check. Loading the runtime has the load limit.
        // This worker has its own Stop control even without a Python notebook.
        slowTimer = setTimeout(function () {
          var note = document.createElement('div');
          note.className = 'math-fb-checking';
          note.textContent = (loading ? L.slowLoad : L.slowCheck) + ' ';
          var stopBtn = document.createElement('button');
          stopBtn.type = 'button';
          stopBtn.className = 'btn btn-sm btn-outline-danger math-stop-btn';
          stopBtn.textContent = L.stop;
          stopBtn.addEventListener('click', function () { client.stop('Stopped by the learner'); });
          note.appendChild(stopBtn);
          fbDiv.replaceChildren(note);
        }, loading ? globalThis.MathExerciseRuntime.loadTimeout : SLOW_CHECK_MS);
        var options = Object.assign({}, spec.options);
        var result = await client.grade({answer: read.text, teacher: spec.answer.join('\n'), options: options});
        if (snapshot !== localSnapshot()) return;
        var host = equivEditor.element.parentNode || equivEditor.element;
        host.classList.remove('math-input-ok', 'math-input-wrong', 'math-input-err');
        var out = [];
        if (result.status === 'blank') {
          out.push(equivMessage('math-fb-empty', '', L.resEmpty));
          setEquivValidation({seq: seq, state: 'blank', lines: [], messages: []});
        } else if (result.status === 'invalid') {
          host.classList.add('math-input-err');
          showEquivVerdict(seq, result.input);
          out.push(equivMessage('math-fb-err', '⚠ ', equivText('checkInvalid', 'Some lines could not be read. Correct the marked lines and check again.')));
        } else {
          showEquivVerdict(seq, result.input);
          var stored = {status: result.passed ? 'correct' : 'incorrect', score: result.passed ? 1 : 0};
          checkedEvidence = {snapshot: snapshot, results: [stored]};
          if (result.passed) {
            host.classList.add('math-input-ok');
            out.push(equivMessage('math-fb-ok', '✓ ', L.resCorrect));
          } else {
            host.classList.add('math-input-wrong');
            out.push(equivMessage('math-fb-wrong', '✗ ', L.resWrong));
            if (result.ungraded) out.push(equivMessage('math-fb-err', '⚠ ', equivText('checkUngraded', 'This argument could not be graded. Check each line again.')));
            else if (result.short) out.push(equivMessage('math-fb-note', '', result.reason === 'repeat'
              ? equivText('checkRepeat', 'A line that only repeats a line before it (in another order, or with the sides turned) does not count as a step. Add the steps that lead from the first line to the result.')
              : result.reason === 'start'
                ? equivText('checkStart', 'The argument starts with the result that the exercise asks for. Start from the expression you are given, and end with the result.')
                : equivText('checkShort', 'An argument needs at least two lines: the expression you start from, and the result, with your steps between them.')));
            else if (result.steps === false) out.push(equivMessage('math-fb-note', '', equivText('checkSteps', 'Some steps do not follow from the line before them.')));
            else if (result.last === false) out.push(equivMessage('math-fb-note', '', equivText('checkLast', 'The argument does not end with the result that the exercise asks for, in the form the exercise expects. The order of terms and factors does not matter, but 0.5 is not 1/2 and 2^(1/2) is not sqrt(2).')));
            if (result.argument) out.push(equivArgument(result.argument));
          }
          fbDiv.replaceChildren.apply(fbDiv, out);
          publishStoredResult([stored]);
          announceResult(function () { return spokenOf(out); }, true);
          return;
        }
        fbDiv.replaceChildren.apply(fbDiv, out);
        announceResult(function () { return spokenOf(out); }, true);
      } catch (error) {
        if (snapshot !== localSnapshot()) return;
        var stopped = /Stopped by the learner/.test(String(error && error.message));
        var text = stopped ? L.errStopped
          : error && error.equivMissing ? error.message
          : error && error.code === 'equiv-call-timeout' ? equivText('checkTooLarge', 'This line is too large to check. Make it shorter or simpler, and check again.')
          : error && error.kind === 'author' ? equivText('checkAuthor', 'The model answer of this exercise could not be read. Tell the teacher.')
          : equivText('checkRuntime', 'The equivalence checker could not run. Reload the page and try again.');
        if (!stopped) console.warn('math-exercise: equivalence check failed', error);
        fbDiv.replaceChildren(equivMessage('math-fb-err', '⚠ ', text));
        announceResult(function () { return plain(text); }, true);
      } finally {
        clearTimeout(slowTimer);
        fbDiv.querySelector('.math-fb-checking')?.remove();
        checkBtn.disabled = false;
        if (restoreCheckFocus && document.activeElement === document.body) checkBtn.focus({preventScroll: true});
        if (feedbackBtn) feedbackBtn.disabled = !feedbackHandle;
      }
    }
    setupEquiv();

    function fillInitialValues() {
      var values = JSON.parse(cell.dataset.initialValues || '[]');
      if (!values.length) return;
      if (values.length !== fieldIds.length) {
        throw new Error('math-exercise: initial-values must match the number of answer fields in ' + label);
      }
      fieldIds.forEach(function(id, index) { document.getElementById(id).value = values[index]; });
    }
    fillInitialValues();

    function fieldLabel(index) {
      var supplied = configuredFieldLabels[index];
      if (typeof supplied === 'string' && supplied.trim()) return supplied.trim();
      var structural = localizeStructuralLabel(structuralFieldLabels[index]);
      if (structural) return structural;
      return fieldIds.length === 1 ? L.feedbackFieldSingle : L.feedbackFieldNumbered(index + 1);
    }

    function warnExtraFieldLabels() {
      if (configuredFieldLabels.length > fieldIds.length && typeof console !== 'undefined' && console.warn) {
        console.warn(L.warnExtraFieldLabels, label);
      }
    }
    warnExtraFieldLabels();

    // ---- Legend toggle ----
    legendBtn.addEventListener('click', async function () {
      if (legendPanel.style.display === 'none') {
        legendPanel.style.display = '';
        legendBtn.classList.add('active');
        if (!legendBuilt) {
          legendPanel.innerHTML = '<div class="math-fb-checking">' + L.loadingHelp + '</div>';
          await buildLegend(legendPanel, vars);
          legendBuilt = true;
        }
      } else {
        legendPanel.style.display = 'none';
        legendBtn.classList.remove('active');
      }
    });

    // ---- Check ----
    async function runCheck(event) {
      if (checkBtn.disabled) return;
      // Disabling the button drops keyboard focus. Leave it wherever the student moves it during the check.
      var restoreCheckFocus = event?.detail === 0 && document.activeElement === checkBtn;
      if (mode === 'equiv') return runEquivCheck(restoreCheckFocus);
      feedbackHandle?.reset('run');
      refreshFields();
      if (feedbackHandle) feedbackHandle.cancel();
      checkedEvidence = null;
      announce('');
      var checkSnapshot = localSnapshot();
      var checkRevision = revision;
      var checkEpoch = normalEpoch;
      var customAttempt = mode === 'custom' ? {} : null;
      function stopped() { return customAttempt ? !!customAttempt.stopped : checkEpoch !== normalEpoch; }
      var results = [], outdated = false;
      checkBtn.disabled = true;
      if (feedbackBtn) feedbackBtn.disabled = true;
      fbDiv.innerHTML = '<div class="math-fb-checking">' + L.checking + '</div>';
      var cancelSlow = function () {}, phase = null, stopNote = null;
      stopOnRemoval = function () {
        // Only an active calculation owns the shared worker. Removing a
        // waiting practice problem must leave the current question alone.
        if (customAttempt) stopCustom(customAttempt);
        else if (phase === false && !stopped()) stopNormal();
      };
      var offerStop = function (loading) {
          var note = stopNote = document.createElement('div');
          note.className = 'math-fb-checking';
          note.textContent = (loading ? L.slowLoad : L.slowCheck) + ' ';
          if (!customAttempt) note.append((L.stopScope || 'Stop also cancels other ordinary maths checks waiting on this page.') + ' ');
          var stopBtn = document.createElement('button');
          stopBtn.type = 'button';
          stopBtn.className = 'btn btn-sm btn-outline-danger math-stop-btn';
          stopBtn.textContent = L.stop;
          stopBtn.addEventListener('click', function () {
            restoreCheckFocus = document.activeElement === stopBtn;
            if (customAttempt) stopCustom(customAttempt); else stopNormal();
          });
          note.appendChild(stopBtn);
          fbDiv.replaceChildren(note);
      };
      // Loading is timed by the load limit (a load that never finishes can
      // still be stopped), the check itself by stop-after.
      var timePhase = function (loading) {
        // The same phase keeps its timer; a new one starts its own and takes
        // back a Stop note that belonged to the previous phase.
        if (loading === phase) return;
        phase = loading;
        if (stopNote && stopNote.isConnected) fbDiv.innerHTML = '<div class="math-fb-checking">' + L.checking + '</div>';
        stopNote = null;
        cancelSlow();
        var timer = setTimeout(function () { offerStop(loading); },
          loading ? globalThis.MathExerciseRuntime.loadTimeout : SLOW_CHECK_MS);
        cancelSlow = function () { clearTimeout(timer); };
      };
      var waitingForPython = function () {
        cancelSlow();
        phase = null;
        if (stopNote && stopNote.isConnected) stopNote.remove();
        stopNote = null;
      };
      var onRunning = function () {
        if (checkRevision !== revision) throw cancelledError();
        fbDiv.innerHTML = '<div class="math-fb-checking">' + L.checking + '</div>';
        timePhase(false);
      };
      try {
        timePhase(true);
        if (mode === 'parsons') await runOnLightRuntime(function () { return Promise.resolve(); });
        else if (!customAttempt) await prepareRuntime(checkOpts.packages);
        if (stopped()) throw cancelledError();
        if (checkRevision !== revision) return;
        waitingForPython();
        // A restored practice problem computes its saved keys again first
        // (math-similar.js), timed and stopped as a check. False: they are
        // outdated, and Check stays disabled; an error is reported as any
        // check's, and the next Check tries again.
        if (cell._similarBeforeCheck) {
          timePhase(true);
          // Restored practice recipes and bound givens belong to the check
          // being shown. Do not route a custom child's Stop through the
          // original question's (otherwise shared) normal worker.
          var verify = async function (py) {
            return cell._similarBeforeCheck(onRunning, async function (name, request, start) {
              // Each restored key waits its turn in the shared queue.
              if (phase === false) waitingForPython();
              return JSON.parse(await callCheckers(py, name, request, start));
            });
          };
          var current = customAttempt
            ? await runPrivate(async function (py) { await initializeSympy(py); return verify(py); }, customAttempt)
            : await runOnCurrentRuntime(verify);
          waitingForPython();
          if (!current) { outdated = true; fbDiv.replaceChildren(); return; }
          delete cell._similarBeforeCheck;
          if (checkSnapshot !== localSnapshot() || stopped()) return;
        }
        var parts = [];
        var fieldElements = fieldIds.map(function (id) { return document.getElementById(id); });
        if (mode === 'parsons') {
          if (parsonsMissing) throw new Error('math-exercise: the drag-and-drop input is not loaded. Update CTM Assessment.');
          var parsonsResults = [];
          for (var pi = 0; pi < parsonsSpecs.length; pi++) {
            var spec = parsonsSpecs[pi], host = parsonsEditors[spec.name].element.parentNode || parsonsEditors[spec.name].element;
            var prefix = parsonsSpecs.length > 1 ? escHtml(spec.name) + ': ' : '';
            waitingForPython();
            var pres = await checkParsons(spec, parsonsEditors[spec.name].read(), checkOpts, onRunning);
            cancelSlow();
            if (checkSnapshot !== localSnapshot() || stopped()) return;
            parsonsResults.push({label: spec.name, result: safeResult(pres)});
            host.classList.remove('math-input-ok', 'math-input-partial', 'math-input-wrong', 'math-input-err');
            var note = pres.status === 'correct' || pres.status === 'empty' || pres.status === 'error' ? '' : escHtml(parsonsFeedback(pres));
            note = note ? ' ' + note : '';
            if (pres.status === 'empty') parts.push('<div class="math-fb-empty">' + prefix + L.resEmpty + '</div>');
            else if (pres.status === 'correct') { host.classList.add('math-input-ok'); parts.push('<div class="math-fb-ok">&#10003;&nbsp;' + prefix + L.resCorrect + '</div>'); }
            else if (pres.status === 'partial') { host.classList.add('math-input-partial'); parts.push('<div class="math-fb-partial">' + prefix + L.resPartial(Math.round(pres.score * 100)) + note + '</div>'); }
            else if (pres.status === 'wrong') { host.classList.add('math-input-wrong'); parts.push('<div class="math-fb-wrong">&#10007;&nbsp;' + prefix + L.resWrong + note + '</div>'); }
            else { host.classList.add('math-input-err'); parts.push('<div class="math-fb-err">&#9888;&nbsp;' + prefix + friendlyError(pres.message) + '</div>'); }
          }
          var parsonsSafe = parsonsResults.map(function (item) { return item.result; });
          var parsonsGrade = aggregateResults(parsonsSafe, {partialCredit: checkOpts.partialCredit});
          if (checkOpts.partialCredit && parsonsSpecs.length > 1 && parsonsGrade.complete) {
            parts.push('<div class="math-fb-score">' + L.resScore(parsonsGrade.percent) + '</div>');
          }
          checkedEvidence = {snapshot: checkSnapshot, results: parsonsResults};
          fbDiv.innerHTML = parts.join('');
          publishStoredResult(parsonsSafe);
          announceResult(function () { return summaryOf(parsonsSafe, parsonsGrade); });
          return;
        }
        if (mode === 'custom') {
          var transport = await collectCustomResponse(fieldIds, checkOpts, false, collectInputs());
          if (parsonsSpecs.length && parsonsReads().some(function (entry) { return parsonsIsEmpty(entry.read); })) transport.empty = true;
          if (checkSnapshot !== localSnapshot() || stopped()) return;
          timePhase(true);
          var custom = transport.empty ? { status: 'empty', score: 0 } : await checkCustom(transport.response, checkOpts, onRunning, customAttempt);
          cancelSlow();
          if (checkSnapshot !== localSnapshot() || stopped()) return;
          // The diagram lives in an iframe. Its edits are invisible to localSnapshot.
          if (checkOpts.responseSource) {
            var latest = await requestExternalResponse(checkOpts.responseSource, false);
            if (checkSnapshot !== localSnapshot() || stopped()) return;
            if (JSON.stringify(latest.response) !== JSON.stringify(transport.response)) {
              clearAssessmentAfterResize();
              fbDiv.textContent = L.errStopped;
              announce(fbDiv.textContent);
              return;
            }
          }
          checkedEvidence = { snapshot: checkSnapshot, graph: JSON.stringify(transport.response), results: [safeResult(custom)] };
          applyCustomAssessment(questionDiv, custom);
          var customMessage = custom.feedback ? ' ' + escHtml(custom.feedback) : '';
          var customPct = Math.round((Number(custom.score) || 0) * 100);
          if (custom.status === 'correct')
            parts.push('<div class="math-fb-ok">&#10003;&nbsp;' + L.resCorrect + customMessage + '</div>');
          else if (custom.status === 'partial')
            parts.push('<div class="math-fb-partial">' +
              (custom.show_score === false ? L.resPartialNoScore : L.resPartial(customPct)) + customMessage + '</div>');
          else if (custom.status === 'wrong')
            parts.push('<div class="math-fb-wrong">&#10007;&nbsp;' + L.resWrong + customMessage + '</div>');
          else if (custom.status === 'empty')
            parts.push('<div class="math-fb-empty">' + L.resEmpty + '</div>');
          else
            parts.push('<div class="math-fb-err">&#9888;&nbsp;' + friendlyError(custom.message) + '</div>');
          fbDiv.innerHTML = parts.join('');
          publishStoredResult([safeResult(custom)]);
          announceResult(function () { return summaryOf([safeResult(custom)], null); });
          return;
        }
        // When another answer may earn marks, a broken key must be excluded
        // even if the student skips its field. Keep an all-blank check local.
        var fieldOpts = Object.assign({}, checkOpts, {checkBlankKeys: fieldIds.length > 1 && fieldIds.some(function (id) {
          var field = document.getElementById(id);
          return field && field.value.trim();
        })});
        for (var i = 0; i < fieldIds.length; i++) {
          var el     = document.getElementById(fieldIds[i]);
          if (!el) continue;
          var prefix = fieldIds.length > 1 ? escHtml(fieldLabel(i)) + ': ' : '';
          waitingForPython();
          var res, submitted = el.value;
          try { res = await checkField(el, mode, fieldOpts, onRunning); }
          catch (fieldError) {
            // The checker refuses some typed text before it reads it (an
            // unclosed bracket, "x=", "@"). That is this field's own problem:
            // it earns zero and the other fields are still checked. A stop,
            // a restart or a failed load still ends the whole check.
            if (!refusedStudentText(fieldError, checkOpts.generated, submitted) || stopped()) throw fieldError;
            res = { status: 'error', score: 0, message: String(fieldError) };
            // Admission stopped before the checker could read the key.
            // Never send the refused text again.
            if (fieldOpts.checkBlankKeys && !fieldOpts.generated) {
              var key = await checkField({value: '', dataset: el.dataset}, mode, fieldOpts, onRunning);
              if (uncheckableKeyMessage(key.message)) res = key;
            }
          }
          cancelSlow();
          if (checkSnapshot !== localSnapshot() || stopped()) return;
          results.push({ label: fieldLabel(i), result: safeResult(res) });
          el.classList.remove('math-input-ok', 'math-input-dependent', 'math-input-partial', 'math-input-wrong', 'math-input-err');
          if      (res.status === 'empty')    { parts.push('<div class="math-fb-empty">'  + prefix + L.resEmpty + '</div>'); }
          else if (res.status === 'correct')  { el.classList.add('math-input-ok');    parts.push('<div class="math-fb-ok">&#10003;&nbsp;'  + prefix + L.resCorrect + '</div>'); }
          else if (res.status === 'partial')  { el.classList.add('math-input-partial'); parts.push('<div class="math-fb-partial">' + prefix + L.resPartial(Math.round(res.score * 100)) + '</div>'); }
          else if (res.status === 'wrong')    { el.classList.add('math-input-wrong'); parts.push('<div class="math-fb-wrong">&#10007;&nbsp;' + prefix + (cell._similarVerdict ? cell._similarVerdict(L.resWrong) : L.resWrong) + domainNote(res) + answerHint(res) + '</div>'); }
          else if (res.status === 'rejected') { el.classList.add('math-input-wrong'); parts.push('<div class="math-fb-wrong">&#10007;&nbsp;' + prefix + (res.reason === 'forbidden-call' ? escHtml(L.resForbiddenCall(res.call)) : L.resRejected) + '</div>'); }
          else if (res.status === 'not_exact'){ el.classList.add(res.score > 0 ? 'math-input-partial' : 'math-input-wrong'); parts.push('<div class="' + (res.score > 0 ? 'math-fb-partial' : 'math-fb-wrong') + '">' + prefix + L.resNotExact + (res.score > 0 ? ' ' + L.resPartial(Math.round(res.score * 100)) : '') + '</div>'); }
          else if (res.status === 'not_form') { el.classList.add(res.score > 0 ? 'math-input-partial' : 'math-input-wrong'); parts.push('<div class="' + (res.score > 0 ? 'math-fb-partial' : 'math-fb-wrong') + '">' + prefix + L.resNotForm(checkOpts.form) + (res.score > 0 ? ' ' + L.resPartial(Math.round(res.score * 100)) : '') + '</div>'); }
          else                                { el.classList.add('math-input-err');   parts.push('<div class="math-fb-err">&#9888;&nbsp;'    + prefix + friendlyError(res.message) + '</div>'); }
        }
        var fieldResults = results.map(function (item) { return item.result; });
        var grade = aggregateResults(fieldResults, {partialCredit: checkOpts.partialCredit});
        if (checkOpts.partialCredit && fieldIds.length > 1 && grade.complete) {
          parts.push('<div class="math-fb-score">' + L.resScore(grade.percent) + '</div>');
        }
        checkedEvidence = { snapshot: checkSnapshot, results: results };
        fbDiv.innerHTML = parts.join('');
        publishStoredResult(fieldResults);
        announceResult(function () { return summaryOf(fieldResults, grade); });
      } catch (err) {
        if (checkRevision !== revision) return;
        // Cancellation/infrastructure failures are not completed grading
        // results and must not overwrite a previously completed score.
        fbDiv.innerHTML = '<div class="math-fb-err">&#9888;&nbsp;' +
          (stopped() || err && (err.cancelled || err.restarted) ? escHtml(L.errStopped) : friendlyError(err)) + '</div>';
        announceResult(function () { return plain(fbDiv.textContent); });
      } finally {
        stopOnRemoval = null;
        cancelSlow();
        // A check abandoned after an edit returns early: its Stop note goes too.
        fbDiv.querySelector('.math-fb-checking')?.remove();
        checkBtn.disabled = outdated;
        if (restoreCheckFocus && document.activeElement === document.body) checkBtn.focus({preventScroll: true});
        if (feedbackBtn) feedbackBtn.disabled = !feedbackHandle;
      }
    }

    function publishStoredResult(results) {
      if (cell._similarVerdict && results.some(function (r) {return r.status === "incorrect";})) {
        if (mode === "custom") fbDiv.textContent = cell._similarVerdict(L.resWrong);
      }
      if (!storedAnswers) return;
      var grade = aggregateResults(results, {partialCredit: checkOpts.partialCredit, custom: mode === 'custom'});
      var status = grade.status, score = grade.score;
      storedAnswers.result({status: status, score: score});
    }

    function attachKeyListeners() {
      fieldIds.forEach(function (id) {
        var el = document.getElementById(id);
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.dataset.mathEnterListener !== 'true') {
          el.dataset.mathEnterListener = 'true';
          // Enter in a one-line field clicks Check, so that a check a practice
          // problem guards (see math-similar.js) runs as from the button.
          // Plain Enter in a two-line field starts a new line. Enter that
          // confirms an input method composition is not a request to check.
          // Ctrl+Enter (Cmd+Enter) in any input is the key listener of the
          // cell below.
          var multiline = el.tagName === 'TEXTAREA';
          el.setAttribute('aria-keyshortcuts', multiline ? 'Control+Enter Meta+Enter' : 'Enter Control+Enter Meta+Enter');
          el.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey) return;
            if (multiline) return;
            e.preventDefault(); checkBtn.click();
          });
        }
      });
    }
    // Ctrl+Enter (Cmd+Enter on a Mac) checks from every kind of input of the
    // exercise: a field, a matrix cell, a line of an equivalence reasoning
    // argument, an item of a drag-and-drop list. It is taken before the input
    // sees the key (capture), so a check happens once and Enter's own
    // meaning in the input (a new line, picking an item up) does not happen.
    // The inputs that are made later carry the attribute from their first focus.
    cell.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.keyCode === 229) return;
      if (!questionDiv.contains(e.target) || (e.target.closest && e.target.closest('button, a, summary, select'))) return;
      e.preventDefault(); e.stopPropagation(); checkBtn.click();
    }, true);
    cell.addEventListener('focusin', function (e) {
      var target = e.target;
      if (target && target.matches && target.matches('input, textarea, [role="listitem"], [tabindex]') && questionDiv.contains(target)
        && !target.hasAttribute('aria-keyshortcuts') && !target.matches('button, a, summary, select'))
        target.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
    });

    if (mode === 'custom') questionDiv.addEventListener('input', function (event) {
      if (event.isTrusted && !checkBtn.disabled) prepareWhileEditing();
    });
    questionDiv.addEventListener('input', clearAssessmentAfterResize);
    checkBtn.addEventListener('click', runCheck);
    attachKeyListeners();

    // Author-facing hint: a JSXGraph block that the jsxgraph filter did not
    // process (extension installed but not listed in `filters`) has no iframe.
    if (checkOpts.responseSource.indexOf('jsxgraph:') === 0) {
      var diagramId = checkOpts.responseSource.slice('jsxgraph:'.length).trim();
      var diagram = document.getElementById(diagramId);
      if (!diagram || diagram.tagName !== 'IFRAME') {
        fbDiv.innerHTML = '<div class="math-fb-err">&#9888;&nbsp;JSXGraph diagram "' + escHtml(diagramId) +
          '" is not available. Add <code>jsxgraph</code> to the page\'s <code>filters</code>.</div>';
      }
    }

    // Selection is shared by random reload and author review; always invalidates old feedback.
    function selectTask(next, accepted) {
      if (!poolTasks || !Number.isInteger(next) || next < 0 || next >= poolTasks.length) throw new Error('Invalid variant selection');
      if (accepted && next === idx) return;
      invalidateFeedback();
      if (feedbackHandle) feedbackHandle.reset();
      idx = next;
      if (!chooser && !catalogReview) { try { sessionStorage.setItem(poolKey, String(next)); } catch(e) {} }
      var r = renderTaskText(poolTasks[next], cell.id, vars, vecdir, mode, !!generated && !nativeVariants, configuredFieldLabels);
      questionDiv.querySelectorAll('.math-dynamic-matrix-wrap').forEach(function (wrap) { if (wrap.matrixInput) wrap.matrixInput.destroy(); });
      setQuestionContent(questionDiv, r);
      cell.dataset.fields = JSON.stringify(r.fieldIds);
      cell.dataset.structuralFieldLabels = JSON.stringify(r.structuralLabels);
      fieldIds = r.fieldIds; structuralFieldLabels = r.structuralLabels; structuralLabelById = {};
      rememberCurrentLabels(); setupDynamicMatrices(); fillInitialValues(); warnExtraFieldLabels();
      renderMathInQuestion(questionDiv); attachKeyListeners();
      publishVariant();
      if (variantBoards) variantBoards.changed();
      updateVariantLabel();
      if (storedAnswers) {
        storedAnswers.changed();
        if (accepted && storedAnswers.choiceChanged) storedAnswers.choiceChanged();
      }
      if (accepted) {
        // External worked solutions close only after a real, accepted change.
        var target = generated && generated.solutionTarget && document.getElementById(generated.solutionTarget);
        if (target) {
          var details = target.closest('details');
          if (details) details.open = false;
          var collapse = target.closest('.collapse') || target.closest('.callout')?.querySelector('.collapse');
          if (collapse && window.bootstrap && window.bootstrap.Collapse) {
            try { window.bootstrap.Collapse.getOrCreateInstance(collapse, {toggle: false}).hide(); }
            catch (error) { console.warn('math-exercise: optional solution collapse unavailable', error); }
          }
        }
        var identity = chooser ? chooser.state() : {variant: storedVariant() || currentVariant()};
        var selected = identity.variant;
        var detail = {label: label, variant: selected ? {n: selected.n, id: selected.id, hash: selected.hash} : null};
        if (identity.proposal) detail.proposal = identity.proposal;
        cell.dispatchEvent(new CustomEvent('math-exercise:variant-accepted', {bubbles: true, detail: detail}));
      }
    }
    if (reloadBtn && poolTasks) reloadBtn.addEventListener('click', function () {
      if (storedAnswers && !storedAnswers.beforeVariant()) return;
      var next = idx;
      if (chooser) { chooser.next(); next = storageVariants.indexOf(chooser.current()); }
      else if (poolTasks.length > 1) next = (idx + 1 + Math.floor(Math.random() * (poolTasks.length - 1))) % poolTasks.length;
      selectTask(next, true);
      updateVariantLabel(true);
      questionDiv.setAttribute('tabindex', '-1'); questionDiv.focus();
    });
    if (generated) {
      cell.mathExercise = {
        getVariant: currentVariant,
        getVariantContext: function() {return generated.variants[idx]['variant-context'] || '';},
        selectVariant: function(id) {
          var next = generated.variants.findIndex(function(v){return v.id===id;});
          if (next < 0) throw new Error('Invalid variant selection');
          if (chooser) {
            var choice = storageVariants[next];
            chooser.restore({variant:choice.proposal ? null : choice,
              proposal:choice.proposal ? {id:choice.id,hash:choice.hash} : undefined,seen:chooser.seen()});
          }
          selectTask(next, true);
        },
        checkFixture: async function(record, fixture) {
          if(mode!=='custom') await prepareRuntime(checkOpts.packages);
          var options=Object.assign({}, checkOpts, {checker:record.checker,
            questionContext:nativeVariants ? record.context : undefined,
            variant:nativeVariants ? record.context.variant : JSON.parse(JSON.stringify({id:record.id, parameters:record.parameters, derived:record.derived, fingerprint:record.fingerprint, context:record['variant-context']}))});
          if(mode==='custom') return [await checkCustom(fixture.response || {kind:'expressions', raw:fixture.answers || [], inputs:{}}, options)];
          var rendered=renderTaskText(record.question, cell.id+'-review', vars, vecdir, mode, !nativeVariants);
          var box=document.createElement('div');box.innerHTML=rendered.html;
          var fields=Array.from(box.querySelectorAll('input[data-answer],textarea[data-answer]'));
          if(fields.length!==(fixture.answers || []).length) throw new Error('Fixture answer count does not match fields');
          var results=[];
          for(var i=0;i<fields.length;i++){fields[i].value=fixture.answers[i];results.push(await checkField(fields[i],mode,options));}
          return results;
        }
      };
      publishVariant();
      if(generated.review) setupVariantReview(cell, generated);
    }

    var similar = window.MathSimilar && !checkOpts.generated && window.MathSimilar.attach({
      cell: cell, mode: mode, language: ME_CFG.lang,
      task: function () {return questionText(cell, fieldIds, fieldLabel);},
      contexts: function () {return resolveContexts(cell);},
      options: function () {return JSON.parse(JSON.stringify(checkOpts));},
      render: renderTaskText, typeset: renderMathInQuestion, setup: setupCell,
      call: function (name, request, onStart) {
        if (name === 'check_custom') return runPrivate(async function (py) {
          await prepareCustom(py, Object.assign({}, checkOpts, {checker: request.checker}));
          return JSON.parse(await callCheckers(py, name, request, onStart));
        });
        return runOnCurrentRuntime(async function (py) {return JSON.parse(await callCheckers(py, name, request, onStart));});
      },
      changed: function () {if (storedAnswers && storedAnswers.generatedChanged) storedAnswers.generatedChanged();}
    });
    if (window.MathExerciseStore && !catalogReview && !checkOpts.generated) {
      storedAnswers = window.MathExerciseStore.attach({
        element: cell, question: questionDiv, id: cell.dataset.ctmId || label, lang: ME_CFG.lang,
        graphical: !!checkOpts.responseSource, generated: similar,
        variant: function () {return chooser ? chooser.state().variant : storedVariant();},
        proposal: function () {return chooser ? chooser.state().proposal : undefined;},
        allowProposals: nativeVariants,
        seen: chooser ? function () {return chooser.seen();} : undefined,
        choice: chooser ? function () {return chooser.state();} : undefined,
        initializeChoice: chooser ? function (saved) {
          var next = makeChooser(saved);
          if (next !== idx) selectTask(next);
          updateVariantLabel();
        } : undefined,
        variants: function () { return storageVariants; },
        fields: function () {
          refreshFields();
          return fieldIds.map(function (id, index) {
            return {element: document.getElementById(id), label: fieldLabel(index),
              key: typeof configuredFieldLabels[index] === 'string' ? configuredFieldLabels[index].trim() : ''};
          });
        },
        select: function (variant) {
          var next = variantIndex(variant);
          if (next >= 0 && next !== idx) selectTask(next);
        },
        invalidate: clearAssessmentAfterResize
      });
    }

    // Optional boards receive only the producer's public projection, after saved choice hydration.
    if (cell.dataset.variantBoards && window.MathExerciseBoards) {
      try {
        variantBoards = window.MathExerciseBoards.attach({label: label, title: cell.dataset.variantBoardTitle,
          boards: JSON.parse(cell.dataset.variantBoards), getVariant: function () {
            var row = nativeVariants ? generated.variants[idx] : null;
            var identity = chooser ? chooser.current() : storedVariant();
            return {n: identity && identity.proposal !== true ? identity.n : null,
              id: identity && identity.id, values: row && row.values || {}};
          }});
      } catch (error) { console.warn('math-exercise: optional variant board unavailable', error); }
    }

    // ---- Shared AI Feedback adapter: collection never invokes Python ----
    if (feedbackBtn) {
      var F = window.AIFeedback;
      var output = document.createElement('div');
      output.className = 'ai-feedback-output';
      fbDiv.after(output);
      output.setAttribute('aria-live', 'polite');
      feedbackHandle = F.attach({
        contextRefs: function () { return cell.dataset.contextMode === 'none' ? '' : cell.dataset.contextRefs; },
        integration: 'math-exercise', policySelection: JSON.parse(cell.dataset.feedbackPolicy || '{}'), requestOptions: {imageFallback:'text'}, id: checkOpts.generated ? '' : 'math-' + label, button: feedbackBtn, output: output,
        uiLanguage: L.outputLanguageCode,
        getRequest: async function (state) {
          var before = localSnapshot();
          var structuredInputs = collectDynamicMatrixInputs(questionDiv);
          var responses = fieldIds.map(function (id, i) {
            return { label: fieldLabel(i), value: document.getElementById(id).value.trim(), element: document.getElementById(id) };
          });
          var zeroSized = Object.keys(structuredInputs).some(function (name) {
            return structuredInputs[name].rows === 0 || structuredInputs[name].cols === 0;
          });
          if (equivEditor) responses.push({label: equivData.inputs[0].name, value: equivEditor.read().text, element: null});
          // A drag-and-drop input: its arrangement as text, under the input's name (empty while nothing is placed).
          parsonsSpecs.forEach(function (spec) {
            if (parsonsEditors[spec.name]) responses.push({label: spec.name, value: parsonsAnswerText(spec, parsonsEditors[spec.name].read()), element: null});
          });
          if (!checkOpts.responseSource && !zeroSized && !responses.some(function (field) { return field.value; })) throw new Error(L.needAnswerFirst);
          var external = checkOpts.responseSource ? await collectCustomResponse(fieldIds, checkOpts, true, structuredInputs) : null;
          if (before !== localSnapshot()) throw new Error('The response changed. Request feedback again.');
          var evidence = checkedEvidence && checkedEvidence.snapshot === before &&
            (!external || checkedEvidence.graph === JSON.stringify(external.response)) ? checkedEvidence.results : [];
          var ai = external && external.ai;
          var key = external ? JSON.stringify([external.response, externalAISummary(ai)]) : null;
          if (key !== visualKey) { visualKey = key; visual = ai && ai.image; }
          if (ai) ai = { summary: ai.summary, image: visual };
          return {
            _responseIdentity: external ? JSON.stringify(external.response) : before,
            profile: 'mathematics', task: questionText(cell, fieldIds, fieldLabel),
            materials: resolveContexts(cell),
            responses: [{ id: 'answer', format: 'text', value: external
              ? (externalAISummary(ai) || 'Interactive graphical response submitted; no textual summary is available.')
              : expressionAnswersXml(responses, structuredInputs) }],

            evidence: (cell._similarTrust ? [{label: 'Generated answer-key trust', text: cell._similarTrust()}] : []).concat(evidence.map(function (result) { return { label: 'Private check assessment', text: JSON.stringify(result) }; })),
            attachments: ai && ai.image && /^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(ai.image)
              ? [{ id: 'graph', role: 'response', label: 'Current graph', dataUrl: ai.image }] : [],
            feedback: {language: L.outputLanguageCode}
          };
        }
      });
      questionDiv.addEventListener('input', function () { output.replaceChildren(); });
    }
    if (reconfigBtn) reconfigBtn.replaceWith(window.AIFeedback.settingsButton(L.outputLanguageCode));
    cell._mathExerciseDispose = function () {
      revision++;
      if (stopOnRemoval) stopOnRemoval();
      if (feedbackHandle) feedbackHandle.dispose();
    };
    cell._mathExerciseSetup = true;

  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  window.MathExercise = Object.assign(window.MathExercise || {}, {setupCell: setupCell});

  // Deliberately absent in normal pages.  The repository's Node regression
  // test enables this flag before loading the bundle so it can exercise the
  // real prompt and retry code without making a network request.
  if (window.__mathExerciseTestMode) {
    window.__mathExerciseTestApi = {
      locale: L,
      simpleMarkdown: simpleMarkdown,
      displayErrorMessage: displayErrorMessage,
      splitTop: splitTop,
      parseDynamicMatrixSpec: parseDynamicMatrixSpec,
      dynamicSpecFromElement: dynamicSpecFromElement,
      initializeDynamicMatrices: initializeDynamicMatrices,
      applyCustomAssessment: applyCustomAssessment,
      aggregateResults: aggregateResults,
      resizedDynamicMatrixShape: resizedDynamicMatrixShape,
      renderTaskText: renderTaskText,
      useMathRenderer: function (fn) { renderMathInElementFn = fn; },
      typesetMath: renderMathInQuestion,
      setQuestionContent: setQuestionContent,
      contextText: contextText,
      questionText: questionText,
      resolveContexts: resolveContexts,
      setupCell: setupCell,
      normalizeTaskMathDelimiters: normalizeTaskMathDelimiters,
      localizeStructuralLabel: localizeStructuralLabel,
      expressionAnswersXml: expressionAnswersXml,
      parsonsAnswerText: parsonsAnswerText,
      structuredAssessmentXml: structuredAssessmentXml,
      structuredGroupStatus: structuredGroupStatus,
      parsePackageList: parsePackageList,
      ensurePackages: ensurePackages,
      ensureSympy: ensureSympy,
      checkField: checkField,
      checkCustom: checkCustom,
      stopNormal: stopNormal,
      prepareWhileEditing: prepareWhileEditing,
      notifyExternalLayout: notifyExternalLayout,
      scheduleExternalLayout: scheduleExternalLayout,
    };
  }

  var initialUI = new Promise(function (resolve) {
    document.addEventListener('DOMContentLoaded', resolve, {once: true});
  }).then(async function () {
    var cells = document.querySelectorAll('.math-exercise-cell');
    // Exercises shown as text (a build without AI feedback) only need their maths.
    var texts = document.querySelectorAll('.math-exercise-text .math-exercise-question');
    if (!cells.length && !texts.length) return;
    // Install answer, Check and storage handlers independently of the optional
    // renderer. A slow/broken stylesheet or module must not disable grading.
    if (document.querySelector('.math-exercise-cell[data-mode="equiv"]')) {
      await globalThis.MathExerciseRuntime.whenCheckers();
    }
    var setupErrors = [];
    cells.forEach(function (cell) {
      try { setupCell(cell); }
      catch (error) {
        setupErrors.push(error);
        console.error('math-exercise: exercise initialization failed', error);
        var notice = document.createElement('p');
        notice.className = 'math-setup-unavailable'; notice.setAttribute('role', 'alert');
        notice.textContent = L.exerciseUnavailable || 'This question could not load. Reload the page to try again.';
        cell.appendChild(notice);
        cell.querySelectorAll('button.math-check-btn, button.math-pool-reload').forEach(function (button) { button.disabled = true; });
      }
    });
    // Warm only the private normal grader; custom attempts start fresh.
    var modes = Array.from(cells, function (cell) { return cell.dataset.mode; });
    var ordinary = modes.some(function (mode) { return mode !== 'equiv' && mode !== 'custom' && mode !== 'parsons'; });
    if (ordinary || modes.includes('parsons')) {
      normalWorker(ordinary).ready.catch(function (e) {
        console.warn('math-exercise: Python preload failed (the next Check retries):', e);
      });
    }
    try { await ensureKatex(); }
    catch (error) {
      cells.forEach(function (cell) {
        var warning = document.createElement('p');
        warning.className = 'math-render-unavailable';
        warning.setAttribute('role', 'status');
        warning.textContent = L.renderUnavailable;
        cell.appendChild(warning);
      });
      // Keep the readiness failure visible to the reload decision; the working
      // controls above remain available in the retained document.
      throw error;
    }
    texts.forEach(renderMathInQuestion);
    cells.forEach(function (cell) { renderMathInQuestion(cell); });
    if (setupErrors.length) throw setupErrors[0];
  });
  globalThis.MathExerciseRuntime.trackInitialUI(initialUI);

})();
