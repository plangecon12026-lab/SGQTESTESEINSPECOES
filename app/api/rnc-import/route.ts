import {assessRnc} from '../../rnc-closure';
import {evidence} from './photos';
import {env} from '../../../db/platform';
import {fieldApiGuard} from '../../management-auth';
import {contractDb,contractFileKey} from '../../../db/contract-context';
import {initialData,kinds} from '../../sgq-model';
import {importedRncGroups,validateImport,importDate,importStatus,importIdentity,rncFields,type RncImportRow} from '../../rnc-import-model';
async function digest(value:string|ArrayBuffer){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof value==='string'?new TextEncoder().encode(value):value)),b=>b.toString(16).padStart(2,'0')).join('');}
export async function GET(request:Request){
 const fieldDenied=await fieldApiGuard();if(fieldDenied)return fieldDenied;
 const id=new URL(request.url).searchParams.get('id');if(!id)return new Response('Informe o registro',{status:400});
 const record=await contractDb().prepare("SELECT data FROM sgq_records WHERE id=? AND kind='rnc'").bind(id).first<{data:string}>();
 if(!record)return new Response('Não encontrado',{status:404});const data=JSON.parse(record.data);const key=data.common?.importFile;
 if(!key||!/^rnc-import\/[a-f0-9]{64}\.(xls|xlsx|pdf)$/.test(key))return new Response('Original indisponível',{status:404});
 const obj=await env.BUCKET.get(await contractFileKey(key));if(!obj)return new Response('Original indisponível',{status:404});
 return new Response(obj.body,{headers:{'Content-Type':key.endsWith('.pdf')?'application/pdf':key.endsWith('.xls')?'application/vnd.ms-excel':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="RNC-original.'+key.split('.').pop()+'"','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}});
}
export async function POST(request:Request){
 const fieldDenied=await fieldApiGuard();if(fieldDenied)return fieldDenied;
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'Origem inválida.'},{status:403});
 try{
 if(Number(request.headers.get('content-length')||0)>12*1024*1024)return Response.json({error:'Limite de 10 MB por arquivo.'},{status:413});
 const form=await request.formData();const uploadId=String(form.get('uploadId')||'');const partSize=512*1024;
 if(form.get('action')==='recover-photos'){
  const db=contractDb(),id=String(form.get('id'));
  const row=await db.prepare("SELECT data,revision FROM sgq_records WHERE kind='rnc' AND id=?").bind(id).first<{data:string;revision:number}>();
  if(!row)return Response.json({error:'RNC não encontrada.'},{status:404});
  const data=JSON.parse(row.data),key=data.common.importFile;
  if(!/^rnc-import\/[a-f0-9]{64}\.(xlsx|xls|pdf)$/.test(key))return Response.json({error:'Original indisponível.'},{status:404});
  const shared=await db.prepare("SELECT id FROM sgq_records WHERE id<>? AND kind='rnc' AND json_extract(data,'$.common.importFile')=? LIMIT 1").bind(id,key).first();
  if(shared||Number(data.common.importCount)>1)return Response.json({error:'O arquivo contém várias RNCs. Anexe as fotos correspondentes pelo botão Editar.'},{status:409});
  const obj=await env.BUCKET.get(await contractFileKey(key));
  if(!obj)return Response.json({error:'Original indisponível.'},{status:404});
  const {photos,warning}=await evidence(new Uint8Array(await new Response(obj.body).arrayBuffer()),key.split('.').pop(),data.photos);
  if(photos.length){
   data.photos.push(...photos);
   const updated=JSON.stringify(data),now=new Date().toISOString();
   const result=await db.batch([
    db.prepare('INSERT INTO sgq_revisions (id,record_id,revision,data,created_at) SELECT ?::text,id,revision+1,?::text,?::text FROM sgq_records WHERE id=? AND revision=?').bind(crypto.randomUUID(),updated,now,id,row.revision),
    db.prepare('UPDATE sgq_records SET data=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?').bind(updated,now,id,row.revision)
   ]);
   if(!result[1].meta.changes)return Response.json({error:'Reabra a RNC e tente novamente.'},{status:409});
  }
  return Response.json({added:photos.length,warning});
 }
 const validUpload=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(uploadId);
 if(form.get('action')==='upload-part'){
  const index=Number(form.get('index')),count=Number(form.get('count')),chunk=form.get('chunk');
  if(!validUpload||!Number.isInteger(count)||count<1||count>20||!Number.isInteger(index)||index<0||index>=count||!(chunk instanceof File)||chunk.size===0||chunk.size>partSize)return Response.json({error:'Parte de arquivo inválida.'},{status:400});
  await env.BUCKET.put(await contractFileKey(`rnc-parts/${uploadId}/${index}`),await chunk.arrayBuffer());return Response.json({received:index});
 }
 let file=form.get('file');const raw=form.get('rows');const partKeys:string[]=[];
 if(uploadId){
  const name=String(form.get('fileName')||''),size=Number(form.get('fileSize'));if(!validUpload||!Number.isInteger(size)||size<=0||size>10*1024*1024||name.length>255||!/^.+\.(xls|xlsx|pdf)$/i.test(name))return Response.json({error:'Arquivo inválido.'},{status:400});
  const parts:ArrayBuffer[]=[];let received=0;const count=Math.ceil(size/partSize);
  for(let index=0;index<count;index++){const key=await contractFileKey(`rnc-parts/${uploadId}/${index}`);const obj=await env.BUCKET.get(key);if(!obj)return Response.json({error:'Envio incompleto. Selecione o arquivo e tente novamente.'},{status:400});const bytes=await new Response(obj.body).arrayBuffer();if(bytes.byteLength!==(index===count-1?size-index*partSize:partSize))return Response.json({error:'Parte do arquivo incompleta.'},{status:400});received+=bytes.byteLength;parts.push(bytes);partKeys.push(key);}
  if(received!==size)return Response.json({error:'Tamanho recebido diferente do original.'},{status:400});file=new File(parts,name);
 }
 if(!(file instanceof File)||file.size>10*1024*1024||file.size===0||typeof raw!=='string'||raw.length>1000000)return Response.json({error:'Arquivo ou lote inválido. Limite: 10 MB e 100 RNCs.'},{status:400});
 const ext=file.name.split('.').pop()?.toLowerCase();if(!['xls','xlsx','pdf'].includes(ext||''))return Response.json({error:'Use .xls, .xlsx ou .pdf.'},{status:400});
 const parsed=JSON.parse(raw);if(!Array.isArray(parsed)||!parsed.length||parsed.length>100)return Response.json({error:'Importe de 1 a 100 RNCs por lote.'},{status:400});
 const rows:RncImportRow[]=parsed.map(r=>Object.fromEntries(Object.keys(rncFields).map(k=>[k,typeof r?.[k]==='string'?r[k]:''])) as RncImportRow);
 const errors=rows.flatMap((r,i)=>{const e=validateImport(r);return e.length?[`RNC ${i+1}: ${e.join(', ')}`]:[];});if(errors.length)return Response.json({error:errors.join('; ')},{status:400});
 const bytes=await file.arrayBuffer(),sig=new Uint8Array(bytes);if(ext==='pdf'?new TextDecoder().decode(sig.slice(0,5))!=='%PDF-':ext==='xls'?![0xD0,0xCF,0x11,0xE0,0xA1,0xB1,0x1A,0xE1].every((v,i)=>sig[i]===v):sig[0]!==80||sig[1]!==75)return Response.json({error:'O conteúdo não corresponde ao formato informado.'},{status:400});
 const key=`rnc-import/${await digest(bytes)}.${ext}`;await env.BUCKET.put(await contractFileKey(key),bytes);
 const media=rows.length===1?await evidence(sig,ext!):{photos:[],warning:'Arquivo com várias RNCs. Adicione as fotos de cada uma em Editar.'};
 const db=contractDb(),statements:ReturnType<typeof db.prepare>[]=[],now=new Date().toISOString(),ids:string[]=[];let duplicateInBatch=0;
 for(const [rowIndex,row] of rows.entries()){
 const id='rnc-import-'+await digest(importIdentity(row,key+'|'+rowIndex+'|'+JSON.stringify(row)));if(ids.includes(id)){duplicateInBatch++;continue;}ids.push(id);
 const original=row.number.trim();const normalizedDate=importDate(row.date);const year=normalizedDate?Number(normalizedDate.slice(0,4)):new Date().getFullYear(),counter='rnc-'+year;let resultStatus=importStatus(row.status)||row.status||'Não informada';
 let d=initialData(kinds.find(k=>k.id==='rnc')!);
 d.photos=media.photos;
 d.common={...d.common,importCount:String(rows.length),date:row.date,client:'Outro',clientOther:row.organization,inspector:row.inspector,equipment:row.equipment,area:row.equipment,service:row.title,externalNumber:original,...(original?{reportNumber:original}:{}),importOrganization:row.organization,importFile:key,importFilename:file.name,importOriginalDate:row.date,importOriginalStatus:row.status};
 d.groups={...d.groups,...importedRncGroups(row)};d.result=resultStatus;
 if(parsed[rowIndex]?.manualRncStatus==='1')d.common.manualRncStatus='1';
 d=assessRnc(d);resultStatus=d.result;
 d.notes=`Importada de ${row.organization}. Identificação original: ${row.number}. Campos ausentes no documento permanecem em branco.`;
 const internal=original?'import-'+id:counter;
 statements.push(db.prepare('INSERT OR IGNORE INTO sgq_counters (key,value) SELECT ?::text,0 WHERE ?::int=0').bind(counter,original.length));
 statements.push(db.prepare("UPDATE sgq_counters SET value=GREATEST(sgq_counters.value,COALESCE((SELECT MAX(sequence) FROM sgq_records WHERE kind='rnc' AND year=?::int),0))+1 WHERE key=? AND ?::int=0 AND NOT EXISTS (SELECT 1 FROM sgq_records WHERE id=?)").bind(year,counter,original.length,id));
 if(original){
 // Imported identifiers belong to the issuer. Reserve negative slots independently of local numbering.
 statements.push(db.prepare(`INSERT OR IGNORE INTO sgq_records (id,number,kind,year,sequence,equipment,inspector,date,result,data,revision,created_at,updated_at)
 SELECT ?::text,CASE WHEN EXISTS(SELECT 1 FROM sgq_records WHERE number=?::text) OR ?::text ~ '^RNC-[0-9].*-[0-9][0-9]$' THEN ?::text ELSE ?::text END,'rnc',?::int,
 LEAST(0,COALESCE((SELECT MIN(sequence) FROM sgq_records WHERE kind='rnc' AND year=?::int),0))-1,?::text,?::text,?::text,?::text,?::text,0,?::text,?::text`).bind(id,original,original,internal,original,year,year,row.equipment,row.inspector,row.date,resultStatus,JSON.stringify(d),now,now));
 }else{
 statements.push(db.prepare("INSERT OR IGNORE INTO sgq_records (id,number,kind,year,sequence,equipment,inspector,date,result,data,revision,created_at,updated_at) SELECT ?::text, 'RNC-'||printf('%03d',value)||'-'||?::text, 'rnc', ?::int,value,?::text,?::text,?::text,?::text,?::text,0,?::text,?::text FROM sgq_counters WHERE key=?").bind(id,String(year).slice(-2),year,row.equipment,row.inspector,row.date,resultStatus,JSON.stringify(d),now,now,counter));
 }
 statements.push(db.prepare('INSERT OR IGNORE INTO sgq_revisions (id,record_id,revision,data,created_at) SELECT ?::text,id,0,data,created_at FROM sgq_records WHERE id=?').bind(id+'-0',id));
 }
 const result=await db.batch(statements);const inserted=result.reduce((n:number,r:{meta?:{changes?:number}},i:number)=>n+(i%4===2?Number(r.meta?.changes||0):0),0);
 const confirmed=await db.prepare(`SELECT id,COALESCE(NULLIF(json_extract(data,'$.common.externalNumber'),''),number) AS number FROM sgq_records WHERE id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all();if(confirmed.results.length!==ids.length)throw Error('Nem todos os registros foram confirmados no banco');
 if(partKeys.length)await env.BUCKET.delete(partKeys).catch(()=>{});
 return Response.json({photos:inserted?media.photos.length:0,warning:media.warning,inserted,duplicates:ids.length-inserted+duplicateInBatch,total:rows.length,records:confirmed.results});
 }catch(e){console.error('rnc-import',e);return Response.json({error:'Não foi possível concluir a importação. Confira o histórico antes de repetir; registros já cadastrados não serão duplicados.'},{status:500});}
}
