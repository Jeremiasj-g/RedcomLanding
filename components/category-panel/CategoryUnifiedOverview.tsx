'use client';
import {useCategoryColors} from '@/components/providers/CategoryColorsProvider';
import {categoryStyle,type CategoryColors} from '@/lib/categoryColors';
import {sigoHoursColor} from '@/lib/sigoHoursColor';
import {useEffect,useMemo,useRef,useState} from 'react';
import {AnimatePresence,motion,useReducedMotion} from 'framer-motion';
import {supabase} from '@/lib/supabaseClient';
import {notify,errorMessage} from '@/lib/notifications';
import type {CategoryPanelRow} from '@/lib/categoryPanelExcel';
import type {KpiProjection} from '@/lib/categoryKpiProjections';
import WorkCalendar,{useWorkCalendar} from '@/components/category-panel/WorkCalendar';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {CalendarDays,Download,ChevronDown,ChevronUp,Table2,Rows3} from 'lucide-react';
import {exportSellerCategoryPdf} from '@/lib/exportSellerCategoryPdf';
import SellerDataCalculations from '@/components/category-panel/SellerDataCalculations';
import {summarizeSigoReasons,type SigoReasonSummary} from '@/lib/categorySigoReasons';
import CategoriaCard from '@/components/categoria/CategoriaCard';
import CategoryGateOpportunityBadge from '@/components/categoria/CategoryGateOpportunityBadge';
import CategoriasFiltersBar from '@/components/categoria/CategoriasFiltersBar';
import CategoriasSummaryCards from '@/components/categoria/CategoriasSummaryCards';
import {getCategoriaByKey,normalizeCategoriaKey,type CategoriaKey} from '@/utils/categories';
import {FilterableCategoryTable,type FilterColumn} from '@/components/category-panel/CategoryColumnFilters';
import {fetchCategoryScaleConfig,type CategoryScaleMetric,type CategoryScaleGate} from '@/lib/categoryScale';
import {assessSellerCategory,getGateBlockedOpportunity,gateBreakdown,scoreByCategory,categoryRank,type CategoryAssessment,type SellerCategoryInput} from '@/lib/categoryReached';
import {fetchMonthlyConsiderations,hasMonthlyRecognition,type MonthlyConsideration} from '@/lib/categoryMonthlyConsiderations';
import {fetchSellerConsiderations,type SellerConsideration} from '@/lib/categorySellerConsiderations';
type Daily={visit_date:string;branch:string;sales_force:string;seller_id:number|null;seller_name:string;first_visit:string|null;last_visit:string|null;corrected_start:string|null;corrected_end:string|null;reason:string|null};
const branches=[
 {key:'corrientes_masivos',name:'Corrientes',branch:'CASA CENTRAL',force:'ESQUEMA 1'},
 {key:'corrientes_refrigerados',name:'Refrigerados',branch:'CASA CENTRAL',force:'ESQUEMA REGRIGERADOS'},
 {key:'chaco',name:'Chaco',branch:'SUCURSAL RESISTENCIA',force:'all'},
 {key:'misiones',name:'Misiones',branch:'SUCURSAL POSADAS',force:'all'},
 {key:'obera',name:'Oberá',branch:'SUCURSAL OBERA',force:'all'},
] as const;
const followingMonth=(v:string)=>{const [y,m]=v.split('-').map(Number),d=new Date(y,m,1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')};
const fmt=new Intl.NumberFormat('es-AR');
const money=new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:2});
const duration=(start:string|null,end:string|null)=>{
 if(!start||!end)return null;
 const seconds=(v:string)=>{const [h,m,s]=v.split(':').map(Number);return h*3600+m*60+(s||0)};
 const result=seconds(end)-seconds(start);
 return Number.isFinite(result)&&result>=0?result:null;
};
const displayDuration=(v:number)=>[Math.floor(v/3600),Math.floor(v%3600/60),Math.round(v%60)].map(x=>String(x).padStart(2,'0')).join(':');
function KpiColorBadge({value,label,colors,note}:{value:string;label:string|null;colors:CategoryColors;note?:string}){
 return <span title={note??label??'Sin evaluación'} aria-label={value+' · '+(note??label??'Sin evaluación')} style={label?categoryStyle(colors,label):undefined} className={'inline-flex w-fit max-w-full break-words rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums '+(label?'':'bg-slate-100 text-slate-500')}>{value}</span>;
}
function metricVisual(assessment:CategoryAssessment,token:string,ready:boolean){
 if(!ready)return {label:null,note:'Escala pendiente'};
 const lines=assessment.tiers.flatMap(t=>t.lines.filter(l=>l.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(token)).map(line=>({tier:t.label,line})));
 const match=lines.find(x=>x.line.passed===true);
 if(match)return {label:match.tier,note:match.line.scaleRule==='exempt'?'Exento · '+match.tier:match.line.considered?'Reconocido por consideración mensual · '+match.tier:match.tier};
 return {label:lines.length&&lines.every(x=>x.line.passed===false)?'PLAN DE MEJORA':null,note:undefined};
}
function AverageHoursBadge({average,loading}:{average?:{sum:number;days:number};loading:boolean}){
 const seconds=!loading&&average?.days?average.sum/average.days:null;
 return <span className={'inline-flex w-fit rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums '+sigoHoursColor(seconds)}>{loading?'Cargando…':seconds===null?'Sin datos':displayDuration(Math.round(seconds))}</span>;
}
type BranchScopeProps={scaleRevision?:number;customRevision?:number;monthlyRevision?:{month:string;version:number};sigoRevision?:number;mode?:'cards'|'detail';branchScope?:string;scopedDaily?:Daily[];scopedPersonnel?:Array<{id:number;name:string;branch:string;role:string;superior:string;force:string}>;scopedMetrics?:CategoryScaleMetric[];scopedGates?:CategoryScaleGate[];scopedConsiderations?:MonthlyConsideration[];scopedCustomScales?:SellerConsideration[];scopedTolerance?:number};
export default function CategoryUnifiedOverview({rows,projections,month,availableMonths,loadingMonth,mode='detail',branchScope,scopedDaily,scopedPersonnel,scopedMetrics,scopedGates,scopedConsiderations,scopedCustomScales,scopedTolerance,scaleRevision=0,customRevision=0,monthlyRevision,sigoRevision=0}:{rows:CategoryPanelRow[];projections:KpiProjection[];month:string;onMonthChange?:(month:string)=>void;availableMonths:string[];loadingMonth:boolean}&BranchScopeProps){
 const {colors:categoryColors}=useCategoryColors();
 const [daily,setDaily]=useState<Daily[]>([]);
 const [monthlyConsiderations,setMonthlyConsiderations]=useState<MonthlyConsideration[]>([]);
 const monthlyCache=useRef(new Map<string,MonthlyConsideration[]>());
 const dailyCache=useRef(new Map<string,Daily[]>());
 useEffect(()=>{if(monthlyRevision?.month)monthlyCache.current.delete((branchScope??'all')+':'+monthlyRevision.month);},[monthlyRevision,branchScope]);
 useEffect(()=>{dailyCache.current.clear();},[sigoRevision]);
 useEffect(()=>{
  if(scopedConsiderations){setMonthlyConsiderations(scopedConsiderations);return;}
  if(!month){setMonthlyConsiderations([]);return;}
  const key=(branchScope??'all')+':'+month;const cached=monthlyCache.current.get(key);if(cached){setMonthlyConsiderations(cached);return;}
  let live=true;
  void fetchMonthlyConsiderations(month,branchScope).then(records=>{if(live){monthlyCache.current.set(key,records);setMonthlyConsiderations(records);}})
   .catch(e=>{if(live)notify.error(errorMessage(e,'No se pudieron consultar las consideraciones del mes.'));});
  return()=>{live=false;};
 },[month,branchScope,scopedConsiderations,monthlyRevision]);
 const considerationMap=useMemo(()=>new Map(monthlyConsiderations.map(r=>[r.branch_key+':'+r.seller_id,r])),[monthlyConsiderations]);
 const considerationFor=(key:string,id:number)=>considerationMap.get(key+':'+id)??null;
 const [customScales,setCustomScales]=useState<SellerConsideration[]>([]);
 const [customScalesLoaded,setCustomScalesLoaded]=useState(false);
 useEffect(()=>{
  if(scopedCustomScales){setCustomScales(scopedCustomScales);setCustomScalesLoaded(true);return;}
  let live=true;setCustomScalesLoaded(false);
  void fetchSellerConsiderations(branchScope).then(records=>{if(live){setCustomScales(records);setCustomScalesLoaded(true);}}).catch(e=>{if(live)notify.error(errorMessage(e,'No se pudieron cargar las escalas personalizadas.'));});
  return()=>{live=false;};
 },[branchScope,scopedCustomScales,customRevision]);
 const customScaleMap=useMemo(()=>new Map(customScales.map(r=>[r.branch_key+':'+r.seller_id,r])),[customScales]);
 const customScaleFor=(key:string,id:number)=>customScaleMap.get(key+':'+id)??null;
 const [loading,setLoading]=useState(!branchScope);
 const [branchTab,setBranchTab]=useState<string>(branchScope??'corrientes_masivos');
 const [search,setSearch]=useState('');
 const [overviewDisplay,setOverviewDisplay]=useState<'summary'|'spreadsheet'>('summary');
 const [expandedSeller,setExpandedSeller]=useState<string|null>(null);
 const reducedMotion=useReducedMotion();
 useEffect(()=>{setExpandedSeller(null);},[month,search,branchScope]);
 const [cardQuery,setCardQuery]=useState('');
 const [cardCategory,setCardCategory]=useState<CategoriaKey|'ALL'>('ALL');
 const [cardSupervisor,setCardSupervisor]=useState<string>('ALL');
 const [detail,setDetail]=useState<{name:string;branch:string;input:SellerCategoryInput;projectedCategory:string|null;sellerId:number;branchKey:string;row:CategoryPanelRow|null}|null>(null);
 const [scaleMetrics,setScaleMetrics]=useState<CategoryScaleMetric[]>([]);
 const [scaleGates,setScaleGates]=useState<CategoryScaleGate[]>([]);
 const [refrigeratedScale,setRefrigeratedScale]=useState<{metrics:CategoryScaleMetric[];gates:CategoryScaleGate[];tolerance:number}|null>(null);
 const [percentTolerance,setPercentTolerance]=useState(1);
 const [generalScaleLoaded,setScaleLoaded]=useState(Boolean(branchScope));
 const scaleLoaded=generalScaleLoaded&&customScalesLoaded;
 useEffect(()=>{
  if(branchScope){setScaleMetrics(scopedMetrics??[]);setScaleGates(scopedGates??[]);setPercentTolerance(scopedTolerance??1);setScaleLoaded(true);return;}
  let active=true;void Promise.all([fetchCategoryScaleConfig('general'),fetchCategoryScaleConfig('refrigerados')]).then(([general,refrigerados])=>{if(active){setScaleMetrics(general.metrics);setScaleGates(general.gates);setPercentTolerance(general.settings.percentTolerance);setRefrigeratedScale({metrics:refrigerados.metrics,gates:refrigerados.gates,tolerance:refrigerados.settings.percentTolerance});setScaleLoaded(true);}}).catch(error=>notify.error(errorMessage(error,'No se pudieron cargar las escalas.')));
  return()=>{active=false;};
 },[branchScope,scopedMetrics,scopedGates,scopedTolerance,scaleRevision]);
 const scaleFor=(key:string)=>!branchScope&&key==='corrientes_refrigerados'&&refrigeratedScale
  ?{metrics:refrigeratedScale.metrics,gates:refrigeratedScale.gates,tolerance:refrigeratedScale.tolerance}
  :{metrics:scaleMetrics,gates:scaleGates,tolerance:percentTolerance};
 const {counts,excluded,loading:calendarLoading,toggle}=useWorkCalendar(month);
 const [personnel,setPersonnel]=useState<Array<{id:number;name:string;branch:string;role:string;superior:string;force:string}>>([]);
 useEffect(()=>{
  if(branchScope){setPersonnel(scopedPersonnel??[]);return;}
  void supabase.from('category_commercial_personnel').select('people').eq('id',1).maybeSingle().then(({data,error})=>{if(error)notify.error(errorMessage(error,'No se pudo cargar Personal comercial.'));else setPersonnel(Array.isArray(data?.people)?(data?.people??[]):[]);});
 },[branchScope,scopedPersonnel]);
 useEffect(()=>{
  if(branchScope){setDaily(scopedDaily??[]);setLoading(false);return;}
  if(!month){setLoading(false);setDaily([]);return;}
  const cached=dailyCache.current.get(month);if(cached){setDaily(cached);setLoading(false);return;}
  let active=true;setLoading(true);setDaily([]);
  (async()=>{
   const records:Daily[]=[];let offset=0;
   while(active){
    const {data,error}=await supabase.from('category_sigo_daily').select('visit_date,branch,sales_force,seller_id,seller_name,first_visit,last_visit,corrected_start,corrected_end,reason').gte('visit_date',month+'-01').lt('visit_date',followingMonth(month)+'-01').order('visit_date').range(offset,offset+999);
    if(error)throw error;
    records.push(...(data??[]) as Daily[]);
    if((data??[]).length<1000)break;offset+=1000;
   }
   if(active){dailyCache.current.set(month,records);setDaily(records);}
  })().catch(e=>{if(active)notify.error(errorMessage(e,'No se pudieron cargar los horarios del mes.'));}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[month,branchScope,scopedDaily,sigoRevision]);
 const stats=useMemo(()=>{
  const group=new Map<string,{sum:number;days:number}>();
  for(const day of daily){
   if(day.seller_id===null||day.reason)continue;
   const branch=branches.find(b=>b.branch===day.branch&&(b.force==='all'||b.force===day.sales_force));
   if(!branch)continue;
   const value=duration(day.corrected_start??day.first_visit,day.corrected_end??day.last_visit);
   if(value===null)continue;
   const key=branch.key+':'+day.seller_id;
   const prev=group.get(key)??{sum:0,days:0};prev.sum+=value;prev.days++;group.set(key,prev);
  }
  return group;
 },[daily]);
 const consideredDays=useMemo(()=>{
  const datesBySeller=new Map<string,Set<string>>();
  for(const day of daily){
   if(day.seller_id===null||!day.reason?.trim()||!day.visit_date.startsWith(month+'-'))continue;
   const branch=branches.find(b=>b.branch===day.branch&&(b.force==='all'||b.force===day.sales_force));
   if(!branch)continue;
   const key=branch.key+':'+day.seller_id;
   const dates=datesBySeller.get(key)??new Set<string>();dates.add(day.visit_date);datesBySeller.set(key,dates);
  }
  return new Map([...datesBySeller].map(([key,dates])=>[key,dates.size]));
 },[daily,month]);
 const byProjection=useMemo(()=>new Map(projections.map(p=>[p.branch_key+':'+p.seller_id,p])),[projections]);
 const sellers=useMemo(()=>personnel.filter(p=>p.role?.toUpperCase()==='VENDEDOR'),[personnel]);
 const filtered=useMemo(()=>rows.filter(r=>(!branchScope||r.branchKey===branchScope)&&(r.sellerName+' '+r.branchLabel+' '+r.sellerId+' '+r.sector).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').includes(search.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es'))),[rows,search,branchScope]);
 const overviewColumns:FilterColumn<CategoryPanelRow>[]=useMemo(()=>[
  {key:'branch',label:'Sucursal',value:r=>r.branchLabel},{key:'sector',label:'Sector',value:r=>String(r.sector)},{key:'id',label:'ID',value:r=>String(r.sellerId)},
  {key:'seller',label:'Vendedor',value:r=>r.sellerName},{key:'visited',label:'Visitados',value:r=>String(r.visitados)},
  {key:'distance',label:'Venta distancia',value:r=>String(r.ventaDistancia)},{key:'pdv',label:'Venta PDV',value:r=>String(r.ventaPdv)},
  {key:'planned',label:'Visitas planeadas',value:r=>String(r.visitasPlaneadas)},
  {key:'billing',label:'Facturación',value:r=>money.format(r.importeFinalFacturado)},
  {key:'invoices',label:'Facturas',value:r=>String(r.cntFac)},
  {key:'daily',label:'Facturación diaria',value:r=>counts.elapsed>0?money.format(r.importeFinalFacturado/counts.elapsed):'—'},
  {key:'projected',label:'Categoría proyectada',value:r=>byProjection.get(r.branchKey+':'+r.sellerId)?.projected_category??'—'},
  {key:'pop',label:'POP',value:r=>String(byProjection.get(r.branchKey+':'+r.sellerId)?.pop_percentage??'—')},
  {key:'exhibition',label:'Exhibición',value:r=>String(byProjection.get(r.branchKey+':'+r.sellerId)?.exhibition_percentage??'—')},
  {key:'coverage',label:'Cobertura',value:r=>String(byProjection.get(r.branchKey+':'+r.sellerId)?.coverage_percentage??'—')},
  {key:'volume',label:'Volumen',value:r=>String(byProjection.get(r.branchKey+':'+r.sellerId)?.volume_percentage??'—')},
  {key:'hours',label:'Horario promedio',value:r=>{const avg=stats.get(r.branchKey+':'+r.sellerId);return loading?'Cargando…':avg?displayDuration(Math.round(avg.sum/avg.days)):'Sin datos';}},
  {key:'days',label:'Días válidos',value:r=>String(stats.get(r.branchKey+':'+r.sellerId)?.days??0)}
 ],[byProjection,stats,counts.elapsed,loading]);

 const opportunityReady=scaleLoaded&&!loading&&!loadingMonth&&!calendarLoading&&Boolean(month)&&availableMonths.includes(month)&&(
  branchScope
   ?scopedDaily===daily&&scopedMetrics===scaleMetrics&&scopedGates===scaleGates&&scopedConsiderations===monthlyConsiderations&&scopedCustomScales===customScales
   :monthlyCache.current.get('all:'+month)===monthlyConsiderations&&dailyCache.current.get(month)===daily
 );
 const opportunityFor=(assessment:CategoryAssessment|null)=>opportunityReady&&assessment?getGateBlockedOpportunity(assessment):null;
 const assessmentForRow=(row:CategoryPanelRow)=>{
  if(!scaleLoaded)return null;
  const key=row.branchKey+':'+row.sellerId;
  const projection=byProjection.get(key),average=stats.get(key);
  const input:SellerCategoryInput={
   dailyBilling:counts.elapsed>0?row.importeFinalFacturado/counts.elapsed:null,
   efficiency:row.visitados>0?row.cntFac/row.visitados*100:null,
   effectiveness:row.visitasPlaneadas>0?row.visitados/row.visitasPlaneadas*100:null,
   pop:projection?.pop_percentage??null,exhibition:projection?.exhibition_percentage??null,
   volume:projection?.volume_percentage??null,coverage:projection?.coverage_percentage??null,
   routeHours:average?average.sum/average.days/3600:null};
  const scale=scaleFor(row.branchKey);
  return assessSellerCategory(input,scale.metrics,scale.gates,projection?.projected_category??null,considerationFor(row.branchKey,row.sellerId),scale.tolerance,customScaleFor(row.branchKey,row.sellerId));
 };
 const categoryForRow=(row:CategoryPanelRow)=>assessmentForRow(row)?.label??'Cargando…';
 const compactColumns:FilterColumn<CategoryPanelRow>[]=useMemo(()=>[
  {key:'seller',label:'Vendedor',value:r=>r.sellerName},
  {key:'category',label:'Categoría alcanzada',value:r=>categoryForRow(r)},
  {key:'consideredDays',label:'Días considerados',value:r=>loading?'—':String(consideredDays.get(r.branchKey+':'+r.sellerId)??0)},
  {key:'billing',label:'Facturación',value:r=>money.format(r.importeFinalFacturado)},
  {key:'visited',label:'PDVs visitados',value:r=>String(r.visitados)},
  {key:'hours',label:'Horario promedio',value:r=>{const avg=stats.get(r.branchKey+':'+r.sellerId);return loading?'Cargando…':avg?displayDuration(Math.round(avg.sum/avg.days)):'Sin datos';}},
  {key:'actions',label:'Detalle',value:()=>'Ver detalle'},
 ],[byProjection,stats,consideredDays,loading,scaleMetrics,scaleGates,scaleLoaded,counts.elapsed,percentTolerance,considerationMap,customScaleMap,refrigeratedScale]);
 const summaryRows=filtered;
 const openSellerDetails=(row:CategoryPanelRow)=>{
  const key=row.branchKey+':'+row.sellerId;
  const projection=byProjection.get(key);
  const average=stats.get(key);
  const input:SellerCategoryInput={
   dailyBilling:counts.elapsed>0?row.importeFinalFacturado/counts.elapsed:null,
   efficiency:row.visitados>0?row.cntFac/row.visitados*100:null,
   effectiveness:row.visitasPlaneadas>0?row.visitados/row.visitasPlaneadas*100:null,
   pop:projection?.pop_percentage??null,
   exhibition:projection?.exhibition_percentage??null,
   volume:projection?.volume_percentage??null,
   coverage:projection?.coverage_percentage??null,
   routeHours:average?average.sum/average.days/3600:null,
  };
  setDetail({name:row.sellerName,branch:branches.find(b=>b.key===row.branchKey)?.name??row.branchLabel,
    input,projectedCategory:projection?.projected_category??null,sellerId:row.sellerId,branchKey:row.branchKey,row});
 };
 const branchRows=useMemo(()=>sellers.filter(p=>{const b=branches.find(item=>item.key===(branchScope??branchTab));return !!b&&p.branch===b.branch&&(b.force==='all'||p.force===b.force)}).sort((a,b)=>a.superior.localeCompare(b.superior,'es')||a.id-b.id),[sellers,branchTab]);
 const cardScope=branchScope??branchTab;
 const categoryCards=branchRows.map(person=>{
   const row=rows.find(item=>item.branchKey===cardScope&&item.sellerId===person.id)??null;
   const extra=byProjection.get(cardScope+':'+person.id);
   const average=stats.get(cardScope+':'+person.id);
   const input:SellerCategoryInput={
     dailyBilling:row&&counts.elapsed>0?row.importeFinalFacturado/counts.elapsed:null,
     efficiency:row&&row.visitados>0?row.cntFac/row.visitados*100:null,
     effectiveness:row&&row.visitasPlaneadas>0?row.visitados/row.visitasPlaneadas*100:null,
     pop:extra?.pop_percentage??null,exhibition:extra?.exhibition_percentage??null,
     volume:extra?.volume_percentage??null,coverage:extra?.coverage_percentage??null,
     routeHours:average?average.sum/average.days/3600:null
   };
   const scale=scaleFor(cardScope);
   const assessment=assessSellerCategory(input,scale.metrics,scale.gates,extra?.projected_category??null,considerationFor(cardScope,person.id),scale.tolerance,customScaleFor(cardScope,person.id));
   const categoriaKey=assessment.status==='pending'?'PLAN_MEJORA' as const:normalizeCategoriaKey(assessment.label);
   return {person,row,extra,input,assessment,categoriaKey,
     vendedor:person.name,Supervisor:person.superior??'',id:cardScope+':'+person.id};
 });
 const supervisors=Array.from(new Set(categoryCards.map(c=>c.Supervisor).filter(Boolean)))
   .sort((a,b)=>a.localeCompare(b,'es'));
 const filteredCards=categoryCards.filter(card=>{
   const query=cardQuery.trim().toLocaleLowerCase('es');
   return (!query||(card.vendedor+' '+card.person.id).toLocaleLowerCase('es').includes(query))
     &&(cardCategory==='ALL'||card.categoriaKey===cardCategory)
     &&(cardSupervisor==='ALL'||card.Supervisor===cardSupervisor);
 });
 const branchColumns:FilterColumn<(typeof sellers)[number]>[]=useMemo(()=>{
  const get=(p:(typeof sellers)[number])=>{const r=rows.find(row=>row.branchKey===branchTab&&row.sellerId===p.id);const extra=byProjection.get(branchTab+':'+p.id);const avg=stats.get(branchTab+':'+p.id);return {r,extra,avg};};
  return [
   {key:'supervisor',label:'Supervisor',value:p=>p.superior||'Sin supervisor'},
   {key:'seller',label:'N° vendedor · Vendedor',value:p=>p.id+' · '+p.name},
   {key:'hours',label:'Horario promedio',value:p=>{const {avg}=get(p);return loading?'Cargando…':avg?displayDuration(Math.round(avg.sum/avg.days)):'Sin datos';}},
   {key:'volume',label:'Obj. Volumen alcanzado',value:p=>String(get(p).extra?.volume_percentage??'—')},
   {key:'coverage',label:'Obj. Cobertura alcanzado',value:p=>String(get(p).extra?.coverage_percentage??'—')},
   {key:'effectiveness',label:'% Efectividad',value:p=>{const {r}=get(p);return r&&r.visitasPlaneadas>0?(r.visitados/r.visitasPlaneadas*100).toFixed(2)+'%':'—';}},
   {key:'efficiency',label:'% Eficiencia',value:p=>{const {r}=get(p);return r&&r.visitados>0?(r.cntFac/r.visitados*100).toFixed(2)+'%':'—';}},
   {key:'pop',label:'% POP',value:p=>String(get(p).extra?.pop_percentage??'—')},
   {key:'exhibition',label:'% Exhibición',value:p=>String(get(p).extra?.exhibition_percentage??'—')},
   {key:'projected',label:'Categoría proyectada',value:p=>get(p).extra?.projected_category??'—'},
   {key:'reached',label:'Categoría alcanzada',value:p=>{const {r,extra,avg}=get(p);const scale=scaleFor(branchTab);return assessSellerCategory({dailyBilling:r&&counts.elapsed>0?r.importeFinalFacturado/counts.elapsed:null,efficiency:r&&r.visitados>0?r.cntFac/r.visitados*100:null,effectiveness:r&&r.visitasPlaneadas>0?r.visitados/r.visitasPlaneadas*100:null,pop:extra?.pop_percentage??null,exhibition:extra?.exhibition_percentage??null,volume:extra?.volume_percentage??null,coverage:extra?.coverage_percentage??null,routeHours:avg?avg.sum/avg.days/3600:null},scale.metrics,scale.gates,extra?.projected_category??null,considerationFor(branchTab,p.id),scale.tolerance,customScaleFor(branchTab,p.id)).label;}},
   {key:'detail',label:'Desglose',value:()=>'Ver puntaje'}
  ];
 },[rows,branchTab,byProjection,stats,loading,counts.elapsed,scaleMetrics,scaleGates,considerationMap,customScaleMap,percentTolerance,refrigeratedScale,scaleLoaded]);
 return <div className="mt-6 space-y-6">
  {month&&!availableMonths.includes(month)&&<p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800">No hay KPIs unificados guardados para {month}. Los horarios SIGO se consultan por separado; seleccioná o importá el mes correspondiente.</p>}
  {loadingMonth&&<p className="text-xs text-slate-500">Cargando KPIs del mes…</p>}
  {mode==='cards'&&branchScope?<div>
    <div className="mt-10">
     <CategoriasFiltersBar query={cardQuery} onQueryChange={setCardQuery}
       categoria={cardCategory} onCategoriaChange={setCardCategory}
       supervisor={cardSupervisor} onSupervisorChange={setCardSupervisor} supervisors={supervisors}/>
    </div>
    <div className="mt-6"><CategoriasSummaryCards rows={filteredCards}/></div>
    {filteredCards.length===0?<p className="py-16 text-center text-sm text-slate-500">No hay vendedores que coincidan con los filtros.</p>:
    <div className="mt-16 grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
      {filteredCards.map(card=>{
       const category=getCategoriaByKey(card.categoriaKey);
       return <CategoriaCard key={card.id} id={String(card.person.id)}
         vendedor={card.vendedor} categoriaLabel={category.label} considerationNote={hasMonthlyRecognition(considerationFor(cardScope,card.person.id))?considerationFor(cardScope,card.person.id)?.reason:undefined}
         gateOpportunity={opportunityFor(card.assessment)}
         categoriaColor={category.color}
         accentColor={category.color.bg}
         eficiencia={card.input.efficiency} cobertura={card.input.coverage}
         volumen={card.input.volume} pop={card.input.pop} exhibicion={card.input.exhibition}
         onDetails={()=>setDetail({name:card.person.name,
           branch:branches.find(item=>item.key===cardScope)?.name??cardScope,
           input:card.input,projectedCategory:card.extra?.projected_category??null,
           sellerId:card.person.id,branchKey:cardScope,row:card.row})}/>;
      })}
    </div>}
   </div>:<>
  <section className="overflow-hidden rounded-[24px] border border-slate-200/80 bg-white shadow-[0_10px_30px_rgba(15,23,42,.055)]">
   <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-5">
    <h2 className="text-xl font-semibold text-slate-900">Reportes unificados y horarios</h2>
    
   </div>
   <div className="flex flex-wrap items-center gap-5 border-b border-slate-100 px-5 py-3">
     <div><div className="text-xs text-slate-500">Días laborales transcurridos</div><div className="text-2xl font-semibold">{calendarLoading?'—':counts.elapsed}</div></div>
     <div><div className="text-xs text-slate-500">Días laborales del mes</div><div className="text-2xl font-semibold">{calendarLoading?'—':counts.total}</div></div>
     {!branchScope&&<Popover>

      <PopoverTrigger asChild><button type="button" className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition-all duration-200 hover:bg-slate-50"><CalendarDays className="h-4 w-4"/>Configurar calendario</button></PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="z-[80] w-auto rounded-2xl border border-slate-200 bg-white p-0 shadow-[0_18px_55px_rgba(15,23,42,.13)]"><WorkCalendar month={month} excluded={excluded} onToggle={d=>void toggle(d)}/></PopoverContent>
    
    </Popover>}
   </div>
   <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
    <input aria-label="Buscar vendedor" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar vendedor, ID o sucursal" className="h-10 min-w-0 w-full max-w-sm rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-slate-400 sm:flex-1"/>
    <div role="group" aria-label="Visualización de reportes" className="inline-flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
     <button type="button" aria-pressed={overviewDisplay==='summary'} onClick={()=>setOverviewDisplay('summary')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors duration-200 ${overviewDisplay==='summary'?'bg-white text-slate-950 shadow-sm':'text-slate-600 hover:bg-white/70'}`}><Rows3 className="h-4 w-4"/>Resumen</button>
     <button type="button" aria-pressed={overviewDisplay==='spreadsheet'} onClick={()=>setOverviewDisplay('spreadsheet')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors duration-200 ${overviewDisplay==='spreadsheet'?'bg-white text-slate-950 shadow-sm':'text-slate-600 hover:bg-white/70'}`}><Table2 className="h-4 w-4"/>Planilla completa</button>
    </div>
   </div>
   {overviewDisplay==='summary'&&<>
    <div className="overflow-x-auto">
     <FilterableCategoryTable rows={summaryRows} columns={compactColumns} renderRow={row=>{
      const key=row.branchKey+':'+row.sellerId;
      const projection=byProjection.get(key);
      const average=stats.get(key);
      const isExpanded=expandedSeller===key;
      const daysConsidered=consideredDays.get(key)??0;
      const assessment=assessmentForRow(row);
      const reached=assessment?.label??'Cargando…';
      const opportunity=opportunityFor(assessment);
      return <>
       <tr key={key} className="border-t border-slate-100 text-slate-700 hover:bg-slate-50/70 max-lg:my-2 max-lg:grid max-lg:grid-cols-2 max-lg:gap-1 max-lg:rounded-xl max-lg:border max-lg:border-slate-200 max-lg:p-3">
        <td className="px-4 py-3 max-lg:col-span-2 max-lg:px-2"><div className="font-medium text-slate-950">{row.sellerName}</div><div className="text-[11px] text-slate-500">ID {row.sellerId} · {row.branchLabel}</div></td>
        <td className="px-3 py-3 text-xs font-medium text-slate-700"><span className="mb-1 block text-[10px] font-normal text-slate-400 lg:hidden">Categoría alcanzada</span><span style={scaleLoaded?categoryStyle(categoryColors,reached):undefined} className={'inline-flex max-w-full break-words rounded-lg px-2.5 py-1 text-xs font-medium '+(!scaleLoaded?'bg-slate-100 text-slate-500':'')}>{reached}</span>{opportunity&&<div className="mt-1.5"><CategoryGateOpportunityBadge opportunity={opportunity} shimmer/></div>}</td>
        <td className="px-3 py-3 text-right text-xs font-medium tabular-nums max-lg:text-left"><span className="mb-1 block text-[10px] font-normal text-slate-400 lg:hidden">Días considerados</span>{loading?'—':<span className={daysConsidered>0?'inline-flex rounded-md bg-amber-200/70 px-2 py-1 text-amber-950':'text-slate-500'}>{daysConsidered}</span>}</td>
        <td className="px-3 py-3 text-right text-xs tabular-nums whitespace-nowrap">{money.format(row.importeFinalFacturado)}</td>
        <td className="px-3 py-3 text-right text-xs tabular-nums">{fmt.format(row.visitados)}</td>
        <td className="px-3 py-3 text-right text-xs tabular-nums whitespace-nowrap"><AverageHoursBadge average={average} loading={loading}/></td>
        <td className="px-3 py-3 text-right"><button type="button" aria-expanded={isExpanded} aria-label={(isExpanded?'Ocultar':'Mostrar')+' indicadores de '+row.sellerName} onClick={()=>setExpandedSeller(isExpanded?null:key)} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">{isExpanded?'Cerrar':'Expandir'}{isExpanded?<ChevronUp className="h-3.5 w-3.5"/>:<ChevronDown className="h-3.5 w-3.5"/>}</button></td>
       </tr>
       <AnimatePresence initial={false}>
       {isExpanded&&<motion.tr key={key+'-detail'} initial={reducedMotion?false:{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} transition={{duration:reducedMotion?0:0.2,ease:'easeInOut'}} className="bg-slate-50/70 max-lg:block"><td colSpan={compactColumns.length} className="p-4 max-lg:block">
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-4">
         {([
          ['Visitas planeadas',fmt.format(row.visitasPlaneadas)],
          ['Venta distancia',fmt.format(row.ventaDistancia)],
          ['Venta PDV',fmt.format(row.ventaPdv)],
          ['Facturas',fmt.format(row.cntFac)],
          ['Facturación diaria',counts.elapsed>0?money.format(row.importeFinalFacturado/counts.elapsed):'—'],
          ['Categoría proyectada',projection?.projected_category??'—'],
          ['POP',projection?.pop_percentage==null?'—':projection.pop_percentage+'%'],
          ['Exhibición',projection?.exhibition_percentage==null?'—':projection.exhibition_percentage+'%'],
          ['Cobertura',projection?.coverage_percentage==null?'—':fmt.format(projection.coverage_percentage)],
          ['Volumen',projection?.volume_percentage==null?'—':fmt.format(projection.volume_percentage)],
          ['Días válidos',loading?'—':String(average?.days??0)],
          ['Sucursal',row.branchLabel],
         ] as [string,string][]).map(([label,value])=><div key={label} className="min-w-0"><div className="text-[11px] text-slate-500">{label}</div><div className="mt-1 break-words text-sm font-medium tabular-nums text-slate-900">{value}</div></div>)}
        </div>
        <div className="mt-3 flex justify-end"><button type="button" onClick={()=>openSellerDetails(row)} disabled={!scaleLoaded} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50">Ver puntajes y cálculos</button></div>
       </td></motion.tr>}
       </AnimatePresence>
      </>;
     }} />
    </div>
    
   </>}
   <div hidden={overviewDisplay!=='spreadsheet'} className="max-h-[650px] overflow-y-auto overflow-x-auto">
    <div className="min-w-[1900px]">
    <FilterableCategoryTable rows={filtered} columns={overviewColumns} renderRow={row=>{
     const key=row.branchKey+':'+row.sellerId,proj=byProjection.get(key),avg=stats.get(key);
     const opportunity=opportunityFor(assessmentForRow(row));
     return <tr key={key} className="border-t border-slate-100 text-slate-700 hover:bg-slate-50/70 max-lg:my-3 max-lg:grid max-lg:grid-cols-2 max-lg:rounded-xl max-lg:border max-lg:border-slate-200 max-lg:p-2">
      <td data-label="Sucursal" className=" px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{row.branchLabel}</td><td data-label="Sector" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{row.sector}</td><td data-label="ID" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{row.sellerId}</td>
      <td data-label="Vendedor" className=" px-1.5 py-2.5 font-medium min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{row.sellerName}{opportunity&&<div className="mt-1.5"><CategoryGateOpportunityBadge opportunity={opportunity} shimmer/></div>}</td>
      <td data-label="Visitados" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{fmt.format(row.visitados)}</td><td data-label="Venta distancia" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{fmt.format(row.ventaDistancia)}</td><td data-label="Venta PDV" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{fmt.format(row.ventaPdv)}</td><td data-label="Visitas planeadas" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{fmt.format(row.visitasPlaneadas)}</td>
      <td data-label="Facturación" className=" px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{money.format(row.importeFinalFacturado)}</td><td data-label="Facturas" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{fmt.format(row.cntFac)}</td>
      <td data-label="Facturación diaria" className=" px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{counts.elapsed>0?money.format(row.importeFinalFacturado/counts.elapsed):'—'}</td>
      <td data-label="Categoría proyectada" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{proj?.projected_category??'—'}</td><td data-label="POP" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{proj?.pop_percentage==null?'—':proj.pop_percentage+'%'}</td><td data-label="Exhibición" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{proj?.exhibition_percentage==null?'—':proj.exhibition_percentage+'%'}</td>
      <td data-label="Cobertura" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{proj?.coverage_percentage==null?'—':fmt.format(proj.coverage_percentage)}</td><td data-label="Volumen" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{proj?.volume_percentage==null?'—':fmt.format(proj.volume_percentage)}</td>
      <td data-label="Horario promedio" className="px-1.5 py-2.5 font-medium min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400"><AverageHoursBadge average={avg} loading={loading}/></td><td data-label="Días válidos" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{loading?'—':avg?.days??0}</td>
     </tr>}} />
    </div>
   </div>
   <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">El promedio considera días con inicio y fin válidos (corregidos cuando corresponda) y excluye días con motivo registrado. No se inventan horarios faltantes.</p>
  </section>
  <section className="rounded-[24px] border border-slate-200/80 bg-white p-5 shadow-[0_10px_30px_rgba(15,23,42,.055)]">
   <h2 className="text-lg font-semibold text-slate-900">{branchScope?`Categorías · ${branches.find(b=>b.key===branchScope)?.name??"Sucursal"}`:"Categorías por sucursal"}</h2>
   {!branchScope&&<div role="tablist" aria-label="Sucursales" className="mt-4 flex flex-wrap gap-2 border-b border-slate-100 pb-4">
    {branches.map(b=><button key={b.key} type="button" role="tab" aria-selected={branchTab===b.key} onClick={()=>setBranchTab(b.key)} className={`rounded-xl px-4 py-2.5 text-sm font-medium transition-colors duration-200 ${branchTab===b.key?'bg-emerald-600 text-white':'text-slate-600 hover:bg-slate-100'}`}>{b.name}</button>)}
   </div>}
   <p className="mt-3 text-xs text-slate-500">Categoría alcanzada: exige 75 puntos por nivel y cumplimiento de horario de ruta y efectividad. Se asigna el nivel más alto aprobado; sin datos suficientes se indica Pendiente.</p>
   <div role="tabpanel" className="mt-4 overflow-x-hidden">
     <FilterableCategoryTable key={branchTab} rows={branchRows} columns={branchColumns} renderRow={p=>{
         const branch=branches.find(b=>b.key===branchTab)!;
         const row=rows.find(r=>r.branchKey===branchTab&&r.sellerId===p.id);
         const extra=byProjection.get(branchTab+':'+p.id),avg=stats.get(branchTab+':'+p.id);
         const effective=row&&row.visitasPlaneadas>0?row.visitados/row.visitasPlaneadas*100:null;
         const efficient=row&&row.visitados>0?row.cntFac/row.visitados*100:null;
         const input:SellerCategoryInput={
           dailyBilling:row&&counts.elapsed>0?row.importeFinalFacturado/counts.elapsed:null,
           efficiency:efficient,effectiveness:effective,
           pop:extra?.pop_percentage??null,exhibition:extra?.exhibition_percentage??null,
           volume:extra?.volume_percentage??null,coverage:extra?.coverage_percentage??null,
           routeHours:avg?avg.sum/avg.days/3600:null
         };
         const scale=scaleFor(branchTab);
         const assessment=assessSellerCategory(input,scale.metrics,scale.gates,extra?.projected_category??null,considerationFor(branchTab,p.id),scale.tolerance,customScaleFor(branchTab,p.id));
         const opportunity=opportunityFor(assessment);
         const percent=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('es-AR',{maximumFractionDigits:2})+'%';
         const quantity=(n:number|null|undefined)=>n==null?'—':fmt.format(n);
         const kpi=(token:string,value:string)=><KpiColorBadge value={value} colors={categoryColors} {...metricVisual(assessment,token,scaleLoaded)}/>;
         const effectivenessGate=assessment.gates.find(g=>g.kind==='effectiveness');
         const effectivenessPassed=scaleLoaded?effectivenessGate?.passed:null;
         const effectivenessNote=effectivenessGate?.scaleRule==='exempt'?'Exento':effectivenessGate?.considered?'Cumplido por consideración mensual':effectivenessPassed===true?'Cumple':effectivenessPassed===false?'No cumple':'Sin evaluación';
         const projected=extra?.projected_category??null;
         return <tr key={p.branch+':'+p.force+':'+p.id} className="border-b border-slate-100 text-slate-700 hover:bg-slate-50 max-lg:my-3 max-lg:grid max-lg:grid-cols-2 max-lg:rounded-xl max-lg:border max-lg:border-slate-200 max-lg:p-2">
          <td data-label="Supervisor" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{p.superior||'Sin supervisor'}</td><td data-label="Vendedor" className=" px-1.5 py-2.5 font-medium min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{p.id} · {p.name}</td>
          <td data-label="Horario promedio" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400"><AverageHoursBadge average={avg} loading={loading}/></td>
          <td data-label="Volumen" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{kpi('volumen',quantity(extra?.volume_percentage))}</td><td data-label="Cobertura" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{kpi('cobertura',quantity(extra?.coverage_percentage))}</td>
          <td data-label="Efectividad" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400"><span title={effectivenessNote} aria-label={percent(effective)+' · '+effectivenessNote} className={'inline-flex w-fit rounded-lg px-2.5 py-1 text-xs font-medium tabular-nums '+(effectivenessPassed===true?'bg-emerald-100 text-emerald-700':effectivenessPassed===false?'bg-red-100 text-red-700':'bg-slate-100 text-slate-500')}>{percent(effective)}</span></td><td data-label="Eficiencia" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{kpi('eficiencia',percent(efficient))}</td>
          <td data-label="POP" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{kpi('pop',percent(extra?.pop_percentage))}</td><td data-label="Exhibición" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400">{kpi('exhibic',percent(extra?.exhibition_percentage))}</td><td data-label="Categoría proyectada" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400"><KpiColorBadge value={projected??'—'} label={categoryRank(projected)!==null?projected:null} colors={categoryColors}/></td><td data-label="Categoría alcanzada" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400"><span style={scaleLoaded&&assessment.status!=='pending'?categoryStyle(categoryColors,assessment.label):undefined} title={scaleLoaded?assessment.details:'Cargando cuadro de escalas'} className={`inline-flex max-w-full break-words rounded-lg px-2.5 py-1 text-xs font-medium ${!scaleLoaded||assessment.status==='pending'?'bg-slate-100 text-slate-500':''}`}>{scaleLoaded?assessment.label:'Cargando…'}{scaleLoaded&&assessment.status==='pending'?' · sin verificar':''}</span>{opportunity&&<div className="mt-1.5"><CategoryGateOpportunityBadge opportunity={opportunity} shimmer/></div>}</td><td data-label="Desglose" className="px-1.5 py-2.5 min-w-0 break-words [overflow-wrap:anywhere] max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-3 max-lg:py-3 max-lg:before:content-[attr(data-label)] max-lg:before:text-[10px] max-lg:before:font-medium max-lg:before:text-slate-400"><button type="button" disabled={!scaleLoaded} onClick={()=>setDetail({name:p.name,branch:branch.name,input,projectedCategory:extra?.projected_category??null,sellerId:p.id,branchKey:branchTab,row:row??null})} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-blue-700 transition hover:bg-blue-50 disabled:opacity-40">Ver puntaje</button></td>
         </tr>;
       }} />
    </div>
  </section>
  </>}
  {detail&&<SellerScoreDialog name={detail.name} branch={detail.branch} input={detail.input} projectedCategory={detail.projectedCategory} consideration={considerationFor(detail.branchKey,detail.sellerId)} customScale={customScaleFor(detail.branchKey,detail.sellerId)} reasonSummary={summarizeSigoReasons(daily,detail.sellerId,branches.find(item=>item.key===detail.branchKey)?.branch??'',branches.find(item=>item.key===detail.branchKey)?.force??'')} row={detail.row} elapsedDays={counts.elapsed} month={month} metrics={scaleFor(detail.branchKey).metrics} gates={scaleFor(detail.branchKey).gates} percentTolerance={scaleFor(detail.branchKey).tolerance} onClose={()=>setDetail(null)}/>}
 </div>;
}


export function SellerScoreDialog({name,branch,input,projectedCategory,consideration,customScale,reasonSummary,row,elapsedDays,month,metrics,gates,percentTolerance=1,onClose}:{name:string;branch:string;input:SellerCategoryInput;projectedCategory:string|null;consideration?:MonthlyConsideration|null;customScale?:SellerConsideration|null;reasonSummary:SigoReasonSummary[];row:CategoryPanelRow|null;elapsedDays:number;month:string;metrics:CategoryScaleMetric[];gates:CategoryScaleGate[];percentTolerance?:number;onClose:()=>void}){
 const {colors:categoryColors}=useCategoryColors();
 const [view,setView]=useState<'comparison'|'data'>('comparison');
 const [exportOpen,setExportOpen]=useState(false);
 const [exportComparison,setExportComparison]=useState(true);
 const [exportCalculations,setExportCalculations]=useState(true);
 const assessment=assessSellerCategory(input,metrics,gates,projectedCategory,consideration,percentTolerance,customScale);
 const checks=gateBreakdown(input,gates,consideration,percentTolerance,customScale);
 const fmtNumber=(value:number|null)=>value===null?'—':value.toLocaleString('es-AR',{maximumFractionDigits:2});
 const fmtTime=(value:number|null)=>value===null?'—':displayDuration(Math.round(value*3600));
 const badgeClass=assessment.status==='pending'?'bg-slate-100 text-slate-600':'';
 return <div role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}} className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm">
  <section role="dialog" aria-modal="true" aria-labelledby="seller-score-title" className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[26px] bg-white shadow-[0_24px_70px_rgba(15,23,42,.18)]">
   <header className="shrink-0 border-b border-slate-100 px-5 py-5 sm:px-7">
    <div className="flex flex-wrap items-start justify-between gap-4">
     <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-3"><h2 id="seller-score-title" className="text-xl font-semibold tracking-tight text-slate-950">Análisis de {name}</h2><span style={assessment.status!=='pending'?categoryStyle(categoryColors,assessment.label):undefined} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${badgeClass}`}>{assessment.label}</span></div>
     </div>
     <div className="flex shrink-0 items-center gap-2">
      <Popover open={exportOpen} onOpenChange={setExportOpen}>
       <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-3.5 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:bg-emerald-700" aria-label="Opciones de exportación a PDF">
         <Download className="h-4 w-4"/>Exportar PDF<ChevronDown className="h-4 w-4"/>
        </button>
       </PopoverTrigger>
       <PopoverContent align="end" sideOffset={8} className="z-[220] w-[280px] rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_16px_50px_rgba(15,23,42,.14)]">
        <p className="text-sm font-semibold text-slate-900">Contenido a exportar</p>
        <div className="mt-3 space-y-1">
         <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-colors duration-200 hover:bg-slate-50">
          <input type="checkbox" checked={exportComparison} onChange={e=>setExportComparison(e.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-emerald-600"/>
          <span className="text-sm font-medium text-slate-700">Comparación</span>
         </label>
         <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-colors duration-200 hover:bg-slate-50">
          <input type="checkbox" checked={exportCalculations} onChange={e=>setExportCalculations(e.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-emerald-600"/>
          <span className="text-sm font-medium text-slate-700">Datos + cálculos</span>
         </label>
        </div>
        <button type="button" disabled={!exportComparison&&!exportCalculations} onClick={()=>{
         void exportSellerCategoryPdf({name,branch,month,projectedCategory,reasonSummary,row,elapsedDays,input,assessment,consideration,customScale,comparison:exportComparison,calculations:exportCalculations})
          .then(()=>setExportOpen(false))
          .catch(error=>notify.error(errorMessage(error,'No se pudo generar el PDF.')));
        }} className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-sm font-medium text-white transition-colors duration-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"><Download className="h-4 w-4"/>Descargar PDF</button>
       </PopoverContent>
      </Popover>
      <button type="button" onClick={onClose} aria-label="Cerrar detalle" className="h-10 rounded-xl bg-slate-100 px-4 text-sm font-medium text-slate-700 transition-colors duration-200 hover:bg-slate-200">Cerrar</button>
     </div>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-3">
     {checks.map(check=><div key={check.kind} className="flex min-w-0 flex-col justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-2.5 sm:flex-row sm:items-center sm:gap-3 sm:px-4 sm:py-3">
      <div className="min-w-0"><p className="text-[10px] leading-tight text-slate-500 sm:text-xs">{check.label} requerido</p><p className="mt-1 text-xs font-medium text-slate-900 sm:text-sm">{check.scaleRule==='exempt'?'Exento':check.kind==='route'?fmtTime(check.required):fmtNumber(check.required)+'%'}</p>{check.scaleRule&&<span className="mt-1 block text-[11px] text-slate-600">{check.scaleRule==='exempt'?'No se exige':'Requisito personalizado'} · escala permanente</span>}{check.considered&&<span className="mt-1 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">Cumplido por consideración</span>}</div>
      <div className="min-w-0 sm:text-right"><p className="text-[10px] leading-tight text-slate-500 sm:text-xs">Alcanzado</p><p className={`mt-1 break-words text-xs font-semibold sm:text-sm ${check.passed===true?'text-emerald-700':check.passed===false?'text-rose-600':'text-slate-500'}`}>{check.kind==='route'?fmtTime(check.actual):check.actual===null?'Sin datos':fmtNumber(check.actual)+'%'} {check.passed===true?'✓':check.passed===false?'✕':'· Sin evaluar'}</p></div>
     </div>)}
    </div>
   </header>
   <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7">
    <div className="mb-5 flex justify-center"><div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
     <button type="button" onClick={()=>setView('comparison')} className={`rounded-lg px-4 py-2 text-sm font-medium transition-all duration-200 ${view==='comparison'?'bg-white text-slate-950 shadow-sm':'text-slate-500'}`}>Comparación</button>
     <button type="button" onClick={()=>setView('data')} className={`rounded-lg px-4 py-2 text-sm font-medium transition-all duration-200 ${view==='data'?'bg-white text-slate-950 shadow-sm':'text-slate-500'}`}>Datos + cálculos</button>
    </div></div>
    {customScale&&<div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"><p className="font-medium">Cuadro de escalas personalizado</p><p className="mt-1">{customScale.reason}</p><p className="mt-1">Consideración permanente · KPI reales sin modificar.</p></div>}
    {hasMonthlyRecognition(consideration)&&<div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p className="font-semibold">Consideración mensual · revisión {consideration?.revision}</p><p className="mt-1">{consideration?.reason}</p><p className="mt-1">Los KPI reales permanecen intactos.</p></div>}
    {view==='comparison'?<SellerTierComparison input={input} projectedCategory={projectedCategory} metrics={metrics} gates={gates} consideration={consideration} customScale={customScale} percentTolerance={percentTolerance}/>:<SellerDataCalculations row={row} elapsedDays={elapsedDays} projectedCategory={projectedCategory} reasonSummary={reasonSummary} month={month}/>}
   </div>
  </section>
 </div>;
}

/** Shared V2 comparison: used in the category panel and the seller profile. */
export function SellerTierComparison({input,projectedCategory,metrics,gates,consideration,customScale,percentTolerance=1}:{input:SellerCategoryInput;projectedCategory:string|null;metrics:CategoryScaleMetric[];gates:CategoryScaleGate[];consideration?:MonthlyConsideration|null;customScale?:SellerConsideration|null;percentTolerance?:number}){
 const {colors:categoryColors}=useCategoryColors();
 const tiers=scoreByCategory(input,projectedCategory,metrics,consideration,percentTolerance,customScale);
 const fmtNumber=(value:number|null)=>value===null?'—':value.toLocaleString('es-AR',{maximumFractionDigits:2});
 const fmtValue=(value:number|null,unit:string)=>value===null?'Sin datos':unit==='currency'?money.format(value):fmtNumber(value)+(unit==='percent'?'%':'');
 const assessment=assessSellerCategory(input,metrics,gates,projectedCategory,consideration,percentTolerance,customScale);
 return <div className="grid gap-4 lg:grid-cols-3">
     {tiers.map(tier=><div key={tier.label} className={`overflow-hidden rounded-[20px] border bg-white shadow-[0_5px_24px_rgba(15,23,42,.04)] ${assessment.label===tier.label?'border-emerald-300':'border-slate-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4">
       <span style={categoryStyle(categoryColors,tier.label)} className="rounded-lg px-2.5 py-1 text-xs font-semibold">{tier.label}</span>
       <div className="text-right"><p className="text-xs font-semibold tabular-nums text-slate-900">{fmtNumber(tier.score)} / {fmtNumber(tier.maximum)} pts</p><p className={`mt-1 text-[11px] ${tier.passed?'text-emerald-700':'text-slate-500'}`}>{tier.passed?'Supera los 75 puntos':'No alcanza 75 puntos'}</p></div>
      </div>
      <div className="px-4 py-3">
       <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-all duration-200 ${tier.passed?'bg-emerald-500':'bg-slate-400'}`} style={{width:`${Math.max(0,Math.min(100,tier.score))}%`}}/></div>
       <div className="divide-y divide-slate-100">
        {tier.lines.map(item=><div key={item.id} className="py-3">
         <div className="flex items-start justify-between gap-3"><span className="text-sm font-medium text-slate-900">{item.projected?'Categoría proyectada':item.name}</span><span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${item.passed?'bg-blue-50 text-blue-700':item.passed===false?'bg-slate-100 text-slate-500':'bg-amber-50 text-amber-700'}`}>{item.passed===null?'—':item.passed?'+'+fmtNumber(item.weight):'0'}</span></div>
         {item.scaleRule&&<span className="mt-1 block text-[11px] text-slate-600">{item.scaleRule==='exempt'?'Exento · no se exige':'Requisito personalizado'} · escala permanente</span>}
         {item.weightRule&&<span className="mt-1 block text-[11px] text-slate-600">Peso personalizado: {fmtNumber(item.weight)} pts</span>}
         {item.considered&&<span className="mt-1 inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">Puntaje reconocido por consideración mensual</span>}
          <p className="mt-1 text-xs text-slate-500">Requerido: {item.scaleRule==='exempt'?'No se exige':item.projected?item.required:item.required===null?'Sin configurar':fmtValue(item.required as number,item.unit)}</p>
         <p className={`mt-0.5 text-xs ${item.passed===true?'text-emerald-700':item.passed===false?'text-rose-600':'text-slate-500'}`}>Alcanzado: {item.projected?projectedCategory??'Sin cargar':fmtValue(item.actual,item.unit)}</p>
        </div>)}
       </div>
      </div>
     </div>)}
    </div>;
}
