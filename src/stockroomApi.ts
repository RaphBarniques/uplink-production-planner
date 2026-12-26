import type { Stockroom } from "./logisticsData";
export type StockroomRecord={revision:number;updatedAt:string|null;document:Stockroom};
async function stockRequest(body?:{revision:number;document:Stockroom}):Promise<StockroomRecord>{
  let response:Response;
  try{response=await fetch("/api/uplink/projects/stockroom",{cache:"no-store",signal:AbortSignal.timeout(15000),...(body?{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});}
  catch{throw new Error("Stockroom could not be reached. Your form has been retained.");}
  let result;try{result=await response.json();}catch{throw new Error("Stockroom is unavailable on this server.");}
  if(!response.ok)throw new Error(result.error||"Stockroom request failed.");
  return result as StockroomRecord;
}
export const loadStockroom=()=>stockRequest();
export const saveStockroom=(revision:number,document:Stockroom)=>stockRequest({revision,document});
