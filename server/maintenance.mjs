import {validDeviceLibrary} from "./device-library.mjs";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { openProjectDb } from "./sqlite-adapter.mjs";
const owner="selfhost-owner";
const max=50*1024*1024;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const string=(v,max=1000)=>typeof v==="string"&&v.length<=max;
const id=v=>string(v,120)&&v.length>0;
const unique=values=>new Set(values.map(x=>x.id)).size===values.length;
function validateBackup(bundle){
  assert(bundle?.format==="uplink-workspace"&&bundle.version===1&&Array.isArray(bundle.projects)&&bundle.stockroom,"Unsupported workspace backup.");
  assert(bundle.projects.every(p=>p&&/^[a-f0-9-]{36}$/.test(p.id)&&["project","template"].includes(p.kind??"project")&&Number.isSafeInteger(p.revision)&&p.revision>=1&&string(p.updatedAt,100)&&p.document&&Number.isInteger(p.document.version)&&Array.isArray(p.document.nodes)&&Array.isArray(p.document.edges)&&string(p.document.name,250)&&p.document.name.trim()&&Buffer.byteLength(JSON.stringify({document:p.document,revision:p.revision}))<=1500000)&&unique(bundle.projects),"Invalid or duplicate project in backup.");
  const s=bundle.stockroom,d=s.document;
  assert(Number.isSafeInteger(s.revision)&&s.revision>=0&&(s.updatedAt===null||string(s.updatedAt,100))&&d?.version===1&&Array.isArray(d.items)&&Array.isArray(d.cases)&&d.items.length<=5000&&d.cases.length<=1000,"Invalid Stockroom record.");
  assert(d.items.every(i=>i&&id(i.id)&&string(i.name,250)&&i.name.trim()&&string(i.category,30)&&string(i.length,80)&&string(i.owner,250)&&string(i.location,250)&&string(i.caseId,120)&&string(i.notes)&&Number.isInteger(i.quantity)&&i.quantity>=0&&i.quantity<=100000)&&unique(d.items)&&d.cases.every(c=>c&&id(c.id)&&string(c.name,250)&&c.name.trim()&&string(c.location,250)&&string(c.notes))&&unique(d.cases),"Invalid Stockroom item or case.");
  assert(s.revision>0||(!d.items.length&&!d.cases.length),"Unversioned Stockroom contains data.");
  assert(Buffer.byteLength(JSON.stringify({document:d,revision:s.revision}))<=1500000,"Stockroom too large.");
  if(bundle.deviceLibrary!==undefined){
    const l=bundle.deviceLibrary;
    assert(l&&Number.isSafeInteger(l.revision)&&l.revision>=0&&(l.updatedAt===null||string(l.updatedAt,100))&&validDeviceLibrary(l.document)&&Buffer.byteLength(JSON.stringify({document:l.document,revision:l.revision}))<=1500000,"Invalid device library record.");
    assert(l.revision>0||(!l.document.templates.length&&!l.document.deleted.length&&!l.document.customTypes),"Unversioned device library contains data.");
  }
  return bundle;
}
export function restoreWorkspace(bundle,filename){
  validateBackup(bundle);
  mkdirSync(dirname(filename),{recursive:true});
  openProjectDb(filename).close();
  const db=new DatabaseSync(filename);
  db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
  try{
    assert(db.prepare("SELECT COUNT(*) AS n FROM shared_projects").get().n===0&&db.prepare("SELECT COUNT(*) AS n FROM stockroom").get().n===0&&db.prepare("SELECT COUNT(*) AS n FROM device_library").get().n===0,"Destination is not empty. No data was replaced. Restore into a fresh volume.");
    const insert=db.prepare("INSERT INTO shared_projects(id,owner_id,name,revision,document,updated_at,kind) VALUES(?,?,?,?,?,?,?)");
    for(const p of bundle.projects)insert.run(p.id,owner,p.document.name.trim(),p.revision,JSON.stringify(p.document),p.updatedAt,p.kind??"project");
    const s=bundle.stockroom;
    if(s.revision>0)db.prepare("INSERT INTO stockroom(owner_id,revision,document,updated_at) VALUES(?,?,?,?)").run(owner,s.revision,JSON.stringify(s.document),s.updatedAt??bundle.exportedAt??new Date().toISOString());
    const l=bundle.deviceLibrary;
    if(l?.revision>0)db.prepare("INSERT INTO device_library(owner_id,revision,document,updated_at) VALUES(?,?,?,?)").run(owner,l.revision,JSON.stringify(l.document),l.updatedAt??bundle.exportedAt??new Date().toISOString());
    db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e;}finally{db.close();}
  return bundle.projects.length;
}
export function backupSqlite(filename,destination){
  assert(existsSync(filename),"Database does not exist.");
  assert(!existsSync(destination),"Backup destination already exists.");
  mkdirSync(dirname(destination),{recursive:true});
  const db=new DatabaseSync(filename,{readOnly:true});
  try{db.exec("PRAGMA busy_timeout=5000");db.prepare("VACUUM INTO ?").run(destination);}finally{db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname)){
  try{
    const [command,file]=process.argv.slice(2),db=process.env.UPLINK_DB||"/data/projects.sqlite";
    assert(file&&["backup","restore"].includes(command),"Usage: node server/maintenance.mjs backup /path/new.sqlite | restore /path/workspace.json");
    if(command==="backup"){backupSqlite(db,resolve(file));console.log("Consistent SQLite backup written to "+file);}
    else{assert(statSync(file).size<=max+1024*1024,"Workspace file too large.");const bundle=JSON.parse(readFileSync(file,"utf8"));const n=restoreWorkspace(bundle,db);console.log("Restored "+n+" projects/templates the Stockroom and the user device library.");}
  }catch(e){console.error(e.message);process.exitCode=1;}
}
