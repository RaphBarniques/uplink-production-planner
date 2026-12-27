import { startDeviceLibrarySync } from "./deviceLibrarySync";
import { create } from "zustand";
import { useSchematicStore } from "./store";
import { createSharedProject, deleteSharedProject, readSharedProject, readSharedProjectIfChanged, updateSharedProject, SharedProjectError, type SharedProjectMeta, type SharedProjectLink } from "./sharedProjects";
import { getBaseline, rememberBaseline } from "./projectBaseline";
import { mergeChecklistEdits } from "./syncMerge";
import type { SchematicFile } from "./types";

// Stable, compact fingerprint of the document, excluding render-only node fields.
export function fingerprint(doc:SchematicFile):string {
  // Account-wide library changes are not schematic edits. Project archives still embed templates.
  const {customTemplates: _library, ...project}=doc;
  const normalized={...project,nodes:doc.nodes.map(n=>{
    const copy={...n} as Record<string,unknown>;
    for(const k of ["selected","dragging","measured","resizing","positionAbsolute"])delete copy[k];
    return copy;
  })};
  const json=JSON.stringify(normalized,(_key,value)=>value && typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);
  let a=2166136261,b=0x9e3779b9;
  for(let i=0;i<json.length;i++){const c=json.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,2246822519);}
  return json.length.toString(36)+":"+ (a>>>0).toString(36)+":"+(b>>>0).toString(36);
}
export function syncDecision(link:SharedProjectLink, local:string, remoteRevision:number):"pull"|"push"|"clean"|"conflict" {
  const dirty=link.fingerprint!==local;
  if(remoteRevision!==link.revision)return dirty?"conflict":"pull";
  return dirty?"push":"clean";
}
type Status="local"|"saved"|"saving"|"offline"|"conflict"|"error";
export const useSyncStatus=create<{status:Status;error:string;conflict:SharedProjectMeta|null;busy:boolean}>(()=>({status:"local",error:"",conflict:null,busy:false}));
const setStatus=(status:Status,error="",conflict:SharedProjectMeta|null=null)=>useSyncStatus.setState({status,error,conflict});
const store=useSchematicStore;
let timer:ReturnType<typeof setTimeout>|undefined;
let pending:Promise<boolean>|null=null;
let started=false;
function snapshot(){const s=store.getState(),doc=s.exportToJSON();return {doc,hash:fingerprint(doc),seq:s.docSeq,link:s.sharedProject};}
function sameIdentity(s:ReturnType<typeof snapshot>){const c=store.getState();return c.docSeq===s.seq&&c.sharedProject?.id===s.link?.id&&c.sharedProject?.revision===s.link?.revision;}
function attach(meta:SharedProjectMeta,hash:string,doc=store.getState().exportToJSON()){rememberBaseline(meta.id,meta.revision,hash,doc);store.getState().setSharedProject({id:meta.id,revision:meta.revision,updatedAt:meta.updatedAt,fingerprint:hash});}
function load(project:Awaited<ReturnType<typeof readSharedProject>>){store.getState().importFromJSON(project.document);attach(project,fingerprint(store.getState().exportToJSON()));setStatus("saved");}
function failure(e:unknown){
  if(e instanceof SharedProjectError&&e.status===409){setStatus("conflict",e.message,e.current??null);}
  else setStatus(e instanceof SharedProjectError&&e.status===0?"offline":"error",e instanceof Error?e.message:"Synchronization failed. Local changes retained.");
}
function exclusive(task:()=>Promise<boolean>):Promise<boolean>{
  if(pending)return pending;
  useSyncStatus.setState({busy:true});
  pending=task().catch(e=>{failure(e);return false;}).finally(()=>{pending=null;useSyncStatus.setState({busy:false});});
  return pending;
}
export function syncNow():Promise<boolean>{
  return exclusive(async()=>{
    const s=snapshot();
    if(!s.link){setStatus("local");return true;}
    if(!navigator.onLine){setStatus("offline","Offline · changes stay on this device.");return false;}
    // Read remote revision first, including for clean projects. Compare the current
    // local snapshot again after the request so edits during the request are safe.
    const remote=s.link.fingerprint?await readSharedProjectIfChanged(s.link.id,s.link.revision):await readSharedProject(s.link.id);
    if(!sameIdentity(s))return false;
    const current=snapshot();
    const link=current.link!;
    // Equality also handles a save whose response was lost during navigation.
    // Legacy v0.5 links have no baseline; differing newer revisions conflict.
    if("unchanged" in remote){
      if(link.fingerprint===current.hash){rememberBaseline(link.id,link.revision,current.hash,current.doc);setStatus("saved");return true;}
    }else if(fingerprint(remote.document)===current.hash){
      if(link.revision!==remote.revision||link.fingerprint!==current.hash)attach(remote,current.hash,current.doc);
      else rememberBaseline(link.id,link.revision,current.hash,current.doc);
      setStatus("saved");return true;
    }
    const decision=syncDecision(link,current.hash,remote.revision);
    if(decision==="conflict"&&!("unchanged" in remote)){
      const base=await getBaseline(link.id,link.revision,link.fingerprint);
      if(!sameIdentity(current)||snapshot().hash!==current.hash){setStatus("saving");return false;}
      const merged=base?mergeChecklistEdits(base,current.doc,remote.document):null;
      if(merged){
        setStatus("saving");
        const meta=await updateSharedProject({id:remote.id,revision:remote.revision,updatedAt:remote.updatedAt},merged);
        // If edits arrived during the merge, keep the old baseline and retry
        // rather than overwriting new local work with the merged snapshot.
        if(!sameIdentity(current)||snapshot().hash!==current.hash)return false;
        load({...meta,document:merged});
        store.getState().addToast("Checklist changes from both devices synchronized.","success",3000);
        return true;
      }
      setStatus("conflict","Another device has saved a newer revision. Your edits are still here.",remote);return false;
    }
    if(decision==="pull"&&!("unchanged" in remote)){load(remote);return true;}
    if(decision==="clean"){rememberBaseline(link.id,link.revision,current.hash,current.doc);setStatus("saved");return true;}
    setStatus("saving");
    const meta=await updateSharedProject(link,current.doc);
    if(!sameIdentity(current))return false;
    // Record the snapshot that actually went over the wire, not later edits.
    attach(meta,current.hash,current.doc);
    setStatus(fingerprint(store.getState().exportToJSON())===current.hash?"saved":"saving");
    return true;
  });
}
export function createSyncProject():Promise<boolean>{
  if(pending)return Promise.resolve(false);
  return exclusive(async()=>{
    const s=snapshot();setStatus("saving");
    const meta=await createSharedProject(s.doc);
    if(!sameIdentity(s))return false;
    attach(meta,s.hash,s.doc);setStatus("saved");return true;
  });
}
/** Deleting a shared project never discards unsynchronized local edits. */
export async function removeSyncProject(meta:SharedProjectMeta):Promise<void>{
  if(pending)await pending;
  if(pending)throw new Error("Synchronization is busy. Try again.");
  // Serialize deletion against the background autosave loop, but do not turn
  // an unrelated row deletion failure into a sync error on the open project.
  const initial=snapshot();
  const isCurrent=initial.link?.id===meta.id;
  if(isCurrent&&initial.link?.fingerprint!==initial.hash){
    try{localStorage.setItem("uplink-recovery:"+Date.now()+":"+Math.random().toString(36).slice(2),JSON.stringify(initial.doc));}
    catch{throw new Error("Cannot preserve local edits. Download a backup before deleting.");}
  }
  let failure:unknown;
  await exclusive(async()=>{
    try{
      await deleteSharedProject(meta.id,meta.revision);
      if(store.getState().sharedProject?.id===meta.id){
        // If a local edit arrived during deletion, keep it detached as a draft.
        if(sameIdentity(initial)&&snapshot().hash===initial.hash){store.getState().newSchematic();}
        else store.getState().setSharedProject(null);
        store.getState().saveToLocalStorage();setStatus("local");
      }
      return true;
    }catch(e){failure=e;return false;}
  });
  if(failure)throw failure;
}
export function downloadLocalBackup(doc=store.getState().exportToJSON()){
  const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=(doc.name||"Schematic")+" - local backup.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
// Explicit replacement always retains a downloadable backup if the current draft
// has no confirmed server snapshot. Never switch while an upload is in flight.
export async function protectCurrent():Promise<boolean>{
  if(pending)await pending;
  const s=snapshot();
  if(s.link && s.link.fingerprint===s.hash)return true;
  if(s.link){await syncNow();const now=snapshot();if(now.link?.fingerprint===now.hash)return true;}
  const c=store.getState();
  if((!c.sharedProject&&!c.nodes.length&&!c.edges.length&&!c.production.manualItems.length&&c.schematicName==="Untitled Schematic"))return true;
  if(!window.confirm("This project has edits not confirmed on the server. Download a backup before replacing it? Cancel to keep working on this project."))return false;
  // Retain a second copy inside browser storage as well as the downloaded file.
  // If storage is full, do not discard the working copy.
  try {
    const key="uplink-recovery:"+Date.now()+":"+Math.random().toString(36).slice(2);
    localStorage.setItem(key,JSON.stringify(snapshot().doc));
  } catch { window.alert("Could not retain a local recovery copy. Save this project or free browser storage before switching.");return false; }
  downloadLocalBackup();return true;
}
export async function openSyncProject(id:string):Promise<boolean>{
  if(!await protectCurrent())return false;
  if(pending)return false;
  return exclusive(async()=>{
    const s=snapshot();
    const remote=await readSharedProject(id);
    if(remote.kind==="template"){setStatus("error","Create a project from this template using the project homepage.");return false;}
    if(!sameIdentity(s)||snapshot().hash!==s.hash){setStatus("error","The project changed while loading. Nothing was replaced.");return false;}
    load(remote);return true;
  });
}
export async function newSyncProject(name:string):Promise<boolean>{
  if(!await protectCurrent())return false;
  if(pending)return false;
  store.getState().newSchematic();store.getState().setSchematicName(name.trim()||"Untitled project");
  // Keep the new local draft if shared storage is unavailable.
  await createSyncProject();return true;
}
function schedule(){if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=undefined;if(!pending&&store.getState().sharedProject)void syncNow();},1000);}
export function startProjectSync(){
  if(started)return ()=>{};
  started=true;
  const stopLibrary=startDeviceLibrarySync();
  const unsub=store.subscribe((s,p)=>{
    if(s.sharedProject!==p.sharedProject||s.docSeq!==p.docSeq){if(!s.sharedProject)setStatus("local");schedule();return;}
    // Store mutations are debounced, including inventory checklist and diagram edits.
    if(s.sharedProject && (s.nodes!==p.nodes||s.edges!==p.edges||s.production!==p.production||s.schematicName!==p.schematicName||s.pages!==p.pages||s.ownedGear!==p.ownedGear||s.bundles!==p.bundles||s.roomDistances!==p.roomDistances||s.distanceSettings!==p.distanceSettings||s.titleBlock!==p.titleBlock||s.titleBlockLayout!==p.titleBlockLayout)){if(useSyncStatus.getState().status==="saved")setStatus("saving");schedule();}
  });
  const tick=()=>{if(!pending&&store.getState().sharedProject&&document.visibilityState==="visible")void syncNow();};
  const online=()=>tick();
  const offline=()=>{if(store.getState().sharedProject)setStatus("offline","Offline · changes stay on this device.");};
  const interval=setInterval(tick,10000);
  window.addEventListener("online",online);window.addEventListener("offline",offline);
  window.addEventListener("focus",tick);document.addEventListener("visibilitychange",tick);
  tick();
  return ()=>{started=false;stopLibrary();unsub();clearInterval(interval);if(timer)clearTimeout(timer);timer=undefined;window.removeEventListener("online",online);window.removeEventListener("offline",offline);window.removeEventListener("focus",tick);document.removeEventListener("visibilitychange",tick);};
}
export function syncLabel(status:Status){return {local:"Local draft",saved:"Synced",saving:"Saving…",offline:"Offline · local changes",conflict:"Sync conflict",error:"Sync failed"}[status];}
