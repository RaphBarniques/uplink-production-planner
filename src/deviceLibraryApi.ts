import type { DeviceLibraryDocument,DeviceLibraryRecord } from "./deviceLibraryData";
export class DeviceLibraryError extends Error {status:number;constructor(message:string,status:number){super(message);this.status=status;}}
async function request(body?:{revision:number;document:DeviceLibraryDocument}):Promise<DeviceLibraryRecord>{
  let response:Response;
  try{response=await fetch("/api/uplink/projects/device-library",{cache:"no-store",signal:AbortSignal.timeout(15000),...(body?{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});}
  catch{throw new DeviceLibraryError("Offline — device library changes remain on this device.",0);}
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data?.document)throw new DeviceLibraryError(data?.error??"Device library unavailable.",response.status);
  return data;
}
export const loadDeviceLibrary=()=>request();
export const saveDeviceLibrary=(revision:number,document:DeviceLibraryDocument)=>request({revision,document});
