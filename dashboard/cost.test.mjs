import test from "node:test";
import assert from "node:assert/strict";
import {summarizeUsage,monthUsage} from "./src/cost.mjs";
const day=(date,totalNeurons,count=1)=>({dimensions:{date},sum:{totalNeurons},count});
test("daily free allocation is not pooled across the month",()=>{
 const s=summarizeUsage([day("2026-12-01",15000),day("2026-12-02",1000)],"2026-12-01","2026-12-02","paid");
 assert.equal(s.excessNeurons,5000);assert.equal(s.estimatedAiUsd,0.055);assert.equal(s.workersBaseUsd,5);assert.equal(s.todayNeurons,1000);
});
test("rows for the same day are combined",()=>{
 const s=summarizeUsage([day("2026-12-01",7000),day("2026-12-01",6000)],"2026-12-01","2026-12-01","paid");
 assert.equal(s.excessNeurons,3000);
});
test("free plan has no overage charges",()=>assert.equal(summarizeUsage([day("2026-12-01",8000)],"2026-12-01","2026-12-01","free").estimatedAiUsd,0));
test("missing usage credentials do not return a fake zero",async()=>assert.equal((await monthUsage({})).status,"not_configured"));
test("analytics failure is isolated",async()=>{
 const r=await monthUsage({CF_ACCOUNT_ID:"a".repeat(32),CF_ANALYTICS_TOKEN:"test"},new Date("2026-12-02T12:00Z"),async()=>({ok:true,json:async()=>({errors:[{message:"unavailable"}]})}));
 assert.equal(r.status,"unavailable");
});
test("valid analytics response",async()=>{
 const r=await monthUsage({CF_ACCOUNT_ID:"a".repeat(32),CF_ANALYTICS_TOKEN:"test"},new Date("2026-12-02T12:00Z"),async()=>({ok:true,json:async()=>({data:{viewer:{accounts:[{aiInferenceAdaptiveGroups:[day("2026-12-02",100)]}]}}})}));
 assert.equal(r.status,"ok");assert.equal(r.neurons,100);
});
