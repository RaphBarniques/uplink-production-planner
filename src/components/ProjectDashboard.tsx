import StockroomPanel from "./StockroomPanel";
import { useEffect, useRef, useState } from "react";
import { useSchematicStore } from "../store";
import { listSharedProjects, type SharedProjectMeta } from "../sharedProjects";
import { createSyncProject, downloadLocalBackup, newSyncProject, openSyncProject, startProjectSync, syncLabel, useSyncStatus } from "../projectSync";
import "./ProjectDashboard.css";

function enter(mobile=false){
  useSchematicStore.getState().saveToLocalStorage();
  location.assign(mobile?"/app?production=1":"/app");
}
export default function ProjectDashboard(){
  const name=useSchematicStore(s=>s.schematicName);
  const link=useSchematicStore(s=>s.sharedProject);
  const status=useSyncStatus();
  const [projects,setProjects]=useState<SharedProjectMeta[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [newName,setNewName]=useState("");
  const [creating,setCreating]=useState(false);
  const [stockroom,setStockroom]=useState(new URLSearchParams(location.search).get("stockroom")==="1");
  const [working,setWorking]=useState(false);
  const recoveries=Object.keys(localStorage).filter(k=>k.startsWith("uplink-recovery:")).sort().reverse();
  const hydrated=useRef(false);
  const refresh=async()=>{setLoading(true);setError("");try{setProjects((await listSharedProjects()).projects);}catch(e){setError(e instanceof Error?e.message:"Unable to load projects.");}finally{setLoading(false);}};
  useEffect(()=>{if(!hydrated.current){hydrated.current=true;useSchematicStore.getState().loadFromLocalStorage();}return startProjectSync();},[]);
  useEffect(()=>{void refresh();},[link?.id,link?.revision]);
  useEffect(()=>{const update=()=>{if(document.visibilityState==="visible")void refresh();};window.addEventListener("online",update);document.addEventListener("visibilitychange",update);const interval=setInterval(update,30000);return()=>{window.removeEventListener("online",update);document.removeEventListener("visibilitychange",update);clearInterval(interval);};},[]);
  const open=async(id:string,mobile=false)=>{setWorking(true);try{if(await openSyncProject(id))enter(mobile);}finally{setWorking(false);}};
  const create=async()=>{setWorking(true);try{if(await newSyncProject(newName))enter();}finally{setWorking(false);}};
  return <div className="project-home">
    <header className="project-home-header"><div className="project-brand"><img src="/favicon.svg" alt=""/><span>Uplink <small>Production Planner</small></span></div><div className="project-actions"><button onClick={()=>setStockroom(v=>!v)}>{stockroom?"Projects":"Stockroom"}</button>{!stockroom&&<button className="project-primary" onClick={()=>setCreating(v=>!v)} disabled={working}>+ New project</button>}</div></header>
    <main className="project-home-main">
      {stockroom?<StockroomPanel/>:<>
      <h1>Projects</h1>
      {creating&&<form className="project-create" onSubmit={e=>{e.preventDefault();void create();}}><label htmlFor="new-project-name">Project name</label><div><input id="new-project-name" autoFocus value={newName} onChange={e=>setNewName(e.target.value)} placeholder="e.g. LAN Sous Zéro" required maxLength={150}/><button className="project-primary" disabled={working||!newName.trim()}>{working?"Creating…":"Create"}</button><button type="button" onClick={()=>setCreating(false)}>Cancel</button></div></form>}
      <section className="project-draft">
        <div className="project-draft-info"><div className="project-kicker">CONTINUE WORKING</div><h2>{name}</h2><div className="project-secondary">{link?syncLabel(status.status)+" · Revision "+link.revision:"Draft on this device"}</div>{status.error&&<p className="project-error">{status.error}</p>}</div>
        <div className="project-actions"><button className="project-primary" disabled={working} onClick={()=>enter()}>Open editor</button><button disabled={working} onClick={()=>enter(true)}>Checklists</button>{!link&&<button disabled={working||status.busy} onClick={()=>void createSyncProject()}>Enable sync</button>}{status.status==="conflict"&&<><button disabled={status.busy} onClick={()=>void createSyncProject()}>Keep as separate project</button><button onClick={()=>downloadLocalBackup()}>Download backup</button></>}</div>
      </section>
      <div className="project-list-heading"><h2>Saved projects <span>{projects.length}</span></h2><div><input aria-label="Search projects" placeholder="Search projects" value={query} onChange={e=>setQuery(e.target.value)}/><button disabled={loading} onClick={()=>void refresh()}>Refresh</button></div></div>
      {error&&<div className="project-error" role="alert">{error} <button onClick={()=>void refresh()}>Retry</button></div>}
      {loading&&!projects.length?<div className="project-empty">Loading projects…</div>:!projects.length?<div className="project-empty">{error?"Saved projects could not be loaded. Your active local draft remains available.":"No saved projects yet. Create a project or enable sync on your local draft."}</div>:<div className="project-list">{projects.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase())).map(p=><article className="project-row" key={p.id}><div><h3>{p.name}</h3><p>Updated {new Date(p.updatedAt).toLocaleString()} · Revision {p.revision}{p.id===link?.id?" · Current project":""}</p></div><div className="project-actions"><button disabled={working} onClick={()=>void open(p.id,true)}>Checklists</button><button className="project-primary" disabled={working} onClick={()=>void open(p.id)}>Open project</button></div></article>)}</div>}
      {recoveries.length>0&&<section className="project-recovery"><h2>Local recovery copies</h2>{recoveries.map(k=>{try{const doc=JSON.parse(localStorage.getItem(k)||"null");if(!doc)return null;return <div className="project-row" key={k}><div><h3>{doc.name||"Recovered project"}</h3><p>{new Date(Number(k.split(":")[1])).toLocaleString()}</p></div><button onClick={()=>downloadLocalBackup(doc)}>Download backup</button></div>;}catch{return null;}})}</section>}
      </>}
    </main>
  </div>;
}
