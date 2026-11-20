// 16-bit PCM WAV encoder. Pure — takes Float32 channel data, returns bytes.
// This is what makes the set a downloadable track instead of a stream.

export function floatToInt16(x) {
  const s = Math.max(-1, Math.min(1, x));
  return s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
}

export function wavByteLength(frames, channels = 2) {
  return 44 + frames * channels * 2;
}

export function encodeWav16(left, right, sampleRate) {
  const frames = Math.min(left.length, right ? right.length : left.length);
  const channels = right ? 2 : 1;
  const dataBytes = frames * channels * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);        // PCM chunk size
  view.setUint16(20, 1, true);         // format = PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true); // byte rate
  view.setUint16(32, channels * 2, true);              // block align
  view.setUint16(34, 16, true);        // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    view.setInt16(offset, floatToInt16(left[i]), true); offset += 2;
    if (channels === 2) {
      view.setInt16(offset, floatToInt16(right[i]), true); offset += 2;
    }
  }
  return buffer;
}

export function peakOf(channels) {
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

// Safe normalisation to a target peak (-1 dBFS by default). Returns the gain
// that was applied so callers can report it.
export function normalize(channels, target = 0.89) {
  const peak = peakOf(channels);
  if (peak <= 0) return 1;
  const gain = Math.min(8, target / peak);
  if (gain === 1) return 1;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
  return gain;
}

export default { encodeWav16, floatToInt16, normalize, peakOf };
