import { createRequire } from "node:module"; const { chromium }=createRequire("<scratch>/pr/package.json")("@playwright/test");
import { qa,newUser,event,L2,L3,PW,WITHHELD } from "./lib.mjs";
const LAST="/courses/block-chords/two-five-one-passing-tones-on-the-one-chord-descending/",L1="/courses/block-chords/building-block-chords/";
const br=await chromium.launch(); let fails=0; const ok=(id,w,c,x="")=>{if(!c)fails++;console.log(c?"PASS":"FAIL",id,w,x)};
const ctx=async()=>{const c=await br.newContext({viewport:{width:1100,height:900}});await c.route(u=>!["localhost"].includes(u.hostname),r=>r.abort());const p=await c.newPage();p.errs=[];p.on("pageerror",e=>p.errs.push(String(e)));return p};
const signIn=async(p,o,u,next)=>{await p.goto(`${o}/account/sign-in/?next=${encodeURIComponent(next)}`);await p.getByLabel("Email").fill(u.email);await p.getByLabel("Password").fill(PW);await p.getByRole("button",{name:"Sign in",exact:true}).click();await p.waitForURL(o+next)};
const shot=async(p,n)=>{const el=p.locator("article h1");await el.scrollIntoViewIfNeeded();await p.screenshot({path:`../ev/88-${n}.png`,fullPage:false})};
const A="http://localhost:8090",G="http://localhost:8092";
const st=async p=>({fig:await p.locator("article figure").count(),drills:await p.locator("article section.drills").count(),prompt:await p.locator("article .login-prompt").count(),buy:await p.getByText(/buy the course to continue/i).count()});
const u=await newUser(); const out=await ctx(), inn=await ctx();
for(const [who,p] of [["signed-out",out],["signed-in",inn]]){ if(who==="signed-in")await signIn(p,A,u,L2);
 for(const [n,l] of [["lesson1",L1],["lesson2",L2],["lesson3",L3],["last",LAST]]){const r=await p.goto(A+l);const s=await st(p);const gate=who==="signed-out"&&n==="lesson2";
  ok("S25",`${who} ${n}`,r.status()===200&&s.buy===0&&(gate?s.prompt===1&&s.fig===0&&s.drills===0:s.prompt===0&&s.fig>0),JSON.stringify(s)+" js errors "+p.errs.length);await shot(p,`S25-${who}-${n}`);}}
// Gate, with the stand-in teaser
const b=await newUser(),p=await ctx(); await signIn(p,G,b,L3); let s=await st(p); ok("S22","non-buyer sees the buy prompt",s.buy===1&&s.fig===0,JSON.stringify(s)); await shot(p,"S22-non-buyer");
await qa("buy",{id:b.id,plan:"COURSE"});await event(b.id,"INITIAL_PURCHASE"); await p.reload(); s=await st(p); ok("S22","bought, reloaded: whole",s.buy===0&&s.prompt===0&&s.fig>0&&s.drills===1,JSON.stringify(s)); await shot(p,"S22-buyer");
await qa("faults",[{match:"/rest/v1/entitlements",kind:"mid"}]); const r=await p.reload(); s=await st(p); ok("S22","outage: try again, not buy",r.status()===503&&s.buy===0&&s.fig===0&&await p.getByText("Please try again in a moment").isVisible(),r.status()+JSON.stringify(s)); await shot(p,"S22-outage"); await qa("faults",[]);
await p.reload(); await qa("faults",[{match:"/rest/v1/entitlements",kind:"hang"}]); const t0=Date.now(),r2=await p.reload(); const ms=Date.now()-t0; s=await st(p); ok("S22","silent lookup: try again, not buy",r2.status()===503&&s.buy===0&&s.fig===0&&ms<5000&&await p.getByText("Please try again in a moment").isVisible(),r2.status()+" "+ms+"ms"+JSON.stringify(s)); await shot(p,"S22-silent"); await qa("faults",[]);
await p.reload(); s=await st(p); ok("S22","outage over: whole",s.fig>0,JSON.stringify(s));
await p.getByRole("button",{name:"Sign out"}).first().click(); await p.waitForLoadState(); await p.waitForTimeout(500); const after=p.url(); s=await st(p); ok("S11","signed out",s.fig===0||!after.endsWith(L3),after+JSON.stringify(s));
await p.goto(G+L3); s=await st(p); ok("S11","opened again signed out",s.buy===1&&s.fig===0,JSON.stringify(s));
await p.goto(G+L1); await p.goBack(); s=await st(p); const html=await p.content(); ok("S11","back button",s.buy===1&&s.fig===0&&!WITHHELD.some(l=>html.includes(l)),JSON.stringify(s)); await shot(p,"S11-back");
// straight back from another page to a buyer's page after signing out there
const c2=await ctx(); await signIn(c2,G,b,L3); await c2.goto(G+L1); await c2.getByRole("button",{name:"Sign out"}).first().click(); await c2.waitForLoadState(); await c2.waitForTimeout(500); await c2.goto(G+L3); 
await c2.goBack(); await c2.goBack().catch(()=>{}); if(!c2.url().endsWith(L3)) await c2.goto(G+L3); s=await st(c2); ok("S11","history of the buyer's visit, after signing out elsewhere",s.fig===0,c2.url()+JSON.stringify(s));
console.log("fails",fails); await br.close();
