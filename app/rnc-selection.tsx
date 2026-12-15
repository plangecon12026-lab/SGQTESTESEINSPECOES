'use client';
import {splitSelections,rncOptions,processValues,originValues} from './rnc-options';
export default function RncSelection({value='',options,onChange,disabled=false}:{value:string;options:string[];onChange:(v:string)=>void;disabled?:boolean}){
 const process=options===rncOptions.process;const origin=options===rncOptions.origin;const selected=origin?originValues(value):process?processValues(value):splitSelections(value);const all=[...options,...selected.filter(x=>!options.includes(x))];
 return <details className="rnc-selection"><summary>{selected.length?selected.join('; '):origin?'Não informada':process?'Não informado':'Selecionar opções'}</summary><div role="group" aria-label="Opções da máscara">{all.map(option=><label key={option}><input type="checkbox" disabled={disabled} checked={selected.includes(option)} onChange={e=>onChange((e.target.checked?[...selected,option]:selected.filter(x=>x!==option)).join('; '))}/>{option}</label>)}</div></details>;
}
