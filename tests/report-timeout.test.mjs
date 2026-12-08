import test from 'node:test';
import assert from 'node:assert/strict';
import {reportStep} from '../app/report-timeout.ts';
test('stalled generation rejects and releases the caller', async()=>{
 await assert.rejects(reportStep(new Promise(()=>{}),'DOCX',10),/Tempo de espera excedido: DOCX/);
});
test('completed generation returns output and original errors are preserved',async()=>{
 assert.equal(await reportStep(Promise.resolve('file'),'DOCX',100),'file');
 await assert.rejects(reportStep(Promise.reject(new Error('foto inválida')),'DOCX',100),/foto inválida/);
});
