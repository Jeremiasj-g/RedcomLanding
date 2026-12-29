import {formatImportDate} from '@/lib/categoryImportDates';

type Props={sigo:string|null;kpis:string|null;status:'loading'|'error'|'ready'};
export default function CategoryImportUpdates({sigo,kpis,status}:Props){
 return <div aria-live="polite" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-slate-500 sm:justify-end">
  <span className="font-medium">Última carga</span>
  <dl aria-label="Últimas cargas del mes (hora argentina)" className="flex flex-wrap items-baseline gap-x-4 gap-y-1 sm:justify-end">
  {[{label:'Horarios SIGO',date:sigo},{label:'KPIs',date:kpis}].map(({label,date})=><div key={label} className="flex flex-wrap items-baseline gap-x-1.5">
   <dt>{label}:</dt>
   <dd className="tabular-nums text-slate-700">
    {status==='loading'?'Consultando…':status==='error'?'No disponible':date?<time dateTime={date}>{formatImportDate(date)}</time>:'Sin carga'}
   </dd>
  </div>)}
  </dl>
 </div>;
}
