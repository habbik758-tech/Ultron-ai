/**
 * Pure TypeScript port of codeWithNitish01/OpenUltron's `src/ultron/ultron_voice.py`.
 * Applies the signature Ultron metallic resonance, 21ms layered doubling, 260 Hz
 * Butterworth low-pass weight, and 46 Hz digital ring-modulation buzz to mono audio.
 * Zero external DSP dependencies — works identically in Node.js and browsers.
 */

const HINGLISH_WORDS = new Set(
  (
    'hai hain tha thi nahi nahin kya kyun kyon haan aur toh bhi abhi kuch koi baat kar karo ' +
    'karna karenge karunga raha rahi rahe gaya gayi bolo batao theek thik accha acha aap tum ' +
    'mujhe aapka aapki aapko kaise kaisa kab kahan yeh woh mein ka ki ke ko se ne lekin ' +
    'kyunki bahut zyada thoda thodi chahiye sakta sakte hoga hogi baad pehle aaj kal'
  ).split(' ')
);

/**
 * Detect Devanagari Hindi or mostly Hinglish text (mirrors `is_hindi()` in ultron_voice.py).
 */
export function isHindiText(text: string): boolean {
  if (/[\u0900-\u097f]/.test(text)) return true;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return false;
  let hits = 0;
  for (const w of words) {
    if (HINGLISH_WORDS.has(w)) hits++;
  }
  return hits >= 2 && hits >= 0.25 * words.length;
}

/**
 * Compute 2nd-order Butterworth low-pass biquad coefficients (matches scipy.signal.butter(2, fc/(sr/2))).
 */
function butterworthLowPass2(sampleRate: number, cutoffHz: number): {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
} {
  const wc = Math.tan((Math.PI * cutoffHz) / sampleRate);
  const wc2 = wc * wc;
  const k = Math.SQRT2 * wc;
  const norm = 1 / (1 + k + wc2);
  return {
    b0: wc2 * norm,
    b1: 2 * wc2 * norm,
    b2: wc2 * norm,
    a1: 2 * (wc2 - 1) * norm,
    a2: (1 - k + wc2) * norm,
  };
}

/**
 * Apply OpenUltron's exact metallic voice FX chain to mono Float32 PCM samples.
 * amount: 0 = clean, 1 = default Ultron, 2 = heavy metallic.
 */
export function applyUltronFx(
  input: Float32Array,
  sampleRate: number,
  amount = 1
): Float32Array {
  const k = Number.isFinite(amount) ? Math.max(0, Math.min(2.5, amount)) : 1;
  const len = input.length;
  if (len === 0 || k <= 0) {
    return Float32Array.from(input);
  }

  // 1) Hollow metal-mask feedback comb filter (~118 Hz, d = sr * 0.0085, fb = 0.5)
  const combDelay = Math.max(1, Math.floor(sampleRate * 0.0085));
  const comb = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const delayed = i >= combDelay ? comb[i - combDelay] : 0;
    comb[i] = input[i] + 0.5 * delayed;
  }

  // 2) Layered "many voices" late doubling echo (21 ms)
  const lateDelay = Math.max(1, Math.floor(sampleRate * 0.021));

  // 3) 260 Hz 2nd-order Butterworth low-pass sub-weight
  const lp = butterworthLowPass2(sampleRate, Math.min(260, sampleRate * 0.45));
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  // 4) Combine with 46 Hz ring-modulation buzz and track peak for 0.9 normalization
  const out = new Float32Array(len);
  const ringStep = (2 * Math.PI * 46) / sampleRate;
  let peak = 0;

  for (let i = 0; i < len; i++) {
    const x0 = input[i];
    const low = lp.b0 * x0 + lp.b1 * x1 + lp.b2 * x2 - lp.a1 * y1 - lp.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = low;

    const late = i >= lateDelay ? input[i - lateDelay] : 0;
    const ring = x0 * Math.sin(ringStep * i);
    const sample = x0 + k * (0.32 * comb[i] + 0.28 * late + 0.55 * low + 0.12 * ring);
    out[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  const gain = peak > 1e-6 ? 0.9 / peak : 1;
  for (let i = 0; i < len; i++) {
    out[i] *= gain;
  }
  return out;
}

/**
 * Parse a standard PCM16 RIFF WAV, apply OpenUltron's metallic FX, and rebuild the WAV bytes.
 * Falls back to returning the original buffer untouched if the WAV header is non-PCM16.
 */
export function applyUltronFxToWav(wavBytes: Uint8Array, amount = 1): Uint8Array {
  if (amount <= 0 || wavBytes.byteLength < 44) return wavBytes;

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (riff !== 'RIFF' || wave !== 'WAVE') return wavBytes;

  let offset = 12;
  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBytes.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && chunkStart + 16 <= wavBytes.byteLength) {
      audioFormat = view.getUint16(chunkStart, true);
      channels = view.getUint16(chunkStart + 2, true);
      sampleRate = view.getUint32(chunkStart + 4, true);
      bitsPerSample = view.getUint16(chunkStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = chunkStart;
      dataSize = Math.min(chunkSize, wavBytes.byteLength - chunkStart);
      break;
    }

    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || dataOffset < 0 || dataSize < 2 || channels < 1) {
    return wavBytes;
  }

  const frameCount = Math.floor(dataSize / (2 * channels));
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    const base = dataOffset + i * 2 * channels;
    for (let c = 0; c < channels; c++) {
      sum += view.getInt16(base + c * 2, true) / 32768;
    }
    mono[i] = sum / channels;
  }

  const processed = applyUltronFx(mono, sampleRate, amount);

  // Build clean mono 16-bit PCM WAV header + payload
  const pcmByteLen = processed.length * 2;
  const outBuf = new ArrayBuffer(44 + pcmByteLen);
  const outView = new DataView(outBuf);
  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) outView.setUint8(pos + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  outView.setUint32(4, 36 + pcmByteLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  outView.setUint32(16, 16, true); // PCM fmt chunk size
  outView.setUint16(20, 1, true); // PCM format
  outView.setUint16(22, 1, true); // mono
  outView.setUint32(24, sampleRate, true);
  outView.setUint32(28, sampleRate * 2, true); // byte rate
  outView.setUint16(32, 2, true); // block align
  outView.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  outView.setUint32(40, pcmByteLen, true);

  for (let i = 0; i < processed.length; i++) {
    const clamped = Math.max(-1, Math.min(1, processed[i]));
    outView.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return new Uint8Array(outBuf);
}
