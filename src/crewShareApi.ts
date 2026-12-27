import type {ProductionStage} from "./production";
export type CrewLink={id:string;stage:ProductionStage;stages:ProductionStage[];createdAt:string;expiresAt:string;revokedAt:string|null;token:string|null};
async function request<T>(projectId:string,method="GET",body?:unknown,id?:string):Promise<T>{
  const response=await fetch("/api/uplink/projects/"+encodeURIComponent(projectId)+"/crew-links"+(id?"/"+encodeURIComponent(id):""),{method,cache:"no-store",signal:AbortSignal.timeout(15000),...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||"Could not manage crew links.");return data as T;
}
export const listCrewLinks=(id:string)=>request<{links:CrewLink[]}>(id);
export const createCrewLinks=(id:string,stages:ProductionStage[],days:number,mode:"combined"|"separate")=>request<{links:CrewLink[]}>(id,"POST",{stages,days,mode});
export const revokeCrewLink=(projectId:string,id:string)=>request<{revoked:boolean}>(projectId,"DELETE",undefined,id);
