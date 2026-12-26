import { describe, expect, it, beforeAll } from "vitest";
import { appliesToStage, groupChecklistRows, setGroupProgress, defaultProduction, normalizeProduction, productionRows, productionCsv, updateAssignment } from "../production";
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
