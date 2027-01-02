import {assetTagText,type AssetTag} from "./assetTags";
import { emptyLogistics, rowAllocations } from "./logisticsData";
import { appliesToStage, stageProgress, stageQuantity, groupChecklistRows, summarizeChecklist, setGroupProgress, type ProductionData, type ProductionRow, type ProductionStage } from "./production";

export const CREW_STAGES:Record<ProductionStage,string>={packing:"Packing",setup:"Setup / unpacking",teardown:"Teardown",return:"Return"};
export interface PlannedContainer {name:string;quantity:number}
export function checklistContainers(rows:ProductionRow[],data:ProductionData):PlannedContainer[]{
  const log=data.logistics??emptyLogistics(),totals=new Map<string,number>();
  const add=(name:string,n:number)=>{if(n>0)totals.set(name,(totals.get(name)??0)+n);};
  for(const r of rows){
    let remainder=r.quantity;
    for(const p of rowAllocations(r,log)){add(log.containers.find(c=>c.id===p.containerId)?.name??"Unassigned box",p.quantity);remainder-=p.quantity;}
    add("Unassigned box",remainder);
  }
  return [...totals].map(([name,quantity])=>({name,quantity})).sort((a,b)=>a.name.localeCompare(b.name));
}
export const checklistStorage=(rows:ProductionRow[],data:ProductionData)=>[...new Set(rows.flatMap(r=>rowAllocations(r,data.logistics??emptyLogistics()).map(p=>p.storage)).filter(Boolean))].join(" · ");
export const checklistAssets=(rows:ProductionRow[],data:ProductionData):AssetTag[]=>[...new Map(rows.flatMap(r=>rowAllocations(r,data.logistics??emptyLogistics()).flatMap(p=>p.asset?[[p.asset.reference,p.asset] as const]:[]))).values()];
export const checklistAssetText=(rows:ProductionRow[],data:ProductionData)=>checklistAssets(rows,data).map(assetTagText).join(" · ");
export const containerSummary=(boxes:PlannedContainer[])=>boxes.map(p=>boxes.length===1?p.name:p.quantity+" × "+p.name).join(" · ");
/** Identical items can share a check only when the room and planned containers match. */
export function crewGroups(rows:ProductionRow[],data:ProductionData,stage:ProductionStage):ProductionRow[][]{
  return groupChecklistRows(rows,stage).flatMap(group=>{
    const groups=new Map<string,ProductionRow[]>();
    for(const row of group){
      const boxes=checklistContainers([row],data);
      const key=JSON.stringify([row.location,boxes.map(b=>[b.name,b.quantity/row.quantity]),checklistAssets([row],data).map(a=>a.reference)]);
      const list=groups.get(key)??[];list.push(row);groups.set(key,list);
    }
    return [...groups.values()];
  });
}
const keyHash=(value:string)=>{
  let a=2166136261,b=0x9e3779b9;
  for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),16777619);b=Math.imul(b^value.charCodeAt(i),2246822519);}
  return (a>>>0).toString(36)+"-"+(b>>>0).toString(36);
};
export function crewGroupKey(rows:ProductionRow[],data:ProductionData,stage:ProductionStage){
  // Do not expose private connection signatures in the public projection.
  return keyHash(JSON.stringify([stage,rows.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(r=>[r.id,r.signature,r.sourceId,r.location,stageQuantity(r,stage),checklistContainers([r],data)])]));
}
export interface CrewCheckItem {
  key:string;name:string;length:string;room:string;source:string;containers:PlannedContainer[];collectFrom?:string;
  assets?:AssetTag[];total:number;done:number;lastChecked?:{name:string;at:string;actor?:"admin"|"crew"};openIssues:number;
}
export function crewCheckItems(rows:ProductionRow[],data:ProductionData,stage:ProductionStage):{items:CrewCheckItem[];groups:Map<string,ProductionRow[]>}{
  const groups=new Map<string,ProductionRow[]>(),items:CrewCheckItem[]=[];
  for(const list of crewGroups(rows.filter(r=>appliesToStage(r,data,stage)),data,stage)){
    const r=list[0],summary=summarizeChecklist(list,stage),key=crewGroupKey(list,data,stage);
    if(!summary.total)continue;
    groups.set(key,list);
    const ids=new Set(list.map(r=>r.id)),last=(data.crewActivity??[]).findLast(e=>e.stage===stage&&e.rowIds.some(id=>ids.has(id)));
    items.push({key,name:r.name,length:r.length||(r.estimatedLength?"Est. "+r.estimatedLength:""),room:r.location||"Unassigned area",source:data.sources.find(s=>s.id===r.sourceId)?.name??"Unassigned",containers:checklistContainers(list,data),assets:checklistAssets(list,data),total:summary.total,done:summary.done,openIssues:data.issues.filter(e=>!e.resolvedAt&&e.stage===stage&&e.rowIds.some(id=>ids.has(id))).length,...(stage==="packing"?{collectFrom:checklistStorage(list,data)}:{}),...(last?{lastChecked:{name:last.name,at:last.at,actor:last.actor}}:{})});
  }
  items.sort((a,b)=>a.room.localeCompare(b.room)||containerSummary(a.containers).localeCompare(containerSummary(b.containers))||a.name.localeCompare(b.name));
  return {items,groups};
}
export function crewProgressMatches(rows:ProductionRow[],stage:ProductionStage,expected:number){return rows.reduce((n,r)=>n+stageProgress(r,stage),0)===expected;}

/** Shared event writer for organizer and guest changes. Record only actual changed rows. */
export function setLoggedChecklistProgress(data:ProductionData,rows:ProductionRow[],stage:ProductionStage,done:number,name:string,actor:"admin"|"crew",id:string,at:string):ProductionData{
  const from=summarizeChecklist(rows,stage).done;
  const next=setGroupProgress(data,rows,stage,done);
  if(next===data||!rows.length)return data;
  const changed=rows.filter(r=>(next.assignments[r.id]?.counts?.[stage]??0)!==stageProgress(r,stage));
  if(!changed.length)return next;
  const to=rows.reduce((n,r)=>n+Math.min(stageQuantity(r,stage),next.assignments[r.id]?.counts?.[stage]??stageProgress(r,stage)),0);
  const r=rows[0],event={id,name,actor,at,stage,rowIds:changed.map(r=>r.id),item:[r.name,r.length].filter(Boolean).join(" · ").slice(0,250),from,to};
  return {...next,crewActivity:[...(data.crewActivity??[]),event].slice(-2000)};
}
