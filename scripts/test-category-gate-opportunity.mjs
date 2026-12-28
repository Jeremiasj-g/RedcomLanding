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
