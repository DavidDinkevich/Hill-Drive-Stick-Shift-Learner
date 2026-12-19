(function(root){
'use strict';
// Adjacent top gears overlap comfortably: at 1500 RPM in fifth,
// fourth gives about 2380 RPM rather than nearly doubling the revs.
const ratios={'1':3.65,'2':2.15,'3':1.48,'4':1.19,'5':.75};
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
function random(seed){let a=seed>>>0;return()=>{a+=0x6D2B79F5;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
function makeTerrain(seed){
 const rng=random(seed), segments=[];
 let end=0,height=0,grade=0;
 function push(length,nextGrade){segments.push({start:end,length,h:height,g0:grade,g1:nextGrade});height+=length*(grade+nextGrade)/2;end+=length;grade=nextGrade}
 // Start with a runway for the learner to see the higher cruising speed of
 // fifth gear. Regular climbs are sustained; every third hill steepens into
 // a longer climb that cannot simply be coasted over in a high gear.
 push(165,.005);push(190,.008);
 let hillNumber=0;
 function hill(){
   hillNumber++;const steep=hillNumber%3===0;
   const up=steep ? .148+rng()*.026 : .12+rng()*.025, down=-.105-rng()*.045;
   push(75+rng()*35,steep? .095+rng()*.018 : up);
   if(steep)push(75+rng()*40,.102+rng()*.012);
   push(steep?85+rng()*45:175+rng()*55,up);
   if(steep)push(185+rng()*95,up*.97);
   push(55+rng()*34,down);
   push(steep?100+rng()*45:72+rng()*34,down*.85);
   push(45+rng()*28,.005+rng()*.012);
   push(65+rng()*38,.004+rng()*.008);
 }
 hill();
 function extend(x){while(end<x+310)hill()}
 function sample(x){
   if(x<0)return {height:0,grade:0};
   extend(x);
   // Binary search stays inexpensive even after long drives, when the road
   // renderer samples dozens of distant points every animation frame.
   let lo=0,hi=segments.length-1;
   while(lo<hi){const mid=(lo+hi)>>>1;if(x<=segments[mid].start+segments[mid].length)hi=mid;else lo=mid+1;}
   const s=segments[lo], t=clamp((x-s.start)/s.length,0,1);
   // Integrate a smooth grade interpolation, ensuring terrain and physics agree.
   return {height:s.h+s.length*(s.g0*t+(s.g1-s.g0)*(t*t*t-.5*t*t*t*t)),grade:lerp(s.g0,s.g1,smooth(t))};
 }
 return {sample,seed};
}
function rawRPM(gear,speed){return ratios[gear]?speed*124*ratios[gear]:850}
function rpm(gear,speed){return gear==='1'?Math.max(1300,rawRPM(gear,speed)):Math.max(650,rawRPM(gear,speed))}
function torqueAt(r){
 if(r<850)return 26;
 if(r<1500)return lerp(26,132,(r-850)/650);
 if(r<2400)return lerp(132,180,(r-1500)/900);
 // Taper torque before high orange RPM: on a sustained climb, fourth
 // can settle in its useful band rather than forcing an immediate upshift.
 if(r<4100)return 180;
 if(r<4400)return lerp(180,122,(r-4100)/300);
 if(r<4800)return lerp(122,75,(r-4400)/400);
 if(r<5100)return lerp(75,32,(r-4800)/300);
 if(r<6500)return lerp(32,8,(r-5100)/1400);
 return 8;
}
// Longitudinal forces. This arcade-style trainer deliberately exaggerates
// the acceleration response so lugging and recovery are easy to feel.
function forces(gear,v,grade){
 const mass=1380,r=rpm(gear,v);
 const throttle=.92;
 const pull=ratios[gear]?torqueAt(r)*throttle*ratios[gear]*4.1*.89/.31:0;
 const gravity=mass*9.81*grade,rolling=155+0.34*v*v;
 // A soft arcade safety governor above 134 km/h, not a common 100 km/h
 // ceiling that would mask differences between fourth and fifth gears.
 const limiter=Math.max(0,v-37.3)*1250;
 const assist=Math.max(0,-gravity),resistance=rolling+Math.max(0,gravity)+limiter;
 const drive=pull+assist,net=drive-resistance;
 const accel=clamp(net/mass*3.8,-5.2,4.5);
 return {pull,gravity,rolling,limiter,assist,resistance,drive,net,accel,rpm:r};
}
function acceleration(gear,v,grade){return forces(gear,v,grade).accel}
function create(seed=(Math.random()*0xffffffff)>>>0){
 return {terrain:makeTerrain(seed),x:0,v:0,gear:'N',rpm:850,grade:0,accel:0,time:0,sinceShift:0,struggleTime:0,struggleStartV:0,impact:null,overrev:0,stall:0,launchBog:null,stalled:false,stallEvents:0,hearts:MAX_HEARTS,redExposure:0,orangeExposure:0,damageSerial:0,lastDamageCause:null,failure:null,failureCause:null};
}
const BAD_LAUNCH_SECONDS=2.35, LAUNCH_SPEED=1.25;
const GRACE=8, REDLINE=5700, LOW_REDLINE=1150, MAX_HEARTS=10, RED_DAMAGE_SECONDS=1, ORANGE_DAMAGE_SECONDS=1;
function rpmZone(r){return r<LOW_REDLINE||r>REDLINE?'red':r<1500||r>4400?'orange':'green'}
function redCause(d){
 // Neutral at a stop (including a recoverable stall) is not engine strain.
 if(d.stalled||d.gear==='N'&&d.v<LAUNCH_SPEED)return null;
 if(d.launchBog||d.rpm<LOW_REDLINE)return 'stall';
 return d.rpm>REDLINE?'overrev':null;
}
function isOrange(d){return !d.stalled&&!d.launchBog&&d.gear!=='N'&&rpmZone(d.rpm)==='orange'}
function loseHeart(d,cause,amount=1){
 if(d.failure)return 0;
 d.hearts=Math.max(0,d.hearts-amount);
 d.damageSerial++;d.lastDamageCause=cause;
 if(d.hearts===0){d.failure=cause;d.failureCause='hearts'}
 return amount;
}
function accumulateZoneDamage(d,dt){
 const cause=redCause(d),orange=!cause&&isOrange(d);
 if(!cause)d.redExposure=0;
 if(!orange)d.orangeExposure=0;
 if(cause){
  d.redExposure+=dt;
  while(d.redExposure>=RED_DAMAGE_SECONDS-1e-8&&!d.failure){
   d.redExposure=Math.max(0,d.redExposure-RED_DAMAGE_SECONDS);loseHeart(d,cause);
  }
 }else if(orange){
  d.orangeExposure+=dt;
  while(d.orangeExposure>=ORANGE_DAMAGE_SECONDS-1e-8&&!d.failure){
   d.orangeExposure=Math.max(0,d.orangeExposure-ORANGE_DAMAGE_SECONDS);loseHeart(d,'orangeTime',.5);
  }
 }
}
function stallEngine(d,cause){
 d.stalled=true;d.stallEvents++;d.lastStallCause=cause;d.launchBog=null;
 d.gear='N';d.v=0;d.rpm=0;d.accel=0;d.stall=0;d.overrev=0;d.redExposure=0;d.orangeExposure=0;
}
function badLaunch(gear,speed){return Number(gear)>=2&&speed<LAUNCH_SPEED}
function shift(d,gear){
 // Forward-only hill course: neither rolling nor stationary cars engage reverse.
 if(d.failure||(!ratios[gear]&&gear!=='N'))return false;
 const from=d.gear, before=forces(from,d.v,d.grade), after=forces(gear,d.v,d.grade);
 const previousRPM=d.rpm;
 // With automatic clutch engagement, high gears cannot launch this trainer
 // from rest. Let the learner hear/see the engine bog before it stalls.
 const wasBogging=!!d.launchBog;
 if(badLaunch(gear,d.v)){
  if(!d.launchBog)d.launchBog={elapsed:0,speed:d.v,rpm:Math.max(850,previousRPM)};
 }else if(wasBogging){d.launchBog=null;d.stall=0}
 if(gear!=='N'||!d.stalled)d.stalled=false;
 d.gear=gear;d.sinceShift=0;d.struggleTime=0;d.struggleStartV=d.v;d.rpm=d.launchBog?previousRPM:after.rpm;
 d.impact={from,to:gear,before,after,time:d.time,speed:d.v};d.accel=after.accel;return true;
}
// Red RPM is assessed at both ends, while orange costs half a heart
// only when the shift starts there. A wrong gear always costs one heart.
// A normal first-gear launch from neutral is always free.
function attemptShift(d,gear,expected){
 if(d.failure)return {valid:false,damage:0,cause:null};
 const before=redCause(d), orange=isOrange(d);
 const valid=shift(d,gear);
 const wrong=!valid||(expected&&gear!==expected);
 const after=redCause(d), cause=wrong?'shiftDamage':before||after||(orange?'orangeShift':null);
 const damage=cause?loseHeart(d,cause,cause==='orangeShift'?.5:1):0;
 if(!after)d.redExposure=0;
 if(!isOrange(d))d.orangeExposure=0;
 return {valid,damage,cause:cause||null};
}
function tick(d,dt){
 if(d.failure)return;
 d.time+=dt;d.sinceShift+=dt;
 const p=d.terrain.sample(d.x);d.grade=p.grade;
 if(d.launchBog){
  const b=d.launchBog;
  b.elapsed=Math.min(BAD_LAUNCH_SECONDS,b.elapsed+dt);
  const t=b.elapsed/BAD_LAUNCH_SECONDS;
  // A short, small lurch (never a reverse movement) followed by a stop.
  const speed=b.speed*Math.max(0,1-t*2)+.48*Math.sin(Math.PI*t)*(1-t);
  d.accel=dt>0?(speed-d.v)/dt:0;d.v=speed;d.x+=speed*dt;
  d.rpm=Math.max(0,b.rpm*Math.pow(1-t,.72)*(.89+.11*Math.cos(b.elapsed*35)));
  d.stall=b.elapsed;accumulateZoneDamage(d,dt);
  if(!d.failure&&b.elapsed>=BAD_LAUNCH_SECONDS-1e-8)stallEngine(d,'badLaunch');
  return;
 }
 if(d.stalled){d.rpm=0;return}
 d.accel=acceleration(d.gear,d.v,d.grade);
 if(d.grade>.055&&d.accel<-.35&&d.gear!=='N'){
  if(d.struggleTime===0)d.struggleStartV=d.v;
  d.struggleTime+=dt;
 }else {d.struggleTime=0;d.struggleStartV=d.v;}
 d.v=clamp(d.v+d.accel*dt,0,44);d.x+=d.v*dt;
 d.rpm=rpm(d.gear,d.v);
 if(d.rpm>REDLINE&&d.gear!=='N'){d.overrev+=dt}else{d.overrev=Math.max(0,d.overrev-dt*2.8)}
 const tooLow=Number(d.gear)>=2&&rawRPM(d.gear,d.v)<930&&d.v<4;
 if(tooLow){d.stall+=dt}else{d.stall=Math.max(0,d.stall-dt*2.8)}
 accumulateZoneDamage(d,dt);
 if(!d.failure&&d.stall>=GRACE)stallEngine(d,'lowRPM');
}
function recommendation(d){
 if(d.failure)return null;
 if(d.stalled)return {gear:'1',reason:'Engine stalled — select first to restart.'};
 if(d.launchBog)return {gear:'1',reason:'Too high a gear to start — shift into first!'};
 const g=Number(d.gear),v=d.v,r=d.rpm,grade=d.grade;
 if(d.gear==='N'){
  if(v<4.5)return {gear:'1',reason:'First gear gives the strongest pull from a stop.'};
  let gear='1';
  for(const k of ['2','3','4','5'])if(rawRPM(k,v)>1850)gear=k;
  return {gear,reason:'Engage a gear to drive again.'};
 }
 if(g>1 && rawRPM(d.gear,v)<1150){
  return {gear:v<4?'1':String(g-1),reason:'RPM is too low — shift down to prevent a stall.'};
 }
 // Give an upshift prompt while still green, with enough headroom for
 // a finger gesture. A higher gear must already be usable at this speed.
 if(g<5&&d.sinceShift>.55){
  const higher=String(g+1),nextRpm=rawRPM(higher,v),nextAccel=acceleration(higher,v,grade);
  const threshold=g===1?2700:g===2?2850:g===3?3000:2900;
  const upcomingGrade=d.terrain.sample(d.x+Math.max(12,v*1.5)).grade;
  const approachingCrest=upcomingGrade<grade-.008&&nextAccel>-1.6;
  const safe=nextRpm>=1500&&(nextAccel>-.20||grade<.028||approachingCrest);
  if(r>threshold&&safe&&d.accel>0)return {gear:higher,reason:'Increasing RPM — shift up before the orange zone.'};
  if(r>(g===4?4000:4500)&&(grade<.035||r>5250||nextAccel>.15)){
   let target=g+1;
   if(r>REDLINE)while(target<5&&rawRPM(String(target),v)>4400)target++;
   return {gear:String(target),reason:'High RPM: shift up.'};
  }
 }
 if(d.sinceShift<2.2)return null;
 if(g>1){
   const struggling=d.struggleTime>1.15&&(d.struggleStartV-v)*3.6>4;
   // Fifth has enough overlap with fourth to prompt before the low caution band.
   const approachingCrest=g===5&&d.terrain.sample(d.x+Math.max(12,v*2.0)).grade<.055;
   const lowRpm=r<(g===5?(approachingCrest?1800:2200):1720)&&d.accel<.1;
   if(struggling||lowRpm){
    const current=forces(d.gear,v,grade);
    const candidates=[];
    for(let lower=g-1;lower>=1;lower--){
      const candidate=forces(String(lower),v,grade);
      if(candidate.rpm<(g===5?3900:4300)&&candidate.accel>current.accel+.20)candidates.push({gear:String(lower),...candidate});
    }
    // Prefer fourth if it noticeably helps fifth's uphill struggle, even if
    // the steepest part of the hill will eventually require third. Keep
    // plenty of RPM headroom rather than teaching an immediate double shift.
    const best=(g===5?candidates.find(q=>q.gear==='4'):null)||candidates.find(q=>q.accel>.35)||candidates.sort((a,b)=>b.accel-a.accel).find(q=>q.accel>.18||lowRpm);
    // Do not issue an uphill-struggle downshift just before a crest, where
    // the car may start accelerating again while the learner is shifting.
    if(best&&(!approachingCrest||lowRpm))return {gear:best.gear,reason:struggling?'The hill is winning — shift down for stronger pulling force.':'Low RPM — shift down to give the engine more pull.'};
   }
 }
 return null;
}
function warning(d){
 if(d.failure)return null;
 if(d.launchBog)return {type:'stall',label:'Engine bogging · shift into first!',remaining:Math.max(0,RED_DAMAGE_SECONDS-d.redExposure),damage:1};
 const cause=redCause(d);
 if(cause)return {type:cause,label:cause==='overrev'?'High RPM · shift up!':d.gear==='N'?'Engage a gear!':'Low RPM · shift down!',remaining:Math.max(0,RED_DAMAGE_SECONDS-d.redExposure),damage:1};
 if(isOrange(d))return {type:'caution',label:d.rpm>4400?'High RPM · shift up':d.gear==='1'?'Low RPM':'Low RPM · shift down',remaining:Math.max(0,ORANGE_DAMAGE_SECONDS-d.orangeExposure),damage:.5};
 return null;
}
// Timing is a coaching signal, not another way to lose the streak. Use
// simulation time so pausing or opening statistics never counts against a shift.
function shiftFeedback(d,actual,expected,promptedAt){
 const good={kind:'good',text:'Nice shift!'};
 if(actual==='R')return {kind:'wrong',text:'Reverse blocked'};
 if(badLaunch(actual,d.v))return {kind:'wrong',text:'Too high to start'};
 if(actual==='?'||(!ratios[actual]&&actual!=='N')||(expected&&actual!==expected))
  return {kind:'wrong',text:'Wrong gear'};
 if(d.gear==='N'&&actual==='1'&&d.v<4.5)return good;
 if(expected){
  const delay=Math.max(0,d.time-(promptedAt??d.time));
  if(delay>=3.8||(delay>=1.5&&(d.overrev>1.2||d.stall>1.2)))
   return {kind:'late',text:'Shift sooner'};
  return good;
 }
 if(actual==='N')return {kind:'neutral',text:'Neutral'};
 const before=forces(d.gear,d.v,d.grade),after=forces(actual,d.v,d.grade);
 if(after.rpm>REDLINE||(Number(actual)>1&&after.rpm<1150)||
    (Number(actual)>Number(d.gear)&&d.grade>.035&&after.accel<-.3&&after.accel<before.accel-.7))
  return {kind:'early',text:'Too early'};
 if(after.rpm>=1150&&after.rpm<=4400&&
    (after.accel>before.accel+.3||before.rpm>3300&&Number(actual)>Number(d.gear)))return good;
 return {kind:'neutral',text:'Gear changed'};
}
// Every plane uses one fixed scale: nothing expands, contracts or changes
// spacing as it approaches the car. Parallax comes from layer speed only.
function roadProjection(w){
 const scale=w/135;
 return {scale,project:delta=>scale*delta,unproject:pixel=>pixel/scale};
}
// A damped velocity-follow camera, not a lock to the car. Following a
// meaningful downshift, it briefly continues the OLD pace (including the
// previous deceleration), then smoothly accelerates to catch up. The car
// visibly travels forward in the frame before the landscape catches up.
function cameraFrame(d,w,h,scale,exaggeration){
 const at=d.terrain.sample(d.x);
 const speed=clamp(d.v/37,0,1),pull=clamp(d.accel/4.5,-1,1)*clamp(d.v/7,0,1);
 const target=w*clamp(.18+.105*speed+.065*pull,.14,.37);
 if(!d.camera||d.camera.width!==w||d.camera.height!==h){
  d.camera={left:d.x-target/scale,elev:at.height,width:w,height:h,time:d.time,velocity:d.v};
 }
 const cam=d.camera,dt=clamp(d.time-cam.time,0,.15);cam.time=d.time;
 if(dt>0){
  const wanted=d.x-target/scale;
  const follow=Math.max(0,d.v+clamp((wanted-cam.left)*2.8,-d.v,15));
  let pace=follow;
  const impact=d.impact,elapsed=impact?d.time-impact.time:Infinity;
  if(impact&&elapsed>=0&&elapsed<3.8&&Number(impact.from)>Number(impact.to)&&
     impact.after.accel>impact.before.accel+.65&&impact.speed>4){
   // Cinematic lag scales with the actual improvement in pulling force.
   // The camera rolls more slowly for a moment while the car accelerates
   // through the same undistorted world. Never change the car's position.
   const gain=impact.after.accel-impact.before.accel;
   const intensity=clamp(gain/3.8,.2,1);
   const room=1-smooth(clamp(((d.x-cam.left)*scale/w-.52)/.13,0,1));
   const weight=smooth(clamp(elapsed/.25,0,1))*(1-smooth(clamp((elapsed-2.25)/1.55,0,1)))*room;
   const slowPace=Math.max(impact.speed*.16,impact.speed+Math.min(0,impact.before.accel)*elapsed
      -(5.7+impact.speed*.13)*intensity*smooth(clamp(elapsed/.65,0,1)));
   pace=lerp(follow,Math.min(follow,slowPace),weight);
  }
  const velocity=lerp(cam.velocity,pace,1-Math.exp(-dt*7));
  // Never reverse the camera or allow the car to leave the frame.
  const next=clamp(cam.left+Math.max(0,velocity)*dt,
    Math.max(cam.left,d.x-w*.65/scale),d.x-w*.12/scale);
  cam.velocity=(next-cam.left)/dt;cam.left=next;
  cam.elev=lerp(cam.elev,at.height,1-Math.exp(-dt*2.5));
 }
 cam.elev=clamp(cam.elev,at.height-h*.085/(scale*exaggeration),at.height+h*.085/(scale*exaggeration));
 const anchor=(d.x-cam.left)*scale;
 return {at,cam,anchor};
}
const api={makeTerrain,create,shift,attemptShift,rpmZone,tick,recommendation,warning,shiftFeedback,rawRPM,rpm,forces,acceleration,cameraFrame,roadProjection,GRACE,REDLINE,LOW_REDLINE,MAX_HEARTS,RED_DAMAGE_SECONDS,ORANGE_DAMAGE_SECONDS,BAD_LAUNCH_SECONDS};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return}
root.HillDrive=api;

// Original side-scrolling landscape. The terrain sampled here is the same terrain
// the driving model uses, with vertical exaggeration for clear feedback.
function render(canvas,d){
 if(!canvas||!d)return;
 const rect=canvas.getBoundingClientRect(), w=Math.round(rect.width), h=Math.round(rect.height);
 if(w<10||h<10)return;
 const dp=Math.min(2,window.devicePixelRatio||1);
 if(canvas.width!==Math.round(w*dp)||canvas.height!==Math.round(h*dp)){canvas.width=Math.round(w*dp);canvas.height=Math.round(h*dp)}
 const c=canvas.getContext('2d');c.setTransform(dp,0,0,dp,0,0);c.clearRect(0,0,w,h);
 const projection=roadProjection(w),scale=projection.scale,exaggeration=2.5;
 const {at,cam,anchor}=cameraFrame(d,w,h,scale,exaggeration);
 const base=h*(.56+.12*clamp(at.grade/.13,-1,1));
 const sceneryScale=scale;
 const layer=factor=>cam.left*sceneryScale*factor;
 const roadX=world=>projection.project(world-cam.left);
 const xToWorld=x=>cam.left+projection.unproject(x);
 const carGroundY=base+(cam.elev-at.height)*scale*exaggeration;
 const worldGround=world=>carGroundY-(d.terrain.sample(world).height-at.height)*scale*exaggeration;
 const groundCache=new Map();
 const ground=x=>{if(!groundCache.has(x))groundCache.set(x,worldGround(xToWorld(x)));return groundCache.get(x)};
 const sky=c.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#8cccf1');sky.addColorStop(1,'#e2f4ef');c.fillStyle=sky;c.fillRect(0,0,w,h);
 c.fillStyle='#fff2b8';c.beginPath();c.arc(w*.82,h*.21,Math.min(21,h*.115),0,Math.PI*2);c.fill();

 // Slow distant layers; use very different rates and silhouettes, so the eye
 // can judge motion even though the camera follows a moving car.
 function hills(color,baseline,amplitude,freq,parallax){
  const offset=cam.left*sceneryScale*parallax;
  c.beginPath();c.moveTo(0,h);
  for(let x=0;x<=w+6;x+=6){const q=x+offset;c.lineTo(x,h*baseline+(Math.sin(q*freq)+.37*Math.sin(q*freq*1.87+2))*h*amplitude)}
  c.lineTo(w,h);c.closePath();c.fillStyle=color;c.fill();
 }
 hills('#b2d4d5',.43,.11,.006,.04);
 hills('#84bdaf',.57,.10,.010,.13);
 hills('#60a784',.70,.095,.016,.30);
 c.globalAlpha=.76;c.fillStyle='#fff';
 const cloudOffset=cam.left*sceneryScale*.025;
 for(let i=0;i<4;i++){
  const x=((i*148-cloudOffset)%(w+175)+w+175)%(w+175)-65,y=19+(i%2)*16;
  c.beginPath();c.ellipse(x,y,27,7.5,0,0,7);c.ellipse(x-13,y+2,16,6,0,0,7);c.ellipse(x+11,y+1,18,7,0,0,7);c.fill();
 }
 c.globalAlpha=1;
 // Deterministic, irregular scenery. Every row is anchored to the distance
 // driven, with no wraparound popping within the visible scene.
 const hash=i=>{const z=Math.sin(i*78.233+19.19)*43758.5453;return z-Math.floor(z)};
 function objects(offset,spacing,paint,margin=45){
  const first=Math.floor((offset-margin)/spacing);
  for(let i=first;i<=Math.ceil((offset+w+margin)/spacing);i++){
   const x=i*spacing+hash(i)*spacing*.72-offset;
   paint(x,i);
  }
 }
 // Far trees and road-level foliage are separate planes, with different
 // size and contrast.
 objects(cam.left*sceneryScale*.48,37,(x,i)=>{
  const y=h*(.65+hash(i+59)*.035),t=9+hash(i+7)*11;
  c.fillStyle='#48876e';c.beginPath();c.moveTo(x-t*.36,y);c.lineTo(x,y-t);c.lineTo(x+t*.36,y);c.fill();
 });
 // Road objects remain anchored to world meters. Their spacing and size
 // stay constant across the entire road plane.
 function roadObjects(spacing,paint,margin=22){
  for(let i=Math.floor(xToWorld(-margin)/spacing);i<=Math.ceil(xToWorld(w+margin)/spacing);i++){
   const world=i*spacing+hash(i)*spacing*.65;
   const x=roadX(world);if(x<-margin||x>w+margin)continue;
   paint(x,worldGround(world),1,i,world);
  }
 }
 roadObjects(17,(x,groundY,depth,i)=>{
  const y=groundY+2,t=(19+hash(i+8)*17)*depth;
  c.fillStyle='#67573a';c.fillRect(x-2.2*depth,y-t*.43,4.4*depth,t*.44);
  c.fillStyle='#327750';c.beginPath();c.ellipse(x,y-t*.68,t*.35,t*.42,0,0,Math.PI*2);c.fill();
  c.fillStyle='#59a96b';c.beginPath();c.ellipse(x-5*depth,y-t*.78,t*.21,t*.31,0,0,Math.PI*2);c.fill();
 },40);
 // Main ground and asphalt. World-anchored road dashes make the rate of
 // motion visible without relying on a repeating screen-space animation.
 c.beginPath();c.moveTo(0,h);
 for(let x=0;x<=w+4;x+=4)c.lineTo(x,ground(x)+4);
 c.lineTo(w,h);c.closePath();
 const grass=c.createLinearGradient(0,h*.4,0,h);grass.addColorStop(0,'#82c86c');grass.addColorStop(1,'#407f46');c.fillStyle=grass;c.fill();
 // The thick asphalt, high-contrast lane dashes, and short road seams
 // sit on the same projected terrain as the tires, not on the foreground.
 c.beginPath();for(let x=0;x<=w+4;x+=4){if(x===0)c.moveTo(x,ground(x));else c.lineTo(x,ground(x))}
 c.strokeStyle='#253a37';c.lineWidth=13;c.lineJoin='round';c.stroke();
 c.strokeStyle='#435359';c.lineWidth=10;c.stroke();
 c.strokeStyle='#9aa6a1';c.lineWidth=.9;
 c.beginPath();for(let x=0;x<=w+4;x+=4){if(x===0)c.moveTo(x,ground(x)+4);else c.lineTo(x,ground(x)+4)}c.stroke();
 const firstDash=Math.floor(xToWorld(-10)/4.5)*4.5;
 c.lineCap='round';
 for(let m=firstDash;m<xToWorld(w+10);m+=4.5){
  const x=roadX(m),x2=roadX(m+1.9);
  c.strokeStyle='#f6efc1';c.lineWidth=2;
  c.beginPath();c.moveTo(x,worldGround(m));c.lineTo(x2,worldGround(m+1.9));c.stroke();
 }
 // Fine road-level texture passes directly under the wheels with no
 // scale change or appearance/disappearance at a distance threshold.
 roadObjects(1.8,(x,y,depth,i,world)=>{
  const opacity=.12+.18*depth;
  c.strokeStyle='rgba(224,232,219,'+opacity+')';c.lineWidth=1.2*depth;
  c.beginPath();c.moveTo(x,y+2.8);c.lineTo(roadX(world+.45),worldGround(world+.45)+2.8);c.stroke();
 },12);
 roadObjects(10,(x,groundY,depth,i)=>{
  const y=groundY+15*depth;
  c.fillStyle='#253e35';c.fillRect(x-2.5*depth,y-9*depth,5*depth,12*depth);
  c.fillStyle='#f5f2d7';c.fillRect(x-1.8*depth,y-10*depth,3.6*depth,10*depth);
  c.fillStyle='#d45847';c.fillRect(x-1.8*depth,y-9*depth,3.6*depth,3*depth);
 });
 // Independent foreground planes translate rigidly at faster rates.
 // Small grass tufts close to the road add motion near the car.
 objects(layer(2.15),24,(x,i)=>{
  const y=ground(x)+19+hash(i+61)*13,t=5+hash(i+17)*5;
  c.fillStyle='#367b45';c.beginPath();
  c.moveTo(x-t,y+1);c.quadraticCurveTo(x-t*.4,y-t,x,y-3);c.quadraticCurveTo(x+t*.5,y-t*1.4,x+t,y+1);c.fill();
  c.strokeStyle='#a3d77f';c.lineWidth=1.5;c.beginPath();c.moveTo(x-3,y);c.lineTo(x-6,y-t);c.moveTo(x,y);c.lineTo(x+2,y-t-1);c.stroke();
 });
 // A thin, high-contrast near field. It stays below the road and never
 // blocks the small car. Larger blades and stones create a natural sense
 // of scale and speed rather than a meter or artificial speed readout.
 const nearOffset=layer(3.5),velocity=clamp(d.v/37,0,1);
 objects(nearOffset,39,(x,i)=>{
  const y=Math.max(h*.81,ground(x)+21)+hash(i+39)*9,t=9+hash(i+23)*10;
  if(y>h+15)return;
  c.fillStyle='#2b7147';c.beginPath();c.ellipse(x,y+4,t+5,3.5,0,0,Math.PI*2);c.fill();
  if(hash(i+13)>.74){
   c.fillStyle='#b4c1a1';c.beginPath();c.ellipse(x,y,t*.65,t*.20,-.10,0,Math.PI*2);c.fill();
   c.fillStyle='#7b977b';c.beginPath();c.ellipse(x+1,y+2,t*.6,t*.1,0,0,Math.PI*2);c.fill();
  }else{
   c.fillStyle='#2e7641';for(let k=0;k<4;k++){
    const dx=(k-1.5)*4,tip=(k-1.5)*6;
    c.beginPath();c.moveTo(x+dx-2,y+3);c.quadraticCurveTo(x+tip*.4,y-t*.65,x+tip,y-t+hash(i+k)*6);c.quadraticCurveTo(x+dx+3,y-t*.45,x+dx+3,y+4);c.fill();
   }
   c.strokeStyle='#a1d47a';c.lineWidth=1.4;c.beginPath();c.moveTo(x-2,y+1);c.lineTo(x+2,y-t*.64);c.stroke();
  }
  // Restrained horizontal streaks in the closest layer reflect actual speed.
  if(velocity>.35){
   c.strokeStyle='rgba(199,224,152,'+(.08+velocity*.20)+')';c.lineWidth=1.4;
   c.beginPath();c.moveTo(x-8,y+6);c.lineTo(x-8-velocity*27,y+6);c.stroke();
  }
 });
 // The car's world position, wheels, suspension and passing scenery all
 // respond to the same simulation. No artificial forward jump on a shift.
 const size=Math.min(.72,Math.max(.48,w/540));
 const moving=clamp(d.v/37,0,1),angle=-Math.atan(at.grade*exaggeration);
 // A few short motion trails behind the car reinforce the perceived surge.
 // They shrink naturally as the car loses speed on a hill.
 if(moving>.45||moving>.26&&d.accel>.6){
  c.save();c.translate(anchor,ground(anchor)-4);c.rotate(angle);
  c.strokeStyle='rgba(255,255,238,'+(Math.min(.70,.12+moving*.35+Math.max(0,d.accel)*.10)*moving)+')';
  c.lineCap='round';c.lineWidth=1.6;
  for(let i=0;i<3;i++){
   const dx=35*size+6+i*6,y=-8-i*7,len=5+moving*17+Math.max(0,d.accel)*2;
   c.beginPath();c.moveTo(-dx,y);c.lineTo(-dx-len,y);c.stroke();
  }
  c.restore();
 }
 c.save();c.translate(anchor,ground(anchor)-4);c.rotate(angle);c.scale(size,size);
 c.fillStyle='#0003';c.beginPath();c.ellipse(0,0,37,5,0,0,Math.PI*2);c.fill();
 // Weight transfer through the suspension: nose dips when speed is lost,
 // rises as the wheels start pulling. Wheels remain planted on the slope.
 const lean=clamp(d.accel,-4.5,4.5)*-.025;
 const lugging=at.grade>.05&&d.accel<-.65&&Number(d.gear)>1;
 const bog=d.launchBog&&!d.failure?d.launchBog:null;
 const shake=bog?(1-bog.elapsed/BAD_LAUNCH_SECONDS*.55):0;
 const shudder=bog?Math.sin(bog.elapsed*44)*4.6*shake:lugging?Math.sin(d.time*35)*Math.min(2.4,-d.accel*.48):0;
 const judder=bog?Math.sin(bog.elapsed*31)*.12*shake:0;
 c.save();c.translate(bog?Math.sin(bog.elapsed*38)*2.8*shake:0,-7+shudder);c.rotate(lean+judder);c.translate(0,7);
 c.fillStyle='#a84922';c.beginPath();c.roundRect(-36,-27,72,22,7);c.fill();
 c.fillStyle='#f28b38';c.beginPath();c.moveTo(-37,-12);c.lineTo(-35,-27);c.quadraticCurveTo(-27,-29,-20,-30);c.lineTo(-8,-45);c.quadraticCurveTo(5,-48,19,-41);c.lineTo(29,-31);c.lineTo(36,-28);c.quadraticCurveTo(41,-25,40,-12);c.lineTo(34,-8);c.lineTo(-31,-8);c.closePath();c.fill();
 c.fillStyle='#253d4e';c.beginPath();c.moveTo(-15,-31);c.lineTo(-6,-41);c.lineTo(5,-42);c.lineTo(5,-31);c.closePath();c.fill();
 c.beginPath();c.moveTo(9,-42);c.lineTo(17,-38);c.lineTo(24,-31);c.lineTo(9,-31);c.closePath();c.fill();
 c.strokeStyle='#a84922';c.lineWidth=1.3;c.beginPath();c.moveTo(7,-30);c.lineTo(7,-12);c.stroke();
 c.fillStyle='#fff3c0';c.fillRect(34,-25,6,5);c.fillStyle='#d83532';c.fillRect(-36,-24,5,5);
 c.fillStyle='#fbd5a2';c.fillRect(11,-26,6,2);
 c.restore();
 for(const x of [-23,24]){
  c.save();c.translate(x,-7);c.rotate(d.x/.31);c.fillStyle='#1e2529';c.beginPath();c.arc(0,0,10,0,7);c.fill();c.fillStyle='#a3b2b6';c.beginPath();c.arc(0,0,5.6,0,7);c.fill();c.strokeStyle=moving>.62?'#74858a':'#53646a';c.lineWidth=moving>.62?1.8:1.4;c.globalAlpha=moving>.62?.55:1;for(let a=0;a<3;a++){c.beginPath();c.moveTo(Math.cos(a*Math.PI/3)*4,Math.sin(a*Math.PI/3)*4);c.lineTo(-Math.cos(a*Math.PI/3)*4,-Math.sin(a*Math.PI/3)*4);c.stroke()}c.globalAlpha=1;c.restore()
 }
 c.restore();
}
api.render=render;
})(typeof window!=='undefined'?window:globalThis);
