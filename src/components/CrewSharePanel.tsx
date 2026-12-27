import {useEffect,useRef,useState} from "react";
import {CREW_STAGES} from "../crewChecklist";
import {createCrewLink,listCrewLinks,revokeCrewLink,type CrewLink,type CreatedCrewLink} from "../crewShareApi";
import {downloadCrewQr,crewQrMatrix} from "../crewQr";
import {syncNow} from "../projectSync";
import type {ProductionStage,ProductionData} from "../production";
const date=(s:string)=>new Date(s).toLocaleString();
function Qr({url}:{url:string}){const canvas=useRef<HTMLCanvasElement>(null);useEffect(()=>{const m=crewQrMatrix(url),c=canvas.current!,ctx=c.getContext("2d")!,step=4;c.width=c.height=(m.length+8)*step;ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle="black";m.forEach((r,i)=>r.forEach((dark,j)=>{if(dark)ctx.fillRect((j+4)*step,(i+4)*step,step,step);}));},[url]);return <canvas ref={canvas} aria-label="QR code for shared checklist" style={{maxWidth:"100%",width:180,height:"auto",imageRendering:"pixelated"}}/>;}
export default function CrewSharePanel({projectId,project,stage,data,onSync}:{projectId?:string;project:string;stage:ProductionStage;data:ProductionData;onSync:()=>void}){
  const [open,setOpen]=useState(false),[days,setDays]=useState(7),[links,setLinks]=useState<CrewLink[]>([]),[created,setCreated]=useState<CreatedCrewLink|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const refresh=async()=>{if(!projectId)return;try{setLinks((await listCrewLinks(projectId)).links);}catch(e){setMessage(e instanceof Error?e.message:"Could not list links.");}};
  useEffect(()=>{setCreated(null);setLinks([]);if(open)void refresh();},[projectId,open]);
  const url=created?location.origin+"/crew#"+created.token:"";
  const create=async()=>{if(!projectId)return;setBusy(true);setMessage("");try{if(!await syncNow())throw new Error("Sync the project successfully before sharing.");const result=await createCrewLink(projectId,stage,days);setCreated(result);await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Could not create link.");}finally{setBusy(false);}};
  const revoke=async(id:string)=>{if(!projectId||!confirm("Revoke this link? Crew using it will lose access."))return;setBusy(true);setMessage("");try{await revokeCrewLink(projectId,id);if(created?.id===id)setCreated(null);await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Could not revoke link.");}finally{setBusy(false);}};
  const copy=async()=>{try{await navigator.clipboard.writeText(url);setMessage("Link copied.");}catch{input.current?.select();setMessage("Select and copy the link manually.");}};
  const activity=(data.crewActivity??[]).filter(e=>e.stage===stage).slice().reverse();
  return <section className="prod-crew-panel"><button type="button" onClick={()=>setOpen(!open)} aria-expanded={open}> {open?"▾":"▸"} Share live checklist / QR</button>{open&&<div className="prod-crew-body">
    <p className="prod-muted">Anyone with a link can check quantities for that phase only. They enter their name; no account required. Links expire and can be revoked.</p>
    {!projectId?<button onClick={onSync}>Enable project synchronization first</button>:<><div className="prod-crew-actions"><label>Expires in <select value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,3,7,14,30].map(n=><option key={n} value={n}>{n} {n===1?"day":"days"}</option>)}</select></label><button className="prod-primary" disabled={busy} onClick={()=>void create()}>Share {CREW_STAGES[stage]}</button></div>
    {created&&<div className="prod-crew-result"><strong>{CREW_STAGES[created.stage]} · expires {date(created.expiresAt)}</strong><input ref={input} aria-label="Crew share link" readOnly value={url} onClick={()=>input.current?.select()}/><div className="prod-crew-actions"><button onClick={()=>void copy()}>Copy link</button>{typeof navigator.share==="function"&&<button onClick={()=>void navigator.share({title:project+" – "+CREW_STAGES[created.stage],url}).catch(()=>{})}>Share…</button>}<button onClick={()=>void downloadCrewQr(project,CREW_STAGES[created.stage],url,date(created.expiresAt)).catch(()=>setMessage("Could not create QR PDF."))}>Print / download QR PDF</button></div><Qr url={url}/><small>Save this link now. Its secret is shown only at creation.</small></div>}
    {links.length>0&&<div className="prod-crew-links"><strong>Active links</strong>{links.map(l=><div key={l.id}><span>{CREW_STAGES[l.stage]}<small>Expires {date(l.expiresAt)}</small></span><button disabled={busy} onClick={()=>void revoke(l.id)}>Revoke</button></div>)}</div>}
    {message&&<p role="status">{message}</p>}</>}
    <details><summary>Crew activity ({activity.length})</summary>{activity.length?activity.slice(0,100).map(e=><div key={e.id} className="prod-crew-log"><strong>{e.name}</strong> · {e.item} · {e.from} → {e.to}<small>{date(e.at)}</small></div>):<p className="prod-muted">No crew updates in this phase yet.</p>}</details>
  </div>}</section>;
}
