// Las fechas de carga se obtienen de los registros del mes y la sucursal ya autorizados.
export function latestImportDate(values:Iterable<string|null|undefined>):string|null{
 let latest:number|null=null;
 for(const value of values){
  if(!value)continue;
  const timestamp=Date.parse(value);
  if(Number.isFinite(timestamp)&&(latest===null||timestamp>latest))latest=timestamp;
 }
 return latest===null?null:new Date(latest).toISOString();
}

const dateFormat=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',day:'2-digit',month:'2-digit',year:'numeric'});
const timeFormat=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hour12:false});
export function formatImportDate(value:string):string{
 const date=new Date(value);
 return dateFormat.format(date)+' · '+timeFormat.format(date);
}
