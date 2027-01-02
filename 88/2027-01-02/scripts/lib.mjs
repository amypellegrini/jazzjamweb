import { readFileSync } from "node:fs";
export const L3="/courses/block-chords/diminished-passing-tones/", L2="/courses/block-chords/sixth-diminished-scale/";
export const PW="correct horse battery";
export const FULL=readFileSync("full.html","utf8"),TEASER=readFileSync("teaser.html","utf8"),AGAIN=readFileSync("try-again.html","utf8"),WITHHELD=JSON.parse(readFileSync("withheld.json","utf8"));
export const qa=async(op,b={})=>{const r=await fetch("http://127.0.0.1:8094/__qa/"+op,{method:"POST",body:JSON.stringify(b)});return r.json()};
let n=0; const run=Math.random().toString(36).slice(2,8);
export const newUser=async()=>{const email=`qa88-${run}-${++n}@example.com`;return {email,...await qa("user",{email,password:PW})}};
export class Browser{ constructor(port){this.o=`http://localhost:${port}`;this.jar=new Map()}
 async req(path,{method="GET",headers={},form,json}={}){const h={cookie:[...this.jar].map(([k,v])=>`${k}=${v}`).join("; "),...headers};let body;
  if(form){body=new URLSearchParams(form).toString();h["content-type"]="application/x-www-form-urlencoded";h.origin=this.o}
  if(json){body=JSON.stringify(json);h["content-type"]="application/json"}
  const t=performance.now();const r=await fetch(this.o+path,{method,headers:h,body,redirect:"manual"});const text=await r.text();
  for(const l of r.headers.getSetCookie()){const [p,...a]=l.split(";").map(s=>s.trim());const i=p.indexOf("=");/max-age=0/i.test(l)?this.jar.delete(p.slice(0,i)):this.jar.set(p.slice(0,i),p.slice(i+1))}
  return {status:r.status,text,h:Object.fromEntries(r.headers),ms:Math.round(performance.now()-t)}}
 signIn(u){return this.req("/auth/sign-in",{method:"POST",form:{email:u.email,password:PW}})}
 signOut(){return this.req("/auth/sign-out",{method:"POST",form:{next:"/"}})}}
export const event=(id,type,environment="PRODUCTION",port=8092)=>new Browser(port).req("/webhooks/revenuecat",{method:"POST",headers:{authorization:"Bearer webhook-secret"},json:{event:{id:"evt-"+Math.random(),type,app_user_id:id,environment}}});
