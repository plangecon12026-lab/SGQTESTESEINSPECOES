export type Instrument = {id:string;tag:string;name:string;model:string;serial:string;certificate:string;calibrated_on:string;valid_until:string;active:number;notes:string;updated_at:string};
export function todayISO(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export function validDate(value:unknown):value is string{return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number(value.slice(0,4))>=2000&&Number(value.slice(0,4))<=2100&&!Number.isNaN(Date.parse(value))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
export function eligibleInstrument(row:Instrument,date:string){return row.active===1&&validDate(date)&&row.calibrated_on<=date&&row.valid_until>=date;}
export function instrumentSnapshot(row:Instrument){return {instrumentId:row.id,name:[row.name,row.model].filter(Boolean).join(' / '),serial:row.tag,certificate:row.certificate,validity:row.valid_until,calibratedOn:row.calibrated_on};}
export function instrumentStatus(row:Instrument,date=todayISO()){if(!row.active)return 'Inativo';if(row.calibrated_on>date)return 'Calibração futura';if(row.valid_until<date)return 'Vencido';const days=(Date.parse(row.valid_until+'T12:00:00Z')-Date.parse(date+'T12:00:00Z'))/86400000;return days<=30?'Vence em até 30 dias':'Calibrado';}
export function validateInstrument(value:unknown):string|null{
 if(!value||typeof value!=='object')return 'Cadastro inválido.';const v=value as Record<string,unknown>;
 for(const key of ['tag','name','certificate'])if(typeof v[key]!=='string'||!v[key].trim()||v[key].length>160)return 'Informe TAG, descrição e certificado (até 160 caracteres).';
 for(const key of ['model','serial','notes'])if(typeof v[key]!=='string'||v[key].length>(key==='notes'?1000:160))return 'Confira modelo, número de série e observações.';
 if(!validDate(v.calibrated_on)||!validDate(v.valid_until)||v.valid_until<v.calibrated_on)return 'Informe datas válidas; o vencimento não pode ser anterior à calibração.';
 if(v.active!==0&&v.active!==1)return 'Situação inválida.';return null;
}
