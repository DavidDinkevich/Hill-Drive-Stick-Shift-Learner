const { test } = require('node:test');
const assert = require('node:assert/strict');
const drive = require('../docs/drive.js');

test('terrain is deterministic for a given seed', () => {
  const a = drive.makeTerrain(1234);
  const b = drive.makeTerrain(1234);
  for (let x = 0; x < 2000; x += 17) {
    assert.deepEqual(a.sample(x), b.sample(x));
  }
});

test('a downshift restores acceleration on a typical hill', () => {
  const grade = 0.09;
  const speed = 22;
  const before = drive.acceleration('5', speed, grade);
  const after = drive.acceleration('4', speed, grade);
  assert.ok(before < -0.5, 'fifth gear should struggle');
  assert.ok(after > 0.5, 'fourth gear should restore acceleration');
  const car = drive.create(7);
  car.v = speed;
  car.grade = grade;
  drive.shift(car, '5');
  drive.shift(car, '4');
  assert.equal(car.v, speed, 'shifting does not teleport the car');
  assert.equal(car.accel, after);
});

test('guided drives tolerate a realistic reaction delay on seeded courses', () => {
  for (let seed = 0; seed < 10; seed++) {
    const car = drive.create(seed);
    drive.shift(car, '1');
    let pending = null;
    let shifts = 0;
    for (let step = 0; step < 6000; step++) {
      drive.tick(car, 0.05);
      assert.equal(car.failure, null, 'unexpected failure on seed ' + seed);
      const recommendation = drive.recommendation(car);
      if (recommendation && !pending) pending = { ...recommendation, at: car.time + 1.5 };
      if (pending && car.time >= pending.at) {
        assert.ok(drive.shift(car, pending.gear));
        pending = null;
        shifts++;
      }
    }
    assert.ok(shifts > 10);
  }
});

test('camera advances smoothly at steady speed with fixed-scale road projection', () => {
  const car = drive.create(321);
  car.v = 24; car.accel = 0;
  const width = 390, height = 165, scale = drive.roadProjection(width).scale;
  let prev = drive.cameraFrame(car, width, height, scale, 3.05);
  let left = prev.cam.left;
  for (let i = 0; i < 120; i++) {
    car.time += 1 / 60;
    car.x += car.v / 60;
    const frame = drive.cameraFrame(car, width, height, scale, 3.05);
    assert.ok(frame.cam.left >= left);
    assert.ok(frame.anchor >= 0 && frame.anchor < width * .54);
    assert.ok(frame.cam.left - left > 0, 'camera should move every frame');
    left = frame.cam.left;
  }
});

test('camera lets the car pull forward with acceleration and fall back as it slows', () => {
  const car = drive.create(42), w = 390, h = 165, scale = drive.roadProjection(w).scale;
  car.v = 20;
  const start = drive.cameraFrame(car, w, h, scale, 3.05).anchor;
  function advance(accel) {
    car.accel = accel;
    let frame;
    for (let i = 0; i < 90; i++) {
      car.time += 1/60;
      car.v = Math.max(0, car.v + accel/60);
      car.x += car.v/60;
      frame = drive.cameraFrame(car, w, h, scale, 3.05);
    }
    return frame.anchor;
  }
  const pulling = advance(3);
  const slowing = advance(-4);
  assert.ok(pulling > start + 10, 'car should surge forward within the frame');
  assert.ok(slowing < pulling - 10, 'car should fall back as it loses speed');
});

test('the road uses a fixed scale so equal world spacing stays equal on screen', () => {
  const w = 390;
  const projection = drive.roadProjection(w);
  const spacing = 7;
  for (const metres of [-180, -40, -1, 0, 1, 40, 180]) {
    assert.ok(Math.abs(projection.unproject(projection.project(metres)) - metres) < 1e-6);
    assert.ok(Math.abs(projection.project(metres + spacing) - projection.project(metres)
      - spacing * projection.scale) < 1e-6, 'trees and road marks must not stretch');
  }
  assert.ok(projection.unproject(260) > 85, 'a long stretch of the road remains visible');
});

test('a helpful downshift produces relative car movement, then the camera catches up', () => {
  const d = drive.create(1);
  const grade = 0.155, w = 390, h = 165, scale = drive.roadProjection(w).scale;
  d.terrain = {sample: x => ({height: x * grade, grade})};
  d.v = 22; d.grade = grade;
  drive.shift(d, '5');
  // First the car visibly loses speed as the camera follows its old pace.
  for (let i = 0; i < 60; i++) {
    drive.tick(d, 1/60); drive.cameraFrame(d, w, h, scale, 2.5);
  }
  const initial = (d.x - d.camera.left) * scale, before = d.v;
  const left = d.camera.left;
  drive.shift(d, '3');
  assert.equal(d.v, before, 'the shift preserves physical speed');
  assert.ok(Math.abs(drive.cameraFrame(d,w,h,scale,2.5).anchor - initial) < 1e-8,
    'do not teleport the car or camera at the instant of a shift');
  let peak = initial, priorLeft = left, settled;
  for (let i = 0; i < 360; i++) {
    drive.tick(d,1/60);
    const f = drive.cameraFrame(d,w,h,scale,2.5);
    assert.ok(f.cam.left >= priorLeft, 'the camera never reverses');
    assert.ok(f.anchor >= w*.12 - 1e-8 && f.anchor <= w*.65 + 1e-8);
    peak = Math.max(peak,f.anchor); priorLeft = f.cam.left; settled = f.anchor;
  }
  assert.ok(peak > initial + w*.25, 'a strong downshift surges by more than two small car lengths');
  assert.ok(settled < peak - w*.12, 'the camera catches up after the surge');
});

