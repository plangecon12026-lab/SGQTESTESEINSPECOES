import {blankRnc,guessField,importDate,importStatus,importedRncGroups,norm,type RncImportRow} from './rnc-import-model';
import {assessRnc} from './rnc-closure';
import type {FormData} from './sgq-model';

const aliases:Record<string,string>={
 rnc:'number',n:'number',nrodarnc:'number',nornc:'number',ndarnc:'number',numerodarnc:'number',codigornc:'number',noregistro:'number',numerodanc:'number',ncn:'number',nc:'number',
 ano:'year',anornc:'year',dataabertura:'date',datadeabertura:'date',datadeemissao:'date',datadarnc:'date',
 statusrnc:'status',statusdarnc:'status',situacaodarnc:'status',situacaornc:'status',situacaoatual:'status',estadodarnc:'status',
 analisedefechamento:'closingAnalysis',analisedeencerramento:'closingAnalysis',fechamento:'closingAnalysis',analiseefechamento:'closingAnalysis',
 encerramento:'closingAnalysis',dataencerramento:'closingDate',datadeencerramento:'closingDate',datadeconclusao:'closingDate',responsavelpeloencerramento:'closingOwner',
 responsavel:'owner',responsavelpelaacao:'owner',acaocorretiva:'correction',prazodeconclusao:'deadline',prazofinal:'deadline',dataprevista:'deadline',
 descricaodarnc:'description',descricaodanc:'description',empresaemitente:'organization',razaosocial:'organization',setorcausador:'responsible',gestor:'manager'
};
export function columns(row:string[]){
 const seen=new Set<string>();
 const specific=row?.some(label=>/rnc|^nc$/.test(norm(label))&&(aliases[norm(label)]||guessField(label||''))==='number');
 return Array.from(row||[],label=>{
  const key=aliases[norm(label)]||guessField(label||'');
  if(specific&&key==='number'&&!/rnc|^nc$/.test(norm(label)))return '';
  if(seen.has(key))return '';
  seen.add(key);return key;
 });
}
export function headerOf(rows:string[][]){
 let best=-1,score=0;
 rows.forEach((r,i)=>{
  const keys=columns(r).filter(Boolean);
  if(keys.includes('number')&&keys.length>score){best=i;score=keys.length;}
 });
 return best;
}
export type Entry={line:number;row:RncImportRow;year:string};
export function mapEntries(rows:string[][],header:number,keys:string[]){
 const entries:Entry[]=[];
 rows.forEach((cells,i)=>{
  if(i<=header||!cells?.some(c=>c?.trim()))return;
  const row=blankRnc();let year='';
  keys.forEach((k,j)=>{
   const v=cells[j]?.trim()||'';
   if(k==='year')year=v;
   else if(k)row[k as keyof RncImportRow]=v;
  });
  entries.push({line:i+1,row,year});
 });
 return entries;
}
type RecordInfo={id:string;number:string;kind:string;date:string;revision:number;data:string};
function identity(value:string){
 const n=value.trim().toUpperCase().replace(/^RNC\s*[-.:#]?\s*(?=\d)/,'');
 const match=n.match(/^(\d+)(?:\s*[-/]\s*(\d{2}|\d{4}))?$/);
 return match?{key:match[1].replace(/^0+(?=\d)/,''),year:match[2]?.length===2?'20'+match[2]:match[2]}:{key:n,year:''};
}
export function indexRecords(records:RecordInfo[]){
 const index=new Map<string,{record:RecordInfo;year:string;company:string}[]>();
 for(const record of records){
  if(record.kind!=='rnc')continue;
  const c=JSON.parse(record.data).common;
  const {key,year}=identity(c.externalNumber||record.number);
  const list=index.get(key)||[];
  list.push({record,year:year||importDate(record.date).slice(0,4),company:norm(c.importOrganization||c.clientOther||c.client||'')});
  index.set(key,list);
 }
 return index;
}
export function resolve(index:ReturnType<typeof indexRecords>,entry:Entry){
 const {row,year}=entry;
 const number=identity(row.number);
 if(!number.key)return {error:'Sem número'};
 const years=[number.year,year,importDate(row.date).slice(0,4)].filter(Boolean);
 if(new Set(years).size>1||year&&!/^\d{4}$/.test(year))return {error:'Ano divergente ou inválido'};
 const matches=(index.get(number.key)||[]).filter(m=>(!years.length||m.year===years[0])&&(!row.organization||m.company===norm(row.organization)));
 if(matches.length!==1)return {error:matches.length?'Número ambíguo':'Não encontrada neste contrato, empresa ou ano'};
 return {record:matches[0].record};
}
export function mergeMap(data:FormData,row:RncImportRow){
 for(const key of ['date','deadline','closingDate'] as const){
  if(!row[key])continue;
  const date=importDate(row[key]);if(!date)throw Error('Data inválida');
  row[key]=date;
 }
 const next=structuredClone(data);
 for(const [k,value] of Object.entries({date:row.date,inspector:row.inspector,equipment:row.equipment,service:row.title})){
  if(value)next.common[k]=value;
 }
 if(row.equipment&&next.common.importFile)next.common.area=row.equipment;
 const fields=importedRncGroups(row);
 for(const [group,items] of Object.entries(fields)){
  for(const [key,value] of Object.entries(items[0])){
   if(!value)continue;
   next.groups[group]??=[];next.groups[group][0]??={};
   next.groups[group][0][key]=value;
  }
 }
 if(row.status){
  next.result=importStatus(row.status)||row.status;
  if(next.result!==data.result||assessRnc(next).result!==next.result||next.common.beforeAutoClose){
   next.common.manualRncStatus='1';
   delete next.common.beforeAutoClose;
  }
 }else if(row.closingAnalysis){
  delete next.common.manualRncStatus;
  return assessRnc(next);
 }
 return next;
}
