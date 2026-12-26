import { useEffect, useMemo, useState, type FormEvent } from "react";
import { appliesToStage, type ProductionData, type ProductionRow } from "../production";
import { emptyLogistics, emptyStockroom, logisticsId, matchingStock, packingGroups, rowAllocations, setAllocations, stockUsage, stockShortages, type Allocation, type EventContainer, type Logistics, type PackingGroup, type StockItem, type Stockroom } from "../logisticsData";
import { loadStockroom } from "../stockroomApi";
import "./Logistics.css";

type PrintStage="packing"|"teardown"|"return";
function printSheets(groups:PackingGroup[],title:string,stage:PrintStage){
  const w=window.open("","_blank");
  if(!w){alert("Allow pop-ups to open the printable sheets.");return;}
  const d=w.document;
  d.title=title+" — "+stage+" sheets";
  const style=d.createElement("style");style.textContent="body{font:15px system-ui,sans-serif;color:#111;margin:24px}h1{font-size:28px;margin:0}h2{font-size:22px;margin:10px 0}p{margin:5px 0 12px}.sheet{margin:0 0 24px}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{padding:10px 6px;text-align:left;border-bottom:1px solid #bbb;vertical-align:top}th{background:#eee}td:first-child{width:24px}td:last-child{width:55px}small{display:block;color:#444;margin-top:4px}button{padding:10px 16px;font-size:16px}tr{break-inside:avoid}@media print{body{margin:0}button{display:none}.sheet:not(:last-child){break-after:page}}";d.head.append(style);
  const el=(tag:string,text?:string,parent:HTMLElement=d.body)=>{const node=d.createElement(tag);if(text)node.textContent=text;parent.append(node);return node;};
  const button=el("button","Print / Save as PDF") as HTMLButtonElement;button.onclick=()=>w.print();
  for(const g of groups){const section=el("section",undefined);section.className="sheet";el("h1",g.name,section);el("p",title+" · "+(stage==="teardown"?"Teardown — remaining":stage==="return"?"Return — remaining":"Packing — remaining"),section);if(g.destination)el("p","Return destination: "+g.destination,section);if(g.notes)el("p",g.notes,section);const table=el("table",undefined,section),head=el("thead",undefined,table),tr=el("tr",undefined,head);["Done","Item / connection","Owner / storage","Qty"].forEach(x=>el("th",x,tr));const tbody=el("tbody",undefined,table);for(const r of g.lines){const tr=el("tr",undefined,tbody);el("td","□",tr);const item=el("td",r.name+(r.length?" · "+r.length:""),tr);if(r.detail)el("small",r.detail,item);if(r.notes)el("small",r.notes,item);const owner=el("td",r.source, tr);if(r.storage)el("small",r.storage,owner);el("td",String(r.quantity),tr);}el("p","Checked by: ____________________     Date: ____________________",section);}
  w.focus();
}
export default function PackingPanel({rows,data,title,onChange}:{rows:ProductionRow[];data:ProductionData;title:string;onChange:(next:ProductionData)=>void}){
  const logistics=data.logistics??emptyLogistics();
  const [stock,setStock]=useState<Stockroom>(emptyStockroom);
  const [stockError,setStockError]=useState("");
  const [stockLoaded,setStockLoaded]=useState(false);
  const [section,setSection]=useState<"containers"|"allocations"|"sheets">("containers");
  const [casePicker,setCasePicker]=useState("");
  const [editingBox,setEditingBox]=useState<EventContainer|null>(null);
  const [search,setSearch]=useState("");
  const [rowId,setRowId]=useState("");
  const [selected,setSelected]=useState<Set<string>>(new Set());
  const [bulkContainer,setBulkContainer]=useState("");
  const [parts,setParts]=useState<Allocation[]>([]);
  const [phase,setPhase]=useState<PrintStage>("teardown");
  const [printSource,setPrintSource]=useState("all");
  const [printArea,setPrintArea]=useState("all");
  const [printBox,setPrintBox]=useState("all");
  const [stockPicker,setStockPicker]=useState("");
  const [stockQty,setStockQty]=useState(1);
  const [editError,setEditError]=useState("");
  const refreshStock=async()=>{try{const r=await loadStockroom();setStock(r.document);setStockError("");setStockLoaded(true);}catch(e){setStockError((e as Error).message);}};
  useEffect(()=>{void refreshStock();},[]);
  const change=(log:Logistics)=>onChange({...data,logistics:log});
  const active=rows.filter(r=>!r.excluded);
  const usage=useMemo(()=>stockUsage(rows,logistics),[rows,logistics]);
  const source=(id:string)=>data.sources.find(s=>s.id===id)?.name??"Unassigned";
  const chosen=active.find(r=>r.id===rowId);
  const filtered=active.filter(r=>[r.name,r.length,r.location,r.detail,source(r.sourceId)].join(" ").toLowerCase().includes(search.toLowerCase()));
  const beginRow=(r:ProductionRow)=>{setRowId(r.id);setParts(rowAllocations(r,logistics));setEditError("");};
  const saveBox=(e:FormEvent)=>{e.preventDefault();if(!editingBox?.name.trim())return;change({...logistics,containers:[...logistics.containers.filter(c=>c.id!==editingBox.id),{...editingBox,name:editingBox.name.trim()}]});setEditingBox(null);};
  const fromCase=()=>{const c=stock.cases.find(x=>x.id===casePicker);if(!c)return;setEditingBox({id:logisticsId(),name:c.name,caseId:c.id,destination:c.location,notes:c.notes});};
  const setPart=(id:string,patch:Partial<Allocation>)=>setParts(old=>old.map(p=>p.id===id?{...p,...patch}:p));
  const saveParts=()=>{if(!chosen)return;if(parts.some(p=>!Number.isInteger(p.quantity)||p.quantity<1)||parts.reduce((n,p)=>n+p.quantity,0)>chosen.quantity){setEditError("Assigned quantity must not exceed the required quantity.");return;}change(setAllocations(logistics,chosen,parts));setRowId("");};
  const addStockItems=(entries:{item:StockItem;quantity:number}[],boxId="")=>{
    const manualItems=[...data.manualItems],assignments={...data.assignments},allocations={...logistics.allocations};
    for(const {item:i,quantity:n} of entries){
      if(n<1||!Number.isInteger(n)||n>100000)continue;
      const id=logisticsId(),src=data.sources.find(s=>s.name.toLowerCase()===i.owner.toLowerCase());
      const manual={id,name:i.name,category:i.category,quantity:n,length:i.length,location:"",notes:i.notes};
      const signature=JSON.stringify([manual.name,manual.category,manual.length]);
      manualItems.push(manual);assignments["manual:"+id]={sourceId:src?.id??"",signature,counts:{}};
      allocations["manual:"+id]={signature,parts:[{id:logisticsId(),quantity:n,containerId:boxId,stockId:i.id,storage:i.location||stock.cases.find(c=>c.id===i.caseId)?.location||"",stockOwner:i.owner}]};
    }
    onChange({...data,manualItems,assignments,logistics:{...logistics,allocations}});
  };
  const addStock=(i:StockItem,n:number,boxId="")=>addStockItems([{item:i,quantity:n}],boxId);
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
  const sources=active.filter(r=>appliesToStage(r,data,phase)&&(printSource==="all"||printSource===r.sourceId)&&(printArea==="all"||printArea===r.location));
  const sheets=packingGroups(sources,logistics,source,phase);
  const selectedSheets=printBox==="all"?sheets:sheets.filter(g=>g.key===printBox);
  const assigned=active.reduce((n,r)=>n+rowAllocations(r,logistics).filter(p=>p.containerId).reduce((m,p)=>m+p.quantity,0),0);
  const total=active.reduce((n,r)=>n+r.quantity,0);
  return <section className="log-panel">
    <div className="log-heading"><div><h2>Packing plan</h2><p className="log-muted">{assigned} of {total} manifest units assigned to containers.</p></div><button onClick={()=>void refreshStock()}>Refresh Stockroom</button></div>
    {stockError&&<div className="log-error">{stockError} Event containers and previously assigned locations remain editable.</div>}
    <div className="log-toggle"><button aria-pressed={section==="containers"} onClick={()=>setSection("containers")}>Containers</button><button aria-pressed={section==="allocations"} onClick={()=>setSection("allocations")}>Assign equipment</button><button aria-pressed={section==="sheets"} onClick={()=>setSection("sheets")}>Print sheets</button></div>
    {section==="containers"&&<>
      <div className="log-toolbar"><button className="log-primary" onClick={()=>setEditingBox({id:logisticsId(),name:"",caseId:"",destination:"",notes:""})}>+ Add container</button><select aria-label="Reusable case" value={casePicker} onChange={e=>setCasePicker(e.target.value)}><option value="">Select reusable case</option>{stock.cases.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><button disabled={!casePicker} onClick={fromCase}>Use case</button></div>
      {editingBox&&<form className="log-form" onSubmit={saveBox}><h2>Event container</h2><div className="log-fields"><label>Box / case label<input required value={editingBox.name} onChange={e=>setEditingBox({...editingBox,name:e.target.value})} placeholder="BOX 03 — Video cables"/></label><label>Return destination<input value={editingBox.destination} onChange={e=>setEditingBox({...editingBox,destination:e.target.value})} placeholder="Closet A / Bin 03"/></label><label>Notes<input value={editingBox.notes} onChange={e=>setEditingBox({...editingBox,notes:e.target.value})}/></label></div><div className="log-actions"><button className="log-primary">Save container</button><button type="button" onClick={()=>setEditingBox(null)}>Cancel</button></div></form>}
      {logistics.containers.length===0?<div className="log-empty">Add boxes, cases or bags for this event.</div>:<div className="log-list">{logistics.containers.map(c=>{const count=active.reduce((n,r)=>n+rowAllocations(r,logistics).filter(p=>p.containerId===c.id).reduce((m,p)=>m+p.quantity,0),0);return <article className="log-row" key={c.id}><div><strong>{c.name}</strong><small>{[c.destination,c.notes].filter(Boolean).join(" · ")}</small><small>{count} assigned units</small>{c.caseId&&<small>Reusable case · {stock.items.filter(i=>i.caseId===c.caseId).length} predefined stock items</small>}</div><div className="log-actions"><button onClick={()=>{setSearch("");setBulkContainer(c.id);setSection("allocations");}}>Assign</button>{c.caseId&&stock.items.some(i=>i.caseId===c.caseId&&i.quantity>(usage.get(i.id)??0))&&<button onClick={()=>{const entries=stock.items.filter(i=>i.caseId===c.caseId).map(item=>({item,quantity:Math.max(0,item.quantity-(usage.get(item.id)??0))})).filter(x=>x.quantity>0);if(confirm("Add "+entries.reduce((n,x)=>n+x.quantity,0)+" unlinked predefined case items as standalone manifest entries? Link existing diagram items first to avoid duplicates."))addStockItems(entries,c.id);}}>Add contents</button>}<button onClick={()=>{setPhase("teardown");setPrintBox(c.id);setSection("sheets");}}>Sheet</button><button onClick={()=>setEditingBox({...c})}>Edit</button><button onClick={()=>{if(confirm("Remove this event container? Assigned quantities will become unassigned."))change({...logistics,containers:logistics.containers.filter(x=>x.id!==c.id),allocations:Object.fromEntries(Object.entries(logistics.allocations).map(([id,a])=>[id,{...a,parts:a.parts.map(p=>p.containerId===c.id?{...p,containerId:""}:p)}]))});}}>Remove</button></div></article>;})}</div>}
      {stockLoaded&&stock.items.length>0&&<div className="log-form"><h2>Add standalone equipment from Stockroom</h2><div className="log-fields"><label>Stock item<select value={stockPicker} onChange={e=>setStockPicker(e.target.value)}><option value="">Select equipment</option>{stock.items.map(i=><option key={i.id} value={i.id}>{i.name} {i.length} · {i.quantity} owned · {i.location}</option>)}</select></label><label>Quantity<input type="number" min={1} max={100000} value={stockQty} onChange={e=>setStockQty(Number(e.target.value))}/></label></div><button disabled={!stockPicker||!Number.isInteger(stockQty)||stockQty<1} className="log-primary" onClick={()=>{const i=stock.items.find(x=>x.id===stockPicker);if(i){addStock(i,stockQty,logistics.containers.find(c=>c.caseId&&c.caseId===i.caseId)?.id);setStockPicker("");}}}>Add to manifest</button></div>}
    </>}
    {section==="allocations"&&<>
      <div className="log-toolbar"><input type="search" aria-label="Search manifest equipment" placeholder="Search manifest by item, source or area" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {stockLoaded&&<><div className="log-box"><h3>Stock allocation</h3>{[...usage.entries()].filter(([id,n])=>n>(stock.items.find(i=>i.id===id)?.quantity??0)).map(([id,n])=><div className="log-warning" key={id}>{stock.items.find(i=>i.id===id)?.name??"Removed stock item"}: {n} allocated / {stock.items.find(i=>i.id===id)?.quantity??0} owned</div>)}{![...usage.entries()].some(([id,n])=>n>(stock.items.find(i=>i.id===id)?.quantity??0))&&<p className="log-muted">No shortages in explicitly linked Stockroom allocations.</p>}{stockShortages(active,logistics,stock,data.sources).filter(r=>r.quantity>r.available).map((r,i)=><div key={i} className="log-warning">{r.owner} · {r.row.name} {r.row.length}: {r.quantity} unlinked required, {r.available} matching stock available — {r.quantity-r.available} short or not cataloged</div>)}<p className="log-muted">Matching requirements use exact item name, category, length and owner. Unassigned / borrowed / venue items are not counted as owned-stock shortages.</p></div></>}
      <div className="log-toolbar"><label className="log-check-label"><input type="checkbox" checked={filtered.length>0&&filtered.every(r=>selected.has(r.id))} onChange={e=>setSelected(e.target.checked?new Set(filtered.map(r=>r.id)):new Set())}/> Select visible</label><span>{filtered.filter(r=>selected.has(r.id)).length} selected</span><select aria-label="Bulk container" value={bulkContainer} onChange={e=>setBulkContainer(e.target.value)}><option value="">Select container</option>{logistics.containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><button disabled={!bulkContainer||!filtered.some(r=>selected.has(r.id))} onClick={bulkAssign}>Assign unallocated to box</button></div>
      <div className="log-list">{filtered.map(r=>{
        const allocations=rowAllocations(r,logistics),count=allocations.reduce((n,p)=>n+p.quantity,0),stockMatches=matchingStock(r,stock);return <div className="log-row" key={r.id} style={{display:"block"}}><div style={{display:"flex",gap:12,justifyContent:"space-between",alignItems:"center"}}><div><label className="log-check-label"><input type="checkbox" aria-label={"Select "+r.name} checked={selected.has(r.id)} onChange={e=>setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(r.id);else next.delete(r.id);return next;})}/><strong>{r.name}{r.length?" · "+r.length:""} × {r.quantity}</strong></label><small>{[source(r.sourceId),r.location,r.detail].filter(Boolean).join(" · ")}</small><small>{allocations.map(p=>p.quantity+" × "+(logistics.containers.find(c=>c.id===p.containerId)?.name??"Unassigned box")+(p.storage?" · "+p.storage:"")).join("; ")||"No packing allocation"}{count<r.quantity?" · "+(r.quantity-count)+" unallocated":""}</small>{stockLoaded&&stockMatches.length>0&&<small>Matching stock: {stockMatches.reduce((n,i)=>n+i.quantity,0)} owned across {stockMatches.length} storage {stockMatches.length===1?"entry":"entries"} (before allocation)</small>}</div><button onClick={()=>rowId===r.id?setRowId(""):beginRow(r)}>{rowId===r.id?"Cancel":"Assign"}</button></div>
        {rowId===r.id&&<div className="log-form" style={{marginTop:10}}><h3>Split quantity between containers / stock</h3>{parts.map(p=><div className="log-part" key={p.id}><div className="log-fields"><label>Quantity<input type="number" min={1} max={r.quantity} step={1} value={p.quantity} onChange={e=>setPart(p.id,{quantity:Number(e.target.value)})}/></label><label>Container<select value={p.containerId} onChange={e=>setPart(p.id,{containerId:e.target.value})}><option value="">Unassigned</option>{logistics.containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Stockroom item<select value={p.stockId} onChange={e=>{const i=stock.items.find(x=>x.id===e.target.value);setPart(p.id,{stockId:e.target.value,storage:i?(i.location||stock.cases.find(c=>c.id===i.caseId)?.location||""):p.storage,stockOwner:i?.owner??"",...(i?.caseId&&!p.containerId?{containerId:logistics.containers.find(c=>c.caseId===i.caseId)?.id??""}:{})});}}><option value="">Not linked</option>{p.stockId&&!stock.items.some(i=>i.id===p.stockId)&&<option value={p.stockId}>Previously linked</option>}{[...stockMatches,...stock.items.filter(i=>!stockMatches.some(m=>m.id===i.id))].map(i=><option value={i.id} key={i.id}>{i.name} {i.length} · {i.location||"No location"} · {i.quantity} owned</option>)}</select></label><label>Return storage<input value={p.storage} onChange={e=>setPart(p.id,{storage:e.target.value})} placeholder="Closet / bin"/></label></div><button onClick={()=>setParts(old=>old.filter(x=>x.id!==p.id))}>Remove allocation</button></div>)}<div className="log-actions"><button disabled={parts.reduce((n,p)=>n+p.quantity,0)>=r.quantity} onClick={()=>setParts(old=>[...old,{id:logisticsId(),quantity:Math.max(1,r.quantity-old.reduce((n,p)=>n+p.quantity,0)),containerId:"",stockId:"",storage:""}])}>+ Allocation</button><button className="log-primary" onClick={saveParts}>Save allocation</button></div>{editError&&<p className="log-error">{editError}</p>}</div>}
        </div>;
      })}</div>
    </>}
    {section==="sheets"&&<>
      <div className="log-fields"><label>Phase<select value={phase} onChange={e=>{setPhase(e.target.value as PrintStage);setPrintBox("all");}}><option value="teardown">Teardown (remaining unpacked only)</option><option value="packing">Packing (remaining)</option><option value="return">Return (remaining)</option></select></label><label>Owner / source<select value={printSource} onChange={e=>{setPrintSource(e.target.value);setPrintBox("all");}}><option value="all">All sources</option><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Event area<select value={printArea} onChange={e=>{setPrintArea(e.target.value);setPrintBox("all");}}><option value="all">All areas</option>{[...new Set(active.map(r=>r.location))].map(x=><option value={x} key={x}>{x||"No area"}</option>)}</select></label><label>Container<select value={printBox} onChange={e=>setPrintBox(e.target.value)}><option value="all">All containers</option>{sheets.map(g=><option key={g.key} value={g.key}>{g.name}</option>)}</select></label></div>
      <div className="log-actions"><button className="log-primary" disabled={!selectedSheets.length} onClick={()=>printSheets(selectedSheets,title,phase)}>Print / Save PDF</button><span className="log-muted">One section per box; unassigned and ambiguous quantities are separate.</span></div>
      {selectedSheets.length===0?<div className="log-empty">{phase==="teardown"?"No remaining unpacked items match these filters.":"No remaining items match these filters."}</div>:<div className="log-box-list">{selectedSheets.map(g=><section className="log-box" key={g.key}><h3>{g.name}</h3><small>{g.destination?"Return to: "+g.destination:""} {g.notes}</small><div className="log-sheet-wrap"><table className="log-sheet-lines"><thead><tr><th>Item</th><th>Source / storage</th><th>Qty</th></tr></thead><tbody>{g.lines.map((l,i)=><tr key={l.rowId+":"+i}><td>{l.name} {l.length}<small>{l.detail}</small>{l.notes&&<small>{l.notes}</small>}</td><td>{l.source}<small>{l.storage}</small></td><td>{l.quantity}</td></tr>)}</tbody></table></div></section>)}</div>}
    </>}
  </section>;
}