test('shift coaching rewards timely shifts, flags delays and mistakes, and uses simulation time', () => {
  const d = drive.create(1);
  // Getting started has no deadline.
  d.time = 15;
  assert.equal(drive.shiftFeedback(d,'1','1',0).kind,'good');
  d.gear = '3'; d.v = 18; d.grade = 0;
  d.time = 16;
  assert.equal(drive.shiftFeedback(d,'4','4',14).kind,'good');
  assert.equal(drive.shiftFeedback(d,'4','4',11).kind,'late');
  assert.equal(drive.shiftFeedback(d,'2','4',14).kind,'wrong');
  d.overrev = 2;
  assert.equal(drive.shiftFeedback(d,'4','4',14).kind,'late');
  d.overrev = 0;
  d.v = 5;
  assert.equal(drive.shiftFeedback(d,'5',null,null).kind,'early');
  assert.equal(drive.shiftFeedback(d,'N',null,null).kind,'neutral');
  d.v = 22; d.grade = .155; d.gear = '5';
  assert.equal(drive.shiftFeedback(d,'3',null,null).kind,'good');
});

test('fifth gear gives a higher sustained speed on level terrain than fourth', () => {
  const cruise = gear => {
    let v = 20;
    for (let i = 0; i < 6000; i++) v += drive.acceleration(gear, v, 0) * 0.05;
    return v * 3.6;
  };
  assert.ok(cruise('5') > 130);
  assert.ok(cruise('5') - cruise('4') > 10);
});

test('sustained steep hills require a lower gear instead of coasting through in fifth', () => {
  const terrain = drive.makeTerrain(123);
  let consecutive = 0, longest = 0;
  for (let x = 0; x < 5000; x += 1) {
    consecutive = terrain.sample(x).grade > 0.14 ? consecutive + 1 : 0;
    longest = Math.max(longest, consecutive);
  }
  assert.ok(longest > 180);
  assert.ok(drive.acceleration('5', 22, 0.155) < -3);
  assert.ok(drive.acceleration('4', 22, 0.155) < 0);
  assert.ok(drive.acceleration('3', 22, 0.155) > 1);
});

test('selecting high gears from rest bogs and stalls the engine instead of creeping forward', () => {
  for(const gear of ['2','3','4','5']){
    const car=drive.create(123);
    assert.equal(drive.shiftFeedback(car,gear,'1',0).text,'Too high to start');
    assert.ok(drive.shift(car,gear));
    assert.ok(car.launchBog);
    assert.equal(drive.recommendation(car).gear,'1');
    let previous=car.x;
    for(let t=0;t<drive.BAD_LAUNCH_SECONDS+.1;t+=.01){
      drive.tick(car,.01);
      assert.ok(car.x>=previous&&car.v>=0&&car.v<1.25,'no reverse or useful launch');
      previous=car.x;
    }
    assert.equal(car.failure,'stall');
    assert.equal(car.failureCause,'badLaunch');
    assert.equal(car.rpm,0);
    assert.equal(car.v,0);
    assert.ok(car.x<1);
  }
});

test('the learner can save a bad launch by selecting first before the stall', () => {
  const car=drive.create(123);
  drive.shift(car,'5');
  for(let i=0;i<100;i++)drive.tick(car,.01);
  assert.equal(car.failure,null);
  assert.ok(car.rpm<850);
  drive.shift(car,'1');
  assert.equal(car.launchBog,null);
  assert.equal(car.stall,0);
  for(let i=0;i<100;i++)drive.tick(car,.01);
  assert.equal(car.failure,null);
  assert.ok(car.v>2,'first gear restores useful acceleration');
});

test('neutral cancels a bad launch, and reselecting another high gear does not reset its timer', () => {
  const car=drive.create(12);
  drive.shift(car,'5');drive.tick(car,.7);
  const elapsed=car.launchBog.elapsed;
  drive.shift(car,'3');assert.equal(car.launchBog.elapsed,elapsed);
  drive.shift(car,'N');assert.equal(car.launchBog,null);assert.equal(car.stall,0);
  drive.tick(car,.1);assert.equal(car.rpm,850);
});

test('reverse cannot engage in hill drive, from rest or while moving', () => {
  for(const speed of [0,2,20,37]){
    const car=drive.create(123);
    car.v=speed;drive.shift(car,speed===0?'N':'1');
    const before={gear:car.gear,v:car.v,x:car.x,impact:car.impact};
    assert.equal(drive.shift(car,'R'),false);
    assert.equal(drive.shiftFeedback(car,'R','1',0).text,'Reverse blocked');
    assert.deepEqual({gear:car.gear,v:car.v,x:car.x,impact:car.impact},before);
    drive.tick(car,.1);assert.ok(car.x>=before.x);
  }
});
