import { emptyLogistics, rowAllocations } from "./logisticsData";
// Production logistics extension. Project data stays with the schematic, not a separate inventory file.
import { computeCableSchedule } from "./cableSchedule";
import type { CableNaming } from "./cableIdFormat";
import { getRoomLabel, csvRow, resolvePort } from "./packList";
import { connectorLabel } from "./typeRegistry";
import { RACK_ACCESSORY_LABELS, type DeviceData, type SchematicFile } from "./types";

export * from "./productionData";
import { STAGES, type ProductionRow, type ProductionData, type ProductionStage, type ProductionAssignment, type ProductionIssue, productionQuantity as qty } from "./productionData";
type RawRow = Omit<ProductionRow, "sourceId" | "excluded" | "counts"> & { defaultSource?: string; defaultExcluded?: boolean };
type Doc = Pick<SchematicFile, "nodes" | "edges" | "pages" | "roomDistances" | "distanceSettings" | "bundles">;

export function productionRows(doc: Doc, data: ProductionData, naming: CableNaming = "type-prefix"): ProductionRow[] {
  const raw: RawRow[] = [];
  for (const node of doc.nodes) {
    if (node.type !== "device") continue;
    const d = node.data as DeviceData;
    if (d.isCableAccessory && d.integratedWithCable) continue;
    raw.push({
      id: "device:" + node.id, name: d.label, category: d.deviceType === "adapter" ? "Adapter" : d.isCableAccessory ? "Accessory" : "Equipment",
      quantity: 1, templateId:d.templateId, stockroomItemId:d.stockroomItemId, length: "", location: getRoomLabel(doc.nodes, node.parentId), notes: d.note ?? "",
      detail: [d.model ?? "", d.isSpare ? "Spare" : "", d.serialNumber ? "S/N " + d.serialNumber : "", d.powerDrawW ? d.powerDrawW + " W" : ""].filter(Boolean).join(" · "),
      signature: JSON.stringify([d.templateId, d.model ?? d.label, d.serialNumber, d.deviceType]),
      defaultSource: d.isVenueProvided ? data.sources.find(s => s.type === "venue")?.id : undefined,
    });
  }
  const edges = new Map(doc.edges.map(e => [e.id, e]));
  for (const c of computeCableSchedule(doc.nodes, doc.edges, naming, {roomDistances: doc.roomDistances, distanceSettings: doc.distanceSettings}, doc.bundles)) {
    const edge = edges.get(c.edgeId);
    if (!edge) continue;
    // Wireless connections don't represent physical cables. For ambiguous logical network
    // flows the operator can explicitly exclude a row, without changing the diagram.
    if (c.sourceConnector === connectorLabel("wireless") || c.targetConnector === connectorLabel("wireless")) continue;
    const partner = edge.data?.linkedConnectionId ? doc.edges.find(e => e.id !== edge.id && e.data?.linkedConnectionId === edge.data?.linkedConnectionId) : undefined;
    const from = doc.nodes.find(n=>n.id===edge.source);
    const to = doc.nodes.find(n=>n.id===(partner?.target ?? edge.target));
    const sourcePort = resolvePort(from,edge.sourceHandle);
    const targetPort = resolvePort(to,partner?.targetHandle ?? edge.targetHandle);
    // Match the pack list's adapter-port exclusion as well as schedule's directAttach flag.
    if (c.segIndex === undefined && ((from?.type==="device" && from.data.deviceType==="adapter" && sourcePort?.directAttach) || (to?.type==="device" && to.data.deviceType==="adapter" && targetPort?.directAttach))) continue;
    const identity = edge.data?.linkedConnectionId ?? edge.id;
    const power = edge.data?.signalType === "power" || edge.data?.signalType?.startsWith("power-");
    raw.push({
      id: "cable:" + identity + ":" + (c.segIndex ?? "run"), name: c.cableType, category: power ? "Power" : "Cable", quantity: 1,
      cableKind:c.cableType, length: c.cableLength, estimatedLength: c.computedLength, location: c.sourceRoom === c.targetRoom ? c.sourceRoom : [c.sourceRoom,c.targetRoom].filter(Boolean).join(" → "),
      notes: c.notes, detail: c.cableId + " · " + c.sourceDevice + " / " + c.sourcePort + " → " + c.targetDevice + " / " + c.targetPort,
      signature: JSON.stringify([edge.source, edge.sourceHandle, partner?.target ?? edge.target, partner?.targetHandle ?? edge.targetHandle, c.segIndex, c.segIndex === undefined ? "" : [c.sourceDevice,c.sourcePort,c.targetDevice,c.targetPort], c.cableType,c.cableLength]),
      cable: c,
      defaultExcluded: false,
    });
  }
  for (const page of doc.pages ?? []) {
    if (page.type !== "rack-elevation") continue;
    for (const rack of page.racks) {
      raw.push({id: "rack:" + page.id + ":" + rack.id, name: rack.label || "Rack", category: "Equipment", quantity: 1, length: "", location: getRoomLabel(doc.nodes, rack.linkedRoomId), notes: "", detail: rack.heightU + "U · Rack", signature: JSON.stringify([rack.rackType,rack.heightU,rack.depthMm])});
    }
    for (const a of page.accessories ?? []) {
      const rack = page.racks.find(r => r.id === a.rackId);
      raw.push({id: "rack-accessory:" + page.id + ":" + a.id, name: a.label || RACK_ACCESSORY_LABELS[a.type], category: "Accessory", quantity: 1, length: "", location: rack ? getRoomLabel(doc.nodes,rack.linkedRoomId) : "", notes: "", detail: (rack?.label ?? "") + " · " + a.heightU + "U", signature: JSON.stringify([a.type,a.heightU,a.rackId])});
    }
  }
  for (const m of data.manualItems) raw.push({...m, id: "manual:" + m.id, manual: true, detail: "Manual item", signature: JSON.stringify([m.name,m.category,m.length])});
  return raw.map(r => {
    const a = data.assignments[r.id];
    const sourceId = a?.sourceId !== undefined ? a.sourceId : r.defaultSource ?? "";
    const counts = Object.fromEntries(STAGES.map(s => [s, a?.signature === r.signature ? Math.min(r.quantity,qty(a.counts?.[s])) : 0])) as ProductionRow["counts"];
    counts.teardown = Math.min(counts.teardown, counts.setup);
    return {...r, sourceId: data.sources.some(s => s.id === sourceId) ? sourceId : "", excluded: a?.excluded ?? r.defaultExcluded ?? false, counts};
  });
}
/** Teardown only tracks the units that were actually unpacked/setup. */
export function stageQuantity(row: ProductionRow, stage: ProductionStage): number {
  return stage === "teardown" ? row.counts.setup : row.quantity;
}
export function stageProgress(row: ProductionRow, stage: ProductionStage): number {
  return Math.min(stageQuantity(row,stage),row.counts[stage]);
}
export function appliesToStage(row: ProductionRow, data: ProductionData, stage: ProductionStage): boolean {
  if (row.excluded || stageQuantity(row,stage) === 0) return false;
  const source = data.sources.find(s => s.id === row.sourceId);
  if ((stage === "packing" || stage === "return") && source?.type === "venue") return false;
  if ((stage === "teardown" || stage === "return") && row.category === "Consumable") return false;
  return true;
}
/** Summarizes a set of eligible rows by quantity, not by number of table entries. */
export function summarizeChecklist(rows: ProductionRow[], stage: ProductionStage) {
  let total = 0, done = 0;
  for (const row of rows) {
    total += stageQuantity(row,stage);
    done += stageProgress(row,stage);
  }
  return {total, done, remaining: total-done};
}
/** Full-project stage summaries are independent of checklist filters. */
export function checklistStages(rows: ProductionRow[], data: ProductionData) {
  return Object.fromEntries(STAGES.map(stage => {
    const eligible = rows.filter(row=>appliesToStage(row,data,stage));
    return [stage, {rows:eligible,...summarizeChecklist(eligible,stage)}];
  })) as Record<ProductionStage, ReturnType<typeof summarizeChecklist> & {rows:ProductionRow[]}>;
}
export function visibleChecklistGroups(rows: ProductionRow[], stage: ProductionStage, remainingOnly: boolean): ProductionRow[][] {
  return groupChecklistRows(rows,stage).filter(group=>!remainingOnly || summarizeChecklist(group,stage).remaining>0);
}
export function updateAssignment(data: ProductionData, row: ProductionRow, patch: Partial<ProductionAssignment>): ProductionData {
  const sourceChanged = patch.sourceId !== undefined && patch.sourceId !== row.sourceId;
  const exclusionChanged = patch.excluded !== undefined && patch.excluded !== row.excluded;
  const counts = sourceChanged || exclusionChanged ? {} : {...(patch.counts ?? row.counts)};
  // Correcting the unpacked count must also correct any excessive teardown progress.
  if (counts.teardown !== undefined) counts.teardown = Math.min(counts.teardown,counts.setup ?? 0);
  return {...data, assignments: {...data.assignments,[row.id]: {sourceId:row.sourceId,excluded:row.excluded, ...patch, signature:row.signature, counts}}};
}
const csvSafe = (s: string) => /^[\s]*[=+@-]/.test(s) ? "'" + s : s;
export function productionCsv(rows: ProductionRow[], data: ProductionData): string {
  return [
    ["Item","Category","Qty","Length","Estimated length","Source","Source type","Location","Connection / details","Notes","Excluded","Packing containers / storage",...STAGES,"Teardown required"],
    ...rows.map(r => {
      const source = data.sources.find(s => s.id === r.sourceId);
      return [r.name,r.category,String(r.quantity),r.length,r.estimatedLength ?? "",source?.name ?? "Unassigned",source?.type ?? "",r.location,r.detail,r.notes,r.excluded ? "Yes" : "No",rowAllocations(r,data.logistics??emptyLogistics()).map(p=>p.quantity+" × "+(data.logistics?.containers.find(c=>c.id===p.containerId)?.name??"Unassigned")+(p.storage?" · "+p.storage:"")).join("; "),...STAGES.map(s => appliesToStage(r,data,s) ? String(stageProgress(r,s)) : "N/A"),String(appliesToStage(r,data,"teardown") ? stageQuantity(r,"teardown") : 0)];
    }),
  ].map(row => csvRow(row.map(csvSafe))).join("\r\n");
}

