import SyncHeader from "./SyncHeader";
import WorkspaceDialog from "./WorkspaceDialog";
import CrewSharePanel from "./CrewSharePanel";
import {crewGroups,checklistAssetText,checklistContainers,checklistStorage,containerSummary,setLoggedChecklistProgress} from "../crewChecklist";
import ProjectDetailsPanel from "./ProjectDetailsPanel";
import SearchableLinkPicker from "./SearchableLinkPicker";
import DocumentsPanel from "./DocumentsPanel";
import PackingPanel from "./PackingPanel";
import { emptyLogistics, rowAllocations, matchingStock, stockUsage, type Stockroom } from "../logisticsData";
import SharedProjectsPanel, {useProjectSync} from "./SharedProjectsPanel";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSchematicStore, cableNamingOptions } from "../store";
import { cableScheduleEditPatches } from "../cableScheduleEdit";
import { bulkConnectionPatchTargets } from "../connectionMenu";
import { checklistStages, summarizeChecklist, createIssueDraft, saveProductionIssue, setIssueResolved, issuesCsv, ISSUE_TYPES, type ProductionIssue, type ProductionIssueType, CATEGORIES, productionRows, SOURCE_TYPES, STAGES, updateAssignment, type ManualProductionItem, type ProductionCategory, type ProductionRow, type ProductionStage, type SourceType } from "../production";
import { loadStockroom } from "../stockroomApi";
import { reconcileStock, linkStock, setRowBox, changeRowSource } from "../stockroomPlanning";
import "./ProductionDialog.css";

const STAGE_LABELS = {packing:"Packing",setup:"Setup / unpacking",teardown:"Teardown",return:"Return"};
type Tab = "project" | "inventory" | "checklist" | "packing" | "documents";
type ProjectSection = "details" | "sources" | "issues" | "sync";
// Existing editor menu shortcuts can still open their original section.
type InitialTab = Tab | "sources" | "issues" | "projects";
const TAB_LABELS:Record<Tab,string>={project:"Project",inventory:"Manifest",checklist:"Checklists",packing:"Packing plan",documents:"Documents"};
const initialProjectSection=(tab:InitialTab):ProjectSection=>tab==="sources"?"sources":tab==="issues"?"issues":tab==="projects"?"sync":"details";
const isProjectTab=(tab:InitialTab)=>["project","sources","issues","projects"].includes(tab);
function ProjectSettingsSection({title,summary,open,onToggle,children}:{id:ProjectSection;title:string;summary?:string;open:boolean;onToggle:()=>void;children:ReactNode}){
  return <section className="prod-project-section">
    <button type="button" className="prod-project-section-toggle" onClick={onToggle}><span>{title}{summary&&<small>{summary}</small>}</span><span aria-hidden="true" className="prod-project-chevron">›</span></button>
    {open&&<WorkspaceDialog title={title} onClose={onToggle} wide>{children}</WorkspaceDialog>}
  </section>;
}
type Grouping = "category" | "source" | "location" | "container";
const DEFAULT_GROUPING: Record<ProductionStage, Grouping> = {packing:"source",setup:"location",teardown:"container",return:"container"};
const blankManual = (): ManualProductionItem => ({id: "",name:"",category:"Accessory",quantity:1,length:"",location:"",notes:""});
const newId = () => typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

