import {test} from "node:test";
import assert from "node:assert/strict";
import {projectApi} from "./project-api.mjs";
import {openProjectDb} from "./sqlite-adapter.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const directory=mkdtempSync(join(tmpdir(),"uplink-db-"));
const path=join(directory,"test.sqlite");
const root="https://planner.test/api/uplink/projects";
function request(db,method,path="",owner="owner-a",body,headers={}){
  return projectApi(new Request(root+path,{method,headers:{"Content-Type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),db,owner);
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
