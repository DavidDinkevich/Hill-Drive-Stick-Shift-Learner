const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../docs/engine.js');
const { gears, positions } = engine;

test('random practice never asks for the current gear', () => {
  for (const source of gears) {
    for (let i = 0; i < 100; i++) {
      const target = engine.nextGear(source, 'any', null, () => i / 100);
      assert.ok(gears.includes(target));
      assert.notEqual(target, source);
    }
  }
});

test('continuous gesture moves across the neutral gate to the target detent', () => {
  let knob = positions['5'];
  let pointer = positions['5'];
  for (const next of [{ x: 296, y: 150 }, { x: 180, y: 150 }, positions['4']]) {
    knob = engine.slideGate(knob, pointer, next);
    pointer = next;
  }
  assert.equal(engine.finishGear(knob, '5'), '4');
  assert.equal(engine.finishGear(positions['5'], '5'), null);
});

test('misses record both intended transitions and actual gear confusions', () => {
  const record = engine.emptyRecord();
  engine.recordAnswer(record, '5', '3', '4', false, 0);
  engine.recordAnswer(record, '5', '3', '3', true, 1);
  assert.equal(record.attempts['5>3'], 2);
  assert.equal(record.errors['5>3'], 1);
  assert.equal(record.confusions['5>3>4'], 1);
  assert.equal(record.best, 1);
  assert.equal(record.correct, 1);
  assert.equal(record.missed, 1);
});

test('fresh adaptive models are uniform, exclude the current gear and guarantee exploration', () => {
  const model=engine.createAdaptiveModel();
  for(const source of gears){
    const probabilities=Object.fromEntries(engine.adaptiveDistribution(source,model));
    assert.equal(Object.keys(probabilities).length,6);
    assert.ok(!(source in probabilities));
    assert.ok(Math.abs(Object.values(probabilities).reduce((a,b)=>a+b,0)-1)<1e-12);
    for(const p of Object.values(probabilities))assert.ok(Math.abs(p-1/6)<1e-12);
    for(let i=0;i<100;i++)assert.notEqual(engine.nextAdaptiveGear(source,model,()=>i/100),source);
  }
});

test('adaptive sampling prioritizes recent misses but correct answers rapidly reduce priority', () => {
  const model=engine.createAdaptiveModel();
  const initial=model.scores['4'];
  for(let i=0;i<4;i++)engine.updateAdaptiveModel(model,'4',false);
  const hard=model.scores['4'];assert.ok(hard>initial+.45);
  // Three other completed shifts expire the cooldown.
  for(const gear of ['1','2','5'])engine.updateAdaptiveModel(model,gear,true);
  const odds=Object.fromEntries(engine.adaptiveDistribution('N',model));
  assert.ok(odds['4']>odds['3']*2);
  for(const p of Object.values(odds))assert.ok(p>=engine.ADAPTIVE.exploration/6-1e-12);
  for(let i=0;i<4;i++)engine.updateAdaptiveModel(model,'4',true);
  assert.ok(model.scores['4']<hard*.34);
  assert.equal(model.scores['3'],initial,'only the requested gear gets an EMA update');
  assert.equal(engine.createAdaptiveModel().scores['4'],initial,'a new session forgets the old EMA');
});

test('cooldown reduces immediate repetition without excluding difficult gears', () => {
  const model=engine.createAdaptiveModel();
  for(let i=0;i<4;i++)engine.updateAdaptiveModel(model,'4',false);
  const recent=Object.fromEntries(engine.adaptiveDistribution('N',model))['4'];
  model.recent=[];
  const expired=Object.fromEntries(engine.adaptiveDistribution('N',model))['4'];
  assert.ok(recent<expired);
  assert.ok(recent>=.05-1e-12);
});

