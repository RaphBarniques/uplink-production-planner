import {useSchematicStore} from "../store";
import {useSyncStatus,syncLabel} from "../projectSync";
import {useDeviceLibraryStatus} from "../deviceLibrarySync";
import "./SyncHeader.css";
/** The only normal sync status, covering project and account-wide device library. */
export default function SyncHeader(){
  const link=useSchematicStore(s=>s.sharedProject),status=useSyncStatus(),library=useDeviceLibraryStatus();
  const projectError=["offline","conflict","error"].includes(status.status),libraryError=["offline","error"].includes(library.status);
  const warning=projectError||libraryError;
  const text=projectError?syncLabel(status.status):libraryError?"Library sync failed":status.status==="saving"||library.status==="saving"?"Saving…":library.status==="loading"?"Syncing…":link?(status.status==="local"?"Syncing…":"Synced"):"Local draft";
  const reason=[projectError?status.error||syncLabel(status.status):"",libraryError?library.message||"Device library synchronization failed.":""].filter(Boolean).join(" · ");
  return <span className={"sync-header-state"+(warning?" sync-header-warning":"")} role="status" aria-live="polite" title={reason||text}><span className="sync-header-dot" aria-hidden="true"/>{text}{warning&&reason&&<span className="sync-header-reason">{reason}</span>}</span>;
}
