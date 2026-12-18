// Measure rendered exercises in real Chromium against the previous shared
// runtime, using the same installed ctm-libs, ctm-checkers, and Pyodide files.
// No interception/routing: Chromium's HTTP cache remains enabled.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {createHash, X509Certificate} from 'node:crypto';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
import * as H from './preload-harness.mjs';

// This benchmark also loads the maths renderer. Keep the common harness unchanged.
H.NPM_ASSETS.push(['katex', '0.16.47']);

const baseExtension = process.env.CTM_MATH_BASELINE_EXTENSION;
const checkers = process.env.CTM_CHECKERS_EXTENSION || path.join(H.ROOT, '_extensions/ctm-checkers');
assert.ok(baseExtension, 'Set CTM_MATH_BASELINE_EXTENSION to the old math-exercise extension.');
const trials = Number(process.env.CTM_BENCH_TRIALS || 5);
assert.ok(Number.isInteger(trials) && trials >= 3);
const thinkMs = 1500, repeatChecks = 3;
const reportDir = process.env.CTM_BENCH_REPORT || path.join(H.ROOT, 'test-results/worker-benchmark');
fs.mkdirSync(reportDir, {recursive: true});
const title = '---\ntitle: Worker latency\nlang: en\n---\n';
const q = (options, body) => title + H.fence + '{math-exercise}\n' + options.map(o=>'#| '+o+'\n').join('') + body + '\n' + H.fence + '\n';
const files = {
  'ordinary.qmd': q(['label: ordinary','context: none'], 'Compute $2+2$: _[4]'),
  'custom.qmd': q(['label: custom','mode: custom','context: none','checker: |',
    '  def check(response, symbols):', '      return response["expressions"][0] == 4'], 'Compute $2+2$: ___[]'),
  'custom-numpy.qmd': q(['label: custom-numpy','packages: numpy','mode: custom','context: none','checker: |',
    '  def check(response, symbols):', '      import numpy as np', '      return bool(np.isclose(float(response["expressions"][0]), 4))'], 'Compute $2+2$: ___[]')
};
const scenarios = Object.keys(files).map(name=>name.replace('.qmd',''));
const builds = [['baseline',baseExtension], ['fresh',path.join(H.ROOT,'_extensions/math-exercise')]];
const dirs = [], sites = [];
const samples = [], transfers = [];
const ref = dir => spawnSync('git',['rev-parse','HEAD'],{cwd:dir,encoding:'utf8'}).stdout?.trim() || null;
const metadata = {date:new Date().toISOString(), profile:process.env.CTM_BENCH_PROFILE || 'local CDN',
  cdnBytesPerSecond:Number(process.env.CTM_CDN_RATE || 0),
  cdnLatencyMs:Number(process.env.CTM_CDN_LATENCY || 0),
  trials, repeatChecks, thinkMs, pyodide:H.VERSION, sympy:'1.13.3',
  platform:os.platform(), arch:os.arch(), cpu:os.cpus()[0]?.model,
  logicalCpus:os.cpus().length, runnerMemoryBytes:os.totalmem(),
  refs:{baseline:ref(baseExtension),fresh:ref(H.ROOT),libs:ref(H.LIBS),checkers:process.env.CTM_BENCH_CHECKERS_REF || ref(checkers)},
  quarto:spawnSync(H.QUARTO,['--version'],{encoding:'utf8'}).stdout?.trim(),complete:false};
