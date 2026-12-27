import WorkspaceDialog from "./WorkspaceDialog";
import { useEffect, useState } from "react";
import { useSchematicStore } from "../store";
import type { TitleBlock } from "../types";

const eventFields = [
  { key: "showName", label: "Event / show", placeholder: "e.g. LAN Sous Zéro" },
  { key: "venue", label: "Venue / location", placeholder: "e.g. Main hall" },
  { key: "date", label: "Event date", placeholder: "YYYY-MM-DD" },
  { key: "company", label: "Production company", placeholder: "e.g. Uplink" },
] as const;
const drawingFields = [
  { key: "drawingTitle", label: "Drawing title" },
  { key: "designer", label: "Designer" },
  { key: "engineer", label: "Engineer" },
  { key: "revision", label: "Drawing revision" },
] as const;

export default function ProjectDetailsPanel() {
  const name = useSchematicStore(s => s.schematicName);
  const titleBlock = useSchematicStore(s => s.titleBlock);
  const [drawingOpen,setDrawingOpen]=useState(false);
  const [nameDraft, setNameDraft] = useState(name);
  useEffect(() => setNameDraft(name), [name]);
  const saveName = () => {
    const next = nameDraft.trim();
    if (next && next !== name) useSchematicStore.getState().setSchematicName(next);
    setNameDraft(next || name);
  };
  const update = (key: keyof TitleBlock, value:string) => {
    const s = useSchematicStore.getState();
    s.setTitleBlock({...s.titleBlock, [key]:value});
  };
  return <>
    <div className="prod-project-fields">
      <label className="prod-project-name">Project name
        <input value={nameDraft} maxLength={250} onChange={e=>setNameDraft(e.target.value)} onBlur={saveName} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>
      </label>
      {eventFields.map(({key,label,placeholder})=><label key={key}>{label}<input value={titleBlock[key]??""} placeholder={placeholder} maxLength={250} onChange={e=>update(key,e.target.value)}/></label>)}
    </div>
    <button onClick={()=>setDrawingOpen(true)}>Drawing details</button>{drawingOpen&&<WorkspaceDialog title="Drawing details" onClose={()=>setDrawingOpen(false)}>
      <div className="prod-project-fields">{drawingFields.map(({key,label})=><label key={key}>{label}<input value={titleBlock[key]??""} maxLength={250} onChange={e=>update(key,e.target.value)}/></label>)}</div>
    </WorkspaceDialog>}
  </>;
}
