// Vendored shared simulation toolkit, source blob e73d0b696edbaea7d45cfc5e9e5251ef9c2d1981.
// Shared deterministic helpers; no platform dependencies.
export function rng(seed){
 if(typeof seed!=="string"||!seed.length||seed.length>1024)throw Error("invalid seed");
 let h=2166136261;for(let i=0;i<seed.length;i++)h=Math.imul(h^seed.charCodeAt(i),16777619)>>>0;
 return ()=>{h=(h+0x6D2B79F5)>>>0;let t=h;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296};
}
export function trials({seed,count,run,check=()=>true}){
 if(!Number.isSafeInteger(count)||count<1||count>10000||typeof run!=="function"||typeof check!=="function")throw Error("invalid trial configuration");
 const failures=[],results=[];
 for(let i=0;i<count;i++){const key=seed+":"+i;try{const result=run(rng(key),key);if(check(result)!==true)throw Error("invariant failed");results.push({seed:key,result})}catch(e){failures.push({seed:key,error:String(e.message??e)})}}
 return {count,passed:results.length,failures,results};
}
export function choose(actions,score){
 if(!Array.isArray(actions)||!actions.length||typeof score!=="function")throw Error("invalid actions");
 const seen=new Set();let best=null;
 for(const a of actions){if(typeof a.id!=="string"||!a.id||seen.has(a.id))throw Error("invalid action id");seen.add(a.id);const value=score(a);if(!Number.isFinite(value))throw Error("invalid action score");if(!best||value>best.score||value===best.score&&a.id<best.action.id)best={action:a,score:value}}
 return best;
}
