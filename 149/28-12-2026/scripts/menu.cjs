// Long-press menu probe: DevTools "mobile" touch emulation, which does raise contextmenu.
const {chromium}=require(process.env.PW||'C:/Users/amyvp/jazzjam-workbench/.scratch/pqa-1228/qa-jazzjamweb-149/node_modules/@playwright/test');
const wait=ms=>new Promise(r=>setTimeout(r,ms));const all=[];
(async()=>{const b=await chromium.launch({args:['--disable-audio-output','--host-resolver-rules=MAP plausible.io ~NOTFOUND','--no-sandbox']});
for(let run=0;run<3;run++)for(const [n,from,ms] of [['text',0,1500],['image',0,1500],['+ mid-range',60,1500],['- mid-range',160,1500],['+ short tap',60,80],['+ from 235',235,2500],['- from 45',45,2500]]){
const c=await b.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
const p=await c.newPage();await p.goto((process.env.U||'http://localhost:8149')+'/courses/block-chords/building-block-chords/');await p.waitForSelector('section.drills[data-state=idle]');
if(from)await p.evaluate(t=>{const v=document.querySelector('.drills-tempo-value'),[m,q]=document.querySelectorAll('.drills-step');for(let i=0;i<60&&+v.textContent!==t;i++)(+v.textContent<t?q:m).click()},from);
const l=n=='text'?p.locator('article p').first():n=='image'?p.locator('section.drills img').first():n[0]=='+'?p.locator('section.drills .drills-step').last():p.locator('section.drills .drills-step').first();
await l.scrollIntoViewIfNeeded();await wait(500);const r=await l.boundingBox();const x=Math.round(r.x+Math.min(r.width/2,40)),y=Math.round(r.y+Math.min(r.height/2,12));
await p.evaluate(()=>{window.E=[];window.S=0;let t0;const v=document.querySelector('.drills-tempo-value');document.addEventListener('selectionchange',()=>{if(String(getSelection()))S++});
for(const t of['pointerdown','pointerup','pointercancel','contextmenu','click'])window.addEventListener(t,e=>{if(t=='pointerdown')t0=performance.now();const r={ms:Math.round(performance.now()-t0),t,tempo:+v.textContent};E.push(r);if(t=='contextmenu')setTimeout(()=>r.prevented=e.defaultPrevented)},true)});
const d=await c.newCDPSession(p);await d.send('Emulation.setEmitTouchEventsForMouse',{enabled:true,configuration:'mobile'});
const ev=type=>d.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type=='mousePressed'?1:0,clickCount:1}).catch(()=>{});
ev('mousePressed');await wait(ms);ev('mouseReleased');await wait(900);
const o=await p.evaluate(()=>({E,sel:S,end:document.querySelector('.drills-tempo-value').textContent}));all.push({platform:process.platform,run,n,from,heldMs:ms,...o});
console.log(run,n,'|',o.E.map(e=>`${e.ms}:${e.t}@${e.tempo}${e.prevented===undefined?'':' prevented='+e.prevented}`).join('  '),'| sel',o.sel,'end',o.end);await c.close()}
await b.close();require('fs').writeFileSync(__dirname+'/ev/menu-probe-'+process.platform+'.json',JSON.stringify(all,null,1))})()
