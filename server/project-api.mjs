import {emptyDeviceLibrary,validDeviceLibrary} from "./device-library.mjs";
// Identical API semantics on D1 (Sites) and on self-hosted SQLite.
const ROOT = "/api/uplink/projects";
const MAX = 1500000;
const reply = (body, status=200) => Response.json(body, {status, headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const fail = (error, status) => reply({error},status);
async function readJson(request) {
  if(!request.headers.get("content-type")?.startsWith("application/json")) throw Object.assign(new Error("Expected JSON."),{status:415});
  if(Number(request.headers.get("content-length"))>MAX) throw Object.assign(new Error("Project exceeds 1.5 MB. Export a local JSON file instead."),{status:413});
  const reader=request.body?.getReader(); const chunks=[]; let bytes=0;
  if(!reader) throw Object.assign(new Error("Missing project."),{status:400});
  while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX){await reader.cancel();throw Object.assign(new Error("Project exceeds 1.5 MB. Export a local JSON file instead."),{status:413});}chunks.push(value);}
  const all=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
  let body;try{body=JSON.parse(new TextDecoder().decode(all));}catch{throw Object.assign(new Error("Invalid project JSON."),{status:400});}
  return body;
}
async function readDocument(request) {
  const body=await readJson(request);
  const doc=body?.document;
  if(!doc || !Number.isInteger(doc.version) || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges) || typeof doc.name!=="string" || !doc.name.trim() || doc.name.length>250)
    throw Object.assign(new Error("Invalid schematic. A name, version, nodes and edges are required."),{status:400});
  return {doc,revision:body.revision,kind:body.kind};
}
const META = "id, name, revision, updated_at AS updatedAt, kind";
export async function projectApi(request,db,owner,crewLinksApi) {
  const url=new URL(request.url);
  if(!owner)return fail("Sign in to access shared projects.",401);
  if(!db)return fail("Shared storage is not configured.",503);
  const crewMatch=url.pathname.match(/^\/api\/uplink\/projects\/([a-f0-9-]{36})\/crew-links(?:\/([a-f0-9-]{36}))?$/);
  if(crewMatch)return crewLinksApi?crewLinksApi(request,db,owner,crewMatch[1],crewMatch[2]):fail("Crew links require the self-hosted planner.",501);
  if(url.pathname===ROOT+"/device-library")return deviceLibraryApi(request,db,owner);
  if(url.pathname===ROOT+"/stockroom")return stockroomApi(request,db,owner);
  if(url.pathname===ROOT+"/backup-index"){
    if(request.method!=="GET")return fail("Method not allowed.",405);
    const after=url.searchParams.get("after")??"";
    if(after&&!/^[a-f0-9-]{36}$/.test(after))return fail("Invalid backup cursor.",400);
    try{const result=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? AND id>? ORDER BY id LIMIT 100").bind(owner,after).all();return reply({projects:result.results,next:result.results.length===100?result.results.at(-1).id:null});}
    catch(error){return fail("Backup index unavailable.",500);}
  }

  const match=url.pathname.match(/^\/api\/uplink\/projects(?:\/([a-f0-9-]{36}))?$/);
  if(!match)return fail("Not found.",404);
  const id=match[1];
  const method=request.method;
  if(method==="POST"||method==="PUT"||method==="DELETE"){
    const origin=request.headers.get("origin");
    if(request.headers.get("sec-fetch-site")==="cross-site" || (origin&&origin!==url.origin))return fail("Cross-origin writes are not allowed.",403);
  }
  try {
    if(method==="GET"&&!id){
      const result=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? ORDER BY updated_at DESC LIMIT 500").bind(owner).all();
      return reply({projects:result.results});
    }
    if(method==="GET"&&id){
      // A polling client only needs the document if the revision changed.
      const since=url.searchParams.get("since");
      if(since!==null){
        const meta=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? AND id=?").bind(owner,id).first();
        if(!meta)return fail("Project not found.",404);
        if(String(meta.revision)===since)return reply({...meta,unchanged:true});
      }
      const row=await db.prepare("SELECT "+META+", document FROM shared_projects WHERE owner_id=? AND id=?").bind(owner,id).first();
      if(!row)return fail("Project not found.",404);
      return reply({...row,document:JSON.parse(row.document)});
    }
    if(method==="POST"&&!id){
      const {doc,kind:requestedKind}=await readDocument(request);const kind=requestedKind??"project";
      if(kind!=="project"&&kind!=="template")return fail("Invalid project kind.",400);
      const projectId=crypto.randomUUID(),updatedAt=new Date().toISOString(),name=doc.name.trim();
      await db.prepare("INSERT INTO shared_projects (id,owner_id,name,revision,document,updated_at,kind) VALUES (?,?,?,1,?,?,?)").bind(projectId,owner,name,JSON.stringify(doc),updatedAt,kind).run();
      return reply({id:projectId,name,revision:1,updatedAt,kind},201);
    }
    if(method==="DELETE"&&id){
      const body=await readJson(request),revision=body?.revision;
      if(!Number.isInteger(revision)||revision<1)return fail("A valid base revision is required.",400);
      const result=await db.prepare("DELETE FROM shared_projects WHERE owner_id=? AND id=? AND revision=?").bind(owner,id,revision).run();
      if(result.meta.changes===1)return reply({deleted:true});
      const current=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? AND id=?").bind(owner,id).first();
      return current?reply({error:"Project changed. Refresh and confirm deletion again.",current},409):fail("Project not found.",404);
    }
    if(method==="PUT"&&id){
      const {doc,revision}=await readDocument(request);
      if(!Number.isInteger(revision)||revision<1)return fail("A valid base revision is required.",400);
      const updatedAt=new Date().toISOString(),name=doc.name.trim();
      const result=await db.prepare("UPDATE shared_projects SET name=?,document=?,updated_at=?,revision=revision+1 WHERE owner_id=? AND id=? AND revision=? AND kind='project'").bind(name,JSON.stringify(doc),updatedAt,owner,id,revision).run();
      if(result.meta.changes!==1){
        const current=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? AND id=?").bind(owner,id).first();
        if(current?.kind==="template")return fail("Templates are snapshots. Create a project from the template to edit it.",409);
        return current?reply({error:"A newer revision exists. Open the latest version or save your local changes as a separate project.",current},409):fail("Project not found.",404);
      }
      return reply({id,name,revision:revision+1,updatedAt,kind:"project"});
    }
    return fail("Method not allowed.",405);
  } catch(error) {
    if(error.status)return fail(error.message,error.status);
    console.error("Shared project API:",error.message);
    return fail("Shared storage error. Your local document has not been changed.",500);
  }
}
export const projectApiPath=ROOT;

async function stockroomApi(request,db,owner){
  const url=new URL(request.url);
  try{
    if(request.method==="GET"){
      const row=await db.prepare("SELECT revision, document, updated_at AS updatedAt FROM stockroom WHERE owner_id=?").bind(owner).first();
      return reply(row?{...row,document:JSON.parse(row.document)}:{revision:0,updatedAt:null,document:{version:1,items:[],cases:[]}});
    }
    if(request.method!=="PUT")return fail("Method not allowed.",405);
    const origin=request.headers.get("origin");
    if(request.headers.get("sec-fetch-site")==="cross-site"||(origin&&origin!==url.origin))return fail("Cross-origin writes are not allowed.",403);
    const body=await readJson(request),doc=body?.document,rev=body?.revision;
    if(!Number.isInteger(rev)||rev<0||!doc||doc.version!==1||!Array.isArray(doc.items)||!Array.isArray(doc.cases)||doc.items.length>5000||doc.cases.length>1000)return fail("Invalid Stockroom document.",400);
    const validText=(v,max=1000)=>typeof v==="string"&&v.length<=max;
    const validID=v=>validText(v,120)&&v.length>0;
    const unique=values=>new Set(values.map(x=>x.id)).size===values.length;
    if(doc.owners!==undefined&&(!Array.isArray(doc.owners)||doc.owners.length>1000||!doc.owners.every(o=>o&&validText(o.name,250)&&o.name.trim()&&["company","personal","loan","rental","other"].includes(o.type)&&(o.code===undefined||/^[A-Z]{2,4}$/.test(o.code)))||new Set(doc.owners.map(o=>o.name.trim().toLowerCase())).size!==doc.owners.length))return fail("Invalid Stockroom owners.",400);
    if(!doc.items.every(i=>i&&(!i.template||(typeof i.template==="object"&&validText(i.template.label,250)&&validText(i.template.deviceType,120)&&Array.isArray(i.template.ports)&&i.template.ports.length<=1000&&(!i.template.id||validID(i.template.id))))&&(i.cableKind===undefined||validText(i.cableKind,250))&&validID(i.id)&&validText(i.name,250)&&i.name.trim()&&validText(i.category,30)&&validText(i.length,80)&&validText(i.owner,250)&&validText(i.location,250)&&validText(i.caseId,120)&&validText(i.notes)&&Number.isInteger(i.quantity)&&i.quantity>=0&&i.quantity<=100000)||!unique(doc.items)||!doc.cases.every(c=>c&&validID(c.id)&&validText(c.name,250)&&c.name.trim()&&validText(c.location,250)&&validText(c.notes))||!unique(doc.cases))return fail("Invalid Stockroom item or case.",400);
    const codes=(doc.owners??[]).flatMap(o=>o.code?[o.code]:[]);
    const refs=doc.items.flatMap(i=>i.reference?[i.reference]:[]);
    const counters=doc.referenceCounters??{};
    if(new Set(codes).size!==codes.length||new Set(refs).size!==refs.length||typeof counters!=="object"||Array.isArray(counters)||Object.entries(counters).some(([k,v])=>!/^[A-Z]{2,4}$/.test(k)||!Number.isInteger(v)||v<0||v>99999999))return fail("Invalid or duplicate asset codes.",400);
    for(const i of doc.items){
      if(i.reference===undefined){if(i.parts!==undefined||i.nextPartNumber!==undefined)return fail("Parts require an asset reference.",400);continue;}
      const m=typeof i.reference==="string"&&i.reference.match(/^([A-Z]{2,4})([0-9]{4,8})$/);
      if(!m||i.quantity!==1||!(Number(m[2])>0)||!doc.owners?.some(o=>o.name.toLowerCase()===i.owner.toLowerCase()&&o.code===m[1])||!(counters[m[1]]>=Number(m[2]))||!Array.isArray(i.parts)||i.parts.length>100||!i.parts.every(p=>p&&Number.isInteger(p.number)&&p.number>=2&&p.number<=9999&&validText(p.name,100)&&p.name.trim())||new Set(i.parts.map(p=>p.number)).size!==i.parts.length||!Number.isInteger(i.nextPartNumber)||i.nextPartNumber<Math.max(2,...i.parts.map(p=>p.number+1))||i.nextPartNumber>10000)return fail("Invalid equipment reference or kit parts.",400);
    }
    if(rev>0){
      const old=await db.prepare("SELECT revision, document FROM stockroom WHERE owner_id=?").bind(owner).first();
      if(old?.revision===rev){
        const prior=JSON.parse(old.document);
        if(Object.entries(prior.referenceCounters??{}).some(([k,v])=>(counters[k]??-1)<v))return fail("Asset numbers cannot be reused.",400);
        for(const i of doc.items){const before=prior.items.find(x=>x.id===i.id);
          if(before?.reference&&(i.reference!==before.reference||i.owner!==before.owner||i.nextPartNumber<before.nextPartNumber))return fail("Existing asset references cannot change.",400);
          if(i.reference&&!before?.reference){const m=i.reference.match(/^([A-Z]+)([0-9]+)$/);if(Number(m[2])<=(prior.referenceCounters?.[m[1]]??0))return fail("Asset numbers cannot be reused.",400);}
          if(before?.reference&&i.parts.some(p=>!before.parts.some(x=>x.number===p.number)&&p.number<before.nextPartNumber))return fail("Part numbers cannot be reused.",400);
        }
        if((prior.owners??[]).some(o=>o.code&&!(doc.owners??[]).some(x=>x.name.toLowerCase()===o.name.toLowerCase()&&x.code===o.code)))return fail("Existing owner codes cannot change.",400);
      }
    }
    const updatedAt=new Date().toISOString(),json=JSON.stringify(doc);
    const result=rev===0?await db.prepare("INSERT INTO stockroom (owner_id,revision,document,updated_at) VALUES (?,1,?,?) ON CONFLICT(owner_id) DO NOTHING").bind(owner,json,updatedAt).run():await db.prepare("UPDATE stockroom SET revision=revision+1, document=?,updated_at=? WHERE owner_id=? AND revision=?").bind(json,updatedAt,owner,rev).run();
    if(result.meta.changes!==1)return fail("Stockroom has changed on another device. Reload before editing; your current form is retained.",409);
    return reply({revision:rev+1,updatedAt,document:doc});
  }catch(e){if(e.status)return fail(e.message,e.status);console.error("Stockroom API:",e.message);return fail("Stockroom storage unavailable.",500);}
}

async function deviceLibraryApi(request,db,owner){
  const url=new URL(request.url);
  try{
    if(request.method==="GET"){
      const row=await db.prepare("SELECT revision, document, updated_at AS updatedAt FROM device_library WHERE owner_id=?").bind(owner).first();
      return reply(row?{...row,document:JSON.parse(row.document)}:{revision:0,updatedAt:null,document:emptyDeviceLibrary()});
    }
    if(request.method!=="PUT")return fail("Method not allowed.",405);
    const origin=request.headers.get("origin");
    if(request.headers.get("sec-fetch-site")==="cross-site"||(origin&&origin!==url.origin))return fail("Cross-origin writes are not allowed.",403);
    const body=await readJson(request),doc=body?.document,rev=body?.revision;
    if(!Number.isSafeInteger(rev)||rev<0||!validDeviceLibrary(doc))return fail("Invalid device library.",400);
    // Deletion markers are permanent: stale project archives must never revive them.
    const current=await db.prepare("SELECT revision,document FROM device_library WHERE owner_id=?").bind(owner).first();
    if((current?.revision??0)!==rev)return fail("Device library changed. Retry synchronization.",409);
    if(current){
      const previous=JSON.parse(current.document);
      if(previous.deleted.some(id=>!doc.deleted.includes(id))||previous.templates.some(t=>!doc.templates.some(n=>(n.id??n.deviceType)===(t.id??t.deviceType))&&!doc.deleted.includes(t.id??t.deviceType)))return fail("Deletion markers must be retained.",400);
    }
    const updatedAt=new Date().toISOString(),json=JSON.stringify(doc);
    const result=rev===0?await db.prepare("INSERT INTO device_library (owner_id,revision,document,updated_at) VALUES (?,1,?,?) ON CONFLICT(owner_id) DO NOTHING").bind(owner,json,updatedAt).run():await db.prepare("UPDATE device_library SET revision=revision+1, document=?,updated_at=? WHERE owner_id=? AND revision=?").bind(json,updatedAt,owner,rev).run();
    if(result.meta.changes!==1)return fail("Device library changed. Retry synchronization.",409);
    return reply({revision:rev+1,updatedAt,document:doc});
  }catch(e){if(e.status)return fail(e.message,e.status);console.error("Device library API:",e.message);return fail("Device library storage unavailable.",500);}
}
