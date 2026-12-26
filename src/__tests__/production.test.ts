import { describe, expect, it, beforeAll } from "vitest";
import { appliesToStage, groupChecklistRows, checklistStages, summarizeChecklist, visibleChecklistGroups, createIssueDraft, saveProductionIssue, setIssueResolved, issuesCsv, setGroupProgress, stageQuantity, stageProgress, defaultProduction, normalizeProduction, productionRows, productionCsv, updateAssignment } from "../production";
import type { SchematicNode, ConnectionEdge } from "../types";
function device(id:string, label:string, venue=false, connectorType="hdmi", signalType="hdmi"): SchematicNode {
  return {id,type:"device",position:{x:0,y:0},data:{label,model:label,deviceType:"x",isVenueProvided:venue,ports:[{id:"p",label:"P",direction:"bidirectional",signalType,connectorType}]}} as unknown as SchematicNode;
}
function edge(id:string, data:Record<string,unknown> = {}): ConnectionEdge {
  return {id,source:"a",target:"b",sourceHandle:"p",targetHandle:"p",data:{signalType:"hdmi",cableLength:"5 m",...data}} as ConnectionEdge;
}
const doc = {nodes:[device("a","Production PC"),device("b","Venue monitor",true)],edges:[edge("e")]};
describe("Production workspace",()=>{
  it("derives physical devices and a cable; includes venue gear in setup but not packing",()=>{
    const data=defaultProduction(), rows=productionRows(doc,data);
    expect(rows).toHaveLength(3);
    const venue=rows.find(r=>r.id==="device:b")!;
    expect(venue.sourceId).toBe("venue");
    expect(appliesToStage(venue,data,"packing")).toBe(false);
    expect(appliesToStage(venue,data,"return")).toBe(false);
    expect(appliesToStage(venue,data,"setup")).toBe(true);
    expect(rows.find(r=>r.cable)?.length).toBe("5 m");
  });
  it("retains manual quantities and independent stage counts and clamps after quantity changes",()=>{
    let data=defaultProduction();
    data.manualItems=[{id:"t",name:"Tape",quantity:5,category:"Consumable",length:"",location:"Booth",notes:""}];
    let row=productionRows(doc,data).find(r=>r.manual)!;
    data=updateAssignment(data,row,{counts:{packing:3,setup:1}});
    row=productionRows(doc,data).find(r=>r.manual)!;
    expect(row.counts).toEqual({packing:3,setup:1,teardown:0,return:0});
    expect(appliesToStage(row,data,"return")).toBe(false);
    data.manualItems[0].quantity=2;
    expect(productionRows(doc,data).find(r=>r.manual)?.counts.packing).toBe(2);
    expect(productionRows(doc,normalizeProduction(JSON.parse(JSON.stringify(data)))).find(r=>r.manual)?.counts.packing).toBe(2);
  });
  it("retains distinct sources for identical cables; changing source resets counts",()=>{
    const multi={...doc,edges:[edge("one"),edge("two")]};
    let data=defaultProduction();
    const [first,second]=productionRows(multi,data).filter(r=>r.cable);
    data=updateAssignment(data,first,{sourceId:"company"});
    data=updateAssignment(data,second,{sourceId:"personal"});
    let row=productionRows(multi,data).find(r=>r.id===first.id)!;
    data=updateAssignment(data,row,{counts:{packing:1}});
    row=productionRows(multi,data).find(r=>r.id===first.id)!;
    data=updateAssignment(data,row,{sourceId:"rental"});
    const cables=productionRows(multi,data).filter(r=>r.cable);
    expect(cables.map(r=>r.sourceId)).toEqual(["rental","personal"]);
    expect(cables[0].counts.packing).toBe(0);
  });
  it("ignores direct-attached and wireless connections, labels power separately",()=>{
    expect(productionRows({...doc,edges:[edge("e",{directAttach:true})]},defaultProduction()).filter(r=>r.cable)).toHaveLength(0);
    const wireless={nodes:[device("a","A",false,"wireless","bluetooth"),device("b","B",false,"wireless","bluetooth")],edges:[edge("e",{signalType:"bluetooth"})]};
    expect(productionRows(wireless,defaultProduction()).filter(r=>r.cable)).toHaveLength(0);
    const power={nodes:[device("a","A",false,"edison","power"),device("b","B",false,"iec","power")],edges:[edge("e",{signalType:"power"})]};
    expect(productionRows(power,defaultProduction()).filter(r=>r.cable)[0].category).toBe("Power");
  });
  it("excludes logical cable paths by explicit selection and resets check status on a length change",()=>{
    let data=defaultProduction();
    let row=productionRows(doc,data).find(r=>r.cable)!;
    data=updateAssignment(data,row,{excluded:true});
    row=productionRows(doc,data).find(r=>r.cable)!;
    expect(appliesToStage(row,data,"setup")).toBe(false);
    data=updateAssignment(data,row,{excluded:false});
    row=productionRows(doc,data).find(r=>r.cable)!;
    data=updateAssignment(data,row,{counts:{packing:1}});
    expect(productionRows({...doc,edges:[edge("e",{cableLength:"10 m"})]},data).find(r=>r.cable)?.counts.packing).toBe(0);
  });
  it("escapes spreadsheet formulas in CSV",()=>{
    const data=defaultProduction();data.manualItems=[{id:"t",name:"=1+1",quantity:1,category:"Other",length:"",location:"",notes:""}];
    expect(productionCsv(productionRows(doc,data),data)).toContain("'=1+1");
  });
});
let store: typeof import("../store")["useSchematicStore"];
beforeAll(async()=>{
  const storage = new Map<string,string>();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});
  ({useSchematicStore:store}=await import("../store"));
});
it("persists the production extension in the actual store JSON and resets it for a new file",()=>{
  store.getState().newSchematic();
  const data=defaultProduction(); data.sources.push({id:"example",name:"Example",type:"other"});
  store.getState().setProduction(data);
  const file=JSON.parse(JSON.stringify(store.getState().exportToJSON()));
  expect(file.production.sources).toHaveLength(6);
  store.getState().newSchematic();
  expect(store.getState().production.sources).toHaveLength(5);
  store.getState().importFromJSON(file);
  expect(store.getState().production.sources).toHaveLength(6);
});