/** A recorded exception never changes packing/setup/teardown/return progress. */
export function createIssueDraft(rows: ProductionRow[], data: ProductionData, stage: ProductionStage, id: string, now: string): ProductionIssue {
  const row=rows[0];
  return {id,stage,rowIds:rows.map(r=>r.id),item:row.name+(row.length?" · "+row.length:""),
    source:data.sources.find(s=>s.id===row.sourceId)?.name??"Unassigned",
    location:[...new Set(rows.map(r=>r.location).filter(Boolean))].join("; "),
    quantity:1,type:"Missing",note:"",createdAt:now,resolvedAt:null};
}
export function saveProductionIssue(data: ProductionData, issue: ProductionIssue): ProductionData {
  if (!issue.note.trim() || !Number.isInteger(issue.quantity) || issue.quantity<1 || issue.quantity>100000) return data;
  const saved={...issue,note:issue.note.trim()};
  return {...data,issues:data.issues.some(i=>i.id===issue.id)?data.issues.map(i=>i.id===issue.id?saved:i):[...data.issues,saved]};
}
export function setIssueResolved(data: ProductionData, id: string, resolvedAt: string | null): ProductionData {
  return {...data,issues:data.issues.map(i=>i.id===id?{...i,resolvedAt}:i)};
}
export function issuesCsv(data: ProductionData): string {
  return [["Status","Phase","Item","Source","Location","Type","Affected quantity","Notes","Reported at","Resolved at","Row IDs","Reported by"],
    ...data.issues.map(i=>[i.resolvedAt?"Resolved":"Open",i.stage,i.item,i.source,i.location,i.type,String(i.quantity),i.note,i.createdAt,i.resolvedAt??"",i.rowIds.join("; "),i.reportedBy??""])]
    .map(row=>csvRow(row.map(csvSafe))).join("\r\n");
}

