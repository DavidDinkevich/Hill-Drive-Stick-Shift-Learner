(() => {
'use strict';
const E=window.GearEngine, D=window.HillDrive, {gears,positions,names}=E;
const el=id=>document.getElementById(id), SVG='http://www.w3.org/2000/svg', STORE='gear-trainer-stats-v2';
const modes=['student','teacher'], difficulties=['any','drive','realistic'];
let storageOK=true, data={}, difficulty='any', session=null, screen='home', returnScreen='home', timer=null, reactionTimer=null, drag=null;
const makeKey=(mode,diff)=>mode+':'+diff;
try {
 const original=JSON.parse(localStorage.getItem(STORE)||'{}');
 const parsed=E.migrateMemoryPractice(original);
 // Save the merged record once, making migration idempotent on reload.
 const migrated=modes.some(m=>Object.prototype.hasOwnProperty.call(original,m+':adaptive'));
 for(const mode of modes) for(const diff of difficulties){
  const key=makeKey(mode,diff), value=parsed[key];
  if(value&&typeof value==='object')data[key]={...E.emptyRecord(),...value};
 }
 if(migrated)localStorage.setItem(STORE,JSON.stringify(parsed));
} catch {storageOK=false}
function getRecord(mode,diff){const key=makeKey(mode,diff);return data[key]|| (data[key]=E.emptyRecord())}
function save(){try{localStorage.setItem(STORE,JSON.stringify(data));storageOK=true}catch{storageOK=false}}
function formatDistance(meters){return (Math.max(0,Number(meters)||0)/1000).toFixed(2)+' km'}
function formatDuration(seconds){const n=Math.max(0,Math.floor(Number(seconds)||0));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0')}
function titleCase(s){return s[0].toUpperCase()+s.slice(1)}
const difficultyNames={any:'Learn Gears',drive:'Hill Drive',realistic:'Classic (old)'};
// A visit spans retries and mode switches, but it is never serialized.
// Reloading (or returning after 30 minutes without an answer) starts fresh.
const visitId=()=>window.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let practiceVisit=visitId(),lastActivity=Date.now(),models={},historyLimit=50,runHistoryLimit=15;
function beginActivity(){
 const now=Date.now();
 if(now-lastActivity>30*60*1000){practiceVisit=visitId();models={}}
 lastActivity=now;return now;
}
function modelFor(mode){return models[mode]||(models[mode]=E.createAdaptiveModel())}
function nextPracticeGear(mode,diff,source,previous){
 return diff==='any'?E.nextAdaptiveGear(source,modelFor(mode)):E.nextGear(source,diff,previous);
}
function logEvent(record,event){E.appendHistory(record,practiceVisit,event)}
function checkpointDrive(s,status='active',force=false){
 if(!s?.drive||!s.runId||s.runStartedAtSim===null||s.state==='ended'&&status!=='gameOver')return;
 if(!force&&s.drive.time-s.lastRunCheckpoint<5)return;
 const record=getRecord(s.mode,s.difficulty),elapsed=s.drive.time-s.runStartedAtSim;
 E.recordDriveRun(record,s.runVisit,s.runId,s.drive.x,elapsed,status,Date.now(),{heartsLost:D.MAX_HEARTS-s.drive.hearts,correct:s.runCorrect,missed:s.runMissed});
 s.lastRunCheckpoint=s.drive.time;save();
}
function renderDistanceScore(s){
 const best=Math.max(getRecord(s.mode,s.difficulty).bestDistance||0,s.drive.x);
 el('streak').textContent=formatDistance(s.drive.x);
 el('best').textContent=formatDistance(best);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpointDrive(session,'active',true)});
window.addEventListener('pagehide',()=>checkpointDrive(session,'active',true));

function setScreen(name){
 screen=name;for(const id of ['home','game','stats'])el(id).hidden=id!==name;
 if(name==='home')updateHome();
 if(name==='stats')renderStats();
 window.scrollTo(0,0);
}
function updateHome(){
 document.querySelectorAll('[data-difficulty]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.difficulty===difficulty)));
 const driving=difficulty==='drive';
 el('difficultyHint').textContent=driving?'Drive over hills with automatic throttle and guided shifts.':'Practice all gear positions, with extra attention to the gears you miss.';
 el('memoryModes').hidden=driving;el('driveMode').hidden=!driving;
 for(const mode of modes)el('home'+titleCase(mode)+'Best').textContent='Best: '+getRecord(mode,'any').best;
 el('homeDriveBest').textContent='Best: '+formatDistance(getRecord('student','drive').bestDistance);
}
document.querySelectorAll('[data-difficulty]').forEach(b=>b.addEventListener('click',()=>{difficulty=b.dataset.difficulty;updateHome()}));
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>startGame(b.dataset.mode,'any')));
el('playDrive').addEventListener('click',()=>startGame('student','drive'));
const nodes={};
const heartIcons=[];
for(let i=0;i<D.MAX_HEARTS;i++){
 const heart=document.createElementNS(SVG,'svg'),shape=document.createElementNS(SVG,'path');
 heart.setAttribute('class','heart');heart.setAttribute('viewBox','0 0 24 24');heart.setAttribute('aria-hidden','true');
 shape.setAttribute('d','M12 21 3.7 13C-3 6.1 5.8-1.1 12 5.9 18.2-1.1 27 6.1 20.3 13Z');
 const defs=document.createElementNS(SVG,'defs'),gradient=document.createElementNS(SVG,'linearGradient');
 gradient.setAttribute('id','heart-half-'+i);
 for(const [offset,color] of [['0%','#f76170'],['50%','#f76170'],['50%','#4b424c'],['100%','#4b424c']]){
  const stop=document.createElementNS(SVG,'stop');stop.setAttribute('offset',offset);stop.setAttribute('stop-color',color);gradient.append(stop);
 }
 defs.append(gradient);heart.append(defs,shape);el('hearts').append(heart);heartIcons.push(heart);
}
for(const gear of gears){
 const p=positions[gear], group=document.createElementNS(SVG,'g'), circle=document.createElementNS(SVG,'circle'), label=document.createElementNS(SVG,'text');
 group.setAttribute('class','gear'+(gear==='N'?' neutral':''));
 group.setAttribute('transform',`translate(${p.x} ${p.y})`);
 circle.setAttribute('r',gear==='N'?25:33);label.textContent=gear;label.setAttribute('y','-1');
 group.append(circle,label);el('gearNodes').append(group);nodes[gear]={group,label};
}
function placeKnob(p){
 el('knob').setAttribute('transform',`translate(${p.x} ${p.y})`);
}
function stopDrag(){
 if(!drag)return;
 const pointerId=drag.pointerId;drag=null;
 if(el('pattern').hasPointerCapture(pointerId))el('pattern').releasePointerCapture(pointerId);
}
function cancelTimer(){if(timer!==null){clearTimeout(timer);timer=null}}
function clearShiftReaction(){
 if(reactionTimer!==null){clearTimeout(reactionTimer);reactionTimer=null}
 const box=el('shiftReaction');
 box.hidden=true;box.className='shift-reaction';box.textContent='';
}
function showShiftReaction(result){
 clearShiftReaction();
 const box=el('shiftReaction'),icons={good:'✓',late:'◷',early:'◷',wrong:'×',neutral:'•'};
 box.hidden=false;
 box.className='shift-reaction '+result.kind;
 box.textContent=icons[result.kind]+' '+result.text;
 // Re-trigger the short entrance/fade even if the same reaction repeats.
 void box.offsetWidth;box.classList.add('visible');
 reactionTimer=setTimeout(clearShiftReaction,1850);
}
function setDrivePrompt(s,r){
 s.target=r?.gear||null;s.promptedAt=r?s.drive.time:null;
 s.reason=r?.reason||'';
}
function startGame(mode,diff,show=true){
 checkpointDrive(session,'restart',true);
 if(diff==='drive')mode='student';
 // Keep the optional label aid during retries, but reset when entering a
 // fresh practice from the menu or opening the app.
 const labelsVisible=diff==='any'&&mode==='student'&&session?.mode===mode&&session?.difficulty===diff&&!!session.labelsVisible;
 cancelTimer();stopDrag();clearShiftReaction();silenceAudio();beginActivity();
 if(el('mistakeDialog').open)el('mistakeDialog').close();
 session={mode,difficulty:diff,source:'N',previous:null,target:diff==='drive'?'1':nextPracticeGear(mode,diff,'N',null),streak:0,state:'playing',actual:null,feedback:'',paused:false,labelsVisible};
 if(diff==='drive'){session.drive=D.create();session.runId=visitId();session.runVisit=practiceVisit;session.runStartedAtSim=null;session.lastRunCheckpoint=0;session.runCorrect=0;session.runMissed=0;setDrivePrompt(session,{gear:'1',reason:'Select first to get moving.'});}
 if(show)setScreen('game');
 renderGame();
 if(show&&session.drive&&soundEnabled)playEngine(true);
}
function feedback(message,type=''){
 if(!session)return;
 session.feedback=message;session.feedbackType=type;
 el('feedback').textContent=message;el('feedback').className='feedback'+(type?' '+type:'');
}
function renderGame(){
 if(!session)return;
 const s=session, teacher=s.mode==='teacher', ended=s.state==='ended', good=s.state==='success', mistake=s.state==='mistake', driving=!!s.drive;
 // Move the same prompt between the driving cluster and the original
 // Learn Gears layout so guidance and accessibility stay in sync.
 const prompt=el('prompt'),promptFeedback=el('feedback');
 if(driving){
  if(prompt.parentElement!==el('drivePromptSlot'))el('drivePromptSlot').append(prompt);
  if(promptFeedback.parentElement!==el('driveFeedbackSlot'))el('driveFeedbackSlot').append(promptFeedback);
 }else{
  if(prompt.parentElement!==el('game'))el('game').insertBefore(prompt,el('patternCard'));
  if(promptFeedback.parentElement!==prompt)prompt.append(promptFeedback);
 }
 const canToggleLabels=!teacher&&s.difficulty==='any'&&!ended;
 const toggle=el('labelsToggle');
 el('patternFooter').hidden=!canToggleLabels;toggle.hidden=!canToggleLabels;toggle.setAttribute('aria-pressed',String(!!s.labelsVisible));
 toggle.setAttribute('aria-label',s.labelsVisible?'Hide gear labels':'Show gear labels');
 toggle.title=s.labelsVisible?'Hide gear labels':'Show gear labels';
 el('game').classList.toggle('driving',driving);el('driveScene').hidden=!driving;
 el('gameMode').textContent=driving?'Hill Drive':titleCase(s.mode)+' · '+difficultyNames[s.difficulty];
 el('scoreLabel').textContent=driving?'Distance':'Current streak';el('bestLabel').textContent=driving?'Best distance':'Best streak';
 if(driving)renderDistanceScore(s);
 else{el('streak').textContent=s.streak;el('best').textContent=getRecord(s.mode,s.difficulty).best;}
 el('promptLabel').textContent=ended?(driving?'Run ended':'Streak ended'):s.paused&&!driving?'Paused':mistake?'Incorrect shift':s.target?(teacher?'Call out':'Shift to'):'Hold gear';
 el('target').textContent=ended&&driving?'Game over':s.target?names[s.target]:names[s.source];
 el('feedback').textContent=s.feedback||(driving?(s.reason||''):(teacher?'Starting from '+names[s.source]:'Drag the shifter toward the requested gear.'));
 el('feedback').className='feedback'+(s.feedbackType?' '+s.feedbackType:'');
 for(const gear of gears){
   const {group,label}=nodes[gear];
   group.classList.toggle('target',teacher&&!ended&&gear===s.target&&!good&&!mistake);
   group.classList.toggle('success',good&&gear===s.target);
   group.classList.toggle('error',(ended||mistake)&&gear===s.actual);
   group.classList.toggle('expected',(ended&&!driving||mistake)&&gear===s.target);
   label.style.display=(teacher||ended&&!driving||canToggleLabels&&s.labelsVisible)?'':'none';
 }
 el('knob').style.display=teacher?'none':'';
 el('knob').classList.toggle('correct',good);
 el('knob').classList.toggle('incorrect',(ended||mistake)&&!driving&&gears.includes(s.actual));
 const displayGear=driving?s.drive.gear:ended&&gears.includes(s.actual)?s.actual:good?s.target:s.source;
 if(!drag)placeKnob(positions[displayGear]||positions.N);
 el('pattern').style.cursor=!teacher&&!ended&&!good&&!mistake&&!s.paused?'grab':'default';
 el('teacherControls').hidden=!teacher||ended;
 el('endedControls').hidden=!ended;
 el('correct').disabled=s.state!=='playing'||!s.target||s.paused;el('wrong').disabled=s.state!=='playing'||!s.target||s.paused;
 if(driving)renderDriveHUD();
}
function advance(){
 if(!session)return;
 const s=session;
 s.previous=s.source;s.source=s.target;
 if(s.drive)setDrivePrompt(s,null)
 else s.target=nextPracticeGear(s.mode,s.difficulty,s.source,s.previous);
 s.state='playing';s.actual=null;s.feedback='';s.feedbackType='';
 renderGame();
}
function driveAnswer(actual){
 const s=session, expected=s.target, record=getRecord(s.mode,s.difficulty),time=beginActivity(),from=s.source;
 if(s.runStartedAtSim===null){s.runStartedAtSim=s.drive.time;s.lastRunCheckpoint=s.drive.time;}
 const reaction=D.shiftFeedback(s.drive,actual,expected,s.promptedAt);
 const wasBogging=!!s.drive.launchBog,wasStalled=s.drive.stalled;
 const {valid,damage,cause}=D.attemptShift(s.drive,actual,expected);
 // Trigger from the shift gesture itself for mobile audio autoplay policies.
 if(valid&&s.drive.launchBog&&!wasBogging)playEngine(true);
 if(valid&&(wasBogging||wasStalled)&&!s.drive.launchBog){stopStallSound();if(soundEnabled)playEngine(true)}
 if(damage)showShiftReaction({kind:damage===.5?'early':'wrong',text:(cause==='shiftDamage'?reaction.text:cause==='orangeShift'?'Orange zone':'Red zone')+' · −'+(damage===.5?'½':'1')+' ♥'});
 else showShiftReaction(reaction);
 // A voluntary shift while holding is an experiment, not a failed guided shift.
 if(!expected){
   logEvent(record,[time,valid?'free':'rejected',from,'',actual,valid?1:0,s.streak]);
   if(valid){record.freeShifts=(record.freeShifts||0)+1;s.previous=s.source;s.source=actual;s.reason='';s.feedback='';s.feedbackType=''}
   else {s.feedback='Reverse is blocked on this forward course.';s.feedbackType='bad'}
   save();if(s.drive.failure)engineFailure(s);else renderGame();return;
 }
 const correct=actual===expected;
 if(correct){s.streak++;s.runCorrect++}else s.runMissed++;
 E.recordPracticeAnswer(record,practiceVisit,s.source,expected,actual,correct,s.streak,time);
 save();s.actual=actual;
 if(s.drive.failure){engineFailure(s);return}
 if(correct){
   if(s.mode==='teacher'){advance();return}
   s.state='success';s.feedback=damage?'Correct gear · −'+(damage===.5?'½':'1')+' heart':'Correct!';s.feedbackType=damage===1?'bad':damage===.5?'caution':'ok';renderGame();
   timer=setTimeout(()=>{timer=null;if(session===s&&s.state==='success')advance()},400);
 }else{
   s.streak=0;
   if(valid){s.previous=s.source;s.source=actual}
   s.state='mistake';s.feedback=actual==='?'?'Incorrect. Keep going.':actual==='R'?'Reverse is blocked on this forward course.':s.drive.launchBog?'Too high a gear to start. The engine is struggling.':names[actual]+' selected instead.';s.feedbackType='bad';renderGame();
   timer=setTimeout(()=>{
    timer=null;if(session!==s||s.state!=='mistake')return;
    s.state='playing';s.actual=null;s.target=null;s.feedback='';s.feedbackType='';
    setDrivePrompt(s,D.recommendation(s.drive));
    renderGame();
   },700);
 }
}
function answer(actual){
 if(!session||session.state!=='playing'||session.paused||!actual)return;
 const s=session;
 if(s.drive){driveAnswer(actual);return}
 const correct=actual===s.target;
 if(correct)s.streak++;
 const time=beginActivity();
 if(s.difficulty==='any')E.updateAdaptiveModel(modelFor(s.mode),s.target,correct);
 E.recordPracticeAnswer(getRecord(s.mode,s.difficulty),practiceVisit,s.source,s.target,actual,correct,s.streak,time);
 save();
 s.actual=actual;
 if(correct){
   if(s.mode==='teacher'){advance();return}
   s.state='success';s.feedback='Correct!';s.feedbackType='ok';renderGame();
   timer=setTimeout(()=>{timer=null;if(session===s&&s.state==='success')advance()},480);
 } else {
   s.state='ended';s.feedback=actual==='?'?'Incorrect — the streak has ended.':'Selected '+names[actual]+' instead.';s.feedbackType='bad';
   renderGame();
 }
}
el('labelsToggle').addEventListener('click',()=>{
 if(!session||session.difficulty!=='any'||session.mode!=='student'||session.state==='ended')return;
 session.labelsVisible=!session.labelsVisible;renderGame();
});
el('correct').addEventListener('click',()=>answer(session?.target));
el('wrong').addEventListener('click',()=>{
 if(session?.state!=='playing'||!session.target||session.paused)return;
 el('mistakeContext').textContent='From '+names[session.source]+' to '+names[session.target]+'.';
 el('mistakeChoices').replaceChildren();
 for(const gear of ['1','3','5','2','4','R','N']){
   const button=document.createElement('button');button.type='button';button.dataset.gear=gear;button.textContent=gear==='N'?'Neutral':gear;button.disabled=gear===session.target;
   button.addEventListener('click',()=>{el('mistakeDialog').close();answer(gear)});
   el('mistakeChoices').append(button);
 }
 el('mistakeDialog').showModal();
});
el('unknown').addEventListener('click',()=>{el('mistakeDialog').close();answer('?')});
el('cancelMistake').addEventListener('click',()=>el('mistakeDialog').close());
el('restart').addEventListener('click',()=>{if(session)startGame(session.mode,session.difficulty)});
el('retry').addEventListener('click',()=>{if(session)startGame(session.mode,session.difficulty)});
el('menu').addEventListener('click',()=>{checkpointDrive(session,'left',true);cancelTimer();stopDrag();clearShiftReaction();session=null;setScreen('home')});
const pattern=el('pattern');
function getPoint(event){
 const point=pattern.createSVGPoint();point.x=event.clientX;point.y=event.clientY;
 return point.matrixTransform(pattern.getScreenCTM().inverse());
}
function pointerToGate(event){
 const p=getPoint(event);
 return {x:p.x-drag.offset.x,y:p.y-drag.offset.y};
}
pattern.addEventListener('pointerdown',event=>{
 if(!session||session.mode!=='student'||session.state!=='playing'||session.paused||drag||event.button!==0)return;
 const pointer=getPoint(event), knob=positions[session.source];
 if(E.distance(pointer,knob)>55){feedback('Start at the white shifter.');return}
 event.preventDefault();
 drag={pointerId:event.pointerId,knob:{...knob},last:{...knob},offset:{x:pointer.x-knob.x,y:pointer.y-knob.y}};
 pattern.setPointerCapture(event.pointerId);pattern.style.cursor='grabbing';
 if(!session.drive)feedback('Move toward the requested gear.');
});
function move(event){
 if(!drag||event.pointerId!==drag.pointerId)return;
 if(event.cancelable)event.preventDefault();
 const samples=event.getCoalescedEvents?.()||[];
 for(const sample of samples.length?samples:[event]){
   const p=pointerToGate(sample);
   let arrived=false;
   drag.knob=E.slideGate(drag.knob,drag.last,p,knob=>{
     if(session.target&&E.hitGear(knob)===session.target){arrived=true;return false}
   });
   drag.last=p;
   placeKnob(drag.knob);
   if(arrived){
     const target=session.target;
     stopDrag();
     answer(target);
     return;
   }
 }
}
pattern.addEventListener('pointermove',move);
pattern.addEventListener('pointerup',event=>{
 if(!drag||event.pointerId!==drag.pointerId)return;
 move(event);
 // Correct arrivals commit as soon as they happen; their later release
 // must not submit a second answer or accidentally penalize the player.
 if(!drag)return;
 const selected=E.finishGear(drag.knob,session.source);
 stopDrag();pattern.style.cursor='grab';
 if(selected){answer(selected)}else{placeKnob(positions[session.source]);feedback('Move toward another gear to complete the shift.')}
});
pattern.addEventListener('pointercancel',event=>{if(drag?.pointerId===event.pointerId){stopDrag();if(session)renderGame()}});
pattern.addEventListener('lostpointercapture',event=>{if(drag?.pointerId===event.pointerId){drag=null;if(session)renderGame()}});
function openStats(from){if(from==='game')checkpointDrive(session,'active',true);returnScreen=from;historyLimit=50;runHistoryLimit=15;el('periodFilter').value='all';stopDrag();el('difficultyFilter').value=from==='game'&&session?session.difficulty:difficulty;el('modeFilter').value=from==='game'&&session?session.mode:'all';if(from==='game'&&session)renderGame();setScreen('stats')}
el('homeStats').addEventListener('click',()=>openStats('home'));
el('gameStats').addEventListener('click',()=>openStats('game'));
el('results').addEventListener('click',()=>openStats('game'));
el('statsBack').addEventListener('click',()=>{setScreen(returnScreen==='game'&&session?'game':'home');if(screen==='game'){renderGame();if(session.drive&&!session.paused&&session.state!=='ended'&&soundEnabled)playEngine(true)}});
function create(tag,cls,text){
 const node=document.createElement(tag);
 if(cls)node.className=cls;if(text!==undefined)node.textContent=text;
 return node;
}
function dayKey(timestamp){
 const d=new Date(timestamp);
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function dayLabel(key){return new Date(key+'T12:00:00').toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})}
function momentLabel(timestamp){return new Date(timestamp).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}
function historyRowsFor(records){
 const entries=[];
 for(const {mode,diff,record} of records){
   for(const visit of record.history||[])for(const event of visit.events||[])
    entries.push({mode,diff,id:visit.id,event});
 }
 return entries.sort((a,b)=>b.event[0]-a.event[0]);
}
function populatePeriods(entries){
 const select=el('periodFilter'),previous=select.value||'all',days=new Set(),visits=new Map();
 for(const row of entries){
   const time=row.event[0];days.add(dayKey(time));
   const visit=visits.get(row.id)||{start:time,count:0};
   visit.start=Math.min(time,visit.start);visit.count++;visits.set(row.id,visit);
 }
 select.replaceChildren(new Option('All time','all'));
 if(days.size){
   const group=document.createElement('optgroup');group.label='By date';
   for(const key of [...days].sort().reverse())group.append(new Option(dayLabel(key),'day:'+key));
   select.append(group);
 }
 if(visits.size){
   const group=document.createElement('optgroup');group.label='By session';
   for(const [id,visit] of [...visits].sort((a,b)=>b[1].start-a[1].start))
    group.append(new Option(momentLabel(visit.start)+' · '+visit.count+' events','visit:'+id));
   select.append(group);
 }
 select.value=[...select.options].some(o=>o.value===previous)?previous:'all';
 return select.value;
}
function renderHistory(entries,period,legacy){
 const list=el('historyRows');list.replaceChildren();
 el('historyCaption').textContent=period==='all'?
  'Newest first. '+entries.length+' dated events.'+(legacy?' Earlier answers remain in lifetime totals; dates were not recorded before this update.':''):
  entries.length+' recorded events in this period.';
 if(!entries.length)list.append(create('p','','No dated events yet.'));
 for(const {mode,diff,event} of entries.slice(0,historyLimit)){
  const [time,kind,from,target,actual,correct]=event;
  const row=create('div','history-row'),body=create('div'),meta=create('div','confusion-detail',
   momentLabel(time)+' · '+(diff==='drive'?'Hill Drive'+(mode==='teacher'?' (legacy teacher)':''):titleCase(mode)+' · '+difficultyNames[diff]));
  let description,status;
  if(kind==='answer'){description=from+' → '+target;status=correct?'✓ Correct':'× '+(actual==='?'?'Missed':'Selected '+actual);}
  else if(kind==='failure'){description=actual==='shiftDamage'?'Game over · incorrect shift':actual==='orangeShift'?'Game over · orange-zone shift':actual==='orangeTime'?'Game over · sustained orange RPM':'Engine '+(actual==='stall'?'stalled':'over-rev');status='Game over'}
  else if(kind==='driveRun'){description='Drive · '+formatDistance(actual);status=formatDuration(correct)+(target==='gameOver'?' · Game over':'');}
  else if(kind==='stall'){description='Engine stalled';status='Recovered'}
  else {description=from+' → '+actual;status=kind==='free'?'Free shift':'Blocked'}
  body.append(create('strong','',description),meta);
  const outcome=create('span','history-outcome '+(kind==='answer'?(correct?'good':'bad'):kind==='failure'||kind==='stall'||kind==='rejected'?'bad':''),status);
  row.append(body,outcome);list.append(row);
 }
 el('historyMore').hidden=entries.length<=historyLimit;
}
function formatRate(value){return value===null?'—':value.toFixed(1)+' ♥/km'}
function runStatus(run){
 if(run.completed)return 'Game over';
 if(session?.runId===run.id&&session.state!=='ended')return 'In progress';
 return run.status==='restart'?'Restarted':'Stopped early';
}
function chartNode(tag,attrs={},text=null){
 const node=document.createElementNS(SVG,tag);
 for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
 if(text!==null)node.textContent=text;
 return node;
}
function renderRunPlot(svg,runs,pointValue,rollingValue,unit){
 svg.replaceChildren();
 const points=runs.map(pointValue),trend=runs.map(rollingValue);
 const values=[...points,...trend].filter(v=>v!==null&&Number.isFinite(v));
 svg.toggleAttribute('hidden',values.length===0);
 if(!values.length)return false;
 const width=360,height=195,left=44,right=13,top=13,bottom=34,plotW=width-left-right,plotH=height-top-bottom;
 const max=Math.max(unit==='km'?.1:1,values.reduce((a,b)=>Math.max(a,b),0));
 const power=10**Math.floor(Math.log10(max/4));
 const step=([1,2,2.5,5,10].find(v=>v*power>=max/4)||10)*power;
 const ymax=step*4;
 const x=i=>left+(runs.length===1?plotW/2:i/(runs.length-1)*plotW);
 const y=v=>top+plotH*(1-v/ymax);
 const axisNumber=n=>unit==='km'?Number(n.toFixed(3)).toString():Number(n.toFixed(2)).toString();
 for(let i=0;i<=4;i++){
  const v=i*step,h=y(v);
  svg.append(chartNode('line',{class:'chart-grid',x1:left,y1:h,x2:width-right,y2:h}),chartNode('text',{class:'chart-label',x:left-5,y:h+3,'text-anchor':'end'},axisNumber(v)));
 }
 svg.append(chartNode('text',{class:'chart-unit',x:4,y:9},unit));
 const first=0,last=runs.length-1;
 const tickIndices=runs.length<=5?runs.map((_,i)=>i):[first,Math.round(last/4),Math.round(last/2),Math.round(last*3/4),last];
 for(const i of new Set(tickIndices))svg.append(chartNode('text',{class:'chart-label',x:x(i),y:height-16,'text-anchor':i===first&&last>0?'start':i===last&&last>0?'end':'middle'},String(runs[i].index)));
 svg.append(chartNode('text',{class:'chart-unit',x:left+plotW/2,y:height-2,'text-anchor':'middle'},'Run (oldest → newest)'));
 let path='',open=false;
 trend.forEach((v,i)=>{if(v===null||!Number.isFinite(v)){open=false;return}path+=(open?' L':' M')+x(i).toFixed(2)+' '+y(v).toFixed(2);open=true});
 if(path)svg.append(chartNode('path',{class:'chart-trend',d:path}));
 trend.forEach((v,i)=>{if(v!==null&&Number.isFinite(v)&&runs.length===1)svg.append(chartNode('circle',{class:'chart-trend-dot',cx:x(i),cy:y(v),r:3.5}))});
 points.forEach((v,i)=>{
  if(v===null||!Number.isFinite(v))return;
  const run=runs[i],dot=chartNode('circle',{class:'run-point '+(run.completed?'completed':'stopped'),cx:x(i),cy:y(v),r:runs.length>80?2.3:4});
  dot.append(chartNode('title',{},'Run '+run.index+' · '+momentLabel(run.time)+' · '+runStatus(run)+' · '+(unit==='km'?formatDistance(run.meters):formatRate(v))));
  svg.append(dot);
 });
 return true;
}
function renderDriveProgress(events,visible){
 el('driveProgress').hidden=!visible;if(!visible)return;
 const progress=E.driveProgress(events),runs=progress.runs;
 el('driveRunCount').textContent=runs.length?runs.length+' recorded run'+(runs.length===1?'':'s')+' · '+progress.completedCount+' game over · '+(runs.length-progress.completedCount)+' stopped or in progress':'No recorded drives yet. Start a Hill Drive run to see your progress.';
 el('driveProgressContent').hidden=!runs.length;
 if(!runs.length)return;
 el('avgDriveDistance').textContent=progress.averageDistance===null?'—':formatDistance(progress.averageDistance);
 el('recentDriveDistance').textContent=progress.recentDistance===null?'—':formatDistance(progress.recentDistance);
 el('avgDriveRate').textContent=formatRate(progress.damageRate);
 el('recentDriveRate').textContent=formatRate(progress.recentRate);
 renderRunPlot(el('distancePlot'),runs,r=>r.meters/1000,r=>r.rollingDistance===null?null:r.rollingDistance/1000,'km');
 el('damagePlotEmpty').hidden=renderRunPlot(el('damagePlot'),runs,r=>r.rate,r=>r.rollingRate,'♥/km');
 const list=el('driveRunRows');list.replaceChildren();
 for(const run of [...runs].reverse().slice(0,runHistoryLimit)){
  const row=create('div','run-row'),head=create('div','run-row-head'),info=create('div','run-row-info');
  head.append(create('strong','','Run '+run.index+' · '+formatDistance(run.meters)),create('span',run.completed?'run-completed':'run-stopped',runStatus(run)));
  info.append(create('span','',momentLabel(run.time)+' · '+formatDuration(run.seconds)));
  const details=[];
  details.push(run.heartsLost===null?'Heart loss not recorded':run.heartsLost+' ♥ lost');
  if(run.rate!==null)details.push(formatRate(run.rate));
  if(run.correct!==null&&run.missed!==null&&run.correct+run.missed>0)details.push(Math.round(100*run.correct/(run.correct+run.missed))+'% shift accuracy');
  info.append(create('span','',details.join(' · ')));
  row.append(head,info);list.append(row);
 }
 el('runHistoryMore').hidden=runs.length<=runHistoryLimit;
}
function renderStats(){
 const mode=el('modeFilter').value,diff=el('difficultyFilter').value;
 const records=[];
 for(const m of modes)for(const d of difficulties)
  if((mode==='all'||m===mode)&&(diff==='all'||d===diff))records.push({mode:m,diff:d,record:getRecord(m,d)});
 const entries=historyRowsFor(records),period=populatePeriods(entries);
 const filtered=entries.filter(row=>period==='all'||(period.startsWith('day:')?dayKey(row.event[0])===period.slice(4):row.id===period.slice(6)));
 const selected=period==='all'?records.map(r=>r.record):[E.recordFromEvents(filtered.map(r=>r.event))];
 const total=E.aggregate(selected);
 el('driveStats').hidden=diff!=='drive'&&diff!=='all';
 const drives=period==='all'?records.filter(r=>r.diff==='drive').map(r=>r.record):
  [E.recordFromEvents(filtered.filter(r=>r.diff==='drive').map(r=>r.event))];
 renderHistory(filtered,period,records.reduce((n,r)=>n+r.record.correct+r.record.missed,0)>entries.filter(r=>r.event[1]==='answer').length);
 el('overrevCount').textContent=drives.reduce((n,r)=>n+(r.failures?.overrev||0),0);
 el('stallCount').textContent=drives.reduce((n,r)=>n+(r.failures?.stall||0),0);
 el('freeShiftCount').textContent=drives.reduce((n,r)=>n+(r.freeShifts||0),0);
 const driveTotal=E.aggregate(drives);
 const memoryRecords=period==='all'?records.filter(r=>r.diff!=='drive').map(r=>r.record):[E.recordFromEvents(filtered.filter(r=>r.diff!=='drive').map(r=>r.event))];
 const memoryBest=E.aggregate(memoryRecords).best;
 el('statsBestLabel').textContent=diff==='drive'?'Best distance':'Best streak';
 el('statsBest').textContent=diff==='drive'?formatDistance(driveTotal.bestDistance):memoryBest;
 el('statsBest').classList.toggle('distance-score',diff==='drive');
 el('driveBestDistanceWrap').hidden=diff==='drive';
 el('driveBestDistance').textContent=formatDistance(driveTotal.bestDistance);
 el('driveBestTime').textContent=formatDuration(driveTotal.bestTime);
 el('statsRight').textContent=total.correct;el('statsWrong').textContent=total.missed;
 renderDriveProgress(filtered.filter(row=>row.diff==='drive').map(row=>row.event),diff==='drive'||diff==='all');
 const bins=gears.map(gear=>{
   let missed=0,attempts=0;
   for(const source of gears){const key=source+'>'+gear;missed+=total.errors[key]||0;attempts+=total.attempts[key]||0}
   return {gear,missed,attempts};
 });
 el('histogram').replaceChildren();
 for(const {gear,missed,attempts} of bins){
   const row=create('div','hist-row'),track=create('div','hist-track'),fill=create('div','hist-fill');
   fill.style.width=(attempts?missed/attempts*100:0)+'%';track.append(fill);
   const count=create('span','hist-numbers',missed+' / '+attempts);
   row.append(create('span','',gear),track,count);row.setAttribute('aria-label',names[gear]+': '+missed+' misses in '+attempts+' attempts');el('histogram').append(row);
 }
 const table=el('matrix');table.replaceChildren();
 const thead=create('thead'),heading=create('tr');heading.append(create('th','','From'));
 for(const gear of gears){const th=create('th','',gear);th.scope='col';heading.append(th)}
 thead.append(heading);table.append(thead);
 const tbody=create('tbody');
 for(const source of gears){
   const row=create('tr'),label=create('th','',source);label.scope='row';row.append(label);
   for(const target of gears){
     const n=total.errors[source+'>'+target]||0,attempts=total.attempts[source+'>'+target]||0;
     const cell=create('td',source===target?'na':n?'hit':'',source===target?'—':String(n));
     cell.title=names[source]+' to '+names[target]+': '+n+' misses in '+attempts+' attempts';row.append(cell);
   }
   tbody.append(row);
 }
 table.append(tbody);
 const groups={};
 for(const [key,count] of Object.entries(total.confusions)){
   const [from,target,actual]=key.split('>');
   const label=target+'>'+actual;
   const group=groups[label]||(groups[label]={target,actual,count:0,sources:{}});
   group.count+=count;group.sources[from]=(group.sources[from]||0)+count;
 }
 const sorted=Object.values(groups).sort((a,b)=>b.count-a.count);
 el('confusions').replaceChildren();
 if(!sorted.length)el('confusions').append(create('p','','No incorrect answers recorded yet.'));
 for(const group of sorted){
   const row=create('div','confusion-row'),description=create('div');
   const pair=create('div','',names[group.target]+' → '+(group.actual==='?'?'Unknown':names[group.actual]));
   const from=create('div','confusion-detail','From '+Object.entries(group.sources).sort((a,b)=>b[1]-a[1]).map(([g,n])=>g+' ('+n+')').join(', '));
   description.append(pair,from);row.append(description,create('strong','',String(group.count)));el('confusions').append(row);
 }
 el('storageInfo').textContent=storageOK?'Statistics are saved on this device.':'The latest statistics could not be saved on this device. Previously saved data is unchanged.';
}
for(const id of ['modeFilter','difficultyFilter'])el(id).addEventListener('change',()=>{historyLimit=50;runHistoryLimit=15;el('periodFilter').value='all';renderStats()});
el('periodFilter').addEventListener('change',()=>{historyLimit=50;runHistoryLimit=15;renderStats()});
el('historyMore').addEventListener('click',()=>{historyLimit+=50;renderStats()});
el('runHistoryMore').addEventListener('click',()=>{runHistoryLimit+=15;renderStats()});
el('clearStats').addEventListener('click',()=>{
 if(!confirm('Delete every saved score and mistake on this device?'))return;
 const old=session;session=null;data={};models={};practiceVisit=visitId();lastActivity=Date.now();historyLimit=50;runHistoryLimit=15;el('periodFilter').value='all';save();if(old)startGame(old.mode,old.difficulty,false);renderStats();
});
// Hill Drive runtime. Rendering and simulation use a single animation loop.
let lastFrame=0,lastPaint=0,soundEnabled=true,audioBlocked=false,audioPending=false,audioMode='smooth';
try{soundEnabled=localStorage.getItem('gear-engine-sound')!=='off'}catch{}
const audio=el('engineAudio');
audio.muted=false;audio.volume=.72;audio.preservesPitch=false;audio.webkitPreservesPitch=false;audio.mozPreservesPitch=false;
let context=null,voice=null,voiceGain=null,voicePending=false,voiceResumePending=false,voiceBroken=false,voicePlaying=false;
let lastRate=1,lastRateTime=0,lastNativeRateTime=0,nativeBlobURL=null,nativeBlobUsed=false;
const stallAudio=el('stallAudio'),stallRate=window.StallAudio.SAMPLE_RATE;
const stallSamples=window.StallAudio.makeStallSound(D.BAD_LAUNCH_SECONDS,stallRate);
stallAudio.src=URL.createObjectURL(new Blob([window.StallAudio.encodeWav(stallSamples,stallRate)],{type:'audio/wav'}));
stallAudio.volume=.85;
let stallSource=null,stallBuffer=null,stallPlayback=null;
function stopStallSound(){
 if(stallSource){try{stallSource.stop()}catch{}stallSource.disconnect();stallSource=null}
 if(!stallAudio.paused)stallAudio.pause();
 stallPlayback=null;
}
function playStallSound(d){
 if(!soundEnabled||!soundActive()||!d.launchBog||d.failure||stallPlayback===d.launchBog)return;
 stopStallSound();silenceEngine();stallPlayback=d.launchBog;
 const offset=Math.max(0,Math.min(D.BAD_LAUNCH_SECONDS-.02,d.launchBog.elapsed));
 // Use the already-unlocked context in Smooth mode. No async fetch or new
 // audio context is needed when shifting, and the native WAV is a fallback.
 if(audioMode==='smooth'&&context?.state==='running'){
  try{
   if(!stallBuffer){stallBuffer=context.createBuffer(1,stallSamples.length,stallRate);stallBuffer.copyToChannel(stallSamples,0)}
   const source=context.createBufferSource();source.buffer=stallBuffer;
   const gain=context.createGain();gain.gain.value=.76;
   source.connect(gain);gain.connect(context.destination);
   source.onended=()=>{try{source.disconnect();gain.disconnect()}catch{};if(stallSource===source)stallSource=null};
   source.start(0,offset);stallSource=source;return;
  }catch{}
 }
 try{stallAudio.currentTime=offset;const result=stallAudio.play();if(result?.catch)result.catch(()=>{});}catch{}
}
// Load the loop once into memory, avoiding media-range re-fetches at loop boundaries.
const loopData=fetch('engine-loop-v2.wav').then(response=>{if(!response.ok)throw Error('Audio unavailable');return response.arrayBuffer()}).then(buffer=>{
 nativeBlobURL=URL.createObjectURL(new Blob([buffer],{type:'audio/wav'}));
 return buffer;
}).catch(()=>null);
function soundActive(){return !!session?.drive&&screen==='game'&&!session.paused&&session.state!=='ended'&&!document.hidden&&!el('mistakeDialog').open}
function engineSoundActive(){return soundActive()&&!session.drive.launchBog&&!session.drive.stalled}
function smoothReady(){return !!voice&&context?.state==='running'&&!voiceBroken}
function persistAudio(){try{localStorage.setItem('gear-engine-sound',soundEnabled?'on':'off')}catch{}}
function setAudioMode(mode){audioMode=mode}


