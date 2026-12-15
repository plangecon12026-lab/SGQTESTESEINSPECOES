import {env} from '../../../db/platform';
import {currentContract} from '../../../db/contract-context';
import {managementIdentity,validOrigin} from '../../management-auth';
import {validRam,validSignature,acceptanceStatement,type RamRecord} from '../../ram-model';
const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:Request){const user=await managementIdentity();if(!user)return json({error:'Entre na Gestão para acessar as RAMs.'},401);const contract=await currentContract();const id=new URL(request.url).searchParams.get('id');if(id){const record=await env.DB.prepare('SELECT * FROM ram_records WHERE contract_id=? AND id=?').bind(contract,id).first();return record?json({record}):json({error:'RAM não encontrada.'},404);}const records=await env.DB.prepare('SELECT id,number,revision,status,created_at,updated_at FROM ram_records WHERE contract_id=? ORDER BY updated_at DESC LIMIT 500').bind(contract).all();const signature=await env.DB.prepare('SELECT image FROM ram_signatures WHERE contract_id=? AND email=?').bind(contract,user.email).first<{image:string}>();return json({records:records.results,signature:signature?.image||'',user});}
export async function POST(request:Request){
 const user=await managementIdentity();if(!user)return json({error:'Entre na Gestão para continuar.'},401);if(!validOrigin(request))return json({error:'Solicitação inválida.'},403);
 try{const raw=await request.text();if(raw.length>600000)return json({error:'Arquivo ou registro muito grande.'},413);const b=JSON.parse(raw),contract=await currentContract(),now=new Date().toISOString();
 if(b.action==='signature'){if(!validSignature(b.image))return json({error:'Use uma assinatura PNG ou JPEG de até 300 KB.'},400);await env.DB.prepare('INSERT INTO ram_signatures(id,contract_id,email,image,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(contract_id,email) DO UPDATE SET image=excluded.image,updated_at=excluded.updated_at').bind(crypto.randomUUID(),contract,user.email,b.image,now).run();return json({ok:true});}
 if(b.action==='delete-signature'){await env.DB.prepare('DELETE FROM ram_signatures WHERE contract_id=? AND email=?').bind(contract,user.email).run();return json({ok:true});}
 if(b.action==='create'){
 if(!validRam(b.data))return json({error:'Dados de RAM inválidos.'},400);const id=crypto.randomUUID();const number='RAM-'+now.slice(0,4)+'-'+id.slice(0,8).toUpperCase();await env.DB.prepare('INSERT INTO ram_records(id,contract_id,number,data,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,contract,number,JSON.stringify(b.data),user.email,now,now).run();return json({id});}
 const row=await env.DB.prepare('SELECT * FROM ram_records WHERE contract_id=? AND id=?').bind(contract,String(b.id||'')).first<RamRecord>();if(!row)return json({error:'RAM não encontrada.'},404);
 if(b.version!==row.version)return json({error:'A RAM foi atualizada. Reabra o registro antes de continuar.'},409);
 if(b.action==='revise'){
 const id=crypto.randomUUID();try{await env.DB.prepare('INSERT INTO ram_records(id,contract_id,number,revision,parent_id,data,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,contract,row.number,row.revision+1,row.id,row.data,user.email,now,now).run();}catch{return json({error:'Já existe uma revisão posterior. Abra-a pelo histórico.'},409);}return json({id});}
 let result;
 if(b.action==='save'){
 if(row.initial_acceptance||row.final_acceptance)return json({error:'Esta revisão já foi assinada. Crie uma nova revisão para alterar os dados.'},409);
 if(!validRam(b.data))return json({error:'Dados inválidos.'},400);
 result=await env.DB.prepare('UPDATE ram_records SET data=?,version=version+1,updated_at=? WHERE contract_id=? AND id=? AND version=? AND initial_acceptance IS NULL AND final_acceptance IS NULL').bind(JSON.stringify(b.data),now,contract,row.id,row.version).run();
 }else if(b.action==='accept'){
 if(!['initial','final'].includes(b.stage)||!['Aprovado','Não aprovado'].includes(b.decision)||b.accepted!==true||!validSignature(b.image)||!['Desenhada','Imagem importada','Assinatura salva'].includes(b.method)||typeof b.name!=='string'||!b.name.trim()||b.name.length>150||typeof b.role!=='string'||b.role.length>150)return json({error:'Informe seu nome, assinatura e confirme o aceite.'},400);
 const d=JSON.parse(row.data);if(!d.description.trim())return json({error:'Registre a descrição da mudança antes do aceite.'},400);
 if(b.stage==='initial'&&row.initial_acceptance||b.stage==='final'&&(row.final_acceptance||!row.initial_acceptance||JSON.parse(row.initial_acceptance).decision!=='Aprovado'))return json({error:'Etapa já assinada ou aprovação inicial pendente.'},409);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({contract,id:row.id,revision:row.revision,data:row.data})))),n=>n.toString(16).padStart(2,'0')).join('');
 const acceptance=JSON.stringify({name:b.name.trim(),role:b.role.trim(),email:user.email,at:now,decision:b.decision,image:b.image,method:b.method,hash,statement:acceptanceStatement});
 const column=b.stage==='initial'?'initial_acceptance':'final_acceptance';const status=b.stage==='initial'?(b.decision==='Aprovado'?'Aprovação inicial':'Não aprovada inicialmente'):(b.decision==='Aprovado'?'Aprovada':'Não aprovada');
 result=await env.DB.prepare(`UPDATE ram_records SET ${column}=?,status=?,version=version+1,updated_at=? WHERE contract_id=? AND id=? AND version=? AND ${column} IS NULL`).bind(acceptance,status,now,contract,row.id,row.version).run();
 }else return json({error:'Ação inválida.'},400);
 if(!result.meta.changes)return json({error:'Registro alterado por outro usuário. Reabra a RAM.'},409);return json({id:row.id});
 }catch(e){console.error(e);return json({error:'Não foi possível salvar a RAM. Os dados continuam na tela.'},500);}
}
