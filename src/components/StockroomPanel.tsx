import { useEffect, useState, type FormEvent } from "react";
import { CATEGORIES, type ProductionCategory } from "../productionData";
import { logisticsId, stockOwnerOptions, emptyStockroom, lengthMm, type StockOwner, type StockItem, type StockCase } from "../logisticsData";
import { loadStockroom, saveStockroom, type StockroomRecord } from "../stockroomApi";
import { getBundledTemplates, fetchTemplates } from "../templateApi";
import { useSchematicStore } from "../store";
import { builtinConnectors, connectorCable } from "../typeRegistry";
import "./Logistics.css";

const newItem=():StockItem=>({id:logisticsId(),name:"",category:"Equipment",quantity:1,length:"",owner:"Company",location:"",caseId:"",notes:""});
const newCase=():StockCase=>({id:logisticsId(),name:"",location:"",notes:""});
export default function StockroomPanel(){
  const [templates,setTemplates]=useState(getBundledTemplates);
  const customTemplates=useSchematicStore(s=>s.customTemplates);
  const [templateQuery,setTemplateQuery]=useState("");
  const projectSources=useSchematicStore(s=>s.production.sources);
  const [addingOwner,setAddingOwner]=useState(false);
  const [newOwnerName,setNewOwnerName]=useState("");
  const [newOwnerType,setNewOwnerType]=useState<StockOwner["type"]>("company");
  const [pendingOwner,setPendingOwner]=useState<StockOwner|null>(null);
  const startItem=(next:StockItem)=>{setItem(next);setTemplateQuery("");setAddingOwner(false);setNewOwnerName("");setPendingOwner(null);};
  useEffect(()=>{fetchTemplates().then(setTemplates).catch(()=>{});},[]);
  const cableKinds=[...new Set(builtinConnectors().flatMap(c=>{const label=connectorCable(c);return label?[label,label+" M-M",label+" F-F"]:[];}))].sort();
  const [record,setRecord]=useState<StockroomRecord|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [query,setQuery]=useState("");
  const [mode,setMode]=useState<"items"|"cases">("items");
  const [item,setItem]=useState<StockItem|null>(null);
  const [box,setBox]=useState<StockCase|null>(null);
  const refresh=async()=>{setBusy(true);setError("");try{setRecord(await loadStockroom());}catch(e){setError(String((e as Error).message));}finally{setBusy(false);}};
  useEffect(()=>{void refresh();},[]);
  const save=async(document:StockroomRecord["document"])=>{if(!record||busy)return false;setBusy(true);setError("");try{setRecord(await saveStockroom(record.revision,document));return true;}catch(e){setError((e as Error).message);return false;}finally{setBusy(false);}};
  const saveItem=async(e:FormEvent)=>{e.preventDefault();if(!item||!record||!item.name.trim()||!Number.isInteger(item.quantity)||item.quantity<0)return;const doc=record.document;const next={...item,name:item.name.trim(),owner:item.owner.trim(),location:item.location.trim()};const selected=stockOwnerOptions(doc,projectSources).find(o=>o.name.toLowerCase()===next.owner.toLowerCase());
    const owner=selected??(pendingOwner?.name===next.owner?pendingOwner:undefined);
    const owners=owner?[...(doc.owners??[]).filter(o=>o.name.toLowerCase()!==owner.name.toLowerCase()),owner]:doc.owners;
    if(await save({...doc,...(owners?{owners}:{}),items:[...doc.items.filter(i=>i.id!==item.id),next]})){setItem(null);setPendingOwner(null);}};
  const saveCase=async(e:FormEvent)=>{e.preventDefault();if(!box||!record||!box.name.trim())return;const doc=record.document;if(await save({...doc,cases:[...doc.cases.filter(c=>c.id!==box.id),{...box,name:box.name.trim()}]}))setBox(null);};
  const items=record?.document.items??[],cases=record?.document.cases??[];
  const ownerOptions=stockOwnerOptions(record?.document??emptyStockroom(),projectSources);
  if(pendingOwner&&!ownerOptions.some(o=>o.name.toLowerCase()===pendingOwner.name.toLowerCase()))ownerOptions.push(pendingOwner);
  const owners=[...new Set([...ownerOptions.map(o=>o.name),...(item?.owner?[item.owner]:[])])];
  const locations=[...new Set([...items.map(i=>i.location),...cases.map(c=>c.location)].filter(Boolean))].sort();
  return <section className="log-panel">
    <div className="log-heading"><div><h1>Stockroom</h1><p className="log-muted">Physical equipment, permanent storage locations, and reusable cases.</p></div><button disabled={busy} onClick={()=>void refresh()}>Refresh</button></div>
    {error&&<div className="log-error" role="alert">{error}</div>}
    {!record?<p className="log-muted">{busy?"Loading Stockroom…":"Stockroom unavailable. Retry when connected."}</p>:<>
    <div className="log-toolbar"><div className="log-toggle"><button aria-pressed={mode==="items"} onClick={()=>{setMode("items");setBox(null);}}>Equipment ({items.length})</button><button aria-pressed={mode==="cases"} onClick={()=>{setMode("cases");setItem(null);}}>Reusable cases ({cases.length})</button></div><input type="search" placeholder="Search Stockroom" aria-label="Search Stockroom" value={query} onChange={e=>setQuery(e.target.value)}/><button className="log-primary" disabled={busy} onClick={()=>mode==="items"?startItem(newItem()):setBox(newCase())}>+ {mode==="items"?"Add equipment":"Add case"}</button></div>
    {item&&<form onSubmit={saveItem} className="log-form"><h2>{items.some(i=>i.id===item.id)?"Edit equipment":"Add equipment"}</h2><div className="log-fields">
      <label>Category<select value={item.category} onChange={e=>{setItem({...item,category:e.target.value as ProductionCategory,template:undefined,cableKind:undefined});setTemplateQuery("");}}>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Item name<input required maxLength={250} value={item.name} onChange={e=>setItem({...item,name:e.target.value})}/></label>
      {["Equipment","Adapter","Cable","Power"].includes(item.category)&&<div className="stock-link-box">
        <strong>Link to schematic</strong>
        {["Cable","Power"].includes(item.category)?<>
          <label>Cable type<select aria-label="Schematic cable type" value={item.cableKind??""} onChange={e=>{const kind=e.target.value;setItem({...item,cableKind:kind||undefined,name:item.name||kind});}}><option value="">Choose cable type…</option>{[...new Set([...cableKinds,...(item.cableKind?[item.cableKind]:[])])].map(c=><option key={c}>{c}</option>)}</select></label>
          <small className={item.cableKind&&lengthMm(item.length)!==null?"log-ok":"log-muted"}>{item.cableKind&&lengthMm(item.length)!==null?"Linked type: "+item.cableKind+" · "+item.length:"Select the cable type and enter a length with units to match schematic connections."}</small>
        </>:<>
          <label>Search device library<input type="search" value={templateQuery} onChange={e=>setTemplateQuery(e.target.value)} placeholder="Manufacturer or model"/></label>
          <label>Device model<select aria-label="Choose library model" value={item.template?.id??""} onChange={e=>{const t=[...templates,...customTemplates].find(t=>t.id===e.target.value);if(t){setItem({...item,template:t,name:item.name||t.label,category:t.deviceType==="adapter"?"Adapter":"Equipment"});setTemplateQuery("");}else setItem({...item,template:undefined});}}><option value="">Custom equipment / no library model</option>{item.template?.id&&<option value={item.template.id}>{item.template.label} (linked)</option>}{[...templates,...customTemplates].filter(t=>t.id&&t.id!==item.template?.id&&[t.label,t.manufacturer,t.modelNumber].join(" ").toLowerCase().includes(templateQuery.trim().toLowerCase())).slice(0,60).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
          <small className={item.template?"log-ok":"log-muted"}>{item.template?"Linked model: "+item.template.label:"Choose a library model for automatic matching, or keep it as custom equipment."}</small>
        </>}
      </div>}
      <label>Quantity owned<input required type="number" min={0} max={100000} step={1} value={item.quantity} onChange={e=>setItem({...item,quantity:Number(e.target.value)})}/></label><label>Length / specification<input maxLength={80} placeholder="e.g. 5 m" value={item.length} onChange={e=>setItem({...item,length:e.target.value})}/></label>
      <label>Owner<select aria-label="Owner" value={item.owner} onChange={e=>{if(e.target.value==="__new_owner__"){setAddingOwner(true);setNewOwnerName("");return;}setAddingOwner(false);setItem({...item,owner:e.target.value});}}><option value="">Choose owner…</option>{owners.map(o=><option value={o} key={o}>{o}</option>)}<option value="__new_owner__">+ Add an owner…</option></select></label>
      {addingOwner&&<div className="stock-link-box"><label>New owner name<input value={newOwnerName} maxLength={250} onChange={e=>setNewOwnerName(e.target.value)} placeholder="e.g. Uplink Prod"/></label><label>Owner type<select value={newOwnerType} onChange={e=>setNewOwnerType(e.target.value as StockOwner["type"])}><option value="company">Company</option><option value="personal">Personal</option></select></label><div className="log-actions"><button type="button" className="log-primary" disabled={!newOwnerName.trim()} onClick={()=>{const name=newOwnerName.trim();const existing=ownerOptions.find(o=>o.name.toLowerCase()===name.toLowerCase());const owner=existing??{name,type:newOwnerType};setPendingOwner(owner);setItem({...item,owner:owner.name});setAddingOwner(false);}}>Use owner</button><button type="button" onClick={()=>setAddingOwner(false)}>Cancel</button></div></div>}<label>Storage location<input list="stock-locations" maxLength={250} placeholder="Closet A / Bin 03" value={item.location} onChange={e=>setItem({...item,location:e.target.value})}/></label>
      <label>Default case (optional)<select value={item.caseId} onChange={e=>setItem({...item,caseId:e.target.value})}><option value="">None</option>{cases.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Notes<input maxLength={1000} value={item.notes} onChange={e=>setItem({...item,notes:e.target.value})}/></label>
      </div><datalist id="stock-locations">{locations.map(x=><option key={x} value={x}/>)}</datalist><div className="log-actions"><button className="log-primary" type="submit" disabled={busy||!item.name.trim()||addingOwner}>Save equipment</button><button type="button" onClick={()=>setItem(null)}>Cancel</button></div></form>}
    {box&&<form onSubmit={saveCase} className="log-form"><h2>{cases.some(c=>c.id===box.id)?"Edit case":"Add reusable case"}</h2><div className="log-fields"><label>Case label<input required maxLength={250} placeholder="BOX 03 — Video cables" value={box.name} onChange={e=>setBox({...box,name:e.target.value})}/></label><label>Permanent storage<input list="case-locations" maxLength={250} value={box.location} onChange={e=>setBox({...box,location:e.target.value})}/></label><label>Notes<input maxLength={1000} value={box.notes} onChange={e=>setBox({...box,notes:e.target.value})}/></label></div><datalist id="case-locations">{locations.map(x=><option key={x} value={x}/>)}</datalist><div className="log-actions"><button className="log-primary" disabled={busy||!box.name.trim()}>Save case</button><button type="button" onClick={()=>setBox(null)}>Cancel</button></div></form>}
    {mode==="items"?<div className="log-list">{items.filter(i=>[i.name,i.category,i.length,i.owner,i.location,cases.find(c=>c.id===i.caseId)?.name].join(" ").toLowerCase().includes(query.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)).map(i=><article key={i.id} className="log-row"><div><strong>{i.name}{i.length?" · "+i.length:""}</strong><small>{[i.category,i.owner,i.location||"No storage location",cases.find(c=>c.id===i.caseId)?.name,i.notes].filter(Boolean).join(" · ")}</small>{["Equipment","Adapter","Cable","Power"].includes(i.category)&&<small className={i.template?.id||(i.cableKind&&lengthMm(i.length)!==null)?"log-ok":"log-muted"}>{i.template?.id?"Schematic: "+i.template.label:i.cableKind&&lengthMm(i.length)!==null?"Schematic: "+i.cableKind+" · "+i.length:"Not linked to schematic"}</small>}</div><span className="log-qty">{i.quantity} owned</span><div className="log-actions"><button onClick={()=>startItem({...i})}>Edit</button><button disabled={busy} onClick={()=>{if(confirm("Remove this equipment from the Stockroom? Existing project allocations are retained."))void save({...record.document,items:items.filter(x=>x.id!==i.id)});}}>Remove</button></div></article>)}{!items.length&&<div className="log-empty">Add your first piece of equipment or bulk cable stock.</div>}</div>:<div className="log-list">{cases.filter(c=>[c.name,c.location,c.notes].join(" ").toLowerCase().includes(query.toLowerCase())).map(c=><article key={c.id} className="log-row"><div><strong>{c.name}</strong><small>{[c.location,c.notes].filter(Boolean).join(" · ")}</small><small>{items.filter(i=>i.caseId===c.id).map(i=>i.quantity+" × "+i.name+(i.length?" "+i.length:"")).join("; ")||"No predefined contents. Assign equipment to this case."}</small></div><div className="log-actions"><button onClick={()=>setBox({...c})}>Edit</button><button disabled={busy} onClick={()=>{if(confirm("Remove this reusable case? Existing project containers are retained."))void save({...record.document,cases:cases.filter(x=>x.id!==c.id),items:items.map(i=>i.caseId===c.id?{...i,caseId:""}:i)});}}>Remove</button></div></article>)}{!cases.length&&<div className="log-empty">Create reusable boxes, cases or bags.</div>}</div>}
    <small className="log-muted">Stockroom revision {record.revision} · global across all projects. Quantities are owned stock, not live reservations.</small>
    </>}
  </section>;
}
