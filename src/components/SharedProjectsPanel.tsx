import { useEffect, useRef, useState } from "react";
import { useSchematicStore } from "../store";
import { createSharedProject, listSharedProjects, readSharedProject, updateSharedProject, SharedProjectError, type SharedProjectMeta } from "../sharedProjects";
import type { SchematicFile } from "../types";

function downloadBackup(doc:SchematicFile) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=(doc.name||"Schematic")+" - local backup.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function useProjectSync(active:boolean,onOpened:()=>void) {
  const link=useSchematicStore(s=>s.sharedProject);
  const [projects,setProjects]=useState<SharedProjectMeta[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const [conflict,setConflict]=useState<SharedProjectMeta|null>(null);
  const mounted=useRef(true);
  const pending=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const refresh=async()=>{
    if(pending.current)return;
    pending.current=true;setBusy(true);setError("");
    try{const r=await listSharedProjects();if(mounted.current)setProjects(r.projects);}
    catch(e){if(mounted.current)setError(e instanceof Error?e.message:"Could not load shared projects.");}
    finally{pending.current=false;if(mounted.current)setBusy(false);}
  };
  useEffect(()=>{if(active)void refresh();},[active]); // list only when opened
  const save=async(asCopy=false)=>{
    if(pending.current)return;
    const s=useSchematicStore.getState(), base=s.sharedProject, seq=s.docSeq, doc=s.exportToJSON();
    if(!asCopy&&!base)return;
    pending.current=true;setBusy(true);setError("");setMessage("");setConflict(null);
    try{
      const meta=asCopy?await createSharedProject(doc):await updateSharedProject(base!,doc);
      const current=useSchematicStore.getState();
      if(current.docSeq===seq && current.sharedProject?.id===base?.id && current.sharedProject?.revision===base?.revision){
        current.setSharedProject(meta);
      }
      if(mounted.current){
        setProjects(old=>[meta,...old.filter(p=>p.id!==meta.id)]);
        setMessage("Shared revision "+meta.revision+" saved. Further changes stay local until saved again.");
      }
    }catch(e){
      if(mounted.current){setError(e instanceof Error?e.message:"Save failed; local changes retained.");if(e instanceof SharedProjectError&&e.status===409&&e.current)setConflict(e.current);}
    }finally{pending.current=false;if(mounted.current)setBusy(false);}
  };
  const open=async(id:string)=>{
    if(pending.current)return;
    if(!window.confirm("Open the latest shared project and replace the schematic currently open on this device? Download a local backup first if you need to keep your current edits."))return;
    const seq=useSchematicStore.getState().docSeq, before=JSON.stringify(useSchematicStore.getState().exportToJSON());
    pending.current=true;setBusy(true);setError("");setMessage("");setConflict(null);
    try{
      const project=await readSharedProject(id);
      if(!mounted.current)return;
      const current=useSchematicStore.getState();
      if(current.docSeq!==seq||JSON.stringify(current.exportToJSON())!==before){
        setError("The local schematic changed while loading. Nothing was replaced. Try again.");return;
      }
      current.importFromJSON(project.document);
      useSchematicStore.getState().setSharedProject(project);
      setMessage("Opened shared revision "+project.revision+".");
      onOpened();
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:"Could not open project.");}
    finally{pending.current=false;if(mounted.current)setBusy(false);}
  };
  return {link,projects,busy,message,error,conflict,refresh,save,open,backup:()=>downloadBackup(useSchematicStore.getState().exportToJSON())};
}
type Sync=ReturnType<typeof useProjectSync>;
export function SharedSyncBanner({sync,onProjects}:{sync:Sync;onProjects:()=>void}) {
  if(!sync.link&&!sync.error&&!sync.message)return null;
  return <div className="prod-sync-banner">
    <div><strong>{sync.link?"Shared project · revision "+sync.link.revision:"Local project"}</strong><small>{sync.error||sync.message||"Changes are saved locally until you save to shared storage."}</small></div>
    {sync.conflict?<button onClick={onProjects}>Resolve conflict</button>:sync.link&&<button className="prod-primary" disabled={sync.busy} onClick={()=>void sync.save()}>{sync.busy?"Working…":"Save shared"}</button>}
  </div>;
}
export default function SharedProjectsPanel({sync,title}:{sync:Sync;title:string}) {
  return <div className="prod-shared">
    <h2>Shared projects</h2>
    <p className="prod-muted">Save the schematic, inventory, checklists and issues together. Open the project on any device signed in to this server. Work locally until you choose Save shared.</p>
    <section className="prod-shared-current">
      <strong>{title}</strong>
      <small>{sync.link?"Linked to shared revision "+sync.link.revision:"Local project · not linked to shared storage"}</small>
      <div className="prod-shared-actions">
        {sync.link&&<button className="prod-primary" disabled={sync.busy} onClick={()=>void sync.save()}>Save shared</button>}
        <button className={sync.link?"":"prod-primary"} disabled={sync.busy} onClick={()=>void sync.save(true)}>{sync.link?"Save as separate project":"Create shared project"}</button>
        <button onClick={sync.backup}>Download local backup</button>
        {sync.link&&<button disabled={sync.busy} onClick={()=>void sync.open(sync.link!.id)}>Open latest</button>}
      </div>
    </section>
    {sync.error&&<div className="prod-sync-error" role="alert">{sync.error}{sync.conflict&&<small>Server is at revision {sync.conflict.revision}. Save as separate project to keep your changes, or download a backup and open the latest.</small>}</div>}
    {sync.message&&<p role="status" className="prod-sync-message">{sync.message}</p>}
    <div className="prod-issue-heading"><h2>Saved on this server</h2><button disabled={sync.busy} onClick={()=>void sync.refresh()}>{sync.busy?"Working…":"Refresh list"}</button></div>
    {sync.projects.length===0?<div className="prod-empty">{sync.busy?"Loading…":"No shared projects to display."}</div>:<div className="prod-shared-list">{sync.projects.map(p=><div className="prod-shared-row" key={p.id}><div><strong>{p.name}</strong><small>Revision {p.revision} · {new Date(p.updatedAt).toLocaleString()}{p.id===sync.link?.id?" · Current project":""}</small></div><button disabled={sync.busy} onClick={()=>void sync.open(p.id)}>{p.id===sync.link?.id?"Open latest":"Open"}</button></div>)}</div>}
  </div>;
}
