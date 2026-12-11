import { validateConfig, parseSuggestion } from "./validation.mjs";
import { monthUsage } from "./cost.mjs";

const json = (data, status = 200) => Response.json(data, {status, headers: {"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff"}});
class HttpError extends Error { constructor(status, message) {super(message);this.status=status;} }
async function authorized(request, env) {
  if (!env.DASHBOARD_KEY || env.DASHBOARD_KEY.length < 32) return false;
  const token = request.headers.get("Authorization") || "";
  if (!token.startsWith("Bearer ") || token.length > 512) return false;
  const enc = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(token.slice(7))));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(env.DASHBOARD_KEY)));
  let diff=0; for(let i=0;i<a.length;i++) diff |= a[i]^b[i];
  return diff===0;
}
async function gh(env, path, method="GET", body) {
  if (!env.GITHUB_TOKEN || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPO || "")) throw new HttpError(503,"GitHub connection not configured");
  const r = await fetch("https://api.github.com/repos/"+env.GITHUB_REPO+path,{method,headers:{
    Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json","User-Agent":"spotify-radio-bot-dashboard","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"
  },body:body===undefined?undefined:JSON.stringify(body),redirect:"error"});
  if(!r.ok) throw new HttpError(r.status===409||r.status===422?409:r.status===429?429:502,"GitHub returned HTTP "+r.status);
  return r.status===204?null:await r.json();
}
function branch(env){return env.GITHUB_BRANCH||"main";}
async function file(env,name){
  const f=await gh(env,"/contents/"+name+"?ref="+encodeURIComponent(branch(env)));
  const bytes=Uint8Array.from(atob(f.content.replace(/\s/g,"")),c=>c.charCodeAt(0));
  return {value:JSON.parse(new TextDecoder().decode(bytes)),sha:f.sha};
}
function encode(value){const b=new TextEncoder().encode(JSON.stringify(value,null,2)+"\n");return btoa(String.fromCharCode(...b));}
async function dispatch(env){
  await gh(env,"/actions/workflows/daily.yml/dispatches","POST",{ref:branch(env),inputs:{dry_run:"false",force_refresh:"true"}});
}
async function body(request){
  const length=Number(request.headers.get("Content-Length")||0);
  if(length>24000)throw new HttpError(413,"Request too large");
  const raw=await request.text();if(raw.length>24000)throw new HttpError(413,"Request too large");
  try{return JSON.parse(raw)}catch{throw new HttpError(400,"Invalid JSON")}
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(!url.pathname.startsWith("/api/")){
      if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405});
      const response=await env.ASSETS.fetch(request);
      const headers=new Headers(response.headers);
      headers.set("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
      headers.set("Referrer-Policy","no-referrer");headers.set("X-Content-Type-Options","nosniff");
      return new Response(response.body,{status:response.status,headers});
    }
    if(!(await authorized(request,env)))return json({error:"Invalid dashboard key"},401);
    if(request.method!=="GET" && request.headers.get("Origin")!==url.origin)return json({error:"Cross-origin writes are not allowed"},403);
    try{
      if(url.pathname==="/api/cost" && request.method==="GET")return json(await monthUsage(env));
      if(url.pathname==="/api/state" && request.method==="GET"){
        const [config,stats,runs]=await Promise.all([
          file(env,"config.json"),file(env,"stats.json"),
          gh(env,"/actions/workflows/daily.yml/runs?per_page=8")
        ]);
        return json({config:config.value,sha:config.sha,stats:stats.value.runs,
          runs:runs.workflow_runs.map(({id,status,conclusion,event,created_at,html_url})=>({id,status,conclusion,event,created_at,html_url}))});
      }
      if(url.pathname==="/api/config" && request.method==="POST"){
        const data=await body(request);
        const current=await file(env,"config.json");
        if(data.sha!==current.sha)throw new HttpError(409,"Config changed elsewhere. Reload before saving.");
        validateConfig(data.config);
        if(typeof data.fetchNow!=="boolean")throw new HttpError(400,"Invalid fetch-now flag");
        let sha=current.sha;
        if(JSON.stringify(current.value)!==JSON.stringify(data.config)){
          const saved=await gh(env,"/contents/config.json","PUT",{message:"Update radio preferences from dashboard",content:encode(data.config),sha:current.sha,branch:branch(env)});
          sha=saved.content.sha;
        }
        if(data.fetchNow){
          try{await dispatch(env)}catch(e){return json({saved:true,sha,queued:false,warning:"Config saved, but refresh was not queued. Use Fetch now to retry."},200)}
        }
        return json({saved:true,sha,queued:data.fetchNow});
      }
      if(url.pathname==="/api/refresh" && request.method==="POST"){
        await dispatch(env);return json({queued:true},202);
      }
      if(url.pathname==="/api/suggest" && request.method==="POST"){
        const data=await body(request);
        if(typeof data.prompt!=="string"||!data.prompt.trim()||data.prompt.length>1000)throw new HttpError(400,"Enter a request of 1–1000 characters.");
        validateConfig(data.config);
        const model=env.AI_MODEL||"@cf/google/gemma-4-26b-a4b-it";
        const result=await env.AI.run(model,{messages:[
          {role:"system",content:"You translate music preferences into a proposal for an existing radio bot. Return ONLY JSON: {message: string, supported: boolean, config: object or null}. The config must have exactly the same structure and genre group names as the provided config. You may change weights, target_tracks, min_tracks, no_repeat_days and max_tracks_per_artist. Do not change station lists or invent station IDs. The bot only has SiriusXM station metadata, no language, artist, era, album, or release-year filters. If the request requires an unsupported source or filter (e.g. Mandopop not available), set supported false and config null, explaining why in the user's language. Never pretend unsupported filters work. Preserve settings not requested. All numeric settings are integers; at least one weight must be positive. No code or commands."},
          {role:"user",content:JSON.stringify({request:data.prompt,config:data.config})}
        ],temperature:0.1,...(model==="@cf/google/gemma-4-26b-a4b-it"
          ? {max_completion_tokens:2000,chat_template_kwargs:{enable_thinking:false}}
          : {max_tokens:2000})});
        return json(parseSuggestion(result,data.config));
      }
      return json({error:"Not found"},404);
    }catch(e){
      return json({error:e instanceof HttpError?e.message:e instanceof TypeError||e instanceof RangeError?e.message:"Request failed. Check configuration or AI quota/model availability."},e instanceof HttpError?e.status:e instanceof TypeError||e instanceof RangeError?400:502);
    }
  }
};
