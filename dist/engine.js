/* Pure simulation logic, also loadable by Node for testing. */
(function(root){
 const gears=['1','2','3','4','5','R','N'];
 const positions={'1':{x:64,y:50},'2':{x:64,y:250},'3':{x:180,y:50},'4':{x:180,y:250},'5':{x:296,y:50},R:{x:296,y:250},N:{x:180,y:150}};
 const names={'1':'1st gear','2':'2nd gear','3':'3rd gear','4':'4th gear','5':'5th gear',R:'Reverse',N:'Neutral'};
 const realistic={N:[['1',8],['R',2]],R:[['N',1]],'1':[['2',7],['N',3]],'2':[['3',6],['1',3],['N',1]],'3':[['4',5],['2',5]],'4':[['5',5],['3',5]],'5':[['4',1]]};
 function nextGear(source,difficulty,previous,rng=Math.random){
   let options=difficulty==='realistic'?realistic[source].map(([g,w])=>[g,w]):gears.filter(g=>g!==source).map(g=>[g,1]);
   if(difficulty==='realistic' && options.length>1){
     const direction=Number(source)-Number(previous);
     if(Number.isFinite(direction)&&direction!==0)options=options.map(([g,w])=>[g,Math.sign(Number(g)-Number(source))===Math.sign(direction)?w*1.7:w]);
   }
   let roll=rng()*options.reduce((sum,[,w])=>sum+w,0);
   for(const [g,w] of options){if((roll-=w)<0)return g}return options.at(-1)[0];
 }
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
 function graphDistance(a,b){
   if(Math.abs(a.x-b.x)<.001)return Math.abs(a.y-b.y);
   return Math.abs(a.y-150)+Math.abs(a.x-b.x)+Math.abs(b.y-150);
 }
 // The finger controls intent over broad regions; the knob is constrained to
 // the virtual H-gate. Rounded corners are accepted without following a thin line.
 const lanes=[64,180,296];
 const neutralBand=52, detentBand=74;
 function stepGate(current,pointer){
   const x=clamp(pointer.x,64,296), y=clamp(pointer.y,50,250);
   const dy=y-150, amount=Math.abs(dy);
   if(amount<=neutralBand)return {x,y:150};
   let lane=lanes.reduce((best,l)=>Math.abs(x-l)<Math.abs(x-best)?l:best,lanes[0]);
   const currentDepth=Math.abs(current.y-150);
   // Once deep in a vertical branch, keep it selected until the gesture moves
   // back toward neutral. A shallow branch can change lanes at a rounded corner.
   if(currentDepth>39 && Math.sign(current.y-150)===Math.sign(dy))lane=current.x;
   else if(currentDepth>.01 && lane!==current.x)return {x,y:150};
   const depth=100*clamp((amount-neutralBand)/(detentBand-neutralBand),0,1);
   return {x:lane,y:150+Math.sign(dy)*depth};
 }
 function slideGate(current,from,to,onStep){
   const count=Math.max(1,Math.ceil(distance(from,to)/4));
   for(let i=1;i<=count;i++){
     const t=i/count;
     current=stepGate(current,{x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t});
     if(onStep&&onStep(current)===false)break;
   }
   return current;
 }
 function hitGear(knob){
   if(Math.abs(knob.y-150)<12&&Math.abs(knob.x-180)<=33)return 'N';
   return gears.find(g=>g!=='N'&&distance(knob,positions[g])<=24)||null;
 }
 function finishGear(knob,source){
   const gear=hitGear(knob);
   return gear&&gear!==source?gear:null;
 }
 function emptyRecord(){return {best:0,correct:0,missed:0,attempts:{},errors:{},confusions:{}}}
 function recordAnswer(record,source,target,actual,correct,streak){
   const key=source+'>'+target;
   record.attempts[key]=(record.attempts[key]||0)+1;
   if(correct){record.correct++;record.best=Math.max(record.best,streak)}
   else{record.missed++;record.errors[key]=(record.errors[key]||0)+1;const confusion=source+'>'+target+'>'+actual;record.confusions[confusion]=(record.confusions[confusion]||0)+1}
 }
 function aggregate(records){
   const total=emptyRecord();
   for(const record of records){
     total.best=Math.max(total.best,record.best);
     total.correct+=record.correct;total.missed+=record.missed;
     for(const field of ['attempts','errors','confusions']) for(const [key,n] of Object.entries(record[field]))total[field][key]=(total[field][key]||0)+n;
   }
   return total;
 }
 const api={gears,positions,names,realistic,nextGear,distance,graphDistance,stepGate,slideGate,hitGear,finishGear,emptyRecord,recordAnswer,aggregate};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GearEngine=api;
})(typeof window!=='undefined'?window:globalThis);
