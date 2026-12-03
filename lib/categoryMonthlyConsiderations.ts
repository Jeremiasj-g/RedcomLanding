import {supabase} from '@/lib/supabaseClient';
export type MonthlyLevel='junior'|'semi'|'senior';
export type MonthlyConsideration={
 branch_key:string;month:string;seller_id:number;
 metric_levels:Record<string,MonthlyLevel>;
 gate_exemptions:Partial<Record<'route'|'effectiveness',boolean>>;
 reason:string;revision:number;updated_at:string;updated_by:string;
};
export const hasMonthlyRecognition=(item:MonthlyConsideration|null|undefined)=>
 Boolean(item&&(Object.keys(item.metric_levels??{}).length>0||
 Object.values(item.gate_exemptions??{}).some(Boolean)));
export async function fetchMonthlyConsiderations(month:string,branchKey?:string):Promise<MonthlyConsideration[]>{
 let query=supabase.from('category_v2_monthly_considerations')
 .select('branch_key,month,seller_id,metric_levels,gate_exemptions,reason,revision,updated_at,updated_by').eq('month',month);
 if(branchKey)query=query.eq('branch_key',branchKey);
 const {data,error}=await query;
 if(error)throw error;
 return (data??[]) as MonthlyConsideration[];
}
export async function saveMonthlyConsideration(input:{
 branchKey:string;month:string;sellerId:number;metricLevels:Record<string,MonthlyLevel>;
 gateExemptions:Partial<Record<'route'|'effectiveness',boolean>>;
 reason:string;expectedRevision:number;
}):Promise<MonthlyConsideration>{
 const {data,error}=await supabase.rpc('admin_save_category_v2_monthly_consideration',{
  p_branch_key:input.branchKey,p_month:input.month,p_seller_id:input.sellerId,
  p_metric_levels:input.metricLevels,p_gate_exemptions:input.gateExemptions,
  p_reason:input.reason,p_expected_revision:input.expectedRevision
 });
 if(error)throw error;
 return data as MonthlyConsideration;
}

export type MonthlyConsiderationAudit={id:number;branch_key:string;month:string;seller_id:number;revision:number;prior:MonthlyConsideration|null;current_data:MonthlyConsideration;changed_at:string;changed_by:string};
export async function fetchMonthlyConsiderationHistory(month:string,page:number,filters:{branch?:string;sellerId?:number}={},pageSize=20){
 let query=supabase.from('category_v2_monthly_consideration_audit').select('id,branch_key,month,seller_id,revision,prior,current_data,changed_at,changed_by',{count:'exact'}).eq('month',month);
 if(filters.branch)query=query.eq('branch_key',filters.branch);
 if(filters.sellerId!==undefined)query=query.eq('seller_id',filters.sellerId);
 const {data,error,count}=await query.order('changed_at',{ascending:false}).order('id',{ascending:false}).range(page*pageSize,(page+1)*pageSize-1);
 if(error)throw error;
 return {rows:(data??[]) as MonthlyConsiderationAudit[],total:count??0};
}
export async function revokeMonthlyConsideration(record:MonthlyConsideration,reason:string){
 return saveMonthlyConsideration({branchKey:record.branch_key,month:record.month,sellerId:record.seller_id,metricLevels:{},gateExemptions:{},reason,expectedRevision:record.revision});
}
