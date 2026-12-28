// Headed Chromium on a virtual display: press and hold by touch, and photograph the whole display.
const {chromium}=require(process.env.PW);const {execSync}=require('child_process');const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{for(const [n,from,ms] of [['control-text',0,1500],['plus-midrange',60,1500],['plus-from-235',235,2500],['minus-from-45',45,2500]]){
const b=await chromium.launch({headless:false,args:['--disable-audio-output','--no-sandbox','--window-position=0,0','--window-size=520,980','--host-resolver-rules=MAP plausible.io ~NOTFOUND']});
const c=await b.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});const p=await c.newPage();await p.goto(process.env.U+'/courses/block-chords/building-block-chords/');await p.waitForSelector('section.drills[data-state=idle]');
if(from)await p.evaluate(t=>{const v=document.querySelector('.drills-tempo-value'),[m,q]=document.querySelectorAll('.drills-step');for(let i=0;i<60&&+v.textContent!==t;i++)(+v.textContent<t?q:m).click()},from);
const l=n=='control-text'?p.locator('article p').first():n[0]=='p'?p.locator('section.drills .drills-step').last():p.locator('section.drills .drills-step').first();
await l.evaluate(e=>e.scrollIntoView({block:'center'}));await wait(700);const r=await l.boundingBox();const x=Math.round(r.x+Math.min(r.width/2,40)),y=Math.round(r.y+Math.min(r.height/2,12));
await p.evaluate(()=>{window.E=[];for(const t of['pointerdown','pointerup','pointercancel','contextmenu'])window.addEventListener(t,e=>{const r=[t,Math.round(performance.now())];E.push(r);setTimeout(()=>r.push(e.defaultPrevented))},true)});
const d=await c.newCDPSession(p);await d.send('Emulation.setEmitTouchEventsForMouse',{enabled:true,configuration:'mobile'});
const ev=type=>d.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type=='mousePressed'?1:0,clickCount:1}).catch(()=>{});
ev('mousePressed');await wait(ms);execSync(`xwd -root -silent -out ${process.env.OUT}/${n}-down.xwd`);ev('mouseReleased');await wait(900);execSync(`xwd -root -silent -out ${process.env.OUT}/${n}-lifted.xwd`);
console.log(n,JSON.stringify(await Promise.race([p.evaluate(()=>[E,document.querySelector('.drills-tempo-value').textContent,String(getSelection())]),wait(3000).then(()=>'page busy')])));
await Promise.race([b.close(),wait(5000)])}process.exit()})()
