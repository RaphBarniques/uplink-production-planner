import type { CrewCheckItem } from "./crewChecklist";
type View={project:string;stage:string;stageLabel:string;expiresAt:string;revision:number;items:CrewCheckItem[];error?:string};
const root=document.getElementById("crew")!;
const token=location.hash.slice(1);
const element=<K extends keyof HTMLElementTagNameMap>(tag:K,content="",cls="")=>{const e=document.createElement(tag);e.textContent=content;if(cls)e.className=cls;return e;};
const button=(label:string,action:()=>void,cls="")=>{const b=element("button",label,cls);b.type="button";b.onclick=action;return b;};
const header=element("header"),title=element("h1","Crew checklist"),phase=element("p"),expiry=element("p","","muted"),status=element("p","","status");status.setAttribute("role","status");
header.append(element("div","UPLINK","brand"),title,phase,expiry,status);
const nameForm=element("form"),nameInput=element("input"),nameLabel=element("label","Your name"),nameButton=element("button","Continue","primary");
nameInput.placeholder="Enter your name";nameInput.maxLength=80;nameInput.required=true;nameInput.autocomplete="name";nameLabel.append(nameInput);nameForm.append(nameLabel,nameButton);
const nameBar=element("div","","namebar"),nameText=element("span"),changeName=button("Change",()=>{nameForm.hidden=false;nameBar.hidden=true;nameInput.focus();});nameBar.append(nameText,changeName);
const controls=element("section","","controls"),search=element("input"),remaining=element("input"),remainingLabel=element("label"),progress=element("progress"),count=element("strong");
search.type="search";search.placeholder="Search items, boxes, rooms…";search.setAttribute("aria-label","Search checklist");remaining.type="checkbox";remaining.checked=true;remainingLabel.append(remaining,element("span","Remaining only"));controls.append(count,progress,search,remainingLabel);
const list=element("section");root.append(header,nameForm,nameBar,controls,list);
let name="",view:View|null=null,busy=false,dead=false,requesting=false;try{name=sessionStorage.getItem("uplink-crew-name")??"";}catch{/* storage optional */}
function showName(){nameForm.hidden=Boolean(name);nameBar.hidden=!name;nameText.textContent="Checking as "+name;nameInput.value=name;}
nameForm.onsubmit=e=>{e.preventDefault();const value=nameInput.value.trim();if(!value)return;name=value;try{sessionStorage.setItem("uplink-crew-name",name);}catch{/* storage optional */}showName();render();};showName();
const boxText=(i:CrewCheckItem)=>i.containers.map(b=>i.containers.length===1?b.name:b.quantity+" × "+b.name).join(" · ");
const groupLabel=(i:CrewCheckItem)=>view?.stage==="setup"?i.room:view?.stage==="packing"?i.source:boxText(i)||"Unassigned box";
search.oninput=render;remaining.onchange=render;
function render(){
  list.replaceChildren();controls.hidden=!view||dead;nameForm.hidden=dead||Boolean(name)||!view;nameBar.hidden=dead||!name||!view;
  if(!view||dead)return;
  const total=view.items.reduce((n,i)=>n+i.total,0),done=view.items.reduce((n,i)=>n+i.done,0);
  count.textContent=done+" / "+total+" complete · "+(total-done)+" remaining";progress.max=total||1;progress.value=done;
  const matches=view.items.filter(i=>(!remaining.checked||i.done<i.total)&&[i.name,i.length,i.room,i.source,boxText(i)].join(" ").toLowerCase().includes(search.value.toLowerCase()));
  const groups=new Map<string,CrewCheckItem[]>();for(const item of matches){const k=groupLabel(item);const items=groups.get(k)??[];items.push(item);groups.set(k,items);}
  if(!matches.length){list.append(element("p",view.items.length===0?"Nothing required for this phase.":total===done?"Everything is checked off.":"No matching remaining items.","empty"));return;}
  for(const [label,items] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
    const group=element("section","","group");group.append(element("h2",label));
    for(const i of items){
      const row=element("article","",i.done===i.total?"item done":"item"),toggle=button(i.done===i.total?"✓":"",()=>void update(i,i.done===i.total?0:i.total),"check");
      toggle.setAttribute("aria-label",(i.done===i.total?"Uncheck ":"Complete ")+i.name);toggle.setAttribute("aria-pressed",String(i.done===i.total));toggle.disabled=busy||!name;
      const info=element("div","","info");info.append(element("strong",[i.name,i.length].filter(Boolean).join(" · ")),element("div","Planned box: "+(boxText(i)||"Unassigned box"),"box"),element("div","Room: "+i.room,"room"));
      if(view.stage==="packing"||view.stage==="return")info.append(element("div","Source: "+i.source,"muted"));
      if(view.stage==="packing"&&i.collectFrom)info.append(element("small","Collect from: "+i.collectFrom,"muted"));
      if(i.lastChecked)info.append(element("small","Last update: "+i.lastChecked.name+" · "+new Date(i.lastChecked.at).toLocaleString(),"muted"));
      const stepper=element("div","","stepper"),minus=button("−",()=>void update(i,i.done-1)),plus=button("+",()=>void update(i,i.done+1));minus.disabled=busy||!name||i.done===0;plus.disabled=busy||!name||i.done===i.total;minus.setAttribute("aria-label","Decrease "+i.name);plus.setAttribute("aria-label","Increase "+i.name);
      stepper.append(minus,element("span",i.done+"/"+i.total),plus);row.append(toggle,info,stepper);group.append(row);
    }list.append(group);
  }
}
function message(value:string,error=false){status.textContent=value;status.className=error?"status error":"status";}
function accept(next:View){if(!view||next.revision>view.revision){view=next;title.textContent=next.project;phase.textContent=next.stageLabel;expiry.textContent="Link expires "+new Date(next.expiresAt).toLocaleString();document.title=next.project+" · "+next.stageLabel;render();}}
async function call(body?:{name:string;key:string;expected:number;done:number}){
  const response=await fetch("/api/uplink/crew",{cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(response.status===401||response.status===404){dead=true;message(result.error||"This link has expired or been revoked.",true);render();return false;}
  if(Array.isArray(result.items))accept(result as View);
  if(!response.ok){message(result.error||"Could not update. Refresh and retry.",true);return false;}return true;
}
async function poll(){if(dead||busy||requesting||document.hidden)return;requesting=true;try{if(await call()&&!busy)message(name?"Live · changes sync automatically":"Enter your name to check items off.");}catch{message("Connection lost. Retrying…",true);}finally{requesting=false;}}
async function update(i:CrewCheckItem,done:number){if(busy||!name||dead)return;busy=true;render();message("Saving…");try{if(await call({name,key:i.key,expected:i.done,done}))message("Saved · live checklist");}catch{message("Could not confirm the update. Reconnecting; check the latest count before retrying.",true);}finally{busy=false;render();}}
render();if(!/^[a-f0-9]{64}$/.test(token)){dead=true;message("Invalid link. Ask the organizer for a new one.",true);render();}else{void poll();setInterval(()=>void poll(),5000);document.addEventListener("visibilitychange",()=>void poll());}
