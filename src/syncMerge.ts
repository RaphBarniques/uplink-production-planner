import { STAGES, normalizeProduction, type ProductionAssignment } from "./productionData";
import type { SchematicFile } from "./types";
export function stableJSON(value:unknown):string {
  return JSON.stringify(value,(_k,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
const eq=(a:unknown,b:unknown)=>stableJSON(a)===stableJSON(b);
const counts=(a:ProductionAssignment|undefined)=>Object.fromEntries(STAGES.map(stage=>[stage,a?.counts?.[stage]??0]));
function metadata(a:ProductionAssignment|undefined){if(!a)return undefined;const {counts:_counts,...rest}=a;return rest;}
const normalized=(a:ProductionAssignment|undefined)=>a?{...metadata(a),counts:counts(a)}:undefined;
const equal=(a:ProductionAssignment|undefined,b:ProductionAssignment|undefined)=>eq(normalized(a),normalized(b));
/** Only merge if each device changed exclusively assignment/checklist data.
 * Everything else (layout, source definitions, container plan) must
 * match the common ancestor. Conflicting values are never guessed. */
export function mergeChecklistEdits(base:SchematicFile,local:SchematicFile,remote:SchematicFile):SchematicFile|null {
  const prepare=(d:SchematicFile)=>{const p=normalizeProduction(d.production);const {assignments:_assignments,crewActivity:_activity,issues:_issues,...rest}=p;return {...d,nodes:d.nodes.map(n=>{const copy={...n} as Record<string,unknown>;for(const k of ["selected","dragging","measured","resizing","positionAbsolute"])delete copy[k];return copy;}),production:rest};};
  if(!eq(prepare(base),prepare(local))||!eq(prepare(base),prepare(remote)))return null;
  const b=normalizeProduction(base.production),l=normalizeProduction(local.production),r=normalizeProduction(remote.production);
  const assignments:Record<string,ProductionAssignment>={};
  for(const id of new Set([...Object.keys(b.assignments),...Object.keys(l.assignments),...Object.keys(r.assignments)])){
    const old=b.assignments[id],mine=l.assignments[id],theirs=r.assignments[id];
    if(equal(mine,theirs)||equal(theirs,old)){if(mine)assignments[id]=mine;continue;}
    if(equal(mine,old)){if(theirs)assignments[id]=theirs;continue;}
    // Two independent stage changes for the same item can merge only when
    // its identity, source, and exclusion have not changed.
    if(!mine||!theirs||!eq(metadata(mine),metadata(theirs))||(old&&!eq(metadata(old),metadata(mine))))return null;
    const a=counts(old),m=counts(mine),t=counts(theirs),combined:Record<string,number>={};
    for(const stage of STAGES){
      if(m[stage]!==a[stage]&&t[stage]!==a[stage]&&m[stage]!==t[stage])return null;
      combined[stage]=m[stage]===a[stage]?t[stage]:m[stage];
    }
    // Never merge into an impossible setup/teardown relationship.
    if(combined.teardown>combined.setup)return null;
    assignments[id]={...mine,counts:combined};
  }
  // Independent equipment reports and checklist writes may arrive together.
  const issues:typeof r.issues=[];
  const oldIssues=new Map(b.issues.map(i=>[i.id,i])),localIssues=new Map(l.issues.map(i=>[i.id,i])),remoteIssues=new Map(r.issues.map(i=>[i.id,i]));
  for(const id of new Set([...oldIssues.keys(),...remoteIssues.keys(),...localIssues.keys()])){
    const old=oldIssues.get(id),mine=localIssues.get(id),theirs=remoteIssues.get(id);
    if(eq(mine,theirs)||eq(theirs,old)){if(mine)issues.push(mine);}
    else if(eq(mine,old)){if(theirs)issues.push(theirs);}
    else return null;
  }
  const crewActivity=[...new Map([...(b.crewActivity??[]),...(r.crewActivity??[]),...(l.crewActivity??[])].map(e=>[e.id,e])).values()].sort((a,b)=>a.at.localeCompare(b.at)).slice(-2000);
  return {...remote,production:{...r,assignments,issues,...(crewActivity.length?{crewActivity}:{})}};
}
