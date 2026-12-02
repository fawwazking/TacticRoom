// Contract validation only. No server, browser or database is started.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = process.env.TACTICROOM_CONTRACT_NODE_MODULES
  ? createRequire(path.join(path.resolve(process.env.TACTICROOM_CONTRACT_NODE_MODULES), '..', 'package.json'))
  : require;
const YAML = req('yaml');
const SwaggerParser = req('@apidevtools/swagger-parser');
const Ajv = req('ajv');
const addFormats = req('ajv-formats');
const dir = __dirname;
const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
const json = file => JSON.parse(read(file));
const resolve = (document, pointer) => {
  assert(pointer.startsWith('#/'), `External reference not supported: ${pointer}`);
  return pointer.slice(2).split('/').map(s => s.replace(/~1/g, '/').replace(/~0/g, '~')).reduce((x,k) => {
    assert(x && Object.hasOwn(x,k), `Unresolved reference ${pointer}`);
    return x[k];
  }, document);
};
function semantic(value) {
  if (!value || typeof value !== 'object') return;
  if (value.players) {
    assert.equal(value.players.length, 11, 'Exactly 11 markers');
    assert.equal(new Set(value.players.map(p=>p.marker_id)).size, 11, 'Unique marker ids');
    assert.equal(new Set(value.players.map(p=>p.shirt_number)).size, 11, 'Unique shirt numbers');
  }
  if (value.arrows) {
    assert.equal(new Set(value.arrows.map(a=>a.arrow_id)).size, value.arrows.length, 'Unique arrow ids');
    for (const a of value.arrows) assert(a.start_x!==a.end_x || a.start_y!==a.end_y, 'Nonzero arrow');
  }
  if (value.page) assert.equal(value.page.has_more, value.page.next_cursor!==null, 'Cursor terminal coherence');
  if (value.status==='draft' && value.players) assert.equal(value.shared_at,null);
  if (value.status==='shared' && value.players) assert(value.shared_at, 'Shared timestamp');
  if (value.type==='snapshot') {assert.equal(value.sequence,1);assert.equal(value.version,value.payload.tactic.version);}
  if (value.type==='tactic.updated') {
    assert.equal(value.version,value.payload.tactic.version);
    assert.equal(value.payload.client_mutation_id,value.payload.tactic.last_mutation_id);
  }
  if (value.error?.code==='version_conflict') {
    assert.equal(value.error.details.current_version,value.error.details.current_tactic.version);
    assert.notEqual(value.error.details.base_version,value.error.details.current_version);
  }
  if (typeof value.body==='string') assert(value.body.trim().length>0,'Nonempty normalized comment');
  for (const child of Object.values(value)) semantic(child);
}
async function main() {
  const document = YAML.parseDocument(read('openapi.yaml'), { uniqueKeys:true });
  assert.equal(document.errors.length,0,document.errors.map(e=>e.message).join('\n'));
  const spec = document.toJS();
  await SwaggerParser.validate(path.join(dir,'openapi.yaml'));
  console.log('PASS YAML + OpenAPI 3.0.3 structure and references (Swagger Parser 12.1.0)');
  const clean = x => {
    if(Array.isArray(x)) return x.map(clean);
    if(!x || typeof x!=='object') return x;
    return Object.fromEntries(Object.entries(x).filter(([k])=>k!=='discriminator').map(([k,v])=>[k,clean(v)]));
  };
  const ajv = new Ajv({strict:false,allErrors:true}); addFormats(ajv);
  const base = {components:{schemas:clean(spec.components.schemas)}};
  const cache = new Map();
  const validator = pointer => {
    if(!cache.has(pointer)) cache.set(pointer,ajv.compile({...base,$ref:pointer}));
    return cache.get(pointer);
  };
  for(const key of Object.keys(spec.components.schemas)) validator('#/components/schemas/'+key);
  const operationMap = new Map();
  for(const [route,methods] of Object.entries(spec.paths)) for(const [method,operation] of Object.entries(methods)) {
    assert(!operationMap.has(operation.operationId),'Unique operationId');
    operationMap.set(operation.operationId,operation);
    const parameters = operation.parameters.map(p=>p.$ref?resolve(spec,p.$ref):p);
    if(method!=='get') {
      assert(parameters.some(p=>p.name==='X-CSRF-Token'&&p.required),`CSRF ${route}`);
      assert(parameters.some(p=>p.name==='Origin'&&p.required),`Origin ${route}`);
    }
    for(const p of route.matchAll(/\{([^}]+)\}/g)) assert(parameters.some(x=>x.in==='path'&&x.name===p[1]&&x.required));
    if(operation.security?.length===0) assert(['/auth/csrf','/auth/login','/auth/register'].includes(route));
  }
  const fixtures = json('examples/manifest.json').fixtures;
  assert.equal(new Set(fixtures.map(f=>f.file)).size,fixtures.length);
  const actualFiles = fs.readdirSync(path.join(dir,'examples')).filter(f=>f.endsWith('.json')&&f!=='manifest.json').sort();
  assert.deepEqual(actualFiles,fixtures.map(f=>f.file).sort(),'All fixtures registered');
  let positive=0,negative=0;
  for(const f of fixtures) {
    const value=json('examples/'+f.file); const validate=validator(f.schema);
    const expected=f.expected_valid!==false;
    assert.equal(validate(value),expected,`${f.file}: ${JSON.stringify(validate.errors)}`);
    if(expected){positive++;semantic(value);} else negative++;
    if(f.operation_id) {
      const operation=operationMap.get(f.operation_id);assert(operation,`Unknown operation ${f.operation_id}`);
      let schema;
      if(f.direction==='request') schema=operation.requestBody.content['application/json'].schema;
      else {
        let response=operation.responses[String(f.status)];assert(response,`Undeclared HTTP status ${f.file}`);
        if(response.$ref) response=resolve(spec,response.$ref);
        schema=response.content['application/json'].schema;
      }
      const check=validator(schema.$ref);
      assert.equal(check(value),expected,`Operation schema mismatch ${f.file}: ${JSON.stringify(check.errors)}`);
    }
    if(f.file.endsWith('.event.json')) assert(validator('#/components/schemas/ServerEvent')(value),`Union ${f.file}`);
  }
  let inline=0;
  function inspect(x) {
    if(!x || typeof x!=='object')return;
    if(x.schema?.$ref && x.examples) for(const e of Object.values(x.examples)) if(Object.hasOwn(e,'value')) {
      const check=validator(x.schema.$ref);assert(check(e.value),JSON.stringify(check.errors));inline++;
    }
    for(const child of Object.values(x))inspect(child);
  }
  inspect(spec);
  // Catch corrupt cross-file correlations that a structural schema cannot detect.
  const patch=json('examples/tactic-patch.request.json');
  const response=json('examples/tactic-patch.success.json').data;
  const event=json('examples/ws-tactic-updated.event.json').payload;
  assert.deepEqual(response,event);
  assert.equal(patch.base_version+1,response.tactic.version);
  assert.equal(patch.client_mutation_id,response.client_mutation_id);
  assert.deepEqual(patch.players,response.tactic.players);
  const first=json('examples/comment-create.success.json').data;
  const replay=json('examples/comment-retry.success.json').data;
  assert.deepEqual(first.comment,replay.comment);assert.equal(first.replayed,false);assert.equal(replay.replayed,true);
  const csrfKey=spec.components.parameters.Csrf.name;
  assert.equal(csrfKey,'X-CSRF-Token');
  const stream=spec.paths['/ws/teams/{team_id}/tactics/{tactic_id}'].get;
  assert.equal(stream['x-websocket'].server_message.$ref,'#/components/schemas/ServerEvent');
  assert(stream.parameters.some(p=>p.$ref==='#/components/parameters/Origin'));
  for(const file of ['events.md','../docs/decisions.md','../docs/handoff/backend.md','examples/README.md']) {
    const body=read(file);
    for(const m of body.matchAll(/\]\(([^)]+)\)/g)) {
      const target=m[1].split('#')[0];
      if(!target || /^[a-z]+:/i.test(target))continue;
      assert(fs.existsSync(path.resolve(dir,path.dirname(file),decodeURIComponent(target))),`Broken link ${file}: ${target}`);
    }
  }
  console.log(`PASS ${Object.keys(spec.components.schemas).length} compiled schemas; ${operationMap.size} operations`);
  console.log(`PASS ${positive} valid fixtures + ${negative} intentionally invalid requests; ${inline} inline examples`);
  console.log('PASS operation/status mapping, event union, field invariants, response/event correlation, idempotency fixtures, document links');
  console.log('NOT RUN: implementation, PostgreSQL, browser, WebSocket runtime, latency or security integration tests');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
