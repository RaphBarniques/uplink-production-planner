import {assetTag,assetTagText} from "../assetTags";
import WorkspaceDialog from "./WorkspaceDialog";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { type ProductionData, type ProductionRow } from "../production";
import { emptyLogistics, emptyStockroom, logisticsId, matchingStock, rowAllocations, setAllocations, stockUsage, type Allocation, type EventContainer, type Logistics, type StockItem, type Stockroom } from "../logisticsData";
import { loadStockroom } from "../stockroomApi";
import "./Logistics.css";

export default function PackingPanel({rows,data,onChange,onDocuments}:{rows:ProductionRow[];data:ProductionData;onChange:(next:ProductionData)=>void;onDocuments:()=>void}){
  const logistics=data.logistics??emptyLogistics();
  const [stock,setStock]=useState<Stockroom>(emptyStockroom);
  const [stockError,setStockError]=useState("");
  const [stockLoaded,setStockLoaded]=useState(false);
  const [section,setSection]=useState<"containers"|"allocations">("containers");
  const [casePicker,setCasePicker]=useState("");
  const [editingBox,setEditingBox]=useState<EventContainer|null>(null);
  const [search,setSearch]=useState("");
  const [rowId,setRowId]=useState("");
  const [selected,setSelected]=useState<Set<string>>(new Set());
  const [bulkContainer,setBulkContainer]=useState("");
  const [parts,setParts]=useState<Allocation[]>([]);
  const [editError,setEditError]=useState("");
  const refreshStock=async()=>{try{const r=await loadStockroom();setStock(r.document);setStockError("");setStockLoaded(true);}catch(e){setStockError((e as Error).message);}};
  useEffect(()=>{void refreshStock();},[]);
  const change=(log:Logistics)=>onChange({...data,logistics:log});
  const active=rows.filter(r=>!r.excluded);
  const usage=useMemo(()=>stockUsage(rows,logistics),[rows,logistics]);
  const source=(id:string)=>data.sources.find(s=>s.id===id)?.name??"Unassigned";
  const chosen=active.find(r=>r.id===rowId);
  const filtered=active.filter(r=>[r.name,r.length,r.location,r.detail,source(r.sourceId),...rowAllocations(r,logistics).map(p=>assetTagText(p.asset))].join(" ").toLowerCase().includes(search.toLowerCase()));
  const beginRow=(r:ProductionRow)=>{setRowId(r.id);setParts(rowAllocations(r,logistics));setEditError("");};
  const saveBox=(e:FormEvent)=>{e.preventDefault();if(!editingBox?.name.trim())return;change({...logistics,containers:[...logistics.containers.filter(c=>c.id!==editingBox.id),{...editingBox,name:editingBox.name.trim()}]});setEditingBox(null);};
  const fromCase=()=>{const c=stock.cases.find(x=>x.id===casePicker);if(!c)return;setEditingBox({id:logisticsId(),name:c.name,caseId:c.id,destination:c.location,notes:c.notes});};
  const setPart=(id:string,patch:Partial<Allocation>)=>setParts(old=>old.map(p=>p.id===id?{...p,...patch}:p));
  const saveParts=()=>{if(!chosen)return;if(parts.some(p=>!Number.isInteger(p.quantity)||p.quantity<1)||parts.reduce((n,p)=>n+p.quantity,0)>chosen.quantity){setEditError("Assigned quantity must not exceed the required quantity.");return;}const linked=parts.map(p=>({...p,asset:assetTag(stock.items.find(i=>i.id===p.stockId),p.quantity)}));for(const p of linked){const i=stock.items.find(x=>x.id===p.stockId);if(i?.reference&&(p.quantity!==1||linked.filter(x=>x.stockId===i.id).length>1||(usage.get(i.id)??0)>rowAllocations(chosen,logistics).filter(x=>x.stockId===i.id).reduce((n,x)=>n+x.quantity,0))){setEditError("A tagged unit may only be allocated once.");return;}}change(setAllocations(logistics,chosen,linked));setRowId("");};
  const addStockItems=(entries:{item:StockItem;quantity:number}[],boxId="")=>{
    const manualItems=[...data.manualItems],assignments={...data.assignments},allocations={...logistics.allocations};
    for(const {item:i,quantity:n} of entries){
      if(n<1||!Number.isInteger(n)||n>100000)continue;
      const id=logisticsId(),src=data.sources.find(s=>s.name.toLowerCase()===i.owner.toLowerCase());
      const manual={id,stockroomItemId:i.id,name:i.name,category:i.category,quantity:n,length:i.length,location:"",notes:i.notes};
      const signature=JSON.stringify([manual.name,manual.category,manual.length]);
      manualItems.push(manual);assignments["manual:"+id]={sourceId:src?.id??"",signature,counts:{}};
      allocations["manual:"+id]={signature,parts:[{id:logisticsId(),quantity:n,containerId:boxId,stockId:i.id,storage:i.location||stock.cases.find(c=>c.id===i.caseId)?.location||"",stockOwner:i.owner,asset:assetTag(i,n)}]};
    }
    onChange({...data,manualItems,assignments,logistics:{...logistics,allocations}});
  };
  const bulkAssign=()=>{
    if(!bulkContainer)return;
    let next=logistics;
    for(const r of filtered.filter(r=>selected.has(r.id))){
      const parts=rowAllocations(r,next),unallocated=r.quantity-parts.reduce((n,p)=>n+p.quantity,0);
      const updated=parts.map(p=>p.containerId?p:{...p,containerId:bulkContainer});
      if(unallocated>0)updated.push({id:logisticsId(),quantity:unallocated,containerId:bulkContainer,stockId:"",storage:""});
      next=setAllocations(next,r,updated);
    }
    change(next);setSelected(new Set());
  };
  const assigned=active.reduce((n,r)=>n+rowAllocations(r,logistics).filter(p=>p.containerId).reduce((m,p)=>m+p.quantity,0),0);
  const total=active.reduce((n,r)=>n+r.quantity,0);
  return <section className="log-panel">
    <div className="log-heading"><div><strong>{assigned} / {total} assigned to containers</strong></div><button onClick={()=>void refreshStock()}>Refresh stock</button></div>
    {stockError&&<div className="log-error">{stockError}</div>}
    <div className="log-toggle"><button aria-pressed={section==="containers"} onClick={()=>setSection("containers")}>Containers</button><button aria-pressed={section==="allocations"} onClick={()=>setSection("allocations")}>Advanced splits</button><button onClick={onDocuments}>Documents</button></div>
    {section==="containers"&&<>
      <div className="log-toolbar"><button className="log-primary" onClick={()=>setEditingBox({id:logisticsId(),name:"",caseId:"",destination:"",notes:""})}>+ Add container</button><select aria-label="Reusable case" value={casePicker} onChange={e=>setCasePicker(e.target.value)}><option value="">Select reusable case</option>{stock.cases.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><button disabled={!casePicker} onClick={fromCase}>Use case</button></div>
      {editingBox&&<WorkspaceDialog title="Event container" onClose={()=>setEditingBox(null)}><form className="workspace-form" onSubmit={saveBox}><div className="log-fields"><label>Box / case label<input required value={editingBox.name} onChange={e=>setEditingBox({...editingBox,name:e.target.value})} placeholder="BOX 03 — Video cables"/></label><label>Return destination<input value={editingBox.destination} onChange={e=>setEditingBox({...editingBox,destination:e.target.value})} placeholder="Closet A / Bin 03"/></label><label>Notes<input value={editingBox.notes} onChange={e=>setEditingBox({...editingBox,notes:e.target.value})}/></label></div><div className="log-actions"><button className="log-primary">Save container</button><button type="button" onClick={()=>setEditingBox(null)}>Cancel</button></div></form></WorkspaceDialog>}
      {logistics.containers.length===0?<div className="log-empty">Add boxes, cases or bags for this event.</div>:<div className="log-list">{logistics.containers.map(c=>{const count=active.reduce((n,r)=>n+rowAllocations(r,logistics).filter(p=>p.containerId===c.id).reduce((m,p)=>m+p.quantity,0),0);return <article className="log-row" key={c.id}><div><strong>{c.name}</strong><small>{[c.destination,c.notes].filter(Boolean).join(" · ")}</small><small>{count} assigned units</small>{c.caseId&&<small>Reusable case · {stock.items.filter(i=>i.caseId===c.caseId).length} predefined stock items</small>}</div><div className="log-actions"><button onClick={()=>{setSearch("");setBulkContainer(c.id);setSection("allocations");}}>Assign</button>{c.caseId&&stock.items.some(i=>i.caseId===c.caseId&&i.quantity>(usage.get(i.id)??0))&&<button onClick={()=>{const entries=stock.items.filter(i=>i.caseId===c.caseId).map(item=>({item,quantity:Math.max(0,item.quantity-(usage.get(item.id)??0))})).filter(x=>x.quantity>0);if(confirm("Add "+entries.reduce((n,x)=>n+x.quantity,0)+" unlinked predefined case items as standalone manifest entries? Link existing diagram items first to avoid duplicates."))addStockItems(entries,c.id);}}>Add contents</button>}<button onClick={()=>setEditingBox({...c})}>Edit</button><button onClick={()=>{if(confirm("Remove this event container? Assigned quantities will become unassigned."))change({...logistics,containers:logistics.containers.filter(x=>x.id!==c.id),allocations:Object.fromEntries(Object.entries(logistics.allocations).map(([id,a])=>[id,{...a,parts:a.parts.map(p=>p.containerId===c.id?{...p,containerId:""}:p)}]))});}}>Remove</button></div></article>;})}</div>}
    </>}
    {section==="allocations"&&<>
      <div className="log-toolbar"><input type="search" aria-label="Search manifest equipment" placeholder="Search manifest by item, source or area" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {stockLoaded&&[...usage.entries()].filter(([id,n])=>n>(stock.items.find(i=>i.id===id)?.quantity??0)).map(([id,n])=><div className="log-error" key={id}>{stock.items.find(i=>i.id===id)?.name??"Removed stock item"}: {n} allocated / {stock.items.find(i=>i.id===id)?.quantity??0} owned</div>)}
      <div className="log-toolbar"><label className="log-check-label"><input type="checkbox" checked={filtered.length>0&&filtered.every(r=>selected.has(r.id))} onChange={e=>setSelected(e.target.checked?new Set(filtered.map(r=>r.id)):new Set())}/> Select visible</label><span>{filtered.filter(r=>selected.has(r.id)).length} selected</span><select aria-label="Bulk container" value={bulkContainer} onChange={e=>setBulkContainer(e.target.value)}><option value="">Select container</option>{logistics.containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><button disabled={!bulkContainer||!filtered.some(r=>selected.has(r.id))} onClick={bulkAssign}>Assign unallocated to box</button></div>
      <div className="log-list">{filtered.map(r=>{
        const allocations=rowAllocations(r,logistics),count=allocations.reduce((n,p)=>n+p.quantity,0),stockMatches=matchingStock(r,stock);return <div className="log-row" key={r.id} style={{display:"block"}}><div style={{display:"flex",gap:12,justifyContent:"space-between",alignItems:"center"}}><div><label className="log-check-label"><input type="checkbox" aria-label={"Select "+r.name} checked={selected.has(r.id)} onChange={e=>setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(r.id);else next.delete(r.id);return next;})}/><strong>{r.name}{r.length?" · "+r.length:""} × {r.quantity}</strong></label><small>{[source(r.sourceId),r.location].filter(Boolean).join(" · ")}</small><small>{allocations.map(p=>p.quantity+" × "+(logistics.containers.find(c=>c.id===p.containerId)?.name??"Unassigned box")+(p.storage?" · "+p.storage:"")).join("; ")||"No packing allocation"}{count<r.quantity?" · "+(r.quantity-count)+" unallocated":""}</small></div><button onClick={()=>beginRow(r)}>Edit allocation</button></div>
        {rowId===r.id&&<WorkspaceDialog title={"Allocate "+r.name} onClose={()=>setRowId("")} wide><div className="workspace-form"><strong>{r.quantity} required</strong>{parts.map(p=><div className="log-part" key={p.id}><div className="log-fields"><label>Quantity<input type="number" min={1} max={r.quantity} step={1} value={p.quantity} onChange={e=>setPart(p.id,{quantity:Number(e.target.value)})}/></label><label>Container<select value={p.containerId} onChange={e=>setPart(p.id,{containerId:e.target.value})}><option value="">Unassigned</option>{logistics.containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Stockroom item<select value={p.stockId} onChange={e=>{const i=stock.items.find(x=>x.id===e.target.value);setPart(p.id,{stockId:e.target.value,storage:i?(i.location||stock.cases.find(c=>c.id===i.caseId)?.location||""):p.storage,stockOwner:i?.owner??"",asset:assetTag(i,p.quantity),...(i?.caseId&&!p.containerId?{containerId:logistics.containers.find(c=>c.caseId===i.caseId)?.id??""}:{})});}}><option value="">Not linked</option>{p.stockId&&!stock.items.some(i=>i.id===p.stockId)&&<option value={p.stockId}>Previously linked</option>}{[...stockMatches,...stock.items.filter(i=>!stockMatches.some(m=>m.id===i.id))].map(i=><option value={i.id} key={i.id}>{i.name} {i.length}{i.reference?" · "+i.reference:""} · {i.location||"No location"} · {i.quantity} owned</option>)}</select></label><label>Return storage<input value={p.storage} onChange={e=>setPart(p.id,{storage:e.target.value})} placeholder="Closet / bin"/></label></div><button onClick={()=>setParts(old=>old.filter(x=>x.id!==p.id))}>Remove allocation</button></div>)}<div className="log-actions"><button disabled={parts.reduce((n,p)=>n+p.quantity,0)>=r.quantity} onClick={()=>setParts(old=>[...old,{id:logisticsId(),quantity:Math.max(1,r.quantity-old.reduce((n,p)=>n+p.quantity,0)),containerId:"",stockId:"",storage:""}])}>+ Allocation</button><button className="log-primary" onClick={saveParts}>Save allocation</button></div>{editError&&<p className="log-error">{editError}</p>}</div></WorkspaceDialog>}
        </div>;
      })}</div>
    </>}
  </section>;
}
