// SPDX-License-Identifier: AGPL-3.0-or-later
// Build-time check of the lines that an author wrote in an equivalence reasoning cell (docs/equiv.md): the model answer and the lines that are filled in
// beforehand are read by the same admission as the learner's lines (ctm-checkers, admitEquiv), so that a model answer that no learner could write, or that the
// page would refuse, stops the build and not the first learner's check. Standard input: {"bundle": <path of ctm-checkers-stack.js>, "cells": [{"name",
// "options", "answer": [line], "initial": [line]}]}; standard output: {"problems": [{"name", "what", "line", "text", "message"}]}.
import fs from 'node:fs';
import vm from 'node:vm';

const request = JSON.parse(fs.readFileSync(0, 'utf8'));
const context = {};
context.globalThis = context;
context.self = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(request.bundle, 'utf8'), context, {filename: 'ctm-checkers-stack.js'});
const admission = context.CTMCheckersStack && context.CTMCheckersStack.admission;
if (!admission || typeof admission.admitEquiv !== 'function') {
  process.stdout.write(JSON.stringify({unavailable: 'the admission of ctm-checkers has no admitEquiv (an older ctm-checkers)'}));
  process.exit(0);
}
const problems = [];
const check = (cell, what, lines, comments) => {
  if (!lines.length) return;
  const options = {insertstars: Number.isInteger(cell.options && cell.options.insertstars) ? cell.options.insertstars : 0, comments};
  const result = admission.admitEquiv(lines.join('\n'), options);
  if (result.status === 'blank') return;
  if (result.status === 'invalid' && !result.lines.length) problems.push({name: cell.name, what, line: 0, text: '', message: result.feedback});
  for (const line of result.lines) {
    if (line.status !== 'admitted') problems.push({name: cell.name, what, line: line.index, text: String(line.raw), message: String(line.feedback || 'not valid')});
  }
};
for (const cell of request.cells) {
  // the model answer may hold comments (it is read with them, as the page reads it); the lines filled in beforehand are the learner's, with the cell's option
  check(cell, 'the model answer', cell.answer || [], true);
  check(cell, 'the lines filled in beforehand', cell.initial || [], !!(cell.options && cell.options.comments));
}
process.stdout.write(JSON.stringify({problems}));
