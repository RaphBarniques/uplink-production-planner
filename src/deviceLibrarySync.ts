import { create } from "zustand";
import { applySyncedDeviceLibrary,currentLocalDeviceTemplates,useSchematicStore } from "./store";
import { embeddedTypesFor } from "./documentTypes";
import { importUserTypes } from "./userTypes";
import { DeviceLibraryError,loadDeviceLibrary,saveDeviceLibrary } from "./deviceLibraryApi";
import { libraryBaselineKey,readLibraryBaseline,pendingDeviceDeletes,mergeDeviceLibrary,sameDeviceLibrary,type DeviceLibraryDocument } from "./deviceLibraryData";
type Status="loading"|"synced"|"saving"|"offline"|"error";
export const useDeviceLibraryStatus=create<{status:Status;message:string}>(()=>({status:"loading",message:""}));
const status=(status:Status,message="")=>useDeviceLibraryStatus.setState({status,message});
const snapshot=():DeviceLibraryDocument=>{
  const templates=currentLocalDeviceTemplates(),customTypes=embeddedTypesFor(templates);
  return {version:1,templates,deleted:[...new Set([...(readLibraryBaseline()?.document.deleted??[]),...pendingDeviceDeletes()])].sort(),...(customTypes?{customTypes}:{})};
};
let pending:Promise<boolean>|null=null;
let applying=false;
async function synchronize(){
  for(let attempt=0;attempt<3;attempt++){
    const base=readLibraryBaseline();
    const remote=await loadDeviceLibrary();
    const local=snapshot();
    const merged=mergeDeviceLibrary(base?.document??null,local,remote.document);
    try {
      const saved=sameDeviceLibrary(merged.document,remote.document)?remote:await saveDeviceLibrary(remote.revision,merged.document);
      // Preserve edits made while the PUT was in flight, including a new deletion.
      const latest=snapshot();
      const rebased=sameDeviceLibrary(local,latest)?merged:mergeDeviceLibrary(local,latest,saved.document);
      const changed=!sameDeviceLibrary(latest.templates,rebased.document.templates);
      applying=true;
      try{
        // Preserve referenced non-built-in connector/signal definitions on the new device.
        if(rebased.document.customTypes)importUserTypes(rebased.document.customTypes);
        if(changed)applySyncedDeviceLibrary(rebased.document.templates);
        localStorage.setItem(libraryBaselineKey,JSON.stringify(saved));
      }finally{applying=false;}
      if(merged.conflicts||rebased.conflicts)useSchematicStore.getState().addToast("Device library had overlapping edits. Conflicting device edits were preserved as recovered copies where possible.","info",6000);
      status(sameDeviceLibrary(rebased.document,saved.document)?"synced":"saving");
      return true;
    }catch(e){if(e instanceof DeviceLibraryError&&e.status===409)continue;throw e;}
  }
  throw new Error("Device library is busy on another device. Will retry automatically.");
}
export function syncDeviceLibrary():Promise<boolean>{
  if(pending)return pending;
  if(!navigator.onLine){status("offline","Device library offline · local changes retained");return Promise.resolve(false);}
  // Serialize tabs sharing the same browser cache where Web Locks is available.
  const run=()=>synchronize();
  const task:Promise<boolean>=(async()=>navigator.locks?await navigator.locks.request("uplink-device-library",run):await run())();
  pending=task.catch(e=>{status(e instanceof DeviceLibraryError&&e.status===0?"offline":"error",e instanceof Error?e.message:"Device library sync failed.");return false;}).finally(()=>{pending=null;});
  return pending!;
}
export function startDeviceLibrarySync(){
  let timer:ReturnType<typeof setTimeout>|undefined;
  const schedule=()=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>void syncDeviceLibrary(),750);};
  const unsubscribe=useSchematicStore.subscribe((s,p)=>{
    if(!applying&&s.customTemplates!==p.customTemplates){status("saving");schedule();}
  });
  const tick=()=>{if(document.visibilityState==="visible")void syncDeviceLibrary();};
  const interval=setInterval(tick,10000);
  window.addEventListener("online",tick);window.addEventListener("focus",tick);
  document.addEventListener("visibilitychange",tick);
  tick();
  return ()=>{unsubscribe();clearInterval(interval);if(timer)clearTimeout(timer);window.removeEventListener("online",tick);window.removeEventListener("focus",tick);document.removeEventListener("visibilitychange",tick);};
}
