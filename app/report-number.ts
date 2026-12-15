import {parseManualSequence} from './manual-sequence';
export function reportSequence(number:string){return String(Number(number.split('-').at(-2)));}
export function previewReportNumber(number:string,sequence:unknown){
 try{const parsed=parseManualSequence(sequence);if(parsed===null)return number;const parts=number.split('-');parts[parts.length-2]=String(parsed).padStart(3,'0');return parts.join('-');}catch{return number;}
}
