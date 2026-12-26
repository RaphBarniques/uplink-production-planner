import {loadDeviceLibrary} from "./deviceLibraryApi";
import type {DeviceLibraryRecord} from "./deviceLibraryData";
import { backupIndexPage, readSharedProject, type SharedProjectMeta, type SharedProject } from "./sharedProjects";
import { loadStockroom, type StockroomRecord } from "./stockroomApi";
const maxBytes=50*1024*1024;
export interface WorkspaceBackup {format:"uplink-workspace";version:1;exportedAt:string;projects:SharedProject[];stockroom:StockroomRecord;deviceLibrary:DeviceLibraryRecord}
export async function exportWorkspaceBackup(progress:(message:string)=>void):Promise<WorkspaceBackup>{
  async function index(){
    const records:SharedProjectMeta[]=[];let cursor="";
    for(;;){const page=await backupIndexPage(cursor);records.push(...page.projects);if(!page.next)return records;if(page.next===cursor)throw new Error("Invalid backup cursor.");cursor=page.next;}
  }
  const first=await index(),stockroom=await loadStockroom(),deviceLibrary=await loadDeviceLibrary(),projects:SharedProject[]=[];
  let bytes=new Blob([JSON.stringify(stockroom),JSON.stringify(deviceLibrary)]).size;
  for(const meta of first){
    progress("Downloading "+(projects.length+1)+" / "+first.length+" projects…");
    const p=await readSharedProject(meta.id);
    if(p.revision!==meta.revision)throw new Error("A project changed during export. Finish synchronization and try again.");
    bytes+=new Blob([JSON.stringify(p)]).size;
    if(bytes>maxBytes)throw new Error("Workspace exceeds 50 MB. Export individual projects or use the self-hosted SQLite backup command.");
    projects.push(p);
  }
  progress("Verifying revisions…");
  const last=await index(),currentStock=await loadStockroom(),currentLibrary=await loadDeviceLibrary();
  if(JSON.stringify(first.map(p=>[p.id,p.revision]))!==JSON.stringify(last.map(p=>[p.id,p.revision]))||currentStock.revision!==stockroom.revision||currentLibrary.revision!==deviceLibrary.revision)throw new Error("Workspace changed during export. Try again when edits have synchronized.");
  return {format:"uplink-workspace",version:1,exportedAt:new Date().toISOString(),projects,stockroom,deviceLibrary};
}
export function downloadWorkspaceBackup(backup:WorkspaceBackup){
  const url=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="uplink-workspace-"+backup.exportedAt.slice(0,10)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
