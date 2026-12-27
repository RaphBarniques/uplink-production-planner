import {describe,expect,it} from "vitest";
import {crewCheckItems,crewGroups,checklistContainers} from "../crewChecklist";
import {defaultProduction,type ProductionRow} from "../production";
import {crewQrMatrix} from "../crewQr";
const row=(patch:Partial<ProductionRow>={}):ProductionRow=>({id:"manual:x",name:"HDMI",category:"Cable",quantity:2,length:"10 m",location:"Booth",sourceId:"company",notes:"Private",detail:"Camera A to Switcher B",signature:"sig",excluded:false,counts:{packing:2,setup:0,teardown:0,return:0},...patch});
describe("crew checklist projection",()=>{
  it("exposes boxes and rooms without wiring or private notes, and separates different destinations",()=>{
    const a=row(),b=row({id:"manual:y",location:"Stage"}),c=row({id:"manual:z"});
    const data={...defaultProduction(),logistics:{containers:[{id:"box",name:"Box 9",caseId:"",destination:"",notes:""}],allocations:{"manual:x":{signature:"sig",parts:[{id:"p",containerId:"box",stockId:"",storage:"",quantity:1}]}}}};
    expect(crewGroups([a,b,c],data,"packing")).toHaveLength(3);
    expect(checklistContainers([a],data)).toEqual([{name:"Box 9",quantity:1},{name:"Unassigned box",quantity:1}]);
    const result=crewCheckItems([a,b,c],data,"packing").items;
    expect(JSON.stringify(result)).not.toMatch(/Camera A|Private/);
    expect(result.find(i=>i.containers.some(box=>box.name==="Box 9"))?.room).toBe("Booth");
    expect(crewCheckItems([a,b,c],data,"teardown").items).toEqual([]);
  });
  it("encodes long capability URLs as a standard QR matrix",()=>{
    const matrix=crewQrMatrix("https://planner.example/crew#"+"a".repeat(64));
    expect(matrix.length).toBeGreaterThan(21);
    expect(matrix.every(r=>r.length===matrix.length)).toBe(true);
    expect(matrix[0].slice(0,7)).toEqual(Array(7).fill(true));
  });
});
