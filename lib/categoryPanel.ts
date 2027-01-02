import { supabase } from '@/lib/supabaseClient';
import type { CategoryPanelRow } from '@/lib/categoryPanelExcel';

export type CategoryPanelState = {
  lastImportedAt: string | null;
  lastImportedBy: string | null;
  rowCount: number;
};

type DbCategoryPanelRow = {
  branch_key: string;
  branch_label: string;
  sector: number;
  seller_id: number;
  seller_name: string;
  visitados: number;
  pivot_visitados?: number;
  sigo_unvisited?: number | null;
  venta_distancia: number;
  venta_pdv: number;
  visitas_planeadas: number;
  importe_final_facturado: number | string;
  cnt_fac: number;
  imported_at: string;
  imported_by: string | null;
  partial_updated_at: string | null;
  partial_update_source: string | null;
};

export function fromDbRow(row: DbCategoryPanelRow): CategoryPanelRow {
  return {
    branchKey: row.branch_key as CategoryPanelRow['branchKey'],
    branchLabel: row.branch_label,
    sector: Number(row.sector),
    sellerId: Number(row.seller_id),
    sellerName: row.seller_name,
    visitados: Number(row.visitados),
    pivotVisitados: row.pivot_visitados == null ? undefined : Number(row.pivot_visitados),
    sigoUnvisited: row.sigo_unvisited == null ? null : Number(row.sigo_unvisited),
    ventaDistancia: Number(row.venta_distancia),
    ventaPdv: Number(row.venta_pdv),
    visitasPlaneadas: Number(row.visitas_planeadas),
    importeFinalFacturado: Number(row.importe_final_facturado),
    cntFac: Number(row.cnt_fac),
    partialUpdatedAt: row.partial_updated_at ?? null,
    partialUpdateSource: row.partial_update_source ?? null,
  };
}

export async function fetchCategoryPanelCurrent(): Promise<{
  rows: CategoryPanelRow[];
  state: CategoryPanelState;
}> {
  const [{ data: rows, error: rowsError }, { data: state, error: stateError }] =
    await Promise.all([
      supabase
        .from('category_panel_current')
        .select('*')
        .order('sector', { ascending: true }),
      supabase
        .from('category_panel_state')
        .select('last_imported_at,last_imported_by,row_count')
        .eq('id', 1)
        .maybeSingle(),
    ]);

  if (rowsError) throw rowsError;
  if (stateError) throw stateError;

  return {
    rows: ((rows ?? []) as DbCategoryPanelRow[]).map(fromDbRow),
    state: {
      lastImportedAt: state?.last_imported_at ?? null,
      lastImportedBy: state?.last_imported_by ?? null,
      rowCount: Number(state?.row_count ?? 0),
    },
  };
}

function toImportRows(rows: CategoryPanelRow[]) {
  return rows.map((row) => ({
    branch_key: row.branchKey,
    branch_label: row.branchLabel,
    sector: row.sector,
    seller_id: row.sellerId,
    seller_name: row.sellerName,
    visitados: row.pivotVisitados ?? row.visitados,
    venta_distancia: row.ventaDistancia,
    venta_pdv: row.ventaPdv,
    visitas_planeadas: row.visitasPlaneadas,
    importe_final_facturado: row.importeFinalFacturado,
    cnt_fac: row.cntFac,
  }));
}

export async function replaceCategoryPanelCurrent(rows: CategoryPanelRow[],month?:string) {
  const payload = toImportRows(rows);
  const { data, error } = month
    ? await supabase.rpc('admin_replace_category_panel_monthly',{p_rows:payload,p_month:month})
    : await supabase.rpc('admin_replace_category_panel',{p_rows:payload});

  if (error) throw error;

  return {
    rowCount: Number(data?.row_count ?? rows.length),
    importedAt: String(data?.imported_at ?? new Date().toISOString()),
  };
}

export type CategoryPanelMonthInfo={month:string;row_count:number;imported_at:string};
export async function listCategoryPanelMonths():Promise<CategoryPanelMonthInfo[]>{
 const {data,error}=await supabase.from('category_panel_monthly').select('month,row_count,imported_at').order('month',{ascending:false});
 if(error)throw error;
 return (data??[]) as CategoryPanelMonthInfo[];
}
export async function fetchCategoryPanelMonth(month:string, previewRows?:CategoryPanelRow[]):Promise<CategoryPanelRow[]>{
 const {data,error}=await supabase.rpc('admin_category_effective_visit_rows',{p_month:month,...(previewRows ? {p_rows:toImportRows(previewRows)} : {})});
 if(error)throw error;
 return ((data??[]) as DbCategoryPanelRow[]).map(fromDbRow);
}
export async function assignCurrentCategoryPanelMonth(month:string):Promise<void>{
 const {error}=await supabase.rpc('admin_register_current_category_month',{p_month:month});
 if(error)throw error;
}
