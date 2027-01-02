import type { StockItem, Stockroom } from "./logisticsData";
export interface AssetPart { number:number; name:string }
export interface AssetTag { reference:string; parts:AssetPart[] }
export const OWNER_CODE=/^[A-Z]{2,4}$/;
export const ASSET_REFERENCE=/^[A-Z]{2,4}[0-9]{4,8}$/;
export function assetTag(item:StockItem|undefined,quantity=1):AssetTag|undefined {
  return item?.reference&&item.quantity===1&&quantity===1?{reference:item.reference,parts:item.parts??[]}:undefined;
}
export const assetLabels=(item:StockItem)=>item.reference?[{name:item.name,reference:item.reference+"-1"},...(item.parts??[]).map(p=>({name:p.name,reference:item.reference+"-"+p.number}))]:[];
export function assetTagText(tag:AssetTag|undefined):string{
  return tag?[tag.reference+"-1",...tag.parts.map(p=>tag.reference+"-"+p.number+" "+p.name)].join(" · "):"";
}
export function nextAssetReference(stock:Stockroom,code:string):{reference:string;referenceCounters:Record<string,number>}{
  if(!OWNER_CODE.test(code))throw Error("Owner needs a unique 2–4 letter code.");
  const referenceCounters={...stock.referenceCounters};
  const max=stock.items.reduce((n,i)=>i.reference?.startsWith(code)&&ASSET_REFERENCE.test(i.reference)&&/^\d+$/.test(i.reference.slice(code.length))?Math.max(n,Number(i.reference.slice(code.length))):n,referenceCounters[code]??0);
  if(max>=99999999)throw Error("Reference sequence exhausted.");
  referenceCounters[code]=max+1;
  return {reference:code+String(max+1).padStart(4,"0"),referenceCounters};
}
export function normalizeAssetTag(value:unknown):AssetTag|undefined {
  if(!value||typeof value!=="object")return;
  const v=value as Partial<AssetTag>;
  if(typeof v.reference!=="string"||!ASSET_REFERENCE.test(v.reference)||!Array.isArray(v.parts))return;
  const seen=new Set<number>();
  const parts=v.parts.filter(p=>p&&Number.isInteger(p.number)&&p.number>=2&&p.number<=9999&&typeof p.name==="string"&&p.name.trim()&&p.name.length<=100&&!seen.has(p.number)&&Boolean(seen.add(p.number)));
  return {reference:v.reference,parts};
}
