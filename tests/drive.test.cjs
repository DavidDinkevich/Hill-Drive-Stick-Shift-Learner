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