let cdn, browser, launch;
let cdnBytes=0, cdnRequests=0;
function total(){return {bytes:cdnBytes,requests:cdnRequests};}
function delta(before){return {bytes:cdnBytes-before.bytes,requests:cdnRequests-before.requests};}
async function context(){
  // A unique temporary Chromium profile per trial starts cold and supports
  // a real HTTP disk cache for the second page. Playwright removes it on close.
  return chromium.launchPersistentContext('',{...launch,viewport:{width:1280,height:900},serviceWorkers:'block'});
}
async function open(ctx, build, scenario) {
  const page=await ctx.newPage(), errors=[], external=[], warnings=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(['warning','error'].includes(m.type()))warnings.push(m.text());});
  page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','cdn.jsdelivr.net'].includes(u.hostname))external.push(r.url());});
  await page.addInitScript(()=>{
    const events=[],workers=[];
    globalThis.__workerBench={events,workers,clicked:null};
    const NativeWorker=Worker;
    globalThis.Worker=class extends NativeWorker{
      constructor(url,options){super(url,options);if(options?.name==='ctm-grading'||String(url).includes('pyodide-worker-core.js'))workers.push(performance.now());}
    };
    document.addEventListener('click',e=>{if(e.target.closest?.('.math-check-btn'))__workerBench.clicked=performance.now();},true);
    document.addEventListener('ctm:result',e=>{if(e.detail.component==='math-exercise')events.push({t:performance.now(),click:__workerBench.clicked,status:e.detail.status,score:e.detail.score});});
  });
  const site=sites[builds.findIndex(b=>b[0]===build)];
  await page.goto(site.base+'/'+scenario+'.html',{waitUntil:'load'});
  await page.waitForFunction(()=>{const b=document.querySelector('.math-check-btn');return b&&!b.disabled&&b.getBoundingClientRect().height>0;});
  const uiMs=await page.evaluate(()=>performance.now());
  await page.waitForTimeout(thinkMs);
  return {page,errors,external,warnings,uiMs};
}
async function check(handle, build, scenario, trial, stage, iteration, collect=true){
  const {page,errors,external,warnings}=handle;
  const label=[build,scenario,trial,stage,iteration].join(' / ');
  console.log('Checking: '+label);
  const before=await page.evaluate(()=>({events:__workerBench.events.length,workers:__workerBench.workers.length}));
  const values=['4','2+2','8/2','4'];
  await page.locator('.math-input').fill(values[iteration%values.length]);
  // Keep the first and last repeats immediate. On the middle repeat
  // both builds have the same editing pause before Check.
  if(stage==='same-page-repeat'&&iteration===2)await page.waitForTimeout(thinkMs);
  const atClick=await page.evaluate(()=>__workerBench.workers.length);
  await page.locator('.math-check-btn').click();
  try {
    await page.waitForFunction(n=>__workerBench.events.length===n+1 ||
      (!document.querySelector('.math-check-btn').disabled && !!document.querySelector('.math-fb-err')),before.events,{timeout:180000});
  } catch(error) {
    throw new Error(label+' did not finish: '+JSON.stringify({feedback:await page.locator('.math-feedback-area').innerText(),errors,warnings,external}),{cause:error});
  }
  await page.waitForFunction(()=>!document.querySelector('.math-check-btn').disabled);
  const metrics=await page.evaluate(()=>({event:__workerBench.events.at(-1),workers:__workerBench.workers.length,notebookPublished:typeof globalThis.mainPyodide!=='undefined',
    feedback:document.querySelector('.math-feedback-area').innerText,visibleCorrect:!!document.querySelector('.math-fb-ok')}));
  assert.ok(metrics.event?.status==='correct' && metrics.event.score===1 && metrics.visibleCorrect,
    label+' did not grade correctly: '+JSON.stringify({metrics,errors,warnings,external}));
  assert.ok(Number.isFinite(metrics.event.click)&&metrics.event.t>=metrics.event.click);
  if(build==='fresh'){
    assert.equal(metrics.notebookPublished,false,'standalone math must not publish the notebook worker');
    if(scenario!=='ordinary'){
      assert.equal(metrics.workers-before.workers,1,'one new worker per custom answer and Check');
      if(stage==='same-page-repeat'&&iteration===2)assert.equal(atClick-before.workers,1,'editing prepares the unused worker');
    }
    else if(stage==='same-page-repeat')assert.equal(metrics.workers-before.workers,0,'ordinary repeats must reuse the grader');
  }
  assert.deepEqual(errors,[]);
  const measuredStage=stage==='same-page-repeat'&&iteration===2?'repeat-after-edit':stage;
  const row={build,scenario,trial,stage:measuredStage,iteration,checkMs:metrics.event.t-metrics.event.click,
    uiMs:handle.uiMs,workerCount:metrics.workers,workersDuringEdit:atClick-before.workers,workersStartedDuringCheck:metrics.workers-atClick,external:[...new Set(external)]};
  if(collect){samples.push(row);console.log(JSON.stringify(row));}
}
function quantile(a,p){const sorted=[...a].sort((a,b)=>a-b);const k=(sorted.length-1)*p;
  return sorted[Math.floor(k)]+(sorted[Math.ceil(k)]-sorted[Math.floor(k)])*(k%1);}
