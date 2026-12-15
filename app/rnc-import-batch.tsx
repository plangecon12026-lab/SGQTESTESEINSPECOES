'use client';
import {useCallback,useRef,useState} from 'react';
import RncImportPanel,{type RncImportHandle} from './rnc-import-panel';
import {runImportBatch} from './rnc-import-queue';
type Item={id:string;file:File};
function FilePanel({item,busy,register,ready,onImported,onRemove}:{item:Item;busy:boolean;register:(id:string,handle:RncImportHandle|null)=>void;ready:(id:string,value:boolean)=>void;onImported:()=>void;onRemove:()=>void}){
 const handleReady=useCallback((value:boolean)=>ready(item.id,value),[item.id,ready]);
 const handleRef=useCallback((value:RncImportHandle|null)=>register(item.id,value),[item.id,register]);
 return <div><button type="button" disabled={busy} onClick={onRemove}>Remover arquivo: {item.file.name}</button><RncImportPanel ref={handleRef} sourceFile={item.file} batchBusy={busy} onReady={handleReady} onImported={onImported}/></div>;
}
export default function RncImportBatch({onImported}:{onImported:()=>void}){
 const [items,setItems]=useState<Item[]>([]),[states,setStates]=useState<Record<string,boolean>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState('');const handles=useRef(new Map<string,RncImportHandle>());const lock=useRef(false);
 const register=useCallback((id:string,h:RncImportHandle|null)=>{if(h)handles.current.set(id,h);else handles.current.delete(id);},[]);
 const ready=useCallback((id:string,value:boolean)=>setStates(s=>s[id]===value?s:{...s,[id]:value}),[]);
 function select(files:File[]){
  if(items.length+files.length>20){setMessage('Selecione no máximo 20 arquivos por vez. Remova arquivos da lista para adicionar outros.');return;}
  if(files.some(f=>!/^.+\.(xls|xlsx|pdf)$/i.test(f.name)||f.size>10*1024*1024)){setMessage('Use arquivos .xls, .xlsx ou .pdf de até 10 MB cada.');return;}
  if([...items.map(i=>i.file),...files].reduce((n,f)=>n+f.size,0)>50*1024*1024){setMessage('O conjunto de arquivos deve ter até 50 MB.');return;}
  const existing=new Set(items.map(i=>`${i.file.name}|${i.file.size}|${i.file.lastModified}`));const added:Item[]=[];
  for(const file of files){const key=`${file.name}|${file.size}|${file.lastModified}`;if(existing.has(key))continue;existing.add(key);added.push({id:crypto.randomUUID(),file});}
  setItems(s=>[...s,...added]);setMessage(`${added.length} arquivo(s) adicionado(s). A conferência é opcional. Importe diretamente os arquivos prontos ou abra os registros para editar.`);
 }
 const readyItems=items.filter(i=>states[i.id]);
 async function saveBatch(){if(lock.current)return;lock.current=true;setBusy(true);const selected=[...readyItems];
 try{const {success,failed}=await runImportBatch(selected,async item=>await handles.current.get(item.id)?.save()??false,i=>setMessage(`Importando arquivo ${i+1} de ${selected.length}: ${selected[i].file.name}`));
 setMessage(`${success} arquivo(s) processado(s) com sucesso; ${failed} com falha. Confira o resultado em cada arquivo. Os demais registros continuam na prévia.`);
 }finally{lock.current=false;setBusy(false);}}
 return <section className="rnc-import"><h2>Importar múltiplas não conformidades</h2><p>Selecione vários arquivos Excel e PDF juntos. Até 20 arquivos, 10 MB por arquivo e 50 MB no total. Cada Excel pode conter até 100 RNCs; cada PDF corresponde a uma RNC.</p><label>Selecionar arquivos de RNC<input type="file" multiple accept=".xls,.xlsx,.pdf" disabled={busy} onChange={e=>{select(Array.from(e.target.files??[]));e.target.value='';}}/></label><p>{items.length} arquivo(s) selecionado(s) · {readyItems.length} pronto(s) para importar</p><button type="button" className="sgq-button" disabled={busy||!readyItems.length} onClick={()=>void saveBatch()}>Importar arquivos prontos ({readyItems.length})</button>{message&&<p role="status">{message}</p>}{items.map(item=><FilePanel key={item.id} item={item} busy={busy} register={register} ready={ready} onImported={onImported} onRemove={()=>{setItems(s=>s.filter(i=>i.id!==item.id));setStates(s=>{const next={...s};delete next[item.id];return next;});}}/>)}</section>;
}
