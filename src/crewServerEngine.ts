// Shared pure engine, bundled for Node/Workers. Always compute eligible rows from
// the actual saved project, never accept quantities or row IDs asserted by guests.
import type { SchematicFile } from "./types";
import { registerTypes } from "./typeRegistry";
import { normalizeTypeDefs } from "./customTypes";
import { productionRows, normalizeProduction, setGroupProgress, type ProductionStage } from "./production";
import { crewCheckItems,crewProgressMatches,CREW_STAGES } from "./crewChecklist";
export function crewProject(doc:SchematicFile,stage:ProductionStage){
  registerTypes("document",normalizeTypeDefs(doc.customTypes));
  try{
    const data=normalizeProduction(doc.production);
    const rows=productionRows(doc,data,{scheme:doc.cableNamingScheme??"type-prefix",digits:doc.cableIdDigits,prefixes:doc.cableIdPrefixes,sequentialPrefix:doc.cableIdSequentialPrefix});
    return {data,...crewCheckItems(rows,data,stage)};
  }finally{registerTypes("document",{});}
}
export function crewView(doc:SchematicFile,stage:ProductionStage){
  return {project:doc.name,stage,stageLabel:CREW_STAGES[stage],items:crewProject(doc,stage).items};
}
export function crewUpdate(doc:SchematicFile,stage:ProductionStage,key:string,expected:number,done:number,name:string,id:string,at:string){
  const {data,items,groups}=crewProject(doc,stage),rows=groups.get(key),item=items.find(i=>i.key===key);
  if(!rows||!item||!crewProgressMatches(rows,stage,expected))return {error:"Checklist changed. Refresh and try again."};
  if(!Number.isSafeInteger(done)||done<0||done>item.total)return {error:"Invalid quantity."};
  if(done===expected)return {document:doc,unchanged:true};
  const next=setGroupProgress(data,rows,stage,done);
  const event={id,name,at,stage,rowIds:rows.map(r=>r.id),item:[item.name,item.length].filter(Boolean).join(" · ").slice(0,250),from:expected,to:done};
  return {document:{...doc,production:{...next,crewActivity:[...(data.crewActivity??[]),event].slice(-2000)}}};
}
