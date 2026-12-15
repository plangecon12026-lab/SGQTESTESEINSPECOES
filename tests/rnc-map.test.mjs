import test from 'node:test';
import assert from 'node:assert/strict';
import {columns,headerOf,mapEntries,indexRecords,resolve} from '../app/rnc-map.ts';
import {readExcel} from '../app/rnc-import-reader.ts';
import * as XLSX from 'xlsx';
for(const bookType of ['xlsx','xls'])test('map '+bookType+' detects headers and avoids ambiguous matches',async()=>{
 const book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Controle'],[],['Nº da RNC','Status','Prazo','Empresa'],['001/2026','Aberta','15/12/2026','Alpha']]),'Controle');
 const [{rows}]=await readExcel(XLSX.write(book,{type:'array',bookType}));
 const h=headerOf(rows);assert.equal(h,2);
 const [entry]=mapEntries(rows,h,columns(rows[h]));
 assert.equal(entry.row.deadline,'15/12/2026');
 const index=indexRecords(['Alpha','Beta'].map(company=>({id:company,kind:'rnc',date:'2026-01-01',number:'RNC-001-26',data:JSON.stringify({common:{importOrganization:company}})})));
 assert.equal(resolve(index,entry).record.id,'Alpha');
 entry.row.organization='';assert.equal(resolve(index,entry).error,'Número ambíguo');
});

test('specific RNC column takes priority over line index',()=>assert.deepEqual(columns(['Nº','RNC','Situação']),['','number','status']));
