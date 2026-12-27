import { normalizeLogistics, type Logistics } from "./logisticsData";
import type { CableScheduleRow } from "./cableSchedule";

export const STAGES = ["packing", "setup", "teardown", "return"] as const;
export type ProductionStage = typeof STAGES[number];
export const SOURCE_TYPES = ["company", "personal", "loan", "venue", "rental", "other"] as const;
export type SourceType = typeof SOURCE_TYPES[number];
export const CATEGORIES = ["Equipment", "Cable", "Power", "Adapter", "Accessory", "Consumable", "Other"] as const;
export type ProductionCategory = typeof CATEGORIES[number];
export interface ProductionSource { id: string; name: string; type: SourceType }
export interface ManualProductionItem { stockroomItemId?: string; id: string; name: string; category: ProductionCategory; quantity: number; length: string; location: string; notes: string }
export interface ProductionAssignment {
  sourceId?: string;
  /** A logical signal path, integrated component, or other item that isn't packed separately. */
  excluded?: boolean;
  signature?: string;
  counts?: Partial<Record<ProductionStage, number>>;
}
export const ISSUE_TYPES = ["Missing", "Damaged", "Substitution", "Other"] as const;
export type ProductionIssueType = typeof ISSUE_TYPES[number];
/** Exception snapshots are retained even if a diagram row is edited, excluded or removed. */
export interface ProductionIssue {
  id: string;
  stage: ProductionStage;
  rowIds: string[];
  item: string;
  source: string;
  location: string;
  quantity: number;
  type: ProductionIssueType;
  note: string;
  createdAt: string;
  resolvedAt: string | null;
  reportedBy?: string;
}
export interface CrewActivity {
  id:string; name:string; actor?:"admin"|"crew"; at:string; stage:ProductionStage; rowIds:string[]; item:string; from:number; to:number;
}
export interface ProductionData {
  version: 1;
  sources: ProductionSource[];
  manualItems: ManualProductionItem[];
  assignments: Record<string, ProductionAssignment>;
  issues: ProductionIssue[];
  crewActivity?:CrewActivity[];
  logistics?: Logistics;
}
export interface ProductionRow {
  id: string; name: string; category: ProductionCategory; quantity: number;
  length: string; estimatedLength?: string; location: string; notes: string;
  detail: string; signature: string; sourceId: string; excluded: boolean;
  templateId?: string; stockroomItemId?: string; cableKind?: string;
  counts: Record<ProductionStage, number>; manual?: boolean; cable?: CableScheduleRow;
}
export const defaultProduction = (): ProductionData => ({
  version: 1,
  sources: [
    {id: "company", name: "Company", type: "company"},
    {id: "personal", name: "Personal", type: "personal"},
    {id: "venue", name: "Venue", type: "venue"},
    {id: "loan", name: "Borrowed", type: "loan"},
    {id: "rental", name: "Rental", type: "rental"},
  ],
  manualItems: [], assignments: {}, issues: [],
});
const str = (v: unknown): string => typeof v === "string" ? v : "";
export const productionQuantity = (v: unknown, min = 0): number => typeof v === "number" && Number.isFinite(v) ? Math.min(100000, Math.max(min, Math.floor(v))) : min;
const record = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
/** Defensive parsing of imported extension data. Older schematics simply get defaults. */
export function normalizeProduction(input: unknown): ProductionData {
  const raw = record(input);
  if (raw.version !== 1) return defaultProduction();
  const seen = new Set<string>();
  const sources: ProductionSource[] = [];
  for (const v of Array.isArray(raw.sources) ? raw.sources : []) {
    const x = record(v); const id = str(x.id); const name = str(x.name).trim();
    if (!id || !name || seen.has(id) || !SOURCE_TYPES.includes(x.type as SourceType)) continue;
    seen.add(id); sources.push({id, name, type: x.type as SourceType});
  }
  const manualItems: ManualProductionItem[] = [];
  seen.clear();
  for (const v of Array.isArray(raw.manualItems) ? raw.manualItems : []) {
    const x = record(v); const id = str(x.id); const name = str(x.name).trim();
    if (!id || !name || seen.has(id)) continue;
    seen.add(id); manualItems.push({id, name, ...(str(x.stockroomItemId)?{stockroomItemId:str(x.stockroomItemId)}:{}), category: CATEGORIES.includes(x.category as ProductionCategory) ? x.category as ProductionCategory : "Other", quantity: productionQuantity(x.quantity, 1), length: str(x.length), location: str(x.location), notes: str(x.notes)});
  }
  const assignments = Object.fromEntries(Object.entries(record(raw.assignments)).filter(([id]) => /^(device|cable|manual|rack|rack-accessory):/.test(id)).map(([id, v]) => {
    const x = record(v); const counts = record(x.counts);
    return [id, {sourceId: str(x.sourceId), excluded: x.excluded === true, signature: str(x.signature), counts: Object.fromEntries(STAGES.map(s => [s, productionQuantity(counts[s])]))}];
  })) as ProductionData["assignments"];
  const issues: ProductionIssue[] = [];
  seen.clear();
  for (const v of Array.isArray(raw.issues) ? raw.issues : []) {
    const x = record(v), id = str(x.id), item = str(x.item), note = str(x.note).trim();
    if (!id || seen.has(id) || !item || !note || !STAGES.includes(x.stage as ProductionStage) || !ISSUE_TYPES.includes(x.type as ProductionIssueType)) continue;
    const rowIds = [...new Set((Array.isArray(x.rowIds)?x.rowIds:[]).filter((r):r is string => typeof r==="string" && /^(device|cable|manual|rack|rack-accessory):/.test(r)))];
    if (!rowIds.length) continue;
    seen.add(id);
    issues.push({id,item,note,rowIds,stage:x.stage as ProductionStage,type:x.type as ProductionIssueType,
      source:str(x.source),location:str(x.location),quantity:productionQuantity(x.quantity,1),
      createdAt:str(x.createdAt),...(str(x.reportedBy).trim()?{reportedBy:str(x.reportedBy).trim().slice(0,80)}:{}),resolvedAt:typeof x.resolvedAt==="string" && x.resolvedAt?x.resolvedAt:null});
  }
  const crewActivity:CrewActivity[]=[];seen.clear();
  for(const entry of (Array.isArray(raw.crewActivity)?raw.crewActivity:[]).slice(-2000)){
    const e=record(entry),id=str(e.id),name=str(e.name).trim().slice(0,80),at=str(e.at).slice(0,40),stage=e.stage as ProductionStage;
    const rowIds=[...new Set((Array.isArray(e.rowIds)?e.rowIds:[]).filter((r):r is string=>typeof r==="string"&&/^(device|cable|manual|rack|rack-accessory):/.test(r)))].slice(0,1000);
    if(!id||seen.has(id)||!name||!at||!STAGES.includes(stage)||!rowIds.length)continue;
    seen.add(id);crewActivity.push({id,name,at,stage,rowIds,...(e.actor==="admin"||e.actor==="crew"?{actor:e.actor}:{}),item:str(e.item).slice(0,250),from:productionQuantity(e.from),to:productionQuantity(e.to)});
  }
  return {version: 1, sources, manualItems, assignments, issues,...(crewActivity.length?{crewActivity}:{}),...(raw.logistics?{logistics:normalizeLogistics(raw.logistics)}:{})};
}
