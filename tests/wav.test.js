import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav16, floatToInt16, normalize, peakOf } from '../src/wav.js';

const ascii = (view, offset, len) => {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(offset + i));
  return s;
};

test('floatToInt16 clamps to the legal range', () => {
  assert.equal(floatToInt16(2), 32767);
  assert.equal(floatToInt16(-2), -32768);
  assert.equal(floatToInt16(0), 0);
});

test('WAV header is a valid 16-bit PCM stereo file', () => {
  const frames = 100;
  const left = new Float32Array(frames).fill(0.5);
  const right = new Float32Array(frames).fill(-0.5);
  const buf = encodeWav16(left, right, 44100);
  const view = new DataView(buf);

  assert.equal(ascii(view, 0, 4), 'RIFF');
  assert.equal(ascii(view, 8, 4), 'WAVE');
  assert.equal(ascii(view, 12, 4), 'fmt ');
  assert.equal(ascii(view, 36, 4), 'data');
  assert.equal(view.getUint16(20, true), 1);        // PCM
  assert.equal(view.getUint16(22, true), 2);        // stereo
  assert.equal(view.getUint32(24, true), 44100);    // sample rate
  assert.equal(view.getUint16(34, true), 16);       // bit depth
  assert.equal(view.getUint32(40, true), frames * 2 * 2);
  assert.equal(buf.byteLength, 44 + frames * 4);
  assert.equal(view.getUint32(4, true), buf.byteLength - 8);
});

test('WAV data round-trips a known sample', () => {
  const left = new Float32Array([0, 0.5, -0.5]);
  const right = new Float32Array([0, 0.25, -0.25]);
  const view = new DataView(encodeWav16(left, right, 44100));
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(48, true), floatToInt16(0.5));
  assert.equal(view.getInt16(52, true), floatToInt16(-0.5));
});

test('normalize lifts a quiet signal to the target peak', () => {
  const l = new Float32Array([0.1, -0.2, 0.05]);
  const r = new Float32Array([0.1, -0.2, 0.05]);
  const gain = normalize([l, r], 0.9);
  assert.ok(gain > 1);
  assert.ok(Math.abs(peakOf([l, r]) - 0.9) < 1e-6);
});

test('normalize leaves a loud signal alone', () => {
  const l = new Float32Array([0.95, -0.9]);
  const gain = normalize([l], 0.9);
  assert.ok(gain < 1);
  assert.ok(peakOf([l]) <= 0.9000001);
});
