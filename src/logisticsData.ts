import { assetTagText, normalizeAssetTag, type AssetPart, type AssetTag } from "./assetTags";
import type { DeviceTemplate } from "./types";
import type { ProductionCategory, ProductionRow } from "./productionData";
export interface StockItem {reference?:string;parts?:AssetPart[];nextPartNumber?:number;template?:DeviceTemplate;cableKind?:string;id:string;name:string;category:ProductionCategory;quantity:number;length:string;owner:string;location:string;caseId:string;notes:string}
export interface StockCase {id:string;name:string;location:string;notes:string}
export interface StockOwner {name:string;type:"company"|"personal"|"loan"|"rental"|"other";code?:string}
export interface Stockroom {version:1;items:StockItem[];cases:StockCase[];owners?:StockOwner[];referenceCounters?:Record<string,number>}
export function stockOwnerOptions(stock:Stockroom,projectSources:ReadonlyArray<{name:string;type:string}> = []):StockOwner[]{
  const options=new Map<string,StockOwner>();
  const add=(name:string,type:StockOwner["type"],code?:string)=>{name=name.trim();if(name)options.set(name.toLowerCase(),{name,type,...(code?{code}:{})});};
  add("Company","company");add("Personal","personal");
  for(const i of stock.items)if(i.owner.trim()&&!options.has(i.owner.trim().toLowerCase()))add(i.owner,"company");
  for(const s of projectSources)if(["company","personal","loan","rental","other"].includes(s.type))add(s.name,s.type as StockOwner["type"]);
  for(const owner of stock.owners??[])add(owner.name,owner.type,owner.code);
  return [...options.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
export interface EventContainer {id:string;name:string;caseId:string;destination:string;notes:string}
export interface Allocation {id:string;quantity:number;containerId:string;stockId:string;storage:string;stockOwner?:string;asset?:AssetTag}
export interface Logistics {containers:EventContainer[]; allocations:Record<string,{signature:string;parts:Allocation[]}>}
export const emptyStockroom=():Stockroom=>({version:1,items:[],cases:[]});
export const emptyLogistics=():Logistics=>({containers:[],allocations:{}});
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const str=(v:unknown)=>typeof v==="string"?v:"";
const list=(v:unknown)=>Array.isArray(v)?v:[];
const qty=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?Math.min(100000,Math.max(0,Math.floor(v))):0;
export const logisticsId=()=>crypto.randomUUID();
export function normalizeLogistics(v:unknown):Logistics{
  const raw=obj(v),containers:EventContainer[]=[],seen=new Set<string>();
  for(const value of list(raw.containers)){const c=obj(value),id=str(c.id),name=str(c.name).trim();if(!id||!name||seen.has(id))continue;seen.add(id);containers.push({id,name,caseId:str(c.caseId),destination:str(c.destination),notes:str(c.notes)});}
  const allocations:Logistics["allocations"]={};
  for(const [id,value] of Object.entries(obj(raw.allocations))){if(!/^(device|cable|manual|rack|rack-accessory):/.test(id))continue;const v=obj(value),parts:Allocation[]=[],seenParts=new Set<string>();for(const p of list(v.parts)){const x=obj(p),asset=normalizeAssetTag(x.asset),pid=str(x.id),quantity=qty(x.quantity);if(!pid||!quantity||seenParts.has(pid))continue;seenParts.add(pid);parts.push({id:pid,quantity,containerId:seen.has(str(x.containerId))?str(x.containerId):"",stockId:str(x.stockId),storage:str(x.storage),...(str(x.stockOwner)?{stockOwner:str(x.stockOwner)}:{}),...(asset&&quantity===1?{asset}:{})});}if(parts.length)allocations[id]={signature:str(v.signature),parts};}
  return {containers,allocations};
}
export function rowAllocations(row:ProductionRow,log:Logistics):Allocation[]{
  const a=log.allocations[row.id];if(a?.signature!==row.signature)return [];
  let remaining=row.quantity;return a.parts.flatMap(p=>{const quantity=Math.min(remaining,p.quantity);remaining-=quantity;return quantity>0?[{...p,quantity}]:[];});
}
export function setAllocations(log:Logistics,row:ProductionRow,parts:Allocation[]):Logistics{
  const updated={...log,allocations:{...log.allocations,[row.id]:{signature:row.signature,parts}}};
  return {...updated,allocations:{...updated.allocations,[row.id]:{signature:row.signature,parts:rowAllocations(row,updated)}}};
}
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
// Explicit units only; estimates and bare numbers are never automatically matched.
export function lengthMm(s:string):number|null{
  const m=s.trim().toLowerCase().replace(",",".").match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m|ft|feet|foot|in|inch|inches|['"])$/);
  if(!m)return null;
  const factor:Record<string,number>={mm:1,cm:10,m:1000,ft:304.8,feet:304.8,foot:304.8,"'":304.8,in:25.4,inch:25.4,inches:25.4,'"':25.4};
  const n=Number(m[1])*factor[m[2]];return n>0&&Number.isFinite(n)?Math.round(n*1000)/1000:null;
}
export function identityStockMatches(row:ProductionRow,stock:Stockroom):StockItem[]{
  if(row.stockroomItemId)return stock.items.filter(i=>i.id===row.stockroomItemId);
  if(row.templateId)return stock.items.filter(i=>i.template?.id===row.templateId&&i.category===row.category);
  const len=lengthMm(row.length);
  return row.cableKind&&len!==null?stock.items.filter(i=>i.category===row.category&&i.cableKind===row.cableKind&&lengthMm(i.length)===len):[];
}
/** Name matches are only suggestions for manual review. */
export function matchingStock(row:ProductionRow,stock:Stockroom):StockItem[]{
  const exact=identityStockMatches(row,stock);if(exact.length)return exact;
  return stock.items.filter(i=>norm(i.name)===norm(row.name)&&i.category===row.category&&norm(i.length)===norm(row.length));
}
export interface PackingLine {name:string;length:string;quantity:number;source:string;storage:string;detail:string;notes:string;rowId:string;assetText?:string}
export interface PackingGroup {key:string;name:string;destination:string;notes:string;lines:PackingLine[]}
export function packingGroups(rows:ProductionRow[],log:Logistics,sourceName:(id:string)=>string,stage:"packing"|"teardown"|"return"):PackingGroup[]{
  const groups=new Map<string,PackingGroup>();
  const add=(key:string,name:string,destination:string,notes:string,line:PackingLine)=>{let g=groups.get(key);if(!g){g={key,name,destination,notes,lines:[]};groups.set(key,g);}g.lines.push(line);};
  for(const r of rows){
    const count=stage==="teardown"?Math.max(0,r.counts.setup-r.counts.teardown):stage==="return"?Math.max(0,r.quantity-r.counts.return):Math.max(0,r.quantity-r.counts.packing);
    if(!count)continue;
    const source=sourceName(r.sourceId), parts=rowAllocations(r,log);
    const allocated=parts.reduce((n,p)=>n+p.quantity,0);
    const fallback:Allocation={id:"unallocated",quantity:r.quantity-allocated,containerId:"",stockId:"",storage:""};
    const all=[...parts,...(fallback.quantity>0?[fallback]:[])];
    const line=(quantity:number,storage:string,notes=r.notes,stockOwner="",assetText=""):PackingLine=>({name:r.name,length:r.length,quantity,source:stockOwner&&norm(stockOwner)!==norm(source)?source+" · Stock: "+stockOwner:source,storage,detail:r.detail,notes,rowId:r.id,...(assetText?{assetText}:{})});
    // Quantities are tracked per manifest row, not per box. Never guess which
    // box is affected if only part of a split row still needs action.
    const destinations=new Set(all.map(p=>JSON.stringify([p.containerId,p.storage])));
    if(count<r.quantity&&destinations.size>1){const choices=[...new Set(all.map(p=>log.containers.find(c=>c.id===p.containerId)?.name??"Unassigned"))].join(", ");add("verify","Verify partial quantities","","The quantity is known, but the exact box distribution is not.",line(count,"",[r.notes,"Check planned destinations: "+choices].filter(Boolean).join(" · ")));continue;}
    let remaining=count;
    for(const p of all){const n=Math.min(p.quantity,remaining);remaining-=n;if(!n)continue;const c=log.containers.find(x=>x.id===p.containerId);add(c?.id??"unassigned",c?.name??"Unassigned container",c?.destination??"",c?.notes??"",line(n,p.storage,r.notes,p.stockOwner,assetTagText(p.asset)));}
  }
  return [...groups.values()].sort((a,b)=>Number(a.key==="unassigned"||a.key==="verify")-Number(b.key==="unassigned"||b.key==="verify")||a.name.localeCompare(b.name));
}
export function stockUsage(rows:ProductionRow[],log:Logistics){
  const used=new Map<string,number>();
  for(const r of rows)if(!r.excluded)for(const p of rowAllocations(r,log))if(p.stockId)used.set(p.stockId,(used.get(p.stockId)??0)+p.quantity);
  return used;
}

// An advisory comparison for owned-source rows only. Linked allocations are
// deducted first to avoid presenting the same stock as available twice.
export function stockShortages(rows:ProductionRow[],log:Logistics,stock:Stockroom,sources:ReadonlyArray<{id:string;name:string;type:string}>){
  const used=stockUsage(rows,log), requirements=new Map<string,{row:ProductionRow;owner:string;quantity:number}>();
  for(const row of rows){
    if(row.excluded)continue;
    const source=sources.find(s=>s.id===row.sourceId);if(!source||!["company","personal"].includes(source.type))continue;
    const quantity=row.quantity-rowAllocations(row,log).filter(p=>p.stockId).reduce((n,p)=>n+p.quantity,0);
    if(quantity<=0)continue;
    const key=JSON.stringify([norm(row.name),row.category,norm(row.length),norm(source.name)]);
    const old=requirements.get(key);if(old)old.quantity+=quantity;else requirements.set(key,{row,owner:source.name,quantity});
  }
  return [...requirements.values()].map(r=>({...r,available:matchingStock(r.row,stock).filter(i=>norm(i.owner)===norm(r.owner)).reduce((n,i)=>n+Math.max(0,i.quantity-(used.get(i.id)??0)),0)}));
}
