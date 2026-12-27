import {useEffect,useRef,useState} from "react";
import {CREW_STAGES} from "../crewChecklist";
import {createCrewLinks,listCrewLinks,revokeCrewLink,type CrewLink} from "../crewShareApi";
import {downloadCrewQr,downloadCrewQrBatch,crewQrMatrix} from "../crewQr";
import {syncNow} from "../projectSync";
import {STAGES,type ProductionStage,type ProductionData} from "../production";
const date=(s:string)=>new Date(s).toLocaleString();
const label=(l:CrewLink)=>l.stages.map(s=>CREW_STAGES[s]).join(" · ");
const linkUrl=(l:CrewLink)=>location.origin+"/crew#"+l.token;
function Qr({url}:{url:string}){const canvas=useRef<HTMLCanvasElement>(null);useEffect(()=>{const m=crewQrMatrix(url),c=canvas.current!,ctx=c.getContext("2d")!,step=4;c.width=c.height=(m.length+8)*step;ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle="black";m.forEach((r,i)=>r.forEach((dark,j)=>{if(dark)ctx.fillRect((j+4)*step,(i+4)*step,step,step);}));},[url]);return <canvas ref={canvas} aria-label="QR code for shared checklist" style={{maxWidth:"100%",width:164,height:"auto",imageRendering:"pixelated"}}/>;}
export default function CrewSharePanel({projectId,project,stage,data,onSync}:{projectId?:string;project:string;stage:ProductionStage;data:ProductionData;onSync:()=>void}){
  const [tab,setTab]=useState<"share"|"activity">("share"),[days,setDays]=useState(7),[selected,setSelected]=useState<ProductionStage[]>([stage]),[mode,setMode]=useState<"combined"|"separate">("combined"),[links,setLinks]=useState<CrewLink[]>([]),[expanded,setExpanded]=useState<string|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[scope,setScope]=useState<ProductionStage|"all">("all");
  const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),latestProject=useRef(projectId);latestProject.current=projectId;
  const refresh=async()=>{if(!projectId)return;const id=projectId;try{const result=await listCrewLinks(id);if(latestProject.current===id)setLinks(result.links);}catch(e){if(latestProject.current===id)setMessage(e instanceof Error?e.message:"Could not list links.");}};
  useEffect(()=>{dialog.current?.close();setLinks([]);setExpanded(null);},[projectId]);
  const show=(next:"share"|"activity")=>{setTab(next);setSelected([stage]);setMessage("");setExpanded(null);setScope("all");dialog.current?.showModal();if(next==="share")void refresh();};
  const create=async()=>{if(!projectId||!selected.length)return;setBusy(true);setMessage("");try{if(!await syncNow())throw new Error("Sync the project successfully before sharing.");if(latestProject.current!==projectId)throw new Error("Project changed.");const result=await createCrewLinks(projectId,selected,days,mode);setLinks(old=>[...result.links,...old]);setExpanded(result.links.length===1?result.links[0].id:null);setMessage(result.links.length+" "+(result.links.length===1?"link created.":"links created."));await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Could not create links.");}finally{setBusy(false);}};
  const revoke=async(id:string)=>{if(!projectId||!confirm("Revoke this link? Crew using it will lose access."))return;setBusy(true);setMessage("");try{await revokeCrewLink(projectId,id);setLinks(old=>old.filter(l=>l.id!==id));if(expanded===id)setExpanded(null);await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Could not revoke link.");}finally{setBusy(false);}};
  const copy=async(l:CrewLink)=>{try{await navigator.clipboard.writeText(linkUrl(l));setMessage("Link copied.");}catch{setExpanded(l.id);requestAnimationFrame(()=>input.current?.select());setMessage("Select and copy the link manually.");}};
  const activity=(data.crewActivity??[]).filter(e=>scope==="all"||e.stage===scope).slice().sort((a,b)=>b.at.localeCompare(a.at));
  const recoverable=links.filter(l=>l.token);
  const printAll=()=>void downloadCrewQrBatch(project,recoverable.map(l=>({stage:label(l),url:linkUrl(l),expiry:date(l.expiresAt)}))).catch(()=>setMessage("Could not create QR PDF."));
  return <section className="prod-crew-panel">
    <div className="prod-crew-actions"><button className="prod-primary" type="button" onClick={()=>show("share")}>Share checklist</button><button type="button" onClick={()=>show("activity")}>Activity</button></div>
    <dialog className="prod-crew-dialog" ref={dialog} aria-label="Checklist sharing and activity" onClick={e=>{if(e.target===dialog.current)dialog.current.close();}}>
      <div className="prod-crew-dialog-inner"><header><h2>{tab==="share"?"Share checklists":"Checklist activity"}</h2><button onClick={()=>dialog.current?.close()} aria-label="Close sharing dialog">Close</button></header>
      <nav className="prod-crew-actions" aria-label="Sharing dialog"><button aria-pressed={tab==="share"} onClick={()=>{setTab("share");void refresh();}}>Links</button><button aria-pressed={tab==="activity"} onClick={()=>setTab("activity")}>Activity</button></nav>
      {tab==="share"?<>
        {!projectId?<><p className="prod-muted">Save this project to enable live links.</p><button onClick={()=>{dialog.current?.close();onSync();}}>Enable synchronization</button></>:<>
          <p className="prod-muted">Choose the phases helpers can check off or report issues in. No login required.</p>
          <div className="prod-crew-create"><div className="prod-crew-choice-head"><strong>Checklist phases</strong><button onClick={()=>setSelected([...STAGES])}>Select all</button></div>
          <div className="prod-crew-phase-grid">{STAGES.map(s=><label key={s}><input type="checkbox" checked={selected.includes(s)} onChange={e=>setSelected(old=>e.target.checked?[...old,s]:old.filter(x=>x!==s))}/>{CREW_STAGES[s]}</label>)}</div>
          <label>Link type<select value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="combined">One link for selected phases</option><option value="separate">Separate link per phase</option></select></label>
          <label>Expires in<select value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,3,7,14,30].map(n=><option key={n} value={n}>{n} {n===1?"day":"days"}</option>)}</select></label>
          <button className="prod-primary" disabled={busy||!selected.length} onClick={()=>void create()}>{mode==="separate"&&selected.length>1?"Create "+selected.length+" links":"Create link"}</button></div>
          <div className="prod-crew-choice-head"><strong>Active links ({links.length})</strong>{recoverable.length>1&&<button onClick={printAll}>Print all QR codes</button>}</div>
          {!links.length&&<p className="prod-muted">No active links.</p>}
          <div className="prod-crew-links">{links.map(l=><article key={l.id}>
            <strong>{label(l)}</strong><small>Expires {date(l.expiresAt)}</small>
            <div className="prod-crew-actions">{l.token?<><button onClick={()=>setExpanded(expanded===l.id?null:l.id)} aria-expanded={expanded===l.id}>{expanded===l.id?"Hide link":"View link / QR"}</button><button onClick={()=>void copy(l)}>Copy</button>{typeof navigator.share==="function"&&<button onClick={()=>void navigator.share({title:project+" – "+label(l),url:linkUrl(l)}).catch(()=>{})}>Share…</button>}</>:<small>Older link — create a replacement to view its URL.</small>}<button disabled={busy} onClick={()=>void revoke(l.id)}>Revoke</button></div>
            {expanded===l.id&&l.token&&<div className="prod-crew-result"><input ref={input} aria-label="Crew share link" readOnly value={linkUrl(l)} onClick={()=>input.current?.select()}/><Qr url={linkUrl(l)}/><div className="prod-crew-actions"><a href={linkUrl(l)} target="_blank" rel="noreferrer">Open checklist</a><button onClick={()=>void downloadCrewQr(project,label(l),linkUrl(l),date(l.expiresAt)).catch(()=>setMessage("Could not create QR PDF."))}>Download QR PDF</button></div></div>}
          </article>)}</div>
        </>}
        {message&&<p role="status">{message}</p>}
      </>:<>
        <label>Filter by phase<select value={scope} onChange={e=>setScope(e.target.value as typeof scope)}><option value="all">All phases</option>{STAGES.map(s=><option key={s} value={s}>{CREW_STAGES[s]}</option>)}</select></label>
        {!activity.length?<p className="prod-muted">No checklist updates yet.</p>:activity.slice(0,200).map(e=><div key={e.id} className="prod-crew-log"><strong>{e.actor==="admin"?"Organizer":e.name+" (crew)"}</strong> · {e.item} · {e.from} → {e.to}<small>{CREW_STAGES[e.stage]} · {date(e.at)}</small></div>)}
      </>}
      </div>
    </dialog>
  </section>;
}
