import {crewView,crewUpdate} from "./crew-engine.generated.mjs";
const ROOT="/api/uplink/crew";
const STAGES=["packing","setup","teardown","return"];
const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
const fail=(error,status)=>reply({error},status);
const hash=async token=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,"0")).join("");
const crossOrigin=request=>request.headers.get("sec-fetch-site")==="cross-site"||(request.headers.get("origin")&&request.headers.get("origin")!==new URL(request.url).origin);
async function readSmall(request){
  if(!request.headers.get("content-type")?.startsWith("application/json"))throw Object.assign(new Error("Expected JSON."),{status:415});
  const reader=request.body?.getReader();if(!reader)throw Object.assign(new Error("Missing request."),{status:400});
  const chunks=[];let n=0;while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>4096){await reader.cancel();throw Object.assign(new Error("Request too large."),{status:413});}chunks.push(value);}
  const bytes=new Uint8Array(n);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw Object.assign(new Error("Invalid JSON."),{status:400});}
}
const fields="id, stage, created_at AS createdAt, expires_at AS expiresAt, revoked_at AS revokedAt";
export async function crewLinksApi(request,db,owner,projectId,linkId){
  try{
    if(!owner)return fail("Sign in to manage checklist links.",401);
    if(!db)return fail("Storage unavailable.",503);
    const p=await db.prepare("SELECT id FROM shared_projects WHERE id=? AND owner_id=? AND kind='project'").bind(projectId,owner).first();
    if(!p)return fail("Project not found.",404);
    if(request.method==="GET"&&!linkId){
      const rows=await db.prepare("SELECT "+fields+" FROM crew_links WHERE owner_id=? AND project_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 100").bind(owner,projectId,new Date().toISOString()).all();
      return reply({links:rows.results});
    }
    if(crossOrigin(request))return fail("Cross-origin writes are not allowed.",403);
    if(request.method==="POST"&&!linkId){
      const body=await readSmall(request);
      if(!STAGES.includes(body?.stage)||![1,3,7,14,30].includes(body?.days))return fail("Choose a phase and valid expiration.",400);
      const now=new Date().toISOString(),active=await db.prepare("SELECT COUNT(*) AS n FROM crew_links WHERE owner_id=? AND project_id=? AND revoked_at IS NULL AND expires_at>?").bind(owner,projectId,now).first();
      if(active.n>=50)return fail("Revoke an existing link before creating more.",409);
      const id=crypto.randomUUID(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
      const expiresAt=new Date(Date.now()+body.days*86400000).toISOString();
      await db.prepare("INSERT INTO crew_links (id,token_hash,owner_id,project_id,stage,created_at,expires_at) VALUES (?,?,?,?,?,?,?)").bind(id,await hash(token),owner,projectId,body.stage,now,expiresAt).run();
      return reply({id,stage:body.stage,createdAt:now,expiresAt,revokedAt:null,token},201);
    }
    if(request.method==="DELETE"&&linkId){
      const result=await db.prepare("UPDATE crew_links SET revoked_at=? WHERE id=? AND owner_id=? AND project_id=? AND revoked_at IS NULL").bind(new Date().toISOString(),linkId,owner,projectId).run();
      return result.meta.changes===1?reply({revoked:true}):fail("Link not found.",404);
    }
    return fail("Method not allowed.",405);
  }catch(e){if(e.status)return fail(e.message,e.status);console.error("Crew link management:",e.message);return fail("Could not manage checklist links.",500);}
}
export const crewApiPath=ROOT;
export async function crewApi(request,db){
  if(!db)return fail("Storage unavailable.",503);
  if(!["GET","POST"].includes(request.method))return fail("Method not allowed.",405);
  if(request.method==="POST"&&crossOrigin(request))return fail("Cross-origin writes are not allowed.",403);
  const token=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!token)return fail("This checklist link is invalid or expired.",401);
  try{
    const tokenHash=await hash(token);
    const link=await db.prepare("SELECT id, owner_id, project_id, stage, expires_at FROM crew_links WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?").bind(tokenHash,new Date().toISOString()).first();
    if(!link||!STAGES.includes(link.stage))return fail("This checklist link is invalid, expired or revoked.",404);
    const body=request.method==="POST"?await readSmall(request):null;
    const name=typeof body?.name==="string"?body.name.trim():"";
    if(request.method==="POST"&&(!body||!name||name.length>80||/[\x00-\x1f\x7f]/.test(name)||typeof body.key!=="string"||body.key.length>64||!Number.isSafeInteger(body.expected)||!Number.isSafeInteger(body.done)))return fail("Enter your name and a valid quantity.",400);
    for(let attempt=0;attempt<4;attempt++){
      const row=await db.prepare("SELECT revision,document FROM shared_projects WHERE id=? AND owner_id=? AND kind='project'").bind(link.project_id,link.owner_id).first();
      if(!row)return fail("This project is no longer available.",404);
      const doc=JSON.parse(row.document);
      const view=()=>({...crewView(doc,link.stage),expiresAt:link.expires_at,revision:row.revision});
      if(!body)return reply(view());
      const updated=crewUpdate(doc,link.stage,body.key,body.expected,body.done,name,crypto.randomUUID(),new Date().toISOString());
      if(updated.error)return reply({error:updated.error,...view()},409);
      if(updated.unchanged)return reply(view());
      const json=JSON.stringify(updated.document);
      if(new TextEncoder().encode(json).length>1480000)return fail("Project is too large for another update. Contact the organizer.",413);
      const now=new Date().toISOString();
      const result=await db.prepare("UPDATE shared_projects SET document=?,updated_at=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND kind='project' AND EXISTS (SELECT 1 FROM crew_links WHERE id=? AND token_hash=? AND revoked_at IS NULL AND expires_at>?)").bind(json,now,link.project_id,link.owner_id,row.revision,link.id,tokenHash,now).run();
      if(result.meta.changes===1)return reply({...crewView(updated.document,link.stage),expiresAt:link.expires_at,revision:row.revision+1});
      const active=await db.prepare("SELECT id FROM crew_links WHERE id=? AND revoked_at IS NULL AND expires_at>?").bind(link.id,new Date().toISOString()).first();
      if(!active)return fail("This checklist link is invalid, expired or revoked.",404);
    }
    return fail("Checklist is busy. Refresh and retry.",409);
  }catch(e){if(e.status)return fail(e.message,e.status);console.error("Crew checklist:",e.message);return fail("Checklist unavailable. Contact the organizer.",500);}
}
