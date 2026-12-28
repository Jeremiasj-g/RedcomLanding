import {LockKeyhole} from 'lucide-react';
import type {GateBlockedOpportunity} from '@/lib/categoryReached';

export default function CategoryGateOpportunityBadge({opportunity,shimmer=false}:{opportunity:GateBlockedOpportunity;shimmer?:boolean}){
 const missing=opportunity.failedGates.map(gate=>gate==='route'?'horario':'efectividad').join(' y ');
 return <div className={'relative flex w-fit max-w-full items-start gap-1.5 overflow-hidden rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 '+(shimmer?'category-gate-shimmer':'')}>
  <LockKeyhole aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0"/>
  <div className="min-w-0 break-words">
   <div className="font-medium">Potencial: {opportunity.category}</div>
   <div className="text-[11px] leading-tight">Llave pendiente: {missing}</div>
  </div>
 </div>;
}
