import { fieldApiGuard } from '../../management-auth';
import {cleanOccurrence} from '../../rnc-options';
import {assessRnc} from '../../rnc-closure';
import {kindsForContract} from '../../factory-weld-model';
import {currentContract} from '../../../db/contract-context';
import { sgqDb } from '../../../db/sgq';
import { kinds, validateData, type FormData } from '../../sgq-model';
import { parseManualSequence } from '../../manual-sequence';
function display<T>(record:T):T{
 const r=record as {id:string;number:string;data:string;kind?:string};
 if(r.kind==='rnc'){
  const data=assessRnc(cleanOccurrence(JSON.parse(r.data)));
  record={...record,result:data.result,data:JSON.stringify(data)};
 }
 if(!r.id?.startsWith('rnc-import-'))return record;
 const original=JSON.parse(r.data).common?.externalNumber?.trim();
 return original?{...record,number:original}:record;
}
export async function GET(request:Request){const fieldDenied=await fieldApiGuard();if(fieldDenied)return fieldDenied;
 try{const db=sgqDb(),url=new URL(request.url),id=url.searchParams.get('id');
 if(id){const row=await db.prepare('SELECT * FROM sgq_records WHERE id=?').bind(id).first();if(!row)return Response.json({error:'Relatório não encontrado.'},{status:404});const revisions=await db.prepare("SELECT revision, data, created_at, COALESCE(json_extract(data, '$.common.reportNumber'), (SELECT number FROM sgq_records WHERE id=record_id)) AS number FROM sgq_revisions WHERE record_id=? ORDER BY revision DESC").bind(id).all();const record=display(row) as {kind:string;revision:number;data:string};
 return Response.json({record,revisions:revisions.results.map((rev:Record<string,unknown>)=>({...rev,data:rev.revision===record.revision?record.data:record.kind==='rnc'?JSON.stringify(cleanOccurrence(JSON.parse(String(rev.data)))):rev.data,number:display({...rev,id} as {id:string;data:string;number:string}).number}))});}
 const rows=await db.prepare('SELECT id,number,kind,date,equipment,inspector,result,data,revision,created_at,updated_at FROM sgq_records ORDER BY created_at DESC').all();return Response.json({records:rows.results.map(display)});
 }catch(e){console.error(e);return Response.json({error:'Não foi possível carregar o histórico. Tente novamente.'},{status:500});}
}
export async function POST(request:Request){const fieldDenied=await fieldApiGuard();if(fieldDenied)return fieldDenied;
 try{const body=await request.json() as {id:string;kind:string;data:FormData;revision?:number};
 const kind=kindsForContract(await currentContract()).find(k=>k.id===body.kind);if(!kind||!body.id||!/^[-a-zA-Z0-9]{10,80}$/.test(body.id))return Response.json({error:'Identificação inválida.'},{status:400});
 if(kind.id==="rnc"&&body.data?.common)body.data=assessRnc(cleanOccurrence(body.data));
 const error=validateData(kind,body.data);if(error)return Response.json({error},{status:400});
 if(JSON.stringify(body.data).length>500000)return Response.json({error:'Relatório muito grande.'},{status:413});
 const db=sgqDb(),d=body.data,now=new Date().toISOString(),year=Number(d.common.date.slice(0,4));if(!(body.revision!==undefined&&kind.id==='rnc'&&d.common.importFile)&&(!Number.isInteger(year)||year<2000||year>2100||!/^\d{4}-\d{2}-\d{2}$/.test(d.common.date)))return Response.json({error:'Confira a data da inspeção.'},{status:400});
 if(kind.id==='visual_solda'||kind.id==='liquido_penetrante'){
  const rows=d.groups[kind.id==='visual_solda'?'weldJoints':'lpJoints']||[];
  const stamps=await db.prepare("SELECT stamp FROM welders WHERE stamp<>''").all<{stamp:string}>();
  const known=new Set(stamps.results.map((row:{stamp:string})=>row.stamp));
  for(const row of rows)for(const field of ['rootStamp','fillStamp','finishStamp'])if(row[field]&&!known.has(row[field]))return Response.json({error:'Há um sinete que não consta no cadastro de soldadores. Atualize a seleção e tente novamente.'},{status:400});
 }
 const serialized=JSON.stringify(d);
 if(body.revision!==undefined){
 const old=await db.prepare('SELECT * FROM sgq_records WHERE id=?').bind(body.id).first<{kind:string;revision:number;number:string;sequence:number;year:number;data:string}>();if(!old)return Response.json({error:'Relatório não encontrado.'},{status:404});if(old.kind!==kind.id||old.revision!==body.revision)return Response.json({error:'Este relatório foi atualizado em outra tela. Reabra antes de editar.'},{status:409});
 const original=body.id.startsWith('rnc-import-')?JSON.parse(old.data).common?.externalNumber?.trim():'';
 if(original)d.common.externalNumber=original;
 let sequence:number;
 try{sequence=original?old.sequence:parseManualSequence(d.common.editSequence)??old.sequence;}catch{return Response.json({error:'Informe um número sequencial inteiro entre 1 e 999999.'},{status:400});}
 const number=sequence===old.sequence?old.number:`${kind.prefix}-${String(sequence).padStart(3,'0')}-${String(old.year).slice(-2)}`;
 const duplicate=await db.prepare('SELECT id FROM sgq_records WHERE id<>? AND (number=? OR (kind=? AND year=? AND sequence=?))').bind(body.id,number,kind.id,old.year,sequence).first();
 if(duplicate)return Response.json({error:'Este número já está em uso neste contrato, tipo de relatório e ano. Escolha outro.'},{status:409});
 const revised=JSON.stringify({...d,common:{...d.common,reportNumber:original||number}});
 let batch;
 try{batch=await db.batch([
 // Preserve identifiers of legacy revisions before changing the current number.
 db.prepare("UPDATE sgq_revisions SET data=json_set(data,'$.common.reportNumber',?::text) WHERE record_id=? AND json_extract(data,'$.common.reportNumber') IS NULL AND EXISTS (SELECT 1 FROM sgq_records WHERE id=? AND revision=?)").bind(original||old.number,body.id,body.id,body.revision),
 db.prepare('INSERT INTO sgq_revisions (id,record_id,revision,data,created_at) SELECT ?::text,id,revision+1,?::text,?::text FROM sgq_records WHERE id=? AND revision=?').bind(crypto.randomUUID(),revised,now,body.id,body.revision),
 db.prepare('UPDATE sgq_records SET number=?,sequence=?,equipment=?,inspector=?,date=?,result=?,data=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? RETURNING *').bind(number,sequence,d.common.equipment,d.common.inspector,d.common.date,d.result,revised,now,body.id,body.revision),
 db.prepare('INSERT INTO sgq_counters (key,value) SELECT ?::text,?::int WHERE EXISTS (SELECT 1 FROM sgq_records WHERE id=? AND revision=? AND number=?) ON CONFLICT(key) DO UPDATE SET value=GREATEST(sgq_counters.value,excluded.value)').bind(kind.id+'-'+old.year,sequence,body.id,body.revision+1,number)
 ]);}catch(e){console.error(e);return Response.json({error:'Não foi possível alterar o relatório. O número pode estar em uso ou a revisão foi atualizada. Reabra e tente novamente.'},{status:409});}
 if(!batch[2].results.length)return Response.json({error:'O relatório mudou. Reabra para continuar.'},{status:409});return Response.json({record:display(batch[2].results[0])});
 }
 const key=kind.id+'-'+year;
 const existing=await db.prepare('SELECT * FROM sgq_records WHERE id=?').bind(body.id).first();
 if(existing)return Response.json({record:existing});
 const manual=parseManualSequence(d.common.manualSequence);
 if(manual!==null){const taken=await db.prepare('SELECT id FROM sgq_records WHERE kind=? AND year=? AND sequence=?').bind(kind.id,year,manual).first();if(taken)return Response.json({error:'Este número já está em uso neste tipo de relatório e ano. Escolha outro.'},{status:409});}
 try{await db.batch([
 db.prepare('INSERT INTO sgq_counters (key,value) VALUES (?,0) ON CONFLICT(key) DO NOTHING').bind(key),
 db.prepare('SELECT value FROM sgq_counters WHERE key=? FOR UPDATE').bind(key),
 db.prepare(`UPDATE sgq_counters SET value=CASE WHEN ?::int IS NOT NULL THEN ?::int ELSE (
  SELECT MIN(candidate) FROM (
   SELECT value+1 AS candidate FROM sgq_counters WHERE key=?
   UNION ALL SELECT sequence+1 FROM sgq_records WHERE kind=? AND year=?::int AND sequence >= (SELECT value FROM sgq_counters WHERE key=?)
  ) AS candidates WHERE candidate NOT IN (SELECT sequence FROM sgq_records WHERE kind=? AND year=?::int)
 ) END WHERE key=?`).bind(manual,manual,key,kind.id,year,key,kind.id,year,key),
 db.prepare("INSERT INTO sgq_records (id,number,kind,year,sequence,equipment,inspector,date,result,data,revision,created_at,updated_at) SELECT ?,?::text || '-' || printf('%03d',value) || '-' || ?::text,?,?::int,value,?,?,?,?,?,0,?,? FROM sgq_counters WHERE key=? AND NOT EXISTS (SELECT 1 FROM sgq_records WHERE id=?)").bind(body.id,kind.prefix,String(year).slice(-2),kind.id,year,d.common.equipment,d.common.inspector,d.common.date,d.result,serialized,now,now,key,body.id),
 db.prepare('INSERT OR IGNORE INTO sgq_revisions (id,record_id,revision,data,created_at) SELECT ?::text,id,0,data,created_at FROM sgq_records WHERE id=?').bind(body.id+'-0',body.id)
 ]);}catch(e){console.error(e);return Response.json({error:'Não foi possível reservar este número. Verifique se ele já está em uso e tente novamente.'},{status:409});}
 return Response.json({record:await db.prepare('SELECT * FROM sgq_records WHERE id=?').bind(body.id).first()},{status:201});
 }catch(e){console.error(e);return Response.json({error:'Não foi possível salvar. Seus campos foram mantidos; tente novamente.'},{status:500});}
}