test('dated history retains every answer and reconstructs session-specific histograms', () => {
  const record=engine.emptyRecord();
  // Simulate a legacy answer with no date; it must remain in lifetime stats.
  engine.recordAnswer(record,'N','1','1',true,1);
  const t1=Date.UTC(2026,11,18,9);
  engine.recordPracticeAnswer(record,'visit-a','N','4','3',false,0,t1);
  engine.recordPracticeAnswer(record,'visit-a','N','4','4',true,1,t1+1000);
  engine.recordPracticeAnswer(record,'visit-b','4','3','3',true,2,t1+86400000);
  engine.appendHistory(record,'visit-b',[t1+86401000,'free','3','','4',1,2]);
  engine.appendHistory(record,'visit-b',[t1+86402000,'failure','4','','stall',0,2]);
  assert.equal(record.correct,3);
  assert.equal(record.missed,1);
  assert.equal(record.history.length,2);
  assert.equal(record.history[0].events.length,2);
  assert.equal(record.history[0].startedAt,t1);
  assert.equal(record.history[0].lastAt,t1+1000);
  const earlier=engine.recordFromEvents(record.history[0].events);
  assert.equal(earlier.attempts['N>4'],2);
  assert.equal(earlier.errors['N>4'],1);
  const later=engine.recordFromEvents(record.history[1].events);
  assert.equal(later.correct,1);
  assert.equal(later.missed,0);
  assert.equal(later.freeShifts,1);
  assert.equal(later.failures.stall,1);
  assert.equal(later.best,2);
  const restored=JSON.parse(JSON.stringify(record));
  assert.deepEqual(restored,record);
  assert.ok(!JSON.stringify(record).includes('scores'),'EMA is not persisted with statistics');
});

test('Learn Gears migration combines the former practices exactly once and preserves visits',()=>{
  const any=engine.emptyRecord(),adaptive=engine.emptyRecord(),teacher=engine.emptyRecord(),drive=engine.emptyRecord();
  // Legacy totals from before timestamped history.
  engine.recordAnswer(any,'N','1','1',true,9);
  engine.recordPracticeAnswer(any,'visit-1','N','4','3',false,0,100);
  engine.recordPracticeAnswer(adaptive,'visit-1','N','4','4',true,2,200);
  engine.recordPracticeAnswer(any,'visit-1','4','5','5',true,1,300);
  engine.recordPracticeAnswer(adaptive,'visit-2','N','4','3',false,0,500);
  engine.recordPracticeAnswer(teacher,'visit-3','N','3','3',true,3,600);
  engine.recordPracticeAnswer(drive,'visit-4','N','1','1',true,4,700);
  const input={'student:any':any,'student:adaptive':adaptive,'teacher:adaptive':teacher,'teacher:drive':drive};
  const output=engine.migrateMemoryPractice(input);
  assert.ok(!('student:adaptive' in output)&&!('teacher:adaptive' in output));
  assert.equal(output['student:any'].best,9);
  assert.equal(output['student:any'].correct,3);
  assert.equal(output['student:any'].missed,2);
  assert.equal(output['student:any'].attempts['N>4'],3);
  assert.equal(output['student:any'].errors['N>4'],2);
  assert.equal(output['student:any'].confusions['N>4>3'],2);
  assert.equal(output['student:any'].history.length,2);
  assert.deepEqual(output['student:any'].history[0].events.map(e=>e[0]),[100,200,300]);
  assert.equal(output['student:any'].history[0].lastAt,300);
  assert.deepEqual(output['teacher:any'],teacher);
  assert.deepEqual(output['teacher:drive'],drive,'legacy teacher Hill Drive history is retained');
  assert.deepEqual(engine.migrateMemoryPractice(JSON.parse(JSON.stringify(output))),output,'reload must not double-count');
  assert.equal(input['student:any'].correct,2,'migration does not mutate original records');
});

test('distance snapshots track personal best and elapsed time without disturbing shift history',()=>{
  const record=engine.emptyRecord();
  const t=Date.UTC(2026,11,18,12);
  // An old Hill Drive streak is not a distance record.
  engine.recordPracticeAnswer(record,'visit-a','N','1','1',true,7,t);
  assert.equal(record.bestDistance,0);
  engine.recordDriveRun(record,'visit-a','run-a',253.9,15.9,'active',t+15000);
  engine.recordPracticeAnswer(record,'visit-a','1','2','2',true,8,t+16000);
  engine.recordDriveRun(record,'visit-a','run-a',812.4,42.3,'gameOver',t+42000);
  assert.equal(record.history[0].events.filter(e=>e[1]==='driveRun').length,1);
  const snapshot=record.history[0].events.find(e=>e[1]==='driveRun');
  assert.deepEqual(snapshot,[t+42000,'driveRun','run-a','gameOver',812,42]);
  assert.equal(record.bestDistance,812);
  assert.equal(record.bestTime,42);
  assert.equal(record.best,8);
  assert.equal(record.correct,2);
  // A shorter later run must not overwrite the best distance.
  engine.recordDriveRun(record,'visit-b','run-b',101,60,'left',t+86400000);
  assert.equal(record.bestDistance,812);
  assert.equal(record.bestTime,60);
  const first=engine.recordFromEvents(record.history[0].events);
  const second=engine.recordFromEvents(record.history[1].events);
  assert.equal(first.bestDistance,812);
  assert.equal(first.bestTime,42);
  assert.equal(second.bestDistance,101);
  assert.equal(second.bestTime,60);
  assert.equal(engine.aggregate([first,second]).bestDistance,812);
  assert.equal(engine.aggregate([first,second]).bestTime,60);
  assert.equal(engine.aggregate([first,second]).correct,2);
  assert.deepEqual(JSON.parse(JSON.stringify(record)),record);
});

