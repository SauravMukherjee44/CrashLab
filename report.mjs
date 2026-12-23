import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

// A deliberately narrow snapshot boundary. Never serialize raw input objects.
const [roundDirectory, outputHTML, ...extra] = process.argv.slice(2);
if (!roundDirectory || !outputHTML || extra.length) throw new Error('Usage — node report.mjs ROUND_DIRECTORY OUTPUT_HTML');
const directory = resolve(roundDirectory);
const load = name => JSON.parse(readFileSync(join(directory, name), 'utf8'));
const original = load('evidence.json');
const proposal = load('repair-verification/evidence.json');
load('repair.json'); // Required provenance artifact; its free-form content is intentionally not published.
const done = load('done.json');
const fail = () => { throw new Error('Evidence does not match the expected simulated reservation schema'); };
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : fail();
const text = value => typeof value === 'string' && value.length <= 2048 && !/[\x00-\x1f\x7f]/.test(value) && !/(?:file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\)/.test(value) ? value : fail();
const boolean = value => typeof value === 'boolean' ? value : fail();
const version = value => ['baseline', 'candidate'].includes(value) ? value : fail();
const boundary = value => ['beforeWrite', 'afterCommit', 'none'].includes(value) ? value : fail();
const list = value => Array.isArray(value) && value.length <= 10000 ? value : fail();
function compact(source) {
  const results = list(source.results).map(result => ({
    first: version(result.first), retry: version(result.retry), boundary: boundary(result.boundary), pass: boolean(result.pass), redeliveries: number(result.redeliveries),
    audit: list(result.audit).map(a => ({ orderId: text(a.order.orderId), quantity: number(a.order.quantity), expected: { count: number(a.expected.count), quantity: number(a.expected.quantity) }, actual: { count: number(a.actual.count), quantity: number(a.actual.quantity) }, pass: boolean(a.pass) })),
    rows: list(result.rows).map(row => ({ orderId: text(row.order_id), key: text(row.reservation_key), quantity: number(row.quantity) })),
    exits: list(result.exits).map(e => ({ version: version(e.version), orderId: text(e.orderId), boundary: boundary(e.boundary), signal: e.signal === null ? null : text(e.signal), expectedSignal: e.expectedSignal === null ? null : text(e.expectedSignal), status: e.status === null ? null : number(e.status), acknowledged: boolean(e.acknowledged), ok: boolean(e.ok) }))
  }));
  const identities = results.map(r => [r.boundary, r.first, r.retry].join('|'));
  if (new Set(identities).size !== identities.length) fail();
  // Summary counters must agree with the actual cases, rather than being trusted as display data.
  if (source.total !== results.length || source.passed !== results.filter(r => r.pass).length) fail();
  return results;
}
const timestamp = typeof done.completed === 'string' || typeof done.completed === 'number' ? new Date(done.completed) : new Date(Number.NaN);
if (!Number.isFinite(timestamp.getTime())) throw new Error('done.completed must contain a valid completion time');
const data = { completed: timestamp.toISOString(), original: compact(original), proposal: compact(proposal) };
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const embedded = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>CrashLab — reservation proof</title>
<style>
:root{--paper:#f6f3eb;--ink:#171b22;--muted:#656a70;--line:#d5d4cd;--blue:#254de5;--navy:#142334;--green:#e3ece2;--coral:#f5ded5;--mono:ui-monospace,SFMono-Regular,Consolas,monospace}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Arial,Helvetica,sans-serif;-webkit-font-smoothing:antialiased}main{max-width:1128px;margin:auto;padding:30px 24px 34px}header{display:flex;justify-content:space-between;align-items:center;gap:18px;border-bottom:1px solid var(--line);padding-bottom:22px}.brand{display:flex;align-items:center;gap:10px;font-size:22px;letter-spacing:-1px;font-weight:800}.mark{width:28px;height:28px;position:relative;display:inline-block;background:var(--blue);clip-path:polygon(0 0,100% 0,100% 33%,33% 33%,33% 67%,67% 67%,67% 50%,100% 50%,100% 100%,0 100%)}.meta,.eyebrow,.tag,.small-label{font:10px/1.6 var(--mono);letter-spacing:1.2px;text-transform:uppercase}.meta{color:var(--muted);text-align:right}.eyebrow{margin-top:34px;color:var(--blue)}h1{font-size:clamp(38px,5.9vw,70px);line-height:1.01;letter-spacing:-3px;max-width:960px;margin:14px 0 20px;font-weight:850}.story{font-size:17px;line-height:1.65;max-width:810px;margin:0;color:#454b52}.sample{display:inline-block;border:1px solid var(--line);padding:4px 8px;margin-top:18px;color:var(--muted)}.toolbar{display:flex;justify-content:space-between;align-items:end;gap:20px;margin:32px 0 20px;border-top:1px solid var(--line);padding-top:20px}.tabs{display:flex;gap:4px;flex-wrap:wrap}.tabs button{border:1px solid transparent;background:transparent;color:#555d66;padding:10px 12px;font:600 12px/1.3 Arial;cursor:pointer;border-radius:3px}.tabs button[aria-selected=true],.tabs button[aria-pressed=true]{background:var(--navy);color:white}.tabs button:hover{border-color:#83909c}.small-label{display:block;color:var(--muted);margin-bottom:8px}.split{display:grid;grid-template-columns:0.95fr 1.05fr;gap:30px;align-items:start}.section-head{display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin-bottom:12px}h2{font-size:20px;letter-spacing:-.6px;margin:0}.section-head span{font:11px/1.5 var(--mono);color:var(--muted)}.matrix{display:grid;grid-template-columns:58px 1fr 1fr;gap:8px}.axis{font:10px/1.5 var(--mono);text-transform:uppercase;letter-spacing:.6px;color:var(--muted);display:flex;align-items:center;justify-content:center;text-align:center}.cell{position:relative;min-height:162px;padding:17px 12px;text-align:left;color:var(--ink);background:#e9e7e0;border:2px solid transparent;border-radius:4px;cursor:pointer;min-width:0}.cell.good{background:var(--green)}.cell.bad{background:var(--coral)}.cell.selected{border-color:var(--navy);box-shadow:0 0 0 2px var(--paper),0 0 0 3px var(--navy)}.cell strong{font-size:16px;display:block;letter-spacing:-.4px}.cell .outcome{font:11px var(--mono);display:block;margin:10px 0}.cell .units{font-size:12px;line-height:1.55;display:block;overflow-wrap:anywhere}.cell .pair{font:9px/1.5 var(--mono);display:block;margin-bottom:8px;text-transform:uppercase;overflow-wrap:anywhere}.hint{font-size:12px;color:var(--muted);line-height:1.65;margin:16px 0 0}.ledger{background:var(--navy);color:#f1f4f7;border-radius:5px;padding:22px;min-width:0;min-height:430px}.ledger .small-label{color:#a9b8c7}.ledger-head{display:flex;justify-content:space-between;gap:10px;align-items:start;border-bottom:1px solid #3b4858;padding-bottom:16px}.ledger h2{font-size:23px;color:white}.ledger .tabs{margin:14px 0}.ledger .tabs button{color:#bdc9d6;border-color:#4b596a;padding:7px 10px}.ledger .tabs button[aria-pressed=true]{color:var(--navy);background:#f1f4f7;border-color:#f1f4f7}.worker{display:grid;grid-template-columns:60px 1fr;gap:10px;font:11px/1.6 var(--mono);border-bottom:1px solid #344355;padding:12px 0}.worker>span{color:#a9b8c7}.worker strong{display:block;color:#fff;font-weight:500}.worker small{font-size:10px;color:#b9c6d3;display:block;overflow-wrap:anywhere}.key{display:block;color:#cbd8ff;font:11px/1.7 var(--mono);overflow-wrap:anywhere;margin-top:5px}.ledger-note{color:#b9c6d3;font-size:11px;line-height:1.6}.comparison{display:grid;grid-template-columns:1fr 1fr;gap:14px;border-bottom:1px solid #344355;padding:16px 0}.comparison span{font:9px var(--mono);letter-spacing:1px;color:#a9b8c7;text-transform:uppercase}.comparison strong{display:block;font-size:22px;margin:6px 0}.comparison small{font-size:11px;color:#bac7d3}.rows{margin-top:14px}.rows .small-label{margin:0 0 8px}.row{padding:9px 0;border-top:1px solid #344355;font-size:11px}.row b{font-weight:500;color:#e2e8ee}.status-strip{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:23px 0;margin-top:30px}.status-strip strong{font-size:25px;letter-spacing:-.8px}.status-strip p{font-size:12px;line-height:1.6;margin:7px 0 0;color:var(--muted)}footer{display:flex;justify-content:space-between;gap:24px;margin-top:19px;color:var(--muted);font-size:11px;line-height:1.7}button:focus-visible{outline:3px solid var(--blue);outline-offset:4px}.empty{font-size:13px;line-height:1.6}noscript{display:block;padding:24px}#inspector{scroll-margin-top:16px}@media(max-width:760px){main{padding:22px 18px}.split{grid-template-columns:1fr;gap:24px}.toolbar{align-items:start;flex-direction:column;gap:16px}h1{letter-spacing:-1.8px}.meta{font-size:8px;letter-spacing:.5px}.cell{min-height:147px}.status-strip{gap:15px;grid-template-columns:1fr}.status-strip>div+div{border-top:1px solid var(--line);padding-top:15px}footer{flex-direction:column;gap:4px}.matrix{grid-template-columns:46px 1fr 1fr}.ledger{padding:18px}.tabs button{padding:9px 10px}.story{font-size:15px}}@media(prefers-reduced-motion:no-preference){button{transition:background .15s,border-color .15s}}
</style></head><body><main>
<header><div class="brand"><span class="mark" aria-hidden="true"></span>CrashLab</div><div class="meta">One round · completed UTC<br><time datetime="${escape(data.completed)}">${escape(data.completed.replace('T', ' ').replace('Z', ' UTC'))}</time></div></header>
<div class="eyebrow">Reservation integrity / simulated proof</div><h1 id="headline">A tested handoff, under the microscope.</h1><p class="story" id="story"></p><div class="sample tag">Sample data · simulated Node SQLite order reservations</div>
<div class="toolbar"><div><span class="small-label">01 / interruption boundary</span><div class="tabs" role="tablist" aria-label="Interruption boundary" id="boundaries"><button role="tab" id="tab-beforeWrite" aria-controls="workspace" data-boundary="beforeWrite" aria-selected="false" tabindex="-1">Before write</button><button role="tab" id="tab-afterCommit" aria-controls="workspace" data-boundary="afterCommit" aria-selected="true">After commit</button><button role="tab" id="tab-none" aria-controls="workspace" data-boundary="none" aria-selected="false" tabindex="-1">Redelivery after ACK</button></div></div><div><span class="small-label">02 / implementation · all boundaries</span><div class="tabs" role="group" aria-label="Implementation" id="implementations"><button data-mode="original" aria-pressed="true">Original</button><button data-mode="proposal" aria-pressed="false">Tirion proposal</button></div></div></div>
<section id="workspace" role="tabpanel" aria-labelledby="tab-afterCommit" class="split"><div><div class="section-head"><h2>Version pair outcomes</h2><span id="boundary-count"></span></div><div class="matrix" id="matrix" aria-label="First worker rows and retry worker columns"></div><p class="hint">Rows choose the first worker. Columns choose the retry worker. Select any pair to inspect its recorded ledger. Color reports the measured outcome, including worker exits.</p></div><section class="ledger" id="inspector" aria-label="Selected ledger"><div id="detail" aria-live="polite"></div></section></section>
<section class="status-strip" aria-label="Proposal review"><div><span class="small-label">Matched original → proposal cases</span><strong id="changes"></strong><p id="coverage"></p></div><div><span class="small-label">Human review</span><strong>Pending</strong><p>Tirion proposal only. No approval or production readiness is asserted.</p></div><div><span class="small-label">External Sonar gate</span><strong>Unverified</strong><p>No production changes. These results cover only the recorded simulated cases.</p></div></section>
<footer><span>CrashLab / a single-round evidence snapshot</span><span>Local, self-contained report · no telemetry · no external resources</span></footer><noscript>Enable JavaScript to inspect the embedded evidence snapshot.</noscript>
</main><script type="application/json" id="evidence">${embedded}</script><script>
'use strict';
const evidence = JSON.parse(document.getElementById('evidence').textContent);
const state = { mode: 'original', boundary: 'afterCommit', first: 'baseline', retry: 'candidate', purchase: 0 };
const $ = id => document.getElementById(id);
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const names = {beforeWrite:'Before write',afterCommit:'After commit',none:'Redelivery after ACK'};
const pairName = (first,retry) => first === retry ? (first === 'baseline' ? 'Same-version baseline' : 'Same-version candidate') : first === 'baseline' ? 'Deploy' : 'Rollback';
const lookup = (rows,b,f,r) => rows.find(x => x.boundary === b && x.first === f && x.retry === r);
const identity = x => [x.boundary,x.first,x.retry].join('|');
const passed = rows => rows.filter(x => x.pass).length;
const units = a => a.actual.quantity + ' units / ' + a.actual.count + ' reservation' + (a.actual.count === 1 ? '' : 's');
function story() {
 const rows=evidence[state.mode], deploy=lookup(rows,'afterCommit','baseline','candidate'), base=lookup(rows,'afterCommit','baseline','baseline'), candidate=lookup(rows,'afterCommit','candidate','candidate');
 const both=base?.pass && candidate?.pass && deploy?.pass === false;
 $('headline').textContent=both ? 'Both versions pass. The handoff fails.' : 'A tested handoff, under the microscope.';
 const a=deploy?.audit[0];
 const intro=state.mode === 'original' ? 'Original implementation.' : 'Tirion proposal.';
 $('story').textContent= intro + (a ? ' In the first recorded after-commit baseline → candidate order, the ledger contains ' + a.actual.count + ' reservation' + (a.actual.count===1?'':'s') + ' totaling ' + a.actual.quantity + ' units against ' + a.expected.count + ' expected reservation' + (a.expected.count===1?'':'s') + ' and ' + a.expected.quantity + ' units. This deploy case ' + (deploy.pass?'passes':'fails') + ' across its ' + deploy.audit.length + ' tested orders.' : ' No after-commit baseline → candidate order was recorded. Select a measured pair below.');
}
function render() {
 const rows=evidence[state.mode], subset=rows.filter(r=>r.boundary===state.boundary);
 story();
 document.querySelectorAll('[data-mode]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.mode===state.mode));const cases=evidence[b.dataset.mode];b.textContent=(b.dataset.mode==='original'?'Original':'Tirion proposal')+' · '+passed(cases)+'/'+cases.length+' pass';});
 document.querySelectorAll('[data-boundary]').forEach(b=>{const active=b.dataset.boundary===state.boundary;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
 $('workspace').setAttribute('aria-labelledby','tab-'+state.boundary);
 $('boundary-count').textContent=passed(subset)+' / '+subset.length+' tested pass';
 let matrix='<div class="axis">First ↓<br>Retry →</div><div class="axis">Baseline</div><div class="axis">Candidate</div>';
 for(const first of ['baseline','candidate']) {matrix+='<div class="axis">'+esc(first)+'</div>';for(const retry of ['baseline','candidate']) {const r=lookup(rows,state.boundary,first,retry),selected=state.first===first&&state.retry===retry;matrix+='<button class="cell '+(r?(r.pass?'good':'bad'):'')+(selected?' selected':'')+'" data-first="'+first+'" data-retry="'+retry+'" aria-pressed="'+selected+'" aria-controls="detail"><span class="pair">First '+first+'<br>Retry '+retry+'</span><strong>'+pairName(first,retry)+'</strong><span class="outcome">'+(r?(r.pass?'PASS':'FAIL'):'NOT RECORDED')+'</span><span class="units">'+(r?r.audit.map((a,i)=>'Order '+(i+1)+' · '+esc(units(a))).join('<br>'):'No measured outcome')+'</span></button>';}}
 $('matrix').innerHTML=matrix;
 const selected=lookup(rows,state.boundary,state.first,state.retry);
 renderDetail(selected);
 const before=new Map(evidence.original.map(r=>[identity(r),r]));let fixed=0,regressed=0,matched=0;
 for(const r of evidence.proposal){const old=before.get(identity(r));if(!old)continue;matched++;if(!old.pass&&r.pass)fixed++;if(old.pass&&!r.pass)regressed++;}
 $('changes').textContent=fixed+' fixed · '+regressed+' regressed';
 $('coverage').textContent=matched+' matched cases · '+(evidence.original.length-matched)+' original-only · '+(evidence.proposal.length-matched)+' proposal-only. Counts compare full-case outcomes, not just the selected boundary.';
}
function renderDetail(r) {
 if(!r){$('detail').innerHTML='<span class="small-label">Ledger inspector</span><h2>'+pairName(state.first,state.retry)+'</h2><p class="empty">No case was recorded for this pair and boundary. No outcome is inferred.</p>';return;}
 state.purchase=Math.min(state.purchase,Math.max(0,r.audit.length-1));const a=r.audit[state.purchase];
 let out='<div class="ledger-head"><div><span class="small-label">03 / ledger inspector</span><h2>'+pairName(r.first,r.retry)+'</h2></div><span class="tag">'+(r.pass?'PASS':'FAIL')+'</span></div><div class="tabs" role="group" aria-label="Purchase">'+r.audit.map((_,i)=>'<button data-purchase="'+i+'" aria-pressed="'+(state.purchase===i)+'">Purchase '+(i+1)+'</button>').join('')+'</div>';
 if(!a){$('detail').innerHTML=out+'<p class="empty">No order audit was recorded.</p>';return;}
 const exits=r.exits.filter(e=>e.orderId===a.orderId),first=exits[0],retries=exits.slice(1),ledger=r.rows.filter(row=>row.orderId===a.orderId);
 const exitLabel=e=>e ? (e.signal || 'exit '+e.status)+(e.acknowledged?' · ACK':' · no ACK')+' · '+(e.ok?'expected exit':'unexpected exit') : 'Not recorded';
 out+='<div class="worker"><span>ORDER</span><div><strong>'+esc(a.orderId)+'</strong><small>Requested '+a.quantity+' units</small></div></div>';
 out+='<div class="worker"><span>FIRST</span><div><strong>'+esc(r.first)+' worker</strong><small>'+esc(names[r.boundary])+' · '+esc(exitLabel(first))+'</small><small>Expected signal '+esc(first?.expectedSignal ?? 'none')+'</small></div></div>';
 out+='<div class="worker"><span>RETRY</span><div><strong>'+esc(r.retry)+' worker · '+retries.length+' recorded deliveries</strong><small>'+r.redeliveries+' configured redeliveries per order</small>'+retries.map((e,i)=>'<small>Retry '+(i+1)+' · '+esc(exitLabel(e))+'</small>').join('')+'</div></div>';
 out+='<div class="comparison"><div><span>Expected</span><strong>'+a.expected.quantity+' units</strong><small>'+a.expected.count+' reservation'+(a.expected.count===1?'':'s')+'</small></div><div><span>Observed</span><strong>'+a.actual.quantity+' units</strong><small>'+a.actual.count+' reservation'+(a.actual.count===1?'':'s')+' · order audit '+(a.pass?'passes':'fails')+'</small></div></div>';
 out+='<div class="rows"><span class="small-label">Actual committed reservation keys</span>'+ (ledger.length?ledger.map(row=>'<div class="row"><b>'+row.quantity+' units</b><code class="key">'+esc(row.key)+'</code></div>').join(''):'<p class="ledger-note">No committed rows for this order.</p>')+'</div><p class="ledger-note">Keys are the recorded final ledger, not a reconstructed per-worker trace. The full-case verdict also checks worker exits and total ledger row count.</p>';
 $('detail').innerHTML=out;
}
$('boundaries').addEventListener('click',e=>{const b=e.target.closest('[data-boundary]');if(b){state.boundary=b.dataset.boundary;render();}});
$('boundaries').addEventListener('keydown',e=>{const buttons=[...document.querySelectorAll('[data-boundary]')],index=buttons.indexOf(document.activeElement);if(index<0)return;let next;if(e.key==='ArrowRight')next=(index+1)%buttons.length;else if(e.key==='ArrowLeft')next=(index+buttons.length-1)%buttons.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=buttons.length-1;else return;e.preventDefault();buttons[next].click();buttons[next].focus();});
$('implementations').addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(b){state.mode=b.dataset.mode;render();}});
$('matrix').addEventListener('click',e=>{const b=e.target.closest('[data-first]');if(b){state.first=b.dataset.first;state.retry=b.dataset.retry;render();document.querySelector('[data-first="'+state.first+'"][data-retry="'+state.retry+'"]').focus();}});
$('detail').addEventListener('click',e=>{const b=e.target.closest('[data-purchase]');if(b){state.purchase=Number(b.dataset.purchase);renderDetail(lookup(evidence[state.mode],state.boundary,state.first,state.retry));document.querySelector('[data-purchase="'+state.purchase+'"]').focus();}});
render();
</script></body></html>`;
writeFileSync(resolve(outputHTML), html, 'utf8');
