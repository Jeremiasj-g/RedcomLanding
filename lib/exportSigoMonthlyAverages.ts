import {col,escapeXml,multiSheetWorkbook,downloadWorkbook} from '@/lib/xlsxWriter';
import type {SigoMonthlyAverage} from '@/lib/sigoMonthlyAverages';
export type {SigoMonthlyAverage} from '@/lib/sigoMonthlyAverages';
export type SigoAverageSheet={name:string;rows:SigoMonthlyAverage[]};
export function formatExcludedDays(days:number[]):string{return days.length?'No el '+days.join(', '):'';}
function averageWorksheet(rows:SigoMonthlyAverage[]):string{
 const headers=['Cod vendedor','Supervisor','Vendedor','Hora promedio','Días a considerar','Detalle de días','PDV sin visitar (cálculo)'];
 const cell=(row:number,column:number,value:string|number|null,style=0)=>value===null?'':`<c r="${col(column)}${row}" s="${style}"${typeof value==='number'?'':' t="inlineStr"'}>${typeof value==='number'?'<v>'+value+'</v>':'<is><t xml:space="preserve">'+escapeXml(value)+'</t></is>'}</c>`;
 const xmlRows=[`<row r="1">${headers.map((h,i)=>cell(1,i,h,1)).join('')}</row>`,...rows.map((r,i)=>{const n=i+2;const detail=formatExcludedDays(r.excludedDays);const height=detail.length>40?' ht="'+(Math.ceil(detail.length/40)*15)+'" customHeight="1"':'';return `<row r="${n}"${height}>${[r.id,r.supervisor,r.seller,r.days?Math.round(r.seconds/r.days)/86400:null,r.daysToConsider,detail||null,r.unvisited].map((v,j)=>cell(n,j,v,j===3?2:j===5?3:0)).join('')}</row>`;})];
 const worksheet=`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${[15,30,34,19,21,45,25].map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${xmlRows.join('')}</sheetData><autoFilter ref="A1:G${rows.length+1}"/></worksheet>`;
 return worksheet;
}
const styles='<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Aptos"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Aptos"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF334155"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs></styleSheet>';
export function createSigoAverageWorkbook(sheets:SigoAverageSheet[]):Blob{
 return multiSheetWorkbook(sheets.map(sheet=>({name:sheet.name,worksheet:averageWorksheet(sheet.rows)})),styles);
}
export function exportSigoMonthlyAverages(rows:SigoMonthlyAverage[],month:string,branch:string,force:string){
 const scope=(branch+'_'+force).replace(/[^a-zA-Z0-9_-]+/g,'_');
 downloadWorkbook(createSigoAverageWorkbook([{name:'Promedios SIGO',rows}]),'REDCOM_Horarios_'+month+'_'+scope+'.xlsx');
}
export function exportSigoGeneralMonthlyAverages(sheets:SigoAverageSheet[],month:string){
 downloadWorkbook(createSigoAverageWorkbook(sheets),'REDCOM_Horarios_'+month+'_General.xlsx');
}
