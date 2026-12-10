// The source is an aggregate report, not a transaction ledger. Match only
// unambiguous aggregate balances by branch, period, customer, line and SKU.
export function reconcileExcludedReturns(rows, isEligible) {
 const buckets=new Map();
 for(const row of rows){
  if(!row.artKey||row.cliente==null||!row.periodKey||!Number.isFinite(row.cantidad)||!row.cantidad)continue;
  const key=JSON.stringify([row.sucursal,row.periodKey,String(row.cliente),row.linea,row.artKey]);
  let b=buckets.get(key);if(!b){b={eligible:0,excludedPositive:0,returns:[]};buckets.set(key,b);}
  if(isEligible(row))b.eligible+=row.cantidad;
  else if(row.cantidad>0)b.excludedPositive+=row.cantidad;
  else b.returns.push(row);
 }
 const adjustments=[],ambiguous=[];
 for(const b of buckets.values()){
  if(!b.returns.length)continue;
  const returned=b.returns.reduce((n,row)=>n-row.cantidad,0);
  if(b.excludedPositive===0&&b.eligible>=returned){
   for(const row of b.returns)adjustments.push({...row,returnAdjustment:true});
  }else for(const row of b.returns)ambiguous.push({id:String(row.cliente),line:row.linea,sku:row.artKey,units:row.cantidad});
 }
 return {adjustments,ambiguous};
}
