import { describe,it,expect } from "vitest";
import { defaultProduction,normalizeProduction,type ProductionRow } from "../production";
import { emptyLogistics,identityStockMatches,lengthMm,rowAllocations,stockOwnerOptions,type Stockroom,type StockItem } from "../logisticsData";
import { changeRowSource,linkStock,reconcileStock,setRowBox,stockTemplate } from "../stockroomPlanning";
const item:StockItem={id:"cam",name:"Camera A",category:"Equipment",quantity:1,length:"",owner:"Company",location:"Closet 3",caseId:"case",notes:"",template:{id:"model1",label:"Camera model",deviceType:"camera",ports:[]}};
const stock:Stockroom={version:1,items:[item],cases:[{id:"case",name:"Camera box",location:"Shelf 2",notes:""}]};
const row=(patch:Partial<ProductionRow>={}):ProductionRow=>({id:"device:1",name:"Renamed camera",category:"Equipment",quantity:1,length:"",location:"Booth",sourceId:"",notes:"",detail:"Camera",signature:"sig",excluded:false,counts:{packing:0,setup:0,teardown:0,return:0},...patch});
describe("Stockroom planning",()=>{
 it("copies stable model and stock identity into the picker without mutating the original",()=>{
   expect(stockTemplate(item)).toMatchObject({id:"model1",stockroomItemId:"cam",label:"Camera A",isVenueProvided:false});
   expect(item.template?.stockroomItemId).toBeUndefined();
   expect(identityStockMatches(row({name:"Something else",templateId:"model1"}),stock)).toEqual([item]);
   expect(identityStockMatches(row({name:item.name}),stock)).toEqual([]);
 });
 it("automatically adds the owner, collection location and reusable box, once",()=>{
   const r=row({stockroomItemId:"cam"});const data=reconcileStock(defaultProduction(),[r],stock);
   const parts=rowAllocations(r,data.logistics!);
   expect(parts[0]).toMatchObject({stockId:"cam",quantity:1,storage:"Closet 3",stockOwner:"Company"});
   expect(data.logistics?.containers).toEqual([expect.objectContaining({id:parts[0].containerId,caseId:"case",destination:"Shelf 2"})]);
   expect(data.assignments[r.id].sourceId).toBe("company");
   expect(reconcileStock(data,[r],stock)).toBe(data);
   expect(normalizeProduction(data)).toMatchObject({logistics:data.logistics});
 });
 it("reuses existing owner names, project-owned sources and persistent custom owners",()=>{
   const s:Stockroom={...stock,items:[{...item,owner:"Uplink Prod"}],owners:[{name:"Raphaël",type:"personal"}]};
   const options=stockOwnerOptions(s,[{name:"Company",type:"company"},{name:"Other company",type:"company"},{name:"Venue",type:"venue"}]);
   expect(options).toContainEqual({name:"Uplink Prod",type:"company"});
   expect(options).toContainEqual({name:"Raphaël",type:"personal"});
   expect(options).toContainEqual({name:"Other company",type:"company"});
   expect(options.some(o=>o.name==="Venue")).toBe(false);
   const personal={...item,owner:"Raphaël"};const r=row();
   const result=linkStock(defaultProduction(),r,personal,s);
   expect(result.sources.find(o=>o.id===result.assignments[r.id].sourceId)).toMatchObject({name:"Raphaël",type:"personal"});
 });
 it("does not silently choose between different physical stock entries or claim venue gear",()=>{
   const base=defaultProduction(),r=row({templateId:"model1"});
   expect(reconcileStock(base,[r],{...stock,items:[item,{...item,id:"cam2"}]})).toBe(base);
   expect(reconcileStock(base,[{...r,sourceId:"venue"}],stock)).toBe(base);
   expect(reconcileStock(base,[{...r,counts:{...r.counts,packing:1}}],stock)).toBe(base);
 });
 it("matches explicit cable types and normalized lengths, but not estimates or names",()=>{
   const cable:StockItem={...item,id:"hdmi",template:undefined,category:"Cable",name:"Long video lead",cableKind:"HDMI",length:"500 cm"};
   const s={...stock,items:[cable]};
   expect(lengthMm("5 m")).toBe(5000);expect(lengthMm("10 ft")).toBe(3048);expect(lengthMm("5")).toBeNull();
   const r=row({category:"Cable",cableKind:"HDMI",length:"5m",name:"HDMI"});
   expect(identityStockMatches(r,s)).toEqual([cable]);
   expect(identityStockMatches({...r,length:"",estimatedLength:"5 m"},s)).toEqual([]);
   expect(identityStockMatches({...r,cableKind:"SDI"},s)).toEqual([]);
 });
 it("does not overcommit automatic model matching, but records a deliberate Stockroom pick",()=>{
   const a=row({templateId:"model1"}),b=row({id:"device:2",templateId:"model1"});
   const d=reconcileStock(defaultProduction(),[a,b],stock);
   expect(rowAllocations(b,d.logistics!)).toEqual([]);
   const picked=reconcileStock(d,[a,{...b,stockroomItemId:"cam"}],stock);
   expect(rowAllocations(b,picked.logistics!)[0].stockId).toBe("cam");
 });
 it("sets a box in the same allocation and clears stock on an explicit source change",()=>{
   const r=row(),d=linkStock(defaultProduction(),r,item,stock);
   const linked={...r,sourceId:"company"};
   const moved=setRowBox(d,linked,"");
   expect(rowAllocations(r,moved.logistics!)[0]).toMatchObject({stockId:"cam",containerId:""});
   const changed=changeRowSource(moved,linked,"venue");
   expect(rowAllocations(r,changed.logistics!)[0].stockId).toBe("");
   expect(reconcileStock(changed,[{...r,sourceId:"venue",stockroomItemId:"cam"}],stock)).toBe(changed);
 });
 it("snapshots tagged units and parts without double-allocating a physical unit",()=>{
   const tagged={...item,reference:"UP0001",parts:[{number:2,name:"Power brick"}],nextPartNumber:3};
   const inventory={...stock,items:[tagged]};
   const a=row({stockroomItemId:"cam"}),b=row({id:"device:2",stockroomItemId:"cam"});
   const data=reconcileStock(defaultProduction(),[a,b],inventory);
   expect(rowAllocations(a,data.logistics!)[0].asset).toEqual({reference:"UP0001",parts:tagged.parts});
   expect(rowAllocations(b,data.logistics!)).toEqual([]);
   expect(normalizeProduction(data).logistics).toEqual(data.logistics);
   expect(reconcileStock(data,[a,b],inventory)).toBe(data);
 });
 it("retains pre-existing splits and manual stock IDs",()=>{
   const r=row({quantity:2,templateId:"model1"});const d={...defaultProduction(),logistics:{...emptyLogistics(),allocations:{[r.id]:{signature:r.signature,parts:[{id:"a",quantity:1,containerId:"",stockId:"",storage:"A"},{id:"b",quantity:1,containerId:"",stockId:"",storage:"B"}]}}}};
   expect(reconcileStock(d,[r],stock)).toBe(d);
   expect(linkStock(d,r,item,stock)).toBe(d);
   const manual={id:"m",stockroomItemId:"cam",name:"Camera",category:"Equipment" as const,quantity:1,length:"",location:"",notes:""};
   expect(normalizeProduction({...d,manualItems:[manual]}).manualItems[0]).toEqual(manual);
 });
});
