import {assetTagText} from "./assetTags";
import type { CrewCheckItem } from "./crewChecklist";
type Stage="packing"|"setup"|"teardown"|"return";
const phases:Record<Stage,string>={packing:"Packing",setup:"Setup",teardown:"Teardown",return:"Return"};
type View={project:string;stage:Stage;stageLabel:string;allowedStages:Stage[];expiresAt:string;revision:number;items:CrewCheckItem[];error?:string};
type Action={action:"check";name:string;key:string;stage:Stage;expected:number;done:number}|{action:"report";name:string;key:string;stage:Stage;type:string;quantity:number;note:string;reportId:string};
const root=document.getElementById("crew")!;
const token=location.hash.slice(1);
const element=<K extends keyof HTMLElementTagNameMap>(tag:K,content="",cls="")=>{const e=document.createElement(tag);e.textContent=content;if(cls)e.className=cls;return e;};
const button=(label:string,action:()=>void,cls="")=>{const b=element("button",label,cls);b.type="button";b.onclick=action;return b;};
const header=element("header"),title=element("h1","Crew checklist"),phase=element("p"),expiry=element("p","","muted"),status=element("p","","status");status.setAttribute("role","status");
header.append(element("div","UPLINK","brand"),title,phase,expiry,status);
const nameForm=element("form"),nameInput=element("input"),nameLabel=element("label","Your name"),nameButton=element("button","Continue","primary");
nameInput.placeholder="Enter your name";nameInput.maxLength=80;nameInput.required=true;nameInput.autocomplete="name";nameLabel.append(nameInput);nameForm.append(nameLabel,nameButton);
const nameBar=element("div","","namebar"),nameText=element("span"),changeName=button("Change",()=>{editingName=true;nameInput.value=name;renderName();nameInput.focus();});nameBar.append(nameText,changeName);
const stageNav=element("nav","","phase-nav");stageNav.setAttribute("aria-label","Checklist phase");
const controls=element("section","","controls"),search=element("input"),remaining=element("input"),remainingLabel=element("label"),progress=element("progress"),count=element("strong");
search.type="search";search.placeholder="Search items, boxes, rooms…";search.setAttribute("aria-label","Search checklist");remaining.type="checkbox";remaining.checked=true;remainingLabel.append(remaining,element("span","Remaining only"));controls.append(count,progress,search,remainingLabel);
const list=element("section"),reportDialog=element("dialog","","report-dialog");reportDialog.setAttribute("aria-label","Report equipment issue");
root.append(header,nameForm,nameBar,stageNav,controls,list,reportDialog);
let name="",view:View|null=null,busy=false,dead=false,requesting=false,editingName=false,wanted:Stage|undefined;
try{name=sessionStorage.getItem("uplink-crew-name")??"";}catch{/* storage optional */}
function renderName(){nameForm.hidden=dead||(!editingName&&Boolean(name))||!view;nameBar.hidden=dead||editingName||!name||!view;nameText.textContent="Checking as "+name;if(name&&!editingName&&nameInput!==document.activeElement)nameInput.value=name;}
nameForm.onsubmit=e=>{e.preventDefault();const value=nameInput.value.trim();if(!value)return;name=value;editingName=false;try{sessionStorage.setItem("uplink-crew-name",name);}catch{/* storage optional */}render();};
const boxText=(i:CrewCheckItem)=>i.containers.map(b=>i.containers.length===1?b.name:b.quantity+" × "+b.name).join(" · ");
const groupLabel=(i:CrewCheckItem)=>view?.stage==="setup"?i.room:view?.stage==="packing"?i.source:boxText(i)||"Unassigned box";
search.oninput=render;remaining.onchange=render;
function render(){
  list.replaceChildren();controls.hidden=!view||dead;stageNav.hidden=!view||dead||(view.allowedStages?.length??1)<2;renderName();
  if(!view||dead)return;
  stageNav.replaceChildren();
  for(const s of view.allowedStages??[view.stage]){const b=button(phases[s],()=>void switchPhase(s));b.setAttribute("aria-pressed",String(s===view.stage));b.disabled=busy||s===view.stage;stageNav.append(b);}
  const total=view.items.reduce((n,i)=>n+i.total,0),done=view.items.reduce((n,i)=>n+i.done,0);
  count.textContent=done+" / "+total+" complete · "+(total-done)+" remaining";progress.max=total||1;progress.value=done;
  const matches=view.items.filter(i=>(!remaining.checked||i.done<i.total)&&[i.name,i.length,i.room,i.source,boxText(i),...(i.assets??[]).map(assetTagText)].join(" ").toLowerCase().includes(search.value.toLowerCase()));
  const groups=new Map<string,CrewCheckItem[]>();for(const item of matches){const k=groupLabel(item);const items=groups.get(k)??[];items.push(item);groups.set(k,items);}
  if(!matches.length){list.append(element("p",view.items.length===0?"Nothing required for this phase.":total===done?"Everything is checked off.":"No matching remaining items.","empty"));return;}
  for(const [label,items] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
    const group=element("section","","group");group.append(element("h2",label));
    for(const i of items){
      const row=element("article","",i.done===i.total?"item done":"item"),toggle=button(i.done===i.total?"✓":"",()=>void update(i,i.done===i.total?0:i.total),"check");
      toggle.setAttribute("aria-label",(i.done===i.total?"Uncheck ":"Complete ")+i.name);toggle.setAttribute("aria-pressed",String(i.done===i.total));toggle.disabled=busy||!name;
      const info=element("div","","info");info.append(element("strong",[i.name,i.length].filter(Boolean).join(" · ")),element("div","Planned box: "+(boxText(i)||"Unassigned box"),"box"));
      for(const asset of i.assets??[])info.append(element("small",assetTagText(asset),"muted"));
      if(view.stage!=="setup"&&i.room!=="Unassigned area")info.append(element("div","Room: "+i.room,"room"));
      if(view.stage==="return")info.append(element("div","Source: "+i.source,"muted"));
      if(view.stage==="packing"&&i.collectFrom)info.append(element("small","Collect from: "+i.collectFrom,"muted"));
      if(i.lastChecked)info.append(element("small","Updated: "+(i.lastChecked.actor==="admin"?"Organizer":i.lastChecked.name+" (crew)")+" · "+new Date(i.lastChecked.at).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"}),"muted"));
      const report=button("Report issue"+(i.openIssues?" ("+i.openIssues+" open)":""),()=>openReport(i),"report-button");report.disabled=busy||!name;info.append(report);
      row.append(toggle,info);
      if(i.total>1){const stepper=element("div","","stepper"),minus=button("−",()=>void update(i,i.done-1)),plus=button("+",()=>void update(i,i.done+1));minus.disabled=busy||!name||i.done===0;plus.disabled=busy||!name||i.done===i.total;minus.setAttribute("aria-label","Decrease "+i.name);plus.setAttribute("aria-label","Increase "+i.name);
      stepper.append(minus,element("span",i.done+"/"+i.total),plus);row.append(stepper);}group.append(row);
    }list.append(group);
  }
}
function message(value:string,error=false){status.textContent=value;status.className=error?"status error":"status";}
function accept(next:View){if(wanted&&next.stage!==wanted)return;if(!view||next.stage!==view.stage||next.revision>view.revision){view=next;wanted=next.stage;title.textContent=next.project;phase.textContent=next.stageLabel;expiry.textContent="Link expires "+new Date(next.expiresAt).toLocaleString();document.title=next.project+" · "+next.stageLabel;render();}}
async function call(body?:Action,target:Stage|undefined=wanted){
  const response=await fetch("/api/uplink/crew"+(target?"?stage="+encodeURIComponent(target):""),{cache:"no-store",credentials:"omit",headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(response.status===401||response.status===404){dead=true;reportDialog.close();message(result.error||"This link has expired or been revoked.",true);render();return false;}
  if(Array.isArray(result.items))accept(result as View);
  if(!response.ok){message(result.error||"Could not update. Refresh and retry.",true);return false;}return true;
}
async function poll(){if(dead||busy||requesting||document.hidden)return;requesting=true;try{if(await call()&&!busy&&!reportDialog.open)message(name?"Live · changes sync automatically":"Enter your name to check items off.");}catch{message("Connection lost. Retrying…",true);}finally{requesting=false;}}
async function switchPhase(s:Stage){if(busy||dead||!view)return;const old=view.stage;busy=true;wanted=s;render();message("Loading "+phases[s]+"…");try{if(await call(undefined,s)){search.value="";message("Live · changes sync automatically");}else wanted=old;}catch{wanted=old;message("Could not load this checklist. Try again.",true);}finally{busy=false;render();}}
async function update(i:CrewCheckItem,done:number){if(busy||!name||dead||!view)return;busy=true;render();message("Saving…");try{if(await call({action:"check",stage:view.stage,name,key:i.key,expected:i.done,done}))message("Saved · live checklist");}catch{message("Could not confirm the update. Reconnecting; check the latest count before retrying.",true);}finally{busy=false;render();}}
const reportId=()=>crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("").replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
function openReport(i:CrewCheckItem){
  if(!view||!name||busy||dead)return;const currentStage=view.stage,id=reportId();
  reportDialog.replaceChildren();
  const form=element("form","","report-form"),heading=element("h2","Report equipment issue"),item=element("p",[i.name,i.length,i.room].filter(Boolean).join(" · ")),type=element("select"),qty=element("input"),note=element("textarea"),error=element("p","","error"),actions=element("div","","report-actions");
  error.setAttribute("role","status");for(const t of ["Missing","Damaged","Substitution","Other"]){const option=element("option",t);option.value=t;type.append(option);}
  qty.type="number";qty.min="1";qty.max=String(Math.min(i.total,100000));qty.value="1";qty.required=true;note.required=true;note.maxLength=1000;note.rows=4;note.placeholder="What happened?";
  const labeled=(text:string,control:HTMLElement)=>{const label=element("label",text);label.append(control);return label;};
  const cancel=button("Cancel",()=>reportDialog.close()),submit=element("button","Send report","primary");submit.type="submit";
  actions.append(cancel,submit);form.append(heading,item,labeled("Issue type",type),labeled("Affected quantity",qty),labeled("Description",note),error,actions);reportDialog.append(form);
  form.onsubmit=async e=>{e.preventDefault();if(busy||dead||!note.value.trim())return;busy=true;submit.disabled=true;cancel.disabled=true;error.textContent="Sending report…";try{
    if(await call({action:"report",stage:currentStage,name,key:i.key,type:type.value,quantity:Number(qty.value),note:note.value,reportId:id},currentStage)){reportDialog.close();message("Report sent to the organizer.");}
    else error.textContent=status.textContent;
  }catch{error.textContent="Could not confirm the report. Retry to send the same report.";}finally{busy=false;submit.disabled=false;cancel.disabled=false;render();}};
  reportDialog.oncancel=e=>{if(busy)e.preventDefault();};reportDialog.showModal();
}
render();if(!/^[a-f0-9]{64}$/.test(token)){dead=true;message("Invalid link. Ask the organizer for a new one.",true);render();}else{void poll();setInterval(()=>void poll(),5000);document.addEventListener("visibilitychange",()=>void poll());}
