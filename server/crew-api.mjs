import {crewView,crewUpdate,crewReport} from "./crew-engine.generated.mjs";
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
const fields="id, stage, stages, token, created_at AS createdAt, expires_at AS expiresAt, revoked_at AS revokedAt";
const allowedStages=row=>{try{const selected=JSON.parse(row.stages);if(Array.isArray(selected)&&selected.length&&selected.every(s=>STAGES.includes(s)))return STAGES.filter(s=>selected.includes(s));}catch{/* legacy link */}return STAGES.includes(row.stage)?[row.stage]:[];};
const linkMeta=row=>({...row,stages:allowedStages(row)});

export async function crewLinksApi(request,db,owner,projectId,linkId){
  try{
    if(!owner)return fail("Sign in to manage checklist links.",401);
    if(!db)return fail("Storage unavailable.",503);
    const p=await db.prepare("SELECT id FROM shared_projects WHERE id=? AND owner_id=? AND kind='project'").bind(projectId,owner).first();
    if(!p)return fail("Project not found.",404);
    if(request.method==="GET"&&!linkId){
      const rows=await db.prepare("SELECT "+fields+" FROM crew_links WHERE owner_id=? AND project_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 100").bind(owner,projectId,new Date().toISOString()).all();
      return reply({links:rows.results.map(linkMeta)});
    }
    if(crossOrigin(request))return fail("Cross-origin writes are not allowed.",403);
    if(request.method==="POST"&&!linkId){
      const body=await readSmall(request);
      const legacy=typeof body?.stage==="string"&&!body.stages;
      const selection=legacy?[body.stage]:body?.stages;
      if(!Array.isArray(selection)||!selection.length||selection.some(s=>!STAGES.includes(s))||![1,3,7,14,30].includes(body?.days)||(!legacy&&!["combined","separate"].includes(body?.mode)))return fail("Choose checklist phases and a valid expiration.",400);
      const selected=STAGES.filter(s=>selection.includes(s)),sets=body.mode==="separate"?selected.map(s=>[s]):[selected];
      const now=new Date().toISOString(),expiresAt=new Date(Date.now()+body.days*86400000).toISOString();
      const links=await Promise.all(sets.map(async stages=>{
        const id=crypto.randomUUID(),token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
        return {id,stage:stages[0],stages,createdAt:now,expiresAt,revokedAt:null,token,tokenHash:await hash(token)};
      }));
      // A single conditional INSERT makes the entire batch atomic, including the active-link cap.
      const params=links.flatMap(l=>[l.id,l.tokenHash,owner,projectId,l.stage,JSON.stringify(l.stages),l.token,now,expiresAt]);
      const sql="WITH new_links(id,token_hash,owner_id,project_id,stage,stages,token,created_at,expires_at) AS (VALUES "+links.map(()=>"(?,?,?,?,?,?,?,?,?)").join(",")+") INSERT INTO crew_links (id,token_hash,owner_id,project_id,stage,stages,token,created_at,expires_at) SELECT * FROM new_links WHERE (SELECT COUNT(*) FROM crew_links WHERE owner_id=? AND project_id=? AND revoked_at IS NULL AND expires_at>?) + ? <= 50";
      const result=await db.prepare(sql).bind(...params,owner,projectId,now,links.length).run();
      if(result.meta.changes!==links.length)return fail("Revoke an existing link before creating more.",409);
      const publicLinks=links.map(({tokenHash,...l})=>l);
      return reply(legacy?publicLinks[0]:{links:publicLinks},201);
    }
    if(request.method==="DELETE"&&linkId){
      const result=await db.prepare("UPDATE crew_links SET revoked_at=?, token=NULL WHERE id=? AND owner_id=? AND project_id=? AND revoked_at IS NULL").bind(new Date().toISOString(),linkId,owner,projectId).run();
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
    const link=await db.prepare("SELECT id, owner_id, project_id, stage, stages, expires_at FROM crew_links WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?").bind(tokenHash,new Date().toISOString()).first();
    if(!link||!allowedStages(link).length)return fail("This checklist link is invalid, expired or revoked.",404);
    const body=request.method==="POST"?await readSmall(request):null;
    const phases=allowedStages(link),requested=request.method==="POST"?body?.stage:new URL(request.url).searchParams.get("stage");
    const stage=requested??phases[0];
    if(!phases.includes(stage))return fail("This link does not allow access to that phase.",403);
    const name=typeof body?.name==="string"?body.name.trim():"",action=body?.action??"check";
    if(request.method==="POST"&&(!body||!name||name.length>80||/[\x00-\x1f\x7f]/.test(name)||typeof body.key!=="string"||body.key.length>64||!["check","report"].includes(action)))return fail("Enter your name and select an item.",400);
    if(body&&action==="check"&&(!Number.isSafeInteger(body.expected)||!Number.isSafeInteger(body.done)))return fail("Enter a valid quantity.",400);
    if(body&&action==="report"&&(!["Missing","Damaged","Substitution","Other"].includes(body.type)||!Number.isSafeInteger(body.quantity)||body.quantity<1||typeof body.note!=="string"||!body.note.trim()||body.note.length>1000||typeof body.reportId!=="string"||!/^[a-f0-9-]{36}$/.test(body.reportId)))return fail("Enter an issue type, quantity and description (up to 1000 characters).",400);
    for(let attempt=0;attempt<4;attempt++){
      const row=await db.prepare("SELECT revision,document FROM shared_projects WHERE id=? AND owner_id=? AND kind='project'").bind(link.project_id,link.owner_id).first();
      if(!row)return fail("This project is no longer available.",404);
      const doc=JSON.parse(row.document);
      const view=()=>({...crewView(doc,stage),allowedStages:phases,expiresAt:link.expires_at,revision:row.revision});
      if(!body)return reply(view());
      const updated=action==="report"?crewReport(doc,stage,body.key,body.type,body.quantity,body.note.trim(),name,link.id+":"+body.reportId,new Date().toISOString()):crewUpdate(doc,stage,body.key,body.expected,body.done,name,crypto.randomUUID(),new Date().toISOString());
      if(updated.error)return reply({error:updated.error,...view()},409);
      if(updated.unchanged)return reply(view());
      const json=JSON.stringify(updated.document);
      if(new TextEncoder().encode(json).length>1480000)return fail("Project is too large for another update. Contact the organizer.",413);
      const now=new Date().toISOString();
      const result=await db.prepare("UPDATE shared_projects SET document=?,updated_at=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND kind='project' AND EXISTS (SELECT 1 FROM crew_links WHERE id=? AND token_hash=? AND revoked_at IS NULL AND expires_at>?)").bind(json,now,link.project_id,link.owner_id,row.revision,link.id,tokenHash,now).run();
      if(result.meta.changes===1)return reply({...crewView(updated.document,stage),allowedStages:phases,expiresAt:link.expires_at,revision:row.revision+1});
      const active=await db.prepare("SELECT id FROM crew_links WHERE id=? AND revoked_at IS NULL AND expires_at>?").bind(link.id,new Date().toISOString()).first();
      if(!active)return fail("This checklist link is invalid, expired or revoked.",404);
    }
    return fail("Checklist is busy. Refresh and retry.",409);
  }catch(e){if(e.status)return fail(e.message,e.status);console.error("Crew checklist:",e.message);return fail("Checklist unavailable. Contact the organizer.",500);}
}
