// An exercise is written ```{.math-exercise} (dot form) or ```{math-exercise} (the older form): the same cell either way.
//
// The older form gives Quarto the language class "{math-exercise}"; Quarto 1.8 leaves such a block for filters. Newer Quarto
// reads the name up to the hyphen as a language (`math`) and sends the page to Jupyter. The dot form is a class, not a language,
// so every Quarto leaves it for the filter. These tests render the same exercises in both forms and compare the cells.
//
// QUARTO_BIN (default quarto) renders both forms. CTM_QUARTO_NEWER, the path of a newer Quarto, also renders the dot form there
// with no `engine:` in the page and a Python that has no Jupyter, as a teacher's machine without Jupyter would; the test is
// skipped without it (CI sets it).
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {install,renderEnv} from './helpers/ctm-libs.mjs';

const fence='```';
// Options in `#|` lines and answer fields of several kinds.
const exercises=[
  ['#| label: linear\n#| caption: A linear equation\nFor $3x+2=14$, enter $x=$ _[4].'],
  ['#| label: area\n#| mode: numeric\n#| tolerance: 0.01\nThe area of a circle of radius 3 is _[28.27].'],
  ['#| label: expand\n#| mode: exact\n#| vars: x\n#| reject: (x+1)**2\nExpand $(x+1)^2$: _[x**2 + 2*x + 1].'],
  ['#| label: pair\n#| mode: set\nThe solutions of $x^2=1$ are _[1, -1].'],
];
const body=(open,attributes='')=>exercises.map(([text])=>fence+open.replace('}',attributes+'}')+'\n'+text+'\n'+fence).join('\n\n')+'\n';
const page=(blocks,engine)=>'---\n'+(engine?'engine: markdown\n':'')+'title: Dot form\nformat: html\nfilters: [math-exercise]\nmath-exercise: {feedback: false}\n---\n\n'+blocks;

