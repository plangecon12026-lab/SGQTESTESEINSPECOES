import type {FormData} from './sgq-model';

// Only the closing assessment is evidence. Dates and signatures alone are insufficient.
export function confirmsClosure(analysis='',notes=''){
 const text=[analysis,notes].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/\bsem (?:quaisquer |nenhuma |mais )?(?:pendencias?|ressalvas?)\b/g,'')
  .replace(/\bnao[- ]conformidades?\b/g,'nc').replace(/\s+/g,' ').trim();
 if(!text||/[?]/.test(text))return false;
 if(/\b(nao|nunca|jamais|pendente[s]?|pendencias?|aguard\w*|parcia\w*|reab\w*|previst\w*|previsao|falta\w*|resta\w*|incomplet\w*|ineficaz\w*|inefetiv\w*|reprovad\w*|condicionad\w*|caso|se|desde que|apos a futura|somente apos|a verificar|em (?:aberto|andamento|execucao|tratamento|correcao|analise)|sera[o]?|seria[m]?|deve\w*|podera\w*|pode[m]?|para ser|a ser|quando|ate que|sem evidencia\w*)\b/.test(text))return false;
 if(/\b(?:rnc|nc|acao) (?:permanece |continua |esta )?aberta\b/.test(text))return false;
 if(/\b(?:acoes|acao|correcao|medidas?) (?:corretivas? )?(?:implementadas?|executadas?|realizadas?|aplicadas?) (?:e |com )?(?:eficaz(?:es)?|eficacia (?:verificada|confirmada|comprovada))\b/.test(text))return true;
 return /(?:^|[.;:]\s*)(?:foi |foram |considera-se |considerad[ao] )?(?:encerrad[ao]s?|fechad[ao]s?|concluid[ao]s?|finalizad[ao]s?|resolvid[ao]s?|sanad[ao]s?)\b/.test(text)
  || /\b(?:rncs?|ncs?|acoes|acao|correcao|correcoes|tratativa|desvio|problema|plano de acao)(?: corretivas?| propostas?| necessarias?| n[º°]? ?[\d/-]+| [\d/-]+)?[,: -]+(?:(?:foi|foram|esta|estao|considerada|considerado|devidamente|totalmente|integralmente|ja|com sucesso) ){0,4}(?:encerrad[ao]s?|fechad[ao]s?|concluid[ao]s?|finalizad[ao]s?|resolvid[ao]s?|sanad[ao]s?|solucionad[ao]s?)\b/.test(text)
  || /\b(?:encerramos|fechamos|concluimos|encerramento (?:confirmado|efetuado|realizado|aprovado) d[ao]) (?:a |esta |o )?(?:rnc|nc|acao|plano de acao)\b/.test(text);
}

export function assessRnc(data:FormData):FormData{
 const closing=data.groups?.closing?.[0];
 if(!closing||data.common.manualRncStatus==='1')return data;
 const previous=data.common.beforeAutoClose;
 if(confirmsClosure(closing.analysis,closing.analysisNotes)){
  if(data.result==='Encerrada')return data;
  return {...data,result:'Encerrada',common:{...data.common,beforeAutoClose:data.result||'Aberta'}};
 }
 if(previous){
  const common={...data.common};
  delete common.beforeAutoClose;
  return {...data,common,result:previous};
 }
 return data;
}