export default function ProductionDialog({onClose,initialTab = "inventory"}:{onClose:()=>void;initialTab?:InitialTab}) {
  const nodes = useSchematicStore(s=>s.nodes);
  const edges = useSchematicStore(s=>s.edges);
  const pages = useSchematicStore(s=>s.pages);
  const roomDistances = useSchematicStore(s=>s.roomDistances);
  const distanceSettings = useSchematicStore(s=>s.distanceSettings);
  const bundles = useSchematicStore(s=>s.bundles);
  const data = useSchematicStore(s=>s.production);
  const title = useSchematicStore(s=>s.schematicName);
  const titleBlock = useSchematicStore(s=>s.titleBlock);
  const setProduction = useSchematicStore(s=>s.setProduction);
  const [tab,setTab] = useState<Tab>(()=>isProjectTab(initialTab)?"project":initialTab as Tab);
  const [expanded,setExpanded]=useState<Set<ProjectSection>>(()=>new Set(initialTab==="project"?[]:isProjectTab(initialTab)?[initialProjectSection(initialTab)]:[]));
  const mainRef=useRef<HTMLElement>(null);
  const sync=useProjectSync(tab==="project"&&expanded.has("sync"),()=>{setSearch("");setSourceFilter("all");setCategory("all");setSelected(new Set());setManual(null);setExpanded(new Set());setTab("checklist");});
  const [stage,setStage] = useState<ProductionStage>("packing");
  const [search,setSearch] = useState("");
  const [sourceFilter,setSourceFilter] = useState("all");
  const [category,setCategory] = useState("all");
  const [inventoryGroup,setInventoryGroup] = useState<Grouping>("category");
  const [stageGrouping,setStageGrouping] = useState<Record<ProductionStage,Grouping>>(DEFAULT_GROUPING);
  const group = tab==="checklist"?stageGrouping[stage]:inventoryGroup;
  const setGroup = (next:Grouping) => tab==="checklist"?setStageGrouping(old=>({...old,[stage]:next})):setInventoryGroup(next);
  const [hideDone,setHideDone] = useState(false);
  const [manual,setManual] = useState<ManualProductionItem|null>(null);
  const [sourceName,setSourceName] = useState("");
  const [sourceType,setSourceType] = useState<SourceType>("other");
  const [editingSource,setEditingSource] = useState<string|null>(null);
  const [selected,setSelected] = useState<Set<string>>(new Set());
  const [bulkSource,setBulkSource] = useState("");
  const [issueDraft,setIssueDraft] = useState<{issue:ProductionIssue;max:number}|null>(null);
  const [issueStatus,setIssueStatus] = useState<"open"|"resolved"|"all">("open");
  const [issuePhase,setIssuePhase] = useState<ProductionStage|"all">("all");
  const [issueRowFilter,setIssueRowFilter] = useState<{ids:string[];name:string}|null>(null);
  const rows = useMemo(()=>productionRows({nodes,edges,pages,roomDistances,distanceSettings,bundles},data,cableNamingOptions(useSchematicStore.getState())),[nodes,edges,pages,roomDistances,distanceSettings,bundles,data]);
  const [stock,setStock]=useState<Stockroom|null>(null);
  const [stockError,setStockError]=useState("");
  useEffect(()=>{let current=true;loadStockroom().then(r=>{if(current){setStock(r.document);setStockError("");}}).catch(e=>{if(current)setStockError(e.message);});return()=>{current=false;};},[tab]);
  useEffect(()=>{if(tab==="project"||!stock||useSchematicStore.getState().production!==data)return;const next=reconcileStock(data,rows,stock);if(next!==data)setProduction(next);},[tab,stock,data,rows,setProduction]);
  const usage=useMemo(()=>stockUsage(rows,data.logistics??emptyLogistics()),[rows,data]);
  const [manifestId,setManifestId]=useState<string|null>(null);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const manifestRow=rows.find(r=>r.id===manifestId);
  const sourceLabel = (id:string) => data.sources.find(s=>s.id===id)?.name ?? "Unassigned";
  const update = (row:ProductionRow, patch: Parameters<typeof updateAssignment>[2]) => setProduction(updateAssignment(useSchematicStore.getState().production,row,patch));
  const active = rows.filter(r=>!r.excluded);
  const stages = useMemo(()=>checklistStages(rows,data),[rows,data]);
  const summary = stages[stage];
  const openIssues = data.issues.filter(i=>!i.resolvedAt);
  const filteredIssues = data.issues.filter(i=>(issueStatus==="all"||(issueStatus==="resolved")===Boolean(i.resolvedAt))&&(issuePhase==="all"||i.stage===issuePhase)&&(!issueRowFilter||i.rowIds.some(id=>issueRowFilter.ids.includes(id)))).slice().reverse();
  const reportIssue=(items:ProductionRow[])=>setIssueDraft({issue:{...createIssueDraft(items,data,stage,newId(),new Date().toISOString()),reportedBy:"Organizer"},max:Math.min(100000,summarizeChecklist(items,stage).total)});
  const saveIssue=(e:FormEvent)=>{
    e.preventDefault();
    if(!issueDraft || !issueDraft.issue.note.trim() || !Number.isInteger(issueDraft.issue.quantity) || issueDraft.issue.quantity<1 || issueDraft.issue.quantity>issueDraft.max) return;
    const next=saveProductionIssue(useSchematicStore.getState().production,issueDraft.issue);
    setProduction(next);setIssueDraft(null);
  };
  const editIssue=(issue:ProductionIssue)=>setIssueDraft({issue:{...issue},max:Math.min(100000,Math.max(issue.quantity,summarizeChecklist(rows.filter(r=>issue.rowIds.includes(r.id)),issue.stage).total))});
  const resolveIssue=(issue:ProductionIssue)=>setProduction(setIssueResolved(useSchematicStore.getState().production,issue.id,issue.resolvedAt?null:new Date().toISOString()));
  const stageRows = summary.rows;
  const relevant = tab === "checklist" ? stageRows : rows;
  const filtered = relevant.filter(r => (!search || [r.name,tab==="checklist"?containerSummary(checklistContainers([r],data)):r.detail,r.location,r.notes,sourceLabel(r.sourceId),r.length,checklistAssetText([r],data)].join(" ").toLowerCase().includes(search.toLowerCase())) && (sourceFilter==="all" || r.sourceId===sourceFilter) && (category==="all" || r.category===category));
  const displayRows = filtered;
  const filteredSummary = summarizeChecklist(filtered,stage);
  const hasFilters = Boolean(search || sourceFilter!=="all" || category!=="all");
  const clearFilters = () => {setSearch("");setSourceFilter("all");setCategory("all");};
  const grouped = new Map<string,{label:string;rows:ProductionRow[]}>();
  for(const r of displayRows) {
    const label = group==="source" ? sourceLabel(r.sourceId) : group==="location" ? (r.location || "No location") : group==="container" ? containerSummary(checklistContainers([r],data)) : r.category;
    const key = group==="source" ? r.sourceId : label;
    const existing = grouped.get(key);
    if(existing) existing.rows.push(r); else grouped.set(key,{label,rows:[r]});
  }
  const groupEntries = [...grouped].map(([key,entry])=>({
    key,...entry,summary:summarizeChecklist(entry.rows,stage),
    checklist:tab==="checklist"?crewGroups(entry.rows,data,stage).filter(g=>!hideDone||summarizeChecklist(g,stage).remaining>0):[],
  })).filter(entry=>tab!=="checklist" || entry.checklist.length>0).sort((a,b)=>a.label.localeCompare(b.label));
  const selectedRows = displayRows.filter(r=>selected.has(r.id));
  const setCount=(rs:ProductionRow[],n:number)=>setProduction(setLoggedChecklistProgress(useSchematicStore.getState().production,rs,stage,n,"Organizer","admin",newId(),new Date().toISOString()));
  const downloadIssues=()=>{
    const blob = new Blob(["\ufeff"+issuesCsv(data)],{type:"text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a=document.createElement("a"); a.href=url;a.download=title+" - Production issues.csv"; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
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
    setManifestId(null);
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
  const switchTab=(t:Tab)=>{setTab(t);setSelected(new Set());setManual(null);setManifestId(null);setFiltersOpen(false);setExpanded(new Set());if(t==="project")setIssueRowFilter(null);};
  const openProjectSection=(section:ProjectSection)=>{
    switchTab("project");
    setExpanded(new Set([section]));
  };
  const toggleSection=(section:ProjectSection)=>setExpanded(old=>old.has(section)?new Set():new Set([section]));
  useEffect(()=>{if(mainRef.current)mainRef.current.scrollTop=0;},[tab]);
  useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(e.key==="Escape"){if(document.querySelector("dialog[open]"))return;e.stopImmediatePropagation();if(issueDraft)setIssueDraft(null);else onClose();}};window.addEventListener("keydown",handler,true);return()=>window.removeEventListener("keydown",handler,true);},[onClose,issueDraft]);
  const sourceSelect=(r:ProductionRow)=><select aria-label={"Source for "+r.name} value={r.sourceId} onChange={e=>setProduction(changeRowSource(data,r,e.target.value))}><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>;
  return createPortal(
    <div className="prod-overlay" role="dialog" aria-modal="true" aria-label="Production workspace" onKeyDown={e=>{if(!(e.ctrlKey||e.metaKey))e.stopPropagation();}}>
      <div className="prod-shell">
        <header className="prod-header">
          <div className="prod-header-title"><h1>{title}</h1><SyncHeader/></div>
          <div className="prod-head-actions"><button onClick={()=>{useSchematicStore.getState().saveToLocalStorage();location.assign("/");}}>Projects home</button><button onClick={onClose} aria-label="Close production workspace">Close</button></div>
        </header>
        <nav className="prod-tabs" aria-label="Production workspace">
          {(["project","inventory","checklist","packing","documents"] as const).map(t=><button key={t} onClick={()=>switchTab(t)} aria-pressed={tab===t}>{TAB_LABELS[t]}{t==="project"&&openIssues.length>0&&<span className="prod-issue-badge" aria-label={openIssues.length+" open issues"}>{openIssues.length}</span>}</button>)}
        </nav>
        <main className="prod-main" ref={mainRef}>
        {tab==="project"?<div className="prod-project-settings">
          <ProjectSettingsSection id="details" title="Project details" summary={[titleBlock.venue,titleBlock.date].filter(Boolean).join(" · ")||undefined} open={expanded.has("details")} onToggle={()=>toggleSection("details")}><ProjectDetailsPanel/></ProjectSettingsSection>
          <ProjectSettingsSection id="sources" title="Equipment sources" summary={data.sources.length+" sources"} open={expanded.has("sources")} onToggle={()=>toggleSection("sources")}>
          <form className="prod-source-form" onSubmit={saveSource}><label>Name<input required value={sourceName} onChange={e=>setSourceName(e.target.value)} placeholder="e.g. Uplink"/></label><label>Type<select value={sourceType} onChange={e=>setSourceType(e.target.value as SourceType)}>{SOURCE_TYPES.map(t=><option key={t}>{t}</option>)}</select></label><button className="prod-primary" type="submit">{editingSource?"Save changes":"Add source"}</button>{editingSource&&<button type="button" onClick={()=>{setEditingSource(null);setSourceName("");}}>Cancel</button>}</form>
          <div className="prod-source-list">{data.sources.map(s=><div className="prod-source-row" key={s.id}><div><strong>{s.name}</strong><small>{s.type} · {rows.filter(r=>r.sourceId===s.id).reduce((n,r)=>n+r.quantity,0)} items</small></div><button onClick={()=>{setEditingSource(s.id);setSourceName(s.name);setSourceType(s.type);}}>Edit</button><button onClick={()=>{if(rows.some(r=>r.sourceId===s.id)){window.alert("Reassign the equipment first.");return;}if(window.confirm("Delete "+s.name+"?"))setProduction({...data,sources:data.sources.filter(x=>x.id!==s.id)});}}>Remove</button></div>)}</div>
          </ProjectSettingsSection>
          <ProjectSettingsSection id="issues" title="Equipment issues" summary={openIssues.length+" open · "+(data.issues.length-openIssues.length)+" resolved"} open={expanded.has("issues")} onToggle={()=>toggleSection("issues")}>
          <div className="prod-project-actions"><button onClick={()=>switchTab("checklist")}>Open checklists</button><button onClick={downloadIssues}>Export CSV</button></div>
          <div className="prod-toolbar prod-issue-filters">
            <select aria-label="Filter by issue status" value={issueStatus} onChange={e=>setIssueStatus(e.target.value as typeof issueStatus)}><option value="open">Open issues</option><option value="resolved">Resolved issues</option><option value="all">All issues</option></select>
            <select aria-label="Filter by phase" value={issuePhase} onChange={e=>setIssuePhase(e.target.value as typeof issuePhase)}><option value="all">All phases</option>{STAGES.map(s=><option value={s} key={s}>{STAGE_LABELS[s]}</option>)}</select>
          </div>
          {issueRowFilter&&<div className="prod-filter-summary"><span>Item: {issueRowFilter.name}</span><button onClick={()=>setIssueRowFilter(null)}>Clear item filter</button></div>}
          {filteredIssues.length===0?<div className="prod-empty">{data.issues.length===0?"No reported issues.":issueStatus==="open"?"No open issues match this view.":"No issues match this view."}</div>:<div className="prod-issues-list">{filteredIssues.map(issue=><article key={issue.id} className="prod-issue-card">
            <div className="prod-issue-card-header"><strong>{issue.item}</strong><span className={"prod-issue-status "+(issue.resolvedAt?"prod-issue-resolved":"prod-issue-open")}>{issue.resolvedAt?"Resolved":issue.type}</span></div>
            <small>{[STAGE_LABELS[issue.stage],issue.source,issue.location,"Qty: "+issue.quantity,issue.reportedBy?"Reported by "+issue.reportedBy:""].filter(Boolean).join(" · ")}</small>
            <p>{issue.note}</p>
            {issue.resolvedAt&&<small>Resolved{issue.type?" · "+issue.type:""}</small>}
            <div className="prod-issue-card-actions"><button onClick={()=>editIssue(issue)}>Edit note</button><button className={issue.resolvedAt?"":"prod-primary"} onClick={()=>resolveIssue(issue)}>{issue.resolvedAt?"Reopen":"Resolve"}</button></div>
          </article>)}</div>}
          </ProjectSettingsSection>
          <ProjectSettingsSection id="sync" title="Synchronization" open={expanded.has("sync")} onToggle={()=>toggleSection("sync")}><SharedProjectsPanel sync={sync} title={title}/></ProjectSettingsSection>
        </div>:tab==="documents"?<DocumentsPanel rows={rows} data={data} title={title} titleBlock={titleBlock}/>:tab==="packing"?<PackingPanel rows={rows} data={data} onChange={setProduction} onDocuments={()=>switchTab("documents")}/>:<>
          {tab==="inventory"?<div className="prod-compact-metrics"><strong>{active.reduce((n,r)=>n+r.quantity,0)} items</strong><span>{active.filter(r=>!r.sourceId).reduce((n,r)=>n+r.quantity,0)} unassigned</span></div>:
          <div className="prod-progress">
            <nav className="prod-stage-tabs" aria-label="Checklist phase">{STAGES.map(s=>{
              const phase=stages[s];
              return <button key={s} aria-pressed={s===stage} onClick={()=>setStage(s)}><strong>{s==="setup"?"Setup":STAGE_LABELS[s]}</strong><span>{phase.total===0?(s==="teardown"?"Nothing unpacked":"Not required"):phase.done===phase.total?"✓ Complete":phase.done+" / "+phase.total}</span><span className="prod-stage-meter"><span style={{width:(phase.total?phase.done/phase.total*100:0)+"%"}}/></span></button>;
            })}</nav>
          </div>}
          {tab==="checklist"&&<CrewSharePanel projectId={sync.link?.id} project={title} stage={stage} data={data} onSync={()=>openProjectSection("sync")}/>}
          <div className={"prod-toolbar"+(tab==="checklist"?" prod-check-toolbar":"")}>
            <input aria-label="Search items" type="search" placeholder="Search items…" value={search} onChange={e=>setSearch(e.target.value)}/>
            <button onClick={()=>setFiltersOpen(true)}>Filters{sourceFilter!=="all"||category!=="all"?" •":""}</button>
            {filtersOpen&&<WorkspaceDialog title="Filters" onClose={()=>setFiltersOpen(false)}><div className="workspace-form">
            <label>Source<select aria-label="Filter by source" value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}><option value="all">All sources</option><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label>Category<select aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All categories</option>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label>
            <label>Group by<select aria-label="Group by" value={group} onChange={e=>setGroup(e.target.value as Grouping)}><option value="category">Group by category</option><option value="source">Group by source</option><option value="location">Group by room</option>{tab==="checklist"&&<option value="container">Group by box / case</option>}</select></label>
<div className="workspace-actions"><button onClick={()=>{clearFilters();setFiltersOpen(false);}}>Clear filters</button><button className="prod-primary" onClick={()=>setFiltersOpen(false)}>Done</button></div></div></WorkspaceDialog>}
            {tab==="inventory"?<button className="prod-primary" onClick={()=>setManual(blankManual())}>+ Add item</button>:<div className="prod-check-view" role="group" aria-label="Checklist view"><button aria-pressed={!hideDone} onClick={()=>setHideDone(false)}>All items</button><button aria-pressed={hideDone} onClick={()=>setHideDone(true)}>Remaining</button></div>}
          </div>
          {hasFilters&&<div className="prod-filter-summary"><span>{tab==="checklist"?filteredSummary.remaining+" remaining of "+filteredSummary.total+" matching items":filtered.reduce((n,r)=>n+r.quantity,0)+" matching items"}</span><button onClick={clearFilters}>Clear filters</button></div>}
          {tab==="inventory"&&stockError&&<p className="prod-muted">Stockroom unavailable.</p>}
          {tab==="inventory"&&<div className="prod-bulk"><label className="prod-check-label"><input type="checkbox" checked={displayRows.length>0 && displayRows.every(r=>selected.has(r.id))} onChange={e=>setSelected(e.target.checked?new Set(displayRows.map(r=>r.id)):new Set())}/> Select visible</label>{selectedRows.length>0&&<><span>{selectedRows.length} selected</span><select aria-label="Bulk source" value={bulkSource} onChange={e=>setBulkSource(e.target.value)}><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><button onClick={()=>{let next=data;for(const r of selectedRows)next=changeRowSource(next,r,bulkSource);setProduction(next);setSelected(new Set());}}>Assign source</button></>}</div>}
          {manual&&<WorkspaceDialog title={manual.id?"Edit item":"Add item"} onClose={()=>setManual(null)} wide><form onSubmit={saveManual} className="workspace-form">{!manual.id&&stock&&stock.items.length>0&&<SearchableLinkPicker label="From Stockroom (optional)" placeholder="Choose item…" value={manual.stockroomItemId??""} options={stock.items.map(i=>({id:i.id,label:[i.name,i.length].filter(Boolean).join(" "),detail:i.quantity+" owned · "+i.owner+(i.reference?" · "+i.reference:""),keywords:[i.location,i.reference,...(i.parts??[]).map(p=>p.name)].filter(Boolean).join(" ")}))} clearLabel="Enter manually" onChange={id=>{const i=stock.items.find(x=>x.id===id);setManual(i?{...blankManual(),name:i.name,category:i.category,length:i.length,notes:i.notes,stockroomItemId:i.id}:blankManual());}}/>}<div className="prod-form-grid"><label>Item<input required value={manual.name} onChange={e=>setManual({...manual,name:e.target.value})}/></label><label>Category<select value={manual.category} onChange={e=>setManual({...manual,category:e.target.value as ProductionCategory,stockroomItemId:undefined})}>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></label><label>Quantity<input required type="number" min="1" max="100000" step="1" value={manual.quantity} onChange={e=>setManual({...manual,quantity:Number(e.target.value)})}/></label><label>Length (optional)<input value={manual.length} placeholder="10 m" onChange={e=>setManual({...manual,length:e.target.value,stockroomItemId:undefined})}/></label><label>Location<input value={manual.location} onChange={e=>setManual({...manual,location:e.target.value})}/></label><label>Notes<input value={manual.notes} onChange={e=>setManual({...manual,notes:e.target.value})}/></label></div><div className="prod-head-actions"><button className="prod-primary" type="submit">Save item</button><button type="button" onClick={()=>setManual(null)}>Cancel</button></div></form></WorkspaceDialog>}
          {groupEntries.length===0&&<div className="prod-empty">
            {rows.length===0?"Add equipment to the schematic or add a standalone item.":tab==="checklist"&&stageRows.length===0?(stage==="teardown"?"Nothing unpacked.":"No required items."):displayRows.length===0?"No matching items.":hideDone&&tab==="checklist"?<><strong>{hasFilters?"No remaining matching items.":"All items completed."}</strong><button onClick={()=>setHideDone(false)}>Show completed</button></>:"No matching items."}
          </div>}
          {groupEntries.map(({key,label,rows:rs,summary:groupSummary,checklist})=><section className="prod-group" key={key}><h2>{label}<span>{tab==="checklist"?groupSummary.done+" / "+groupSummary.total+" completed":rs.reduce((n,r)=>n+r.quantity,0)+" items"}</span></h2>
          {tab==="inventory"&&<div className="prod-column-labels"><span>Item / connection</span><span>Qty</span><span>Length</span><span>Provided by</span><span>Actions</span></div>}
          {tab==="inventory"?rs.map(r=><div key={r.id} className={"prod-row"+(r.excluded?" prod-excluded":"")}><div className="prod-item"><input aria-label={"Select "+r.name} type="checkbox" checked={selected.has(r.id)} onChange={e=>setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(r.id);else next.delete(r.id);return next;})}/><div><strong>{r.name}</strong>{checklistAssetText([r],data)&&<small>{checklistAssetText([r],data)}</small>}<small>{[r.location||"Unassigned room",r.cable?.cableId].filter(Boolean).join(" · ")}</small>{r.excluded&&<small>Excluded from checklists</small>}{!r.excluded&&<small>Box: {containerSummary(checklistContainers([r],data))}{(()=>{
  const p=rowAllocations(r,data.logistics??emptyLogistics())[0],linked=stock?.items.find(i=>i.id===p?.stockId);
  return linked?" · Stock: "+linked.name+( (usage.get(linked.id)??0)>linked.quantity?" · Short "+((usage.get(linked.id)??0)-linked.quantity):""):p?.stockId?" · Stock link unavailable":"";
})()}</small>}</div></div><div className="prod-qty">{r.quantity}</div><div className="prod-length">{r.length||(r.estimatedLength?"Est. "+r.estimatedLength:"—")}</div><div className="prod-source"><span className="prod-mobile-field-label">Source</span>{sourceLabel(r.sourceId)}</div><div className="prod-row-actions"><button onClick={()=>setManifestId(r.id)}>Details</button></div></div>):checklist.map(items=>{
            const r=items[0], {total:n,done:current}=summarizeChecklist(items,stage);
            const itemIds=new Set(items.map(x=>x.id));
            const flagged=openIssues.filter(issue=>issue.stage===stage&&issue.rowIds.some(id=>itemIds.has(id))).length;
            return <div key={r.id} className={"prod-check-row"+(current===n?" prod-done":"")}><button className="prod-check-toggle" aria-label={(current===n?"Uncheck ":"Complete ")+r.name} aria-pressed={current===n} onClick={()=>setCount(items,current===n?0:n)}>{current===n?"✓":""}</button><div className="prod-check-info"><strong>{r.name}{r.length?" · "+r.length:r.estimatedLength?" · Est. "+r.estimatedLength:""}</strong>{checklistAssetText(items,data)&&<small>{checklistAssetText(items,data)}</small>}<small className="prod-check-box"><strong>Planned box:</strong> {containerSummary(checklistContainers(items,data))}</small>{r.location&&group!=="location"&&<small>Room: {r.location}</small>}{(stage==="packing"||stage==="return")&&group!=="source"&&<small>Source: {sourceLabel(r.sourceId)}</small>}{stage==="packing"&&checklistStorage(items,data)&&<small>Collect from: {checklistStorage(items,data)}</small>}{[...new Set(items.map(x=>x.notes).filter(Boolean))].map(note=><small className="prod-item-note" key={note}>{note}</small>)}{(()=>{const last=(data.crewActivity??[]).findLast(e=>e.stage===stage&&e.rowIds.some(id=>itemIds.has(id)));return last?<small>Updated: {last.actor==="admin"?"Organizer":last.name+" (crew)"} · {new Date(last.at).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"})}</small>:null;})()}<div className="prod-item-issue-actions"><button aria-label={"Report issue for "+r.name} onClick={()=>reportIssue(items)}>Report issue</button>{flagged>0&&<button className="prod-flagged" onClick={()=>{setIssueStatus("open");setIssuePhase(stage);openProjectSection("issues");setIssueRowFilter({ids:[...itemIds],name:r.name});}}>{flagged} open {flagged===1?"issue":"issues"}</button>}</div></div>{n>1&&<div className="prod-stepper"><button aria-label={"Decrease "+r.name} disabled={current===0} onClick={()=>setCount(items,current-1)}>−</button><span>{current}/{n}</span><button aria-label={"Increase "+r.name} disabled={current===n} onClick={()=>setCount(items,current+1)}>+</button></div>}</div>;
          })}
          </section>)}
        </>}
        </main>
      </div>
      {manifestRow&&(()=>{const r=manifestRow;return <WorkspaceDialog title={r.name} onClose={()=>setManifestId(null)} wide>
        <div className="workspace-form"><div className="prod-item-detail-grid"><div><small>Quantity</small><strong>{r.quantity}</strong></div><div><small>Room</small><strong>{r.location||"Unassigned"}</strong></div><div><small>Category</small><strong>{r.category}</strong></div></div>
          {r.detail&&<small>{r.detail}</small>}{r.notes&&<p className="prod-item-note">{r.notes}</p>}
          <label>Source{sourceSelect(r)}</label>
          {r.cable?<label>Cable length<input autoComplete="off" autoCorrect="off" spellCheck={false} key={r.length} aria-label={"Cable length for "+r.name} defaultValue={r.length} placeholder={r.estimatedLength?"Est. "+r.estimatedLength:"e.g. 3 m"} onBlur={e=>editLength(r,e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/></label>:r.length&&<div>Length: {r.length}</div>}
{!r.excluded&&(()=>{const log=data.logistics??emptyLogistics(),parts=rowAllocations(r,log),p=parts[0],linked=stock?.items.find(i=>i.id===p?.stockId),suggestions=stock?matchingStock(r,stock):[];return <div className="prod-stock-controls">{linked?<small>Stockroom: {linked.name} · {linked.quantity} owned · {Math.max(0,linked.quantity-(usage.get(linked.id)??0))} unallocated{(usage.get(linked.id)??0)>linked.quantity?" · Short by "+((usage.get(linked.id)??0)-linked.quantity):""}</small>:p?.stockId?<small>Linked Stockroom item {stock?"not found":"(offline)"}</small>:null}{parts.length>1||(p&&p.quantity<r.quantity)?<button onClick={()=>switchTab("packing")}>{parts.length>1?"Split between "+parts.length+" allocations":"Partially allocated ("+p.quantity+"/"+r.quantity+")"}</button>:<>{p?.storage&&<small>Collect from: {p.storage}</small>}<label>Pack into <select aria-label={"Pack "+r.name+" into"} value={p?.containerId??""} onChange={e=>setProduction(setRowBox(data,r,e.target.value))}><option value="">No box assigned</option>{log.containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>{stock&&(linked||stock.items.some(i=>i.category===r.category)||p?.stockId)&&<div className="prod-stock-link"><SearchableLinkPicker label="Stockroom item" placeholder="Link Stockroom item…" value={p?.stockId??""} selectedLabel={p?.stockId&&!linked?"Previously linked (missing)":undefined} options={stock.items.filter(i=>i.category===r.category||i.id===p?.stockId).sort((a,b)=>Number(suggestions.some(i=>i.id===b.id))-Number(suggestions.some(i=>i.id===a.id))||a.name.localeCompare(b.name)).map(i=>({id:i.id,label:[i.name,i.length].filter(Boolean).join(" "),detail:Math.max(0,i.quantity-(usage.get(i.id)??0))+" free · "+i.owner+(i.reference?" · "+i.reference:""),keywords:[i.location,i.template?.label,i.cableKind,i.reference,...(i.parts??[]).map(p=>i.reference+"-"+p.number+" "+p.name)].filter(Boolean).join(" ")}))} onChange={id=>{const i=stock.items.find(x=>x.id===id);if(i?.reference&&(r.quantity!==1||(usage.get(i.id)??0)>(rowAllocations(r,data.logistics??emptyLogistics()).filter(p=>p.stockId===i.id).reduce((n,p)=>n+p.quantity,0)))){alert("This tagged unit is already allocated or requires a one-unit row. Use Advanced splits for multiple units.");return;}if(i&&(!Object.values(r.counts).some(Boolean)||sourceLabel(r.sourceId).toLowerCase()===i.owner.toLowerCase()||confirm("Changing owner resets this item’s checklist progress. Continue?")))setProduction(linkStock(data,r,i,stock));}}/>{linked&&<button onClick={()=>{if(!Object.values(r.counts).some(Boolean)||confirm("Unlinking stock resets checklist progress and clears the source. Continue?"))setProduction(changeRowSource(data,r,""));}}>Unlink stock</button>}</div>}</>}</div>;})()}
          <div className="workspace-actions">{r.manual&&<><button onClick={()=>{setManifestId(null);setManual({...data.manualItems.find(m=>"manual:"+m.id===r.id)!});}}>Edit item</button><button className="workspace-danger" onClick={()=>{deleteManual(r);}}>Remove item</button></>}<button onClick={()=>update(r,{excluded:!r.excluded})}>{r.excluded?"Include in checklist":"Exclude from checklist"}</button></div>
        </div>
      </WorkspaceDialog>;})()}
      {issueDraft&&<WorkspaceDialog title={data.issues.some(i=>i.id===issueDraft.issue.id)?"Edit issue":"Report issue"} onClose={()=>setIssueDraft(null)}><form className="workspace-form" onSubmit={saveIssue}>
          <strong>{issueDraft.issue.item}</strong><small>{STAGE_LABELS[issueDraft.issue.stage]} · {issueDraft.issue.source}</small>
          <div className="prod-issue-fields"><label>Issue type<select value={issueDraft.issue.type} onChange={e=>setIssueDraft({...issueDraft,issue:{...issueDraft.issue,type:e.target.value as ProductionIssueType}})}>{ISSUE_TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
          <label>Affected quantity<input type="number" min="1" max={issueDraft.max} step="1" required value={issueDraft.issue.quantity||""} onChange={e=>setIssueDraft({...issueDraft,issue:{...issueDraft.issue,quantity:Number(e.target.value)}})}/></label></div>
          <label>Notes<textarea required rows={3} value={issueDraft.issue.note} placeholder="What happened? What needs follow-up?" onChange={e=>setIssueDraft({...issueDraft,issue:{...issueDraft.issue,note:e.target.value}})}/></label>
          <button type="submit" className="prod-primary" disabled={!issueDraft.issue.note.trim()||issueDraft.issue.quantity<1||issueDraft.issue.quantity>issueDraft.max}>Save issue</button>
        </form>
      </WorkspaceDialog>}
    </div>,document.body);
}