it("aggregates identical sourced cables while preserving independent wiring progress",()=>{
  const multi={...doc,edges:[edge("one"),edge("two")]};
  let data=defaultProduction();
  const rows=productionRows(multi,data).filter(r=>r.cable);
  expect(groupChecklistRows(rows,"packing")).toHaveLength(1);
  expect(groupChecklistRows(rows,"setup")).toHaveLength(2);
  data=setGroupProgress(data,rows,"packing",1);
  const updated=productionRows(multi,data).filter(r=>r.cable);
  expect(updated.map(r=>r.counts.packing)).toEqual([1,0]);
  data=setGroupProgress(data,updated,"packing",2);
  expect(productionRows(multi,data).filter(r=>r.cable).map(r=>r.counts.packing)).toEqual([1,1]);
});

describe("Teardown follows unpacked quantities",()=>{
  it("hides untouched items, includes venue items after setup, and leaves unused spares on return",()=>{
    let data=defaultProduction();
    data.manualItems=[{id:"spare",name:"Spare cable",quantity:4,category:"Cable",length:"5 m",location:"",notes:""}];
    const rows=productionRows(doc,data);
    expect(rows.filter(r=>appliesToStage(r,data,"teardown"))).toHaveLength(0);
    const spare=rows.find(r=>r.manual)!;
    data=setGroupProgress(data,[spare],"packing",4);
    const venue=productionRows(doc,data).find(r=>r.id==="device:b")!;
    data=setGroupProgress(data,[venue],"setup",1);
    const updated=productionRows(doc,data);
    expect(updated.filter(r=>appliesToStage(r,data,"teardown")).map(r=>r.id)).toEqual(["device:b"]);
    const packed=updated.find(r=>r.manual)!;
    expect(appliesToStage(packed,data,"return")).toBe(true);
    expect(stageQuantity(packed,"return")).toBe(4);
    expect(stageProgress(packed,"packing")).toBe(4);
    expect(appliesToStage(updated.find(r=>r.id==="device:b")!,data,"return")).toBe(false);
  });
  it("uses the actual partial setup quantity and caps teardown changes without changing return",()=>{
    let data=defaultProduction();
    data.manualItems=[{id:"c",name:"XLR",quantity:10,category:"Cable",length:"10 m",location:"",notes:""}];
    const row=()=>productionRows(doc,data).find(r=>r.manual)!;
    data=setGroupProgress(data,[row()],"packing",10);
    data=setGroupProgress(data,[row()],"setup",3);
    expect(appliesToStage(row(),data,"teardown")).toBe(true);
    expect(stageQuantity(row(),"teardown")).toBe(3);
    data=setGroupProgress(data,[row()],"teardown",10);
    expect(stageProgress(row(),"teardown")).toBe(3);
    expect(stageQuantity(row(),"return")).toBe(10);
    expect(row().counts).toEqual({packing:10,setup:3,teardown:3,return:0});
    expect(productionCsv([row()],data).split("\r\n")[0]).toContain("Teardown required");
    expect(productionCsv([row()],data).split("\r\n")[1]).toMatch(/10,3,3,0,3$/);
    data=setGroupProgress(data,[row()],"setup",1);
    expect(row().counts.teardown).toBe(1);
    data=setGroupProgress(data,[row()],"setup",2);
    expect(stageProgress(row(),"teardown")).toBe(1);
    expect(stageQuantity(row(),"teardown")).toBe(2);
    data=setGroupProgress(data,[row()],"setup",0);
    expect(appliesToStage(row(),data,"teardown")).toBe(false);
    expect(row().counts.teardown).toBe(0);
    expect(productionCsv([row()],data).split("\r\n")[1]).toMatch(/10,0,N\/A,0,0$/);
  });
  it("handles prior saved teardown counts and tracks connections individually",()=>{
    const multi={...doc,edges:[edge("one"),edge("two")]};
    let data=defaultProduction();
    const [first,second]=productionRows(multi,data).filter(r=>r.cable);
    data=updateAssignment(data,first,{counts:{setup:1}});
    data.assignments[second.id]={signature:second.signature,counts:{teardown:1}};
    const updated=productionRows(multi,normalizeProduction(data)).filter(r=>r.cable);
    expect(updated.filter(r=>appliesToStage(r,data,"teardown")).map(r=>r.id)).toEqual([first.id]);
    expect(updated[1].counts.teardown).toBe(0);
    data=setGroupProgress(data,updated,"teardown",2);
    expect(productionRows(multi,data).filter(r=>r.cable).map(r=>r.counts.teardown)).toEqual([1,0]);
  });
});

