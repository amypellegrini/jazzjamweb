import { writeFileSync } from "node:fs"; import { createHash } from "node:crypto";
import course from "../pr/src/courses/block-chords/block-chords.11tydata.json" with { type:"json" };
import { Browser, qa, newUser, event, L2, L3 } from "./lib.mjs";
const sha=t=>createHash("sha256").update(t).digest("hex").slice(0,12), out=[]; let bad=0, n=0;
const sig=(r,p)=>{const{date,etag,...h}=r.h;if(etag)h.etag="present";return JSON.stringify([r.status,sha(r.text),r.text.length,h]).replaceAll("localhost:"+p,"ORIGIN")};
const plain=await newUser(), buyer=await newUser(); await qa("buy",{id:buyer.id,plan:"COURSE"}); await event(buyer.id,"INITIAL_PURCHASE");
const who={"signed out":null,"signed in":plain,"signed in, bought":buyer}; const S={};
for(const [w,u] of Object.entries(who)){S[w]=[new Browser(8090),new Browser(8091)];if(u)for(const b of S[w]){const r=await b.signIn(u);if(r.status!==303||!b.jar.has("jj_at"))throw Error("sign in")}}
const cmp=async(label,w,p,o)=>{const [a,b]=await Promise.all(S[w].map(x=>x.req(p,o)));n++;const same=sig(a,8090)===sig(b,8091);if(!same)bad++;return{label,who:w,path:p,same,status:a.status,mainStatus:b.status,sha:sha(a.text),bytes:a.text.length,buy:/prompt: buy/.test(a.text),teaser:/<html data-teaser/.test(a.text)}};
for(const w in who)for(const l of course.lessons)out.push(await cmp("lesson",w,l.url));
for(const w in who)for(const p of ["/","/courses/block-chords/","/courses/block-chords/buy/","/account/","/llms.txt","/sitemap.xml"])out.push(await cmp("page",w,p));
for(const w in who)for(const p of [L2.slice(0,-1),L2+"index.html",L2.replace("sixth","%73ixth"),L2+"?a=1","/_gated"+L2])for(const m of ["GET","HEAD","POST"])out.push(await cmp("lesson 2 variant "+m,w,p,{method:m}));
for(const m of ["HEAD","POST"])for(const w in who)out.push(await cmp("lesson 2 "+m,w,L2,{method:m}));
for(const w in who)out.push(await cmp("lesson 2 conditional",w,L2,{headers:{"if-none-match":"*",range:"bytes=0-9"}}));
for(const k of ["500","drop"]){await qa("faults",[{match:"/auth/v1/",kind:k}]);for(const w in who)out.push(await cmp("lesson 2 outage "+k,w,L2));for(const w in who)out.push(await cmp("lesson 3 outage "+k,w,L3));await qa("faults",[])}
console.log(n,"compared,",bad,"different"); console.log(out.filter(x=>!x.same).map(x=>x.label+" "+x.who+" "+x.path));
const les=out.filter(x=>x.label==="lesson"); console.log("lessons:",les.length,"all 200:",les.every(x=>x.status===200),"teasers:",les.filter(x=>x.teaser).map(x=>x.who+" "+x.path),"buy prompts:",les.filter(x=>x.buy).length);
const byPath={};for(const x of les)(byPath[x.path]??=new Set).add(x.sha);console.log("paths whose body depends on visitor:",Object.entries(byPath).filter(([,s])=>s.size>1).map(([p])=>p));
console.log(out.filter(x=>/outage/.test(x.label)).map(x=>`${x.label} ${x.who} pr ${x.status} main ${x.mainStatus}`).join("\n"));
await qa("faults",[{match:"/auth/v1/",kind:"mid"}]); const [a,b]=await Promise.all(S["signed in"].map(x=>x.req(L2)));await qa("faults",[]);
const mid={pr:a.status,prTeaser:/<html data-teaser/.test(a.text),main:b.status,mainBody:b.text.slice(0,80)};console.log("S27",mid);
const back=await S["signed in"][0].req(L2);console.log("S27 after outage",back.status,"teaser",/<html data-teaser/.test(back.text));
await qa("faults",[{match:"/auth/v1/",kind:"hang"}]);const t=Date.now();const hang=await Promise.all(S["signed in"].map(x=>Promise.race([x.req(L2).then(r=>r.status),new Promise(r=>setTimeout(r,15000,"no answer after 15 s"))])));await qa("faults",[]);console.log("obs: Supabase silent, lesson 2: pr/main",hang);
writeFileSync("../ev/site-comparison.json",JSON.stringify({out,mid},null,1)); process.exit(0);
