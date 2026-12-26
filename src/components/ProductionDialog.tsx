import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSchematicStore, cableNamingOptions } from "../store";
import { cableScheduleEditPatches } from "../cableScheduleEdit";
import { bulkConnectionPatchTargets } from "../connectionMenu";
import { appliesToStage, groupChecklistRows, setGroupProgress, stageQuantity, stageProgress, CATEGORIES, productionCsv, productionRows, SOURCE_TYPES, STAGES, updateAssignment, type ManualProductionItem, type ProductionCategory, type ProductionRow, type ProductionStage, type SourceType } from "../production";
import "./ProductionDialog.css";

const STAGE_LABELS = {packing:"Packing",setup:"Setup / unpacking",teardown:"Teardown",return:"Return"};
type Tab = "inventory" | "checklist" | "sources";
const blankManual = (): ManualProductionItem => ({id: "",name:"",category:"Accessory",quantity:1,length:"",location:"",notes:""});
const newId = () => typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

export default function ProductionDialog({onClose,initialTab = "inventory"}:{onClose:()=>void;initialTab?:Tab}) {
  const nodes = useSchematicStore(s=>s.nodes);
  const edges = useSchematicStore(s=>s.edges);
  const pages = useSchematicStore(s=>s.pages);
  const roomDistances = useSchematicStore(s=>s.roomDistances);
  const distanceSettings = useSchematicStore(s=>s.distanceSettings);
  const bundles = useSchematicStore(s=>s.bundles);
  const data = useSchematicStore(s=>s.production);
  const title = useSchematicStore(s=>s.schematicName);
  const setProduction = useSchematicStore(s=>s.setProduction);
  const [tab,setTab] = useState<Tab>(initialTab);
  const [stage,setStage] = useState<ProductionStage>("packing");
  const [search,setSearch] = useState("");
  const [sourceFilter,setSourceFilter] = useState("all");
  const [category,setCategory] = useState("all");
  const [group,setGroup] = useState<"category"|"source"|"location">("category");
  const [hideDone,setHideDone] = useState(false);
  const [manual,setManual] = useState<ManualProductionItem|null>(null);
  const [sourceName,setSourceName] = useState("");
  const [sourceType,setSourceType] = useState<SourceType>("other");
  const [editingSource,setEditingSource] = useState<string|null>(null);
  const [selected,setSelected] = useState<Set<string>>(new Set());
  const [bulkSource,setBulkSource] = useState("");
  const rows = useMemo(()=>productionRows({nodes,edges,pages,roomDistances,distanceSettings,bundles},data,cableNamingOptions(useSchematicStore.getState())),[nodes,edges,pages,roomDistances,distanceSettings,bundles,data]);
  const sourceLabel = (id:string) => data.sources.find(s=>s.id===id)?.name ?? "Unassigned";
  const update = (row:ProductionRow, patch: Parameters<typeof updateAssignment>[2]) => setProduction(updateAssignment(useSchematicStore.getState().production,row,patch));
  const active = rows.filter(r=>!r.excluded);
  const stageRows = active.filter(r=>appliesToStage(r,data,stage));
  const relevant = tab === "checklist" ? stageRows : rows;
  const filtered = relevant.filter(r => (!search || [r.name,r.detail,r.location,r.notes,sourceLabel(r.sourceId),r.length].join(" ").toLowerCase().includes(search.toLowerCase())) && (sourceFilter==="all" || r.sourceId===sourceFilter) && (category==="all" || r.category===category));
  const displayRows = filtered;
  const total = filtered.reduce((n,r)=>n+stageQuantity(r,stage),0);
  const done = filtered.reduce((n,r)=>n+stageProgress(r,stage),0);
  const grouped = new Map<string,ProductionRow[]>();
  for(const r of displayRows) {
    const key = group==="source" ? sourceLabel(r.sourceId) : group==="location" ? (r.location || "No location") : r.category;
    grouped.set(key,[...(grouped.get(key)??[]),r]);
  }
  const selectedRows = displayRows.filter(r=>selected.has(r.id));
  const setCount=(rs:ProductionRow[],n:number)=>setProduction(setGroupProgress(useSchematicStore.getState().production,rs,stage,n));
  const download=()=>{
    const blob = new Blob(["\ufeff"+productionCsv(rows,data)],{type:"text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a=document.createElement("a"); a.href=url;a.download=title+" - Production inventory.csv"; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const editLength=(r:ProductionRow,value:string)=>{
    if (!r.cable || value.trim()===r.length) return;
    const s=useSchematicStore.getState();
    s.batchPatchEdgeData(bulkConnectionPatchTargets(s.nodes,s.edges,cableScheduleEditPatches(s.edges,[{row:r.cable,columnId:"cableLength",value}])));
  };
  const saveManual=(e:FormEvent)=>{
    e.preventDefault();if(!manual || !manual.name.trim() || manual.quantity<1 || !Number.isInteger(manual.quantity)) return;
    const item={...manual,id:manual.id || newId(),name:manual.name.trim()};
    setProduction({...data,manualItems:[...data.manualItems.filter(m=>m.id!==item.id),item]});setManual(null);
  };
  const deleteManual=(r:ProductionRow)=>{
    if(!window.confirm("Remove this manual item?")) return;
    const { [r.id]: _removed, ...assignments }=data.assignments;
    setProduction({...data,assignments,manualItems:data.manualItems.filter(m=>"manual:"+m.id!==r.id)});
  };
  const saveSource=(e:FormEvent)=>{
    e.preventDefault();const name=sourceName.trim();if(!name)return;
    if(data.sources.some(s=>s.name.toLowerCase()===name.toLowerCase()&&s.id!==editingSource)){window.alert("A source with that name already exists.");return;}
    const id=editingSource || newId();
    // Changing source type can alter checklist eligibility. Reset that source's completed counts.
    const old=data.sources.find(s=>s.id===id);
    const assignments=old && old.type!==sourceType ? Object.fromEntries(Object.entries(data.assignments).map(([k,a])=>[k,a.sourceId===id?{...a,counts:{}}:a])) : data.assignments;
    setProduction({...data,assignments,sources:editingSource?data.sources.map(s=>s.id===id?{id,name,type:sourceType}:s):[...data.sources,{id,name,type:sourceType}]});setSourceName("");setEditingSource(null);
  };
  const switchTab=(t:Tab)=>{setTab(t);setSelected(new Set());setManual(null);};
  useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopImmediatePropagation();onClose();}};window.addEventListener("keydown",handler,true);return()=>window.removeEventListener("keydown",handler,true);},[onClose]);
  const sourceSelect=(r:ProductionRow)=><select aria-label={"Source for "+r.name} value={r.sourceId} onChange={e=>update(r,{sourceId:e.target.value})}><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>;
  return createPortal(
    <div className="prod-overlay" role="dialog" aria-modal="true" aria-label="Production workspace" onKeyDown={e=>{if(!(e.ctrlKey||e.metaKey))e.stopPropagation();}}>
      <div className="prod-shell">
        <header className="prod-header">
          <div><div className="prod-eyebrow">PRODUCTION</div><h1>{title}</h1></div>
          <div className="prod-head-actions"><button onClick={download}>Export CSV</button><button onClick={onClose} aria-label="Close production workspace">Close</button></div>
        </header>
        <nav className="prod-tabs" aria-label="Production workspace">
          {(["inventory","checklist","sources"] as const).map(t=><button key={t} onClick={()=>switchTab(t)} aria-pressed={tab===t}>{t==="inventory"?"Inventory":t==="checklist"?"Checklists":"Sources"}</button>)}
        </nav>
        <main className="prod-main">
        {tab==="sources"?<>
          <h2>Equipment sources</h2><p className="prod-muted">Manage the companies, people and venues providing equipment for this project.</p>
          <form className="prod-source-form" onSubmit={saveSource}><label>Name<input required value={sourceName} onChange={e=>setSourceName(e.target.value)} placeholder="e.g. Uplink"/></label><label>Type<select value={sourceType} onChange={e=>setSourceType(e.target.value as SourceType)}>{SOURCE_TYPES.map(t=><option key={t}>{t}</option>)}</select></label><button className="prod-primary" type="submit">{editingSource?"Save changes":"Add source"}</button>{editingSource&&<button type="button" onClick={()=>{setEditingSource(null);setSourceName("");}}>Cancel</button>}</form>
          <div className="prod-source-list">{data.sources.map(s=><div className="prod-source-row" key={s.id}><div><strong>{s.name}</strong><small>{s.type} · {rows.filter(r=>r.sourceId===s.id).reduce((n,r)=>n+r.quantity,0)} items</small></div><button onClick={()=>{setEditingSource(s.id);setSourceName(s.name);setSourceType(s.type);}}>Edit</button><button onClick={()=>{if(rows.some(r=>r.sourceId===s.id)){window.alert("Reassign the equipment first.");return;}if(window.confirm("Delete "+s.name+"?"))setProduction({...data,sources:data.sources.filter(x=>x.id!==s.id)});}}>Remove</button></div>)}</div>
        </>:<>
          {tab==="inventory"?<div className="prod-metrics"><div><span>Required items</span><strong>{active.reduce((n,r)=>n+r.quantity,0)}</strong></div><div><span>Unassigned</span><strong>{active.filter(r=>!r.sourceId).reduce((n,r)=>n+r.quantity,0)}</strong></div><div><span>Manual items</span><strong>{data.manualItems.reduce((n,r)=>n+r.quantity,0)}</strong></div></div>:
          <div className="prod-progress"><div className="prod-stage-tabs">{STAGES.map(s=><button key={s} aria-pressed={s===stage} onClick={()=>setStage(s)}>{STAGE_LABELS[s]}</button>)}</div><div className="prod-progress-text"><strong>{done} / {total} items</strong><span>{total?Math.round(done/total*100):0}%</span></div><progress max={total||1} value={done}/>{stage==="teardown"&&<p className="prod-muted">Only quantities marked unpacked in Setup / unpacking are included. Items left packed remain on the Return checklist.</p>}</div>}
          <div className="prod-toolbar">
            <input aria-label="Search items" type="search" placeholder="Search equipment, cables, rooms…" value={search} onChange={e=>setSearch(e.target.value)}/>
            <select aria-label="Filter by source" value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}><option value="all">All sources</option><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All categories</option>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select>
            <select aria-label="Group by" value={group} onChange={e=>setGroup(e.target.value as typeof group)}><option value="category">Group by category</option><option value="source">Group by source</option><option value="location">Group by location</option></select>
            {tab==="inventory"?<button className="prod-primary" onClick={()=>setManual(blankManual())}>+ Add item</button>:<label className="prod-check-label"><input type="checkbox" checked={hideDone} onChange={e=>setHideDone(e.target.checked)}/> Hide completed</label>}
          </div>
          {tab==="inventory"&&<div className="prod-bulk"><label className="prod-check-label"><input type="checkbox" checked={displayRows.length>0 && displayRows.every(r=>selected.has(r.id))} onChange={e=>setSelected(e.target.checked?new Set(displayRows.map(r=>r.id)):new Set())}/> Select visible</label>{selectedRows.length>0&&<><span>{selectedRows.length} selected</span><select aria-label="Bulk source" value={bulkSource} onChange={e=>setBulkSource(e.target.value)}><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><button onClick={()=>{let next=data;for(const r of selectedRows)next=updateAssignment(next,r,{sourceId:bulkSource});setProduction(next);setSelected(new Set());}}>Assign source</button></>}</div>}
          {manual&&<form onSubmit={saveManual} className="prod-manual"><h2>{manual.id?"Edit manual item":"Add standalone item"}</h2><div className="prod-form-grid"><label>Item<input required value={manual.name} onChange={e=>setManual({...manual,name:e.target.value})}/></label><label>Category<select value={manual.category} onChange={e=>setManual({...manual,category:e.target.value as ProductionCategory})}>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label><label>Quantity<input required type="number" min="1" max="100000" step="1" value={manual.quantity} onChange={e=>setManual({...manual,quantity:Number(e.target.value)})}/></label><label>Length (optional)<input value={manual.length} placeholder="10 m" onChange={e=>setManual({...manual,length:e.target.value})}/></label><label>Location<input value={manual.location} onChange={e=>setManual({...manual,location:e.target.value})}/></label><label>Notes<input value={manual.notes} onChange={e=>setManual({...manual,notes:e.target.value})}/></label></div><div className="prod-head-actions"><button className="prod-primary" type="submit">Save item</button><button type="button" onClick={()=>setManual(null)}>Cancel</button></div></form>}
          {displayRows.length===0&&<div className="prod-empty">{rows.length===0?"Add equipment to the schematic or add a standalone item.":tab==="checklist"&&stage==="teardown"&&stageRows.length===0?"Nothing to tear down yet. Mark items as unpacked in Setup / unpacking.":"No matching items."}</div>}
          {[...grouped].sort(([a],[b])=>a.localeCompare(b)).map(([key,rs])=><section className="prod-group" key={key}><h2>{key}<span>{rs.reduce((n,r)=>n+(tab==="checklist"?stageQuantity(r,stage):r.quantity),0)} items</span></h2>
          {tab==="inventory"&&<div className="prod-column-labels"><span>Item / connection</span><span>Qty</span><span>Length</span><span>Provided by</span><span>Actions</span></div>}
          {tab==="inventory"?rs.map(r=><div key={r.id} className={"prod-row"+(r.excluded?" prod-excluded":"")}><div className="prod-item"><input aria-label={"Select "+r.name} type="checkbox" checked={selected.has(r.id)} onChange={e=>setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(r.id);else next.delete(r.id);return next;})}/><div><strong>{r.name}</strong><small>{[r.detail,r.location,r.notes].filter(Boolean).join(" · ")}</small>{r.excluded&&<small>Excluded from checklists</small>}</div></div><div className="prod-qty">{r.quantity}</div><div className="prod-length">{r.cable?<input key={r.length} aria-label={"Cable length for "+r.name+" "+r.cable.cableId} defaultValue={r.length} placeholder={r.estimatedLength?"Est. "+r.estimatedLength:"Not set"} onBlur={e=>editLength(r,e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>:r.length||"—"}</div><div className="prod-source">{sourceSelect(r)}</div><div className="prod-row-actions">{r.manual&&<><button onClick={()=>setManual({...data.manualItems.find(m=>"manual:"+m.id===r.id)!})}>Edit</button><button onClick={()=>deleteManual(r)}>Remove</button></>}<button onClick={()=>update(r,{excluded:!r.excluded})}>{r.excluded?"Include":"Exclude"}</button></div></div>):groupChecklistRows(rs,stage).filter(items=>!hideDone || items.some(r=>stageProgress(r,stage)<stageQuantity(r,stage))).map(items=>{
            const r=items[0], n=items.reduce((v,x)=>v+stageQuantity(x,stage),0), current=items.reduce((v,x)=>v+stageProgress(x,stage),0);
            return <div key={r.id} className={"prod-check-row"+(current===n?" prod-done":"")}><button className="prod-check-toggle" aria-label={(current===n?"Uncheck ":"Complete ")+r.name} aria-pressed={current===n} onClick={()=>setCount(items,current===n?0:n)}>{current===n?"✓":""}</button><div className="prod-check-info"><strong>{r.name}{r.length?" · "+r.length:""}</strong><small>{[sourceLabel(r.sourceId),items.length===1?r.location:"",items.length===1?r.detail:items.length+" diagram / manual entries"].filter(Boolean).join(" · ")}</small></div><div className="prod-stepper"><button aria-label={"Decrease "+r.name} disabled={current===0} onClick={()=>setCount(items,current-1)}>−</button><span>{current}/{n}</span><button aria-label={"Increase "+r.name} disabled={current===n} onClick={()=>setCount(items,current+1)}>+</button></div></div>;
          })}
          </section>)}
          <p className="prod-muted prod-footnote">Changes are saved to this schematic. Use File → Save or Save As to move the project to another device. Exclude logical signal paths that don't require a separate physical cable.</p>
        </>}
        </main>
      </div>
    </div>,document.body);
}
