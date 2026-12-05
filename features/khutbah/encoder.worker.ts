import { AudioSegmenter, Resampler } from "./audio";
import type { AudioConfig } from "./types";

type Input =
  | { type: "initialize"; config: AudioConfig; rate: number; limitMs: number }
  | { type: "samples"; samples: Float32Array; frame: number }
  | { type: "flush" };

let resampler: Resampler;
let segmenter: AudioSegmenter;
let previousEndFrame: number | undefined;
let interrupted = false;

self.onmessage = ({ data }: MessageEvent<Input>) => {
  if (data.type === "initialize") {
    resampler = new Resampler(data.rate, data.config.sampleRate);
    segmenter = new AudioSegmenter(data.config, data.limitMs, window => {
      self.postMessage({ type: "window", window }, { transfer: window.wav ? [window.wav] : [] });
    });
  } else if (data.type === "flush") {
    segmenter.push(resampler.push(new Float32Array(0), true));
    segmenter.flush();
    self.postMessage({ type: "flushed" });
  } else if (!interrupted) {
    if (previousEndFrame !== undefined && data.frame !== previousEndFrame) {
      interrupted = true;
      self.postMessage({ type: "interrupted" });
      return;
    }
    previousEndFrame = data.frame + data.samples.length;
    let squaredSum = 0;
    for (const sample of data.samples) squaredSum += sample * sample;
    self.postMessage({ type: "level", value: Math.min(1, Math.sqrt(squaredSum / data.samples.length) * 6) });
    segmenter.push(resampler.push(data.samples));
  }
};
