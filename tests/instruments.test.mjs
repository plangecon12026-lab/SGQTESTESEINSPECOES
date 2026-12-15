import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
const temp=await mkdtemp(path.join(tmpdir(),'sgq-instruments-'));
const result=await build({stdin:{contents:`export * as api from './app/api/instruments/route';export * as model from './app/instrument-model';export {contractContext} from './db/contract-context';export {sqlite} from './tests/fixtures/contract-env.mjs';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:path.resolve('tests/fixtures/contract-env.mjs')}));b.onResolve({filter:/management-auth$/},()=>({path:'auth',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function managementApiGuard(){return globalThis.denyInstrumentManagement?Response.json({error:'Unauthorized'},{status:401}):null}export function validOrigin(r){return r.headers.get('Origin')===new URL(r.url).origin&&r.headers.get('Content-Type')==='application/json'}`}))}}]});
await writeFile(path.join(temp,'bundle.mjs'),result.outputFiles[0].text);const {api,model,contractContext,sqlite}=await import(path.join(temp,'bundle.mjs'));
const scoped=(contract,fn)=>contractContext.run(contract,fn);
const base={tag:'PAC-01',name:'Paquímetro',model:'150 mm',serial:'SN1',certificate:'CERT-001',calibrated_on:'2026-10-01',valid_until:'2027-10-01',active:1,notes:'Teste'};
const request=(method,body,origin='https://sgq.test')=>new Request('https://sgq.test/api/instruments',{method,headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});
const list=async(contract)=>{const r=await scoped(contract,()=>api.GET(new Request('https://sgq.test/api/instruments?options=1')));assert.equal(r.status,200);return (await r.json()).instruments;};
test('catalog CRUD is durable, contract-scoped and rejects duplicate TAGs and stale updates',async()=>{
 assert.equal((await scoped('fabrica',()=>api.POST(request('POST',base)))).status,201);
 assert.equal((await scoped('fabrica',()=>api.POST(request('POST',{...base,tag:'pac-01'})))).status,409);
 assert.equal((await scoped('s11d',()=>api.POST(request('POST',base)))).status,201);
 const [f]=await list('fabrica'),[s]=await list('s11d');assert.notEqual(f.id,s.id);assert.equal((await list('future')).length,0);
 const snapshot=model.instrumentSnapshot(f);
 assert.equal((await scoped('s11d',()=>api.PATCH(request('PATCH',{...f,notes:'',certificate:'CROSS'})))).status,409);
 assert.equal((await scoped('fabrica',()=>api.PATCH(request('PATCH',{...f,notes:'',certificate:'RENEWED',valid_until:'2028-10-01'})))).status,200);
 assert.equal((await scoped('fabrica',()=>api.PATCH(request('PATCH',{...f,notes:'',certificate:'STALE'})))).status,409);
 assert.equal((await list('fabrica'))[0].certificate,'RENEWED');assert.equal((await list('s11d'))[0].certificate,'CERT-001');assert.equal(snapshot.certificate,'CERT-001');assert.equal(snapshot.validity,'2027-10-01');assert.equal(snapshot.serial,'PAC-01');
});
test('invalid dates and unauthenticated mutations are rejected while form options remain readable',async()=>{
 for(const patch of [{valid_until:'2026-02-30'},{calibrated_on:'2028-01-01'},{certificate:''},{active:7}])assert.equal((await api.POST(request('POST',{...base,tag:'INVALID',...patch}))).status,400);
 assert.equal((await api.POST(request('POST',base,'https://other.test'))).status,403);
 globalThis.denyInstrumentManagement=true;assert.equal((await api.POST(request('POST',base))).status,401);assert.equal((await api.GET(new Request('https://sgq.test/api/instruments'))).status,401);assert.equal((await list('s11d')).length,1);globalThis.denyInstrumentManagement=false;
});
test('eligible list includes expiry day and excludes expired, inactive and future calibration',()=>{
 assert.equal(model.eligibleInstrument(base,'2027-10-01'),true);assert.equal(model.eligibleInstrument(base,'2027-10-02'),false);assert.equal(model.eligibleInstrument(base,'2026-09-30'),false);assert.equal(model.eligibleInstrument({...base,active:0},'2026-11-17'),false);assert.equal(model.eligibleInstrument(base,'bad'),false);
 assert.equal(model.instrumentStatus(base,'2027-09-15'),'Vence em até 30 dias');assert.equal(model.instrumentStatus(base,'2027-10-02'),'Vencido');assert.equal(model.instrumentStatus({...base,active:0},'2026-11-17'),'Inativo');
});
test.after(async()=>{sqlite.close();await rm(temp,{recursive:true,force:true});});
