import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

// The category evaluator has type-only imports; transpile it for the Node test runner.
const {outputText}=ts.transpileModule(readFileSync(new URL('../lib/categoryReached.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020},
});
const {assessSellerCategory,getGateBlockedOpportunity}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const metric=(id,metricName,weightPercent)=>({id,metricName,weightPercent,sectionName:'KPIs',valueType:'percent',seniorValue:100,semiSeniorValue:90,juniorValue:80,improvementValue:0,sortOrder:id});
const metrics=[metric(1,'POP',75),metric(2,'Exhibición',25)];
const gates=[{id:1,label:'Horario de ruta',valueText:'5:20',sortOrder:1},{id:2,label:'Efectividad',valueText:'90%',sortOrder:2}];
const base={dailyBilling:null,efficiency:null,effectiveness:90,pop:100,exhibition:10,volume:null,coverage:null,routeHours:5+20/60};
const assess=(input={},consideration=null,tolerance=1,customScale=null,scale=metrics)=>assessSellerCategory({...base,...input},scale,gates,null,consideration,tolerance,customScale);
const opportunity=(...args)=>getGateBlockedOpportunity(assess(...args));

assert.equal(assess({routeHours:5}).label,'PLAN DE MEJORA');
assert.deepEqual(opportunity({routeHours:5}),{category:'SENIOR',failedGates:['route']});
assert.deepEqual(opportunity({effectiveness:85,pop:90}),{category:'SEMI SENIOR',failedGates:['effectiveness']});
assert.deepEqual(opportunity({routeHours:5,effectiveness:85,pop:80}),{category:'JUNIOR',failedGates:['route','effectiveness']});
assert.equal(opportunity({routeHours:5,pop:70}),null,'no level reaches 75');
assert.equal(opportunity(),null,'already qualifies');
assert.equal(opportunity({effectiveness:89}),null,'configured tolerance passes');
assert.deepEqual(opportunity({effectiveness:89},null,0),{category:'SENIOR',failedGates:['effectiveness']});
assert.equal(opportunity({routeHours:null,effectiveness:85}),null,'missing gate is pending');
assert.equal(opportunity({routeHours:5,effectiveness:null}),null,'missing effectiveness is pending');
assert.equal(opportunity({routeHours:5},null,1,null,[]),null,'no scale');
assert.equal(opportunity({routeHours:5},{gate_exemptions:{route:true}}),null,'monthly gate exemption honored');
assert.deepEqual(opportunity({routeHours:5,effectiveness:85},{gate_exemptions:{route:true}}),{category:'SENIOR',failedGates:['effectiveness']});
assert.deepEqual(opportunity({routeHours:5,pop:60},{metric_levels:{'1':'junior'}}),{category:'JUNIOR',failedGates:['route']});
assert.equal(opportunity({routeHours:5},null,1,{gate_rules:{'1':{mode:'exempt'}}}),null,'personal gate exemption honored');
assert.equal(opportunity({routeHours:5},null,1,{gate_rules:{'1':{mode:'custom',value:5}}}),null,'personal threshold honored');
assert.equal(opportunity({routeHours:5},null,1,{metric_rules:{'1':{weight:{mode:'custom',value:70}}}}),null,'personal weight honored');
console.log('Category gate opportunity: 16 assertions passed.');

// Verify that filtering uses the same verified opportunity object as the card.
const filterJs=ts.transpileModule(readFileSync(new URL('../utils/categoryCardFilters.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020},
}).outputText;
const {filterCategoryCards}=await import('data:text/javascript;base64,'+Buffer.from(filterJs).toString('base64'));
const card=(id,vendedor,Supervisor,categoriaKey,gateOpportunity)=>({person:{id},vendedor,Supervisor,categoriaKey,gateOpportunity});
const cards=[
 card(101,'Ana Pérez','Equipo A','PLAN_MEJORA',opportunity({routeHours:5})),
 card(102,'Bruno Díaz','Equipo B','PLAN_MEJORA',opportunity({effectiveness:85,pop:90})),
 card(103,'Carlos Ruiz','Equipo A','PLAN_MEJORA',opportunity({routeHours:5,pop:70})),
 card(104,'Diana Flores','Equipo A','SENIOR',opportunity()),
 card(105,'Elena Gómez','Equipo B','PLAN_MEJORA',opportunity({routeHours:null})),
];
const ids=(category,query='',supervisor='ALL',source=cards)=>filterCategoryCards(source,category,query,supervisor).map(item=>item.person.id);
assert.deepEqual(ids('POTENTIALS'),[101,102]);
assert.deepEqual(ids('POTENTIALS','ANA'),[101]);
assert.deepEqual(ids('POTENTIALS','102'),[102]);
assert.deepEqual(ids('POTENTIALS','','Equipo B'),[102]);
assert.deepEqual(ids('POTENTIALS','ANA','Equipo B'),[]);
assert.deepEqual(ids('POTENTIALS','Carlos'),[]);
assert.deepEqual(ids('POTENTIALS','','ALL',cards.map(item=>({...item,gateOpportunity:null}))),[]);
assert.deepEqual(ids('ALL'),[101,102,103,104,105]);
assert.deepEqual(ids('PLAN_MEJORA'),[101,102,103,105]);
assert.deepEqual(ids('SENIOR'),[104]);
console.log('Category card filtering: 10 assertions passed.');
