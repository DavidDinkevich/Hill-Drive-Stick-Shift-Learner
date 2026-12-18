const {test}=require('node:test');
const assert=require('node:assert/strict');
const {BAD_LAUNCH_SECONDS}=require('../docs/drive.js');
const {SAMPLE_RATE,makeStallSound,encodeWav}=require('../docs/stall-audio.js');
test('the original stall effect matches the launch grace period, is audible and fades to silence',()=>{
  const samples=makeStallSound(BAD_LAUNCH_SECONDS);
  assert.equal(samples.length,Math.round(BAD_LAUNCH_SECONDS*SAMPLE_RATE));
  let max=0,energy=0;
  for(const sample of samples){assert.ok(Number.isFinite(sample));max=Math.max(max,Math.abs(sample));energy+=sample*sample}
  assert.ok(max<.9&&max>.4);
  assert.ok(Math.sqrt(energy/samples.length)>.06);
  assert.ok(Math.abs(samples.at(-1))<.01);
  assert.deepEqual(samples,makeStallSound(BAD_LAUNCH_SECONDS),'reproducible synthesis');
  const wav=Buffer.from(encodeWav(samples));
  assert.equal(wav.subarray(0,4).toString(),'RIFF');
  assert.equal(wav.subarray(8,12).toString(),'WAVE');
  assert.equal(wav.readUInt32LE(24),SAMPLE_RATE);
  assert.equal(wav.readUInt32LE(40),samples.length*2);
});
