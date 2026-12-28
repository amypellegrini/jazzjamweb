const {chromium}=require('C:/Users/amyvp/jazzjam-workbench/.scratch/pqa-20261228-148-149/qa-jazzjamweb-149/node_modules/@playwright/test');
const fs=require('fs');const D=__dirname+'/ev/';fs.mkdirSync(D,{recursive:true});
const U='http://localhost:8582/courses/block-chords/building-block-chords/';
const only=process.argv[2]&&process.argv[2].split(',');const out={};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b=await chromium.launch({args:['--host-resolver-rules=MAP plausible.io ~NOTFOUND','--disable-audio-output']});
async function open(touch){const c=await b.newContext(touch?{hasTouch:true,isMobile:true,viewport:{width:390,height:844},deviceScaleFactor:2}:{viewport:{width:1280,height:900}});
 const p=await c.newPage();p.setDefaultTimeout(10000);await p.goto(U);await p.waitForSelector('section.drills[data-state=idle]');
 await p.evaluate(()=>{const v=document.querySelector('.drills-tempo-value');window.L=[];window.E=[];window.S=[];
  new MutationObserver(()=>{const n=+v.textContent;if(!L.length||L.at(-1)[1]!==n)L.push([Math.round(performance.now()),n])}).observe(v,{childList:true,characterData:true,subtree:true});
  for(const t of ['pointerdown','pointerup','pointercancel','contextmenu','click'])window.addEventListener(t,e=>{const r=[Math.round(performance.now()),t,String(e.target.className.baseVal??e.target.className)||e.target.tagName,e.button,e.pointerType];E.push(r);setTimeout(()=>r.push('prevented='+e.defaultPrevented))},true);
  document.addEventListener('selectionchange',()=>S.push([Math.round(performance.now()),String(getSelection())]));});
 const o={p,c,box:p.locator('article section.drills')};
 o.btn=n=>o.box.getByRole('button',{name:n,exact:true});
 o.val=async()=>+await o.box.locator('.drills-tempo-value').textContent();
 o.at=async n=>{const l=o.btn(n);await l.scrollIntoViewIfNeeded();const r=await l.boundingBox();return{x:r.x+r.width/2,y:r.y+r.height/2}};
 o.reset=()=>p.evaluate(()=>{L.length=E.length=S.length=0});
 o.log=()=>p.evaluate(()=>({L:[...L],E:[...E],S:[...S],sel:String(getSelection()),y:scrollY}));
 o.down=async n=>{const a=await o.at(n);await p.mouse.move(a.x,a.y);await p.mouse.down()};
 o.hold=async(n,ms)=>{await o.down(n);await wait(ms);await p.mouse.up()};
 // click single steps to reach a tempo
 o.set=async t=>{for(let v;(v=await o.val())!==t;)await o.btn(v<t?'Faster':'Slower').click()};
 o.shot=f=>o.box.screenshot({path:D+'149-'+f+'.png'});
 if(touch){const d=await c.newCDPSession(p);o.t=(type,pts)=>d.send('Input.dispatchTouchEvent',{type,touchPoints:pts})}
 return o}
const sum=l=>{const L=l.L,d=L.find?null:0;const pd=l.E.find(e=>e[1]=='pointerdown'),pu=l.E.find(e=>e[1]=='pointerup');
 return{seq:L.map(x=>x[1]).join(' '),ms:L.map(x=>x[0]-(pd?pd[0]:0)).join(' '),gaps:L.slice(1).map((x,i)=>x[0]-L[i][0]).join(' '),upAt:pu&&pu[0]-pd[0],E:l.E.map(e=>`${e[0]-(pd?pd[0]:0)}:${e.slice(1).join('/')}`),sel:l.sel,selEv:l.S.filter(s=>s[1]).length,y:l.y}};
