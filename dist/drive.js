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
 const accel=clamp(net/mass*3.3,-4.6,4.0);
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
const api={makeTerrain,create,shift,tick,recommendation,warning,rawRPM,rpm,forces,acceleration,GRACE,REDLINE};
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
 const at=d.terrain.sample(d.x), scale=Math.max(1.0,w/225), exaggeration=3.05, base=h*.68;
 // The car is a world-space object: it drives through a stationary view until
 // it nears the right edge, then the camera glides to a new framing.
 if(!d.camera||d.camera.width!==w){
  d.camera={left:d.x-w*.15/scale,elev:at.height,width:w,lastTime:d.time,pan:null};
 }
 const cam=d.camera, dt=clamp(d.time-cam.lastTime,0,.15);cam.lastTime=d.time;
 const carScreenX=()=> (d.x-cam.left)*scale;
 if(!cam.pan&&carScreenX()>w*.62)cam.pan={start:cam.left,end:d.x-w*.21/scale,elapsed:0,duration:.9+Math.min(.35,d.v/95)};
 if(cam.pan&&dt>0){
   const p=cam.pan;p.elapsed+=dt;const t=clamp(p.elapsed/p.duration,0,1);
   cam.left=lerp(p.start,p.end,smooth(t));if(t>=1)cam.pan=null;
 }
 // Prevent the car ever leaving the viewport, even after a very fast descent.
 if(carScreenX()>w*.72)cam.left=d.x-w*.72/scale;
 // Leave visible vertical travel on hills, catching up slowly to the car.
 if(dt>0)cam.elev=lerp(cam.elev,at.height,1-Math.exp(-dt*.8));
 cam.elev=clamp(cam.elev,at.height-h*.36/(scale*exaggeration),at.height+h*.16/(scale*exaggeration));
 const anchor=carScreenX(),xToWorld=x=>cam.left+x/scale,ground=x=>base-(d.terrain.sample(xToWorld(x)).height-cam.elev)*scale*exaggeration;
 const sky=c.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#8cccf1');sky.addColorStop(1,'#e2f4ef');c.fillStyle=sky;c.fillRect(0,0,w,h);
 c.fillStyle='#fff2b8';c.beginPath();c.arc(w*.81,h*.23,Math.min(24,h*.12),0,Math.PI*2);c.fill();
 // Slow parallax on the distant landscape and clouds.
 function hills(color,baseline,amplitude,freq,parallax){
  c.beginPath();c.moveTo(0,h);for(let x=0;x<=w+5;x+=5){const q=x+cam.left*scale*parallax;c.lineTo(x,h*baseline+(Math.sin(q*freq)+.4*Math.sin(q*freq*1.87+2))*h*amplitude)}
  c.lineTo(w,h);c.closePath();c.fillStyle=color;c.fill();
 }
 hills('#91c9b5',.55,.07,.013,.18);hills('#70aa83',.68,.085,.015,.33);
 c.globalAlpha=.68;c.fillStyle='#ffffff';
 for(let i=0;i<4;i++){let x=((i*128-cam.left*scale*.12)%(w+160)+w+160)%(w+160)-75,y=18+(i%2)*17;c.beginPath();c.ellipse(x,y,28,8,0,0,7);c.ellipse(x-13,y+2,17,7,0,0,7);c.ellipse(x+10,y+1,18,8,0,0,7);c.fill()}
 c.globalAlpha=1;
 // Roadside trees are fixed in world space, unlike the distant parallax layers.
 const treeStart=Math.floor(xToWorld(-40)/23)*23;
 for(let m=treeStart;m<xToWorld(w+45);m+=23){
   const jitter=Math.sin(m*4.1)*6, world=m+jitter,x=(world-cam.left)*scale;
   const y=ground(x)+4, height=12+(Math.sin(m*.33)+1)*6;
   c.fillStyle='#5d5136';c.fillRect(x-2,y-height*.42,4,height*.43);
   c.fillStyle='#388361';c.beginPath();c.ellipse(x,y-height*.68,height*.34,height*.40,0,0,Math.PI*2);c.fill();
   c.fillStyle='#5aac72';c.beginPath();c.ellipse(x-4,y-height*.78,height*.22,height*.30,0,0,Math.PI*2);c.fill();
 }
 c.beginPath();c.moveTo(0,h);for(let x=0;x<=w+4;x+=4)c.lineTo(x,ground(x)+5);c.lineTo(w,h);c.closePath();
 const grass=c.createLinearGradient(0,base-20,0,h);grass.addColorStop(0,'#68bf65');grass.addColorStop(1,'#367e46');c.fillStyle=grass;c.fill();
 // Grass tufts below the road.
 c.strokeStyle='#80c879';c.lineWidth=1.5;
 const first=Math.floor(xToWorld(0)/12)*12;
 for(let m=first;m<xToWorld(w)+10;m+=12){const x=anchor+(m-d.x)*scale,y=ground(x)+15+Math.abs(Math.sin(m*.8))*9;c.beginPath();c.moveTo(x-4,y+4);c.lineTo(x,y-2);c.lineTo(x+4,y+4);c.stroke()}
 c.beginPath();for(let x=0;x<=w+4;x+=4){if(x===0)c.moveTo(x,ground(x));else c.lineTo(x,ground(x))}
 c.strokeStyle='#35454c';c.lineWidth=7;c.lineJoin='round';c.stroke();
 c.strokeStyle='#d8dbc7';c.lineWidth=1.4;c.setLineDash([7,6]);c.lineDashOffset=-cam.left*scale;c.stroke();c.setLineDash([]);
 // Reflector posts offer a close, stationary visual reference for speed.
 for(let m=Math.floor(xToWorld(0)/10)*10;m<xToWorld(w)+10;m+=10){
  const x=(m-cam.left)*scale,y=ground(x)+9;
  c.fillStyle='#e4e6e1';c.fillRect(x-1.6,y-9,3.2,10);
  c.fillStyle='#d45847';c.fillRect(x-1.6,y-8,3.2,3);
 }
 // The car's world position, wheels, suspension and passing scenery all
 // respond to the same simulation. No artificial forward jump on a shift.
 const size=Math.min(.72,Math.max(.48,w/540));
 const moving=clamp(d.v/27,0,1),angle=-Math.atan(at.grade*exaggeration);
 // A few short motion trails behind the car reinforce the perceived surge.
 // They shrink naturally as the car loses speed on a hill.
 if(moving>.38&&d.accel>.35){
  c.save();c.translate(anchor,ground(anchor)-4);c.rotate(angle);
  c.strokeStyle='rgba(255,255,238,'+(Math.min(.62,d.accel*.15)*moving)+')';
  c.lineCap='round';c.lineWidth=1.6;
  for(let i=0;i<3;i++){
   const dx=35*size+6+i*6,y=-8-i*7,len=7+moving*10+Math.max(0,d.accel)*2;
   c.beginPath();c.moveTo(-dx,y);c.lineTo(-dx-len,y);c.stroke();
  }
  c.restore();
 }
 c.save();c.translate(anchor,ground(anchor)-4);c.rotate(angle);c.scale(size,size);
 c.fillStyle='#0003';c.beginPath();c.ellipse(0,0,37,5,0,0,Math.PI*2);c.fill();
 // Weight transfer through the suspension: nose dips when speed is lost,
 // rises as the wheels start pulling. Wheels remain planted on the slope.
 const lean=clamp(d.accel,-4,4)*-.018;
 const lugging=at.grade>.05&&d.accel<-.65&&Number(d.gear)>1;
 const shudder=lugging?Math.sin(d.time*35)*Math.min(1.8,-d.accel*.38):0;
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
