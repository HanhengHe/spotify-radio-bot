const $=id=>document.getElementById(id);
let key="",state=null,draft=null,proposal=null,busy=false;
function note(message,error=false){$("notice").textContent=message;$("notice").classList.toggle("error",error)}
function el(tag,text,cls){const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x}
async function api(path,data){
 const r=await fetch("/api/"+path,{method:data===undefined?"GET":"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:data===undefined?undefined:JSON.stringify(data),cache:"no-store"});
 const v=await r.json();if(!r.ok)throw Error(v.error||"Request failed");return v;
}
async function task(fn){if(busy)return;busy=true;document.querySelectorAll("button").forEach(b=>b.disabled=true);try{await fn()}catch(e){note(e.message,true)}finally{busy=false;document.querySelectorAll("button").forEach(b=>b.disabled=false)}}
function editor(){
 $("groups").replaceChildren();$("limits").replaceChildren();
 for(const [name,g] of Object.entries(draft.groups)){
  const wrap=el("div",undefined,"group"), label=el("label",name+" weight"),weight=el("input");weight.type="number";weight.min=0;weight.max=100;weight.step=1;weight.value=g.weight;weight.setAttribute("aria-label",name+" weight");
  weight.oninput=()=>{g.weight=weight.value===""?null:Number(weight.value);clearProposal()};
  const stations=el("div",undefined,"stations"),sl=el("label","Station numbers"),si=el("input");si.value=g.stations.join(", ");si.setAttribute("aria-label",name+" station numbers");si.oninput=()=>{g.stations=si.value.split(",").map(s=>s.trim()).filter(Boolean).map(Number);clearProposal()};stations.append(sl,si);wrap.append(label,weight,stations);$("groups").append(wrap);
 }
 for(const [name,label] of Object.entries({target_tracks:"Target tracks",min_tracks:"Minimum tracks",no_repeat_days:"No-repeat days",max_tracks_per_artist:"Artist limit"})){
  const w=el("div"), l=el("label",label), i=el("input");i.type="number";i.min=1;i.max=name==="no_repeat_days"?365:100;i.value=draft[name];i.setAttribute("aria-label",label);i.oninput=()=>{draft[name]=i.value===""?null:Number(i.value);clearProposal()};w.append(l,i);$("limits").append(w)
 }
}
function clearProposal() {proposal=null;$("proposal").hidden=true;$("apply").hidden=true}
function bar(parent,name,n,max,detail){const row=el("div",undefined,"barrow"),track=el("div",undefined,"bar"),fill=el("span");fill.style.width=Math.min(100,max?100*n/max:0)+"%";track.append(fill);row.append(el("span",name),track,el("span",detail));parent.append(row)}
function date(v){return new Date(v).toLocaleString("en-CA",{timeZone:"America/Toronto",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}
function metrics(){
 const stats=state.stats||[],last=stats.at(-1);
 $("last").textContent=last?date(last.updated_at):"No data yet";$("count").textContent=last?.tracks??"—";$("scanned").textContent=last?.feed_records??"—";
 $("actual").replaceChildren();$("chart").replaceChildren();$("runs").replaceChildren();
 if(last){for(const [g,n] of Object.entries(last.genres)){bar($("actual"),g,n,last.tracks,n+" / "+last.tracks)}}
 else $("actual").append(el("p","Statistics will appear after the first successful refresh using the updated bot."));
 for(const r of stats.slice(-10).reverse())bar($("chart"),date(r.updated_at),r.tracks,100,String(r.tracks));
 for(const r of state.runs||[]){const row=el("div",undefined,"run"),a=el("a",date(r.created_at)+" · "+r.event);const u=new URL(r.html_url);if(u.protocol==="https:"&&u.hostname==="github.com"){a.href=u.href;a.target="_blank";a.rel="noopener noreferrer"}row.append(a,el("span",r.conclusion||r.status));$("runs").append(row)}
}
async function loadCost(){
 const label=$("costLabel"),detail=$("costDetail");
 label.textContent="AI cost this month · …";
 try{
  const v=await api("cost");
  if(v.status!=="ok"){label.textContent="AI cost this month · "+(v.status==="not_configured"?"not configured":"unavailable");detail.textContent=v.status==="not_configured"?"Optional Cloudflare analytics setup: see README.":"Analytics unavailable; check Cloudflare directly.";return}
  const fmt=n=>n.toLocaleString("en-US"),money=n=>n===0?"$0.00":n<.01?"<$0.01":"$"+n.toFixed(2);
  label.textContent="AI cost this month · "+money(v.estimatedAiUsd)+" USD est.";
  detail.textContent=v.month+" UTC · "+fmt(v.neurons)+" account AI neurons · "+fmt(v.requests)+" requests. Today: "+fmt(v.todayNeurons)+" / 10,000 free neurons. "+(v.plan==="paid"?"Workers Paid base: $5/month separately.":"Workers Free (configured).")+" Excludes other Cloudflare charges, taxes and credits; analytics may lag. Not an invoice.";
 }catch{label.textContent="AI cost this month · unavailable";detail.textContent="Check Cloudflare analytics or billing."}
}
$("costReload").onclick=()=>task(loadCost);
async function load(){state=await api("state");draft=structuredClone(state.config);clearProposal();editor();metrics();void loadCost()}
$("loginForm").onsubmit=e=>{e.preventDefault();task(async()=>{key=$("key").value;$("key").value="";try{await load()}catch(e){key="";throw e}$("login").hidden=true;$("dashboard").hidden=false;$("logout").hidden=false;note("Connected.")})};
$("logout").onclick=()=>{key="";state=draft=proposal=null;location.reload()};
$("reload").onclick=()=>task(async()=>{if(!confirm("Reload from GitHub and discard unsaved changes?"))return;await load();note("Reloaded.")});
$("save").onclick=()=>task(async()=>{if(!confirm($("fetchNow").checked?"Save configuration and queue a playlist replacement now?":"Save configuration to GitHub?"))return;const r=await api("config",{config:draft,sha:state.sha,fetchNow:$("fetchNow").checked});state.sha=r.sha;state.config=structuredClone(draft);$("fetchNow").checked=false;note(r.warning||(r.queued?"Saved. Refresh queued in GitHub Actions; check workflow activity for completion.":"Settings saved. Next scheduled refresh will use them."),!!r.warning)});
$("refresh").onclick=()=>task(async()=>{if(!confirm("Replace playlist now using the saved GitHub configuration? Unsaved edits will not be used."))return;await api("refresh",{});note("Refresh queued. Reload workflow activity to check completion.")});
$("askForm").onsubmit=e=>{e.preventDefault();task(async()=>{clearProposal();$("answer").textContent="";const r=await api("suggest",{prompt:$("prompt").value,config:draft});$("answer").textContent=r.message;if(r.supported){proposal=r.config;const changes=[];for(const [g,v] of Object.entries(proposal.groups)){if(v.weight!==draft.groups[g].weight)changes.push(g+": "+draft.groups[g].weight+" → "+v.weight)}for(const k of ["target_tracks","min_tracks","no_repeat_days","max_tracks_per_artist"]){if(proposal[k]!==draft[k])changes.push(k+": "+draft[k]+" → "+proposal[k])}$("proposal").textContent=changes.join("\n")||"No changes";$("proposal").hidden=false;$("apply").hidden=false}})};
$("apply").onclick=()=>{if(!proposal)return;draft=structuredClone(proposal);clearProposal();editor();note("Proposal applied to editor only. Save to commit changes.")};
