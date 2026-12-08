import test from 'node:test';
import assert from 'node:assert/strict';
import {previousEngineeringDraft} from '../app/report-draft-session.ts';
test('opening discovers and archives old work without changing its active data',async()=>{
 const file=new File(['photo'],'original.jpg');
 const old={savedAt:'2026-12-04',data:{title:'Anterior',file},activeStep:8};
 const store=new Map([['engineering-active',old]]);
 const previous=await previousEngineeringDraft(async key=>store.get(key),async(key,value)=>{store.set(key,value)});
 assert.equal(previous,old);assert.equal(store.get('engineering-active'),old);
 store.set('engineering-active',{savedAt:'later',data:{title:'Novo'}});
 assert.equal(store.get('engineering-previous'),old);
 assert.equal(store.get('engineering-archive-2026-12-04').data.file,file);
});
test('when active draft is absent, offers previous draft without writing a blank one',async()=>{
 const previous={savedAt:'date'};let writes=0;
 assert.equal(await previousEngineeringDraft(async key=>key==='engineering-previous'?previous:undefined,async()=>{writes++}),previous);
 assert.equal(writes,0);
});
test('storage failure does not overwrite the original draft',async()=>{
 await assert.rejects(previousEngineeringDraft(async()=>({savedAt:'date'}),async()=>{throw Error('storage full')}),/storage full/);
});
