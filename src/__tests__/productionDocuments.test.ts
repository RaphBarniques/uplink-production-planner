import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { buildProductionDocument, defaultDocumentOptions, type DocumentType } from "../productionDocuments";
import { renderProductionPdf } from "../productionDocumentPdf";
import { defaultProduction, type ProductionRow } from "../production";
import type { Logistics } from "../logisticsData";

const row=(patch:Partial<ProductionRow>={}):ProductionRow=>({id:"manual:x",name:"HDMI",category:"Cable",quantity:10,length:"5 m",location:"Booth",sourceId:"company",notes:"Private note",detail:"H001 · Camera → Switcher",signature:"sig",excluded:false,counts:{packing:10,setup:3,teardown:1,return:0},...patch});
const log:Logistics={containers:[{id:"a",name:"Box A",caseId:"",destination:"Closet 1",notes:"Protect connectors"},{id:"b",name:"Box B",caseId:"",destination:"Closet 2",notes:""}],allocations:{"manual:x":{signature:"sig",parts:[{id:"p1",containerId:"a",stockId:"",storage:"Bin 1",quantity:4},{id:"p2",containerId:"b",stockId:"",storage:"Bin 2",quantity:6}]}}};
const data={...defaultProduction(),logistics:log};
const doc=(type:DocumentType,rows:ProductionRow[]=[row()],opts:Partial<typeof defaultDocumentOptions>={})=>buildProductionDocument(rows,data,"LAN Sous Zéro",{venue:"Hall A",date:"2026-12-25"}, {...defaultDocumentOptions,type,...opts},"2026-12-25 18:30");
describe("production documents",()=>{
  it("excludes excluded rows, includes standalone power, flags estimated length and hides optional fields",()=>{
    const rows=[row({length:"",estimatedLength:"8 m"}),row({id:"manual:power",name:"Power strip",category:"Power",quantity:2,detail:"Manual item"}),row({id:"manual:excluded",name:"Excluded",excluded:true})];
    const d=doc("connections",rows,{includeSources:false});
    expect(d.sections.flatMap(s=>s.lines).map(l=>l.cells.join(" ")).join(" ")).toContain("Est. 8 m");
    expect(JSON.stringify(d)).toContain("Power strip");
    expect(JSON.stringify(d)).not.toMatch(/Excluded|Private note|Company/);
    expect(doc("manifest",rows).sections.flatMap(s=>s.lines).reduce((n,l)=>n+l.quantity,0)).toBe(12);
  });
  it("never prints teardown for gear that was not unpacked, even in all eligible mode",()=>{
    const never=row({counts:{packing:10,setup:0,teardown:0,return:0}});
    expect(doc("teardown",[never],{remaining:false}).sections).toEqual([]);
  });
  it("separates uncertain split quantities from actual boxes and warns on a filtered box",()=>{
    const d=doc("teardown");
    expect(d.sections.map(s=>[s.key,s.lines[0].quantity])).toEqual([["verify",2]]);
    expect(JSON.stringify(d)).toContain("Box A, Box B");
    expect(JSON.stringify(d)).not.toContain("Private note");
    const filtered=doc("teardown",undefined,{container:"a"});
    expect(filtered.sections).toEqual([]);
    expect(filtered.notice).toContain("print the separate Verify partial quantities sheet");
  });
  it("offers packing by box in the same crew document and retains storage in the source view",()=>{
    const notPacked=row({counts:{packing:0,setup:0,teardown:0,return:0}});
    const byBox=doc("packing",[notPacked],{packingByBox:true});
    expect(byBox.sections.map(s=>[s.title,s.lines[0].quantity])).toEqual([["Box A",4],["Box B",6]]);
    expect(doc("packing",[notPacked],{packingByBox:true,container:"b"}).sections.map(s=>s.key)).toEqual(["b"]);
    expect(JSON.stringify(doc("packing",[notPacked]))).toContain("Collect: Bin 1");
  });
  it("prints all planned contents independently of progress and includes return storage",()=>{
    const d=doc("contents");
    expect(d.sections.map(s=>[s.title,s.lines[0].quantity])).toEqual([["Box A",4],["Box B",6]]);
    expect(JSON.stringify(d)).toMatch(/Closet 1.*Bin 1/);
    expect(d.pagePerSection).toBe(true);
  });
  it("returns unused packed spares, skips venue and consumables in return",()=>{
    const unused=row({counts:{packing:10,setup:0,teardown:0,return:0}});
    const venue=row({id:"manual:v",sourceId:"venue"}),consumable=row({id:"manual:c",category:"Consumable"});
    expect(doc("return",[unused,venue,consumable]).sections.flatMap(s=>s.lines).reduce((n,l)=>n+l.quantity,0)).toBe(10);
  });
  it("makes a label even for an empty container and leaves other containers out of a selected individual sign",()=>{
    const d=doc("labels",[],{container:"b"});
    expect(d.sections).toHaveLength(1);expect(d.sections[0]).toMatchObject({title:"Box B",label:true,description:"Return to: Closet 2\n0 planned units"});
  });
  it("shows remaining and full setup quantities without changing project state",()=>{
    const rows=[row()];const before=JSON.stringify(rows);
    const remaining=doc("setup",rows);const full=doc("setup",rows,{remaining:false});
    expect(remaining.sections[0].lines[0].quantity).toBe(7);
    expect(JSON.stringify(remaining)).toContain("Box A");
    expect(JSON.stringify(remaining)).toContain("Booth");
    expect(JSON.stringify(remaining)).not.toContain("Camera → Switcher");
    expect(full.sections[0].lines[0].cells.slice(2,4)).toEqual(["10","3"]);
    expect(JSON.stringify(rows)).toBe(before);
  });
  it("paginates long tables and makes each box sign a separate PDF page",()=>{
    const pdf=new jsPDF({format:"letter"});
    const many=Array.from({length:100},(_,i)=>row({id:"manual:"+i,name:"HDMI "+i,notes:"Long note ".repeat(30)}));
    renderProductionPdf(pdf,doc("manifest",many,{includeNotes:true}),"helvetica");
    expect(pdf.getNumberOfPages()).toBeGreaterThan(2);
    expect(pdf.output("arraybuffer").byteLength).toBeGreaterThan(5000);
    const signs=new jsPDF({format:"letter"});renderProductionPdf(signs,doc("labels"),"helvetica");expect(signs.getNumberOfPages()).toBe(2);
  });
});
