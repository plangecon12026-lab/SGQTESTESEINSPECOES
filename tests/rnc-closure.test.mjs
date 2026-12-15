import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmsClosure,assessRnc} from '../app/rnc-closure.ts';
test('confirms completed action in Portuguese without assuming future or partial closure',()=>{
 for(const text of ['RNC encerrada sem pendências.','A ação corretiva foi concluída.','Ações executadas e eficácia comprovada','Não conformidade sanada.','Encerrada mediante implementação e acompanhamento do plano de ação corretiva (DAC 01/2026).','RNC 001/2026 fechada'])assert.ok(confirmsClosure(text),text);
 for(const text of ['','Em análise','RNC não encerrada','RNC será encerrada','RNC encerrada parcialmente','Ação concluída, aguardando verificação','RNC encerrada e reaberta','RNC encerrada?','Ação concluída, RNC em aberto','Ação concluída se houver aprovação','Análise concluída','Encerramento previsto'])assert.equal(confirmsClosure(text),false,text);
 const d={common:{},result:'Em correção',groups:{closing:[{analysis:'Ação concluída'}]}};
 const closed=assessRnc(d);assert.equal(closed.result,'Encerrada');
 closed.groups.closing[0].analysisNotes='Verificação pendente';
 assert.equal(assessRnc(closed).result,'Em correção');
});
