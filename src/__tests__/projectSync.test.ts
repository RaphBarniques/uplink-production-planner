import { beforeAll,beforeEach,describe,expect,it,vi } from "vitest";
import type { SchematicFile } from "../types";
let s:typeof import("../store").useSchematicStore;
let sync:typeof import("../projectSync");
let remote:{id:string;revision:number;name:string;updatedAt:string;document:SchematicFile};
let offline=false;
let puts=0;
const id="12345678-1234-1234-1234-123456789012";
beforeAll(async()=>{
  const values=new Map<string,string>();
  vi.stubGlobal("localStorage",{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)});
  vi.stubGlobal("navigator",{onLine:true});
  s=(await import("../store")).useSchematicStore;
  sync=await import("../projectSync");
});
beforeEach(()=>{
  s.getState().newSchematic();s.getState().setSchematicName("Event");
  const doc=s.getState().exportToJSON();
  remote={id,revision:1,name:"Event",updatedAt:"2026-12-25T00:00:00Z",document:structuredClone(doc)};
  s.getState().setSharedProject({...remote,fingerprint:sync.fingerprint(doc)});
  offline=false;puts=0;
  vi.stubGlobal("fetch",async(_url:string,options:RequestInit)=>{
    if(offline)throw new Error("offline");
    if(options.method==="PUT"){puts++;const b=JSON.parse(String(options.body));if(b.revision!==remote.revision)return Response.json({error:"Conflict",current:remote},{status:409});remote={...remote,revision:remote.revision+1,document:b.document,name:b.document.name};}
    return Response.json(remote);
  });
});
describe("shared sync",()=>{
  it("pushes edits, records revision, and doesn't keep writing unchanged snapshots",async()=>{
    s.getState().setSchematicName("Edited");
    expect(await sync.syncNow()).toBe(true);expect(remote.document.name).toBe("Edited");expect(s.getState().sharedProject?.revision).toBe(2);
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
  it("reconciles a committed upload whose response was lost",async()=>{
    s.getState().setSchematicName("Saved already");remote={...remote,revision:2,document:structuredClone(s.getState().exportToJSON())};
    expect(await sync.syncNow()).toBe(true);expect(puts).toBe(0);expect(s.getState().sharedProject?.revision).toBe(2);
  });
});
