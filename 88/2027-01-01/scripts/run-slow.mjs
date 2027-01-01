// S30-S32: silent, stalled and slow services. Faults are per account, so everything runs side by side.
import { writeFileSync } from "node:fs";
import { Browser, qa, newUser, event, L2, L3, FULL, TEASER, AGAIN, WITHHELD } from "./lib.mjs";
const DAY=864e5,R=[],sleep=ms=>new Promise(r=>setTimeout(r,ms)),USER="/auth/v1/user",TOKEN="/auth/v1/token",ENT="/rest/v1/entitlements",RC="/__rc",SYNC="/rpc/sync_entitlements";
const kind=r=>r.text===FULL?"WHOLE":r.text===TEASER?"TEASER":r.text===AGAIN?"TRY-AGAIN":`other(${r.text.length})`;
const rec=(id,what,ok,observed)=>R.push({id,what,ok,observed});
const see=(id,what,r,want,st,[lo,hi])=>{const lk=WITHHELD.filter(l=>r.text.includes(l)).length,cc=r.h["cache-control"];
 rec(id,what,r.status===st&&kind(r)===want&&r.ms>=lo&&r.ms<=hi&&cc==="private, no-store"&&!r.h.etag&&lk===(want==="WHOLE"?WITHHELD.length:0)&&(want!=="TRY-AGAIN"||!/prompt: buy|QA stand-in: buy/.test(r.text)),`${r.status} ${kind(r)} in ${r.ms} ms, withheld lines ${lk}, ${cc}`)};
const LIMIT=[2800,4200],ONCE=[0,1000];
const acct=async(plan,o={})=>{const u=await newUser(),b=new Browser(8092);await b.signIn(u);if(!b.jar.has("jj_at"))throw Error("sign in");if(plan){await qa("buy",{id:u.id,plan,...o});const e=await event(u.id,"INITIAL_PURCHASE");if(e.status!==200)throw Error("event")}return{u,b}};
const fault=(u,...f)=>qa("addFaults",f.map(([match,kind,ms])=>({match,kind,ms,who:u.id}))), clear=u=>qa("clear",{who:u.id});
const lapsed=async()=>{const x=await acct("SUBSCRIPTION",{days:500/DAY});await qa("renew",{id:x.u.id,days:30});await sleep(700);return x};
const expire=x=>qa("expireTokens",{email:x.u.email}); const jar=b=>JSON.stringify([...b.jar]);
const jobs=[]; const job=(n,f)=>jobs.push(f().catch(e=>rec(n,"script error",false,String(e.stack))));
for(const k of ["hang","stall"]){const how=k==="hang"?"never answers":"stops partway";
 for(const [id,what,path,make,exp] of [["S30a","who is signed in",USER,()=>acct("COURSE")],["S30b","session renewal",TOKEN,()=>acct("COURSE"),true],["S30c","purchase lookup",ENT,()=>acct("COURSE")],["S30d","RevenueCat",RC,lapsed],["S30e","storing RevenueCat's answer",SYNC,lapsed]])
  job(id,async()=>{const x=await make();if(exp)await expire(x);await fault(x.u,[path,k]);const c=jar(x.b);const r=await x.b.req(L3);see(id,`${what} ${how}`,r,"TRY-AGAIN",503,LIMIT);rec(id,`${what} ${how}: cookies`,jar(x.b)===c&&x.b.jar.has("jj_rt"),"unchanged: "+(jar(x.b)===c));await clear(x.u);see(id,`${what} ${how}: afterwards`,await x.b.req(L3),"WHOLE",200,ONCE)});
 for(const [plan,o,other] of [["COURSE",{},"eq.all_access"],["SUBSCRIPTION",{days:30},"eq.block_chords"]])
  job("S31",async()=>{const x=await acct(plan,o);await fault(x.u,[other,k]);see("S31",`${plan} buyer, ${other} ${how}`,await x.b.req(L3),"WHOLE",200,ONCE)});}
