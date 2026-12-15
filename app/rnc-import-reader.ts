import {knownLogo,organizationFromCells} from './rnc-organization';
import {rncOptions,processText,processValues,originText,originValues} from './rnc-options';
import JSZip from 'jszip';
import {norm,blankRnc,guessField,importDate,importStatus,type RncImportRow} from './rnc-import-model';
export type SheetRows={name:string;rows:string[][];cells:Record<string,string>;organization?:string;checks?:{row:number;label:string;checked:boolean}[]};
const decode=(s:string)=>s.replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const texts=(s:string)=>Array.from(s.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g),m=>decode(m[1])).join('');
export async function readXlsx(bytes:ArrayBuffer):Promise<SheetRows[]> {
 const zip=await JSZip.loadAsync(bytes);let inflated=0;
 async function xml(path:string){const file=zip.file(path);if(!file)return '';const size=(file as any)._data?.uncompressedSize||0;inflated+=size;if(inflated>30*1024*1024)throw Error('Planilha expandida excede 30 MB. Divida o arquivo.');return file.async('string');}
 const styles=await xml('xl/styles.xml');
 const formats=new Map<string,string>();
 for(const [tag] of styles.matchAll(/<numFmt\s[^>]*>/g)){
  const id=tag.match(/numFmtId="(\d+)"/)?.[1],format=decode(tag.match(/formatCode="([^"]+)"/)?.[1]||'');
  if(id&&/^0{2,20}(?:"\/\d{2,4}")?$/.test(format))formats.set(id,format);
 }
 const masks=Array.from((styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1]||'').matchAll(/<xf\s[^>]*>/g),m=>formats.get(m[0].match(/numFmtId="(\d+)"/)?.[1]||''));
 const shared=Array.from((await xml('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g),m=>texts(m[1]));
 const book=await xml('xl/workbook.xml'),rels=await xml('xl/_rels/workbook.xml.rels');const targets:Record<string,string>={};
 for(const m of rels.matchAll(/<Relationship\s+([^>]+)\/?\s*>/g)){const id=m[1].match(/\bId="([^"]+)"/)?.[1],target=m[1].match(/\bTarget="([^"]+)"/)?.[1];if(id&&target)targets[id]=target.startsWith('/')?target.slice(1):'xl/'+target;}
 const result:SheetRows[]=[];
 for(const m of book.matchAll(/<sheet\s+([^>]+)\/?\s*>/g)){
 const name=decode(m[1].match(/\bname="([^"]+)"/)?.[1]||'Planilha'),rid=m[1].match(/r:id="([^"]+)"/)?.[1]||'';const source=await xml(targets[rid]||'');const rows:string[][]=[],cells:Record<string,string>={};
 for(const c of source.replace(/<c\b[^>]*\/>/g,'').matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){
 const ref=c[1].match(/\br="([A-Z]+)(\d+)"/);if(!ref)continue;const r=+ref[2]-1,col=Array.from(ref[1]).reduce((a,x)=>a*26+x.charCodeAt(0)-64,0)-1;if(r>20000||col>500)throw Error('Planilha muito grande. Limite: 20.000 linhas e 500 colunas.');
 const type=c[1].match(/\bt="([^"]+)"/)?.[1];let v=decode(c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1]||'');const mask=masks[Number(c[1].match(/\bs="(\d+)"/)?.[1])];
 if(mask&&(!type||type==='n')&&/^\d+$/.test(v))v=v.padStart(mask.split('"')[0].length,'0')+(mask.split('"')[1]||'');
 v=type==='s'?shared[+v]||'':type==='inlineStr'?texts(c[2]):v;cells[ref[1]+ref[2]]=v;(rows[r]??=[])[col]=v;
 }
 let organization=organizationFromCells(cells);
 const checks:{row:number;label:string;checked:boolean}[]=[];
 const sheetPath=targets[rid]||'';const folder=sheetPath.slice(0,sheetPath.lastIndexOf('/')+1);const sheetRels=await xml(folder+'_rels/'+sheetPath.split('/').pop()+'.rels');
 for(const rel of sheetRels.matchAll(/<Relationship\s+([^>]+)>/g)){
 if(/\/drawing"/.test(rel[1])){
 const target=rel[1].match(/Target="([^"]+)"/)?.[1];if(target){const path=new URL(target,'https://xlsx/'+folder).pathname.slice(1);const dir=path.slice(0,path.lastIndexOf('/')+1);const drawingRels=await xml(dir+'_rels/'+path.split('/').pop()+'.rels');for(const imageRel of drawingRels.matchAll(/<Relationship\s+([^>]+)>/g)){if(!/\/image"/.test(imageRel[1]))continue;const imageTarget=imageRel[1].match(/Target="([^"]+)"/)?.[1];if(!imageTarget)continue;const image=zip.file(new URL(imageTarget,'https://xlsx/'+dir).pathname.slice(1));if(!organization&&image&&(image as any)._data?.uncompressedSize<=128000)organization=await knownLogo(await image.async('uint8array'));}}
 }
 if(!/vmlDrawing/.test(rel[1]))continue;const target=rel[1].match(/Target="([^"]+)"/)?.[1];if(!target)continue;
 const path=target.startsWith('/')?target.slice(1):new URL(target,'https://xlsx/'+folder).pathname.slice(1);const vml=await xml(path);
 for(const shape of vml.matchAll(/<(?:\w+:)?shape\b[\s\S]*?<\/(?:\w+:)?shape>/g)){
 const item=shape[0];if(!/ObjectType="Checkbox"/i.test(item))continue;
 const anchor=item.match(/<(?:\w+:)?Anchor>([\s\S]*?)<\//)?.[1]?.split(',').map(Number);if(!anchor)continue;
 const label=decode((item.match(/<(?:\w+:)?textbox\b[^>]*>([\s\S]*?)<\/(?:\w+:)?textbox>/)?.[1]||'').replace(/<[^>]+>/g,'')).replace(/\s+/g,' ').trim();
 checks.push({row:anchor[2]+1,label,checked:/<(?:\w+:)?Checked>\s*1\s*<\//.test(item)});
 }
 }
 result.push({name,rows,cells,checks,organization});
 }
 if(!result.length)throw Error('Nenhuma planilha encontrada. Use Excel .xlsx.');return result;
}
export function recognizeForm(sheet:SheetRows):RncImportRow|null {
 const c=sheet.cells;if(!Object.values(c).some(v=>/RNC.*RELATÓRIO|RELATÓRIO.*NÃO CONFORMIDADE/i.test(v)))return null;
 const r=blankRnc();Object.assign(r,{organization:organizationFromCells(c)||sheet.organization||'',number:c.AR6||'',date:importDate(c.Y6)||c.Y6||'',inspector:c.F6||'',description:(c.B19||'').replace(/^DESCRIÇÃO DA NÃO CONFORMIDADE\s*:\s*/i,''),references:c.B26||'',comments:c.D37||'',closingOwner:c.AC52||'',closingDate:importDate(c.AX52)||c.AX52||'',manager:c.BH43||''});
 const section=(pattern:RegExp,fallback:number)=>{const ref=Object.keys(c).find(k=>pattern.test(c[k].replace(/\s+/g,' ').trim()));return ref?Number(ref.match(/\d+/)?.[0]):fallback;};
 const starts=[section(/^Causador/i,8),section(/^Processo envolvido/i,11),section(/^Origem/i,14),section(/^Ação de correção/i,32),section(/^ANÁLISE E FECHAMENTO/i,43),section(/^Necessidade de abertura de DAC/i,51)];
 const keys=['responsible','process','origin','correction','closingAnalysis','dac'] as const;
 for(const check of sheet.checks||[]){if(!check.checked)continue;let index=starts.findLastIndex(start=>check.row>=start);if(index<0)continue;const key=keys[index];const label=check.label.replace(/:$/, '').trim();const known=rncOptions[key]?.find(v=>v.toLocaleLowerCase()===label.toLocaleLowerCase())||label;if(key!=='closingAnalysis'&&known)r[key]=[r[key],known].filter(Boolean).join('; ');}
 const rowOf=(ref:string)=>Number(ref.match(/\d+/)?.[0]);
 const colOf=(ref:string)=>Array.from(ref.replace(/\d/g,'')).reduce((v,ch)=>v*26+ch.charCodeAt(0)-64,0);
 const block=(from:number,to:number)=>Object.entries(c).filter(([ref,value])=>rowOf(ref)>=from&&rowOf(ref)<to&&value.trim()&&!['gestor','responsavelpelornc'].includes(norm(value))).sort(([a],[b])=>rowOf(a)-rowOf(b)||colOf(a)-colOf(b)).map(([,v])=>v).join('\n');
 const commentStart=section(/^COMENTÁRIOS SOBRE.*CORREÇÃO/i,-1);
 if(commentStart>=0&&starts[4]>commentStart)r.comments=block(commentStart+1,starts[4]);
 for(const [i,key] of ['responsibleOther','processOther','originOther','correctionOther'].entries()){
 const start=starts[i];const next=i===2?section(/^DESCRIÇÃO DA NÃO CONFORMIDADE$/,17):i===3?section(/^COMENTÁRIOS SOBRE/i,35):starts[i+1];
 if(key==='originOther'&&!originValues(r.origin).includes('Outros'))continue;
 if(key==='processOther'&&!processValues(r.process).includes('Outros'))continue;
 r[key as keyof RncImportRow]=block(start+1,next);
 }
 r.process=processText(r.process);r.origin=originText(r.origin);
 r.closingAnalysis=block(starts[4]+1,starts[5]);
 const footer=Object.entries(c).filter(([ref])=>rowOf(ref)>=starts[5]);
 for(const [field,pattern] of [['closingOwner',/^Responsável\s*:/i],['closingDate',/^Data\s*:/i]] as const){const label=footer.find(([,value])=>pattern.test(value.trim()));if(!label)continue;const [ref,value]=label;const inline=value.replace(pattern,'').trim();const after=footer.filter(([key,v])=>rowOf(key)===rowOf(ref)&&colOf(key)>colOf(ref)&&v.trim()).sort(([a],[b])=>colOf(a)-colOf(b))[0]?.[1]||'';const found=inline||after;if(found)r[field]=field==='closingDate'?(importDate(found)||found):found;}
 r.equipment=r.references.match(/LOCAL\s*:\s*([^\n]+)/i)?.[1]?.trim()||'';return r;
}
export function mapTable(rows:string[][],header:number,mapping:Record<string,string>):RncImportRow[]{return rows.slice(header+1).filter(r=>r?.some(v=>v?.trim())).map(cells=>{const r=blankRnc();Object.entries(mapping).forEach(([field,col])=>{if(col!=='')r[field as keyof RncImportRow]=cells[Number(col)]||'';});r.date=importDate(r.date)||r.date;r.deadline=importDate(r.deadline)||r.deadline;r.closingDate=importDate(r.closingDate)||r.closingDate;r.process=processText(r.process);r.origin=originText(r.origin);r.status=importStatus(r.status)||r.status;return r;});}
export function recognizeText(text:string):RncImportRow {
 const r=blankRnc();let current='';
 for(const line of text.split('\n')){const m=line.match(/^\s*([^:]{2,90}):\s*(.*)$/);const key=m?guessField(m[1]):guessField(line.trim());if(key){current=key;r[key as keyof RncImportRow]=m?m[2].trim():'';}else if(current&&line.trim()){r[current as keyof RncImportRow]+=(r[current as keyof RncImportRow]?'\n':'')+line.trim();}}
 // Stop at the next form section, including when the PDF splits the heading.
 const section=text.match(/(?:^|\n)\s*processo(?:\s+envolvido)?\s*:?[ \t]*([\s\S]*?)(?=\b(?:origem|descri[cç][aã]o|respons[aá]vel|causador|a[cç][aã]o|coment[aá]rios|an[aá]lise|necessidade|refer[eê]ncias|data|status|situa[cç][aã]o)\b|$)/i);
 r.process=processValues(section?.[1],true).join('; ');
 if(!processValues(r.process).includes('Outros'))r.processOther='';
 const originSection=text.match(/(?:^|\n)\s*origem(?:\s+da\s+identifica[cç][aã]o)?\s*:?[ \t]*([\s\S]*?)(?=\b(?:descri[cç][aã]o|respons[aá]vel|causador|processo|a[cç][aã]o|coment[aá]rios|an[aá]lise|necessidade|refer[eê]ncias|data|status|situa[cç][aã]o|notifica[cç][aã]o)\b|$)/i);
 r.origin=originValues(originSection?.[1],true).join('; ');
 for(const key of ['responsible','correction']){const value=r[key as keyof RncImportRow];if(/[☒✓✔]|\[x\]/i.test(value)){const marked=Array.from(value.matchAll(/(?:[☒✓✔]|\[x\])\s*([^☐☒✓✔\[\]\n]+)/gi),m=>m[1].trim());r[key as keyof RncImportRow]=marked.join('; ');}}
 r.number=r.number.split(/\n|\s+(?:p[áa]gina|data|emitente)\s*:/i)[0].trim();
 if(!r.number)r.number=text.match(/RNC\s*(?:N[º°o.]?|n[uú]mero|#)?\s*[:\-]?\s*([\w./-]*\d[\w./-]*)/i)?.[1]||'';
 r.date=importDate(r.date)||r.date;r.deadline=importDate(r.deadline)||r.deadline;r.closingDate=importDate(r.closingDate)||r.closingDate;r.status=importStatus(r.status)||r.status;return r;
}
export async function readPdf(file:File):Promise<string>{
 const pdfjs=await import('pdfjs-dist');pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
 const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
 try{const doc=await task.promise;if(doc.numPages>100)throw Error('Limite de 100 páginas por PDF.');let text='';for(let n=1;n<=doc.numPages;n++){const content=await(await doc.getPage(n)).getTextContent();for(const item of content.items){if('str'in item)text+=item.str+(item.hasEOL?'\n':' ');}text+='\n';}if(text.trim().length<30)throw Error('PDF sem texto reconhecível. Execute OCR no documento e importe novamente.');return text;}finally{await task.destroy();}
}
export async function readExcel(bytes:ArrayBuffer):Promise<SheetRows[]>{const b=new Uint8Array(bytes);return b[0]===0xD0&&b[1]===0xCF?(await import('./rnc-xls-reader')).readXls(bytes):readXlsx(bytes);}
