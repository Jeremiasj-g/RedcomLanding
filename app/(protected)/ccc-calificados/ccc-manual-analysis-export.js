// Desktop-compatible worksheet layout, plus the web rounding criterion.
export function appendManualAnalysis(XLSX, target, source, groups, lines, branch) {
 const used=new Set(target.SheetNames.map(n=>n.toLowerCase()));
 const nameFor=(base)=>{const clean=String(base).replace(/[\\/*?:\[\]]/g,'-').slice(0,31)||'Análisis';let n=clean,i=2;while(used.has(n.toLowerCase())){const suffix=' '+i++;n=clean.slice(0,31-suffix.length)+suffix;}used.add(n.toLowerCase());return n;};
 for(const name of source.SheetNames) XLSX.utils.book_append_sheet(target,source.Sheets[name],nameFor(name));
 for(const [line,config] of Object.entries(lines)){
  const rows=groups[line]||[];
  const quota=config.umbral;
  const clients=new Map();
  const grid=[['Clientes','Descripción del artículo','Cantidades CON Cargo','Cantidades por bulto','Unidades compradas',null,null,'Clientes únicos','Unidades del cliente',quota?'Cuota de '+quota:'Sin cuota',null,'Cantidad que cumplieron cuota','Cuota','Código cliente','Unidades CCC por movimiento','Acumulado con redondeo CCC','Cumple criterio CCC (sin filtros)']];
  rows.forEach((r,i)=>{
   const id=String(r.cliente),name=r.detalleCliente||r.clienteNombre||id;
   const item=clients.get(id)||{name,raw:0,rounded:0};
   item.raw+=r.detalleUnidadesCompradas;item.rounded+=r.cantidad;clients.set(id,item);
   grid.push([name,r.artDesc,r.detalleCantidadConCargo,r.detalleUnidadesPorCaja,r.detalleUnidadesCompradas,null,null,null,null,null,null,null,null,id,r.cantidad]);
  });
  const sheet=XLSX.utils.aoa_to_sheet(grid);
  const end=Math.max(2,rows.length+1),clientEnd=Math.max(2,clients.size+1);
  const put=(address,cell)=>{sheet[address]=cell;};
  const number=(v,f,z)=>({t:'n',v,...(f?{f}:{}),...(z?{z}:{})});
  const bool=(v,f)=>({t:'b',v,f});
  const rawFormat='0.000000';
  rows.forEach((r,i)=>{const n=i+2;sheet['C'+n].z=rawFormat;put('E'+n,number(r.detalleUnidadesCompradas,'C'+n+'*D'+n,rawFormat));});
  let desktopCount=0,webCount=0;
  Array.from(clients.entries()).sort(([a,left],[b,right])=>right.raw-left.raw||a.localeCompare(b,'es',{numeric:true})).forEach(([id,item],i)=>{
   const n=i+2;
   const criterion=id.replace(/~/g,'~~').replace(/\*/g,'~*').replace(/\?/g,'~?').replace(/"/g,'""');
   const cond='"='+criterion+'"';
   const desktop=Math.sign(item.raw)*Math.floor(Math.abs(item.raw)+0.5)>=quota,web=item.rounded>=quota;
   put('H'+n,{t:'s',v:item.name});
   put('I'+n,number(item.raw,'SUMIF($N$2:$N$'+end+','+cond+',$E$2:$E$'+end+')',rawFormat));
   put('P'+n,number(item.rounded,'SUMIF($N$2:$N$'+end+','+cond+',$O$2:$O$'+end+')','0'));
   if(quota>0){put('J'+n,bool(desktop,'IF($M$2>0,ROUND(I'+n+',0)>=$M$2,"")'));put('Q'+n,bool(web,'IF($M$2>0,P'+n+'>=$M$2,"")'));desktopCount+=Number(desktop);webCount+=Number(web);}
  });
  put('M2',number(quota));if(quota>0)put('L2',number(desktopCount,'IF(M2>0,COUNTIF(J2:J'+clientEnd+',TRUE),"")'));
  put('P1',{t:'s',v:'Acumulado con redondeo CCC'});
  put('P'+(clientEnd+2),{t:'s',v:'Total calificados criterio CCC'});
  if(quota>0)put('Q'+(clientEnd+2),number(webCount,'COUNTIF(Q2:Q'+clientEnd+',TRUE)'));
  sheet['!ref']='A1:Q'+Math.max(end,clientEnd+2);
  sheet['!cols']=[40,55,23,22,23,3,3,40,23,18,3,35,12,12,24,28,28].map((wch,i)=>({wch,...(i===13?{hidden:true}:{})}));
  sheet['!rows']=[{hpt:32}];sheet['!autofilter']={ref:'A1:E'+end};
  sheet['!freeze']={xSplit:2,ySplit:1,topLeftCell:'C2',activePane:'bottomRight',state:'frozen'};
  for(let i=0;i<17;i++){const cell=sheet[XLSX.utils.encode_cell({r:0,c:i})];if(cell)cell.s={font:{bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'9F253D'}},alignment:{wrapText:true,vertical:'center'}};}
  XLSX.utils.book_append_sheet(target,sheet,nameFor(branch+' - '+(config.label||line)));
 }
}
