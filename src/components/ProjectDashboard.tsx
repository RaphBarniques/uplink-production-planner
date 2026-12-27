import DeviceLibrarySyncIndicator from "./DeviceLibrarySyncIndicator";
import UpdatePill from "./UpdatePill";
import BackupPanel from "./BackupPanel";
import StockroomPanel from "./StockroomPanel";
import { useEffect, useRef, useState } from "react";
import { useSchematicStore } from "../store";
import { createSharedProject, listSharedProjects, readSharedProject, type ProjectKind, type SharedProjectMeta } from "../sharedProjects";
import { createSyncProject, downloadLocalBackup, newSyncProject, openSyncProject, startProjectSync, syncLabel, useSyncStatus } from "../projectSync";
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
    setCreating(false);setNotice("");setCopyError("");
    setCopyJob({id:p?.id??null,sourceName,kind,name:fromTemplate&&kind==="project"?sourceName+" — new event":sourceName+(kind==="template"?" — template":" — copy"),fromTemplate});
    document.querySelector(".project-home")?.scrollTo({top:0,behavior:"smooth"});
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
  return <div className="project-home">
    <header className="project-home-header"><div className="project-brand"><img src="/favicon.svg" alt=""/><span>Uplink <small>Production Planner · v1.2.1</small></span></div><div className="project-actions"><button onClick={()=>{setStockroom(false);setBackups(v=>!v);}}>Backups</button><button onClick={()=>setStockroom(v=>!v)}>{stockroom?"Projects":"Stockroom"}</button>{!stockroom&&<button className="project-primary" onClick={()=>{setCopyJob(null);setCreating(v=>!v);}} disabled={working}>+ New project</button>}</div></header>
    <UpdatePill/>
    <main className="project-home-main">
      <DeviceLibrarySyncIndicator/>
      {stockroom?<StockroomPanel/>:<>
      <h1>Projects</h1>
      {backups&&<BackupPanel onClose={()=>setBackups(false)}/>}
      {notice&&<div className="project-notice" role="status">{notice}<button onClick={()=>setNotice("")}>Dismiss</button></div>}
      {creating&&<form className="project-create" onSubmit={e=>{e.preventDefault();void create();}}><label htmlFor="new-project-name">Project name</label><div><input id="new-project-name" autoFocus value={newName} onChange={e=>setNewName(e.target.value)} placeholder="e.g. LAN Sous Zéro" required maxLength={150}/><button className="project-primary" disabled={working||!newName.trim()}>{working?"Creating…":"Create"}</button><button type="button" onClick={()=>setCreating(false)}>Cancel</button></div></form>}
      {copyJob&&<form className="project-create" onSubmit={e=>{e.preventDefault();void copy();}}><h2>{copyJob.kind==="template"?"Save reusable template":copyJob.fromTemplate?"Create from template":"Duplicate project"}</h2><p className="project-secondary">Based on {copyJob.sourceName}{copyJob.id?" (saved version)":" (current local draft)"}. Diagram, sources, Stockroom links and packing plan are retained; checklist counts, equipment issues and the drawing date are reset.</p><label htmlFor="copy-project-name">{copyJob.kind==="template"?"Template name":"New project name"}</label><div><input id="copy-project-name" autoFocus value={copyJob.name} onChange={e=>setCopyJob({...copyJob,name:e.target.value})} required maxLength={150}/><button className="project-primary" disabled={working||!copyJob.name.trim()}>{working?"Creating…":"Create "+copyJob.kind}</button><button disabled={working} type="button" onClick={()=>setCopyJob(null)}>Cancel</button></div>{copyError&&<p className="project-error" role="alert">{copyError}</p>}</form>}
      <section className="project-draft">
        <div className="project-draft-info"><div className="project-kicker">CONTINUE WORKING</div><h2>{name}</h2><div className="project-secondary">{link?syncLabel(status.status)+" · Revision "+link.revision:"Draft on this device"}</div>{status.error&&<p className="project-error">{status.error}</p>}</div>
        <div className="project-actions"><button className="project-primary" disabled={working} onClick={()=>enter()}>Open editor</button><button disabled={working} onClick={()=>enter(true)}>Checklists</button>{!link&&<button disabled={working||status.busy} onClick={()=>void createSyncProject()}>Enable sync</button>}<details className="project-copy-menu"><summary>Reuse</summary><div><button disabled={working} onClick={()=>beginCopy(null,"project")}>Duplicate draft</button><button disabled={working} onClick={()=>beginCopy(null,"template")}>Save as template</button></div></details>{status.status==="conflict"&&<><button disabled={status.busy} onClick={()=>void createSyncProject()}>Keep as separate project</button><button onClick={()=>downloadLocalBackup()}>Download backup</button></>}</div>
      </section>
      <div className="project-tabs"><button aria-pressed={view==="project"} onClick={()=>{setView("project");setQuery("");}}>Saved projects ({projects.filter(p=>p.kind!=="template").length})</button><button aria-pressed={view==="template"} onClick={()=>{setView("template");setQuery("");}}>Templates ({projects.filter(p=>p.kind==="template").length})</button></div>
      <div className="project-list-heading"><h2>{view==="project"?"Saved projects":"Reusable templates"}</h2><div><input aria-label={view==="project"?"Search projects":"Search templates"} placeholder={view==="project"?"Search projects":"Search templates"} value={query} onChange={e=>setQuery(e.target.value)}/><button disabled={loading} onClick={()=>void refresh()}>Refresh</button></div></div>
      {error&&<div className="project-error" role="alert">{error} {loginRequired?<button onClick={()=>{useSchematicStore.getState().saveToLocalStorage();location.assign("/auth/login");}}>Sign in again</button>:<button onClick={()=>void refresh()}>Retry</button>}</div>}
      {loading&&!visible.length?<div className="project-empty">Loading…</div>:!visible.length?<div className="project-empty">{error?"Saved items could not be loaded. Your active local draft remains available.":view==="project"?"No saved projects yet. Create a project or enable sync on your local draft.":"No templates yet. Save one from a project or your current draft."}</div>:!filtered.length?<div className="project-empty">No matching {view==="project"?"projects":"templates"}.</div>:<div className="project-list">{filtered.map(p=><article className="project-row" key={p.id}><div><h3>{p.name}</h3><p>Updated {new Date(p.updatedAt).toLocaleString()}{p.kind!=="template"?" · Revision "+p.revision:" · Reusable snapshot"}{p.id===link?.id?" · Current project":""}</p></div><div className="project-actions">{p.kind==="template"?<><button disabled={working} className="project-primary" onClick={()=>beginCopy(p,"project")}>Use template</button></>:<><button disabled={working} onClick={()=>void open(p.id,true)}>Checklists</button><button className="project-primary" disabled={working} onClick={()=>void open(p.id)}>Open project</button><details className="project-copy-menu"><summary>Reuse</summary><div><button disabled={working} onClick={()=>beginCopy(p,"project")}>Duplicate project</button><button disabled={working} onClick={()=>beginCopy(p,"template")}>Save as template</button></div></details></>}</div></article>)}</div>}
      {recoveries.length>0&&<section className="project-recovery"><h2>Local recovery copies</h2>{recoveries.map(k=>{try{const doc=JSON.parse(localStorage.getItem(k)||"null");if(!doc)return null;return <div className="project-row" key={k}><div><h3>{doc.name||"Recovered project"}</h3><p>{new Date(Number(k.split(":")[1])).toLocaleString()}</p></div><button onClick={()=>downloadLocalBackup(doc)}>Download backup</button></div>;}catch{return null;}})}</section>}
      </>}
    </main>
  </div>;
}
