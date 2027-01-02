import {assetTag,assetTagText} from "./assetTags";
import type { DeviceTemplate } from "./types";
import { emptyLogistics, identityStockMatches, logisticsId, rowAllocations, setAllocations, stockUsage, stockOwnerOptions, type StockItem, type Stockroom } from "./logisticsData";
import { updateAssignment, type ProductionData, type ProductionRow } from "./production";
const norm=(s:string)=>s.trim().toLowerCase();
export const schematicStockItems=(stock:Stockroom)=>stock.items.filter(i=>["Equipment","Adapter"].includes(i.category));
export function stockTemplate(item:StockItem):DeviceTemplate{
  return {...(item.template??{deviceType:item.category==="Adapter"?"adapter":"custom",ports:[]}),label:item.name,isVenueProvided:false,stockroomItemId:item.id,searchTerms:[...(item.template?.searchTerms??[]),"Stockroom",item.owner,item.location,assetTagText(assetTag(item))]};
}
export function linkStock(data:ProductionData,row:ProductionRow,item:StockItem,stock:Stockroom):ProductionData{
  let next=data,log=data.logistics??emptyLogistics();
  // Existing splits are never silently replaced.
  const parts=rowAllocations(row,log);
  if(parts.length>1||item.reference&&row.quantity!==1)return data;
  const source=data.sources.find(s=>norm(s.name)===norm(item.owner)&&s.type!=="venue");
  let sourceId=source?.id;
  if(!sourceId&&item.owner.trim()){
    sourceId=logisticsId();next={...next,sources:[...next.sources,{id:sourceId,name:item.owner,type:stockOwnerOptions(stock,data.sources).find(o=>norm(o.name)===norm(item.owner))?.type??"company"}]};
  }
  if(sourceId&&sourceId!==row.sourceId)next=updateAssignment(next,row,{sourceId});
  const stockCase=stock.cases.find(c=>c.id===item.caseId);
  let containerId=parts[0]?.containerId??"";
  if(!containerId&&stockCase){
    const box=log.containers.find(c=>c.caseId===stockCase.id);
    containerId=box?.id??logisticsId();
    if(!box)log={...log,containers:[...log.containers,{id:containerId,caseId:stockCase.id,name:stockCase.name,destination:stockCase.location,notes:stockCase.notes}]};
  }
  return {...next,logistics:setAllocations(log,row,[{id:parts[0]?.id??logisticsId(),quantity:row.quantity,stockId:item.id,stockOwner:item.owner,...(assetTag(item,row.quantity)?{asset:assetTag(item,row.quantity)}:{}),storage:item.location||stockCase?.location||"",containerId}])};
}
export function reconcileStock(data:ProductionData,rows:ProductionRow[],stock:Stockroom):ProductionData{
  let next=data;
  for(const row of rows){
    const parts=rowAllocations(row,next.logistics??emptyLogistics());
    if(parts.some(p=>p.stockId)){
      const updated=parts.map(p=>{const item=stock.items.find(i=>i.id===p.stockId);if(!item)return p;const {asset:old,...rest}=p;const asset=assetTag(item,p.quantity);if(JSON.stringify(old)===JSON.stringify(asset))return p;return asset?{...rest,asset}:rest;});
      if(JSON.stringify(updated)!==JSON.stringify(parts))next={...next,logistics:setAllocations(next.logistics??emptyLogistics(),row,updated)};
      continue;
    }
    if(row.excluded||parts.length>1||parts.some(p=>p.stockId)||Object.values(row.counts).some(Boolean))continue;
    const assignment=next.assignments[row.id];
    if(assignment?.sourceId===""||(!row.sourceId&&assignment?.excluded!==undefined))continue;
    const source=next.sources.find(s=>s.id===row.sourceId);
    if(source&&source.type==="venue")continue;
    const matches=identityStockMatches(row,stock).filter(i=>!source||norm(i.owner)===norm(source.name));
    if(matches.length!==1)continue;
    const i=matches[0];
    const available=i.quantity-(stockUsage(rows,next.logistics??emptyLogistics()).get(i.id)??0);
    // A direct Stockroom pick expresses intent even when the stock is insufficient.
    if((!row.stockroomItemId||i.reference)&&available<row.quantity)continue;
    next=linkStock(next,row,i,stock);
  }
  return next;
}
export function setRowBox(data:ProductionData,row:ProductionRow,containerId:string):ProductionData{
  const log=data.logistics??emptyLogistics(),p=rowAllocations(row,log);
  if(p.length>1)return data;
  return {...data,logistics:setAllocations(log,row,[{...(p[0]??{id:logisticsId(),quantity:row.quantity,stockId:"",storage:""}),containerId}])};
}
export function changeRowSource(data:ProductionData,row:ProductionRow,sourceId:string):ProductionData{
  const next=updateAssignment(data,row,{sourceId});
  if(sourceId===row.sourceId)return next;
  const log=data.logistics??emptyLogistics(),parts=rowAllocations(row,log);
  // Changing provenance explicitly unlinks stock, but keeps event box assignment.
  return parts.length?{...next,logistics:setAllocations(log,row,parts.map(p=>({...p,stockId:"",stockOwner:undefined,asset:undefined,storage:""})))}:next;
}
