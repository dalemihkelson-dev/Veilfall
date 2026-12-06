// Seeded offline rules checks. No API calls or model usage.
import {trials} from './studio-simulation.mjs';
import {createGame,resolveTurn,score,MAX_TECH} from '../src/engine.js';
import {N,inBounds} from '../src/map.js';
export function campaignTrials({count=20,seed='veilfall-studio',warWeariness=0}={}){
 const players=Array.from({length:4},(_,i)=>({key:'bot'+i,label:'Bot '+i,model:'offline',color:['red','blue','green','gold'][i],letter:'ABCD'[i]}));
 function check(s){
  if(s.owner.length!==N*N||s.owner.some(x=>!Number.isInteger(x)||x< -1||x>=4))throw Error('territory bounds');
  const ids=new Set();
  for(const x of [...s.units,...s.cities]){
   if(ids.has(x.id)||!inBounds(x.x,x.y)||!Number.isInteger(x.owner)||x.owner<0||x.owner>=4||!Number.isFinite(x.hp)||x.hp<=0)throw Error('invalid entity');
   ids.add(x.id);
  }
  for(const c of s.civs)if(!Number.isFinite(c.gold)||c.gold<0||!Number.isInteger(c.tech)||c.tech<0||c.tech>MAX_TECH||!Number.isFinite(score(s,c.idx)))throw Error('invalid civilization');
 }
 return trials({seed,count,run:(random)=>{
  const seed=Math.floor(random()*4294967296);
  const s=createGame({seed,players,veilTurns:12,maxTurns:40,warWeariness});check(s);
  while(s.winner===null&&s.turn<40){
   s.turn++;
   // Empty orders exercise core upkeep, automatic production, crises and end scoring.
   resolveTurn(s,players.map(()=>({})));check(s);
  }
  if(!Number.isInteger(s.winner)||s.winner<0||s.winner>=4)throw Error('no valid winner');
  return {seed,turn:s.turn,winner:s.winner,scores:s.civs.map(c=>score(s,c.idx))};
 },check:x=>x.turn>0&&x.turn<=40});
}
