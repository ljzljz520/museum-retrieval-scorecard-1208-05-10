// 可试听语音说明的音频载体：零依赖合成确定性 WAV（五声音阶提示音 + 衰减包络）。
// 说明文字本身由 narration 文稿承载、前端用 speechSynthesis 中文朗读；
// WAV 字节只含 PCM 采样，不嵌入任何文本，杜绝经音频渠道泄漏答案。
import { hashString, mulberry32 } from './rng.js';

export const AUDIO_SAMPLE_RATE = 22050;

function encodeWav(samples, sampleRate = AUDIO_SAMPLE_RATE) {
  const n = samples.length;
  const buffer = Buffer.alloc(44 + n * 2);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + n * 2, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buffer;
}

// 由 candidateId/themeId 派生固定旋律：宫商角徵羽五声音阶，约 1.6 秒。
export function renderNarrationWav(seedKey, { seconds = 1.6 } = {}) {
  const rand = mulberry32(hashString(String(seedKey)));
  const scale = [523.25, 587.33, 659.25, 783.99, 880.0]; // C D E G A
  const noteCount = 6;
  const noteDur = seconds / noteCount;
  const total = Math.floor(AUDIO_SAMPLE_RATE * seconds);
  const samples = new Float64Array(total);
  for (let n = 0; n < noteCount; n++) {
    const freq = scale[Math.floor(rand() * scale.length)] * (rand() < 0.25 ? 2 : 1);
    const start = Math.floor(n * noteDur * AUDIO_SAMPLE_RATE);
    const len = Math.floor(noteDur * AUDIO_SAMPLE_RATE * 0.92);
    for (let i = 0; i < len && start + i < total; i++) {
      const t = i / AUDIO_SAMPLE_RATE;
      const env = Math.exp(-t * 3.2) * Math.min(1, i / 120);
      const wave = Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(2 * Math.PI * freq * 2 * t);
      samples[start + i] += 0.22 * env * wave;
    }
  }
  return encodeWav(Array.from(samples));
}
