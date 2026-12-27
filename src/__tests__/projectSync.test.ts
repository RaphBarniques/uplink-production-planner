import { beforeAll,beforeEach,describe,expect,it,vi } from "vitest";
import type { SchematicFile } from "../types";
let s:typeof import("../store").useSchematicStore;
let sync:typeof import("../projectSync");
let remote:{id:string;revision:number;name:string;updatedAt:string;document:SchematicFile};
let offline=false;
let puts=0;
let id="12345678-1234-1234-1234-123456789012";
let serial=0;
beforeAll(async()=>{
  const values=new Map<string,string>();
  vi.stubGlobal("localStorage",{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)});
  vi.stubGlobal("navigator",{onLine:true});
  s=(await import("../store")).useSchematicStore;
  sync=await import("../projectSync");
});
beforeEach(()=>{
  id="12345678-1234-1234-1234-"+String(++serial).padStart(12,"0");
  s.getState().newSchematic();s.getState().setSchematicName("Event");
  const doc=s.getState().exportToJSON();
  remote={id,revision:1,name:"Event",updatedAt:"2026-12-25T00:00:00Z",document:structuredClone(doc)};
  s.getState().setSharedProject({...remote,fingerprint:sync.fingerprint(doc)});
  offline=false;puts=0;
  vi.stubGlobal("fetch",async(_url:string,options:RequestInit)=>{
    if(offline)throw new Error("offline");
    if(options.method==="PUT"){puts++;const b=JSON.parse(String(options.body));if(b.revision!==remote.revision)return Response.json({error:"Conflict",current:remote},{status:409});remote={...remote,revision:remote.revision+1,document:b.document,name:b.document.name};}
    if(options.method!=="PUT"&&_url.endsWith("?since="+remote.revision))return Response.json({id:remote.id,revision:remote.revision,name:remote.name,updatedAt:remote.updatedAt,unchanged:true});
    return Response.json(remote);
  });
});
describe("shared sync",()=>{
  it("pushes edits, records revision, and doesn't keep writing unchanged snapshots",async()=>{
    s.getState().setSchematicName("Edited");
    expect(await sync.syncNow()).toBe(true);expect(remote.document.name).toBe("Edited");expect(s.getState().sharedProject?.revision).toBe(2);
    expect(await sync.syncNow()).toBe(true);expect(puts).toBe(1);
  });
  it("synchronizes project event details without changing production rows",async()=>{
    const prod=structuredClone(s.getState().production);
    s.getState().setTitleBlock({...s.getState().titleBlock,venue:"Main Hall",date:"2027-01-15",showName:"Winter LAN",company:"Uplink"});
    expect(await sync.syncNow()).toBe(true);
    expect(remote.document.titleBlock).toMatchObject({venue:"Main Hall",date:"2027-01-15",showName:"Winter LAN",company:"Uplink"});
    expect(remote.document.production).toEqual(prod);
    expect(await sync.syncNow()).toBe(true);expect(puts).toBe(1);
  });
  it("pulls newer revision when local snapshot is unchanged",async()=>{
    remote={...remote,revision:2,name:"Phone edit",document:{...remote.document,name:"Phone edit"}};
    expect(await sync.syncNow()).toBe(true);expect(s.getState().schematicName).toBe("Phone edit");expect(puts).toBe(0);
  });
  it("preserves local changes and remote revision on conflict",async()=>{
    s.getState().setSchematicName("Laptop edit");remote={...remote,revision:2,document:{...remote.document,name:"Phone edit"}};
    expect(await sync.syncNow()).toBe(false);expect(sync.useSyncStatus.getState().status).toBe("conflict");expect(s.getState().schematicName).toBe("Laptop edit");expect(puts).toBe(0);
  });
  it("retries local edits after loss of connectivity",async()=>{
    s.getState().setSchematicName("Offline edit");offline=true;
    expect(await sync.syncNow()).toBe(false);expect(sync.useSyncStatus.getState().status).toBe("offline");
    offline=false;expect(await sync.syncNow()).toBe(true);expect(remote.document.name).toBe("Offline edit");
  });
  it("preserves the synchronization baseline through local autosave hydration",()=>{
    const hash=sync.fingerprint(s.getState().exportToJSON());
    s.getState().saveToLocalStorage();
    expect(s.getState().loadFromLocalStorage()).toBe(true);
    expect(s.getState().sharedProject?.fingerprint).toBe(hash);
    expect(sync.fingerprint(s.getState().exportToJSON())).toBe(hash);
  });
  it("merges independent checklist edits using a confirmed baseline",async()=>{
    const data=s.getState().production;
    s.getState().setProduction({...data,manualItems:[{id:"a",name:"HDMI",quantity:5,category:"Cable",length:"5 m",location:"Booth",notes:""},{id:"b",name:"SDI",quantity:4,category:"Cable",length:"10 m",location:"Booth",notes:""}]});
    remote.document=structuredClone(s.getState().exportToJSON());
    s.getState().setSharedProject({...remote,fingerprint:sync.fingerprint(remote.document)});
    expect(await sync.syncNow()).toBe(true);
    const p=s.getState().production;
    s.getState().setProduction({...p,assignments:{"manual:a":{sourceId:"company",excluded:false,signature:JSON.stringify(["HDMI","Cable","5 m"]),counts:{packing:3}}}});
    remote={...remote,revision:2,document:{...remote.document,production:{...remote.document.production!,assignments:{"manual:b":{sourceId:"company",excluded:false,signature:JSON.stringify(["SDI","Cable","10 m"]),counts:{packing:2}}}}}};
    expect(await sync.syncNow()).toBe(true);expect(puts).toBe(1);
    expect(remote.document.production!.assignments["manual:a"].counts?.packing).toBe(3);
    expect(remote.document.production!.assignments["manual:b"].counts?.packing).toBe(2);
    expect(s.getState().production.assignments["manual:b"].counts?.packing).toBe(2);
  });
  it("reconciles a committed upload whose response was lost",async()=>{
    s.getState().setSchematicName("Saved already");remote={...remote,revision:2,document:structuredClone(s.getState().exportToJSON())};
    expect(await sync.syncNow()).toBe(true);expect(puts).toBe(0);expect(s.getState().sharedProject?.revision).toBe(2);
  });
});

