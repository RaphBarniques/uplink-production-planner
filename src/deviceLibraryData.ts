import type { DeviceTemplate } from "./types";
import type { CustomTypeDefs } from "./customTypes";
export interface DeviceLibraryDocument {
  version:1;
  templates:DeviceTemplate[];
  deleted:string[];
  customTypes?:CustomTypeDefs;
}
export interface DeviceLibraryRecord {revision:number;updatedAt:string|null;document:DeviceLibraryDocument}
export const emptyDeviceLibrary=():DeviceLibraryDocument=>({version:1,templates:[],deleted:[]});
export const deviceTemplateKey=(t:DeviceTemplate)=>t.id??t.deviceType;
export const libraryBaselineKey="uplink-device-library-baseline-v1";
export function readLibraryBaseline():DeviceLibraryRecord|null {
  try {return JSON.parse(localStorage.getItem(libraryBaselineKey)??"null");}catch{return null;}
}
const pendingDeletesKey="uplink-device-library-deletes-v1";
export function pendingDeviceDeletes():string[]{
  try{return JSON.parse(localStorage.getItem(pendingDeletesKey)??"[]");}catch{return [];}
}
export function markDeviceDeletes(ids:string[]){
  try{localStorage.setItem(pendingDeletesKey,JSON.stringify([...new Set([...pendingDeviceDeletes(),...ids])]));}catch{/* offline store is best effort */}
}
export function deletedDeviceTemplate(id:string):boolean{
  return pendingDeviceDeletes().includes(id)||(readLibraryBaseline()?.document.deleted.includes(id)??false);
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const map=(templates:DeviceTemplate[])=>new Map(templates.map(t=>[deviceTemplateKey(t),t]));
function conflictCopy(t:DeviceTemplate):DeviceTemplate{
  // Deterministic identity makes repeated requests after a lost response idempotent.
  let hash=2166136261,other=0x9e3779b9;
  for(const c of JSON.stringify(t)){hash=Math.imul(hash^c.charCodeAt(0),16777619);other=Math.imul(other^c.charCodeAt(0),2246822519);}
  return {...t,id:"custom-conflict-"+(hash>>>0).toString(36)+"-"+(other>>>0).toString(36),label:(t.label.slice(0,230)+" (recovered copy)")};
}
function mergeTypes(local?:CustomTypeDefs,remote?:CustomTypeDefs):CustomTypeDefs|undefined{
  const merge=<T extends {id:string}>(a:T[]=[],b:T[]=[])=>[...new Map([...a,...b].map(t=>[t.id,t])).values()].sort((a,b)=>a.id.localeCompare(b.id));
  const signals=merge(local?.signals,remote?.signals),connectors=merge(local?.connectors,remote?.connectors),deviceTypes=merge(local?.deviceTypes,remote?.deviceTypes);
  return signals.length||connectors.length||deviceTypes.length?{signals,connectors,deviceTypes}:undefined;
}
/** Three-way device-level merge. Remote wins an identical-ID concurrent edit;
 * a local edit is preserved under a new ID rather than silently lost. */
export function mergeDeviceLibrary(base:DeviceLibraryDocument|null,local:DeviceLibraryDocument,remote:DeviceLibraryDocument){
  const b=map(base?.templates??[]),l=map(local.templates),r=map(remote.templates),out=new Map(r);
  const deleted=new Set([...remote.deleted,...(base?.deleted??[]),...local.deleted]);
  let conflicts=0;
  for(const [id,item] of l){
    if(deleted.has(id)){
      // An old browser/project copy is not permission to undo a deletion.
      if(base&&b.has(id)&&!equal(b.get(id),item)){const copy=conflictCopy(item);if(!deleted.has(deviceTemplateKey(copy)))out.set(deviceTemplateKey(copy),copy);conflicts++;}
      continue;
    }
    const previous=b.get(id),current=r.get(id);
    if(equal(item,previous))continue;
    if(!current||equal(current,previous)||equal(current,item)){out.set(id,item);continue;}
    const copy=conflictCopy(item);if(!deleted.has(deviceTemplateKey(copy)))out.set(deviceTemplateKey(copy),copy);conflicts++;
  }
  // Only absence of a previously confirmed template expresses a deletion.
  for(const [id,previous] of b){
    if(l.has(id)||deleted.has(id))continue;
    const current=r.get(id);
    if(current&&!equal(current,previous)){conflicts++;continue;}
    deleted.add(id);
  }
  for(const id of deleted){
    const previous=b.get(id),current=r.get(id);
    if(local.deleted.includes(id)&&!remote.deleted.includes(id)&&previous&&current&&!equal(previous,current)){
      const copy=conflictCopy(current);if(!deleted.has(deviceTemplateKey(copy)))out.set(deviceTemplateKey(copy),copy);conflicts++;
    }
    out.delete(id);
  }
  const customTypes=mergeTypes(local.customTypes,remote.customTypes);
  return {document:{version:1 as const,templates:[...out.values()],deleted:[...deleted].sort(),...(customTypes?{customTypes}:{})},conflicts};
}
export const sameDeviceLibrary=equal;
