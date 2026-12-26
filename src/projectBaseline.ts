import type { SchematicFile } from "./types";
type Base={id:string;revision:number;hash:string;document:SchematicFile};
const memory=new Map<string,Base>();
let dbPromise:Promise<IDBDatabase>|undefined;
function db():Promise<IDBDatabase>{
  if(typeof indexedDB==="undefined")return Promise.reject(new Error("No local database"));
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    const req=indexedDB.open("uplink-sync-baselines",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("baselines",{keyPath:"id"});
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error("Local database blocked"));
  });
  return dbPromise;
}
/** Store only the last confirmed snapshot per project. No credentials stored. */
export function rememberBaseline(id:string,revision:number,hash:string,document:SchematicFile){
  const old=memory.get(id);if(old&&old.revision>revision)return;
  const value={id,revision,hash,document:structuredClone(document)};
  memory.set(id,value);
  void db().then(database=>{
    const tx=database.transaction("baselines","readwrite");const table=tx.objectStore("baselines");const req=table.get(id);
    req.onsuccess=()=>{if(!req.result||req.result.revision<=revision)table.put(value);};
  }).catch(()=>{});
}
export async function getBaseline(id:string,revision:number,hash:string|undefined):Promise<SchematicFile|null>{
  if(!hash)return null;
  const existing=memory.get(id);if(existing?.revision===revision&&existing.hash===hash)return existing.document;
  try{
    const database=await db();const result=await new Promise<Base|undefined>((resolve,reject)=>{const req=database.transaction("baselines","readonly").objectStore("baselines").get(id);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    if(result?.revision===revision&&result.hash===hash)return result.document;
  }catch{/* older devices can still use explicit conflict recovery */}
  return null;
}
