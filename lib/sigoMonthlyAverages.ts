export type SigoMonthlyAverage={id:number;supervisor:string;seller:string;days:number;seconds:number;daysToConsider:number;excludedDays:number[];unvisited:number};
type AveragePerson={id:number;name:string;branch:string;role:string;superior:string;force?:string};
type AverageDaily={visit_date:string;seller_name:string;seller_id:number|null;corrected_start:string|null;corrected_end:string|null;reason:string|null;branch:string;sales_force:string;unvisited_clients:number;pdv_considered?:boolean;first_visit:string|null;last_visit:string|null};
export type SigoTeam={branch:string;force:string};

export const normalizeSigoText=(value:unknown)=>String(value??'').trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
export function sigoDurationSeconds(start:string|null,end:string|null):number|null{
 if(!start||!end)return null;
 const seconds=(time:string)=>{const [h,m,s]=time.split(':').map(Number);return h*3600+m*60+s;};
 const duration=seconds(end)-seconds(start);
 return Number.isFinite(duration)&&duration>=0?duration:null;
}

/** El valor original de SIGO siempre se conserva; la consideración solo afecta cálculos. */
export function effectiveSigoUnvisited(row:{unvisited_clients:number;pdv_considered?:boolean}):number{
 return row.pdv_considered===true?0:(row.unvisited_clients??0);
}

/** Misma fuente y reglas para la tabla, la exportación individual y la general. */
export function calculateSigoMonthlyAverages(rows:AverageDaily[],personnel:AveragePerson[],month:string,team:SigoTeam):SigoMonthlyAverage[]{
 const groups=new Map<string,AverageDaily[]>();
 const key=(id:number|null,name:string,force:string|undefined)=>JSON.stringify([id,normalizeSigoText(name),force]);
 for(const row of rows){
  if(row.branch!==team.branch||(team.force!=='all'&&row.sales_force!==team.force)||row.visit_date.slice(0,7)!==month)continue;
  const id=key(row.seller_id,row.seller_name,row.sales_force);
  const group=groups.get(id)??[];group.push(row);groups.set(id,group);
 }
 return personnel.filter(person=>normalizeSigoText(person.role)==='VENDEDOR'&&person.branch===team.branch&&(team.force==='all'||person.force===team.force)).flatMap(person=>{
  const matching=groups.get(key(person.id,person.name,person.force))??[];
  const durations=matching.filter(item=>!item.reason).map(item=>sigoDurationSeconds(item.corrected_start??item.first_visit,item.corrected_end??item.last_visit)).filter((seconds):seconds is number=>seconds!==null);
  const excludedDays=[...new Set(matching.filter(item=>Boolean(item.reason?.trim())).map(item=>item.visit_date))].sort().map(date=>Number(date.slice(8,10)));
  const supervisor=personnel.find(p=>normalizeSigoText(p.role)==='SUPERVISOR'&&normalizeSigoText(p.branch)===normalizeSigoText(person.branch)&&normalizeSigoText(p.name)===normalizeSigoText(person.superior))?.name??'—';
  const unvisited=matching.reduce((sum,item)=>sum+effectiveSigoUnvisited(item),0);
  if(!durations.length&&!excludedDays.length&&!unvisited&&!matching.some(row=>row.pdv_considered))return [];
  return [{seller:person.name,id:person.id,supervisor,days:durations.length,daysToConsider:excludedDays.length,excludedDays,seconds:durations.reduce((sum,seconds)=>sum+seconds,0),unvisited}];
 }).sort((a,b)=>a.seller.localeCompare(b.seller,'es'));
}
