import { describe,it,expect } from "vitest";
import { defaultProduction,normalizeProduction,productionRows,appliesToStage } from "../production";
import { emptyLogistics, rowAllocations, setAllocations, packingGroups, stockUsage, stockShortages, type Logistics, type Stockroom } from "../logisticsData";
import type { ProductionRow } from "../productionData";
const row=(over:Partial<ProductionRow>={}):ProductionRow=>({id:"manual:x",name:"HDMI",category:"Cable",quantity:10,length:"5 m",location:"Booth",sourceId:"company",notes:"",detail:"Manual item",signature:"sig",excluded:false,counts:{packing:10,setup:0,teardown:0,return:0},...over});
const logistics:Logistics={...emptyLogistics(),containers:[{id:"a",name:"Box A",destination:"Closet 1",caseId:"",notes:""},{id:"b",name:"Box B",destination:"Closet 2",caseId:"",notes:""}],allocations:{"manual:x":{signature:"sig",parts:[{id:"p1",quantity:4,containerId:"a",storage:"Bin 1",stockId:"stock"},{id:"p2",quantity:6,containerId:"b",storage:"Bin 2",stockId:"stock"}]}}};
describe("Packing logistics",()=>{
 it("retains project-specific splits on import and discards changed specifications",()=>{
   const data=normalizeProduction({...defaultProduction(),logistics});
   expect(data.logistics).toEqual(logistics);
   expect(rowAllocations(row({quantity:5}),logistics).map(p=>p.quantity)).toEqual([4,1]);
   expect(rowAllocations(row({signature:"changed"}),logistics)).toEqual([]);
 });
 it("does not print teardown for never-unpacked items",()=>{
   expect(packingGroups([row()],logistics,()=> "Company","teardown")).toEqual([]);
 });
 it("prints individual boxes when the whole row was unpacked",()=>{
   const r=row({counts:{packing:10,setup:10,teardown:0,return:0}});
   const groups=packingGroups([r],logistics,()=> "Company","teardown");
   expect(groups.map(g=>[g.name,g.lines[0].quantity,g.lines[0].storage])).toEqual([["Box A",4,"Bin 1"],["Box B",6,"Bin 2"]]);
 });
 it("flags partial split quantities instead of guessing a box",()=>{
   const r=row({counts:{packing:10,setup:3,teardown:1,return:0}});
   const groups=packingGroups([r],logistics,()=> "Company","teardown");
   expect(groups).toHaveLength(1);expect(groups[0].key).toBe("verify");expect(groups[0].lines[0].quantity).toBe(2);
 });
 it("includes unallocated quantity separately and sums stock use",()=>{
   const r=row(),log=setAllocations(logistics,r,[logistics.allocations[r.id].parts[0]]);
   expect(stockUsage([r],log).get("stock")).toBe(4);
   expect(packingGroups([r],log,()=> "Company","return").map(g=>[g.key,g.lines[0].quantity])).toEqual([["a",4],["unassigned",6]]);
 });
 it("compares owned demand against remaining matching stock, excluding venue",()=>{
   const stock:Stockroom={version:1,cases:[],items:[{id:"stock",name:"HDMI",category:"Cable",quantity:7,length:"5 m",owner:"Company",location:"Bin",caseId:"",notes:""}]};
   const r=row(),log=setAllocations(logistics,r,[logistics.allocations[r.id].parts[0]]);
   expect(stockShortages([r,row({id:"manual:venue",sourceId:"venue"})],log,stock,defaultProduction().sources).map(x=>[x.quantity,x.available])).toEqual([[6,3]]);
 });
 it("keeps older documents valid without logistics",()=>{
   const d=normalizeProduction(defaultProduction());expect(d.logistics).toBeUndefined();
   expect(productionRows({nodes:[],edges:[]},d)).toEqual([]);
   expect(appliesToStage(row({sourceId:"venue"}),d,"packing")).toBe(false);
 });
});
