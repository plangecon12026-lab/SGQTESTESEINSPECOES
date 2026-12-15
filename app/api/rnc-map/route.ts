import {contractDb} from '../../../db/contract-context';
import {fieldApiGuard} from '../../management-auth';
import {indexRecords,resolve,mergeMap,type Entry} from '../../rnc-map';
import {blankRnc,validateImport} from '../../rnc-import-model';
type Update=Entry & {id:string;revision:number};
export async function POST(request:Request){
 const fieldDenied=await fieldApiGuard();if(fieldDenied)return fieldDenied;
 if(request.headers.get('origin')!==new URL(request.url).origin)return new Response(null,{status:403});
 try{
  const entries:Update[]=await request.json();
  if(!Array.isArray(entries)||!entries.length||entries.length>20||new Set(entries.map(e=>e.id)).size!==entries.length)return new Response(null,{status:400});
  const db=contractDb();
  const records=await db.prepare("SELECT id,number,kind,date,revision,data FROM sgq_records WHERE kind='rnc'").all();
  const index=indexRecords(records.results as never);
  const statements:ReturnType<typeof db.prepare>[]=[];
  const results:{line:number;status:string}[]=[];
  const pending:number[]=[];
  for(const entry of entries){
   const result={line:entry.line,status:'Registro alterado ou identificação divergente. Recarregue o mapa.'};
   results.push(result);
   const row=blankRnc();
   for(const k of Object.keys(row) as (keyof typeof row)[])row[k]=String(entry.row[k]??'').trim();
   if(validateImport(row).length){result.status='Campo muito longo';continue;}
   const {record}=resolve(index,{...entry,row,year:String(entry.year||'')});
   if(!record||record.id!==entry.id||record.revision!==entry.revision)continue;
   const data=JSON.parse(record.data);
   let next;
   try{next=mergeMap(data,row);}catch{result.status='Data inválida';continue;}
   const json=JSON.stringify(next);
   if(json===JSON.stringify(data)){result.status='Sem alterações';continue;}
   if(json.length>500000){result.status='Registro muito grande';continue;}
   const now=new Date().toISOString();
   pending.push(results.length-1);
   statements.push(
    db.prepare("INSERT INTO sgq_revisions (id,record_id,revision,data,created_at) SELECT ?::text,id,revision+1,?::text,?::text FROM sgq_records WHERE id=? AND revision=? AND kind='rnc'").bind(crypto.randomUUID(),json,now,record.id,record.revision),
    db.prepare("UPDATE sgq_records SET data=?,date=?,result=?,inspector=?,equipment=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND kind='rnc'").bind(json,next.common.date||record.date,next.result,next.common.inspector||'',next.common.equipment||'',now,record.id,record.revision)
   );
  }
  if(statements.length){
   const saved=await db.batch(statements);
   pending.forEach((pos,i)=>{if(saved[i*2+1].meta.changes===1)results[pos].status='Atualizada';});
  }
  return Response.json({results});
 }catch{return Response.json({error:'Falha ao atualizar o lote.'},{status:500});}
}
