const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

function load(file, imports = {}) {
  const source = readFileSync(join(__dirname, file), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  new Function("exports", "require", compiled.outputText)(exports, name => {
    if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`);
    return imports[name];
  });
  return exports;
}

const audio = load("audio.ts");
const { AudioSegmenter, Resampler, encodeWav, isSilent, trimWavPrefix } = audio;
const config = {
  sampleRate: 16000, chunkDurationMs: 10000, overlapDurationMs: 2000,
  silenceDetection: true, maxSequence: 1024, maxRetries: 1,
  maxQueueDurationMs: 120000, requestTimeoutMs: 1000,
};

test("PCM encoding creates a standalone little-endian WAV and can trim overlap", () => {
  const wav = encodeWav(Int16Array.from([-32768, 0, 32767]), 16000);
  assert.equal(Buffer.from(wav).toString("ascii", 0, 12).slice(8), "WAVE");
  const view = new DataView(wav);
  assert.equal(view.getUint32(4, true), 42);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(40, true), 6);
  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(48, true), 32767);
  const trimmed = trimWavPrefix(encodeWav(new Int16Array(16000), 16000), 250, 16000);
  assert.equal(trimmed.byteLength, 24044);
  assert.equal(new DataView(trimmed).getUint32(40, true), 24000);
});

test("resampler preserves sample count, phase, and frequency across message boundaries", () => {
  for (const rate of [44100, 48000]) {
    const input = Float32Array.from({ length: rate }, (_, i) => .75 * Math.sin(i * 2 * Math.PI * 440 / rate));
    const continuous = new Resampler(rate, 16000).push(input, true);
    const resampler = new Resampler(rate, 16000);
    const blocks = [];
    for (let offset = 0; offset < rate; offset += 773) blocks.push(...resampler.push(input.subarray(offset, offset + 773)));
    blocks.push(...resampler.push(new Float32Array(), true));
    assert.ok(Math.abs(continuous.length - 16000) <= 1);
    assert.deepEqual(Int16Array.from(blocks), continuous);
    assert.ok(Math.abs(continuous[1000] - Math.sin(1000 * 2 * Math.PI * 440 / 16000) * .75 * 32767) < 400);
  }
});

test("full windows overlap by two seconds and flush only new tail samples", () => {
  const outputs = [];
  const segmenter = new AudioSegmenter({ ...config, silenceDetection: false }, 20000, window => outputs.push(window));
  const samples = Int16Array.from({ length: 19 * 16000 }, (_, i) => i % 32000);
  segmenter.push(samples);
  segmenter.flush();
  assert.deepEqual(outputs.map(({ startTimeMs, endTimeMs, overlapDurationMs }) =>
    [startTimeMs, endTimeMs, overlapDurationMs]), [[0, 10000, 0], [8000, 18000, 2000], [16000, 19000, 2000]]);
  const first = Buffer.from(outputs[0].wav).subarray(44 + 8000 * 32);
  const secondPrefix = Buffer.from(outputs[1].wav).subarray(44, 44 + 2000 * 32);
  assert.deepEqual(first, secondPrefix);
  let windows = 0;
  const exact = new AudioSegmenter(config, 10000, () => windows++);
  exact.push(new Int16Array(16000 * 10));
  exact.flush();
  assert.equal(windows, 1);
});

test("silence suppression retains low-level non-silent audio", () => {
  assert.equal(isSilent(new Int16Array(16000)), true);
  assert.equal(isSilent(Int16Array.from({ length: 16000 }, (_, i) => i % 2 ? 2 : -2)), true);
  const quiet = Int16Array.from({ length: 160000 }, (_, i) => i % 2 ? 9 : -9);
  assert.equal(isSilent(quiet), false);
  const windows = [];
  const segmenter = new AudioSegmenter(config, 10000, window => windows.push(window));
  segmenter.push(new Int16Array(160000));
  assert.equal(windows[0].wav, null);
  const quietSegmenter = new AudioSegmenter(config, 10000, window => windows.push(window));
  quietSegmenter.push(quiet);
  assert.equal(new DataView(windows[1].wav).getInt16(44, true), -9);
});

class ApiError extends Error {
  constructor(status, code, retryAfterMs = 0) { super(code); Object.assign(this, { status, code, retryAfterMs }); }
}

const credentials = { sessionId: "fixture", token: "test-only" };
const wav = encodeWav(new Int16Array(16000), 16000);
const windowAt = (start, end, overlap = 0, audioBuffer = wav) => ({
  startTimeMs: start, endTimeMs: end, overlapDurationMs: overlap, wav: audioBuffer,
});
const mockGlobals = () => { Object.defineProperty(globalThis, "navigator", {
  configurable: true, value: { onLine: true },
}); };
const callbacks = (results, failures = []) => ({
  result: result => results.push(result),
  state: () => {},
  failed: error => failures.push(error),
  sequenceLimit: () => { throw new Error("unexpected sequence limit"); },
});

test("FIFO queue keeps audio bounded, reports coalesced gaps, and trims after a gap", async () => {
  mockGlobals();
  const sent = [];
  const gates = Promise.withResolvers ? Promise.withResolvers() : (() => {
    let resolve;
    const promise = new Promise(callback => { resolve = callback; });
    return { promise, resolve };
  })();
  const api = {
    async upload(_credentials, body) {
      sent.push([body.get("sequence"), body.get("startTimeMs"), body.get("endTimeMs"), body.get("audio").size]);
      if (body.get("sequence") === "1") await gates.promise;
      return { sequence: Number(body.get("sequence")), segments: [] };
    },
    async gap(_credentials, gap) {
      sent.push(gap);
      return { sequence: gap.firstSequence, segments: [], gaps: [gap] };
    },
  };
  const { ChunkQueue } = load("queue.ts", { "./api": { ApiError, khutbahApi: api }, "./audio": audio });
  const results = [];
  const failed = [];
  const queue = new ChunkQueue({ ...config, maxQueueDurationMs: 1000 }, credentials, new AbortController().signal, callbacks(results, failed));
  queue.addWindow(windowAt(0, 1000));
  queue.addWindow(windowAt(500, 1500, 500));
  queue.addWindow(windowAt(1000, 2000, 500));
  gates.resolve();
  // Leaving the queue idle allows a later window to follow the coalesced gap.
  await new Promise(resolve => setImmediate(resolve));
  queue.addWindow(windowAt(1500, 2500, 500));
  await queue.drain();
  assert.deepEqual(failed, []);
  assert.deepEqual(sent, [
    ["1", "0", "1000", 32044],
    { firstSequence: 2, lastSequence: 3, startTimeMs: 1000, endTimeMs: 2000, reason: "queue_overflow" },
    ["4", "2000", "2500", 16044],
  ]);
  assert.deepEqual(results.map(result => result.sequence), [1, 2, 4]);
});

test("transient queue failures retry and aborted requests stop the retry loop", async () => {
  mockGlobals();
  const { runWithRetry } = load("queue.ts", { "./api": { ApiError }, "./audio": audio });
  const signal = new AbortController();
  const seen = [];
  const value = await runWithRetry(attempt => {
    seen.push(attempt);
    if (!attempt) return Promise.reject(new ApiError(429, "translation_busy", 1));
    return Promise.resolve("success");
  }, 3, signal.signal);
  assert.equal(value, "success");
  assert.deepEqual(seen, [0, 1]);
  signal.abort();
  await assert.rejects(runWithRetry(() => { throw new Error("request should not start"); }, 3, signal.signal), { name: "AbortError" });
});


test("a late response after cancellation cannot update the transcript", async () => {
  mockGlobals();
  const aborter = new AbortController();
  let releaseRequest;
  let enterRequest;
  const entered = new Promise(resolve => { enterRequest = resolve; });
  const api = {
    upload: async () => {
      await new Promise(resolve => { releaseRequest = resolve; enterRequest(); });
      return { sequence: 1, segments: [{ id: "late" }] };
    },
  };
  const { ChunkQueue } = load("queue.ts", { "./api": { ApiError, khutbahApi: api }, "./audio": audio });
  const results = [];
  const failures = [];
  const queue = new ChunkQueue(config, credentials, aborter.signal, callbacks(results, failures));
  queue.addWindow(windowAt(0, 1000));
  await entered;
  const drained = queue.drain();
  aborter.abort();
  queue.clear();
  releaseRequest();
  await drained;
  assert.deepEqual(results, []);
  assert.deepEqual(failures, []);
});

test("pause aborts an in-flight upload and preserves queued audio and gaps in order", async () => {
  mockGlobals();
  const sent = [];
  const results = [];
  const failures = [];
  let firstSignal;
  const api = {
    async upload(_credentials, body, _timeout, signal) {
      const sequence = Number(body.get("sequence"));
      sent.push(sequence);
      if (!firstSignal) {
        firstSignal = signal;
        await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      }
      return { sequence, segments: [] };
    },
    async gap(_credentials, gap) {
      sent.push(gap.firstSequence);
      return { sequence: gap.firstSequence, segments: [], gaps: [gap] };
    },
  };
  const { ChunkQueue } = load("queue.ts", { "./api": { ApiError, khutbahApi: api }, "./audio": audio });
  const queue = new ChunkQueue(config, credentials, new AbortController().signal, callbacks(results, failures));
  queue.addWindow(windowAt(0, 1000));
  await new Promise(resolve => setImmediate(resolve));
  queue.pause();
  assert.equal(firstSignal.aborted, true);
  queue.addWindow(windowAt(1000, 2000));
  queue.addGap(2000, 3000, "silence");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, [1]);
  assert.deepEqual(results, []);
  queue.resume();
  await queue.drain();
  assert.deepEqual(sent, [1, 1, 2, 3]);
  assert.deepEqual(results.map(result => result.sequence), [1, 2, 3]);
  assert.deepEqual(failures, []);
});