describe("Checklist overview and remaining work",()=>{
  it("summarizes all phases independently with different eligible quantities",()=>{
    let data=defaultProduction();
    data.manualItems=[{id:"spares",name:"Spare XLR",quantity:10,category:"Cable",length:"5 m",location:"Booth",notes:""}];
    let all=productionRows(doc,data);
    data=setGroupProgress(data,[all.find(r=>r.manual)!],"packing",10);
    all=productionRows(doc,data);
    data=setGroupProgress(data,[all.find(r=>r.manual)!],"setup",3);
    all=productionRows(doc,data);
    data=setGroupProgress(data,[all.find(r=>r.manual)!],"teardown",2);
    all=productionRows(doc,data);
    const phases=checklistStages(all,data);
    expect(phases.packing).toMatchObject({total:12,done:10,remaining:2});
    expect(phases.setup).toMatchObject({total:13,done:3,remaining:10});
    expect(phases.teardown).toMatchObject({total:3,done:2,remaining:1});
    expect(phases.return).toMatchObject({total:12,done:0,remaining:12});
    const filtered=phases.packing.rows.filter(r=>r.manual);
    expect(summarizeChecklist(filtered,"packing")).toEqual({total:10,done:10,remaining:0});
    expect(phases.packing.remaining).toBe(2);
  });
  it("keeps partially completed aggregates and hides only fully completed groups",()=>{
    const multi={...doc,edges:[edge("one"),edge("two")]};
    let data=defaultProduction();
    const cables=()=>productionRows(multi,data).filter(r=>r.cable);
    data=setGroupProgress(data,cables(),"packing",1);
    expect(visibleChecklistGroups(cables(),"packing",true)).toHaveLength(1);
    expect(summarizeChecklist(visibleChecklistGroups(cables(),"packing",true)[0],"packing")).toEqual({total:2,done:1,remaining:1});
    data=setGroupProgress(data,cables(),"packing",2);
    expect(visibleChecklistGroups(cables(),"packing",true)).toHaveLength(0);
    expect(visibleChecklistGroups(cables(),"packing",false)).toHaveLength(1);
    data=setGroupProgress(data,[cables()[0]],"setup",1);
    expect(visibleChecklistGroups(cables(),"setup",true).map(g=>g[0].id)).toEqual([cables()[1].id]);
  });
});

