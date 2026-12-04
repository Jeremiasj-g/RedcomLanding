/** Shared SIGO visual thresholds; does not change category gate requirements. */
export function sigoHoursColor(seconds:number|null|undefined):string {
 if(seconds==null||!Number.isFinite(seconds)||seconds<0)return 'bg-slate-100 text-slate-500';
 if(seconds<5*3600)return 'bg-red-100 text-red-700';
 if(seconds<5*3600+20*60)return 'bg-amber-100 text-amber-800';
 return 'bg-emerald-100 text-emerald-700';
}
