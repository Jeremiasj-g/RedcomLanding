'use client';

import {useCallback,useDeferredValue,useEffect,useMemo,useRef,useState} from 'react';
import {CalendarDays,Check,ChevronDown,Download,FileSpreadsheet,Filter,Loader2,Save,Search,Upload,X} from 'lucide-react';
import {readFirstWorksheet} from '@/lib/categoryPanelExcel';
import {exportSigoMonthlyAverages,exportSigoGeneralMonthlyAverages} from '@/lib/exportSigoMonthlyAverages';
import {calculateSigoMonthlyAverages,effectiveSigoUnvisited,normalizeSigoText as norm,sigoDurationSeconds as durationSeconds} from '@/lib/sigoMonthlyAverages';
import {SIGO_REASONS} from '@/lib/categorySigoReasons';
import {sigoHoursColor} from '@/lib/sigoHoursColor';
import {RedcomSelect} from '@/components/ui/redcom-select';
import CategoryMonthPicker from '@/components/category-panel/CategoryMonthPicker';
import {ColumnFilterPopup} from '@/components/category-panel/CategoryColumnFilters';
import {supabase} from '@/lib/supabaseClient';
import {errorMessage,notify} from '@/lib/notifications';

type Daily={visit_date:string;seller_name:string;seller_id:number|null;corrected_start:string|null;corrected_end:string|null;reason:string|null;comments:string|null;branch:string;sales_force:string;total_clients:number;visited_clients:number;unvisited_clients:number;pdv_considered?:boolean;first_visit:string|null;last_visit:string|null};
type Person={id:number;name:string;branch:string;role:string;superior:string;force?:string};
type ImportIssue={
 file:string;name:string;visits:number;skippable:boolean;
 profiles:Array<Pick<Person,'id'|'name'|'role'|'branch'|'force'>>;
};
type ReportIssue=Omit<ImportIssue,'file'>;
type TeamViewState={month:string;force:string;view:'daily'|'averages';query:string;columnFilters:Record<string,string[]>;averageFilters:Record<string,string[]>;sortColumn:string|null;sortDirection:'asc'|'desc';averageSort:{key:string;direction:'asc'|'desc'}|null;averageMonth:string;visibleLimit:number;dailyTop:number;dailyLeft:number;averageTop:number;averageLeft:number;windowY:number;};
type CorrectionField='corrected_start'|'corrected_end'|'reason'|'comments';
type ImportScope={visit_date:string;branch:string;sales_force:string};
type ScopeCount=ImportScope&{records:number};
type TeamCount={branch:string;sales_force:string;records:number};
const uniqueImportScopes=(rows:Daily[]):ImportScope[]=>[...new Map(rows.map(row=>[
 [row.visit_date,row.branch,row.sales_force].join('|'),
 {visit_date:row.visit_date,branch:row.branch,sales_force:row.sales_force}
])).values()];
async function getImportScopeCounts(scopes:ImportScope[]):Promise<ScopeCount[]>{
 if(!scopes.length)return [];
 const {data,error}=await supabase.rpc('sigo_import_scope_counts',{p_scopes:scopes});
 if(error)throw error;
 if(!Array.isArray(data))throw new Error('No se pudieron comprobar los días y equipos de SIGO.');
 return data as ScopeCount[];
}
const nextMonth=(month:string)=>{const [year,m]=month.split('-').map(Number);const d=new Date(year,m,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;};
const currentMonth=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;};

async function loadSigoRows(month:string,team:{branch:string;force:string}):Promise<Daily[]>{
 const rows:Daily[]=[];let offset=0;
 while(true){
  let request=supabase.from('category_sigo_daily').select('visit_date,seller_name,seller_id,corrected_start,corrected_end,reason,comments,branch,sales_force,total_clients,visited_clients,unvisited_clients,pdv_considered,first_visit,last_visit');
  request=request.gte('visit_date',month+'-01').lt('visit_date',nextMonth(month)+'-01');
  request=request.eq('branch',team.branch);if(team.force!=='all')request=request.eq('sales_force',team.force);
  const {data,error}=await request.order('visit_date',{ascending:false}).order('seller_name',{ascending:true}).order('sales_force',{ascending:true}).range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data??[]));if((data??[]).length<1000)break;offset+=1000;
 }
 return rows;
}
const TEAM_CARDS=[
 {id:'masivos',name:'Masivos',branch:'CASA CENTRAL',force:'ESQUEMA 1',category:'Masivos',description:'Distribución de productos de consumo masivo para toda la región',tone:'from-[#07567d] via-[#0879b4] to-[#039add]'},
 {id:'refrigerados',name:'Refrigerados',branch:'CASA CENTRAL',force:'ESQUEMA REGRIGERADOS',category:'Refrigerados',description:'Cadena de frío garantizada para productos perecederos',tone:'from-[#07567d] via-[#0879b4] to-[#039add]'},
 {id:'chaco',name:'Chaco',branch:'SUCURSAL RESISTENCIA',force:'all',category:'Regional',description:'Distribución especializada en la provincia del Chaco',tone:'from-[#a21524] via-[#c20d3e] to-[#eb5574]'},
 {id:'misiones',name:'Misiones',branch:'SUCURSAL POSADAS',force:'all',category:'Regional',description:'Red de distribución en todo Misiones',tone:'from-[#086342] via-[#11904c] to-[#78ce42]'},
 {id:'obera',name:'Oberá',branch:'SUCURSAL OBERA',force:'all',category:'Local',description:'Servicios especializados para Oberá',tone:'from-[#6f168f] via-[#9215b1] to-[#de46ae]'}
] as const;
const clean=(value:unknown)=>String(value??'').trim().replace(/\s+/g,' ');
const sameSupervisor=(assigned:string,profile:string)=>{
 const a=norm(assigned).split(' ').filter(Boolean);
 const b=norm(profile).split(' ').filter(Boolean);
 return a.length>=2&&b.length>=2&&a[0]===b[0]&&a[a.length-1]===b[b.length-1];
};
const displayDate=(date:string)=>{const [y,m,d]=date.split('-');return d+'/'+m+'/'+y;};
const normalizeDate=(value:unknown)=>{
 const s=clean(value);
 let match=/^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
 if(match)return match[3]+'-'+match[2]+'-'+match[1];
 match=/^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(s);
 if(match)return match[1]+'-'+match[2]+'-'+match[3];
 if(typeof value==='number'&&value>20000&&value<100000)return new Date(Date.UTC(1899,11,30)+Math.round(value)*86400000).toISOString().slice(0,10);
 return '';
};
const normalizeTime=(value:unknown)=>{
 if(typeof value==='number'&&value>0&&value<1){
  const seconds=Math.round(value*86400)%86400;
  return [Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
 }
 const s=clean(value);
 if(!s||s==='0'||s==='00:00:00')return null;
 const match=/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
 if(!match||Number(match[1])>23||Number(match[2])>59||Number(match[3]??0)>59)return null;
 return [match[1].padStart(2,'0'),match[2],match[3]??'00'].join(':');
};
const effectiveStart=(row:Daily)=>row.corrected_start??row.first_visit;
const effectiveEnd=(row:Daily)=>row.corrected_end??row.last_visit;
const formatDuration=(duration:number)=>[Math.floor(duration/3600),Math.floor(duration%3600/60),duration%60].map(n=>String(n).padStart(2,'0')).join(':');
const hoursColor=(start:string|null,end:string|null)=>sigoHoursColor(durationSeconds(start,end));
const workedHours=(start:string|null,end:string|null)=>{
 if(!start||!end)return '—';
 const seconds=(time:string)=>{const [h,m,s]=time.split(':').map(Number);return h*3600+m*60+s;};
 const duration=seconds(end)-seconds(start);
 if(!Number.isFinite(duration)||duration<0)return '—';
 return [Math.floor(duration/3600),Math.floor(duration%3600/60),duration%60].map(n=>String(n).padStart(2,'0')).join(':');
};
const REASONS=SIGO_REASONS;
const reasonClass=(reason:string|null)=>{
 switch(reason){
  case 'Vacaciones':return 'bg-sky-50 text-sky-700';
  case 'Desvinculado':return 'bg-rose-50 text-rose-700';
  case 'Suspendido':return 'bg-orange-50 text-orange-700';
  case 'Médico':return 'bg-emerald-50 text-emerald-700';
  case 'Duelo':return 'bg-violet-50 text-violet-700';
  case 'Otro':return 'bg-amber-50 text-amber-700';
  default:return 'bg-white text-slate-600';
 }
};
function SigoAuditButton({row}:{row:Daily}){
 const [open,setOpen]=useState(false);
 const [entries,setEntries]=useState<Array<{id:number;column_name:string;old_value:string|null;new_value:string|null;actor_id:string;actor_name:string|null;edited_at:string}>>([]);
 const [loading,setLoading]=useState(false);
 const load=async()=>{
  setLoading(true);
  const {data,error}=await supabase.from('category_sigo_edit_log').select('id,column_name,old_value,new_value,actor_id,actor_name,edited_at')
   .eq('visit_date',row.visit_date).eq('branch',row.branch).eq('sales_force',row.sales_force).eq('seller_name',row.seller_name).order('edited_at',{ascending:false}).limit(100);
  if(error)notify.error(errorMessage(error,'No se pudo cargar el historial.'));
  else setEntries(data??[]);
  setLoading(false);
 };
 return <>
  <button type="button" aria-label={'Ver historial de correcciones '+row.seller_name} title="Historial de correcciones" onClick={()=>{setOpen(true);void load();}} className="rounded-lg border border-slate-200 px-2 py-2 text-slate-500 hover:bg-slate-100"><CalendarDays className="h-4 w-4"/></button>
  {open&&<div role="dialog" aria-modal="true" aria-label="Historial de correcciones" className="fixed inset-0 z-[310] flex items-center justify-center bg-slate-950/60 p-4">
   <div className="max-h-[80vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 text-slate-800 shadow-2xl">
    <div className="flex items-center justify-between gap-4"><h3 className="text-lg font-semibold">Historial · {row.seller_name}</h3><button type="button" aria-label="Cerrar historial" onClick={()=>setOpen(false)}><X className="h-5 w-5"/></button></div>
    <p className="mt-1 text-xs text-slate-500">{displayDate(row.visit_date)} · {row.sales_force}</p>
    {loading?<p className="py-8 text-sm text-slate-500">Cargando...</p>:!entries.length?<p className="py-8 text-sm text-slate-500">Sin correcciones registradas.</p>:<div className="mt-5 space-y-3">{entries.map(entry=><div key={entry.id} className="rounded-xl border border-slate-200 p-3 text-xs">
      <div className="font-semibold">{({corrected_start:'Corregir inicio',corrected_end:'Corregir fin',reason:'Motivo',comments:'Comentarios',pdv_considered:'Consideración PDV'} as Record<string,string>)[entry.column_name]??entry.column_name}</div>
      <div className="mt-1 text-slate-600">{entry.column_name==='pdv_considered'?(entry.old_value==='true'?'Considerado':'Sin considerar'):(entry.old_value??'—')} → {entry.column_name==='pdv_considered'?(entry.new_value==='true'?'Considerado':'Sin considerar'):(entry.new_value??'—')}</div>
      <div className="mt-2 text-[11px] text-slate-400">{new Date(entry.edited_at).toLocaleString('es-AR')} · {entry.actor_name||('Usuario '+entry.actor_id.slice(0,8)+'…')}</div>
     </div>)}</div>}
   </div>
  </div>}
 </>;
}
function SigoCommentInput({value,disabled,onSave}:{value:string|null;disabled:boolean;onSave:(value:string|null)=>void}){
 const [draft,setDraft]=useState(value??'');
 useEffect(()=>setDraft(value??''),[value]);
 return <input aria-label="Comentario del día" value={draft} disabled={disabled} onChange={event=>setDraft(event.target.value)} onBlur={()=>{if(draft!==(value??''))onSave(draft||null);}} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}} placeholder="Agregar comentario..." className="h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[11px] outline-none focus:border-slate-400"/>;
}
function SigoTimeInput({value,disabled,onSave}:{value:string|null;disabled:boolean;onSave:(value:string|null)=>void}){
 const [draft,setDraft]=useState(value??'');
 const [focused,setFocused]=useState(false);
 useEffect(()=>{if(!focused)setDraft(value??'');},[value,focused]);
 const parse=(raw:string)=>{
  const input=raw.trim().toLowerCase().replace(/\s/g,'');
  if(!input)return null;
  const match=/^(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?(am|pm|a\\.m\\.|p\\.m\\.)?$/.exec(input);
  if(!match)return undefined;
  let hour=Number(match[1]),minute=Number(match[2]??0),second=Number(match[3]??0);
  const meridiem=match[4]?.startsWith('a')?'am':match[4]?.startsWith('p')?'pm':null;
  if(minute>59||second>59||hour>(meridiem?12:23)||hour<0||(meridiem&&hour===0))return undefined;
  if(meridiem)hour=hour%12+(meridiem==='pm'?12:0);
  return [hour,minute,second].map(v=>String(v).padStart(2,'0')).join(':');
 };
 const parsed=parse(draft);
 const alternate=parsed&&Number(parsed.slice(0,2))<12?String(Number(parsed.slice(0,2))+12).padStart(2,'0')+parsed.slice(2):null;
 const suggested=parsed===undefined||parsed===null?[]:[parsed,...(alternate?[alternate]:[]),...[-10,-5,5,10].map(mins=>{
  const [h,m]=parsed.split(':').map(Number);const shifted=h*60+m+mins;
  return shifted<0||shifted>=1440?null:[Math.floor(shifted/60),shifted%60,0].map(v=>String(v).padStart(2,'0')).join(':');
 }).filter((item):item is string=>item!==null)];
 const label=(time:string)=>time.slice(0,5);
 const commit=(raw=draft)=>{const next=parse(raw);if(next===undefined){setDraft(value??'');return;}onSave(next);setDraft(next??'');setFocused(false);};
 return <div className="relative w-full min-w-0">
  <input aria-label="Horario corregido" type="text" value={focused?draft:draft?label(draft):''} disabled={disabled} onFocus={()=>{setFocused(true);setDraft(value??'');}} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commit();e.currentTarget.blur();}if(e.key==='Escape'){setDraft(value??'');setFocused(false);e.currentTarget.blur();}}} onBlur={()=>{if(focused)commit();}} placeholder="08:20" className="h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-1.5 py-2 text-[11px] tabular-nums outline-none focus:border-slate-400 disabled:opacity-50"/>
  {focused&&suggested.length>0&&<div className="absolute left-0 top-full z-30 mt-1 max-h-44 w-36 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">{[...new Set(suggested)].map(time=><button key={time} type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>commit(time)} className="block w-full rounded-lg px-2 py-1.5 text-left text-xs hover:bg-blue-50">{label(time)}</button>)}</div>}
 </div>;
}

