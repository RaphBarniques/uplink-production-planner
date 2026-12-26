import {syncDeviceLibrary} from "../deviceLibrarySync";
import {useEffect,useState} from "react";
import {exportWorkspaceBackup,downloadWorkspaceBackup} from "../workspaceBackup";
import {downloadLocalBackup,syncNow} from "../projectSync";
import {useSchematicStore} from "../store";

export default function BackupPanel({onClose}:{onClose:()=>void}){
  const [mode,setMode]=useState<"hosted"|"selfhost"|"unknown">("unknown");
  const [signedIn,setSignedIn]=useState(true);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{fetch("/api/uplink/runtime",{cache:"no-store"}).then(r=>r.json()).then(r=>{if(r.mode==="hosted"||r.mode==="selfhost"){setMode(r.mode);setSignedIn(r.authenticated!==false);}}).catch(()=>{});},[]);
  const backup=async()=>{
    setBusy(true);setMessage("");setError("");
    try{
      if(useSchematicStore.getState().sharedProject&&!await syncNow())throw new Error("Current project did not synchronize. Export a local backup or resolve the sync conflict first.");
      if(!await syncDeviceLibrary())throw new Error("User device library did not synchronize. Retry before exporting.");
      const data=await exportWorkspaceBackup(setMessage);downloadWorkspaceBackup(data);setMessage("Downloaded "+data.projects.length+" saved projects/templates, the Stockroom and the user device library.");
    }catch(e){setMessage("");setError((e as Error).message);}finally{setBusy(false);}
  };
  return <div className="project-create"><h2>Workspace backups</h2>
    <p className="project-secondary">Download all synchronized projects, templates, the Stockroom and the user device library in a single private JSON file. Local drafts and browser recovery copies are separate. This file can be restored into an empty self-hosted workspace.</p>
    <div className="project-actions"><button className="project-primary" disabled={busy} onClick={()=>void backup()}>{busy?"Exporting…":"Download workspace backup"}</button><button disabled={busy} onClick={()=>downloadLocalBackup()}>Download current draft</button><button disabled={busy} onClick={onClose}>Close</button></div>
    {message&&<p role="status" className="project-secondary">{message}</p>}{error&&<p role="alert" className="project-error">{error}</p>}
    {mode==="selfhost"&&<><p className="project-secondary">Self-hosted workspace. Signing out does not erase local browser drafts; use a trusted device.</p>{signedIn?<form method="post" action="/auth/logout"><button disabled={busy}>Sign out</button></form>:<a href="/auth/login">Sign in again</a>}</>}
  </div>;
}
