const plain = x => x!==null && typeof x==="object" && !Array.isArray(x);
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const fail=message=>{throw new TypeError(message)};
export function validateConfig(c){
  if(!plain(c)||Object.keys(c).sort().join(",")!=="groups,max_tracks_per_artist,min_tracks,no_repeat_days,target_tracks")fail("Invalid config structure");
  if(!integer(c.target_tracks,1,100)||!integer(c.min_tracks,1,c.target_tracks)||!integer(c.no_repeat_days,1,365)||!integer(c.max_tracks_per_artist,1,100))fail("Invalid selection limits");
  if(!plain(c.groups)||Object.keys(c.groups).length<1||Object.keys(c.groups).length>20)fail("Invalid genre groups");
  const seen=new Set();let sum=0;
  for(const [name,g] of Object.entries(c.groups)){
    if(!name.trim()||name.length>80||["__proto__","constructor","prototype"].includes(name)||!plain(g)||Object.keys(g).sort().join(",")!=="stations,weight"||!integer(g.weight,0,100)||!Array.isArray(g.stations)||!g.stations.length||g.stations.length>180)fail("Invalid group: "+name);
    sum+=g.weight;
    for(const n of g.stations){if(!integer(n,1,9999)||seen.has(n))fail("Invalid or duplicate station: "+n);seen.add(n)}
  }
  if(!sum)fail("At least one weight must be positive");
  return c;
}
export function parseSuggestion(result,current){
  // Gemma 4 uses a chat-completion envelope; older models use response.
  const choice=result?.choices?.[0];
  if(choice?.finish_reason==="length")fail("AI response was truncated. Try a shorter request.");
  if(choice?.message?.refusal || choice?.finish_reason==="content_filter")fail("AI could not fulfill this request.");
  let v=result?.response ?? choice?.message?.content;
  if(v===undefined || v===null || (typeof v==="string" && !v.trim()))fail("AI returned no usable text. Check model availability or try again.");
  if(typeof v==="string"){v=v.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,"");try{v=JSON.parse(v)}catch{fail("AI did not return valid JSON. Try a shorter request.")}}
  if(!plain(v)||typeof v.supported!=="boolean"||typeof v.message!=="string")fail("AI returned an invalid suggestion structure. Try again or edit the weights manually.");
  if(!v.supported)return {supported:false,message:v.message.slice(0,1500),config:null};
  validateConfig(v.config);
  if(Object.keys(v.config.groups).sort().join("\n")!==Object.keys(current.groups).sort().join("\n"))fail("AI attempted to change genre groups");
  for(const name of Object.keys(current.groups)){if(JSON.stringify(v.config.groups[name].stations)!==JSON.stringify(current.groups[name].stations))fail("AI attempted to change station assignments")}
  return {supported:true,message:v.message.slice(0,1500),config:v.config};
}
