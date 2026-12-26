// Run with Node 18+ from a trusted checkout. No network, third-party modules or credentials.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { runInNewContext, Script } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const file = 'workflow-de-cnc-price-watch.json';
const read = name => readFileSync(join(root, name), 'utf8');
const flow = JSON.parse(read(file));
const nodes = new Map(flow.nodes.map(n => [n.name, n]));
const node = name => {
  assert.ok(nodes.has(name), 'Missing node ' + name);
  return nodes.get(name);
};
const kind = n => n.type.replace(/^n8n-nodes-base\./, '');
const edges = (name, index) => (flow.connections[name]?.main[index] || []).map(e => e.node);
const sources = ['DE'];
const outputs = ['Send to Slack', 'Send by email', 'POST report'];
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const scripts = new Map();
for (const n of nodes.values()) {
  if (kind(n) === 'code') {
    scripts.set(n.name, new Script('(function(){\n' + n.parameters.jsCode + '\n})()', {filename: n.name + '.js'}));
  }
}
test('Graph, node references, IDs, both IF ports and reachability', () => {
  assert.equal(flow.active, false);
  assert.equal(nodes.size, flow.nodes.length);
  assert.equal(new Set(flow.nodes.map(n => n.id)).size, nodes.size);
  for (const [key, value] of Object.entries(flow.connections)) {
    const count = kind(node(key)) === 'if' ? 2 : 1;
    assert.equal(value.main.length, count);
    for (const port of value.main) {
      assert.ok(port.length);
      for (const edge of port) {
        node(edge.node);
        assert.equal(edge.index, 0);
        assert.equal(edge.type, 'main');
      }
    }
  }
  for (const start of ['Manual preview', 'Monday at 08h']) {
    const visited = new Set(), queue = [start];
    while (queue.length) {
      const name = queue.shift();
      if (visited.has(name)) continue;
      visited.add(name);
      queue.push(...edges(name, 0), ...edges(name, 1));
    }
    for (const n of nodes.values()) {
      if (['stickyNote','manualTrigger','scheduleTrigger'].includes(kind(n))) continue;
      assert.ok(visited.has(n.name), n.name + ' is disconnected');
      if (!outputs.includes(n.name) && n.name !== 'Preview only') assert.ok(flow.connections[n.name]);
      assert.equal(!!n.disabled, outputs.includes(n.name));
      for (const m of JSON.stringify(n.parameters).matchAll(/\$\('([^']+)'\)/g)) node(m[1]);
    }
  }
  assert.equal(scripts.size, 8);
  assert.ok(nodes.size - 4 >= 20);
  assert.equal(kind(node('Manual preview')), 'manualTrigger');
  assert.equal(kind(node('Monday at 08h')), 'scheduleTrigger');
  assert.equal(flow.settings.timezone, 'Europe/Berlin');
  assert.deepEqual(node('Monday at 08h').parameters.rule.interval,
    [{field:'weeks', weeksInterval:1, triggerAtDay:[1], triggerAtHour:8, triggerAtMinute:0}]);
  assert.deepEqual(edges('Scheduled delivery?', 0), outputs);
  assert.deepEqual(edges('Scheduled delivery?', 1), ['Preview only']);
  const notes = flow.nodes.filter(n => kind(n) === 'stickyNote');
  assert.equal(notes.filter(n => n.parameters.color === 1).length, 1);
  assert.equal(notes.filter(n => n.parameters.color === 7 && n.parameters.content.split(/\s+/).length < 50).length, 3);
});
test('Public files, no embedded credentials, private paths, pinned data or contact addresses', () => {
  const allowed = ['.gitignore', 'LICENSE', 'README.md', 'PUBLISH_KIT.md', file, 'test'];
  for (const f of readdirSync(root)) assert.ok(allowed.includes(f) || f === '.git', 'Unexpected package entry ' + f);
  assert.deepEqual(readdirSync(join(root,'test')), ['verify_workflow.mjs']);
  const secrets = [
    /apify_api_[a-z0-9_-]{10,}/i, /(?:ghp_|github_pat_|xox[baprs]-|sk-)[a-z0-9_-]{14,}/i,
    /\bbearer\s+[a-zA-Z0-9._~-]{12,}/i, /(?:token|password|api[_-]?key|secret)["']?\s*[:=]\s*["']?[a-z0-9_-]{8,}/i,
    /hooks\.slack\.com\/services\/[a-z0-9/]+/i, /[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,}/i,
    /[A-Z]:[\\/]+Users[\\/]|\/(?:Users|home)\/[a-z\d]/i, /BEGIN [A-Z ]*PRIVATE KEY/,
  ];
  for (const f of [...allowed.slice(0,-1),'test/verify_workflow.mjs']) {
    const data = read(f);
    for (const re of secrets) assert.ok(!re.test(data), 'Potential secret or personal data found in ' + f);
  }
  for (const n of nodes.values()) assert.ok(!n.credentials && !n.webhookId);
  for (const key of ['staticData','pinData','meta','id','versionId']) assert.ok(!Object.hasOwn(flow,key));
  assert.equal(node('POST report').parameters.url,'={{ $vars.WATCH_DE_WEBHOOK_URL }}');
  assert.equal(node('POST report').parameters.genericAuthType, 'httpHeaderAuth');
  assert.equal(node('Send by email').parameters.toEmail, '={{ $vars.WATCH_DE_TO }}');
  assert.equal(node('Send by email').parameters.fromEmail, '={{ $vars.WATCH_DE_FROM }}');
  assert.equal(node('Send to Slack').parameters.channelId.value,'={{ $vars.WATCH_DE_SLACK_CHANNEL }}');
});
test('Single paid entry per source, bounded GET loops, full fields and no POST retries', () => {
  const api = flow.nodes.filter(n => kind(n) === 'httpRequest' && !n.disabled);
  assert.equal(api.length,3 * sources.length);
  for (const n of api) {
    const p = n.parameters;
    assert.match(p.url,/^=?https:\/\/api\.apify\.com\/v2\//);
    assert.equal(p.authentication, 'genericCredentialType');
    assert.equal(p.genericAuthType, 'httpHeaderAuth');
    assert.equal(p.options.redirect.redirect.followRedirects, false);
    assert.equal(p.options.timeout, 30000);
    assert.deepEqual(p.options.response.response, {responseFormat:'json', fullResponse:true});
    assert.equal(n.retryOnFail, false);
    assert.equal(n.onError, 'stopWorkflow');
    assert.ok(!p.sendHeaders && !p.sendQuery);
    assert.equal(p.method, n.name.startsWith('Start ') ? 'POST' : 'GET');
  }
  for (const s of sources) {
    const name = 'Start '+s;
    const actor = 'de-resale-scraper';
    assert.equal(node(name).parameters.url, 'https://api.apify.com/v2/actors/evliya~'+actor+'/runs?memory=512&timeout=600');
    const upstream = [...nodes.keys()].filter(a => [0,1].some(i => edges(a,i).includes(name)));
    assert.deepEqual(upstream, ['Check category']);
    assert.deepEqual(edges(name,0),['Check '+s]);
    assert.deepEqual(edges(s+' succeeded?',1),['Wait '+s+' 15s']);
    assert.deepEqual(edges(s+' succeeded?',0),['Read '+s]);
    assert.deepEqual(edges('Wait '+s+' 15s',0),['Poll '+s]);
    assert.deepEqual(edges('Poll '+s,0),['Check '+s]);
    assert.deepEqual(node('Wait '+s+' 15s').parameters,{resume:'timeInterval',amount:15,unit:'seconds'});
    assert.equal(node('Read '+s).parameters.url,'=https://api.apify.com/v2/datasets/{{ $json.datasetId }}/items?format=json&clean=false&limit=201');
    assert.equal(node('Poll '+s).parameters.url, '=https://api.apify.com/v2/actor-runs/{{ $json.runId }}');
  }
});

// Traverse the shipped graph. Only the HTTP, clock and integration boundaries are simulated.
// Each node receives one item, including HTTP responses with a JSON array for the body.
function simulate({de, stored = {}, manual = false, statuses = {}, alter, trace = [], mode, edit} = {}) {
  const db = structuredClone(stored);
  const first = new Map(), counts = new Map(), inputs = {}, polls = {};
  let name = manual ? 'Manual preview' : 'Monday at 08h';
  let current = {}, brief;
  const lookup = key => ({isExecuted:first.has(key), first:() => ({json:first.get(key)})});
  const context = () => ({
    $input: {all:() => [{json:current}], first:() => ({json:current})}, $json:current, $:lookup,
    $getWorkflowStaticData: scope => { assert.equal(scope,'global'); return db; },
    $execution: {mode: mode || (manual ? 'test' : 'production')}, $runIndex: counts.get(name) || 0,
  });
  const expression = s => runInNewContext(s.slice(3,-2),context(),{timeout:1000});
  for (let steps=0; name && steps<500; steps++) {
    trace.push(name);
    const n = node(name), p = n.parameters;
    let outlet = 0;
    if (n.disabled) {
      assert.ok(!manual);
      assert.ok(current.scheduled);
      break;
    }
    if (kind(n) === 'code') {
      const script = edit && name === 'Watch settings'
        ? new Script('(function(){\n' + edit(p.jsCode) + '\n})()') : scripts.get(name);
      const result = script.runInNewContext(context(), {timeout:1000});
      assert.equal(result.length,1);
      current = structuredClone(result[0].json);
      if (name === 'Save on schedule') brief = current;
    } else if (kind(n) === 'if') {
      const rule = p.conditions.conditions[0];
      assert.equal(rule.operator.operation, 'true');
      const b = expression(rule.leftValue);
      assert.equal(typeof b,'boolean');
      outlet = b ? 0 : 1;
    } else if (kind(n) === 'httpRequest') {
      const s = name.slice(-2);
      const id = 'run'+s;
      if (p.method === 'POST') {
        assert.equal(inputs[s],undefined,'Duplicate paid start');
        inputs[s] = JSON.parse(expression(p.jsonBody));
        polls[s] = 0;
      } else if (name.startsWith('Poll ')) {
        assert.equal(current.runId,id);
        polls[s]++;
      }
      if (name.startsWith('Read ')) {
        assert.equal(current.datasetId,'data'+s);
        const body = de;
        current = {body, statusCode:200, headers:{'x-apify-pagination-total': String(body?.length)}};
      } else {
        const sequence = statuses[s] || ['READY','RUNNING','SUCCEEDED'];
        const status = sequence[Math.min(polls[s], sequence.length - 1)];
        current = {statusCode: p.method === 'POST' ? 201 : 200, body:{data:{id,status,defaultDatasetId: 'data'+s}}};
      }
      if (alter) alter(name,current);
    } else assert.ok(['scheduleTrigger','manualTrigger','wait','noOp'].includes(kind(n)));
    if (!first.has(name)) first.set(name,current);
    counts.set(name,(counts.get(name)||0)+1);
    const next = edges(name,outlet);
    if (next.length > 1) assert.deepEqual(next, outputs);
    name = next[0];
  }
  assert.ok(brief,'No report before traversal limit');
  return {stored:db, brief, result:brief.report, trace, inputs, polls};
}


const deRow = (patch = {}) => ({
  listingId:'42', title:'Test lathe', priceEurNet:20000, priceOnRequest:false, priceCurrency:'EUR',
  conditionEn:'used', vatExcluded:true, location:'Dresden', brand:'Test', model:'A', year:2011,
  sourceUrl:'https://www.resale.de/test/Nr-42', ...patch,
});
const base = {de:[deRow()]};
const expected = {DE:{category:'metal_lathes',pricedOnly:true,maxItems:5,includeDetails:true}};
const multi = {de:Array.from({length:5},(_,i)=>deRow({listingId:i+1}))};
const changed = {de:[deRow({priceEurNet:18000})]};


const run = (opts = {}) => simulate({...base,...opts});
const baseline = run();
const week = (opts = {}) => run({stored:baseline.stored,...opts});
test('Exact Actor inputs, single starts and first successful schedule baseline', () => {
  assert.deepEqual(baseline.inputs,expected);
  assert.equal(baseline.result.baseline,true);
  assert.equal(baseline.result.drops.length,0);
  assert.equal(baseline.result.newlySeen.length,sources.length);
  assert.equal(baseline.stored.weekly.rows.length,sources.length);
  assert.equal(baseline.result.previousAt,null);
  for (const s of sources) assert.equal(baseline.polls[s],2);
  assert.equal(run({mode:'trigger'}).brief.scheduled,true);
  assert.ok(!Object.hasOwn(baseline.brief,'snapshot'));
});
test('Manual and test previews never write or attempt delivery', () => {
  for (const mode of ['manual','test','production']) {
    const r = week({...changed,manual:true,mode});
    assert.equal(r.brief.scheduled,false);
    assert.equal(r.trace.at(-1),'Preview only');
    assert.deepEqual(r.stored,baseline.stored);
  }
  assert.deepEqual(run({manual:true}).stored,{});
  assert.equal(run({mode:'test'}).brief.scheduled,false);
});
test('Scheduled updates retain original links and avoid repeat drops on equal values', () => {
  const r=week(changed);
  assert.equal(r.result.previousAt,baseline.result.capturedAt);
  assert.equal(r.result.drops.length,sources.length);
  for (const d of r.result.drops) assert.ok(d.sourceUrl && r.brief.text.includes(d.sourceUrl));
  assert.equal(run({...changed,stored:r.stored}).result.drops.length,0);
});
test('Input scope change creates a fresh baseline', () => {
  const r=week({...changed,edit:s=>s.replace('"maxItems": 5','"maxItems": 10')});
  assert.equal(r.result.baseline,true);
  assert.equal(r.result.drops.length,0);
});
test('Reject out-of-range and fractional limits before a paid start', () => {
  for (const bad of ['0','-1','201','1.5','null','"5"']) {
    const trace=[];
    assert.throws(()=>run({trace,edit:s=>s.replace('"maxItems": 5','"maxItems": '+bad)}),/1 to 200/);
    assert.ok(trace.every(x=>!x.startsWith('Start ')));
  }
});
test('Five rows per source stay in a single HTTP batch and summary is bounded', () => {
  const r = run(multi);
  for (const s of sources) assert.equal(r.trace.filter(n=>n==='Start '+s).length,1);
  assert.equal(r.result.sampleSize,sources.length*5);
  assert.equal(r.result.newlySeen.length,sources.length*5);
  assert.ok(r.brief.text.length<4000);
});
test('New and unseen IDs express a change in sample membership',()=>{
  const r=week(multi).result;
  assert.equal(r.notSeen.length,sources.length);
  assert.equal(r.newlySeen.length,sources.length*5);
  assert.equal(r.drops.length,0);
});
test('Strip private fields, mentions and unexpected source URLs from state and reports',()=>{
  const r = run({alter:(name,packet)=>{
    if (name.startsWith('Read ')) packet.body=packet.body.map(x=>({...x,title:'<@channel>\n',sourceUrl:'https://invalid.example/path',description:'PRIVATE_DATA',priceUsdApprox:123.45}));
  }});
  for(const row of r.stored.weekly.rows) assert.equal(row.sourceUrl,null);
  assert.doesNotMatch(JSON.stringify([r.stored,r.brief]),/PRIVATE_DATA|@channel|invalid\.example|priceUsdApprox/);
});
test('Delivery destinations, subjects and JSON report map to the selected fields',()=>{
  const $json=week(changed).brief;
  const readExpr = v=>runInNewContext(v.slice(3,-2),{$json},{timeout:1000});
  for (const out of outputs) {
    const n=node(out);
    assert.equal(n.onError,'stopWorkflow');
    assert.equal(n.retryOnFail,false);
    if (out==='POST report') assert.deepEqual(JSON.parse(readExpr(n.parameters.jsonBody)),$json.report);
    else assert.equal(readExpr(n.parameters.text),$json.text);
  }
  assert.equal(readExpr(node('Send by email').parameters.subject),$json.subject);
});
test('An HTTP error response cannot become a successful sample',()=>{
  for(const s of sources) for(const step of ['Start ','Poll ','Read ']){
    const trace=[];
    assert.throws(()=>week({trace,alter:(name,v)=>{if(name===step+s)v.statusCode=503;}}),/run ID|dataset/);
    assert.ok(!trace.includes('Save on schedule'));
  }
});


test('Net EUR drop uses cents and carries source details',()=>{
  const {result:r,brief}=week(changed);
  assert.deepEqual([r.drops[0].key,r.drops[0].previousPriceEurNet,r.drops[0].priceEurNet,r.drops[0].decreaseEur,r.drops[0].decreasePct],['DE:42',20000,18000,2000,10]);
  assert.equal(r.drops[0].year,2011);
  assert.match(brief.text,/EUR 20000\.00 → EUR 18000\.00/);
  assert.equal(r.category,'metal_lathes');
});
test('A one-cent change is real and a fraction that rounds to zero is quiet',()=>{
  assert.equal(week({de:[deRow({priceEurNet:19999.99})]}).result.drops[0].decreaseEur,0.01);
  assert.equal(week({de:[deRow({priceEurNet:19999.999})]}).result.drops.length,0);
});
test('Equal prices, increases and lower USD estimates stay quiet',()=>{
  for(const priceEurNet of [20000,21000]) {
    const r=week({de:[deRow({priceEurNet,priceUsdApprox:1,priceOriginal:1})]}).result;
    assert.equal(r.drops.length+r.review.length,0);
  }
});
test('Thirteen category keys and a CNC switch reset the scope',()=>{
  const keys=['woodworking_planers','metal_cnc_boring','metal_lathes','metal_milling','metal_grinding','metal_presses','metal_sheet','woodworking_saws','plastics_injection','packaging_filling','food_bakery','printing_finishing','power_generators'];
  for(const category of keys) {
    const r=week({...changed,edit:s=>s.replace('metal_lathes',category)});
    assert.equal(r.inputs.DE.category,category);
    assert.equal(r.result.category,category);
    assert.equal(r.result.baseline,category!=='metal_lathes');
  }
});
test('Unsupported category or pricedOnly off blocks paid runs',()=>{
  for(const edit of [s=>s.replace('metal_lathes','unknown'),s=>s.replace('"pricedOnly": true','"pricedOnly": false'),s=>s.replace('"includeDetails": true','"includeDetails": "true"')]){
    const trace=[];
    assert.throws(()=>run({trace,edit}),/category/);
    assert.ok(!trace.includes('Start DE'));
  }
});
test('Matching explicit false VAT flags remain comparable',()=>{
  const old=run({de:[deRow({vatExcluded:false})]});
  const r=run({stored:old.stored,de:[deRow({priceEurNet:17500,vatExcluded:false})]}).result;
  assert.equal(r.drops.length,1);
});
test('Missing or changed listingId never crosses offers with the same model',()=>{
  const r=week({de:[deRow({listingId:'43',priceEurNet:12000})]}).result;
  assert.equal(r.drops.length,0);
  assert.equal(r.newlySeen[0].listingId,'43');
  assert.equal(r.notSeen[0].listingId,'42');
});
test('Mixed batch counts exclusions without saving them',()=>{
  const r=week({de:[deRow({priceEurNet:19000}),deRow({listingId:'43',priceOnRequest:true}),deRow({listingId:'44',priceCurrency:'USD'}),deRow({listingId:'45',priceEurNet:null})]});
  assert.deepEqual(r.result.excluded,{onRequestOrUnknown:1,currency:1,invalidPrice:1});
  assert.equal(r.result.drops.length,1);
  assert.equal(r.stored.weekly.rows.length,1);
  assert.equal(r.result.newlySeen.length,0);
});
for(const [name,patch,reason] of [
  ['VAT changes',{vatExcluded:false},/VAT/],
  ['VAT missing',{vatExcluded:null},/VAT/],
  ['VAT string',{vatExcluded:'true'},/VAT/],
  ['Used vs new',{conditionEn:'new'},/condition/],
  ['Used vs refurbished',{conditionEn:'refurbished'},/condition/],
  ['Blank condition',{conditionEn:' '},/condition/],
  ['Null condition',{conditionEn:null},/condition/],
  ['Unknown condition',{conditionEn:'unknown'},/condition/],
]){
  test(name+' on either side triggers manual review',()=>{
    for(const previous of [true,false]){
      const old=previous?run({de:[deRow(patch)]}):baseline;
      const r=run({stored:old.stored,de:[deRow({priceEurNet:17000,...(previous?{}:patch)})]}).result;
      assert.equal(r.drops.length,0);
      assert.match(r.review[0].reasons.join(' '),reason);
    }
  });
}
test('Two missing VAT flags or conditions cannot serve as matching evidence',()=>{
  for(const pair of [{vatExcluded:null},{conditionEn:null},{conditionEn:'unknown'}]){
    const old=run({de:[deRow(pair)]});
    const r=run({stored:old.stored,de:[deRow({...pair,priceEurNet:15000})]}).result;
    assert.equal(r.drops.length,0);
    assert.equal(r.review.length,1);
  }
});
for(const [name,patch] of [
  ['Explicit request',{priceOnRequest:true}],
  ['Unknown request',{priceOnRequest:null}],
  ['Absent request flag',{priceOnRequest:undefined}],
  ['Request string',{priceOnRequest:'false'}],
  ...['USD','GBP','eur',null,undefined].map(c=>['Invalid currency '+c,{priceCurrency:c}]),
  ...[null,undefined,NaN,Infinity,-1,0,'1000',0.001].map(n=>['Invalid net price '+n,{priceEurNet:n}]),
]){
  test(name+' excluded now and blocked in a prior snapshot',()=>{
    const trace=[];
    assert.throws(()=>week({de:[deRow({priceEurNet:12000,...patch})],trace}),/No eligible/);
    assert.ok(!trace.includes('Save on schedule'));
    const stored=structuredClone(baseline.stored);
    Object.assign(stored.weekly.rows[0],patch);
    const r=run({stored,...changed}).result;
    assert.equal(r.drops.length,0);
    assert.equal(r.review.length,1);
  });
}
test('Price cuts sorted by relative size, independent of source order',()=>{
  const old=run({de:[deRow(),deRow({listingId:'50',priceEurNet:1000})]});
  const r=run({stored:old.stored,de:[deRow({listingId:'50',priceEurNet:800}),deRow({priceEurNet:19000})]}).result;
  assert.deepEqual(r.drops.map(x=>x.listingId),['50','42']);
});

for (const s of sources) {
  test(s+' terminal, transitional and unknown failures stop without another POST', () => {
    for (const status of ['FAILED','ABORTED','TIMED-OUT','ABORTING','TIMING-OUT','UNKNOWN']) {
      for (const seq of [[status],['RUNNING',status]]) {
        const trace = [];
        assert.throws(()=>week({statuses:{[s]:seq},trace}),/No restart/);
        assert.equal(trace.filter(x=>x==='Start '+s).length,1);
        assert.equal(trace.filter(x=>x==='Poll '+s).length,seq.length-1);
        assert.ok(!trace.includes('Read '+s) && !trace.includes('Build brief'));
        assert.equal(trace.at(-1),'Check DE');
      }
    }
  });
  test(s+' polling budget, HTTP timeout, instant success and mismatched IDs', () => {
    const trace=[];
    assert.throws(()=>week({statuses:{[s]:['RUNNING']},trace}),/40 status/);
    assert.equal(trace.filter(n=>n==='Poll '+s).length,40);
    assert.equal(trace.filter(n=>n==='Start '+s).length,1);
    assert.equal(run({statuses:{[s]:['SUCCEEDED']}}).polls[s],0);
    for (const n of ['Start ','Poll ','Read ']) {
      const seen=[];
      assert.throws(()=>week({trace:seen,alter:name=>{if(name===n+s)throw Error('timeout');}}),/timeout/);
      assert.equal(seen.filter(x=>x==='Start '+s).length,1);
      assert.equal(seen.at(-1),n+s);
    }
    assert.throws(()=>week({alter:(name,v)=>{if(name==='Poll '+s)v.body.data.id='wrong';}}),/run ID/);
    assert.throws(()=>week({alter:(name,v)=>{if(name==='Start '+s)v.body.data.id='bad/id';}}),/run ID/);
    assert.throws(()=>week({alter:(name,v)=>{if(name==='Poll '+s)v.body.data.defaultDatasetId=null;}}),/dataset ID/);
  });
  test(s+' rejects empty, duplicated, oversized, truncated and unidentified data before saving', () => {
    const snap = structuredClone(baseline.stored);
    const r = base[s.toLowerCase()][0];
    const id = 'listingId';
    for (const bad of [[],[r,r], [{...r,[id]:null}],Array.from({length:6},(_,i)=>({...r,[id]:i})),{}]) {
      const trace=[];
      assert.throws(()=>week({[s.toLowerCase()]:bad,trace}),/dataset|listing ID/);
      assert.ok(!trace.includes('Build brief'));
      assert.equal(trace.at(-1),'Validate DE');
    }
    assert.throws(()=>week({alter:(name,v)=>{if(name==='Read '+s)v.headers['x-apify-pagination-total']='8';}}),/dataset/);
    assert.deepEqual(baseline.stored,snap);
  });
}
let failures = 0;
for (const [title, fn] of tests) {
  try { fn(); console.log('PASS', title); }
  catch (error) { failures++; console.error('FAIL',title,error.message); }
}
console.log((tests.length-failures)+'/'+tests.length+' checks passed | '+nodes.size+' nodes | '+scripts.size+' Code scripts | HTTP mocked');
if (failures) process.exitCode = 1;
