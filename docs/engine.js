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
 // The curriculum is deliberately ephemeral. A model is created afresh for
 // a play session, never seeded from the long-term statistics.
 const ADAPTIVE=Object.freeze({alpha:.25,temperature:.30,exploration:.30,prior:.20,cooldown:Object.freeze([.25,.50,.75])});
 function createAdaptiveModel(){return {scores:Object.fromEntries(gears.map(g=>[g,ADAPTIVE.prior])),recent:[]}}
 function updateAdaptiveModel(model,target,correct){
   if(!gears.includes(target))return;
   model.scores[target]=(1-ADAPTIVE.alpha)*model.scores[target]+ADAPTIVE.alpha*(correct?0:1);
   model.recent=[target,...model.recent].slice(0,ADAPTIVE.cooldown.length);
 }
 function adaptiveDistribution(source,model){
   const options=gears.filter(g=>g!==source);
   const max=Math.max(...options.map(g=>model.scores[g]));
   const weights=options.map(g=>{
     const i=model.recent.indexOf(g);
     const cooldown=i<0?1:ADAPTIVE.cooldown[i];
     return Math.exp((model.scores[g]-max)/ADAPTIVE.temperature)*cooldown;
   });
   const z=weights.reduce((a,b)=>a+b,0);
   return options.map((g,i)=>[g,ADAPTIVE.exploration/options.length+(1-ADAPTIVE.exploration)*weights[i]/z]);
 }
 function nextAdaptiveGear(source,model,rng=Math.random){
   const options=adaptiveDistribution(source,model);
   let roll=rng();
   for(const [g,p] of options)if((roll-=p)<0)return g;
   return options.at(-1)[0];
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
 function emptyRecord(){return {best:0,bestDistance:0,bestTime:0,correct:0,missed:0,attempts:{},errors:{},confusions:{},history:[]}}
 function recordAnswer(record,source,target,actual,correct,streak){
   const key=source+'>'+target;
   record.attempts[key]=(record.attempts[key]||0)+1;
   if(correct){record.correct++;record.best=Math.max(record.best,streak)}
   else{record.missed++;record.errors[key]=(record.errors[key]||0)+1;const confusion=source+'>'+target+'>'+actual;record.confusions[confusion]=(record.confusions[confusion]||0)+1}
 }
 // Compact tuples keep the full chronological history affordable in localStorage.
 // [timestamp, kind, starting gear, requested gear, actual gear, correct, streak]
 // kind: 'answer', 'free', 'rejected', 'stall', 'failure', or 'driveRun'.
 // Drive snapshots optionally include {heartsLost, correct, missed} as a seventh field.
 // [timestamp, 'driveRun', runId, status, meters, seconds, metrics?]
 function appendHistory(record,id,event){
   if(!Array.isArray(record.history))record.history=[];
   let visit=record.history.at(-1);
   if(!visit||visit.id!==id){visit={id,startedAt:event[0],events:[]};record.history.push(visit)}
   visit.events.push(event);
   visit.lastAt=event[0];
 }
 function recordPracticeAnswer(record,id,source,target,actual,correct,streak,time=Date.now()){
   recordAnswer(record,source,target,actual,correct,streak);
   appendHistory(record,id,[time,'answer',source,target,actual,correct?1:0,streak]);
 }
 // Update one dated snapshot per run, not one event for each checkpoint.
 // Keep the legacy best-shift streak and all transition counts untouched.
 function recordDriveRun(record,id,runId,meters,seconds,status,time=Date.now(),metrics=null){
   meters=Math.max(0,Math.floor(Number(meters)||0));
   seconds=Math.max(0,Math.floor(Number(seconds)||0));
   const details=metrics&&{
     heartsLost:Math.max(0,Math.min(10,Number(metrics.heartsLost)||0)),
     correct:Math.max(0,Math.floor(Number(metrics.correct)||0)),
     missed:Math.max(0,Math.floor(Number(metrics.missed)||0))
   };
   record.bestDistance=Math.max(record.bestDistance||0,meters);
   record.bestTime=Math.max(record.bestTime||0,seconds);
   if(!Array.isArray(record.history))record.history=[];
   let visit=null;
   for(let i=record.history.length-1;i>=0;i--){
     if(record.history[i].id===id){
       visit=record.history[i];
       const event=visit.events.find(e=>e[1]==='driveRun'&&e[2]===runId);
       if(event){
         event[0]=Math.max(event[0],time);event[3]=status;event[4]=Math.max(event[4],meters);event[5]=Math.max(event[5],seconds);
         if(details)event[6]=details;
         visit.lastAt=Math.max(visit.lastAt||0,time);return record;
       }
     }
   }
   if(!visit){visit={id,startedAt:time,lastAt:time,events:[]};record.history.push(visit)}
   const event=[time,'driveRun',runId,status,meters,seconds];
   if(details)event.push(details);
   visit.events.push(event);
   visit.lastAt=Math.max(visit.lastAt||0,time);
   return record;
 }
 // A voluntary stop is right-censored: its distance is observed, not
 // evidence the learner could not go farther. Only game overs enter the
 // completed-distance mean. Damage efficiency includes measured stops.
 function driveProgress(events,windowSize=5,minRateMeters=100){
   const unique=new Map();
   for(const event of events){
     if(event[1]!=='driveRun')continue;
     const old=unique.get(event[2]);
     if(!old||event[0]>=old[0])unique.set(event[2],event);
   }
   const runs=[...unique.values()].sort((a,b)=>a[0]-b[0]).map(([time,,id,status,meters,seconds,metrics],i)=>{
     // v22 saved distance but not remaining health. A game over always
     // used all ten hearts; an interrupted legacy run has unknown damage.
     const completed=status==='gameOver',loss=Number.isFinite(metrics?.heartsLost)?Math.max(0,Math.min(10,metrics.heartsLost)):completed?10:null;
     const distance=Math.max(0,Number(meters)||0);
     const correct=Number.isFinite(metrics?.correct)?Math.max(0,metrics.correct):null;
     const missed=Number.isFinite(metrics?.missed)?Math.max(0,metrics.missed):null;
     return {index:i+1,id,time,status,completed,meters:distance,seconds:Math.max(0,Number(seconds)||0),heartsLost:loss,correct,missed,rate:loss!==null&&distance>=minRateMeters?loss*1000/distance:null};
   });
   const complete=[],measured=[],recentComplete=[],recentMeasured=[];
   const mean=xs=>xs.length?xs.reduce((n,x)=>n+x.meters,0)/xs.length:null;
   const rate=xs=>{
     const meters=xs.reduce((n,x)=>n+x.meters,0);
     return meters>=minRateMeters?1000*xs.reduce((n,x)=>n+x.heartsLost,0)/meters:null;
   };
   for(const run of runs){
     if(run.completed){complete.push(run);recentComplete.push(run);if(recentComplete.length>windowSize)recentComplete.shift()}
     if(run.heartsLost!==null){measured.push(run);recentMeasured.push(run);if(recentMeasured.length>windowSize)recentMeasured.shift()}
     run.rollingDistance=mean(recentComplete);
     run.rollingRate=rate(recentMeasured);
   }
   return {runs,completedCount:complete.length,measuredCount:measured.length,averageDistance:mean(complete),recentDistance:mean(recentComplete),damageRate:rate(measured),recentRate:rate(recentMeasured),windowSize,minRateMeters};
 }
 function recordFromEvents(events){
   const record=emptyRecord();
   for(const [,kind,source,target,actual,correct,streak] of events){
     if(kind==='answer')recordAnswer(record,source,target,actual,!!correct,streak);
     else if(kind==='driveRun'){record.bestDistance=Math.max(record.bestDistance,Number(actual)||0);record.bestTime=Math.max(record.bestTime,Number(correct)||0);}
     else if(kind==='free')record.freeShifts=(record.freeShifts||0)+1;
     else if(kind==='failure'||kind==='stall'){record.failures=record.failures||{stall:0,overrev:0};record.failures[actual]=(record.failures[actual]||0)+1;}
   }
   return record;
 }
 function aggregate(records){
   const total=emptyRecord();
   for(const record of records){
     total.best=Math.max(total.best,record.best||0);
     total.bestDistance=Math.max(total.bestDistance,record.bestDistance||0);
     total.bestTime=Math.max(total.bestTime,record.bestTime||0);
     total.correct+=record.correct;total.missed+=record.missed;
     for(const field of ['attempts','errors','confusions']) for(const [key,n] of Object.entries(record[field]))total[field][key]=(total[field][key]||0)+n;
   }
   return total;
 }
 // v14 briefly stored Adaptive and Any gear as separate practices. Merge
 // their counts and dated events without reconstructing or double-counting
 // lifetime totals. A visit may contain moves from both former practices.
 function migrateMemoryPractice(data){
   const result={...data};
   for(const mode of ['teacher','student']){
     const oldKey=mode+':adaptive',key=mode+':any';
     if(!Object.prototype.hasOwnProperty.call(result,oldKey))continue;
     const records=[result[key],result[oldKey]].filter(r=>r&&typeof r==='object').map(r=>({...emptyRecord(),...r}));
     const merged=aggregate(records),visits=new Map();
     for(const record of records){
       for(const visit of record.history||[]){
         const current=visits.get(visit.id)||{id:visit.id,startedAt:visit.startedAt,events:[]};
         current.startedAt=Math.min(current.startedAt,visit.startedAt);
         for(const event of visit.events||[])current.events.push(event);
         visits.set(visit.id,current);
       }
     }
     merged.history=[...visits.values()].map(visit=>{
       visit.events.sort((a,b)=>a[0]-b[0]);
       visit.lastAt=visit.events.at(-1)?.[0]??visit.startedAt;
       return visit;
     }).sort((a,b)=>a.startedAt-b.startedAt);
     result[key]=merged;
     delete result[oldKey];
   }
   return result;
 }
 const api={gears,positions,names,realistic,nextGear,ADAPTIVE,createAdaptiveModel,updateAdaptiveModel,adaptiveDistribution,nextAdaptiveGear,distance,graphDistance,stepGate,slideGate,hitGear,finishGear,emptyRecord,recordAnswer,recordPracticeAnswer,appendHistory,recordDriveRun,driveProgress,recordFromEvents,aggregate,migrateMemoryPractice};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GearEngine=api;
})(typeof window!=='undefined'?window:globalThis);
