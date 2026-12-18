const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../dist/engine.js');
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
