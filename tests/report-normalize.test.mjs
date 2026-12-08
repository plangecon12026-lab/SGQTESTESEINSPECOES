import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEngineeringReport} from '../app/report-normalize.ts';
const defaults={cabecalho:{revisao:'',manualSequence:'',emissor:''},identificacao:{data:'',areaInspecao:''},revisoes:[{id:'',revisao:'',data:''}],situacoes:[{id:'',numeroSe:'',gerouRetrabalho:'',descricaoRetrabalho:'',horasRetrabalho:'',fotos:[]}],objetivo:'',escopo:'',analiseTecnica:'',conclusao:''};
test('legacy drafts accept numeric zero revisions and missing new fields without trim failure',()=>{
 const d=normalizeEngineeringReport({...defaults,cabecalho:{revisao:0,emissor:'JF'},situacoes:[{id:'s',numeroSe:123}],revisoes:[{revisao:0}]},defaults);
 assert.equal(d.cabecalho.revisao.trim(),'0');assert.equal(d.cabecalho.manualSequence,'');
 assert.equal(d.situacoes[0].numeroSe,'123');assert.equal(d.situacoes[0].descricaoRetrabalho.trim(),'');assert.deepEqual(d.situacoes[0].fotos,[]);
 assert.equal(d.revisoes[0].revisao,'0');
});
test('preserves photo File bytes, identity and text while normalizing a draft',()=>{
 const file=new File(['photo bytes'],'photo.jpg',{type:'image/jpeg'});
 const d=normalizeEngineeringReport({...defaults,objetivo:'Texto original',situacoes:[{id:'s',fotos:[{id:'p',file,legenda:'Foto',preview:'blob:preview'}]}]},defaults);
 assert.equal(d.objetivo,'Texto original');assert.equal(d.situacoes[0].fotos[0].file,file);assert.equal(d.situacoes[0].fotos[0].preview,'blob:preview');
 assert.deepEqual(normalizeEngineeringReport(d,defaults),d);
});