it("merges an independent crew report with organizer checklist progress",async()=>{
  const {mergeChecklistEdits}=await import("../syncMerge");
  const base=s.getState().exportToJSON();
  const prod=base.production!;
  const issue={id:"report-a",rowIds:["manual:x"],item:"HDMI",source:"Company",location:"Booth",quantity:1,type:"Damaged" as const,stage:"packing" as const,note:"Connector bent",createdAt:"2026-12-27T00:00:00Z",resolvedAt:null,reportedBy:"Alex"};
  const local={...base,production:{...prod,assignments:{"manual:x":{signature:"x",counts:{packing:1}}},crewActivity:[{id:"event-a",name:"Organizer",actor:"admin" as const,stage:"packing" as const,rowIds:["manual:x"],item:"HDMI",from:0,to:1,at:"2026-12-27T00:00:01Z"}]}};
  const remote={...base,production:{...prod,issues:[issue]}};
  const merged=mergeChecklistEdits(base,local,remote);
  expect(merged?.production?.issues).toEqual([issue]);
  expect(merged?.production?.assignments["manual:x"].counts?.packing).toBe(1);
  expect(merged?.production?.crewActivity?.[0].actor).toBe("admin");
});

it("deleting the open saved project detaches the browser draft and clears it",async()=>{
  vi.stubGlobal("fetch",async(_url:string,options:RequestInit)=>{expect(options.method).toBe("DELETE");expect(JSON.parse(String(options.body)).revision).toBe(1);return Response.json({deleted:true});});
  await sync.removeSyncProject(remote);
  expect(s.getState().sharedProject).toBeNull();
  expect(s.getState().schematicName).toBe("Untitled Schematic");
});
it("stale deletion leaves the open project untouched",async()=>{
  vi.stubGlobal("fetch",async()=>Response.json({error:"Project changed",current:{...remote,revision:2}},{status:409}));
  await expect(sync.removeSyncProject(remote)).rejects.toThrow("Project changed");
  expect(s.getState().sharedProject?.id).toBe(remote.id);
  expect(s.getState().schematicName).toBe("Event");
});
