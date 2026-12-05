import type { AudioConfig, AudioWindow } from "./types";

let localCapture = false;

async function reserveMicrophone(): Promise<() => void> {
  if (localCapture) throw new Error("microphone_busy");
  localCapture = true;
  let releaseLock: (() => void) | undefined;
  try {
    if (navigator.locks) {
      await new Promise<void>((resolve, reject) => {
        void navigator.locks.request("noorai-khutbah-microphone", { ifAvailable: true }, lock => {
          if (!lock) {
            reject(new Error("microphone_busy"));
            return;
          }
          return new Promise<void>(release => {
            releaseLock = release;
            resolve();
          });
        }).catch(reject);
      });
    }
    return () => { releaseLock?.(); localCapture = false; };
  } catch (error) {
    localCapture = false;
    throw error;
  }
}

export async function openCapture(signal: AbortSignal) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    throw new Error("microphone_unsupported");
  }
  const release = await reserveMicrophone();
  let audio: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let worklet: AudioWorkletNode | undefined;
  let worker: Worker | undefined;
  let mute: GainNode | undefined;
  let stopped = false;
  let lastBatch = performance.now();
  let watchdog: ReturnType<typeof setInterval> | undefined;
  let interrupt = () => {};
  let flushedWorklet: (() => void) | undefined;
  let flushedWorker: (() => void) | undefined;
  let wakeLock: WakeLockSentinel | undefined;
  let acquiringWakeLock = false;
  const wake = async () => {
    if (!navigator.wakeLock || document.hidden || stopped || wakeLock && !wakeLock.released || acquiringWakeLock) return;
    acquiringWakeLock = true;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (stopped) await lock.release();
      else wakeLock = lock;
    } catch {
      // Wake Lock is optional and may be rejected by the browser.
    } finally {
      acquiringWakeLock = false;
    }
  };
  const stateChanged = () => {
    if (audio && audio.state !== "running" && !stopped) interrupt();
  };
  function close() {
    if (stopped) return;
    stopped = true;
    clearInterval(watchdog);
    audio?.removeEventListener("statechange", stateChanged);
    document.removeEventListener("visibilitychange", wake);
    signal.removeEventListener("abort", close);
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener("ended", interrupt);
      track.removeEventListener("mute", interrupt);
      track.stop();
    }
    worklet?.port.close();
    worklet?.disconnect();
    source?.disconnect();
    mute?.disconnect();
    worker?.terminate();
    if (audio?.state !== "closed") void audio?.close().catch(() => {});
    if (wakeLock && !wakeLock.released) void wakeLock.release().catch(() => {});
    release();
  }

  try {
    signal.throwIfAborted();
    audio = new AudioContext();
    const ready = audio.resume();
    const request = navigator.mediaDevices.getUserMedia({
      // Preserve speech from loudspeakers and the room.
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    }).then(media => {
      if (stopped || signal.aborted) {
        media.getTracks().forEach(track => track.stop());
        throw new DOMException("Aborted", "AbortError");
      }
      stream = media;
    });
    signal.addEventListener("abort", close, { once: true });
    await Promise.all([ready, request, audio.audioWorklet.addModule("/worklets/khutbah-pcm.js")]);
    signal.throwIfAborted();
    if (!stream) throw new Error("microphone_unavailable");
    const media = stream;
    source = audio.createMediaStreamSource(media);
    worklet = new AudioWorkletNode(audio, "khutbah-pcm");
    mute = audio.createGain();
    mute.gain.value = 0;
    source.connect(worklet).connect(mute).connect(audio.destination);
    worker = new Worker(new URL("./encoder.worker.ts", import.meta.url), { type: "module" });

    return {
      close,
      start(config: AudioConfig, limitMs: number, callbacks: {
        window: (value: AudioWindow) => void;
        level: (value: number) => void;
        interrupted: () => void;
      }) {
        if (!worklet || !worker || !audio || stopped) throw new Error("microphone_unavailable");
        interrupt = callbacks.interrupted;
        worker.onerror = interrupt;
        worklet.onprocessorerror = interrupt;
        media.getAudioTracks().forEach(track => {
          track.addEventListener("ended", interrupt);
          track.addEventListener("mute", interrupt);
        });
        audio.addEventListener("statechange", stateChanged);
        worker.onmessage = ({ data }) => {
          if (data.type === "window") callbacks.window(data.window);
          if (data.type === "level") callbacks.level(data.value);
          if (data.type === "flushed") flushedWorker?.();
          if (data.type === "interrupted") interrupt();
        };
        worklet.port.onmessage = ({ data }) => {
          if (data.type === "flushed") flushedWorklet?.();
          if (data.type !== "samples") return;
          lastBatch = performance.now();
          worker?.postMessage(data, [data.samples.buffer]);
        };
        worker.postMessage({ type: "initialize", config, rate: audio.sampleRate, limitMs });
        worklet.port.postMessage("start");
        lastBatch = performance.now();
        watchdog = setInterval(() => { if (performance.now() - lastBatch > 2_000) interrupt(); }, 1_000);
        document.addEventListener("visibilitychange", wake);
        void wake();
      },
      async flush() {
        if (!worklet || !worker || stopped) return;
        clearInterval(watchdog);
        const flushPort = async (send: () => void, setCallback: (callback: () => void) => void) => {
          await new Promise<void>(resolve => {
            const timer = setTimeout(resolve, 300);
            setCallback(() => { clearTimeout(timer); resolve(); });
            send();
          });
        };
        // Stop feeding frames before the encoder finalizes the current window.
        await flushPort(() => worklet?.port.postMessage("flush"), callback => { flushedWorklet = callback; });
        await flushPort(() => worker?.postMessage({ type: "flush" }), callback => { flushedWorker = callback; });
        close();
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

export type Capture = Awaited<ReturnType<typeof openCapture>>;
