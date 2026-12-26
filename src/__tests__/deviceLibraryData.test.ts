import {describe,it,expect} from "vitest";
import {emptyDeviceLibrary,mergeDeviceLibrary,type DeviceLibraryDocument} from "../deviceLibraryData";
import type {DeviceTemplate} from "../types";
const device=(id:string,label=id):DeviceTemplate=>({id,label,deviceType:"custom",ports:[]});
const doc=(templates:DeviceTemplate[],deleted:string[]=[]):DeviceLibraryDocument=>({version:1,templates,deleted});
describe("shared device library merge",()=>{
  it("migrates local-only devices and keeps remote devices",()=>{
    expect(mergeDeviceLibrary(null,doc([device("local")]),doc([device("remote")])).document.templates.map(t=>t.id)).toEqual(["remote","local"]);
  });
  it("fresh browsers cannot delete remote devices",()=>{
    const remote=doc([device("camera")]);expect(mergeDeviceLibrary(null,emptyDeviceLibrary(),remote).document).toEqual(remote);
  });
  it("merges independent edits and new devices across clients",()=>{
    const before=doc([device("a"),device("b")]);
    expect(mergeDeviceLibrary(before,doc([device("a","A local"),device("b")]),doc([device("a"),device("b","B remote"),device("c")])).document.templates).toEqual([device("a","A local"),device("b","B remote"),device("c")]);
  });
  it("preserves overlapping edits as deterministic copies",()=>{
    const before=doc([device("a")]),local=doc([device("a","Local")]),remote=doc([device("a","Remote")]);
    const merged=mergeDeviceLibrary(before,local,remote);
    expect(merged.conflicts).toBe(1);expect(merged.document.templates.map(t=>t.label)).toEqual(["Remote","Local (recovered copy)"]);
    expect(mergeDeviceLibrary(before,local,merged.document).document.templates).toEqual(merged.document.templates);
  });
  it("deletion markers survive stale projects and offline edits",()=>{
    const base=doc([device("a")]);
    expect(mergeDeviceLibrary(base,emptyDeviceLibrary(),base).document).toEqual(doc([],["a"]));
    expect(mergeDeviceLibrary(null,base,doc([],["a"])).document).toEqual(doc([],["a"]));
    expect(mergeDeviceLibrary(base,doc([device("a","Edited")]),doc([],["a"])).document.templates[0].label).toBe("Edited (recovered copy)");
  });
  it("preserves a concurrent remote edit when explicitly deleting its original",()=>{
    const base=doc([device("a")]),merged=mergeDeviceLibrary(base,doc([],["a"]),doc([device("a","Remote edit")]));
    expect(merged.document.deleted).toEqual(["a"]);expect(merged.document.templates[0].label).toBe("Remote edit (recovered copy)");
  });
  it("rebases edits made during an upload without dropping remote additions",()=>{
    const local=doc([device("a")]);
    const sent=mergeDeviceLibrary(null,local,doc([device("b")])).document;
    expect(mergeDeviceLibrary(local,doc([device("a","Updated")]),sent).document.templates).toEqual([device("b"),device("a","Updated")]);
  });
});
