import JSZip from 'jszip';
import {jsPDF} from 'jspdf';
import template from './ram-template.json';
import type {RamRecord,RamData,Acceptance} from './ram-model';
const esc=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s.split('-').reverse().join('/'):s;
const decision=(s:string)=>s==='Aprovado'?'[X] SIM    [ ] NÃO':s==='Não aprovado'?'[ ] SIM    [X] NÃO':'[ ] SIM    [ ] NÃO';
export function ramExportValues(r:RamRecord){
 const d=JSON.parse(r.data) as RamData,initial=r.initial_acceptance?JSON.parse(r.initial_acceptance) as Acceptance:null,final=r.final_acceptance?JSON.parse(r.final_acceptance) as Acceptance:null;
 const values:Record<string,string>={K2:`Nº: ${r.number}\nRevisão: ${r.revision}`,K3:`Data: ${date(d.date)}`,B5:d.sector,D5:d.proponent,G5:d.origin,B7:d.description,G22:'Quais processos? '+d.impacts[4].process,B25:d.impacts[4].process,B39:d.opinion,C28:decision(initial?.decision||''),J28:'Data: '+(initial?new Date(initial.at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):''),F28:initial?`${initial.name}\n${initial.role}`:'',C40:decision(final?.decision||''),F40:final?`Responsável: ${final.name}\n${final.role}`:'Responsável:',I40:'Data prevista: '+date(d.plannedDate),I41:'Data realizada: '+date(d.actualDate)};
 const answers=['G10','G13','G16','G19','D22','G29','G34'];const fields=[['B12','F12','H12','I12'],['B15','F15','H15','I15'],['B18','F18','H18','I18'],['B21','F21','H21','I21'],['C25','F25','H25','I25'],['B31','D31','H31','I31'],['B36','F36','H36','I36']];
 d.impacts.forEach((v,i)=>{values[answers[i]]=v.answer==='Sim'?'[X] SIM    [ ] NÃO':v.answer==='Não'?'[ ] SIM    [X] NÃO':'[ ] SIM    [ ] NÃO';fields[i].forEach((ref,j)=>values[ref]=[v.action,v.owner,date(v.when),v.notes][j]);});
 return {values,signatures:[{ref:'F28',acceptance:initial},{ref:'F40',acceptance:final}].filter(x=>x.acceptance) as {ref:string;acceptance:Acceptance}[]};
}
function layout(r:RamRecord){
 const {values,signatures}=ramExportValues(r);const rows=[...template.rows];const doc=new jsPDF({unit:'pt',format:'a4'});const scale=555/template.widths.reduce((a,b)=>a+b,0);
 const cells=template.cells.map(c=>({...c,text:values[c.ref]??c.text}));
 for(const c of cells){doc.setFont('helvetica',c.bold?'bold':'normal');doc.setFontSize(c.size);const width=template.widths.slice(c.c,c.c+c.cs).reduce((a,b)=>a+b,0)-10;const lines=doc.splitTextToSize(c.text,width) as string[];const needed=lines.length*c.size*1.15+12+(signatures.some(s=>s.ref===c.ref)?55:0);const height=rows.slice(c.r,c.r+c.rs).reduce((a,b)=>a+b,0);if(needed>height)rows[c.r+c.rs-1]+=needed-height;}
 return {cells,rows,scale,signatures};
}
export async function ramExcel(r:RamRecord,bytes:ArrayBuffer){
 const zip=await JSZip.loadAsync(bytes);let sheet=await zip.file('xl/worksheets/sheet1.xml')!.async('string');const {values,signatures}=ramExportValues(r);const {rows}=layout(r);
 for(const [ref,value] of Object.entries(values)){const pattern=new RegExp(`<c\\b[^>]*\\br="${ref}"[^>]*(?:\\/>|>[\\s\\S]*?<\\/c>)`);const old=sheet.match(pattern)?.[0];if(!old)throw Error('Campo ausente na máscara: '+ref);const style=old.match(/\bs="(\d+)"/)?.[1];sheet=sheet.replace(pattern,`<c r="${ref}"${style?` s="${style}"`:''} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`);}
 rows.forEach((height,i)=>{sheet=sheet.replace(new RegExp(`<row\\b[^>]*\\br="${i+2}"[^>]*>`),tag=>tag.replace(/\sht="[^"]*"/,'').replace('>',` ht="${height}" customHeight="1">`).replace(/ customHeight="1"(?=[\s\S]* customHeight="1")/,''));});
 const images=[{ref:'B2',acceptance:{image:template.logo} as Acceptance},...signatures];
 if(images.length){
 const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';let anchors='',rels='';
 images.forEach(({ref,acceptance:a},i)=>{const c=template.cells.find(c=>c.ref===ref)!;const width=template.widths.slice(c.c,c.c+c.cs).reduce((a,b)=>a+b,0)-12;const props=new jsPDF().getImageProperties(a.image);const ratio=Math.min(width/props.width,36/props.height);const ext=a.image.startsWith('data:image/jpeg')?'jpeg':'png';zip.file(`xl/media/signature${i}.${ext}`,a.image.split(',')[1],{base64:true});
 anchors+=`<xdr:oneCellAnchor><xdr:from><xdr:col>${c.c+1}</xdr:col><xdr:colOff>76200</xdr:colOff><xdr:row>${c.r+1}</xdr:row><xdr:rowOff>${Math.round((ref==='B2'?8:rows[c.r]-42)*12700)}</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(props.width*ratio*12700)}" cy="${Math.round(props.height*ratio*12700)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i+1}" name="Assinatura ${i+1}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="sig${i}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
 rels+=`<Relationship Id="sig${i}" Type="${REL}/image" Target="../media/signature${i}.${ext}"/>`;
 });
 sheet=sheet.replace('</worksheet>',`<drawing xmlns:r="${REL}" r:id="ramDrawing"/></worksheet>`);
 zip.file('xl/worksheets/_rels/sheet1.xml.rels',`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="ramDrawing" Type="${REL}/drawing" Target="../drawings/ram.xml"/></Relationships>`);
 zip.file('xl/drawings/ram.xml',`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${anchors}</xdr:wsDr>`);
 zip.file('xl/drawings/_rels/ram.xml.rels',`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
 let types=await zip.file('[Content_Types].xml')!.async('string');for(const ext of ['png','jpeg'])if(!types.includes(`Extension="${ext}"`))types=types.replace('</Types>',`<Default Extension="${ext}" ContentType="image/${ext}"/></Types>`);types=types.replace('</Types>','<Override PartName="/xl/drawings/ram.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');zip.file('[Content_Types].xml',types);
 }
 zip.file('xl/worksheets/sheet1.xml',sheet);return zip.generateAsync({type:'uint8array'});
}
export function ramPdf(r:RamRecord){
 const {cells,rows,scale,signatures}=layout(r);const doc=new jsPDF({unit:'pt',format:'a4'});const xs=[20];template.widths.forEach(w=>xs.push(xs.at(-1)!+w*scale));
 // Keep each question, its headers and its answer together whenever possible.
 const boundaries=[0,8,11,14,17,20,25,27,32,36,41];let top=25;
 for(let b=0;b<boundaries.length-1;b++){
 const start=boundaries[b],end=boundaries[b+1];let height=rows.slice(start,end).reduce((a,v)=>a+v,0)*scale;
 if(height>765){doc.addPage([595.28,height+70]);if(b===0)doc.deletePage(1);top=25;}else if(top+height>790&&top>25){doc.addPage('a4','portrait');top=25;}
 const ys=[top];rows.slice(start,end).forEach(h=>ys.push(ys.at(-1)!+h*scale));
 for(const c of cells.filter(c=>c.r>=start&&c.r<end)){
 const x=xs[c.c],y=ys[c.r-start],w=xs[c.c+c.cs]-x,h=rows.slice(c.r,c.r+c.rs).reduce((a,v)=>a+v,0)*scale;
 doc.setFillColor('#'+c.bg);doc.setDrawColor(60);doc.setLineWidth(.35);doc.rect(x,y,w,h,'FD');doc.setTextColor(0);doc.setFont('helvetica',c.bold?'bold':'normal');doc.setFontSize(c.size*scale);const lines=doc.splitTextToSize(c.text,w-10*scale);doc.text(lines,c.align==='center'?x+w/2:x+5*scale,y+(c.size+4)*scale,{align:c.align as 'center'|'left',lineHeightFactor:1.15});
 const sig=c.ref==='B2'?{acceptance:{image:template.logo}}:signatures.find(s=>s.ref===c.ref);if(sig){const props=doc.getImageProperties(sig.acceptance.image);const ratio=Math.min((w-12*scale)/props.width,36*scale/props.height);doc.addImage(sig.acceptance.image,x+6*scale,c.ref==='B2'?y+8*scale:y+h-42*scale,props.width*ratio,props.height*ratio);}
 }
 top+=height;
 }
 const count=doc.getNumberOfPages();for(let p=1;p<=count;p++){doc.setPage(p);doc.setFontSize(7);doc.text(`${r.number} | Rev. ${r.revision} | ${r.status} | ${p}/${count}`,20,doc.internal.pageSize.getHeight()-16);}
 return doc;
}
export async function downloadRam(r:RamRecord,format:'pdf'|'excel'){
 const name=r.number.replace(/[^a-zA-Z0-9_-]/g,'_')+`_Rev${r.revision}`;
 if(format==='pdf'){ramPdf(r).save(name+'.pdf');return;}
 const response=await fetch('/templates/ram-modelo.xlsx');if(!response.ok)throw Error('Não foi possível carregar a máscara RAM.');const bytes=await ramExcel(r,await response.arrayBuffer());const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download=name+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
