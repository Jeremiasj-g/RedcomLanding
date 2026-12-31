'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Save, Search, Trash2, UserRound, X } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { type CategoryScaleMetric, type CategoryScaleGate } from '@/lib/categoryScale';
import {
  fetchSellerConsiderations, saveSellerConsiderationGroup, deleteSellerConsideration,
  type SellerConsideration, type ConsiderationRule, type MetricRules, type GateRules,
} from '@/lib/categorySellerConsiderations';
import { errorMessage, notify } from '@/lib/notifications';
import {RedcomSelect,RedcomSearchableSelect} from '@/components/ui/redcom-select';
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from '@/components/ui/alert-dialog';

type Seller = { branch_key: string; branch_label: string; seller_id: number; seller_name: string };
type Cell = 'senior' | 'semi' | 'junior' | 'improvement' | 'weight';
const cells: Array<{key: Cell; label: string; color: string}> = [
  {key: 'senior', label: 'Senior', color: 'bg-emerald-900 text-white'},
  {key: 'semi', label: 'Semi Senior', color: 'bg-emerald-200 text-emerald-950'},
  {key: 'junior', label: 'Junior', color: 'bg-amber-200 text-amber-950'},
  {key: 'improvement', label: 'Plan de Mejora', color: 'bg-rose-200 text-rose-950'},
  {key: 'weight', label: 'Peso', color: 'bg-slate-100 text-slate-700'},
];
const considerationHighlight = 'bg-amber-100/70';
const baseValue = (m: CategoryScaleMetric, key: Cell) =>
  key === 'senior' ? m.seniorValue :
  key === 'semi' ? m.semiSeniorValue :
  key === 'junior' ? m.juniorValue :
  key === 'improvement' ? m.improvementValue : m.weightPercent;

function RuleEditor({rule, inherited, onChange}: {
 rule?: ConsiderationRule; inherited: string; onChange: (next?: ConsiderationRule) => void;
}) {
  const mode = rule?.mode ?? 'inherit';
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <RedcomSelect aria-label="Tipo de consideración" value={mode}
        onValueChange={m=>onChange(m==='inherit'?undefined:m==='exempt'?{mode:'exempt'}:{mode:'custom',value:rule?.mode==='custom'?rule.value:0})}
        options={[{value:'inherit',label:'General'},{value:'custom',label:'Personalizado'},{value:'exempt',label:'Exento'}]}
        className={'h-9 w-full rounded-lg px-2 text-[11px] '+(mode!=='inherit'?'border-amber-200':'')}
      />
      {rule?.mode==='custom' ? (
        <input type="number" step="any" aria-label="Valor personalizado" value={rule.value}
          onChange={(e)=>onChange({mode:'custom',value:Number(e.target.value)})}
          className="h-8 w-full rounded-lg border border-amber-200 bg-white px-2 text-xs font-semibold text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-amber-300"/>
      ) : (
        <span className={'truncate text-center text-[10px] '+(mode==='exempt'?'text-amber-800':'text-slate-400')}>{mode==='exempt'?'No se exige':inherited}</span>
      )}
    </div>
  );
}

