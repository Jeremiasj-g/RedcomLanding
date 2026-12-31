import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
let transpile;
try {
  const ts = require('typescript');
  transpile = source => ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
} catch {
  const {stripTypeScriptTypes} = await import('node:module');
  transpile = source => stripTypeScriptTypes(source);
}
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const helperUrl = moduleUrl(transpile(read('lib/vendo/activeDevices.ts')));
const {activeVendoDevices,assignedVendoBranches} = await import(helperUrl);

const movement = (id, branch, overrides={}) => ({
  id:String(id),branch_code:branch,branch_name:branch,first_name:'Ana',last_name:'Pérez',
  imei:'device-'+id,vendor_email:'ana@example.invalid',phone:'123456789',movement_type:'alta',
  status:'accepted',deletion_requested_at:null,created_at:'2026-12-'+String(id).padStart(2,'0')+'T12:00:00Z', ...overrides
});
const rows = [
  movement(1,'chaco',{imei:'closed'}),
  movement(2,'chaco',{imei:'closed',movement_type:'baja'}),
  movement(3,'corrientes'),
  movement(4,'misiones'),
  movement(5,'chaco',{imei:'rejected-baja'}),
  movement(6,'chaco',{imei:'rejected-baja',movement_type:'baja',status:'rejected'}),
  movement(7,'chaco',{imei:'pending-deletion',deletion_requested_at:'2026-12-08'}),
  movement(8,'corrientes',{imei:'reopened'}),
  movement(9,'corrientes',{imei:'reopened',movement_type:'baja'}),
  movement(10,'corrientes',{imei:'reopened'}),
  movement(11,'chaco',{imei:'',phone:'123 456 789'}),
  movement(12,'chaco',{imei:'',phone:'123456789',movement_type:'baja'}),
  movement(13,'chaco',{status:'rejected'}),
  movement(14,'chaco',{status:'pending'}),
];
assert.deepEqual(assignedVendoBranches([' CHACO ', 'chaco', 'CORRIENTES', null]), ['chaco','corrientes']);
const visible=activeVendoDevices(rows,['chaco','corrientes']);
assert.deepEqual(visible.map(row=>row.id),['14','10','5','3']);
assert.deepEqual(activeVendoDevices(rows,['misiones']).map(row=>row.id),['4']);
assert.deepEqual(activeVendoDevices(rows,[]),[]);
assert.equal('status' in visible[0],false);
assert.equal('requested_by' in visible[0],false);

// Execute actual endpoint with test doubles; no network or production records.
class Response {
  constructor(body,options={}){this.body=body;this.status=options.status??200;this.headers=options.headers;}
  static json(body,options){return new Response(body,options);}
}
let assigned=[{branch:'chaco'},{branch:'corrientes'}], authorized=true, moduleAllowed=true, assignmentsError=false, inserted=null, queried=[];
const admin = {from(table){
  const q={filters:{},select(){return q},eq(col,val){q.filters[col]=val;return q},in(col,val){q.filters[col]=val;queried.push(val);return q},neq(){return q},is(){return q},order(){return q},range(){return Promise.resolve({data:rows.filter(row=>q.filters.branch_code.includes(row.branch_code)),error:null})},single(){return Promise.resolve({data:table==='vendo_requests'?{id:'new-request',...inserted}:{id:'user',role:'supervisor',is_active:true},error:null})},maybeSingle(){return Promise.resolve({data:{code:q.filters.code,name:q.filters.code},error:null})},insert(value){inserted=value;return q},update(){return q},then(resolve){return Promise.resolve({data:assigned,error:assignmentsError?new Error('unavailable'):null}).then(resolve)}};
  return q;
}};
const createClient=(_url,key)=>key==='service'?admin:{auth:{getUser:async()=>({data:{user:authorized?{id:'user'}:null},error:null})},rpc:async()=>({data:moduleAllowed,error:null})};
const schema={trim(){return this},min(){return this},max(){return this},default(){return this},email(){return this},uuid(){return this},nullable(){return this},optional(){return this},refine(){return this},safeParse(value){return {success:true,data:value}}};
const z=new Proxy({}, {get(){return ()=>schema}});
const code=transpile(read('app/api/vendo/requests/route.ts')).replace(/^import .*?;\s*$/gm,'').replace(/\bexport\s+(?=(?:async\s+)?(?:const|function)\b)/g,'');
const funcs=new Function('NextResponse','createClient','z','VENDO_DELETION_REASON_CODES','activeVendoDevices','assignedVendoBranches','normalizeVendoBranch','getWeb3FormsAccessKey',code+'\nreturn {GET,POST};')(Response,createClient,z,[],activeVendoDevices,assignedVendoBranches,value=>String(value??'').trim().toLowerCase(),()=>null);
Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'});
const req={headers:{get:()=> 'Bearer test'},json:async()=>({branchCode:'misiones'})};
assert.deepEqual((await funcs.GET(req)).body.devices.map(row=>row.id),['14','10','5','3']);
assert.deepEqual(queried,[['chaco','corrientes']]);
assert.equal((await funcs.POST(req)).status,403);
assert.equal(inserted,null);
const allowedReq={...req,json:async()=>({branchCode:' CHACO ',firstName:'Ana',lastName:'Pérez',movementType:'baja',imei:'closed',phone:'123456789',vendorEmail:'ana@example.invalid',reason:''})};
assert.equal((await funcs.POST(allowedReq)).status,201);
assert.equal(inserted.branch_code,'chaco');
assert.equal(inserted.requested_by,'user');
moduleAllowed=false;
assert.equal((await funcs.GET(req)).status,403);
assert.equal((await funcs.POST(req)).status,403);
moduleAllowed=true;
assigned=[];
assert.deepEqual((await funcs.GET(req)).body.devices,[]);
assert.equal(queried.length,1);
assignmentsError=true;
assert.equal((await funcs.GET(req)).status,500);
assert.equal((await funcs.POST(req)).status,500);
authorized=false;
assert.equal((await funcs.GET(req)).status,401);
console.log('VENDO: branch authorization, active devices, no cross-branch disclosure, fail-closed API OK');
