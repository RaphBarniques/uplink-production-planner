import SyncHeader from "./SyncHeader";
import WorkspaceDialog from "./WorkspaceDialog";
import UpdatePill from "./UpdatePill";
import BackupPanel from "./BackupPanel";
import StockroomPanel from "./StockroomPanel";
import { useEffect, useRef, useState } from "react";
import { useSchematicStore } from "../store";
import { createSharedProject, listSharedProjects, readSharedProject, SharedProjectError, type ProjectKind, type SharedProjectMeta } from "../sharedProjects";
import { createSyncProject, downloadLocalBackup, newSyncProject, openSyncProject, startProjectSync, removeSyncProject, useSyncStatus } from "../projectSync";
import { reusableProject } from "../projectReuse";
import "./ProjectDashboard.css";

function enter(mobile=false){
  useSchematicStore.getState().saveToLocalStorage();
  location.assign(mobile?"/app?production=1":"/app");
}
type CopyJob={id:string|null;sourceName:string;kind:ProjectKind;name:string;fromTemplate:boolean};
export default function ProjectDashboard(){
  const name=useSchematicStore(s=>s.schematicName);
  const link=useSchematicStore(s=>s.sharedProject);
  const status=useSyncStatus();
  const [projects,setProjects]=useState<SharedProjectMeta[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [copyError,setCopyError]=useState("");
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const [newName,setNewName]=useState("");
  const [creating,setCreating]=useState(false);
  const [stockroom,setStockroom]=useState(new URLSearchParams(location.search).get("stockroom")==="1");
  const [view,setView]=useState<ProjectKind>("project");
  const [working,setWorking]=useState(false);
  const [backups,setBackups]=useState(false);
  const [loginRequired,setLoginRequired]=useState(false);
  const [copyJob,setCopyJob]=useState<CopyJob|null>(null);
  const [more,setMore]=useState<{project:SharedProjectMeta|null;local:boolean}|null>(null);
  const [deleting,setDeleting]=useState(false);
  const [actionError,setActionError]=useState("");
  const openMore=(project:SharedProjectMeta|null,local=false)=>{setMore({project,local});setDeleting(false);setActionError("");};
  const remove=async()=>{if(!more?.project||working)return;setWorking(true);setActionError("");try{await removeSyncProject(more.project);setProjects(old=>old.filter(p=>p.id!==more.project!.id));setNotice((more.project.kind==="template"?"Template":"Project")+" deleted.");setMore(null);setDeleting(false);void refresh();}catch(e){setActionError(e instanceof Error?e.message:"Could not delete project.");if(e instanceof SharedProjectError&&e.current)setMore({...more,project:e.current});setDeleting(false);void refresh();}finally{setWorking(false);}};

  const recoveries=Object.keys(localStorage).filter(k=>k.startsWith("uplink-recovery:")).sort().reverse();
  const hydrated=useRef(false);
  const refreshSeq=useRef(0);
  const refresh=async()=>{const seq=++refreshSeq.current;setLoading(true);setError("");try{const result=await listSharedProjects();if(seq===refreshSeq.current)setProjects(result.projects);}catch(e){if(seq===refreshSeq.current)setError(e instanceof Error?e.message:"Unable to load projects.");}finally{if(seq===refreshSeq.current)setLoading(false);}};
  useEffect(()=>{if(!hydrated.current){hydrated.current=true;useSchematicStore.getState().loadFromLocalStorage();}return startProjectSync();},[]);
  useEffect(()=>{void refresh();},[link?.id,link?.revision]);
  useEffect(()=>{if(error)fetch("/api/uplink/runtime",{cache:"no-store"}).then(r=>r.json()).then(r=>setLoginRequired(r.mode==="selfhost"&&r.authenticated===false)).catch(()=>{});else setLoginRequired(false);},[error]);
  useEffect(()=>{const update=()=>{if(document.visibilityState==="visible")void refresh();};window.addEventListener("online",update);document.addEventListener("visibilitychange",update);const interval=setInterval(update,30000);return()=>{window.removeEventListener("online",update);document.removeEventListener("visibilitychange",update);clearInterval(interval);};},[]);
  const open=async(id:string,mobile=false)=>{setWorking(true);try{if(await openSyncProject(id))enter(mobile);}finally{setWorking(false);}};
  const create=async()=>{setWorking(true);try{if(await newSyncProject(newName))enter();}finally{setWorking(false);}};
  const beginCopy=(p:SharedProjectMeta|null,kind:ProjectKind)=>{
    const sourceName=p?.name??name,fromTemplate=p?.kind==="template";
    setCreating(false);setMore(null);setNotice("");setCopyError("");
    setCopyJob({id:p?.id??null,sourceName,kind,name:fromTemplate&&kind==="project"?sourceName+" — new event":sourceName+(kind==="template"?" — template":" — copy"),fromTemplate});
  };
  const copy=async()=>{
    if(!copyJob||!copyJob.name.trim()||working)return;
    setCopyError("");setWorking(true);
    try{
      // A saved project's server version and the active local draft are explicit,
      // different choices. Neither is modified when making the copy.
      const source=copyJob.id?(await readSharedProject(copyJob.id)).document:useSchematicStore.getState().exportToJSON();
      const meta=await createSharedProject(reusableProject(source,copyJob.name),copyJob.kind);
      setProjects(old=>[meta,...old.filter(p=>p.id!==meta.id)]);setView(copyJob.kind);setQuery("");setCopyJob(null);
      setNotice((copyJob.kind==="template"?"Template":"Project")+" created: "+meta.name);
      void refresh();
    }catch(e){setCopyError(e instanceof Error?e.message:"Could not create the copy.");}
    finally{setWorking(false);}
  };
  const visible=projects.filter(p=>(p.kind??"project")===view);
  const filtered=visible.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const currentListed=Boolean(link&&projects.some(p=>p.id===link.id));
  return <div className="project-home">
    <header className="project-home-header"><div className="project-brand"><img src="/favicon.svg" alt=""/><span>Uplink <small>Production Planner · v1.3.0</small><SyncHeader/></span></div><div className="project-actions"><button onClick={()=>{setStockroom(false);setBackups(v=>!v);}}>Backups</button><button onClick={()=>setStockroom(v=>!v)}>{stockroom?"Projects":"Stockroom"}</button>{!stockroom&&<button className="project-primary" onClick={()=>{setCopyJob(null);setCreating(v=>!v);}} disabled={working}>New project</button>}</div></header>
    <UpdatePill/>
    <main className="project-home-main">
      {stockroom?<StockroomPanel/>:<>
      <h1>Projects</h1>
      {backups&&<WorkspaceDialog title="Backups" onClose={()=>setBackups(false)}><BackupPanel onClose={()=>setBackups(false)}/>{recoveries.length>0&&<section className="project-recovery"><h2>Local recovery copies</h2>{recoveries.map(k=>{try{const doc=JSON.parse(localStorage.getItem(k)||"null");if(!doc)return null;return <div className="project-row" key={k}><div><h3>{doc.name||"Recovered project"}</h3><p>{new Date(Number(k.split(":")[1])).toLocaleString()}</p></div><button onClick={()=>downloadLocalBackup(doc)}>Download backup</button></div>;}catch{return null;}})}</section>}</WorkspaceDialog>}
      {notice&&<div className="project-notice" role="status">{notice}<button onClick={()=>setNotice("")}>Dismiss</button></div>}
      {creating&&<WorkspaceDialog title="New project" onClose={()=>setCreating(false)} closeDisabled={working}><form className="workspace-form" onSubmit={e=>{e.preventDefault();void create();}}><label htmlFor="new-project-name">Project name</label><div><input id="new-project-name" autoFocus value={newName} onChange={e=>setNewName(e.target.value)} placeholder="e.g. LAN Sous Zéro" required maxLength={150}/><button className="project-primary" disabled={working||!newName.trim()}>{working?"Creating…":"Create"}</button><button type="button" disabled={working} onClick={()=>setCreating(false)}>Cancel</button></div></form></WorkspaceDialog>}
      {copyJob&&<WorkspaceDialog title={copyJob.kind==="template"?"Save template":copyJob.fromTemplate?"Create from template":"Duplicate project"} onClose={()=>setCopyJob(null)} closeDisabled={working}><form className="workspace-form" onSubmit={e=>{e.preventDefault();void copy();}}><p className="project-secondary">From {copyJob.sourceName}. Checklist progress and issues reset.</p><label htmlFor="copy-project-name">{copyJob.kind==="template"?"Template name":"New project name"}</label><div><input id="copy-project-name" autoFocus value={copyJob.name} onChange={e=>setCopyJob({...copyJob,name:e.target.value})} required maxLength={150}/><button className="project-primary" disabled={working||!copyJob.name.trim()}>{working?"Creating…":"Create "+copyJob.kind}</button><button disabled={working} type="button" onClick={()=>setCopyJob(null)}>Cancel</button></div>{copyError&&<p className="project-error" role="alert">{copyError}</p>}</form></WorkspaceDialog>}
      {!currentListed&&<section className="project-draft">
        <div className="project-draft-info"><h2>{name}</h2><div className="project-secondary">Current {link?"project":"local draft"}</div></div>
        <div className="project-actions"><button className="project-primary" disabled={working} onClick={()=>enter()}>Open</button><button disabled={working} onClick={()=>enter(true)}>Checklists</button><button disabled={working} className="project-more-button" aria-label={"More actions for "+name} title="More actions" onClick={()=>openMore(projects.find(p=>p.id===link?.id)??null,true)}>⋯</button></div>
      </section>}
      <div className="project-tabs"><button aria-pressed={view==="project"} onClick={()=>{setView("project");setQuery("");}}>Saved projects ({projects.filter(p=>p.kind!=="template").length})</button><button aria-pressed={view==="template"} onClick={()=>{setView("template");setQuery("");}}>Templates ({projects.filter(p=>p.kind==="template").length})</button></div>
      <div className="project-list-heading"><div><input aria-label={view==="project"?"Search projects":"Search templates"} placeholder={view==="project"?"Search projects":"Search templates"} value={query} onChange={e=>setQuery(e.target.value)}/><button disabled={loading} onClick={()=>void refresh()}>Refresh</button></div></div>
      {error&&<div className="project-error" role="alert">{error} {loginRequired?<button onClick={()=>{useSchematicStore.getState().saveToLocalStorage();location.assign("/auth/login");}}>Sign in again</button>:<button onClick={()=>void refresh()}>Retry</button>}</div>}
      {loading&&!visible.length?<div className="project-empty">Loading…</div>:!visible.length?<div className="project-empty">{error?"Could not load saved items.":view==="project"?"No saved projects.":"No templates."}</div>:!filtered.length?<div className="project-empty">No matching {view==="project"?"projects":"templates"}.</div>:<div className="project-list">{filtered.map(p=><article className={"project-row"+(p.id===link?.id?" project-current":"")} key={p.id}><div><h3>{p.id===link?.id?name:p.name}</h3><p>{new Date(p.updatedAt).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"})}{p.id===link?.id?" · Current project":""}</p></div><div className="project-actions">{p.kind!=="template"&&<><button disabled={working} onClick={()=>p.id===link?.id?enter(true):void open(p.id,true)}>Checklists</button><button className="project-primary" disabled={working} onClick={()=>p.id===link?.id?enter():void open(p.id)}>Open</button></>}<button disabled={working} className="project-more-button" aria-label={"More actions for "+p.name} title="More actions" onClick={()=>openMore(p,p.id===link?.id)}>⋯</button></div></article>)}</div>}
      {more&&<WorkspaceDialog title={deleting?"Delete "+(more.project?.kind==="template"?"template":"project"):"More actions"} onClose={()=>{setMore(null);setDeleting(false);}} closeDisabled={working}>
        <strong>{more.project?.name??name}</strong>
        {deleting?<><p>This permanently deletes the saved {more.project?.kind==="template"?"template":"project"} and its shared checklist links. {more.local||more.project?.id===link?.id?"Unsynchronized edits are preserved in a local recovery copy.":""}</p><div className="workspace-actions"><button className="workspace-danger-confirm" disabled={working} onClick={()=>void remove()}>{working?"Deleting…":"Delete permanently"}</button><button disabled={working} onClick={()=>setDeleting(false)}>Cancel</button></div></>:<div className="project-more-actions">
          {more.project?.kind==="template"?<button onClick={()=>beginCopy(more.project,"project")}>Use template</button>:<><button onClick={()=>beginCopy(more.local?null:more.project,"project")}>Duplicate project</button><button onClick={()=>beginCopy(more.local?null:more.project,"template")}>Save as template</button></>}
          {more.local&&!link&&<button disabled={working||status.busy} onClick={()=>{setMore(null);void createSyncProject();}}>Enable sync</button>}
          {more.local&&status.status==="conflict"&&<><button disabled={status.busy} onClick={()=>{setMore(null);void createSyncProject();}}>Keep as separate project</button><button onClick={()=>downloadLocalBackup()}>Download backup</button></>}
          {more.project&&<button className="workspace-danger" onClick={()=>{setDeleting(true);setActionError("");}}>Delete {more.project.kind==="template"?"template":"project"}</button>}
        </div>}
        {actionError&&<p role="alert" className="workspace-error">{actionError}</p>}
      </WorkspaceDialog>}

      </>}
    </main>
  </div>;
}
