import {sgqDb} from '../../../db/sgq';
import {currentContract} from '../../../db/contract-context';
import {managementApiGuard,validOrigin} from '../../management-auth';
import {validateInstrument,type Instrument} from '../../instrument-model';
const headers={'Cache-Control':'no-store'};
const fail=(error:string,status=400)=>Response.json({error},{status,headers});
// Shared migration-owned table: every query is explicitly scoped to the active contract.
export async function GET(request:Request){
 const options=new URL(request.url).searchParams.get('options')==='1';
 if(!options){const denied=await managementApiGuard();if(denied)return denied;}
 try{const columns=options?'id,tag,name,model,serial,certificate,calibrated_on,valid_until,active,updated_at':'*';
 const rows=await sgqDb().prepare(`SELECT ${columns} FROM calibration_instruments WHERE contract_id=? ORDER BY active DESC,name COLLATE NOCASE,tag`).bind(await currentContract()).all();return Response.json({instruments:rows.results},{headers});
 }catch(error){console.error(error);return fail('Não foi possível carregar os instrumentos.',500);}
}
async function save(request:Request,editing:boolean){
 const denied=await managementApiGuard();if(denied)return denied;
 if(!validOrigin(request))return fail('Requisição inválida.',403);
 const body=await request.json().catch(()=>null);const error=validateInstrument(body);if(error)return fail(error);
 const v=body as Instrument;
 if(editing&&(typeof v.id!=='string'||typeof v.updated_at!=='string'))return fail('Reabra o cadastro antes de editar.');
 const db=sgqDb(),contract=await currentContract(),tag=v.tag.trim().toUpperCase(),now=new Date().toISOString();
 const duplicate=await db.prepare('SELECT id FROM calibration_instruments WHERE contract_id=? AND lower(tag)=lower(?) AND id<>?').bind(contract,tag,editing?v.id:'').first();
 if(duplicate)return fail('Esta TAG já está cadastrada neste contrato.',409);
 const fields=[tag,v.name.trim(),v.model.trim(),v.serial.trim(),v.certificate.trim(),v.calibrated_on,v.valid_until,v.active,v.notes.trim(),now];
 try{
 if(editing){const row=await db.prepare('UPDATE calibration_instruments SET tag=?,name=?,model=?,serial=?,certificate=?,calibrated_on=?,valid_until=?,active=?,notes=?,updated_at=? WHERE id=? AND contract_id=? AND updated_at=? RETURNING id').bind(...fields,v.id,contract,v.updated_at).first();if(!row)return fail('O cadastro foi alterado ou não está disponível neste contrato. Atualize a lista e reabra o instrumento.',409);}
 else{await db.prepare('INSERT INTO calibration_instruments (tag,name,model,serial,certificate,calibrated_on,valid_until,active,notes,updated_at,id,contract_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...fields,crypto.randomUUID(),contract,now).run();}
 return Response.json({ok:true},{status:editing?200:201,headers});
 }catch(error){console.error(error);return fail('Não foi possível salvar. Confira se a TAG já está em uso e tente novamente.',409);}
}
export const POST=(request:Request)=>save(request,false);
export const PATCH=(request:Request)=>save(request,true);
