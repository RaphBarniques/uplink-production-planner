import { normalizeProduction } from "./productionData";
import type { SchematicFile } from "./types";

/** Reusing a layout must never copy an earlier event's packing progress or
 * equipment incidents. IDs, source assignments and logistics stay intact. */
export function reusableProject(source:SchematicFile,name:string):SchematicFile{
  const copy=structuredClone(source);
  copy.name=name.trim();
  // Retain drawing title/venue as part of the layout, but a new occurrence must
  // not inherit the previous event date.
  if(copy.titleBlock)copy.titleBlock={...copy.titleBlock,date:""};
  const production=normalizeProduction(copy.production);
  copy.production={...production,issues:[],crewActivity:[],assignments:Object.fromEntries(Object.entries(production.assignments).map(([id,a])=>[id,{...a,counts:{}}]))};
  return copy;
}
