import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import {topographyChecks,withinTopographyLimit} from '../app/topography-criteria.ts';
// TS import resolution is handled by the bundled test entry.
import {generateTopographyExcel} from '../app/topography-excel.ts';
const fixture=()=>({common:{},groups:{setup:[{}],alignment:[{displacement:'-3',level1:'100,8',level2:'100',square1:'100',square2:'100,8',torsionAngleLeft:'0,3',torsionAngleRight:'-0,3',baseDifference:'1,99'}],before:Array.from({length:4},()=>({left:'5',right:'5'})),after:[{left:'5',right:'5'},{left:'5,4',right:'5,4'},{left:'5',right:'5'},{left:'5',right:'5'}],bearing:[],instruments:[]},notes:'',signatures:{},photos:[],result:''});
test('accepts exact signed boundaries and rejects excess / strict 2 mm',()=>{
 assert.ok(topographyChecks(fixture()).every(c=>c.ok===true));
 for(const [limit,outside] of [[3,3.01],[0.8,0.81],[0.3,0.31],[0.4,0.41]]){assert.equal(withinTopographyLimit(-limit,limit),true);assert.equal(withinTopographyLimit(-outside,limit),false);}
 assert.equal(withinTopographyLimit(2,2,true),false);
 const d=fixture();d.groups.alignment[0].displacement='3700';assert.equal(topographyChecks(d)[0].ok,false);
});
test('missing or malformed measurements remain pending, never accepted as zero',()=>{
 const d=fixture();d.groups.alignment=[{displacement:'',torsionAngleLeft:'bad'}];assert.equal(topographyChecks(d)[0].ok,null);assert.equal(topographyChecks(d).find(c=>c.label.includes('angular')).ok,null);
 d.groups.after.pop();assert.equal(topographyChecks(d).at(-1).ok,null);
});
test('Excel retains mask and includes corrected tolerance and supplementary criteria sheet',async()=>{
 const template=new Uint8Array(await fs.readFile('public/topography-template.xlsx'));
 const blob=await generateTopographyExcel(template,fixture(),'RTT-165-26',2);
 const zip=await JSZip.loadAsync(await blob.arrayBuffer());
 const mask=await zip.file('xl/worksheets/sheet1.xml').async('string');
 const criteria=await zip.file('xl/worksheets/sheet2.xml').async('string');
 assert.match(mask,/0,40 mm/);assert.doesNotMatch(mask,/Tolerância deslocamento C: 3700/);
 for(const value of ['±3 mm','±0,8 mm','0,3°','&lt; 2,0 mm','0,40 mm','RTT-165-26'])assert.ok(criteria.includes(value),value);
 assert.match(await zip.file('xl/workbook.xml').async('string'),/name="Tolerâncias"/);
 assert.doesNotMatch(await zip.file('xl/drawings/drawing1.xml').async('string'),/\{\{/);
});
