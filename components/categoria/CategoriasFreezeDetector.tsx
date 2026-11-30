'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Archive, RefreshCw } from 'lucide-react';
import { getBranchKeyFromPath } from '@/utils/branchFromPath';

type SnapshotItem = { id: number; branch_key: string; period_year: number; period_month: number; closed_at: string };

export default function CategoriasFreezeDetector() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const branch = getBranchKeyFromPath(pathname);
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const snapshot = search.get('snapshot') === '1';
  const year = Number(search.get('year'));
  const month = Number(search.get('month'));

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSnapshots([]);
    if (!branch) { setError('Ruta no mapeada a sucursal.'); setLoading(false); return; }
    void (async () => {
      try {
        const response = await fetch('/api/categorias/snapshots?branch_key=' + encodeURIComponent(branch), { cache: 'no-store', signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error ?? 'No se pudieron consultar los períodos.');
        if (!controller.signal.aborted) setSnapshots(Array.isArray(result?.snapshots) ? result.snapshots : []);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudieron consultar los períodos.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [branch, revision]);

  const select = (item?: SnapshotItem) => {
    const params = new URLSearchParams(search.toString());
    if (item) {
      params.set('snapshot', '1'); params.set('year', String(item.period_year)); params.set('month', String(item.period_month));
    } else {
      params.delete('snapshot'); params.delete('year'); params.delete('month');
    }
    const query = params.toString();
    router.replace(query ? pathname + '?' + query : pathname, { scroll: false });
  };

  return <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="closed-periods-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="closed-periods-title" className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Archive aria-hidden="true" className="h-4 w-4 text-slate-500" /> Meses cerrados</h2>
      <button type="button" onClick={() => setRevision(n => n + 1)} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition-colors duration-200 hover:bg-slate-50 disabled:opacity-50 motion-reduce:transition-none"><RefreshCw aria-hidden="true" className="h-3.5 w-3.5" /> Actualizar</button>
    </div>
    {loading ? <div aria-label="Cargando períodos" className="mt-4 flex flex-wrap gap-2">{Array.from({length:4},(_,i)=><div key={i} className="h-9 w-20 animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none" />)}</div> : error ? <p role="alert" className="mt-4 text-sm text-red-600">{error}</p> : snapshots.length === 0 ? <p className="mt-4 text-sm text-slate-500">Todavía no hay meses cerrados.</p> : <div className="mt-4 flex flex-wrap gap-2">
      {snapshots.map(item => { const active = snapshot && year === item.period_year && month === item.period_month; return <button key={item.id} type="button" aria-pressed={active} onClick={() => select(item)} className={'rounded-lg border px-3 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none ' + (active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>{String(item.period_month).padStart(2,'0')}/{item.period_year}</button>; })}
      {snapshot && <button type="button" onClick={() => select()} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">Quitar selección</button>}
    </div>}
  </section>;
}
