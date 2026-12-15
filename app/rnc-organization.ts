const plangeconLogos=new Set(['cb1de019c26a8ebb061cdbff991d6cc460fa575f4fece7a673125b5ef9d21af7']);
export async function knownLogo(bytes:Uint8Array):Promise<string>{if(bytes.length>128000)return '';const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),b=>b.toString(16).padStart(2,'0')).join('');return plangeconLogos.has(hash)?'Plangecon':'';}
export function legacyDrawing(stream:Uint8Array){
 const parts:Uint8Array[]=[];const view=new DataView(stream.buffer,stream.byteOffset,stream.byteLength);let active=false,total=0;
 for(let p=0;p+4<=stream.length;){const type=view.getUint16(p,true),size=view.getUint16(p+2,true);if(p+4+size>stream.length)break;if(type===0xeb)active=true;else if(type!==0x3c)active=false;if(active){parts.push(stream.slice(p+4,p+4+size));total+=size;}p+=4+size;}
 const drawing=new Uint8Array(total);let offset=0;for(const part of parts){drawing.set(part,offset);offset+=part.length;}
 return drawing;
}
export async function legacyOrganization(stream:Uint8Array):Promise<string>{
 const drawing=legacyDrawing(stream);
 for(let i=0;i<drawing.length-2;i++)if(drawing[i]===255&&drawing[i+1]===216){for(let end=i+2;end<Math.min(drawing.length-1,i+128000);end++)if(drawing[end]===255&&drawing[end+1]===217){const company=await knownLogo(drawing.slice(i,end+2));if(company)return company;i=end+1;break;}}
 return '';
}
export function organizationFromCells(cells:Record<string,string>){
 const entries=Object.entries(cells);for(const [ref,value] of entries){const match=value.trim().match(/^(?:empresa(?:\s+emitente)?|organiza[çc][ãa]o|raz[ãa]o social|company)\s*(?::\s*(.*))?$/i);if(!match)continue;if(match[1]?.trim())return match[1].trim();const row=ref.match(/\d+/)?.[0];const col=(s:string)=>Array.from(s.replace(/\d/g,'')).reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);const next=entries.filter(([r,v])=>r.match(/\d+/)?.[0]===row&&col(r)>col(ref)&&v.trim()).sort(([a],[b])=>col(a)-col(b))[0];if(next)return next[1].trim();}return '';
}