function writeReport(){
  const groups=[];
  for(const scenario of scenarios)for(const stage of ['cold-first','same-page-repeat','repeat-after-edit','warm-cache-new-page'])for(const [build] of builds){
    const rows=samples.filter(s=>s.scenario===scenario&&s.stage===stage&&s.build===build);
    if(!rows.length)continue;
    // Use each trial's median, so repeated checks are not treated as independent browser starts.
    const independent=[...new Set(rows.map(r=>r.trial))].map(n=>quantile(rows.filter(r=>r.trial===n).map(r=>r.checkMs),.5));
    groups.push({scenario,stage,build,nTrials:independent.length,nChecks:rows.length,medianMs:quantile(independent,.5),minMs:Math.min(...independent),maxMs:Math.max(...independent)});
  }
  const fmt=n=>Math.round(n).toString();
  const md=['# Maths worker benchmark','',metadata.complete?'Complete run.':'**Incomplete run: do not use as final performance results.**','',
    'Click to correct feedback event (milliseconds), using the same pinned browser, dependencies and local CDN for both builds. The first check starts after a fixed '+thinkMs+' ms think time. Each trial has its own browser context; warm reloads retain its cache. Same-page repeats use each trial’s median of two immediate checks. The separate repeat-after-edit row allows 1500 ms before clicking Check. Transfer totals include all three repeats. Timing ranges are across independent trials.','',
    '| Exercise | Scenario | Trials | Baseline median (range) | Fresh median (range) | Change |','|---|---|---:|---:|---:|---:|'];
  for(const scenario of scenarios)for(const stage of ['cold-first','same-page-repeat','repeat-after-edit','warm-cache-new-page']){
    const b=groups.find(g=>g.scenario===scenario&&g.stage===stage&&g.build==='baseline'),f=groups.find(g=>g.scenario===scenario&&g.stage===stage&&g.build==='fresh');
    if(!b||!f)continue;
    const paired=[...new Set(samples.filter(s=>s.scenario===scenario&&s.stage===stage&&s.build==='baseline').map(s=>s.trial))].flatMap(trial=>{
      const a=samples.filter(s=>s.scenario===scenario&&s.stage===stage&&s.build==='baseline'&&s.trial===trial).map(s=>s.checkMs),
       c=samples.filter(s=>s.scenario===scenario&&s.stage===stage&&s.build==='fresh'&&s.trial===trial).map(s=>s.checkMs);
      return a.length&&c.length?[quantile(c,.5)-quantile(a,.5)]:[];
    });
    const format=g=>fmt(g.medianMs)+' ('+fmt(g.minMs)+'–'+fmt(g.maxMs)+')';
    md.push('| '+scenario+' | '+stage+' | '+paired.length+' | '+format(b)+' | '+format(f)+' | '+(paired.length?fmt(quantile(paired,.5)):'–')+' |');
  }
  for(const [build] of builds)for(const scenario of scenarios)for(const stage of ['cold-first','same-page-repeat','warm-cache-new-page']){
    const totals=transfers.filter(t=>t.build===build&&t.stage===stage&&t.scenario===scenario);
    md.push('',[build,scenario,stage].join(' ')+' across all trials used '+totals.reduce((v,t)=>v+t.requests,0)+' CDN requests and '+totals.reduce((v,t)=>v+t.bytes,0)+' response body bytes.');
  }
  md.push('','Change is the median paired fresh-minus-baseline difference. Browser/runner metadata, raw check timings, worker counts and completed CDN response body lengths (not wire bytes) are in the JSON artifact. These are controlled Chromium measurements, not device-memory measurements or latency guarantees.');
  const summary=md.join('\n')+'\n';fs.writeFileSync(path.join(reportDir,'summary.md'),summary);
  fs.writeFileSync(path.join(reportDir,'samples.json'),JSON.stringify({metadata,samples,transfers,groups},null,2)+'\n');
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
  console.log(summary);
}
try{
  for(const [,component] of builds){
    const dir=H.renderProject(files,{components:{'math-exercise':component,'ctm-checkers':checkers},filters:['math-exercise']});dirs.push(dir);
    H.renderQuarto(dir);sites.push(await H.serve(dir));
  }
  cdn=await H.serveCdn();
  // The CDN supplies Content-Length directly to writeHead; Node does not
  // retain those headers for getHeader. Count completed GET response bodies,
  // excluding cache hits (no request), HEAD, and 304. This is not wire size.
  cdn.server.prependListener('request',(req,res)=>{
    let declared=0;
    const writeHead=res.writeHead;
    res.writeHead=function(status,...args){
      const headers=typeof args[0]==='string'?args[1]:args[0];
      declared=Number(headers?.['content-length']??res.getHeader('content-length')??0);
      return writeHead.call(this,status,...args);
    };
    res.on('finish',()=>{cdnRequests++;if(req.method!=='HEAD'&&res.statusCode!==304)cdnBytes+=declared;});
  });
  // No context.route(): it would disable HTTP caching. All files come from
  // local servers; DNS refuses every other host.
  const cache=process.env.CTM_TEST_CACHE||path.join(H.ROOT,'.browser-cache');
  const cert=new X509Certificate(fs.readFileSync(path.join(cache,'cert','cdn.crt')));
  const spki=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
  launch={...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
    args:['--ignore-certificate-errors-spki-list='+spki,'--no-proxy-server','--host-resolver-rules=MAP cdn.jsdelivr.net 127.0.0.1:'+cdn.port+', EXCLUDE 127.0.0.1, MAP * ~NOTFOUND']};
  browser=await chromium.launch(launch);
  metadata.browser=browser.version();
  // Prime the server's file cache (not the measured browser contexts), so
  // first-time upstream downloads/unpacking cannot bias one implementation.
  const lock=await H.lockPackages();
  assert.equal(lock.sympy.version,metadata.sympy,'benchmark must use the pinned SymPy version');
  for(const scenario of scenarios)for(const [build] of builds){const ctx=await browser.newContext({serviceWorkers:'block'});try{
    const h=await open(ctx,build,scenario);await check(h,build,scenario,0,'prime',0,false);
    if(build==='fresh'){
      const before=total();
      await check(h,build,scenario,0,'same-page-repeat',1,false);
      assert.deepEqual(delta(before),{requests:0,bytes:0},'repeats must also work without a disk cache');
    }
  }finally{await ctx.close();}}
  for(let trial=1;trial<=trials;trial++)for(const scenario of scenarios){
    // Alternate the measurement order to reduce systematic warm-up/run-order bias.
    for(const [build] of trial%2?builds:[...builds].reverse()){
      const ctx=await context();
      try{
        let started=total(), h=await open(ctx,build,scenario);
        await check(h,build,scenario,trial,'cold-first',0);
        transfers.push({build,scenario,trial,stage:'cold-first',...delta(started)});
        started=total();
        for(let i=1;i<=repeatChecks;i++)await check(h,build,scenario,trial,'same-page-repeat',i);
        const repeated=delta(started);
        transfers.push({build,scenario,trial,stage:'same-page-repeat',...repeated});
        if(build==='fresh')assert.deepEqual(repeated,{requests:0,bytes:0},scenario+' repeats must reuse downloaded files');
        await h.page.close();
        started=total();h=await open(ctx,build,scenario);
        await check(h,build,scenario,trial,'warm-cache-new-page',0);
        transfers.push({build,scenario,trial,stage:'warm-cache-new-page',...delta(started)});
      }finally{await ctx.close();}
    }
  }
  assert.equal(samples.length,trials*scenarios.length*builds.length*(repeatChecks+2));
  metadata.complete=true;
}finally{
  writeReport();
  await browser?.close();
  cdn?.server.close();for(const site of sites)site.server.close();
  for(const dir of dirs)fs.rmSync(dir,{recursive:true,force:true});
}