const T={
async H(){const o=await open();await o.shot('H1-1-entry');await o.reset();await o.down('Faster');await wait(900);await o.shot('H1-2-holding');await wait(600);await o.p.mouse.up();const at=await o.val();await wait(3000);await o.shot('H1-3-released');out.H1={...sum(await o.log()),atRelease:at,after3s:await o.val()};
 await o.set(160);await o.reset();await o.hold('Slower',1500);const a2=await o.val();await wait(3000);out.H2={...sum(await o.log()),atRelease:a2,after3s:await o.val()};await o.shot('H2-released');
 await o.set(60);await o.reset();await o.down('Faster');await wait(800);await o.p.mouse.move(5,5);await wait(300);await o.p.mouse.up();const a3=await o.val();await wait(2000);out.H3={...sum(await o.log()),atRelease:a3,after:await o.val()};
 const v=await o.val();await o.btn('Faster').click();out.C2off=[v,await o.val()];
 await o.set(60);await o.reset();const a=await o.at('Faster');await o.p.mouse.move(a.x,a.y);await o.p.mouse.down({button:'right'});await wait(1500);await o.p.mouse.up({button:'right'});await wait(500);out.H4={...sum(await o.log()),v:await o.val()};await o.c.close()},
async B(){out.B=[];for(let i=0;i<3;i++){const o=await open();for(const[n,e]of[['Faster',240],['Slower',40]]){await o.reset();await o.down(n);const t0=Date.now();while(await o.val()!==e&&Date.now()-t0<15000)await wait(30);await wait(2000);const held=await o.val();if(!i)await o.shot(`B-${e}-still-held`);await o.p.mouse.up();await wait(1000);const l=await o.log(),v=l.L.map(x=>x[1]);out.B.push({run:i,n,held,after:await o.val(),max:Math.max(...v),min:Math.min(...v),...sum(l)})}
  if(!i){// M1
   const r=[await o.val()];await o.btn('Faster').click();r.push(await o.val());await o.btn('Slower').click();r.push(await o.val());out.M1=r}
  await o.c.close()}},
async B3(){const o=await open();out.B3=[];for(const[s,n,k]of[[235,'Faster','Slower'],[45,'Slower','Faster']]){await o.set(s);await o.reset();await o.hold(n,2500);await wait(500);const x=sum(await o.log());await o.btn(k).click();out.B3.push({s,...x,back:await o.val()})}await o.c.close()},
async C(){const o=await open();out.C1=[];for(const n of['Faster','Slower'])for(const d of[0,50,200]){const v=await o.val();await o.hold(n,d);await wait(700);out.C1.push([n,d,v,await o.val()])}
 const r=out.C2={};await o.hold('Faster',1000);await wait(300);r.held=await o.val();await o.btn('Faster').click();r.click=await o.val();await o.btn('Slower').click();r.minus=await o.val();
 const k=out.C3=[];const key=async(n,q)=>{await o.btn(n).focus();const v=await o.val();await o.p.keyboard.press(q);await wait(150);k.push([n,q,v,await o.val()])};
 for(const n of['Faster','Slower'])for(const q of['Enter','Space'])await key(n,q);await o.hold('Faster',900);await key('Faster','Enter');await o.hold('Faster',900);await key('Faster','Space');
 const v=await o.val();const a=await o.at('Slower');await o.p.mouse.move(a.x,a.y);for(let i=0;i<5;i++){await o.p.mouse.down();await o.p.mouse.up();await wait(40)}await wait(600);out.C4=[v,await o.val()];await o.shot('C-after-clicks');await o.c.close()},
async T(){const o=await open(true);await o.shot('T1-1-entry');let a=await o.at('Faster');await o.reset();await o.t('touchStart',[a]);await wait(900);await o.p.screenshot({path:D+'149-T1-2-finger-down.png'});await wait(600);await o.t('touchEnd',[]);const v=await o.val();await wait(2000);out.T1={...sum(await o.log()),atLift:v,after:await o.val()};await o.p.screenshot({path:D+'149-T1-3-lifted.png'});
 out.T2=[];for(const[n,e,k]of[['Faster',240,'Slower'],['Slower',40,'Faster']]){a=await o.at(n);await o.reset();await o.t('touchStart',[a]);const t0=Date.now();while(await o.val()!==e&&Date.now()-t0<15000)await wait(30);await wait(1500);await o.p.screenshot({path:D+`149-T2-${e}-finger-down.png`});await o.t('touchEnd',[]);await wait(800);const x=sum(await o.log());const r=[await o.val()];await o.btn(k).tap();await wait(200);r.push(await o.val());await o.btn(n).tap();await wait(200);r.push(await o.val());out.T2.push({n,...x,taps:r})}
 a=await o.at('Faster');await o.reset();const y=await o.p.evaluate(()=>scrollY);await o.t('touchStart',[a]);await wait(600);for(let i=1;i<=15;i++){await o.t('touchMove',[{x:a.x,y:a.y-6*i}]);await wait(30)}const m=await o.val();await wait(400);const m2=await o.val();await o.t('touchEnd',[]);await wait(800);out.T3={...sum(await o.log()),y0:y,afterDrift:m,later:m2,end:await o.val()};await o.c.close()},
async R(){const o=await open();const kb=await o.p.evaluate(()=>{const d=document.querySelector('section.drills');return [...d.querySelectorAll('*')].filter(e=>/keyboard/i.test(e.className&&e.className.baseVal!==undefined?e.className.baseVal:String(e.className))).map(e=>e.tagName+'.'+(e.className.baseVal??e.className)).slice(0,6)});out.G1={keyboardEls:kb,imgs:await o.p.evaluate(()=>[...document.querySelectorAll('section.drills img')].map(i=>i.getAttribute('src')+' '+i.naturalWidth+'x'+i.naturalHeight))};await o.shot('G1-drills-box-desktop');
 out.R1=[];const rc=async(label,loc)=>{console.error('rc',label);await loc.scrollIntoViewIfNeeded();const r=await loc.boundingBox();const v=await o.val();await o.reset();await o.p.mouse.move(r.x+Math.min(r.width/2,40),r.y+Math.min(r.height/2,12));await o.p.mouse.down({button:'right'});await wait(120);await o.p.mouse.up({button:'right'});await wait(400);const l=await o.log();await o.p.keyboard.press('Escape');return{label,before:v,after:await o.val(),E:l.E.map(e=>e.slice(1).join('/'))}};
 out.R1.push(await rc('- at 60',o.btn('Slower')));out.R1.push(await rc('+ at 60',o.btn('Faster')));
 out.R2=[];out.R2.push(await rc('lesson text',o.p.locator('article p').first()));out.R2.push(await rc('score image',o.box.locator('img').first()));out.R2.push(await rc('Play button',o.box.getByRole('button',{name:'Play',exact:true})));
 const k=o.box.locator('[class*=keyboard]').first();if(await k.count())out.R2.push(await rc('keyboard chart',k));
 out.R3=[];await o.set(225);await o.hold('Faster',2500);await wait(300);out.R3.push({afterMouseHoldTo:await o.val(),...await rc('+ at 240 after a mouse hold (disabled)',o.btn('Faster'))});out.R1.push(await rc('- at 240',o.btn('Slower')));
 await o.set(55);await o.hold('Slower',2500);await wait(300);out.R3.push({afterMouseHoldTo:await o.val(),...await rc('- at 40 after a mouse hold (disabled)',o.btn('Slower'))});out.R1.push(await rc('+ at 40',o.btn('Faster')));
 await o.set(100);await o.hold('Faster',900);await wait(300);out.R3.push(await rc('+ mid-range after a mouse hold',o.btn('Faster')));
 await o.c.close();
 // touch hold, lift, then a mouse right-click in the same page
 console.error('touch part');const t=await open(true);const d=await t.c.newCDPSession(t.p);for(const [n,from] of [['Faster',60],['Faster',235],['Slower',45]]){await t.set(from);const a=await t.at(n);await d.send('Emulation.setEmitTouchEventsForMouse',{enabled:true,configuration:'mobile'});const ev=(type,button)=>d.send('Input.dispatchMouseEvent',{type,x:a.x,y:a.y,button,buttons:type=='mousePressed'?(button=='left'?1:2):0,clickCount:1}).catch(()=>{});
  await t.reset();ev('mousePressed','left');await wait(1500);ev('mouseReleased','left');await wait(700);const hold=(await t.log()).E.map(e=>e.slice(1).join('/'));const v=await t.val();await d.send('Emulation.setEmitTouchEventsForMouse',{enabled:false});await t.reset();ev('mousePressed','right');await wait(120);ev('mouseReleased','right');await wait(400);out.R3.push({label:'touch hold on '+n+' from '+from+', lift, then mouse right-click',hold,tempoAfterHold:v,rightClick:(await t.log()).E.map(e=>e.slice(1).join('/')),after:await Promise.race([t.val(),wait(3000).then(()=>'page busy')])});console.error(n,from)}
 await t.p.screenshot({path:D+'149-G1-drills-box-phone.png'});await t.c.close()},
async P(){out.P1=[];for(const[n,ms]of[['Faster',1500],['Slower',900],['Faster',7000]]){const o=await open();await o.hold(n,ms);const v=await o.val();
 await o.p.evaluate(()=>{const b=document.querySelector('section.drills');window.Q=[];let last='';const f=()=>{const s=b.dataset.state+'|'+(b.dataset.block??'')+'|'+b.querySelector('[class*=status]').textContent;const st=b.dataset.state=='playing'?(b.dataset.repeat==null?'':b.textContent.includes('Count-in')?'count-in':'music'):b.dataset.state;if(st!==last){last=st;Q.push([Math.round(performance.now()),st])}requestAnimationFrame(f)};f()});
 await o.btn('Play').click();await o.p.waitForFunction(()=>Q.some(x=>x[1]=='music'),null,{timeout:40000});await o.shot('P1-playing-'+v);const sh=await o.val();const Q=await o.p.evaluate(()=>Q);const ci=Q.find(x=>x[1]=='count-in')[0],mu=Q.find(x=>x[1]=='music')[0];out.P1.push({hold:n+' '+ms,shown:v,whilePlaying:sh,countInMs:mu-ci,expectedMs:Math.round(8*60000/v)+' (+100 lead)',Q});await o.c.close()}},
async O1(){const o=await open();await o.reset();await o.down('Faster');await wait(700);await o.p.mouse.down({button:'right'});await wait(200);const r={};r.beforeLeftUp=await o.val();await o.p.mouse.up({button:'left'});r.atLeftUp=await o.val();await wait(800);r.plus800=await o.val();await o.shot('O1-left-released-right-held');await o.p.mouse.up({button:'right'});r.rightUp=await o.val();await wait(1000);r.after=await o.val();out.O1={...r,...sum(await o.log())};await o.c.close()}};
for(const k in T)if(!only||only.includes(k)){try{await T[k]()}catch(e){out[k+'_ERR']=String(e)}}
await b.close();fs.writeFileSync(D+`readings${only?'-'+only.join('_'):''}.json`,JSON.stringify(out,null,1));console.log(JSON.stringify(out,null,1))})()
