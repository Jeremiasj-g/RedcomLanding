// The manual universe is captured before hierarchy sanitization, using the same
// branch, line, and integer units as CCC. Only qualified customers are retained.
export function captureManualQualified(rowsByLine, lines) {
  const result = {};
  for (const [line, config] of Object.entries(lines)) {
    const clients = new Map();
    for (const row of rowsByLine[line] || []) {
      const id = String(row.cliente);
      let item = clients.get(id);
      if (!item) { item = {id, name: row.clienteNombre, units: 0, vendors: new Map()}; clients.set(id,item); }
      item.units += row.cantidad;
      const key = String(row.vendCod);
      const vendor = item.vendors.get(key) || {code:key,name:row.detalleVendedor || '',units:0};
      vendor.units += row.cantidad; item.vendors.set(key,vendor);
    }
    result[line] = Array.from(clients.values()).filter(item=>item.units>=config.umbral).map(item=>({...item,vendors:Array.from(item.vendors.values())}));
  }
  return result;
}
export function reconcileQualified(manual, structure, sales, quota, displayedCount) {
  const padronCounts = new Map();
  for (const supervisor of Object.values(structure)) for (const vendor of Object.values(supervisor.vendedores)) {
    if (!vendor.tienePadron) continue;
    for (const route of Object.values(vendor.rutas)) for (const id of route.keys()) {
      const key=String(id); padronCounts.set(key,(padronCounts.get(key)||0)+1);
    }
  }
  const byId = new Map(manual.map(item=>[item.id,item]));
  const differences = [];
  for (const item of manual) {
    const eligibleUnits = sales.get(item.id)||0;
    const assignments = padronCounts.get(item.id)||0;
    const count = eligibleUnits>=quota?assignments:0;
    if (count===1) continue;
    const reason = count>1?'duplicate':eligibleUnits<quota
      ? (item.vendors.every(v=>Number(v.code)===0)?'office':'hierarchy')
      : 'padron';
    differences.push({...item,eligibleUnits,reason,impact:count-1,assignments});
  }
  // Filtering negative transactions may make a client qualify only in CCC.
  for (const [id,assignments] of padronCounts) {
    if (byId.has(id)||(sales.get(id)||0)<quota) continue;
    differences.push({id,name:'Cliente '+id,units:null,vendors:[],eligibleUnits:sales.get(id),reason:'cccOnly',impact:assignments,assignments});
  }
  const explained= differences.reduce((n,row)=>n+row.impact,0);
  return {manualCount:manual.length,cccCount:displayedCount,difference:manual.length-displayedCount,unexplained:displayedCount-manual.length-explained,rows:differences};
}
