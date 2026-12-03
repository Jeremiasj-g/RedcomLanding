'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {CheckCircle2,Save,ShieldCheck,Trash2,History,Pencil} from 'lucide-react';
import CategoryMonthPicker from '@/components/category-panel/CategoryMonthPicker';
import {getActivePersonnelPeople,type CommercialPerson} from '@/lib/commercialPersonnelMaster';
import {fetchMonthlyConsiderations,saveMonthlyConsideration,hasMonthlyRecognition,fetchMonthlyConsiderationHistory,revokeMonthlyConsideration,type MonthlyConsiderationAudit,type MonthlyConsideration,type MonthlyLevel} from '@/lib/categoryMonthlyConsiderations';
import {fetchCategoryScaleConfig,type CategoryScaleMetric,type CategoryScaleGate,type CategoryScaleKey} from '@/lib/categoryScale';
import {RedcomSearchableSelect,RedcomSelect} from '@/components/ui/redcom-select';
import {errorMessage,notify} from '@/lib/notifications';
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogHeader,AlertDialogFooter,AlertDialogAction,AlertDialogCancel} from '@/components/ui/alert-dialog';

const branches=[
 {key:'corrientes_masivos',label:'Corrientes Masivos',name:'CASA CENTRAL',force:'ESQUEMA 1'},
 {key:'corrientes_refrigerados',label:'Corrientes Refrigerados',name:'CASA CENTRAL',force:'ESQUEMA REGRIGERADOS'},
 {key:'chaco',label:'Chaco',name:'SUCURSAL RESISTENCIA',force:'all'},
 {key:'misiones',label:'Misiones',name:'SUCURSAL POSADAS',force:'all'},
 {key:'obera',label:'Oberá',name:'SUCURSAL OBERA',force:'all'},
] as const;
type Choice={key:string;label:string;person:CommercialPerson};
const levels=[{value:'none',label:'Sin consideración'},{value:'junior',label:'Reconocer Junior'},{value:'semi',label:'Reconocer Semi Senior'},{value:'senior',label:'Reconocer Senior'}];
export default function CategoryMonthlyConsiderations({
 month,metrics,gates,scaleKey='general',onDirtyChange,onSaved,otherConfig,globalSelection
}:{month:string;metrics:CategoryScaleMetric[];gates:CategoryScaleGate[];scaleKey?:CategoryScaleKey;onDirtyChange?:(dirty:boolean)=>void;onSaved?:(month:string)=>void;otherConfig?:{metrics:CategoryScaleMetric[];gates:CategoryScaleGate[]};globalSelection?:{month:string;revision:number}}){
 const [selectedMonth,setSelectedMonth]=useState(()=>month||new Date().getFullYear()+'-'+String(new Date().getMonth()+1).padStart(2,'0'));
 const [otherScale,setOtherScale]=useState<{metrics:CategoryScaleMetric[];gates:CategoryScaleGate[]}|null>(null);
 const [scaleError,setScaleError]=useState('');
 useEffect(()=>{
  if(otherConfig){setOtherScale(otherConfig);setScaleError('');return;}
  let live=true;setOtherScale(null);setScaleError('');
  void fetchCategoryScaleConfig(scaleKey==='general'?'refrigerados':'general')
   .then(config=>{if(live)setOtherScale({metrics:config.metrics,gates:config.gates});})
   .catch(error=>{if(live)setScaleError(errorMessage(error,'No se pudo cargar la escala complementaria.'));});
  return()=>{live=false;};
 },[scaleKey,otherConfig]);
 const [people,setPeople]=useState<CommercialPerson[]>([]);
 const [records,setRecords]=useState<MonthlyConsideration[]>([]);
 const recordCache=useRef(new Map<string,MonthlyConsideration[]>());
 const peopleCache=useRef<CommercialPerson[]|null>(null);
 const auditCache=useRef(new Map<string,{rows:MonthlyConsiderationAudit[];total:number}>());
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [selected,setSelected]=useState('');
 const [selectedKeys,setSelectedKeys]=useState<string[]>([]);
 const [batchRetry,setBatchRetry]=useState(false);
 const [loadFailed,setLoadFailed]=useState(false);
 const [search,setSearch]=useState('');
 const [historyOpen,setHistoryOpen]=useState(false);
 const [historyMode,setHistoryMode]=useState<'active'|'audit'>('active');
 const [historyBranch,setHistoryBranch]=useState('all');
 const [historySeller,setHistorySeller]=useState('');
 const [historyPage,setHistoryPage]=useState(0);
 const [audit,setAudit]=useState<MonthlyConsiderationAudit[]>([]);
 const [auditTotal,setAuditTotal]=useState(0);
 const [auditLoading,setAuditLoading]=useState(false);
 const [auditError,setAuditError]=useState('');
 const [auditRefresh,setAuditRefresh]=useState(0);
 const [monthRefresh,setMonthRefresh]=useState(0);
 const [revoke,setRevoke]=useState<MonthlyConsideration|null>(null);
 const [revokeReason,setRevokeReason]=useState('');
 const [revoking,setRevoking]=useState(false);
 const [expandedAudit,setExpandedAudit]=useState<number|null>(null);
 const [metricLevels,setMetricLevels]=useState<Record<string,MonthlyLevel>>({});
 const [gateExemptions,setGateExemptions]=useState<Partial<Record<'route'|'effectiveness',boolean>>>({});
 const [reason,setReason]=useState('');
 const [baseline,setBaseline]=useState('');
 const [pendingChange,setPendingChange]=useState<{kind:'seller'|'month';value:string;keys?:string[]}|null>(null);
 // Reutilizar el formulario evita remontajes repetidos al alternar las dos escalas.
 useEffect(()=>{
  setSelected('');setSelectedKeys([]);setBatchRetry(false);setSearch('');setMetricLevels({});setGateExemptions({});
  setReason('');setBaseline('');setPendingChange(null);
 },[scaleKey]);
 const choices=useMemo(()=>people.flatMap(person=>{
  if(person.role!=='VENDEDOR')return [];
  const branch=branches.find(b=>b.name===person.branch&&(b.force==='all'||b.force===person.force));
  return branch?[{key:branch.key+':'+person.id,label:branch.label+' · '+person.id+' · '+person.name,person}]:[];
 }),[people]);
 const filtered=useMemo(()=>choices.filter(c=>c.label.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es'))),[choices,search]);
 const historySellerId=historySeller.trim()&&/^\d+$/.test(historySeller.trim())?Number(historySeller.trim()):undefined;
 const activeHistory=useMemo(()=>records.filter(r=>hasMonthlyRecognition(r)&&(historyBranch==='all'||r.branch_key===historyBranch)&&(historySellerId===undefined||r.seller_id===historySellerId)).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)),[records,historyBranch,historySellerId]);
 useEffect(()=>{setHistoryPage(0);setExpandedAudit(null);},[selectedMonth,historyBranch,historySeller,historyMode]);
 useEffect(()=>{
  if(!historyOpen||historyMode!=='audit')return;
  const key=JSON.stringify([selectedMonth,historyPage,historyBranch,historySellerId]);const cached=auditCache.current.get(key);
  if(cached){setAudit(cached.rows);setAuditTotal(cached.total);setAuditError('');setAuditLoading(false);return;}
  let live=true;setAuditLoading(true);setAuditError('');setAudit([]);
  void fetchMonthlyConsiderationHistory(selectedMonth,historyPage,{branch:historyBranch==='all'?undefined:historyBranch,sellerId:historySellerId}).then(result=>{if(live){auditCache.current.set(key,result);setAudit(result.rows);setAuditTotal(result.total);}}).catch(e=>{if(live)setAuditError(errorMessage(e,'No se pudo cargar el historial.'));}).finally(()=>{if(live)setAuditLoading(false);});
  return()=>{live=false;};
 },[historyOpen,historyMode,selectedMonth,historyPage,historyBranch,historySellerId,auditRefresh]);
 const record=records.find(r=>r.branch_key+':'+r.seller_id===selected);
 const serialize=(levels:Record<string,MonthlyLevel>,gates:Partial<Record<'route'|'effectiveness',boolean>>,note:string)=>
  JSON.stringify([Object.entries(levels).sort(([a],[b])=>a.localeCompare(b)),Boolean(gates.route),Boolean(gates.effectiveness),note]);
 const current=serialize(metricLevels,gateExemptions,reason);
 const batch=selectedKeys.length>1||batchRetry;
 const dirty=Boolean(selectedKeys.length&&current!==baseline);
 const appliedGlobal=useRef<number|null>(null);
 useEffect(()=>{if(!globalSelection?.month||appliedGlobal.current===globalSelection.revision||saving||revoking||dirty)return;appliedGlobal.current=globalSelection.revision;setSelectedMonth(globalSelection.month);},[globalSelection?.month,globalSelection?.revision,saving,revoking,dirty]);
 useEffect(()=>{onDirtyChange?.(dirty);return()=>onDirtyChange?.(false);},[dirty,onDirtyChange]);
 useEffect(()=>{if(!dirty)return;const unload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',unload);return()=>window.removeEventListener('beforeunload',unload);},[dirty]);
 useEffect(()=>{
  let live=true;setLoading(true);setLoadFailed(false);setRecords([]);setSelected('');setSelectedKeys([]);setBatchRetry(false);setSearch('');
  const cached=recordCache.current.get(selectedMonth);
  if(cached&&peopleCache.current){setPeople(peopleCache.current);setRecords(cached);setLoading(false);return;}
  void Promise.all([peopleCache.current?Promise.resolve(peopleCache.current):getActivePersonnelPeople(),cached?Promise.resolve(cached):fetchMonthlyConsiderations(selectedMonth)])
   .then(([persons,saved])=>{if(live){peopleCache.current=persons;recordCache.current.set(selectedMonth,saved);setPeople(persons);setRecords(saved);}})
   .catch(e=>{if(live){setLoadFailed(true);notify.error(errorMessage(e,'No se pudieron cargar las consideraciones mensuales.'));}})
   .finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[selectedMonth,monthRefresh]);
 function openSeller(key:string){
  setSelectedKeys(key?[key]:[]);
  const saved=records.find(r=>r.branch_key+':'+r.seller_id===key);
  const levels={...(saved?.metric_levels??{})},gates={...(saved?.gate_exemptions??{})};
  const note=saved?.reason??'';
  setSelected(key);setMetricLevels(levels);setGateExemptions(gates);setReason(note);
  setBaseline(serialize(levels,gates,note));
 }
 function openSelection(keys:string[]){
  setBatchRetry(false);
  if(keys.length<=1){openSeller(keys[0]??'');return;}
  setSelectedKeys(keys);setSelected(keys[0]);setMetricLevels({});setGateExemptions({});setReason('');
  setBaseline(serialize({}, {}, ''));
 }
 function selectSellers(keys:string[]){
  if(saving||revoking)return;
  if(dirty){setPendingChange({kind:'seller',value:keys[0]??'',keys});return;}
  openSelection(keys);
 }
 function requestMonth(next:string){
  if(next===selectedMonth||revoking)return;
  const now=new Date();
  const currentMonth=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  if(next>currentMonth){notify.warning('No se pueden registrar consideraciones para meses futuros.');return;}
  if(dirty){setPendingChange({kind:'month',value:next});return;}
  setSelectedMonth(next);
 }
 const selectedChoice=choices.find(c=>c.key===selected);
 const selectedScale:CategoryScaleKey=selected.startsWith('corrientes_refrigerados:')?'refrigerados':'general';
 const matchingScale=selectedScale===scaleKey;
 const selectedMetrics=matchingScale?metrics:(otherScale?.metrics??[]);
 const selectedGates=matchingScale?gates:(otherScale?.gates??[]);
 const mixedScales=batch&&selectedKeys.some(key=>key.startsWith('corrientes_refrigerados:')!==selected.startsWith('corrientes_refrigerados:'));
 const scaleReady=(matchingScale||Boolean(otherScale))&&(!mixedScales||Boolean(otherScale));

 const configured=Object.keys(metricLevels).length>0||Object.values(gateExemptions).some(Boolean);
 const validReason=reason.trim().length>=10&&reason.trim().length<=500;
 const canSave=Boolean(selectedChoice)&&scaleReady&&dirty&&!saving&&!revoking&&!loading&&!loadFailed&&validReason&&(configured||(!batch&&Boolean(record)));
 const saveHint=loadFailed?'No se pudieron cargar las consideraciones. Volvé a seleccionar el mes o recargá la página.':!scaleReady?'Cargando el cuadro correspondiente a la sucursal…':!dirty?'No hay cambios para guardar.':!configured&&(batch||!record)?'Seleccioná al menos un indicador o condición.':!validReason?'Escribí un motivo de al menos 10 caracteres.':'';
 async function save(){
  if(!selectedChoice||!canSave)return;
  setSaving(true);
  const successes:MonthlyConsideration[]=[];
  const failures:string[]=[];
  try{
   for(const key of selectedKeys){
    const [branchKey,sellerId]=key.split(':');
    const previous=records.find(r=>r.branch_key+':'+r.seller_id===key);
    try{
     const saved=await saveMonthlyConsideration({
      branchKey,month:selectedMonth,sellerId:Number(sellerId),
      metricLevels:batch?{...(previous?.metric_levels??{}),...metricLevels}:metricLevels,
      gateExemptions:batch?{...(previous?.gate_exemptions??{}),...Object.fromEntries(Object.entries(gateExemptions).filter(([,enabled])=>enabled))}:Object.fromEntries(Object.entries(gateExemptions).filter(([,enabled])=>enabled)),
      reason:reason.trim(),expectedRevision:previous?.revision??0
     });
     successes.push(saved);
    }catch(e){failures.push(key);notify.error((choices.find(c=>c.key===key)?.label??key)+': '+errorMessage(e,'No se pudo guardar.'));}
   }
   if(successes.length){for(const key of auditCache.current.keys())if(JSON.parse(key)[0]===selectedMonth)auditCache.current.delete(key);setAuditRefresh(v=>v+1);onSaved?.(selectedMonth);}
   const next=[...records.filter(r=>!successes.some(saved=>saved.branch_key===r.branch_key&&saved.seller_id===r.seller_id)),...successes];recordCache.current.set(selectedMonth,next);setRecords(next);
   if(failures.length){
    if(batch&&successes.length){setBatchRetry(true);setSelectedKeys(failures);setSelected(failures[0]);}
    if(successes.length)notify.warning(successes.length+' guardados; '+failures.length+' pendientes. Revisá los errores antes de reintentar.');
    return;
   }
   if(batch){setBatchRetry(false);setSelectedKeys([]);setSelected('');setMetricLevels({});setGateExemptions({});setReason('');setBaseline(serialize({}, {}, ''));}
   else if(successes[0]){const saved=successes[0];setMetricLevels(saved.metric_levels);setGateExemptions(saved.gate_exemptions);setReason(saved.reason);setBaseline(serialize(saved.metric_levels,saved.gate_exemptions,saved.reason));}
   notify.success(batch?successes.length+' vendedores actualizados.':configured?'Consideraciones guardadas para '+selectedMonth+'.':'Consideraciones retiradas para '+selectedMonth+'.');
  }finally{setSaving(false);}
 }

 const sellerLabel=(r:{branch_key:string;seller_id:number})=>choices.find(c=>c.key===r.branch_key+':'+r.seller_id)?.label??(branches.find(b=>b.key===r.branch_key)?.label??r.branch_key)+' · ID '+r.seller_id;
 const summarize=(r:MonthlyConsideration|null)=>r?[...Object.entries(r.metric_levels??{}).map(([id,level])=>{const all=[...metrics,...(otherScale?.metrics??[])];return (all.find(m=>String(m.id)===id)?.metricName??'KPI '+id)+' · '+(level==='semi'?'Semi Senior':level==='senior'?'Senior':'Junior');}),...Object.entries(r.gate_exemptions??{}).filter(([,v])=>v).map(([key])=>key==='route'?'Horario de ruta':'Efectividad')].join(' · ')||'Sin reconocimientos':'Sin revisión anterior';
 const dateLabel=(value:string)=>new Date(value).toLocaleString('es-AR');
 async function confirmRevoke(){
  if(!revoke||revoking||dirty||saving||revokeReason.trim().length<10)return;
  setRevoking(true);
  try{const saved=await revokeMonthlyConsideration(revoke,revokeReason.trim());const next=records.map(r=>r.branch_key===saved.branch_key&&r.seller_id===saved.seller_id?saved:r);recordCache.current.set(saved.month,next);setRecords(next);for(const key of auditCache.current.keys())if(JSON.parse(key)[0]===saved.month)auditCache.current.delete(key);onSaved?.(selectedMonth);if(selected===saved.branch_key+':'+saved.seller_id){setMetricLevels({});setGateExemptions({});setReason(saved.reason);setBaseline(serialize({}, {}, saved.reason));}setAuditRefresh(v=>v+1);setRevoke(null);notify.success('Consideración anulada. Se conservó el historial.');}
  catch(e){notify.error(errorMessage(e,'No se pudo anular la consideración.'));}finally{setRevoking(false);}
 }
 function refreshHistory(){if(dirty||saving||revoking||loading||auditLoading)return;recordCache.current.delete(selectedMonth);for(const key of auditCache.current.keys())if(JSON.parse(key)[0]===selectedMonth)auditCache.current.delete(key);setMonthRefresh(v=>v+1);setAuditRefresh(v=>v+1);}
 const historyTotal=historyMode==='active'?activeHistory.length:auditTotal;
 return <section className="mt-6 rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h3 className="text-lg font-semibold text-slate-900">Consideraciones mensuales</h3>
    <p className="mt-1 text-xs text-slate-500">Reconocimientos excepcionales por mes. No modifican KPI ni las escalas permanentes.</p></div>
   <div className="flex flex-wrap items-center gap-2">
    <button type="button" aria-expanded={historyOpen} aria-controls="monthly-consideration-history" disabled={saving||revoking} onClick={()=>{setHistoryOpen(open=>!open);}} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-200 hover:bg-slate-50 disabled:opacity-40"><History className="h-4 w-4"/>{historyOpen?'Ocultar historial':'Consultar historial'}</button>
    <span className="text-xs text-slate-500">Mes</span>
    <CategoryMonthPicker value={selectedMonth} onChange={requestMonth} disabled={saving||loading||revoking} minMonth="2026-10" label="Mes de consideración"/>
   </div>
  </div>
  {loading?<div className="mt-5 h-24 animate-pulse rounded-xl bg-slate-100"/>:
  <>
   <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
    <div><label className="mb-1.5 block text-xs font-medium text-slate-600">Vendedores</label>
     <RedcomSearchableSelect aria-label="Seleccionar vendedores" multipleValues={selectedKeys} allowSelectAll onMultipleValuesChange={selectSellers} onValueChange={()=>{}} disabled={saving||loadFailed} accent="neutral"
      options={choices.filter(c=>filtered.some(f=>f.key===c.key)||selectedKeys.includes(c.key)).map(c=>({value:c.key,label:c.label}))}
      placeholder="Seleccioná uno o varios vendedores" searchPlaceholder="Buscar vendedor, ID o sucursal..." className="h-11 w-full"/>
    </div>
    <input aria-label="Filtrar padrón" value={search} onChange={e=>setSearch(e.target.value)}
     placeholder="Filtrar padrón" className="h-11 rounded-xl border border-slate-200 px-3 text-xs outline-none focus:border-slate-400"/>
   </div>
   {scaleError&&<p role="alert" className="mt-3 text-xs text-rose-600">{scaleError}</p>}
   {selectedChoice&&<>
    {batch&&<p className="mt-3 text-xs text-slate-600">{selectedKeys.length} vendedores seleccionados. Se agregan sólo los reconocimientos elegidos; los demás se conservan. Para retirar una consideración, editá un vendedor individualmente.</p>}
    <div className="mt-5 border-t border-slate-100 pt-4">
     <p className="text-sm font-semibold text-slate-900">Indicadores ponderados</p>
     <p className="mt-1 text-xs text-slate-500">Podés reconocer varios indicadores en una sola operación; el puntaje se toma del peso de cada indicador.</p>
     <div className="mt-3 grid gap-2 md:grid-cols-2">
      {mixedScales&&<p className="text-xs text-slate-500">Para indicadores ponderados, seleccioná vendedores del mismo cuadro de escalas. Las condiciones de acceso pueden aplicarse a ambos.</p>}
      {selectedMetrics.filter(m=>m.weightPercent>0&&!mixedScales).map(metric=><div key={metric.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
       <div className="min-w-0"><p className="text-sm font-medium text-slate-800">{metric.metricName}</p><p className="text-xs text-slate-500">{metric.weightPercent} puntos</p></div>
       <RedcomSelect aria-label={'Reconocimiento de '+metric.metricName}
        disabled={saving} value={metricLevels[String(metric.id)]??'none'}
        onValueChange={value=>setMetricLevels(curr=>{const next={...curr};if(value==='none')delete next[String(metric.id)];else next[String(metric.id)]=value as MonthlyLevel;return next;})}
        options={levels} className="h-10 w-full sm:w-48"/>
      </div>)}
     </div>
    </div>
    <div className="mt-5 border-t border-slate-100 pt-4">
     <p className="text-sm font-semibold text-slate-900">Condiciones de acceso</p>
     <p className="mt-1 text-xs text-slate-500">Reconocer el cumplimiento no cambia el horario o la efectividad real.</p>
     <div className="mt-3 grid gap-2 md:grid-cols-2">
      {(['route','effectiveness'] as const).map((gate,i)=><label key={gate} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm">
       <span>{selectedGates.find(g=>gate==='route'?/hora|ruta/i.test(g.label):/efectividad/i.test(g.label))?.label??(i===0?'Horario de ruta':'Efectividad')}</span>
       <input type="checkbox" disabled={saving} checked={Boolean(gateExemptions[gate])}
        onChange={e=>setGateExemptions(curr=>({...curr,[gate]:e.target.checked}))}
        className="h-4 w-4 accent-slate-800"/>
      </label>)}
     </div>
    </div>
    <div className="mt-5">
     <label htmlFor="monthly-consideration-reason" className="block text-xs font-medium text-slate-600">Motivo de la consideración (obligatorio)</label>
     <textarea id="monthly-consideration-reason" rows={3} maxLength={500} disabled={saving} value={reason} onChange={e=>setReason(e.target.value)}
      placeholder="Explicá por qué se reconoce este puntaje o condición durante el mes seleccionado."
      className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-slate-400"/>
     <p className="mt-1 text-xs text-slate-500">Escribí al menos 10 caracteres. Se registra el autor, la fecha y cada revisión. Para retirar ajustes, editá un vendedor individualmente y guardá el motivo.</p>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
     <span className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4"/>{batch?`${selectedKeys.length} vendedores`:`Revisión ${record?.revision??0}`}{!batch&&hasMonthlyRecognition(record)&&<><CheckCircle2 className="ml-2 h-4 w-4 text-emerald-600"/>Con reconocimiento</>}</span>
     <div className="flex flex-col items-end gap-1">
     {saveHint&&<span role="status" className="text-xs text-slate-500">{saveHint}</span>}
     <button type="button" disabled={!canSave} onClick={()=>void save()}
      className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-200 hover:bg-slate-700 disabled:opacity-40">
      <Save className="h-4 w-4"/>{saving?'Guardando…':'Guardar consideraciones del mes'}
     </button>
     </div>
    </div>
   </>}
   {!selectedChoice&&<p className="mt-5 text-sm text-slate-500">Seleccioná uno o varios vendedores para reconocer KPI o condiciones en el mismo guardado.</p>}
  </>}
  {historyOpen&&<div id="monthly-consideration-history" className="mt-6 border-t border-slate-200 pt-5">
   <div className="flex flex-wrap items-center justify-between gap-3"><h4 className="flex items-center gap-2 text-base font-semibold text-slate-900"><History className="h-4 w-4"/>Historial de consideraciones</h4>
    <button type="button" disabled={dirty||saving||revoking||loading||auditLoading} onClick={refreshHistory} className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-40">Actualizar historial</button><div className="flex gap-1 rounded-xl bg-slate-100 p-1">{(['active','audit'] as const).map(mode=><button key={mode} type="button" aria-pressed={historyMode===mode} onClick={()=>{setHistoryMode(mode);setHistoryPage(0);}} className={'rounded-lg px-3 py-2 text-xs font-medium transition-colors duration-200 '+(historyMode===mode?'bg-white text-slate-900 shadow-sm':'text-slate-500')}>{mode==='active'?'Vigentes':'Todas las revisiones'}</button>)}</div>
   </div>
   <div className="mt-3 grid gap-2 sm:grid-cols-2">
    <RedcomSelect aria-label="Filtrar historial por sucursal" value={historyBranch} onValueChange={setHistoryBranch} accent="neutral" options={[{value:'all',label:'Todas las sucursales'},...branches.map(b=>({value:b.key,label:b.label}))]}/>
    <input aria-label="Filtrar historial por ID de vendedor" value={historySeller} onChange={e=>setHistorySeller(e.target.value.replace(/[^0-9]/g,''))} placeholder="ID de vendedor" className="h-11 rounded-xl border border-slate-200 px-3 text-sm"/>
   </div>
   {loading||(historyMode==='audit'&&auditLoading)?<div className="mt-3 space-y-2">{[0,1,2].map(i=><div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none"/>)}</div>:loadFailed||(historyMode==='audit'&&auditError)?<p role="alert" className="mt-3 text-sm text-rose-600">{auditError||'No se pudieron cargar las consideraciones.'}</p>:historyTotal===0?<p className="py-6 text-center text-sm text-slate-500">No hay consideraciones para estos filtros.</p>:<div className="mt-3 divide-y divide-slate-100">
    {historyMode==='active'?activeHistory.slice(historyPage*20,(historyPage+1)*20).map(r=><div key={r.branch_key+':'+r.seller_id} className="flex flex-wrap items-start justify-between gap-3 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-medium text-slate-900">{sellerLabel(r)}</p><p className="mt-1 text-xs text-slate-600">{summarize(r)}</p><p className="mt-1 break-words text-xs text-slate-500">{r.reason}</p><p className="mt-1 text-[11px] text-slate-400">Revisión {r.revision} · {dateLabel(r.updated_at)}</p></div><div className="flex gap-2"><button type="button" disabled={saving||revoking||!choices.some(c=>c.key===r.branch_key+':'+r.seller_id)} onClick={()=>selectSellers([r.branch_key+':'+r.seller_id])} className="rounded-lg px-2 py-2 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40"><Pencil className="mr-1 inline h-4 w-4"/>Editar</button><button type="button" disabled={dirty||saving||revoking} onClick={()=>{setRevoke(r);setRevokeReason('');}} className="rounded-lg px-2 py-2 text-xs text-rose-600 hover:bg-rose-50 disabled:opacity-40"><Trash2 className="mr-1 inline h-4 w-4"/>Anular</button></div></div>):
    audit.map(r=><div key={r.id} className="py-3"><button type="button" aria-expanded={expandedAudit===r.id} onClick={()=>setExpandedAudit(old=>old===r.id?null:r.id)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left"><span className="text-sm font-medium text-slate-900">{sellerLabel(r)}</span><span className="text-xs text-slate-500">{!hasMonthlyRecognition(r.current_data)?'Anulada':r.prior?'Modificada':'Creada'} · revisión {r.revision} · {dateLabel(r.changed_at)}</span></button><p className="mt-1 break-words text-xs text-slate-600">{r.current_data.reason}</p>{expandedAudit===r.id&&<div className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><p>Antes: {summarize(r.prior)}</p><p>Después: {summarize(r.current_data)}</p><p>Autor (ID): {r.changed_by}</p></div>}</div>)}
   </div>}
   {historyTotal>0&&<div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500"><span>{Math.min(historyPage*20+1,historyTotal)}–{Math.min((historyPage+1)*20,historyTotal)} de {historyTotal}</span><div className="flex gap-2"><button type="button" disabled={historyPage===0||auditLoading} onClick={()=>setHistoryPage(p=>p-1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Anterior</button><button type="button" disabled={(historyPage+1)*20>=historyTotal||auditLoading} onClick={()=>setHistoryPage(p=>p+1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Siguiente</button></div></div>}
  </div>}
  <AlertDialog open={revoke!==null} onOpenChange={open=>{if(!open&&!revoking)setRevoke(null);}}>
   <AlertDialogContent className="rounded-2xl bg-white"><AlertDialogHeader><AlertDialogTitle>¿Anular consideración mensual?</AlertDialogTitle><AlertDialogDescription>Se retirarán todos los reconocimientos de este vendedor para {selectedMonth}. Las revisiones anteriores y los cierres confirmados se conservarán.</AlertDialogDescription></AlertDialogHeader>
    <label htmlFor="revoke-monthly-reason" className="text-xs font-medium text-slate-700">Motivo de anulación</label><textarea id="revoke-monthly-reason" rows={3} maxLength={500} value={revokeReason} disabled={revoking} onChange={e=>setRevokeReason(e.target.value)} className="rounded-xl border p-3 text-sm" placeholder="Al menos 10 caracteres"/>
    <AlertDialogFooter><AlertDialogCancel disabled={revoking}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={revoking||revokeReason.trim().length<10} onClick={event=>{event.preventDefault();void confirmRevoke();}} className="bg-rose-600 text-white hover:bg-rose-700">{revoking?'Anulando…':'Anular consideración'}</AlertDialogAction></AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
  <AlertDialog open={pendingChange!==null} onOpenChange={open=>{if(!open)setPendingChange(null);}}>
   <AlertDialogContent className="rounded-2xl bg-white">
    <AlertDialogHeader><AlertDialogTitle>Cambios sin guardar</AlertDialogTitle>
     <AlertDialogDescription>Hay consideraciones editadas que todavía no se guardaron.</AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
     <AlertDialogCancel>Seguir editando</AlertDialogCancel>
     <AlertDialogAction onClick={()=>{if(pendingChange?.kind==='seller')openSelection(pendingChange.keys??[pendingChange.value]);else if(pendingChange?.kind==='month')setSelectedMonth(pendingChange.value);setPendingChange(null);}} className="bg-slate-900 text-white">Salir sin guardar</AlertDialogAction>
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
 </section>;
}
