import test from "node:test";
import assert from "node:assert/strict";
import {validateConfig,parseSuggestion} from "./src/validation.mjs";
const sample=()=>({target_tracks:100,min_tracks:20,no_repeat_days:30,max_tracks_per_artist:2,groups:{Pop:{weight:30,stations:[2]},Rock:{weight:70,stations:[25]}}});
test("valid config",()=>assert.equal(validateConfig(sample()).target_tracks,100));
test("duplicate station rejected",()=>{const c=sample();c.groups.Rock.stations=[2];assert.throws(()=>validateConfig(c))});
test("all zero weights rejected",()=>{const c=sample();c.groups.Pop.weight=c.groups.Rock.weight=0;assert.throws(()=>validateConfig(c))});
test("unsupported music request",()=>assert.equal(parseSuggestion({response:JSON.stringify({supported:false,message:"No language filter",config:null})},sample()).config,null));
test("AI weight suggestion",()=>{const c=sample();c.groups.Pop.weight=50;assert.equal(parseSuggestion({response:JSON.stringify({supported:true,message:"More pop",config:c})},sample()).config.groups.Pop.weight,50)});
test("AI cannot invent station",()=>{const c=sample();c.groups.Pop.stations=[999];assert.throws(()=>parseSuggestion({response:JSON.stringify({supported:true,message:"x",config:c})},sample()))});

const chat=(content,finish_reason="stop")=>({object:"chat.completion",choices:[{index:0,message:{role:"assistant",content,refusal:null},finish_reason}]});
test("Gemma 4 chat completion preserves station lists and selection limits",()=>{
  const current={target_tracks:100,min_tracks:20,no_repeat_days:30,max_tracks_per_artist:2,groups:{
    Pop:{weight:30,stations:[2,4]}, "Rock & Alternative":{weight:25,stations:[6,25]},
    Indie:{weight:20,stations:[17,35]}, Electronic:{weight:15,stations:[52,53]},
    "Other genres":{weight:10,stations:[19,43]}
  }};
  const expected=structuredClone(current);
  for(const [name,weight] of Object.entries({Pop:31,"Rock & Alternative":24,Indie:16,Electronic:19,"Other genres":10}))expected.groups[name].weight=weight;
  const result=parseSuggestion(chat(JSON.stringify({supported:true,message:"Updated weights",config:expected})),current);
  assert.deepEqual(result.config,expected);
  assert.equal(current.groups.Pop.weight,30);
});
test("Gemma 4 fenced JSON",()=>{
  const data={supported:false,message:"Unsupported filter",config:null};
  assert.deepEqual(parseSuggestion(chat("\x60\x60\x60json\n"+JSON.stringify(data)+"\n\x60\x60\x60"),sample()),data);
});
test("legacy structured response object",()=>{
  const data={supported:true,message:"No changes",config:sample()};
  assert.deepEqual(parseSuggestion({response:data},sample()),data);
});
test("empty and truncated completion rejected",()=>{
  assert.throws(()=>parseSuggestion(chat(""),sample()),/no usable text/);
  assert.throws(()=>parseSuggestion(chat("{","length"),sample()),/truncated/);
});
test("chat completion cannot bypass station validation",()=>{
  const c=sample();c.groups.Pop.stations=[999];
  assert.throws(()=>parseSuggestion(chat(JSON.stringify({supported:true,message:"x",config:c})),sample()),/station assignments/);
});
test("malformed suggestion rejected",()=>{
  assert.throws(()=>parseSuggestion(chat("not JSON"),sample()),/valid JSON/);
  assert.throws(()=>parseSuggestion(chat(JSON.stringify({message:"x"})),sample()),/invalid suggestion structure/);
});
