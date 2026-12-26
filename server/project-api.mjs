// Identical API semantics on D1 (Sites) and on self-hosted SQLite.
const ROOT = "/api/uplink/projects";
const MAX = 1500000;
const reply = (body, status=200) => Response.json(body, {status, headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const fail = (error, status) => reply({error},status);
async function readDocument(request) {
  if(!request.headers.get("content-type")?.startsWith("application/json")) throw Object.assign(new Error("Expected JSON."),{status:415});
  if(Number(request.headers.get("content-length"))>MAX) throw Object.assign(new Error("Project exceeds 1.5 MB. Export a local JSON file instead."),{status:413});
  const reader=request.body?.getReader(); const chunks=[]; let bytes=0;
  if(!reader) throw Object.assign(new Error("Missing project."),{status:400});
  while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX){await reader.cancel();throw Object.assign(new Error("Project exceeds 1.5 MB. Export a local JSON file instead."),{status:413});}chunks.push(value);}
  const all=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
  let body;try{body=JSON.parse(new TextDecoder().decode(all));}catch{throw Object.assign(new Error("Invalid project JSON."),{status:400});}
  const doc=body?.document;
  if(!doc || !Number.isInteger(doc.version) || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges) || typeof doc.name!=="string" || !doc.name.trim() || doc.name.length>250)
    throw Object.assign(new Error("Invalid schematic. A name, version, nodes and edges are required."),{status:400});
  return {doc,revision:body.revision};
}
const META = "id, name, revision, updated_at AS updatedAt";
export async function projectApi(request,db,owner) {
  const url=new URL(request.url);
  if(!owner)return fail("Sign in to access shared projects.",401);
  if(!db)return fail("Shared storage is not configured.",503);
  const match=url.pathname.match(/^\/api\/uplink\/projects(?:\/([a-f0-9-]{36}))?$/);
  if(!match)return fail("Not found.",404);
  const id=match[1];
  const method=request.method;
  if(method==="POST"||method==="PUT"){
    const origin=request.headers.get("origin");
    if(request.headers.get("sec-fetch-site")==="cross-site" || (origin&&origin!==url.origin))return fail("Cross-origin writes are not allowed.",403);
  }
  try {
    if(method==="GET"&&!id){
      const result=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? ORDER BY updated_at DESC LIMIT 500").bind(owner).all();
      return reply({projects:result.results});
    }
    if(method==="GET"&&id){
      const row=await db.prepare("SELECT "+META+", document FROM shared_projects WHERE owner_id=? AND id=?").bind(owner,id).first();
      if(!row)return fail("Project not found.",404);
      return reply({...row,document:JSON.parse(row.document)});
    }
    if(method==="POST"&&!id){
      const {doc}=await readDocument(request);const projectId=crypto.randomUUID(),updatedAt=new Date().toISOString(),name=doc.name.trim();
      await db.prepare("INSERT INTO shared_projects (id,owner_id,name,revision,document,updated_at) VALUES (?,?,?,1,?,?)").bind(projectId,owner,name,JSON.stringify(doc),updatedAt).run();
      return reply({id:projectId,name,revision:1,updatedAt},201);
    }
    if(method==="PUT"&&id){
      const {doc,revision}=await readDocument(request);
      if(!Number.isInteger(revision)||revision<1)return fail("A valid base revision is required.",400);
      const updatedAt=new Date().toISOString(),name=doc.name.trim();
      const result=await db.prepare("UPDATE shared_projects SET name=?,document=?,updated_at=?,revision=revision+1 WHERE owner_id=? AND id=? AND revision=?").bind(name,JSON.stringify(doc),updatedAt,owner,id,revision).run();
      if(result.meta.changes!==1){
        const current=await db.prepare("SELECT "+META+" FROM shared_projects WHERE owner_id=? AND id=?").bind(owner,id).first();
        return current?reply({error:"A newer revision exists. Open the latest version or save your local changes as a separate project.",current},409):fail("Project not found.",404);
      }
      return reply({id,name,revision:revision+1,updatedAt});
    }
    return fail("Method not allowed.",405);
  } catch(error) {
    if(error.status)return fail(error.message,error.status);
    console.error("Shared project API:",error.message);
    return fail("Shared storage error. Your local document has not been changed.",500);
  }
}
export const projectApiPath=ROOT;