job("S31",async()=>{const x=await acct("COURSE");await qa("buy",{id:x.u.id,plan:"SUBSCRIPTION",days:500/DAY});await event(x.u.id,"INITIAL_PURCHASE");await sleep(700);await fault(x.u,[RC,"hang"]);see("S31","Lifetime with a lapsed Monthly, RevenueCat silent",await x.b.req(L3),"WHOLE",200,ONCE)});
job("S30f",async()=>{const x=await acct("COURSE");await fault(x.u,[USER,"slow",2000],[ENT,"hang"]);see("S30f","2 s answer, then a silent lookup",await x.b.req(L3),"TRY-AGAIN",503,LIMIT)});
job("S30f",async()=>{const x=await lapsed();await fault(x.u,[USER,"slow",1000],[ENT,"slow",1000],[RC,"hang"]);see("S30f","two 1 s answers, then silent RevenueCat",await x.b.req(L3),"TRY-AGAIN",503,LIMIT)});
job("S30g",async()=>{const x=await acct("COURSE");await expire(x);const old=x.b.jar.get("jj_rt");await fault(x.u,[ENT,"hang"]);see("S30g","renewed, then silent lookup",await x.b.req(L3),"TRY-AGAIN",503,LIMIT);rec("S30g","new session kept",x.b.jar.has("jj_rt")&&x.b.jar.get("jj_rt")!==old,"new refresh cookie set");await clear(x.u);see("S30g","afterwards",await x.b.req(L3),"WHOLE",200,ONCE)});
job("S30h",async()=>{const x=await acct("COURSE");await expire(x);const c=jar(x.b);await fault(x.u,[TOKEN,"lost"]);see("S30h","renewal done, answer lost",await x.b.req(L3),"TRY-AGAIN",503,LIMIT);rec("S30h","cookies",jar(x.b)===c,"unchanged: "+(jar(x.b)===c));await clear(x.u);see("S30h","reload, active session returned (imitated)",await x.b.req(L3),"WHOLE",200,ONCE)});
job("S30i",async()=>{const x=await acct();await fault(x.u,[ENT,"hang"]);see("S30i","nothing bought, silent lookup",await x.b.req(L3),"TRY-AGAIN",503,LIMIT)});
job("S30i",async()=>{const x=await acct("COURSE");await fault(x.u,[ENT,"hang"]);const r=await x.b.req(L3,{method:"HEAD"});rec("S30i","HEAD, silent lookup",r.status===503&&r.text===""&&r.ms<4200,`${r.status}, ${r.text.length} bytes, ${r.ms} ms`)});
job("S30j",async()=>{const x=await acct("COURSE");await fault(x.u,[ENT,"slow",2000]);see("S30j","purchase lookup takes 2 s",await x.b.req(L3),"WHOLE",200,[1900,3000])});
// Lesson 2: the PR's real Worker beside main's, a fresh account on each.
const two=async(id,what,faults,{exp=false,want="whole",wait=35000}={})=>{const one=async port=>{const u=await newUser(),b=new Browser(port);await b.signIn(u);const old=b.jar.get("jj_rt");if(exp)await qa("expireTokens",{email:u.email});await fault(u,...faults);const t=Date.now();
  const r=await Promise.race([b.req(L2).catch(e=>({err:String(e)})),sleep(wait)]);if(!r)return{res:"still waiting",ms:Date.now()-t};if(r.err)return{res:r.err};return{res:`${r.status} ${/<html data-teaser/.test(r.text)?"teaser":"whole"}, ${r.h["cache-control"]}, renewed ${b.jar.get("jj_rt")!==old}`,body:r.text,ms:r.ms}};
  const[a,m]=await Promise.all([one(8090),one(8091)]);rec(id,what,a.res===m.res&&a.body===m.body&&(want==="wait"?a.res==="still waiting":a.res===`200 whole, private, no-store, renewed ${exp}`),`PR: ${a.res} (${a.ms} ms); main: ${m.res} (${m.ms} ms)`)};
job("S32a",()=>two("S32a","who is signed in takes 3.5 s",[[USER,"slow",3500]]));
job("S32b",()=>two("S32b","expired token, lookup and renewal 2 s each",[[USER,"slow",2000],[TOKEN,"slow",2000]],{exp:true}));
job("S32b",()=>two("S32b","expired token, renewal takes 3.5 s",[[TOKEN,"slow",3500]],{exp:true}));
job("S32c",()=>two("S32c","answer after 10 s",[[USER,"slow",10000]]));
job("S32d",()=>two("S32d","never answers",[[USER,"hang"]],{want:"wait"}));
job("S32d",()=>two("S32d","stops partway",[[USER,"stall"]],{want:"wait"}));
job("S32d",()=>two("S32d","renewal never answers",[[TOKEN,"hang"]],{exp:true,want:"wait"}));
// signed out while everyone else's lookups are silent
job("S30i",async()=>{see("S30i","signed-out visitor meanwhile",await new Browser(8092).req(L3),"TEASER",200,ONCE)});
await Promise.all(jobs); R.sort((a,b)=>a.id.localeCompare(b.id));
const ab=await qa("aborted"); await qa("faults",[]);
writeFileSync("../ev/slow-results.json",JSON.stringify({results:R,callsGivenUp:ab},null,1));
for(const r of R)console.log(r.ok?"PASS":"FAIL",r.id,r.what,"|",r.observed); console.log(R.filter(r=>r.ok).length,"/",R.length); console.log("calls the Workers gave up on:",JSON.stringify(ab.map(a=>`${a.path.slice(0,28)} ${a.kind} ${a.ms}`))); process.exit(0);
