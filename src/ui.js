import {mouseLook} from './mouse.js'
import {skies} from './climate.js'
import {depots,spot,clamp,PI} from './atlas.js'
import {CAR_COLORS,NEON_COLORS} from './multiplayer.js'
const icons={
 play:'M4 12h15m-6-6 6 6-6 6',
 online:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 7a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
 pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z M15 10a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
 sliders:'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h7m4 0h5M13 4v4h4V4zM7 10v4h4v-4zM11 16v4h4v-4z',
 back:'M20 12H4m6-6-6 6 6 6',
 power:'M12 2v9m-5-6a9 9 0 1 0 10 0',
 check:'m4 12 5 5L20 6',
 foot:'M12 4a1.6 1.6 0 1 1 3.2 0 1.6 1.6 0 1 1-3.2 0M5 13l2-4 5-2 4 5 4 1m-8-6-2 7 5 3 1 5M10 14l-2 4-5 2',
 auto:'M3 11l2-5h14l2 5m-18 0h18v8h-2v-2H5v2H3zM6 14h2m8 0h2M2 9h2m16 0h2',
 0:'M6 16a4 4 0 0 1 0-8 6 6 0 0 1 11 1 3.5 3.5 0 1 1 1 7zM8 20h8',
 1:'M7 12a5 5 0 1 1 10 0 5 5 0 1 1-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 2:'M2 16h20M6 16a6 6 0 1 1 12 0M12 2v3M3 7l2 2m14 0 2-2M6 20h12',
 3:'M5 14a4 4 0 0 1 1-8 6 6 0 0 1 11 1 3.5 3.5 0 1 1 1 7M8 13l-2 6m7-6-3 8m8-8-2 6',
 4:'M3 6h8m3 0h5M7 10h15M2 14h11m3 0h4M5 18h12',
 5:'M21 14a9 9 0 0 1-11-11A9.4 9.4 0 1 0 21 14zM18 3v6m-3-3h6'
}
const icon=n=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[n]+'"/></svg>'
const get=id=>document.getElementById(id)
const row=(id,label,ic,tail='',cls='')=>'<button class="row '+cls+'" data-act="'+id+'">'+icon(ic)+'<span>'+label+'</span><small>'+tail+'</small></button>'
const key=t=>'<kbd>'+t+'</kbd>'
const heading=(a,b)=>'<button class="back" data-act="back">'+icon('back')+' Back</button><div class="eyebrow">'+a+'</div><h2>'+b+'</h2>'
const svgLogo='<svg viewBox="0 0 45 25" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="miter"><path d="M3 23 14 4l9 16 9-16 10 19"/><path d="M21 5h4"/></svg>'
export function hud(api){
 const {audio,game:g,mp,settings:s,world:W,resize}=api
 const app=get('app')
 let releasedAt=-1000
 let mode='intro',page='root',hide=false,hold=0,now=0,dirty=true
 const isHost=false
 app.innerHTML='<div id="menu"><div id="brand"><span>'+svgLogo+' MADE BY TANU</span></div><div id="panel"></div><div id="edition">MERIDIAN &nbsp; / &nbsp; MADE BY TANU</div><div id="meta"></div></div><div id="hud" hidden><div id="area"></div><div id="readout"></div><div id="action"></div><div id="hint"></div><div id="chatBar" hidden><input id="chatInput" maxlength="120" placeholder="Type message & press Enter..." autocomplete="off"></div></div><div id="fps"></div><div id="note"></div>'
 const panel=get('panel'),menu=get('menu'),info=get('hud'),note=get('note'),area=get('area'),action=get('action'),read=get('readout')
 const blurb=()=>get('meta').innerHTML='<b>BMW M8</b><span>COMPETITION &nbsp; / &nbsp; WIDEBODY</span>'
 const save=()=>{if(api.qa)return;try{localStorage.setItem('meridian1',JSON.stringify(s))}catch{}}
 const notice=text=>{note.textContent=text;hold=2.25;note.classList.add('up')}
 const mouse=mouseLook(api,()=>mode==='play',notice,()=>{releasedAt=performance.now();pause()})
 function open(p='root'){
  dirty=true;page=p
  menu.hidden=false;info.hidden=true;get('fps').hidden=true;note.classList.remove('up')
  menu.classList.toggle('wide',p==='map')
  blurb()
  if(p==='root'){
   const init=mode==='intro'
   const rootSwatches=mp?CAR_COLORS.map(c=>'<button type="button" class="mpSwatch'+(mp.color===c.hex?' active':'')+'" data-rcolor="'+c.hex+'" title="'+c.name+'" style="background:'+c.hex+'"></button>').join(''):''
   const nameBox=mp?'<div class="mpQuickName"><label>Driver Name<input id="rootName" class="mpInput" maxlength="18" placeholder="Enter your name" value="'+mp.name.replace(/"/g,'&quot;')+'"></label><div class="mpSwatches" style="margin-top:8px">'+rootSwatches+'</div></div>':''
   panel.innerHTML='<div class="eyebrow"><i></i>KITANO &nbsp; / &nbsp; JAPAN</div><h1>MERIDIAN</h1><div class="sub">Free Drive</div>'+
     nameBox+
     (init?row('d1','Drive Now','auto',key('Enter'),'primary')+row('play','Walk Around','foot'):row('play','Resume','play',key('Enter'),'primary'))+
     row('online','Play Online','online',mp?.roomCode?(mp.players.length+1)+' Online':'Connecting...')+
     row('map','Map','pin',init?depots[0][0]:spot(g.position.x,g.position.z))+
     row('climate','Weather',s.weather,skies[s.weather].name)+
     row('settings','Settings','sliders')+
     (isHost?'<button class="quit" data-act="exit">'+icon('power')+'Quit Game</button>':'')
   const rootName=get('rootName')
   if(rootName){
     rootName.oninput=()=>mp.setProfile(rootName.value,mp.color)
     rootName.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();command(init?'d1':'play')}}
   }
   for(const sw of panel.querySelectorAll('[data-rcolor]')){
     sw.onclick=()=>{
       mp.setProfile(rootName?rootName.value:mp.name,sw.dataset.rcolor)
       for(const b of panel.querySelectorAll('[data-rcolor]'))b.classList.toggle('active',b===sw)
     }
   }
  }else if(p==='climate'){
   panel.innerHTML=heading('ENVIRONMENT','Weather')+skies.map(({name},i)=>row('w'+i,name,i,s.weather===i?icon('check'):'',s.weather===i?'active':'')).join('')+
    '<p class="foot">Select a weather preset to preview it on the map immediately.</p>'
  }else if(p==='map'){
   const tip='Choose a starting point. Your BMW will move with you.'
   panel.innerHTML=heading('KITANO','Map')+'<div class="mapList">'+depots.map(([name],i)=>'<button class="row" data-act="d'+i+'"><em>0'+(i+1)+'</em><span>'+name+'</span>'+icon('play')+'</button>').join('')+'</div><p class="foot">'+tip+'</p><div id="chart"><canvas width="680" height="916"></canvas></div>'
   drawMap()
  }else if(p==='settings'){
   const bar=(k,title,lo,hi)=>'<label><span>'+title+'</span><output>'+Math.round(s[k]*100)+'%</output><input aria-label="'+title+'" type="range" data-id="'+k+'" min="'+lo+'" max="'+hi+'" value="'+Math.round(s[k]*100)+'"></label>'
   panel.innerHTML=heading('MERIDIAN','Settings')+'<div class="quality">'+['Low','High','Ultra'].map((t,i)=>'<button class="'+(s.quality===i?'active':'')+'" data-act="q'+i+'">'+t+'</button>').join('')+'</div>'+
    bar('ev','Brightness',60,165)+bar('sensitivity','Mouse',15,190)+bar('blur','Motion Blur',0,100)+bar('volume','Volume',0,100)+
    row('stats','Show FPS','sliders',s.showFps?'Yes':'No')+row('screen','Fullscreen','play',key('F11'))+row('keys','Controls','auto')
   for(const o of panel.querySelectorAll('input'))o.oninput=()=>{
    s[o.dataset.id]=o.value/100;o.previousElementSibling.value=o.value+'%';audio.volume(s.volume);dirty=true;save()
   }
  }else if(p==='online'){
   const inRoom=!!mp?.roomCode
   const swatches=CAR_COLORS.map(c=>'<button type="button" class="mpSwatch'+(mp.color===c.hex?' active':'')+'" data-color="'+c.hex+'" title="'+c.name+'" style="background:'+c.hex+'"></button>').join('')
   const neons=NEON_COLORS.map(n=>'<button type="button" class="mpNeonBtn'+(mp.neon===n.hex?' active':'')+'" data-neon="'+n.hex+'">'+n.name+'</button>').join('')
   const rec=mp.records||{}
   const recHtml='<div class="mpRecords"><span>Top Speed: <b>'+(rec.topSpeed?rec.topSpeed.name+' ('+rec.topSpeed.value+' km/h)':'—')+'</b></span><span>Best Drift: <b>'+(rec.bestDrift?rec.bestDrift.name+' ('+rec.bestDrift.value+')':'—')+'</b></span></div>'
   const raceOpts=depots.map((d,i)=>'<option value="'+i+'">'+d[0]+'</option>').join('')
   const roomHtml=inRoom?
     '<div class="mpCard"><div class="mpCodeRow"><span>SERVER</span><strong>'+(mp.roomCode==='PUBLIC'?'GLOBAL':mp.roomCode)+'</strong><button type="button" class="mpBtn" data-act="mpCopy">Copy Link</button></div>'+
     '<div class="mpPlayers"><div class="mpPlayer"><i style="background:'+mp.color+'"></i>'+mp.name+' (You)</div>'+
     mp.players.map(f=>'<div class="mpPlayer"><i style="background:'+f.color+'"></i><span>'+f.name+'</span><button type="button" class="mpTpBtn" data-tp="'+f.id+'">Teleport</button></div>').join('')+'</div>'+
     '<div class="mpRaceRow"><select id="raceTo" class="mpInput">'+raceOpts+'</select><button type="button" class="mpBtn primary" data-act="mpRace">Start Race</button></div>'+
     recHtml+
     '<div class="mpActions"><button type="button" class="mpBtn primary full" data-act="'+(mode==='intro'?'d1':'play')+'">Drive Together</button></div></div>':
     '<div class="mpCard"><button type="button" class="mpBtn primary full" data-act="mpJoinPublic">Connect to Server</button></div>'
   panel.innerHTML=heading('MULTIPLAYER','Play Online')+
     '<div class="mpProfile"><div class="mpTwoCol"><label>Your Name<input id="mpName" class="mpInput" maxlength="18" value="'+mp.name.replace(/"/g,'&quot;')+'"></label>'+
     '<label>Number Plate<input id="mpPlate" class="mpInput code" maxlength="8" value="'+mp.plate.replace(/"/g,'&quot;')+'"></label></div>'+
     '<div class="mpColorLabel">BMW M8 Color<div class="mpSwatches">'+swatches+'</div></div>'+
     '<div class="mpColorLabel">Night Underglow<div class="mpNeons">'+neons+'</div></div></div>'+
     roomHtml+'<p class="foot">In-game: T Chat · 1-4 Quick Callouts · N Neon · G Horn · E Ride</p>'
   const nameEl=get('mpName'),plateEl=get('mpPlate')
   if(nameEl)nameEl.oninput=()=>mp.setProfile(nameEl.value,null,null,null)
   if(plateEl)plateEl.oninput=()=>mp.setProfile(null,null,plateEl.value,null)
   for(const sw of panel.querySelectorAll('.mpSwatch')){
     sw.onclick=()=>{mp.setProfile(null,sw.dataset.color,null,null);open('online')}
   }
   for(const nb of panel.querySelectorAll('.mpNeonBtn')){
     nb.onclick=()=>{mp.setProfile(null,null,null,nb.dataset.neon);open('online')}
   }
   for(const tp of panel.querySelectorAll('[data-tp]')){
     tp.onclick=()=>{if(mp.teleportToFriend(tp.dataset.tp,W))resume()}
   }
  }else if(p==='keys'){
   panel.innerHTML=heading('MERIDIAN','Controls')+[
    ['W A S D','Move / Drive'],['Mouse','Look around'],['Shift','Sprint or Nitro'],['F','Enter / Exit BMW'],['E','Ride in friend BMW'],['V','Spawn new BMW'],['N','Toggle Neon'],['T','Live Chat'],['1 - 4','Quick Callouts'],['G','Horn'],['C','Switch camera'],['Space','Handbrake'],['L','Headlights'],['M','Map & Teleport'],['P','Weather'],['Esc','Pause']
   ].map(([k,t])=>'<div class="keyrow">'+key(k)+t+'</div>').join('')
  }
 }
 function drawMap(){
  const chart=get('chart'),c=chart.querySelector('canvas'),a=c.getContext('2d')
  const loc=(x,z)=>[340+x*.229,458+z*.229]
  const gradient=a.createLinearGradient(0,0,680,916)
  gradient.addColorStop(0,'#17282c');gradient.addColorStop(1,'#202f32')
  a.fillStyle=gradient;a.fillRect(0,0,680,916)
  for(let z=-1880;z<1880;z+=20)for(let x=-1400;x<1400;x+=20){
    const [X,Z]=loc(x,z),h=W.height(x,z)
    if(h>2){a.fillStyle='rgba(128,163,143,'+clamp(h/430,.018,.4)+')';a.fillRect(X,Z,4.9,4.9)}
  }
  a.fillStyle='#45585a'
  for(const b of W.buildings){
    a.save();a.translate(...loc(b.x,b.z));a.rotate(-b.yaw);a.fillRect(-b.w*.115,-b.d*.115,b.w*.23,b.d*.23);a.restore()
  }
  for(const {pts,kind} of W.roads){
    a.beginPath();a.strokeStyle=kind==='main'?'#cbf7dd':'#89999b';a.lineWidth=kind==='main'?3.6:2
    for(const [x,z] of pts)a.lineTo(...loc(x,z));a.stroke()
  }
  for(let i=0;i<depots.length;i++){
    const [n,x,z]=depots[i],[X,Z]=loc(x,z),q=document.createElement('button')
    q.dataset.act='d'+i;q.textContent='0'+(i+1);q.title=n;q.ariaLabel=n;q.style.left=X/6.8+'%';q.style.top=Z/9.16+'%';chart.append(q)
  }
  for(const [o,c,r] of [[g.car,'#6cccf6',10],[g.driving?g.car:g.walk,'#fdf6d9',5]]){
    a.beginPath();a.fillStyle=c;a.arc(...loc(o.x,o.z),r,0,PI*2);a.fill()
  }
  if(mp?.players){
    for(const f of mp.players){
      const [fx,fz]=loc(f.x,f.z)
      a.beginPath();a.fillStyle=f.color||'#ff6b6b';a.arc(fx,fz,9,0,PI*2);a.fill()
      a.strokeStyle='#ffffff';a.lineWidth=2;a.stroke()
    }
  }
 }
 function resume(){
  if(!api.qa){audio.start();audio.volume(s.volume);audio.pause(false)}
  mode='play';hold=0;dirty=true;menu.hidden=true;info.hidden=hide
  g.keys.clear();api.refresh()
  now=0
  mouse.cancel();mouse.acquire()
 }
 function pause(p='root'){
  if(mode==='play'){
   mouse.cancel();g.keys.clear();audio.pause(true)
   mode='pause';if(document.pointerLockElement)document.exitPointerLock()
  }
  open(p)
 }
 function command(id){
  if(id==='play')resume()
  if(id==='back')open(page==='keys'?'settings':'root')
  if(['climate','map','settings','keys','online'].includes(id))open(id)
  if(id==='mpJoinPublic')mp?.joinRoom('PUBLIC')
  if(id==='mpRace'){const sel=get('raceTo');mp?.startRace(sel?+sel.value:0);resume()}
  if(id==='mpCopy'&&mp?.roomCode){
    const url=location.origin+location.pathname
    navigator.clipboard?.writeText(url).then(()=>notice('Game link copied!')).catch(()=>notice('Share this link'))
  }
  if(/^w\d$/.test(id)){s.weather=+id[1];save();open('climate');api.refresh();mp?.sendWeather(s.weather)}
  if(/^d\d$/.test(id)){if(g.jump(+id[1])!==false)resume()}
  if(/^q\d$/.test(id)){s.quality=+id[1];save();resize();open('settings');api.refresh()}
  if(id==='screen'){
    if(isHost)window.chrome.webview.postMessage('fullscreen-toggle')
    else if(document.fullscreenEnabled){
      const request=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
      request?.catch(()=>notice('Fullscreen unavailable'))
    } else notice('Fullscreen unavailable')
  }
  if(id==='stats'){s.showFps=!s.showFps;save();open('settings')}
  if(id==='exit')window.chrome?.webview?.postMessage('exit')
 }
 function set(o,v){if(o.dataset.html!==v){o.dataset.html=v;o.innerHTML=v}}
 function sync(dt,fps){
  dirty=false
  if(mode!=='play')return
  now+=dt
  const drive=g.driving
  get('fps').hidden=!s.showFps||hide
  set(get('fps'),'<i></i>'+(fps||'—')+' FPS')
  if(hide)return
  hold-=dt
  if(hold<=0)note.classList.remove('up')
  const r=mp?.raceInfo
  const raceTag=r?(r.finished?' · <span class="mpHudTag">FINISHED '+((r.finishMs||0)/1000).toFixed(1)+'s</span>':r.now<r.startAt?' · <span class="mpHudTag">RACE IN '+Math.ceil((r.startAt-r.now)/1000)+'</span>':' · <span class="mpHudTag">RACE '+r.name+' '+r.dist+'m ('+((r.now-r.startAt)/1000).toFixed(1)+'s)</span>'):''
  const driftTag=mp?.driftScore>15?' &nbsp;·&nbsp; <span class="mpHudTag">DRIFT '+mp.driftScore+'</span>':''
  set(area,icon('pin')+spot(g.position.x,g.position.z)+(mp?.roomCode?' &nbsp;·&nbsp; <span class="mpHudTag">'+(mp.players.length+1)+' ONLINE</span>':'')+raceTag+driftTag)
  const nearFriend=!drive&&!mp?.ridingId?mp?.nearestFriend(g.walk.x,g.walk.z,5.5):null
  set(action,mp?.ridingId?key('E')+' Exit '+mp.ridingName+"'s BMW":nearFriend?key('E')+' Ride with '+nearFriend.name:(!drive&&!mp?.localCarDespawned&&g.distance()<=4.05)?key('F')+' Enter BMW':drive&&Math.abs(g.car.speed)<1.8?key('F')+' Exit car':'')
  set(read,drive?'<b>'+Math.round(Math.abs(g.car.speed)*3.6)+'</b> km/h &nbsp; '+(g.car.speed<-.15?'R':Math.abs(g.car.speed)<.2?'P':'D'+g.car.gear)+
   '<span class="charge'+(g.car.boosting?' active':'')+'"><i style="width:'+Math.round(g.car.nitro*100)+'%"></i></span><small>'+(document.documentElement.classList.contains('touch-play')?'':'SHIFT &nbsp; ')+'NITRO &nbsp; '+Math.round(g.car.nitro*100)+'%</small>':'')
  set(get('hint'),mp?.ridingId?key('C')+' Camera '+key('E')+' Exit Car '+key('M')+' Map '+key('Esc')+' Menu':drive?key('Shift')+' Nitro '+key('C')+' Camera '+key('L')+' Lights '+key('G')+' Horn '+key('M')+' Map '+key('Esc')+' Menu':key('WASD')+' Move '+key('Shift')+' Sprint '+key('V')+' Spawn Car '+key('M')+' Map '+key('Esc')+' Menu')
  get('hint').style.opacity=(now<11||drive&&Math.abs(g.car.speed)<4)?1:0
 }
 app.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)command(b.dataset.act)})
  const chatBar=get('chatBar'),chatInput=get('chatInput')
  if(chatInput){
    chatInput.onkeydown=e=>{
      e.stopPropagation()
      if(e.key==='Enter'){
        const txt=chatInput.value.trim()
        if(txt)mp?.sendChat(txt)
        chatInput.value='';chatBar.hidden=true;mouse.acquire()
      }else if(e.key==='Escape'){
        chatInput.value='';chatBar.hidden=true;mouse.acquire()
      }
    }
  }
  window.addEventListener('keydown',e=>{
   if(e.altKey||e.ctrlKey||e.metaKey||e.repeat)return
   if(chatBar&&!chatBar.hidden)return
   const k=e.code
   if(k==='Escape'){if(mode==='play')pause();else if(page!=='root')command('back');else if(mode==='pause'&&performance.now()-releasedAt>195)resume();return}
   if(mode!=='play'){
     if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT')return
     if(k==='Enter'&&page==='root'&&e.target.tagName!=='BUTTON'&&e.target.tagName!=='A')command(mode==='intro'?'d1':'play')
     else if(k==='KeyM'&&page==='map')mode==='pause'?resume():open()
     return
   }
   if(k==='KeyT'&&chatBar){e.preventDefault();chatBar.hidden=false;g.keys.clear();if(document.pointerLockElement)document.exitPointerLock();chatInput.focus();return}
   if(k==='KeyN'){mp?.toggleNeon();return}
   if(k==='Digit1'||k==='Digit2'||k==='Digit3'||k==='Digit4'){mp?.sendEmote(+k.slice(-1));return}
   if(k==='KeyG'){mp?.sendHorn();return}
   if(k==='KeyV'){if(!mp?.ridingId)mp?.spawnCar(W);return}
   if(k==='KeyE'){
     if(mp?.ridingId){mp.stopRiding(g.walk);return}
     if(!g.driving){const f=mp?.nearestFriend(g.walk.x,g.walk.z,5.5);if(f){mp.startRiding(f.id);return}}
   }
   if(k==='KeyC'&&mp?.ridingId){mp.togglePassengerView();return}
   if(k==='KeyM'){pause('map');return}
   if(k==='KeyH'){hide=!hide;info.hidden=hide;note.classList.remove('up');return}
   if(k==='KeyP'){pause('climate');return}
   if(k==='Space'||k.startsWith('Arrow'))e.preventDefault()
   if(k==='KeyF'||k==='KeyC')mouse.reset()
   g.key(k,true)
 })
 window.addEventListener('keyup',e=>g.key(e.code,false))
 window.addEventListener('blur',()=>{g.keys.clear();if(mode==='play'&&!api.qa)pause()})
 window.addEventListener('contextmenu',()=>g.keys.clear())
 window.addEventListener('wheel',e=>{if(mode==='play'){e.preventDefault();g.wheel(e.deltaY)}},{passive:false})
 open()
 return {
  get mode(){return mode},set mode(m){mode=m;menu.hidden=m!=='intro'},
  get dirty(){return dirty},sync,command,notice,pause,stepLook:mouse.stepLook,
  refreshOnline(){
  if(mode==='play')return
  const activeId=document.activeElement?.id
  if(activeId==='rootName'||activeId==='mpName'||activeId==='mpPlate'||activeId==='chatInput')return
  if(page==='online'||page==='root')open(page)
  dirty=true
 },
  refreshWeather(){if(mode!=='play'&&page==='climate')open('climate');dirty=true}
 }
}
