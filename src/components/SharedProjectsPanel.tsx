import { useEffect, useState } from "react";
import { useSchematicStore } from "../store";
import { listSharedProjects, type SharedProjectMeta } from "../sharedProjects";
import { createSyncProject, downloadLocalBackup, openSyncProject, syncLabel, syncNow, useSyncStatus } from "../projectSync";

export function useProjectSync(active:boolean,onOpened:()=>void) {
  const link=useSchematicStore(s=>s.sharedProject);
  const status=useSyncStatus();
  const [projects,setProjects]=useState<SharedProjectMeta[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const refresh=async()=>{
    setLoading(true);setError("");
    try{setProjects((await listSharedProjects()).projects.filter(p=>p.kind!=="template"));}
    catch(e){setError(e instanceof Error?e.message:"Could not load projects.");}
    finally{setLoading(false);}
  };
  useEffect(()=>{if(active)void refresh();},[active,link?.revision,link?.id]);
  const save=async(asCopy=false)=>{if(asCopy?await createSyncProject():await syncNow())void refresh();};
  const open=async(id:string)=>{if(await openSyncProject(id))onOpened();};
  return {link,projects,busy:status.busy||loading,message:link?syncLabel(status.status):"",error:status.error||error,conflict:status.conflict,refresh,save,open,backup:()=>downloadLocalBackup()};
}
type Sync=ReturnType<typeof useProjectSync>;
export function SharedSyncBanner({sync,onProjects}:{sync:Sync;onProjects:()=>void}) {
  return <div className="prod-sync-banner">
    <div><strong>{sync.link?sync.message:"Local draft"}</strong><small>{sync.error||(sync.link?"Changes automatically sync across devices.":"Link this draft to a project to sync across devices.")}</small></div>
    <button onClick={onProjects}>{sync.conflict?"Resolve conflict":sync.link?"Sync settings":"Enable sync"}</button>
  </div>;
}
export default function SharedProjectsPanel({sync,title}:{sync:Sync;title:string}) {
  return <div className="prod-shared">
    <h2>Project synchronization</h2>
    <p className="prod-muted">Linked projects save automatically and refresh from the server. Your local draft remains available if the network is unavailable.</p>
    <section className="prod-shared-current">
      <strong>{title}</strong>
      <small>{sync.link?sync.message+" · revision "+sync.link.revision:"Local draft · not yet synchronized"}</small>
      <div className="prod-shared-actions">
        {sync.link&&<button disabled={sync.busy} onClick={()=>void sync.save()}>Sync now</button>}
        <button className={sync.link?"":"prod-primary"} disabled={sync.busy} onClick={()=>void sync.save(true)}>{sync.link?"Save as separate project":"Enable automatic sync"}</button>
        <button onClick={sync.backup}>Download local backup</button>
        {sync.link&&<button disabled={sync.busy} onClick={()=>void sync.open(sync.link!.id)}>Open latest</button>}
        <button onClick={()=>{useSchematicStore.getState().saveToLocalStorage();location.assign("/");}}>Project home</button>
      </div>
    </section>
    {sync.error&&<div className="prod-sync-error" role="alert">{sync.error}{sync.conflict&&<small>Server is at revision {sync.conflict.revision}. Save as separate project to preserve both versions, or download a backup and open latest.</small>}</div>}
    <div className="prod-issue-heading"><h2>Saved projects</h2><button disabled={sync.busy} onClick={()=>void sync.refresh()}>Refresh</button></div>
    {sync.projects.length===0?<div className="prod-empty">{sync.busy?"Loading…":"No saved projects to display."}</div>:<div className="prod-shared-list">{sync.projects.map(p=><div className="prod-shared-row" key={p.id}><div><strong>{p.name}</strong><small>Revision {p.revision} · {new Date(p.updatedAt).toLocaleString()}{p.id===sync.link?.id?" · Current project":""}</small></div><button disabled={sync.busy} onClick={()=>void sync.open(p.id)}>Open</button></div>)}</div>}
  </div>;
}
