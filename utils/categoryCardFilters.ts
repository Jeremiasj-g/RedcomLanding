import type {CategoriaKey} from './categories';
import type {GateBlockedOpportunity} from '@/lib/categoryReached';

export type CategoryFilter=CategoriaKey|'ALL'|'POTENTIALS';
type FilterableCard={vendedor:string;person:{id:number};Supervisor:string;categoriaKey:CategoriaKey;gateOpportunity:GateBlockedOpportunity|null};
export function filterCategoryCards<T extends FilterableCard>(cards:T[],category:CategoryFilter,search:string,supervisor:string):T[]{
 const query=search.trim().toLocaleLowerCase('es');
 return cards.filter(card=>
  (!query||(card.vendedor+' '+card.person.id).toLocaleLowerCase('es').includes(query))
  &&(category==='ALL'||(category==='POTENTIALS'?card.gateOpportunity!==null:card.categoriaKey===category))
  &&(supervisor==='ALL'||card.Supervisor===supervisor));
}
