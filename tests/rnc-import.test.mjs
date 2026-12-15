import test from 'node:test';import assert from 'node:assert/strict';import JSZip from 'jszip';
import {blankRnc,importDate,importIdentity,validateImport} from '../app/rnc-import-model.ts';
import {readXlsx,recognizeForm,mapTable,recognizeText} from '../app/rnc-import-reader.ts';
test('xlsx merged form reads shared and inline strings, retains full description and does not invent closing',async()=>{
 const z=new JSZip();z.file('xl/workbook.xml','<workbook><sheets><sheet name="Folha" r:id="rId1"/></sheets></workbook>');z.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
 const cells={T3:'RNC - RELATÓRIO',AR6:'4',Y6:'25/05/2025',F6:'Inspetor',B19:'DESCRIÇÃO DA NÃO CONFORMIDADE: Parafuso inadequado & peça',B26:'LOCAL : CT-01',AC52:'Gestor',AX52:'2025-05-26'};
 z.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><c r="A1" s="1"/>'+Object.entries(cells).map(([ref,s])=>`<c r="${ref}" t="inlineStr"><is><t>${s.replaceAll('&','&amp;')}</t></is></c>`).join('')+'</sheetData></worksheet>');const [s]=await readXlsx(await z.generateAsync({type:'arraybuffer'}));const r=recognizeForm(s);assert.equal(r.number,'4');assert.equal(r.date,'2025-05-25');assert.match(r.description,/& peça/);assert.equal(r.status,'');assert.equal(r.closingDate,'2025-05-26');
});
test('arbitrary table mapping and date validation',()=>{const r=mapTable([['id','texto','dia','status'],['NC-1','Defeito','31/12/2025','closed']],0,{number:'0',description:'1',date:'2',status:'3'})[0];assert.equal(r.date,'2025-12-31');assert.equal(r.status,'Encerrada');assert.equal(importDate('31/02/2025'),'');assert.equal(importDate('2025-99-20'),'');assert.deepEqual(validateImport(r),[]);});
test('PDF labels and company-scoped identity',()=>{const r=recognizeText('Número: NC-9\nData: 01/12/2026\nDescrição: Falha na união\nStatus: aberto');assert.equal(r.number,'NC-9');assert.equal(r.status,'Aberta');assert.notEqual(importIdentity({...r,organization:'A'}),importIdentity({...r,organization:'B'}));});
test('reads checked Excel form controls, multiple selections, other details and closing',async()=>{
 const z=new JSZip();z.file('xl/workbook.xml','<workbook><sheet name="RNC" r:id="s1"/></workbook>');z.file('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="s1" Target="worksheets/sheet1.xml"/></Relationships>');z.file('xl/worksheets/_rels/sheet1.xml.rels','<Relationships><Relationship Id="v1" Type="vmlDrawing" Target="../drawings/vmlDrawing1.vml"/></Relationships>');
 const cells={T3:'RNC - RELATÓRIO',B8:'Causador:',B11:'Processo envolvido',B14:'Origem',B19:'Descrição preenchida',L9:'Produção',B32:'Ação de correção',D37:'Comentários preservados',B43:'ANÁLISE E FECHAMENTO DO RNC',B45:'Verificação concluída em campo.',B51:'Necessidade de abertura de DAC ?',AX52:'45803'};
 z.file('xl/worksheets/sheet1.xml','<worksheet>'+Object.entries(cells).map(([ref,v])=>`<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')+'</worksheet>');
 const controls=[[7,'Solda',false],[8,'Outros:',true],[10,'Planejamento',true],[10,'Produção',true],[13,'Cliente',true],[31,'Retrabalho',true],[50,'Sim',false],[51,'Não',true]];
 z.file('xl/drawings/vmlDrawing1.vml','<xml>'+controls.map(([row,label,checked])=>`<v:shape><v:textbox><div>${label}</div></v:textbox><x:ClientData ObjectType="Checkbox"><x:Anchor>7,0,${row},0,11,0,${row},30</x:Anchor>${checked?'<x:Checked>1</x:Checked>':''}</x:ClientData></v:shape>`).join('')+'</xml>');
 const [sheet]=await readXlsx(await z.generateAsync({type:'arraybuffer'}));const r=recognizeForm(sheet);assert.equal(r.responsible,'Outros');assert.equal(r.responsibleOther,'Produção');assert.equal(r.process,'Planejamento; Produção');assert.equal(r.origin,'Cliente');assert.equal(r.correction,'Retrabalho');assert.equal(r.dac,'Não');assert.equal(r.closingAnalysis,'Verificação concluída em campo.');assert.equal(r.closingDate,'2025-05-26');assert.equal(r.status,'');
});
test('shifted mask and wrapped headings preserve correction and closing prose separately',()=>{
 const comment='Emitir um plano de ação com declaração de ação corretiva e Diagrama de Ishikawa.';
 const closing='Encerrada mediante implementação e acompanhamento do plano de ação corretiva (DAC 01/2026).';
 const r=recognizeForm({name:'RNC',rows:[],cells:{T3:'RNC - RELATÓRIO DE NÃO CONFORMIDADE',B36:'COMENTÁRIOS SOBRE A AÇÃO DE CORREÇÃO',D37:comment,B48:'ANÁLISE E\nFECHAMENTO DO RNC',B49:closing,B58:'Necessidade\nde abertura de\nDAC ?',W59:'Responsável:',AC59:'Glesio Oliveira',AU59:'Data:',AX59:'15/01/2026',BH50:'Gestor'},checks:[{row:58,label:'Sim',checked:true}]});
 assert.equal(r.comments,comment);assert.equal(r.closingAnalysis,closing);assert.equal(r.dac,'Sim');assert.equal(r.closingOwner,'Glesio Oliveira');assert.equal(r.closingDate,'2026-01-15');assert.ok(!r.correction.includes(comment));
});
test('closing prose is a text field, never generated selectable options',async()=>{const {kinds}=await import('../app/sgq-model.ts');const {rncOptions}=await import('../app/rnc-options.ts');const field=kinds.find(k=>k.id==='rnc').groups.find(g=>g.key==='closing').fields.find(f=>f.key==='analysis');assert.equal(field.type,'textarea');assert.equal(field.options,undefined);assert.equal(rncOptions.closingAnalysis,undefined);});
test('organization label in mask is recognized without guessing another company',()=>{
 const cells={T3:'RNC - RELATÓRIO',B2:'Empresa:',G2:'Empresa de Teste',B19:'Descrição'};assert.equal(recognizeForm({name:'RNC',rows:[],cells}).organization,'Empresa de Teste');assert.equal(recognizeForm({name:'RNC',rows:[],cells:{T3:'RNC - RELATÓRIO',B19:'Sem empresa'}}).organization,'');
});

test('PDF uses only checked processes and stops before origin or description',()=>{
 const r=recognizeText('Processo\nenvolvido ☐ Compras ☑ Planejamento [x] Produção ☐ Comercial\nOrigem: ☒ Outros\nDescrição: Durante a inspeção de qualidade, foram identificadas falhas.');
 assert.equal(r.process,'Planejamento; Produção');
 assert.equal(recognizeText('Processo envolvido: Produção\nDescrição: ☒ Compras').process,'');
 assert.equal(recognizeText('Processo\nenvolvido R e s p o n s á v e l pelo RNC Durante a conferência do material...').process,'');
});
test('legacy process chart drops prose and counts distinct selected options only',async()=>{
 const {processLabels,cleanOccurrence}=await import('../app/rnc-options.ts');
 const row={process:'envolvido Durante a inspeção de controle de qualidade na Produção',description:'Texto original'};
 cleanOccurrence({groups:{occurrence:[row]}});
 assert.deepEqual(processLabels(row.process),['Não informado']);
 assert.equal(row.description,'Texto original');
 assert.deepEqual(processLabels('Produção; texto longo com Compras; Planejamento; Produção'),['Produção','Planejamento']);
 assert.deepEqual(processLabels('Outros'),['Outros']);
});
test('origin excludes supplier instructions and counts checked labels once',async()=>{
 const {originLabels,cleanOccurrence}=await import('../app/rnc-options.ts');
 const prose='Notificação formal ao fornecedor sobre a ocorrência; Solicita-se retorno formal com plano de ação em até [ 5 dias úteis] a partir do recebimento desta RNC.';
 assert.deepEqual(originLabels(prose),['Não informada']);
 assert.equal(recognizeText('Origem: Cliente\n'+prose).origin,'');
 assert.equal(recognizeText('Origem da identificação: ☑ Montagem ☐ Cliente [x] Solda\nDescrição: ☑ Outros').origin,'Montagem; Solda');
 const data={groups:{occurrence:[{origin:'Cliente; Cliente; '+prose+'; Preparação',description:prose}]}};
 const row=cleanOccurrence(data).groups.occurrence[0];
 assert.deepEqual(originLabels(row.origin),['Cliente','Preparação']);
 assert.equal(row.description,prose);
 assert.equal(mapTable([['Origem'],[prose]],0,{origin:'0'})[0].origin,'');
});
