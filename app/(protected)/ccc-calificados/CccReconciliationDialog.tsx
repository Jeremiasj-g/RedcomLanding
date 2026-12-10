"use client";
import {useMemo,useState,useEffect,useRef} from "react";
import {Download,RefreshCw} from "lucide-react";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {RedcomSelect} from "@/components/ui/redcom-select";
import {notify,errorMessage} from "@/lib/notifications";

type Reason="office"|"hierarchy"|"padron"|"duplicate"|"cccOnly";
type Row={id:string;name:string;units:number|null;eligibleUnits:number;vendors:{code:string;name:string;units:number}[];reason:Reason;impact:number;assignments:number};
export type ReconciliationView={line:string;quota:number;period:unknown;branch:string;appendAnalysis?:(book:any)=>Promise<void>;ambiguousReturns?:number;result:{manualCount:number;cccCount:number;difference:number;unexplained:number;rows:Row[]}|null};
const labels:Record<Reason,string>={office:"Vendedor 0 / Oficina",hierarchy:"Ventas excluidas por filtro comercial",padron:"Fuera del padrón utilizado",duplicate:"Asignaciones múltiples en padrón",cccOnly:"Diferencia pendiente de revisión"};
const fmt=(n:number|null)=>n==null?"—":n.toLocaleString("es-AR");
const normalize=(v:unknown)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const vendorText=(r:Row)=>r.vendors.map(v=>v.code+(v.name?" · "+v.name:"")).join(", ")||"—";
const columns=[{key:"id",label:"Código",value:(r:Row)=>r.id},{key:"name",label:"Cliente",value:(r:Row)=>r.name},{key:"units",label:"Unidades Excel",value:(r:Row)=>r.units},{key:"eligibleUnits",label:"Unidades CCC",value:(r:Row)=>r.eligibleUnits},{key:"vendor",label:"Vendedor en ventas",value:vendorText},{key:"reason",label:"Motivo",value:(r:Row)=>labels[r.reason]},{key:"impact",label:"Impacto CCC",value:(r:Row)=>r.impact}];
export default function CccReconciliationDialog({open,onOpenChange,view,busy}:{open:boolean;onOpenChange:(open:boolean)=>void;view:ReconciliationView|null;busy:boolean}){
 const [query,setQuery]=useState("");const [reason,setReason]=useState("all");const [filters,setFilters]=useState<Record<string,string>>({});const [sort,setSort]=useState({key:"id",desc:false});const [page,setPage]=useState(0);
 const dialogContentRef=useRef<HTMLDivElement>(null);
 const reasonSelectActive=useRef(false);
 const reasonCloseTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 function handleReasonOpenChange(next:boolean){
  if(reasonCloseTimer.current!==null){clearTimeout(reasonCloseTimer.current);reasonCloseTimer.current=null;}
  if(next){reasonSelectActive.current=true;return;}
  // Keep the parent protected until the select's closing event and focus restoration finish.
  reasonCloseTimer.current=setTimeout(()=>{reasonSelectActive.current=false;reasonCloseTimer.current=null;},0);
 }
 useEffect(()=>()=>{if(reasonCloseTimer.current!==null)clearTimeout(reasonCloseTimer.current);},[]);
 useEffect(()=>{if(!open){if(reasonCloseTimer.current!==null)clearTimeout(reasonCloseTimer.current);reasonCloseTimer.current=null;reasonSelectActive.current=false;}},[open]);
 const [exporting,setExporting]=useState(false);
 const exportingRef=useRef(false);
 const result=view?.result;
 useEffect(()=>{setPage(0);},[query,reason,filters,sort,result]);
 const rows=useMemo(()=>{const col=columns.find(c=>c.key===sort.key)??columns[0];return (result?.rows??[]).filter(r=>(reason==="all"||r.reason===reason)&&columns.some(c=>normalize(c.value(r)).includes(normalize(query)))&&columns.every(c=>normalize(c.value(r)).includes(normalize(filters[c.key])))).sort((a,b)=>{const x=col.value(a),y=col.value(b);const n=typeof x==="number"&&typeof y==="number"?x-y:String(x??"").localeCompare(String(y??""),"es",{numeric:true});return sort.desc?-n:n;});},[result,query,reason,filters,sort]);
 async function exportExcel(){if(exportingRef.current)return;exportingRef.current=true;setExporting(true);try{const XLSX=(window as any).XLSX;if(!XLSX||!result||!view)throw new Error("No hay resultados disponibles.");const book=XLSX.utils.book_new();const summary=XLSX.utils.aoa_to_sheet([["Sucursal",view.branch],["Línea",view.line],["Cuota",view.quota],["Manual",result.manualCount],["CCC",result.cccCount],["Diferencia manual - CCC",result.difference],["Sin conciliar",result.unexplained]]);XLSX.utils.book_append_sheet(book,summary,"Resumen");const sheet=XLSX.utils.aoa_to_sheet([columns.map(c=>c.label),...rows.map(r=>columns.map(c=>c.value(r)))]);sheet["!cols"]=[{wch:12},{wch:35},{wch:16},{wch:16},{wch:35},{wch:40},{wch:14}];sheet["!autofilter"]={ref:sheet["!ref"]};XLSX.utils.book_append_sheet(book,sheet,"Diferencias");if(view.appendAnalysis)await view.appendAnalysis(book);XLSX.writeFile(book,"CCC_Diferencias_"+view.line.replace(/[^a-zA-Z0-9_-]/g,"_")+".xlsx",{compression:true});}catch(e){notify.error(errorMessage(e,"No se pudo exportar."));}finally{exportingRef.current=false;setExporting(false);}}
 return <Dialog open={open} onOpenChange={next=>{if(!next&&(reasonSelectActive.current||exportingRef.current))return;onOpenChange(next);}}><DialogContent ref={dialogContentRef} onPointerDownOutside={event=>{
  // Radix Select temporarily disables pointer events on the parent dialog.
  // The reported target can therefore be outside even when the pointer is
  // visually inside the dialog. Check the original pointer coordinates.
  const {clientX,clientY}=event.detail.originalEvent;
  const bounds=dialogContentRef.current?.getBoundingClientRect();
  if(bounds&&clientX>=bounds.left&&clientX<=bounds.right&&clientY>=bounds.top&&clientY<=bounds.bottom){
   event.preventDefault();
  }
 }} onInteractOutside={event=>{if(reasonSelectActive.current)event.preventDefault();}} onEscapeKeyDown={event=>{if(reasonSelectActive.current)event.preventDefault();}} className="max-h-[90dvh] w-[96vw] max-w-6xl overflow-y-auto rounded-2xl bg-white text-slate-900 motion-reduce:animate-none"><DialogHeader><DialogTitle>Conciliación con análisis manual</DialogTitle><DialogDescription>{view?.branch} · {view?.line} · Cuota {view?.quota??"—"} unidades. Se utiliza el mismo redondeo por movimiento que CCC.</DialogDescription></DialogHeader>
 {!result?<div className="space-y-3 text-sm"><p>No hay datos previos al filtro comercial para este resultado. Reprocesá los archivos actuales para generar la conciliación. Los cierres históricos anteriores no se modifican.</p></div>:<>
 <div className="grid grid-cols-3 divide-x rounded-xl border border-slate-200">{[["Clientes en Excel",result.manualCount],["Clientes en CCC",result.cccCount],["Diferencia",result.difference]].map(([label,n])=><div key={label} className="p-3"><div className="text-xs text-slate-500">{label}</div><div className="mt-1 text-xl font-semibold tabular-nums">{fmt(Number(n))}</div></div>)}</div>
 <p className="text-sm text-slate-600">Excel cuenta clientes únicos de la línea y sucursal seleccionadas antes del filtro comercial. CCC utiliza ventas admitidas por la jerarquía y asignaciones del padrón activo. Las devoluciones conciliables por cliente, artículo y período se descuentan aunque el vendedor esté excluido. Las ambiguas requieren revisión.</p>
 {result.rows.some(r=>r.reason==="padron")&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Hay clientes que alcanzan la cuota pero no están en el padrón utilizado. Revisá si la base necesita actualizarse, si el cliente está anulado o si cambió su asignación.</p>}
 {Boolean(view?.ambiguousReturns)&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Hay {view?.ambiguousReturns} movimientos negativos sin correspondencia agregada suficiente. No se ajustaron automáticamente; el archivo no identifica la factura original.</p>}
 {result.rows.some(r=>r.reason==="cccOnly")&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Hay diferencias residuales pendientes de revisión. Se incluyen en Todos los motivos y en la exportación correspondiente.</p>}
 {result.unexplained!==0&&<p role="alert" className="text-sm text-rose-700">Queda una diferencia sin conciliar de {result.unexplained} asignaciones. Revisá el origen de los datos.</p>}
 <div className="flex flex-wrap gap-2 text-xs">{Object.entries(labels).filter(([key])=>key!=="cccOnly").map(([key,label])=>{const count=result.rows.filter(r=>r.reason===key).length;return count?<span key={key} className="rounded-lg bg-slate-100 px-3 py-2">{label}: {count}</span>:null;})}</div>
 <div className="flex flex-wrap items-center gap-2"><input aria-label="Buscar diferencias" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar cliente o vendedor" className="min-w-[180px] flex-1 rounded-xl border px-3 py-2 text-sm"/><div className="min-w-[210px]"><RedcomSelect aria-label="Filtrar por motivo" value={reason} onValueChange={setReason} onOpenChange={handleReasonOpenChange} accent="neutral" options={[{value:"all",label:"Todos los motivos"},...Object.entries(labels).filter(([value])=>value!=="cccOnly").map(([value,label])=>({value,label}))]}/></div><button type="button" onClick={()=>{setQuery("");setReason("all");setFilters({});}} className="rounded-lg px-3 py-2 text-xs text-slate-600">Limpiar filtros</button><button type="button" disabled={busy||exporting} onClick={exportExcel} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm text-emerald-700 disabled:opacity-40"><Download className="h-4 w-4"/>{exporting?"Generando Excel…":"Exportar Excel"}</button></div>
 {!view?.appendAnalysis&&<p className="text-xs text-slate-500">En cierres históricos se exportan únicamente el resumen y las diferencias disponibles; no se mezcla el archivo de ventas actual con el cierre.</p>}
 <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-slate-50">{/* Individual column filters and sorting. */}<tr>{columns.map(c=><th key={c.key} aria-sort={sort.key===c.key?(sort.desc?"descending":"ascending"):"none"} className="p-2 font-medium"><button type="button" onClick={()=>setSort(old=>({key:c.key,desc:old.key===c.key?!old.desc:false}))}>{c.label}{sort.key===c.key?(sort.desc?" ↓":" ↑"):""}</button></th>)}</tr><tr>{columns.map(c=><th key={c.key} className="p-1"><input aria-label={"Filtrar "+c.label} placeholder="Filtrar" value={filters[c.key]??""} onChange={e=>setFilters(old=>({...old,[c.key]:e.target.value}))} className="w-full min-w-[65px] rounded border px-2 py-1 font-normal"/></th>)}</tr></thead><tbody>{rows.slice(page*20,(page+1)*20).map(r=><tr key={r.id} className="border-b border-slate-100">{columns.map(c=><td key={c.key} className={"p-2 "+(["units","eligibleUnits","impact"].includes(c.key)?"text-right tabular-nums":"")}>{typeof c.value(r)==="number"?fmt(Number(c.value(r))):String(c.value(r)??"—")}</td>)}</tr>)}</tbody></table></div>
 {!rows.length&&<p className="py-4 text-center text-sm text-slate-500">{result.rows.length?"No hay resultados para estos filtros.":"No se detectaron diferencias entre Excel y CCC."}</p>}
 <div className="flex items-center justify-between text-xs text-slate-500"><span>{rows.length?Math.min(page*20+1,rows.length):0}–{Math.min((page+1)*20,rows.length)} de {rows.length}</span><div className="flex gap-2"><button disabled={page===0} onClick={()=>setPage(p=>p-1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Anterior</button><button disabled={(page+1)*20>=rows.length} onClick={()=>setPage(p=>p+1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Siguiente</button></div></div>
 </>}
 <div className="flex justify-end gap-2"><button disabled={busy||exporting||!view||typeof window!=="undefined"&&Number(new URLSearchParams(window.location.search).get("ccc_snapshot"))>0} onClick={()=>{onOpenChange(false);document.getElementById("btnProcess")?.click();}} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm disabled:opacity-40"><RefreshCw className="h-4 w-4"/>Reprocesar archivos</button></div></DialogContent></Dialog>;
}
