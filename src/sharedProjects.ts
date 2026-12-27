import type { SchematicFile } from "./types";
export type ProjectKind="project"|"template";
export interface SharedProjectMeta { kind?: ProjectKind; id: string; name: string; revision: number; updatedAt: string }
export interface SharedProjectLink { id: string; revision: number; updatedAt: string; fingerprint?: string }
export interface SharedProject extends SharedProjectMeta { document: SchematicFile }
export function normalizeSharedProjectLink(value: unknown): SharedProjectLink|null {
  if(!value||typeof value!=="object")return null;
  const p=value as SharedProjectLink;
  return typeof p.id==="string"&&/^[a-f0-9-]{36}$/.test(p.id)&&Number.isInteger(p.revision)&&p.revision>0&&typeof p.updatedAt==="string"?{id:p.id,revision:p.revision,updatedAt:p.updatedAt,...(typeof p.fingerprint==="string"?{fingerprint:p.fingerprint}:{})}:null;
}
export class SharedProjectError extends Error {
  status:number;
  current?:SharedProjectMeta;
  constructor(message:string,status:number,current?:SharedProjectMeta){super(message);this.status=status;this.current=current;}
}
const ROOT="/api/uplink/projects";
async function request<T>(path:string,options?:RequestInit):Promise<T>{
  let result:Response;
  try{result=await fetch(ROOT+path,{...options,signal:AbortSignal.timeout(15000),cache:"no-store",headers:{"Content-Type":"application/json",...options?.headers}});}
  catch{throw new SharedProjectError("Cannot reach shared storage. Your project remains on this device.",0);}
  let body;
  try{body=await result.json();}catch{throw new SharedProjectError("Shared storage is not available on this server.",result.status);}
  if(!result.ok)throw new SharedProjectError(body.error||"Shared storage error.",result.status,body.current);
  return body as T;
}
export const listSharedProjects=()=>request<{projects:SharedProjectMeta[]}>("");
export const readSharedProject=(id:string)=>request<SharedProject>("/"+encodeURIComponent(id));
export const createSharedProject=(document:SchematicFile,kind:ProjectKind="project")=>request<SharedProjectMeta>("",{method:"POST",body:JSON.stringify({document,kind})});
export const readSharedProjectIfChanged=(id:string,revision:number)=>request<SharedProject|(SharedProjectMeta&{unchanged:true})>("/"+encodeURIComponent(id)+"?since="+revision);
export const updateSharedProject=(link:SharedProjectLink,document:SchematicFile)=>request<SharedProjectMeta>("/"+encodeURIComponent(link.id),{method:"PUT",body:JSON.stringify({revision:link.revision,document})});

export const backupIndexPage=(after="")=>request<{projects:SharedProjectMeta[];next:string|null}>("/backup-index?after="+encodeURIComponent(after));

export const deleteSharedProject=(id:string,revision:number)=>request<{deleted:boolean}>("/"+encodeURIComponent(id),{method:"DELETE",body:JSON.stringify({revision})});
