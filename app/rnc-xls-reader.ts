import {legacyOrganization,organizationFromCells} from './rnc-organization';
import type {SheetRows} from './rnc-import-reader';
export function legacyChecks(bytes:Uint8Array){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);const u16=(p:number)=>view.getUint16(p,true);const u32=(p:number)=>view.getUint32(p,true);
 const checks:{row:number;label:string;checked:boolean}[]=[];let anchor:number|undefined,pending:typeof checks[number]|undefined,remaining=0;
 for(let p=0;p+4<=bytes.length;){const type=u16(p),size=u16(p+2),start=p+4,end=start+size;if(end>bytes.length)break;
  if(type===0xEC){for(let k=start;k+26<=end;k++)if(u16(k+2)===0xF010&&u32(k+4)===18)anchor=u16(k+14)+1;}
  if(type===0x5D){pending=undefined;let checkbox=false,checked=false;for(let k=start;k+4<=end;){const sub=u16(k),len=u16(k+2);if(k+4+len>end)break;if(sub===0x15&&len>=6)checkbox=u16(k+4)===11;if(sub===0x12&&len>=2)checked=u16(k+4)===1;k+=4+len;}if(checkbox&&anchor!==undefined){pending={row:anchor,label:'',checked};checks.push(pending);}}
  if(type===0x1B6&&size>=12&&pending)remaining=u16(start+10);
  else if(type===0x3C&&remaining&&pending&&size){const wide=!!(bytes[start]&1),count=Math.min(remaining,Math.floor((size-1)/(wide?2:1)));for(let i=0;i<count;i++)pending.label+=String.fromCharCode(wide?u16(start+1+i*2):bytes[start+1+i]);remaining-=count;}
  p=end;
 }
 return checks.map(c=>({...c,label:c.label.replace(/\s+/g,' ').trim()})).filter(c=>c.label);
}
export async function readXls(bytes:ArrayBuffer):Promise<SheetRows[]>{
 if(bytes.byteLength>10*1024*1024)throw Error('Limite de 10 MB por arquivo.');
 const XLSX=await import('xlsx');const workbook=XLSX.read(bytes,{type:'array',cellDates:false,bookVBA:false,bookFiles:true});
 const cfb=(workbook as any).cfb;const entry=cfb&&(XLSX.CFB.find(cfb,'Workbook')||XLSX.CFB.find(cfb,'Book'));const stream=entry?.content?new Uint8Array(entry.content):null;const offsets:number[]=[];
 if(stream){const view=new DataView(stream.buffer,stream.byteOffset,stream.byteLength);for(let p=0;p+4<=stream.length;){const type=view.getUint16(p,true),size=view.getUint16(p+2,true);if(p+4+size>stream.length)break;if(type===0x85&&size>=4)offsets.push(view.getUint32(p+4,true));p+=size+4;}}
 const brand=stream&&workbook.SheetNames.length===1?await legacyOrganization(stream):'';
 let total=0;return workbook.SheetNames.map((name,index)=>{
 const sheet=workbook.Sheets[name],cells:Record<string,string>={},rows:string[][]=[];const range=sheet['!ref']?XLSX.utils.decode_range(sheet['!ref']):null;
 if(range&&(range.e.r>20000||range.e.c>500))throw Error('Planilha muito grande. Limite: 20.000 linhas e 500 colunas.');
 for(const ref of Object.keys(sheet)){if(ref.startsWith('!'))continue;const cell=sheet[ref];const {r,c}=XLSX.utils.decode_cell(ref);const value=cell.w??String(cell.v??'');total+=value.length;if(total>30*1024*1024)throw Error('Conteúdo expandido excede 30 MB.');cells[ref]=value;(rows[r]??=[])[c]=value;}
 const start=offsets[index];const next=offsets.filter(p=>p>start).sort((a,b)=>a-b)[0]??stream?.length;const checks=stream&&start!==undefined?legacyChecks(stream.slice(start,next)):[];
 return {name,rows,cells,checks,organization:organizationFromCells(cells)||brand};
 });
}
