import test from 'node:test';
import assert from 'node:assert/strict';
import { applyUltronFx, applyUltronFxToWav, isHindiText } from './ultronVoiceFx.ts';

function makeSineWav(sr: number, hz: number, seconds: number): Uint8Array {
  const n = Math.floor(sr * seconds);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const write = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i));
  };
  write(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  write(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const sample = Math.sin((2 * Math.PI * hz * i) / sr) * 0.5;
    v.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return new Uint8Array(buf);
}

test('isHindiText matches Devanagari and Hinglish, rejects English', () => {
  assert.equal(isHindiText('Haan, sir, Vishal sir ne kiya hai. Koi aur baat?'), true);
  assert.equal(isHindiText('Aaj Delhi mein clear sky hai, aur mausam accha hai.'), true);
  assert.equal(isHindiText('नमस्ते सर'), true);
  assert.equal(isHindiText("It's 12:26 AM. Your latest email is from GitHub."), false);
  assert.equal(isHindiText('Open my email and read the latest message to me.'), false);
});

test('applyUltronFx transforms signal, normalizes peak <= 0.91, and respects amount=0', () => {
  const sr = 24000;
  const tone = new Float32Array(sr);
  for (let i = 0; i < sr; i++) tone[i] = Math.sin((2 * Math.PI * 220 * i) / sr) * 0.5;

  const clean = applyUltronFx(tone, sr, 0);
  assert.deepEqual(clean, tone);

  const fx = applyUltronFx(tone, sr, 1);
  assert.equal(fx.length, tone.length);
  let maxAbs = 0;
  let diffSum = 0;
  for (let i = 0; i < fx.length; i++) {
    maxAbs = Math.max(maxAbs, Math.abs(fx[i]));
    diffSum += Math.abs(fx[i] - tone[i]);
  }
  assert.ok(maxAbs <= 0.91, `Expected peak <= 0.91, got ${maxAbs}`);
  assert.ok(diffSum > 100, 'Expected metallic FX to alter the tone significantly');
});

test('applyUltronFxToWav preserves valid RIFF WAVE header and modifies PCM payload', () => {
  const wav = makeSineWav(24000, 220, 0.25);
  const out = applyUltronFxToWav(wav, 1);
  assert.equal(out.byteLength, wav.byteLength);
  const header = String.fromCharCode(out[0], out[1], out[2], out[3]);
  const format = String.fromCharCode(out[8], out[9], out[10], out[11]);
  assert.equal(header, 'RIFF');
  assert.equal(format, 'WAVE');
  let changed = false;
  for (let i = 44; i < out.length; i++) {
    if (out[i] !== wav[i]) {
      changed = true;
      break;
    }
  }
  assert.equal(changed, true);
});
