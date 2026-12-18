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
