(function(root){
'use strict';
const ratios={'1':3.65,'2':2.15,'3':1.48,'4':1.19,'5':.55};
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
function random(seed){let a=seed>>>0;return()=>{a+=0x6D2B79F5;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
function makeTerrain(seed){
 const rng=random(seed), segments=[];
 let end=0,height=0,grade=0;
 function push(length,nextGrade){segments.push({start:end,length,h:height,g0:grade,g1:nextGrade});height+=length*(grade+nextGrade)/2;end+=length;grade=nextGrade}
 // Begin gently, then alternate real grades on a short hill cycle so the
 // driver never stays cruising in fifth for an extended stretch.
 push(180,.008);push(100,.016);
 let hillNumber=0;
 function hill(){
   hillNumber++;const steep=hillNumber%4===0;
   const up=steep ? .128+rng()*.018 : .080+rng()*.026, down=-.105-rng()*.045;
   push(60+rng()*28,up);
   push(steep?100+rng()*42:60+rng()*42,up*.96);
   push(45+rng()*25,down);
   push(44+rng()*30,down*.85);
   push(35+rng()*24,.005+rng()*.015);
 }
 hill();
 function extend(x){while(end<x+310)hill()}
 function sample(x){
   if(x<0)return {height:0,grade:0};
   extend(x);const s=segments.find(q=>x<=q.start+q.length)||segments.at(-1), t=clamp((x-s.start)/s.length,0,1);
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
 if(r<4000)return 180;
 if(r<4600)return lerp(180,165,(r-4000)/600);
 if(r<5100)return lerp(165,100,(r-4600)/500);
 if(r<6500)return lerp(100,18,(r-5100)/1400);
 return 8;
}
// Longitudinal forces. This arcade-style trainer deliberately exaggerates
// the acceleration response so lugging and recovery are easy to feel.
function forces(gear,v,grade){
 const mass=1380,r=rpm(gear,v);
 const throttle=.92;
 const pull=ratios[gear]?torqueAt(r)*throttle*ratios[gear]*4.1*.89/.31:0;
 const gravity=mass*9.81*grade,rolling=155+0.34*v*v;
 const limiter=Math.max(0,v-26.7)*1500;
 const assist=Math.max(0,-gravity),resistance=rolling+Math.max(0,gravity)+limiter;
 const drive=pull+assist,net=drive-resistance;
 const accel=clamp(net/mass*3.8,-5.2,4.5);
 return {pull,gravity,rolling,limiter,assist,resistance,drive,net,accel,rpm:r};
}
function acceleration(gear,v,grade){return forces(gear,v,grade).accel}
function create(seed=(Math.random()*0xffffffff)>>>0){
 return {terrain:makeTerrain(seed),x:0,v:0,gear:'N',rpm:850,grade:0,accel:0,time:0,sinceShift:0,struggleTime:0,struggleStartV:0,impact:null,overrev:0,stall:0,failure:null};
}
function shift(d,gear){
 // Forward-only hill course; reverse is not a valid driving gear here.
 if(gear==='R')return false;
 const from=d.gear, before=forces(from,d.v,d.grade), after=forces(gear,d.v,d.grade);
 d.gear=gear;d.sinceShift=0;d.struggleTime=0;d.struggleStartV=d.v;d.rpm=after.rpm;
 d.impact={from,to:gear,before,after,time:d.time,speed:d.v};d.accel=after.accel;return true;
}
const GRACE=8, REDLINE=5700;
function tick(d,dt){
 if(d.failure)return;
 d.time+=dt;d.sinceShift+=dt;
 const p=d.terrain.sample(d.x);d.grade=p.grade;
 d.accel=acceleration(d.gear,d.v,d.grade);
 if(d.grade>.055&&d.accel<-.35&&d.gear!=='N'){
  if(d.struggleTime===0)d.struggleStartV=d.v;
  d.struggleTime+=dt;
 }else {d.struggleTime=0;d.struggleStartV=d.v;}
 d.v=clamp(d.v+d.accel*dt,0,40);d.x+=d.v*dt;
 d.rpm=rpm(d.gear,d.v);
 if(d.rpm>REDLINE&&d.gear!=='N'){d.overrev+=dt}else{d.overrev=Math.max(0,d.overrev-dt*2.8)}
 const tooLow=Number(d.gear)>=2&&rawRPM(d.gear,d.v)<930&&d.v<4;
 if(tooLow){d.stall+=dt}else{d.stall=Math.max(0,d.stall-dt*2.8)}
 if(d.overrev>=GRACE)d.failure='overrev';
 if(d.stall>=GRACE)d.failure='stall';
}
function recommendation(d){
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
 if(g<5&&r>4500){
  let higher=g+1;
  if(r>REDLINE)while(higher<5&&rawRPM(String(higher),v)>4400)higher++;
  return {gear:String(higher),reason:'High RPM: the engine is running out of useful revs.'};
 }
 if(d.sinceShift<2.2)return null;
 if(g>1){
   const struggling=d.struggleTime>1.15&&(d.struggleStartV-v)*3.6>4;
   const lowRpm=r<1450;
   if(struggling||lowRpm){
    const current=forces(d.gear,v,grade);
    const candidates=[];
    for(let lower=g-1;lower>=1;lower--){
      const candidate=forces(String(lower),v,grade);
      if(candidate.rpm<4550&&candidate.accel>current.accel+.20)candidates.push({gear:String(lower),...candidate});
    }
    // Prefer the smallest downshift that restores positive acceleration, or
    // otherwise the gear with the strongest safe pulling effort.
    const best=candidates.find(q=>q.accel>.6)||candidates.sort((a,b)=>b.accel-a.accel)[0];
    if(best)return {gear:best.gear,reason:struggling?'The hill is winning — shift down for stronger pulling force.':'Low RPM — shift down to give the engine more pull.'};
   }
 }
 if(g<5){
   const higher=String(g+1),aHigher=acceleration(higher,v,grade);
   const threshold=g===4?3550:g===3?3550:3800;
   const cruisingUp=g===4&&grade<.028&&r>threshold;
   if(r>threshold&&rawRPM(higher,v)>1450&&(aHigher>-.18||cruisingUp)){
    return {gear:higher,reason:'More speed needs a higher gear to keep RPM under control.'};
   }
 }
 return null;
}
function warning(d){
 if(d.overrev>.05&&d.rpm>REDLINE)return {type:'overrev',label:'Over-rev risk · shift up!',remaining:Math.max(0,GRACE-d.overrev)};
 if(d.stall>.05&&Number(d.gear)>=2&&rawRPM(d.gear,d.v)<930&&d.v<4)return {type:'stall',label:'Stall risk · shift down!',remaining:Math.max(0,GRACE-d.stall)};
 if(d.rpm>4400&&d.gear!=='N')return {type:'caution',label:'High RPM · shift up'};
 if(Number(d.gear)>=2&&d.rpm<1150)return {type:'caution',label:'Low RPM · shift down'};
 return null;
}
// Smooth follow camera. The target moves forward when the car pulls strongly
// and back as it loses speed. The car remains a world-space object; the camera
// never jumps backwards or changes the underlying traveled distance.
function cameraFrame(d,w,h,scale,exaggeration){
 const at=d.terrain.sample(d.x);
 const speed=clamp(d.v/27,0,1), pull=clamp(d.accel/4.5,-1,1)*clamp(d.v/7,0,1);
 const target=w*clamp(.19+.15*speed+.07*pull,.14,.43);
 if(!d.camera||d.camera.width!==w||d.camera.height!==h){
  d.camera={left:d.x-target/scale,elev:at.height,width:w,height:h,time:d.time};
 }
 const cam=d.camera,dt=clamp(d.time-cam.time,0,.15);cam.time=d.time;
 if(dt>0){
  const wanted=d.x-target/scale;
  cam.left=Math.max(cam.left,lerp(cam.left,wanted,1-Math.exp(-dt*4.4)),d.x-w*.53/scale);
  cam.elev=lerp(cam.elev,at.height,1-Math.exp(-dt*1.4));
 }
 cam.elev=clamp(cam.elev,at.height-h*.30/(scale*exaggeration),at.height+h*.14/(scale*exaggeration));
 const anchor=(d.x-cam.left)*scale;
 // Near-field objects move much faster than the road; the extra displacement
 // is proportional to actual traveled distance, not an invented speed jump.
 const layer=(factor)=>scale*(cam.left+(factor-1)*d.x);
 return {at,cam,anchor,layer};
}
const api={makeTerrain,create,shift,tick,recommendation,warning,rawRPM,rpm,forces,acceleration,cameraFrame,GRACE,REDLINE};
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
 const scale=Math.max(1.0,w/225),exaggeration=3.05,base=h*.64;
 const {at,cam,anchor,layer}=cameraFrame(d,w,h,scale,exaggeration);
 const xToWorld=x=>cam.left+x/scale,ground=x=>base-(d.terrain.sample(xToWorld(x)).height-cam.elev)*scale*exaggeration;
 const sky=c.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#8cccf1');sky.addColorStop(1,'#e2f4ef');c.fillStyle=sky;c.fillRect(0,0,w,h);
 c.fillStyle='#fff2b8';c.beginPath();c.arc(w*.82,h*.21,Math.min(21,h*.115),0,Math.PI*2);c.fill();

 // Slow distant layers; use very different rates and silhouettes, so the eye
 // can judge motion even though the camera follows a moving car.
 function hills(color,baseline,amplitude,freq,parallax){
  const offset=cam.left*scale*parallax;
  c.beginPath();c.moveTo(0,h);
  for(let x=0;x<=w+6;x+=6){const q=x+offset;c.lineTo(x,h*baseline+(Math.sin(q*freq)+.37*Math.sin(q*freq*1.87+2))*h*amplitude)}
  c.lineTo(w,h);c.closePath();c.fillStyle=color;c.fill();
 }
 hills('#b2d4d5',.43,.11,.006,.055);
 hills('#84bdaf',.57,.10,.010,.19);
 hills('#60a784',.70,.095,.016,.40);
 c.globalAlpha=.76;c.fillStyle='#fff';
 const cloudOffset=cam.left*scale*.025;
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
 objects(cam.left*scale*.48,37,(x,i)=>{
  const y=Math.min(ground(x)-6,h*(.60+hash(i+59)*.07)),t=9+hash(i+7)*11;
  c.fillStyle='#48876e';c.beginPath();c.moveTo(x-t*.36,y);c.lineTo(x,y-t);c.lineTo(x+t*.36,y);c.fill();
 });
 objects(cam.left*scale,52,(x,i)=>{
  const y=ground(x)+2,t=17+hash(i+8)*17;
  c.fillStyle='#67573a';c.fillRect(x-2.2,y-t*.43,4.4,t*.44);
  c.fillStyle='#327750';c.beginPath();c.ellipse(x,y-t*.68,t*.35,t*.42,0,0,Math.PI*2);c.fill();
  c.fillStyle='#59a96b';c.beginPath();c.ellipse(x-5,y-t*.78,t*.21,t*.31,0,0,Math.PI*2);c.fill();
 });
 // Main ground and asphalt. World-anchored road dashes make the rate of
 // motion visible without relying on a repeating screen-space animation.
 c.beginPath();c.moveTo(0,h);
 for(let x=0;x<=w+4;x+=4)c.lineTo(x,ground(x)+4);
 c.lineTo(w,h);c.closePath();
 const grass=c.createLinearGradient(0,h*.4,0,h);grass.addColorStop(0,'#82c86c');grass.addColorStop(1,'#407f46');c.fillStyle=grass;c.fill();
 c.beginPath();for(let x=0;x<=w+4;x+=4){if(x===0)c.moveTo(x,ground(x));else c.lineTo(x,ground(x))}
 c.strokeStyle='#2a423e';c.lineWidth=10;c.lineJoin='round';c.stroke();
 c.strokeStyle='#516266';c.lineWidth=7;c.stroke();
 c.strokeStyle='#f2e8af';c.lineWidth=1.7;c.lineCap='round';
 const firstDash=Math.floor(xToWorld(-10)/9)*9;
 for(let m=firstDash;m<xToWorld(w+10);m+=9){
  const x=(m-cam.left)*scale,x2=(m+3.9-cam.left)*scale;
  c.beginPath();c.moveTo(x,ground(x));c.lineTo(x2,ground(x2));c.stroke();
 }
 // Roadside reflectors pass at road speed, while foreground tufts, rocks
 // and shadows move at 1.9x and 4.4x. The latter is strong optic flow even
 // on a small phone display and slows to a halt when the vehicle stops.
 objects(layer(1),25,(x,i)=>{
  const y=ground(x)+12;
  c.fillStyle='#253e35';c.fillRect(x-2.5,y-9,5,12);
  c.fillStyle='#f5f2d7';c.fillRect(x-1.8,y-10,3.6,10);
  c.fillStyle='#d45847';c.fillRect(x-1.8,y-9,3.6,3);
 });
 objects(layer(1.9),24,(x,i)=>{
  const y=ground(x)+19+hash(i+61)*13,t=5+hash(i+17)*5;
  c.fillStyle='#367b45';c.beginPath();
  c.moveTo(x-t,y+1);c.quadraticCurveTo(x-t*.4,y-t,x,y-3);c.quadraticCurveTo(x+t*.5,y-t*1.4,x+t,y+1);c.fill();
  c.strokeStyle='#a3d77f';c.lineWidth=1.5;c.beginPath();c.moveTo(x-3,y);c.lineTo(x-6,y-t);c.moveTo(x,y);c.lineTo(x+2,y-t-1);c.stroke();
 });
 // A thin, high-contrast near field. It stays below the road and never
 // blocks the small car. Larger blades and stones create a natural sense
 // of scale and speed rather than a meter or artificial speed readout.
 const nearOffset=layer(4.4),velocity=clamp(d.v/27,0,1);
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
   c.strokeStyle='rgba(199,224,152,'+(.1+velocity*.30)+')';c.lineWidth=1.4;
   c.beginPath();c.moveTo(x-8,y+6);c.lineTo(x-8-velocity*27,y+6);c.stroke();
  }
 });
 // The car's world position, wheels, suspension and passing scenery all
 // respond to the same simulation. No artificial forward jump on a shift.
 const size=Math.min(.72,Math.max(.48,w/540));
 const moving=clamp(d.v/27,0,1),angle=-Math.atan(at.grade*exaggeration);
 // A few short motion trails behind the car reinforce the perceived surge.
 // They shrink naturally as the car loses speed on a hill.
 if(moving>.32&&d.accel>.45){
  c.save();c.translate(anchor,ground(anchor)-4);c.rotate(angle);
  c.strokeStyle='rgba(255,255,238,'+(Math.min(.74,d.accel*.20)*moving)+')';
  c.lineCap='round';c.lineWidth=1.6;
  for(let i=0;i<3;i++){
   const dx=35*size+6+i*6,y=-8-i*7,len=8+moving*15+Math.max(0,d.accel)*3;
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
 const shudder=lugging?Math.sin(d.time*35)*Math.min(2.4,-d.accel*.48):0;
 c.save();c.translate(0,-7+shudder);c.rotate(lean);c.translate(0,7);
 c.fillStyle='#a84922';c.beginPath();c.roundRect(-36,-27,72,22,7);c.fill();
 c.fillStyle='#f28b38';c.beginPath();c.moveTo(-37,-12);c.lineTo(-35,-27);c.quadraticCurveTo(-27,-29,-20,-30);c.lineTo(-8,-45);c.quadraticCurveTo(5,-48,19,-41);c.lineTo(29,-31);c.lineTo(36,-28);c.quadraticCurveTo(41,-25,40,-12);c.lineTo(34,-8);c.lineTo(-31,-8);c.closePath();c.fill();
 c.fillStyle='#253d4e';c.beginPath();c.moveTo(-15,-31);c.lineTo(-6,-41);c.lineTo(5,-42);c.lineTo(5,-31);c.closePath();c.fill();
 c.beginPath();c.moveTo(9,-42);c.lineTo(17,-38);c.lineTo(24,-31);c.lineTo(9,-31);c.closePath();c.fill();
 c.strokeStyle='#a84922';c.lineWidth=1.3;c.beginPath();c.moveTo(7,-30);c.lineTo(7,-12);c.stroke();
 c.fillStyle='#fff3c0';c.fillRect(34,-25,6,5);c.fillStyle='#d83532';c.fillRect(-36,-24,5,5);
 c.fillStyle='#fbd5a2';c.fillRect(11,-26,6,2);
 c.restore();
 for(const x of [-23,24]){
  c.save();c.translate(x,-7);c.rotate(d.x/.31);c.fillStyle='#1e2529';c.beginPath();c.arc(0,0,10,0,7);c.fill();c.fillStyle='#a3b2b6';c.beginPath();c.arc(0,0,5.6,0,7);c.fill();c.strokeStyle='#53646a';c.lineWidth=1.4;for(let a=0;a<3;a++){c.beginPath();c.moveTo(Math.cos(a*Math.PI/3)*4,Math.sin(a*Math.PI/3)*4);c.lineTo(-Math.cos(a*Math.PI/3)*4,-Math.sin(a*Math.PI/3)*4);c.stroke()}c.restore()
 }
 c.restore();
}
api.render=render;
})(typeof window!=='undefined'?window:globalThis);
