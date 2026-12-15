'use client';
import {useState} from 'react';
import {contractFetch} from './contract-client';
import {columns,headerOf,indexRecords,mapEntries,resolve,type Entry} from './rnc-map';
import {readExcel,type SheetRows} from './rnc-import-reader';
import {rncFields} from './rnc-import-model';
import type {RecordRow} from './sgq-model';

export default function RncMapPanel({records,onImported}:{records:RecordRow[];onImported:()=>Promise<void>}){
 const [sheets,setSheets]=useState<SheetRows[]>([]),[sheet,setSheet]=useState(0),[header,setHeader]=useState(0);
 const [keys,setKeys]=useState<string[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [report,setReport]=useState<{line:number;status:string}[]>([]);
 const rows=sheets[sheet]?.rows||[];
 function select(s:SheetRows,i:number,h=Math.max(0,headerOf(s.rows))){
  setReport([]);setSheet(i);setHeader(h);setKeys(columns(s.rows[h]||[]));setMessage('');
 }
 async function read(file:File){
  setBusy(true);setSheets([]);setReport([]);setMessage('Lendo o mapa…');
  try{
   if(file.size>10*1024*1024||!/[.]xlsx?$/i.test(file.name))throw Error('Use Excel XLS ou XLSX de até 10 MB.');
   const book=await readExcel(await file.arrayBuffer());
   const i=Math.max(0,book.findIndex(s=>headerOf(s.rows)>=0));
   if(!book[i])throw Error('Nenhuma aba encontrada.');
   setSheets(book);select(book[i],i);
  }catch{setMessage('Não foi possível ler o mapa. Use um arquivo XLS ou XLSX de até 10 MB.');}
  finally{setBusy(false);}
 }
 const active=keys.filter(Boolean);
 const valid=active.includes('number')&&active.some(k=>!['number','organization','year'].includes(k))&&new Set(active).size===active.length;
 async function apply(){
  if(!valid||busy)return;
  setBusy(true);setReport([]);setMessage('Identificando RNCs…');
  const results:{line:number;status:string}[]=[];
  try{
   const index=indexRecords(records);
   const matched=mapEntries(rows,header,keys).map(e=>({...e,...resolve(index,e)}));
   const counts=new Map<string,number>();
   for(const {record} of matched)if(record)counts.set(record.id,(counts.get(record.id)||0)+1);
   const updates:(Entry&{id:string;revision:number})[]=[];
   for(const {line,row,year,record,error} of matched){
    if(!record||counts.get(record.id)!>1){results.push({line,status:error||'RNC repetida no mapa'});continue;}
    updates.push({line,row,year,id:record.id,revision:record.revision});
   }
   for(let i=0;i<updates.length;){
    const batch=updates.slice(i,i+20);
    while(batch.length>1&&new Blob([JSON.stringify(batch)]).size>800000)batch.pop();
    setMessage('Atualizando '+(i+batch.length)+' de '+updates.length+'…');
    const res=await contractFetch('/api/rnc-map',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(batch)});
    if(!res.ok)throw Error();
    results.push(...(await res.json()).results);i+=batch.length;
   }
   setMessage(matched.length?'Processamento concluído.':'Nenhuma linha de dados encontrada.');
  }catch{setMessage('Processamento interrompido. Confira as linhas confirmadas e reaplique o mapa para continuar.');}
  finally{setReport(results.sort((a,b)=>a.line-b.line));await onImported();setBusy(false);}
 }
 const changed=report.filter(r=>r.status==='Atualizada').length;
 const same=report.filter(r=>r.status==='Sem alterações').length;
 return <section className="rnc-import" style={{scrollMarginTop:100}}><h2>Importar mapa ou controle de RNCs</h2>
 <p>Atualize as RNCs deste contrato pelo número. Use uma linha por RNC. Empresa e ano ajudam a distinguir números iguais. Campos vazios mantêm os dados atuais.</p>
 <fieldset disabled={busy}>
 <label>Selecionar mapa em Excel (.xls ou .xlsx)<input id="rnc-map-file" type="file" accept=".xls,.xlsx" onChange={e=>{const f=e.target.files?.[0];if(f)void read(f);e.target.value='';}}/></label>
 {sheets.length>0&&<>
 <div className="rnc-import-fields"><label>Aba<select value={sheet} onChange={e=>select(sheets[+e.target.value],+e.target.value)}>{sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}</select></label>
 <label>Linha do cabeçalho<input type="number" min={1} max={rows.length} value={header+1} onChange={e=>select(sheets[sheet],sheet,Math.max(0,Math.min(rows.length-1,+e.target.value-1)))}/></label></div>
 <details open={!valid||undefined}><summary>Ajustar colunas · {active.length} reconhecidas</summary>
 <div className="rnc-import-fields">{keys.map((key,i)=><label key={i}>{rows[header]?.[i]||'Coluna '+(i+1)}<select value={key} onChange={e=>{setKeys(keys.map((v,j)=>i===j?e.target.value:v));setReport([]);setMessage('');}}><option value="">Ignorar</option>{Object.entries({...rncFields,year:'Ano'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>)}</div></details>
 <p>{valid?'A situação preenchida no mapa prevalece sobre a análise automática. Cada alteração gera uma revisão.':'Selecione o número e pelo menos um campo a atualizar, sem repetir colunas.'}</p>
 <button type="button" className="sgq-button" disabled={!valid||busy} onClick={()=>void apply()}>Atualizar RNCs pelo mapa</button>
 </>}</fieldset>
 <p role="status">{message} {report.length>0&&<strong>{changed} atualizada(s) · {same} sem alterações · {report.length-changed-same} ignorada(s)</strong>}</p>
 {report.length>0&&<details><summary>Resultado por linha</summary><div style={{maxHeight:300,overflow:'auto'}}>{report.map(r=><p key={r.line}>Linha {r.line} · {r.status}</p>)}</div></details>}
 </section>;
}
