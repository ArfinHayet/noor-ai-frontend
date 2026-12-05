/* global AudioWorkletProcessor, registerProcessor, sampleRate, currentFrame */
class KhutbahPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batchSize = Math.max(128, Math.round(sampleRate / 8));
    this.batch = new Float32Array(this.batchSize);
    this.used = 0;
    this.enabled = false;
    this.port.onmessage = ({ data }) => {
      if (data === "start") this.enabled = true;
      if (data === "flush") {
        this.enabled = false;
        this.publish();
        this.port.postMessage({ type: "flushed" });
      }
    };
  }

  publish() {
    if (!this.used) return;
    const samples = this.batch.slice(0, this.used);
    this.port.postMessage({ type: "samples", samples, frame: this.frame }, [samples.buffer]);
    this.used = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    if (!this.enabled || !channels?.length) return true;
    if (this.used && this.frame + this.used !== currentFrame) this.publish();
    for (let index = 0; index < channels[0].length; index++) {
      if (!this.used) this.frame = currentFrame + index;
      let sample = 0;
      for (const channel of channels) sample += channel[index];
      this.batch[this.used++] = sample / channels.length;
      if (this.used === this.batchSize) this.publish();
    }
    return true;
  }
}

registerProcessor("khutbah-pcm", KhutbahPcm);
