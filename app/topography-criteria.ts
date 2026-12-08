import type { FormData } from './sgq-model';
export const topographyCriteria = [
 {key:'alignment',label:'Alinhamento do tambor em relação ao eixo da correia',limit:3,unit:'mm',display:'±3 mm'},
 {key:'level',label:'Nivelamento do tambor',limit:0.8,unit:'mm',display:'±0,8 mm'},
 {key:'square',label:'Esquadrejamento do tambor',limit:0.8,unit:'mm',display:'±0,8 mm'},
 {key:'torsion',label:'Torção máxima do mancal',limit:0.3,unit:'°',display:'0,3°'},
 {key:'baseDifference',label:'Desnível máximo entre bases',limit:2,unit:'mm',display:'< 2,0 mm'},
 {key:'flatness',label:'Planicidade da superfície usinada do console / sobrebase',limit:0.4,unit:'mm',display:'0,40 mm'},
] as const;
export const topoNumber=(v:string|undefined):number|null=>v?.trim()&&/^[-+]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(v.trim())?Number(v.replace(',','.')):null;
export function withinTopographyLimit(value:number,limit:number,strict=false){const magnitude=Number(Math.abs(value).toFixed(10));return strict?magnitude<limit:magnitude<=limit;}
export function topographyChecks(d:FormData){
 const a=d.groups.alignment?.[0]||{};
 const checks:{label:string;value:number|null;limit:number;unit:string;display:string;ok:boolean|null}[]=[];
 const add=(label:string,value:number|null,index:number)=>{const c=topographyCriteria[index];checks.push({label,value,limit:c.limit,unit:c.unit,display:c.display,ok:value===null?null:withinTopographyLimit(value,c.limit,c.key==='baseDifference')});};
 add('Deslocamento / alinhamento',topoNumber(a.displacement),0);
 if(a.alignment?.trim())add('Alinhamento informado',topoNumber(a.alignment),0);
 // Paired readings share the same datum; compare their difference, not their absolute coordinates.
 const difference=(x:string,y:string)=>{const l=topoNumber(a[x]),r=topoNumber(a[y]);return l===null||r===null?null:l-r;};
 add('Nivelamento (N1 − N2)',difference('level1','level2'),1);
 add('Esquadrejamento (ESQ 01 − ESQ 02)',difference('square1','square2'),2);
 if(a.level?.trim())add('Nivelamento central informado',topoNumber(a.level),1);
 if(a.square?.trim())add('Esquadrejamento central informado',topoNumber(a.square),2);
 add('Torção angular do mancal esquerdo',topoNumber(a.torsionAngleLeft),3);
 add('Torção angular do mancal direito',topoNumber(a.torsionAngleRight),3);
 add('Desnível entre bases',topoNumber(a.baseDifference),4);
 for(const group of ['before','after'])for(const side of ['left','right']){const rows=d.groups[group]||[],values=rows.map(r=>topoNumber(r[side]));add(`Planicidade ${group==='before'?'inicial':'final'} ${side==='left'?'E':'D'}`,values.length===4&&values.every(v=>v!==null)?Math.max(...values as number[])-Math.min(...values as number[]):null,5);}
 return checks;
}
export const topographyStatus=(ok:boolean|null)=>ok===null?'Pendente de medição':ok?'Dentro da tolerância':'Fora da tolerância';
