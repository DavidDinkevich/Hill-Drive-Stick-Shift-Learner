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

test('camera advances smoothly at steady speed with the new road projection', () => {
  const car = drive.create(321);
  car.v = 24; car.accel = 0;
  const width = 390, height = 165, scale = drive.roadProjection(width).near;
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
  const car = drive.create(42), w = 390, h = 165, scale = drive.roadProjection(w).near;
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

test('road-level motion is enlarged near the wheels while keeping distant terrain visible', () => {
  const w = 390;
  const projection = drive.roadProjection(w);
  for (const metres of [-180, -40, -1, 0, 1, 40, 180]) {
    assert.ok(Math.abs(projection.unproject(projection.project(metres)) - metres) < 1e-6);
  }
  assert.ok(projection.project(0.5) > 3.8 * (w / 225) * 0.5,
    'road paint beside the tires must pass much faster than in the previous view');
  assert.ok(projection.unproject(240) > 100, 'a long stretch of the hill must remain visible');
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
