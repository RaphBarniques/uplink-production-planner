import { appliesToStage, stageQuantity, stageProgress, type ProductionData, type ProductionRow, type ProductionStage } from "./production";
import { emptyLogistics, packingGroups, rowAllocations } from "./logisticsData";
import {checklistAssetText,checklistContainers,containerSummary} from "./crewChecklist";
import type { TitleBlock } from "./types";

export const DOCUMENT_TYPES = {
  manifest:"Equipment manifest", connections:"Connection schedule", packing:"Packing checklist",
  setup:"Setup checklist", teardown:"Teardown by box", return:"Return by box",
  contents:"Planned box contents", labels:"Box labels / signs",
} as const;
export type DocumentType = keyof typeof DOCUMENT_TYPES;
export interface DocumentOptions {
  type:DocumentType; source:string; area:string; container:string; remaining:boolean; includeNotes:boolean; includeSources:boolean; packingByBox?:boolean;
}
export const defaultDocumentOptions:DocumentOptions={type:"manifest",source:"all",area:"all",container:"all",remaining:true,includeNotes:false,includeSources:true};
export interface DocumentLine {cells:string[];quantity:number}
export interface DocumentSection {key:string;title:string;description?:string;lines:DocumentLine[];label?:boolean}
export interface ProductionDocument {title:string;project:string;metadata:string[];scope:string;notice:string;columns:{label:string;width:number}[];sections:DocumentSection[];checklist:boolean;pagePerSection:boolean}
export const isBoxDocument=(type:DocumentType,packingByBox=false)=>["teardown","return","contents","labels"].includes(type)||(type==="packing"&&packingByBox);
const column=(label:string,width:number)=>({label,width});
const join=(...parts:(string|undefined)[])=>parts.filter(Boolean).join(" · ");
const notes=(r:ProductionRow,include:boolean)=>include?r.notes:"";
const length=(r:ProductionRow)=>r.length|| (r.estimatedLength?"Est. "+r.estimatedLength:r.category==="Cable"||r.cable?"Not set":"");
const rowName=(r:ProductionRow)=>join(r.name,length(r));
const groupBy=(rows:ProductionRow[],key:(r:ProductionRow)=>string,label:(r:ProductionRow)=>string,line:(r:ProductionRow)=>DocumentLine):DocumentSection[]=>{
  const groups=new Map<string,DocumentSection>();
  for(const r of rows){const k=key(r);let g=groups.get(k);if(!g){g={key:k,title:label(r),lines:[]};groups.set(k,g);}g.lines.push(line(r));}
  return [...groups.values()].sort((a,b)=>a.title.localeCompare(b.title));
};
export function buildProductionDocument(rows:ProductionRow[],data:ProductionData,project:string,titleBlock:Partial<TitleBlock>,options:DocumentOptions,generatedAt:string):ProductionDocument{
  const {type,source,area,container,remaining,includeNotes,includeSources}=options;
  const sourceName=(id:string)=>data.sources.find(s=>s.id===id)?.name??"Unassigned";
  const log=data.logistics??emptyLogistics();
  const scoped=rows.filter(r=>!r.excluded&&(source==="all"||r.sourceId===source)&&(area==="all"||r.location===area));
  const visibleSource=includeSources?[column("Provided by",19)]:[];
  const sourceCell=(r:ProductionRow)=>includeSources?[sourceName(r.sourceId)]:[];
  const noteCell=(r:ProductionRow)=>includeNotes?[notes(r,true)]:[];
  const noteColumn=includeNotes?[column("Notes",22)]:[];
  const scope=join(type==="labels"?"":source!=="all"?(includeSources?"Source: "+sourceName(source):"Source filter applied"):"",type==="labels"?"":area!=="all"?"Area: "+(area||"No area"):"",isBoxDocument(type,options.packingByBox)&&container!=="all"?"Container: "+(log.containers.find(c=>c.id===container)?.name??(container==="verify"?"Verify partial quantities":"Unassigned container")):"");
  const doc:ProductionDocument={title:DOCUMENT_TYPES[type],project,metadata:[titleBlock.showName? "Event: "+titleBlock.showName:"",titleBlock.venue?"Venue: "+titleBlock.venue:"",titleBlock.date?"Event date: "+titleBlock.date:"",titleBlock.revision?"Revision: "+titleBlock.revision:"","Snapshot: "+generatedAt].filter(Boolean),scope,notice:"",columns:[],sections:[],checklist:false,pagePerSection:false};
  if(type==="labels"){
    doc.pagePerSection=true;
    doc.notice="Planned container labels. Match the printed name to the physical box or case.";
    doc.sections=log.containers.filter(c=>container==="all"||c.id===container).map(c=>{
      const quantity=rows.filter(r=>!r.excluded).reduce((n,r)=>n+rowAllocations(r,log).filter(p=>p.containerId===c.id).reduce((s,p)=>s+p.quantity,0),0);
      return {key:c.id,title:c.name,description:[c.destination?"Return to: "+c.destination:"Return destination not set",quantity+" planned units",includeNotes?c.notes:""].filter(Boolean).join("\n"),lines:[],label:true};
    }); return doc;
  }
  if(type==="manifest"||type==="connections"){
    const cableOnly=type==="connections";
    doc.columns=[column(cableOnly?"Cable / connection":"Item / specification",35),column("Qty",8),column("Area",16),...visibleSource,...noteColumn];
    doc.sections=groupBy(scoped.filter(r=>!cableOnly||r.cable!==undefined||r.category==="Cable"||r.category==="Power"),r=>r.category,r=>r.category,r=>({cells:[join(rowName(r),checklistAssetText([r],data),r.detail),String(r.quantity),r.location||"No area",...sourceCell(r),...noteCell(r)],quantity:r.quantity}));
    doc.notice=cableOnly?"Physical cable and power requirements, including standalone entries. Estimated lengths are marked; confirm lengths before packing.":"Planned equipment and cable requirements, including standalone items. Excluded rows are omitted.";
    return doc;
  }
  if((type==="packing"&&!options.packingByBox)||type==="setup"){
    const stage:ProductionStage=type;
    doc.checklist=true;
    doc.columns=[column("Done",7),column("Item",30),column(remaining?"Remaining":"Required",12),...(remaining?[]:[column("Done qty",10)]),column("Room",17),column("Box / case",20),...visibleSource,...noteColumn];
    const eligible=scoped.filter(r=>appliesToStage(r,data,stage)&&(!remaining||stageQuantity(r,stage)>stageProgress(r,stage)));
    doc.sections=groupBy(eligible,r=>stage==="packing"&&includeSources?r.sourceId:r.location,r=>stage==="packing"&&includeSources?sourceName(r.sourceId):r.location||"No area",r=>{
      const required=stageQuantity(r,stage),done=stageProgress(r,stage),qty=remaining?required-done:required;
      return {quantity:qty,cells:[!remaining&&required===done?"[x]":"[ ]",join(rowName(r),checklistAssetText([r],data),stage==="packing"?rowAllocations(r,log).map(p=>p.storage?"Collect: "+p.storage:"").filter(Boolean).join("; "):""),String(qty),...(remaining?[]:[String(done)]),r.location||"No area",containerSummary(checklistContainers([r],data)),...sourceCell(r),...noteCell(r)]};
    });
    doc.notice=(remaining?"Remaining quantities only.":"All eligible quantities; existing progress shown.")+(stage==="packing"?" Venue-provided items are omitted.":" Use the connection schedule for detailed wiring.");
    return doc;
  }
  // Box-specific progress is not tracked. packingGroups safely separates ambiguous split quantities.
  const stage=type==="contents"?"packing":type;
  const full=type==="contents"||!remaining;
  const eligible=scoped.filter(r=>type==="contents"||appliesToStage(r,data,stage));
  const input=eligible.map(r=>full?{...r,counts:{...r.counts,[stage]:0}}:r);
  const rowMap=new Map(eligible.map(r=>[r.id,r]));
  const groups=packingGroups(input,log,sourceName,stage);
  doc.checklist=type!=="contents";doc.pagePerSection=true;
  doc.columns=[...(doc.checklist?[column("Done",7)]:[]),column("Item",41),column("Qty",10),column("Area",15),...(includeSources?[column("Owner / storage",25)]:[column("Storage",20)]),...noteColumn];
  doc.sections=groups.filter(g=>container==="all"||g.key===container).map(g=>({
    key:g.key,title:g.name,description:join(g.destination?"Return to: "+g.destination:"",g.key==="verify"?g.notes:includeNotes?g.notes:""),
    lines:g.lines.map(l=>{
      const r=rowMap.get(l.rowId)!;
      // Always retain verification instructions, even if optional notes are hidden.
      const verification=g.key==="verify"?l.notes.replace(r.notes,"").replace(/^\s*·\s*/,""):"";
      const detail=join(l.name,length(r),l.assetText??(g.key==="verify"?checklistAssetText([r],data):""),type==="contents"?l.detail:"",verification);
      return {quantity:l.quantity,cells:[...(doc.checklist?["[ ]"]:[]),detail,String(l.quantity),r.location||"No area",join(includeSources?l.source:"",l.storage),...(includeNotes?[r.notes]:[])]};
    })
  }));
  doc.notice=type==="contents"?"Full planned contents, independent of checklist progress. Unassigned and unknown destinations are separate.":type==="teardown"?"Only unpacked items are included. ":type==="packing"?"Venue equipment is excluded. ":"Venue equipment and consumables are excluded. ";
  if(type!=="contents")doc.notice+=(remaining?"Remaining quantities only.":"All eligible quantities, regardless of prior completion.")+" Verify partial quantities before assigning a box; progress is tracked by item, not by box.";
  if(container!=="all"&&groups.some(g=>g.key==="verify")&&container!=="verify")doc.notice+=" There are ambiguous split quantities; print the separate Verify partial quantities sheet.";
  return doc;
}