function project(source){
  const dir=mkdtempSync(join(tmpdir(),'ctm-dot-form-'));
  cpSync(new URL('../_extensions/math-exercise',import.meta.url),join(dir,'_extensions/math-exercise'),{recursive:true});
  install(dir);
  writeFileSync(join(dir,'lesson.qmd'),source);
  return dir;
}
function render(dir,quarto,env={}){
  return spawnSync(quarto,['render','lesson.qmd'],{cwd:dir,env:{...renderEnv,...env},encoding:'utf8',timeout:180000});
}
// A canonical text of an element: attributes in name order (the filter writes them in no fixed order), children in order.
function canon(node){
  if(node.nodeType===3) return node.nodeValue;
  if(node.nodeType!==1) return '';
  const attributes=[...node.attributes].map(a=>a.name+'='+JSON.stringify(a.value)).sort().join(' ');
  return '<'+node.localName+(attributes?' '+attributes:'')+'>'+[...node.childNodes].map(canon).join('')+'</'+node.localName+'>';
}
function cells(dir){
  const dom=new JSDOM(readFileSync(join(dir,'lesson.html'),'utf8'));
  try{
    const found=[...dom.window.document.querySelectorAll('.math-exercise-cell')].map(canon);
    // The scripts and styles the filter adds for the page (name and content hash), not Quarto's own.
    const files=[...dom.window.document.querySelectorAll('script[src],link[href]')]
      .map(el=>el.getAttribute('src')||el.getAttribute('href')).filter(url=>/quarto-contrib\//.test(url)).sort();
    return {found,files};
  }finally{dom.window.close();}
}
function renderedCells(source,quarto,env,engine){
  const dir=project(page(source,engine));
  try{
    const result=render(dir,quarto,env);
    assert.equal(result.status,0,result.stdout+result.stderr);
    return cells(dir);
  }finally{rmSync(dir,{recursive:true,force:true});}
}

const quarto=process.env.QUARTO_BIN||'quarto';

test('the dot form renders the same cells as the older form',()=>{
  const old=renderedCells(body('{math-exercise}'),quarto,{},true);
  const dot=renderedCells(body('{.math-exercise}'),quarto,{},false);
  assert.equal(old.found.length,exercises.length,'the older form renders its exercises');
  assert.equal(dot.found.length,exercises.length,'the dot form renders its exercises');
  assert.deepEqual(dot.found,old.found);
  assert.deepEqual(dot.files,old.files);
});

test('attributes on the opening line of a dot-form block change nothing when the options say the same',()=>{
  // Options are the `#|` lines; an id or key=value on the fence line is not an option. The label is the cell's name either way.
  const plain=renderedCells(body('{.math-exercise}'),quarto,{},false);
  const withAttributes=renderedCells(body('{.math-exercise}',' #fenceid key=value'),quarto,{},false);
  assert.equal(withAttributes.found.length,exercises.length,'the exercises render');
  assert.deepEqual(withAttributes.found,plain.found);
});

test('a dot-form block of another class is not an exercise',()=>{
  const dir=project(page('```{.python}\nprint(1)\n```\n\nNo exercise here.\n'));
  try{
    const result=render(dir,quarto);
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.equal(cells(dir).found.length,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('newer Quarto renders dot-form blocks with no engine setting and no Jupyter, to the same cells',{skip:!process.env.CTM_QUARTO_NEWER&&'CTM_QUARTO_NEWER (the path of a newer Quarto) is not set'},()=>{
  // A Python with no packages at all: a page that Quarto sent to Jupyter would fail to render.
  const bare=mkdtempSync(join(tmpdir(),'ctm-bare-python-'));
  try{
    const made=spawnSync(process.env.CTM_PYTHON||'python3',['-m','venv','--without-pip',join(bare,'venv')],{encoding:'utf8'});
    assert.equal(made.status,0,made.stderr);
    const env={QUARTO_PYTHON:join(bare,'venv','bin','python')};
    const reference=renderedCells(body('{math-exercise}'),quarto,{},true);
    const newer=renderedCells(body('{.math-exercise}'),process.env.CTM_QUARTO_NEWER,env,false);
    assert.equal(newer.found.length,exercises.length);
    assert.deepEqual(newer.found,reference.found);
    assert.deepEqual(newer.files,reference.files);
  }finally{rmSync(bare,{recursive:true,force:true});}
});

const quoted = '{.math-exercise note="a\\\\\\"b\\\\"}';
for (const [open,shown] of [[quoted, fence+quoted],['{.math-exercise}','```{.math-exercise}'],['{math-exercise}','```{math-exercise}'],
  ['{#q1 .math-exercise .extra key="v"}','```{#q1 .math-exercise .extra key="v"}']]) {
  test(`the example source panel shows the opening the author wrote (${open})`,()=>{
    const dir=project(page(fence+open+'\n#| label: example\nCompute 2+2: _[4].\n'+fence+'\n',open==='{math-exercise}'));
    try{
      mkdirSync(join(dir,'_filters'));
      cpSync(new URL('../_filters/example-source.lua',import.meta.url),join(dir,'_filters/example-source.lua'));
      writeFileSync(join(dir,'lesson.qmd'),readFileSync(join(dir,'lesson.qmd'),'utf8').replace('filters: [math-exercise]','filters: [_filters/example-source.lua, math-exercise]'));
      const result=render(dir,quarto);
      assert.equal(result.status,0,result.stdout+result.stderr);
      const dom=new JSDOM(readFileSync(join(dir,'lesson.html'),'utf8'));
      try{
        const doc=dom.window.document;
        assert.equal(doc.querySelectorAll('.math-exercise-cell').length,1);
        assert.ok(doc.querySelector('details[data-source-kind="exercise"] code').textContent.startsWith(shown+'\n'));
        assert.equal(doc.querySelector('.ai-feedback-policy-summary').dataset.integration,'math-exercise');
        assert.equal(doc.querySelector('.ai-feedback-policy-summary').dataset.exercise,'example');
      }finally{dom.window.close();}
    }finally{rmSync(dir,{recursive:true,force:true});}
  });
}