function renderDriveHUD(drawScene=true){
 const s=session;if(!s?.drive)return;const d=s.drive;
 renderDistanceScore(s);
 const speed=Math.round(d.v*3.6);
 el('speedValue').textContent=speed;el('speedMeter').setAttribute('aria-valuenow',Math.min(160,speed));el('speedMeter').setAttribute('aria-valuetext',speed+' km/h');
 el('speedNeedle').setAttribute('transform','rotate('+(-126+252*Math.min(1,Math.max(0,d.v*3.6/160)))+' 60 50)');
 const r=Math.round(d.rpm/50)*50;
 el('rpmValue').textContent=r;el('rpmMeter').setAttribute('aria-valuenow',Math.min(6500,r));
 el('rpmNeedle').setAttribute('transform','rotate('+(-126+252*Math.min(1,Math.max(0,d.rpm/6500)))+' 60 50)');
 const rpmBand=D.rpmZone(d.rpm);
 const health=el('hearts');
 if(health.getAttribute('aria-valuenow')!==String(d.hearts)){
  health.setAttribute('aria-valuenow',d.hearts);health.setAttribute('aria-valuetext',d.hearts+' of '+D.MAX_HEARTS+' hearts');
  heartIcons.forEach((heart,i)=>{
   const remaining=d.hearts-i,shape=heart.lastElementChild;
   heart.classList.toggle('empty',remaining<=0);
   if(remaining===.5)shape.setAttribute('fill','url(#heart-half-'+i+')');
   else shape.removeAttribute('fill');
  });
  health.classList.remove('damaged');
  if(d.hearts<D.MAX_HEARTS){void health.offsetWidth;health.classList.add('damaged')}
 }
 el('rpmMeter').setAttribute('aria-valuetext',r+' RPM, '+rpmBand);
 const warning=D.warning(d);
 const box=el('engineWarning');
 box.hidden=!warning||s.state==='ended';el('driveFeedbackSlot').hidden=!box.hidden;box.classList.toggle('danger-warning',warning&&warning.type!=='caution');
 box.textContent=warning?warning.label+(warning.remaining!==undefined?' · −'+(warning.damage===.5?'½':'1')+' ♥ in '+Math.ceil(warning.remaining)+'s':''):'';
 const pauseButton=el('pauseButton'),pauseLabel=s.paused?'Resume':'Pause';
 pauseButton.setAttribute('aria-label',pauseLabel);pauseButton.title=pauseLabel;pauseButton.setAttribute('aria-pressed',String(s.paused));
 el('sceneOverlay').hidden=!s.paused&&s.state!=='ended';el('sceneOverlay').textContent=s.state==='ended'?'Game over':'Paused';
 const soundButton=el('soundButton'),soundLabel=soundEnabled?(audioBlocked&&!smoothReady()?'Enable sound':'Sound on'):'Sound off';
 soundButton.setAttribute('aria-label',soundLabel);soundButton.title=soundLabel;soundButton.setAttribute('aria-pressed',String(soundEnabled&&(!audioBlocked||smoothReady())));
 if(drawScene)D.render(el('roadCanvas'),d);
}
function fadeVoice(on){
 if(!voiceGain||!context||voicePlaying===on)return;
 voicePlaying=on;voiceGain.gain.setTargetAtTime(on ? .55 : 0,context.currentTime,.06);
}
function nativePlay(explicit=false){
 if(explicit)audioBlocked=false;
 if(!soundEnabled||!engineSoundActive()||audioBlocked||audioPending||!audio.paused)return;
 if(nativeBlobURL&&!nativeBlobUsed){audio.src=nativeBlobURL;nativeBlobUsed=true}
 audio.muted=false;audio.preservesPitch=false;audio.webkitPreservesPitch=false;
 if(session?.drive)audio.playbackRate=rateFor(session.drive.rpm);
 audioPending=true;
 try{
   const result=audio.play();
   if(result&&typeof result.then==='function')result.then(()=>{audioPending=false;if(!soundEnabled||!engineSoundActive()||(audioMode==='smooth'&&smoothReady()))audio.pause()}).catch(()=>{audioPending=false;audioBlocked=true});
   else audioPending=false;
 }catch{audioPending=false;audioBlocked=true}
}
function rateFor(rpm){return .72+Math.min(1.18,Math.max(0,rpm-800)/4550)}
function fallback(){
 voiceBroken=true;fadeVoice(false);
 setAudioMode('compatible');
 if(soundEnabled&&engineSoundActive())nativePlay();
}
function prepareVoice(){
 if(!context||voice||voicePending||voiceBroken)return;
 voicePending=true;
 loopData.then(buffer=>{
   if(!buffer)throw Error('Audio not loaded');
   return context.decodeAudioData(buffer.slice(0));
 }).then(decoded=>{
   if(!context||voiceBroken)return;
   voice=context.createBufferSource();voice.buffer=decoded;voice.loop=true;
   voice.loopStart=0;voice.loopEnd=decoded.duration;
   voiceGain=context.createGain();voiceGain.gain.value=0;
   lastRate=rateFor(session?.drive?.rpm||850);voice.playbackRate.value=lastRate;
   voice.connect(voiceGain);voiceGain.connect(context.destination);voice.start();
   if(audioMode==='smooth'&&soundEnabled&&engineSoundActive()&&context.state==='running'){
     fadeVoice(true);if(!audio.paused)audio.pause();audioBlocked=false;
   }
 }).catch(fallback).finally(()=>{voicePending=false});
}
function resumeVoice(explicit){
 if(!context||voiceBroken||context.state==='running'||voiceResumePending)return;
 voiceResumePending=true;
 try{
  context.resume().then(()=>{voiceResumePending=false;if(context.state==='running'){audioBlocked=false;prepareVoice()}}).catch(()=>{voiceResumePending=false;if(explicit)fallback()});
 }catch{voiceResumePending=false;fallback()}
}
function playEngine(explicit=false){
 if(explicit)audioBlocked=false;
 if(!soundEnabled||!soundActive())return;
 if(session.drive.launchBog){playStallSound(session.drive);return}
 if(session.drive.stalled)return;
 if(audioMode==='compatible'){nativePlay(explicit);return}
 if(!context&&!voiceBroken&&explicit){
   // Establish a playback audio session from a genuine user gesture.
   try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
   const AC=window.AudioContext||window.webkitAudioContext;
   if(!AC){fallback();nativePlay(explicit);return}
   try{context=new AC();context.addEventListener?.('statechange',()=>{
     if(context.state==='running'){prepareVoice();if(smoothReady()&&soundEnabled&&engineSoundActive()&&audioMode==='smooth'){fadeVoice(true);if(!audio.paused)audio.pause();audioBlocked=false}}
   })}catch{fallback();nativePlay(explicit);return}
 }
 if(voiceBroken){nativePlay(explicit);return}
 if(context){resumeVoice(explicit);prepareVoice()}
 // Native playback is a bridge while the loop decodes, or if Web Audio
 // is interrupted. Once the smooth loop runs, the bridge stops.
 if(smoothReady()){fadeVoice(true);if(!audio.paused)audio.pause();audioBlocked=false}
 else nativePlay(explicit);
}
function silenceEngine(){fadeVoice(false);if(!audio.paused)audio.pause()}
function silenceAudio(){silenceEngine();stopStallSound()}
audio.addEventListener('error',()=>{if(!smoothReady())audioBlocked=true});
el('soundButton').addEventListener('click',()=>{
 if(audioBlocked&&!smoothReady()){soundEnabled=true;playEngine(true)}
 else if(soundEnabled){soundEnabled=false;silenceAudio()}
 else{soundEnabled=true;playEngine(true)}
 persistAudio();renderDriveHUD();
});
el('pauseButton').addEventListener('click',()=>{
 if(!session?.drive||session.state==='ended')return;
 stopDrag();session.paused=!session.paused;
 if(session.paused)checkpointDrive(session,'active',true);
 if(!session.paused&&soundEnabled)playEngine(true);else silenceAudio();
 renderGame();
});
function updateAudio(active,d){
 if(!active||!soundEnabled){silenceAudio();return}
 if(d.launchBog){silenceEngine();playStallSound(d);return}
 if(d.stalled){silenceAudio();return}
 if(stallPlayback)stopStallSound();
 const rate=rateFor(d.rpm),now=performance.now();
 if(audioMode==='smooth'&&smoothReady()){
   fadeVoice(true);if(!audio.paused)audio.pause();
   // AudioParam glides pitch continuously. The source is never restarted
   // or seeked as the revs change.
   if(now-lastRateTime>70&&Math.abs(rate-lastRate)>.012){
     voice.playbackRate.setTargetAtTime(rate,context.currentTime,.11);
     lastRate=rate;lastRateTime=now;
   }
 }else{
   fadeVoice(false);
   if(audio.paused&&!audioBlocked)playEngine();
   // The compatibility path avoids the rapid rate changes that can
   // interrupt native mobile media playback.
   if(now-lastNativeRateTime>1400&&Math.abs(audio.playbackRate-rate)>.19&&!audio.paused){
     audio.playbackRate=rate;lastNativeRateTime=now;
   }
 }
}
function engineFailure(s){
 cancelTimer();stopDrag();clearShiftReaction();
 const r=getRecord(s.mode,s.difficulty);r.failures=r.failures||{overrev:0,stall:0};r.failures[s.drive.failure]=(r.failures[s.drive.failure]||0)+1;logEvent(r,[beginActivity(),'failure',s.drive.gear,'',s.drive.failure,0,s.streak]);save();
 s.state='ended';checkpointDrive(s,'gameOver',true);s.actual=null;s.feedback='No hearts left.';s.feedbackType='bad';renderGame();
}
function recoverStall(s,from){
 cancelTimer();stopDrag();
 const r=getRecord(s.mode,s.difficulty);r.failures=r.failures||{overrev:0,stall:0};r.failures.stall=(r.failures.stall||0)+1;
 logEvent(r,[beginActivity(),'stall',from,'1','stall',0,s.streak]);save();
 s.previous=from;s.source='N';s.state='playing';s.actual=null;s.streak=0;s.feedback='';s.feedbackType='';
 setDrivePrompt(s,D.recommendation(s.drive));
 showShiftReaction({kind:'wrong',text:'Stalled · restart in first'});renderGame();
}
function frame(now){
 const dt=lastFrame?Math.min(.05,(now-lastFrame)/1000):0;lastFrame=now;
 const s=session,active=!!s?.drive&&screen==='game'&&!s.paused&&s.state!=='ended'&&!document.hidden&&!el('mistakeDialog').open;
 if(active){
  const stalls=s.drive.stallEvents,damage=s.drive.damageSerial,from=s.drive.gear;
  D.tick(s.drive,dt);
  if(!s.drive.failure)checkpointDrive(s);
  if(s.drive.failure)engineFailure(s);
  else if(s.drive.stallEvents!==stalls)recoverStall(s,from);
  else if(s.state==='playing'&&!drag){
   const r=D.recommendation(s.drive);
   // Retain a pending instruction while the learner reads it, except if
   // an urgent RPM warning now demands a different recovery gear.
   const urgent=s.drive.overrev>0||s.drive.stall>0||D.rpmZone(s.drive.rpm)==='red';
   if(r&&(!s.target||urgent&&s.target!==r.gear)){setDrivePrompt(s,r);s.feedback='';s.feedbackType='';renderGame()}
  }
  if(s.drive.damageSerial!==damage&&!s.drive.failure&&s.drive.stallEvents===stalls){
   const orange=s.drive.lastDamageCause==='orangeTime';
   showShiftReaction({kind:orange?'early':'wrong',text:orange?'Orange zone · −½ ♥':'Red zone · −1 ♥'});
  }
 }
 if(s?.drive&&screen==='game'){
  if(active)D.render(el('roadCanvas'),s.drive);
  if(now-lastPaint>36){lastPaint=now;renderDriveHUD(!active)}
 }
 if(now-lastPaint<45||!active)updateAudio(active,s?.drive);
 requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
updateHome();
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
})();
