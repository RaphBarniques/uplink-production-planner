import {useId,useLayoutEffect,useRef,type ReactNode} from "react";
import "./WorkspaceDialog.css";
/** Native modal top layer keeps secondary forms readable without expanding lists. */
export default function WorkspaceDialog({title,onClose,children,wide=false,closeDisabled=false}:{title:string;onClose:()=>void;children:ReactNode;wide?:boolean;closeDisabled?:boolean}){
  const ref=useRef<HTMLDialogElement>(null),id=useId();
  useLayoutEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
  return <dialog ref={ref} className={"workspace-dialog"+(wide?" workspace-dialog-wide":"")} aria-labelledby={id} onCancel={e=>{e.preventDefault();if(!closeDisabled)onClose();}} onKeyDown={e=>e.stopPropagation()}>
    <div className="workspace-dialog-inner"><header className="workspace-dialog-heading"><h2 id={id}>{title}</h2><button type="button" disabled={closeDisabled} onClick={onClose} aria-label={"Close "+title}>Close</button></header>{children}</div>
  </dialog>;
}
