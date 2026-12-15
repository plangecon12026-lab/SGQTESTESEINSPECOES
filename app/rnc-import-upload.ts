import {contractFetch} from './contract-client';
import type {RncImportRow} from './rnc-import-model';
export const RNC_CHUNK_SIZE=512*1024;
export async function importRncFile(file:File,rows:RncImportRow[],progress:(message:string)=>void,send:typeof fetch=contractFetch){
 const uploadId=crypto.randomUUID(),count=Math.ceil(file.size/RNC_CHUNK_SIZE);
 async function request(body:FormData){const response=await send('/api/rnc-import',{method:'POST',body,signal:AbortSignal.timeout(120000)});const text=await response.text();let result;try{result=JSON.parse(text);}catch{throw Error(response.status===413?'O servidor recusou o tamanho do envio. Atualize a página e tente novamente.':`Falha no envio (HTTP ${response.status}). Os registros não foram confirmados.`);}if(!response.ok)throw Error(result.error||'Falha ao importar.');return result;}
 for(let index=0;index<count;index++){progress(`Enviando arquivo: parte ${index+1} de ${count}…`);const part=new FormData();part.append('action','upload-part');part.append('uploadId',uploadId);part.append('index',String(index));part.append('count',String(count));part.append('chunk',file.slice(index*RNC_CHUNK_SIZE,(index+1)*RNC_CHUNK_SIZE),'part.bin');await request(part);}
 progress('Gravando RNCs no banco de dados…');const body=new FormData();body.append('uploadId',uploadId);body.append('fileName',file.name);body.append('fileSize',String(file.size));body.append('rows',JSON.stringify(rows));const result=await request(body);
 if(!Number.isInteger(result.inserted)||!Number.isInteger(result.duplicates)||result.inserted+result.duplicates!==rows.length)throw Error('A resposta não confirmou todos os registros. Confira o histórico antes de repetir.');return result;
}
