import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {newRam,validSignature} from '../app/ram-model.ts';
const temp=await mkdtemp(path.join(tmpdir(),'ram-api-'));globalThis.ramTestUser={email:'one@test',displayName:'Pessoa Um',owner:false};
const result=await build({stdin:{contents:`export * as ram from './app/api/ram/route';export {contractContext} from './db/contract-context';export {sqlite} from './tests/fixtures/contract-env.mjs';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:path.resolve('tests/fixtures/contract-env.mjs')}));b.onResolve({filter:/management-auth$/},()=>({path:'auth',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function managementIdentity(){return globalThis.ramTestUser};export function validOrigin(r){return r.headers.get('Origin')===new URL(r.url).origin}`}))}}]});await writeFile(path.join(temp,'bundle.mjs'),result.outputFiles[0].text);const api=await import(path.join(temp,'bundle.mjs'));
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const post=(b,c='s11d')=>api.contractContext.run(c,()=>api.ram.POST(new Request('https://sgq.test/api/ram',{method:'POST',headers:{Origin:'https://sgq.test','Content-Type':'application/json'},body:JSON.stringify(b)})));
const get=(id='',c='s11d')=>api.contractContext.run(c,()=>api.ram.GET(new Request('https://sgq.test/api/ram'+(id?'?id='+id:''))));
let id;
test('RAM saves, rejects cross-contract writes, and records authenticated acceptance with immutable content',async()=>{
 const data=newRam();data.description='Novo equipamento';let r=await post({action:'create',data});assert.equal(r.status,200);id=(await r.json()).id;
 assert.equal((await get(id,'fabrica')).status,404);assert.equal((await post({action:'save',id,version:0,data},'fabrica')).status,404);
 const payload={action:'accept',id,version:0,stage:'initial',accepted:true,name:'Pessoa Um',role:'Gestor',decision:'Aprovado',image,method:'Desenhada'};
 assert.equal((await post({...payload,accepted:false})).status,400);assert.equal((await post({...payload,stage:'final'})).status,409);
 assert.equal((await post(payload)).status,200);const row=(await(await get(id)).json()).record;const signed=JSON.parse(row.initial_acceptance);assert.equal(signed.email,'one@test');assert.equal(signed.hash.length,64);assert.equal(signed.image,image);
 assert.equal((await post({action:'save',id,version:1,data:{...data,description:'alterada'}})).status,409);
 assert.equal((await post(payload)).status,409);
 assert.equal((await post({...payload,stage:'final',version:1})).status,200);
 const original=(await(await get(id)).json()).record;assert.equal(original.status,'Aprovada');assert.equal(original.data,JSON.stringify(data));
 const rev=await post({action:'revise',id,version:2});assert.equal(rev.status,200);const rid=(await rev.json()).id;const revision=(await(await get(rid)).json()).record;assert.equal(revision.revision,1);assert.equal(revision.initial_acceptance,null);assert.equal(revision.final_acceptance,null);assert.equal(revision.data,original.data);
 assert.equal((await post({action:'revise',id,version:2})).status,409);
});
test('saved signatures are isolated by user and contract; deletion preserves signed records',async()=>{
 assert.equal((await post({action:'signature',image})).status,200);assert.equal((await(await get()).json()).signature,image);assert.equal((await(await get('','fabrica')).json()).signature,'');globalThis.ramTestUser={email:'two@test',displayName:'Pessoa Dois'};assert.equal((await(await get()).json()).signature,'');globalThis.ramTestUser={email:'one@test',displayName:'Pessoa Um'};await post({action:'delete-signature'});assert.equal((await(await get()).json()).signature,'');assert.equal(JSON.parse((await(await get(id)).json()).record.initial_acceptance).image,image);
 globalThis.ramTestUser=null;assert.equal((await get()).status,401);assert.equal((await post({action:'create',data:newRam()})).status,401);globalThis.ramTestUser={email:'one@test',displayName:'Pessoa Um'};
});
test('non-image payloads and SVG are rejected',()=>{assert.equal(validSignature('data:image/svg+xml;base64,PHN2Zz4='),false);assert.equal(validSignature('data:image/png;base64,ZmFrZQ=='),false);assert.equal(validSignature(image),true);});
test.after(()=>rm(temp,{recursive:true,force:true}));
