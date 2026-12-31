import { writeFileSync } from "node:fs";
import { Browser, qa, newUser, event, L3, FULL, TEASER, AGAIN, WITHHELD } from "./lib.mjs";
const R=[]; const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const DAY=864e5;
const kind=r=>r.text===FULL?"WHOLE":r.text===TEASER?"TEASER":r.text===AGAIN?"TRY-AGAIN":`other(${r.text.length})`;
const leak=r=>WITHHELD.filter(l=>r.text.includes(l)).length;
const check=(id,what,r,want,status)=>{const got=kind(r),lk=leak(r);const cc=r.h["cache-control"];
 const ok=got===want&&r.status===status&&cc==="private, no-store"&&!r.h.etag&&!r.h["last-modified"]&&(want==="WHOLE"?lk===WITHHELD.length:lk===0)&&(want!=="TRY-AGAIN"||!/QA stand-in: buy|Buy it once/.test(r.text));
 R.push({id,what,ok,expected:`${status} ${want}`,observed:`${r.status} ${got}`,withheldLines:`${lk}/${WITHHELD.length}`,cacheControl:cc,ms:r.ms});};
const note=(id,what,ok,observed)=>R.push({id,what,ok,observed});
const signed=async()=>{const u=await newUser(),b=new Browser(8092);const r=await b.signIn(u);if(r.status!==303||!b.jar.has("jj_at"))throw Error("sign-in "+r.status+r.h.location);return{u,b}};
const ev=async(u,t,e)=>{const r=await event(u.id,t,e);if(r.status!==200)throw Error("event "+r.status+r.text)};
const buy=async(u,plan,o={})=>{await qa("buy",{id:u.id,plan,...o});await ev(u,"INITIAL_PURCHASE",o.sandbox?"SANDBOX":"PRODUCTION")};
const faults=f=>qa("faults",f);

