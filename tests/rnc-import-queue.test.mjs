import test from 'node:test';import assert from 'node:assert/strict';
import {runImportBatch} from '../app/rnc-import-queue.ts';
test('multiple originals are sent sequentially and failed files do not discard subsequent files',async()=>{
 const progress=[],sent=[];let active=0;
 const result=await runImportBatch(['a.xlsx','b.pdf','c.xlsx'],async name=>{active++;assert.equal(active,1);sent.push(name);await Promise.resolve();active--;if(name==='b.pdf')throw Error('network');return true;},i=>progress.push(i));
 assert.deepEqual(result,{success:2,failed:1});assert.deepEqual(sent,['a.xlsx','b.pdf','c.xlsx']);assert.deepEqual(progress,[0,1,2]);
});
test('unready files report failure, empty batch performs no writes',async()=>{assert.deepEqual(await runImportBatch([1],async()=>false,()=>{}),{success:0,failed:1});assert.deepEqual(await runImportBatch([],async()=>{throw Error('unexpected')},()=>{}),{success:0,failed:0});});
