import { useId, useState } from "react";
import { searchLinkOptions, type LinkPickerOption } from "../linkPickerSearch";
import "./SearchableLinkPicker.css";

interface Props {
  label:string;
  placeholder:string;
  value:string;
  options:readonly LinkPickerOption[];
  onChange:(value:string)=>void;
  selectedLabel?:string;
  clearLabel?:string;
}

/** Inline searchable picker instead of mobile native selects with hundreds of rows. */
export default function SearchableLinkPicker({label,placeholder,value,options,onChange,selectedLabel,clearLabel}:Props){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState("");
  const listId=useId();
  const selected=options.find(o=>o.id===value);
  const results=open?searchLinkOptions(options,query):null;
  const close=()=>{setOpen(false);setQuery("");};
  const choose=(id:string)=>{onChange(id);close();};
  return <div className="link-picker">
    <span className="link-picker-label">{label}</span>
    <button type="button" className="link-picker-toggle" aria-label={label+": "+(selected?.label??selectedLabel??placeholder)} aria-expanded={open} aria-controls={open?listId:undefined} onClick={()=>open?close():setOpen(true)}>
      <span>{selected?.label??selectedLabel??placeholder}</span><span aria-hidden="true">{open?"▴":"▾"}</span>
    </button>
    {open&&results&&<div className="link-picker-panel" id={listId} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();close();}}}>
      <input type="search" autoFocus autoComplete="off" value={query} aria-label={"Search "+label.toLowerCase()} placeholder="Type to search…" onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(results.total===1)choose(results.options[0].id);}}}/>
      <div className="link-picker-results" aria-label={label+" results"}>
        {results.options.map(option=><button key={option.id} type="button" className="link-picker-option" aria-pressed={option.id===value} onClick={()=>choose(option.id)}><span>{option.label}</span>{option.detail&&<small>{option.detail}</small>}</button>)}
        {results.total===0&&<div className="link-picker-message" role="status">No matching results.</div>}
      </div>
      {results.total>results.options.length&&<small className="link-picker-message" aria-live="polite">Showing {results.options.length} of {results.total}. Type to narrow the list.</small>}
      {clearLabel&&value&&<button type="button" className="link-picker-clear" onClick={()=>choose("")}>{clearLabel}</button>}
    </div>}
  </div>;
}
