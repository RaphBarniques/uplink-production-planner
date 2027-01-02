import {test} from "node:test";
import assert from "node:assert/strict";
import {crewApi,crewLinksApi} from "./crew-api.mjs";
import {projectApi} from "./project-api.mjs";
import {openProjectDb} from "./sqlite-adapter.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const directory=mkdtempSync(join(tmpdir(),"uplink-db-"));
const path=join(directory,"test.sqlite");
const root="https://planner.test/api/uplink/projects";
function request(db,method,path="",owner="owner-a",body,headers={}){
  return projectApi(new Request(root+path,{method,headers:{"Content-Type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),db,owner,crewLinksApi);
}
const doc={version:44,name:"LAN event",nodes:[],edges:[],production:{version:1,manualItems:[{id:"x",name:"Cable",quantity:10}],issues:[],assignments:{},sources:[]}};
test("shared projects survive restarts, enforce owner access and reject stale saves atomically",async()=>{
  let db=openProjectDb(path);
  try {
    let r=await request(db,"POST","","owner-a",{document:doc});
    assert.equal(r.status,201);
    const p=await r.json(), suffix="/"+p.id;
    assert.equal(p.revision,1);
    assert.equal((await request(db,"GET",suffix,null)).status,401);
    assert.equal((await request(db,"GET",suffix,"owner-b")).status,404);
    assert.equal((await (await request(db,"GET","","owner-b")).json()).projects.length,0);
    const fromPhone=structuredClone(doc);fromPhone.production.assignments.x={counts:{packing:4}};
    const [first,second]=await Promise.all([request(db,"PUT",suffix,"owner-a",{document:fromPhone,revision:1}),request(db,"PUT",suffix,"owner-a",{document:{...doc,name:"Stale"},revision:1})]);
    assert.deepEqual([first.status,second.status].sort(),[200,409]);
    const winner=first.status===200?fromPhone:{...doc,name:"Stale"};
    const winnerMeta=await (first.status===200?first:second).json();
    assert.equal(winnerMeta.revision,2);
    const conflict=await (first.status===409?first:second).json();assert.equal(conflict.current.revision,2);
    assert.equal((await request(db,"PUT",suffix,"owner-b",{document:doc,revision:2})).status,404);
    assert.equal((await request(db,"POST","","owner-a",{document:doc},{origin:"https://unrelated.example"})).status,403);
    assert.equal((await request(db,"POST","","owner-a",{document:{name:"invalid"}})).status,400);
    assert.equal((await request(db,"POST","","owner-a",{document:{...doc,extra:"x".repeat(1500000)}})).status,413);
    db.close();
    db=openProjectDb(path);
    const saved=await (await request(db,"GET",suffix)).json();
    assert.equal(saved.revision,2);assert.deepEqual(saved.document,winner);
    assert.equal((await (await request(db,"GET")).json()).projects.length,1);
  }finally{db.close();rmSync(directory,{recursive:true,force:true});}
});

test("stockroom persists independently of projects and uses owner-scoped optimistic writes",async()=>{
  const db=openProjectDb(":memory:");
  const doc={version:1,items:[{id:"hdmi",name:"HDMI",cableKind:"HDMI",category:"Cable",quantity:8,length:"5 m",owner:"Company",location:"Closet A / Bin 03",caseId:"box",notes:""}],cases:[{id:"box",name:"Box 03",location:"Closet A",notes:""}]};
  try{
    assert.equal((await request(db,"GET","/stockroom",null)).status,401);
    assert.equal((await (await request(db,"GET","/stockroom")).json()).revision,0);
    const results=await Promise.all([request(db,"PUT","/stockroom","owner-a",{revision:0,document:doc}),request(db,"PUT","/stockroom","owner-a",{revision:0,document:{...doc,items:[]}})]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    const r=await (await request(db,"GET","/stockroom")).json();assert.equal(r.revision,1);
    const put=await request(db,"PUT","/stockroom","owner-a",{revision:1,document:doc});assert.equal(put.status,200);
    assert.deepEqual((await (await request(db,"GET","/stockroom")).json()).document,doc);
    const withDevice={...doc,owners:[{name:"Uplink Prod",type:"company"},{name:"Raphaël",type:"personal"}],items:[...doc.items,{...doc.items[0],id:"camera",name:"Camera",category:"Equipment",template:{id:"model-camera",label:"Camera",deviceType:"camera",ports:[]}}]};
    assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:2,document:withDevice})).status,200);
    assert.deepEqual((await (await request(db,"GET","/stockroom")).json()).document,withDevice);
    assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:3,document:{...withDevice,owners:[{name:"Uplink Prod",type:"company"},{name:"uplink prod",type:"personal"}]}})).status,400);
    assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:3,document:{...withDevice,items:[{...withDevice.items[1],template:{ports:"invalid"}}]}})).status,400);
    assert.equal((await (await request(db,"GET","/stockroom","owner-b")).json()).revision,0);
    assert.equal((await (await request(db,"GET")).json()).projects.length,0);
    assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:2,document:doc},{origin:"https://other.test"})).status,403);
  }finally{db.close();}
});

