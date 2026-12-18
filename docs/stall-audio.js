// Original procedural engine-cough sound. One mono PCM clip, no remote assets.
// Generate the same waveform for both Web Audio and native mobile playback.
(function(root){
'use strict';
const SAMPLE_RATE=22050;
function makeStallSound(duration,sampleRate=SAMPLE_RATE){
 const out=new Float32Array(Math.round(duration*sampleRate));
 let seed=0x5877a219,phase=0,lowNoise=0;
 const coughs=[.02,.12,.22,.34,.48,.64,.83,1.07,1.34,1.65,1.91];
 const events=coughs.map((v,i)=>({time:v*duration/2.35,strength:1-i*.034}));
 const last=duration-.23;
 for(let i=0;i<out.length;i++){
  const t=i/sampleRate,q=t/duration;
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const noise=(seed/4294967296)*2-1;
  lowNoise+=.17*(noise-lowNoise);
  // Falling, uneven combustion note. Include midrange harmonics so the
  // sputter can be heard clearly on tiny phone speakers.
  const hz=60-39*q+4*Math.sin(t*33);
  phase+=2*Math.PI*hz/sampleRate;
  const rumble=(Math.sin(phase)+.62*Math.sin(phase*2)+.37*Math.sin(phase*4)
    +.18*Math.sin(phase*7)+.16*lowNoise);
  let cough=0,thump=0;
  for(const e of events){
   const dt=t-e.time;
   if(dt<0||dt>.21)continue;
   const pulse=(1-Math.exp(-dt*210))*Math.exp(-dt*(13+8*q))*e.strength;
   cough+=pulse;
   thump+=pulse*(.35*Math.sin(2*Math.PI*(112*dt-85*dt*dt))
      +.19*Math.sin(2*Math.PI*287*dt)+.17*noise+.23*lowNoise);
  }
  // A final mechanical clunk, not a collision or explosion.
  const dt=t-last;
  let clunk=0;
  if(dt>=0){
   const env=(1-Math.exp(-dt*350))*Math.exp(-dt*23);
   clunk=env*(.75*Math.sin(2*Math.PI*118*dt)+.46*Math.sin(2*Math.PI*241*dt)+.28*Math.sin(2*Math.PI*623*dt)+.26*noise);
  }
  const endFade=Math.max(0,Math.min(1,(duration-t)/.045));
  const attack=Math.min(1,t/.018);
  out[i]=Math.tanh((rumble*.25*cough+thump*.64+clunk*.8)*1.45)*.82*attack*endFade;
 }
 return out;
}
function encodeWav(samples,sampleRate=SAMPLE_RATE){
 const bytes=new ArrayBuffer(44+2*samples.length),view=new DataView(bytes);
 function chars(at,str){for(let i=0;i<str.length;i++)view.setUint8(at+i,str.charCodeAt(i))}
 chars(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);chars(8,'WAVE');
 chars(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);
 view.setUint16(22,1,true);view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);
 view.setUint16(32,2,true);view.setUint16(34,16,true);chars(36,'data');view.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
 return bytes;
}
const api={SAMPLE_RATE,makeStallSound,encodeWav};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.StallAudio=api;
})(typeof window!=='undefined'?window:globalThis);
