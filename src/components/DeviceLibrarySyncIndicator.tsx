import {syncDeviceLibrary,useDeviceLibraryStatus} from "../deviceLibrarySync";
export default function DeviceLibrarySyncIndicator(){
  const {status,message}=useDeviceLibraryStatus();
  return <div className="flex items-center gap-2 text-[10px] text-[var(--color-text-muted)]" role="status">
    <span>{status==="synced"?"User library synced":status==="saving"?"Saving user library…":status==="loading"?"Loading user library…":message||"User library not synced"}</span>
    {(status==="error"||status==="offline")&&<button type="button" className="text-blue-600 underline" onClick={()=>void syncDeviceLibrary()}>Retry</button>}
  </div>;
}
