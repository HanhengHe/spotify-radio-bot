// Calendar-month Workers AI estimate, not an invoice. Daily allowance resets at UTC midnight.
export function summarizeUsage(rows, start, end, plan) {
  if (!Array.isArray(rows) || !["free","paid"].includes(plan)) throw Error("Invalid usage data or plan");
  const days = new Map(); let requests=0;
  for (const row of rows) {
    const day=row.dimensions?.date, n=row.sum?.totalNeurons, count=row.count;
    if (typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day<start || day>end ||
        typeof n!=="number" || !Number.isFinite(n) || n<0 || !Number.isFinite(count) || count<0) throw Error("Invalid usage row");
    days.set(day,(days.get(day)||0)+n); requests+=count;
  }
  const neurons=[...days.values()].reduce((a,b)=>a+b,0);
  const excess=[...days.values()].reduce((a,b)=>a+Math.max(0,b-10000),0);
  return {month:start.slice(0,7),plan,requests,neurons,todayNeurons:days.get(end)||0,excessNeurons:excess,
    estimatedAiUsd:plan==="paid"?excess*0.011/1000:0,workersBaseUsd:plan==="paid"?5:0,asOf:new Date().toISOString()};
}
export async function monthUsage(env, now=new Date(), fetcher=fetch){
  const plan=env.CF_WORKERS_PLAN||"free";
  const end=now.toISOString().slice(0,10),start=end.slice(0,7)+"-01";
  if(!env.CF_ANALYTICS_TOKEN||!env.CF_ACCOUNT_ID)return {status:"not_configured",month:start.slice(0,7)};
  if(!/^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID)||!["free","paid"].includes(plan))return {status:"unavailable"};
  // Only group by UTC day, so there are at most 31 rows, including all models.
  const query=`{ viewer { accounts(filter:{accountTag:"${env.CF_ACCOUNT_ID}"}) {
    aiInferenceAdaptiveGroups(limit: 40, filter:{date_geq:"${start}",date_leq:"${end}"}) {
      count sum { totalNeurons } dimensions { date }
    }
  } } }`;
  try {
    const response=await fetcher("https://api.cloudflare.com/client/v4/graphql",{
      method:"POST",headers:{Authorization:"Bearer "+env.CF_ANALYTICS_TOKEN,"Content-Type":"application/json"},
      body:JSON.stringify({query}),redirect:"error"
    });
    if(!response.ok)return {status:"unavailable"};
    const result=await response.json(),accounts=result.data?.viewer?.accounts;
    if(result.errors?.length||!Array.isArray(accounts)||accounts.length!==1)return {status:"unavailable"};
    return {status:"ok",...summarizeUsage(accounts[0].aiInferenceAdaptiveGroups,start,end,plan)};
  } catch {return {status:"unavailable"}}
}