describe("Equipment issue log",()=>{
  it("records and resolves issues without falsely completing checklist progress",()=>{
    let data=defaultProduction();
    const cables=productionRows(doc,data).filter(r=>r.cable);
    data=setGroupProgress(data,cables,"packing",1);
    const row=productionRows(doc,data).find(r=>r.cable)!;
    const before=JSON.stringify(data.assignments);
    const draft=createIssueDraft([row],data,"return","issue1","2026-12-25T18:00:00Z");
    expect(draft).toMatchObject({item:"HDMI · 5 m",quantity:1,stage:"return",rowIds:[row.id],source:"Unassigned",resolvedAt:null});
    expect(saveProductionIssue(data,draft)).toBe(data);
    data=saveProductionIssue(data,{...draft,type:"Damaged",note:" Jacket torn "});
    expect(data.issues[0].note).toBe("Jacket torn");
    data=setIssueResolved(data,"issue1","2026-12-25T19:00:00Z");
    expect(data.issues[0].resolvedAt).toBeTruthy();
    data=setIssueResolved(data,"issue1",null);
    expect(data.issues[0].resolvedAt).toBeNull();
    expect(JSON.stringify(data.assignments)).toBe(before);
    expect(checklistStages(productionRows(doc,data),data).return.done).toBe(0);
  });
  it("round-trips issue snapshots and exports a separate CSV safely",()=>{
    let data=defaultProduction();
    const row=productionRows(doc,data).find(r=>r.cable)!;
    data=saveProductionIssue(data,{...createIssueDraft([row],data,"setup","issue2","2026-12-25T18:00:00Z"),note:"=unsafe formula"});
    const saved=normalizeProduction(JSON.parse(JSON.stringify(data)));
    expect(saved.issues).toEqual(data.issues);
    expect(issuesCsv(saved)).toContain("'=unsafe formula");
    expect(issuesCsv(saved)).toContain(row.id);
    expect(normalizeProduction({...saved,issues:[...saved.issues,{...saved.issues[0],id:"bad",stage:"unknown"}]}).issues).toHaveLength(1);
    const {issues:_issues,...old}=saved;
    expect(normalizeProduction(old).issues).toEqual([]);
    // Removing diagram rows does not erase the historical report.
    expect(productionRows({nodes:[],edges:[]},saved)).toHaveLength(0);
    expect(saved.issues[0].item).toBe("HDMI · 5 m");
  });
  it("preserves the issue log through project save and clears it for a new project from a template",()=>{
    store.getState().newSchematic();
    const data=defaultProduction();
    const row=productionRows(doc,data).find(r=>r.cable)!;
    const issue={...createIssueDraft([row],data,"packing","issue3","2026-12-25T18:00:00Z"),note:"Missing spare"};
    store.getState().setProduction(saveProductionIssue(data,issue));
    const file=JSON.parse(JSON.stringify(store.getState().exportToJSON()));
    store.getState().newSchematic();
    expect(store.getState().production.issues).toHaveLength(0);
    store.getState().importFromJSON(file);
    expect(store.getState().production.issues).toEqual([issue]);
    store.getState().newSchematic(file);
    expect(store.getState().production.issues).toHaveLength(0);
  });
});

it("keeps shared project identity separate from exported diagrams and resets when opening a different document",()=>{
  store.getState().newSchematic();
  const link={id:"11111111-2222-4333-8444-555555555555",revision:3,updatedAt:"2026-12-25T18:00:00Z"};
  store.getState().setSharedProject(link);
  expect(store.getState().sharedProject).toEqual(link);
  const file=store.getState().exportToJSON();
  expect(file).not.toHaveProperty("sharedProject");
  store.getState().importFromJSON(file);
  expect(store.getState().sharedProject).toBeNull();
  store.getState().setSharedProject(link);
  store.getState().newSchematic();
  expect(store.getState().sharedProject).toBeNull();
});
