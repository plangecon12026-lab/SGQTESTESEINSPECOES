import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
const temp=await mkdtemp(path.join(tmpdir(),'rnc-api-'));
const result=await build({stdin:{contents:`export * as mapApi from './app/api/rnc-map/route';export * as sgq from './app/api/sgq/route';export * as photo from './app/api/sgq/photo/route';export * as rnc from './app/api/rnc-import/route';export {importRncFile} from './app/rnc-import-upload';export {createContract} from './db/contracts';export {contractContext} from './db/contract-context';export {sqlite} from './tests/fixtures/contract-env.mjs';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'bindings',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:path.resolve('tests/fixtures/contract-env.mjs')}))}}]});await writeFile(path.join(temp,'bundle.mjs'),result.outputFiles[0].text);const api=await import(path.join(temp,'bundle.mjs'));const scoped=(id,fn)=>api.contractContext.run(id,fn);
const row={number:'0004',organization:'Empresa A',date:'2025-05-25',title:'Parafuso insuficiente',description:'Comprimento não atende montagem',status:'Aberta'};
function request(rows=[row],origin='https://sgq.test'){const f=new FormData();f.append('file',new File(['%PDF-1.7\nfixture'],'rnc.pdf',{type:'application/pdf'}));f.append('rows',JSON.stringify(rows));return new Request('https://sgq.test/api/rnc-import',{method:'POST',headers:{Origin:origin},body:f});}
test('imports once, preserves original, inserts history, isolates contracts and organizations',async()=>{
 const a=await scoped('s11d',()=>api.rnc.POST(request()));assert.equal(a.status,200);assert.equal((await a.json()).inserted,1);
 const again=await scoped('s11d',()=>api.rnc.POST(request()));assert.equal((await again.json()).duplicates,1);
 const r=api.sqlite.prepare("SELECT * FROM sgq_records WHERE kind='rnc'").get();assert.equal(r.date,'2025-05-25');assert.equal(JSON.parse(r.data).common.externalNumber,'0004');assert.equal(api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_revisions').get().n,1);
 const original=await scoped('s11d',()=>api.rnc.GET(new Request('https://sgq.test/api/rnc-import?id='+r.id)));assert.equal(original.status,200);assert.match(await original.text(),/%PDF/);
 await api.createContract('fabrica','Fábrica');const other=await scoped('fabrica',()=>api.rnc.POST(request()));assert.equal((await other.json()).inserted,1);
 const org=await scoped('s11d',()=>api.rnc.POST(request([{...row,organization:'Empresa B'}])));assert.equal((await org.json()).inserted,1);
 assert.equal(api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_records').get().n,2);assert.equal(api.sqlite.prepare('SELECT COUNT(*) n FROM ct_fabrica__sgq_records').get().n,1);
});
test('invalid entire batch and foreign origin cannot write',async()=>{const n=api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_records').get().n;assert.equal((await api.rnc.POST(request([{...row,number:'5'}, {...row,number:'6',description:'x'.repeat(20001)}]))).status,400);assert.equal((await api.rnc.POST(request([row],'https://other.test'))).status,403);assert.equal(api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_records').get().n,n);});
test.after(()=>rm(temp,{recursive:true,force:true}));

test('missing fields, original unknown dates and statuses import without mandatory completion',async()=>{
 const a=await api.rnc.POST(request([{}]));assert.equal(a.status,200);assert.equal((await a.json()).inserted,1);
 const again=await api.rnc.POST(request([{}]));assert.equal((await again.json()).duplicates,1);
 const b=await api.rnc.POST(request([{description:'Outro registro sem identificação',date:'data ilegível',status:'Cliente analisando'}]));assert.equal((await b.json()).inserted,1);
 const rows=api.sqlite.prepare("SELECT date,result,data FROM sgq_records WHERE date IN ('','data ilegível')").all();assert.equal(rows.length,2);assert.ok(rows.some(r=>r.result==='Não informada'));assert.ok(rows.some(r=>r.result==='Cliente analisando'&&JSON.parse(r.data).common.date==='data ilegível'));
});
test('persists every selectable field and closing in record and saved revision',async()=>{
 const payload={...row,number:'SELECT-99',responsible:'Engenharia; Cliente',responsibleOther:'Produção',process:'Planejamento; Produção',origin:'Outros',originOther:'Campo',correction:'Retrabalho; Outra',correctionOther:'Plano de ação',closingAnalysis:'Verificação preservada',closingOwner:'Inspetor',closingDate:'2026-12-11',dac:'Não',manager:'Gestor'};
 assert.equal((await api.rnc.POST(request([payload]))).status,200);const record=api.sqlite.prepare("SELECT * FROM sgq_records WHERE json_extract(data,'$.common.externalNumber')='SELECT-99'").get();const data=JSON.parse(record.data);assert.equal(data.groups.occurrence[0].responsible,payload.responsible);assert.equal(data.groups.occurrence[0].originOther,'Campo');assert.equal(data.groups.action[0].correctionOther,'Plano de ação');assert.equal(data.groups.closing[0].dac,'Não');assert.equal(data.groups.closing[0].analysis,payload.closingAnalysis);assert.equal(api.sqlite.prepare('SELECT data FROM sgq_revisions WHERE record_id=?').get(record.id).data,record.data);
});
test('accepts and downloads legacy XLS originals and rejects a renamed non-XLS file',async()=>{
 const XLSX=await import('xlsx');const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['RNC'],['teste']]),'RNC');const bytes=XLSX.write(wb,{type:'array',bookType:'biff8'});
 function xlsRequest(content,number){const f=new FormData();f.append('file',new File([content],'origem.xls',{type:'application/vnd.ms-excel'}));f.append('rows',JSON.stringify([{...row,number}]));return new Request('https://sgq.test/api/rnc-import',{method:'POST',headers:{Origin:'https://sgq.test'},body:f});}
 assert.equal((await api.rnc.POST(xlsRequest(bytes,'XLS-01'))).status,200);const r=api.sqlite.prepare("SELECT * FROM sgq_records WHERE json_extract(data,'$.common.externalNumber')='XLS-01'").get();assert.match(JSON.parse(r.data).common.importFile,/\.xls$/);const response=await api.rnc.GET(new Request('https://sgq.test/api/rnc-import?id='+r.id));assert.equal(response.headers.get('content-type'),'application/vnd.ms-excel');assert.match(response.headers.get('content-disposition'),/\.xls"/);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),new Uint8Array(bytes));assert.equal((await api.rnc.POST(xlsRequest('%PDF-1.7','XLS-bad'))).status,400);
});
test('4.4 MB original is transported below the gateway limit and confirmed in the database',async()=>{
 const file=new File(['%PDF-1.7\n',new Uint8Array(4466000)],'arquivo-grande.pdf',{type:'application/pdf'});const payload={...row,number:'CHUNK-4MB',organization:'Plangecon'};let calls=0;
 const send=async(url,init)=>{const request=new Request('https://sgq.test'+url,{...init,headers:{Origin:'https://sgq.test'}});assert.ok((await request.clone().arrayBuffer()).byteLength<1024*1024);calls++;return api.rnc.POST(request);};
 const result=await api.importRncFile(file,[payload],()=>{},send);assert.equal(result.inserted,1);assert.equal(result.records.length,1);assert.ok(calls>2);
 const saved=api.sqlite.prepare('SELECT data FROM sgq_records WHERE id=?').get(result.records[0].id);assert.equal(JSON.parse(saved.data).common.importOrganization,'Plangecon');assert.equal(JSON.parse(saved.data).common.clientOther,'Plangecon');
 const original=await api.rnc.GET(new Request('https://sgq.test/api/rnc-import?id='+result.records[0].id));assert.equal((await original.arrayBuffer()).byteLength,file.size);
 const again=await api.importRncFile(file,[payload],()=>{},send);assert.equal(again.inserted,0);assert.equal(again.duplicates,1);
});
test('missing upload parts never report success or insert records',async()=>{const before=api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_records').get().n;const form=new FormData();form.append('uploadId',crypto.randomUUID());form.append('fileName','falta.pdf');form.append('fileSize','5');form.append('rows',JSON.stringify([row]));const response=await api.rnc.POST(new Request('https://sgq.test/api/rnc-import',{method:'POST',headers:{Origin:'https://sgq.test'},body:form}));assert.equal(response.status,400);assert.equal(api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_records').get().n,before);});
test('preserve issuer number across organizations and revisions, recover embedded photos once',async()=>{
 const JSZip=(await import('jszip')).default;
 const zip=new JSZip();
 zip.file('xl/media/image1.jpeg',new Uint8Array([255,216,255,1,2,3,4,5,255,217]));
 const bytes=process.env.RNC_SAMPLE?await (await import('node:fs/promises')).readFile(process.env.RNC_SAMPLE):await zip.generateAsync({type:'uint8array'});
 const count=process.env.RNC_SAMPLE?7:1;
 const post=body=>api.rnc.POST(new Request('https://sgq.test/api/rnc-import',{method:'POST',headers:{Origin:'https://sgq.test'},body}));
 const number='001/2026';
 for(const organization of ['A','B']){
 const f=new FormData();f.append('file',new File([bytes],'rnc.xlsx'));f.append('rows',JSON.stringify([{...row,organization,number}]));
 const result=await (await post(f)).json();assert.equal(result.photos,count);assert.equal(result.records[0].number,number);
 const id=result.records[0].id;
 const read=async()=> (await api.sgq.GET(new Request('https://sgq.test/api/sgq?id='+id))).json();
 const r=await read();assert.equal(r.record.number,number);assert.equal(r.revisions[0].number,number);
 const data=JSON.parse(r.record.data);assert.equal(data.photos.length,count);
 for(const photo of data.photos)assert.equal((await api.photo.GET(new Request('https://sgq.test'+photo.url))).status,200);
 if(organization==='A'){
 data.photos=[];data.common.editSequence='101';
 const edit=await api.sgq.POST(new Request('https://sgq.test/api/sgq',{method:'POST',body:JSON.stringify({id,kind:'rnc',revision:0,data})}));
 assert.equal((await edit.json()).record.number,number);
 for(const expected of [count,0]){const body=new FormData();body.append('action','recover-photos');body.append('id',id);assert.equal((await (await post(body)).json()).added,expected);}
 assert.equal((await read()).record.revision,2);
 }
 }
});

test('automatic closure is persisted and legacy records reflect it without rewriting old revisions',async()=>{
 const closingAnalysis='Encerrada mediante implementação e acompanhamento do plano de ação corretiva (DAC 01/2026).';
 const res=await api.rnc.POST(request([{...row,number:'AUTO-01',closingAnalysis},{...row,number:'AUTO-02',closingAnalysis:'Ação não foi encerrada.'},{...row,number:'AUTO-03',closingAnalysis,manualRncStatus:'1'}]));
 assert.equal((await res.json()).inserted,3);
 const get=n=>api.sqlite.prepare("SELECT * FROM sgq_records WHERE number=?").get(n);
 const rec=get('AUTO-01');
 assert.equal(rec.result,'Encerrada');
 assert.equal(JSON.parse(rec.data).groups.closing[0].analysis,closingAnalysis);
 assert.equal(JSON.parse(api.sqlite.prepare('SELECT data FROM sgq_revisions WHERE record_id=?').get(rec.id).data).result,'Encerrada');
 assert.equal(get('AUTO-02').result,'Aberta');
 assert.equal(get('AUTO-03').result,'Aberta');
 const data=JSON.parse(rec.data);data.result='Aberta';delete data.common.beforeAutoClose;
 api.sqlite.prepare("UPDATE sgq_records SET result='Aberta',data=?,revision=1 WHERE id=?").run(JSON.stringify(data),rec.id);
 api.sqlite.prepare("UPDATE sgq_revisions SET data=? WHERE record_id=?").run(JSON.stringify(data),rec.id);
 const read=async suffix=>(await api.sgq.GET(new Request('https://sgq.test/api/sgq'+suffix))).json();
 assert.equal((await read('')).records.find(r=>r.id===rec.id).result,'Encerrada');
 const detail=await read('?id='+rec.id);
 assert.equal(JSON.parse(detail.record.data).result,'Encerrada');
 assert.equal(JSON.parse(detail.revisions[0].data).result,'Aberta');
});

test('control map isolates contracts, keeps evidence, avoids stale and duplicate revisions',async()=>{
 const source={...row,number:'0008/2025',description:'original',closingAnalysis:'Em análise'};
 const result=await (await api.rnc.POST(request([source]))).json();
 const id=result.records[0].id;
 const read=()=>api.sqlite.prepare('SELECT * FROM sgq_records WHERE id=?').get(id);
 const d=JSON.parse(read().data);
 d.photos=[{url:'photo',caption:'evidência'}];
 api.sqlite.prepare('UPDATE sgq_records SET data=? WHERE id=?').run(JSON.stringify(d),id);
 const update=(revision,patch={},contract='s11d')=>scoped(contract,async()=>{
 const payload=[{line:2,id,revision,year:'2025',row:{number:'8',description:' ',owner:'José',deadline:'15/12/2026',closingAnalysis:'RNC encerrada',...patch}}];
 const r=await api.mapApi.POST(new Request('https://sgq.test/api/rnc-map',{method:'POST',headers:{Origin:'https://sgq.test'},body:JSON.stringify(payload)}));
 assert.equal(r.status,200);
 return (await r.json()).results[0].status;
 });
 assert.notEqual(await update(0,{},'fabrica'),'Atualizada');
 assert.notEqual(await update(0,{organization:'Empresa B'}),'Atualizada');
 assert.equal(await update(0),'Atualizada');
 const saved=JSON.parse(read().data);
 assert.equal(read().result,'Encerrada');assert.equal(read().number,source.number);
 assert.deepEqual(saved.photos,d.photos);assert.equal(saved.common.importFile,d.common.importFile);
 assert.equal(saved.groups.occurrence[0].description,'original');assert.equal(saved.groups.action[0].deadline,'2026-12-15');
 assert.equal(await update(1),'Sem alterações');
 assert.notEqual(await update(0,{status:'Aberta'}),'Atualizada');
 assert.equal(await update(1,{status:'Aberta'}),'Atualizada');
 assert.equal(read().result,'Aberta');assert.equal(read().revision,2);
 assert.equal(api.sqlite.prepare('SELECT COUNT(*) n FROM sgq_revisions WHERE record_id=?').get(id).n,3);
});