class PersonnelMismatchError extends Error {
 names:string[];
 constructor(names:string[]){super('Hay vendedores que no coinciden con Personal comercial.');this.name='PersonnelMismatchError';this.names=names;}
}
function parseReport(matrix:(string|number|boolean|null)[][],personnel:Person[],importBranch:string):{rows:Daily[];issues:ReportIssue[]}{
 const byName=new Map<string,Person[]>();
 const allByName=new Map<string,Person[]>();
 for(const person of personnel){
  const name=norm(person.name);
  if(!name)continue;
  allByName.set(name,[...(allByName.get(name)??[]),person]);
  if(norm(person.role)==='VENDEDOR')byName.set(name,[...(byName.get(name)??[]),person]);
 }
 const header=matrix.findIndex(row=>norm(row?.[7])==='SECTOR'&&norm(row?.[8])==='FECHA'&&norm(row?.[9])==='VISITADO');
 if(header<0)throw new Error('No se encontraron las columnas H: Sector, I: Fecha y J: Visitado.');
 // Preserve automatic cross-branch imports for unique names. For homonyms,
 // only use the selected branch if the file does not identify a different branch.
 const knownBranches=new Set<string>();
 for(const row of matrix.slice(header+1)){
  if(!normalizeDate(row?.[8])||!['SI','NO'].includes(norm(row?.[9])))continue;
  const matches=byName.get(norm(row?.[7]))??[];
  const branches=new Set(matches.map(person=>norm(person.branch)).filter(Boolean));
  if(branches.size===1)knownBranches.add([...branches][0]);
 }
 const result=new Map<string,Daily>();
 const issues=new Map<string,ReportIssue>();
 for(const row of matrix.slice(header+1)){
  const name=clean(row?.[7]),date=normalizeDate(row?.[8]),status=norm(row?.[9]);
  if(!name||!date||!['SI','NO'].includes(status))continue;
  const matches=byName.get(norm(name))??[];
  const candidates=[...new Map(matches.filter(person=>person.branch&&person.force).map(person=>[person.branch+'|'+person.force+'|'+person.id,person])).values()];
  const scoped=candidates.filter(person=>norm(person.branch)===norm(importBranch));
  const branchConflict=[...knownBranches].some(branch=>branch!==norm(importBranch));
  // Do not guess the seller in mixed-branch files or when the selected
  // branch conflicts with other unambiguous sellers in this file.
  const teams=candidates.length>1&&!branchConflict?scoped:candidates;
  if(teams.length!==1){
   const key=norm(name);
   const current=issues.get(key);
   if(current){current.visits++;continue;}
   const profiles=[...new Map((allByName.get(key)??[]).map(p=>[[p.id,p.role,p.branch,p.force].join('|'),{id:p.id,name:p.name,role:p.role,branch:p.branch,force:p.force}])).values()];
   // Únicamente perfiles identificados como NO vendedores pueden omitirse.
   const skippable=profiles.length>0&&profiles.every(p=>Boolean(p.role)&&norm(p.role)!=='VENDEDOR');
   issues.set(key,{name,visits:1,profiles,skippable});
   continue;
  }
  const person=teams[0];
  const key=date+'|'+norm(person.branch)+'|'+norm(person.force)+'|'+person.id;
  let item=result.get(key);
  if(!item){item={visit_date:date,seller_name:clean(person.name),seller_id:person.id,corrected_start:null,corrected_end:null,reason:null,comments:null,branch:person.branch,sales_force:person.force!,total_clients:0,visited_clients:0,unvisited_clients:0,first_visit:null,last_visit:null};result.set(key,item);}
  item.total_clients++;
  if(status==='SI')item.visited_clients++;else item.unvisited_clients++;
  const time=normalizeTime(row?.[10]);
  if(time&&status==='SI'){
   if(!item.first_visit||time<item.first_visit)item.first_visit=time;
   if(!item.last_visit||time>item.last_visit)item.last_visit=time;
  }
 }
 if(!result.size&&!issues.size)throw new Error('No hay filas válidas de visitas para importar.');
 return {rows:[...result.values()].sort((a,b)=>b.visit_date.localeCompare(a.visit_date)||a.seller_name.localeCompare(b.seller_name,'es')),
  issues:[...issues.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'))};
}
export default function CategorySigoHistory({branchScope,month:externalMonth,onMonthChange,onDataChanged,globalSelection,onMonthLockChange,allowGeneralExport=false,allowPdvConsiderations=false}:{allowPdvConsiderations?:boolean;allowGeneralExport?:boolean;branchScope?:{branch:string;force:string;editorRole:string;editorName:string};month?:string;onMonthChange?:(month:string)=>void;onDataChanged?:()=>void;globalSelection?:{month:string;revision:number};onMonthLockChange?:(locked:boolean)=>void}={}){
 const [history,setHistory]=useState<Daily[]>([]);
 const historyCache=useRef(new Map<string,Daily[]>());
 const activeTeamId=useRef('masivos');
 const savedTeams=useRef(new Map<string,TeamViewState>());
 const dailyScroll=useRef<HTMLDivElement|null>(null);
 const lastScroll=useRef({dailyTop:0,dailyLeft:0,averageTop:0,averageLeft:0});
 const averageScroll=useRef<HTMLDivElement|null>(null);
 const restoreScroll=useRef<{dailyTop:number;dailyLeft:number;averageTop:number;averageLeft:number;windowY:number}|null>(null);
 const [viewEpoch,setViewEpoch]=useState(0);
 const [teamCounts,setTeamCounts]=useState<Record<string,number>>({});
 const [personnel,setPersonnel]=useState<Person[]>([]);
 const [selectedBranch,setSelectedBranch]=useState<string>(branchScope?.branch??'CASA CENTRAL');
 const [selectedForce,setSelectedForce]=useState<string>(branchScope?.force??'ESQUEMA 1');
 const [preview,setPreview]=useState<Daily[]|null>(null);
 const [files,setFiles]=useState<File[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [exportingGeneral,setExportingGeneral]=useState(false);
 const generalExportLock=useRef(false);
 const canExportGeneral=allowGeneralExport&&!branchScope;
 const [savingCorrection,setSavingCorrection]=useState<string|null>(null);
 const pdvWriteLock=useRef(false);
 const [missingNames,setMissingNames]=useState<string[]>([]);
 const [importIssues,setImportIssues]=useState<ImportIssue[]>([]);
 const [pendingImport,setPendingImport]=useState<Daily[]|null>(null);
 const [skipNonSellers,setSkipNonSellers]=useState(false);
 const [omittedIssues,setOmittedIssues]=useState<ImportIssue[]>([]);
 const [duplicateScopes,setDuplicateScopes]=useState<{visit_date:string;branch:string;sales_force:string}[]>([]);
 const [confirmReplace,setConfirmReplace]=useState(false);
 const [localMonth,setLocalMonth]=useState(()=>globalSelection?.month||currentMonth());
 const selectedMonth=externalMonth||localMonth;
 const setSelectedMonth=(next:string)=>{setLocalMonth(next);onMonthChange?.(next);};
 const [averageMonth,setAverageMonth]=useState('');
 const appliedGlobal=useRef<number|null>(null);
 useEffect(()=>{onMonthLockChange?.(Boolean(busy||savingCorrection||preview||files.length));return()=>onMonthLockChange?.(false);},[busy,savingCorrection,preview,files.length,onMonthLockChange]);
 useEffect(()=>{if(!globalSelection?.month||appliedGlobal.current===globalSelection.revision||busy||savingCorrection||preview||files.length)return;appliedGlobal.current=globalSelection.revision;setLocalMonth(globalSelection.month);setAverageMonth('');for(const [id,state] of savedTeams.current)savedTeams.current.set(id,{...state,month:globalSelection.month,averageMonth:''});},[globalSelection?.month,globalSelection?.revision,busy,savingCorrection,preview,files.length]);
 const [view,setView]=useState<'daily'|'averages'>('daily');
 const [averageFilters,setAverageFilters]=useState<Record<string,string[]>>({});
 const [averageFilterColumn,setAverageFilterColumn]=useState<string|null>(null);
 const [averageFilterSearch,setAverageFilterSearch]=useState('');
 const [averageFilterDraft,setAverageFilterDraft]=useState<string[]>([]);
 const [averageFilterPosition,setAverageFilterPosition]=useState({top:0,left:0});
 const [averageSort,setAverageSort]=useState<{key:string;direction:'asc'|'desc'}|null>(null);
 const [query,setQuery]=useState('');
 const [columnFilters,setColumnFilters]=useState<Record<string,string[]>>({});
 const [activeColumn,setActiveColumn]=useState<string|null>(null);
 const [filterSearch,setFilterSearch]=useState('');
 const [draftSelection,setDraftSelection]=useState<string[]|null>(null);
 const [filterPosition,setFilterPosition]=useState({top:0,left:0});
 const [visibleLimit,setVisibleLimit]=useState(120);
 const [sortColumn,setSortColumn]=useState<string|null>(null);
 const [sortDirection,setSortDirection]=useState<'asc'|'desc'>('asc');
 const deferredQuery=useDeferredValue(query);
 const syncTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const loadSequence=useRef(0);
 const localWriteUntil=useRef(0);
 const currentScopeKey=[branchScope?.branch??selectedBranch,branchScope?.force??selectedForce,selectedMonth].join('|');
 const selectTeam=(id:string,branch:string,force:string)=>{
  if(branchScope||id===activeTeamId.current)return;
  savedTeams.current.set(activeTeamId.current,{
   month:selectedMonth,force:selectedForce,view,query,columnFilters,averageFilters,sortColumn,sortDirection,
   averageSort,averageMonth,visibleLimit,dailyTop:lastScroll.current.dailyTop,
   dailyLeft:lastScroll.current.dailyLeft,averageTop:lastScroll.current.averageTop,
   averageLeft:lastScroll.current.averageLeft,windowY:window.scrollY
  });
  const previous=savedTeams.current.get(id);
  activeTeamId.current=id;
  setSelectedBranch(branch);setSelectedForce(previous?.force??force);setSelectedMonth(previous?.month??selectedMonth);
  setView(previous?.view??'daily');setQuery(previous?.query??'');setColumnFilters(previous?.columnFilters??{});
  setAverageFilters(previous?.averageFilters??{});setSortColumn(previous?.sortColumn??null);
  setSortDirection(previous?.sortDirection??'asc');setAverageSort(previous?.averageSort??null);
  setAverageMonth(previous?.averageMonth??'');setVisibleLimit(previous?.visibleLimit??120);
  setActiveColumn(null);setAverageFilterColumn(null);
  restoreScroll.current=previous?{dailyTop:previous.dailyTop,dailyLeft:previous.dailyLeft,averageTop:previous.averageTop,averageLeft:previous.averageLeft,windowY:previous.windowY}:
   {dailyTop:0,dailyLeft:0,averageTop:0,averageLeft:0,windowY:window.scrollY};
  lastScroll.current={dailyTop:restoreScroll.current.dailyTop,dailyLeft:restoreScroll.current.dailyLeft,averageTop:restoreScroll.current.averageTop,averageLeft:restoreScroll.current.averageLeft};
  setViewEpoch(n=>n+1);
 };
 useEffect(()=>{
  const position=restoreScroll.current;
  if(!position||loading||!historyCache.current.has(currentScopeKey))return;
  const frame=requestAnimationFrame(()=>{
   if(dailyScroll.current){dailyScroll.current.scrollTop=position.dailyTop;dailyScroll.current.scrollLeft=position.dailyLeft;}
   if(averageScroll.current){averageScroll.current.scrollTop=position.averageTop;averageScroll.current.scrollLeft=position.averageLeft;}
   if(!branchScope)window.scrollTo({top:position.windowY,behavior:'auto'});
   restoreScroll.current=null;
  });
  return()=>cancelAnimationFrame(frame);
 },[loading,viewEpoch,view,visibleLimit,history,currentScopeKey]);
 const reloadHistory=useCallback(async()=>{
  const cacheKey=[branchScope?.branch??selectedBranch,branchScope?.force??selectedForce,selectedMonth].join('|');
  const sequence=++loadSequence.current;
  const team=branchScope?{branch:branchScope.branch,force:branchScope.force}:{branch:selectedBranch,force:selectedForce};
  const rows=await loadSigoRows(selectedMonth,team);
  historyCache.current.set(cacheKey,rows);
  if(sequence===loadSequence.current)setHistory(rows);
 },[selectedMonth,selectedBranch,selectedForce,branchScope?.branch,branchScope?.force]);
 const reloadTeamCounts=useCallback(async()=>{
  if(branchScope)return;
  const {data,error}=await supabase.rpc('sigo_month_team_counts',{p_month:selectedMonth});
  if(error)throw error;
  if(!Array.isArray(data))throw new Error('No se pudieron leer los contadores SIGO.');
  const next:Record<string,number>={};
  for(const item of data as TeamCount[])next[item.branch+'|'+item.sales_force]=item.records;
  setTeamCounts(next);
 },[selectedMonth,branchScope?.branch]);
 useEffect(()=>{let active=true;
  const cached=historyCache.current.get(currentScopeKey);
  setLoading(!cached);setHistory(cached??[]);
  if(cached)return()=>{active=false;++loadSequence.current;};
  void reloadHistory().catch(e=>{if(active)notify.error(errorMessage(e,'No se pudieron cargar los horarios de '+selectedBranch+'.'));})
   .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;++loadSequence.current;};
 },[reloadHistory,currentScopeKey]);
 useEffect(()=>{let active=true;
  void reloadTeamCounts().catch(e=>{if(active&&!branchScope)notify.error(errorMessage(e,'No se pudieron cargar los contadores SIGO.'));});
  return()=>{active=false;};
 },[reloadTeamCounts]);
 useEffect(()=>{let active=true;void(async()=>{
  const {data,error}=branchScope
    ?await supabase.rpc('sigo_personnel_for_team',{p_branch:branchScope.branch,p_force:branchScope.force})
    :await supabase.from('category_commercial_personnel').select('people').eq('id',1).maybeSingle();
  if(error){if(active)notify.error(errorMessage(error,'No se pudo cargar la jerarquía comercial.'));return;}
  const people=branchScope?data:(data as {people?:Person[]}|null)?.people;
  if(active)setPersonnel(Array.isArray(people)?people as Person[]:[]);
 })();return()=>{active=false;};},[branchScope?.branch,branchScope?.force]);
 useEffect(()=>{
  const teamBranch=branchScope?.branch??selectedBranch;
  const channel=supabase.channel('sigo-daily-sync-'+teamBranch+'-'+(branchScope?.force??selectedForce))
  .on('postgres_changes',{event:'*',schema:'public',table:'category_sigo_daily',filter:'branch=eq.'+teamBranch},()=>{
   // Coalesce bursts and do not race the optimistic update from this tab.
   if(syncTimer.current)clearTimeout(syncTimer.current);
   syncTimer.current=setTimeout(()=>{
    const remaining=localWriteUntil.current-Date.now();
    if(remaining>0){syncTimer.current=setTimeout(()=>{historyCache.current.delete(currentScopeKey);void reloadHistory().catch(()=>{});},remaining+250);}
    else {historyCache.current.delete(currentScopeKey);void reloadHistory().then(()=>onDataChanged?.()).catch(()=>{});void reloadTeamCounts().catch(()=>{});}
   },900);
  }).subscribe();
  return()=>{if(syncTimer.current)clearTimeout(syncTimer.current);void supabase.removeChannel(channel);};
 },[reloadHistory,reloadTeamCounts,selectedBranch,selectedForce,currentScopeKey,branchScope?.branch,branchScope?.force,onDataChanged]);
 const sellerDetails=useMemo(()=>{
  const map=new Map<string,{code:string;supervisor:string}>();
  for(const seller of personnel.filter(p=>norm(p.role)==='VENDEDOR'&&norm(p.branch)===norm(selectedBranch)&&(selectedForce==='all'||p.force===selectedForce))){
   const key=norm(seller.name);
   const supervisors=personnel.filter(p=>norm(p.role)==='SUPERVISOR'&&norm(p.branch)===norm(seller.branch)&&norm(p.name)===norm(seller.superior));
   const detail={code:String(seller.id),supervisor:supervisors.length===1?supervisors[0].name:'—'};
   // Repeated names across branches cannot safely be resolved without an ID in SIGO.
   map.set(key,map.has(key)?{code:'—',supervisor:'—'}:detail);
  }
  return map;
 },[personnel,selectedBranch,selectedForce]);
 const discardUpload=()=>{
  setFiles([]);setPreview(null);setMissingNames([]);setImportIssues([]);setPendingImport(null);
  setSkipNonSellers(false);setOmittedIssues([]);setDuplicateScopes([]);setConfirmReplace(false);
  setColumnFilters({});setActiveColumn(null);
 };
 const stagePreview=async(rows:Daily[],omitted:ImportIssue[])=>{
  if(!rows.length)throw new Error('Los archivos no contienen registros de vendedores para guardar.');
  const unique=new Map<string,Daily>();
  for(const item of rows){
   const key=[item.visit_date,item.branch,item.sales_force,item.seller_id].join('|');
   if(unique.has(key))throw new Error('Registro duplicado entre los Excel seleccionados: '+displayDate(item.visit_date)+' · '+item.seller_name+'. Quitá uno de los archivos para evitar duplicar sus visitas.');
   unique.set(key,item);
  }
  const combined=[...unique.values()];
  const scopes=uniqueImportScopes(combined);
  const found=await getImportScopeCounts(scopes);
  const duplicated=found.filter(scope=>scope.records>0).map(({visit_date,branch,sales_force})=>({visit_date,branch,sales_force}));
  setPreview(combined);setOmittedIssues(omitted);
  if(new Set(combined.map(p=>p.branch)).size===1){
   setSelectedBranch(combined[0].branch);
   activeTeamId.current=TEAM_CARDS.find(team=>team.branch===combined[0].branch&&(team.force==='all'||team.force===combined[0].sales_force))?.id??activeTeamId.current;
  }
  setSelectedForce('all');setDuplicateScopes(duplicated);
  if(duplicated.length)notify.warning('Algunas fechas y equipos ya tienen datos. Se solicitará confirmación antes de reemplazarlos.');
  else notify.warning(omitted.length
   ?'Vista previa lista: '+omitted.length+' perfil(es) no vendedor omitidos. Revisá los datos antes de guardar.'
   :'Excel procesado, todavía NO guardado. Revisá la sucursal y el mes y presioná «Guardar en Supabase».');
 };
 const upload=async(nextFiles:File[])=>{
  setFiles(nextFiles);setPreview(null);setMissingNames([]);setDuplicateScopes([]);setConfirmReplace(false);
  setImportIssues([]);setPendingImport(null);setSkipNonSellers(false);setOmittedIssues([]);
  if(!nextFiles.length)return;
  try{
   setBusy(true);
   if(!personnel.length)throw new PersonnelMismatchError(['No se cargó el detalle de Personal comercial']);
   const parsed:Daily[]=[];
   const issues:ImportIssue[]=[];
   const importBranch=branchScope?.branch??selectedBranch;
   for(const file of nextFiles){
    const result=parseReport(await readFirstWorksheet(file),personnel,importBranch);
    parsed.push(...result.rows);
    issues.push(...result.issues.map(issue=>({...issue,file:file.name})));
   }
   if(issues.length){
    setImportIssues(issues);setPendingImport(parsed);
    return;
   }
   await stagePreview(parsed,[]);
  }catch(e){
   setPreview(null);setPendingImport(null);setImportIssues([]);
   if(e instanceof PersonnelMismatchError)setMissingNames(e.names);
   else notify.error(errorMessage(e,'No se pudieron procesar los archivos SIGO.'));
  }finally{setBusy(false);}
 };
 const acceptSkippedImport=async()=>{
  if(!skipNonSellers||!pendingImport?.length||importIssues.some(issue=>!issue.skippable)||busy)return;
  setBusy(true);
  try{
   // Revalidar roles antes de permitir continuar con un archivo que omite perfiles.
   const {data,error}=await supabase.from('category_commercial_personnel').select('people').eq('id',1).maybeSingle();
   if(error)throw error;
   const latest=Array.isArray(data?.people)?data!.people as Person[]:[];
   const stillNonSellers=importIssues.every(issue=>{
    const matches=latest.filter(p=>norm(p.name)===norm(issue.name));
    return matches.length>0&&matches.every(p=>Boolean(p.role)&&norm(p.role)!=='VENDEDOR');
   });
   if(!stillNonSellers)throw new Error('El padrón comercial cambió. Volvé a procesar los Excel para verificar los perfiles.');
   await stagePreview(pendingImport,importIssues);
   setImportIssues([]);setPendingImport(null);setSkipNonSellers(false);
  }catch(e){notify.error(errorMessage(e,'No se pudo preparar la importación.'));}
  finally{setBusy(false);}
 };
 const save=async(confirmed=false)=>{
  if(!preview?.length||busy)return;
  try{
   setBusy(true);
   // Always recheck in Supabase before writing, including when imported from another session.
   const scopes=uniqueImportScopes(preview);
   const found=await getImportScopeCounts(scopes);
   const duplicates=found.filter(scope=>scope.records>0).map(({visit_date,branch,sales_force})=>({visit_date,branch,sales_force}));
   if(duplicates.length&&!confirmed){
    setDuplicateScopes(duplicates);
    setConfirmReplace(true);
    return;
   }
   // Comparar con el padrón actual antes de intentar escribir. La RPC valida nombre, ID, sucursal y fuerza.
   const {data:master,error:masterError}=await supabase.from('category_commercial_personnel').select('people').eq('id',1).maybeSingle();
   if(masterError)throw masterError;
   const currentPeople=Array.isArray(master?.people)?master!.people as Person[]:[];
   if(omittedIssues.length){
    const validOmissions=omittedIssues.every(issue=>{
     const matches=currentPeople.filter(p=>norm(p.name)===norm(issue.name));
     return matches.length>0&&matches.every(p=>Boolean(p.role)&&norm(p.role)!=='VENDEDOR');
    });
    if(!validOmissions)throw new Error('El padrón cambió para un perfil omitido. Volvé a importar los Excel y revisá la advertencia.');
   }
   const mismatches=new Map<string,string>();
   for(const row of preview){
    const key=[row.branch,row.sales_force,row.seller_id,row.seller_name].join('|');
    if(mismatches.has(key))continue;
    const sameId=currentPeople.filter(p=>norm(p.role)==='VENDEDOR'&&p.branch===row.branch&&p.force===row.sales_force&&Number(p.id)===row.seller_id);
    const exact=sameId.some(p=>clean(p.name).toUpperCase()===clean(row.seller_name).toUpperCase());
    if(exact)continue;
    const sameName=currentPeople.find(p=>norm(p.role)==='VENDEDOR'&&p.branch===row.branch&&p.force===row.sales_force&&norm(p.name)===norm(row.seller_name));
    const expected=sameId.length?'Nombre registrado: '+sameId.map(p=>p.name).join(' / '):sameName?'ID registrado: '+sameName.id:'No figura en este equipo';
    mismatches.set(key,'ID '+row.seller_id+' · '+row.seller_name+' · '+row.branch+' / '+row.sales_force+' · '+expected);
   }
   if(mismatches.size){
    setMissingNames([...mismatches.values()].sort((a,b)=>a.localeCompare(b,'es')));
    notify.error(mismatches.size+' vendedor(es) no coinciden con Personal comercial. Revisá el detalle.');
    return;
   }
   const {error}=await supabase.rpc('replace_category_sigo_days',{p_rows:preview,p_confirm_replace:confirmed});
   if(error)throw error;onDataChanged?.();
   // Verificar de forma indexada únicamente las fechas y equipos de la importación.
   const expectedByScope=new Map<string,number>();
   for(const row of preview){
    const key=[row.visit_date,row.branch,row.sales_force].join('|');
    expectedByScope.set(key,(expectedByScope.get(key)??0)+1);
   }
   const verified=await getImportScopeCounts(scopes);
   for(const scope of verified){
    const key=[scope.visit_date,scope.branch,scope.sales_force].join('|');
    const expected=expectedByScope.get(key)??0;
    if(scope.records!==expected)throw new Error('La escritura terminó, pero no se pudo verificar '+scope.branch+' / '+scope.sales_force+' el '+displayDate(scope.visit_date)+': '+scope.records+' de '+expected+' registros. Revisá los datos antes de reintentar.');
   }
   if(verified.length!==scopes.length)throw new Error('La escritura terminó, pero faltan fechas en la verificación. Revisá Supabase antes de reintentar.');
   const groups=new Map<string,{branch:string;force:string}>();
   for(const scope of scopes)groups.set(scope.branch+'|'+scope.sales_force,{branch:scope.branch,force:scope.sales_force});
   void reloadTeamCounts().catch(()=>{});
   for(const scope of scopes){for(const key of historyCache.current.keys())if(key.startsWith(scope.branch+'|')&&key.endsWith('|'+scope.visit_date.slice(0,7)))historyCache.current.delete(key);}
   const first=preview[0];
   const targetMonth=first.visit_date.slice(0,7);
   activeTeamId.current=TEAM_CARDS.find(team=>team.branch===first.branch&&(team.force==='all'||team.force===first.sales_force))?.id??activeTeamId.current;
   setSelectedBranch(first.branch);setSelectedForce('all');setColumnFilters({});setQuery('');
   try{
    if(targetMonth!==selectedMonth)setSelectedMonth(targetMonth);
    else if(first.branch===selectedBranch&&selectedForce==='all')await reloadHistory();
   }catch(e){notify.error('Los horarios se guardaron, pero no se pudo actualizar la tabla. Recargá la página.');}
   const savedCount=preview.length;
   const labels=[...groups.values()].map(group=>TEAM_CARDS.find(team=>team.branch===group.branch&&(team.force===group.force||team.force==='all'))?.name??group.branch);
   setPreview(null);setFiles([]);setDuplicateScopes([]);setConfirmReplace(false);setOmittedIssues([]);
   notify.success(savedCount+' registros verificados en Supabase · '+[...new Set(labels)].join(', ')+'.');
  }catch(e){notify.error(errorMessage(e,'No se pudo guardar el histórico.'));}
  finally{setBusy(false);}
 };
 const correctionKey=(row:Daily)=>[row.visit_date,row.branch,row.sales_force,row.seller_name].join('|');
 const canEditRow=(row:Daily)=>!branchScope||(
  ['admin','jdv','supervisor'].includes(branchScope.editorRole)&&
  row.branch===branchScope.branch&&
  (branchScope.force==='all'||row.sales_force===branchScope.force)
 );
 const updateCorrection=async(row:Daily,patch:Partial<Pick<Daily,'corrected_start'|'corrected_end'|'reason'|'comments'>>)=>{
  if(pdvWriteLock.current)return;
  if(preview){notify.error('Guardá o descartá el Excel pendiente antes de editar correcciones.');return;}
  const key=correctionKey(row);
  const next={...row,...patch};
  localWriteUntil.current=Date.now()+2200;
  setSavingCorrection(key);
  const field=Object.keys(patch)[0] as CorrectionField;
  const {data,error}=await supabase.rpc('sigo_update_correction',{
   p_date:row.visit_date,p_branch:row.branch,p_force:row.sales_force,
   p_seller:row.seller_name,p_field:field,p_expected:row[field]??null,p_value:patch[field]??null
  });
  if(error){notify.error(errorMessage(error,'No se pudo guardar la corrección.'));setSavingCorrection(null);return;}
  if(!data){
   // A stale value must not block an explicit Enter/save. Refresh and retry once
   // against the latest field value, retaining the database audit trail.
   const {data:fresh,error:freshError}=await supabase.from('category_sigo_daily').select('*')
    .eq('visit_date',row.visit_date).eq('branch',row.branch).eq('sales_force',row.sales_force).eq('seller_name',row.seller_name).maybeSingle();
   if(!fresh){
    notify.error(errorMessage(freshError,'No se pudo actualizar el horario. Recargá la página.'));
   }else{
    const current=fresh as Daily;
    if(current[field]===patch[field]){
     setHistory(prev=>prev.map(item=>correctionKey(item)===key?current:item));
    }else{
     const {data:saved,error:retryError}=await supabase.rpc('sigo_update_correction',{
      p_date:row.visit_date,p_branch:row.branch,p_force:row.sales_force,
      p_seller:row.seller_name,p_field:field,p_expected:current[field]??null,p_value:patch[field]??null
     });
     if(retryError||!saved){
      notify.error(errorMessage(retryError,'El horario cambió nuevamente. Volvé a intentar.'));
      setHistory(prev=>prev.map(item=>correctionKey(item)===key?current:item));
     }else setHistory(prev=>prev.map(item=>correctionKey(item)===key?{...current,...patch}:item));
    }
   }
  }else setHistory(prev=>prev.map(item=>correctionKey(item)===key?next:item));
  historyCache.current.delete(currentScopeKey);onDataChanged?.();
  setSavingCorrection(null);
 };
 const togglePdvConsideration=async(row:Daily)=>{
  if(!allowPdvConsiderations||!canEditRow(row)||preview||busy||savingCorrection||pdvWriteLock.current)return;
  const key=correctionKey(row);
  const expected=row.pdv_considered===true;
  const next=!expected;
  pdvWriteLock.current=true;
  setSavingCorrection(key);
  localWriteUntil.current=Date.now()+2200;
  try{
   const {data,error}=await supabase.rpc('sigo_update_correction',{
    p_date:row.visit_date,p_branch:row.branch,p_force:row.sales_force,
    p_seller:row.seller_name,p_field:'pdv_considered',p_expected:String(expected),p_value:String(next)
   });
   if(error)throw error;
   for(const cacheKey of historyCache.current.keys()){
    if(cacheKey.startsWith(row.branch+'|')&&cacheKey.endsWith('|'+row.visit_date.slice(0,7)))historyCache.current.delete(cacheKey);
   }
   if(!data){
    await reloadHistory();
    onDataChanged?.();
    notify.warning('La consideración cambió en otra sesión. Revisá el valor actualizado.');
    return;
   }
   setHistory(previous=>previous.map(item=>correctionKey(item)===key?{...item,pdv_considered:next}:item));
   onDataChanged?.();
   notify.success(next?'PDV considerados para este día.':'Consideración de PDV quitada.');
  }catch(error){notify.error(errorMessage(error,'No se pudo guardar la consideración de PDV.'));}
  finally{pdvWriteLock.current=false;setSavingCorrection(null);}
 };
 const dataset=preview??history;
 const branchData=useMemo(()=>dataset.filter(item=>item.branch===selectedBranch),[dataset,selectedBranch]);
 const forces=useMemo(()=>[...new Set(personnel.filter(person=>norm(person.branch)===norm(selectedBranch)&&person.force).map(person=>person.force!))].sort((a,b)=>a.localeCompare(b,'es')),[personnel,selectedBranch]);
 const scopedData=useMemo(()=>branchData.filter(item=>(selectedForce==='all'||item.sales_force===selectedForce) && (preview!==null || item.visit_date.startsWith(selectedMonth))),[branchData,selectedForce,preview,selectedMonth]);
 const days=useMemo(()=>[...new Set(scopedData.map(item=>item.visit_date))].sort((a,b)=>a.localeCompare(b)),[scopedData]);
 const columns=[
  {key:'month',label:'Mes'},
  {key:'date',label:'Fecha'},
  {key:'supervisor',label:'Supervisor'},
  {key:'code',label:'Cod Vendedor'},
  {key:'seller',label:'Vendedor'},
  {key:'start',label:'Inicio'},
  {key:'end',label:'Fin'},
  {key:'hours',label:'Horario ruta'},
  {key:'missing',label:'PDVs Sin visitar'},
  {key:'correctStart',label:'Corregir inicio'},
  {key:'correctEnd',label:'Corregir fin'},
  {key:'reason',label:'Motivo'},
  {key:'comments',label:'Comentarios'},
 ];
 const cellValue=(item:Daily,key:string):string=>{
  const detail=sellerDetails.get(norm(item.seller_name));
  switch(key){
   case 'month':return new Intl.DateTimeFormat('es-AR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(item.visit_date+'T12:00:00Z'));
   case 'date':return displayDate(item.visit_date);
   case 'supervisor':return detail?.supervisor??'—';
   case 'code':return item.seller_id!==null?String(item.seller_id):detail?.code??'—';
   case 'seller':return item.seller_name;
   case 'start':return item.first_visit??'—';
   case 'end':return item.last_visit??'—';
   case 'hours':return workedHours(effectiveStart(item),effectiveEnd(item));
   case 'missing':return String(item.unvisited_clients);
   case 'correctStart':return item.corrected_start??'—';
   case 'correctEnd':return item.corrected_end??'—';
   case 'reason':return item.reason??'—';
   case 'comments':return item.comments??'—';
   default:return '';
  }
 };
 const baseRows=useMemo(()=>scopedData.filter(item=>!deferredQuery||norm(item.seller_name).includes(norm(deferredQuery))),[scopedData,deferredQuery]);
 const matches=(item:Daily,key:string)=>!columnFilters[key]?.length||columnFilters[key].includes(cellValue(item,key));
 const shown=useMemo(()=>baseRows.filter(item=>columns.every(col=>matches(item,col.key))).sort((a,b)=>{
  if(sortColumn){
   const left=sortColumn==='date'?a.visit_date:cellValue(a,sortColumn);
   const right=sortColumn==='date'?b.visit_date:cellValue(b,sortColumn);
   const comp=sortColumn==='missing'||sortColumn==='code'?Number(left)-Number(right):left.localeCompare(right,'es',{numeric:true});
   if(comp)return sortDirection==='asc'?comp:-comp;
  }
  return a.visit_date.localeCompare(b.visit_date)||a.seller_name.localeCompare(b.seller_name,'es');
 }),[baseRows,columnFilters,sortColumn,sortDirection,sellerDetails]);
 const visibleRows=useMemo(()=>shown.slice(0,visibleLimit),[shown,visibleLimit]);
 const options=useMemo(()=>activeColumn?[...new Set(baseRows.filter(item=>columns.every(col=>col.key===activeColumn||matches(item,col.key))).map(item=>cellValue(item,activeColumn)))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true})):[],[activeColumn,baseRows,columnFilters,sellerDetails]);
 const visibleOptions=options.filter(value=>norm(value).includes(norm(filterSearch)));
 const selectedDraft=draftSelection??(activeColumn&&columnFilters[activeColumn]?.length?options.filter(value=>columnFilters[activeColumn].includes(value)):options);
 const openFilter=(key:string,button:HTMLButtonElement)=>{
  if(activeColumn===key){setActiveColumn(null);return;}
  const rect=button.getBoundingClientRect();
  const panelWidth=310;
  setFilterPosition({
   top:Math.max(8,Math.min(rect.bottom+6,window.innerHeight-420)),
   left:Math.max(8,Math.min(rect.left,window.innerWidth-panelWidth-8)),
  });
  setActiveColumn(key);setFilterSearch('');
  setDraftSelection(null); // Las opciones se calculan una vez al renderizar el filtro abierto.
 };
 const closeFilter=()=>{setActiveColumn(null);setFilterSearch('');setDraftSelection(null);};
 const applyFilter=()=>{
  if(!activeColumn)return;
  const chosen=selectedDraft;
  setColumnFilters(old=>({...old,[activeColumn]:chosen.length===options.length?[]:chosen}));
  closeFilter();
 };
 const setSort=(direction:'asc'|'desc')=>{
  if(!activeColumn)return;
  setSortColumn(activeColumn);setSortDirection(direction);applyFilter();
 };
 const clearFilters=()=>{setColumnFilters({});closeFilter();};

 const totals=useMemo(()=>shown.reduce((a,r)=>({assigned:a.assigned+r.total_clients,visited:a.visited+r.visited_clients+(r.unvisited_clients-effectiveSigoUnvisited(r)),missing:a.missing+effectiveSigoUnvisited(r)}),{assigned:0,visited:0,missing:0}),[shown]);
 const months=useMemo(()=>[...new Set([selectedMonth,...scopedData.map(item=>item.visit_date.slice(0,7))])].sort((a,b)=>b.localeCompare(a)),[scopedData,selectedMonth]);
 const effectiveMonth=months.includes(averageMonth)?averageMonth:months[0]??'';
 const monthlyAverages=useMemo(()=>calculateSigoMonthlyAverages(scopedData,personnel,effectiveMonth,{branch:selectedBranch,force:selectedForce}),[scopedData,effectiveMonth,personnel,selectedBranch,selectedForce]);
 const exportGeneral=async()=>{
  if(!canExportGeneral||generalExportLock.current||busy||preview||files.length||savingCorrection||!effectiveMonth)return;
  const month=effectiveMonth;
  generalExportLock.current=true;setExportingGeneral(true);
  try{
   const {data,error}=await supabase.from('category_commercial_personnel').select('people').eq('id',1).maybeSingle();
   if(error)throw error;
   const people=(data as {people?:Person[]}|null)?.people;
   if(!Array.isArray(people)||!people.length)throw new Error('No se pudo cargar el personal comercial para la exportación general.');
   const sheets=await Promise.all(TEAM_CARDS.map(async team=>({
    name:team.id==='masivos'?'Corrientes Masivos':team.id==='refrigerados'?'Corrientes Refrigerados':team.name,
    rows:calculateSigoMonthlyAverages(await loadSigoRows(month,team),people,month,team)
   })));
   if(!sheets.some(sheet=>sheet.rows.length)){notify.warning('No hay promedios de horarios para el mes seleccionado.');return;}
   exportSigoGeneralMonthlyAverages(sheets,month);
  }catch(error){notify.error(errorMessage(error,'No se pudo exportar el Excel general.'));}
  finally{generalExportLock.current=false;setExportingGeneral(false);}
 };
 const averageColumns=[{key:'id',label:'Cod vendedor'},{key:'supervisor',label:'Supervisor'},{key:'seller',label:'Vendedor'},{key:'average',label:'Hora promedio'},{key:'daysToConsider',label:'Días a considerar'},{key:'unvisited',label:'PDV sin visitar (cálculo)'}];
 const averageValue=(item:(typeof monthlyAverages)[number],key:string):string=>{
  if(key==='id')return String(item.id);
  if(key==='supervisor')return item.supervisor;
  if(key==='seller')return item.seller;
  if(key==='daysToConsider')return String(item.daysToConsider);
  if(key==='unvisited')return String(item.unvisited);
  return item.days?formatDuration(Math.round(item.seconds/item.days)):'—';
 };
 const filteredAverages=monthlyAverages.filter(item=>averageColumns.every(col=>!averageFilters[col.key]?.length||averageFilters[col.key].includes(averageValue(item,col.key)))).sort((a,b)=>{
  if(averageSort){
   const left=averageValue(a,averageSort.key),right=averageValue(b,averageSort.key);
   const diff=averageSort.key==='daysToConsider'?a.daysToConsider-b.daysToConsider:averageSort.key==='unvisited'?a.unvisited-b.unvisited:left.localeCompare(right,'es',{numeric:true});
   if(diff)return averageSort.direction==='asc'?diff:-diff;
  }
  return a.seller.localeCompare(b.seller,'es');
 });
 const averageOptions=averageFilterColumn?[...new Set(monthlyAverages.filter(item=>averageColumns.every(col=>col.key===averageFilterColumn||!averageFilters[col.key]?.length||averageFilters[col.key].includes(averageValue(item,col.key)))).map(item=>averageValue(item,averageFilterColumn)))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true})):[];
 const openAverageFilter=(key:string,button:HTMLButtonElement)=>{
  if(averageFilterColumn===key){setAverageFilterColumn(null);return;}
  const rect=button.getBoundingClientRect();
  setAverageFilterPosition({top:Math.max(8,Math.min(rect.bottom+6,window.innerHeight-420)),left:Math.max(8,Math.min(rect.left,window.innerWidth-318))});
  const values=[...new Set(monthlyAverages.filter(item=>averageColumns.every(col=>col.key===key||!averageFilters[col.key]?.length||averageFilters[col.key].includes(averageValue(item,col.key)))).map(item=>averageValue(item,key)))];
  setAverageFilterDraft(averageFilters[key]?.length?values.filter(value=>averageFilters[key].includes(value)):values);
  setAverageFilterSearch('');setAverageFilterColumn(key);
 };
 const applyAverageFilter=()=>{
  if(!averageFilterColumn)return;
  setAverageFilters(old=>({...old,[averageFilterColumn]:averageFilterDraft.length===averageOptions.length?[]:averageFilterDraft}));
  setAverageFilterColumn(null);
 };
 const monthLabel=(month:string)=>new Intl.DateTimeFormat('es-AR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'));
 const datesInPreview=[...new Set(preview?.map(item=>item.visit_date)??[])];

 return <div className="mt-6">
  {!branchScope&&<div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
   {TEAM_CARDS.map(team=>{
    const active=selectedBranch===team.branch&&selectedForce===team.force;
    const total=Object.entries(teamCounts).reduce((sum,[key,count])=>{const [branch,force]=key.split('|');return sum+(branch===team.branch&&(team.force==='all'||team.force===force)?count:0);},0);
    const compactColor:Record<string,string>={
     masivos:'border-sky-300 bg-sky-50 text-sky-800',
     refrigerados:'border-blue-300 bg-blue-50 text-blue-800',
     chaco:'border-rose-300 bg-rose-50 text-rose-800',
     misiones:'border-green-300 bg-green-50 text-green-800',
     obera:'border-fuchsia-300 bg-fuchsia-50 text-fuchsia-800',
    };
    return <button key={team.id} type="button" aria-pressed={active}
     onClick={()=>selectTeam(team.id,team.branch,team.force)}
     className={'flex min-h-[88px] flex-col justify-center gap-1 rounded-2xl border px-5 text-left transition-all duration-200 motion-reduce:transition-none hover:shadow-sm '+compactColor[team.id]+(active?' ring-2 ring-offset-2 ring-current shadow-sm':'')}>
      <span className="text-sm font-semibold">{team.name}</span>
      <span className="text-[11px] opacity-70">{total} registros del mes</span>
     </button>;
   })}
  </div>}
  {!branchScope&&importIssues.length>0&&<div role="dialog" aria-modal="true" aria-labelledby="sigo-import-issues-title" className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
   <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-[24px] bg-white p-5 shadow-2xl sm:p-6">
    <h3 id="sigo-import-issues-title" className="text-lg font-semibold text-slate-900">Perfiles no reconocidos como vendedores ({importIssues.length})</h3>
    <p className="mt-2 text-sm leading-6 text-slate-600">Estos nombres aparecen en los Excel pero no se identificaron como vendedores únicos. Revisá su rol en Personal comercial antes de continuar.</p>
    <div className="mt-4 min-h-0 space-y-2 overflow-y-auto rounded-xl bg-amber-50 p-3">
     {importIssues.map((issue,index)=><div key={issue.file+'|'+issue.name+'|'+index} className="border-b border-amber-200/70 py-2 last:border-0">
      <p className="break-words text-sm font-medium text-slate-900">{issue.file} · {issue.name}</p>
      <p className="mt-1 text-xs text-slate-600">{issue.visits} visita(s) en el archivo</p>
      {issue.profiles.length?issue.profiles.map(p=><p key={p.id+'|'+p.role+'|'+p.branch} className="mt-1 text-xs text-slate-700">En Personal comercial: <strong>{p.role}</strong> · ID {p.id} · {p.name} · {p.branch}{p.force?' · '+p.force:''}</p>):
       <p className="mt-1 text-xs text-rose-700">No figura en Personal comercial. Revisar nombre y padrón.</p>}
      <p className={'mt-1 text-xs '+(issue.skippable?'text-emerald-800':'text-rose-700')}>{issue.skippable?'Se puede omitir (no es vendedor).':'Requiere revisión. No se puede omitir automáticamente.'}</p>
     </div>)}
    </div>
    <label className={'mt-4 flex items-center justify-between gap-4 rounded-xl border p-3 '+(importIssues.every(issue=>issue.skippable)?'cursor-pointer border-slate-200':'border-slate-200 bg-slate-50 opacity-60')}>
     <span className="min-w-0"><span className="block text-sm font-medium text-slate-900">Omitir perfiles que no son vendedores</span><span className="mt-1 block text-xs text-slate-500">Solo se omiten las visitas de los perfiles identificados arriba. Los vendedores válidos se mantienen.</span></span>
     <input type="checkbox" role="switch" aria-label="Omitir perfiles que no son vendedores" checked={skipNonSellers} disabled={!importIssues.every(issue=>issue.skippable)||busy} onChange={event=>setSkipNonSellers(event.target.checked)} className="peer sr-only"/>
     <span aria-hidden="true" className={'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 '+(skipNonSellers?'bg-emerald-600':'bg-slate-300')}><span className={'absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 '+(skipNonSellers?'translate-x-5':'')}/></span>
    </label>
    {importIssues.some(issue=>!issue.skippable)&&<p className="mt-2 text-xs text-rose-700">Hay nombres desconocidos o vendedores ambiguos. Debés corregirlos en el padrón o el archivo antes de guardar.</p>}
    <div className="mt-5 flex flex-wrap justify-end gap-2">
     <button type="button" onClick={()=>void navigator.clipboard.writeText(importIssues.map(i=>i.file+' · '+i.name+' · '+(i.profiles.map(p=>p.role+' (ID '+p.id+', '+p.branch+')').join(', ')||'No figura en padrón')).join('\n'))} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Copiar detalle</button>
     <button type="button" disabled={busy} onClick={discardUpload} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-700">Cancelar</button>
     <button type="button" disabled={busy||!skipNonSellers||!pendingImport?.length||importIssues.some(issue=>!issue.skippable)} onClick={()=>void acceptSkippedImport()} className="rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white transition-colors duration-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Continuar sin estos perfiles</button>
    </div>
   </div>
  </div>}
  {!branchScope&&missingNames.length>0&&<div role="dialog" aria-modal="true" aria-labelledby="sigo-missing-title" className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
   <div className="w-full max-w-lg rounded-[24px] bg-white p-6 shadow-2xl">
    
    <h3 id="sigo-missing-title" className="mt-2 text-xl font-semibold text-slate-950">Discrepancias de vendedores ({missingNames.length})</h3>
    <p className="mt-2 text-sm leading-6 text-slate-600">Estos vendedores no coinciden exactamente con el padrón actual por nombre, ID, sucursal o fuerza de ventas. Revisá los detalles y comparalos con <strong>Personal comercial</strong>. El archivo sigue en vista previa y no se guardó ningún dato.</p>
    <div className="mt-4 max-h-64 overflow-y-auto rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{missingNames.map(name=><div key={name} className="border-b border-amber-100 py-1.5 last:border-0">{name}</div>)}</div>
    <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" onClick={()=>void navigator.clipboard.writeText(missingNames.join('\n'))} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-700">Copiar detalle</button><button type="button" onClick={()=>setMissingNames([])} className="rounded-xl bg-slate-950 px-5 py-2.5 text-xs font-semibold text-white">Entendido</button></div>
   </div>
  </div>}
  {!branchScope&&confirmReplace&&<div role="dialog" aria-modal="true" aria-labelledby="sigo-duplicate-title" className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
   <div className="w-full max-w-lg rounded-[24px] bg-white p-6 shadow-2xl">
    
    <h3 id="sigo-duplicate-title" className="mt-2 text-xl font-semibold text-slate-950">¿Reemplazar los horarios existentes?</h3>
    <p className="mt-2 text-sm leading-6 text-slate-600">Estos días y equipos ya tienen información guardada. Si continuás, <strong>se reemplazarán todos sus registros</strong> por los resultados del Excel actual. Los demás días y equipos no se modificarán.</p>
    <div className="mt-4 max-h-48 overflow-y-auto rounded-xl bg-amber-50 p-3 text-xs text-amber-950">{duplicateScopes.map(scope=><div key={scope.visit_date+'|'+scope.branch+'|'+scope.sales_force} className="border-b border-amber-100 py-2 last:border-0">{displayDate(scope.visit_date)} · {scope.branch} · {scope.sales_force}</div>)}</div>
    <div className="mt-5 flex justify-end gap-2">
     <button type="button" disabled={busy} onClick={()=>setConfirmReplace(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700">Cancelar</button>
     <button type="button" disabled={busy} onClick={()=>void save(true)} className="rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{busy?'Guardando...':'Sí, reemplazar datos'}</button>
    </div>
   </div>
  </div>}
  <section className="overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-[0_16px_45px_rgba(15,23,42,.035)]">
  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-6">
   <div><h2 className="mt-1 text-2xl font-semibold tracking-tight">Horarios de vendedores</h2></div>
   <div className="flex items-center gap-2">
    {!branchScope&&<div className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700">
     <label className="inline-flex h-full cursor-pointer items-center gap-2 rounded-l-xl px-4 hover:bg-slate-50"><Upload className="h-4 w-4"/>{files.length?files.length+' Excel seleccionados':'Importar Excel SIGO'}<input type="file" multiple accept=".xlsx" className="sr-only" disabled={busy} onChange={e=>{const selected=Array.from(e.target.files??[]);e.target.value='';if(selected.length)void upload([...files,...selected]);}}/></label>
     {files.length>0&&<button type="button" aria-label="Quitar todos los archivos importados" title="Quitar todos" disabled={busy} onClick={discardUpload} className="flex h-full w-10 items-center justify-center rounded-r-xl border-l border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"><X className="h-4 w-4"/></button>}
    </div>}
    {!branchScope&&preview&&<button disabled={busy} onClick={()=>void save(false)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-medium text-white transition-colors duration-200 motion-reduce:transition-none hover:bg-emerald-700 disabled:opacity-50">{busy?<Loader2 className="h-4 w-4 animate-spin"/>:<Save className="h-4 w-4"/>}Guardar en Supabase</button>}
   </div>
  </div>
  {!branchScope&&files.length>0&&<div className="flex flex-wrap gap-2 border-b border-slate-200 px-6 py-3">{files.map((item,index)=><span key={item.name+'-'+index} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700">{item.name}<button type="button" aria-label={'Quitar '+item.name} disabled={busy} onClick={()=>void upload(files.filter((_,i)=>i!==index))} className="rounded text-slate-400 hover:text-red-600 disabled:opacity-40"><X className="h-3.5 w-3.5"/></button></span>)}</div>}
  {!branchScope&&preview&&<div role="status" className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-950">
   <p className="font-semibold">Excel procesado · PENDIENTE DE GUARDAR EN SUPABASE</p>
   <p className="mt-1">{preview.length} registros de vendedor/día · {datesInPreview.length} fechas. Verificá el equipo y período antes de guardar.</p>
   <p className="mt-2 font-medium">Equipos del Excel: {[...new Set(preview.map(item=>(TEAM_CARDS.find(team=>team.branch===item.branch&&(team.force===item.sales_force||team.force==='all'))?.name??item.branch)+' · '+item.sales_force+' · '+item.visit_date.slice(0,7)))].join(' / ')}</p>
   {omittedIssues.length>0&&<p className="mt-1 text-amber-900">{omittedIssues.length} perfil(es) no vendedor omitidos · {omittedIssues.reduce((total,issue)=>total+issue.visits,0)} visita(s) excluidas del guardado.</p>}
  </div>}
  <div className="sticky top-[72px] z-30 flex flex-wrap gap-2 border-b border-slate-200 bg-[#fafbfc] px-5 py-3" role="tablist" aria-label="Vistas de Horarios SIGO">
   <button type="button" role="tab" aria-selected={view==='daily'} onClick={()=>{setView('daily');setActiveColumn(null);}} className={'rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors duration-200 '+(view==='daily'?'bg-slate-950 text-white shadow-sm':'bg-white text-slate-600 hover:bg-slate-100')}>Detalle diario</button>
   <button type="button" role="tab" aria-selected={view==='averages'} onClick={()=>{setView('averages');setActiveColumn(null);}} className={'rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors duration-200 '+(view==='averages'?'bg-slate-950 text-white shadow-sm':'bg-white text-slate-600 hover:bg-slate-100')}>Promedios mensuales</button>
  </div>
  {view==='daily'&&<>
  <div className="grid grid-cols-2 border-b border-slate-200 md:grid-cols-4">{[['Días registrados',days.length],['Clientes asignados',totals.assigned],['Visitados (cálculo SIGO)',totals.visited],['Sin visitar (cálculo SIGO)',totals.missing]].map(([label,n])=><div key={label} className="border-r border-slate-100 px-6 py-4"><p className="text-[10px] uppercase text-slate-400">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{Number(n).toLocaleString('es-AR')}</p></div>)}</div>
  <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4">
   {!branchScope&&<RedcomSelect accent="neutral" aria-label="Fuerza de venta" value={selectedForce} onValueChange={value=>{setSelectedForce(value);setAverageMonth('');}} options={[{value:'all',label:'Todas las fuerzas de venta'},...forces.map(force=>({value:force,label:force}))]} className="h-10 min-w-[205px] w-auto rounded-xl text-xs"/>}
   <div className="relative min-w-[230px] flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar vendedor..." className="h-10 w-full rounded-xl border border-slate-200 bg-[#fafbfc] pl-9 pr-3 text-xs outline-none"/></div>
   {!branchScope&&<div className="flex items-center gap-2 text-xs text-slate-600"><span>Mes</span><CategoryMonthPicker label="Mes del histórico" value={selectedMonth} onChange={value=>{setSelectedMonth(value);setAverageMonth('');}}/></div>}
  </div>
  {scopedData.some(row=>row.pdv_considered)||allowPdvConsiderations?<p className="border-b border-sky-100 bg-sky-50/50 px-5 py-2 text-[11px] text-slate-600"><Check className="mr-1 inline h-3.5 w-3.5 text-sky-700"/> PDV considerados: el valor original se mantiene; para los cálculos cuenta como 0.</p>:null}
  {Object.values(columnFilters).some(values=>values.length>0)&&<div className="flex items-center justify-between border-b border-blue-100 bg-blue-50 px-5 py-2 text-[11px] font-medium text-blue-700"><span><Filter className="mr-1 inline h-3.5 w-3.5"/>Filtros activos · {shown.length} filas</span><button type="button" onClick={clearFilters} className="rounded-lg px-2 py-1 hover:bg-blue-100">Limpiar todos</button></div>}
  {activeColumn&&<ColumnFilterPopup
   label={columns.find(col=>col.key===activeColumn)?.label??activeColumn}
   position={filterPosition}
   options={options}
   selected={selectedDraft}
   search={filterSearch}
   onSearch={setFilterSearch}
   onSelected={setDraftSelection}
   onSort={setSort}
   onApply={applyFilter}
   onClose={closeFilter}
  />}
  <div ref={dailyScroll} onScroll={e=>{lastScroll.current.dailyTop=e.currentTarget.scrollTop;lastScroll.current.dailyLeft=e.currentTarget.scrollLeft;}} className="h-[min(78dvh,960px)] min-h-[520px] overflow-y-auto overflow-x-auto overscroll-contain border-t border-t-slate-200"><table className="w-full min-w-[1080px] table-fixed text-left text-[11px] xl:min-w-0">
   <colgroup>{[5,7,9,5,10,6,6,7,6,9,9,10,11].map((width,index)=><col key={columns[index].key} style={{width:width+'%'}}/>)}</colgroup>
    <thead className="sticky top-0 z-20 bg-[#f5f7fa] text-[10px] text-slate-500 shadow-[0_1px_0_#cbd5e1]"><tr>{columns.map(col=><th key={col.key} scope="col" aria-sort={sortColumn===col.key?(sortDirection==='asc'?'ascending':'descending'):'none'} className={"min-w-0 break-words px-1 py-2 font-medium "+(col.key==='correctStart'||col.key==='supervisor'?'border-l-2 border-l-slate-300 ':'')}><button type="button" onClick={event=>openFilter(col.key,event.currentTarget)} className={'flex w-full min-w-0 items-center justify-between gap-1 rounded-md px-0.5 py-1 text-left hover:bg-slate-200 '+(columnFilters[col.key]?.length?'text-blue-600':'')}><span className="min-w-0 break-words">{col.label}</span><ChevronDown className="h-3 w-3 shrink-0"/></button></th>)}</tr></thead>
   <tbody>{loading?Array.from({length:10},(_,index)=><tr key={'skeleton-'+index} className={index%2?'bg-slate-50':'bg-white'}>{columns.map(column=><td key={column.key} className="px-1.5 py-2.5"><div className="h-6 w-full min-w-[40px] rounded bg-slate-100 animate-pulse motion-reduce:animate-none"/></td>)}</tr>):visibleRows.map((item,i)=><tr key={correctionKey(item)} className={(i>0&&item.visit_date!==shown[i-1].visit_date?'border-t-[3px] border-t-slate-400 ':'border-t border-t-slate-100 ')+(item.reason?.trim()?'bg-amber-50 hover:bg-amber-100/70':i%2?'bg-slate-50/40':'bg-white')}>
    <td className="break-words px-1.5 py-2.5 font-medium capitalize text-slate-600">{new Intl.DateTimeFormat('es-AR',{month:'long',timeZone:'UTC'}).format(new Date(item.visit_date+'T12:00:00Z'))}</td>
    <td className="whitespace-nowrap px-1.5 py-2.5 font-medium tabular-nums text-slate-600">{displayDate(item.visit_date)}</td>
    <td className="break-words border-l-2 border-l-slate-300 px-1.5 py-2.5 text-slate-700">{sellerDetails.get(norm(item.seller_name))?.supervisor??'—'}</td>
    <td className="px-1.5 py-2.5 font-medium tabular-nums">{item.seller_id??'—'}</td>
    <td className="break-words px-1.5 py-2.5 font-medium text-slate-900">{item.seller_name}</td>
    <td className="px-1.5 py-2.5 font-medium tabular-nums">{item.first_visit??'—'}</td>
    <td className="px-1.5 py-2.5 font-medium tabular-nums">{item.last_visit??'—'}</td>
    <td className="px-1.5 py-2.5"><span className={"inline-flex rounded-lg px-2.5 py-1 font-semibold tabular-nums "+hoursColor(effectiveStart(item),effectiveEnd(item))}>{workedHours(effectiveStart(item),effectiveEnd(item))}</span></td>
    <td className="px-1.5 py-2.5"><div className="flex flex-wrap items-center gap-1">
     <span title={item.pdv_considered?'Valor original de SIGO · 0 para los cálculos':undefined} className={'rounded-lg px-2 py-1 font-semibold tabular-nums '+(item.pdv_considered?'bg-sky-100 text-sky-800':item.unvisited_clients?'bg-amber-50 text-amber-700':'bg-emerald-50 text-emerald-700')}>{item.unvisited_clients}</span>
     {allowPdvConsiderations?<button type="button" aria-pressed={item.pdv_considered===true} aria-label={(item.pdv_considered?'Quitar consideración de PDV':'Considerar PDV')+' · '+item.seller_name+' · '+displayDate(item.visit_date)} title={item.pdv_considered?'Quitar consideración (en los cálculos volverá a '+item.unvisited_clients+')':'Considerar día (0 PDV sin visitar para cálculos)'} disabled={!!preview||busy||!!savingCorrection} onClick={()=>void togglePdvConsideration(item)} className={'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600 disabled:opacity-50 motion-reduce:transition-none '+(item.pdv_considered?'border-sky-300 bg-sky-100 text-sky-700':'border-slate-200 bg-white text-slate-400 hover:bg-sky-50 hover:text-sky-700')}>{savingCorrection===correctionKey(item)&&pdvWriteLock.current?<Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"/>:<Check className="h-3.5 w-3.5"/>}</button>:item.pdv_considered?<Check aria-label="Día considerado" className="h-3.5 w-3.5 text-sky-700"/>:null}
    </div></td>
    <td className="min-w-0 border-l-2 border-l-slate-300 px-1 py-2"><SigoTimeInput value={item.corrected_start} disabled={!!preview||savingCorrection===correctionKey(item)||!canEditRow(item)} onSave={value=>void updateCorrection(item,{corrected_start:value})}/></td>
    <td className="min-w-0 px-1 py-2"><SigoTimeInput value={item.corrected_end} disabled={!!preview||savingCorrection===correctionKey(item)||!canEditRow(item)} onSave={value=>void updateCorrection(item,{corrected_end:value})}/></td>
    <td className="min-w-0 px-1 py-2"><RedcomSelect accent="neutral" aria-label={'Motivo '+item.seller_name+' '+displayDate(item.visit_date)} value={item.reason??'none'} disabled={!!preview||savingCorrection===correctionKey(item)||!canEditRow(item)} onValueChange={value=>void updateCorrection(item,{reason:value==='none'?null:value})} options={[{value:'none',label:'Sin motivo'},...REASONS.map(reason=>({value:reason,label:reason}))]} className={'h-9 w-full min-w-0 rounded-lg px-1.5 text-[11px] '+reasonClass(item.reason)}/></td>
    <td className="min-w-0 px-1 py-2"><div className="flex min-w-0 items-center gap-1"><SigoCommentInput value={item.comments} disabled={!!preview||savingCorrection===correctionKey(item)||!canEditRow(item)} onSave={value=>void updateCorrection(item,{comments:value})}/><SigoAuditButton row={item}/></div></td>
   </tr>)}</tbody>
  </table>{shown.length>visibleRows.length&&<div className="flex items-center justify-center gap-3 border-t border-slate-100 bg-white px-4 py-4 text-xs text-slate-500"><span>Mostrando {visibleRows.length} de {shown.length}</span><button type="button" onClick={()=>setVisibleLimit(limit=>limit+120)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50">Mostrar 120 más</button><button type="button" onClick={()=>setVisibleLimit(shown.length)} className="rounded-xl bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800">Ver todos</button></div>}{loading?null:!shown.length?<p className="p-12 text-center text-sm text-slate-400"><FileSpreadsheet className="mx-auto mb-2 h-6 w-6"/>No hay registros para mostrar.</p>:null}</div>
  </>}
  {view==='averages'&&<div className="bg-white">
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 px-6 py-6">
     <div>
      
      <h3 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">Promedio de horarios por vendedor</h3>
      <p className="mt-1 text-[11px] text-slate-500">Promedio de Horario ruta en los días con inicio y fin registrados. Los días sin horario válido no se incluyen.</p>
     </div>
     <div className="flex flex-wrap items-end gap-3"><button type="button" disabled={loading||busy||Boolean(preview)||!filteredAverages.length} onClick={()=>{try{exportSigoMonthlyAverages(filteredAverages,effectiveMonth,selectedBranch,selectedForce);}catch(error){notify.error(errorMessage(error,'No se pudo exportar el Excel.'));}}} className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-xs font-medium text-emerald-700 transition-colors duration-200 hover:bg-emerald-50 disabled:opacity-40"><Download className="h-4 w-4"/>Exportar Excel</button>
      {canExportGeneral&&<button type="button" disabled={exportingGeneral||busy||Boolean(preview)||files.length>0||Boolean(savingCorrection)||!effectiveMonth} onClick={()=>void exportGeneral()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 transition-colors duration-200 hover:bg-emerald-100 disabled:opacity-40" title="Exportar todas las sucursales del mes seleccionado en un solo Excel">{exportingGeneral?<Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none"/>:<FileSpreadsheet className="h-4 w-4"/>}{exportingGeneral?'Exportando…':'Exportar general'}</button>}
      <label className="text-[11px] font-semibold text-slate-600">Mes
      <RedcomSelect accent="neutral" aria-label="Mes de promedios" value={effectiveMonth} onValueChange={value=>{setAverageMonth(value);if(branchScope)setSelectedMonth(value);}} disabled={!months.length} options={months.map(month=>({value:month,label:monthLabel(month)}))} placeholder="Sin meses cargados" className="mt-1.5 h-10 min-w-[200px] rounded-xl text-xs"/>
     </label></div>
    </div>
    {Object.values(averageFilters).some(values=>values.length>0)&&<div className="flex items-center justify-between border-b border-blue-100 bg-blue-50 px-5 py-2 text-[11px] text-blue-700">
     <span>Filtros activos · {filteredAverages.length} vendedores</span><button type="button" onClick={()=>{setAverageFilters({});setAverageFilterColumn(null);}} className="font-semibold hover:underline">Limpiar todos</button>
    </div>}
    {averageFilterColumn&&<>
     <button type="button" aria-label="Cerrar filtro mensual" className="fixed inset-0 z-40 bg-transparent" onClick={()=>setAverageFilterColumn(null)}/>
     <div role="dialog" aria-label={'Filtrar '+averageColumns.find(col=>col.key===averageFilterColumn)?.label} className="fixed z-50 w-[310px] overflow-hidden rounded-xl border border-slate-200 bg-white text-xs shadow-[0_18px_45px_rgba(15,23,42,.2)]" style={{top:averageFilterPosition.top,left:averageFilterPosition.left}}>
      <div className="border-b border-slate-100 p-2">
       {(['asc','desc'] as const).map(direction=><button key={direction} type="button" onClick={()=>{setAverageSort({key:averageFilterColumn,direction});applyAverageFilter();}} className="w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100">{direction==='asc'?'Ordenar A a Z / Menor a mayor':'Ordenar Z a A / Mayor a menor'}</button>)}
      </div>
      <div className="px-3 pt-3"><div className="mb-2 font-semibold">Filtrar por valores</div>
       <div className="flex justify-between text-blue-600"><button type="button" onClick={()=>setAverageFilterDraft(averageOptions)}>Seleccionar todo</button><button type="button" onClick={()=>setAverageFilterDraft([])}>Borrar</button></div>
       <input aria-label="Buscar valores" value={averageFilterSearch} onChange={e=>setAverageFilterSearch(e.target.value)} placeholder="Buscar..." className="mt-3 h-9 w-full rounded-lg border border-slate-200 px-3 outline-none"/>
       <div className="my-3 max-h-48 overflow-y-auto">{averageOptions.filter(value=>norm(value).includes(norm(averageFilterSearch))).map(value=><label key={value} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 hover:bg-slate-50"><input type="checkbox" checked={averageFilterDraft.includes(value)} onChange={()=>setAverageFilterDraft(old=>old.includes(value)?old.filter(v=>v!==value):[...old,value])}/>{value}</label>)}</div>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 p-3"><button type="button" onClick={()=>setAverageFilterColumn(null)} className="rounded-lg border border-slate-200 px-4 py-2">Cancelar</button><button type="button" onClick={applyAverageFilter} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white">Aceptar</button></div>
     </div>
    </>}
    <div ref={averageScroll} onScroll={e=>{lastScroll.current.averageTop=e.currentTarget.scrollTop;lastScroll.current.averageLeft=e.currentTarget.scrollLeft;}} className="h-[min(78dvh,960px)] min-h-[520px] overflow-auto border-t border-t-slate-200">
     <table className="w-full min-w-[620px] text-left text-xs">
      <thead className="sticky top-0 z-20 bg-[#f5f7fa] text-[10px] font-semibold uppercase tracking-wider text-slate-500"><tr>{averageColumns.map(col=><th key={col.key} className={'px-3 py-2 '+(col.key==='supervisor'?'border-l-[3px] border-l-slate-400':'')}><button type="button" onClick={e=>openAverageFilter(col.key,e.currentTarget)} className={'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-slate-200 '+(averageFilters[col.key]?.length?'text-blue-600':'')}><span>{col.label}</span><ChevronDown className="h-3.5 w-3.5"/></button></th>)}</tr></thead>
      <tbody>{filteredAverages.map((item,index)=><tr key={item.id+'|'+item.seller} className={'border-t border-slate-100 '+(item.daysToConsider>0?'bg-amber-50 hover:bg-amber-100/70':index%2?'bg-slate-50/40':'bg-white')}>
       <td className="px-2.5 py-2.5 font-medium tabular-nums text-slate-600">{item.id}</td>
       <td className="border-l-[3px] border-l-slate-400 px-2.5 py-2.5 text-slate-700">{item.supervisor}</td>
       <td className="px-2.5 py-2.5 font-semibold text-slate-900">{item.seller}</td>
       <td className="px-2.5 py-2.5"><span className={'inline-flex rounded-lg px-2.5 py-1 font-semibold tabular-nums '+sigoHoursColor(item.days?item.seconds/item.days:null)}>{item.days?formatDuration(Math.round(item.seconds/item.days)):'—'}</span></td>
       <td className="px-2.5 py-2.5 text-right font-medium tabular-nums"><span className={item.daysToConsider>0?'inline-flex rounded-md bg-amber-200/70 px-2 py-1 text-amber-950':'text-slate-500'}>{item.daysToConsider}</span></td>
       <td className="px-2.5 py-2.5 text-right font-medium tabular-nums"><span className={'inline-flex rounded-md px-2 py-1 '+(item.unvisited>0?'bg-amber-100 text-amber-800':'bg-emerald-50 text-emerald-700')}>{item.unvisited.toLocaleString('es-AR')}</span></td>
      </tr>)}</tbody>
     </table>
     {!filteredAverages.length&&<p className="px-6 py-12 text-center text-xs text-slate-400">No hay vendedores para mostrar con los filtros actuales.</p>}
    </div>
  </div>}
 </section></div>;
}
