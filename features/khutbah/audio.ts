import type { AudioConfig, AudioWindow } from "./types";

export function encodeWav(samples: Int16Array, rate: number): ArrayBuffer {
  const wav = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(wav);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, wav.byteLength - 8, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i], true);
  return wav;
}

export function trimWavPrefix(wav: ArrayBuffer, trimMs: number, rate: number): ArrayBuffer {
  if (!trimMs) return wav;
  const bytes = Math.min(wav.byteLength - 44, Math.round(trimMs * rate / 1000) * 2);
  const output = new ArrayBuffer(wav.byteLength - bytes);
  const view = new DataView(output);
  new Uint8Array(output).set(new Uint8Array(wav, 0, 44));
  new Uint8Array(output).set(new Uint8Array(wav, 44 + bytes), 44);
  view.setUint32(4, output.byteLength - 8, true);
  view.setUint32(40, output.byteLength - 44, true);
  return output;
}

function pcm16(value: number): number {
  const bounded = Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0));
  return Math.round(bounded * (bounded < 0 ? 32768 : 32767));
}

// Preserve filter history and fractional phase between worklet messages.
export class Resampler {
  private readonly radius = 16;
  private readonly step: number;
  private readonly filters: Float32Array[];
  private pending = new Float32Array(0);
  private origin = 0;
  private next = 0;
  private count = 0;

  constructor(private readonly inputRate: number, outputRate: number) {
    this.step = inputRate / outputRate;
    const cutoff = Math.min(1, outputRate / inputRate) * 0.9;
    this.filters = Array.from({ length: 64 }, (_, phase) => {
      const kernel = new Float32Array(this.radius * 2 + 1);
      let sum = 0;
      for (let tap = -this.radius; tap <= this.radius; tap++) {
        const x = tap - phase / 64;
        const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
        const window = Math.abs(x) >= this.radius ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * x / this.radius);
        kernel[tap + this.radius] = sinc * window;
        sum += sinc * window;
      }
      return kernel.map(value => value / sum);
    });
  }

  push(input: Float32Array, final = false): Int16Array {
    if (this.step === 1) return Int16Array.from(input, pcm16);
    const pending = new Float32Array(this.pending.length + input.length);
    pending.set(this.pending);
    pending.set(input, this.pending.length);
    this.count += input.length;
    const output: number[] = [];
    const end = final ? this.count : this.count - this.radius;
    while (this.next < end) {
      const center = Math.floor(this.next);
      const filter = this.filters[Math.min(63, Math.floor((this.next - center) * 64))];
      let value = 0;
      for (let offset = -this.radius; offset <= this.radius; offset++) {
        value += (pending[center + offset - this.origin] ?? 0) * filter[offset + this.radius];
      }
      output.push(pcm16(value));
      this.next += this.step;
      // Avoid an extra frame when a long recording lands on a sample boundary.
      if (Math.abs(this.next - Math.round(this.next)) < 1e-8 * this.inputRate / 48_000) this.next = Math.round(this.next);
    }
    const discard = Math.max(0, Math.floor(this.next) - this.radius - this.origin);
    this.pending = pending.slice(discard);
    this.origin += discard;
    return Int16Array.from(output);
  }
}

export function isSilent(samples: Int16Array): boolean {
  // Skip only digital silence and samples at the PCM quantization floor.
  return samples.every(value => Math.abs(value) <= 2);
}

export class AudioSegmenter {
  private readonly window: Int16Array;
  private readonly overlap: number;
  private used = 0;
  private start = 0;
  private emitted = false;
  private acceptedSamples = 0;

  constructor(
    private readonly config: AudioConfig,
    private readonly limitMs: number,
    private readonly emit: (window: AudioWindow) => void,
  ) {
    this.window = new Int16Array(config.chunkDurationMs * config.sampleRate / 1000);
    this.overlap = config.overlapDurationMs * config.sampleRate / 1000;
  }

  push(samples: Int16Array) {
    const limit = Math.max(0, Math.floor(this.limitMs * this.config.sampleRate / 1_000));
    let offset = 0;
    const available = Math.min(samples.length, limit - this.acceptedSamples);
    while (offset < available) {
      const count = Math.min(this.window.length - this.used, available - offset);
      this.window.set(samples.subarray(offset, offset + count), this.used);
      this.used += count;
      this.acceptedSamples += count;
      offset += count;
      if (this.used !== this.window.length) continue;
      this.send();
      const stride = this.used - this.overlap;
      this.window.copyWithin(0, stride, this.used);
      this.start += stride;
      this.used = this.overlap;
      this.emitted = true;
    }
  }

  flush() {
    if (this.used > (this.emitted ? this.overlap : 0)) this.send();
    this.used = 0;
  }

  private send() {
    const toMs = (samples: number) => Math.round(samples * 1_000 / this.config.sampleRate);
    const startTimeMs = toMs(this.start);
    const overlapDurationMs = toMs(this.emitted ? this.overlap : 0);
    const endTimeMs = Math.min(this.limitMs, Math.max(startTimeMs + overlapDurationMs + 1, toMs(this.start + this.used)));
    if (endTimeMs <= startTimeMs + overlapDurationMs) return;
    const samples = this.window.subarray(0, this.used);
    this.emit({
      startTimeMs, endTimeMs, overlapDurationMs,
      wav: this.config.silenceDetection && isSilent(samples) ? null : encodeWav(samples, this.config.sampleRate),
    });
  }
}