{ const{u,b}=await signed(); check("S7","signed in, nothing bought",await b.req(L3),"TEASER",200); await buy(u,"COURSE"); check("S1","lifetime buyer",await b.req(L3),"WHOLE",200); note("S4","same session, no new sign-in",true,"S7 then S1 used one session: teaser, bought, whole");
  await qa("expireTokens",{email:u.email}); const old=b.jar.get("jj_at"); check("S4","access token expired",await b.req(L3),"WHOLE",200); note("S4","session renewed",b.jar.get("jj_at")!==old&&b.jar.has("jj_rt"),"new access token cookie set");
  await qa("refundOneTime",{id:u.id}); await ev(u,"CANCELLATION"); check("S12","lifetime refunded",await b.req(L3),"TEASER",200); }
{ const{u,b}=await signed(); await buy(u,"SUBSCRIPTION",{days:30}); check("S2","active monthly",await b.req(L3),"WHOLE",200);
  await qa("sub",{id:u.id,set:{refunded_at:new Date().toISOString()}}); await ev(u,"CANCELLATION"); check("S13","monthly refunded, 30 days left",await b.req(L3),"TEASER",200); }
{ const{u,b}=await signed(); await buy(u,"COURSE"); await buy(u,"SUBSCRIPTION",{days:30}); check("S3","both plans",await b.req(L3),"WHOLE",200); await qa("sub",{id:u.id,set:{refunded_at:new Date().toISOString()}}); await ev(u,"CANCELLATION"); check("S3","monthly refunded, lifetime left",await b.req(L3),"WHOLE",200); }
{ const{u,b}=await signed(); await buy(u,"SUBSCRIPTION",{days:3000/DAY}); await qa("renew",{id:u.id,days:30}); await sleep(3200); await qa("log"); check("S5","period over, renewed, no event",await b.req(L3),"WHOLE",200); note("S5","RevenueCat was asked",(await qa("log")).some(l=>l.includes("__rc")),"the Worker asked RevenueCat"); }
check("S6","signed out",await new Browser(8092).req(L3),"TEASER",200);
{ const{b}=await signed(); const out=new Browser(8092); let bad=[],seen=[];
  for(const [who,x] of [["out",out],["in",b]]) for(const p of [L3,L3.slice(0,-1),L3+"index.html",L3+"index",L3.replace("dim","%64im"),L3+"?a=1&next="+L3,L3.replace("courses/","courses//"),L3.replace("diminished-passing","Diminished-Passing"),"/_gated"+L3,"/_gated"+L3+"index.html"])
   for(const [m,h] of [["GET",{}],["HEAD",{}],["POST",{}],["GET",{range:"bytes=70000-90000"}],["GET",{"if-none-match":'"x"',"if-modified-since":new Date(Date.now()+DAY).toUTCString()}],["GET",{"if-none-match":"*"}]]){
    const r=await x.req(p,{method:m,headers:h}); seen.push(`${who} ${m} ${Object.keys(h)} ${p} -> ${r.status} ${kind(r)} ${r.h.location??""}`); if(leak(r)||(p===L3&&m!=="POST"&&(r.status!==200||r.h["cache-control"]!=="private, no-store")))bad.push(seen.at(-1));}
  note("S8",`${seen.length} address/method/header variants`,bad.length===0,bad.length?bad:`no withheld line in any; no 304 at the lesson's address`); writeFileSync("../ev/s8-variants.txt",seen.join("\n")+"\n"); }
{ const b=new Browser(8092); b.jar.set("jj_at","made-up").set("jj_rt","made-up"); check("S9","made-up cookies",await b.req(L3),"TEASER",200); note("S9","cookies cleared",b.jar.size===0,`${b.jar.size} left`); }
{ const{u,b}=await signed(); await buy(u,"COURSE",{sandbox:true}); check("S10","sandbox purchase",await b.req(L3),"TEASER",200); const o=await signed(); await buy(o.u,"COURSE"); check("S10","someone else's purchase",await b.req(L3),"TEASER",200); }
{ const{u,b}=await signed(); await buy(u,"SUBSCRIPTION",{days:4000/DAY}); await qa("sub",{id:u.id,set:{unsubscribe_detected_at:new Date().toISOString()}}); await ev(u,"CANCELLATION"); check("S14","cancelled, period still running",await b.req(L3),"WHOLE",200); await sleep(4100); check("S14","period over, no further event",await b.req(L3),"TEASER",200); check("S14","opened again",await b.req(L3),"TEASER",200); }
{ const{u,b}=await signed(); await buy(u,"COURSE"); await qa("refundOneTime",{id:u.id}); await b.signOut(); await b.signIn(u); check("S15","refund event lost, signed in again",await b.req(L3),"TEASER",200); }
const buyer=async()=>{const x=await signed();await buy(x.u,"COURSE");return x};
{ const{b}=await buyer(); const c=JSON.stringify([...b.jar]);
  const each=async(id,what,f,want,st)=>{await faults(f);const r=await b.req(L3);const same=JSON.stringify([...b.jar])===c;await faults([]);check(id,what,r,want,st);note(id,what+": session kept",same,same?"cookies unchanged":"cookies changed")};
  await each("S16","purchase lookup errors",[{match:"/rest/v1/entitlements",kind:"500"}],"TRY-AGAIN",503);
  check("S20","outage over, same session",await b.req(L3),"WHOLE",200);
  await each("S17","dropped partway: who is signed in",[{match:"/auth/v1/",kind:"mid"}],"TRY-AGAIN",503);
  await each("S17","dropped partway: both plans",[{match:"/rest/v1/entitlements",kind:"mid"}],"TRY-AGAIN",503);
  await each("S17","dropped partway: the other plan only",[{match:"eq.all_access",kind:"mid"}],"WHOLE",200);
  await each("S17","the other plan never answers",[{match:"eq.all_access",kind:"hang"}],"WHOLE",200);
  await each("S18","all Supabase connections dropped",[{match:"/",kind:"drop"}],"TRY-AGAIN",503);
  check("S20","outage over, same session",await b.req(L3),"WHOLE",200);
  await faults([{match:"/",kind:"drop"}]); const h=await b.req(L3,{method:"HEAD"}); note("S18","HEAD in an outage",h.status===503&&h.text==="",`${h.status}, empty body`); await faults([]);}
{ const x=await signed(); await faults([{match:"eq.block_chords",kind:"500"}]); check("S16","non-buyer, one plan's lookup errors",await x.b.req(L3),"TRY-AGAIN",503); await faults([]); }
{ const{u,b}=await signed(); await buy(u,"SUBSCRIPTION",{days:1500/DAY}); await qa("renew",{id:u.id,days:30}); await sleep(1700);
  for(const k of ["500","mid","drop","hang"]){await faults([{match:"/__rc",kind:k}]);const r=await b.req(L3);check("S19",`renewal cannot be checked: ${k}`,r,"TRY-AGAIN",503);note("S19",`${k}: wait`,r.ms<6000,`${r.ms} ms`);} await faults([]); check("S20","RevenueCat back",await b.req(L3),"WHOLE",200); }
{ await faults([{match:"/",kind:"drop"}]); check("S21","signed out in an outage",await new Browser(8092).req(L3),"TEASER",200); await faults([]); }
writeFileSync("../ev/gate-results.json",JSON.stringify(R,null,1));
for(const r of R)console.log(r.ok?"PASS":"FAIL",r.id,r.what,"|",typeof r.observed==="string"?r.observed:JSON.stringify(r.observed),r.withheldLines??"",r.expected&&!r.ok?"expected "+r.expected:"",r.ms?r.ms+"ms":"");
console.log(R.filter(r=>r.ok).length,"/",R.length);
