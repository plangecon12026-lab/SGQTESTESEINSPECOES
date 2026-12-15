export const rncOptions:Record<string,string[]>={
 responsible:['Solda','Pintura','Engenharia','Fornecedor','Cliente','Caldeiraria','Usinagem','Planejamento','Qualidade','R.H','Outros'],
 process:['Comercial','Compras','Planejamento','Recebimento','Produção','Inspeção Final','Segurança','Meio Ambiente','5s','R.H','Outros'],
 origin:['Preparação','Pintura','Orçamento','Usinagem','Almoxarifado','Solda','Montagem','Cliente','Expedição','R.H','Outros'],
 correction:['Refugo','Retrabalho','Aceitar sob concessão','Comunicar ao fornecedor','Ver e agir','Limpeza','Manutenção','Solicitação de compra','Outra'],
 dac:['A avaliar','Sim','Não']
};
export const splitSelections=(s:string)=>s?s.split(/\s*;\s*/).filter(Boolean):[];

// Processo and Origem are closed sets. Never infer a department from surrounding prose.
const optionKey=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
const processNames=new Map(rncOptions.process.map(label=>[optionKey(label),label]));
const originNames=new Map(rncOptions.origin.map(label=>[optionKey(label),label]));
export const processValues=(value:unknown,checkedOnly=false)=>checkedValues(processNames,value,checkedOnly);
export const originValues=(value:unknown,checkedOnly=false)=>checkedValues(originNames,value,checkedOnly);
export const originText=(value:unknown)=>originValues(value).join('; ');
export function originLabels(value:unknown){
 const names=originValues(value);
 return names.length?names:['Não informada'];
}
function checkedValues(options:Map<string,string>,value:unknown,checkedOnly:boolean):string[]{
 if(typeof value!=='string')return [];
 const candidates=checkedOnly||/[☐☒☑✓✔□]|\[[ xX]*\]/.test(value)
  ?Array.from(value.matchAll(/(☒|☑|✓|✔|\[\s*[xX]\s*\])[ \t]*([^☐☒☑✓✔□\[\]\n;]+)/g),m=>m[2])
  :value.split(';');
 const selected=new Set<string>();
 for(const item of candidates){
  const name=options.get(optionKey(item.trim().replace(/:$/,'')));
  if(name)selected.add(name);
 }
 return [...selected];
}
export const processText=(value:unknown)=>processValues(value).join('; ');
export function processLabels(value:unknown){
 const names=processValues(value);
 return names.length?names:['Não informado'];
}
export function cleanOccurrence<T extends {groups?:Record<string,Record<string,string>[]>}>(data:T):T{
 for(const row of data.groups?.occurrence||[]){
  row.origin=originText(row.origin);
  row.process=processText(row.process);
  if(!splitSelections(row.process).includes('Outros'))row.processOther='';
 }
 return data;
}