export function groupChecklistRows(rows: ProductionRow[], stage: ProductionStage): ProductionRow[][] {
  if (stage === "setup" || stage === "teardown") return rows.map(row => [row]);
  const groups = new Map<string,ProductionRow[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.category,row.name,row.length,row.sourceId,row.estimatedLength ?? ""]);
    const group = groups.get(key);
    if (group) group.push(row); else groups.set(key,[row]);
  }
  return [...groups.values()];
}
/** Set an aggregate quantity without overwriting already-completed items unnecessarily. */
export function setGroupProgress(data: ProductionData, rows: ProductionRow[], stage: ProductionStage, requested: number): ProductionData {
  const total = rows.reduce((n,r)=>n+stageQuantity(r,stage),0);
  let delta=Math.max(0,Math.min(total,qty(requested)))-rows.reduce((n,r)=>n+stageProgress(r,stage),0);
  let next=data;
  for (const row of delta<0?[...rows].reverse():rows) {
    const count=stageProgress(row,stage);
    const change=delta>0?Math.min(delta,stageQuantity(row,stage)-count):Math.max(delta,-count);
    if (change) next=updateAssignment(next,row,{counts:{...row.counts,[stage]:count+change}});
    delta-=change;
    if (!delta) break;
  }
  return next;
}
