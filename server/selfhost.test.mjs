import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,writeFileSync,rmSync,mkdirSync,existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createAuth } from "./selfhost-auth.mjs";
import { backupSqlite,restoreWorkspace } from "./maintenance.mjs";
import { openProjectDb } from "./sqlite-adapter.mjs";
import { projectApi } from "./project-api.mjs";
const fixture={version:44,name:"LAN event",nodes:[],edges:[],production:{version:1,manualItems:[],issues:[],assignments:{},sources:[]}};
const id="01234567-89ab-cdef-0123-456789abcdef";
const stockroom={revision:3,updatedAt:"2026-12-25T00:00:00Z",document:{version:1,items:[{id:"hdmi",name:"HDMI cable",category:"Cable",quantity:5,length:"10m",owner:"Company",location:"Closet",caseId:"",notes:""}],cases:[]}};
const deviceLibrary={revision:2,updatedAt:"2026-12-25T00:00:00Z",document:{version:1,templates:[{id:"custom-a",label:"My camera",deviceType:"custom",ports:[]}],deleted:["custom-old"]}};
const backup={format:"uplink-workspace",version:1,exportedAt:"2026-12-25T00:00:00Z",projects:[{id,revision:5,kind:"template",name:fixture.name,updatedAt:"2026-12-25T00:00:00Z",document:fixture}],stockroom,deviceLibrary};
test("login validates credentials, rate-limits failures, applies secure cookie and rejects cross-origin writes",async()=>{
 let time=1000;
 const auth=createAuth({username:"uplink",password:"testing-unique-password",publicOrigin:"https://planner.example",now:()=>time});
 const login=(pw,origin="https://planner.example")=>auth.handle(new Request("https://planner.example/auth/login",{method:"POST",headers:{origin,"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({username:"uplink",password:pw,next:"//evil.example"})}));
 assert.equal((await login("testing-unique-password","https://evil.example")).status,403);
 for(let i=0;i<5;i++)assert.equal((await login("bad")).status,401);
 assert.equal((await login("testing-unique-password")).status,429);
 time+=60001;
 const success=await login("testing-unique-password");
 assert.equal(success.status,303);assert.equal(success.headers.get("location"),"/");
 const cookie=success.headers.get("set-cookie");
 assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);assert.match(cookie,/Secure/);
 const token=cookie.split(";")[0],req=new Request("https://planner.example/",{headers:{cookie:token}});
 assert.equal(auth.authenticated(req),true);
 const logout=await auth.handle(new Request("https://planner.example/auth/logout",{method:"POST",headers:{origin:"https://planner.example",cookie:token}}));
 assert.equal(logout.status,303);assert.equal(auth.authenticated(req),false);
});
test("portable restore preserves revisions and owner, refuses nonempty DB, and live SQLite backup is consistent",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"uplink-restore-")),path=join(dir,"app.sqlite"),snapshot=join(dir,"backup.sqlite");
 try{
  assert.equal(restoreWorkspace(backup,path),1);
  const {deviceLibrary:_,...legacy}=backup;assert.equal(restoreWorkspace(legacy,join(dir,"legacy.sqlite")),1);
  assert.throws(()=>restoreWorkspace(backup,path),/not empty/);
  assert.throws(()=>restoreWorkspace({...backup,projects:[backup.projects[0],backup.projects[0]]},join(dir,"bad.sqlite")),/duplicate/);
  assert.equal(existsSync(join(dir,"bad.sqlite")),false);
  const db=openProjectDb(path);
  try{
   const get=async(suffix,owner="selfhost-owner")=>projectApi(new Request("https://planner.example/api/uplink/projects"+suffix),db,owner);
   const p=await (await get("/"+id)).json();assert.equal(p.kind,"template");assert.equal(p.revision,5);assert.deepEqual(p.document,fixture);
   assert.equal((await get("/"+id,"someone-else")).status,404);
   assert.deepEqual(await (await get("/stockroom")).json(),stockroom);
   assert.deepEqual(await (await get("/device-library")).json(),deviceLibrary);
   const ix=await (await get("/backup-index")).json();assert.equal(ix.projects.length,1);assert.equal(ix.projects[0].id,id);assert.equal((await (await get("/backup-index","someone-else")).json()).projects.length,0);
   backupSqlite(path,snapshot);
   assert.throws(()=>backupSqlite(path,snapshot),/already exists/);
   const copy=openProjectDb(snapshot);try{assert.equal((await copy.prepare("SELECT revision FROM shared_projects WHERE id=?").bind(id).first()).revision,5);assert.equal((await copy.prepare("SELECT revision FROM device_library WHERE owner_id=?").bind("selfhost-owner").first()).revision,2);}finally{copy.close();}
  }finally{db.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("self-host HTTP server protects assets and APIs, persists saved project after process restart",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"uplink-http-")),db=join(dir,"db.sqlite"),assets=join(dir,"dist");
 mkdirSync(assets);writeFileSync(join(assets,"index.html"),"<h1>Planner</h1>");writeFileSync(join(assets,"crew.html"),"<h1>Crew checklist</h1>");
 let child;
 async function start(){
  child=spawn(process.execPath,["server/selfhost.mjs"],{env:{...process.env,UPLINK_PASSWORD:"testing-unique-password",UPLINK_USERNAME:"uplink",UPLINK_DB:db,UPLINK_STATIC:assets,UPLINK_PUBLIC_ORIGIN:"",PORT:"0"},stdio:["ignore","pipe","pipe"]});
  return await new Promise((resolve,reject)=>{let output="",errors="";child.stderr.on("data",d=>errors+=d);child.stdout.on("data",d=>{output+=d;const m=output.match(/listening on (\d+)/);if(m)resolve("http://127.0.0.1:"+m[1]);});child.once("exit",code=>reject(new Error("Server exited "+code+": "+errors)));});
 }
 async function stop(){if(child&&child.exitCode===null){child.kill("SIGTERM");await once(child,"exit");}child=null;}
 async function login(base){const r=await fetch(base+"/auth/login",{method:"POST",redirect:"manual",headers:{origin:base,"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({username:"uplink",password:"testing-unique-password",next:"/"})});assert.equal(r.status,303);return r.headers.get("set-cookie").split(";")[0];}
 try{
  let base=await start();
  assert.equal((await fetch(base+"/healthz")).status,200);
  assert.equal((await fetch(base+"/",{redirect:"manual"})).status,303);
  assert.equal((await fetch(base+"/api/uplink/projects")).status,401);
  assert.equal((await fetch(base+"/crew")).status,200);
  assert.equal((await fetch(base+"/crew.html",{redirect:"manual"})).status,303);
  assert.equal((await fetch(base+"/api/uplink/crew")).status,401);
  let cookie=await login(base);
  assert.equal((await fetch(base+"/",{headers:{cookie}})).status,200);
  const r=await fetch(base+"/api/uplink/projects",{method:"POST",headers:{cookie,origin:base,"content-type":"application/json"},body:JSON.stringify({document:fixture})});assert.equal(r.status,201);const p=await r.json();
  assert.equal((await fetch(base+"/api/uplink/projects",{method:"POST",headers:{cookie,origin:"https://evil.example","content-type":"application/json"},body:JSON.stringify({document:fixture})})).status,403);
  await stop();base=await start();
  assert.equal((await fetch(base+"/api/uplink/projects",{headers:{cookie}})).status,401);
  cookie=await login(base);
  assert.deepEqual((await (await fetch(base+"/api/uplink/projects/"+p.id,{headers:{cookie}})).json()).document,fixture);
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
