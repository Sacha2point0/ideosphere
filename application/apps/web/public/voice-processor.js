// Mono PCM16. Keep the resampling phase across render quanta and network batches.
class VoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = this.sum = this.count = this.used = this.frames = this.peak = 0;
    this.samples = new Int16Array(80000);
    this.port.onmessage = () => this.flush(true);
  }
  flush(final) {
    if (this.closed) return;
    const bytes = this.samples.slice(0, this.used).buffer;
    this.port.postMessage({ bytes, final }, [bytes]);
    this.used = 0;
    this.closed = final;
  }
  process(inputs) {
    if (this.closed) return false;
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const x of input) {
      this.sum += x;
      this.count++;
      this.phase += 16000;
      this.peak = Math.max(this.peak, Math.abs(x));
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        this.samples[this.used++] = Math.round(32767 * Math.max(-1, Math.min(1, this.sum / this.count)));
        this.sum = this.count = 0;
        if (this.used === 80000) this.flush(false);
      }
      if (++this.frames >= sampleRate / 10) {
        this.port.postMessage({ level: Math.min(1, this.peak * 3) });
        this.frames = this.peak = 0;
      }
    }
    return true;
  }
}
registerProcessor("voice-processor", VoiceProcessor);
