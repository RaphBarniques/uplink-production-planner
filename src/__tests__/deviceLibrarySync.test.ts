import {beforeAll,beforeEach,describe,expect,it,vi} from "vitest";
import {emptyDeviceLibrary,type DeviceLibraryRecord} from "../deviceLibraryData";
import type {DeviceTemplate} from "../types";
const values=new Map<string,string>();
let store:typeof import("../store");
let sync:typeof import("../deviceLibrarySync");
let remote:DeviceLibraryRecord,puts=0,fail=false;
const device=(id:string,label=id):DeviceTemplate=>({id,deviceType:"custom",label,ports:[]});
beforeAll(async()=>{
  vi.stubGlobal("localStorage",{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)});
  vi.stubGlobal("navigator",{onLine:true});
  store=await import("../store");sync=await import("../deviceLibrarySync");
});
beforeEach(()=>{
  values.clear();store.reloadCustomTemplatesFromStorage();
  remote={revision:0,updatedAt:null,document:emptyDeviceLibrary()};puts=0;fail=false;
  vi.stubGlobal("fetch",async(_url:string,options:RequestInit)=>{
    if(fail)throw new Error("offline");
    if(options.method==="PUT"){
      puts++;const body=JSON.parse(String(options.body));
      if(body.revision!==remote.revision)return Response.json({error:"Conflict"},{status:409});
      remote={revision:remote.revision+1,updatedAt:"2026-12-26",document:body.document};
    }
    return Response.json(remote);
  });
});
describe("device library synchronization",()=>{
  it("migrates local templates and pulls onto a fresh browser without needing a project",async()=>{
    store.useSchematicStore.getState().addCustomTemplate(device("a"));
    expect(await sync.syncDeviceLibrary()).toBe(true);expect(remote.document.templates).toEqual([device("a")]);expect(puts).toBe(1);
    values.clear();store.reloadCustomTemplatesFromStorage();
    expect(await sync.syncDeviceLibrary()).toBe(true);expect(store.currentLocalDeviceTemplates()).toEqual([device("a")]);expect(puts).toBe(1);
    expect(await sync.syncDeviceLibrary()).toBe(true);expect(puts).toBe(1);
  });
  it("retains offline updates then uploads them on reconnect",async()=>{
    store.useSchematicStore.getState().addCustomTemplate(device("a"));await sync.syncDeviceLibrary();
    store.useSchematicStore.getState().updateCustomTemplate("a",device("a","New name"));fail=true;
    expect(await sync.syncDeviceLibrary()).toBe(false);expect(store.currentLocalDeviceTemplates()[0].label).toBe("New name");
    fail=false;expect(await sync.syncDeviceLibrary()).toBe(true);expect(remote.document.templates[0].label).toBe("New name");
  });
  it("does not resurrect deleted templates through import or a stale device",async()=>{
    store.useSchematicStore.getState().addCustomTemplate(device("a"));await sync.syncDeviceLibrary();
    store.useSchematicStore.getState().removeCustomTemplate("a");
    store.useSchematicStore.getState().importCustomTemplates([device("a")]);expect(store.currentLocalDeviceTemplates()).toEqual([]);
    await sync.syncDeviceLibrary();expect(remote.document.deleted).toEqual(["a"]);
    values.clear();store.reloadCustomTemplatesFromStorage();store.useSchematicStore.getState().addCustomTemplate(device("a"));
    await sync.syncDeviceLibrary();expect(store.currentLocalDeviceTemplates()).toEqual([]);expect(remote.document.templates).toEqual([]);
  });
});
