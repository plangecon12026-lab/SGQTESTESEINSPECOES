import JSZip from 'jszip';
import {env} from '../../../db/platform';
import {contractFileKey,currentContract} from '../../../db/contract-context';
import {knownLogo,legacyDrawing} from '../../rnc-organization';

async function* images(bytes:Uint8Array,ext:string){
 if(ext==='xlsx'){
  const zip=await JSZip.loadAsync(bytes);
  let total=0;
  for(const path of Object.keys(zip.files).filter(p=>/^xl\/media\/[^/]+\.(jpe?g|png|webp)$/i.test(p)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
   const file=zip.files[path];
   total+=(file as any)._data?.uncompressedSize??Infinity;
   if(total>16*1024*1024)throw Error('Limite de imagens excedido');
   yield await file.async('uint8array');
  }
  return;
 }
 if(ext==='xls'){
  const {CFB}=await import('xlsx');
  const cfb=CFB.read(bytes,{type:'array'});
  const entry=CFB.find(cfb,'Workbook')||CFB.find(cfb,'Book');
  if(!entry)return;
  bytes=legacyDrawing(new Uint8Array(entry.content));
 }
 // BIFF drawing streams and PDF DCT streams retain the JPEG markers.
 for(let i=0;i<bytes.length-8;i++){
  if(bytes[i]===255&&bytes[i+1]===216&&bytes[i+2]===255){
   const start=i;
   i+=3;
   while(i+1<bytes.length&&(bytes[i]!==255||bytes[i+1]!==217))i++;
   if(i+1<bytes.length)yield bytes.slice(start,i+2);
  }else if(ext==='xls'&&bytes[i]===137&&bytes[i+1]===80&&bytes[i+2]===78&&bytes[i+3]===71){
   const start=i;
   i+=8;
   while(i+8<=bytes.length&&!(bytes[i]===73&&bytes[i+1]===69&&bytes[i+2]===78&&bytes[i+3]===68))i++;
   if(i+8<=bytes.length)yield bytes.slice(start,i+8);
  }
 }
}
export async function evidence(bytes:Uint8Array,ext:string,existing:{url:string}[]=[]){
 const photos:{url:string;caption:string}[]=[];
 const seen=new Set(existing.map(p=>p.url));
 let warning='';
 try{
  for await(const image of images(bytes,ext)){
   if(await knownLogo(image))continue;
   const mime=image[0]===255&&image[1]===216?'image/jpeg':image[0]===137&&image[1]===80?'image/png':String.fromCharCode(...image.slice(8,12))==='WEBP'?'image/webp':'';
   if(!mime)continue;
   const buffer=new Uint8Array(image).buffer;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),n=>n.toString(16).padStart(2,'0')).join('');
   const key='sgq-photos/'+[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-');
   const url='/api/sgq/photo?key='+key+'&contrato='+await currentContract();
   if(seen.has(url))continue;
   if(seen.size>=12){warning='Limite de 12 fotos atingido. As demais estão no original.';break;}
   await env.BUCKET.put(await contractFileKey(key),buffer,{httpMetadata:{contentType:mime}});
   seen.add(url);
   photos.push({url,caption:'Registro fotográfico '+seen.size});
  }
 }catch{warning='Algumas imagens não puderam ser extraídas. Confira o arquivo original.';}
 return {photos,warning};
}
