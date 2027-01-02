import { describe,it,expect } from "vitest";
import {assetTag,assetLabels,nextAssetReference,normalizeAssetTag} from "../assetTags";
import {emptyStockroom,type StockItem} from "../logisticsData";
const item:StockItem={id:"a",name:"Scarlett",owner:"Uplink",quantity:1,length:"",category:"Equipment",location:"",caseId:"",notes:"",reference:"UP0042",parts:[{number:2,name:"USB cable"},{number:4,name:"Power brick"}],nextPartNumber:5};
describe("permanent asset labels",()=>{
 it("retains physical unit and part IDs",()=>{
  expect(assetLabels(item)).toEqual([{name:"Scarlett",reference:"UP0042-1"},{name:"USB cable",reference:"UP0042-2"},{name:"Power brick",reference:"UP0042-4"}]);
  expect(assetTag({...item,quantity:2})).toBeUndefined();
  expect(normalizeAssetTag(assetTag(item))).toEqual(assetTag(item));
 });
 it("starts per-owner sequences and never reuses retired numbers",()=>{
  const stock={...emptyStockroom(),referenceCounters:{UP:42}};
  expect(nextAssetReference(stock,"UP").reference).toBe("UP0043");
  expect(nextAssetReference(stock,"ZL").reference).toBe("ZL0001");
  expect(()=>nextAssetReference(stock,"up")).toThrow();
 });
});