test("templates are private immutable snapshots, and polling skips unchanged documents",async()=>{
  const db=openProjectDb(":memory:");
  try{
    const result=await request(db,"POST","","owner-a",{document:doc,kind:"template"});
    assert.equal(result.status,201);const template=await result.json();
    assert.equal(template.kind,"template");
    assert.equal((await request(db,"GET","/"+template.id,"owner-b")).status,404);
    assert.equal((await request(db,"PUT","/"+template.id,"owner-a",{document:{...doc,name:"Overwrite"},revision:1})).status,409);
    const unchanged=await (await request(db,"GET","/"+template.id+"?since=1")).json();
    assert.equal(unchanged.unchanged,true);assert.equal(unchanged.document,undefined);
    const full=await (await request(db,"GET","/"+template.id+"?since=0")).json();
    assert.deepEqual(full.document,doc);
    const project=await (await request(db,"POST","","owner-a",{document:{...doc,name:"New event"}})).json();
    assert.equal(project.kind,"project");assert.notEqual(project.id,template.id);
    const projects=(await (await request(db,"GET")).json()).projects;
    assert.equal(projects.length,2);
    assert.deepEqual(new Set(projects.map(x=>x.kind)),new Set(["project","template"]));
  }finally{db.close();}
});

test("device library is shared per owner, revision checked and deletion markers permanent",async()=>{
  const db=openProjectDb(":memory:");
  const endpoint="/device-library",template={id:"custom-camera",label:"Custom camera",deviceType:"custom",ports:[]};
  const document={version:1,templates:[template],deleted:[]};
  try{
    assert.equal((await request(db,"GET",endpoint,null)).status,401);
    assert.equal((await (await request(db,"GET",endpoint)).json()).revision,0);
    const results=await Promise.all([request(db,"PUT",endpoint,"owner-a",{revision:0,document}),request(db,"PUT",endpoint,"owner-a",{revision:0,document})]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.deepEqual((await (await request(db,"GET",endpoint)).json()).document,document);
    assert.equal((await (await request(db,"GET",endpoint,"owner-b")).json()).revision,0);
    assert.equal((await request(db,"PUT",endpoint,"owner-a",{revision:1,document},{origin:"https://other.test"})).status,403);
    assert.equal((await request(db,"PUT",endpoint,"owner-a",{revision:1,document:{...document,templates:[]}})).status,400);
    const removed={version:1,templates:[],deleted:[template.id]};
    assert.equal((await request(db,"PUT",endpoint,"owner-a",{revision:1,document:removed})).status,200);
    assert.equal((await request(db,"PUT",endpoint,"owner-a",{revision:2,document})).status,400);
    assert.deepEqual((await (await request(db,"GET",endpoint)).json()).document,removed);
  }finally{db.close();}
});

test("crew links limit access to a single phase, keep history, and handle concurrent updates",async()=>{
  const db=openProjectDb(":memory:");
  const project={...doc,production:{...doc.production,manualItems:[{id:"a",name:"HDMI",category:"Cable",quantity:2,length:"10 m",location:"Stage",notes:"Private note"},{id:"b",name:"Tripod",category:"Equipment",quantity:1,location:"Booth"}]}};
  try{
    const p=await (await request(db,"POST","","owner-a",{document:project})).json(),path="/"+p.id+"/crew-links";
    assert.equal((await request(db,"GET",path,null)).status,401);
    assert.equal((await request(db,"POST",path,"owner-b",{stage:"packing",days:7})).status,404);
    assert.equal((await request(db,"POST",path,"owner-a",{stage:"all",days:7})).status,400);
    const r=await request(db,"POST",path,"owner-a",{stage:"packing",days:7});assert.equal(r.status,201);
    const link=await r.json();assert.match(link.token,/^[a-f0-9]{64}$/);
    const links=await (await request(db,"GET",path)).json();assert.equal(links.links.length,1);assert.equal(links.links[0].token,link.token);
    assert.deepEqual(links.links[0].stages,["packing"]);
    const guest=(method="GET",body,token=link.token,headers={})=>crewApi(new Request("https://planner.test/api/uplink/crew",{method,headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),db);
    assert.equal((await guest("GET",undefined,"bad")).status,401);
    const view=await (await guest()).json();assert.equal(view.project,"LAN event");assert.equal(view.items.length,2);
    assert.equal(JSON.stringify(view).includes("Private note"),false);assert.equal(JSON.stringify(view).includes(link.token),false);assert.equal(view.stage,"packing");
    const a=view.items.find(i=>i.name==="HDMI"),b=view.items.find(i=>i.name==="Tripod");
    assert.equal(a.room,"Stage");assert.equal(a.containers[0].name,"Unassigned box");
    assert.equal((await guest("POST",{key:a.key,expected:0,done:1,name:""})).status,400);
    assert.equal((await guest("POST",null)).status,400);
    assert.equal((await guest("POST",{key:a.key,expected:0,done:3,name:"Alex"})).status,409);
    assert.equal((await guest("POST",{key:a.key,expected:0,done:1,name:"Alex"},link.token,{origin:"https://other.test"})).status,403);
    const changes=await Promise.all([guest("POST",{key:a.key,expected:0,done:1,name:"Alex"}),guest("POST",{key:b.key,expected:0,done:1,name:"Sam"})]);assert.deepEqual(changes.map(x=>x.status),[200,200]);
    assert.equal((await guest("POST",{key:a.key,expected:0,done:2,name:"Alex"})).status,409);
    const updated=await (await guest()).json();assert.equal(updated.items.find(i=>i.key===a.key).lastChecked.name,"Alex");assert.equal(updated.items.find(i=>i.key===b.key).done,1);
    const saved=await (await request(db,"GET","/"+p.id)).json();assert.equal(saved.document.production.crewActivity.length,2);
    const teardownLink=await (await request(db,"POST",path,"owner-a",{stage:"teardown",days:1})).json();
    assert.deepEqual((await (await guest("GET",undefined,teardownLink.token)).json()).items,[]);
    db.prepare("UPDATE crew_links SET expires_at=? WHERE id=?").bind("2000-01-01T00:00:00Z",teardownLink.id).run();
    assert.equal((await guest("GET",undefined,teardownLink.token)).status,404);
    assert.equal((await request(db,"DELETE",path+"/"+link.id,"owner-b")).status,404);
    assert.equal((await request(db,"DELETE",path+"/"+link.id)).status,200);
    assert.equal((await guest()).status,404);
  }finally{db.close();}
});

test("recoverable scoped links, atomic batch creation, organizer updates and crew reports",async()=>{
  const db=openProjectDb(":memory:");
  const project={...doc,production:{...doc.production,manualItems:[{id:"x",name:"Camera",category:"Equipment",quantity:2,location:"Booth",notes:"Organizer only"}]}};
  try{
    const p=await (await request(db,"POST","","owner-a",{document:project})).json(), path="/"+p.id+"/crew-links";
    const create=async(stages,mode)=>(await (await request(db,"POST",path,"owner-a",{stages,mode,days:7})).json()).links;
    const [both]=await create(["packing","setup"],"combined");
    const separate=await create(["teardown","return"],"separate");
    assert.deepEqual(both.stages,["packing","setup"]);assert.deepEqual(separate.map(x=>x.stages),[["teardown"],["return"]]);
    assert.equal(new Set([both.token,...separate.map(x=>x.token)]).size,3);
    const list=await (await request(db,"GET",path)).json();assert.equal(list.links.find(x=>x.id===both.id).token,both.token);
    assert.equal((await request(db,"GET",path,"owner-b")).status,404);
    const guest=(stage,body,token=both.token)=>crewApi(new Request("https://planner.test/api/uplink/crew?stage="+stage,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(body?{body:JSON.stringify({...body,stage})}:{})}),db);
    const view=await (await guest("packing")).json();assert.deepEqual(view.allowedStages,["packing","setup"]);assert.equal(view.stage,"packing");assert.equal((await guest("return")).status,403);
    const item=view.items[0];
    assert.equal((await guest("setup",{name:"Jamie",key:item.key,action:"check",expected:0,done:1})).status,409);
    assert.equal((await guest("return",{name:"Jamie",key:item.key,action:"report",quantity:1,type:"Missing",note:"Lost",reportId:"a".repeat(36)})).status,403);
    const report={name:"Jamie",key:item.key,action:"report",quantity:1,type:"Damaged",note:"Cracked housing",reportId:crypto.randomUUID()};
    assert.equal((await guest("packing",{...report,quantity:9})).status,409);
    const [first,second]=await Promise.all([guest("packing",report),guest("packing",{name:"Casey",key:item.key,expected:0,done:1})]);assert.equal(first.status,200);assert.equal(second.status,200);
    assert.equal((await guest("packing",report)).status,200);
    const fresh=await (await guest("packing")).json();assert.equal(fresh.items[0].openIssues,1);assert.equal(fresh.items[0].done,1);assert.equal(JSON.stringify(fresh).includes("Cracked housing"),false);
    const saved=await (await request(db,"GET","/"+p.id)).json();assert.equal(saved.document.production.issues.length,1);assert.equal(saved.document.production.issues[0].reportedBy,"Jamie");assert.equal(saved.document.production.issues[0].note,"Cracked housing");
    // Simulate an organizer checklist event stored through the normal project endpoint.
    const data=saved.document.production,prior=data.crewActivity[0];
    data.crewActivity.push({...prior,id:crypto.randomUUID(),name:"Organizer",actor:"admin",from:1,to:2,at:new Date().toISOString()});
    data.assignments["manual:x"].counts.packing=2;
    assert.equal((await request(db,"PUT","/"+p.id,"owner-a",{document:saved.document,revision:saved.revision})).status,200);
    const adminView=await (await guest("packing")).json();assert.equal(adminView.items[0].lastChecked.actor,"admin");assert.equal(adminView.items[0].done,2);
    // Old hash-only records cannot be restored but remain usable.
    db.prepare("UPDATE crew_links SET stages=NULL,token=NULL WHERE id=?").bind(separate[0].id).run();
    const legacy=(await (await request(db,"GET",path)).json()).links.find(x=>x.id===separate[0].id);
    assert.equal(legacy.token,null);assert.deepEqual(legacy.stages,["teardown"]);assert.equal((await guest("teardown",undefined,separate[0].token)).status,200);
    assert.equal((await request(db,"DELETE",path+"/"+both.id)).status,200);assert.equal((await guest("packing")).status,404);
    assert.equal((await db.prepare("SELECT token FROM crew_links WHERE id=?").bind(both.id).first()).token,null);
  }finally{db.close();}
});

test("delete checks ownership and revision, removes crew links, and cannot resurrect a deleted project",async()=>{
  const db=openProjectDb(":memory:");
  try{
    const p=await (await request(db,"POST","","owner-a",{document:doc})).json(),path="/"+p.id;
    const link=await (await request(db,"POST",path+"/crew-links","owner-a",{stage:"packing",days:7})).json();
    assert.equal((await request(db,"DELETE",path,null,{revision:1})).status,401);
    assert.equal((await request(db,"DELETE",path,"owner-b",{revision:1})).status,404);
    assert.equal((await request(db,"DELETE",path,"owner-a",{revision:1},{origin:"https://other.test"})).status,403);
    assert.equal((await request(db,"PUT",path,"owner-a",{document:doc,revision:1})).status,200);
    assert.equal((await request(db,"DELETE",path,"owner-a",{revision:1})).status,409);
    assert.equal((await request(db,"DELETE",path,"owner-a",{revision:2})).status,200);
    assert.equal((await request(db,"GET",path)).status,404);
    assert.equal((await request(db,"PUT",path,"owner-a",{document:doc,revision:2})).status,404);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM crew_links WHERE project_id=?").bind(p.id).first()).n,0);
    assert.equal((await crewApi(new Request("https://planner.test/api/uplink/crew",{headers:{Authorization:"Bearer "+link.token}}),db)).status,404);
    const template=await (await request(db,"POST","","owner-a",{document:doc,kind:"template"})).json();
    assert.equal((await request(db,"DELETE","/"+template.id,"owner-a",{revision:1})).status,200);
  }finally{db.close();}
});

test("asset codes and physical kit numbers are unique and immutable",async()=>{
 const db=openProjectDb(":memory:");
 const item={id:"a",name:"Interface",category:"Equipment",quantity:1,length:"",owner:"Uplink",location:"",caseId:"",notes:"",reference:"UP0001",parts:[{number:2,name:"Power brick"}],nextPartNumber:3};
 const doc={version:1,cases:[],owners:[{name:"Uplink",type:"company",code:"UP"}],items:[item],referenceCounters:{UP:1}};
 try{
  assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:0,document:doc})).status,200);
  assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:1,document:{...doc,items:[item,{...item,id:"b"}]}})).status,400);
  assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:1,document:{...doc,items:[{...item,quantity:2}]}})).status,400);
  assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:1,document:{...doc,items:[]}})).status,200);
  assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:2,document:{...doc,items:[{...item,id:"b"}]}})).status,400);
  assert.equal((await request(db,"PUT","/stockroom","owner-a",{revision:2,document:{...doc,items:[{...item,id:"b",reference:"UP0002"}],referenceCounters:{UP:2}}})).status,200);
 }finally{db.close();}
});