export default function SellerConsiderations({
  metrics, gates,branchScope='general',onDirtyChange,onSaved,sellerRevision=0,
}: {metrics: CategoryScaleMetric[]; gates: CategoryScaleGate[];branchScope?:'general'|'corrientes_refrigerados';onDirtyChange?:(dirty:boolean)=>void;onSaved?:()=>void;sellerRevision?:number}) {
  const [sellers,setSellers]=useState<Seller[]>([]);
  const [entries,setEntries]=useState<SellerConsideration[]>([]);
  const [loading,setLoading]=useState(true);
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  const [original,setOriginal]=useState<string[]>([]);
  const [groupId,setGroupId]=useState<string|null>(null);
  const [discardOpen,setDiscardOpen]=useState(false);
  const [confirmSave,setConfirmSave]=useState(false);
  const [editing,setEditing]=useState(false);
  useEffect(()=>{onDirtyChange?.(editing);return()=>onDirtyChange?.(false);},[editing,onDirtyChange]);
  const [reason,setReason]=useState('');
  const [metricRules,setMetricRules]=useState<MetricRules>({});
  const [gateRules,setGateRules]=useState<GateRules>({});
  const [saving,setSaving]=useState(false);
  const [pendingRemoval,setPendingRemoval]=useState<SellerConsideration|null>(null);
  const [deleting,setDeleting]=useState(false);
  // Un único editor permanece montado mientras cambia la escala; sólo cambia su contexto.
  useEffect(()=>{
    setSelected([]);setOriginal([]);setGroupId(null);setEditing(false);setQuery('');setReason('');
    setMetricRules({});setGateRules({});setPendingRemoval(null);
  },[branchScope]);

  useEffect(()=>{
    let mounted=true;
    void (async()=>{
      try {
        const [{data,error},saved]=await Promise.all([
          supabase.from('category_panel_current')
            .select('branch_key,branch_label,seller_id,seller_name')
            .order('branch_key').order('seller_id'),
          fetchSellerConsiderations(),
        ]);
        if(error) throw error;
        if(mounted){setSellers((data??[]) as Seller[]);setEntries(saved);}
      } catch(e) {if(mounted) notify.error(errorMessage(e,'No se pudieron cargar los vendedores.'));}
      finally{if(mounted)setLoading(false);}
    })();
    return ()=>{mounted=false;};
  },[sellerRevision]);

  const scopedSellers=useMemo(()=>sellers.filter(s=>branchScope==='corrientes_refrigerados'?s.branch_key==='corrientes_refrigerados':s.branch_key!=='corrientes_refrigerados'),[sellers,branchScope]);
  const scopedEntries=useMemo(()=>entries.filter(e=>branchScope==='corrientes_refrigerados'?e.branch_key==='corrientes_refrigerados':e.branch_key!=='corrientes_refrigerados'),[entries,branchScope]);
  const byKey=useMemo(()=>new Map(scopedSellers.map(s=>[s.branch_key+':'+s.seller_id,s])),[scopedSellers]);
  const entryKey=(e:SellerConsideration)=>e.branch_key+':'+e.seller_id;
  const selectedSellers=selected.map(k=>byKey.get(k)).filter((v):v is Seller=>Boolean(v));
  const grouped=useMemo(()=>{const groups=new Map<string,SellerConsideration[]>();for(const e of scopedEntries){const k=e.group_id??entryKey(e);groups.set(k,[...(groups.get(k)??[]),e]);}return [...groups.values()];},[scopedEntries]);
  const occupied=new Set(scopedEntries.filter(e=>!original.includes(entryKey(e))).map(entryKey));

  function openSeller(key:string) {
    const entry=entries.find(e=>e.branch_key+':'+e.seller_id===key);
    const members=entry?.group_id?scopedEntries.filter(e=>e.group_id===entry.group_id):entry?[entry]:[];
    const keys=members.map(entryKey);
    setSelected(keys.length?keys:[key]);setOriginal(keys);setGroupId(entry?.group_id??null);
    setReason(entry?.reason??'');
    setMetricRules(structuredClone(entry?.metric_rules??{}));
    setGateRules(structuredClone(entry?.gate_rules??{}));
    setEditing(true);
  }
  function startNew(){setSelected([]);setOriginal([]);setGroupId(null);setReason('');setMetricRules({});setGateRules({});setQuery('');setEditing(true);}
  function updateMetric(id:number,key:Cell,rule?:ConsiderationRule) {
    setMetricRules(old=>{
      const next={...old};
      const group={...(next[String(id)]??{})};
      if(rule) group[key]=rule; else delete group[key];
      if(Object.keys(group).length)next[String(id)]=group;else delete next[String(id)];
      return next;
    });
  }
  function updateGate(id:number,rule?:ConsiderationRule){
    setGateRules(old=>{const next={...old};if(rule)next[String(id)]=rule;else delete next[String(id)];return next;});
  }
  async function save() {
    if(saving||!selected.length||selectedSellers.length!==selected.length)return;
    const hasException=Object.keys(metricRules).length>0||Object.keys(gateRules).length>0;
    if(!hasException){notify.error('Elegí al menos un requisito personalizado o exento.');return;}
    try {
      setSaving(true);
      const member=(key:string)=>{const i=key.lastIndexOf(':');return {branchKey:key.slice(0,i),sellerId:Number(key.slice(i+1))};};
      await saveSellerConsiderationGroup({members:selected.map(member),original:original.map(member),groupId,reason,metricRules,gateRules});onSaved?.();
      setEntries(await fetchSellerConsiderations());
      setEditing(false);setConfirmSave(false);
      notify.success('Consideraciones guardadas para '+selected.length+' vendedor(es).');
    } catch(e){notify.error(errorMessage(e,'No se pudieron guardar las consideraciones.'));}
    finally{setSaving(false);}
  }
  async function remove(entry:SellerConsideration){
    try {
      setDeleting(true);
      await deleteSellerConsideration(entry.branch_key,entry.seller_id);onSaved?.();
      setEntries(old=>old.filter(x=>x!==entry && !(x.branch_key===entry.branch_key && x.seller_id===entry.seller_id)));
      if(selected.includes(entryKey(entry))){setSelected([]);setOriginal([]);setGroupId(null);setEditing(false);}
      notify.success('Consideraciones eliminadas.');
      setPendingRemoval(null);
    }catch(e){notify.error(errorMessage(e,'No se pudieron quitar las consideraciones.'));}
    finally{setDeleting(false);}
  }

  return (
    <section className="rounded-[26px] border border-slate-200/80 bg-white p-5 shadow-[0_14px_40px_rgba(15,23,42,.035)] sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          
          <h3 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">Consideraciones por vendedor</h3>
          
        </div>
        <button type="button" disabled={saving} onClick={()=>editing?setDiscardOpen(true):startNew()}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800">
          {editing?<X className="h-4 w-4"/>:<Plus className="h-4 w-4"/>}
          {editing?'Cerrar editor':'Agregar consideración'}
        </button>
      </div>
      {loading ? <div className="py-12 text-center text-sm text-slate-500"><Loader2 className="mr-2 inline h-4 w-4 animate-spin"/>Cargando...</div> : (
        <>
          {editing && (
            <div className="mt-5 border-t border-slate-200 pt-5">
              <div className="relative mb-3">
                <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400"/>
                <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar vendedor por ID, nombre o sucursal"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none focus:border-blue-300"/>
              </div>
              <RedcomSearchableSelect
                aria-label="Seleccionar vendedores"
                multipleValues={selected}
                onValueChange={()=>{}}
                onMultipleValuesChange={setSelected}
                disabled={saving}
                options={scopedSellers.map(s=>{const key=s.branch_key+':'+s.seller_id;return {value:key,label:s.branch_label+' · ID '+s.seller_id+' · '+s.seller_name+(occupied.has(key)?' · Otra consideración':''),disabled:occupied.has(key)};}).filter(s=>!query||s.label.toLowerCase().includes(query.toLowerCase())||selected.includes(s.value))}
                placeholder="Seleccionar uno o más vendedores"
                searchPlaceholder="Buscar vendedor..."
                className="h-11 w-full rounded-xl"
              />
              {!scopedSellers.length && <p className="mt-3 text-xs text-amber-700">Primero importá y guardá los KPIs para poder seleccionar vendedores.</p>}
              {selected.length>0 && <>
                <div className="mt-4 flex flex-wrap gap-2">{selected.map(key=><span key={key} className="inline-flex items-center gap-2 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-700"><UserRound className="h-3.5 w-3.5"/>{byKey.get(key)?.seller_name??key}<button type="button" disabled={saving} aria-label={'Quitar '+(byKey.get(key)?.seller_name??key)} onClick={()=>setSelected(old=>old.filter(k=>k!==key))}><X className="h-3.5 w-3.5"/></button></span>)}</div>
                <label className="mt-4 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">Motivo / observación</label>
                <textarea value={reason} onChange={e=>setReason(e.target.value)} rows={2} placeholder="Ej.: cartera reducida, reemplazo temporal, situación excepcional..."
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-800 outline-none focus:border-blue-400"/>
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[840px] table-fixed border-collapse text-left text-xs">
                    <thead className="bg-slate-50"><tr>
                      <th className="w-[25%] px-2 py-3 text-slate-500">Métrica / KPI</th>
                      {cells.map(cell=><th key={cell.key} className={'px-2 py-3 text-center '+cell.color}>{cell.label}</th>)}
                    </tr></thead>
                    <tbody>{metrics.map(metric=><tr key={metric.id} className="border-t border-slate-100">
                      <td className="break-words px-2 py-3"><div className="font-medium text-slate-800">{metric.metricName}</div><div className="mt-1 text-[10px] text-slate-400">{metric.sectionName}</div></td>
                      {cells.map(cell=><td key={cell.key} className={'min-w-0 border-l border-slate-100 px-1 py-2 align-top transition-colors duration-200 motion-reduce:transition-none '+(metricRules[String(metric.id)]?.[cell.key]?considerationHighlight:'')}>
                        <RuleEditor rule={metricRules[String(metric.id)]?.[cell.key]} inherited={'General: '+(baseValue(metric,cell.key)??'—')}
                          onChange={rule=>updateMetric(metric.id,cell.key,rule)}/>
                      </td>)}
                    </tr>)}</tbody>
                  </table>
                </div>
                <h4 className="mt-5 text-sm font-semibold text-slate-900">Puertas de apertura</h4>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {gates.map(g=><div key={g.id} className={'flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors duration-200 motion-reduce:transition-none '+(gateRules[String(g.id)]?'border-amber-200 '+considerationHighlight:'border-slate-200')}>
                    <div className="text-xs font-semibold text-slate-800">{g.label}<div className="mt-1 text-[10px] text-slate-400">General: {g.valueText}</div></div>
                    <div className="w-40"><RuleEditor rule={gateRules[String(g.id)]} inherited={'General: '+g.valueText} onChange={rule=>updateGate(g.id,rule)}/></div>
                  </div>)}
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button disabled={saving} onClick={()=>setDiscardOpen(true)} className="h-10 rounded-xl px-4 text-xs text-slate-500">Cancelar</button>
                  <button onClick={()=>original.some(k=>!selected.includes(k))?setConfirmSave(true):void save()} disabled={saving||selectedSellers.length!==selected.length}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white disabled:opacity-60">
                    {saving?<Loader2 className="h-4 w-4 animate-spin"/>:<Save className="h-4 w-4"/>}Guardar consideraciones
                  </button>
                </div>
              </>}
            </div>
          )}
          <div className="mt-6 border-t border-slate-100 pt-4">
            {!scopedEntries.length?<p className="py-5 text-center text-xs text-slate-400">Todavía no se configuraron excepciones individuales.</p>:
            <div className="grid gap-2 md:grid-cols-2">
              {grouped.map(group=>{const entry=group[0];
                const k=entry.branch_key+':'+entry.seller_id;
                const seller=byKey.get(k);
                return <div key={k} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="min-w-0"><div className="truncate text-xs font-semibold text-slate-900">{group.length>1?group.length+' vendedores':seller?.seller_name??entry.seller_name_snapshot}</div>
                    <div className="mt-1 text-[10px] text-slate-500">{seller?.branch_label??entry.branch_key} · ID {entry.seller_id} · {Object.keys(entry.metric_rules).length} KPI(s) · {Object.keys(entry.gate_rules).length} puerta(s)</div>
                    {group.length>1&&<div className="mt-1 text-xs text-slate-600">{group.map(e=>byKey.get(entryKey(e))?.seller_name??e.seller_name_snapshot).join(' · ')}</div>}
                    {entry.reason&&<div className="mt-1 truncate text-[10px] text-slate-400">{entry.reason}</div>}
                  </div>
                  <div className="flex gap-1">
                    <button title="Editar" aria-label="Editar consideración" disabled={!seller||editing} onClick={()=>openSeller(k)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white disabled:opacity-30"><Pencil className="h-3.5 w-3.5"/></button>
                    <button aria-label="Eliminar consideración" disabled={editing||group.length>1} title={group.length>1?'Editá el grupo para quitar vendedores':'Eliminar'} onClick={()=>setPendingRemoval(entry)} className="grid h-8 w-8 place-items-center rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5"/></button>
                  </div>
                </div>;
              })}
            </div>}
          </div>
        </>
      )}
      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Cambios sin guardar</AlertDialogTitle><AlertDialogDescription>Se descartarán los cambios del editor.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Seguir editando</AlertDialogCancel><AlertDialogAction onClick={()=>setEditing(false)}>Salir sin guardar</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={confirmSave} onOpenChange={open=>{if(!saving)setConfirmSave(open);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>¿Actualizar vendedores del grupo?</AlertDialogTitle><AlertDialogDescription>Los vendedores quitados volverán a regirse por la escala general.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={saving}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={saving} onClick={event=>{event.preventDefault();void save();}}>Guardar cambios</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={pendingRemoval!==null} onOpenChange={open=>{if(!open&&!deleting)setPendingRemoval(null);}}>
        <AlertDialogContent className="w-[calc(100%-32px)] max-w-[430px] gap-0 overflow-hidden rounded-[24px] border border-slate-200 bg-white p-0 shadow-[0_25px_70px_rgba(15,23,42,.18)]">
          <AlertDialogHeader className="space-y-2 p-6 text-left">
            <AlertDialogTitle className="text-lg font-semibold text-slate-950">¿Eliminar consideración?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-6 text-slate-500">Este vendedor volverá a regirse por el Cuadro de escalas general. La acción no se puede deshacer.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row gap-2 border-t border-slate-100 px-6 py-4">
            <AlertDialogCancel disabled={deleting} className="mt-0 flex-1 rounded-xl border-slate-200 sm:flex-none">Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={deleting} onClick={event=>{event.preventDefault();if(pendingRemoval)void remove(pendingRemoval);}} className="flex-1 rounded-xl bg-rose-600 text-white hover:bg-rose-700 sm:flex-none">{deleting?'Eliminando…':'Eliminar'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
