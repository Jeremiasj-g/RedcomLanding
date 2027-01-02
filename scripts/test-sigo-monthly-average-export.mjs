import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import ts from 'typescript';

function moduleUrl(path,imports={}){
  let code=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  for(const [name,url] of Object.entries(imports))code=code.replaceAll(name,url);
  return 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
}
const {calculateSigoMonthlyAverages,effectiveSigoUnvisited}=await import(moduleUrl('lib/sigoMonthlyAverages.ts'));
const {createSigoAverageWorkbook,formatExcludedDays}=await import(moduleUrl('lib/exportSigoMonthlyAverages.ts',{'@/lib/xlsxWriter':moduleUrl('lib/xlsxWriter.ts')}));
const team={branch:'CASA CENTRAL',force:'ESQUEMA 1'};
const person={id:7,name:'Ana Pérez',role:'VENDEDOR',superior:'Juan Gómez',...team};
const personnel=[person,{...person,id:9,name:'Sin datos'},{...person,id:8,name:'Juan Gómez',role:'SUPERVISOR'},{...person,branch:'SUCURSAL RESISTENCIA',force:'OTRA'}];
const row=(day,overrides={})=>({visit_date:'2026-12-'+String(day).padStart(2,'0'),seller_id:7,seller_name:'ANA PEREZ',branch:team.branch,sales_force:team.force,first_visit:'08:00:00',last_visit:'14:00:00',corrected_start:null,corrected_end:null,reason:null,unvisited_clients:2,...overrides});
const rows=[row(1),row(2,{corrected_end:'12:00:00'}),row(25,{reason:'Feriado'}),row(14,{reason:'Vacaciones'}),row(14,{reason:'Vacaciones'}),row(16,{reason:'Licencia'}),row(5,{last_visit:null}),row(9,{visit_date:'2026-11-09',reason:'Feriado'}),row(10,{branch:'SUCURSAL RESISTENCIA',sales_force:'OTRA'}),row(11,{sales_force:'OTRA',reason:'Feriado'})];
const result=calculateSigoMonthlyAverages(rows,personnel,'2026-12',team);
assert.deepEqual(result,[{id:7,seller:'Ana Pérez',supervisor:'Juan Gómez',days:2,seconds:36000,daysToConsider:3,excludedDays:[14,16,25],unvisited:14}]);
const other=calculateSigoMonthlyAverages(rows,personnel,'2026-12',{branch:'SUCURSAL RESISTENCIA',force:'all'});
assert.equal(other.length,1);
assert.equal(other[0].daysToConsider,0);
assert.equal(other[0].unvisited,2);
// A daily PDV consideration is independent of the schedule reason and time.
const original=row(24,{unvisited_clients:17});
const considered={...original,pdv_considered:true};
const normal=row(26,{unvisited_clients:3});
assert.equal(effectiveSigoUnvisited(considered),0);
assert.equal(considered.unvisited_clients,17);
assert.equal(effectiveSigoUnvisited({...considered,pdv_considered:false}),17);
const withConsideration=calculateSigoMonthlyAverages([considered,normal],personnel,'2026-12',team);
assert.equal(withConsideration[0].unvisited,3);
assert.equal(withConsideration[0].days,2);
assert.equal(withConsideration[0].daysToConsider,0);
assert.equal(calculateSigoMonthlyAverages([original,normal],personnel,'2026-12',team)[0].unvisited,20);
const noHours=calculateSigoMonthlyAverages([{...considered,first_visit:null,last_visit:null}],personnel,'2026-12',team);
assert.equal(noHours.length,1);
assert.equal(noHours[0].unvisited,0);
assert.equal(noHours[0].days,0);
assert.equal(formatExcludedDays(result[0].excludedDays),'No el 14, 16, 25');
assert.equal(formatExcludedDays([]),'');
const single=Buffer.from(await createSigoAverageWorkbook([{name:'Promedios SIGO',rows:result}]).arrayBuffer());
const general=Buffer.from(await createSigoAverageWorkbook([{name:'Corrientes Masivos',rows:result},{name:'Corrientes Refrigerados',rows:[]},{name:'Chaco',rows:other},{name:'Misiones',rows:[]},{name:'Oberá',rows:[]}]).arrayBuffer());
function unzipStored(buffer){
 const files=new Map();let offset=0;
 while(buffer.readUInt32LE(offset)===0x04034b50){
  assert.equal(buffer.readUInt16LE(offset+8),0);
  const size=buffer.readUInt32LE(offset+18),length=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28);
  const name=buffer.toString('utf8',offset+30,offset+30+length);
  const start=offset+30+length+extra;
  files.set(name,buffer.toString('utf8',start,start+size));offset=start+size;
 }
 return files;
}
for(const [file,sheetCount] of [[single,1],[general,5]]){
 const entries=unzipStored(file);
 const first=entries.get('xl/worksheets/sheet1.xml');
 assert.match(first,/r="F1"[^>]*>.*?Detalle de días/);
 assert.match(first,/r="F2"[^>]*>.*?No el 14, 16, 25/);
 assert.match(first,/r="G2"[^>]*><v>14<\/v>/);
 assert.match(first,/autoFilter ref="A1:G2"/);
 assert.equal([...entries.keys()].filter(key=>/worksheets\/sheet\d+\.xml$/.test(key)).length,sheetCount);
 assert.match(entries.get('xl/_rels/workbook.xml.rels'),new RegExp('Id="rId'+(sheetCount+1)+'"[^>]+styles.xml'));
}
const consideredFile=Buffer.from(await createSigoAverageWorkbook([{name:'Considerados',rows:withConsideration}]).arrayBuffer());
assert.match(unzipStored(consideredFile).get('xl/worksheets/sheet1.xml'),/r="G2"[^>]*><v>3<\/v>/);
assert.match(unzipStored(general).get('xl/worksheets/sheet2.xml'),/autoFilter ref="A1:G1"/);
assert.match(unzipStored(general).get('xl/workbook.xml'),/name="Oberá"/);
if(process.env.SIGO_TEST_OUTPUT){writeFileSync(process.env.SIGO_TEST_OUTPUT+'-single.xlsx',single);writeFileSync(process.env.SIGO_TEST_OUTPUT+'-general.xlsx',general);}
console.log('SIGO: cálculos, días excluidos, sucursales y estructura Excel OK');
