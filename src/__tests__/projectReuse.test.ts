import { describe,expect,it } from "vitest";
import { reusableProject } from "../projectReuse";
import { mergeChecklistEdits } from "../syncMerge";
import { defaultProduction, type ProductionAssignment } from "../productionData";
import type { SchematicFile } from "../types";
const assignment=(packing:number,setup=0,teardown=0):ProductionAssignment=>({sourceId:"company",excluded:false,signature:"sig",counts:{packing,setup,teardown}});
function base():SchematicFile {
 const p=defaultProduction();
 p.manualItems=[{id:"a",name:"Cable",quantity:10,category:"Cable",length:"5 m",location:"Booth",notes:""}];
 p.logistics={containers:[{id:"box",name:"Box 1",caseId:"",destination:"Bin A",notes:""}],allocations:{"manual:a":{signature:"sig",parts:[{id:"part",quantity:10,containerId:"box",stockId:"stock",storage:"Bin A"}]}}};
 p.assignments["manual:a"]=assignment(4,3,1);
 p.issues=[{id:"issue",stage:"setup",rowIds:["manual:a"],item:"Cable",source:"Company",location:"Booth",quantity:1,type:"Missing",note:"Missing cable",createdAt:"2026-12-25",resolvedAt:null}];
 return {name:"Original",version:44,nodes:[],edges:[],production:p};
}
describe("Reusable project",()=>{
 it("preserves logistics and resets progress and issues without mutating original",()=>{
  const original=base(),copy=reusableProject(original,"New event");
  expect(copy.name).toBe("New event");
  expect(copy.production?.logistics).toEqual(original.production?.logistics);
  expect(copy.production?.sources).toEqual(original.production?.sources);
  expect(copy.production?.manualItems).toEqual(original.production?.manualItems);
  expect(copy.production?.assignments["manual:a"].counts).toEqual({});
  expect(copy.production?.issues).toEqual([]);
  expect(original.production?.assignments["manual:a"].counts?.packing).toBe(4);
  expect(original.production?.issues).toHaveLength(1);
 });
});
describe("Conservative checklist merge",()=>{
 it("merges independent rows",()=>{
  const ancestor=base(),a=structuredClone(ancestor),b=structuredClone(ancestor);
  a.production!.assignments["manual:a"]=assignment(5,3,1);
  b.production!.assignments["manual:b"]=assignment(1);
  const merged=mergeChecklistEdits(ancestor,a,b);
  expect(merged?.production?.assignments["manual:a"].counts?.packing).toBe(5);
  expect(merged?.production?.assignments["manual:b"].counts?.packing).toBe(1);
 });
 it("merges distinct stages for the same row",()=>{
  const ancestor=base(),a=structuredClone(ancestor),b=structuredClone(ancestor);
  a.production!.assignments["manual:a"]=assignment(5,3,1);
  b.production!.assignments["manual:a"]=assignment(4,4,1);
  expect(mergeChecklistEdits(ancestor,a,b)?.production?.assignments["manual:a"].counts).toMatchObject({packing:5,setup:4,teardown:1});
 });
 it("rejects conflicting counts and unsafe setup/teardown combinations",()=>{
  const ancestor=base(),a=structuredClone(ancestor),b=structuredClone(ancestor);
  a.production!.assignments["manual:a"]=assignment(6,3,1);
  b.production!.assignments["manual:a"]=assignment(5,3,1);
  expect(mergeChecklistEdits(ancestor,a,b)).toBeNull();
  a.production!.assignments["manual:a"]=assignment(4,1,1);
  b.production!.assignments["manual:a"]=assignment(4,3,3);
  expect(mergeChecklistEdits(ancestor,a,b)).toBeNull();
 });
 it("rejects changes outside assignment state and conflicts with source changes",()=>{
  const ancestor=base(),a=structuredClone(ancestor),b=structuredClone(ancestor);
  a.production!.assignments["manual:a"]=assignment(5,3,1);
  b.name="Rename";expect(mergeChecklistEdits(ancestor,a,b)).toBeNull();
  b.name=ancestor.name;b.production!.assignments["manual:a"]={...assignment(4,3,1),sourceId:"personal"};
  expect(mergeChecklistEdits(ancestor,a,b)).toBeNull();
 });
});
