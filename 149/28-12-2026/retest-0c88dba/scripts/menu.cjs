// Long-press menu probe (retest at 0c88dba). DevTools "mobile" touch emulation: a held press is a
// touch pointer, and Chromium raises contextmenu for its long press (Linux: finger still down,
// Windows: as the finger lifts). Records every contextmenu on the window and whether the page
// prevented it. env: PW (playwright module), U (site origin), OUT (folder), RUNS.
const {chromium}=require(process.env.PW);
const wait=ms=>new Promise(r=>setTimeout(r,ms));const all=[];
const CASES=[['control: lesson text','text',0,1500],['control: score image in the Drills box','image',0,1500],['control: Play button in the Drills box','play',0,1500],
 ['+ mid-range','+',60,1500],['- mid-range','-',160,1500],['+ short tap','+',60,80],
 ['+ from 225','+',225,2500],['+ from 230','+',230,2500],['+ from 235','+',235,2500],
 ['- from 55','-',55,2500],['- from 50','-',50,2500],['- from 45','-',45,2500],
 ['+ at 240 (button disabled)','+',240,1500],['- at 40 (button disabled)','-',40,1500]];
(async()=>{const b=await chromium.launch({args:['--disable-audio-output','--host-resolver-rules=MAP plausible.io ~NOTFOUND','--no-sandbox']});
for(let run=0;run<(+process.env.RUNS||3);run++)for(const [n,k,from,ms] of CASES){
const c=await b.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
const p=await c.newPage();await p.goto(process.env.U+'/courses/block-chords/building-block-chords/');await p.waitForSelector('section.drills[data-state=idle]');
if(from)await p.evaluate(t=>{const v=document.querySelector('.drills-tempo-value'),[m,q]=document.querySelectorAll('.drills-step');for(let i=0;i<60&&+v.textContent!==t;i++)(+v.textContent<t?q:m).click()},from);
const start=+await p.locator('.drills-tempo-value').textContent();
const l=k=='text'?p.locator('article p').first():k=='image'?p.locator('section.drills img').first():k=='play'?p.locator('section.drills').getByRole('button',{name:'Play',exact:true}):k=='+'?p.locator('section.drills .drills-step').last():p.locator('section.drills .drills-step').first();
await l.scrollIntoViewIfNeeded();await wait(500);const r=await l.boundingBox();const x=Math.round(r.x+Math.min(r.width/2,40)),y=Math.round(r.y+Math.min(r.height/2,12));
const hit=await p.evaluate(([x,y])=>{const e=document.elementFromPoint(x,y);return e.tagName+'.'+e.className+(e.disabled?'[disabled]':'')},[x,y]);
await p.evaluate(()=>{window.E=[];window.S=0;let t0;const v=document.querySelector('.drills-tempo-value');document.addEventListener('selectionchange',()=>{if(String(getSelection()))S++});
for(const t of['pointerdown','pointerup','pointercancel','contextmenu','click'])window.addEventListener(t,e=>{if(t=='pointerdown')t0=performance.now();const r={ms:Math.round(performance.now()-t0),t,tempo:+v.textContent,pointerType:e.pointerType};E.push(r);if(t=='contextmenu')setTimeout(()=>r.prevented=e.defaultPrevented)},true)});
const d=await c.newCDPSession(p);await d.send('Emulation.setEmitTouchEventsForMouse',{enabled:true,configuration:'mobile'});
const ev=type=>d.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type=='mousePressed'?1:0,clickCount:1}).catch(()=>{});
ev('mousePressed');await wait(ms);ev('mouseReleased');await wait(900);
const o=await p.evaluate(()=>({E,sel:S,selText:String(getSelection()),end:+document.querySelector('.drills-tempo-value').textContent}));
// and after the lift, the stepper still works: one tap, one step (not at the disabled end)
all.push({platform:process.platform,run,n,hit,start,heldMs:ms,...o});
console.log(run,n,'['+hit+']','|',o.E.map(e=>`${e.ms}:${e.t}(${e.pointerType})@${e.tempo}${e.prevented===undefined?'':' prevented='+e.prevented}`).join('  '),'| sel',o.sel,'start',start,'end',o.end);await c.close()}
await b.close();require('fs').writeFileSync(process.env.OUT+'/menu-probe-'+process.platform+'.json',JSON.stringify(all,null,1))})()
