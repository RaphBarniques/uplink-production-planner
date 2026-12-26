import {describe,it,expect} from "vitest";
import {searchLinkOptions} from "../linkPickerSearch";
describe("searchable schematic and stock links",()=>{
  const options=[
    {id:"a",label:"HDMI F-F"},
    {id:"b",label:"HDMI"},
    {id:"c",label:"Camera",detail:"Sony FX30",keywords:"cinema body"},
    {id:"d",label:"HDMI 10 m",detail:"Uplink Prod · 2 free",keywords:"Bin A"},
    ...Array.from({length:100},(_,i)=>({id:"x"+i,label:"Device "+i})),
  ];
  it("ranks exact labels and partial matches",()=>{
    expect(searchLinkOptions(options," HDMI ").options.map(o=>o.id)).toEqual(["b","a","d"]);
  });
  it("searches all records, including those beyond the visible limit",()=>{
    const initial=searchLinkOptions(options,"");expect(initial.total).toBe(104);expect(initial.options).toHaveLength(20);
    expect(searchLinkOptions(options,"device 99").options.map(o=>o.id)).toEqual(["x99"]);
  });
  it("matches words across the label, metadata and keywords",()=>{
    expect(searchLinkOptions(options,"fx30 sony").options[0].id).toBe("c");
    expect(searchLinkOptions(options,"10 m uplink").options[0].id).toBe("d");
    expect(searchLinkOptions(options,"bin a").options[0].id).toBe("d");
    expect(searchLinkOptions(options,"unavailable").total).toBe(0);
  });
  it("deduplicates identical identities without modifying option IDs or display labels",()=>{
    const duplicate=[options[0],options[0],options[1]];
    expect(searchLinkOptions(duplicate,"hdmi").options).toEqual([options[1],options[0]]);
  });
});
