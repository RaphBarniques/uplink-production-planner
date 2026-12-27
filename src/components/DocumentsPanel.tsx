import WorkspaceDialog from "./WorkspaceDialog";
import { useMemo, useState } from "react";
import { buildProductionDocument, defaultDocumentOptions, DOCUMENT_TYPES, isBoxDocument, type DocumentType } from "../productionDocuments";
import { productionCsv, type ProductionData, type ProductionRow } from "../production";
import type { TitleBlock } from "../types";
import type { PaperSize } from "../productionDocumentPdf";
import "./Logistics.css";
import "./DocumentsPanel.css";

export default function DocumentsPanel({rows,data,title,titleBlock}:{rows:ProductionRow[];data:ProductionData;title:string;titleBlock:TitleBlock}){
  const [options,setOptions]=useState(defaultDocumentOptions);
  const [optionsOpen,setOptionsOpen]=useState(false);
  const [paper,setPaper]=useState<PaperSize>("letter");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const containers=data.logistics?.containers??[];
  const scoped=useMemo(()=>buildProductionDocument(rows,data,title,titleBlock,options,new Date().toLocaleString()),[rows,data,title,titleBlock,options]);
  const typesWithProgress=["packing","setup","teardown","return"];
  const group=options.type==="manifest"?"manifest":options.type==="connections"?"connections":options.type==="labels"?"labels":"crew";
  const exportCsv=()=>{const blob=new Blob(["\ufeff"+productionCsv(rows,data)],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=title+" - Manifest.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const isLabel=options.type==="labels";
  const units=scoped.sections.reduce((n,s)=>n+s.lines.reduce((v,l)=>v+l.quantity,0),0);
  const changeType=(type:DocumentType)=>{setOptions(old=>({...old,type,container:"all",...(type==="labels"?{source:"all",area:"all"}:{}),includeNotes:!["manifest","connections"].includes(type)}));setError("");};
  const download=async()=>{
    setBusy(true);setError("");
    try{
      const {createProductionPdf}=await import("../productionDocumentPdf");
      // Rebuild at click time so the printed timestamp represents the snapshot.
      const doc=buildProductionDocument(rows,data,title,titleBlock,options,new Date().toLocaleString());
      const pdf=await createProductionPdf(doc,paper);
      const filename=(title+" - "+doc.title).replace(/[\\/:*?"<>|\x00-\x1f]/g,"_").slice(0,180)+".pdf";
      pdf.save(filename);
    }catch(e){setError("Could not create PDF: "+(e as Error).message);}
    finally{setBusy(false);}
  };
  return <section className="log-panel docs-panel">
    <div className="docs-types" role="group" aria-label="Document type">{([["manifest","Equipment list"],["connections","Connection schedule"],["crew","Crew checklist"],["labels","Box labels"]] as const).map(([k,v])=><button key={k} aria-pressed={k===group} onClick={()=>changeType(k==="crew"?"packing":k)}>{v}</button>)}</div>
    <div className="log-form">
      {group==="crew"&&<label>Checklist / sheet<select value={options.type} onChange={e=>changeType(e.target.value as DocumentType)}>{(["packing","setup","teardown","return","contents"] as const).map(t=><option key={t} value={t}>{DOCUMENT_TYPES[t]}</option>)}</select></label>}
      {options.type==="packing"&&<label>Group packing checklist by <select value={options.packingByBox?"box":"source"} onChange={e=>setOptions(o=>({...o,packingByBox:e.target.value==="box",container:"all"}))}><option value="source">Equipment source</option><option value="box">Box / case</option></select></label>}
      <button onClick={()=>setOptionsOpen(true)}>Print options</button>{optionsOpen&&<WorkspaceDialog title="Print options" onClose={()=>setOptionsOpen(false)}><div className="workspace-form"><div className="log-fields">
        {!isLabel&&<><label>Source<select value={options.source} onChange={e=>setOptions(o=>({...o,source:e.target.value,container:"all"}))}><option value="all">All sources</option><option value="">Unassigned</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Area<select value={options.area} onChange={e=>setOptions(o=>({...o,area:e.target.value,container:"all"}))}><option value="all">All areas</option>{[...new Set(rows.filter(r=>!r.excluded).map(r=>r.location))].sort().map(a=><option key={a} value={a}>{a||"No area"}</option>)}</select></label></>}
        {isBoxDocument(options.type,options.packingByBox)&&<label>Container<select value={options.container} onChange={e=>setOptions(o=>({...o,container:e.target.value}))}><option value="all">All containers</option>{containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}{!isLabel&&<><option value="unassigned">Unassigned container</option><option value="verify">Verify partial quantities</option></>}</select></label>}
        {typesWithProgress.includes(options.type)&&<label>Quantities<select value={options.remaining?"remaining":"all"} onChange={e=>setOptions(o=>({...o,remaining:e.target.value==="remaining"}))}><option value="remaining">Remaining only</option><option value="all">All eligible quantities</option></select></label>}
        <label>Paper size<select value={paper} onChange={e=>setPaper(e.target.value as PaperSize)}><option value="letter">Letter (8.5 × 11 in)</option><option value="a4">A4</option></select></label>
      </div>
      <div className="log-actions">{!isLabel&&<label className="log-check-label"><input type="checkbox" checked={options.includeSources} onChange={e=>setOptions(o=>({...o,includeSources:e.target.checked}))}/> Include equipment owners</label>}
        <label className="log-check-label"><input type="checkbox" checked={options.includeNotes} onChange={e=>setOptions(o=>({...o,includeNotes:e.target.checked}))}/> Include item / container notes</label></div><button className="log-primary" onClick={()=>setOptionsOpen(false)}>Done</button></div></WorkspaceDialog>}
      <div className="docs-export"><button className="log-primary" disabled={busy||!scoped.sections.length} onClick={()=>void download()}>{busy?"Creating PDF…":"Download PDF"}</button>{group==="manifest"&&<button onClick={exportCsv}>Export full manifest CSV</button>}<span className="log-muted">{isLabel?scoped.sections.length+" labels":units+" units · "+scoped.sections.length+" sections"}</span></div>
      {error&&<p role="alert" className="log-error">{error}</p>}
    </div>
    <div className="docs-preview">
      <div className="docs-preview-header"><div className="docs-project">{scoped.project}</div><h3>{scoped.title}</h3><p>{scoped.metadata.join(" · ")}</p>{scoped.scope&&<p>{scoped.scope}</p>}{scoped.notice.includes("Verify")&&<p className="log-warning">{scoped.notice}</p>}</div>
      {!scoped.sections.length&&<p className="docs-empty">{options.type==="teardown"?"No unpacked items match the current selection.":"No matching items."}</p>}
      {scoped.sections.map(s=><section className={"docs-preview-section"+(s.label?" docs-sign":"")} key={s.key}><h4>{s.title}</h4>{s.description&&<p className="docs-desc">{s.description}</p>}{!s.label&&<div className="log-sheet-wrap"><table className="docs-table"><thead><tr>{scoped.columns.map((c,i)=><th key={i}>{c.label}</th>)}</tr></thead><tbody>{s.lines.map((l,i)=><tr key={i}>{l.cells.map((c,j)=><td key={j}>{c||"—"}</td>)}</tr>)}</tbody></table>{scoped.checklist&&<p className="docs-signoff">Checked by: ____________________ · Date: ______________</p>}</div>}</section>)}
    </div>
  </section>;
}