test('a running distance snapshot is updated in the original visit across other events',()=>{
  const record=engine.emptyRecord();
  engine.recordDriveRun(record,'A','drive-a',100,10,'active',1000);
  engine.recordPracticeAnswer(record,'B','1','2','2',true,1,2000);
  engine.recordDriveRun(record,'A','drive-a',987,70,'left',3000);
  assert.equal(record.history.length,2);
  assert.equal(record.history[0].events.length,1);
  assert.equal(record.history[0].events[0][4],987);
  assert.equal(record.history[0].lastAt,3000);
  assert.equal(record.history[1].events[0][1],'answer');
  assert.equal(record.bestDistance,987);
});

test('driving progress separates censored distances and uses a distance-weighted damage rate',()=>{
 const r=engine.emptyRecord();
 const save=(id,meters,loss,status,t,correct=5,missed=1)=>engine.recordDriveRun(r,'visit',id,meters,60,status,t,{heartsLost:loss,correct,missed});
 save('a',1000,10,'gameOver',1000);
 save('b',100,1,'left',2000);
 save('c',3000,10,'gameOver',3000);
 save('d',0,2,'restart',4000); // a bad launch still counts in the aggregate
 save('e',2000,4,'active',5000);
 save('b',150,1.5,'left',2000); // update the same run
 const runs=engine.driveProgress(r.history[0].events);
 assert.equal(runs.runs.length,5);
 assert.equal(runs.completedCount,2);
 assert.equal(runs.averageDistance,2000);
 assert.equal(runs.recentDistance,2000);
 assert.equal(runs.runs.find(a=>a.id==='b').completed,false);
 assert.equal(runs.runs.find(a=>a.id==='d').rate,null);
 assert.equal(runs.runs.find(a=>a.id==='a').correct,5);
 assert.ok(Math.abs(runs.damageRate-(27.5/6.15))<1e-10);
 assert.equal(runs.recentRate,runs.damageRate);
 assert.ok(Math.abs(runs.runs.at(-1).rollingRate-runs.damageRate)<1e-10);
 assert.equal(runs.runs.at(-1).rollingDistance,2000);
});

test('legacy interrupted runs do not imply zero damage; game-over runs used ten hearts',()=>{
 const events=[
  [100,'driveRun','a','left',900,40],
  [200,'driveRun','b','gameOver',2000,80],
  [300,'driveRun','c','active',500,30,{heartsLost:0,correct:8,missed:0}],
  [400,'driveRun','d','restart',80,5,{heartsLost:.5,correct:1,missed:0}],
 ];
 const progress=engine.driveProgress(events,2);
 assert.equal(progress.runs[0].heartsLost,null);
 assert.equal(progress.runs[1].heartsLost,10);
 assert.equal(progress.runs[2].rate,0);
 assert.equal(progress.runs[3].rate,null);
 assert.equal(progress.averageDistance,2000);
 assert.equal(progress.measuredCount,3);
 assert.ok(Math.abs(progress.damageRate-10.5/2.58)<1e-10);
 assert.ok(Math.abs(progress.recentRate-.5/.58)<1e-10);
 assert.equal(engine.driveProgress(events.slice(0,1)).averageDistance,null);
 assert.equal(engine.driveProgress(events.slice(0,1)).damageRate,null);
 assert.equal(engine.driveProgress([]).runs.length,0);
});

test('only the most recent five completed distances contribute to the rolling mean',()=>{
 const events=[];
 for(let i=1;i<=7;i++)events.push([i,'driveRun','run-'+i,'gameOver',i*1000,200]);
 events.push([8,'driveRun','stop','left',50,3,{heartsLost:0,correct:1,missed:0}]);
 const progress=engine.driveProgress(events);
 assert.equal(progress.averageDistance,4000);
 assert.equal(progress.recentDistance,5000);
 assert.equal(progress.runs.at(-1).rollingDistance,5000);
 assert.equal(progress.completedCount,7);
});
